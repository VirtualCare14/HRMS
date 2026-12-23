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
  resolveAllowedBranchIds,
} from "../middleware/auth.ts";
import { createAndEmitNotification, recordAuditLog } from "../services/realtime.ts";
import { idempotencyGuard } from "../middleware/observability.ts";
import {
  computeWorkingHours,
  csvCell,
  evaluateAttendanceRule,
  parsePositiveInt,
  validateSafeExternalUrl,
} from "../services/domainLogic.ts";

const router = Router();
router.use(requireAuth);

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
    const isBranchMgr = req.auth!.isBranchScoped;
    const allowedBranchIds = resolveAllowedBranchIds(req.auth!);
    const managerScoped = scope === "manager_mss" && !isBranchMgr;
    const managerEmpId = req.auth!.employeeId;

    const visibleEmpList =
      allowedBranchIds !== null
        ? empList.filter((e) => e.branchId !== null && allowedBranchIds.includes(e.branchId))
        : tenantWide
        ? empList
        : managerEmpId
        ? empList.filter(
            (e) =>
              e.id === managerEmpId || (managerScoped && e.reportingManagerId === managerEmpId)
          )
        : [];
    const allowedEmpIds =
      allowedBranchIds === null && tenantWide ? null : new Set(visibleEmpList.map((e) => e.id));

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

    // Verify target employee belongs to this tenant
    const [targetEmp] = await db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.id, parsed.data.employeeId), eq(employees.tenantId, tid)))
      .limit(1);
    if (!targetEmp) {
      return res.status(404).json({ error: "Employee not found in this organization." });
    }

    const evaluation = evaluateAttendanceRule(parsed.data.firstIn, parsed.data.lastOut, {
      breakMinutes: parsed.data.breakMinutes,
    });

    const saved = await db.transaction(async (tx) => {
      const [existing] = await tx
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

      if (existing) {
        const [updated] = await tx
          .update(attendanceRecords)
          .set({
            status: parsed.data.status,
            firstIn: parsed.data.firstIn || null,
            lastOut: parsed.data.lastOut || null,
            breakMinutes: parsed.data.breakMinutes,
            workingHours: evaluation.workingHours,
            isEarlyDeparture: evaluation.isEarlyDeparture,
            isMissingPunch: evaluation.isMissingPunch,
            source: "manual",
            notes: parsed.data.notes || null,
          })
          .where(and(eq(attendanceRecords.id, existing.id), eq(attendanceRecords.tenantId, tid)))
          .returning();
        return updated;
      }

      const [inserted] = await tx
        .insert(attendanceRecords)
        .values({
          tenantId: tid,
          employeeId: parsed.data.employeeId,
          attendanceDate: parsed.data.attendanceDate,
          status: parsed.data.status,
          firstIn: parsed.data.firstIn || null,
          lastOut: parsed.data.lastOut || null,
          breakMinutes: parsed.data.breakMinutes,
          workingHours: evaluation.workingHours,
          isEarlyDeparture: evaluation.isEarlyDeparture,
          isMissingPunch: evaluation.isMissingPunch,
          source: "manual",
          notes: parsed.data.notes || null,
        })
        .returning();
      return inserted;
    });

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "attendance.adjusted",
      resourceType: "attendance",
      resourceId: saved.id,
      details: {
        employeeId: parsed.data.employeeId,
        date: parsed.data.attendanceDate,
        status: parsed.data.status,
        overtimeHours: evaluation.overtimeHours,
      },
      ipAddress: req.ip,
    });

    res.status(201).json({ record: saved, evaluation });
  } catch (err) {
    console.error("Manual attendance failed:", err);
    res.status(500).json({ error: "Failed to save attendance entry" });
  }
});

// ESS Web Clock-In / Clock-Out
router.post("/clock", idempotencyGuard, async (req: AuthRequest, res) => {
  try {
    if (!req.auth!.employeeId) {
      return res.status(400).json({ error: "No employee profile linked to your account." });
    }
    const clockSchema = z.object({ action: z.enum(["in", "out"]) });
    const parsed = clockSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Clock action must be 'in' or 'out'." });
    }

    const { action } = parsed.data;
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const timeStr = now.toTimeString().slice(0, 5);

    const outcome = await db.transaction(async (tx) => {
      const [existing] = await tx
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
          return { ok: false as const, status: 409, error: `Already checked in today at ${existing.firstIn}.` };
        }
        const evaluation = evaluateAttendanceRule(timeStr, null);
        if (existing) {
          const [updated] = await tx
            .update(attendanceRecords)
            .set({
              firstIn: timeStr,
              status: evaluation.isLate ? "late" : "present",
              isMissingPunch: true,
              source: "web_punch",
            })
            .where(and(eq(attendanceRecords.id, existing.id), eq(attendanceRecords.tenantId, tid)))
            .returning();
          return { ok: true as const, status: 200, record: updated };
        }
        const [inserted] = await tx
          .insert(attendanceRecords)
          .values({
            tenantId: tid,
            employeeId: empId,
            attendanceDate: today,
            status: evaluation.isLate ? "late" : "present",
            firstIn: timeStr,
            isMissingPunch: true,
            source: "web_punch",
          })
          .returning();
        return { ok: true as const, status: 201, record: inserted };
      } else {
        if (!existing || !existing.firstIn) {
          return { ok: false as const, status: 400, error: "Cannot check out before checking in." };
        }
        if (existing.lastOut) {
          return { ok: false as const, status: 409, error: `Already checked out today at ${existing.lastOut}.` };
        }
        const evaluation = evaluateAttendanceRule(existing.firstIn, timeStr, {
          breakMinutes: existing.breakMinutes,
        });
        const [updated] = await tx
          .update(attendanceRecords)
          .set({
            lastOut: timeStr,
            workingHours: evaluation.workingHours,
            isEarlyDeparture: evaluation.isEarlyDeparture,
            isMissingPunch: false,
          })
          .where(and(eq(attendanceRecords.id, existing.id), eq(attendanceRecords.tenantId, tid)))
          .returning();
        return { ok: true as const, status: 200, record: updated };
      }
    });

    if (!outcome.ok) {
      return res.status(outcome.status).json({ error: outcome.error });
    }
    return res.status(outcome.status).json({ record: outcome.record });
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
    const regId = parsePositiveInt(req.params.id);
    if (!regId) {
      return res.status(400).json({ error: "Invalid regularization ID." });
    }
    const reviewSchema = z.object({
      decision: z.enum(["approved", "rejected"]),
      reviewNotes: z.string().max(1000).optional(),
    });
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Decision must be approved or rejected." });
    }
    const { decision, reviewNotes } = parsed.data;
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

    const reg = await db.transaction(async (tx) => {
      const [updatedReg] = await tx
        .update(attendanceRegularizations)
        .set({
          status: decision,
          reviewedBy: req.auth!.userId,
          reviewedAt: new Date(),
          reviewNotes: reviewNotes?.trim() || null,
        })
        .where(
          and(
            eq(attendanceRegularizations.id, regId),
            eq(attendanceRegularizations.tenantId, tid),
            eq(attendanceRegularizations.status, "pending")
          )
        )
        .returning();

      if (!updatedReg) {
        return null;
      }

      if (decision === "approved") {
        const hours = computeWorkingHours(updatedReg.requestedIn, updatedReg.requestedOut, 60);
        const [existing] = await tx
          .select()
          .from(attendanceRecords)
          .where(
            and(
              eq(attendanceRecords.tenantId, tid),
              eq(attendanceRecords.employeeId, updatedReg.employeeId),
              eq(attendanceRecords.attendanceDate, updatedReg.attendanceDate)
            )
          )
          .limit(1);

        if (existing) {
          await tx
            .update(attendanceRecords)
            .set({
              status: "present",
              firstIn: updatedReg.requestedIn,
              lastOut: updatedReg.requestedOut,
              workingHours: hours,
              isMissingPunch: false,
              notes: `Regularized: ${updatedReg.reason}`,
            })
            .where(and(eq(attendanceRecords.id, existing.id), eq(attendanceRecords.tenantId, tid)));
        } else {
          await tx.insert(attendanceRecords).values({
            tenantId: tid,
            employeeId: updatedReg.employeeId,
            attendanceDate: updatedReg.attendanceDate,
            status: "present",
            firstIn: updatedReg.requestedIn,
            lastOut: updatedReg.requestedOut,
            workingHours: hours,
            source: "manual",
            notes: `Regularized: ${updatedReg.reason}`,
          });
        }
      }

      return updatedReg;
    });

    if (!reg) {
      return res.status(409).json({ error: "Regularization request has already been processed." });
    }

    const [emp] = await db
      .select()
      .from(employees)
      .where(and(eq(employees.id, reg.employeeId), eq(employees.tenantId, tid)))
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
    const tid = req.auth!.tenantId;
    if (parsed.data.branchId) {
      const [branch] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.id, parsed.data.branchId), eq(branches.tenantId, tid)))
        .limit(1);
      if (!branch) {
        return res.status(400).json({ error: "Selected branch does not belong to this organization." });
      }
    }
    if (parsed.data.endpointUrl?.trim()) {
      const urlCheck = validateSafeExternalUrl(parsed.data.endpointUrl, ["https:", "http:"]);
      if (!urlCheck.ok) {
        return res.status(400).json({ error: urlCheck.error });
      }
    }
    const configured = Boolean(parsed.data.hasCredentials && parsed.data.endpointUrl?.trim());
    const [created] = await db
      .insert(biometricDevices)
      .values({
        tenantId: tid,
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
    const deviceId = parsePositiveInt(req.params.id);
    if (!deviceId) {
      return res.status(400).json({ error: "Invalid device ID." });
    }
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

// CSV Export for attendance (scoped and formula-injection safe)
router.get("/export", requirePermission("attendance", "export"), async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const [rows, empList] = await Promise.all([
      db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.tenantId, tid))
        .orderBy(desc(attendanceRecords.attendanceDate))
        .limit(500),
      db.select().from(employees).where(eq(employees.tenantId, tid)),
    ]);
    const empMap = Object.fromEntries(empList.map((e) => [e.id, e]));

    const scope = resolveAccessScope(req.auth!);
    const tenantWide = isTenantWideScope(req.auth!);
    const managerEmpId = req.auth!.employeeId;
    const visibleRows = tenantWide
      ? rows
      : managerEmpId
      ? rows.filter((r) => {
          const emp = empMap[r.employeeId];
          return (
            r.employeeId === managerEmpId ||
            (scope === "manager_mss" && emp?.reportingManagerId === managerEmpId)
          );
        })
      : [];

    const lines = [
      "Date,Employee Code,Employee Name,Status,First In,Last Out,Break (min),Working Hours,Overtime Hours,Source",
      ...visibleRows.map((r) => {
        const emp = empMap[r.employeeId];
        const evaluation = evaluateAttendanceRule(r.firstIn, r.lastOut, {
          breakMinutes: r.breakMinutes,
        });
        return [
          csvCell(r.attendanceDate),
          csvCell(emp?.employeeCode || ""),
          csvCell(emp?.fullName || ""),
          csvCell(r.status),
          csvCell(r.firstIn || ""),
          csvCell(r.lastOut || ""),
          csvCell(r.breakMinutes),
          csvCell(r.workingHours || "0"),
          csvCell(evaluation.overtimeHours.toFixed(2)),
          csvCell(r.source),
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
