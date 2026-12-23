import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  MoveRight,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  Avatar,
  Drawer,
  EmptyState,
  StatusText,
  TableSkeleton,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
  tableBodyClass,
  tableCardClass,
  tableClass,
  tableHeadRowClass,
  tableRowClass,
} from "../ui/Primitives.tsx";
import { DynamicOrgUnitSelect, type OrgLevelOption } from "./DynamicOrgUnitSelect.tsx";

interface UnitRecord {
  id: number;
  levelId: number;
  levelDisplayName: string;
  parentUnitId: number | null;
  parentUnitName: string | null;
  branchId: number | null;
  branchName: string | null;
  unitName: string;
  unitCode: string;
  unitHeadEmployeeId: number | null;
  headEmployeeName: string | null;
  description: string | null;
  status: "active" | "inactive";
  childUnitCount: number;
  directEmployeeCount: number;
  totalEmployeeCount: number;
  pathText: string;
}

interface TransferRecord {
  id: number;
  employeeId: number;
  employeeName: string;
  employeeCode: string;
  fromPathText: string;
  toPathText: string;
  effectiveDate: string;
  reason: string;
  remarks: string | null;
  status: "pending" | "approved" | "rejected" | "completed";
  requestedByName: string | null;
  reviewedByName: string | null;
  createdAt: string;
}

export const OrgUnitsManager: React.FC<{
  employees: Array<{ id: number; fullName: string; employeeCode: string }>;
  branches: Array<{ id: number; name: string; code: string }>;
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  refreshSignal?: number;
}> = ({ employees, branches, onNotify, refreshSignal = 0 }) => {
  const { apiFetch, hasPermission } = useAuth();
  const canCreate = hasPermission("organization", "create");
  const canUpdate = hasPermission("organization", "update");
  const canDelete = hasPermission("organization", "delete");
  const canTransfer = hasPermission("employees", "update");

  const [subView, setSubView] = useState<"units" | "transfers">("units");
  const [levels, setLevels] = useState<OrgLevelOption[]>([]);
  const [units, setUnits] = useState<UnitRecord[]>([]);
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [levelFilter, setLevelFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Create / Edit unit drawer
  const [unitDrawerOpen, setUnitDrawerOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<UnitRecord | null>(null);
  const [savingUnit, setSavingUnit] = useState(false);
  const [unitForm, setUnitForm] = useState({
    levelId: "",
    parentUnitId: "",
    branchId: "",
    unitName: "",
    unitCode: "",
    unitHeadEmployeeId: "",
    description: "",
    status: "active" as "active" | "inactive",
  });

  // Detail / head / move drawer
  const [detailUnitId, setDetailUnitId] = useState<number | null>(null);
  const [detailData, setDetailData] = useState<any>(null);
  const [headEmpId, setHeadEmpId] = useState("");
  const [headRemarks, setHeadRemarks] = useState("");
  const [moveParentId, setMoveParentId] = useState("");

  // Transfer workflow drawer
  const [transferDrawerOpen, setTransferDrawerOpen] = useState(false);
  const [transferForm, setTransferForm] = useState({
    employeeId: "",
    toUnitId: null as number | null,
    toPathText: "",
    effectiveDate: new Date().toISOString().slice(0, 10),
    reason: "",
    remarks: "",
    applyImmediately: true,
  });
  const [currentEmpPath, setCurrentEmpPath] = useState<string>("");

  const loadUnits = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (levelFilter) qs.set("levelId", levelFilter);
      if (statusFilter !== "all") qs.set("status", statusFilter);
      if (search.trim()) qs.set("search", search.trim());
      const res = await apiFetch<{ levels: OrgLevelOption[]; units: UnitRecord[] }>(
        `/api/org-hierarchy/units?${qs.toString()}`
      );
      setLevels(res.levels || []);
      setUnits(res.units || []);
    } catch (err: any) {
      onNotify(err.message || "Failed to load organizational units", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, levelFilter, onNotify, search, statusFilter]);

  const loadTransfers = useCallback(async () => {
    try {
      const res = await apiFetch<{ transfers: TransferRecord[] }>("/api/org-hierarchy/transfers");
      setTransfers(res.transfers || []);
    } catch {
      setTransfers([]);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadUnits();
    if (hasPermission("employees", "read")) {
      loadTransfers();
    }
  }, [hasPermission, loadTransfers, loadUnits, refreshSignal]);

  const loadUnitDetail = useCallback(
    async (id: number) => {
      try {
        const res = await apiFetch<any>(`/api/org-hierarchy/units/${id}`);
        setDetailData(res);
        setHeadEmpId(res.unit.unitHeadEmployeeId ? String(res.unit.unitHeadEmployeeId) : "");
        setHeadRemarks("");
        setMoveParentId(res.unit.parentUnitId ? String(res.unit.parentUnitId) : "");
      } catch (err: any) {
        onNotify(err.message || "Failed to load unit details", "err");
        setDetailUnitId(null);
      }
    },
    [apiFetch, onNotify]
  );

  useEffect(() => {
    if (detailUnitId) loadUnitDetail(detailUnitId);
  }, [detailUnitId, loadUnitDetail]);

  useEffect(() => {
    if (!transferDrawerOpen || !transferForm.employeeId) {
      setCurrentEmpPath("");
      return;
    }
    apiFetch<any>(`/api/org-hierarchy/employees/${transferForm.employeeId}/assignments`)
      .then((res) => setCurrentEmpPath(res.currentAssignment?.pathText || "Unassigned"))
      .catch(() => setCurrentEmpPath("Unassigned"));
  }, [apiFetch, transferDrawerOpen, transferForm.employeeId]);

  const activeLevels = useMemo(() => levels.filter((l) => l.isActive), [levels]);
  const selectedLevel = useMemo(
    () => levels.find((l) => String(l.id) === unitForm.levelId) || null,
    [levels, unitForm.levelId]
  );
  const validParentUnits = useMemo(() => {
    if (!selectedLevel || selectedLevel.parentLevelId === null) return [];
    return units.filter(
      (u) => u.levelId === selectedLevel.parentLevelId && u.status === "active"
    );
  }, [selectedLevel, units]);

  const openCreateUnit = () => {
    setEditingUnit(null);
    const defaultLevel = activeLevels[0];
    setUnitForm({
      levelId: defaultLevel ? String(defaultLevel.id) : "",
      parentUnitId: "",
      branchId: "",
      unitName: "",
      unitCode: "",
      unitHeadEmployeeId: "",
      description: "",
      status: "active",
    });
    setUnitDrawerOpen(true);
  };

  const openEditUnit = (u: UnitRecord) => {
    setEditingUnit(u);
    setUnitForm({
      levelId: String(u.levelId),
      parentUnitId: u.parentUnitId ? String(u.parentUnitId) : "",
      branchId: u.branchId ? String(u.branchId) : "",
      unitName: u.unitName,
      unitCode: u.unitCode,
      unitHeadEmployeeId: u.unitHeadEmployeeId ? String(u.unitHeadEmployeeId) : "",
      description: u.description || "",
      status: u.status,
    });
    setUnitDrawerOpen(true);
  };

  const saveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUnit(true);
    try {
      if (editingUnit) {
        await apiFetch(`/api/org-hierarchy/units/${editingUnit.id}`, {
          method: "PUT",
          body: JSON.stringify({
            unitName: unitForm.unitName.trim(),
            unitCode: unitForm.unitCode.trim().toUpperCase(),
            branchId: unitForm.branchId ? Number(unitForm.branchId) : null,
            description: unitForm.description.trim() || null,
            status: unitForm.status,
          }),
        });
        onNotify(`Updated unit "${unitForm.unitName}"`);
      } else {
        await apiFetch("/api/org-hierarchy/units", {
          method: "POST",
          body: JSON.stringify({
            levelId: Number(unitForm.levelId),
            parentUnitId: unitForm.parentUnitId ? Number(unitForm.parentUnitId) : null,
            branchId: unitForm.branchId ? Number(unitForm.branchId) : null,
            unitName: unitForm.unitName.trim(),
            unitCode: unitForm.unitCode.trim().toUpperCase(),
            unitHeadEmployeeId: unitForm.unitHeadEmployeeId ? Number(unitForm.unitHeadEmployeeId) : null,
            description: unitForm.description.trim() || null,
            status: unitForm.status,
          }),
        });
        onNotify(`Created unit "${unitForm.unitName}"`);
      }
      setUnitDrawerOpen(false);
      await loadUnits();
      if (detailUnitId) loadUnitDetail(detailUnitId);
    } catch (err: any) {
      onNotify(err.message || "Failed to save unit", "err");
    } finally {
      setSavingUnit(false);
    }
  };

  const saveUnitHead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailUnitId) return;
    try {
      await apiFetch(`/api/org-hierarchy/units/${detailUnitId}/head`, {
        method: "PUT",
        body: JSON.stringify({
          employeeId: headEmpId ? Number(headEmpId) : null,
          remarks: headRemarks.trim() || undefined,
        }),
      });
      onNotify("Unit head updated");
      await loadUnitDetail(detailUnitId);
      await loadUnits();
    } catch (err: any) {
      onNotify(err.message || "Failed to update unit head", "err");
    }
  };

  const moveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailUnitId) return;
    try {
      await apiFetch(`/api/org-hierarchy/units/${detailUnitId}/move`, {
        method: "POST",
        body: JSON.stringify({
          newParentUnitId: moveParentId ? Number(moveParentId) : null,
        }),
      });
      onNotify("Unit moved to new parent");
      await loadUnitDetail(detailUnitId);
      await loadUnits();
    } catch (err: any) {
      onNotify(err.message || "Failed to move unit", "err");
    }
  };

  const deleteUnit = async (u: UnitRecord) => {
    try {
      await apiFetch(`/api/org-hierarchy/units/${u.id}`, { method: "DELETE" });
      onNotify(`Deleted unit "${u.unitName}"`);
      if (detailUnitId === u.id) setDetailUnitId(null);
      await loadUnits();
    } catch (err: any) {
      onNotify(err.message || "Cannot delete unit", "err");
    }
  };

  const submitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferForm.employeeId || !transferForm.toUnitId) {
      onNotify("Select both an employee and destination unit", "err");
      return;
    }
    try {
      await apiFetch("/api/org-hierarchy/transfers", {
        method: "POST",
        body: JSON.stringify({
          employeeId: Number(transferForm.employeeId),
          toUnitId: transferForm.toUnitId,
          effectiveDate: transferForm.effectiveDate,
          reason: transferForm.reason.trim(),
          remarks: transferForm.remarks.trim() || undefined,
          applyImmediately: transferForm.applyImmediately,
        }),
      });
      onNotify(
        transferForm.applyImmediately
          ? "Employee transfer completed with history preserved"
          : "Transfer request submitted for review"
      );
      setTransferDrawerOpen(false);
      await loadUnits();
      await loadTransfers();
    } catch (err: any) {
      onNotify(err.message || "Transfer failed", "err");
    }
  };

  const reviewTransfer = async (id: number, decision: "approve" | "reject") => {
    try {
      await apiFetch(`/api/org-hierarchy/transfers/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      onNotify(decision === "approve" ? "Transfer approved and applied" : "Transfer rejected");
      await loadTransfers();
      await loadUnits();
    } catch (err: any) {
      onNotify(err.message || "Failed to review transfer", "err");
    }
  };

  const compatibleMoveParents = useMemo(() => {
    if (!detailData?.unit) return [];
    const currentLevel = levels.find((l) => l.id === detailData.unit.levelId);
    if (!currentLevel || currentLevel.parentLevelId === null) return [];
    return units.filter(
      (u) => u.levelId === currentLevel.parentLevelId && u.id !== detailData.unit.id && u.status === "active"
    );
  }, [detailData, levels, units]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-border-subtle bg-surface-subtle p-1">
          <button
            type="button"
            onClick={() => setSubView("units")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              subView === "units" ? "bg-surface text-ink shadow-sm" : "text-ink-muted hover:text-ink"
            }`}
          >
            Organizational Units ({units.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView("transfers")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              subView === "transfers" ? "bg-surface text-ink shadow-sm" : "text-ink-muted hover:text-ink"
            }`}
          >
            Transfers ({transfers.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canTransfer && activeLevels.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setTransferForm({
                  employeeId: "",
                  toUnitId: null,
                  toPathText: "",
                  effectiveDate: new Date().toISOString().slice(0, 10),
                  reason: "",
                  remarks: "",
                  applyImmediately: true,
                });
                setTransferDrawerOpen(true);
              }}
              className={secondaryBtnClass}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" /> Transfer Employee
            </button>
          )}
          {canCreate && activeLevels.length > 0 && (
            <button type="button" onClick={openCreateUnit} className={primaryBtnClass}>
              <Plus className="w-3.5 h-3.5" /> Add Unit
            </button>
          )}
        </div>
      </div>

      {subView === "units" && (
        <>
          <div className="bg-surface border border-border-subtle rounded-xl p-3 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search units by name or code..."
                className={`${inputClass} pl-8`}
              />
            </div>
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              className={`${inputClass} w-auto min-w-[160px]`}
            >
              <option value="">All Levels</option>
              {levels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.displayName}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className={`${inputClass} w-auto min-w-[130px]`}
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>

          {activeLevels.length === 0 ? (
            <EmptyState
              title="Configure hierarchy levels first"
              description="Open the Structure Settings tab to define your organization's custom hierarchy levels before adding units."
            />
          ) : loading ? (
            <TableSkeleton rows={6} cols={6} />
          ) : units.length === 0 ? (
            <EmptyState
              title="No organizational units yet"
              description="Add units matching your configured levels to organize teams, leadership, and headcount rollups."
              actionLabel={canCreate ? "Add First Unit" : undefined}
              onAction={openCreateUnit}
            />
          ) : (
            <div className={tableCardClass}>
              <div className="overflow-x-auto">
                <table className={tableClass}>
                  <thead>
                    <tr className={tableHeadRowClass}>
                      <th className="py-3 px-4">Unit</th>
                      <th className="py-3 px-4">Level</th>
                      <th className="py-3 px-4">Hierarchy Path</th>
                      <th className="py-3 px-4">Head</th>
                      <th className="py-3 px-4">Members (Direct / Total)</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className={tableBodyClass}>
                    {units.map((u) => (
                      <tr
                        key={u.id}
                        className={`${tableRowClass} cursor-pointer`}
                        onClick={() => setDetailUnitId(u.id)}
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-ink">{u.unitName}</div>
                          <div className="text-[11px] font-mono text-ink-muted">{u.unitCode}</div>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-ink">
                          {u.levelDisplayName}
                        </td>
                        <td className="py-3 px-4 text-xs text-ink-muted max-w-[260px] truncate">
                          {u.pathText}
                        </td>
                        <td className="py-3 px-4 text-xs text-ink">
                          {u.headEmployeeName || <span className="text-ink-muted">Unassigned</span>}
                        </td>
                        <td className="py-3 px-4 text-xs font-mono tabular-nums text-ink">
                          {u.directEmployeeCount} / {u.totalEmployeeCount}
                          {u.childUnitCount > 0 && (
                            <span className="text-ink-muted ml-1.5">({u.childUnitCount} sub)</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <StatusText status={u.status} />
                        </td>
                        <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            {canUpdate && (
                              <button
                                type="button"
                                onClick={() => openEditUnit(u)}
                                className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle"
                                title="Edit unit"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => deleteUnit(u)}
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                                title="Delete empty unit"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {subView === "transfers" && (
        transfers.length === 0 ? (
          <EmptyState
            title="No organizational transfers recorded"
            description="Transfers move employees between units while preserving their full historical membership timeline."
          />
        ) : (
          <div className={tableCardClass}>
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead>
                  <tr className={tableHeadRowClass}>
                    <th className="py-3 px-4">Employee</th>
                    <th className="py-3 px-4">From → To</th>
                    <th className="py-3 px-4">Effective</th>
                    <th className="py-3 px-4">Reason</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {transfers.map((t) => (
                    <tr key={t.id} className={tableRowClass}>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-ink">{t.employeeName}</div>
                        <div className="text-[11px] font-mono text-ink-muted">{t.employeeCode}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-ink">
                        <span className="text-ink-muted">{t.fromPathText}</span>
                        <span className="mx-1.5 text-primary">→</span>
                        <span className="font-medium">{t.toPathText}</span>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-ink-muted">
                        {t.effectiveDate}
                      </td>
                      <td className="py-3 px-4 text-xs text-ink-muted max-w-[200px] truncate">
                        {t.reason}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={t.status} />
                      </td>
                      <td className="py-3 px-4 text-right">
                        {t.status === "pending" && canTransfer && (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => reviewTransfer(t.id, "approve")}
                              className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              title="Approve transfer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => reviewTransfer(t.id, "reject")}
                              className="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100"
                              title="Reject transfer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {/* Create / Edit Unit Drawer */}
      <Drawer
        open={unitDrawerOpen}
        onClose={() => setUnitDrawerOpen(false)}
        title={editingUnit ? `Edit Unit — ${editingUnit.unitName}` : "Create Organizational Unit"}
      >
        <form onSubmit={saveUnit} className="space-y-4">
          {!editingUnit && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hierarchy Level *
                </label>
                <select
                  required
                  value={unitForm.levelId}
                  onChange={(e) =>
                    setUnitForm({ ...unitForm, levelId: e.target.value, parentUnitId: "" })
                  }
                  className={inputClass}
                >
                  <option value="">Select level...</option>
                  {activeLevels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.displayName}
                    </option>
                  ))}
                </select>
              </div>
              {selectedLevel && selectedLevel.parentLevelId !== null && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Parent Unit *
                  </label>
                  <select
                    required
                    value={unitForm.parentUnitId}
                    onChange={(e) => setUnitForm({ ...unitForm, parentUnitId: e.target.value })}
                    className={inputClass}
                  >
                    <option value="">Select parent unit...</option>
                    {validParentUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.unitName} ({u.unitCode})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Unit Name *</label>
              <input
                required
                value={unitForm.unitName}
                onChange={(e) => setUnitForm({ ...unitForm, unitName: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Unit Code *</label>
              <input
                required
                value={unitForm.unitCode}
                onChange={(e) =>
                  setUnitForm({ ...unitForm, unitCode: e.target.value.toUpperCase() })
                }
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Branch (Optional)
              </label>
              <select
                value={unitForm.branchId}
                onChange={(e) => setUnitForm({ ...unitForm, branchId: e.target.value })}
                className={inputClass}
              >
                <option value="">All Branches / Org-wide</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
              <select
                value={unitForm.status}
                onChange={(e) =>
                  setUnitForm({ ...unitForm, status: e.target.value as "active" | "inactive" })
                }
                className={inputClass}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          {!editingUnit && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Unit Head (Optional)
              </label>
              <select
                value={unitForm.unitHeadEmployeeId}
                onChange={(e) => setUnitForm({ ...unitForm, unitHeadEmployeeId: e.target.value })}
                className={inputClass}
              >
                <option value="">Unassigned</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.fullName} ({emp.employeeCode})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <textarea
              rows={2}
              value={unitForm.description}
              onChange={(e) => setUnitForm({ ...unitForm, description: e.target.value })}
              className={inputClass}
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setUnitDrawerOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" disabled={savingUnit} className={primaryBtnClass}>
              {savingUnit ? "Saving..." : editingUnit ? "Save Changes" : "Create Unit"}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Unit Detail Drawer (Head Assignment, Move, Child Units, Assigned Employees, Head History) */}
      <Drawer
        open={Boolean(detailUnitId)}
        onClose={() => setDetailUnitId(null)}
        title={detailData?.unit ? `${detailData.unit.unitName} (${detailData.unit.unitCode})` : "Unit Details"}
        subtitle={detailData?.path ? detailData.path.map((p: any) => p.unitName).join(" / ") : undefined}
      >
        {detailData && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 rounded-xl bg-surface-subtle border border-border-subtle">
                <div className="text-lg font-semibold text-ink tabular-nums">
                  {detailData.unit.directEmployeeCount}
                </div>
                <div className="text-[11px] text-ink-muted">Direct</div>
              </div>
              <div className="p-3 rounded-xl bg-surface-subtle border border-border-subtle">
                <div className="text-lg font-semibold text-ink tabular-nums">
                  {detailData.unit.totalEmployeeCount}
                </div>
                <div className="text-[11px] text-ink-muted">Total Rollup</div>
              </div>
              <div className="p-3 rounded-xl bg-surface-subtle border border-border-subtle">
                <div className="text-lg font-semibold text-ink tabular-nums">
                  {detailData.unit.childUnitCount}
                </div>
                <div className="text-[11px] text-ink-muted">Child Units</div>
              </div>
            </div>

            {canUpdate && (
              <form onSubmit={saveUnitHead} className="space-y-2.5 p-3.5 rounded-xl border border-border-subtle bg-canvas">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <UserCog className="w-3.5 h-3.5 text-primary" /> Unit Head Assignment
                </div>
                <select
                  value={headEmpId}
                  onChange={(e) => setHeadEmpId(e.target.value)}
                  className={inputClass}
                >
                  <option value="">No unit head assigned</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.fullName} ({e.employeeCode})
                    </option>
                  ))}
                </select>
                <input
                  value={headRemarks}
                  onChange={(e) => setHeadRemarks(e.target.value)}
                  placeholder="Optional remarks for leadership history"
                  className={inputClass}
                />
                <div className="flex justify-end">
                  <button type="submit" className={secondaryBtnClass}>
                    Save Head
                  </button>
                </div>
              </form>
            )}

            {canUpdate && compatibleMoveParents.length > 0 && (
              <form onSubmit={moveUnit} className="space-y-2.5 p-3.5 rounded-xl border border-border-subtle bg-canvas">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <MoveRight className="w-3.5 h-3.5 text-primary" /> Move Under New Parent
                </div>
                <select
                  value={moveParentId}
                  onChange={(e) => setMoveParentId(e.target.value)}
                  className={inputClass}
                >
                  {compatibleMoveParents.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.unitName} ({p.unitCode})
                    </option>
                  ))}
                </select>
                <div className="flex justify-end">
                  <button type="submit" className={secondaryBtnClass}>
                    Move Unit
                  </button>
                </div>
              </form>
            )}

            {detailData.childUnits?.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Child Units ({detailData.childUnits.length})
                </h4>
                <div className="space-y-1.5">
                  {detailData.childUnits.map((c: any) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setDetailUnitId(c.id)}
                      className="w-full text-left p-2.5 rounded-lg border border-border-subtle hover:bg-surface-subtle flex items-center justify-between"
                    >
                      <div>
                        <div className="text-xs font-semibold text-ink">{c.unitName}</div>
                        <div className="text-[11px] text-ink-muted">
                          {c.levelDisplayName} · {c.unitCode}
                        </div>
                      </div>
                      <span className="text-xs font-mono text-ink-muted">{c.directEmployeeCount}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" /> Assigned Employees ({detailData.assignedEmployees?.length || 0})
              </h4>
              {detailData.assignedEmployees?.length === 0 ? (
                <p className="text-xs text-ink-muted">No employees directly assigned to this unit.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {detailData.assignedEmployees.map((emp: any) => (
                    <div
                      key={emp.id}
                      className="p-2.5 rounded-lg border border-border-subtle flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={emp.avatarUrl} name={emp.fullName} size="sm" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-ink truncate">{emp.fullName}</div>
                          <div className="text-[11px] text-ink-muted truncate">
                            {emp.designationTitle || "Member"}
                            {emp.reportingManagerName ? ` · Reports to ${emp.reportingManagerName}` : ""}
                          </div>
                        </div>
                      </div>
                      <StatusText status={emp.employmentStatus} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {detailData.headHistory?.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Leadership History
                </h4>
                <div className="space-y-1.5">
                  {detailData.headHistory.map((h: any) => (
                    <div key={h.id} className="text-xs p-2.5 rounded-lg bg-surface-subtle border border-border-subtle">
                      <div className="font-medium text-ink">
                        {h.employeeName || "—"} <span className="text-ink-muted uppercase text-[10px]">({h.action})</span>
                      </div>
                      <div className="text-[11px] text-ink-muted font-mono">
                        {h.effectiveFrom} → {h.effectiveTo || "Present"}
                      </div>
                      {h.remarks && <div className="text-[11px] text-ink-muted mt-0.5">{h.remarks}</div>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Organizational Transfer Drawer */}
      <Drawer
        open={transferDrawerOpen}
        onClose={() => setTransferDrawerOpen(false)}
        title="Transfer Employee Between Units"
        subtitle="Preserves full organizational membership history and logs audit trail"
      >
        <form onSubmit={submitTransfer} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Employee *</label>
            <select
              required
              value={transferForm.employeeId}
              onChange={(e) => setTransferForm({ ...transferForm, employeeId: e.target.value })}
              className={inputClass}
            >
              <option value="">Select employee...</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.fullName} ({e.employeeCode})
                </option>
              ))}
            </select>
            {transferForm.employeeId && (
              <p className="text-[11px] text-ink-muted mt-1">
                Current Unit Path: <span className="font-medium text-ink">{currentEmpPath || "Unassigned"}</span>
              </p>
            )}
          </div>

          <DynamicOrgUnitSelect
            labelPrefix="Destination Organizational Unit"
            value={transferForm.toUnitId}
            onlyEmployeeFormLevels={false}
            onChange={(toUnitId, toPathText) =>
              setTransferForm((prev) => ({ ...prev, toUnitId, toPathText: toPathText || "" }))
            }
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Effective Date *
              </label>
              <input
                type="date"
                required
                value={transferForm.effectiveDate}
                onChange={(e) =>
                  setTransferForm({ ...transferForm, effectiveDate: e.target.value })
                }
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reason *</label>
              <input
                required
                value={transferForm.reason}
                onChange={(e) => setTransferForm({ ...transferForm, reason: e.target.value })}
                placeholder="e.g. Team restructuring"
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Remarks</label>
            <textarea
              rows={2}
              value={transferForm.remarks}
              onChange={(e) => setTransferForm({ ...transferForm, remarks: e.target.value })}
              className={inputClass}
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={transferForm.applyImmediately}
              onChange={(e) =>
                setTransferForm({ ...transferForm, applyImmediately: e.target.checked })
              }
              className="rounded border-stone-300"
            />
            Apply transfer immediately (uncheck to submit for approval)
          </label>

          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setTransferDrawerOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              {transferForm.applyImmediately ? "Complete Transfer" : "Submit Request"}
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};
