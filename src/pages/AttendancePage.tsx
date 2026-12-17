import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  Camera,
  Check,
  Clock,
  Cpu,
  Download,
  FileEdit,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import { FaceCaptureModal } from "../components/attendance/FaceCaptureModal.tsx";
import {
  Avatar,
  Drawer,
  EmptyState,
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

export const AttendancePage: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  initialIntent?: string | null;
  onConsumeIntent?: () => void;
}> = ({ onNotify, initialIntent, onConsumeIntent }) => {
  const { apiFetch, hasPermission } = useAuth();
  const [tab, setTab] = useState<"logs" | "regularizations" | "biometric" | "face">("logs");
  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);

  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [deptFilter, setDeptFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [liveTime, setLiveTime] = useState(() =>
    new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setLiveTime(
        new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const [records, setRecords] = useState<any[]>([]);
  const [meta, setMeta] = useState<any>({ employees: [], departments: [], branches: [] });
  const [regularizations, setRegularizations] = useState<any[]>([]);
  const [devices, setDevices] = useState<any[]>([]);
  const [faceLogs, setFaceLogs] = useState<any[]>([]);
  const [faceCameras, setFaceCameras] = useState<any[]>([]);
  const [cameraDrawerOpen, setCameraDrawerOpen] = useState(false);
  const [cameraForm, setCameraForm] = useState({
    name: "",
    onvifHost: "",
    onvifPort: 80,
    rtspUrl: "",
    username: "",
    password: "",
    branchId: "",
  });
  const [kioskModalMode, setKioskModalMode] = useState<"CHECK_IN" | "CHECK_OUT" | null>(null);
  const [enrollTarget, setEnrollTarget] = useState<{ id: number; name: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    employeeId: "",
    attendanceDate: today,
    status: "present",
    firstIn: "09:00",
    lastOut: "18:00",
    breakMinutes: 60,
    notes: "",
  });

  const [deviceOpen, setDeviceOpen] = useState(false);
  const [deviceForm, setDeviceForm] = useState({
    deviceName: "",
    deviceIdentifier: "",
    branchId: "",
    brand: "ZKTeco",
    model: "SpeedFace V5L",
    integrationMode: "api",
    endpointUrl: "",
    hasCredentials: false,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ startDate, endDate });
      if (deptFilter) qs.set("departmentId", deptFilter);
      if (statusFilter !== "all") qs.set("status", statusFilter);

      const [attData, regData, bioData, faceData, camData] = await Promise.all([
        apiFetch<any>(`/api/attendance?${qs.toString()}`),
        apiFetch<any>("/api/attendance/regularizations"),
        apiFetch<any>("/api/attendance/biometric"),
        apiFetch<any>("/api/attendance/face/logs").catch(() => ({ logs: [] })),
        apiFetch<any>("/api/attendance/face/cameras").catch(() => ({ cameras: [] })),
      ]);
      setRecords(attData.records || []);
      setMeta(attData.meta || { employees: [], departments: [], branches: [] });
      setRegularizations(regData.regularizations || []);
      setDevices(bioData.devices || []);
      setFaceLogs(faceData.logs || []);
      setFaceCameras(camData.cameras || []);
    } catch (err: any) {
      onNotify(err.message || "Failed to load attendance", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, deptFilter, endDate, onNotify, startDate, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (initialIntent === "review-regularizations") {
      setTab("regularizations");
      onConsumeIntent?.();
    }
  }, [initialIntent, onConsumeIntent]);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/attendance/manual", {
        method: "POST",
        body: JSON.stringify({
          ...manualForm,
          employeeId: Number(manualForm.employeeId),
          breakMinutes: Number(manualForm.breakMinutes),
        }),
      });
      onNotify("Attendance entry saved");
      setManualOpen(false);
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to save attendance", "err");
    }
  };

  const handleReviewReg = async (id: number, decision: "approved" | "rejected") => {
    try {
      await apiFetch(`/api/attendance/regularizations/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      onNotify(`Regularization ${decision}`);
      load();
    } catch (err: any) {
      onNotify(err.message || "Action failed", "err");
    }
  };

  const handleRegisterDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/attendance/biometric", {
        method: "POST",
        body: JSON.stringify({
          ...deviceForm,
          branchId: deviceForm.branchId ? Number(deviceForm.branchId) : null,
        }),
      });
      onNotify("Biometric device registered");
      setDeviceOpen(false);
      load();
    } catch (err: any) {
      onNotify(err.message || "Device registration failed", "err");
    }
  };

  const handleSyncDevice = async (id: number) => {
    try {
      await apiFetch(`/api/attendance/biometric/${id}/sync`, { method: "POST" });
      onNotify("Sync triggered");
    } catch (err: any) {
      onNotify(err.message || "Biometric configuration required", "err");
    }
  };

  const handleExport = async () => {
    try {
      const csv = await apiFetch<string>("/api/attendance/export");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "attendance-report.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      onNotify(err.message || "Export failed", "err");
    }
  };

  const logSelection = useTableSelection<number>(records.map((r) => r.id));
  const regSelection = useTableSelection<number>(regularizations.map((r) => r.id));
  const deviceSelection = useTableSelection<number>(devices.map((d) => d.id));

  const selectedPendingRegs = regularizations.filter(
    (r) => regSelection.selectedSet.has(r.id) && r.status === "pending"
  );

  const handleBulkReviewRegs = async (decision: "approved" | "rejected") => {
    if (selectedPendingRegs.length === 0) return;
    try {
      await Promise.all(
        selectedPendingRegs.map((r) =>
          apiFetch(`/api/attendance/regularizations/${r.id}/review`, {
            method: "POST",
            body: JSON.stringify({ decision }),
          })
        )
      );
      onNotify(`${selectedPendingRegs.length} regularization(s) ${decision}`);
      regSelection.clearSelection();
      load();
    } catch (err: any) {
      onNotify(err.message || "Bulk review failed", "err");
    }
  };

  const handleBulkSyncDevices = async () => {
    if (deviceSelection.selectedCount === 0) return;
    const results = await Promise.allSettled(
      deviceSelection.selectedIds.map((id) =>
        apiFetch(`/api/attendance/biometric/${id}/sync`, { method: "POST" })
      )
    );
    const okCount = results.filter((r) => r.status === "fulfilled").length;
    if (okCount > 0) {
      onNotify(`Sync triggered on ${okCount} device(s)`);
    } else {
      onNotify("Selected devices require vendor endpoint configuration before sync", "err");
    }
    deviceSelection.clearSelection();
    load();
  };

  const handleBulkUpdateLogStatus = async (
    status: "present" | "late" | "half_day" | "absent" | "on_leave"
  ) => {
    const selectedLogs = records.filter((r) => logSelection.selectedSet.has(r.id));
    if (selectedLogs.length === 0) return;
    try {
      await Promise.all(
        selectedLogs.map((r) =>
          apiFetch("/api/attendance/manual", {
            method: "POST",
            body: JSON.stringify({
              employeeId: r.employeeId,
              attendanceDate: r.attendanceDate,
              status,
              firstIn: r.firstIn || null,
              lastOut: r.lastOut || null,
              breakMinutes: typeof r.breakMinutes === "number" ? r.breakMinutes : 60,
              notes: r.notes || undefined,
            }),
          })
        )
      );
      onNotify(
        `Updated ${selectedLogs.length} attendance log(s) to ${status.replace("_", " ")}`
      );
      logSelection.clearSelection();
      load();
    } catch (err: any) {
      onNotify(err.message || "Bulk status update failed", "err");
    }
  };

  const presentCount = records.filter((r) => r.status === "present").length;
  const lateHalfCount = records.filter(
    (r) => r.status === "late" || r.status === "half_day"
  ).length;
  const issueCount = records.filter(
    (r) => r.status === "absent" || r.isMissingPunch
  ).length;
  const pendingRegCount = regularizations.filter((r) => r.status === "pending").length;

  const dailySummary = useMemo(() => {
    const map = new Map<string, { date: string; present: number; late: number; absent: number }>();
    for (const r of records) {
      const cur = map.get(r.attendanceDate) || {
        date: r.attendanceDate.slice(5),
        present: 0,
        late: 0,
        absent: 0,
      };
      if (r.status === "present") cur.present += 1;
      else if (r.status === "late" || r.status === "half_day") cur.late += 1;
      else if (r.status === "absent") cur.absent += 1;
      map.set(r.attendanceDate, cur);
    }
    return Array.from(map.values()).slice(-10);
  }, [records]);

  return (
    <div className="space-y-5">
      {/* Precision Chronometer & Biometric Console Header */}
      <div className="bg-gradient-to-r from-slate-950 via-[#083344] to-slate-900 text-white border border-cyan-700/50 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_14px_32px_-12px_rgba(8,145,178,0.4)]">
        <div>
          <span className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[10px] font-semibold uppercase tracking-wider text-cyan-200">
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
            Precision Time & Biometrics
          </span>
          <h1 className="text-2xl font-bold text-white tracking-tight mt-2">
            Attendance & Biometrics
          </h1>
          <p className="text-xs text-cyan-100/75 mt-1">
            Daily logs, working hours, regularizations, and face-recognition terminal architecture
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="px-4 py-2 rounded-xl bg-black/35 border border-cyan-500/30 text-right">
            <span className="block text-[9px] font-mono uppercase tracking-widest text-cyan-300">
              System Chronometer
            </span>
            <span className="font-mono text-lg font-bold tracking-wider text-white tabular-nums">
              {liveTime}
            </span>
          </div>
          {hasPermission("attendance", "export") && (
            <button
              type="button"
              onClick={handleExport}
              className="px-3.5 py-2 text-xs font-medium text-cyan-100 bg-cyan-950/70 border border-cyan-500/35 hover:bg-cyan-900/60 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-cyan-300" />
              Export CSV
            </button>
          )}
          {hasPermission("attendance", "create") && (
            <button
              type="button"
              onClick={() => setManualOpen(true)}
              className="btn-shine px-4 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-teal-300 hover:brightness-105 rounded-xl shadow-[0_6px_18px_-4px_rgba(34,211,238,0.5),inset_0_1px_0_rgba(255,255,255,0.5)] hover:-translate-y-0.5 transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Manual Entry
            </button>
          )}
        </div>
      </div>

      {/* Analytics KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Present On-Time"
          value={presentCount}
          subtitle="In selected date range"
          icon={UserCheck}
          tone="teal"
        />
        <KpiCard
          label="Late & Half-Day"
          value={lateHalfCount}
          subtitle="Flagged punctuality"
          icon={Clock}
          tone="amber"
        />
        <KpiCard
          label="Absent & Missing Punches"
          value={issueCount}
          subtitle="Requires attention"
          icon={AlertTriangle}
          tone="rose"
        />
        <KpiCard
          label="Pending Regularizations"
          value={pendingRegCount}
          subtitle="Awaiting manager review"
          icon={FileEdit}
          tone="indigo"
        />
      </div>

      <SectionTabs
        tabs={[
          { key: "logs", label: "Daily & Monthly Logs", count: records.length },
          { key: "regularizations", label: "Regularizations", count: pendingRegCount },
          { key: "biometric", label: "Biometric Devices", count: devices.length },
          { key: "face", label: "Face Verification Logs", count: faceLogs.length },
        ]}
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
      />

      {tab === "logs" && (
        <div className="space-y-4">
          {/* Compact Filter Bar */}
          <div className="bg-surface border border-border-subtle rounded-2xl p-3.5 flex flex-wrap items-center gap-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-1 p-1 bg-surface-subtle rounded-lg border border-border-subtle">
              <button
                type="button"
                onClick={() => {
                  setStartDate(today);
                  setEndDate(today);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  startDate === today && endDate === today
                    ? "bg-primary text-white shadow-xs"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => {
                  setStartDate(weekAgo);
                  setEndDate(today);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  startDate !== endDate
                    ? "bg-primary text-white shadow-xs"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Last 7 Days
              </button>
            </div>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-border-subtle rounded-lg bg-canvas text-ink focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-border-subtle rounded-lg bg-canvas text-ink focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            />
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-border-subtle rounded-lg bg-canvas text-ink focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            >
              <option value="">All Departments</option>
              {meta.departments.map((d: any) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-border-subtle rounded-lg bg-canvas text-ink focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            >
              <option value="all">All Statuses</option>
              <option value="present">Present</option>
              <option value="late">Late</option>
              <option value="half_day">Half Day</option>
              <option value="absent">Absent</option>
              <option value="on_leave">On Leave</option>
            </select>
          </div>

          {dailySummary.length > 1 && (
            <div className={`${tableCardClass} p-5`}>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    Daily Presence Breakdown
                  </h2>
                  <p className="text-[11px] text-ink-muted mt-0.5 font-mono tabular-nums">
                    {startDate} – {endDate} ·{" "}
                    {records.length > 0
                      ? `${Math.round((presentCount / records.length) * 100)}% on-time punctuality`
                      : "No logs"}
                  </p>
                </div>
                <div className="flex items-center gap-3.5 text-[11px] text-ink-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-[3px] bg-primary" /> Present
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-[3px] bg-[#D97706]" /> Late
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-[3px] bg-[#E11D48]" /> Absent
                  </span>
                </div>
              </div>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailySummary} barSize={24}>
                    <CartesianGrid strokeDasharray="2 4" stroke="var(--color-border-subtle)" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 10.5, fill: "var(--color-ink-muted)", fontFamily: "var(--font-mono)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 10.5, fill: "var(--color-ink-muted)", fontFamily: "var(--font-mono)" }}
                      axisLine={false}
                      tickLine={false}
                      width={26}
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
                    <Bar dataKey="present" name="Present" stackId="a" fill="var(--color-primary)" />
                    <Bar dataKey="late" name="Late" stackId="a" fill="#D97706" />
                    <Bar
                      dataKey="absent"
                      name="Absent"
                      stackId="a"
                      fill="#E11D48"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {loading ? (
            <TableSkeleton rows={7} cols={6} />
          ) : records.length === 0 ? (
            <EmptyState
              title="No attendance logs for this range"
              description="Adjust the date range or record a manual attendance entry."
            />
          ) : (
            <div className={tableCardClass}>
              <div className={panelHeaderClass}>
                <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                  Daily Attendance Logs
                </h2>
                <span className="text-xs font-medium text-ink-muted tabular-nums">
                  {records.length} entries
                </span>
              </div>
              <TableSelectionToolbar
                selectedCount={logSelection.selectedCount}
                totalCount={records.length}
                onSelectAll={logSelection.selectAll}
                onClear={logSelection.clearSelection}
                statusControl={
                  hasPermission("attendance", "create")
                    ? {
                        placeholder: "Update Status...",
                        options: [
                          { value: "present", label: "Mark Present" },
                          { value: "late", label: "Mark Late" },
                          { value: "half_day", label: "Mark Half Day" },
                          { value: "absent", label: "Mark Absent" },
                          { value: "on_leave", label: "Mark On Leave" },
                        ],
                        onChange: (val) =>
                          handleBulkUpdateLogStatus(
                            val as "present" | "late" | "half_day" | "absent" | "on_leave"
                          ),
                      }
                    : undefined
                }
                actions={[
                  {
                    label: "Export CSV",
                    icon: Download,
                    tone: "neutral",
                    onClick: () => {
                      const rows = records.filter((r) => logSelection.selectedSet.has(r.id));
                      exportRowsToCsv(
                        "attendance-logs-selected.csv",
                        ["Date", "Employee", "Code", "Department", "First In", "Last Out", "Hours", "Status", "Source"],
                        rows.map((r) => [
                          r.attendanceDate,
                          r.employeeName,
                          r.employeeCode,
                          r.departmentName,
                          r.firstIn || "",
                          r.lastOut || "",
                          r.workingHours,
                          r.status,
                          r.source,
                        ])
                      );
                      onNotify(`Exported ${rows.length} attendance log(s)`);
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
                          checked={logSelection.allSelected}
                          indeterminate={logSelection.someSelected}
                          onChange={logSelection.toggleAll}
                          ariaLabel="Select all attendance logs"
                        />
                      </th>
                      <th className="py-3.5 px-4">Date</th>
                      <th className="py-3.5 px-4">Employee</th>
                      <th className="py-3.5 px-4">Department</th>
                      <th className="py-3.5 px-4">First In</th>
                      <th className="py-3.5 px-4">Last Out</th>
                      <th className="py-3.5 px-4 text-right">Work Hours</th>
                      <th className="py-3.5 px-4">Status</th>
                      <th className="py-3.5 px-5">Source</th>
                    </tr>
                  </thead>
                  <tbody className={tableBodyClass}>
                    {records.map((r) => {
                      const selected = logSelection.isSelected(r.id);
                      return (
                        <tr key={r.id} className={getTableRowClass(selected)}>
                          <td className="py-3.5 pl-5 pr-2 w-11">
                            <TableRowCheckbox
                              checked={selected}
                              onChange={() => logSelection.toggleRow(r.id)}
                              ariaLabel={`Select ${r.employeeName} log`}
                            />
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-ink-muted">
                            {r.attendanceDate}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <Avatar src={r.avatarUrl} name={r.employeeName} size="sm" />
                              <div>
                                <span className="font-semibold text-ink">{r.employeeName}</span>
                                <span className="ml-1.5 text-xs font-mono text-ink-muted">
                                  {r.employeeCode}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-ink-muted">{r.departmentName}</td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-ink">
                            {r.firstIn || "—"}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums">
                            {r.lastOut ? (
                              <span className="text-ink">{r.lastOut}</span>
                            ) : r.isMissingPunch ? (
                              <span className="text-rose-600 font-medium">Missing Punch</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-ink">
                            {r.workingHours}h
                          </td>
                          <td className="py-3.5 px-4">
                            <StatusText status={r.status} />
                          </td>
                          <td className="py-3.5 px-5 text-ink-muted capitalize">
                            {r.source.replace("_", " ")}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "regularizations" && (
        <div className={tableCardClass}>
          <div className={panelHeaderClass}>
            <h2 className="text-[15px] font-semibold tracking-tight text-ink">
              Attendance Regularization Queue
            </h2>
            <span className="text-xs font-medium text-ink-muted tabular-nums">
              {pendingRegCount} pending review
            </span>
          </div>
          <TableSelectionToolbar
            selectedCount={regSelection.selectedCount}
            totalCount={regularizations.length}
            onSelectAll={regSelection.selectAll}
            onClear={regSelection.clearSelection}
            actions={[
              ...(hasPermission("attendance", "approve")
                ? [
                    {
                      label: `Approve Pending${
                        selectedPendingRegs.length ? ` (${selectedPendingRegs.length})` : ""
                      }`,
                      icon: Check,
                      tone: "emerald" as const,
                      disabled: selectedPendingRegs.length === 0,
                      onClick: () => handleBulkReviewRegs("approved"),
                    },
                    {
                      label: `Reject Pending${
                        selectedPendingRegs.length ? ` (${selectedPendingRegs.length})` : ""
                      }`,
                      icon: X,
                      tone: "rose" as const,
                      disabled: selectedPendingRegs.length === 0,
                      onClick: () => handleBulkReviewRegs("rejected"),
                    },
                  ]
                : []),
              {
                label: "Export CSV",
                icon: Download,
                tone: "neutral",
                onClick: () => {
                  const rows = regularizations.filter((r) => regSelection.selectedSet.has(r.id));
                  exportRowsToCsv(
                    "attendance-regularizations-selected.csv",
                    ["Employee", "Code", "Date", "Requested In", "Requested Out", "Reason", "Status"],
                    rows.map((r) => [
                      r.employeeName,
                      r.employeeCode,
                      r.attendanceDate,
                      r.requestedIn,
                      r.requestedOut,
                      r.reason,
                      r.status,
                    ])
                  );
                  onNotify(`Exported ${rows.length} regularization(s)`);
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
                      checked={regSelection.allSelected}
                      indeterminate={regSelection.someSelected}
                      onChange={regSelection.toggleAll}
                      ariaLabel="Select all regularization requests"
                    />
                  </th>
                  <th className="py-3.5 px-4">Employee</th>
                  <th className="py-3.5 px-4">Date</th>
                  <th className="py-3.5 px-4">Requested In / Out</th>
                  <th className="py-3.5 px-4">Reason</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-5 text-right">Review</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {regularizations.map((r) => {
                  const selected = regSelection.isSelected(r.id);
                  return (
                    <tr key={r.id} className={getTableRowClass(selected)}>
                      <td className="py-3.5 pl-5 pr-2 w-11">
                        <TableRowCheckbox
                          checked={selected}
                          onChange={() => regSelection.toggleRow(r.id)}
                          ariaLabel={`Select ${r.employeeName} regularization`}
                        />
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <Avatar src={r.avatarUrl} name={r.employeeName} size="sm" />
                          <div>
                            <p className="font-semibold text-ink">{r.employeeName}</p>
                            <p className="font-mono font-normal text-[11px] text-ink-muted">
                              {r.employeeCode}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-ink-muted">
                        {r.attendanceDate}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-ink">
                        {r.requestedIn} → {r.requestedOut}
                      </td>
                      <td className="py-3.5 px-4 text-ink-muted max-w-xs truncate">{r.reason}</td>
                      <td className="py-3.5 px-4">
                        <StatusText status={r.status} />
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        {r.status === "pending" && hasPermission("attendance", "approve") && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleReviewReg(r.id, "approved")}
                              className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-emerald-700 hover:bg-emerald-100 transition-colors"
                              title="Approve"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReviewReg(r.id, "rejected")}
                              className="p-1.5 rounded-lg bg-rose-50 border border-rose-200/80 text-rose-700 hover:bg-rose-100 transition-colors"
                              title="Reject"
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

      {tab === "biometric" && (
        <div className="space-y-4">
          <div className="bg-amber-50/80 border border-amber-200/90 rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-amber-900 leading-relaxed max-w-3xl">
              <span className="font-semibold">Hybrid Biometric Integration Architecture:</span>{" "}
              Supports Vendor REST APIs, SDK webhooks, and LAN Local Connector Agents. Hardware
              sync remains <span className="font-semibold">Pending Configuration</span> until real
              vendor endpoint and credentials are provided.
            </div>
            {hasPermission("attendance", "create") && (
              <button type="button" onClick={() => setDeviceOpen(true)} className={primaryBtnClass}>
                <Plus className="w-3.5 h-3.5" /> Register Device
              </button>
            )}
          </div>

          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                Registered Biometric Terminals
              </h2>
              <span className="text-xs font-medium text-ink-muted tabular-nums">
                {devices.length} devices
              </span>
            </div>
            <TableSelectionToolbar
              selectedCount={deviceSelection.selectedCount}
              totalCount={devices.length}
              onSelectAll={deviceSelection.selectAll}
              onClear={deviceSelection.clearSelection}
              actions={[
                {
                  label: "Sync Selected",
                  icon: RefreshCw,
                  tone: "primary",
                  onClick: handleBulkSyncDevices,
                },
                {
                  label: "Export CSV",
                  icon: Download,
                  tone: "neutral",
                  onClick: () => {
                    const rows = devices.filter((d) => deviceSelection.selectedSet.has(d.id));
                    exportRowsToCsv(
                      "biometric-terminals-selected.csv",
                      ["Device Name", "Device ID", "Branch", "Brand", "Model", "Mode", "Mapped Staff", "Status"],
                      rows.map((d) => [
                        d.deviceName,
                        d.deviceIdentifier,
                        d.branchName,
                        d.brand,
                        d.model,
                        d.integrationMode,
                        d.mappedEmployeesCount,
                        d.hasCredentials ? "Configured" : "Pending Configuration",
                      ])
                    );
                    onNotify(`Exported ${rows.length} device(s)`);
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
                        checked={deviceSelection.allSelected}
                        indeterminate={deviceSelection.someSelected}
                        onChange={deviceSelection.toggleAll}
                        ariaLabel="Select all biometric devices"
                      />
                    </th>
                    <th className="py-3.5 px-4">Device Name & ID</th>
                    <th className="py-3.5 px-4">Branch</th>
                    <th className="py-3.5 px-4">Brand & Model</th>
                    <th className="py-3.5 px-4">Integration Mode</th>
                    <th className="py-3.5 px-4 text-right">Mapped Staff</th>
                    <th className="py-3.5 px-4">Connection Status</th>
                    <th className="py-3.5 px-5 text-right">Sync</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {devices.map((d) => {
                    const selected = deviceSelection.isSelected(d.id);
                    return (
                      <tr key={d.id} className={getTableRowClass(selected)}>
                        <td className="py-3.5 pl-5 pr-2 w-11">
                          <TableRowCheckbox
                            checked={selected}
                            onChange={() => deviceSelection.toggleRow(d.id)}
                            ariaLabel={`Select ${d.deviceName}`}
                          />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-200/80 flex items-center justify-center shrink-0">
                              <Cpu className="w-4 h-4 text-primary" />
                            </div>
                            <div>
                              <p className="font-semibold text-ink">{d.deviceName}</p>
                              <p className="text-xs font-mono text-ink-muted">
                                {d.deviceIdentifier}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-ink-muted">{d.branchName}</td>
                        <td className="py-3.5 px-4 text-ink-muted">
                          {d.brand} · {d.model}
                        </td>
                        <td className="py-3.5 px-4 uppercase font-mono text-xs text-ink-muted">
                          {d.integrationMode.replace("_", " ")}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-ink">
                          {d.mappedEmployeesCount}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusText
                            status={d.connectionStatus}
                            label={d.hasCredentials ? "Configured" : "Pending Configuration"}
                          />
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => handleSyncDevice(d.id)}
                            className={secondaryBtnClass}
                          >
                            <RefreshCw className="w-3 h-3" /> Sync
                          </button>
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

      {tab === "face" && (
        <div className="space-y-4">
          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <div>
                <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-primary" />
                  AI Face Recognition & Anti-Spoofing Audit Logs
                </h3>
                <p className="text-xs text-ink-muted mt-0.5">
                  Every live verification, spoof rejection, and mismatch attempt recorded with liveness challenges.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {hasPermission("attendance", "create") && (
                  <>
                    <button
                      type="button"
                      onClick={() => setKioskModalMode("CHECK_IN")}
                      className={secondaryBtnClass}
                    >
                      <Camera className="w-3.5 h-3.5 text-emerald-600" />
                      Kiosk Check-In
                    </button>
                    <button
                      type="button"
                      onClick={() => setKioskModalMode("CHECK_OUT")}
                      className={secondaryBtnClass}
                    >
                      <Camera className="w-3.5 h-3.5 text-amber-600" />
                      Kiosk Check-Out
                    </button>
                    <button
                      type="button"
                      onClick={() => setCameraDrawerOpen(true)}
                      className={secondaryBtnClass}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add IP / ONVIF Camera
                    </button>
                  </>
                )}
                {hasPermission("employees", "update") && meta.employees?.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const emp = meta.employees.find((x: any) => String(x.id) === e.target.value);
                      if (emp) {
                        setEnrollTarget({ id: emp.id, name: emp.fullName });
                        e.target.value = "";
                      }
                    }}
                    className={`${inputClass} max-w-[210px]`}
                  >
                    <option value="">Enroll / Re-enroll Employee...</option>
                    {meta.employees.map((e: any) => (
                      <option key={e.id} value={e.id}>
                        {e.fullName} ({e.employeeCode})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {faceLogs.length === 0 ? (
              <EmptyState
                title="No face verification logs yet"
                description="Face check-in, check-out, and anti-spoofing audit events will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className={tableClass}>
                  <thead>
                    <tr className={tableHeadRowClass}>
                      <th className="py-3.5 px-5">Employee</th>
                      <th className="py-3.5 px-4">Action</th>
                      <th className="py-3.5 px-4">Verification Status</th>
                      <th className="py-3.5 px-4">Match Score</th>
                      <th className="py-3.5 px-4">Liveness</th>
                      <th className="py-3.5 px-4">Details</th>
                      <th className="py-3.5 px-5 text-right">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className={tableBodyClass}>
                    {faceLogs.map((log: any) => (
                      <tr key={log.id} className="hover:bg-surface-subtle/60 transition-colors">
                        <td className="py-3 px-5">
                          <div className="flex items-center gap-2.5">
                            <Avatar name={log.employeeName} src={log.avatarUrl} size="sm" />
                            <div>
                              <div className="text-xs font-medium text-ink">{log.employeeName}</div>
                              <div className="text-[11px] text-ink-muted font-mono">{log.employeeCode}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-ink">
                          {log.actionType === "CHECK_IN" ? "Check-In" : "Check-Out"}
                        </td>
                        <td className="py-3 px-4">
                          <StatusText
                            status={
                              log.status === "VERIFIED"
                                ? "approved"
                                : log.status === "REJECTED_SPOOF"
                                ? "rejected"
                                : "pending"
                            }
                            label={log.status}
                          />
                        </td>
                        <td className="py-3 px-4 text-xs font-mono text-ink">
                          {typeof log.matchScore === "number"
                            ? `${(log.matchScore * 100).toFixed(1)}%`
                            : "—"}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              log.livenessPassed
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-rose-50 text-rose-700 border border-rose-200"
                            }`}
                          >
                            {log.livenessPassed ? "Passed" : "Failed"}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-ink-muted max-w-xs truncate">
                          {log.failureReason ||
                            (Array.isArray(log.livenessChallenges) && log.livenessChallenges.length > 0
                              ? `Challenges: ${log.livenessChallenges.join(", ")}`
                              : "Live face verified")}
                        </td>
                        <td className="py-3 px-5 text-right text-xs text-ink-muted font-mono">
                          {log.createdAt ? new Date(log.createdAt).toLocaleString() : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {faceCameras.length > 0 && tab === "face" && (
        <div className={tableCardClass}>
          <div className={panelHeaderClass}>
            <div>
              <h4 className="text-xs font-semibold text-ink">Configured ONVIF / RTSP IP Cameras</h4>
              <p className="text-[11px] text-ink-muted">
                Available in the Camera Source selector inside Face Check-In / Kiosk mode.
              </p>
            </div>
          </div>
          <div className="divide-y divide-stone-100">
            {faceCameras.map((cam: any) => (
              <div key={cam.id} className="px-5 py-3 flex items-center justify-between gap-4 text-xs">
                <div>
                  <div className="font-medium text-ink">{cam.name}</div>
                  <div className="text-[11px] text-ink-muted font-mono">
                    {cam.rtspUrl || `${cam.onvifHost}:${cam.onvifPort}`} · {cam.branchName}
                  </div>
                </div>
                {hasPermission("attendance", "delete") && (
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/attendance/face/cameras/${cam.id}`, {
                        method: "DELETE",
                      });
                      onNotify("Camera removed");
                      load();
                    }}
                    className="text-rose-600 hover:underline text-xs"
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <FaceCaptureModal
        open={Boolean(enrollTarget)}
        mode="ENROLL"
        targetEmployeeId={enrollTarget?.id}
        targetEmployeeName={enrollTarget?.name}
        onClose={() => setEnrollTarget(null)}
        onSuccess={async (result) => {
          onNotify(result.message);
          await load();
        }}
        onError={(msg) => onNotify(msg, "err")}
      />

      <FaceCaptureModal
        open={Boolean(kioskModalMode)}
        mode={kioskModalMode || "CHECK_IN"}
        kioskMode
        onClose={() => setKioskModalMode(null)}
        onSuccess={async (result) => {
          onNotify(result.message);
          await load();
        }}
        onError={(msg) => onNotify(msg, "err")}
      />

      <Drawer
        open={cameraDrawerOpen}
        onClose={() => setCameraDrawerOpen(false)}
        title="Add ONVIF / RTSP IP Camera"
        subtitle="Connect an office entry IP camera for Face Attendance Kiosk"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch("/api/attendance/face/cameras", {
                method: "POST",
                body: JSON.stringify({
                  ...cameraForm,
                  onvifPort: Number(cameraForm.onvifPort) || 80,
                  branchId: cameraForm.branchId ? Number(cameraForm.branchId) : null,
                }),
              });
              onNotify("ONVIF / RTSP camera saved");
              setCameraDrawerOpen(false);
              setCameraForm({
                name: "",
                onvifHost: "",
                onvifPort: 80,
                rtspUrl: "",
                username: "",
                password: "",
                branchId: "",
              });
              await load();
            } catch (err: any) {
              onNotify(err.message || "Failed to save camera", "err");
            }
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Camera Name</label>
            <input
              type="text"
              required
              value={cameraForm.name}
              onChange={(e) => setCameraForm({ ...cameraForm, name: e.target.value })}
              placeholder="Main Lobby ONVIF Camera"
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">ONVIF Host / IP</label>
              <input
                type="text"
                value={cameraForm.onvifHost}
                onChange={(e) => setCameraForm({ ...cameraForm, onvifHost: e.target.value })}
                placeholder="192.168.1.50"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Port</label>
              <input
                type="number"
                value={cameraForm.onvifPort}
                onChange={(e) => setCameraForm({ ...cameraForm, onvifPort: Number(e.target.value) })}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              RTSP Stream URL (optional if Host IP set)
            </label>
            <input
              type="text"
              value={cameraForm.rtspUrl}
              onChange={(e) => setCameraForm({ ...cameraForm, rtspUrl: e.target.value })}
              placeholder="rtsp://192.168.1.50:554/Streaming/Channels/101"
              className={`${inputClass} font-mono`}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
              <input
                type="text"
                value={cameraForm.username}
                onChange={(e) => setCameraForm({ ...cameraForm, username: e.target.value })}
                placeholder="admin"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
              <input
                type="password"
                value={cameraForm.password}
                onChange={(e) => setCameraForm({ ...cameraForm, password: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Branch</label>
            <select
              value={cameraForm.branchId}
              onChange={(e) => setCameraForm({ ...cameraForm, branchId: e.target.value })}
              className={inputClass}
            >
              <option value="">All Branches</option>
              {meta.branches.map((b: any) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCameraDrawerOpen(false)}
              className={secondaryBtnClass}
            >
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Save Camera
            </button>
          </div>
        </form>
      </Drawer>

      {/* Manual Attendance Drawer */}
      <Drawer
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        title="Manual Attendance Entry"
        subtitle="Record or override a daily attendance log for an employee"
      >
        <form onSubmit={handleManualSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Employee</label>
            <select
              required
              value={manualForm.employeeId}
              onChange={(e) => setManualForm({ ...manualForm, employeeId: e.target.value })}
              className={inputClass}
            >
              <option value="">Select employee</option>
              {meta.employees.map((e: any) => (
                <option key={e.id} value={e.id}>
                  {e.fullName} ({e.employeeCode})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                required
                value={manualForm.attendanceDate}
                onChange={(e) => setManualForm({ ...manualForm, attendanceDate: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
              <select
                value={manualForm.status}
                onChange={(e) => setManualForm({ ...manualForm, status: e.target.value })}
                className={inputClass}
              >
                <option value="present">Present</option>
                <option value="late">Late</option>
                <option value="half_day">Half Day</option>
                <option value="absent">Absent</option>
                <option value="on_leave">On Leave</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">First In</label>
              <input
                type="time"
                value={manualForm.firstIn}
                onChange={(e) => setManualForm({ ...manualForm, firstIn: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Last Out</label>
              <input
                type="time"
                value={manualForm.lastOut}
                onChange={(e) => setManualForm({ ...manualForm, lastOut: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
            <input
              value={manualForm.notes}
              onChange={(e) => setManualForm({ ...manualForm, notes: e.target.value })}
              placeholder="Optional audit note"
              className={inputClass}
            />
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setManualOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Save Attendance
            </button>
          </div>
        </form>
      </Drawer>

      {/* Register Biometric Device Drawer */}
      <Drawer
        open={deviceOpen}
        onClose={() => setDeviceOpen(false)}
        title="Register Biometric Terminal"
        subtitle="Devices remain Pending Configuration until real vendor credentials are supplied"
      >
        <form onSubmit={handleRegisterDevice} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Device Name</label>
            <input
              required
              value={deviceForm.deviceName}
              onChange={(e) => setDeviceForm({ ...deviceForm, deviceName: e.target.value })}
              placeholder="London East Entry Terminal"
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Serial / Device ID
              </label>
              <input
                required
                value={deviceForm.deviceIdentifier}
                onChange={(e) =>
                  setDeviceForm({ ...deviceForm, deviceIdentifier: e.target.value })
                }
                placeholder="ZKT-LDN-009"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Branch</label>
              <select
                value={deviceForm.branchId}
                onChange={(e) => setDeviceForm({ ...deviceForm, branchId: e.target.value })}
                className={inputClass}
              >
                <option value="">Select branch</option>
                {meta.branches.map((b: any) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Brand</label>
              <input
                required
                value={deviceForm.brand}
                onChange={(e) => setDeviceForm({ ...deviceForm, brand: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Model</label>
              <input
                required
                value={deviceForm.model}
                onChange={(e) => setDeviceForm({ ...deviceForm, model: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Integration Mode
            </label>
            <select
              value={deviceForm.integrationMode}
              onChange={(e) => setDeviceForm({ ...deviceForm, integrationMode: e.target.value })}
              className={inputClass}
            >
              <option value="api">Cloud REST API</option>
              <option value="sdk">Vendor SDK Webhook</option>
              <option value="local_agent">LAN Local Connector Agent</option>
            </select>
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setDeviceOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Register Device
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};
