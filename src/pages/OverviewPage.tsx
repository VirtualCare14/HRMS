import React, { useCallback, useEffect, useState } from "react";
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import {
  BarChart3,
  Building2,
  CalendarClock,
  CalendarPlus,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileEdit,
  Layers,
  Megaphone,
  Plus,
  Repeat,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import {
  Avatar,
  Drawer,
  StatusText,
  TableSkeleton,
  KpiCard,
  heroPrimaryBtnClass,
  heroSecondaryBtnClass,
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
import { motion, useReducedMotion } from "motion/react";
import {
  TableRowCheckbox,
  TableSelectAllCheckbox,
  TableSelectionToolbar,
  exportRowsToCsv,
  getTableRowClass,
  useTableSelection,
} from "../components/ui/TableSelection.tsx";
import { AttendanceOverviewChart } from "../components/dashboard/AttendanceOverviewChart.tsx";
import { RejectLeaveDrawer } from "../components/leave/RejectLeaveDrawer.tsx";
import { FaceCaptureModal } from "../components/attendance/FaceCaptureModal.tsx";
import type { NavKey } from "../components/layout/AppShell.tsx";

const DEPT_COLORS = ["var(--color-primary)", "#2563EB", "#0D9488", "#0EA5E9", "#6366F1", "#64748B"];

interface TooltipPayloadItem {
  name?: string;
  value?: number;
  dataKey?: string;
  color?: string;
  payload?: Record<string, any>;
}

const DepartmentTooltip: React.FC<{
  active?: boolean;
  payload?: TooltipPayloadItem[];
  total: number;
}> = ({ active, payload, total }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  const val = Number(item.value ?? 0);
  const pct = total > 0 ? Math.round((val / total) * 100) : 0;
  const swatch = item.payload?.fill || item.color || "var(--color-primary)";

  return (
    <div className="bg-ink/95 backdrop-blur-md border border-slate-700/80 rounded-xl px-3.5 py-2.5 shadow-[0_16px_36px_-10px_rgba(15,23,42,0.55)] min-w-[164px]">
      <div className="flex items-center gap-2 pb-1.5 mb-1.5 border-b border-slate-700/80">
        <span className="w-2 h-2 rounded-[3px] shrink-0" style={{ backgroundColor: swatch }} />
        <span className="text-xs font-semibold text-white truncate">{item.name}</span>
      </div>
      <div className="flex items-baseline justify-between gap-4 text-[11px]">
        <span className="text-slate-400">Headcount</span>
        <span className="font-mono font-semibold text-indigo-300 tabular-nums">
          {val} <span className="text-slate-400 font-normal">({pct}%)</span>
        </span>
      </div>
    </div>
  );
};

const QUICK_ACTION_TONES = {
  indigo: "bg-indigo-50 border-indigo-200/80 text-primary",
  blue: "bg-blue-50 border-blue-200/80 text-blue-600",
  teal: "bg-teal-50 border-teal-200/80 text-teal-600",
  amber: "bg-amber-50 border-amber-200/80 text-amber-600",
  slate: "bg-surface-subtle border-border-subtle text-ink",
} as const;

type QuickActionTone = keyof typeof QUICK_ACTION_TONES;

interface QuickActionItem {
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: QuickActionTone;
  onClick: () => void;
}

const QuickActionsRow: React.FC<{ actions: QuickActionItem[] }> = ({ actions }) => {
  if (actions.length === 0) return null;
  const lgColsClass =
    actions.length <= 4
      ? "lg:grid-cols-4"
      : actions.length === 5
      ? "lg:grid-cols-5"
      : "lg:grid-cols-6";

  return (
    <section aria-label="Quick Actions" className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold text-ink-muted tracking-tight">Quick Actions</h2>
      </div>
      <div className={`grid grid-cols-2 sm:grid-cols-3 ${lgColsClass} gap-3`}>
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.label}
              type="button"
              onClick={action.onClick}
              className="group bg-surface border border-border-subtle rounded-xl px-3.5 py-2.5 flex items-center gap-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-indigo-300 hover:-translate-y-0.5 hover:shadow-[0_10px_22px_-6px_rgba(79,70,229,0.16)] active:translate-y-0 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              <div
                className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${QUICK_ACTION_TONES[action.tone]}`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-ink truncate whitespace-nowrap">
                  {action.label}
                </div>
                <div className="text-[11px] text-ink-muted truncate whitespace-nowrap">
                  {action.hint}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};

export const OverviewPage: React.FC<{
  onNavigate: (nav: NavKey, employeeId?: number, intent?: string) => void;
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNavigate, onNotify }) => {
  const { user, apiFetch, setActiveTenantOverride, hasPermission } = useAuth();
  const prefersReducedMotion = useReducedMotion();
  const [hoveredDeptIdx, setHoveredDeptIdx] = useState<number | null>(null);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [newOrgOpen, setNewOrgOpen] = useState(false);
  const [orgForm, setOrgForm] = useState({
    name: "",
    workspaceCode: "",
    subdomain: "",
    industry: "Enterprise Software",
    timezone: "America/Los_Angeles",
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [faceModalMode, setFaceModalMode] = useState<"CHECK_IN" | "CHECK_OUT" | null>(null);
  const [rejectLeaveTarget, setRejectLeaveTarget] = useState<{ id: number; summary: string } | null>(
    null
  );

  const orgRows = (data?.organizations || []) as any[];
  const teamAttRows = (data?.teamAttendance || []) as any[];
  const orgSelection = useTableSelection<number>(orgRows.map((o) => o.id));
  const teamAttSelection = useTableSelection<number>(teamAttRows.map((m) => m.id));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch("/api/dashboard/overview");
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load dashboard", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const handleClock = async (action: "in" | "out") => {
    setBusyId("clock");
    try {
      await apiFetch("/api/attendance/clock", {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      onNotify(action === "in" ? "Checked in successfully" : "Checked out successfully");
      load();
    } catch (err: any) {
      onNotify(err.message || "Clock action failed", "err");
    } finally {
      setBusyId(null);
    }
  };

  const handleApproval = async (
    kind: "leave" | "regularization" | "shift",
    id: number,
    decision: "approved" | "rejected",
    reviewNotes?: string
  ) => {
    const key = `${kind}-${id}`;
    setBusyId(key);
    try {
      const endpoint =
        kind === "leave"
          ? `/api/leave/requests/${id}/review`
          : kind === "regularization"
          ? `/api/attendance/regularizations/${id}/review`
          : `/api/shifts/change-requests/${id}/review`;
      await apiFetch(endpoint, {
        method: "POST",
        body: JSON.stringify({ decision, reviewNotes }),
      });
      onNotify(`Request ${decision}`);
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to process approval", "err");
      throw err;
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/organization/tenants", {
        method: "POST",
        body: JSON.stringify(orgForm),
      });
      onNotify("Organization tenant provisioned");
      setNewOrgOpen(false);
      setOrgForm({
        name: "",
        workspaceCode: "",
        subdomain: "",
        industry: "Enterprise Software",
        timezone: "UTC",
      });
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to create tenant", "err");
    }
  };

  const todayFormatted = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  if (loading || !data) {
    return (
      <div className="space-y-5">
        <div className="h-20 w-full bg-ink/90 rounded-2xl animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-[116px] bg-surface border border-border-subtle rounded-2xl animate-pulse" />
          ))}
        </div>
        <TableSkeleton rows={6} cols={4} />
      </div>
    );
  }

  // 1. SUPER ADMIN DASHBOARD
  if (data.dashboardType === "super_admin") {
    return (
      <div className="space-y-5">
        <div className="relative overflow-hidden bg-gradient-to-br from-[#181210] via-[#2B170D] to-[#1E1B18] text-white border border-orange-500/30 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_16px_36px_-12px_rgba(234,88,12,0.35)]">
          <div className="pointer-events-none absolute -right-16 -top-16 w-64 h-64 rounded-full bg-orange-500/20 blur-3xl" />
          <div className="relative">
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-orange-500/20 border border-orange-400/30 text-[11px] font-semibold text-orange-200">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Multi-Tenant Command Center
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight mt-2">
              Platform Control Overview
            </h1>
            <p className="text-xs text-slate-300 mt-1">
              {todayFormatted} · Isolation active across {data.kpis.totalOrganizations} organizations
            </p>
          </div>
          <button type="button" onClick={() => onNavigate("platform_orgs")} className={`relative ${heroPrimaryBtnClass}`}>
            <Plus className="w-3.5 h-3.5 text-primary" />
            Manage Organisations
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            index={0}
            label="Total Organizations"
            value={data.kpis.totalOrganizations}
            subtitle="Provisioned workspaces"
            trend={data.trends?.totalOrganizations}
            icon={Building2}
            tone="indigo"
          />
          <KpiCard
            index={1}
            label="Active Tenants"
            value={data.kpis.activeOrganizations}
            subtitle="Operational status"
            trend={data.trends?.activeOrganizations}
            icon={ShieldCheck}
            tone="teal"
          />
          <KpiCard
            index={2}
            label="Registered Users"
            value={data.kpis.totalRegisteredUsers}
            subtitle="Across all workspaces"
            trend={data.trends?.totalRegisteredUsers}
            icon={UserCheck}
            tone="blue"
          />
          <KpiCard
            index={3}
            label="Total Employees"
            value={data.kpis.totalPlatformEmployees}
            subtitle="Active workforce records"
            trend={data.trends?.totalPlatformEmployees}
            icon={Users}
            tone="indigo"
          />
        </div>

        <QuickActionsRow
          actions={[
            {
              label: "Manage Organisations",
              hint: "Create, edit & suspend",
              icon: Building2,
              tone: "indigo",
              onClick: () => onNavigate("platform_orgs"),
            },
            {
              label: "Manage Roles",
              hint: "RBAC & audit trail",
              icon: ShieldCheck,
              tone: "teal",
              onClick: () => onNavigate("access"),
            },
            {
              label: "Add Employee",
              hint: "Active directory",
              icon: UserPlus,
              tone: "blue",
              onClick: () => onNavigate("employees", undefined, "create-employee"),
            },
            {
              label: "View Reports",
              hint: "Workforce exports",
              icon: BarChart3,
              tone: "amber",
              onClick: () => onNavigate("settings"),
            },
            {
              label: "Announcement",
              hint: "Broadcast update",
              icon: Megaphone,
              tone: "slate",
              onClick: () => onNavigate("announcements", undefined, "publish-announcement"),
            },
          ]}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-8 ${tableCardClass}`}>
            <div className={panelHeaderClass}>
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                  Provisioned Organizations
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Select Inspect Tenant to enter a workspace context
                </p>
              </div>
              <span className="text-xs font-medium text-ink-muted tabular-nums whitespace-nowrap">
                {data.organizations.length} tenants
              </span>
            </div>
            <TableSelectionToolbar
              selectedCount={orgSelection.selectedCount}
              totalCount={orgRows.length}
              onSelectAll={orgSelection.selectAll}
              onClear={orgSelection.clearSelection}
              actions={[
                {
                  label: "Inspect Tenant",
                  icon: Building2,
                  tone: "primary",
                  onClick: () => {
                    const first = orgRows.find((o) => orgSelection.isSelected(o.id));
                    if (first) {
                      setActiveTenantOverride(first.id);
                      onNotify(`Switched active scope to ${first.name}`);
                      orgSelection.clearSelection();
                    }
                  },
                },
                {
                  label: "Export CSV",
                  icon: Download,
                  tone: "neutral",
                  onClick: () => {
                    const selected = orgRows.filter((o) => orgSelection.isSelected(o.id));
                    exportRowsToCsv(
                      "organizations-selected.csv",
                      ["Organization", "Industry", "Workspace Code", "Users", "Employees", "Status"],
                      selected.map((o) => [
                        o.name,
                        o.industry,
                        o.workspaceCode,
                        o.userCount,
                        o.employeeCount,
                        o.status,
                      ])
                    );
                    onNotify(`Exported ${selected.length} organization(s)`);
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
                        checked={orgSelection.allSelected}
                        indeterminate={orgSelection.someSelected}
                        onChange={orgSelection.toggleAll}
                        ariaLabel="Select all organizations"
                      />
                    </th>
                    <th className="py-3.5 px-4">Organization</th>
                    <th className="py-3.5 px-4">Workspace Code</th>
                    <th className="py-3.5 px-4 text-right">Users</th>
                    <th className="py-3.5 px-4 text-right">Employees</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {data.organizations.map((org: any) => {
                    const selected = orgSelection.isSelected(org.id);
                    return (
                      <tr key={org.id} className={getTableRowClass(selected)}>
                        <td className="py-3.5 px-4">
                          <TableRowCheckbox
                            checked={selected}
                            onChange={() => orgSelection.toggleRow(org.id)}
                            ariaLabel={`Select ${org.name}`}
                          />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-ink">{org.name}</div>
                          <div className="text-xs text-ink-muted mt-0.5">
                            {org.industry} {org.isDemo ? "· Demo Workspace" : ""}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="px-2 py-0.5 rounded-md bg-surface-subtle border border-border-subtle font-mono text-xs font-medium text-ink">
                            {org.workspaceCode}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink-muted">
                          {org.userCount}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-ink">
                          {org.employeeCount}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusText status={org.status} />
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTenantOverride(org.id);
                              onNotify(`Switched active scope to ${org.name}`);
                            }}
                            className="text-xs font-semibold text-primary hover:text-primary-hover whitespace-nowrap"
                          >
                            Inspect Tenant
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className={`lg:col-span-4 ${tableCardClass}`}>
            <div className={panelHeaderClass}>
              <div>
                <h2 className="text-sm font-semibold text-ink">Recent Platform Audit Events</h2>
                <p className="text-[11px] text-ink-muted mt-0.5">Latest tenant security & data activity</p>
              </div>
            </div>
            <div className="divide-y divide-stone-100 max-h-80 overflow-y-auto">
              {data.recentActivity.map((log: any) => (
                <div key={log.id} className="px-4 py-3 hover:bg-indigo-50/35 transition-colors">
                  <p className="text-xs font-medium text-ink">{log.action}</p>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    {log.actorName} · {log.resourceType}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <Drawer
          open={newOrgOpen}
          onClose={() => setNewOrgOpen(false)}
          title="Provision New Organization"
          subtitle="Creates an isolated tenant workspace with default RBAC roles"
        >
          <form onSubmit={handleCreateTenant} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Organization Name</label>
              <input
                type="text"
                required
                value={orgForm.name}
                onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
                placeholder="Northstar BioTech"
                className={inputClass}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Workspace Code</label>
                <input
                  type="text"
                  required
                  value={orgForm.workspaceCode}
                  onChange={(e) =>
                    setOrgForm({ ...orgForm, workspaceCode: e.target.value.toUpperCase() })
                  }
                  placeholder="NORTHSTAR"
                  className={`${inputClass} font-mono uppercase`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Subdomain</label>
                <input
                  type="text"
                  required
                  value={orgForm.subdomain}
                  onChange={(e) =>
                    setOrgForm({ ...orgForm, subdomain: e.target.value.toLowerCase() })
                  }
                  placeholder="northstar"
                  className={inputClass}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Industry</label>
              <input
                type="text"
                required
                value={orgForm.industry}
                onChange={(e) => setOrgForm({ ...orgForm, industry: e.target.value })}
                className={inputClass}
              />
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <button type="button" onClick={() => setNewOrgOpen(false)} className={secondaryBtnClass}>
                Cancel
              </button>
              <button type="submit" className={primaryBtnClass}>
                Create Organization
              </button>
            </div>
          </form>
        </Drawer>
      </div>
    );
  }

  // 2. EMPLOYEE SELF-SERVICE DASHBOARD
  if (data.dashboardType === "employee") {
    const checkedIn = Boolean(data.todayAttendance?.firstIn);
    const checkedOut = Boolean(data.todayAttendance?.lastOut);

    return (
      <div className="space-y-5">
        <div className="relative overflow-hidden bg-gradient-to-br from-[#181210] via-[#2B170D] to-[#1E1B18] text-white border border-orange-500/30 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_16px_36px_-12px_rgba(234,88,12,0.35)]">
          <div className="pointer-events-none absolute -right-16 -top-16 w-64 h-64 rounded-full bg-orange-500/20 blur-3xl" />
          <div className="relative">
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-orange-500/20 border border-orange-400/30 text-[11px] font-semibold text-orange-200">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Employee Self-Service
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight mt-2">
              Good day, {user?.fullName.split(" ")[0]}
            </h1>
            <p className="text-xs text-slate-300 mt-1">
              {todayFormatted} · {user?.tenantName}
            </p>
          </div>
          <div className="relative flex flex-wrap items-center gap-2.5">
            {!checkedIn ? (
              <button
                type="button"
                disabled={busyId === "clock"}
                onClick={() => handleClock("in")}
                className={heroPrimaryBtnClass}
              >
                <Clock className="w-3.5 h-3.5 text-primary" />
                Check In Now
              </button>
            ) : !checkedOut ? (
              <button
                type="button"
                disabled={busyId === "clock"}
                onClick={() => handleClock("out")}
                className="px-4 py-2 text-xs font-semibold text-white bg-primary hover:bg-primary-hover rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Clock className="w-3.5 h-3.5" />
                Check Out
              </button>
            ) : (
              <StatusText
                status="completed"
                label={`Shift Completed (${data.todayAttendance.workingHours} hrs)`}
              />
            )}
            {!checkedOut && (
              <button
                type="button"
                onClick={() => setFaceModalMode(checkedIn ? "CHECK_OUT" : "CHECK_IN")}
                className={heroSecondaryBtnClass}
              >
                <Camera className="w-3.5 h-3.5 text-emerald-600" />
                {checkedIn ? "Face Check-Out" : "Face Check-In"}
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate("workspace")}
              className={heroSecondaryBtnClass}
            >
              Open My Workspace
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <KpiCard
            index={0}
            label="Today's Punch Status"
            value={data.todayAttendance?.firstIn ? data.todayAttendance.firstIn : "Not Punched"}
            subtitle={
              data.todayAttendance?.lastOut
                ? `Out at ${data.todayAttendance.lastOut}`
                : data.todayAttendance?.firstIn
                ? "Active shift session"
                : "Ready to check in"
            }
            trend={data.trends?.todayAttendance}
            icon={Clock}
            tone="teal"
            onClick={() => onNavigate("workspace")}
          />
          <KpiCard
            index={1}
            label="Assigned Shift"
            value={data.assignedShift?.name || "Core Day Shift"}
            subtitle={
              data.assignedShift
                ? `${data.assignedShift.startTime} – ${data.assignedShift.endTime}`
                : "09:00 – 18:00"
            }
            trend={data.trends?.assignedShift}
            icon={CalendarClock}
            tone="indigo"
            onClick={() => onNavigate("workspace")}
          />
          <KpiCard
            index={2}
            label="Pending Requests"
            value={data.pendingRequests.length}
            subtitle="Leave & attendance adjustments"
            trend={data.trends?.pendingRequests}
            icon={Layers}
            tone="amber"
            onClick={() => onNavigate("workspace")}
          />
        </div>

        <QuickActionsRow
          actions={[
            {
              label: "Request Leave",
              hint: "Apply time off",
              icon: CalendarPlus,
              tone: "indigo",
              onClick: () => onNavigate("workspace", undefined, "apply-leave"),
            },
            {
              label: "Fix Attendance",
              hint: "Punch correction",
              icon: FileEdit,
              tone: "amber",
              onClick: () => onNavigate("workspace", undefined, "request-regularization"),
            },
            {
              label: "Shift Swap",
              hint: "Request change",
              icon: Repeat,
              tone: "teal",
              onClick: () => onNavigate("workspace", undefined, "request-shift-change"),
            },
            {
              label: "My Schedule",
              hint: "Assigned shifts",
              icon: CalendarClock,
              tone: "blue",
              onClick: () => onNavigate("workspace", undefined, "shifts-tab"),
            },
            {
              label: "Announcements",
              hint: "Company updates",
              icon: Megaphone,
              tone: "slate",
              onClick: () => onNavigate("announcements"),
            },
          ]}
        />

        <AttendanceOverviewChart
          mode="hours"
          title="My Attendance Overview"
          dailyData={data.attendanceTrendDaily || []}
          weeklyData={data.attendanceTrendWeekly || []}
          onViewLogs={() => onNavigate("workspace")}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-5 ${tableCardClass}`}>
            <div className={panelHeaderClass}>
              <h2 className="text-sm font-semibold text-ink">Available Leave Balances</h2>
              <button
                type="button"
                onClick={() => onNavigate("workspace")}
                className="text-xs font-semibold text-primary hover:text-primary-hover whitespace-nowrap"
              >
                Apply Leave
              </button>
            </div>
            <div className="divide-y divide-stone-100">
              {data.leaveBalances.map((b: any, i: number) => {
                const total = Math.max(Number(b.allocated) + Number(b.carriedForward || 0), 1);
                const availPct = Math.max(
                  0,
                  Math.min(100, Math.round((Number(b.available) / total) * 100))
                );
                const barColor = DEPT_COLORS[i % DEPT_COLORS.length];
                return (
                  <div key={b.id} className="px-5 py-3.5 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-ink">{b.leaveTypeName}</p>
                        <p className="text-[11px] text-ink-muted tabular-nums">
                          Used {b.used} · Pending {b.pending}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-base font-bold text-ink font-mono tabular-nums">
                          {b.available}
                        </span>
                        <span className="text-[11px] text-ink-muted ml-1">days left</span>
                      </div>
                    </div>
                    <div className="h-1.5 bg-surface-subtle rounded-full overflow-hidden">
                      <motion.div
                        initial={prefersReducedMotion ? false : { scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1], delay: 0.06 * i }}
                        className="h-full rounded-full origin-left"
                        style={{ width: `${availPct}%`, backgroundColor: barColor }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-5">
            <div className={tableCardClass}>
              <div className={panelHeaderClass}>
                <h2 className="text-sm font-semibold text-ink">Recent Announcements</h2>
                <button
                  type="button"
                  onClick={() => onNavigate("announcements")}
                  className="text-xs font-semibold text-primary hover:text-primary-hover whitespace-nowrap"
                >
                  View All
                </button>
              </div>
              <div className="divide-y divide-stone-100">
                {data.announcements.map((a: any) => (
                  <div key={a.id} className="px-5 py-3.5 hover:bg-indigo-50/35 transition-colors">
                    <p className="text-xs font-semibold text-ink">{a.title}</p>
                    <p className="text-xs text-ink-muted mt-0.5 line-clamp-2">{a.content}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className={tableCardClass}>
              <div className={panelHeaderClass}>
                <h2 className="text-sm font-semibold text-ink">Upcoming Holidays</h2>
              </div>
              <div className="divide-y divide-stone-100">
                {data.upcomingHolidays.map((h: any) => (
                  <div key={h.id} className="px-5 py-2.5 flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">{h.name}</span>
                    <span className="font-mono text-ink-muted tabular-nums">{h.holidayDate}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. MANAGER DASHBOARD
  if (data.dashboardType === "manager") {
    return (
      <div className="space-y-5">
        <div className="relative overflow-hidden bg-gradient-to-br from-[#181210] via-[#2B170D] to-[#1E1B18] text-white border border-orange-500/30 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_16px_36px_-12px_rgba(234,88,12,0.35)]">
          <div className="pointer-events-none absolute -right-16 -top-16 w-64 h-64 rounded-full bg-orange-500/20 blur-3xl" />
          <div className="relative">
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-orange-500/20 border border-orange-400/30 text-[11px] font-semibold text-orange-200">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Manager Control Center
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight mt-2">
              Team Operations · {user?.fullName}
            </h1>
            <p className="text-xs text-slate-300 mt-1">
              {todayFormatted} · Direct reporting hierarchy view
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("workspace")}
            className={`relative ${heroPrimaryBtnClass}`}
          >
            Open Team Workspace
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <KpiCard
            index={0}
            label="Team Strength"
            value={data.kpis.teamStrength}
            subtitle="Direct & nested reports"
            trend={data.trends?.teamStrength}
            icon={Users}
            tone="indigo"
            onClick={() => onNavigate("workspace")}
          />
          <KpiCard
            index={1}
            label="Present Today"
            value={data.kpis.presentToday}
            subtitle="Checked in today"
            trend={data.trends?.presentToday}
            icon={UserCheck}
            tone="teal"
            onClick={() => onNavigate("attendance")}
          />
          <KpiCard
            index={2}
            label="On Leave"
            value={data.kpis.onLeaveToday}
            subtitle="Approved time off"
            trend={data.trends?.onLeaveToday}
            icon={CalendarClock}
            tone="blue"
            onClick={() => onNavigate("leave")}
          />
          <KpiCard
            index={3}
            label="Leave Approvals"
            value={data.kpis.pendingLeaveApprovals}
            subtitle="Awaiting review"
            trend={data.trends?.pendingLeaveApprovals}
            icon={CheckCircle2}
            tone="amber"
            onClick={() => onNavigate("leave")}
          />
          <KpiCard
            index={4}
            label="Regularizations"
            value={data.kpis.pendingRegularizations}
            subtitle="Punch corrections"
            trend={data.trends?.pendingRegularizations}
            icon={Clock}
            tone="indigo"
            onClick={() => onNavigate("attendance")}
          />
        </div>

        <QuickActionsRow
          actions={[
            {
              label: "Approve Time",
              hint: "Punch corrections",
              icon: ClipboardCheck,
              tone: "indigo",
              onClick: () => onNavigate("attendance", undefined, "review-regularizations"),
            },
            {
              label: "Approve Leave",
              hint: "Team time off",
              icon: CheckCircle2,
              tone: "teal",
              onClick: () => onNavigate("leave"),
            },
            {
              label: "Request Leave",
              hint: "Personal time off",
              icon: CalendarPlus,
              tone: "blue",
              onClick: () => onNavigate("workspace", undefined, "apply-leave"),
            },
            {
              label: "Team Roster",
              hint: "Shift schedules",
              icon: CalendarClock,
              tone: "amber",
              onClick: () => onNavigate("shifts"),
            },
            {
              label: "My Team",
              hint: "Direct reports",
              icon: Users,
              tone: "slate",
              onClick: () => onNavigate("workspace", undefined, "team-tab"),
            },
          ]}
        />

        <AttendanceOverviewChart
          title="Team Attendance Overview"
          dailyData={data.attendanceTrendDaily || []}
          weeklyData={data.attendanceTrendWeekly || []}
          totalHeadcount={data.kpis.teamStrength}
          onViewLogs={() => onNavigate("attendance")}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-7 ${tableCardClass}`}>
            <div className={panelHeaderClass}>
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                  Today's Team Attendance & Shifts
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">Live shift punch status for your team</p>
              </div>
              <span className="text-xs font-medium text-ink-muted tabular-nums whitespace-nowrap">
                {data.teamAttendance.length} members
              </span>
            </div>
            <TableSelectionToolbar
              selectedCount={teamAttSelection.selectedCount}
              totalCount={teamAttRows.length}
              onSelectAll={teamAttSelection.selectAll}
              onClear={teamAttSelection.clearSelection}
              actions={[
                {
                  label: "Open Team Workspace",
                  icon: Users,
                  tone: "primary",
                  onClick: () => onNavigate("workspace"),
                },
                {
                  label: "Export CSV",
                  icon: Download,
                  tone: "neutral",
                  onClick: () => {
                    const selected = teamAttRows.filter((m) => teamAttSelection.isSelected(m.id));
                    exportRowsToCsv(
                      "team-attendance-selected.csv",
                      ["Employee", "Code", "Shift", "First In", "Last Out", "Status"],
                      selected.map((m) => [
                        m.fullName,
                        m.employeeCode,
                        m.shiftName,
                        m.firstIn || "",
                        m.lastOut || "",
                        m.status,
                      ])
                    );
                    onNotify(`Exported ${selected.length} team attendance row(s)`);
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
                        checked={teamAttSelection.allSelected}
                        indeterminate={teamAttSelection.someSelected}
                        onChange={teamAttSelection.toggleAll}
                        ariaLabel="Select all team members"
                      />
                    </th>
                    <th className="py-3.5 px-4">Team Member</th>
                    <th className="py-3.5 px-4">Shift</th>
                    <th className="py-3.5 px-4">Punch In / Out</th>
                    <th className="py-3.5 px-5">Status</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {data.teamAttendance.map((m: any) => {
                    const selected = teamAttSelection.isSelected(m.id);
                    return (
                      <tr key={m.id} className={getTableRowClass(selected)}>
                        <td className="py-3.5 px-4">
                          <TableRowCheckbox
                            checked={selected}
                            onChange={() => teamAttSelection.toggleRow(m.id)}
                            ariaLabel={`Select ${m.fullName}`}
                          />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <Avatar src={m.avatarUrl} name={m.fullName} size="sm" />
                            <div>
                              <div className="font-semibold text-ink">{m.fullName}</div>
                              <div className="text-xs font-mono text-ink-muted">
                                {m.employeeCode}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-ink-muted">{m.shiftName}</td>
                        <td className="py-3.5 px-4 font-mono text-ink-muted tabular-nums">
                          {m.firstIn ? `${m.firstIn} – ${m.lastOut || "Active"}` : "—"}
                        </td>
                        <td className="py-3.5 px-5">
                          <StatusText status={m.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className={`lg:col-span-5 ${tableCardClass}`}>
            <div className={panelHeaderClass}>
              <div>
                <h2 className="text-sm font-semibold text-ink">Pending Team Approvals</h2>
                <p className="text-[11px] text-ink-muted mt-0.5">Action required for direct reports</p>
              </div>
              <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200/80 px-2 py-0.5 rounded-md tabular-nums whitespace-nowrap">
                {data.pendingApprovals.length} open
              </span>
            </div>
            {data.pendingApprovals.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-ink-muted">
                No pending requests from your team.
              </div>
            ) : (
              <div className="divide-y divide-stone-100">
                {data.pendingApprovals.map((item: any) => (
                  <div
                    key={`${item.kind}-${item.id}`}
                    className="px-4 py-3.5 flex items-start justify-between gap-3 hover:bg-indigo-50/35 transition-colors"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Avatar src={item.avatarUrl} name={item.employeeName} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink">{item.employeeName}</p>
                        <p className="text-xs text-ink-muted mt-0.5">{item.summary}</p>
                        <p className="text-[11px] text-ink-muted mt-0.5 line-clamp-1">{item.reason}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === `${item.kind}-${item.id}`}
                        onClick={() => handleApproval(item.kind, item.id, "approved")}
                        className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-emerald-700 hover:bg-emerald-100 transition-colors"
                        title="Approve"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `${item.kind}-${item.id}`}
                        onClick={() => {
                          if (item.kind === "leave") {
                            setRejectLeaveTarget({
                              id: item.id,
                              summary: `${item.employeeName} · ${item.summary}`,
                            });
                          } else {
                            handleApproval(item.kind, item.id, "rejected");
                          }
                        }}
                        className="p-1.5 rounded-lg bg-rose-50 border border-rose-200/80 text-rose-700 hover:bg-rose-100 transition-colors"
                        title={item.kind === "leave" ? "Reject with reason" : "Reject"}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <RejectLeaveDrawer
          open={rejectLeaveTarget !== null}
          summary={rejectLeaveTarget?.summary}
          onClose={() => setRejectLeaveTarget(null)}
          onConfirm={async (reason) => {
            if (!rejectLeaveTarget) return;
            await handleApproval("leave", rejectLeaveTarget.id, "rejected", reason);
          }}
        />
      </div>
    );
  }

  // 4. ORGANIZATION ADMIN / HR DASHBOARD
  const attendanceRate =
    data.kpis.totalEmployees > 0
      ? Math.round((data.kpis.presentToday / data.kpis.totalEmployees) * 100)
      : 0;

  const summaryItems = [
    {
      label: "On-Time Check-Ins",
      val: Number(data.todaySummary.onTime || 0),
      color: "#059669",
      cls: "text-emerald-700 bg-emerald-50 border border-emerald-200/70",
    },
    {
      label: "Late Arrivals",
      val: Number(data.todaySummary.late || 0),
      color: "#D97706",
      cls: "text-amber-700 bg-amber-50 border border-amber-200/70",
    },
    {
      label: "Missing Punches",
      val: Number(data.todaySummary.missingPunch || 0),
      color: "#E11D48",
      cls: "text-rose-700 bg-rose-50 border border-rose-200/70",
    },
    {
      label: "Approved Leave",
      val: Number(data.todaySummary.onLeave || 0),
      color: "var(--color-primary)",
      cls: "text-primary bg-indigo-50 border border-indigo-200/70",
    },
  ];
  const summaryTotal = Math.max(
    summaryItems.reduce((acc, r) => acc + r.val, 0),
    1
  );

  return (
    <div className="space-y-5">
      {/* Top Greeting & Command Strip — Company Orange Executive Command */}
      <div className="relative overflow-hidden bg-gradient-to-br from-[#181210] via-[#2B170D] to-[#1E1B18] text-white border border-orange-500/30 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_16px_36px_-12px_rgba(234,88,12,0.35)]">
        <div className="pointer-events-none absolute -right-16 -top-16 w-64 h-64 rounded-full bg-orange-500/20 blur-3xl" />
        <div className="relative">
          <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-orange-500/20 border border-orange-400/30 text-[11px] font-semibold text-orange-200">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Workforce Command Center
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight mt-2">
            Good day, {user?.fullName.split(" ")[0]}
          </h1>
          <p className="text-xs text-slate-300 mt-1">
            {todayFormatted} · {user?.tenantName} Workforce Operations
          </p>
        </div>
        <div className="relative flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate("employees")}
            className={heroSecondaryBtnClass}
          >
            <UserPlus className="w-3.5 h-3.5 text-orange-300" />
            Directory
          </button>
          <button
            type="button"
            onClick={() => onNavigate("leave")}
            className={heroPrimaryBtnClass}
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-primary" />
            Review Requests
          </button>
        </div>
      </div>

      {/* 5 Minimal Elevated KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <KpiCard
          index={0}
          label="Total Employees"
          value={data.kpis.totalEmployees}
          subtitle="Active headcount"
          trend={data.trends?.totalEmployees}
          icon={Users}
          tone="indigo"
          onClick={() => onNavigate("employees")}
        />
        <KpiCard
          index={1}
          label="Present Today"
          value={data.kpis.presentToday}
          subtitle={`${attendanceRate}% attendance rate`}
          trend={data.trends?.presentToday}
          icon={UserCheck}
          tone="teal"
          onClick={() => onNavigate("attendance")}
        />
        <KpiCard
          index={2}
          label="Absent Today"
          value={data.kpis.absentToday}
          subtitle="Unscheduled absence"
          trend={data.trends?.absentToday}
          icon={UserMinus}
          tone="rose"
          onClick={() => onNavigate("attendance")}
        />
        <KpiCard
          index={3}
          label="On Leave"
          value={data.kpis.onLeaveToday}
          subtitle="Approved time off"
          trend={data.trends?.onLeaveToday}
          icon={CalendarClock}
          tone="blue"
          onClick={() => onNavigate("leave")}
        />
        <KpiCard
          index={4}
          label="Pending Approvals"
          value={data.kpis.pendingApprovals}
          subtitle="Leave, punches & shifts"
          trend={data.trends?.pendingApprovals}
          icon={Clock}
          tone="amber"
          onClick={() => onNavigate("leave")}
        />
      </div>

      <QuickActionsRow
        actions={[
          ...(hasPermission("employees", "create")
            ? [
                {
                  label: "Add Employee",
                  hint: "Onboard staff",
                  icon: UserPlus,
                  tone: "indigo" as QuickActionTone,
                  onClick: () => onNavigate("employees", undefined, "create-employee"),
                },
              ]
            : []),
          {
            label: "Request Leave",
            hint: "Submit time off",
            icon: CalendarPlus,
            tone: "teal" as QuickActionTone,
            onClick: () => onNavigate("leave", undefined, "apply-leave"),
          },
          {
            label: "Approve Time",
            hint: "Punch corrections",
            icon: ClipboardCheck,
            tone: "blue" as QuickActionTone,
            onClick: () => onNavigate("attendance", undefined, "review-regularizations"),
          },
          ...(hasPermission("shifts", "create")
            ? [
                {
                  label: "Assign Shifts",
                  hint: "Update roster",
                  icon: CalendarClock,
                  tone: "indigo" as QuickActionTone,
                  onClick: () => onNavigate("shifts", undefined, "bulk-assign"),
                },
              ]
            : []),
          ...(hasPermission("announcements", "create")
            ? [
                {
                  label: "Announcement",
                  hint: "Broadcast update",
                  icon: Megaphone,
                  tone: "amber" as QuickActionTone,
                  onClick: () => onNavigate("announcements", undefined, "publish-announcement"),
                },
              ]
            : []),
          {
            label: "View Reports",
            hint: "CSV & analytics",
            icon: BarChart3,
            tone: "slate" as QuickActionTone,
            onClick: () => onNavigate("settings"),
          },
        ]}
      />

      {/* Main Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <AttendanceOverviewChart
          title="Attendance Overview"
          dailyData={data.attendanceTrendDaily || data.attendanceTrend || []}
          weeklyData={data.attendanceTrendWeekly || []}
          totalHeadcount={data.kpis.totalEmployees}
          onViewLogs={() => onNavigate("attendance")}
          className="lg:col-span-7"
        />

        {/* Pending Approval Queue */}
        <div className={`lg:col-span-5 ${tableCardClass} flex flex-col`}>
          <div className={panelHeaderClass}>
            <div>
              <h2 className="text-sm font-semibold text-ink">Pending Approvals</h2>
              <p className="text-[11px] text-ink-muted">Immediate action queue</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("leave")}
              className="text-xs font-semibold text-primary hover:text-primary-hover whitespace-nowrap"
            >
              View Queue
            </button>
          </div>
          <div className="divide-y divide-stone-100 flex-1 overflow-y-auto max-h-[292px]">
            {data.pendingApprovals.length === 0 ? (
              <div className="px-5 py-12 text-center text-xs text-ink-muted">
                All leave and attendance approvals are up to date.
              </div>
            ) : (
              data.pendingApprovals.map((item: any) => (
                <div
                  key={`${item.kind}-${item.id}`}
                  className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-indigo-50/35 transition-colors"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Avatar src={item.avatarUrl} name={item.employeeName} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-xs font-semibold text-ink truncate">
                          {item.employeeName}
                        </p>
                        <span className="text-[10px] font-medium text-primary bg-indigo-50 border border-indigo-200/80 px-1.5 py-0.5 rounded capitalize shrink-0">
                          {item.kind}
                        </span>
                      </div>
                      <p className="text-xs text-ink-muted mt-0.5">{item.summary}</p>
                      <p className="text-[11px] text-ink-muted mt-0.5 line-clamp-1">{item.reason}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === `${item.kind}-${item.id}`}
                      onClick={() => handleApproval(item.kind, item.id, "approved")}
                      className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-emerald-700 hover:bg-emerald-100 transition-colors"
                      title="Approve"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `${item.kind}-${item.id}`}
                      onClick={() => {
                        if (item.kind === "leave") {
                          setRejectLeaveTarget({
                            id: item.id,
                            summary: `${item.employeeName} · ${item.summary}`,
                          });
                        } else {
                          handleApproval(item.kind, item.id, "rejected");
                        }
                      }}
                      className="p-1.5 rounded-lg bg-rose-50 border border-rose-200/80 text-rose-700 hover:bg-rose-100 transition-colors"
                      title={item.kind === "leave" ? "Reject with reason" : "Reject"}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Department Distribution + Today's Breakdown + Holidays & Announcements */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
        {/* Department Headcount */}
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1], delay: 0.1 }}
          className={`md:col-span-5 ${tableCardClass} p-5`}
        >
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-semibold text-ink">Department Distribution</h2>
              <p className="text-[11px] text-ink-muted">Headcount share across departments</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("organization")}
              className="text-xs font-semibold text-primary hover:text-primary-hover whitespace-nowrap"
            >
              Structure
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <div className="sm:col-span-5 h-44 relative">
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-lg font-bold text-ink font-mono tabular-nums leading-none">
                  {hoveredDeptIdx !== null && data.departmentDistribution[hoveredDeptIdx]
                    ? data.departmentDistribution[hoveredDeptIdx].count
                    : data.kpis.totalEmployees}
                </span>
                <span className="text-[10px] font-medium text-slate-400 mt-1 truncate max-w-[74px] text-center">
                  {hoveredDeptIdx !== null && data.departmentDistribution[hoveredDeptIdx]
                    ? data.departmentDistribution[hoveredDeptIdx].name
                    : "Total staff"}
                </span>
              </div>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.departmentDistribution}
                    dataKey="count"
                    nameKey="name"
                    innerRadius={42}
                    outerRadius={64}
                    paddingAngle={2.5}
                    cornerRadius={4}
                    stroke="var(--color-surface)"
                    strokeWidth={2}
                    isAnimationActive={!prefersReducedMotion}
                    animationDuration={800}
                    animationEasing="ease-out"
                    onMouseLeave={() => setHoveredDeptIdx(null)}
                  >
                    {data.departmentDistribution.map((_: any, idx: number) => {
                      const dimmed = hoveredDeptIdx !== null && hoveredDeptIdx !== idx;
                      return (
                        <Cell
                          key={idx}
                          fill={DEPT_COLORS[idx % DEPT_COLORS.length]}
                          fillOpacity={dimmed ? 0.35 : 1}
                          onMouseEnter={() => setHoveredDeptIdx(idx)}
                          style={{ transition: "fill-opacity 160ms ease" }}
                        />
                      );
                    })}
                  </Pie>
                  <Tooltip content={<DepartmentTooltip total={data.kpis.totalEmployees} />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="sm:col-span-7 space-y-2.5">
              {data.departmentDistribution.map((dept: any, idx: number) => {
                const pct =
                  data.kpis.totalEmployees > 0
                    ? Math.round((dept.count / data.kpis.totalEmployees) * 100)
                    : 0;
                const color = DEPT_COLORS[idx % DEPT_COLORS.length];
                const isDimmed = hoveredDeptIdx !== null && hoveredDeptIdx !== idx;
                return (
                  <div
                    key={dept.name}
                    onMouseEnter={() => setHoveredDeptIdx(idx)}
                    onMouseLeave={() => setHoveredDeptIdx(null)}
                    className={`transition-opacity duration-150 ${
                      isDimmed ? "opacity-45" : "opacity-100"
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-ink font-medium inline-flex items-center gap-1.5 truncate">
                        <span
                          className="w-2 h-2 rounded-[3px] shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="truncate">{dept.name}</span>
                      </span>
                      <span className="font-mono text-[11px] text-ink-muted tabular-nums shrink-0">
                        {dept.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 bg-surface-subtle rounded-full overflow-hidden">
                      <motion.div
                        initial={prefersReducedMotion ? false : { scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{
                          duration: 0.55,
                          ease: [0.16, 1, 0.3, 1],
                          delay: 0.14 + idx * 0.05,
                        }}
                        className="h-full rounded-full origin-left"
                        style={{ width: `${pct}%`, backgroundColor: color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </motion.div>

        {/* Today's Attendance Summary */}
        <div className={`md:col-span-3 ${tableCardClass}`}>
          <div className={panelHeaderClass}>
            <h2 className="text-sm font-semibold text-ink">Today's Summary</h2>
            <button
              type="button"
              onClick={() => onNavigate("attendance")}
              className="text-xs font-semibold text-primary hover:text-primary-hover whitespace-nowrap"
            >
              Logs
            </button>
          </div>
          <div className="px-5 pt-3.5 pb-1">
            <div className="h-2 w-full rounded-full bg-surface-subtle overflow-hidden flex gap-0.5">
              {summaryItems.map((seg) => {
                const widthPct = Math.round((seg.val / summaryTotal) * 100);
                if (widthPct <= 0) return null;
                return (
                  <div
                    key={seg.label}
                    title={`${seg.label}: ${seg.val}`}
                    style={{ width: `${widthPct}%`, backgroundColor: seg.color }}
                    className="h-full first:rounded-l-full last:rounded-r-full transition-all duration-300"
                  />
                );
              })}
            </div>
          </div>
          <div className="px-5 py-2 divide-y divide-stone-100 text-xs">
            {summaryItems.map((row) => (
              <div key={row.label} className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-ink-muted inline-flex items-center gap-2 truncate">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: row.color }}
                  />
                  <span className="truncate">{row.label}</span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md font-mono font-semibold tabular-nums ${row.cls}`}
                >
                  {row.val}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Upcoming Holidays & Recent Announcements */}
        <div className={`md:col-span-4 ${tableCardClass} p-5 space-y-4`}>
          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-ink">Upcoming Holidays</h2>
              <button
                type="button"
                onClick={() => onNavigate("organization")}
                className="text-[11px] font-semibold text-primary hover:text-primary-hover whitespace-nowrap"
              >
                Calendar
              </button>
            </div>
            <div className="space-y-1.5 text-xs">
              {data.upcomingHolidays.slice(0, 3).map((h: any) => (
                <div key={h.id} className="flex items-center justify-between py-1">
                  <span className="text-ink font-medium truncate">{h.name}</span>
                  <span className="font-mono text-[11px] text-ink-muted tabular-nums shrink-0">
                    {h.holidayDate}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-border-subtle">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-ink">Recent Announcements</h2>
              <button
                type="button"
                onClick={() => onNavigate("announcements")}
                className="text-[11px] font-semibold text-primary hover:text-primary-hover whitespace-nowrap"
              >
                View All
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              {data.announcements.slice(0, 2).map((a: any) => (
                <div key={a.id}>
                  <p className="font-medium text-ink truncate">{a.title}</p>
                  <p className="text-[11px] text-ink-muted truncate mt-0.5">{a.content}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <RejectLeaveDrawer
        open={rejectLeaveTarget !== null}
        summary={rejectLeaveTarget?.summary}
        onClose={() => setRejectLeaveTarget(null)}
        onConfirm={async (reason) => {
          if (!rejectLeaveTarget) return;
          await handleApproval("leave", rejectLeaveTarget.id, "rejected", reason);
        }}
      />

      <FaceCaptureModal
        open={Boolean(faceModalMode)}
        mode={faceModalMode || "CHECK_IN"}
        onClose={() => setFaceModalMode(null)}
        onSuccess={async (result) => {
          onNotify(result.message);
          await load();
        }}
        onError={(msg) => onNotify(msg, "err")}
      />
    </div>
  );
};
