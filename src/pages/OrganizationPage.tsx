import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  Copy,
  Download,
  MapPin,
  Network,
  Pencil,
  Plus,
  Trash2,
  UserCheck,
  UserCog,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import { HolidayCalendarView } from "../components/organization/HolidayCalendarView.tsx";
import { HierarchyExplorer } from "../components/organization/HierarchyExplorer.tsx";
import { OrgStructureSettings } from "../components/organization/OrgStructureSettings.tsx";
import { OrgUnitsManager } from "../components/organization/OrgUnitsManager.tsx";
import { DynamicOrgChart } from "../components/organization/DynamicOrgChart.tsx";
import { DynamicHierarchyReports } from "../components/organization/DynamicHierarchyReports.tsx";
import {
  Drawer,
  KpiCard,
  SectionTabs,
  StatusText,
  TableSkeleton,
  tableCardClass,
  tableClass,
  tableBodyClass,
  tableHeadRowClass,
  tableRowClass,
  panelHeaderClass,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
} from "../components/ui/Primitives.tsx";
import {
  TableRowCheckbox,
  TableSelectAllCheckbox,
  TableSelectionToolbar,
  exportRowsToCsv,
  getTableRowClass,
  useTableSelection,
} from "../components/ui/TableSelection.tsx";

const WEEK_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const OrganizationPage: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  onManageBranch?: (branchId: number) => void;
}> = ({ onNotify, onManageBranch }) => {
  const {
    user: authUser,
    apiFetch,
    hasPermission,
    activeBranchOverride,
    setActiveBranchOverride,
    refreshSessionContext,
  } = useAuth();
  const canAssignManagers =
    Boolean(authUser?.isPlatformAdmin) ||
    authUser?.roleSlug === "org_owner" ||
    authUser?.roleSlug === "org_admin" ||
    authUser?.roleSlug === "super_admin";
  const [tab, setTab] = useState<
    | "profile"
    | "branches"
    | "structure"
    | "levels"
    | "units"
    | "dynamic_chart"
    | "unit_reports"
    | "hierarchy"
    | "holidays"
  >("profile");
  const [hierarchyRefresh, setHierarchyRefresh] = useState(0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [profileForm, setProfileForm] = useState({
    name: "",
    industry: "",
    website: "",
    email: "",
    phone: "",
    address: "",
    timezone: "America/Los_Angeles",
    workingDays: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    weeklyOffs: ["Sat", "Sun"],
  });

  const [drawerKind, setDrawerKind] = useState<
    "branch" | "department" | "designation" | "holiday" | null
  >(null);
  const [editingBranchId, setEditingBranchId] = useState<number | null>(null);
  const [branchForm, setBranchForm] = useState({
    name: "",
    code: "",
    city: "",
    country: "",
    address: "",
    timezone: "UTC",
    isHeadquarters: false,
  });
  const [managerDrawerBranch, setManagerDrawerBranch] = useState<any>(null);
  const [managerMode, setManagerMode] = useState<"assign_existing" | "create_new">("assign_existing");
  const [selectedManagerUserId, setSelectedManagerUserId] = useState("");
  const [newMgrForm, setNewMgrForm] = useState({ fullName: "", email: "", tempPassword: "" });
  const [savingManager, setSavingManager] = useState(false);
  const [issuedCredentials, setIssuedCredentials] = useState<{
    fullName: string;
    email: string;
    tempPassword: string;
    branchName: string;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [deptForm, setDeptForm] = useState({
    name: "",
    code: "",
    branchId: "",
    description: "",
  });
  const [desigForm, setDesigForm] = useState({ title: "", level: "L4", departmentId: "" });
  const [holidayForm, setHolidayForm] = useState({
    name: "",
    holidayDate: "",
    holidayType: "public",
    description: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/organization");
      setData(res);
      if (res.tenant) {
        setProfileForm({
          name: res.tenant.name || "",
          industry: res.tenant.industry || "",
          website: res.tenant.website || "",
          email: res.tenant.email || "",
          phone: res.tenant.phone || "",
          address: res.tenant.address || "",
          timezone: res.tenant.timezone || "UTC",
          workingDays: res.tenant.workingDays || ["Mon", "Tue", "Wed", "Thu", "Fri"],
          weeklyOffs: res.tenant.weeklyOffs || ["Sat", "Sun"],
        });
      }
    } catch (err: any) {
      onNotify(err.message || "Failed to load organization", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleWorkingDay = (day: string) => {
    const exists = profileForm.workingDays.includes(day);
    const nextWorking = exists
      ? profileForm.workingDays.filter((d) => d !== day)
      : [...profileForm.workingDays, day];
    const nextOffs = WEEK_DAYS.filter((d) => !nextWorking.includes(d));
    setProfileForm({ ...profileForm, workingDays: nextWorking, weeklyOffs: nextOffs });
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/organization/profile", {
        method: "PUT",
        body: JSON.stringify(profileForm),
      });
      onNotify("Organization settings updated");
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to update organization", "err");
    }
  };

  const createEntity = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (drawerKind === "branch") {
        if (editingBranchId) {
          await apiFetch(`/api/organization/branches/${editingBranchId}`, {
            method: "PUT",
            body: JSON.stringify(branchForm),
          });
          onNotify("Branch updated");
        } else {
          await apiFetch("/api/organization/branches", {
            method: "POST",
            body: JSON.stringify(branchForm),
          });
          onNotify("Branch created");
        }
        await refreshSessionContext();
      } else if (drawerKind === "department") {
        await apiFetch("/api/organization/departments", {
          method: "POST",
          body: JSON.stringify({
            ...deptForm,
            branchId: deptForm.branchId ? Number(deptForm.branchId) : null,
          }),
        });
        onNotify("Department created");
      } else if (drawerKind === "designation") {
        await apiFetch("/api/organization/designations", {
          method: "POST",
          body: JSON.stringify({
            ...desigForm,
            departmentId: desigForm.departmentId ? Number(desigForm.departmentId) : null,
          }),
        });
        onNotify("Designation created");
      } else if (drawerKind === "holiday") {
        await apiFetch("/api/organization/holidays", {
          method: "POST",
          body: JSON.stringify(holidayForm),
        });
        onNotify("Holiday added");
      }
      setDrawerKind(null);
      setEditingBranchId(null);
      load();
    } catch (err: any) {
      onNotify(err.message || "Operation failed", "err");
    }
  };

  const openAddBranch = () => {
    setEditingBranchId(null);
    setBranchForm({
      name: "",
      code: "",
      city: "",
      country: "",
      address: "",
      timezone: data?.tenant?.timezone || "UTC",
      isHeadquarters: false,
    });
    setDrawerKind("branch");
  };

  const openEditBranch = (b: any) => {
    setEditingBranchId(b.id);
    setBranchForm({
      name: b.name || "",
      code: b.code || "",
      city: b.city || "",
      country: b.country || "",
      address: b.address || "",
      timezone: b.timezone || "UTC",
      isHeadquarters: Boolean(b.isHeadquarters),
    });
    setDrawerKind("branch");
  };

  const openManagerDrawer = (b: any) => {
    setManagerDrawerBranch(b);
    setManagerMode(b.managerUserId ? "assign_existing" : (data?.assignableUsers?.length > 0 ? "assign_existing" : "create_new"));
    setSelectedManagerUserId(b.managerUserId ? String(b.managerUserId) : "");
    setNewMgrForm({ fullName: "", email: "", tempPassword: "" });
  };

  const saveBranchManager = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!managerDrawerBranch) return;
    setSavingManager(true);
    try {
      const payload =
        managerMode === "assign_existing"
          ? {
              mode: "assign_existing",
              userId: Number(selectedManagerUserId),
              promoteToBranchManagerRole: true,
            }
          : {
              mode: "create_new",
              fullName: newMgrForm.fullName.trim(),
              email: newMgrForm.email.trim(),
              ...(newMgrForm.tempPassword.trim() ? { tempPassword: newMgrForm.tempPassword.trim() } : {}),
            };
      const res = await apiFetch<{ credentials: any }>(`/api/organization/branches/${managerDrawerBranch.id}/manager`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      setManagerDrawerBranch(null);
      if (res.credentials) {
        setIssuedCredentials(res.credentials);
        onNotify(`Branch Manager created for ${managerDrawerBranch.name}`);
      } else {
        onNotify(`Branch Manager assigned to ${managerDrawerBranch.name}`);
      }
      await refreshSessionContext();
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to assign branch manager", "err");
    } finally {
      setSavingManager(false);
    }
  };

  const unassignBranchManager = async () => {
    if (!managerDrawerBranch) return;
    setSavingManager(true);
    try {
      await apiFetch(`/api/organization/branches/${managerDrawerBranch.id}/manager`, {
        method: "PUT",
        body: JSON.stringify({ mode: "unassign" }),
      });
      onNotify(`Branch Manager removed from ${managerDrawerBranch.name}`);
      setManagerDrawerBranch(null);
      await refreshSessionContext();
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to remove branch manager", "err");
    } finally {
      setSavingManager(false);
    }
  };

  const copyValue = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedField(key);
      setTimeout(() => setCopiedField(null), 1500);
    } catch {
      onNotify("Copy failed", "err");
    }
  };

  const deleteItem = async (path: string) => {
    try {
      await apiFetch(path, { method: "DELETE" });
      onNotify("Removed successfully");
      if (path.includes("/branches/")) {
        await refreshSessionContext();
      }
      load();
    } catch (err: any) {
      onNotify(err.message || "Unable to remove item", "err");
    }
  };

  const branchRows = (data?.branches || []) as any[];
  const holidayRows = (data?.holidays || []) as any[];
  const branchSelection = useTableSelection<number>(branchRows.map((b) => b.id));
  const holidaySelection = useTableSelection<number>(holidayRows.map((h) => h.id));

  const bulkDelete = async (basePath: string, ids: number[], label: string, clear: () => void) => {
    if (ids.length === 0) return;
    try {
      await Promise.all(ids.map((id) => apiFetch(`${basePath}/${id}`, { method: "DELETE" })));
      onNotify(`Removed ${ids.length} ${label}`);
      clear();
      load();
    } catch (err: any) {
      onNotify(err.message || `Bulk delete failed`, "err");
    }
  };

  if (loading || !data) return <TableSkeleton rows={6} cols={4} />;

  const canEdit = hasPermission("organization", "update");
  const canCreate = hasPermission("organization", "create");
  const canUpdate = hasPermission("organization", "update");
  const canDelete = hasPermission("organization", "delete");

  const emps: any[] = data.hierarchyEmployees || [];

  return (
    <div className="space-y-5">
      {/* Clean Company Setup Header */}
      <div className="bg-surface border border-border-subtle rounded-xl px-5 py-5 sm:px-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink tracking-tight">Company Setup</h1>
          <p className="text-sm text-ink-muted mt-1">
            Manage branches, departments, job titles, reporting structure, and holidays.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-6 text-sm">
          <div>
            <span className="text-ink-muted block text-xs">Branches</span>
            <span className="text-lg font-semibold text-ink tabular-nums">
              {data.branches.length}
            </span>
          </div>
          <div>
            <span className="text-ink-muted block text-xs">Departments</span>
            <span className="text-lg font-semibold text-ink tabular-nums">
              {data.departments.length}
            </span>
          </div>
          <div>
            <span className="text-ink-muted block text-xs">Holidays</span>
            <span className="text-lg font-semibold text-ink tabular-nums">
              {data.holidays.length}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Active Branches"
          value={data.branches.length}
          subtitle="Regional hubs & HQ"
          icon={MapPin}
          tone="indigo"
        />
        <KpiCard
          label="Departments"
          value={data.departments.length}
          subtitle="Functional divisions"
          icon={Building2}
          tone="teal"
        />
        <KpiCard
          label="Designations"
          value={data.designations.length}
          subtitle="Role & grade tiers"
          icon={Network}
          tone="blue"
        />
        <KpiCard
          label="Scheduled Holidays"
          value={data.holidays.length}
          subtitle="Organization calendar"
          icon={CalendarDays}
          tone="indigo"
        />
      </div>

      <SectionTabs
        tabs={[
          { key: "profile", label: "Profile & Working Days" },
          { key: "branches", label: "Branches & Locations", count: data.branches.length },
          { key: "levels", label: "Structure Settings" },
          { key: "units", label: "Org Units & Transfers" },
          { key: "dynamic_chart", label: "Dynamic Org Chart" },
          { key: "unit_reports", label: "Unit Reports" },
          { key: "structure", label: "Legacy Depts & Roles", count: data.departments.length },
          { key: "hierarchy", label: "Reporting Directory", count: emps.length },
          { key: "holidays", label: "Holiday Calendar", count: data.holidays.length },
        ]}
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
      />

      {tab === "profile" && (
        <form
          onSubmit={saveProfile}
          className="bg-surface border border-border-subtle rounded-xl p-6 max-w-3xl space-y-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                Organization Name
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={profileForm.name}
                onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                className={`${inputClass} disabled:bg-surface-subtle`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Industry</label>
              <input
                type="text"
                disabled={!canEdit}
                value={profileForm.industry}
                onChange={(e) => setProfileForm({ ...profileForm, industry: e.target.value })}
                className={`${inputClass} disabled:bg-surface-subtle`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Contact Email</label>
              <input
                type="email"
                disabled={!canEdit}
                value={profileForm.email}
                onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                className={`${inputClass} disabled:bg-surface-subtle`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                Default Timezone
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={profileForm.timezone}
                onChange={(e) => setProfileForm({ ...profileForm, timezone: e.target.value })}
                className={`${inputClass} disabled:bg-surface-subtle`}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-ink mb-1">
                Headquarters Address
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={profileForm.address}
                onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                className={`${inputClass} disabled:bg-surface-subtle`}
              />
            </div>
          </div>

          <div className="pt-3 border-t border-border-subtle">
            <label className="block text-xs font-medium text-ink mb-2">
              Working Days & Weekly Offs
            </label>
            <div className="flex flex-wrap gap-2">
              {WEEK_DAYS.map((day) => {
                const active = profileForm.workingDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => toggleWorkingDay(day)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      active
                        ? "bg-primary border-primary text-white"
                        : "bg-canvas border-border-subtle text-ink-muted hover:text-ink"
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-ink-muted mt-2">
              Weekly offs:{" "}
              {profileForm.weeklyOffs.length > 0 ? profileForm.weeklyOffs.join(", ") : "None"}
            </p>
          </div>

          {canEdit && (
            <div className="pt-2 flex justify-end">
              <button type="submit" className={primaryBtnClass}>
                Save Organization Profile
              </button>
            </div>
          )}
        </form>
      )}

      {tab === "branches" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-ink-muted">
              Add multiple branches, manage any branch directly with your organisation credentials, or assign a dedicated Branch Manager.
            </p>
            {canCreate && (
              <button
                type="button"
                onClick={openAddBranch}
                className={primaryBtnClass}
              >
                <Plus className="w-3.5 h-3.5" /> Add Branch
              </button>
            )}
          </div>
          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                Office Branches & Hubs
              </h2>
              <span className="text-xs font-medium text-ink-muted tabular-nums">
                {data.branches.length} locations
              </span>
            </div>
            <TableSelectionToolbar
              selectedCount={branchSelection.selectedCount}
              totalCount={branchRows.length}
              onSelectAll={branchSelection.selectAll}
              onClear={branchSelection.clearSelection}
              actions={[
                ...(canDelete
                  ? [
                      {
                        label: "Delete Selected",
                        icon: Trash2,
                        tone: "rose" as const,
                        onClick: () =>
                          bulkDelete(
                            "/api/organization/branches",
                            branchSelection.selectedIds,
                            "branch(es)",
                            branchSelection.clearSelection
                          ),
                      },
                    ]
                  : []),
                {
                  label: "Export CSV",
                  icon: Download,
                  tone: "neutral",
                  onClick: () => {
                    const selected = branchRows.filter((b) => branchSelection.isSelected(b.id));
                    exportRowsToCsv(
                      "branches-selected.csv",
                      ["Name", "Code", "City", "Country", "Employees", "Branch Manager", "Type"],
                      selected.map((b) => [
                        b.name,
                        b.code,
                        b.city,
                        b.country,
                        b.employeeCount ?? 0,
                        b.managerName || "Unassigned",
                        b.isHeadquarters ? "Headquarters" : "Regional Hub",
                      ])
                    );
                    onNotify(`Exported ${selected.length} branch(es)`);
                  },
                },
              ]}
            />
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead>
                  <tr className={tableHeadRowClass}>
                    <th className="py-3.5 px-4 w-10">
                      <TableSelectAllCheckbox
                        checked={branchSelection.allSelected}
                        indeterminate={branchSelection.someSelected}
                        onChange={branchSelection.toggleAll}
                        ariaLabel="Select all branches"
                      />
                    </th>
                    <th className="py-3.5 px-4">Branch</th>
                    <th className="py-3.5 px-4">Location</th>
                    <th className="py-3.5 px-4 text-right">Employees</th>
                    <th className="py-3.5 px-4">Branch Manager</th>
                    <th className="py-3.5 px-4">Type</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {data.branches.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-xs text-ink-muted">
                        No branches added yet. Click &ldquo;Add Branch&rdquo; to create your first location.
                      </td>
                    </tr>
                  ) : (
                    data.branches.map((b: any) => {
                      const selected = branchSelection.isSelected(b.id);
                      return (
                        <tr key={b.id} className={getTableRowClass(selected)}>
                          <td className="py-3.5 px-4">
                            <TableRowCheckbox
                              checked={selected}
                              onChange={() => branchSelection.toggleRow(b.id)}
                              ariaLabel={`Select ${b.name}`}
                            />
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-ink">{b.name}</div>
                            <div className="text-[11px] font-mono text-ink-muted">{b.code}</div>
                          </td>
                          <td className="py-3.5 px-4 text-ink-muted">
                            <div>{b.city}, {b.country}</div>
                            <div className="text-[11px] text-slate-400">{b.timezone}</div>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-medium text-ink tabular-nums">
                            {b.employeeCount ?? 0}
                          </td>
                          <td className="py-3.5 px-4">
                            {b.managerName ? (
                              <div>
                                <div className="text-xs font-semibold text-ink inline-flex items-center gap-1.5">
                                  <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  {b.managerName}
                                </div>
                                <div className="text-[11px] text-ink-muted truncate max-w-[180px]">
                                  {b.managerEmail}
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">Unassigned</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <StatusText
                              status={b.isHeadquarters ? "active" : "scheduled"}
                              label={b.isHeadquarters ? "Headquarters" : "Branch"}
                            />
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveBranchOverride(b.id);
                                  onNotify(`Switched to ${b.name} branch`);
                                  onManageBranch?.(b.id);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100 transition-colors whitespace-nowrap"
                                title={`Open and manage ${b.name} branch`}
                              >
                                Manage <ArrowRight className="w-3 h-3" />
                              </button>
                              {canAssignManagers && (
                                <button
                                  type="button"
                                  onClick={() => openManagerDrawer(b)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-surface text-ink border border-border-subtle hover:bg-surface-subtle transition-colors whitespace-nowrap"
                                  title="Assign or create Branch Manager"
                                >
                                  <UserCog className="w-3 h-3" />
                                  {b.managerUserId ? "Change Mgr" : "Assign Mgr"}
                                </button>
                              )}
                              {canUpdate && (
                                <button
                                  type="button"
                                  onClick={() => openEditBranch(b)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-ink hover:bg-surface-subtle transition-colors"
                                  title="Edit branch"
                                  aria-label={`Edit ${b.name}`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => deleteItem(`/api/organization/branches/${b.id}`)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                  title="Delete branch"
                                  aria-label={`Delete ${b.name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === "structure" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <h2 className="text-sm font-semibold text-ink">Departments</h2>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => {
                    setDeptForm({
                      name: "",
                      code: "",
                      branchId: activeBranchOverride ? String(activeBranchOverride) : "",
                      description: "",
                    });
                    setDrawerKind("department");
                  }}
                  className="text-xs font-semibold text-primary hover:text-primary-hover whitespace-nowrap"
                >
                  + Add Department
                </button>
              )}
            </div>
            <div className="divide-y divide-stone-100 text-xs">
              {data.departments.length === 0 ? (
                <div className="px-5 py-8 text-center text-ink-muted">
                  No departments configured for this scope yet.
                </div>
              ) : (
                data.departments.map((d: any) => (
                  <div
                    key={d.id}
                    className="px-5 py-3.5 flex items-center justify-between hover:bg-indigo-50/35 transition-colors"
                  >
                    <div>
                      <p className="font-semibold text-ink">
                        {d.name}{" "}
                        <span className="font-mono font-normal text-ink-muted">({d.code})</span>
                        {d.branchName ? (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-orange-50 border border-orange-200/80 text-[10px] font-semibold text-orange-700">
                            {d.branchName}
                          </span>
                        ) : (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-stone-100 text-[10px] font-medium text-slate-600">
                            All Branches
                          </span>
                        )}
                      </p>
                      {d.description && (
                        <p className="text-[11px] text-ink-muted mt-0.5">{d.description}</p>
                      )}
                    </div>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => deleteItem(`/api/organization/departments/${d.id}`)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <h2 className="text-sm font-semibold text-ink">Designations</h2>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => {
                    setDesigForm({ title: "", level: "L4", departmentId: "" });
                    setDrawerKind("designation");
                  }}
                  className="text-xs font-semibold text-primary hover:text-primary-hover whitespace-nowrap"
                >
                  + Add Designation
                </button>
              )}
            </div>
            <div className="divide-y divide-stone-100 text-xs">
              {data.designations.length === 0 ? (
                <div className="px-5 py-8 text-center text-ink-muted">
                  No designations configured for this scope yet.
                </div>
              ) : (
                data.designations.map((d: any) => (
                  <div
                    key={d.id}
                    className="px-5 py-3 flex items-center justify-between hover:bg-indigo-50/35 transition-colors"
                  >
                    <div>
                      <span className="font-medium text-ink">{d.title}</span>
                      <p className="text-[11px] text-ink-muted mt-0.5">
                        {d.departmentName
                          ? `${d.departmentName}${d.branchName ? ` · ${d.branchName}` : ""}`
                          : "Shared across all departments"}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-primary bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-md">
                      {d.level}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "levels" && (
        <OrgStructureSettings
          onNotify={onNotify}
          onStructureChanged={() => setHierarchyRefresh((v) => v + 1)}
        />
      )}

      {tab === "units" && (
        <OrgUnitsManager
          employees={emps}
          branches={data.branches || []}
          onNotify={onNotify}
          refreshSignal={hierarchyRefresh}
        />
      )}

      {tab === "dynamic_chart" && (
        <DynamicOrgChart
          organizationName={data.tenant?.name || "Organization"}
          onNotify={onNotify}
          refreshSignal={hierarchyRefresh}
        />
      )}

      {tab === "unit_reports" && (
        <DynamicHierarchyReports
          onNotify={onNotify}
          refreshSignal={hierarchyRefresh}
        />
      )}

      {tab === "hierarchy" && (
        <HierarchyExplorer
          focusEmployeeId={authUser?.employeeId ?? null}
          title="Complete Organisation Hierarchy"
          subtitle="Full structural mapping and reporting chains visible to every member"
        />
      )}

      {tab === "holidays" && (
        <div className="space-y-5">
          <div className="flex justify-end">
            {canCreate && (
              <button
                type="button"
                onClick={() => setDrawerKind("holiday")}
                className={primaryBtnClass}
              >
                <Plus className="w-3.5 h-3.5" /> Add Holiday
              </button>
            )}
          </div>
          <HolidayCalendarView
            holidays={data.holidays || []}
            weeklyOffs={profileForm.weeklyOffs}
            canCreate={canCreate}
            canDelete={canDelete}
            onAddHolidayForDate={(isoDate) => {
              setHolidayForm((f) => ({ ...f, holidayDate: isoDate }));
              setDrawerKind("holiday");
            }}
            onDeleteHoliday={(id) => deleteItem(`/api/organization/holidays/${id}`)}
          />
          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                Organization Holiday Calendar
              </h2>
              <span className="text-xs font-medium text-ink-muted tabular-nums">
                {data.holidays.length} holidays
              </span>
            </div>
            <TableSelectionToolbar
              selectedCount={holidaySelection.selectedCount}
              totalCount={holidayRows.length}
              onSelectAll={holidaySelection.selectAll}
              onClear={holidaySelection.clearSelection}
              actions={[
                ...(canDelete
                  ? [
                      {
                        label: "Delete Selected",
                        icon: Trash2,
                        tone: "rose" as const,
                        onClick: () =>
                          bulkDelete(
                            "/api/organization/holidays",
                            holidaySelection.selectedIds,
                            "holiday(s)",
                            holidaySelection.clearSelection
                          ),
                      },
                    ]
                  : []),
                {
                  label: "Export CSV",
                  icon: Download,
                  tone: "neutral",
                  onClick: () => {
                    const selected = holidayRows.filter((h) => holidaySelection.isSelected(h.id));
                    exportRowsToCsv(
                      "holidays-selected.csv",
                      ["Date", "Holiday Name", "Type", "Description"],
                      selected.map((h) => [h.holidayDate, h.name, h.holidayType, h.description || ""])
                    );
                    onNotify(`Exported ${selected.length} holiday(s)`);
                  },
                },
              ]}
            />
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead>
                  <tr className={tableHeadRowClass}>
                    <th className="py-3.5 px-4 w-10">
                      <TableSelectAllCheckbox
                        checked={holidaySelection.allSelected}
                        indeterminate={holidaySelection.someSelected}
                        onChange={holidaySelection.toggleAll}
                        ariaLabel="Select all holidays"
                      />
                    </th>
                    <th className="py-3.5 px-4">Date</th>
                    <th className="py-3.5 px-4">Holiday Name</th>
                    <th className="py-3.5 px-4">Type</th>
                    <th className="py-3.5 px-4">Description</th>
                    <th className="py-3.5 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {data.holidays.map((h: any) => {
                    const selected = holidaySelection.isSelected(h.id);
                    return (
                      <tr key={h.id} className={getTableRowClass(selected)}>
                        <td className="py-3.5 px-4">
                          <TableRowCheckbox
                            checked={selected}
                            onChange={() => holidaySelection.toggleRow(h.id)}
                            ariaLabel={`Select ${h.name}`}
                          />
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-ink">
                          {h.holidayDate}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-ink">{h.name}</td>
                        <td className="py-3.5 px-4 capitalize">
                          <StatusText status="active" label={h.holidayType} />
                        </td>
                        <td className="py-3.5 px-4 text-ink-muted">{h.description || "—"}</td>
                        <td className="py-3.5 px-5 text-right">
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => deleteItem(`/api/organization/holidays/${h.id}`)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Creation Drawers */}
      <Drawer
        open={drawerKind !== null}
        onClose={() => setDrawerKind(null)}
        title={
          drawerKind === "branch"
            ? editingBranchId
              ? "Edit Branch"
              : "Add Branch"
            : drawerKind === "department"
            ? "Add Department"
            : drawerKind === "designation"
            ? "Add Designation"
            : "Add Holiday"
        }
      >
        <form onSubmit={createEntity} className="space-y-4">
          {drawerKind === "branch" && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Branch Name</label>
                <input
                  required
                  value={branchForm.name}
                  onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })}
                  placeholder="e.g. Mumbai Office"
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
                  <input
                    required
                    value={branchForm.code}
                    onChange={(e) =>
                      setBranchForm({ ...branchForm, code: e.target.value.toUpperCase() })
                    }
                    placeholder="e.g. MUM"
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Timezone</label>
                  <input
                    required
                    value={branchForm.timezone}
                    onChange={(e) => setBranchForm({ ...branchForm, timezone: e.target.value })}
                    className={inputClass}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                  <input
                    required
                    value={branchForm.city}
                    onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Country</label>
                  <input
                    required
                    value={branchForm.country}
                    onChange={(e) => setBranchForm({ ...branchForm, country: e.target.value })}
                    className={inputClass}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Address (optional)</label>
                <input
                  value={branchForm.address}
                  onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })}
                  className={inputClass}
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={branchForm.isHeadquarters}
                  onChange={(e) =>
                    setBranchForm({ ...branchForm, isHeadquarters: e.target.checked })
                  }
                  className="rounded border-slate-300 text-primary focus:ring-primary"
                />
                Mark as Headquarters
              </label>
            </>
          )}

          {drawerKind === "department" && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Branch
                </label>
                <select
                  value={deptForm.branchId}
                  onChange={(e) => setDeptForm({ ...deptForm, branchId: e.target.value })}
                  className={inputClass}
                >
                  <option value="">All Branches (Shared)</option>
                  {data.branches.map((b: any) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Department Name
                </label>
                <input
                  required
                  value={deptForm.name}
                  onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
                <input
                  required
                  value={deptForm.code}
                  onChange={(e) =>
                    setDeptForm({ ...deptForm, code: e.target.value.toUpperCase() })
                  }
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={deptForm.description}
                  onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })}
                  className={inputClass}
                />
              </div>
            </>
          )}

          {drawerKind === "designation" && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Department
                </label>
                <select
                  value={desigForm.departmentId}
                  onChange={(e) => setDesigForm({ ...desigForm, departmentId: e.target.value })}
                  className={inputClass}
                >
                  <option value="">All Departments (Shared)</option>
                  {data.departments.map((d: any) => (
                    <option key={d.id} value={d.id}>
                      {d.name}{d.branchName ? ` — ${d.branchName}` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Designation Title
                </label>
                <input
                  required
                  value={desigForm.title}
                  onChange={(e) => setDesigForm({ ...desigForm, title: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Grade / Level
                </label>
                <input
                  required
                  value={desigForm.level}
                  onChange={(e) => setDesigForm({ ...desigForm, level: e.target.value })}
                  className={`${inputClass} font-mono`}
                />
              </div>
            </>
          )}

          {drawerKind === "holiday" && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Holiday Name
                </label>
                <input
                  required
                  value={holidayForm.name}
                  onChange={(e) => setHolidayForm({ ...holidayForm, name: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={holidayForm.holidayDate}
                    onChange={(e) =>
                      setHolidayForm({ ...holidayForm, holidayDate: e.target.value })
                    }
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
                  <select
                    value={holidayForm.holidayType}
                    onChange={(e) =>
                      setHolidayForm({ ...holidayForm, holidayType: e.target.value })
                    }
                    className={inputClass}
                  >
                    <option value="public">Public</option>
                    <option value="company">Company</option>
                    <option value="optional">Optional</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Description
                </label>
                <input
                  value={holidayForm.description}
                  onChange={(e) =>
                    setHolidayForm({ ...holidayForm, description: e.target.value })
                  }
                  className={inputClass}
                />
              </div>
            </>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setDrawerKind(null)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Save
            </button>
          </div>
        </form>
      </Drawer>

      {/* Branch Manager Assignment Drawer */}
      <Drawer
        open={Boolean(managerDrawerBranch)}
        onClose={() => setManagerDrawerBranch(null)}
        title={
          managerDrawerBranch
            ? `Branch Manager — ${managerDrawerBranch.name}`
            : "Assign Branch Manager"
        }
      >
        <form onSubmit={saveBranchManager} className="space-y-4">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-surface-subtle border border-border-subtle">
            <button
              type="button"
              onClick={() => setManagerMode("assign_existing")}
              className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                managerMode === "assign_existing"
                  ? "bg-surface text-ink shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Assign Existing User
            </button>
            <button
              type="button"
              onClick={() => setManagerMode("create_new")}
              className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                managerMode === "create_new"
                  ? "bg-surface text-ink shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Create New Login
            </button>
          </div>

          {managerMode === "assign_existing" ? (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700">
                Select User from Organisation
              </label>
              <select
                required
                value={selectedManagerUserId}
                onChange={(e) => setSelectedManagerUserId(e.target.value)}
                className={inputClass}
              >
                <option value="">Choose a user...</option>
                {(data?.assignableUsers || []).map((u: any) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} — {u.email} ({u.roleName})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-ink-muted">
                Standard employees are automatically given Branch Manager permissions scoped strictly to this branch.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  required
                  value={newMgrForm.fullName}
                  onChange={(e) => setNewMgrForm({ ...newMgrForm, fullName: e.target.value })}
                  placeholder="e.g. Priya Sharma"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Login Email</label>
                <input
                  required
                  type="email"
                  value={newMgrForm.email}
                  onChange={(e) => setNewMgrForm({ ...newMgrForm, email: e.target.value })}
                  placeholder="manager@company.com"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Temporary Password (optional)
                </label>
                <input
                  type="text"
                  value={newMgrForm.tempPassword}
                  onChange={(e) => setNewMgrForm({ ...newMgrForm, tempPassword: e.target.value })}
                  placeholder="Leave blank to auto-generate"
                  className={`${inputClass} font-mono`}
                />
                <p className="text-[11px] text-ink-muted mt-1">
                  The manager will be prompted to set their own password on first sign-in.
                </p>
              </div>
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
            {managerDrawerBranch?.managerUserId ? (
              <button
                type="button"
                disabled={savingManager}
                onClick={unassignBranchManager}
                className="px-3 py-2 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors"
              >
                Remove Manager
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setManagerDrawerBranch(null)}
                className={secondaryBtnClass}
              >
                Cancel
              </button>
              <button type="submit" disabled={savingManager} className={primaryBtnClass}>
                {savingManager
                  ? "Saving..."
                  : managerMode === "create_new"
                  ? "Create & Assign"
                  : "Assign Manager"}
              </button>
            </div>
          </div>
        </form>
      </Drawer>

      {/* One-time Branch Manager Credentials Modal */}
      <Drawer
        open={Boolean(issuedCredentials)}
        onClose={() => setIssuedCredentials(null)}
        title="Branch Manager Credentials"
      >
        {issuedCredentials && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              Account created for <strong>{issuedCredentials.fullName}</strong> as Branch Manager of{" "}
              <strong>{issuedCredentials.branchName}</strong>. Share these credentials securely — the password is shown only once.
            </div>
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-surface-subtle border border-border-subtle flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] text-ink-muted">Login Email</div>
                  <div className="text-xs font-mono font-semibold text-ink truncate">
                    {issuedCredentials.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue("email", issuedCredentials.email)}
                  className={secondaryBtnClass}
                >
                  {copiedField === "email" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === "email" ? "Copied" : "Copy"}
                </button>
              </div>
              <div className="p-3 rounded-xl bg-surface-subtle border border-border-subtle flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] text-ink-muted">Temporary Password</div>
                  <div className="text-xs font-mono font-semibold text-ink truncate">
                    {issuedCredentials.tempPassword}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue("pwd", issuedCredentials.tempPassword)}
                  className={secondaryBtnClass}
                >
                  {copiedField === "pwd" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === "pwd" ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setIssuedCredentials(null)}
                className={primaryBtnClass}
              >
                Done
              </button>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
