import { Router } from "express";
import { and, asc, desc, eq, gte, inArray, lte } from "drizzle-orm";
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
  isTenantWideScope,
  requireAuth,
  requirePermission,
  resolveAccessScope,
  resolveAllowedBranchIds,
} from "../middleware/auth.ts";
import { createAndEmitNotification, recordAuditLog } from "../services/realtime.ts";
import { detectShiftConflicts, parsePositiveInt } from "../services/domainLogic.ts";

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

    const scope = resolveAccessScope(req.auth!);
    const tenantWide = isTenantWideScope(req.auth!);
    const isBranchMgr = req.auth!.isBranchScoped;
    const allowedBranchIds = resolveAllowedBranchIds(req.auth!);
    const managerScoped = scope === "manager_mss" && !isBranchMgr;
    const managerEmpId = req.auth!.employeeId;

    const scopedEmployees =
      allowedBranchIds !== null
        ? empList.filter((e) => e.branchId !== null && allowedBranchIds.includes(e.branchId))
        : tenantWide
        ? empList
        : managerEmpId
        ? empList.filter(
            (e) =>
              e.id === managerEmpId ||
              (managerScoped && e.reportingManagerId === managerEmpId)
          )
        : [];
    const allowedEmpIds =
      allowedBranchIds === null && tenantWide ? null : new Set(scopedEmployees.map((e) => e.id));

    const filteredEmployees = departmentId
      ? scopedEmployees.filter((e) => e.departmentId === departmentId)
      : scopedEmployees;
    const visibleRoster = allowedEmpIds
      ? rosterList.filter((r) => allowedEmpIds.has(r.employeeId))
      : rosterList;
    const visibleChangeReqs = allowedEmpIds
      ? changeReqs.filter((c) => allowedEmpIds.has(c.employeeId))
      : changeReqs;

    res.json({
      shifts: shiftList,
      roster: visibleRoster.map((r) => ({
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
      changeRequests: visibleChangeReqs.map((c) => ({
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

    // Validate shift and all target employees belong to this tenant
    const [targetShift] = await db
      .select()
      .from(shifts)
      .where(and(eq(shifts.id, parsed.data.shiftId), eq(shifts.tenantId, tid)))
      .limit(1);
    if (!targetShift) {
      return res.status(404).json({ error: "Shift not found in this workspace." });
    }

    const uniqueEmpIds = Array.from(new Set(parsed.data.employeeIds));
    const uniqueDates = Array.from(new Set(parsed.data.dates)).sort();
    const validEmps = await db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.tenantId, tid), inArray(employees.id, uniqueEmpIds)));
    if (validEmps.length !== uniqueEmpIds.length) {
      return res.status(400).json({ error: "One or more selected employees do not belong to this workspace." });
    }

    const rows: Array<{
      tenantId: number;
      employeeId: number;
      shiftId: number;
      rosterDate: string;
      status: string;
    }> = [];
    for (const empId of uniqueEmpIds) {
      for (const dt of uniqueDates) {
        rows.push({
          tenantId: tid,
          employeeId: empId,
          shiftId: parsed.data.shiftId,
          rosterDate: dt,
          status: "scheduled",
        });
      }
    }

    const warnings = await db.transaction(async (tx) => {
      await tx
        .delete(rosterAssignments)
        .where(
          and(
            eq(rosterAssignments.tenantId, tid),
            inArray(rosterAssignments.employeeId, uniqueEmpIds),
            inArray(rosterAssignments.rosterDate, uniqueDates)
          )
        );

      await tx.insert(rosterAssignments).values(rows);

      // Compute rest-gap conflict warnings across adjacent dates
      const minDate = new Date(`${uniqueDates[0]}T00:00:00Z`);
      minDate.setUTCDate(minDate.getUTCDate() - 1);
      const maxDate = new Date(`${uniqueDates[uniqueDates.length - 1]}T00:00:00Z`);
      maxDate.setUTCDate(maxDate.getUTCDate() + 1);

      const [surroundingRoster, allShifts] = await Promise.all([
        tx
          .select({
            employeeId: rosterAssignments.employeeId,
            rosterDate: rosterAssignments.rosterDate,
            shiftId: rosterAssignments.shiftId,
          })
          .from(rosterAssignments)
          .where(
            and(
              eq(rosterAssignments.tenantId, tid),
              inArray(rosterAssignments.employeeId, uniqueEmpIds),
              gte(rosterAssignments.rosterDate, minDate.toISOString().slice(0, 10)),
              lte(rosterAssignments.rosterDate, maxDate.toISOString().slice(0, 10))
            )
          ),
        tx.select().from(shifts).where(eq(shifts.tenantId, tid)),
      ]);

      const shiftsById = new Map(
        allShifts.map((s) => [s.id, { startTime: s.startTime, endTime: s.endTime, name: s.name }])
      );
      return detectShiftConflicts({
        assignments: surroundingRoster,
        shiftsById,
        minRestHours: 11,
      });
    });

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "shift.roster_assigned",
      resourceType: "roster",
      details: {
        employees: uniqueEmpIds.length,
        dates: uniqueDates.length,
        conflictWarnings: warnings.length,
      },
      ipAddress: req.ip,
    });

    res.status(201).json({ assignedCount: rows.length, warnings });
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

    const tid = req.auth!.tenantId;
    const [reqShift] = await db
      .select({ id: shifts.id })
      .from(shifts)
      .where(and(eq(shifts.id, parsed.data.requestedShiftId), eq(shifts.tenantId, tid)))
      .limit(1);
    if (!reqShift) {
      return res.status(404).json({ error: "Requested shift not found in this workspace." });
    }
    if (parsed.data.currentShiftId) {
      const [curShift] = await db
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(eq(shifts.id, parsed.data.currentShiftId), eq(shifts.tenantId, tid)))
        .limit(1);
      if (!curShift) {
        return res.status(400).json({ error: "Current shift not found in this workspace." });
      }
    }

    const [created] = await db
      .insert(shiftChangeRequests)
      .values({
        tenantId: tid,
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
    const reqId = parsePositiveInt(req.params.id);
    if (!reqId) {
      return res.status(400).json({ error: "Invalid shift change request ID." });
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

    const [existingReq] = await db
      .select()
      .from(shiftChangeRequests)
      .where(and(eq(shiftChangeRequests.id, reqId), eq(shiftChangeRequests.tenantId, tid)))
      .limit(1);
    if (!existingReq) {
      return res.status(404).json({ error: "Shift change request not found" });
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
        .where(and(eq(employees.id, existingReq.employeeId), eq(employees.tenantId, tid)))
        .limit(1);
      if (!targetEmp || targetEmp.reportingManagerId !== req.auth!.employeeId) {
        return res.status(403).json({
          error: "Forbidden: You can only review shift requests for your direct reports.",
        });
      }
    }

    const updated = await db.transaction(async (tx) => {
      const [nextReq] = await tx
        .update(shiftChangeRequests)
        .set({
          status: decision,
          reviewedBy: req.auth!.userId,
          reviewedAt: new Date(),
          reviewNotes: reviewNotes?.trim() || null,
        })
        .where(
          and(
            eq(shiftChangeRequests.id, reqId),
            eq(shiftChangeRequests.tenantId, tid),
            eq(shiftChangeRequests.status, "pending")
          )
        )
        .returning();

      if (!nextReq) return null;

      if (decision === "approved") {
        await tx
          .delete(rosterAssignments)
          .where(
            and(
              eq(rosterAssignments.tenantId, tid),
              eq(rosterAssignments.employeeId, nextReq.employeeId),
              eq(rosterAssignments.rosterDate, nextReq.effectiveDate)
            )
          );
        await tx.insert(rosterAssignments).values({
          tenantId: tid,
          employeeId: nextReq.employeeId,
          shiftId: nextReq.requestedShiftId,
          rosterDate: nextReq.effectiveDate,
          status: "scheduled",
          notes: "Updated via approved shift change",
        });
      }
      return nextReq;
    });

    if (!updated) {
      return res.status(409).json({ error: "Shift change request has already been processed." });
    }

    const [emp] = await db
      .select()
      .from(employees)
      .where(and(eq(employees.id, updated.employeeId), eq(employees.tenantId, tid)))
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
