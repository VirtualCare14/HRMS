import { Router } from "express";
import { and, asc, desc, eq, gte, inArray, lte } from "../../db/query.ts";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  departments,
  employees,
  rosterAssignments,
  shiftChangeRequests,
  shifts,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  requireAuth,
  requirePermission,
} from "../middleware/auth.ts";
import { createAndEmitNotification, recordAuditLog } from "../services/realtime.ts";

const router = Router();
router.use(requireAuth);

// List shifts & roster assignments
router.get("/", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const today = new Date().toISOString().slice(0, 10);
    const startDate = String(req.query.startDate || today);
    const endDate = String(req.query.endDate || today);
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : null;

    const [shiftList, rosterList, empList, deptList, changeReqs] = await Promise.all([
      db.select().from(shifts).where(eq(shifts.tenantId, tid)).orderBy(asc(shifts.id)),
      db
        .select()
        .from(rosterAssignments)
        .where(
          and(
            eq(rosterAssignments.tenantId, tid),
            gte(rosterAssignments.rosterDate, startDate),
            lte(rosterAssignments.rosterDate, endDate)
          )
        )
        .orderBy(asc(rosterAssignments.rosterDate)),
      db.select().from(employees).where(eq(employees.tenantId, tid)).orderBy(asc(employees.employeeCode)),
      db.select().from(departments).where(eq(departments.tenantId, tid)),
      db
        .select()
        .from(shiftChangeRequests)
        .where(eq(shiftChangeRequests.tenantId, tid))
        .orderBy(desc(shiftChangeRequests.createdAt)),
    ]);

    const empMap = Object.fromEntries(empList.map((e) => [e.id, e]));
    const shiftMap = Object.fromEntries(shiftList.map((s) => [s.id, s]));
    const deptMap = Object.fromEntries(deptList.map((d) => [d.id, d.name]));

    const filteredEmployees = departmentId
      ? empList.filter((e) => e.departmentId === departmentId)
      : empList;

    res.json({
      shifts: shiftList,
      roster: rosterList.map((r) => ({
        ...r,
        shiftName: shiftMap[r.shiftId]?.name || "Shift",
        shiftCode: shiftMap[r.shiftId]?.code || "",
        startTime: shiftMap[r.shiftId]?.startTime || "",
        endTime: shiftMap[r.shiftId]?.endTime || "",
      })),
      employees: filteredEmployees.map((e) => ({
        ...e,
        departmentName: e.departmentId ? deptMap[e.departmentId] || "—" : "—",
      })),
      departments: deptList,
      changeRequests: changeReqs.map((c) => ({
        ...c,
        employeeName: empMap[c.employeeId]?.fullName || "Employee",
        employeeCode: empMap[c.employeeId]?.employeeCode || "",
        avatarUrl: empMap[c.employeeId]?.avatarUrl || null,
        currentShiftName: c.currentShiftId ? shiftMap[c.currentShiftId]?.name || "Unassigned" : "Unassigned",
        requestedShiftName: shiftMap[c.requestedShiftId]?.name || "Requested Shift",
      })),
    });
  } catch (err) {
    console.error("Failed to fetch shifts & roster:", err);
    res.status(500).json({ error: "Failed to load shifts and roster" });
  }
});

// Create shift
router.post("/", requirePermission("shifts", "create"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2),
      shiftType: z.enum(["fixed", "rotational", "flexible"]).default("fixed"),
      startTime: z.string().regex(/^\d{2}:\d{2}$/),
      endTime: z.string().regex(/^\d{2}:\d{2}$/),
      breakMinutes: z.number().int().min(0).default(60),
      graceMinutes: z.number().int().min(0).default(15),
      lateAfterMinutes: z.number().int().min(0).default(15),
      earlyDepartureMinutes: z.number().int().min(0).default(15),
      isOvernight: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid shift payload" });
    }

    const [created] = await db
      .insert(shifts)
      .values({
        tenantId: req.auth!.tenantId,
        ...parsed.data,
      })
      .returning();

    res.status(201).json({ shift: created });
  } catch (err) {
    console.error("Create shift failed:", err);
    res.status(500).json({ error: "Failed to create shift" });
  }
});

// Assign / Bulk assign shift to roster
router.post("/assign", requirePermission("shifts", "create"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      employeeIds: z.array(z.number().int().positive()).min(1),
      shiftId: z.number().int().positive(),
      dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid roster assignment" });
    }
    const tid = req.auth!.tenantId;

    // Remove existing assignments on those dates for those employees, then insert cleanly
    await db
      .delete(rosterAssignments)
      .where(
        and(
          eq(rosterAssignments.tenantId, tid),
          inArray(rosterAssignments.employeeId, parsed.data.employeeIds),
          inArray(rosterAssignments.rosterDate, parsed.data.dates)
        )
      );

    const rows = [];
    for (const empId of parsed.data.employeeIds) {
      for (const dt of parsed.data.dates) {
        rows.push({
          tenantId: tid,
          employeeId: empId,
          shiftId: parsed.data.shiftId,
          rosterDate: dt,
          status: "scheduled",
        });
      }
    }
    await db.insert(rosterAssignments).values(rows);

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "shift.roster_assigned",
      resourceType: "roster",
      details: { employees: parsed.data.employeeIds.length, dates: parsed.data.dates.length },
      ipAddress: req.ip,
    });

    res.status(201).json({ assignedCount: rows.length });
  } catch (err) {
    console.error("Roster assign failed:", err);
    res.status(500).json({ error: "Failed to assign shift roster" });
  }
});

// Employee shift change request
router.post("/change-requests", async (req: AuthRequest, res) => {
  try {
    if (!req.auth!.employeeId) {
      return res.status(400).json({ error: "No employee profile linked." });
    }
    const schema = z.object({
      currentShiftId: z.number().int().positive().nullable().optional(),
      requestedShiftId: z.number().int().positive(),
      effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reason: z.string().min(5),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid shift request" });
    }

    const [created] = await db
      .insert(shiftChangeRequests)
      .values({
        tenantId: req.auth!.tenantId,
        employeeId: req.auth!.employeeId,
        currentShiftId: parsed.data.currentShiftId || null,
        requestedShiftId: parsed.data.requestedShiftId,
        effectiveDate: parsed.data.effectiveDate,
        reason: parsed.data.reason,
      })
      .returning();

    res.status(201).json({ request: created });
  } catch (err) {
    console.error("Shift change request failed:", err);
    res.status(500).json({ error: "Failed to submit shift change request" });
  }
});

// Review shift change request
router.post("/change-requests/:id/review", requirePermission("shifts", "approve"), async (req: AuthRequest, res) => {
  try {
    const reqId = Number(req.params.id);
    const { decision, reviewNotes } = req.body as { decision: "approved" | "rejected"; reviewNotes?: string };
    const tid = req.auth!.tenantId;

    const [updated] = await db
      .update(shiftChangeRequests)
      .set({
        status: decision,
        reviewedBy: req.auth!.userId,
        reviewedAt: new Date(),
        reviewNotes: reviewNotes || null,
      })
      .where(and(eq(shiftChangeRequests.id, reqId), eq(shiftChangeRequests.tenantId, tid)))
      .returning();

    if (!updated) {
      return res.status(404).json({ error: "Shift change request not found" });
    }

    if (decision === "approved") {
      await db
        .delete(rosterAssignments)
        .where(
          and(
            eq(rosterAssignments.tenantId, tid),
            eq(rosterAssignments.employeeId, updated.employeeId),
            eq(rosterAssignments.rosterDate, updated.effectiveDate)
          )
        );
      await db.insert(rosterAssignments).values({
        tenantId: tid,
        employeeId: updated.employeeId,
        shiftId: updated.requestedShiftId,
        rosterDate: updated.effectiveDate,
        status: "scheduled",
        notes: "Updated via approved shift change",
      });
    }

    const [emp] = await db
      .select()
      .from(employees)
      .where(eq(employees.id, updated.employeeId))
      .limit(1);
    if (emp?.userId) {
      await createAndEmitNotification({
        tenantId: tid,
        userId: emp.userId,
        title: `Shift change ${decision}`,
        message: `Your shift change request for ${updated.effectiveDate} was ${decision}.`,
        category: "shift",
        linkPath: "/workspace",
      });
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: `shift.change_${decision}`,
      resourceType: "shift_change_request",
      resourceId: updated.id,
      details: { effectiveDate: updated.effectiveDate, decision },
      ipAddress: req.ip,
    });

    res.json({ request: updated });
  } catch (err) {
    console.error("Review shift change failed:", err);
    res.status(500).json({ error: "Failed to review shift change request" });
  }
});

export default router;
