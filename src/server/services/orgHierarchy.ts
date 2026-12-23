import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import {
  departments,
  employeeOrgAssignments,
  employees,
  orgHierarchyLevels,
  orgUnitHeadHistory,
  orgUnits,
} from "../../db/schema.ts";

export interface HierarchyPathSegment {
  unitId: number;
  unitName: string;
  unitCode: string;
  levelId: number;
  levelName: string;
  displayName: string;
  pluralName: string;
  status: "active" | "inactive";
}

export type OrgLevelRow = typeof orgHierarchyLevels.$inferSelect;
export type OrgUnitRow = typeof orgUnits.$inferSelect;

export function slugifyLevelName(input: string): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || `level_${Date.now().toString(36)}`;
}

export function normalizeUnitCode(input: string): string {
  return input
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Cycle-safe check for hierarchy level parent-child links.
 * Returns true if setting candidateId's parentLevelId to newParentLevelId creates a cycle.
 */
export function wouldCreateLevelCycle(
  levels: Array<{ id: number; parentLevelId: number | null }>,
  candidateId: number | null,
  newParentLevelId: number | null
): boolean {
  if (newParentLevelId === null) return false;
  if (candidateId !== null && candidateId === newParentLevelId) return true;

  const byId = new Map(levels.map((l) => [l.id, l]));
  const visited = new Set<number>();
  if (candidateId !== null) visited.add(candidateId);

  let cursor: number | null = newParentLevelId;
  while (cursor !== null) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = byId.get(cursor)?.parentLevelId ?? null;
  }
  return false;
}

/**
 * Cycle-safe check for organizational unit parent-child links.
 * Returns true if setting candidateId's parentUnitId to newParentUnitId creates a cycle.
 */
export function wouldCreateUnitCycle(
  units: Array<{ id: number; parentUnitId: number | null }>,
  candidateId: number | null,
  newParentUnitId: number | null
): boolean {
  if (newParentUnitId === null) return false;
  if (candidateId !== null && candidateId === newParentUnitId) return true;

  const byId = new Map(units.map((u) => [u.id, u]));
  const visited = new Set<number>();
  if (candidateId !== null) visited.add(candidateId);

  let cursor: number | null = newParentUnitId;
  while (cursor !== null) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = byId.get(cursor)?.parentUnitId ?? null;
  }
  return false;
}

/**
 * Builds the root-to-unit path for any organizational unit of arbitrary depth.
 * Cycle-protected in case of malformed external data.
 */
export function buildUnitPath(
  unitId: number,
  unitMap: Map<number, OrgUnitRow>,
  levelMap: Map<number, OrgLevelRow>
): HierarchyPathSegment[] {
  const segments: HierarchyPathSegment[] = [];
  const visited = new Set<number>();
  let cursor: number | null = unitId;

  while (cursor !== null && !visited.has(cursor)) {
    visited.add(cursor);
    const unit = unitMap.get(cursor);
    if (!unit) break;
    const level = levelMap.get(unit.levelId);
    segments.push({
      unitId: unit.id,
      unitCode: unit.unitCode,
      unitName: unit.unitName,
      levelId: unit.levelId,
      levelName: level?.levelName ?? "unit",
      displayName: level?.displayName ?? "Unit",
      pluralName: level?.pluralName ?? "Units",
      status: unit.status,
    });
    cursor = unit.parentUnitId;
  }

  return segments.reverse();
}

/**
 * Returns a Set containing unitId and all descendant unit IDs (cycle-safe BFS).
 */
export function getUnitDescendantIds(
  rootUnitId: number,
  units: Array<{ id: number; parentUnitId: number | null }>
): Set<number> {
  const childrenByParent = new Map<number, number[]>();
  for (const u of units) {
    if (u.parentUnitId !== null) {
      const list = childrenByParent.get(u.parentUnitId) ?? [];
      list.push(u.id);
      childrenByParent.set(u.parentUnitId, list);
    }
  }

  const result = new Set<number>([rootUnitId]);
  const queue: number[] = [rootUnitId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const kids = childrenByParent.get(curr) ?? [];
    for (const kid of kids) {
      if (!result.has(kid)) {
        result.add(kid);
        queue.push(kid);
      }
    }
  }
  return result;
}

/**
 * Returns a Set containing levelId and all descendant level IDs.
 */
export function getLevelDescendantIds(
  rootLevelId: number,
  levels: Array<{ id: number; parentLevelId: number | null }>
): Set<number> {
  const childrenByParent = new Map<number, number[]>();
  for (const l of levels) {
    if (l.parentLevelId !== null) {
      const list = childrenByParent.get(l.parentLevelId) ?? [];
      list.push(l.id);
      childrenByParent.set(l.parentLevelId, list);
    }
  }
  const result = new Set<number>([rootLevelId]);
  const queue: number[] = [rootLevelId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const kids = childrenByParent.get(curr) ?? [];
    for (const kid of kids) {
      if (!result.has(kid)) {
        result.add(kid);
        queue.push(kid);
      }
    }
  }
  return result;
}

export async function getTenantHierarchyBundle(tid: number) {
  const [levels, units, assignments] = await Promise.all([
    db
      .select()
      .from(orgHierarchyLevels)
      .where(eq(orgHierarchyLevels.tenantId, tid))
      .orderBy(asc(orgHierarchyLevels.displayOrder), asc(orgHierarchyLevels.id)),
    db
      .select()
      .from(orgUnits)
      .where(eq(orgUnits.tenantId, tid))
      .orderBy(asc(orgUnits.unitName), asc(orgUnits.id)),
    db
      .select()
      .from(employeeOrgAssignments)
      .where(
        and(
          eq(employeeOrgAssignments.tenantId, tid),
          eq(employeeOrgAssignments.status, "active"),
          isNull(employeeOrgAssignments.effectiveTo)
        )
      ),
  ]);

  const levelMap = new Map(levels.map((l) => [l.id, l]));
  const unitMap = new Map(units.map((u) => [u.id, u]));
  const activeAssignmentByEmp = new Map<number, typeof employeeOrgAssignments.$inferSelect>();
  for (const a of assignments) {
    const prev = activeAssignmentByEmp.get(a.employeeId);
    if (!prev || a.id > prev.id) {
      activeAssignmentByEmp.set(a.employeeId, a);
    }
  }

  return { levels, units, assignments, levelMap, unitMap, activeAssignmentByEmp };
}

/**
 * Validates that a unit's parentUnitId satisfies the level's parentLevelId configuration.
 */
export function validateUnitParentLevelRule(
  level: OrgLevelRow,
  parentUnit: OrgUnitRow | null
): { ok: true } | { ok: false; error: string } {
  if (level.parentLevelId === null) {
    if (parentUnit !== null) {
      return {
        ok: false,
        error: `"${level.displayName}" is configured as a top-level unit and cannot have a parent unit.`,
      };
    }
    return { ok: true };
  }

  if (parentUnit === null) {
    return {
      ok: false,
      error: `"${level.displayName}" requires a parent unit at its configured parent level.`,
    };
  }

  if (parentUnit.levelId !== level.parentLevelId) {
    return {
      ok: false,
      error: `Selected parent unit does not match the allowed parent hierarchy level for "${level.displayName}".`,
    };
  }

  return { ok: true };
}

/**
 * Idempotently syncs a legacy department row into org_units without dropping or modifying
 * any legacy data. Creates the default "Department" level for the tenant if none exists.
 */
export async function syncLegacyDepartmentToOrgUnit(
  tid: number,
  dept: typeof departments.$inferSelect
): Promise<OrgUnitRow> {
  const [existingUnit] = await db
    .select()
    .from(orgUnits)
    .where(and(eq(orgUnits.tenantId, tid), eq(orgUnits.legacyDepartmentId, dept.id)))
    .limit(1);

  if (existingUnit) {
    const [updated] = await db
      .update(orgUnits)
      .set({
        unitName: dept.name,
        branchId: dept.branchId,
        description: dept.description,
        unitHeadEmployeeId: dept.headEmployeeId ?? existingUnit.unitHeadEmployeeId,
        updatedAt: new Date(),
      })
      .where(and(eq(orgUnits.id, existingUnit.id), eq(orgUnits.tenantId, tid)))
      .returning();
    return updated;
  }

  let [deptLevel] = await db
    .select()
    .from(orgHierarchyLevels)
    .where(and(eq(orgHierarchyLevels.tenantId, tid), eq(orgHierarchyLevels.levelName, "department")))
    .limit(1);

  if (!deptLevel) {
    const existingLevels = await db
      .select({ id: orgHierarchyLevels.id, displayOrder: orgHierarchyLevels.displayOrder })
      .from(orgHierarchyLevels)
      .where(eq(orgHierarchyLevels.tenantId, tid))
      .orderBy(asc(orgHierarchyLevels.displayOrder));

    const maxOrder = existingLevels.reduce((max, l) => Math.max(max, l.displayOrder), 0);
    const [createdLevel] = await db
      .insert(orgHierarchyLevels)
      .values({
        tenantId: tid,
        levelName: "department",
        displayName: "Department",
        pluralName: "Departments",
        description: "Default level for organization departments",
        displayOrder: maxOrder + 1,
        parentLevelId: null,
        isRequired: false,
        isActive: true,
        showInEmployeeForm: true,
        showInReports: true,
      })
      .returning();
    deptLevel = createdLevel;
  }

  const baseCode = normalizeUnitCode(dept.code || dept.name) || `DEPT-${dept.id}`;
  let finalCode = baseCode;
  const [dupCode] = await db
    .select({ id: orgUnits.id })
    .from(orgUnits)
    .where(and(eq(orgUnits.tenantId, tid), eq(orgUnits.unitCode, baseCode)))
    .limit(1);
  if (dupCode) {
    finalCode = `${baseCode}-D${dept.id}`;
  }

  const [createdUnit] = await db
    .insert(orgUnits)
    .values({
      tenantId: tid,
      levelId: deptLevel.id,
      parentUnitId: null,
      branchId: dept.branchId,
      unitName: dept.name,
      unitCode: finalCode,
      unitHeadEmployeeId: dept.headEmployeeId ?? null,
      description: dept.description,
      status: "active",
      legacyDepartmentId: dept.id,
    })
    .returning();

  return createdUnit;
}

/**
 * Idempotently migrates all legacy departments and employee department links for a tenant
 * into the dynamic org hierarchy tables without deleting or overwriting existing records.
 */
export async function migrateLegacyDepartmentsForTenant(tid: number): Promise<{
  levelsCreated: number;
  unitsCreated: number;
  assignmentsCreated: number;
}> {
  const [existingLevelsBefore, deptRows, empRows, existingAssigns] = await Promise.all([
    db.select().from(orgHierarchyLevels).where(eq(orgHierarchyLevels.tenantId, tid)),
    db.select().from(departments).where(eq(departments.tenantId, tid)).orderBy(asc(departments.id)),
    db.select().from(employees).where(eq(employees.tenantId, tid)),
    db
      .select()
      .from(employeeOrgAssignments)
      .where(
        and(
          eq(employeeOrgAssignments.tenantId, tid),
          eq(employeeOrgAssignments.status, "active")
        )
      ),
  ]);

  if (deptRows.length === 0) {
    return { levelsCreated: 0, unitsCreated: 0, assignmentsCreated: 0 };
  }

  let levelsCreated = 0;
  let unitsCreated = 0;
  let assignmentsCreated = 0;

  let deptLevel = existingLevelsBefore.find((l) => l.levelName === "department");
  if (!deptLevel) {
    const maxOrder = existingLevelsBefore.reduce((m, l) => Math.max(m, l.displayOrder), 0);
    const [created] = await db
      .insert(orgHierarchyLevels)
      .values({
        tenantId: tid,
        levelName: "department",
        displayName: "Department",
        pluralName: "Departments",
        description: "Default migrated department level",
        displayOrder: maxOrder + 1,
        parentLevelId: null,
        isRequired: false,
        isActive: true,
        showInEmployeeForm: true,
        showInReports: true,
      })
      .returning();
    deptLevel = created;
    levelsCreated = 1;
  }

  const existingUnits = await db.select().from(orgUnits).where(eq(orgUnits.tenantId, tid));
  const byLegacyDept = new Map<number, OrgUnitRow>();
  const usedCodes = new Set<string>();
  for (const u of existingUnits) {
    usedCodes.add(u.unitCode.toUpperCase());
    if (u.legacyDepartmentId !== null) {
      byLegacyDept.set(u.legacyDepartmentId, u);
    }
  }

  for (const d of deptRows) {
    if (byLegacyDept.has(d.id)) continue;
    const baseCode = normalizeUnitCode(d.code || d.name) || `DEPT-${d.id}`;
    let finalCode = baseCode;
    if (usedCodes.has(finalCode)) {
      finalCode = `${baseCode}-D${d.id}`;
    }
    usedCodes.add(finalCode);

    const [createdUnit] = await db
      .insert(orgUnits)
      .values({
        tenantId: tid,
        levelId: deptLevel.id,
        parentUnitId: null,
        branchId: d.branchId,
        unitName: d.name,
        unitCode: finalCode,
        unitHeadEmployeeId: d.headEmployeeId ?? null,
        description: d.description,
        status: "active",
        legacyDepartmentId: d.id,
      })
      .returning();
    byLegacyDept.set(d.id, createdUnit);
    unitsCreated += 1;

    if (d.headEmployeeId) {
      await db.insert(orgUnitHeadHistory).values({
        tenantId: tid,
        orgUnitId: createdUnit.id,
        employeeId: d.headEmployeeId,
        action: "assigned",
        effectiveFrom: new Date().toISOString().slice(0, 10),
        remarks: "Migrated from legacy department head",
      });
    }
  }

  const assignedEmpIds = new Set(existingAssigns.map((a) => a.employeeId));
  for (const emp of empRows) {
    if (!emp.departmentId || assignedEmpIds.has(emp.id)) continue;
    const mappedUnit = byLegacyDept.get(emp.departmentId);
    if (!mappedUnit) continue;

    await db.insert(employeeOrgAssignments).values({
      tenantId: tid,
      employeeId: emp.id,
      organizationalUnitId: mappedUnit.id,
      effectiveFrom: emp.dateOfJoining || new Date().toISOString().slice(0, 10),
      effectiveTo: null,
      remarks: "Migrated from legacy department assignment",
      status: "active",
    });
    assignedEmpIds.add(emp.id);
    assignmentsCreated += 1;
  }

  return { levelsCreated, unitsCreated, assignmentsCreated };
}

/**
 * Atomically ends any active assignment for an employee and inserts a new active assignment,
 * preserving complete assignment history. Optionally syncs legacy employees.departmentId
 * when the target unit corresponds to a legacy department.
 */
export async function assignEmployeeToOrgUnit(
  tid: number,
  params: {
    employeeId: number;
    organizationalUnitId: number | null;
    effectiveDate: string;
    assignedByUserId: number | null;
    remarks?: string | null;
    statusForPrevious?: "transferred" | "ended";
  }
) {
  return db.transaction(async (tx) => {
    const [active] = await tx
      .select()
      .from(employeeOrgAssignments)
      .where(
        and(
          eq(employeeOrgAssignments.tenantId, tid),
          eq(employeeOrgAssignments.employeeId, params.employeeId),
          eq(employeeOrgAssignments.status, "active"),
          isNull(employeeOrgAssignments.effectiveTo)
        )
      )
      .orderBy(sql`${employeeOrgAssignments.id} DESC`)
      .limit(1);

    if (active && params.organizationalUnitId === active.organizationalUnitId) {
      return { previous: active, current: active, changed: false };
    }

    if (active) {
      await tx
        .update(employeeOrgAssignments)
        .set({
          effectiveTo: params.effectiveDate,
          status: params.statusForPrevious ?? (params.organizationalUnitId ? "transferred" : "ended"),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(employeeOrgAssignments.id, active.id),
            eq(employeeOrgAssignments.tenantId, tid)
          )
        );
    }

    if (params.organizationalUnitId === null) {
      return { previous: active ?? null, current: null, changed: Boolean(active) };
    }

    const [targetUnit] = await tx
      .select()
      .from(orgUnits)
      .where(and(eq(orgUnits.id, params.organizationalUnitId), eq(orgUnits.tenantId, tid)))
      .limit(1);

    if (!targetUnit) {
      throw new Error("TARGET_UNIT_NOT_FOUND");
    }

    const [created] = await tx
      .insert(employeeOrgAssignments)
      .values({
        tenantId: tid,
        employeeId: params.employeeId,
        organizationalUnitId: targetUnit.id,
        effectiveFrom: params.effectiveDate,
        effectiveTo: null,
        assignedBy: params.assignedByUserId,
        remarks: params.remarks || null,
        status: "active",
      })
      .returning();

    // Keep legacy employees.departmentId synchronized when target unit maps to a legacy department
    if (targetUnit.legacyDepartmentId !== null) {
      await tx
        .update(employees)
        .set({ departmentId: targetUnit.legacyDepartmentId })
        .where(and(eq(employees.id, params.employeeId), eq(employees.tenantId, tid)));
    }

    return { previous: active ?? null, current: created, changed: true };
  });
}
