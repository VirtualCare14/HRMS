import React, { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Download, ExternalLink, FileCode2 } from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import {
  Avatar,
  SectionTabs,
  TableSkeleton,
  tableCardClass,
  tableClass,
  tableBodyClass,
  tableHeadRowClass,
  tableRowClass,
  panelHeaderClass,
} from "../components/ui/Primitives.tsx";
import {
  TableRowCheckbox,
  TableSelectAllCheckbox,
  TableSelectionToolbar,
  exportRowsToCsv,
  getTableRowClass,
  useTableSelection,
} from "../components/ui/TableSelection.tsx";

const METHOD_BADGES: Record<string, string> = {
  get: "bg-teal-50 text-teal-700 border-teal-200",
  post: "bg-primary text-white border-primary",
  put: "bg-amber-50 text-amber-800 border-amber-200",
  patch: "bg-blue-50 text-blue-700 border-blue-200",
  delete: "bg-rose-50 text-rose-700 border-rose-200",
};

export const SettingsReportsPage: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  const { apiFetch, user } = useAuth();
  const [tab, setTab] = useState<"reports" | "api">("reports");
  const [reports, setReports] = useState<any>(null);
  const [openApi, setOpenApi] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [rep, docs] = await Promise.all([
        apiFetch<any>("/api/dashboard/reports"),
        fetch("/api/docs.json").then((r) => r.json()),
      ]);
      setReports(rep);
      setOpenApi(docs);
    } catch (err: any) {
      onNotify(err.message || "Failed to load reports", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const exportCsv = async (endpoint: string, filename: string) => {
    try {
      const csv = await apiFetch<string>(endpoint);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      onNotify(err.message || "Export failed", "err");
    }
  };

  const deptHeadcount = reports?.deptHeadcount || [];
  const leaveUtilization = reports?.leaveUtilization || [];
  const visibleLateArrivals = (reports?.lateArrivals || []).slice(0, 8);
  const shiftAllocation = reports?.shiftAllocation || [];

  const headcountSelection = useTableSelection<string>(
    deptHeadcount.map((d: any) => d.department)
  );
  const leaveUtilSelection = useTableSelection<string>(leaveUtilization.map((l: any) => l.code));
  const lateSelection = useTableSelection<number>(visibleLateArrivals.map((_: any, idx: number) => idx));
  const shiftAllocSelection = useTableSelection<string>(shiftAllocation.map((s: any) => s.code));

  if (loading || !reports) return <TableSkeleton rows={6} cols={4} />;

  const totalHeadcount = (reports.deptHeadcount || []).reduce(
    (s: number, d: any) => s + Number(d.total || 0),
    0
  );
  const totalActive = (reports.deptHeadcount || []).reduce(
    (s: number, d: any) => s + Number(d.active || 0),
    0
  );
  const totalProbation = (reports.deptHeadcount || []).reduce(
    (s: number, d: any) => s + Number(d.probation || 0),
    0
  );
  const totalOnLeave = (reports.deptHeadcount || []).reduce(
    (s: number, d: any) => s + Number(d.onLeave || 0),
    0
  );
  const activeRate = totalHeadcount > 0 ? Math.round((totalActive / totalHeadcount) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Developer & Analytics Studio Header */}
      <div className="bg-[#0F172A] bg-gradient-to-br from-slate-900 via-[#0C4A6E] to-[#0F172A] bg-studio-grid text-white border border-sky-500/35 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_14px_34px_-12px_rgba(2,132,199,0.45)]">
        <div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-sky-400/15 border border-sky-300/30 font-mono text-[10px] font-bold uppercase tracking-widest text-sky-200">
            <FileCode2 className="w-3 h-3" />
            Analytics & OpenAPI 3.0 Studio
          </span>
          <h1 className="text-2xl font-bold text-white tracking-tight mt-2">
            Reports & Platform Settings
          </h1>
          <p className="text-xs text-sky-100/75 mt-1">
            Workspace <span className="font-mono text-sky-200">{user?.workspaceCode}</span> · Workforce analytics, CSV exports, and OpenAPI
            reference
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => exportCsv("/api/employees/export", "employee-directory-report.csv")}
            className="btn-shine px-4 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-sky-400 to-cyan-300 hover:brightness-105 rounded-xl shadow-[0_6px_18px_-4px_rgba(56,189,248,0.48),inset_0_1px_0_rgba(255,255,255,0.55)] hover:-translate-y-0.5 transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" /> Employee CSV
          </button>
          <button
            type="button"
            onClick={() => exportCsv("/api/attendance/export", "attendance-report.csv")}
            className="px-3.5 py-2 text-xs font-medium text-sky-100 bg-white/10 border border-sky-300/30 hover:bg-white/15 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-sky-300" /> Attendance CSV
          </button>
        </div>
      </div>

      <SectionTabs
        tabs={[
          { key: "reports", label: "Workforce Analytics Reports" },
          { key: "api", label: "REST API Documentation (OpenAPI)" },
        ]}
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
      />

      {tab === "reports" && (
        <div className="space-y-5">
          {/* Interactive Department Headcount Visualization */}
          <div className={`${tableCardClass} p-5`}>
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Headcount Breakdown by Department
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Active, probation, and on-leave distribution across departments
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 px-3.5 py-2 bg-canvas border border-border-subtle rounded-xl text-xs">
                <div>
                  <span className="text-[11px] text-ink-muted">Total Staff</span>
                  <div className="font-mono font-bold text-ink tabular-nums">
                    {totalHeadcount}
                  </div>
                </div>
                <div className="h-6 w-px bg-border-subtle" />
                <div>
                  <span className="text-[11px] text-ink-muted">Active Rate</span>
                  <div className="font-mono font-bold text-primary tabular-nums">
                    {activeRate}%
                  </div>
                </div>
                <div className="h-6 w-px bg-border-subtle" />
                <div className="flex items-center gap-3 text-[11px] text-ink-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-primary" /> Active ({totalActive})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#F59E0B]" /> Probation (
                    {totalProbation})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#0D9488]" /> On Leave (
                    {totalOnLeave})
                  </span>
                </div>
              </div>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={reports.deptHeadcount} barSize={30}>
                  <CartesianGrid strokeDasharray="2 4" stroke="var(--color-border-subtle)" vertical={false} />
                  <XAxis
                    dataKey="department"
                    tick={{ fontSize: 11, fill: "var(--color-ink-muted)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "var(--color-ink-muted)", fontFamily: "var(--font-mono)" }}
                    axisLine={false}
                    tickLine={false}
                    width={28}
                  />
                  <Tooltip
                    cursor={{ fill: "var(--color-surface-subtle)", fillOpacity: 0.7 }}
                    contentStyle={{
                      backgroundColor: "var(--color-ink)",
                      fontSize: "12px",
                      borderRadius: "12px",
                      border: "1px solid rgba(51, 65, 85, 0.8)",
                      color: "#FFFFFF",
                      boxShadow: "0 16px 36px -10px rgba(15, 23, 42, 0.5)",
                    }}
                    itemStyle={{ color: "#E2E8F0" }}
                    labelStyle={{ color: "#A5B4FC", fontWeight: 600 }}
                  />
                  <Bar dataKey="active" stackId="a" fill="var(--color-primary)" name="Active" />
                  <Bar dataKey="probation" stackId="a" fill="#F59E0B" name="Probation" />
                  <Bar
                    dataKey="onLeave"
                    stackId="a"
                    fill="#0D9488"
                    name="On Leave"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Headcount by Department */}
            <div className={tableCardClass}>
              <div className={panelHeaderClass}>
                <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                  Employee Headcount Report
                </h2>
                <span className="text-xs font-medium text-ink-muted tabular-nums">
                  {reports.deptHeadcount.length} departments
                </span>
              </div>
              <TableSelectionToolbar
                selectedCount={headcountSelection.selectedCount}
                totalCount={deptHeadcount.length}
                onSelectAll={headcountSelection.selectAll}
                onClear={headcountSelection.clearSelection}
                actions={[
                  {
                    label: "Export CSV",
                    icon: Download,
                    tone: "neutral",
                    onClick: () => {
                      const rows = deptHeadcount.filter((d: any) =>
                        headcountSelection.selectedSet.has(d.department)
                      );
                      exportRowsToCsv(
                        "headcount-report-selected.csv",
                        ["Department", "Active", "Probation", "On Leave", "Total"],
                        rows.map((d: any) => [
                          d.department,
                          d.active,
                          d.probation,
                          d.onLeave,
                          d.total,
                        ])
                      );
                      onNotify(`Exported ${rows.length} department row(s)`);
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
                          checked={headcountSelection.allSelected}
                          indeterminate={headcountSelection.someSelected}
                          onChange={headcountSelection.toggleAll}
                          ariaLabel="Select all department headcount rows"
                        />
                      </th>
                      <th className="py-3.5 px-4">Department</th>
                      <th className="py-3.5 px-4 text-right">Active</th>
                      <th className="py-3.5 px-4 text-right">Probation</th>
                      <th className="py-3.5 px-4 text-right">On Leave</th>
                      <th className="py-3.5 px-5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className={`${tableBodyClass} tabular-nums`}>
                    {reports.deptHeadcount.map((d: any) => {
                      const selected = headcountSelection.isSelected(d.department);
                      return (
                        <tr key={d.department} className={getTableRowClass(selected)}>
                          <td className="py-3.5 pl-5 pr-2 w-11">
                            <TableRowCheckbox
                              checked={selected}
                              onChange={() => headcountSelection.toggleRow(d.department)}
                              ariaLabel={`Select ${d.department}`}
                            />
                          </td>
                          <td className="py-3.5 px-4 font-semibold text-ink">{d.department}</td>
                          <td className="py-3.5 px-4 text-right font-mono text-ink-muted">
                            {d.active}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-ink-muted">
                            {d.probation}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-ink-muted">
                            {d.onLeave}
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono font-bold text-primary">
                            {d.total}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Leave Utilization */}
            <div className={tableCardClass}>
              <div className={panelHeaderClass}>
                <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                  Leave Utilization Report
                </h2>
                <span className="text-xs font-medium text-ink-muted tabular-nums">
                  {reports.leaveUtilization.length} policies
                </span>
              </div>
              <TableSelectionToolbar
                selectedCount={leaveUtilSelection.selectedCount}
                totalCount={leaveUtilization.length}
                onSelectAll={leaveUtilSelection.selectAll}
                onClear={leaveUtilSelection.clearSelection}
                actions={[
                  {
                    label: "Export CSV",
                    icon: Download,
                    tone: "neutral",
                    onClick: () => {
                      const rows = leaveUtilization.filter((l: any) =>
                        leaveUtilSelection.selectedSet.has(l.code)
                      );
                      exportRowsToCsv(
                        "leave-utilization-selected.csv",
                        ["Leave Policy", "Code", "Allocated (days)", "Used (days)", "Utilization %"],
                        rows.map((l: any) => [
                          l.leaveType,
                          l.code,
                          l.allocated,
                          l.used,
                          l.utilizationRate,
                        ])
                      );
                      onNotify(`Exported ${rows.length} leave utilization row(s)`);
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
                          checked={leaveUtilSelection.allSelected}
                          indeterminate={leaveUtilSelection.someSelected}
                          onChange={leaveUtilSelection.toggleAll}
                          ariaLabel="Select all leave utilization rows"
                        />
                      </th>
                      <th className="py-3.5 px-4">Leave Policy</th>
                      <th className="py-3.5 px-4 text-right">Allocated</th>
                      <th className="py-3.5 px-4 text-right">Used</th>
                      <th className="py-3.5 px-5 text-right">Utilization</th>
                    </tr>
                  </thead>
                  <tbody className={`${tableBodyClass} tabular-nums`}>
                    {reports.leaveUtilization.map((l: any) => {
                      const rate = Math.max(0, Math.min(100, Number(l.utilizationRate || 0)));
                      const selected = leaveUtilSelection.isSelected(l.code);
                      return (
                        <tr key={l.code} className={getTableRowClass(selected)}>
                          <td className="py-3.5 pl-5 pr-2 w-11">
                            <TableRowCheckbox
                              checked={selected}
                              onChange={() => leaveUtilSelection.toggleRow(l.code)}
                              ariaLabel={`Select ${l.leaveType}`}
                            />
                          </td>
                          <td className="py-3.5 px-4 font-semibold text-ink">
                            {l.leaveType}{" "}
                            <span className="font-mono text-xs text-slate-400">({l.code})</span>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-ink-muted">
                            {l.allocated}d
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-ink-muted">
                            {l.used}d
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            <div className="inline-flex items-center justify-end gap-2">
                              <div className="w-14 h-1.5 bg-surface-subtle rounded-full overflow-hidden hidden sm:block">
                                <div
                                  className="h-full bg-primary rounded-full"
                                  style={{ width: `${rate}%` }}
                                />
                              </div>
                              <span className="font-mono font-bold text-primary">{rate}%</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Late Arrival Report */}
            <div className={tableCardClass}>
              <div className={panelHeaderClass}>
                <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                  Late Arrival Report
                </h2>
                <span className="text-xs font-medium text-ink-muted tabular-nums">
                  Recent {Math.min(reports.lateArrivals.length, 8)} events
                </span>
              </div>
              <TableSelectionToolbar
                selectedCount={lateSelection.selectedCount}
                totalCount={visibleLateArrivals.length}
                onSelectAll={lateSelection.selectAll}
                onClear={lateSelection.clearSelection}
                actions={[
                  {
                    label: "Export CSV",
                    icon: Download,
                    tone: "neutral",
                    onClick: () => {
                      const rows = visibleLateArrivals.filter((_: any, idx: number) =>
                        lateSelection.selectedSet.has(idx)
                      );
                      exportRowsToCsv(
                        "late-arrivals-selected.csv",
                        ["Date", "Employee", "First In", "Hours"],
                        rows.map((r: any) => [r.date, r.employeeName, r.firstIn, r.workingHours])
                      );
                      onNotify(`Exported ${rows.length} late arrival row(s)`);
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
                          checked={lateSelection.allSelected}
                          indeterminate={lateSelection.someSelected}
                          onChange={lateSelection.toggleAll}
                          ariaLabel="Select all late arrival events"
                        />
                      </th>
                      <th className="py-3.5 px-4">Date</th>
                      <th className="py-3.5 px-4">Employee</th>
                      <th className="py-3.5 px-4 text-right">First In</th>
                      <th className="py-3.5 px-5 text-right">Hours</th>
                    </tr>
                  </thead>
                  <tbody className={`${tableBodyClass} tabular-nums`}>
                    {visibleLateArrivals.map((r: any, idx: number) => {
                      const selected = lateSelection.isSelected(idx);
                      return (
                        <tr key={idx} className={getTableRowClass(selected)}>
                          <td className="py-3.5 pl-5 pr-2 w-11">
                            <TableRowCheckbox
                              checked={selected}
                              onChange={() => lateSelection.toggleRow(idx)}
                              ariaLabel={`Select ${r.employeeName} late arrival`}
                            />
                          </td>
                          <td className="py-3.5 px-4 font-mono text-ink-muted">{r.date}</td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2.5">
                              <Avatar src={r.avatarUrl} name={r.employeeName} size="sm" />
                              <span className="font-semibold text-ink">{r.employeeName}</span>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-medium text-amber-700">
                            {r.firstIn}
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono text-ink-muted">
                            {r.workingHours}h
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Shift Allocation Report */}
            <div className={tableCardClass}>
              <div className={panelHeaderClass}>
                <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                  Shift Allocation Summary
                </h2>
                <span className="text-xs font-medium text-ink-muted tabular-nums">
                  {reports.shiftAllocation.length} shifts
                </span>
              </div>
              <TableSelectionToolbar
                selectedCount={shiftAllocSelection.selectedCount}
                totalCount={shiftAllocation.length}
                onSelectAll={shiftAllocSelection.selectAll}
                onClear={shiftAllocSelection.clearSelection}
                actions={[
                  {
                    label: "Export CSV",
                    icon: Download,
                    tone: "neutral",
                    onClick: () => {
                      const rows = shiftAllocation.filter((s: any) =>
                        shiftAllocSelection.selectedSet.has(s.code)
                      );
                      exportRowsToCsv(
                        "shift-allocation-selected.csv",
                        ["Shift", "Code", "Rostered Slots"],
                        rows.map((s: any) => [s.shiftName, s.code, s.assignedSlots])
                      );
                      onNotify(`Exported ${rows.length} shift allocation row(s)`);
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
                          checked={shiftAllocSelection.allSelected}
                          indeterminate={shiftAllocSelection.someSelected}
                          onChange={shiftAllocSelection.toggleAll}
                          ariaLabel="Select all shift allocation rows"
                        />
                      </th>
                      <th className="py-3.5 px-4">Shift</th>
                      <th className="py-3.5 px-4">Code</th>
                      <th className="py-3.5 px-5 text-right">Rostered Slots</th>
                    </tr>
                  </thead>
                  <tbody className={`${tableBodyClass} tabular-nums`}>
                    {reports.shiftAllocation.map((s: any) => {
                      const selected = shiftAllocSelection.isSelected(s.code);
                      return (
                        <tr key={s.code} className={getTableRowClass(selected)}>
                          <td className="py-3.5 pl-5 pr-2 w-11">
                            <TableRowCheckbox
                              checked={selected}
                              onChange={() => shiftAllocSelection.toggleRow(s.code)}
                              ariaLabel={`Select ${s.shiftName}`}
                            />
                          </td>
                          <td className="py-3.5 px-4 font-semibold text-ink">{s.shiftName}</td>
                          <td className="py-3.5 px-4 font-mono text-ink-muted">{s.code}</td>
                          <td className="py-3.5 px-5 text-right font-mono font-bold text-[#0D9488]">
                            {s.assignedSlots}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "api" && openApi && (
        <div className={tableCardClass}>
          <div className={panelHeaderClass}>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200/80 flex items-center justify-center">
                <FileCode2 className="w-4 h-4 text-primary" />
              </div>
              <h2 className="text-sm font-semibold text-ink">{openApi.info?.title}</h2>
            </div>
            <a
              href="/api/docs.json"
              target="_blank"
              rel="noreferrer"
              className="text-xs font-semibold text-primary hover:text-primary-hover inline-flex items-center gap-1 whitespace-nowrap"
            >
              Open Raw OpenAPI JSON
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <div className="divide-y divide-stone-100 text-xs">
            {Object.entries(openApi.paths || {}).map(([path, methods]: [string, any]) =>
              Object.entries(methods).map(([method, meta]: [string, any]) => {
                const badge =
                  METHOD_BADGES[method.toLowerCase()] ||
                  "bg-surface-subtle text-ink-muted border-border-subtle";
                return (
                  <div
                    key={`${method}-${path}`}
                    className={`px-5 py-3 flex items-center justify-between gap-4 ${tableRowClass}`}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`font-mono uppercase text-[10px] font-bold px-2 py-0.5 rounded-md border w-14 text-center ${badge}`}
                      >
                        {method}
                      </span>
                      <span className="font-mono text-ink">/api{path}</span>
                    </div>
                    <span className="text-ink-muted">{meta.summary}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
