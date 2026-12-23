import { eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import {
  departments,
  employeeOrgAssignments,
  employees,
  orgUnits,
  projects,
  projectAssignments,
} from "../../db/schema.ts";
import { getUnitDescendantIds } from "./orgHierarchy.ts";
import {
  type AuthContext,
  isTenantWideScope,
  resolveAccessScope,
  resolveAllowedBranchIds,
} from "../middleware/auth.ts";

export interface TeamScope {
  /** Whether the actor is allowed to access tenant-wide or branch-wide records */
  isAdminOrHrScope: boolean;
  /** Authorized employee IDs the actor can view/manage in MSS */
  allowedEmployeeIds: Set<number>;
  /** Direct reports of actor's employeeId */
  directReportIds: Set<number>;
  /** Indirect reports (2+ levels below actor's employeeId) */
  indirectReportIds: Set<number>;
  /** Relationship map: employeeId -> "direct" | "indirect" | "managed" */
  relationshipMap: Map<number, "direct" | "indirect" | "managed">;
  /** Project IDs where the actor is designated Project Manager */
  managedProjectIds: Set<number>;
  /** Whether actor has manager-level HR/admin capabilities (cannot bypass private HR fields) */
  isHrOrAdminRole: boolean;
  /** True when user is Org Owner / Admin / HR Admin / Super Admin */
  canFinalizeHrApprovals: boolean;
}

const HR_ADMIN_SLUGS = new Set(["super_admin", "org_owner", "org_admin", "hr_admin", "branch_manager"]);

/**
 * Computes the server-authoritative reporting tree & authorized team scope
 * for an authenticated user. Fails closed for employees without manager access.
 * Supports both direct and indirect reports via cycle-safe BFS traversal.
 */
export async function resolveTeamScope(auth: AuthContext): Promise<TeamScope> {
  const tid = auth.tenantId;
  const accessScope = resolveAccessScope(auth);
  const tenantWide = isTenantWideScope(auth);
  const allowedBranchIds = resolveAllowedBranchIds(auth);
  const isHrOrAdminRole = auth.isPlatformAdmin || HR_ADMIN_SLUGS.has(auth.roleSlug);
  const canFinalizeHrApprovals =
    auth.isPlatformAdmin ||
    ["super_admin", "org_owner", "org_admin", "hr_admin", "hr_executive", "branch_manager"].includes(
      auth.roleSlug
    );

  const empty: TeamScope = {
    isAdminOrHrScope: false,
    allowedEmployeeIds: new Set(),
    directReportIds: new Set(),
    indirectReportIds: new Set(),
    relationshipMap: new Map(),
    managedProjectIds: new Set(),
    isHrOrAdminRole,
    canFinalizeHrApprovals,
  };

  if (accessScope === "employee_ess" && !auth.isPlatformAdmin) {
    return empty;
  }

  const [allEmps, allDepts, allProjects, allProjAssigns, allOrgUnits, allOrgAssigns] = await Promise.all([
    db
      .select({
        id: employees.id,
        branchId: employees.branchId,
        departmentId: employees.departmentId,
        reportingManagerId: employees.reportingManagerId,
      })
      .from(employees)
      .where(eq(employees.tenantId, tid)),
    db
      .select({ id: departments.id, headEmployeeId: departments.headEmployeeId })
      .from(departments)
      .where(eq(departments.tenantId, tid)),
    db
      .select({ id: projects.id, projectManagerId: projects.projectManagerId })
      .from(projects)
      .where(eq(projects.tenantId, tid)),
    db
      .select({ projectId: projectAssignments.projectId, employeeId: projectAssignments.employeeId, status: projectAssignments.status })
      .from(projectAssignments)
      .where(eq(projectAssignments.tenantId, tid)),
    db
      .select({
        id: orgUnits.id,
        parentUnitId: orgUnits.parentUnitId,
        unitHeadEmployeeId: orgUnits.unitHeadEmployeeId,
      })
      .from(orgUnits)
      .where(eq(orgUnits.tenantId, tid)),
    db
      .select({
        employeeId: employeeOrgAssignments.employeeId,
        organizationalUnitId: employeeOrgAssignments.organizationalUnitId,
        status: employeeOrgAssignments.status,
      })
      .from(employeeOrgAssignments)
      .where(eq(employeeOrgAssignments.tenantId, tid)),
  ]);

  const directReportIds = new Set<number>();
  const indirectReportIds = new Set<number>();
  const allowedEmployeeIds = new Set<number>();
  const relationshipMap = new Map<number, "direct" | "indirect" | "managed">();
  const managedProjectIds = new Set<number>();

  if (auth.employeeId) {
    for (const p of allProjects) {
      if (p.projectManagerId === auth.employeeId) {
        managedProjectIds.add(p.id);
      }
    }
  }

  // Build adjacency list: managerId -> direct report employee IDs
  const childrenMap = new Map<number, number[]>();
  for (const emp of allEmps) {
    if (emp.reportingManagerId) {
      const list = childrenMap.get(emp.reportingManagerId) ?? [];
      list.push(emp.id);
      childrenMap.set(emp.reportingManagerId, list);
    }
  }

  // Cycle-safe BFS from actor's employeeId for direct & indirect reports
  if (auth.employeeId) {
    const visited = new Set<number>([auth.employeeId]);
    const queue: Array<{ id: number; depth: number }> = [{ id: auth.employeeId, depth: 0 }];

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const kids = childrenMap.get(curr.id) ?? [];
      for (const kidId of kids) {
        if (visited.has(kidId)) continue;
        visited.add(kidId);
        if (curr.depth === 0) {
          directReportIds.add(kidId);
          relationshipMap.set(kidId, "direct");
        } else {
          indirectReportIds.add(kidId);
          relationshipMap.set(kidId, "indirect");
        }
        allowedEmployeeIds.add(kidId);
        queue.push({ id: kidId, depth: curr.depth + 1 });
      }
    }
  }

  // Department heads & dynamic org unit heads also see employees inside units they lead
  if (auth.employeeId && auth.roleSlug === "department_manager") {
    const headedDeptIds = new Set(
      allDepts.filter((d) => d.headEmployeeId === auth.employeeId).map((d) => d.id)
    );
    for (const emp of allEmps) {
      if (
        emp.id !== auth.employeeId &&
        emp.departmentId &&
        headedDeptIds.has(emp.departmentId) &&
        !allowedEmployeeIds.has(emp.id)
      ) {
        allowedEmployeeIds.add(emp.id);
        relationshipMap.set(emp.id, "managed");
      }
    }

    const headedUnits = allOrgUnits.filter((u) => u.unitHeadEmployeeId === auth.employeeId);
    if (headedUnits.length > 0) {
      const coveredUnitIds = new Set<number>();
      for (const hu of headedUnits) {
        for (const descId of getUnitDescendantIds(hu.id, allOrgUnits)) {
          coveredUnitIds.add(descId);
        }
      }
      for (const oa of allOrgAssigns) {
        if (
          oa.status === "active" &&
          coveredUnitIds.has(oa.organizationalUnitId) &&
          oa.employeeId !== auth.employeeId &&
          !allowedEmployeeIds.has(oa.employeeId)
        ) {
          allowedEmployeeIds.add(oa.employeeId);
          relationshipMap.set(oa.employeeId, "managed");
        }
      }
    }
  }

  // Project managers see active members on projects they manage
  if (auth.employeeId && managedProjectIds.size > 0 && auth.roleSlug === "project_manager") {
    for (const pa of allProjAssigns) {
      if (
        managedProjectIds.has(pa.projectId) &&
        pa.status !== "released" &&
        pa.employeeId !== auth.employeeId &&
        !allowedEmployeeIds.has(pa.employeeId)
      ) {
        allowedEmployeeIds.add(pa.employeeId);
        relationshipMap.set(pa.employeeId, "managed");
      }
    }
  }

  // Tenant-wide admin/HR or branch-scoped Branch Manager
  if (tenantWide || auth.isBranchScoped) {
    for (const emp of allEmps) {
      if (
        allowedBranchIds === null ||
        (emp.branchId !== null && allowedBranchIds.includes(emp.branchId))
      ) {
        allowedEmployeeIds.add(emp.id);
        if (!relationshipMap.has(emp.id)) {
          relationshipMap.set(emp.id, "managed");
        }
      }
    }
    return {
      isAdminOrHrScope: true,
      allowedEmployeeIds,
      directReportIds,
      indirectReportIds,
      relationshipMap,
      managedProjectIds,
      isHrOrAdminRole,
      canFinalizeHrApprovals,
    };
  }

  return {
    isAdminOrHrScope: false,
    allowedEmployeeIds,
    directReportIds,
    indirectReportIds,
    relationshipMap,
    managedProjectIds,
    isHrOrAdminRole,
    canFinalizeHrApprovals,
  };
}

/** Strict server-side ownership assertion for a single target employee inside MSS. */
export function assertEmployeeInScope(scope: TeamScope, targetEmployeeId: number): boolean {
  return scope.allowedEmployeeIds.has(targetEmployeeId);
}
