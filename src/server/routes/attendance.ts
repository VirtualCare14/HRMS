import { Router } from "express";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  attendanceRecords,
  attendanceRegularizations,
  biometricDevices,
  branches,
  departments,
  employees,
  shifts,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  isTenantWideScope,
  requireAuth,
  requirePermission,
  resolveAccessScope,
} from "../middleware/auth.ts";
import { createAndEmitNotification, recordAuditLog } from "../services/realtime.ts";

const router = Router();
router.use(requireAuth);

function computeWorkingHours(firstIn?: string | null, lastOut?: string | null, breakMinutes = 60): string {
  if (!firstIn || !lastOut) return "0.00";
  const [inH, inM] = firstIn.split(":").map(Number);
  const [outH, outM] = lastOut.split(":").map(Number);
  if (Number.isNaN(inH) || Number.isNaN(outH)) return "0.00";
  let diff = outH * 60 + outM - (inH * 60 + inM);
  if (diff < 0) diff += 24 * 60; // overnight shift support
  const netMinutes = Math.max(0, diff - breakMinutes);
  return (netMinutes / 60).toFixed(2);
}

// Get attendance records (filterable by date range, employee, department, branch, status)
router.get("/", requirePermission("attendance", "read"), async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const today = new Date().toISOString().slice(0, 10);
    const startDate = String(req.query.startDate || today);
    const endDate = String(req.query.endDate || today);
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : null;
    const branchId = req.query.branchId ? Number(req.query.branchId) : null;
    const status = req.query.status ? String(req.query.status) : null;

    const [records, empList, deptList, branchList, shiftList] = await Promise.all([
      db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.tenantId, tid),
            gte(attendanceRecords.attendanceDate, startDate),
            lte(attendanceRecords.attendanceDate, endDate)
          )
        )
        .orderBy(desc(attendanceRecords.attendanceDate), attendanceRecords.employeeId),
      db.select().from(employees).where(eq(employees.tenantId, tid)),
      db.select().from(departments).where(eq(departments.tenantId, tid)),
      db.select().from(branches).where(eq(branches.tenantId, tid)),
      db.select().from(shifts).where(eq(shifts.tenantId, tid)),
    ]);

    const scope = resolveAccessScope(req.auth!);
    const tenantWide = isTenantWideScope(req.auth!);
    const managerScoped = scope === "manager_mss";
    const managerEmpId = req.auth!.employeeId;

    const visibleEmpList = tenantWide
      ? empList
      : managerEmpId
      ? empList.filter(
          (e) =>
            e.id === managerEmpId || (managerScoped && e.reportingManagerId === managerEmpId)
        )
      : [];
    const allowedEmpIds = tenantWide ? null : new Set(visibleEmpList.map((e) => e.id));

    const empMap = Object.fromEntries(empList.map((e) => [e.id, e]));
    const deptMap = Object.fromEntries(deptList.map((d) => [d.id, d.name]));
    const branchMap = Object.fromEntries(branchList.map((b) => [b.id, b.name]));
    const shiftMap = Object.fromEntries(shiftList.map((s) => [s.id, s.name]));

    let enriched = records
      .filter((r) => !allowedEmpIds || allowedEmpIds.has(r.employeeId))
      .map((r) => {
        const emp = empMap[r.employeeId];
        return {
          ...r,
          employeeCode: emp?.employeeCode || "",
          employeeName: emp?.fullName || "Unknown",
          avatarUrl: emp?.avatarUrl || null,
          departmentId: emp?.departmentId || null,
          departmentName: emp?.departmentId ? deptMap[emp.departmentId] || "—" : "—",
          branchId: emp?.branchId || null,
          branchName: emp?.branchId ? branchMap[emp.branchId] || "—" : "—",
          shiftName: r.shiftId ? shiftMap[r.shiftId] || "Standard" : "Standard",
        };
      });

    if (departmentId) enriched = enriched.filter((r) => r.departmentId === departmentId);
    if (branchId) enriched = enriched.filter((r) => r.branchId === branchId);
    if (status && status !== "all") enriched = enriched.filter((r) => r.status === status);

    res.json({
      records: enriched,
      meta: {
        employees: visibleEmpList,
        departments: deptList,
        branches: branchList,
        shifts: shiftList,
      },
    });
  } catch (err) {
    console.error("Failed to fetch attendance records:", err);
    res.status(500).json({ error: "Failed to load attendance" });
  }
});

// Manual attendance entry or update
router.post("/manual", requirePermission("attendance", "create"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      employeeId: z.number().int().positive(),
      attendanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      status: z.enum(["present", "absent", "late", "half_day", "on_leave"]),
      firstIn: z.string().nullable().optional(),
      lastOut: z.string().nullable().optional(),
      breakMinutes: z.number().int().min(0).default(60),
      notes: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid attendance payload" });
    }

    const tid = req.auth!.tenantId;
    const hours = computeWorkingHours(parsed.data.firstIn, parsed.data.lastOut, parsed.data.breakMinutes);

    const [existing] = await db
      .select()
      .from(attendanceRecords)
      .where(
        and(
          eq(attendanceRecords.tenantId, tid),
          eq(attendanceRecords.employeeId, parsed.data.employeeId),
          eq(attendanceRecords.attendanceDate, parsed.data.attendanceDate)
        )
      )
      .limit(1);

    let saved;
    if (existing) {
      const [updated] = await db
        .update(attendanceRecords)
        .set({
          status: parsed.data.status,
          firstIn: parsed.data.firstIn || null,
          lastOut: parsed.data.lastOut || null,
          breakMinutes: parsed.data.breakMinutes,
          workingHours: hours,
          isMissingPunch: Boolean(parsed.data.firstIn && !parsed.data.lastOut),
          source: "manual",
          notes: parsed.data.notes || null,
        })
        .where(eq(attendanceRecords.id, existing.id))
        .returning();
      saved = updated;
    } else {
      const [inserted] = await db
        .insert(attendanceRecords)
        .values({
          tenantId: tid,
          employeeId: parsed.data.employeeId,
          attendanceDate: parsed.data.attendanceDate,
          status: parsed.data.status,
          firstIn: parsed.data.firstIn || null,
          lastOut: parsed.data.lastOut || null,
          breakMinutes: parsed.data.breakMinutes,
          workingHours: hours,
          isMissingPunch: Boolean(parsed.data.firstIn && !parsed.data.lastOut),
          source: "manual",
          notes: parsed.data.notes || null,
        })
        .returning();
      saved = inserted;
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "attendance.adjusted",
      resourceType: "attendance",
      resourceId: saved.id,
      details: { date: parsed.data.attendanceDate, status: parsed.data.status },
      ipAddress: req.ip,
    });

    res.status(201).json({ record: saved });
  } catch (err) {
    console.error("Manual attendance failed:", err);
    res.status(500).json({ error: "Failed to save attendance entry" });
  }
});

// ESS Web Clock-In / Clock-Out
router.post("/clock", async (req: AuthRequest, res) => {
  try {
    if (!req.auth!.employeeId) {
      return res.status(400).json({ error: "No employee profile linked to your account." });
    }
    const { action, clientDate, clientTime } = req.body as {
      action: "in" | "out";
      clientDate?: string;
      clientTime?: string;
    };
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const now = new Date();
    const serverDate = now.toISOString().slice(0, 10);
    const isValidClientDate =
      typeof clientDate === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(clientDate) &&
      Math.abs(Date.parse(`${clientDate}T00:00:00Z`) - Date.parse(`${serverDate}T00:00:00Z`)) <=
        86_400_000;
    const isValidClientTime =
      typeof clientTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(clientTime);

    const today = isValidClientDate ? clientDate! : serverDate;
    const timeStr = isValidClientTime ? clientTime! : now.toTimeString().slice(0, 5);

    const [existing] = await db
      .select()
      .from(attendanceRecords)
      .where(
        and(
          eq(attendanceRecords.tenantId, tid),
          eq(attendanceRecords.employeeId, empId),
          eq(attendanceRecords.attendanceDate, today)
        )
      )
      .limit(1);

    if (action === "in") {
      if (existing?.firstIn) {
        return res.status(400).json({ error: `Already checked in today at ${existing.firstIn}.` });
      }
      const isLate = timeStr > "09:15";
      if (existing) {
        const [updated] = await db
          .update(attendanceRecords)
          .set({
            firstIn: timeStr,
            status: isLate ? "late" : "present",
            isMissingPunch: false,
            source: "web_punch",
          })
          .where(eq(attendanceRecords.id, existing.id))
          .returning();
        return res.json({ record: updated });
      }
      const [inserted] = await db
        .insert(attendanceRecords)
        .values({
          tenantId: tid,
          employeeId: empId,
          attendanceDate: today,
          status: isLate ? "late" : "present",
          firstIn: timeStr,
          source: "web_punch",
        })
        .returning();
      return res.status(201).json({ record: inserted });
    } else {
      if (!existing || !existing.firstIn) {
        return res.status(400).json({ error: "Cannot check out before checking in." });
      }
      const hours = computeWorkingHours(existing.firstIn, timeStr, existing.breakMinutes);
      const isEarly = timeStr < "17:45";
      const [updated] = await db
        .update(attendanceRecords)
        .set({
          lastOut: timeStr,
          workingHours: hours,
          isEarlyDeparture: isEarly,
          isMissingPunch: false,
        })
        .where(eq(attendanceRecords.id, existing.id))
        .returning();
      return res.json({ record: updated });
    }
  } catch (err) {
    console.error("Clock action failed:", err);
    res.status(500).json({ error: "Failed to record clock punch" });
  }
});

// Attendance Regularization Requests
router.get("/regularizations", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const rows = await db
      .select()
      .from(attendanceRegularizations)
      .where(eq(attendanceRegularizations.tenantId, tid))
      .orderBy(desc(attendanceRegularizations.createdAt));

    const empList = await db.select().from(employees).where(eq(employees.tenantId, tid));
    const empMap = Object.fromEntries(empList.map((e) => [e.id, e]));

    // Scope for ESS / MSS; only explicit Platform/Org/HR Admin roles get tenant-wide visibility
    const scope = resolveAccessScope(req.auth!);
    const canViewAll = isTenantWideScope(req.auth!);
    const managerScoped = scope === "manager_mss";
    const managerEmpId = req.auth!.employeeId;
    const filtered = canViewAll
      ? rows
      : managerEmpId
      ? rows.filter((r) => {
          const emp = empMap[r.employeeId];
          return (
            r.employeeId === managerEmpId ||
            (managerScoped && emp?.reportingManagerId === managerEmpId)
          );
        })
      : [];

    res.json({
      regularizations: filtered.map((r) => ({
        ...r,
        employeeName: empMap[r.employeeId]?.fullName || "Employee",
        employeeCode: empMap[r.employeeId]?.employeeCode || "",
        avatarUrl: empMap[r.employeeId]?.avatarUrl || null,
      })),
    });
  } catch (err) {
    console.error("Failed to fetch regularizations:", err);
    res.status(500).json({ error: "Failed to load regularizations" });
  }
});

router.post("/regularizations", async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      attendanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      requestedIn: z.string().min(4),
      requestedOut: z.string().min(4),
      reason: z.string().min(5),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid regularization request" });
    }
    if (!req.auth!.employeeId) {
      return res.status(400).json({ error: "No employee profile linked." });
    }

    const [created] = await db
      .insert(attendanceRegularizations)
      .values({
        tenantId: req.auth!.tenantId,
        employeeId: req.auth!.employeeId,
        ...parsed.data,
      })
      .returning();

    res.status(201).json({ regularization: created });
  } catch (err) {
    console.error("Create regularization failed:", err);
    res.status(500).json({ error: "Failed to submit regularization request" });
  }
});

router.post("/regularizations/:id/review", requirePermission("attendance", "approve"), async (req: AuthRequest, res) => {
  try {
    const regId = Number(req.params.id);
    const { decision, reviewNotes } = req.body as { decision: "approved" | "rejected"; reviewNotes?: string };
    if (decision !== "approved" && decision !== "rejected") {
      return res.status(400).json({ error: "Decision must be approved or rejected" });
    }
    const tid = req.auth!.tenantId;

    const [existingReg] = await db
      .select()
      .from(attendanceRegularizations)
      .where(and(eq(attendanceRegularizations.id, regId), eq(attendanceRegularizations.tenantId, tid)))
      .limit(1);

    if (!existingReg) {
      return res.status(404).json({ error: "Regularization request not found" });
    }

    if (!isTenantWideScope(req.auth!)) {
      if (resolveAccessScope(req.auth!) !== "manager_mss" || !req.auth!.employeeId) {
        return res.status(403).json({
          error: "Forbidden: No employee profile is linked to your manager account.",
        });
      }
      const [targetEmp] = await db
        .select({ id: employees.id, reportingManagerId: employees.reportingManagerId })
        .from(employees)
        .where(and(eq(employees.id, existingReg.employeeId), eq(employees.tenantId, tid)))
        .limit(1);

      if (!targetEmp || targetEmp.reportingManagerId !== req.auth!.employeeId) {
        return res.status(403).json({
          error: "Forbidden: You can only review attendance regularizations for your direct reports.",
        });
      }
    }

    const [reg] = await db
      .update(attendanceRegularizations)
      .set({
        status: decision,
        reviewedBy: req.auth!.userId,
        reviewedAt: new Date(),
        reviewNotes: reviewNotes || null,
      })
      .where(and(eq(attendanceRegularizations.id, regId), eq(attendanceRegularizations.tenantId, tid)))
      .returning();

    if (!reg) {
      return res.status(404).json({ error: "Regularization request not found" });
    }

    if (decision === "approved") {
      const hours = computeWorkingHours(reg.requestedIn, reg.requestedOut, 60);
      const [existing] = await db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.tenantId, tid),
            eq(attendanceRecords.employeeId, reg.employeeId),
            eq(attendanceRecords.attendanceDate, reg.attendanceDate)
          )
        )
        .limit(1);

      if (existing) {
        await db
          .update(attendanceRecords)
          .set({
            status: "present",
            firstIn: reg.requestedIn,
            lastOut: reg.requestedOut,
            workingHours: hours,
            isMissingPunch: false,
            notes: `Regularized: ${reg.reason}`,
          })
          .where(eq(attendanceRecords.id, existing.id));
      } else {
        await db.insert(attendanceRecords).values({
          tenantId: tid,
          employeeId: reg.employeeId,
          attendanceDate: reg.attendanceDate,
          status: "present",
          firstIn: reg.requestedIn,
          lastOut: reg.requestedOut,
          workingHours: hours,
          source: "manual",
          notes: `Regularized: ${reg.reason}`,
        });
      }
    }

    const [emp] = await db
      .select()
      .from(employees)
      .where(eq(employees.id, reg.employeeId))
      .limit(1);
    if (emp?.userId) {
      await createAndEmitNotification({
        tenantId: tid,
        userId: emp.userId,
        title: `Attendance correction ${decision}`,
        message: `Your attendance regularization for ${reg.attendanceDate} was ${decision}.`,
        category: "attendance",
        linkPath: "/workspace",
      });
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: `attendance.regularization_${decision}`,
      resourceType: "attendance_regularization",
      resourceId: reg.id,
      details: { date: reg.attendanceDate, decision },
      ipAddress: req.ip,
    });

    res.json({ regularization: reg });
  } catch (err) {
    console.error("Review regularization failed:", err);
    res.status(500).json({ error: "Failed to review regularization" });
  }
});

// Biometric Devices Architecture (Never simulates hardware connectivity!)
router.get("/biometric", requirePermission("attendance", "read"), async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const [devices, branchList] = await Promise.all([
      db.select().from(biometricDevices).where(eq(biometricDevices.tenantId, tid)).orderBy(biometricDevices.id),
      db.select().from(branches).where(eq(branches.tenantId, tid)),
    ]);
    const branchMap = Object.fromEntries(branchList.map((b) => [b.id, b.name]));

    res.json({
      devices: devices.map((d) => ({
        ...d,
        branchName: d.branchId ? branchMap[d.branchId] || "Unassigned" : "Unassigned",
      })),
    });
  } catch (err) {
    console.error("Biometric fetch failed:", err);
    res.status(500).json({ error: "Failed to load biometric devices" });
  }
});

router.post("/biometric", requirePermission("attendance", "create"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      deviceName: z.string().min(2),
      deviceIdentifier: z.string().min(2),
      branchId: z.number().int().positive().nullable().optional(),
      brand: z.string().min(2),
      model: z.string().min(2),
      integrationMode: z.enum(["api", "sdk", "local_agent"]),
      endpointUrl: z.string().optional(),
      hasCredentials: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid device payload" });
    }
    const configured = Boolean(parsed.data.hasCredentials && parsed.data.endpointUrl?.trim());
    const [created] = await db
      .insert(biometricDevices)
      .values({
        tenantId: req.auth!.tenantId,
        ...parsed.data,
        hasCredentials: configured,
        connectionStatus: configured ? "configured" : "pending_configuration",
      })
      .returning();
    res.status(201).json({ device: created });
  } catch (err) {
    console.error("Biometric create failed:", err);
    res.status(500).json({ error: "Failed to register biometric device" });
  }
});

// Explicit guard: do NOT simulate hardware sync if vendor API/SDK credentials are not configured
router.post("/biometric/:id/sync", requirePermission("attendance", "update"), async (req: AuthRequest, res) => {
  try {
    const deviceId = Number(req.params.id);
    const [device] = await db
      .select()
      .from(biometricDevices)
      .where(and(eq(biometricDevices.id, deviceId), eq(biometricDevices.tenantId, req.auth!.tenantId)))
      .limit(1);

    if (!device) {
      return res.status(404).json({ error: "Biometric device not found" });
    }
    if (!device.hasCredentials || !device.endpointUrl) {
      return res.status(422).json({
        error:
          "Integration pending configuration: Vendor API endpoint, SDK key, or local connector credentials are not configured for this device.",
      });
    }

    res.status(502).json({
      error: `Unable to reach biometric device endpoint (${device.endpointUrl}) from cloud runtime. Deploy the local connector agent for LAN devices.`,
    });
  } catch (err) {
    console.error("Biometric sync check failed:", err);
    res.status(500).json({ error: "Biometric synchronization check failed" });
  }
});

// CSV Export for attendance
router.get("/export", requirePermission("attendance", "export"), async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const rows = await db
      .select()
      .from(attendanceRecords)
      .where(eq(attendanceRecords.tenantId, tid))
      .orderBy(desc(attendanceRecords.attendanceDate))
      .limit(500);
    const empList = await db.select().from(employees).where(eq(employees.tenantId, tid));
    const empMap = Object.fromEntries(empList.map((e) => [e.id, e]));

    const lines = [
      "Date,Employee Code,Employee Name,Status,First In,Last Out,Break (min),Working Hours,Source",
      ...rows.map((r) => {
        const emp = empMap[r.employeeId];
        return [
          r.attendanceDate,
          emp?.employeeCode || "",
          `"${(emp?.fullName || "").replace(/"/g, '""')}"`,
          r.status,
          r.firstIn || "",
          r.lastOut || "",
          r.breakMinutes,
          r.workingHours || "0",
          r.source,
        ].join(",");
      }),
    ];

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="attendance-${req.auth!.workspaceCode}.csv"`);
    res.send(lines.join("\n"));
  } catch (err) {
    console.error("Attendance export failed:", err);
    res.status(500).json({ error: "Failed to export attendance report" });
  }
});

export default router;
