import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, CalendarPlus, Check, Clock, Download, Moon, Plus, Repeat, X } from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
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

function addDays(iso: string, offset: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

const SHIFT_CHIP_STYLES = [
  "bg-indigo-50 border-indigo-200/90 text-indigo-700",
  "bg-teal-50 border-teal-200/90 text-teal-700",
  "bg-blue-50 border-blue-200/90 text-blue-700",
  "bg-amber-50 border-amber-200/90 text-amber-800",
  "bg-slate-100 border-slate-300/90 text-slate-800",
];

export const ShiftsPage: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  initialIntent?: string | null;
  onConsumeIntent?: () => void;
}> = ({ onNotify, initialIntent, onConsumeIntent }) => {
  const { apiFetch, hasPermission } = useAuth();
  const [tab, setTab] = useState<"roster" | "definitions" | "requests">("roster");
  const [viewMode, setViewMode] = useState<"day" | "week" | "month">("week");
  const [anchorDate, setAnchorDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [deptFilter, setDeptFilter] = useState("");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [shiftOpen, setShiftOpen] = useState(false);
  const [shiftForm, setShiftForm] = useState({
    name: "",
    code: "",
    shiftType: "fixed",
    startTime: "09:00",
    endTime: "18:00",
    breakMinutes: 60,
    graceMinutes: 15,
    isOvernight: false,
  });

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignForm, setAssignForm] = useState<{
    employeeIds: number[];
    shiftId: string;
    startDate: string;
    endDate: string;
  }>({
    employeeIds: [],
    shiftId: "",
    startDate: new Date().toISOString().slice(0, 10),
    endDate: addDays(new Date().toISOString().slice(0, 10), 4),
  });

  const dateColumns = useMemo(() => {
    const count = viewMode === "day" ? 1 : viewMode === "week" ? 7 : 14;
    return Array.from({ length: count }).map((_, i) =>
      addDays(anchorDate, i - (viewMode === "week" ? 2 : 0))
    );
  }, [anchorDate, viewMode]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const startDate = dateColumns[0];
      const endDate = dateColumns[dateColumns.length - 1];
      const qs = new URLSearchParams({ startDate, endDate });
      if (deptFilter) qs.set("departmentId", deptFilter);
      const res = await apiFetch<any>(`/api/shifts?${qs.toString()}`);
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load shifts", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, dateColumns, deptFilter, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (initialIntent === "bulk-assign" && data && hasPermission("shifts", "create")) {
      setAssignForm((f) => ({
        ...f,
        shiftId: data.shifts?.[0]?.id ? String(data.shifts[0].id) : "",
        employeeIds: (data.employees || []).slice(0, 3).map((e: any) => e.id),
      }));
      setAssignOpen(true);
      onConsumeIntent?.();
    }
  }, [data, hasPermission, initialIntent, onConsumeIntent]);

  const handleCreateShift = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/shifts", {
        method: "POST",
        body: JSON.stringify({
          ...shiftForm,
          breakMinutes: Number(shiftForm.breakMinutes),
          graceMinutes: Number(shiftForm.graceMinutes),
        }),
      });
      onNotify("Shift policy created");
      setShiftOpen(false);
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to create shift", "err");
    }
  };

  const handleBulkAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const dates: string[] = [];
      let cur = assignForm.startDate;
      while (cur <= assignForm.endDate && dates.length < 31) {
        dates.push(cur);
        cur = addDays(cur, 1);
      }
      await apiFetch("/api/shifts/assign", {
        method: "POST",
        body: JSON.stringify({
          employeeIds: assignForm.employeeIds,
          shiftId: Number(assignForm.shiftId),
          dates,
        }),
      });
      onNotify(`Assigned roster across ${dates.length} day(s)`);
      setAssignOpen(false);
      load();
    } catch (err: any) {
      onNotify(err.message || "Roster assignment failed", "err");
    }
  };

  const handleQuickCellAssign = async (employeeId: number, date: string, shiftId: number) => {
    if (!hasPermission("shifts", "update")) return;
    try {
      await apiFetch("/api/shifts/assign", {
        method: "POST",
        body: JSON.stringify({ employeeIds: [employeeId], shiftId, dates: [date] }),
      });
      onNotify("Shift updated on roster");
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to assign shift", "err");
    }
  };

  const handleReviewChange = async (id: number, decision: "approved" | "rejected") => {
    try {
      await apiFetch(`/api/shifts/change-requests/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      onNotify(`Shift change ${decision}`);
      load();
    } catch (err: any) {
      onNotify(err.message || "Review failed", "err");
    }
  };

  const employees = data?.employees || [];
  const shifts = data?.shifts || [];
  const changeRequests = data?.changeRequests || [];

  const rosterSelection = useTableSelection<number>(employees.map((e: any) => e.id));
  const shiftDefSelection = useTableSelection<number>(shifts.map((s: any) => s.id));
  const changeReqSelection = useTableSelection<number>(changeRequests.map((c: any) => c.id));

  const selectedPendingChanges = changeRequests.filter(
    (c: any) => changeReqSelection.selectedSet.has(c.id) && c.status === "pending"
  );

  const handleBulkReviewChanges = async (decision: "approved" | "rejected") => {
    if (selectedPendingChanges.length === 0) return;
    try {
      await Promise.all(
        selectedPendingChanges.map((c: any) =>
          apiFetch(`/api/shifts/change-requests/${c.id}/review`, {
            method: "POST",
            body: JSON.stringify({ decision }),
          })
        )
      );
      onNotify(`${selectedPendingChanges.length} shift change request(s) ${decision}`);
      changeReqSelection.clearSelection();
      load();
    } catch (err: any) {
      onNotify(err.message || "Bulk review failed", "err");
    }
  };

  if (loading || !data) return <TableSkeleton rows={7} cols={6} />;

  const rosterLookup = new Map<string, any>();
  for (const r of data.roster || []) {
    rosterLookup.set(`${r.employeeId}:${r.rosterDate}`, r);
  }

  const shiftToneMap = new Map<number, string>();
  (data.shifts || []).forEach((s: any, idx: number) => {
    shiftToneMap.set(s.id, SHIFT_CHIP_STYLES[idx % SHIFT_CHIP_STYLES.length]);
  });

  const pendingRequestsCount = (data.changeRequests || []).filter(
    (c: any) => c.status === "pending"
  ).length;
  const overnightCount = (data.shifts || []).filter((s: any) => s.isOvernight).length;

  return (
    <div className="space-y-5">
      {/* Nocturnal Operations & Shift Matrix Header */}
      <div className="relative overflow-hidden bg-gradient-to-br from-[#1E1038] via-[#2E1065] to-[#312E81] text-white border border-violet-500/30 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_14px_34px_-12px_rgba(91,33,182,0.5)]">
        <div className="pointer-events-none absolute -right-12 -bottom-12 w-52 h-52 rounded-full bg-violet-500/20 blur-3xl" />
        <div className="relative">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-violet-500/20 border border-violet-300/30 text-[10px] font-semibold uppercase tracking-wider text-violet-200">
              <Moon className="w-3 h-3" />
              24/7 Shift Operations
            </span>
            {data.shifts.slice(0, 3).map((s: any) => (
              <span
                key={s.id}
                className="px-2 py-0.5 rounded-md bg-white/10 border border-white/15 font-mono text-[10px] text-violet-100"
              >
                {s.code} · {s.startTime}–{s.endTime}
              </span>
            ))}
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight mt-2">Shifts & Roster</h1>
          <p className="text-xs text-violet-200/80 mt-1">
            {data.shifts.length} configured shifts · Click any roster cell to reassign in one step
          </p>
        </div>
        <div className="relative flex items-center gap-2">
          {hasPermission("shifts", "create") && (
            <>
              <button
                type="button"
                onClick={() => {
                  setAssignForm((f) => ({
                    ...f,
                    shiftId: data.shifts[0]?.id ? String(data.shifts[0].id) : "",
                    employeeIds: data.employees.slice(0, 3).map((e: any) => e.id),
                  }));
                  setAssignOpen(true);
                }}
                className="px-3.5 py-2 text-xs font-medium text-violet-100 bg-white/10 border border-violet-300/30 hover:bg-white/15 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <CalendarPlus className="w-3.5 h-3.5 text-violet-200" />
                Bulk Assign Roster
              </button>
              <button
                type="button"
                onClick={() => setShiftOpen(true)}
                className="btn-shine px-4 py-2 text-xs font-semibold text-[#1E1038] bg-gradient-to-r from-violet-200 to-fuchsia-100 hover:brightness-105 rounded-xl shadow-[0_6px_18px_-4px_rgba(196,181,253,0.45),inset_0_1px_0_rgba(255,255,255,0.85)] hover:-translate-y-0.5 transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                New Shift
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Configured Shifts"
          value={data.shifts.length}
          subtitle="Active shift templates"
          icon={Clock}
          tone="indigo"
        />
        <KpiCard
          label="Scheduled Assignments"
          value={(data.roster || []).length}
          subtitle="In active roster window"
          icon={CalendarClock}
          tone="teal"
        />
        <KpiCard
          label="Overnight Shifts"
          value={overnightCount}
          subtitle="Cross-midnight schedules"
          icon={Moon}
          tone="blue"
        />
        <KpiCard
          label="Change Requests"
          value={pendingRequestsCount}
          subtitle="Pending approval"
          icon={Repeat}
          tone="amber"
        />
      </div>

      <SectionTabs
        tabs={[
          { key: "roster", label: "Roster Calendar" },
          { key: "definitions", label: "Shift Definitions", count: data.shifts.length },
          { key: "requests", label: "Shift Change Requests", count: pendingRequestsCount },
        ]}
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
      />

      {tab === "roster" && (
        <div className="space-y-4">
          <div className="bg-surface border border-border-subtle rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-surface-subtle border border-border-subtle rounded-lg">
                {(["day", "week", "month"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setViewMode(m)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                      viewMode === m
                        ? "bg-primary text-white shadow-xs"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {m === "month" ? "14-Day Cycle" : m}
                  </button>
                ))}
              </div>
              <input
                type="date"
                value={anchorDate}
                onChange={(e) => setAnchorDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-border-subtle rounded-lg bg-canvas text-ink focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="hidden xl:flex items-center gap-2">
                {data.shifts.slice(0, 4).map((s: any, idx: number) => (
                  <span
                    key={s.id}
                    className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold ${
                      SHIFT_CHIP_STYLES[idx % SHIFT_CHIP_STYLES.length]
                    }`}
                  >
                    {s.code} {s.startTime}
                  </span>
                ))}
              </div>
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-border-subtle rounded-lg bg-canvas text-ink focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              >
                <option value="">All Departments</option>
                {data.departments.map((d: any) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                Shift Roster Grid
              </h2>
              <span className="text-xs font-medium text-ink-muted tabular-nums">
                {data.employees.length} employees · {dateColumns.length} days
              </span>
            </div>
            <TableSelectionToolbar
              selectedCount={rosterSelection.selectedCount}
              totalCount={employees.length}
              onSelectAll={rosterSelection.selectAll}
              onClear={rosterSelection.clearSelection}
              actions={[
                ...(hasPermission("shifts", "create") || hasPermission("shifts", "update")
                  ? [
                      {
                        label: "Assign Shift",
                        icon: CalendarPlus,
                        tone: "primary" as const,
                        onClick: () => {
                          setAssignForm((f) => ({
                            ...f,
                            shiftId: f.shiftId || (data.shifts[0]?.id ? String(data.shifts[0].id) : ""),
                            employeeIds: rosterSelection.selectedIds,
                          }));
                          setAssignOpen(true);
                        },
                      },
                    ]
                  : []),
                {
                  label: "Export CSV",
                  icon: Download,
                  tone: "neutral",
                  onClick: () => {
                    const shiftCodeById = new Map(shifts.map((s: any) => [s.id, s.code]));
                    const rows = employees.filter((e: any) => rosterSelection.selectedSet.has(e.id));
                    exportRowsToCsv(
                      "shift-roster-selected.csv",
                      ["Employee", "Department", ...dateColumns],
                      rows.map((e: any) => [
                        e.fullName,
                        e.departmentName,
                        ...dateColumns.map((dt) => {
                          const cell = rosterLookup.get(`${e.id}:${dt}`);
                          return cell ? String(shiftCodeById.get(cell.shiftId) || cell.shiftId) : "Off";
                        }),
                      ])
                    );
                    onNotify(`Exported ${rows.length} roster row(s)`);
                  },
                },
              ]}
            />
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead>
                  <tr className={tableHeadRowClass}>
                    <th className="py-3.5 pl-5 pr-2 w-11 sticky left-0 z-10 bg-surface-subtle">
                      <TableSelectAllCheckbox
                        checked={rosterSelection.allSelected}
                        indeterminate={rosterSelection.someSelected}
                        onChange={rosterSelection.toggleAll}
                        ariaLabel="Select all employees on roster"
                      />
                    </th>
                    <th className="py-3.5 px-4 sticky left-11 z-10 bg-surface-subtle min-w-[200px] border-r border-border-subtle">
                      Employee
                    </th>
                    {dateColumns.map((dt) => (
                      <th
                        key={dt}
                        className="py-3.5 px-2.5 text-center font-mono tabular-nums min-w-[120px]"
                      >
                        {dt.slice(5)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {data.employees.map((emp: any) => {
                    const selected = rosterSelection.isSelected(emp.id);
                    const stickyCellBg = selected
                      ? "bg-indigo-50/95 group-hover:bg-indigo-100/80"
                      : "bg-surface group-even:bg-stone-50/95 group-hover:bg-indigo-50/60";
                    return (
                      <tr key={emp.id} className={getTableRowClass(selected)}>
                        <td
                          className={`py-3.5 pl-5 pr-2 w-11 sticky left-0 z-10 transition-colors duration-150 ${stickyCellBg}`}
                        >
                          <TableRowCheckbox
                            checked={selected}
                            onChange={() => rosterSelection.toggleRow(emp.id)}
                            ariaLabel={`Select ${emp.fullName}`}
                          />
                        </td>
                        <td
                          className={`py-3.5 px-4 sticky left-11 z-10 border-r border-stone-100 transition-colors duration-150 ${stickyCellBg}`}
                        >
                          <div className="flex items-center gap-2.5">
                            <Avatar src={emp.avatarUrl} name={emp.fullName} size="sm" />
                            <div className="min-w-0">
                              <p className="font-semibold text-ink truncate">{emp.fullName}</p>
                              <p className="text-xs text-ink-muted truncate">{emp.departmentName}</p>
                            </div>
                          </div>
                        </td>
                        {dateColumns.map((dt) => {
                          const cell = rosterLookup.get(`${emp.id}:${dt}`);
                          const tone = cell
                            ? shiftToneMap.get(cell.shiftId) ||
                              "bg-indigo-50 border-indigo-200 text-indigo-700"
                            : "bg-canvas border-border-subtle text-ink-muted";
                          return (
                            <td key={dt} className="py-3 px-2 text-center">
                              <select
                                disabled={!hasPermission("shifts", "update")}
                                value={cell?.shiftId || ""}
                                onChange={(e) =>
                                  handleQuickCellAssign(emp.id, dt, Number(e.target.value))
                                }
                                aria-label={`${emp.fullName} shift on ${dt}`}
                                className={`w-full px-2.5 py-2 text-xs font-mono font-medium rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-primary/25 ${tone}`}
                              >
                                <option value="">Off / None</option>
                                {data.shifts.map((s: any) => (
                                  <option key={s.id} value={s.id}>
                                    {s.code} ({s.startTime})
                                  </option>
                                ))}
                              </select>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === "definitions" && (
        <div className={tableCardClass}>
          <div className={panelHeaderClass}>
            <h2 className="text-[15px] font-semibold tracking-tight text-ink">
              Shift Definitions
            </h2>
            <span className="text-xs font-medium text-ink-muted tabular-nums">
              {data.shifts.length} shifts
            </span>
          </div>
          <TableSelectionToolbar
            selectedCount={shiftDefSelection.selectedCount}
            totalCount={shifts.length}
            onSelectAll={shiftDefSelection.selectAll}
            onClear={shiftDefSelection.clearSelection}
            actions={[
              {
                label: "Export CSV",
                icon: Download,
                tone: "neutral",
                onClick: () => {
                  const rows = shifts.filter((s: any) => shiftDefSelection.selectedSet.has(s.id));
                  exportRowsToCsv(
                    "shift-definitions-selected.csv",
                    ["Name", "Code", "Type", "Start", "End", "Break (min)", "Grace (min)", "Overnight"],
                    rows.map((s: any) => [
                      s.name,
                      s.code,
                      s.shiftType,
                      s.startTime,
                      s.endTime,
                      s.breakMinutes,
                      s.graceMinutes,
                      s.isOvernight ? "Yes" : "No",
                    ])
                  );
                  onNotify(`Exported ${rows.length} shift definition(s)`);
                },
              },
            ]}
          />
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-3.5 pl-5 pr-2 w-11">
                    <TableSelectAllCheckbox
                      checked={shiftDefSelection.allSelected}
                      indeterminate={shiftDefSelection.someSelected}
                      onChange={shiftDefSelection.toggleAll}
                      ariaLabel="Select all shift definitions"
                    />
                  </th>
                  <th className="py-3.5 px-4">Shift Name</th>
                  <th className="py-3.5 px-4">Code</th>
                  <th className="py-3.5 px-4">Type</th>
                  <th className="py-3.5 px-4">Timing</th>
                  <th className="py-3.5 px-4 text-right">Break</th>
                  <th className="py-3.5 px-4 text-right">Grace</th>
                  <th className="py-3.5 px-5">Overnight</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.shifts.map((s: any, idx: number) => {
                  const selected = shiftDefSelection.isSelected(s.id);
                  return (
                    <tr key={s.id} className={getTableRowClass(selected)}>
                      <td className="py-3.5 pl-5 pr-2 w-11">
                        <TableRowCheckbox
                          checked={selected}
                          onChange={() => shiftDefSelection.toggleRow(s.id)}
                          ariaLabel={`Select ${s.name}`}
                        />
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-ink">{s.name}</td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-md border text-xs font-mono font-semibold ${
                            SHIFT_CHIP_STYLES[idx % SHIFT_CHIP_STYLES.length]
                          }`}
                        >
                          {s.code}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 capitalize text-ink-muted">{s.shiftType}</td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-ink">
                        {s.startTime} – {s.endTime}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink-muted">
                        {s.breakMinutes}m
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink-muted">
                        {s.graceMinutes}m
                      </td>
                      <td className="py-3.5 px-5">
                        {s.isOvernight ? (
                          <StatusText status="scheduled" label="Cross-midnight" />
                        ) : (
                          <span className="text-ink-muted">Standard</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "requests" && (
        <div className={tableCardClass}>
          <div className={panelHeaderClass}>
            <h2 className="text-[15px] font-semibold tracking-tight text-ink">
              Shift Change Requests
            </h2>
            <span className="text-xs font-medium text-ink-muted tabular-nums">
              {pendingRequestsCount} pending
            </span>
          </div>
          <TableSelectionToolbar
            selectedCount={changeReqSelection.selectedCount}
            totalCount={changeRequests.length}
            onSelectAll={changeReqSelection.selectAll}
            onClear={changeReqSelection.clearSelection}
            actions={[
              ...(hasPermission("shifts", "approve")
                ? [
                    {
                      label: `Approve Pending${
                        selectedPendingChanges.length ? ` (${selectedPendingChanges.length})` : ""
                      }`,
                      icon: Check,
                      tone: "emerald" as const,
                      disabled: selectedPendingChanges.length === 0,
                      onClick: () => handleBulkReviewChanges("approved"),
                    },
                    {
                      label: `Reject Pending${
                        selectedPendingChanges.length ? ` (${selectedPendingChanges.length})` : ""
                      }`,
                      icon: X,
                      tone: "rose" as const,
                      disabled: selectedPendingChanges.length === 0,
                      onClick: () => handleBulkReviewChanges("rejected"),
                    },
                  ]
                : []),
              {
                label: "Export CSV",
                icon: Download,
                tone: "neutral",
                onClick: () => {
                  const rows = changeRequests.filter((c: any) =>
                    changeReqSelection.selectedSet.has(c.id)
                  );
                  exportRowsToCsv(
                    "shift-change-requests-selected.csv",
                    ["Employee", "Effective Date", "Current Shift", "Requested Shift", "Reason", "Status"],
                    rows.map((c: any) => [
                      c.employeeName,
                      c.effectiveDate,
                      c.currentShiftName,
                      c.requestedShiftName,
                      c.reason,
                      c.status,
                    ])
                  );
                  onNotify(`Exported ${rows.length} shift change request(s)`);
                },
              },
            ]}
          />
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-3.5 pl-5 pr-2 w-11">
                    <TableSelectAllCheckbox
                      checked={changeReqSelection.allSelected}
                      indeterminate={changeReqSelection.someSelected}
                      onChange={changeReqSelection.toggleAll}
                      ariaLabel="Select all shift change requests"
                    />
                  </th>
                  <th className="py-3.5 px-4">Employee</th>
                  <th className="py-3.5 px-4">Effective Date</th>
                  <th className="py-3.5 px-4">Current → Requested</th>
                  <th className="py-3.5 px-4">Reason</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.changeRequests.map((c: any) => {
                  const selected = changeReqSelection.isSelected(c.id);
                  return (
                    <tr key={c.id} className={getTableRowClass(selected)}>
                      <td className="py-3.5 pl-5 pr-2 w-11">
                        <TableRowCheckbox
                          checked={selected}
                          onChange={() => changeReqSelection.toggleRow(c.id)}
                          ariaLabel={`Select ${c.employeeName} request`}
                        />
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <Avatar src={c.avatarUrl} name={c.employeeName} size="sm" />
                          <span className="font-semibold text-ink">{c.employeeName}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-ink-muted">
                        {c.effectiveDate}
                      </td>
                      <td className="py-3.5 px-4 text-ink-muted">
                        {c.currentShiftName} →{" "}
                        <span className="font-semibold text-ink">{c.requestedShiftName}</span>
                      </td>
                      <td className="py-3.5 px-4 text-ink-muted">{c.reason}</td>
                      <td className="py-3.5 px-4">
                        <StatusText status={c.status} />
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        {c.status === "pending" && hasPermission("shifts", "approve") && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleReviewChange(c.id, "approved")}
                              className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-emerald-700 hover:bg-emerald-100 transition-colors"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReviewChange(c.id, "rejected")}
                              className="p-1.5 rounded-lg bg-rose-50 border border-rose-200/80 text-rose-700 hover:bg-rose-100 transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Shift Drawer */}
      <Drawer open={shiftOpen} onClose={() => setShiftOpen(false)} title="Create Shift Policy">
        <form onSubmit={handleCreateShift} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Shift Name</label>
              <input
                required
                value={shiftForm.name}
                onChange={(e) => setShiftForm({ ...shiftForm, name: e.target.value })}
                placeholder="APAC Morning"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
              <input
                required
                value={shiftForm.code}
                onChange={(e) => setShiftForm({ ...shiftForm, code: e.target.value.toUpperCase() })}
                placeholder="APAC-08"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Shift Type</label>
            <select
              value={shiftForm.shiftType}
              onChange={(e) => setShiftForm({ ...shiftForm, shiftType: e.target.value })}
              className={inputClass}
            >
              <option value="fixed">Fixed Shift</option>
              <option value="rotational">Rotational Shift</option>
              <option value="flexible">Flexible Shift</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Start Time</label>
              <input
                type="time"
                required
                value={shiftForm.startTime}
                onChange={(e) => setShiftForm({ ...shiftForm, startTime: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">End Time</label>
              <input
                type="time"
                required
                value={shiftForm.endTime}
                onChange={(e) => setShiftForm({ ...shiftForm, endTime: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Break Duration (min)
              </label>
              <input
                type="number"
                value={shiftForm.breakMinutes}
                onChange={(e) =>
                  setShiftForm({ ...shiftForm, breakMinutes: Number(e.target.value) })
                }
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Grace Period (min)
              </label>
              <input
                type="number"
                value={shiftForm.graceMinutes}
                onChange={(e) =>
                  setShiftForm({ ...shiftForm, graceMinutes: Number(e.target.value) })
                }
                className={inputClass}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={shiftForm.isOvernight}
              onChange={(e) => setShiftForm({ ...shiftForm, isOvernight: e.target.checked })}
              className="rounded border-border-subtle text-primary focus:ring-primary accent-primary"
            />
            Overnight shift (crosses midnight)
          </label>
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setShiftOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Create Shift
            </button>
          </div>
        </form>
      </Drawer>

      {/* Bulk Assign Roster Drawer */}
      <Drawer open={assignOpen} onClose={() => setAssignOpen(false)} title="Bulk Assign Shift Roster">
        <form onSubmit={handleBulkAssign} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Shift</label>
            <select
              required
              value={assignForm.shiftId}
              onChange={(e) => setAssignForm({ ...assignForm, shiftId: e.target.value })}
              className={inputClass}
            >
              {data.shifts.map((s: any) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.startTime}–{s.endTime})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
              <input
                type="date"
                required
                value={assignForm.startDate}
                onChange={(e) => setAssignForm({ ...assignForm, startDate: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
              <input
                type="date"
                required
                value={assignForm.endDate}
                onChange={(e) => setAssignForm({ ...assignForm, endDate: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Employees ({assignForm.employeeIds.length} selected)
            </label>
            <div className="border border-border-subtle rounded-xl max-h-52 overflow-y-auto divide-y divide-stone-100 bg-surface">
              {data.employees.map((emp: any) => {
                const checked = assignForm.employeeIds.includes(emp.id);
                return (
                  <label
                    key={emp.id}
                    className="px-3 py-2 flex items-center gap-2 text-xs cursor-pointer hover:bg-surface-subtle transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setAssignForm((prev) => ({
                          ...prev,
                          employeeIds: e.target.checked
                            ? [...prev.employeeIds, emp.id]
                            : prev.employeeIds.filter((id) => id !== emp.id),
                        }))
                      }
                      className="rounded border-border-subtle text-primary focus:ring-primary accent-primary"
                    />
                    <span className="font-medium text-ink">{emp.fullName}</span>
                    <span className="text-ink-muted">{emp.departmentName}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setAssignOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Assign Roster
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};
