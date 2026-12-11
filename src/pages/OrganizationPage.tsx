import React, { useCallback, useEffect, useState } from "react";
import { Building2, CalendarDays, Download, MapPin, Network, Plus, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import { HolidayCalendarView } from "../components/organization/HolidayCalendarView.tsx";
import {
  Avatar,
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
}> = ({ onNotify }) => {
  const { apiFetch, hasPermission } = useAuth();
  const [tab, setTab] = useState<"profile" | "branches" | "structure" | "hierarchy" | "holidays">(
    "profile"
  );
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
  const [branchForm, setBranchForm] = useState({
    name: "",
    code: "",
    city: "",
    country: "",
    timezone: "UTC",
    isHeadquarters: false,
  });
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
        await apiFetch("/api/organization/branches", {
          method: "POST",
          body: JSON.stringify(branchForm),
        });
        onNotify("Branch created");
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
      load();
    } catch (err: any) {
      onNotify(err.message || "Creation failed", "err");
    }
  };

  const deleteItem = async (path: string) => {
    try {
      await apiFetch(path, { method: "DELETE" });
      onNotify("Removed successfully");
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
  const canDelete = hasPermission("organization", "delete");

  const emps: any[] = data.hierarchyEmployees || [];
  const desigMap = Object.fromEntries((data.designations || []).map((d: any) => [d.id, d.title]));
  const deptMap = Object.fromEntries((data.departments || []).map((d: any) => [d.id, d.name]));

  const DEPTH_RING = [
    "ring-1 ring-slate-800 bg-gradient-to-br from-ink via-[#172554] to-[#1E293B] text-white",
    "ring-1 ring-indigo-300 bg-indigo-50/70 text-ink",
    "ring-1 ring-border-subtle bg-surface text-ink",
  ];

  const renderTreeNodes = (managerId: number | null, depth = 0): React.ReactNode => {
    const children = emps.filter((e) => (e.reportingManagerId ?? null) === managerId);
    if (children.length === 0) return null;
    const toneClass = DEPTH_RING[Math.min(depth, DEPTH_RING.length - 1)];
    return (
      <div
        className={
          depth > 0 ? "ml-7 pl-5 border-l border-border-subtle space-y-2.5 mt-2.5" : "space-y-3"
        }
      >
        {children.map((node) => (
          <div key={node.id}>
            <div
              className={`inline-flex items-center gap-3 px-4 py-2.5 rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.06)] ${toneClass}`}
            >
              <Avatar src={node.avatarUrl} name={node.fullName} size="sm" />
              <div>
                <p className={`text-xs font-semibold ${depth === 0 ? "text-white" : "text-ink"}`}>
                  {node.fullName}
                </p>
                <p className={`text-[11px] ${depth === 0 ? "text-indigo-300" : "text-ink-muted"}`}>
                  {node.designationId ? desigMap[node.designationId] || "Member" : "Member"} ·{" "}
                  {node.departmentId ? deptMap[node.departmentId] || "Org" : "Org"}
                </p>
              </div>
            </div>
            {renderTreeNodes(node.id, depth + 1)}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Architectural Blueprint Header */}
      <div className="bg-[#03261E] bg-gradient-to-br from-[#022C22] via-[#064E3B] to-[#0D3B32] bg-blueprint-grid text-white border border-emerald-500/35 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_16px_36px_-12px_rgba(6,78,59,0.55)]">
        <div className="pointer-events-none !absolute -right-14 -top-14 w-56 h-56 rounded-full bg-emerald-400/15 blur-3xl !z-0" />
        <div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-400/15 border border-emerald-300/35 font-mono text-[10px] font-semibold uppercase tracking-widest text-emerald-200 shadow-xs">
            <Network className="w-3 h-3 text-orange-400" />
            Structural Blueprint
          </span>
          <h1 className="text-2xl font-bold text-white tracking-tight mt-2.5">
            Organization & Structure
          </h1>
          <p className="text-xs text-emerald-100/85 mt-1">
            Corporate topology, branch offices, functional departments, and annual calendar
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 font-mono text-[11px] tabular-nums">
          <div className="px-3.5 py-2.5 rounded-xl bg-slate-950/45 backdrop-blur-xs border border-emerald-400/30 border-t-2 border-t-orange-400 min-w-[78px]">
            <span className="text-emerald-300 block text-[10px] tracking-wider">BRANCHES</span>
            <span className="text-base font-bold text-white">{data.branches.length}</span>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-slate-950/45 backdrop-blur-xs border border-emerald-400/30 border-t-2 border-t-emerald-400 min-w-[78px]">
            <span className="text-emerald-300 block text-[10px] tracking-wider">DEPTS</span>
            <span className="text-base font-bold text-white">{data.departments.length}</span>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-slate-950/45 backdrop-blur-xs border border-emerald-400/30 border-t-2 border-t-amber-400 min-w-[78px]">
            <span className="text-emerald-300 block text-[10px] tracking-wider">HOLIDAYS</span>
            <span className="text-base font-bold text-white">{data.holidays.length}</span>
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
          { key: "structure", label: "Departments & Designations", count: data.departments.length },
          { key: "hierarchy", label: "Org Hierarchy", count: emps.length },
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
          <div className="flex justify-end">
            {canCreate && (
              <button
                type="button"
                onClick={() => setDrawerKind("branch")}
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
                      ["Name", "Code", "City", "Country", "Timezone", "Headquarters"],
                      selected.map((b) => [
                        b.name,
                        b.code,
                        b.city,
                        b.country,
                        b.timezone,
                        b.isHeadquarters ? "Yes" : "No",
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
                    <th className="py-3.5 px-4">Branch Name</th>
                    <th className="py-3.5 px-4">Code</th>
                    <th className="py-3.5 px-4">Location</th>
                    <th className="py-3.5 px-4">Timezone</th>
                    <th className="py-3.5 px-4">Type</th>
                    <th className="py-3.5 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {data.branches.map((b: any) => {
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
                        <td className="py-3.5 px-4 font-semibold text-ink">{b.name}</td>
                        <td className="py-3.5 px-4 font-mono text-ink-muted">{b.code}</td>
                        <td className="py-3.5 px-4 text-ink-muted">
                          {b.city}, {b.country}
                        </td>
                        <td className="py-3.5 px-4 text-ink-muted">{b.timezone}</td>
                        <td className="py-3.5 px-4">
                          <StatusText
                            status={b.isHeadquarters ? "active" : "scheduled"}
                            label={b.isHeadquarters ? "Headquarters" : "Regional Hub"}
                          />
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => deleteItem(`/api/organization/branches/${b.id}`)}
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

      {tab === "structure" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <h2 className="text-sm font-semibold text-ink">Departments</h2>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => setDrawerKind("department")}
                  className="text-xs font-semibold text-primary hover:text-primary-hover whitespace-nowrap"
                >
                  + Add Department
                </button>
              )}
            </div>
            <div className="divide-y divide-stone-100 text-xs">
              {data.departments.map((d: any) => (
                <div
                  key={d.id}
                  className="px-5 py-3.5 flex items-center justify-between hover:bg-indigo-50/35 transition-colors"
                >
                  <div>
                    <p className="font-semibold text-ink">
                      {d.name} <span className="font-mono font-normal text-ink-muted">({d.code})</span>
                    </p>
                    <p className="text-[11px] text-ink-muted mt-0.5">{d.description}</p>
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
              ))}
            </div>
          </div>

          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <h2 className="text-sm font-semibold text-ink">Designations</h2>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => setDrawerKind("designation")}
                  className="text-xs font-semibold text-primary hover:text-primary-hover whitespace-nowrap"
                >
                  + Add Designation
                </button>
              )}
            </div>
            <div className="divide-y divide-stone-100 text-xs">
              {data.designations.map((d: any) => (
                <div
                  key={d.id}
                  className="px-5 py-3 flex items-center justify-between hover:bg-indigo-50/35 transition-colors"
                >
                  <span className="font-medium text-ink">{d.title}</span>
                  <span className="font-mono text-[11px] font-semibold text-primary bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-md">
                    {d.level}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "hierarchy" && (
        <div className={`${tableCardClass} p-6 overflow-x-auto`}>
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-ink">Reporting Hierarchy Tree</h2>
            <p className="text-[11px] text-ink-muted mt-0.5">
              Interactive reporting lines computed from employee manager assignments
            </p>
          </div>
          {emps.length === 0 ? (
            <p className="text-xs text-ink-muted">No employees assigned to the hierarchy yet.</p>
          ) : (
            renderTreeNodes(null)
          )}
        </div>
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
            ? "Add Branch"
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
            </>
          )}

          {drawerKind === "department" && (
            <>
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
    </div>
  );
};
