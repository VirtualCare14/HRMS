import { Router } from "express";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  branches,
  employees,
  projectAssignments,
  projectChangeRequests,
  projects,
  users,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  requireAuth,
} from "../middleware/auth.ts";
import { hasModulePermission } from "../permissions.ts";
import { createAndEmitNotification, recordAuditLog } from "../services/realtime.ts";
import { parsePositiveInt } from "../services/domainLogic.ts";

const router = Router();
router.use(requireAuth);

function canManageProjects(auth: NonNullable<AuthRequest["auth"]>): boolean {
  if (auth.isPlatformAdmin) return true;
  if (["super_admin", "org_owner", "org_admin", "hr_admin", "hr_executive", "branch_manager", "project_manager"].includes(auth.roleSlug)) {
    return true;
  }
  return (
    hasModulePermission(auth.permissions, "projects", "create") ||
    hasModulePermission(auth.permissions, "projects", "update")
  );
}

function canApproveHrStage(auth: NonNullable<AuthRequest["auth"]>): boolean {
  if (auth.isPlatformAdmin) return true;
  return ["super_admin", "org_owner", "org_admin", "hr_admin", "hr_executive", "branch_manager"].includes(auth.roleSlug);
}

const projectCreateSchema = z.object({
  name: z.string().trim().min(2).max(160),
  code: z.string().trim().min(2).max(32),
  description: z.string().trim().max(2000).optional().nullable(),
  objectives: z.string().trim().max(2000).optional().nullable(),
  clientName: z.string().trim().max(160).optional().nullable(),
  isClientConfidential: z.boolean().optional(),
  projectManagerId: z.number().int().positive().optional().nullable(),
  branchId: z.number().int().positive().optional().nullable(),
  location: z.string().trim().max(160).optional().nullable(),
  techStack: z.array(z.string().trim().min(1).max(60)).max(25).optional(),
  milestones: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        dueDate: z.string().optional(),
        status: z.enum(["pending", "in_progress", "completed"]).default("pending"),
      })
    )
    .max(30)
    .optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  expectedEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("")),
  status: z.enum(["planned", "active", "on_hold", "completed", "cancelled"]).optional(),
});

const assignSchema = z.object({
  projectId: z.number().int().positive(),
  employeeIds: z.array(z.number().int().positive()).min(1).max(50),
  role: z.string().trim().min(2).max(100),
  projectManagerId: z.number().int().positive().optional().nullable(),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  expectedEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("")),
  allocationPct: z.number().int().min(1).max(100),
  workLocation: z.string().trim().max(120).optional().nullable(),
  responsibilities: z.string().trim().max(2000).optional().nullable(),
  remarks: z.string().trim().max(1000).optional().nullable(),
  status: z.enum(["upcoming", "active", "on_hold"]).optional(),
  allowOverAllocation: z.boolean().optional(),
});

// Helper: load lookup maps inside tenant
async function loadTenantLookups(tid: number) {
  const [empList, branchList] = await Promise.all([
    db
      .select({
        id: employees.id,
        employeeCode: employees.employeeCode,
        fullName: employees.fullName,
        avatarUrl: employees.avatarUrl,
        userId: employees.userId,
        designationId: employees.designationId,
        departmentId: employees.departmentId,
        branchId: employees.branchId,
      })
      .from(employees)
      .where(eq(employees.tenantId, tid)),
    db.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.tenantId, tid)),
  ]);
  return {
    empList,
    empMap: new Map(empList.map((e) => [e.id, e])),
    branchMap: new Map(branchList.map((b) => [b.id, b.name])),
  };
}

// GET /api/projects/my — authenticated employee's active, upcoming & historical project assignments
router.get("/my", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    if (!empId) {
      return res.json({ active: [], upcoming: [], history: [], totalActiveAllocation: 0, changeRequests: [] });
    }

    const [assignments, allProjects, changeReqs, lookups] = await Promise.all([
      db
        .select()
        .from(projectAssignments)
        .where(and(eq(projectAssignments.tenantId, tid), eq(projectAssignments.employeeId, empId)))
        .orderBy(desc(projectAssignments.startDate), desc(projectAssignments.id)),
      db.select().from(projects).where(eq(projects.tenantId, tid)),
      db
        .select()
        .from(projectChangeRequests)
        .where(and(eq(projectChangeRequests.tenantId, tid), eq(projectChangeRequests.employeeId, empId)))
        .orderBy(desc(projectChangeRequests.createdAt)),
      loadTenantLookups(tid),
    ]);

    const projectMap = new Map(allProjects.map((p) => [p.id, p]));
    const managerMode = canManageProjects(req.auth!);

    const enrich = (a: typeof assignments[number]) => {
      const p = projectMap.get(a.projectId);
      const pmId = a.projectManagerId ?? p?.projectManagerId ?? null;
      const pm = pmId ? lookups.empMap.get(pmId) : null;
      const hideClient = Boolean(p?.isClientConfidential && !managerMode);
      return {
        ...a,
        projectName: p?.name ?? "Unknown Project",
        projectCode: p?.code ?? "—",
        projectStatus: p?.status ?? "active",
        clientName: hideClient ? "Confidential Client" : p?.clientName ?? null,
        isClientConfidential: Boolean(p?.isClientConfidential),
        projectManagerName: pm?.fullName ?? null,
        projectStartDate: p?.startDate ?? a.startDate,
        projectExpectedEndDate: p?.expectedEndDate ?? a.expectedEndDate,
      };
    };

    const enriched = assignments.map(enrich);
    const active = enriched.filter((a) => a.status === "active" || a.status === "on_hold");
    const upcoming = enriched.filter((a) => a.status === "upcoming");
    const history = enriched.filter((a) => a.status === "completed" || a.status === "released");
    const totalActiveAllocation = enriched
      .filter((a) => a.status === "active")
      .reduce((sum, a) => sum + Number(a.allocationPct || 0), 0);

    const enrichedReqs = changeReqs.map((r) => ({
      ...r,
      currentProjectName: projectMap.get(r.currentProjectId)?.name ?? "Unknown",
      requestedProjectName: r.requestedProjectId ? projectMap.get(r.requestedProjectId)?.name ?? null : null,
    }));

    res.json({
      active,
      upcoming,
      history,
      all: enriched,
      totalActiveAllocation,
      changeRequests: enrichedReqs,
      availableProjects: allProjects
        .filter((p) => p.status === "active" || p.status === "planned")
        .map((p) => ({ id: p.id, name: p.name, code: p.code, status: p.status })),
    });
  } catch (err) {
    console.error("Failed to load employee projects:", err);
    res.status(500).json({ error: "Failed to load your projects" });
  }
});

// GET /api/projects — project master list (filtered by role visibility)
router.get("/", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const managerMode = canManageProjects(req.auth!);
    const empId = req.auth!.employeeId;

    const [projList, assignList, lookups] = await Promise.all([
      db.select().from(projects).where(eq(projects.tenantId, tid)).orderBy(desc(projects.createdAt)),
      db.select().from(projectAssignments).where(eq(projectAssignments.tenantId, tid)),
      loadTenantLookups(tid),
    ]);

    const myProjectIds = new Set(
      empId ? assignList.filter((a) => a.employeeId === empId).map((a) => a.projectId) : []
    );

    const visibleProjects = managerMode
      ? projList
      : projList.filter((p) => myProjectIds.has(p.id) || (empId && p.projectManagerId === empId));

    const result = visibleProjects.map((p) => {
      const pm = p.projectManagerId ? lookups.empMap.get(p.projectManagerId) : null;
      const teamAssigns = assignList.filter((a) => a.projectId === p.id && a.status === "active");
      const hideClient = Boolean(p.isClientConfidential && !managerMode && p.projectManagerId !== empId);
      return {
        ...p,
        clientName: hideClient ? "Confidential Client" : p.clientName,
        projectManagerName: pm?.fullName ?? null,
        branchName: p.branchId ? lookups.branchMap.get(p.branchId) ?? null : null,
        activeMemberCount: teamAssigns.length,
        totalAllocatedPct: teamAssigns.reduce((s, a) => s + a.allocationPct, 0),
      };
    });

    // Compute per-employee active allocation summary for managers
    const employeeAllocations = managerMode
      ? lookups.empList.map((e) => {
          const activePct = assignList
            .filter((a) => a.employeeId === e.id && a.status === "active")
            .reduce((s, a) => s + a.allocationPct, 0);
          return {
            id: e.id,
            fullName: e.fullName,
            employeeCode: e.employeeCode,
            avatarUrl: e.avatarUrl,
            activeAllocationPct: activePct,
          };
        })
      : [];

    res.json({
      projects: result,
      canManage: managerMode,
      employees: employeeAllocations,
    });
  } catch (err) {
    console.error("Failed to list projects:", err);
    res.status(500).json({ error: "Failed to load projects" });
  }
});

// GET /api/projects/change-requests — list project change requests (scoped by role)
router.get("/change-requests", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const managerMode = canManageProjects(req.auth!);
    const empId = req.auth!.employeeId;

    const [reqs, projList, lookups] = await Promise.all([
      db
        .select()
        .from(projectChangeRequests)
        .where(eq(projectChangeRequests.tenantId, tid))
        .orderBy(desc(projectChangeRequests.createdAt)),
      db.select({ id: projects.id, name: projects.name, code: projects.code, projectManagerId: projects.projectManagerId }).from(projects).where(eq(projects.tenantId, tid)),
      loadTenantLookups(tid),
    ]);

    const projMap = new Map(projList.map((p) => [p.id, p]));
    const visible = reqs.filter((r) => {
      if (managerMode) return true;
      if (empId && r.employeeId === empId) return true;
      const curProj = projMap.get(r.currentProjectId);
      if (empId && curProj?.projectManagerId === empId) return true;
      return false;
    });

    res.json({
      requests: visible.map((r) => ({
        ...r,
        employeeName: lookups.empMap.get(r.employeeId)?.fullName ?? "Employee",
        employeeCode: lookups.empMap.get(r.employeeId)?.employeeCode ?? "—",
        currentProjectName: projMap.get(r.currentProjectId)?.name ?? "Unknown",
        requestedProjectName: r.requestedProjectId ? projMap.get(r.requestedProjectId)?.name ?? null : null,
      })),
    });
  } catch (err) {
    console.error("Failed to fetch project change requests:", err);
    res.status(500).json({ error: "Failed to fetch project change requests" });
  }
});

// GET /api/projects/assignments/all — full assignment log & history (HR/Admin/PM)
router.get("/assignments/all", async (req: AuthRequest, res) => {
  try {
    if (!canManageProjects(req.auth!)) {
      return res.status(403).json({ error: "Forbidden: project management permission required" });
    }
    const tid = req.auth!.tenantId;
    const [assigns, projList, lookups] = await Promise.all([
      db
        .select()
        .from(projectAssignments)
        .where(eq(projectAssignments.tenantId, tid))
        .orderBy(desc(projectAssignments.updatedAt)),
      db.select({ id: projects.id, name: projects.name, code: projects.code }).from(projects).where(eq(projects.tenantId, tid)),
      loadTenantLookups(tid),
    ]);
    const projMap = new Map(projList.map((p) => [p.id, p]));
    res.json({
      assignments: assigns.map((a) => ({
        ...a,
        employeeName: lookups.empMap.get(a.employeeId)?.fullName ?? "Employee",
        employeeCode: lookups.empMap.get(a.employeeId)?.employeeCode ?? "—",
        projectName: projMap.get(a.projectId)?.name ?? "Project",
        projectCode: projMap.get(a.projectId)?.code ?? "—",
        projectManagerName: a.projectManagerId ? lookups.empMap.get(a.projectManagerId)?.fullName ?? null : null,
      })),
    });
  } catch (err) {
    console.error("Failed to load assignments:", err);
    res.status(500).json({ error: "Failed to load assignments" });
  }
});

// GET /api/projects/:id — project details (overview, authorized team, caller's assignment)
router.get("/:id", async (req: AuthRequest, res) => {
  try {
    const projectId = parsePositiveInt(req.params.id);
    if (!projectId) return res.status(400).json({ error: "Invalid project ID" });
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const managerMode = canManageProjects(req.auth!);

    const [proj] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.tenantId, tid)))
      .limit(1);
    if (!proj) return res.status(404).json({ error: "Project not found" });

    const [assigns, lookups] = await Promise.all([
      db
        .select()
        .from(projectAssignments)
        .where(and(eq(projectAssignments.tenantId, tid), eq(projectAssignments.projectId, projectId)))
        .orderBy(desc(projectAssignments.startDate)),
      loadTenantLookups(tid),
    ]);

    const myAssignment = empId ? assigns.find((a) => a.employeeId === empId) ?? null : null;
    const isPmOfProject = Boolean(empId && proj.projectManagerId === empId);

    if (!managerMode && !isPmOfProject && !myAssignment) {
      return res.status(403).json({ error: "Forbidden: you are not assigned to this project" });
    }

    const hideClient = Boolean(proj.isClientConfidential && !managerMode && !isPmOfProject);
    const pm = proj.projectManagerId ? lookups.empMap.get(proj.projectManagerId) : null;

    const team = assigns
      .filter((a) => (managerMode || isPmOfProject ? true : a.status === "active"))
      .map((a) => {
        const emp = lookups.empMap.get(a.employeeId);
        return {
          assignmentId: a.id,
          employeeId: a.employeeId,
          employeeCode: emp?.employeeCode ?? "—",
          fullName: emp?.fullName ?? "Member",
          avatarUrl: emp?.avatarUrl ?? null,
          role: a.role,
          allocationPct: managerMode || isPmOfProject || a.employeeId === empId ? a.allocationPct : undefined,
          status: a.status,
          joiningDate: a.joiningDate,
          startDate: a.startDate,
          expectedEndDate: a.expectedEndDate,
          actualEndDate: a.actualEndDate,
          releaseReason: a.releaseReason,
        };
      });

    res.json({
      project: {
        ...proj,
        clientName: hideClient ? "Confidential Client" : proj.clientName,
        projectManagerName: pm?.fullName ?? null,
        branchName: proj.branchId ? lookups.branchMap.get(proj.branchId) ?? null : null,
      },
      myAssignment: myAssignment
        ? {
            ...myAssignment,
            projectManagerName: myAssignment.projectManagerId
              ? lookups.empMap.get(myAssignment.projectManagerId)?.fullName ?? pm?.fullName ?? null
              : pm?.fullName ?? null,
          }
        : null,
      team,
      canManage: managerMode || isPmOfProject,
    });
  } catch (err) {
    console.error("Failed to fetch project detail:", err);
    res.status(500).json({ error: "Failed to load project details" });
  }
});

// POST /api/projects — create project (HR/Admin/PM)
router.post("/", async (req: AuthRequest, res) => {
  try {
    if (!canManageProjects(req.auth!)) {
      return res.status(403).json({ error: "Forbidden: project creation requires manager or admin role" });
    }
    const parsed = projectCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid project data" });
    }
    const tid = req.auth!.tenantId;
    const code = parsed.data.code.toUpperCase();

    const [dup] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.tenantId, tid), eq(projects.code, code)))
      .limit(1);
    if (dup) {
      return res.status(409).json({ error: `Project code ${code} already exists.` });
    }

    const [created] = await db
      .insert(projects)
      .values({
        tenantId: tid,
        name: parsed.data.name,
        code,
        description: parsed.data.description || null,
        objectives: parsed.data.objectives || null,
        clientName: parsed.data.clientName || null,
        isClientConfidential: Boolean(parsed.data.isClientConfidential),
        projectManagerId: parsed.data.projectManagerId ?? null,
        branchId: parsed.data.branchId ?? req.auth!.activeBranchId ?? null,
        location: parsed.data.location || null,
        techStack: parsed.data.techStack || [],
        milestones: parsed.data.milestones || [],
        startDate: parsed.data.startDate,
        expectedEndDate: parsed.data.expectedEndDate || null,
        status: parsed.data.status || "active",
        createdBy: req.auth!.userId,
      })
      .returning();

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "project.created",
      resourceType: "project",
      resourceId: created.id,
      details: { name: created.name, code: created.code },
      ipAddress: req.ip,
    });

    res.status(201).json({ project: created });
  } catch (err) {
    console.error("Failed to create project:", err);
    res.status(500).json({ error: "Failed to create project" });
  }
});

// PUT /api/projects/:id — update project master
router.put("/:id", async (req: AuthRequest, res) => {
  try {
    const projectId = parsePositiveInt(req.params.id);
    if (!projectId) return res.status(400).json({ error: "Invalid project ID" });
    if (!canManageProjects(req.auth!)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const parsed = projectCreateSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid update payload" });
    }
    const tid = req.auth!.tenantId;
    const [updated] = await db
      .update(projects)
      .set({
        ...parsed.data,
        ...(parsed.data.code ? { code: parsed.data.code.toUpperCase() } : {}),
        ...(parsed.data.expectedEndDate === "" ? { expectedEndDate: null } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(projects.id, projectId), eq(projects.tenantId, tid)))
      .returning();
    if (!updated) return res.status(404).json({ error: "Project not found" });
    res.json({ project: updated });
  } catch (err) {
    console.error("Failed to update project:", err);
    res.status(500).json({ error: "Failed to update project" });
  }
});

// POST /api/projects/assignments — assign one or multiple employees to a project (with <= 100% check)
router.post("/assignments", async (req: AuthRequest, res) => {
  try {
    if (!canManageProjects(req.auth!)) {
      return res.status(403).json({ error: "Forbidden: project assignment permission required" });
    }
    const parsed = assignSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid assignment data" });
    }
    const tid = req.auth!.tenantId;
    const data = parsed.data;
    const canOverride = data.allowOverAllocation && canApproveHrStage(req.auth!);

    const [proj] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, data.projectId), eq(projects.tenantId, tid)))
      .limit(1);
    if (!proj) return res.status(404).json({ error: "Project not found" });

    const targetEmps = await db
      .select({ id: employees.id, fullName: employees.fullName, userId: employees.userId })
      .from(employees)
      .where(and(eq(employees.tenantId, tid), inArray(employees.id, data.employeeIds)));

    if (targetEmps.length !== data.employeeIds.length) {
      return res.status(400).json({ error: "One or more selected employees do not belong to this organization" });
    }

    const status = data.status || (data.startDate > new Date().toISOString().slice(0, 10) ? "upcoming" : "active");

    const result = await db.transaction(async (tx) => {
      if (status === "active" && !canOverride) {
        for (const emp of targetEmps) {
          const existingActive = await tx
            .select({ allocationPct: projectAssignments.allocationPct })
            .from(projectAssignments)
            .where(
              and(
                eq(projectAssignments.tenantId, tid),
                eq(projectAssignments.employeeId, emp.id),
                eq(projectAssignments.status, "active")
              )
            );
          const currentTotal = existingActive.reduce((s, r) => s + r.allocationPct, 0);
          if (currentTotal + data.allocationPct > 100) {
            throw new Error(
              `ALLOC_EXCEEDED:${emp.fullName} already has ${currentTotal}% active allocation; adding ${data.allocationPct}% exceeds 100%.`
            );
          }
        }
      }

      const inserted = [];
      for (const emp of targetEmps) {
        const [row] = await tx
          .insert(projectAssignments)
          .values({
            tenantId: tid,
            projectId: proj.id,
            employeeId: emp.id,
            role: data.role,
            projectManagerId: data.projectManagerId ?? proj.projectManagerId ?? null,
            joiningDate: data.joiningDate || data.startDate,
            startDate: data.startDate,
            expectedEndDate: data.expectedEndDate || null,
            allocationPct: data.allocationPct,
            workLocation: data.workLocation || proj.location || null,
            responsibilities: data.responsibilities || null,
            remarks: data.remarks || null,
            status,
            assignedBy: req.auth!.userId,
          })
          .returning();
        inserted.push(row);
      }
      return inserted;
    });

    // Notify assigned employees
    for (const emp of targetEmps) {
      if (emp.userId) {
        await createAndEmitNotification({
          tenantId: tid,
          userId: emp.userId,
          title: "New Project Assignment",
          message: `You have been assigned to ${proj.name} (${proj.code}) as ${data.role} (${data.allocationPct}%).`,
          category: "project",
          linkPath: "#workspace",
        });
      }
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "project.employees_assigned",
      resourceType: "project",
      resourceId: proj.id,
      details: { count: result.length, role: data.role, allocationPct: data.allocationPct },
      ipAddress: req.ip,
    });

    res.status(201).json({ assignments: result });
  } catch (err: any) {
    if (typeof err?.message === "string" && err.message.startsWith("ALLOC_EXCEEDED:")) {
      return res.status(400).json({ error: err.message.replace("ALLOC_EXCEEDED:", "") });
    }
    console.error("Failed to assign employees:", err);
    res.status(500).json({ error: "Failed to assign employees to project" });
  }
});

// POST /api/projects/assignments/:id/release — release employee preserving full history row
router.post("/assignments/:id/release", async (req: AuthRequest, res) => {
  try {
    const assignId = parsePositiveInt(req.params.id);
    if (!assignId) return res.status(400).json({ error: "Invalid assignment ID" });
    if (!canManageProjects(req.auth!)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const schema = z.object({
      releaseReason: z.string().trim().min(2).max(500),
      actualEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      status: z.enum(["released", "completed"]).default("released"),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Release reason required" });
    }
    const tid = req.auth!.tenantId;

    const [updated] = await db
      .update(projectAssignments)
      .set({
        status: parsed.data.status,
        actualEndDate: parsed.data.actualEndDate || new Date().toISOString().slice(0, 10),
        releaseReason: parsed.data.releaseReason,
        updatedAt: new Date(),
      })
      .where(and(eq(projectAssignments.id, assignId), eq(projectAssignments.tenantId, tid)))
      .returning();

    if (!updated) return res.status(404).json({ error: "Assignment not found" });

    const [emp] = await db
      .select({ userId: employees.userId })
      .from(employees)
      .where(eq(employees.id, updated.employeeId))
      .limit(1);
    const [proj] = await db
      .select({ name: projects.name })
      .from(projects)
      .where(eq(projects.id, updated.projectId))
      .limit(1);

    if (emp?.userId) {
      await createAndEmitNotification({
        tenantId: tid,
        userId: emp.userId,
        title: "Project Assignment Updated",
        message: `Your assignment on ${proj?.name ?? "project"} has been marked ${parsed.data.status}.`,
        category: "project",
        linkPath: "#workspace",
      });
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "project.assignment_released",
      resourceType: "project_assignment",
      resourceId: updated.id,
      details: { status: parsed.data.status, reason: parsed.data.releaseReason },
      ipAddress: req.ip,
    });

    res.json({ assignment: updated });
  } catch (err) {
    console.error("Failed to release assignment:", err);
    res.status(500).json({ error: "Failed to release project assignment" });
  }
});

// POST /api/projects/change-requests — employee requests project change (cannot self-modify assignment)
router.post("/change-requests", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    if (!empId) {
      return res.status(400).json({ error: "Your account is not linked to an employee profile." });
    }
    const schema = z.object({
      currentProjectId: z.number().int().positive(),
      requestedProjectId: z.number().int().positive().optional().nullable(),
      assignmentId: z.number().int().positive().optional().nullable(),
      reasonCategory: z
        .enum(["project_completed", "resource_allocation", "role_change", "requirements_changed", "other"])
        .default("other"),
      reason: z.string().trim().min(5).max(1500),
      preferredEffectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      remarks: z.string().trim().max(1000).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid change request" });
    }

    const [curAssign] = await db
      .select({ id: projectAssignments.id })
      .from(projectAssignments)
      .where(
        and(
          eq(projectAssignments.tenantId, tid),
          eq(projectAssignments.employeeId, empId),
          eq(projectAssignments.projectId, parsed.data.currentProjectId),
          ne(projectAssignments.status, "released")
        )
      )
      .limit(1);

    if (!curAssign) {
      return res.status(400).json({ error: "You do not have an active or upcoming assignment on that project." });
    }

    const [created] = await db
      .insert(projectChangeRequests)
      .values({
        tenantId: tid,
        employeeId: empId,
        assignmentId: parsed.data.assignmentId ?? curAssign.id,
        currentProjectId: parsed.data.currentProjectId,
        requestedProjectId: parsed.data.requestedProjectId ?? null,
        reasonCategory: parsed.data.reasonCategory,
        reason: parsed.data.reason,
        preferredEffectiveDate: parsed.data.preferredEffectiveDate,
        remarks: parsed.data.remarks || null,
        status: "pending",
      })
      .returning();

    // Notify PM if assigned
    const [proj] = await db
      .select({ name: projects.name, projectManagerId: projects.projectManagerId })
      .from(projects)
      .where(eq(projects.id, parsed.data.currentProjectId))
      .limit(1);
    if (proj?.projectManagerId) {
      const [pmEmp] = await db
        .select({ userId: employees.userId })
        .from(employees)
        .where(eq(employees.id, proj.projectManagerId))
        .limit(1);
      if (pmEmp?.userId) {
        await createAndEmitNotification({
          tenantId: tid,
          userId: pmEmp.userId,
          title: "Project Change Request",
          message: `${req.auth!.fullName} requested a change from ${proj.name}.`,
          category: "project",
          linkPath: "#projects",
        });
      }
    }

    res.status(201).json({ request: created });
  } catch (err) {
    console.error("Failed to create project change request:", err);
    res.status(500).json({ error: "Failed to submit project change request" });
  }
});

// POST /api/projects/change-requests/:id/review — PM -> HR/Admin multi-stage approval
router.post("/change-requests/:id/review", async (req: AuthRequest, res) => {
  try {
    const reqId = parsePositiveInt(req.params.id);
    if (!reqId) return res.status(400).json({ error: "Invalid request ID" });
    const schema = z.object({
      decision: z.enum(["pm_approved", "approved", "rejected"]),
      notes: z.string().trim().max(1000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid decision" });
    }
    const tid = req.auth!.tenantId;

    const [existing] = await db
      .select()
      .from(projectChangeRequests)
      .where(and(eq(projectChangeRequests.id, reqId), eq(projectChangeRequests.tenantId, tid)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Request not found" });

    const [curProj] = await db
      .select({ projectManagerId: projects.projectManagerId, name: projects.name })
      .from(projects)
      .where(eq(projects.id, existing.currentProjectId))
      .limit(1);
    const isPm = Boolean(req.auth!.employeeId && curProj?.projectManagerId === req.auth!.employeeId);
    const isHrOrAdmin = canApproveHrStage(req.auth!);

    if (!isPm && !isHrOrAdmin && !canManageProjects(req.auth!)) {
      return res.status(403).json({ error: "Forbidden: reviewer permissions required" });
    }

    if (parsed.data.decision === "approved" && !isHrOrAdmin) {
      return res.status(403).json({ error: "Final approval requires HR/Admin authorization. Submit pm_approved instead." });
    }

    const now = new Date();
    const updateValues: Partial<typeof projectChangeRequests.$inferInsert> = {
      status: parsed.data.decision,
      updatedAt: now,
    };
    if (parsed.data.decision === "pm_approved" || (isPm && !isHrOrAdmin)) {
      updateValues.pmReviewedBy = req.auth!.userId;
      updateValues.pmReviewedAt = now;
      updateValues.pmNotes = parsed.data.notes || null;
    } else {
      updateValues.hrReviewedBy = req.auth!.userId;
      updateValues.hrReviewedAt = now;
      updateValues.hrNotes = parsed.data.notes || null;
    }

    const [updated] = await db
      .update(projectChangeRequests)
      .set(updateValues)
      .where(and(eq(projectChangeRequests.id, reqId), eq(projectChangeRequests.tenantId, tid)))
      .returning();

    const [emp] = await db
      .select({ userId: employees.userId })
      .from(employees)
      .where(eq(employees.id, existing.employeeId))
      .limit(1);
    if (emp?.userId) {
      await createAndEmitNotification({
        tenantId: tid,
        userId: emp.userId,
        title: `Project Change Request ${parsed.data.decision === "pm_approved" ? "PM Approved" : parsed.data.decision}`,
        message: `Your change request for ${curProj?.name ?? "project"} was updated to ${parsed.data.decision.replace("_", " ")}.`,
        category: "project",
        linkPath: "#workspace",
      });
    }

    res.json({ request: updated });
  } catch (err) {
    console.error("Failed to review project change request:", err);
    res.status(500).json({ error: "Failed to review project change request" });
  }
});

export default router;
