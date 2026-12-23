import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Briefcase,
  Building2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Layers,
  ListTree,
  MapPin,
  Network,
  Search,
  Table2,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  Avatar,
  Drawer,
  StatusText,
  TableSkeleton,
  inputClass,
  secondaryBtnClass,
  tableBodyClass,
  tableCardClass,
  tableClass,
  tableHeadRowClass,
  tableRowClass,
} from "../ui/Primitives.tsx";

export interface HierarchyOrg {
  id: number;
  name: string;
  workspaceCode: string;
  industry: string;
}

export interface HierarchyBranch {
  id: number;
  name: string;
  code: string;
  city: string | null;
  country: string | null;
  isHeadquarters: boolean;
  managerUserId: number | null;
  managerName: string | null;
  employeeCount: number;
}

export interface HierarchyDepartment {
  id: number;
  name: string;
  code: string;
  branchId: number | null;
  branchName: string | null;
}

export interface HierarchyDesignation {
  id: number;
  title: string;
  level: string;
  departmentId: number | null;
  departmentName: string | null;
  branchId: number | null;
  branchName: string | null;
}

export interface HierarchyEmployee {
  id: number;
  employeeCode: string;
  fullName: string;
  avatarUrl: string | null;
  branchId: number | null;
  branchName: string | null;
  departmentId: number | null;
  departmentName: string | null;
  designationId: number | null;
  designationTitle: string | null;
  designationLevel: string | null;
  reportingManagerId: number | null;
  reportingManagerName: string | null;
  orgUnitId?: number | null;
  orgPath?: Array<{
    unitId: number;
    unitName: string;
    unitCode: string;
    levelId: number;
    displayName: string;
  }>;
  orgPathText?: string | null;
  employmentStatus: string;
}

export interface HierarchyPayload {
  organization: HierarchyOrg;
  branches: HierarchyBranch[];
  departments: HierarchyDepartment[];
  designations: HierarchyDesignation[];
  employees: HierarchyEmployee[];
  allEmployees: HierarchyEmployee[];
  filteredBranchId: number | null;
}

export interface ComputedEmployeeHierarchy {
  employee: HierarchyEmployee;
  managerChain: HierarchyEmployee[]; // Top-most leader first -> direct manager last
  directReports: HierarchyEmployee[];
  totalReportsCount: number;
  structuralPath: Array<{ label: string; value: string; tone: "org" | "branch" | "dept" | "desig" | "emp" }>;
}

export function computeEmployeeHierarchy(
  employee: HierarchyEmployee,
  allEmployees: HierarchyEmployee[],
  organizationName: string
): ComputedEmployeeHierarchy {
  const byId = new Map(allEmployees.map((e) => [e.id, e]));

  // Walk upward safely with cycle protection
  const upward: HierarchyEmployee[] = [];
  const visitedUp = new Set<number>([employee.id]);
  let cursor = employee.reportingManagerId;
  while (cursor !== null && !visitedUp.has(cursor)) {
    const mgr = byId.get(cursor);
    if (!mgr) break;
    visitedUp.add(mgr.id);
    upward.push(mgr);
    cursor = mgr.reportingManagerId;
  }
  const managerChain = upward.reverse();

  const directReports = allEmployees
    .filter((e) => e.reportingManagerId === employee.id && e.id !== employee.id)
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  // Count full reporting subtree safely
  const visitedDown = new Set<number>([employee.id]);
  const stack = [...directReports];
  let totalReportsCount = 0;
  while (stack.length > 0) {
    const next = stack.pop()!;
    if (visitedDown.has(next.id)) continue;
    visitedDown.add(next.id);
    totalReportsCount += 1;
    for (const child of allEmployees) {
      if (child.reportingManagerId === next.id && !visitedDown.has(child.id)) {
        stack.push(child);
      }
    }
  }

  const structuralPath: ComputedEmployeeHierarchy["structuralPath"] = [
    { label: "Organisation", value: organizationName, tone: "org" },
    ...(employee.branchName ? [{ label: "Branch", value: employee.branchName, tone: "branch" as const }] : []),
    ...(employee.orgPath && employee.orgPath.length > 0
      ? employee.orgPath.map((seg) => ({
          label: seg.displayName,
          value: seg.unitName,
          tone: "dept" as const,
        }))
      : [{ label: "Department", value: employee.departmentName || "Unassigned Dept", tone: "dept" as const }]),
    {
      label: "Designation",
      value: employee.designationTitle
        ? `${employee.designationTitle}${employee.designationLevel ? ` (${employee.designationLevel})` : ""}`
        : "Member",
      tone: "desig",
    },
    { label: "Employee", value: employee.fullName, tone: "emp" },
  ];

  return { employee, managerChain, directReports, totalReportsCount, structuralPath };
}

const STEP_TONES: Record<
  "org" | "branch" | "dept" | "desig" | "emp",
  string
> = {
  org: "bg-stone-900 text-white border-stone-800",
  branch: "bg-orange-50 text-orange-800 border-orange-200/90",
  dept: "bg-emerald-50 text-emerald-800 border-emerald-200/90",
  desig: "bg-indigo-50 text-indigo-800 border-indigo-200/90",
  emp: "bg-amber-50 text-amber-900 border-amber-300",
};

const STEP_ICONS = {
  org: Building2,
  branch: MapPin,
  dept: Layers,
  desig: Briefcase,
  emp: Users,
};

export const EmployeeHierarchyCard: React.FC<{
  employee: HierarchyEmployee;
  allEmployees: HierarchyEmployee[];
  organizationName: string;
  isCurrentUser?: boolean;
  compact?: boolean;
  onSelectEmployee?: (emp: HierarchyEmployee) => void;
  onOpenProfile?: (employeeId: number) => void;
  onOpenFullExplorer?: () => void;
}> = ({
  employee,
  allEmployees,
  organizationName,
  isCurrentUser = false,
  compact = false,
  onSelectEmployee,
  onOpenProfile,
  onOpenFullExplorer,
}) => {
  const computed = useMemo(
    () => computeEmployeeHierarchy(employee, allEmployees, organizationName),
    [employee, allEmployees, organizationName]
  );

  return (
    <div className="bg-surface border border-border-subtle rounded-2xl p-5 space-y-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar src={employee.avatarUrl} name={employee.fullName} size={compact ? "sm" : "md"} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-ink truncate">
                {employee.fullName}
                {isCurrentUser && (
                  <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                    You
                  </span>
                )}
              </h3>
              <StatusText status={employee.employmentStatus} />
            </div>
            <p className="text-[11px] text-ink-muted mt-0.5 font-mono">
              {employee.employeeCode} · {employee.designationTitle || "Member"}
              {employee.designationLevel ? ` (${employee.designationLevel})` : ""}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {onOpenFullExplorer && (
            <button
              type="button"
              onClick={onOpenFullExplorer}
              className="text-xs font-semibold text-primary hover:text-primary-hover inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Network className="w-3.5 h-3.5" /> Full Org Tree
            </button>
          )}
          {onOpenProfile && (
            <button
              type="button"
              onClick={() => onOpenProfile(employee.id)}
              className={`${secondaryBtnClass} !py-1.5 !px-3`}
            >
              Open Profile <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Dimension 1: Structural Hierarchy Path */}
      <div className="space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
          <ListTree className="w-3.5 h-3.5 text-emerald-600" />
          Organisation Mapping (Org → Branch → Dept → Designation → Employee)
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {computed.structuralPath.map((step, idx) => {
            const Icon = STEP_ICONS[step.tone];
            return (
              <React.Fragment key={step.label}>
                <div
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs ${STEP_TONES[step.tone]}`}
                >
                  <Icon className="w-3 h-3 shrink-0 opacity-80" />
                  <span className="text-[10px] opacity-75 hidden sm:inline">{step.label}:</span>
                  <span className="font-semibold">{step.value}</span>
                </div>
                {idx < computed.structuralPath.length - 1 && (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Dimension 2: Reporting Line Up */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-border-subtle">
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
            <GitBranch className="w-3.5 h-3.5 text-orange-600" />
            Reporting Chain (Upward)
          </p>
          {computed.managerChain.length === 0 ? (
            <div className="px-3 py-2.5 rounded-xl bg-stone-50 border border-border-subtle text-xs text-ink-muted">
              Top of reporting line — no higher reporting manager assigned.
            </div>
          ) : (
            <div className="space-y-1.5">
              {computed.managerChain.map((mgr, idx) => (
                <button
                  key={mgr.id}
                  type="button"
                  onClick={() => onSelectEmployee?.(mgr)}
                  disabled={!onSelectEmployee}
                  className={`w-full text-left flex items-center gap-2.5 px-3 py-2 rounded-xl border border-border-subtle bg-surface-subtle/50 transition-colors ${
                    onSelectEmployee ? "hover:bg-orange-50/70 hover:border-orange-200 cursor-pointer" : ""
                  }`}
                  style={{ marginLeft: `${Math.min(idx * 10, 30)}px`, width: `calc(100% - ${Math.min(idx * 10, 30)}px)` }}
                >
                  <Avatar src={mgr.avatarUrl} name={mgr.fullName} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-ink truncate">{mgr.fullName}</p>
                    <p className="text-[10px] text-ink-muted truncate">
                      {mgr.designationTitle || "Member"} · {mgr.departmentName || "Unassigned"}
                    </p>
                  </div>
                  <span className="text-[10px] font-mono text-ink-muted shrink-0">
                    {idx === computed.managerChain.length - 1 ? "Direct Mgr" : `L${idx + 1}`}
                  </span>
                </button>
              ))}
              <div
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl border border-amber-300 bg-amber-50/70"
                style={{
                  marginLeft: `${Math.min(computed.managerChain.length * 10, 30)}px`,
                  width: `calc(100% - ${Math.min(computed.managerChain.length * 10, 30)}px)`,
                }}
              >
                <Avatar src={employee.avatarUrl} name={employee.fullName} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-amber-950 truncate">
                    {employee.fullName}
                    {isCurrentUser ? " (You)" : ""}
                  </p>
                  <p className="text-[10px] text-amber-800/80 truncate">
                    {employee.designationTitle || "Member"} · {employee.departmentName || "Unassigned"}
                  </p>
                </div>
                <span className="text-[10px] font-semibold text-amber-800 shrink-0">Selected</span>
              </div>
            </div>
          )}
        </div>

        {/* Direct Reports Down */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-indigo-600" />
              Direct Reports ({computed.directReports.length})
            </p>
            {computed.totalReportsCount > computed.directReports.length && (
              <span className="text-[10px] font-mono text-ink-muted">
                {computed.totalReportsCount} total team
              </span>
            )}
          </div>
          {computed.directReports.length === 0 ? (
            <div className="px-3 py-2.5 rounded-xl bg-stone-50 border border-border-subtle text-xs text-ink-muted">
              No direct reports assigned under this employee.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
              {computed.directReports.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => onSelectEmployee?.(sub)}
                  disabled={!onSelectEmployee}
                  className={`w-full text-left flex items-center gap-2.5 px-3 py-2 rounded-xl border border-border-subtle bg-surface transition-colors ${
                    onSelectEmployee ? "hover:bg-indigo-50/60 hover:border-indigo-200 cursor-pointer" : ""
                  }`}
                >
                  <Avatar src={sub.avatarUrl} name={sub.fullName} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-ink truncate">{sub.fullName}</p>
                    <p className="text-[10px] text-ink-muted truncate">
                      {sub.designationTitle || "Member"} · {sub.departmentName || "Unassigned"} ·{" "}
                      {sub.branchName || "Unassigned"}
                    </p>
                  </div>
                  <span className="text-[10px] font-mono text-ink-muted shrink-0">
                    {sub.employeeCode}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const HierarchyExplorer: React.FC<{
  focusEmployeeId?: number | null;
  onOpenEmployeeProfile?: (employeeId: number) => void;
  title?: string;
  subtitle?: string;
}> = ({
  focusEmployeeId = null,
  onOpenEmployeeProfile,
  title = "Complete Organisation Hierarchy",
  subtitle = "Every employee's structural path (Org → Branch → Department → Designation) and reporting chain",
}) => {
  const { apiFetch } = useAuth();
  const [payload, setPayload] = useState<HierarchyPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"structure" | "reporting" | "table">("structure");
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [selectedEmployee, setSelectedEmployee] = useState<HierarchyEmployee | null>(null);
  const [collapsedNodes, setCollapsedNodes] = useState<Set<string>>(new Set());

  const loadHierarchy = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = branchFilter !== "all" ? `?branchId=${encodeURIComponent(branchFilter)}` : "";
      const res = await apiFetch<HierarchyPayload>(`/api/organization/hierarchy${qs}`);
      setPayload(res);
    } catch (err: any) {
      setError(err.message || "Failed to load hierarchy");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, branchFilter]);

  useEffect(() => {
    loadHierarchy();
  }, [loadHierarchy]);

  const toggleNode = (key: string) => {
    setCollapsedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const query = search.trim().toLowerCase();

  const matchingEmployees = useMemo(() => {
    if (!payload) return [];
    const list = payload.employees;
    if (!query) return list;
    return list.filter((e) =>
      [
        e.fullName,
        e.employeeCode,
        e.branchName,
        e.departmentName,
        e.designationTitle,
        e.designationLevel,
        e.reportingManagerName,
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(query))
    );
  }, [payload, query]);

  // Cycle-safe & orphan-safe roots for reporting tree
  const reportingRoots = useMemo(() => {
    const visibleIds = new Set(matchingEmployees.map((e) => e.id));
    const roots = matchingEmployees.filter(
      (e) => !e.reportingManagerId || !visibleIds.has(e.reportingManagerId) || e.reportingManagerId === e.id
    );
    // Catch any isolated cycle where no node has an external root
    if (roots.length === 0 && matchingEmployees.length > 0) {
      return [matchingEmployees[0]];
    }
    return roots;
  }, [matchingEmployees]);

  if (loading && !payload) {
    return <TableSkeleton rows={6} cols={4} />;
  }

  if (error || !payload) {
    return (
      <div className={`${tableCardClass} p-6 text-center space-y-2`}>
        <p className="text-sm font-semibold text-ink">Unable to load organisation hierarchy</p>
        <p className="text-xs text-ink-muted">{error || "Please try again."}</p>
        <button type="button" onClick={loadHierarchy} className={secondaryBtnClass}>
          Retry
        </button>
      </div>
    );
  }

  const { organization, branches, departments, allEmployees } = payload;

  // Build structural grouping: Branch -> Department -> Designation -> Employees
  const branchGroups: Array<{
    key: string;
    branchId: number | null;
    name: string;
    code: string;
    isHeadquarters: boolean;
    managerName: string | null;
    departments: Array<{
      key: string;
      name: string;
      code: string;
      designations: Array<{
        key: string;
        title: string;
        level: string | null;
        employees: HierarchyEmployee[];
      }>;
    }>;
    totalEmployees: number;
  }> = [];

  const targetBranches =
    branchFilter === "all"
      ? [
          ...branches,
          ...(matchingEmployees.some((e) => e.branchId === null)
            ? [
                {
                  id: -1,
                  name: "Unassigned Branch",
                  code: "NONE",
                  city: null,
                  country: null,
                  isHeadquarters: false,
                  managerUserId: null,
                  managerName: null,
                  employeeCount: 0,
                },
              ]
            : []),
        ]
      : branches.filter((b) => String(b.id) === branchFilter);

  for (const br of targetBranches) {
    const isUnassigned = br.id === -1;
    const brEmps = matchingEmployees.filter((e) =>
      isUnassigned ? e.branchId === null : e.branchId === br.id
    );
    if (query && brEmps.length === 0) continue;

    // Departments linked to this branch + departments referenced by employees in this branch
    const deptIdsInBranch = new Set<number | null>();
    for (const d of departments) {
      if (!isUnassigned && d.branchId === br.id) deptIdsInBranch.add(d.id);
    }
    for (const e of brEmps) {
      deptIdsInBranch.add(e.departmentId ?? null);
    }

    const deptGroups: (typeof branchGroups)[number]["departments"] = [];
    for (const deptId of deptIdsInBranch) {
      const deptObj = deptId !== null ? departments.find((d) => d.id === deptId) : null;
      const dEmps = brEmps.filter((e) => (e.departmentId ?? null) === deptId);
      if (query && dEmps.length === 0) continue;
      // Skip empty shared/unassigned dept bucket if no employees
      if (deptId === null && dEmps.length === 0) continue;

      const desigMap = new Map<
        string,
        { key: string; title: string; level: string | null; employees: HierarchyEmployee[] }
      >();
      for (const emp of dEmps) {
        const dKey = emp.designationId ? `desig-${emp.designationId}` : "desig-none";
        if (!desigMap.has(dKey)) {
          desigMap.set(dKey, {
            key: `${br.id}-${deptId ?? "none"}-${dKey}`,
            title: emp.designationTitle || "Member / Unassigned",
            level: emp.designationLevel,
            employees: [],
          });
        }
        desigMap.get(dKey)!.employees.push(emp);
      }

      deptGroups.push({
        key: `dept-${br.id}-${deptId ?? "none"}`,
        name: deptObj?.name || "Unassigned Department",
        code: deptObj?.code || "—",
        designations: Array.from(desigMap.values()).sort((a, b) =>
          (a.level || "ZZ").localeCompare(b.level || "ZZ")
        ),
      });
    }

    branchGroups.push({
      key: `br-${br.id}`,
      branchId: isUnassigned ? null : br.id,
      name: br.name,
      code: br.code,
      isHeadquarters: br.isHeadquarters,
      managerName: br.managerName,
      departments: deptGroups,
      totalEmployees: brEmps.length,
    });
  }

  const renderReportingNode = (
    node: HierarchyEmployee,
    depth: number,
    visited: Set<number>
  ): React.ReactNode => {
    if (visited.has(node.id)) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(node.id);

    const children = matchingEmployees.filter(
      (e) => e.reportingManagerId === node.id && e.id !== node.id && !nextVisited.has(e.id)
    );
    const isFocus = focusEmployeeId !== null && node.id === focusEmployeeId;
    const toneClass =
      isFocus
        ? "ring-2 ring-amber-400 bg-amber-50 border-amber-300 text-ink"
        : depth === 0
        ? "bg-gradient-to-br from-stone-900 via-stone-800 to-emerald-950 text-white border-stone-800"
        : depth === 1
        ? "bg-orange-50/70 border-orange-200/90 text-ink"
        : "bg-surface border-border-subtle text-ink hover:border-orange-200";

    const collapseKey = `rep-${node.id}`;
    const isCollapsed = collapsedNodes.has(collapseKey);

    return (
      <div key={node.id}>
        <div className="inline-flex items-center gap-1.5">
          {children.length > 0 ? (
            <button
              type="button"
              onClick={() => toggleNode(collapseKey)}
              className="p-1 rounded-md text-slate-400 hover:text-ink hover:bg-stone-100"
              aria-label={isCollapsed ? "Expand reports" : "Collapse reports"}
            >
              {isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          ) : (
            <span className="w-5.5 inline-block" />
          )}

          <button
            type="button"
            onClick={() => setSelectedEmployee(node)}
            className={`text-left inline-flex items-center gap-3 px-3.5 py-2.5 rounded-xl border shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:-translate-y-0.5 cursor-pointer ${toneClass}`}
          >
            <Avatar src={node.avatarUrl} name={node.fullName} size="sm" />
            <div>
              <p className={`text-xs font-semibold ${depth === 0 && !isFocus ? "text-white" : "text-ink"}`}>
                {node.fullName}
                {isFocus && (
                  <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-200 text-amber-900">
                    You
                  </span>
                )}
              </p>
              <p
                className={`text-[11px] ${
                  depth === 0 && !isFocus ? "text-emerald-200" : "text-ink-muted"
                }`}
              >
                {node.designationTitle || "Member"}
                {node.departmentName ? ` · ${node.departmentName}` : ""}
                {node.branchName ? ` · ${node.branchName}` : ""}
              </p>
            </div>
            {children.length > 0 && (
              <span
                className={`ml-1 text-[10px] font-mono px-1.5 py-0.5 rounded ${
                  depth === 0 && !isFocus
                    ? "bg-white/15 text-emerald-100"
                    : "bg-stone-100 text-slate-600"
                }`}
              >
                {children.length}
              </span>
            )}
          </button>
        </div>

        {children.length > 0 && !isCollapsed && (
          <div className="ml-8 pl-4 border-l border-border-subtle space-y-2.5 mt-2.5">
            {children.map((child) => renderReportingNode(child, depth + 1, nextVisited))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className={tableCardClass}>
        <div className="p-5 border-b border-border-subtle flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-ink">{title}</h2>
            <p className="text-[11px] text-ink-muted mt-0.5">{subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg bg-stone-100 text-ink">
              {matchingEmployees.length} employee{matchingEmployees.length === 1 ? "" : "s"}
            </span>
            <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg bg-orange-50 text-orange-700 border border-orange-200/80">
              {branches.length} branch{branches.length === 1 ? "" : "es"}
            </span>
          </div>
        </div>

        {/* Controls Bar */}
        <div className="p-4 bg-surface-subtle/50 border-b border-border-subtle flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search employee, code, branch, dept, role..."
                className={`${inputClass} !pl-9 !pr-8 !py-2`}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-ink"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className={`${inputClass} !w-auto !py-2 text-xs`}
              aria-label="Filter hierarchy by branch"
            >
              <option value="all">All Branches ({branches.length})</option>
              {branches.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.name} ({b.employeeCount})
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex rounded-xl border border-border-subtle bg-surface p-0.5 text-xs">
            {[
              { key: "structure", label: "Org Structure", icon: ListTree },
              { key: "reporting", label: "Reporting Tree", icon: GitBranch },
              { key: "table", label: "All Paths", icon: Table2 },
            ].map((item) => {
              const Icon = item.icon;
              const active = viewMode === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setViewMode(item.key as any)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors whitespace-nowrap ${
                    active
                      ? "bg-stone-900 text-white shadow-xs"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* View Body */}
        {viewMode === "structure" && (
          <div className="p-5 space-y-4 overflow-x-auto">
            {/* Root Organization Banner */}
            <div className="inline-flex items-center gap-3 px-4 py-2.5 rounded-xl bg-stone-900 text-white shadow-xs">
              <Building2 className="w-4 h-4 text-orange-400" />
              <div>
                <p className="text-xs font-bold">{organization.name}</p>
                <p className="text-[10px] text-stone-300 font-mono">
                  {organization.workspaceCode} · {organization.industry}
                </p>
              </div>
            </div>

            {branchGroups.length === 0 ? (
              <p className="text-xs text-ink-muted py-6 pl-4">
                No branches or employees match this filter yet.
              </p>
            ) : (
              <div className="ml-5 pl-5 border-l-2 border-stone-200 space-y-4">
                {branchGroups.map((br) => {
                  const brCollapsed = collapsedNodes.has(br.key);
                  return (
                    <div key={br.key} className="space-y-2.5">
                      <button
                        type="button"
                        onClick={() => toggleNode(br.key)}
                        className="w-full text-left flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-orange-50/80 border border-orange-200/90 hover:bg-orange-50 transition-colors"
                      >
                        <div className="flex items-center gap-2.5">
                          {brCollapsed ? (
                            <ChevronRight className="w-4 h-4 text-orange-600" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-orange-600" />
                          )}
                          <MapPin className="w-4 h-4 text-orange-600" />
                          <div>
                            <p className="text-xs font-semibold text-orange-950">
                              {br.name}{" "}
                              <span className="font-mono font-normal text-orange-700">
                                ({br.code})
                              </span>
                              {br.isHeadquarters && (
                                <span className="ml-2 px-1.5 py-0.5 rounded bg-orange-200/70 text-[10px] font-semibold text-orange-900">
                                  HQ
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-orange-800/80">
                              Branch Manager: {br.managerName || "Not assigned"}
                            </p>
                          </div>
                        </div>
                        <span className="font-mono text-[11px] font-semibold text-orange-800 bg-white/80 px-2 py-0.5 rounded-md border border-orange-200">
                          {br.totalEmployees} employee{br.totalEmployees === 1 ? "" : "s"}
                        </span>
                      </button>

                      {!brCollapsed && (
                        <div className="ml-6 pl-5 border-l border-orange-200 space-y-3">
                          {br.departments.length === 0 ? (
                            <p className="text-[11px] text-ink-muted py-1">
                              No departments mapped to this branch yet.
                            </p>
                          ) : (
                            br.departments.map((dept) => {
                              const deptCollapsed = collapsedNodes.has(dept.key);
                              const deptEmpCount = dept.designations.reduce(
                                (sum, d) => sum + d.employees.length,
                                0
                              );
                              return (
                                <div key={dept.key} className="space-y-2">
                                  <button
                                    type="button"
                                    onClick={() => toggleNode(dept.key)}
                                    className="w-full text-left flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-emerald-50/70 border border-emerald-200/90 hover:bg-emerald-50 transition-colors"
                                  >
                                    <div className="flex items-center gap-2">
                                      {deptCollapsed ? (
                                        <ChevronRight className="w-3.5 h-3.5 text-emerald-700" />
                                      ) : (
                                        <ChevronDown className="w-3.5 h-3.5 text-emerald-700" />
                                      )}
                                      <Layers className="w-3.5 h-3.5 text-emerald-700" />
                                      <span className="text-xs font-semibold text-emerald-950">
                                        {dept.name}
                                      </span>
                                      <span className="text-[10px] font-mono text-emerald-700">
                                        ({dept.code})
                                      </span>
                                    </div>
                                    <span className="text-[10px] font-mono text-emerald-800">
                                      {deptEmpCount} emp
                                    </span>
                                  </button>

                                  {!deptCollapsed && (
                                    <div className="ml-6 pl-4 border-l border-emerald-200 space-y-2.5">
                                      {dept.designations.length === 0 ? (
                                        <p className="text-[11px] text-ink-muted py-1">
                                          No employees assigned in this department.
                                        </p>
                                      ) : (
                                        dept.designations.map((desig) => (
                                          <div key={desig.key} className="space-y-1.5">
                                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200/80 text-[11px] font-semibold text-indigo-900">
                                              <Briefcase className="w-3 h-3 text-indigo-600" />
                                              {desig.title}
                                              {desig.level && (
                                                <span className="font-mono text-[10px] text-indigo-600">
                                                  · {desig.level}
                                                </span>
                                              )}
                                            </div>
                                            <div className="ml-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                              {desig.employees.map((emp) => {
                                                const isFocus =
                                                  focusEmployeeId !== null &&
                                                  emp.id === focusEmployeeId;
                                                return (
                                                  <button
                                                    key={emp.id}
                                                    type="button"
                                                    onClick={() => setSelectedEmployee(emp)}
                                                    className={`text-left flex items-center gap-2.5 px-3 py-2 rounded-xl border transition-all cursor-pointer ${
                                                      isFocus
                                                        ? "bg-amber-50 border-amber-300 ring-1 ring-amber-300"
                                                        : "bg-surface border-border-subtle hover:border-orange-300 hover:bg-orange-50/30"
                                                    }`}
                                                  >
                                                    <Avatar
                                                      src={emp.avatarUrl}
                                                      name={emp.fullName}
                                                      size="sm"
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                      <p className="text-xs font-semibold text-ink truncate">
                                                        {emp.fullName}
                                                        {isFocus ? " (You)" : ""}
                                                      </p>
                                                      <p className="text-[10px] text-ink-muted truncate">
                                                        Reports to:{" "}
                                                        {emp.reportingManagerName || "Top Level"}
                                                      </p>
                                                    </div>
                                                  </button>
                                                );
                                              })}
                                            </div>
                                          </div>
                                        ))
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {viewMode === "reporting" && (
          <div className="p-6 overflow-x-auto">
            {reportingRoots.length === 0 ? (
              <p className="text-xs text-ink-muted">No employees found for this filter.</p>
            ) : (
              <div className="space-y-4">
                {reportingRoots.map((root) => renderReportingNode(root, 0, new Set()))}
              </div>
            )}
          </div>
        )}

        {viewMode === "table" && (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Org → Branch → Dept → Designation</th>
                  <th className="py-3 px-4">Reporting Chain (Upward)</th>
                  <th className="py-3 px-4 text-right">Direct Reports</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {matchingEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 px-4 text-center text-xs text-ink-muted">
                      No employees match your filter.
                    </td>
                  </tr>
                ) : (
                  matchingEmployees.map((emp) => {
                    const info = computeEmployeeHierarchy(emp, allEmployees, organization.name);
                    const isFocus = focusEmployeeId !== null && emp.id === focusEmployeeId;
                    return (
                      <tr
                        key={emp.id}
                        onClick={() => setSelectedEmployee(emp)}
                        className={`${tableRowClass} cursor-pointer ${
                          isFocus ? "bg-amber-50/60" : ""
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <Avatar src={emp.avatarUrl} name={emp.fullName} size="sm" />
                            <div>
                              <p className="font-semibold text-ink">
                                {emp.fullName}
                                {isFocus && (
                                  <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                    You
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] font-mono text-ink-muted">
                                {emp.employeeCode}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-ink">
                          <span className="font-medium">{organization.name}</span>
                          <span className="text-slate-400 mx-1">→</span>
                          <span className="text-orange-700 font-medium">
                            {emp.branchName || "Unassigned"}
                          </span>
                          <span className="text-slate-400 mx-1">→</span>
                          <span className="text-emerald-700 font-medium">
                            {emp.departmentName || "Unassigned"}
                          </span>
                          <span className="text-slate-400 mx-1">→</span>
                          <span className="text-indigo-700 font-medium">
                            {emp.designationTitle || "Member"}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-ink-muted">
                          {info.managerChain.length === 0 ? (
                            <span className="italic">Top of reporting line</span>
                          ) : (
                            info.managerChain.map((m) => m.fullName).join(" → ")
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-ink tabular-nums">
                          {info.directReports.length}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Selected Employee Complete Hierarchy Drawer */}
      <Drawer
        open={Boolean(selectedEmployee)}
        onClose={() => setSelectedEmployee(null)}
        title="Employee Complete Hierarchy"
        subtitle={selectedEmployee ? `${selectedEmployee.fullName} · ${selectedEmployee.employeeCode}` : ""}
        widthClass="max-w-2xl"
      >
        {selectedEmployee && (
          <EmployeeHierarchyCard
            employee={selectedEmployee}
            allEmployees={allEmployees}
            organizationName={organization.name}
            isCurrentUser={focusEmployeeId !== null && selectedEmployee.id === focusEmployeeId}
            onSelectEmployee={(emp) => setSelectedEmployee(emp)}
            onOpenProfile={onOpenEmployeeProfile}
          />
        )}
      </Drawer>
    </div>
  );
};
