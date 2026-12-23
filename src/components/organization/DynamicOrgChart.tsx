import React, { useCallback, useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Layers,
  Search,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  Avatar,
  EmptyState,
  StatusText,
  TableSkeleton,
  inputClass,
} from "../ui/Primitives.tsx";

interface ChartNode {
  id: number;
  unitName: string;
  unitCode: string;
  status: "active" | "inactive";
  levelId: number;
  levelDisplayName: string;
  levelOrder: number;
  parentUnitId: number | null;
  headEmployeeName: string | null;
  headEmployeeAvatar: string | null;
  childUnitCount: number;
  directEmployeeCount: number;
  totalEmployeeCount: number;
  path: Array<{ unitId: number; unitName: string; displayName: string }>;
  employees?: Array<{
    id: number;
    fullName: string;
    employeeCode: string;
    avatarUrl: string | null;
    designationTitle: string | null;
    reportingManagerName: string | null;
    employmentStatus: string;
  }>;
}

/**
 * Lazy, on-demand expandable organizational chart supporting unlimited depth.
 * Only fetches child units when a node is expanded so large orgs remain fast.
 */
export const DynamicOrgChart: React.FC<{
  organizationName: string;
  onNotify?: (msg: string, tone?: "ok" | "err") => void;
  refreshSignal?: number;
}> = ({ organizationName, onNotify, refreshSignal = 0 }) => {
  const { apiFetch } = useAuth();
  const [roots, setRoots] = useState<ChartNode[]>([]);
  const [childrenCache, setChildrenCache] = useState<Record<number, ChartNode[]>>({});
  const [employeesCache, setEmployeesCache] = useState<Record<number, NonNullable<ChartNode["employees"]>>>({});
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [loadingNode, setLoadingNode] = useState<Set<number>>(new Set());
  const [loadingRoots, setLoadingRoots] = useState(true);
  const [unassignedCount, setUnassignedCount] = useState(0);

  const [search, setSearch] = useState("");
  const [searchResult, setSearchResult] = useState<{
    matchingUnits: ChartNode[];
    matchingEmployees: Array<{
      id: number;
      fullName: string;
      employeeCode: string;
      designationTitle: string | null;
      reportingManagerName: string | null;
      path: Array<{ unitId: number; unitName: string; displayName: string }>;
    }>;
  } | null>(null);

  const loadRoots = useCallback(async () => {
    setLoadingRoots(true);
    try {
      const res = await apiFetch<{
        nodes: ChartNode[];
        unassignedEmployeeCount: number;
      }>("/api/org-hierarchy/chart?parentUnitId=root&includeEmployees=true");
      setRoots(res.nodes || []);
      setUnassignedCount(res.unassignedEmployeeCount || 0);
      setChildrenCache({});
      setExpanded(new Set());
      const empMap: Record<number, NonNullable<ChartNode["employees"]>> = {};
      for (const n of res.nodes || []) {
        if (n.employees) empMap[n.id] = n.employees;
      }
      setEmployeesCache(empMap);
    } catch (err: any) {
      onNotify?.(err.message || "Failed to load dynamic org chart", "err");
    } finally {
      setLoadingRoots(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    loadRoots();
  }, [loadRoots, refreshSignal]);

  useEffect(() => {
    const q = search.trim();
    if (!q) {
      setSearchResult(null);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch<any>(`/api/org-hierarchy/chart?search=${encodeURIComponent(q)}`)
        .then((res) =>
          setSearchResult({
            matchingUnits: res.matchingUnits || [],
            matchingEmployees: res.matchingEmployees || [],
          })
        )
        .catch(() => setSearchResult(null));
    }, 250);
    return () => clearTimeout(timer);
  }, [apiFetch, search]);

  const toggleExpand = async (node: ChartNode) => {
    if (expanded.has(node.id)) {
      const next = new Set(expanded);
      next.delete(node.id);
      setExpanded(next);
      return;
    }

    if (!childrenCache[node.id] && node.childUnitCount > 0) {
      setLoadingNode((prev) => new Set(prev).add(node.id));
      try {
        const res = await apiFetch<{ nodes: ChartNode[] }>(
          `/api/org-hierarchy/chart?parentUnitId=${node.id}&includeEmployees=true`
        );
        setChildrenCache((prev) => ({ ...prev, [node.id]: res.nodes || [] }));
        setEmployeesCache((prev) => {
          const next = { ...prev };
          for (const child of res.nodes || []) {
            if (child.employees) next[child.id] = child.employees;
          }
          return next;
        });
      } catch (err: any) {
        onNotify?.(err.message || "Failed to expand unit", "err");
      } finally {
        setLoadingNode((prev) => {
          const next = new Set(prev);
          next.delete(node.id);
          return next;
        });
      }
    }

    setExpanded((prev) => new Set(prev).add(node.id));
  };

  const renderNode = (node: ChartNode, depth = 0) => {
    const isExpanded = expanded.has(node.id);
    const isLoading = loadingNode.has(node.id);
    const children = childrenCache[node.id] || [];
    const directEmps = employeesCache[node.id] || [];
    const canExpand = node.childUnitCount > 0 || directEmps.length > 0;

    return (
      <div key={node.id} className="space-y-1.5">
        <div
          style={{ marginLeft: `${depth * 24}px` }}
          className="rounded-xl border border-border-subtle bg-surface p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-orange-200 transition-colors"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {canExpand ? (
                <button
                  type="button"
                  onClick={() => toggleExpand(node)}
                  className="p-1 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle shrink-0"
                  aria-label={isExpanded ? "Collapse" : "Expand"}
                >
                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronRight className="w-4 h-4" />
                  )}
                </button>
              ) : (
                <span className="w-6 shrink-0" />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-orange-700 bg-orange-50 px-2 py-0.5 rounded">
                    {node.levelDisplayName}
                  </span>
                  <span className="text-sm font-semibold text-ink truncate">{node.unitName}</span>
                  <span className="text-[11px] font-mono text-ink-muted">{node.unitCode}</span>
                  {node.status === "inactive" && <StatusText status="inactive" />}
                </div>
                {node.headEmployeeName && (
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
                    <Avatar src={node.headEmployeeAvatar} name={node.headEmployeeName} size="sm" />
                    <span>
                      Head: <strong className="font-medium text-ink">{node.headEmployeeName}</strong>
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-ink-muted">
              {node.childUnitCount > 0 && (
                <span>{node.childUnitCount} sub-unit{node.childUnitCount === 1 ? "" : "s"}</span>
              )}
              <span className="inline-flex items-center gap-1 text-ink font-semibold">
                <Users className="w-3.5 h-3.5 text-primary" />
                {node.totalEmployeeCount}
              </span>
            </div>
          </div>
        </div>

        {isLoading && (
          <div style={{ marginLeft: `${(depth + 1) * 24}px` }} className="text-xs text-ink-muted py-1 px-2">
            Loading child units...
          </div>
        )}

        {isExpanded && (
          <div className="space-y-1.5">
            {children.map((child) => renderNode(child, depth + 1))}
            {directEmps.length > 0 && (
              <div
                style={{ marginLeft: `${(depth + 1) * 24}px` }}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1"
              >
                {directEmps.map((emp) => (
                  <div
                    key={emp.id}
                    className="p-2.5 rounded-lg bg-canvas border border-border-subtle flex items-center gap-2.5"
                  >
                    <Avatar src={emp.avatarUrl} name={emp.fullName} size="sm" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink truncate">{emp.fullName}</div>
                      <div className="text-[11px] text-ink-muted truncate">
                        {emp.designationTitle || "Member"} · {emp.employeeCode}
                      </div>
                      {emp.reportingManagerName && (
                        <div className="text-[10px] text-ink-muted truncate">
                          Reports to: {emp.reportingManagerName}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search any unit or employee across all levels..."
            className={`${inputClass} pl-8 pr-8`}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {unassignedCount > 0 && (
          <span className="text-xs text-ink-muted">
            {unassignedCount} employee{unassignedCount === 1 ? "" : "s"} not yet assigned to a unit
          </span>
        )}
      </div>

      {searchResult ? (
        <div className="space-y-4">
          <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Matching Units ({searchResult.matchingUnits.length})
            </h4>
            {searchResult.matchingUnits.length === 0 ? (
              <p className="text-xs text-ink-muted">No matching units found.</p>
            ) : (
              <div className="space-y-2">
                {searchResult.matchingUnits.map((u) => (
                  <div key={u.id} className="p-3 rounded-xl bg-surface border border-border-subtle">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-orange-700 bg-orange-50 px-1.5 py-0.5 rounded mr-2">
                          {u.levelDisplayName}
                        </span>
                        <span className="text-sm font-semibold text-ink">{u.unitName}</span>
                        <span className="text-[11px] font-mono text-ink-muted ml-2">{u.unitCode}</span>
                      </div>
                      <span className="text-xs font-mono text-ink-muted">{u.totalEmployeeCount} people</span>
                    </div>
                    <div className="text-xs text-ink-muted mt-1">
                      Path: {u.path.map((p) => p.unitName).join(" / ")}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Matching Employees ({searchResult.matchingEmployees.length})
            </h4>
            {searchResult.matchingEmployees.length === 0 ? (
              <p className="text-xs text-ink-muted">No matching employees found.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {searchResult.matchingEmployees.map((emp) => (
                  <div key={emp.id} className="p-3 rounded-xl bg-surface border border-border-subtle">
                    <div className="text-sm font-semibold text-ink">
                      {emp.fullName}{" "}
                      <span className="text-[11px] font-mono font-normal text-ink-muted">
                        ({emp.employeeCode})
                      </span>
                    </div>
                    <div className="text-xs text-ink-muted mt-0.5">
                      Org Path:{" "}
                      {emp.path.length > 0
                        ? emp.path.map((p) => `${p.unitName}`).join(" / ")
                        : "Unassigned"}
                    </div>
                    {emp.reportingManagerName && (
                      <div className="text-[11px] text-ink-muted">
                        Reporting Manager: {emp.reportingManagerName}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : loadingRoots ? (
        <TableSkeleton rows={4} cols={3} />
      ) : roots.length === 0 ? (
        <EmptyState
          title="No dynamic organizational tree yet"
          description="Define hierarchy levels in Structure Settings and add root units in Org Units & Transfers to visualize your tree here."
        />
      ) : (
        <div className="space-y-2.5">
          <div className="rounded-xl bg-stone-900 text-white px-4 py-3 flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-orange-400" />
            <span className="text-sm font-semibold">{organizationName}</span>
            <span className="text-xs text-stone-400">
              Click any unit to expand sub-units & assigned employees on demand
            </span>
          </div>
          {roots.map((r) => renderNode(r, 0))}
        </div>
      )}
    </div>
  );
};
