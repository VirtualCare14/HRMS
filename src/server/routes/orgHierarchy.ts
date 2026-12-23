import { Router } from "express";
import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  attendanceRecords,
  branches,
  departments,
  designations,
  employeeOrgAssignments,
  employees,
  employmentHistory,
  leaveRequests,
  notifications,
  orgHierarchyLevels,
  orgTransferRequests,
  orgUnitHeadHistory,
  orgUnits,
  projectAssignments,
  projects,
  users,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  isTenantWideScope,
  requireAuth,
  requirePermission,
  resolveAllowedBranchIds,
} from "../middleware/auth.ts";
import { csvCell, parsePositiveInt } from "../services/domainLogic.ts";
import {
  assignEmployeeToOrgUnit,
  buildUnitPath,
  getLevelDescendantIds,
  getTenantHierarchyBundle,
  getUnitDescendantIds,
  migrateLegacyDepartmentsForTenant,
  normalizeUnitCode,
  slugifyLevelName,
  validateUnitParentLevelRule,
  wouldCreateLevelCycle,
  wouldCreateUnitCycle,
} from "../services/orgHierarchy.ts";
import { recordAuditLog } from "../services/realtime.ts";
import { resolveTeamScope } from "../services/teamScope.ts";

const router = Router();
router.use(requireAuth);

const levelCreateSchema = z.object({
  displayName: z.string().trim().min(2).max(60),
  pluralName: z.string().trim().min(2).max(70).optional(),
  levelName: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(400).nullable().optional(),
  displayOrder: z.number().int().min(0).max(1000).optional(),
  parentLevelId: z.number().int().positive().nullable().optional(),
  isRequired: z.boolean().optional(),
  isActive: z.boolean().optional(),
  showInEmployeeForm: z.boolean().optional(),
  showInReports: z.boolean().optional(),
});

const levelUpdateSchema = levelCreateSchema.partial();

const unitCreateSchema = z.object({
  levelId: z.number().int().positive(),
  parentUnitId: z.number().int().positive().nullable().optional(),
  branchId: z.number().int().positive().nullable().optional(),
  unitName: z.string().trim().min(2).max(120),
  unitCode: z.string().trim().min(2).max(40),
  unitHeadEmployeeId: z.number().int().positive().nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  status: z.enum(["active", "inactive"]).optional(),
});

const unitUpdateSchema = z.object({
  unitName: z.string().trim().min(2).max(120).optional(),
  unitCode: z.string().trim().min(2).max(40).optional(),
  branchId: z.number().int().positive().nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  status: z.enum(["active", "inactive"]).optional(),
});

function isDateIso(val: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(val);
}

// ============================================================================
// 1. Hierarchy Levels Configuration (Unlimited dynamic levels per tenant)
// ============================================================================

router.get("/levels", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const includeInactive = req.query.includeInactive !== "false";

    const [levels, unitCountsRaw] = await Promise.all([
      db
        .select()
        .from(orgHierarchyLevels)
        .where(eq(orgHierarchyLevels.tenantId, tid))
        .orderBy(asc(orgHierarchyLevels.displayOrder), asc(orgHierarchyLevels.id)),
      db
        .select({
          levelId: orgUnits.levelId,
          total: sql<number>`count(*)::int`,
          active: sql<number>`count(*) filter (where ${orgUnits.status} = 'active')::int`,
        })
        .from(orgUnits)
        .where(eq(orgUnits.tenantId, tid))
        .groupBy(orgUnits.levelId),
    ]);

    const levelById = new Map(levels.map((l) => [l.id, l]));
    const countMap = new Map(unitCountsRaw.map((c) => [c.levelId, c]));

    const filtered = includeInactive ? levels : levels.filter((l) => l.isActive);
    const enriched = filtered.map((l) => {
      const counts = countMap.get(l.id);
      const childLevelCount = levels.filter((c) => c.parentLevelId === l.id).length;
      return {
        ...l,
        parentLevelName: l.parentLevelId ? levelById.get(l.parentLevelId)?.displayName ?? null : null,
        unitCount: counts?.total ?? 0,
        activeUnitCount: counts?.active ?? 0,
        childLevelCount,
      };
    });

    res.json({ levels: enriched });
  } catch (err) {
    console.error("Failed to list hierarchy levels:", err);
    res.status(500).json({ error: "Failed to load hierarchy levels" });
  }
});

router.post("/levels", requirePermission("organization", "create"), async (req: AuthRequest, res) => {
  try {
    const parsed = levelCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid level data" });
    }
    const tid = req.auth!.tenantId;
    const existing = await db
      .select()
      .from(orgHierarchyLevels)
      .where(eq(orgHierarchyLevels.tenantId, tid))
      .orderBy(asc(orgHierarchyLevels.displayOrder), asc(orgHierarchyLevels.id));

    const parentLevelId = parsed.data.parentLevelId ?? null;
    if (parentLevelId !== null) {
      const parent = existing.find((l) => l.id === parentLevelId);
      if (!parent) {
        return res.status(400).json({ error: "Selected parent level does not belong to this organization." });
      }
    }

    const levelName = slugifyLevelName(parsed.data.levelName || parsed.data.displayName);
    if (existing.some((l) => l.levelName === levelName)) {
      return res.status(409).json({
        error: `A hierarchy level with identifier "${levelName}" already exists.`,
      });
    }

    const maxOrder = existing.reduce((m, l) => Math.max(m, l.displayOrder), 0);
    const displayOrder = parsed.data.displayOrder ?? maxOrder + 1;
    const pluralName = parsed.data.pluralName?.trim() || `${parsed.data.displayName.trim()}s`;

    const [created] = await db
      .insert(orgHierarchyLevels)
      .values({
        tenantId: tid,
        levelName,
        displayName: parsed.data.displayName.trim(),
        pluralName,
        description: parsed.data.description?.trim() || null,
        displayOrder,
        parentLevelId,
        isRequired: Boolean(parsed.data.isRequired),
        isActive: parsed.data.isActive ?? true,
        showInEmployeeForm: parsed.data.showInEmployeeForm ?? true,
        showInReports: parsed.data.showInReports ?? true,
      })
      .returning();

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "org_level.created",
      resourceType: "org_hierarchy_level",
      resourceId: created.id,
      details: {
        displayName: created.displayName,
        levelName: created.levelName,
        parentLevelId: created.parentLevelId,
        displayOrder: created.displayOrder,
      },
      ipAddress: req.ip,
    });

    res.status(201).json({ level: created });
  } catch (err) {
    console.error("Failed to create hierarchy level:", err);
    res.status(500).json({ error: "Failed to create hierarchy level" });
  }
});

router.patch("/levels/reorder", requirePermission("organization", "update"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      orderedIds: z.array(z.number().int().positive()).min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Provide orderedIds array of level IDs." });
    }
    const tid = req.auth!.tenantId;
    const levels = await db
      .select()
      .from(orgHierarchyLevels)
      .where(eq(orgHierarchyLevels.tenantId, tid));
    const validIds = new Set(levels.map((l) => l.id));
    for (const id of parsed.data.orderedIds) {
      if (!validIds.has(id)) {
        return res.status(400).json({ error: "One or more level IDs do not belong to this organization." });
      }
    }

    await db.transaction(async (tx) => {
      for (let i = 0; i < parsed.data.orderedIds.length; i++) {
        await tx
          .update(orgHierarchyLevels)
          .set({ displayOrder: i + 1, updatedAt: new Date() })
          .where(
            and(
              eq(orgHierarchyLevels.id, parsed.data.orderedIds[i]),
              eq(orgHierarchyLevels.tenantId, tid)
            )
          );
      }
    });

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "org_level.reordered",
      resourceType: "org_hierarchy_level",
      resourceId: String(tid),
      details: { orderedIds: parsed.data.orderedIds },
      ipAddress: req.ip,
    });

    const updated = await db
      .select()
      .from(orgHierarchyLevels)
      .where(eq(orgHierarchyLevels.tenantId, tid))
      .orderBy(asc(orgHierarchyLevels.displayOrder), asc(orgHierarchyLevels.id));
    res.json({ levels: updated });
  } catch (err) {
    console.error("Failed to reorder hierarchy levels:", err);
    res.status(500).json({ error: "Failed to reorder hierarchy levels" });
  }
});

router.put("/levels/:id", requirePermission("organization", "update"), async (req: AuthRequest, res) => {
  try {
    const levelId = parsePositiveInt(req.params.id);
    if (!levelId) return res.status(400).json({ error: "Invalid level ID." });

    const parsed = levelUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid level update" });
    }

    const tid = req.auth!.tenantId;
    const allLevels = await db
      .select()
      .from(orgHierarchyLevels)
      .where(eq(orgHierarchyLevels.tenantId, tid));
    const current = allLevels.find((l) => l.id === levelId);
    if (!current) {
      return res.status(404).json({ error: "Hierarchy level not found." });
    }

    const nextParentLevelId =
      parsed.data.parentLevelId !== undefined ? parsed.data.parentLevelId : current.parentLevelId;

    if (nextParentLevelId !== null) {
      const parent = allLevels.find((l) => l.id === nextParentLevelId);
      if (!parent) {
        return res.status(400).json({ error: "Parent level does not belong to this organization." });
      }
      if (wouldCreateLevelCycle(allLevels, levelId, nextParentLevelId)) {
        return res.status(400).json({ error: "Parent level selection would create a circular hierarchy." });
      }
    }

    if (nextParentLevelId !== current.parentLevelId) {
      const existingUnitsAtLevel = await db
        .select({ id: orgUnits.id, parentUnitId: orgUnits.parentUnitId })
        .from(orgUnits)
        .where(and(eq(orgUnits.tenantId, tid), eq(orgUnits.levelId, levelId)));
      if (existingUnitsAtLevel.length > 0) {
        return res.status(409).json({
          error:
            "Cannot change parent level while units exist at this level. Move or remove those units first to preserve structural integrity.",
        });
      }
    }

    let nextLevelName = current.levelName;
    if (parsed.data.levelName !== undefined) {
      nextLevelName = slugifyLevelName(parsed.data.levelName);
      if (allLevels.some((l) => l.id !== levelId && l.levelName === nextLevelName)) {
        return res.status(409).json({ error: `Level identifier "${nextLevelName}" is already in use.` });
      }
    }

    const [updated] = await db
      .update(orgHierarchyLevels)
      .set({
        levelName: nextLevelName,
        displayName: parsed.data.displayName ?? current.displayName,
        pluralName: parsed.data.pluralName ?? current.pluralName,
        description:
          parsed.data.description !== undefined
            ? parsed.data.description?.trim() || null
            : current.description,
        displayOrder: parsed.data.displayOrder ?? current.displayOrder,
        parentLevelId: nextParentLevelId,
        isRequired: parsed.data.isRequired ?? current.isRequired,
        isActive: parsed.data.isActive ?? current.isActive,
        showInEmployeeForm: parsed.data.showInEmployeeForm ?? current.showInEmployeeForm,
        showInReports: parsed.data.showInReports ?? current.showInReports,
        updatedAt: new Date(),
      })
      .where(and(eq(orgHierarchyLevels.id, levelId), eq(orgHierarchyLevels.tenantId, tid)))
      .returning();

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "org_level.updated",
      resourceType: "org_hierarchy_level",
      resourceId: updated.id,
      details: {
        displayName: updated.displayName,
        isActive: updated.isActive,
        isRequired: updated.isRequired,
      },
      ipAddress: req.ip,
    });

    res.json({ level: updated });
  } catch (err) {
    console.error("Failed to update hierarchy level:", err);
    res.status(500).json({ error: "Failed to update hierarchy level" });
  }
});

router.delete("/levels/:id", requirePermission("organization", "delete"), async (req: AuthRequest, res) => {
  try {
    const levelId = parsePositiveInt(req.params.id);
    if (!levelId) return res.status(400).json({ error: "Invalid level ID." });

    const tid = req.auth!.tenantId;
    const [existing] = await db
      .select()
      .from(orgHierarchyLevels)
      .where(and(eq(orgHierarchyLevels.id, levelId), eq(orgHierarchyLevels.tenantId, tid)))
      .limit(1);
    if (!existing) {
      return res.status(404).json({ error: "Hierarchy level not found." });
    }

    const [{ childLevels }] = await db
      .select({ childLevels: sql<number>`count(*)::int` })
      .from(orgHierarchyLevels)
      .where(and(eq(orgHierarchyLevels.tenantId, tid), eq(orgHierarchyLevels.parentLevelId, levelId)));
    if (childLevels > 0) {
      return res.status(409).json({
        error: "Cannot delete this level because child levels depend on it. Disable it or reparent child levels first.",
      });
    }

    const [{ unitCount }] = await db
      .select({ unitCount: sql<number>`count(*)::int` })
      .from(orgUnits)
      .where(and(eq(orgUnits.tenantId, tid), eq(orgUnits.levelId, levelId)));
    if (unitCount > 0) {
      return res.status(409).json({
        error: `Cannot delete "${existing.displayName}" while ${unitCount} organizational unit(s) belong to it. Disable it instead or remove those units first.`,
      });
    }

    await db
      .delete(orgHierarchyLevels)
      .where(and(eq(orgHierarchyLevels.id, levelId), eq(orgHierarchyLevels.tenantId, tid)));

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "org_level.deleted",
      resourceType: "org_hierarchy_level",
      resourceId: levelId,
      details: { displayName: existing.displayName },
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error("Failed to delete hierarchy level:", err);
    res.status(500).json({ error: "Failed to delete hierarchy level" });
  }
});

// ============================================================================
// 2. Unified Organizational Units CRUD, Move & Head History
// ============================================================================

router.get("/units", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const levelIdFilter = req.query.levelId ? parsePositiveInt(req.query.levelId) : null;
    const parentUnitFilter =
      req.query.parentUnitId === "root"
        ? "root"
        : req.query.parentUnitId
        ? parsePositiveInt(req.query.parentUnitId)
        : null;
    const statusFilter = typeof req.query.status === "string" ? req.query.status : "all";
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const branchFilter = req.query.branchId ? parsePositiveInt(req.query.branchId) : null;

    const [{ levels, units, assignments, levelMap, unitMap }, empRows, branchRows] = await Promise.all([
      getTenantHierarchyBundle(tid),
      db
        .select({
          id: employees.id,
          fullName: employees.fullName,
          employeeCode: employees.employeeCode,
          avatarUrl: employees.avatarUrl,
          branchId: employees.branchId,
        })
        .from(employees)
        .where(eq(employees.tenantId, tid)),
      db.select().from(branches).where(eq(branches.tenantId, tid)),
    ]);

    const allowedBranchIds = resolveAllowedBranchIds(req.auth!);
    const empById = new Map(empRows.map((e) => [e.id, e]));
    const branchById = new Map(branchRows.map((b) => [b.id, b]));

    const directCountMap = new Map<number, number>();
    for (const a of assignments) {
      const emp = empById.get(a.employeeId);
      if (!emp) continue;
      if (allowedBranchIds !== null && (emp.branchId === null || !allowedBranchIds.includes(emp.branchId))) {
        continue;
      }
      directCountMap.set(a.organizationalUnitId, (directCountMap.get(a.organizationalUnitId) ?? 0) + 1);
    }

    const childCountMap = new Map<number, number>();
    for (const u of units) {
      if (u.parentUnitId !== null) {
        childCountMap.set(u.parentUnitId, (childCountMap.get(u.parentUnitId) ?? 0) + 1);
      }
    }

    const totalCountMemo = new Map<number, number>();
    const computeTotalEmployees = (unitId: number, visiting = new Set<number>()): number => {
      if (totalCountMemo.has(unitId)) return totalCountMemo.get(unitId)!;
      if (visiting.has(unitId)) return 0;
      visiting.add(unitId);
      let total = directCountMap.get(unitId) ?? 0;
      for (const child of units) {
        if (child.parentUnitId === unitId) {
          total += computeTotalEmployees(child.id, visiting);
        }
      }
      totalCountMemo.set(unitId, total);
      return total;
    };

    const filtered = units.filter((u) => {
      if (allowedBranchIds !== null && u.branchId !== null && !allowedBranchIds.includes(u.branchId)) {
        return false;
      }
      if (branchFilter !== null && u.branchId !== branchFilter) return false;
      if (levelIdFilter !== null && u.levelId !== levelIdFilter) return false;
      if (parentUnitFilter === "root" && u.parentUnitId !== null) return false;
      if (typeof parentUnitFilter === "number" && u.parentUnitId !== parentUnitFilter) return false;
      if (statusFilter !== "all" && u.status !== statusFilter) return false;
      if (search) {
        const matchName = u.unitName.toLowerCase().includes(search);
        const matchCode = u.unitCode.toLowerCase().includes(search);
        if (!matchName && !matchCode) return false;
      }
      return true;
    });

    const enriched = filtered.map((u) => {
      const level = levelMap.get(u.levelId);
      const head = u.unitHeadEmployeeId ? empById.get(u.unitHeadEmployeeId) ?? null : null;
      const parent = u.parentUnitId ? unitMap.get(u.parentUnitId) ?? null : null;
      const branch = u.branchId ? branchById.get(u.branchId) ?? null : null;
      const path = buildUnitPath(u.id, unitMap, levelMap);
      return {
        ...u,
        levelName: level?.levelName ?? "unit",
        levelDisplayName: level?.displayName ?? "Unit",
        levelPluralName: level?.pluralName ?? "Units",
        levelDisplayOrder: level?.displayOrder ?? 0,
        parentUnitName: parent?.unitName ?? null,
        branchName: branch?.name ?? null,
        headEmployeeName: head?.fullName ?? null,
        headEmployeeCode: head?.employeeCode ?? null,
        headEmployeeAvatar: head?.avatarUrl ?? null,
        childUnitCount: childCountMap.get(u.id) ?? 0,
        directEmployeeCount: directCountMap.get(u.id) ?? 0,
        totalEmployeeCount: computeTotalEmployees(u.id),
        path,
        pathText: path.map((p) => p.unitName).join(" / "),
      };
    });

    res.json({ levels, units: enriched });
  } catch (err) {
    console.error("Failed to list org units:", err);
    res.status(500).json({ error: "Failed to load organizational units" });
  }
});

router.get("/units/:id", async (req: AuthRequest, res) => {
  try {
    const unitId = parsePositiveInt(req.params.id);
    if (!unitId) return res.status(400).json({ error: "Invalid unit ID." });

    const tid = req.auth!.tenantId;
    const [{ units, assignments, levelMap, unitMap }, empRows, desigRows, headHistRows] = await Promise.all([
      getTenantHierarchyBundle(tid),
      db
        .select({
          id: employees.id,
          fullName: employees.fullName,
          employeeCode: employees.employeeCode,
          avatarUrl: employees.avatarUrl,
          branchId: employees.branchId,
          designationId: employees.designationId,
          reportingManagerId: employees.reportingManagerId,
          employmentStatus: employees.employmentStatus,
        })
        .from(employees)
        .where(eq(employees.tenantId, tid)),
      db.select().from(designations).where(eq(designations.tenantId, tid)),
      db
        .select()
        .from(orgUnitHeadHistory)
        .where(and(eq(orgUnitHeadHistory.tenantId, tid), eq(orgUnitHeadHistory.orgUnitId, unitId)))
        .orderBy(desc(orgUnitHeadHistory.createdAt)),
    ]);

    const unit = unitMap.get(unitId);
    if (!unit) return res.status(404).json({ error: "Organizational unit not found." });

    const allowedBranchIds = resolveAllowedBranchIds(req.auth!);
    if (allowedBranchIds !== null && unit.branchId !== null && !allowedBranchIds.includes(unit.branchId)) {
      return res.status(403).json({ error: "Forbidden: Unit belongs to another branch." });
    }

    const empById = new Map(empRows.map((e) => [e.id, e]));
    const desigById = new Map(desigRows.map((d) => [d.id, d]));

    const descendantIds = getUnitDescendantIds(unitId, units);
    const childUnits = units
      .filter((u) => u.parentUnitId === unitId)
      .map((c) => {
        const lvl = levelMap.get(c.levelId);
        const head = c.unitHeadEmployeeId ? empById.get(c.unitHeadEmployeeId) ?? null : null;
        return {
          ...c,
          levelDisplayName: lvl?.displayName ?? "Unit",
          headEmployeeName: head?.fullName ?? null,
          directEmployeeCount: assignments.filter((a) => a.organizationalUnitId === c.id).length,
        };
      });

    const directEmployees = assignments
      .filter((a) => a.organizationalUnitId === unitId)
      .map((a) => empById.get(a.employeeId))
      .filter((e): e is NonNullable<typeof e> => Boolean(e))
      .filter(
        (e) =>
          allowedBranchIds === null || (e.branchId !== null && allowedBranchIds.includes(e.branchId))
      )
      .map((e) => ({
        id: e.id,
        fullName: e.fullName,
        employeeCode: e.employeeCode,
        avatarUrl: e.avatarUrl,
        designationTitle: e.designationId ? desigById.get(e.designationId)?.title ?? null : null,
        reportingManagerName: e.reportingManagerId
          ? empById.get(e.reportingManagerId)?.fullName ?? null
          : null,
        employmentStatus: e.employmentStatus,
      }));

    const totalEmployeeCount = assignments.filter((a) => {
      if (!descendantIds.has(a.organizationalUnitId)) return false;
      const emp = empById.get(a.employeeId);
      if (!emp) return false;
      return allowedBranchIds === null || (emp.branchId !== null && allowedBranchIds.includes(emp.branchId));
    }).length;

    const headHistory = headHistRows.map((h) => ({
      ...h,
      employeeName: h.employeeId ? empById.get(h.employeeId)?.fullName ?? null : null,
    }));

    const level = levelMap.get(unit.levelId);
    const head = unit.unitHeadEmployeeId ? empById.get(unit.unitHeadEmployeeId) ?? null : null;

    res.json({
      unit: {
        ...unit,
        levelDisplayName: level?.displayName ?? "Unit",
        levelName: level?.levelName ?? "unit",
        headEmployeeName: head?.fullName ?? null,
        headEmployeeCode: head?.employeeCode ?? null,
        directEmployeeCount: directEmployees.length,
        totalEmployeeCount,
        childUnitCount: childUnits.length,
      },
      path: buildUnitPath(unit.id, unitMap, levelMap),
      childUnits,
      assignedEmployees: directEmployees,
      headHistory,
    });
  } catch (err) {
    console.error("Failed to fetch org unit detail:", err);
    res.status(500).json({ error: "Failed to load organizational unit details" });
  }
});

router.post("/units", requirePermission("organization", "create"), async (req: AuthRequest, res) => {
  try {
    const parsed = unitCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid unit data" });
    }
    const tid = req.auth!.tenantId;
    const { levelId, unitName, description, status } = parsed.data;
    const parentUnitId = parsed.data.parentUnitId ?? null;
    const unitCode = normalizeUnitCode(parsed.data.unitCode);
    if (!unitCode || unitCode.length < 2) {
      return res.status(400).json({ error: "Unit code must contain at least 2 letters or numbers." });
    }

    const effectiveBranchId =
      parsed.data.branchId ??
      req.auth!.activeBranchId ??
      (req.auth!.isBranchScoped ? req.auth!.managedBranchIds[0] ?? null : null);

    if (req.auth!.isBranchScoped && effectiveBranchId && !req.auth!.managedBranchIds.includes(effectiveBranchId)) {
      return res.status(403).json({ error: "Forbidden: You can only create units in your assigned branch(es)." });
    }

    const [levels, existingUnits] = await Promise.all([
      db.select().from(orgHierarchyLevels).where(eq(orgHierarchyLevels.tenantId, tid)),
      db.select().from(orgUnits).where(eq(orgUnits.tenantId, tid)),
    ]);

    const level = levels.find((l) => l.id === levelId);
    if (!level) {
      return res.status(400).json({ error: "Selected hierarchy level does not belong to this organization." });
    }
    if (!level.isActive) {
      return res.status(400).json({ error: `Cannot create units under disabled level "${level.displayName}".` });
    }

    const parentUnit = parentUnitId ? existingUnits.find((u) => u.id === parentUnitId) ?? null : null;
    if (parentUnitId !== null && !parentUnit) {
      return res.status(400).json({ error: "Selected parent unit does not belong to this organization." });
    }
    if (parentUnit && parentUnit.status === "inactive") {
      return res.status(400).json({ error: "Cannot create a child unit under an inactive parent unit." });
    }

    const ruleCheck = validateUnitParentLevelRule(level, parentUnit);
    if (!ruleCheck.ok) {
      return res.status(400).json({ error: ruleCheck.error });
    }

    if (existingUnits.some((u) => u.unitCode.toUpperCase() === unitCode)) {
      return res.status(409).json({ error: `Unit code "${unitCode}" is already used in this organization.` });
    }

    if (effectiveBranchId) {
      const [br] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.id, effectiveBranchId), eq(branches.tenantId, tid)))
        .limit(1);
      if (!br) {
        return res.status(400).json({ error: "Selected branch does not belong to this organization." });
      }
    }

    const unitHeadEmployeeId = parsed.data.unitHeadEmployeeId ?? null;
    if (unitHeadEmployeeId) {
      const [head] = await db
        .select({ id: employees.id })
        .from(employees)
        .where(and(eq(employees.id, unitHeadEmployeeId), eq(employees.tenantId, tid)))
        .limit(1);
      if (!head) {
        return res.status(400).json({ error: "Selected unit head does not belong to this organization." });
      }
    }

    const created = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(orgUnits)
        .values({
          tenantId: tid,
          levelId,
          parentUnitId,
          branchId: effectiveBranchId,
          unitName: unitName.trim(),
          unitCode,
          unitHeadEmployeeId,
          description: description?.trim() || null,
          status: status ?? "active",
        })
        .returning();

      if (unitHeadEmployeeId) {
        await tx.insert(orgUnitHeadHistory).values({
          tenantId: tid,
          orgUnitId: u.id,
          employeeId: unitHeadEmployeeId,
          action: "assigned",
          effectiveFrom: new Date().toISOString().slice(0, 10),
          changedBy: req.auth!.userId,
          remarks: "Initial unit head assignment",
        });
      }

      return u;
    });

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "org_unit.created",
      resourceType: "org_unit",
      resourceId: created.id,
      details: {
        unitName: created.unitName,
        unitCode: created.unitCode,
        levelId: created.levelId,
        parentUnitId: created.parentUnitId,
      },
      ipAddress: req.ip,
    });

    res.status(201).json({ unit: created });
  } catch (err) {
    console.error("Failed to create org unit:", err);
    res.status(500).json({ error: "Failed to create organizational unit" });
  }
});

router.put("/units/:id", requirePermission("organization", "update"), async (req: AuthRequest, res) => {
  try {
    const unitId = parsePositiveInt(req.params.id);
    if (!unitId) return res.status(400).json({ error: "Invalid unit ID." });

    const parsed = unitUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid unit update" });
    }

    const tid = req.auth!.tenantId;
    const [existing] = await db
      .select()
      .from(orgUnits)
      .where(and(eq(orgUnits.id, unitId), eq(orgUnits.tenantId, tid)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Organizational unit not found." });

    let nextCode = existing.unitCode;
    if (parsed.data.unitCode !== undefined) {
      nextCode = normalizeUnitCode(parsed.data.unitCode);
      if (!nextCode || nextCode.length < 2) {
        return res.status(400).json({ error: "Unit code must contain at least 2 letters or numbers." });
      }
      const [dup] = await db
        .select({ id: orgUnits.id })
        .from(orgUnits)
        .where(
          and(
            eq(orgUnits.tenantId, tid),
            eq(orgUnits.unitCode, nextCode),
            sql`${orgUnits.id} <> ${unitId}`
          )
        )
        .limit(1);
      if (dup) {
        return res.status(409).json({ error: `Unit code "${nextCode}" is already used.` });
      }
    }

    if (parsed.data.branchId !== undefined && parsed.data.branchId !== null) {
      const [br] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.id, parsed.data.branchId), eq(branches.tenantId, tid)))
        .limit(1);
      if (!br) {
        return res.status(400).json({ error: "Selected branch does not belong to this organization." });
      }
    }

    const [updated] = await db
      .update(orgUnits)
      .set({
        unitName: parsed.data.unitName?.trim() ?? existing.unitName,
        unitCode: nextCode,
        branchId: parsed.data.branchId !== undefined ? parsed.data.branchId : existing.branchId,
        description:
          parsed.data.description !== undefined
            ? parsed.data.description?.trim() || null
            : existing.description,
        status: parsed.data.status ?? existing.status,
        updatedAt: new Date(),
      })
      .where(and(eq(orgUnits.id, unitId), eq(orgUnits.tenantId, tid)))
      .returning();

    if (existing.legacyDepartmentId) {
      await db
        .update(departments)
        .set({
          name: updated.unitName,
          description: updated.description,
          branchId: updated.branchId,
        })
        .where(
          and(
            eq(departments.id, existing.legacyDepartmentId),
            eq(departments.tenantId, tid)
          )
        );
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "org_unit.updated",
      resourceType: "org_unit",
      resourceId: updated.id,
      details: { unitName: updated.unitName, unitCode: updated.unitCode, status: updated.status },
      ipAddress: req.ip,
    });

    res.json({ unit: updated });
  } catch (err) {
    console.error("Failed to update org unit:", err);
    res.status(500).json({ error: "Failed to update organizational unit" });
  }
});

router.post("/units/:id/move", requirePermission("organization", "update"), async (req: AuthRequest, res) => {
  try {
    const unitId = parsePositiveInt(req.params.id);
    if (!unitId) return res.status(400).json({ error: "Invalid unit ID." });

    const schema = z.object({
      newParentUnitId: z.number().int().positive().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Provide newParentUnitId (number or null)." });
    }

    const tid = req.auth!.tenantId;
    const [levels, units] = await Promise.all([
      db.select().from(orgHierarchyLevels).where(eq(orgHierarchyLevels.tenantId, tid)),
      db.select().from(orgUnits).where(eq(orgUnits.tenantId, tid)),
    ]);

    const unit = units.find((u) => u.id === unitId);
    if (!unit) return res.status(404).json({ error: "Organizational unit not found." });

    const level = levels.find((l) => l.id === unit.levelId);
    if (!level) return res.status(400).json({ error: "Unit hierarchy level not found." });

    const newParentId = parsed.data.newParentUnitId;
    const newParent = newParentId ? units.find((u) => u.id === newParentId) ?? null : null;
    if (newParentId !== null && !newParent) {
      return res.status(400).json({ error: "Target parent unit does not belong to this organization." });
    }

    if (wouldCreateUnitCycle(units, unitId, newParentId)) {
      return res.status(400).json({ error: "Cannot move a unit under itself or one of its own descendants." });
    }

    const ruleCheck = validateUnitParentLevelRule(level, newParent);
    if (!ruleCheck.ok) {
      return res.status(400).json({ error: ruleCheck.error });
    }

    const [updated] = await db
      .update(orgUnits)
      .set({ parentUnitId: newParentId, updatedAt: new Date() })
      .where(and(eq(orgUnits.id, unitId), eq(orgUnits.tenantId, tid)))
      .returning();

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "org_unit.moved",
      resourceType: "org_unit",
      resourceId: unitId,
      details: { previousParentUnitId: unit.parentUnitId, newParentUnitId: newParentId },
      ipAddress: req.ip,
    });

    res.json({ unit: updated });
  } catch (err) {
    console.error("Failed to move org unit:", err);
    res.status(500).json({ error: "Failed to move organizational unit" });
  }
});

router.put("/units/:id/head", requirePermission("organization", "update"), async (req: AuthRequest, res) => {
  try {
    const unitId = parsePositiveInt(req.params.id);
    if (!unitId) return res.status(400).json({ error: "Invalid unit ID." });

    const schema = z.object({
      employeeId: z.number().int().positive().nullable(),
      remarks: z.string().trim().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid unit head payload." });
    }

    const tid = req.auth!.tenantId;
    const [unit] = await db
      .select()
      .from(orgUnits)
      .where(and(eq(orgUnits.id, unitId), eq(orgUnits.tenantId, tid)))
      .limit(1);
    if (!unit) return res.status(404).json({ error: "Organizational unit not found." });

    let nextHeadUser: { userId: number | null; fullName: string } | null = null;
    if (parsed.data.employeeId !== null) {
      const [headEmp] = await db
        .select({ id: employees.id, userId: employees.userId, fullName: employees.fullName })
        .from(employees)
        .where(and(eq(employees.id, parsed.data.employeeId), eq(employees.tenantId, tid)))
        .limit(1);
      if (!headEmp) {
        return res.status(400).json({ error: "Selected employee does not belong to this organization." });
      }
      nextHeadUser = { userId: headEmp.userId, fullName: headEmp.fullName };
    }

    const today = new Date().toISOString().slice(0, 10);
    const prevHeadId = unit.unitHeadEmployeeId;
    const nextHeadId = parsed.data.employeeId;
    const action: "assigned" | "changed" | "removed" =
      nextHeadId === null ? "removed" : prevHeadId === null ? "assigned" : "changed";

    const updated = await db.transaction(async (tx) => {
      if (prevHeadId !== null && prevHeadId !== nextHeadId) {
        await tx
          .update(orgUnitHeadHistory)
          .set({ effectiveTo: today })
          .where(
            and(
              eq(orgUnitHeadHistory.tenantId, tid),
              eq(orgUnitHeadHistory.orgUnitId, unitId),
              isNull(orgUnitHeadHistory.effectiveTo)
            )
          );
      }

      const [row] = await tx
        .update(orgUnits)
        .set({ unitHeadEmployeeId: nextHeadId, updatedAt: new Date() })
        .where(and(eq(orgUnits.id, unitId), eq(orgUnits.tenantId, tid)))
        .returning();

      if (prevHeadId !== nextHeadId) {
        await tx.insert(orgUnitHeadHistory).values({
          tenantId: tid,
          orgUnitId: unitId,
          employeeId: nextHeadId ?? prevHeadId,
          action,
          effectiveFrom: today,
          effectiveTo: nextHeadId === null ? today : null,
          changedBy: req.auth!.userId,
          remarks: parsed.data.remarks || null,
        });
      }

      if (unit.legacyDepartmentId) {
        await tx
          .update(departments)
          .set({ headEmployeeId: nextHeadId })
          .where(and(eq(departments.id, unit.legacyDepartmentId), eq(departments.tenantId, tid)));
      }

      if (nextHeadUser?.userId) {
        await tx.insert(notifications).values({
          tenantId: tid,
          userId: nextHeadUser.userId,
          title: `Assigned as Head of ${unit.unitName}`,
          message: `You have been ${action === "changed" ? "appointed" : "assigned"} as the head of ${unit.unitName} (${unit.unitCode}).`,
          category: "organization",
          linkPath: "/organization",
        });
      }

      return row;
    });

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: `org_unit.head_${action}`,
      resourceType: "org_unit",
      resourceId: unitId,
      details: { previousHeadEmployeeId: prevHeadId, newHeadEmployeeId: nextHeadId },
      ipAddress: req.ip,
    });

    res.json({ unit: updated });
  } catch (err) {
    console.error("Failed to update org unit head:", err);
    res.status(500).json({ error: "Failed to update unit head" });
  }
});

router.delete("/units/:id", requirePermission("organization", "delete"), async (req: AuthRequest, res) => {
  try {
    const unitId = parsePositiveInt(req.params.id);
    if (!unitId) return res.status(400).json({ error: "Invalid unit ID." });

    const tid = req.auth!.tenantId;
    const [unit] = await db
      .select()
      .from(orgUnits)
      .where(and(eq(orgUnits.id, unitId), eq(orgUnits.tenantId, tid)))
      .limit(1);
    if (!unit) return res.status(404).json({ error: "Organizational unit not found." });

    const [{ childCount }] = await db
      .select({ childCount: sql<number>`count(*)::int` })
      .from(orgUnits)
      .where(and(eq(orgUnits.tenantId, tid), eq(orgUnits.parentUnitId, unitId)));
    if (childCount > 0) {
      return res.status(409).json({
        error: `Cannot delete "${unit.unitName}" because it has ${childCount} child unit(s). Move or deactivate them first.`,
      });
    }

    const [{ activeAssignCount }] = await db
      .select({ activeAssignCount: sql<number>`count(*)::int` })
      .from(employeeOrgAssignments)
      .where(
        and(
          eq(employeeOrgAssignments.tenantId, tid),
          eq(employeeOrgAssignments.organizationalUnitId, unitId),
          eq(employeeOrgAssignments.status, "active")
        )
      );
    if (activeAssignCount > 0) {
      return res.status(409).json({
        error: `Cannot delete "${unit.unitName}" while ${activeAssignCount} employee(s) are assigned to it. Transfer them first.`,
      });
    }

    const [{ histAssignCount }] = await db
      .select({ histAssignCount: sql<number>`count(*)::int` })
      .from(employeeOrgAssignments)
      .where(
        and(
          eq(employeeOrgAssignments.tenantId, tid),
          eq(employeeOrgAssignments.organizationalUnitId, unitId)
        )
      );
    if (histAssignCount > 0) {
      return res.status(409).json({
        error: `Cannot delete "${unit.unitName}" because historical employee assignment records reference it. Deactivate it instead.`,
      });
    }

    await db.delete(orgUnits).where(and(eq(orgUnits.id, unitId), eq(orgUnits.tenantId, tid)));

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "org_unit.deleted",
      resourceType: "org_unit",
      resourceId: unitId,
      details: { unitName: unit.unitName, unitCode: unit.unitCode },
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error("Failed to delete org unit:", err);
    res.status(500).json({ error: "Failed to delete organizational unit" });
  }
});

// ============================================================================
// 3. Lazy / On-Demand Dynamic Organizational Chart
// ============================================================================

router.get("/chart", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const parentUnitIdParam = req.query.parentUnitId;
    const parentUnitId =
      parentUnitIdParam === undefined || parentUnitIdParam === "" || parentUnitIdParam === "root"
        ? null
        : parsePositiveInt(parentUnitIdParam);
    const includeEmployees = req.query.includeEmployees === "true";
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";

    const [{ levels, units, assignments, levelMap, unitMap }, empRows, desigRows] = await Promise.all([
      getTenantHierarchyBundle(tid),
      db
        .select({
          id: employees.id,
          fullName: employees.fullName,
          employeeCode: employees.employeeCode,
          avatarUrl: employees.avatarUrl,
          branchId: employees.branchId,
          designationId: employees.designationId,
          reportingManagerId: employees.reportingManagerId,
          employmentStatus: employees.employmentStatus,
        })
        .from(employees)
        .where(eq(employees.tenantId, tid)),
      db.select().from(designations).where(eq(designations.tenantId, tid)),
    ]);

    const allowedBranchIds = resolveAllowedBranchIds(req.auth!);
    const empById = new Map(empRows.map((e) => [e.id, e]));
    const desigById = new Map(desigRows.map((d) => [d.id, d]));

    const directMap = new Map<number, number[]>();
    for (const a of assignments) {
      const emp = empById.get(a.employeeId);
      if (!emp) continue;
      if (allowedBranchIds !== null && (emp.branchId === null || !allowedBranchIds.includes(emp.branchId))) {
        continue;
      }
      const list = directMap.get(a.organizationalUnitId) ?? [];
      list.push(emp.id);
      directMap.set(a.organizationalUnitId, list);
    }

    const childUnitsCount = new Map<number, number>();
    for (const u of units) {
      if (u.parentUnitId !== null) {
        childUnitsCount.set(u.parentUnitId, (childUnitsCount.get(u.parentUnitId) ?? 0) + 1);
      }
    }

    const totalMemo = new Map<number, number>();
    const countTotal = (uid: number, seen = new Set<number>()): number => {
      if (totalMemo.has(uid)) return totalMemo.get(uid)!;
      if (seen.has(uid)) return 0;
      seen.add(uid);
      let total = (directMap.get(uid) ?? []).length;
      for (const c of units) {
        if (c.parentUnitId === uid) total += countTotal(c.id, seen);
      }
      totalMemo.set(uid, total);
      return total;
    };

    const serializeUnit = (u: typeof orgUnits.$inferSelect) => {
      const lvl = levelMap.get(u.levelId);
      const head = u.unitHeadEmployeeId ? empById.get(u.unitHeadEmployeeId) ?? null : null;
      const directEmpIds = directMap.get(u.id) ?? [];
      return {
        id: u.id,
        unitName: u.unitName,
        unitCode: u.unitCode,
        status: u.status,
        levelId: u.levelId,
        levelDisplayName: lvl?.displayName ?? "Unit",
        levelOrder: lvl?.displayOrder ?? 0,
        parentUnitId: u.parentUnitId,
        headEmployeeId: u.unitHeadEmployeeId,
        headEmployeeName: head?.fullName ?? null,
        headEmployeeAvatar: head?.avatarUrl ?? null,
        childUnitCount: childUnitsCount.get(u.id) ?? 0,
        directEmployeeCount: directEmpIds.length,
        totalEmployeeCount: countTotal(u.id),
        path: buildUnitPath(u.id, unitMap, levelMap),
        ...(includeEmployees
          ? {
              employees: directEmpIds.slice(0, 50).map((eid) => {
                const e = empById.get(eid)!;
                return {
                  id: e.id,
                  fullName: e.fullName,
                  employeeCode: e.employeeCode,
                  avatarUrl: e.avatarUrl,
                  designationTitle: e.designationId ? desigById.get(e.designationId)?.title ?? null : null,
                  reportingManagerName: e.reportingManagerId
                    ? empById.get(e.reportingManagerId)?.fullName ?? null
                    : null,
                  employmentStatus: e.employmentStatus,
                };
              }),
            }
          : {}),
      };
    };

    if (search) {
      const matchingUnits = units
        .filter(
          (u) =>
            u.unitName.toLowerCase().includes(search) ||
            u.unitCode.toLowerCase().includes(search)
        )
        .slice(0, 50)
        .map(serializeUnit);

      const assignByEmp = new Map(assignments.map((a) => [a.employeeId, a.organizationalUnitId]));
      const matchingEmployees = empRows
        .filter(
          (e) =>
            (allowedBranchIds === null || (e.branchId !== null && allowedBranchIds.includes(e.branchId))) &&
            (e.fullName.toLowerCase().includes(search) ||
              e.employeeCode.toLowerCase().includes(search))
        )
        .slice(0, 40)
        .map((e) => {
          const uid = assignByEmp.get(e.id) ?? null;
          return {
            id: e.id,
            fullName: e.fullName,
            employeeCode: e.employeeCode,
            avatarUrl: e.avatarUrl,
            designationTitle: e.designationId ? desigById.get(e.designationId)?.title ?? null : null,
            reportingManagerName: e.reportingManagerId
              ? empById.get(e.reportingManagerId)?.fullName ?? null
              : null,
            orgUnitId: uid,
            path: uid ? buildUnitPath(uid, unitMap, levelMap) : [],
          };
        });

      return res.json({
        mode: "search",
        levels,
        matchingUnits,
        matchingEmployees,
      });
    }

    const nodes = units
      .filter((u) => u.parentUnitId === parentUnitId)
      .filter((u) => allowedBranchIds === null || u.branchId === null || allowedBranchIds.includes(u.branchId))
      .map(serializeUnit);

    // Count employees without any dynamic unit assignment when loading roots
    const unassignedEmployeeCount =
      parentUnitId === null
        ? empRows.filter((e) => {
            if (allowedBranchIds !== null && (e.branchId === null || !allowedBranchIds.includes(e.branchId))) {
              return false;
            }
            return !assignments.some((a) => a.employeeId === e.id);
          }).length
        : 0;

    res.json({
      mode: "tree",
      parentUnitId,
      levels,
      nodes,
      unassignedEmployeeCount,
    });
  } catch (err) {
    console.error("Failed to fetch dynamic org chart:", err);
    res.status(500).json({ error: "Failed to load dynamic org chart" });
  }
});

// ============================================================================
// 4. Employee Organizational Assignments & Transfers (History Preserved)
// ============================================================================

router.get("/employees/:employeeId/assignments", async (req: AuthRequest, res) => {
  try {
    const employeeId = parsePositiveInt(req.params.employeeId);
    if (!employeeId) return res.status(400).json({ error: "Invalid employee ID." });

    const tid = req.auth!.tenantId;
    const isSelf = req.auth!.employeeId === employeeId;
    const tenantWide = isTenantWideScope(req.auth!);
    if (!isSelf && !tenantWide && !req.auth!.isBranchScoped) {
      const scope = await resolveTeamScope(req.auth!);
      if (!scope.allowedEmployeeIds.has(employeeId)) {
        return res.status(403).json({ error: "Forbidden: Not authorized to view this employee's assignments." });
      }
    }

    const [emp] = await db
      .select({
        id: employees.id,
        fullName: employees.fullName,
        employeeCode: employees.employeeCode,
        reportingManagerId: employees.reportingManagerId,
      })
      .from(employees)
      .where(and(eq(employees.id, employeeId), eq(employees.tenantId, tid)))
      .limit(1);
    if (!emp) return res.status(404).json({ error: "Employee not found." });

    const [{ levelMap, unitMap }, historyRows, allUsers, reportingMgr] = await Promise.all([
      getTenantHierarchyBundle(tid),
      db
        .select()
        .from(employeeOrgAssignments)
        .where(
          and(
            eq(employeeOrgAssignments.tenantId, tid),
            eq(employeeOrgAssignments.employeeId, employeeId)
          )
        )
        .orderBy(desc(employeeOrgAssignments.effectiveFrom), desc(employeeOrgAssignments.id)),
      db.select({ id: users.id, fullName: users.fullName }).from(users).where(eq(users.tenantId, tid)),
      emp.reportingManagerId
        ? db
            .select({ id: employees.id, fullName: employees.fullName, employeeCode: employees.employeeCode })
            .from(employees)
            .where(and(eq(employees.id, emp.reportingManagerId), eq(employees.tenantId, tid)))
            .limit(1)
        : Promise.resolve([]),
    ]);

    const userNameById = new Map(allUsers.map((u) => [u.id, u.fullName]));
    const enrichedHistory = historyRows.map((h) => {
      const path = buildUnitPath(h.organizationalUnitId, unitMap, levelMap);
      const unit = unitMap.get(h.organizationalUnitId);
      const level = unit ? levelMap.get(unit.levelId) : null;
      return {
        ...h,
        unitName: unit?.unitName ?? "Unknown",
        unitCode: unit?.unitCode ?? "",
        levelDisplayName: level?.displayName ?? "Unit",
        path,
        pathText: path.map((p) => p.unitName).join(" / "),
        assignedByName: h.assignedBy ? userNameById.get(h.assignedBy) ?? null : null,
      };
    });

    const current = enrichedHistory.find((h) => h.status === "active" && !h.effectiveTo) ?? null;
    res.json({
      employee: emp,
      reportingManager: reportingMgr[0] ?? null,
      currentAssignment: current,
      history: enrichedHistory,
    });
  } catch (err) {
    console.error("Failed to fetch employee org assignments:", err);
    res.status(500).json({ error: "Failed to load employee assignments" });
  }
});

router.put("/employees/:employeeId/assign", requirePermission("employees", "update"), async (req: AuthRequest, res) => {
  try {
    const employeeId = parsePositiveInt(req.params.employeeId);
    if (!employeeId) return res.status(400).json({ error: "Invalid employee ID." });

    const schema = z.object({
      organizationalUnitId: z.number().int().positive().nullable(),
      effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      remarks: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid assignment payload" });
    }

    const tid = req.auth!.tenantId;
    const [emp] = await db
      .select()
      .from(employees)
      .where(and(eq(employees.id, employeeId), eq(employees.tenantId, tid)))
      .limit(1);
    if (!emp) return res.status(404).json({ error: "Employee not found." });

    if (parsed.data.organizationalUnitId !== null) {
      const [unit] = await db
        .select()
        .from(orgUnits)
        .where(and(eq(orgUnits.id, parsed.data.organizationalUnitId), eq(orgUnits.tenantId, tid)))
        .limit(1);
      if (!unit) {
        return res.status(400).json({ error: "Selected organizational unit does not belong to this organization." });
      }
      if (unit.status !== "active") {
        return res.status(400).json({ error: "Cannot assign an employee to an inactive organizational unit." });
      }
    }

    const effectiveDate = parsed.data.effectiveDate || new Date().toISOString().slice(0, 10);
    const result = await assignEmployeeToOrgUnit(tid, {
      employeeId,
      organizationalUnitId: parsed.data.organizationalUnitId,
      effectiveDate,
      assignedByUserId: req.auth!.userId,
      remarks: parsed.data.remarks || "Organizational unit assignment updated",
    });

    if (result.changed) {
      await db.insert(employmentHistory).values({
        tenantId: tid,
        employeeId,
        eventType: "org_unit_change",
        description: "Organizational unit assignment updated",
        previousValue: result.previous ? String(result.previous.organizationalUnitId) : "None",
        newValue: result.current ? String(result.current.organizationalUnitId) : "None",
        effectiveDate,
        createdBy: req.auth!.userId,
      });

      await recordAuditLog({
        tenantId: tid,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: "employee.org_unit_assigned",
        resourceType: "employee",
        resourceId: employeeId,
        details: {
          previousUnitId: result.previous?.organizationalUnitId ?? null,
          newUnitId: result.current?.organizationalUnitId ?? null,
          effectiveDate,
        },
        ipAddress: req.ip,
      });
    }

    const { levelMap, unitMap } = await getTenantHierarchyBundle(tid);
    const path = result.current ? buildUnitPath(result.current.organizationalUnitId, unitMap, levelMap) : [];
    res.json({ assignment: result.current, path, changed: result.changed });
  } catch (err) {
    console.error("Failed to assign employee to org unit:", err);
    res.status(500).json({ error: "Failed to update employee organizational assignment" });
  }
});

router.get("/transfers", requirePermission("employees", "read"), async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const statusFilter = typeof req.query.status === "string" ? req.query.status : "all";
    const employeeIdFilter = req.query.employeeId ? parsePositiveInt(req.query.employeeId) : null;

    const [{ levelMap, unitMap }, transferRows, empRows, userRows] = await Promise.all([
      getTenantHierarchyBundle(tid),
      db
        .select()
        .from(orgTransferRequests)
        .where(eq(orgTransferRequests.tenantId, tid))
        .orderBy(desc(orgTransferRequests.createdAt)),
      db
        .select({ id: employees.id, fullName: employees.fullName, employeeCode: employees.employeeCode, branchId: employees.branchId })
        .from(employees)
        .where(eq(employees.tenantId, tid)),
      db.select({ id: users.id, fullName: users.fullName }).from(users).where(eq(users.tenantId, tid)),
    ]);

    const allowedBranchIds = resolveAllowedBranchIds(req.auth!);
    const empById = new Map(empRows.map((e) => [e.id, e]));
    const userById = new Map(userRows.map((u) => [u.id, u.fullName]));

    const filtered = transferRows.filter((t) => {
      const emp = empById.get(t.employeeId);
      if (allowedBranchIds !== null && (!emp || emp.branchId === null || !allowedBranchIds.includes(emp.branchId))) {
        return false;
      }
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (employeeIdFilter !== null && t.employeeId !== employeeIdFilter) return false;
      return true;
    });

    const enriched = filtered.map((t) => {
      const emp = empById.get(t.employeeId);
      const fromPath = t.fromUnitId ? buildUnitPath(t.fromUnitId, unitMap, levelMap) : [];
      const toPath = buildUnitPath(t.toUnitId, unitMap, levelMap);
      return {
        ...t,
        employeeName: emp?.fullName ?? "Unknown",
        employeeCode: emp?.employeeCode ?? "",
        fromPath,
        fromPathText: fromPath.map((p) => p.unitName).join(" / ") || "Unassigned",
        toPath,
        toPathText: toPath.map((p) => p.unitName).join(" / "),
        requestedByName: t.requestedBy ? userById.get(t.requestedBy) ?? null : null,
        reviewedByName: t.reviewedBy ? userById.get(t.reviewedBy) ?? null : null,
      };
    });

    res.json({ transfers: enriched });
  } catch (err) {
    console.error("Failed to list transfer requests:", err);
    res.status(500).json({ error: "Failed to load transfer requests" });
  }
});

router.post("/transfers", requirePermission("employees", "update"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      employeeId: z.number().int().positive(),
      toUnitId: z.number().int().positive(),
      effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reason: z.string().trim().min(2).max(300),
      remarks: z.string().trim().max(500).optional(),
      applyImmediately: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid transfer request" });
    }
    const tid = req.auth!.tenantId;

    const [emp] = await db
      .select()
      .from(employees)
      .where(and(eq(employees.id, parsed.data.employeeId), eq(employees.tenantId, tid)))
      .limit(1);
    if (!emp) return res.status(404).json({ error: "Employee not found." });

    const [{ levelMap, unitMap, activeAssignmentByEmp }] = await Promise.all([
      getTenantHierarchyBundle(tid),
    ]);

    const toUnit = unitMap.get(parsed.data.toUnitId);
    if (!toUnit) {
      return res.status(400).json({ error: "Destination organizational unit does not belong to this organization." });
    }
    if (toUnit.status !== "active") {
      return res.status(400).json({ error: "Cannot transfer an employee to an inactive unit." });
    }

    const activeAssign = activeAssignmentByEmp.get(emp.id) ?? null;
    const fromUnitId = activeAssign?.organizationalUnitId ?? null;
    if (fromUnitId === toUnit.id) {
      return res.status(400).json({ error: "Employee is already assigned to this organizational unit." });
    }

    const applyNow = Boolean(parsed.data.applyImmediately);
    const fromPathText = fromUnitId
      ? buildUnitPath(fromUnitId, unitMap, levelMap).map((p) => p.unitName).join(" / ")
      : "Unassigned";
    const toPathText = buildUnitPath(toUnit.id, unitMap, levelMap).map((p) => p.unitName).join(" / ");

    const [created] = await db
      .insert(orgTransferRequests)
      .values({
        tenantId: tid,
        employeeId: emp.id,
        fromUnitId,
        toUnitId: toUnit.id,
        effectiveDate: parsed.data.effectiveDate,
        reason: parsed.data.reason,
        remarks: parsed.data.remarks || null,
        status: applyNow ? "completed" : "pending",
        requestedBy: req.auth!.userId,
        reviewedBy: applyNow ? req.auth!.userId : null,
        reviewedAt: applyNow ? new Date() : null,
        reviewNotes: applyNow ? "Applied directly" : null,
      })
      .returning();

    if (applyNow) {
      await assignEmployeeToOrgUnit(tid, {
        employeeId: emp.id,
        organizationalUnitId: toUnit.id,
        effectiveDate: parsed.data.effectiveDate,
        assignedByUserId: req.auth!.userId,
        remarks: `${parsed.data.reason}${parsed.data.remarks ? ` — ${parsed.data.remarks}` : ""}`,
        statusForPrevious: "transferred",
      });

      await db.insert(employmentHistory).values({
        tenantId: tid,
        employeeId: emp.id,
        eventType: "org_transfer",
        description: `Transferred from ${fromPathText} to ${toPathText}`,
        previousValue: fromPathText,
        newValue: toPathText,
        effectiveDate: parsed.data.effectiveDate,
        createdBy: req.auth!.userId,
      });

      // Notify employee and destination unit head (non-blocking)
      const notifyTargets = new Set<number>();
      if (emp.userId) notifyTargets.add(emp.userId);
      if (toUnit.unitHeadEmployeeId) {
        const [headEmp] = await db
          .select({ userId: employees.userId })
          .from(employees)
          .where(and(eq(employees.id, toUnit.unitHeadEmployeeId), eq(employees.tenantId, tid)))
          .limit(1);
        if (headEmp?.userId) notifyTargets.add(headEmp.userId);
      }
      if (notifyTargets.size > 0) {
        await db.insert(notifications).values(
          Array.from(notifyTargets).map((userId) => ({
            tenantId: tid,
            userId,
            title: "Organizational Transfer Completed",
            message: `${emp.fullName} transferred from ${fromPathText} to ${toPathText} (effective ${parsed.data.effectiveDate}).`,
            category: "organization",
            linkPath: "/organization",
          }))
        );
      }
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: applyNow ? "org_transfer.completed" : "org_transfer.requested",
      resourceType: "org_transfer_request",
      resourceId: created.id,
      details: {
        employeeId: emp.id,
        fromUnitId,
        toUnitId: toUnit.id,
        effectiveDate: parsed.data.effectiveDate,
        reason: parsed.data.reason,
      },
      ipAddress: req.ip,
    });

    res.status(201).json({
      transfer: {
        ...created,
        fromPathText,
        toPathText,
      },
    });
  } catch (err) {
    console.error("Failed to create transfer request:", err);
    res.status(500).json({ error: "Failed to create transfer request" });
  }
});

router.post("/transfers/:id/review", requirePermission("employees", "update"), async (req: AuthRequest, res) => {
  try {
    const transferId = parsePositiveInt(req.params.id);
    if (!transferId) return res.status(400).json({ error: "Invalid transfer ID." });

    const schema = z.object({
      decision: z.enum(["approve", "reject"]),
      reviewNotes: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Provide decision: approve or reject." });
    }

    const tid = req.auth!.tenantId;
    const [transfer] = await db
      .select()
      .from(orgTransferRequests)
      .where(and(eq(orgTransferRequests.id, transferId), eq(orgTransferRequests.tenantId, tid)))
      .limit(1);
    if (!transfer) return res.status(404).json({ error: "Transfer request not found." });
    if (transfer.status !== "pending") {
      return res.status(409).json({ error: `Transfer request is already ${transfer.status}.` });
    }

    const isApprove = parsed.data.decision === "approve";
    const [updated] = await db
      .update(orgTransferRequests)
      .set({
        status: isApprove ? "completed" : "rejected",
        reviewedBy: req.auth!.userId,
        reviewedAt: new Date(),
        reviewNotes: parsed.data.reviewNotes || null,
      })
      .where(and(eq(orgTransferRequests.id, transferId), eq(orgTransferRequests.tenantId, tid)))
      .returning();

    if (isApprove) {
      const { levelMap, unitMap } = await getTenantHierarchyBundle(tid);
      const fromPathText = transfer.fromUnitId
        ? buildUnitPath(transfer.fromUnitId, unitMap, levelMap).map((p) => p.unitName).join(" / ")
        : "Unassigned";
      const toPathText = buildUnitPath(transfer.toUnitId, unitMap, levelMap).map((p) => p.unitName).join(" / ");

      await assignEmployeeToOrgUnit(tid, {
        employeeId: transfer.employeeId,
        organizationalUnitId: transfer.toUnitId,
        effectiveDate: transfer.effectiveDate,
        assignedByUserId: req.auth!.userId,
        remarks: `${transfer.reason}${parsed.data.reviewNotes ? ` — ${parsed.data.reviewNotes}` : ""}`,
        statusForPrevious: "transferred",
      });

      await db.insert(employmentHistory).values({
        tenantId: tid,
        employeeId: transfer.employeeId,
        eventType: "org_transfer",
        description: `Transfer approved: ${fromPathText} → ${toPathText}`,
        previousValue: fromPathText,
        newValue: toPathText,
        effectiveDate: transfer.effectiveDate,
        createdBy: req.auth!.userId,
      });

      const [emp] = await db
        .select({ userId: employees.userId, fullName: employees.fullName })
        .from(employees)
        .where(and(eq(employees.id, transfer.employeeId), eq(employees.tenantId, tid)))
        .limit(1);
      if (emp?.userId) {
        await db.insert(notifications).values({
          tenantId: tid,
          userId: emp.userId,
          title: "Organizational Transfer Approved",
          message: `Your transfer from ${fromPathText} to ${toPathText} (effective ${transfer.effectiveDate}) has been approved.`,
          category: "organization",
          linkPath: "/ess",
        });
      }
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: isApprove ? "org_transfer.approved" : "org_transfer.rejected",
      resourceType: "org_transfer_request",
      resourceId: transferId,
      details: { decision: parsed.data.decision, reviewNotes: parsed.data.reviewNotes || null },
      ipAddress: req.ip,
    });

    res.json({ transfer: updated });
  } catch (err) {
    console.error("Failed to review transfer request:", err);
    res.status(500).json({ error: "Failed to review transfer request" });
  }
});

// ============================================================================
// 5. Dynamic Level / Unit Reports & CSV Export (Rollup-enabled)
// ============================================================================

async function buildDynamicReportRows(
  tid: number,
  options: {
    levelId: number | null;
    unitId: number | null;
    fromDate: string;
    allowedBranchIds: number[] | null;
  }
) {
  const [{ levels, units, assignments, levelMap, unitMap }, empRows, attRows, leaveRows, projRows] =
    await Promise.all([
      getTenantHierarchyBundle(tid),
      db
        .select({
          id: employees.id,
          branchId: employees.branchId,
          employmentStatus: employees.employmentStatus,
        })
        .from(employees)
        .where(eq(employees.tenantId, tid)),
      db
        .select({
          employeeId: attendanceRecords.employeeId,
          status: attendanceRecords.status,
        })
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.tenantId, tid),
            gte(attendanceRecords.attendanceDate, options.fromDate)
          )
        ),
      db
        .select({
          employeeId: leaveRequests.employeeId,
          totalDays: leaveRequests.totalDays,
          status: leaveRequests.status,
        })
        .from(leaveRequests)
        .where(
          and(
            eq(leaveRequests.tenantId, tid),
            eq(leaveRequests.status, "approved"),
            gte(leaveRequests.startDate, options.fromDate)
          )
        ),
      db
        .select({
          employeeId: projectAssignments.employeeId,
          projectId: projectAssignments.projectId,
          status: projectAssignments.status,
        })
        .from(projectAssignments)
        .where(
          and(
            eq(projectAssignments.tenantId, tid),
            eq(projectAssignments.status, "active")
          )
        ),
    ]);

  const reportableLevels = levels.filter((l) => l.isActive && l.showInReports);
  const selectedLevelId =
    options.levelId ?? reportableLevels[0]?.id ?? levels[0]?.id ?? null;

  const allowedEmpSet = new Set(
    empRows
      .filter(
        (e) =>
          options.allowedBranchIds === null ||
          (e.branchId !== null && options.allowedBranchIds.includes(e.branchId))
      )
      .map((e) => e.id)
  );
  const empById = new Map(empRows.map((e) => [e.id, e]));

  let targetUnits = units;
  if (options.unitId !== null) {
    const scopeSet = getUnitDescendantIds(options.unitId, units);
    targetUnits = units.filter((u) => scopeSet.has(u.id));
  } else if (selectedLevelId !== null) {
    targetUnits = units.filter((u) => u.levelId === selectedLevelId);
  }

  const rows = targetUnits.map((u) => {
    const subtreeIds = getUnitDescendantIds(u.id, units);
    const directEmpIds = new Set<number>();
    const subtreeEmpIds = new Set<number>();
    for (const a of assignments) {
      if (!allowedEmpSet.has(a.employeeId)) continue;
      if (a.organizationalUnitId === u.id) directEmpIds.add(a.employeeId);
      if (subtreeIds.has(a.organizationalUnitId)) subtreeEmpIds.add(a.employeeId);
    }

    let activeCount = 0;
    let probationCount = 0;
    let inactiveCount = 0;
    for (const eid of subtreeEmpIds) {
      const status = empById.get(eid)?.employmentStatus;
      if (status === "active") activeCount += 1;
      else if (status === "probation") probationCount += 1;
      else if (status === "inactive") inactiveCount += 1;
    }

    let presentRecords = 0;
    let lateRecords = 0;
    let absentRecords = 0;
    for (const r of attRows) {
      if (!subtreeEmpIds.has(r.employeeId)) continue;
      if (r.status === "present" || r.status === "work_from_home") presentRecords += 1;
      else if (r.status === "late") lateRecords += 1;
      else if (r.status === "absent") absentRecords += 1;
    }

    let approvedLeaveDays = 0;
    for (const l of leaveRows) {
      if (!subtreeEmpIds.has(l.employeeId)) continue;
      approvedLeaveDays += Number(l.totalDays || 0);
    }

    const activeProjects = new Set<number>();
    let activeProjectAllocations = 0;
    for (const p of projRows) {
      if (!subtreeEmpIds.has(p.employeeId)) continue;
      activeProjects.add(p.projectId);
      activeProjectAllocations += 1;
    }

    const lvl = levelMap.get(u.levelId);
    const path = buildUnitPath(u.id, unitMap, levelMap);
    return {
      unitId: u.id,
      unitName: u.unitName,
      unitCode: u.unitCode,
      levelId: u.levelId,
      levelDisplayName: lvl?.displayName ?? "Unit",
      status: u.status,
      pathText: path.map((p) => p.unitName).join(" / "),
      directHeadcount: directEmpIds.size,
      totalHeadcount: subtreeEmpIds.size,
      activeCount,
      probationCount,
      inactiveCount,
      presentRecords,
      lateRecords,
      absentRecords,
      approvedLeaveDays: Number(approvedLeaveDays.toFixed(1)),
      activeProjectsCount: activeProjects.size,
      activeProjectAllocations,
    };
  });

  return { levels: reportableLevels, allLevels: levels, selectedLevelId, rows };
}

router.get("/reports/summary", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const levelId = req.query.levelId ? parsePositiveInt(req.query.levelId) : null;
    const unitId = req.query.unitId ? parsePositiveInt(req.query.unitId) : null;
    const rawFrom = typeof req.query.fromDate === "string" && isDateIso(req.query.fromDate)
      ? req.query.fromDate
      : new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);

    const data = await buildDynamicReportRows(tid, {
      levelId,
      unitId,
      fromDate: rawFrom,
      allowedBranchIds: resolveAllowedBranchIds(req.auth!),
    });

    res.json({ fromDate: rawFrom, ...data });
  } catch (err) {
    console.error("Failed to generate dynamic hierarchy report:", err);
    res.status(500).json({ error: "Failed to load dynamic hierarchy report" });
  }
});

router.get("/reports/export", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const levelId = req.query.levelId ? parsePositiveInt(req.query.levelId) : null;
    const unitId = req.query.unitId ? parsePositiveInt(req.query.unitId) : null;
    const rawFrom = typeof req.query.fromDate === "string" && isDateIso(req.query.fromDate)
      ? req.query.fromDate
      : new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);

    const data = await buildDynamicReportRows(tid, {
      levelId,
      unitId,
      fromDate: rawFrom,
      allowedBranchIds: resolveAllowedBranchIds(req.auth!),
    });

    const header = [
      "Unit Code",
      "Unit Name",
      "Level",
      "Full Path",
      "Status",
      "Direct Headcount",
      "Total Headcount (Rollup)",
      "Active",
      "Probation",
      "Inactive",
      "Present Records",
      "Late Records",
      "Absent Records",
      "Approved Leave Days",
      "Active Projects",
      "Project Allocations",
    ];
    const lines = [header.map((c) => csvCell(c)).join(",")];
    for (const r of data.rows) {
      lines.push(
        [
          r.unitCode,
          r.unitName,
          r.levelDisplayName,
          r.pathText,
          r.status,
          r.directHeadcount,
          r.totalHeadcount,
          r.activeCount,
          r.probationCount,
          r.inactiveCount,
          r.presentRecords,
          r.lateRecords,
          r.absentRecords,
          r.approvedLeaveDays,
          r.activeProjectsCount,
          r.activeProjectAllocations,
        ]
          .map((c) => csvCell(c))
          .join(",")
      );
    }

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="org-hierarchy-report-${rawFrom}.csv"`);
    res.send(lines.join("\n"));
  } catch (err) {
    console.error("Failed to export dynamic hierarchy report:", err);
    res.status(500).json({ error: "Failed to export dynamic hierarchy report" });
  }
});

// ============================================================================
// 6. Backward-Compatible Legacy Migration Endpoint
// ============================================================================

router.post("/migrate-legacy", requirePermission("organization", "create"), async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const result = await migrateLegacyDepartmentsForTenant(tid);

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "org_hierarchy.legacy_migrated",
      resourceType: "org_hierarchy",
      resourceId: tid,
      details: result,
      ipAddress: req.ip,
    });

    res.json({ ok: true, ...result });
  } catch (err) {
    console.error("Failed to migrate legacy departments:", err);
    res.status(500).json({ error: "Failed to migrate legacy departments" });
  }
});

// Suppress unused import lint warning for getLevelDescendantIds, projects, inArray
void getLevelDescendantIds;
void projects;
void inArray;

export default router;
