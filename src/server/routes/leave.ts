import { Router } from "express";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  departments,
  employees,
  leaveBalances,
  leaveRequests,
  leaveTypes,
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

function countLeaveDays(startDate: string, endDate: string, isHalfDay: boolean): number {
  if (isHalfDay) return 0.5;
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (end < start) return 0;
  const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, diffDays);
}

export async function ensureDefaultLeaveTypes(tenantId: number, empList: Array<{ id: number }>) {
  const existing = await db
    .select()
    .from(leaveTypes)
    .where(eq(leaveTypes.tenantId, tenantId))
    .orderBy(asc(leaveTypes.id));
  if (existing.length > 0) return existing;

  const created = await db
    .insert(leaveTypes)
    .values([
      {
        tenantId,
        name: "Annual Leave",
        code: "AL",
        annualAllocation: "18.0",
        monthlyAccrual: "1.5",
        carryForwardLimit: "5.0",
        allowHalfDay: true,
        isPaid: true,
        requiresDocument: false,
        description: "Standard paid annual vacation leave",
      },
      {
        tenantId,
        name: "Sick Leave",
        code: "SL",
        annualAllocation: "10.0",
        monthlyAccrual: "0.0",
        carryForwardLimit: "0.0",
        allowHalfDay: true,
        isPaid: true,
        requiresDocument: false,
        description: "Medical & wellness recovery leave",
      },
      {
        tenantId,
        name: "Casual Leave",
        code: "CL",
        annualAllocation: "6.0",
        monthlyAccrual: "0.5",
        carryForwardLimit: "0.0",
        allowHalfDay: true,
        isPaid: true,
        requiresDocument: false,
        description: "Short-notice personal time off",
      },
    ])
    .returning();

  const year = new Date().getFullYear();
  if (empList.length > 0) {
    await db.insert(leaveBalances).values(
      empList.flatMap((e) =>
        created.map((lt) => ({
          tenantId,
          employeeId: e.id,
          leaveTypeId: lt.id,
          year,
          allocated: lt.annualAllocation,
          carriedForward: "0",
          used: "0",
          pending: "0",
        }))
      )
    );
  }
  return created;
}

// Get leave overview, types, balances, requests
router.get("/", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const [rawTypes, requests, rawBalances, empList, deptList] = await Promise.all([
      db.select().from(leaveTypes).where(eq(leaveTypes.tenantId, tid)).orderBy(asc(leaveTypes.id)),
      db.select().from(leaveRequests).where(eq(leaveRequests.tenantId, tid)).orderBy(desc(leaveRequests.createdAt)),
      db.select().from(leaveBalances).where(eq(leaveBalances.tenantId, tid)),
      db.select().from(employees).where(eq(employees.tenantId, tid)),
      db.select().from(departments).where(eq(departments.tenantId, tid)),
    ]);

    const types = rawTypes.length > 0 ? rawTypes : await ensureDefaultLeaveTypes(tid, empList);
    const balances =
      rawTypes.length > 0
        ? rawBalances
        : await db.select().from(leaveBalances).where(eq(leaveBalances.tenantId, tid));

    const empMap = Object.fromEntries(empList.map((e) => [e.id, e]));
    const typeMap = Object.fromEntries(types.map((t) => [t.id, t]));
    const deptMap = Object.fromEntries(deptList.map((d) => [d.id, d.name]));

    const scope = resolveAccessScope(req.auth!);
    const canViewAll = isTenantWideScope(req.auth!);
    const managerScoped = scope === "manager_mss";
    const managerEmpId = req.auth!.employeeId;

    const visibleRequests = canViewAll
      ? requests
      : managerEmpId
      ? requests.filter((r) => {
          const emp = empMap[r.employeeId];
          return (
            r.employeeId === managerEmpId ||
            (managerScoped && emp?.reportingManagerId === managerEmpId)
          );
        })
      : [];

    const enrichedRequests = visibleRequests.map((r) => {
      const emp = empMap[r.employeeId];
      const lt = typeMap[r.leaveTypeId];
      return {
        ...r,
        employeeName: emp?.fullName || "Employee",
        employeeCode: emp?.employeeCode || "",
        avatarUrl: emp?.avatarUrl || null,
        departmentName: emp?.departmentId ? deptMap[emp.departmentId] || "—" : "—",
        leaveTypeName: lt?.name || "Leave",
        leaveTypeCode: lt?.code || "LV",
      };
    });

    const visibleBalances = canViewAll
      ? balances
      : managerEmpId
      ? balances.filter((b) => {
          const emp = empMap[b.employeeId];
          return (
            b.employeeId === managerEmpId ||
            (managerScoped && emp?.reportingManagerId === managerEmpId)
          );
        })
      : [];

    const enrichedBalances = visibleBalances.map((b) => ({
      ...b,
      employeeName: empMap[b.employeeId]?.fullName || "Employee",
      employeeCode: empMap[b.employeeId]?.employeeCode || "",
      avatarUrl: empMap[b.employeeId]?.avatarUrl || null,
      leaveTypeName: typeMap[b.leaveTypeId]?.name || "Leave",
      leaveTypeCode: typeMap[b.leaveTypeId]?.code || "LV",
      available: Math.max(
        0,
        Number(b.allocated) + Number(b.carriedForward) - Number(b.used) - Number(b.pending)
      ).toFixed(1),
    }));

    res.json({
      leaveTypes: types,
      requests: enrichedRequests,
      balances: enrichedBalances,
      departments: deptList,
      employees: canViewAll
        ? empList.map((e) => ({
            id: e.id,
            fullName: e.fullName,
            employeeCode: e.employeeCode,
            departmentId: e.departmentId,
          }))
        : [],
    });
  } catch (err) {
    console.error("Failed to fetch leave management data:", err);
    res.status(500).json({ error: "Failed to load leave data" });
  }
});

// Create leave type / policy
router.post("/types", requirePermission("leave", "create"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2).max(10),
      annualAllocation: z.number().min(0).default(12),
      monthlyAccrual: z.number().min(0).default(1),
      carryForwardLimit: z.number().min(0).default(0),
      allowHalfDay: z.boolean().default(true),
      isPaid: z.boolean().default(true),
      requiresDocument: z.boolean().default(false),
      description: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid leave policy" });
    }

    const tid = req.auth!.tenantId;
    const [created] = await db
      .insert(leaveTypes)
      .values({
        tenantId: tid,
        name: parsed.data.name,
        code: parsed.data.code.toUpperCase(),
        annualAllocation: parsed.data.annualAllocation.toFixed(1),
        monthlyAccrual: parsed.data.monthlyAccrual.toFixed(2),
        carryForwardLimit: parsed.data.carryForwardLimit.toFixed(1),
        allowHalfDay: parsed.data.allowHalfDay,
        isPaid: parsed.data.isPaid,
        requiresDocument: parsed.data.requiresDocument,
        description: parsed.data.description || "",
      })
      .returning();

    // Seed balances for existing employees
    const empList = await db.select().from(employees).where(eq(employees.tenantId, tid));
    const year = new Date().getFullYear();
    if (empList.length > 0) {
      await db.insert(leaveBalances).values(
        empList.map((e) => ({
          tenantId: tid,
          employeeId: e.id,
          leaveTypeId: created.id,
          year,
          allocated: created.annualAllocation,
          used: "0.0",
          pending: "0.0",
          carriedForward: "0.0",
        }))
      );
    }

    res.status(201).json({ leaveType: created });
  } catch (err) {
    console.error("Create leave type failed:", err);
    res.status(500).json({ error: "Failed to create leave type" });
  }
});

// Apply for leave (ESS or HR on behalf)
router.post("/requests", async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      employeeId: z.number().int().positive().optional(),
      leaveTypeId: z.number().int().positive(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      isHalfDay: z.boolean().default(false),
      halfDayPeriod: z.enum(["first_half", "second_half"]).nullable().optional(),
      reason: z.string().trim().min(2, "Please provide a brief reason (at least 2 characters)."),
      documentName: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid leave application" });
    }

    const tid = req.auth!.tenantId;
    const canApplyForOthers =
      req.auth!.isPlatformAdmin ||
      req.auth!.roleSlug === "org_owner" ||
      req.auth!.roleSlug === "super_admin" ||
      Boolean(req.auth!.permissions?.leave?.create);
    const targetEmployeeId =
      canApplyForOthers && parsed.data.employeeId ? parsed.data.employeeId : req.auth!.employeeId;
    if (!targetEmployeeId) {
      return res.status(400).json({ error: "Please select an employee to submit leave for." });
    }

    const [validLeaveType] = await db
      .select()
      .from(leaveTypes)
      .where(and(eq(leaveTypes.id, parsed.data.leaveTypeId), eq(leaveTypes.tenantId, tid)))
      .limit(1);
    if (!validLeaveType) {
      return res.status(400).json({ error: "Selected leave type is invalid for this workspace." });
    }

    const days = countLeaveDays(parsed.data.startDate, parsed.data.endDate, parsed.data.isHalfDay);
    if (days <= 0) {
      return res.status(400).json({ error: "End date must be on or after start date." });
    }

    const year = new Date().getFullYear();
    const [bal] = await db
      .select()
      .from(leaveBalances)
      .where(
        and(
          eq(leaveBalances.tenantId, tid),
          eq(leaveBalances.employeeId, targetEmployeeId),
          eq(leaveBalances.leaveTypeId, parsed.data.leaveTypeId),
          eq(leaveBalances.year, year)
        )
      )
      .limit(1);

    if (bal) {
      const available =
        Number(bal.allocated) + Number(bal.carriedForward) - Number(bal.used) - Number(bal.pending);
      if (days > available) {
        return res.status(400).json({
          error: `Insufficient leave balance (${available.toFixed(1)} days available, ${days} requested).`,
        });
      }
      await db
        .update(leaveBalances)
        .set({ pending: (Number(bal.pending) + days).toFixed(1) })
        .where(eq(leaveBalances.id, bal.id));
    }

    const [created] = await db
      .insert(leaveRequests)
      .values({
        tenantId: tid,
        employeeId: targetEmployeeId,
        leaveTypeId: parsed.data.leaveTypeId,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        totalDays: days.toFixed(1),
        isHalfDay: parsed.data.isHalfDay,
        halfDayPeriod: parsed.data.isHalfDay ? parsed.data.halfDayPeriod || "first_half" : null,
        reason: parsed.data.reason,
        documentName: parsed.data.documentName || null,
        status: "pending",
      })
      .returning();

    // Notify manager if present
    const [emp] = await db.select().from(employees).where(eq(employees.id, targetEmployeeId)).limit(1);
    if (emp?.reportingManagerId) {
      const [mgr] = await db
        .select()
        .from(employees)
        .where(eq(employees.id, emp.reportingManagerId))
        .limit(1);
      if (mgr?.userId) {
        await createAndEmitNotification({
          tenantId: tid,
          userId: mgr.userId,
          title: "New leave approval request",
          message: `${emp.fullName} requested ${days} day(s) of leave starting ${parsed.data.startDate}.`,
          category: "approval",
          linkPath: "/leave",
        });
      }
    }

    res.status(201).json({ request: created });
  } catch (err) {
    console.error("Leave request failed:", err);
    res.status(500).json({ error: "Failed to submit leave request" });
  }
});

// Approve / Reject leave request
router.post("/requests/:id/review", requirePermission("leave", "approve"), async (req: AuthRequest, res) => {
  try {
    const reqId = Number(req.params.id);
    const { decision, reviewNotes } = req.body as { decision: "approved" | "rejected"; reviewNotes?: string };
    if (decision !== "approved" && decision !== "rejected") {
      return res.status(400).json({ error: "Decision must be approved or rejected" });
    }
    const trimmedNotes = (reviewNotes || "").trim();
    if (decision === "rejected" && trimmedNotes.length < 3) {
      return res.status(400).json({
        error: "Please provide a reason for rejecting this leave request (at least 3 characters).",
      });
    }

    const tid = req.auth!.tenantId;
    const [existing] = await db
      .select()
      .from(leaveRequests)
      .where(and(eq(leaveRequests.id, reqId), eq(leaveRequests.tenantId, tid)))
      .limit(1);

    if (!existing) {
      return res.status(404).json({ error: "Leave request not found" });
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
        .where(and(eq(employees.id, existing.employeeId), eq(employees.tenantId, tid)))
        .limit(1);

      if (!targetEmp || targetEmp.reportingManagerId !== req.auth!.employeeId) {
        return res.status(403).json({
          error: "Forbidden: You can only review leave requests for your direct reports.",
        });
      }
    }

    if (existing.status !== "pending") {
      return res.status(400).json({ error: "Leave request has already been processed." });
    }

    const [updated] = await db
      .update(leaveRequests)
      .set({
        status: decision,
        reviewedBy: req.auth!.userId,
        reviewedAt: new Date(),
        reviewNotes: trimmedNotes || null,
      })
      .where(eq(leaveRequests.id, existing.id))
      .returning();

    const days = Number(existing.totalDays);
    const year = new Date().getFullYear();
    const [bal] = await db
      .select()
      .from(leaveBalances)
      .where(
        and(
          eq(leaveBalances.tenantId, tid),
          eq(leaveBalances.employeeId, existing.employeeId),
          eq(leaveBalances.leaveTypeId, existing.leaveTypeId),
          eq(leaveBalances.year, year)
        )
      )
      .limit(1);

    if (bal) {
      const nextPending = Math.max(0, Number(bal.pending) - days);
      const nextUsed = decision === "approved" ? Number(bal.used) + days : Number(bal.used);
      await db
        .update(leaveBalances)
        .set({
          pending: nextPending.toFixed(1),
          used: nextUsed.toFixed(1),
        })
        .where(eq(leaveBalances.id, bal.id));
    }

    const [emp] = await db.select().from(employees).where(eq(employees.id, existing.employeeId)).limit(1);
    if (emp?.userId) {
      await createAndEmitNotification({
        tenantId: tid,
        userId: emp.userId,
        title: `Leave request ${decision}`,
        message:
          decision === "rejected"
            ? `Your leave from ${existing.startDate} to ${existing.endDate} was rejected. Reason: ${trimmedNotes}`
            : `Your leave from ${existing.startDate} to ${existing.endDate} was ${decision}.`,
        category: "leave",
        linkPath: "/workspace",
      });
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: `leave.${decision}`,
      resourceType: "leave_request",
      resourceId: existing.id,
      details: { employeeId: existing.employeeId, days, decision, reviewNotes: trimmedNotes || null },
      ipAddress: req.ip,
    });

    res.json({ request: updated });
  } catch (err) {
    console.error("Leave review failed:", err);
    res.status(500).json({ error: "Failed to review leave request" });
  }
});

// Cancel own pending leave request
router.post("/requests/:id/cancel", async (req: AuthRequest, res) => {
  try {
    const reqId = Number(req.params.id);
    const tid = req.auth!.tenantId;
    const [existing] = await db
      .select()
      .from(leaveRequests)
      .where(and(eq(leaveRequests.id, reqId), eq(leaveRequests.tenantId, tid)))
      .limit(1);

    if (!existing) {
      return res.status(404).json({ error: "Leave request not found" });
    }
    if (
      existing.employeeId !== req.auth!.employeeId &&
      !req.auth!.permissions?.leave?.update &&
      !req.auth!.isPlatformAdmin &&
      req.auth!.roleSlug !== "org_owner" &&
      req.auth!.roleSlug !== "super_admin"
    ) {
      return res.status(403).json({ error: "Forbidden" });
    }
    if (existing.status !== "pending") {
      return res.status(400).json({ error: "Only pending leave requests can be cancelled." });
    }

    const [updated] = await db
      .update(leaveRequests)
      .set({ status: "cancelled" })
      .where(eq(leaveRequests.id, existing.id))
      .returning();

    const days = Number(existing.totalDays);
    const year = new Date().getFullYear();
    const [bal] = await db
      .select()
      .from(leaveBalances)
      .where(
        and(
          eq(leaveBalances.tenantId, tid),
          eq(leaveBalances.employeeId, existing.employeeId),
          eq(leaveBalances.leaveTypeId, existing.leaveTypeId),
          eq(leaveBalances.year, year)
        )
      )
      .limit(1);

    if (bal) {
      await db
        .update(leaveBalances)
        .set({ pending: Math.max(0, Number(bal.pending) - days).toFixed(1) })
        .where(eq(leaveBalances.id, bal.id));
    }

    res.json({ request: updated });
  } catch (err) {
    console.error("Leave cancel failed:", err);
    res.status(500).json({ error: "Failed to cancel leave request" });
  }
});

export default router;
