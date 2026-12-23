import React, { useCallback, useEffect, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import {
  BarChart3,
  Building2,
  CalendarClock,
  CalendarPlus,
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
  KpiCard,
  StatusText,
  TableSkeleton,
  heroBannerClass,
  heroPrimaryBtnClass,
  heroSecondaryBtnClass,
  inputClass,
  panelHeaderClass,
  primaryBtnClass,
  secondaryBtnClass,
  tableBodyClass,
  tableCardClass,
  tableClass,
  tableHeadRowClass,
} from "../components/ui/Primitives.tsx";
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
import type { NavKey } from "../components/layout/AppShell.tsx";

const DEPT_COLORS = ["#EA580C", "#2563EB", "#059669", "#D97706", "#64748B", "#0891B2"];

interface TooltipPayloadItem {
  name?: string;
  value?: number;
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
  const swatch = item.payload?.fill || item.color || "#EA580C";

  return (
    <div className="bg-surface border border-border-subtle rounded-lg px-3 py-2 shadow-md min-w-[150px]">
      <div className="flex items-center gap-2 pb-1 mb-1 border-b border-gray-100">
        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: swatch }} />
        <span className="text-xs font-semibold text-ink truncate">{item.name}</span>
      </div>
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <span className="text-ink-muted">People</span>
        <span className="font-mono font-semibold text-ink tabular-nums">
          {val} ({pct}%)
        </span>
      </div>
    </div>
  );
};

interface QuickActionItem {
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
}

const QuickActionsRow: React.FC<{ actions: QuickActionItem[] }> = ({ actions }) => {
  if (actions.length === 0) return null;
  const colsClass =
    actions.length <= 4
      ? "lg:grid-cols-4"
      : actions.length === 5
      ? "lg:grid-cols-5"
      : "lg:grid-cols-6";

  return (
    <section aria-label="Quick actions" className="space-y-2.5">
      <h2 className="text-sm font-semibold text-ink">Quick Actions</h2>
      <div className={`grid grid-cols-2 sm:grid-cols-3 ${colsClass} gap-3`}>
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.label}
              type="button"
              onClick={action.onClick}
              className="group bg-surface border border-border-subtle rounded-xl p-3.5 flex items-center gap-3 text-left hover:border-gray-300 hover:bg-gray-50/70 transition-colors min-h-[56px]"
            >
              <div className="w-9 h-9 rounded-lg bg-surface-subtle text-ink flex items-center justify-center shrink-0 group-hover:bg-orange-50 group-hover:text-primary transition-colors">
                <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink truncate">{action.label}</div>
                <div className="text-xs text-ink-muted truncate">{action.hint}</div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};

const ApprovalItemRow: React.FC<{
  item: any;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
}> = ({ item, busy, onApprove, onReject }) => (
  <div className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-gray-50/70 transition-colors">
    <div className="flex items-start gap-3 min-w-0">
      <Avatar src={item.avatarUrl} name={item.employeeName} size="sm" />
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-sm font-semibold text-ink truncate">{item.employeeName}</p>
          {item.kind && (
            <span className="text-xs text-ink-muted capitalize">
              · {item.kind === "regularization" ? "Attendance correction" : item.kind}
            </span>
          )}
        </div>
        <p className="text-xs text-ink-muted mt-0.5">{item.summary}</p>
        {item.reason && (
          <p className="text-xs text-gray-500 mt-0.5 line-clamp-1">{item.reason}</p>
        )}
      </div>
    </div>
    <div className="flex items-center gap-2 shrink-0 sm:pl-2">
      <button
        type="button"
        disabled={busy}
        onClick={onApprove}
        className="flex-1 sm:flex-initial px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 text-xs font-semibold inline-flex items-center justify-center gap-1 min-h-[36px] disabled:opacity-50"
      >
        <Check className="w-3.5 h-3.5" aria-hidden="true" />
        Approve
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={onReject}
        className="flex-1 sm:flex-initial px-3 py-1.5 rounded-lg bg-surface border border-border-subtle text-rose-700 hover:bg-rose-50 hover:border-rose-200 text-xs font-semibold inline-flex items-center justify-center gap-1 min-h-[36px] disabled:opacity-50"
      >
        <X className="w-3.5 h-3.5" aria-hidden="true" />
        Reject
      </button>
    </div>
  </div>
);

export const OverviewPage: React.FC<{
  onNavigate: (nav: NavKey, employeeId?: number, intent?: string) => void;
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNavigate, onNotify }) => {
  const { user, apiFetch, setActiveTenantOverride, hasPermission } = useAuth();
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
      onNotify(err.message || "Could not load your home page", "err");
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
      onNotify(action === "in" ? "You checked in successfully." : "You checked out successfully.");
      load();
    } catch (err: any) {
      onNotify(err.message || "Could not update your attendance", "err");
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
      onNotify(decision === "approved" ? "Request approved." : "Request rejected.");
      load();
    } catch (err: any) {
      onNotify(err.message || "Could not save your decision", "err");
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
      onNotify("Company created successfully.");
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
      onNotify(err.message || "Could not create company", "err");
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
        <div className="h-24 w-full bg-surface border border-border-subtle rounded-xl" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-[108px] bg-surface border border-border-subtle rounded-xl"
            />
          ))}
        </div>
        <TableSkeleton rows={5} cols={4} />
      </div>
    );
  }

  // 1. SUPER ADMIN HOME
  if (data.dashboardType === "super_admin") {
    return (
      <div className="space-y-6">
        <div className={heroBannerClass}>
          <div>
            <p className="text-xs font-medium text-ink-muted">{todayFormatted}</p>
            <h1 className="text-2xl font-bold text-ink tracking-tight mt-1">Companies</h1>
            <p className="text-sm text-ink-muted mt-1">
              Manage all {data.kpis.totalOrganizations} companies from one place.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("platform_orgs")}
            className={heroPrimaryBtnClass}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Manage Companies
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label="Total Companies"
            value={data.kpis.totalOrganizations}
            subtitle="All accounts"
            trend={data.trends?.totalOrganizations}
            icon={Building2}
            tone="orange"
          />
          <KpiCard
            label="Active Companies"
            value={data.kpis.activeOrganizations}
            subtitle="Currently running"
            trend={data.trends?.activeOrganizations}
            icon={ShieldCheck}
            tone="emerald"
          />
          <KpiCard
            label="User Accounts"
            value={data.kpis.totalRegisteredUsers}
            subtitle="Across all companies"
            trend={data.trends?.totalRegisteredUsers}
            icon={UserCheck}
            tone="blue"
          />
          <KpiCard
            label="Total Employees"
            value={data.kpis.totalPlatformEmployees}
            subtitle="Active staff records"
            trend={data.trends?.totalPlatformEmployees}
            icon={Users}
            tone="slate"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-8 ${tableCardClass}`}>
            <div className={panelHeaderClass}>
              <div>
                <h2 className="text-base font-semibold text-ink">All Companies</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Click "Open" to view or manage any company.
                </p>
              </div>
              <span className="text-xs font-medium text-ink-muted tabular-nums">
                {data.organizations.length} total
              </span>
            </div>
            <TableSelectionToolbar
              selectedCount={orgSelection.selectedCount}
              totalCount={orgRows.length}
              onSelectAll={orgSelection.selectAll}
              onClear={orgSelection.clearSelection}
              actions={[
                {
                  label: "Open Company",
                  icon: Building2,
                  tone: "primary",
                  onClick: () => {
                    const first = orgRows.find((o) => orgSelection.isSelected(o.id));
                    if (first) {
                      setActiveTenantOverride(first.id);
                      onNotify(`Now viewing ${first.name}.`);
                      orgSelection.clearSelection();
                    }
                  },
                },
                {
                  label: "Download CSV",
                  icon: Download,
                  tone: "neutral",
                  onClick: () => {
                    const selected = orgRows.filter((o) => orgSelection.isSelected(o.id));
                    exportRowsToCsv(
                      "companies.csv",
                      ["Company", "Industry", "Code", "Users", "Employees", "Status"],
                      selected.map((o) => [
                        o.name,
                        o.industry,
                        o.workspaceCode,
                        o.userCount,
                        o.employeeCount,
                        o.status,
                      ])
                    );
                    onNotify(`Downloaded ${selected.length} company record(s).`);
                  },
                },
              ]}
            />
            {data.organizations.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-semibold text-ink">No companies yet</p>
                <p className="text-sm text-ink-muted mt-1">
                  Add your first company to get started.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate("platform_orgs")}
                  className={`mt-4 ${primaryBtnClass}`}
                >
                  Add Company
                </button>
              </div>
            ) : (
              <>
                <div className="hidden sm:block overflow-x-auto">
                  <table className={tableClass}>
                    <thead>
                      <tr className={tableHeadRowClass}>
                        <th className="py-3 px-4 w-10">
                          <TableSelectAllCheckbox
                            checked={orgSelection.allSelected}
                            indeterminate={orgSelection.someSelected}
                            onChange={orgSelection.toggleAll}
                            ariaLabel="Select all companies"
                          />
                        </th>
                        <th className="py-3 px-4">Company</th>
                        <th className="py-3 px-4 text-right">Users</th>
                        <th className="py-3 px-4 text-right">Employees</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-5 text-right">Action</th>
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
                                {org.industry} · {org.workspaceCode}
                              </div>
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
                                  onNotify(`Now viewing ${org.name}.`);
                                }}
                                className="text-sm font-medium text-primary hover:text-primary-hover whitespace-nowrap"
                              >
                                Open
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="sm:hidden divide-y divide-gray-100">
                  {data.organizations.map((org: any) => (
                    <div key={org.id} className="p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink truncate">{org.name}</p>
                        <p className="text-xs text-ink-muted mt-0.5">
                          {org.employeeCount} employees · {org.userCount} users
                        </p>
                        <div className="mt-1">
                          <StatusText status={org.status} />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTenantOverride(org.id);
                          onNotify(`Now viewing ${org.name}.`);
                        }}
                        className={secondaryBtnClass}
                      >
                        Open
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className={`lg:col-span-4 ${tableCardClass}`}>
            <div className={panelHeaderClass}>
              <div>
                <h2 className="text-base font-semibold text-ink">Recent Activity</h2>
                <p className="text-xs text-ink-muted mt-0.5">Latest updates across companies</p>
              </div>
            </div>
            <div className="divide-y divide-gray-100 max-h-96 overflow-y-auto">
              {data.recentActivity.length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-ink-muted">
                  No recent activity yet.
                </div>
              ) : (
                data.recentActivity.map((log: any) => (
                  <div key={log.id} className="px-5 py-3.5">
                    <p className="text-sm font-medium text-ink">
                      {log.action.replace(/[._]/g, " ")}
                    </p>
                    <p className="text-xs text-ink-muted mt-0.5">
                      {log.actorName} · {log.resourceType.replace(/_/g, " ")}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <Drawer
          open={newOrgOpen}
          onClose={() => setNewOrgOpen(false)}
          title="Add New Company"
          subtitle="Create a separate workspace for a new company."
        >
          <form onSubmit={handleCreateTenant} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-ink mb-1.5">Company Name *</label>
              <input
                type="text"
                required
                value={orgForm.name}
                onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
                placeholder="e.g. Northstar Tech"
                className={inputClass}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-ink mb-1.5">Short Code *</label>
                <input
                  type="text"
                  required
                  value={orgForm.workspaceCode}
                  onChange={(e) =>
                    setOrgForm({ ...orgForm, workspaceCode: e.target.value.toUpperCase() })
                  }
                  placeholder="NORTHSTAR"
                  className={`${inputClass} uppercase`}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-1.5">Web Address *</label>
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
              <label className="block text-sm font-medium text-ink mb-1.5">Industry *</label>
              <input
                type="text"
                required
                value={orgForm.industry}
                onChange={(e) => setOrgForm({ ...orgForm, industry: e.target.value })}
                placeholder="e.g. Software, Retail"
                className={inputClass}
              />
            </div>
            <div className="pt-3 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setNewOrgOpen(false)}
                className={secondaryBtnClass}
              >
                Cancel
              </button>
              <button type="submit" className={primaryBtnClass}>
                Create Company
              </button>
            </div>
          </form>
        </Drawer>
      </div>
    );
  }

  // 2. EMPLOYEE HOME (MY HR)
  if (data.dashboardType === "employee") {
    const checkedIn = Boolean(data.todayAttendance?.firstIn);
    const checkedOut = Boolean(data.todayAttendance?.lastOut);

    return (
      <div className="space-y-6">
        <div className={heroBannerClass}>
          <div>
            <p className="text-xs font-medium text-ink-muted">{todayFormatted}</p>
            <h1 className="text-2xl font-bold text-ink tracking-tight mt-1">
              Welcome, {user?.fullName.split(" ")[0]}
            </h1>
            <p className="text-sm text-ink-muted mt-1">
              {!checkedIn
                ? "Ready to start your day? Check in when you begin work."
                : !checkedOut
                ? `You checked in at ${data.todayAttendance.firstIn}.`
                : `You're done for today (${data.todayAttendance.workingHours} hrs logged).`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            {!checkedIn ? (
              <button
                type="button"
                disabled={busyId === "clock"}
                onClick={() => handleClock("in")}
                className={`${heroPrimaryBtnClass} flex-1 sm:flex-initial`}
              >
                <Clock className="w-4 h-4" aria-hidden="true" />
                {busyId === "clock" ? "Checking in..." : "Check In"}
              </button>
            ) : !checkedOut ? (
              <button
                type="button"
                disabled={busyId === "clock"}
                onClick={() => handleClock("out")}
                className={`${heroPrimaryBtnClass} flex-1 sm:flex-initial`}
              >
                <Clock className="w-4 h-4" aria-hidden="true" />
                {busyId === "clock" ? "Checking out..." : "Check Out"}
              </button>
            ) : (
              <StatusText
                status="completed"
                label={`Shift done (${data.todayAttendance.workingHours} hrs)`}
              />
            )}
            <button
              type="button"
              onClick={() => onNavigate("workspace")}
              className={`${heroSecondaryBtnClass} flex-1 sm:flex-initial`}
            >
              Open My HR
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard
            label="Today's Attendance"
            value={data.todayAttendance?.firstIn || "Not checked in"}
            subtitle={
              data.todayAttendance?.lastOut
                ? `Checked out at ${data.todayAttendance.lastOut}`
                : data.todayAttendance?.firstIn
                ? "Currently working"
                : "Tap Check In above to start"
            }
            icon={Clock}
            tone="emerald"
            onClick={() => onNavigate("workspace")}
          />
          <KpiCard
            label="My Shift"
            value={data.assignedShift?.name || "Day Shift"}
            subtitle={
              data.assignedShift
                ? `${data.assignedShift.startTime} – ${data.assignedShift.endTime}`
                : "09:00 – 18:00"
            }
            icon={CalendarClock}
            tone="blue"
            onClick={() => onNavigate("workspace", undefined, "shifts-tab")}
          />
          <KpiCard
            label="My Requests"
            value={data.pendingRequests.length}
            subtitle="Waiting for approval"
            icon={Layers}
            tone="amber"
            onClick={() => onNavigate("workspace")}
          />
        </div>

        <QuickActionsRow
          actions={[
            {
              label: "Apply Leave",
              hint: "Request time off",
              icon: CalendarPlus,
              onClick: () => onNavigate("workspace", undefined, "apply-leave"),
            },
            {
              label: "Correct Attendance",
              hint: "Fix a missed punch",
              icon: FileEdit,
              onClick: () => onNavigate("workspace", undefined, "request-regularization"),
            },
            {
              label: "Change Shift",
              hint: "Swap your timings",
              icon: Repeat,
              onClick: () => onNavigate("workspace", undefined, "request-shift-change"),
            },
            {
              label: "My Shift Schedule",
              hint: "See upcoming shifts",
              icon: CalendarClock,
              onClick: () => onNavigate("workspace", undefined, "shifts-tab"),
            },
            {
              label: "Announcements",
              hint: "Company news",
              icon: Megaphone,
              onClick: () => onNavigate("announcements"),
            },
          ]}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-5 ${tableCardClass}`}>
            <div className={panelHeaderClass}>
              <h2 className="text-base font-semibold text-ink">Leave Balance</h2>
              <button
                type="button"
                onClick={() => onNavigate("workspace", undefined, "apply-leave")}
                className="text-sm font-medium text-primary hover:text-primary-hover whitespace-nowrap"
              >
                Apply Leave
              </button>
            </div>
            <div className="divide-y divide-gray-100">
              {data.leaveBalances.length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-ink-muted">
                  Your leave balances will show up here once assigned by HR.
                </div>
              ) : (
                data.leaveBalances.map((b: any, i: number) => {
                  const total = Math.max(Number(b.allocated) + Number(b.carriedForward || 0), 1);
                  const availPct = Math.max(
                    0,
                    Math.min(100, Math.round((Number(b.available) / total) * 100))
                  );
                  const barColor = DEPT_COLORS[i % DEPT_COLORS.length];
                  return (
                    <div key={b.id} className="px-5 py-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium text-ink">{b.leaveTypeName}</p>
                          <p className="text-xs text-ink-muted tabular-nums">
                            {b.used} used · {b.pending} pending
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="text-lg font-semibold text-ink font-mono tabular-nums">
                            {b.available}
                          </span>
                          <span className="text-xs text-ink-muted ml-1">left</span>
                        </div>
                      </div>
                      <div className="h-1.5 bg-surface-subtle rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${availPct}%`, backgroundColor: barColor }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-5">
            <div className={tableCardClass}>
              <div className={panelHeaderClass}>
                <h2 className="text-base font-semibold text-ink">Announcements</h2>
                <button
                  type="button"
                  onClick={() => onNavigate("announcements")}
                  className="text-sm font-medium text-primary hover:text-primary-hover whitespace-nowrap"
                >
                  View All
                </button>
              </div>
              <div className="divide-y divide-gray-100">
                {data.announcements.length === 0 ? (
                  <div className="px-5 py-8 text-center text-sm text-ink-muted">
                    No announcements right now.
                  </div>
                ) : (
                  data.announcements.map((a: any) => (
                    <div key={a.id} className="px-5 py-3.5">
                      <p className="text-sm font-medium text-ink">{a.title}</p>
                      <p className="text-xs text-ink-muted mt-0.5 line-clamp-2">{a.content}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className={tableCardClass}>
              <div className={panelHeaderClass}>
                <h2 className="text-base font-semibold text-ink">Upcoming Holidays</h2>
              </div>
              <div className="divide-y divide-gray-100">
                {data.upcomingHolidays.length === 0 ? (
                  <div className="px-5 py-8 text-center text-sm text-ink-muted">
                    No upcoming holidays listed yet.
                  </div>
                ) : (
                  data.upcomingHolidays.map((h: any) => (
                    <div key={h.id} className="px-5 py-3 flex items-center justify-between text-sm">
                      <span className="font-medium text-ink">{h.name}</span>
                      <span className="font-mono text-xs text-ink-muted tabular-nums">
                        {h.holidayDate}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        <AttendanceOverviewChart
          mode="hours"
          title="My Recent Hours"
          dailyData={data.attendanceTrendDaily || []}
          weeklyData={data.attendanceTrendWeekly || []}
          onViewLogs={() => onNavigate("workspace")}
        />
      </div>
    );
  }

  // 3. MANAGER HOME (MY TEAM)
  if (data.dashboardType === "manager") {
    return (
      <div className="space-y-6">
        <div className={heroBannerClass}>
          <div>
            <p className="text-xs font-medium text-ink-muted">{todayFormatted}</p>
            <h1 className="text-2xl font-bold text-ink tracking-tight mt-1">
              Welcome, {user?.fullName.split(" ")[0]}
            </h1>
            <p className="text-sm text-ink-muted mt-1">
              {data.pendingApprovals.length > 0
                ? `You have ${data.pendingApprovals.length} request${
                    data.pendingApprovals.length === 1 ? "" : "s"
                  } waiting for your approval.`
                : "Your team is all caught up today."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate("manager")}
              className={heroPrimaryBtnClass}
            >
              Open My Team
            </button>
            <button
              type="button"
              onClick={() => onNavigate("workspace")}
              className={heroSecondaryBtnClass}
            >
              My HR
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label="My Team Size"
            value={data.kpis.teamStrength}
            subtitle="People reporting to you"
            icon={Users}
            tone="orange"
            onClick={() => onNavigate("manager")}
          />
          <KpiCard
            label="Present Today"
            value={data.kpis.presentToday}
            subtitle="Checked in today"
            icon={UserCheck}
            tone="emerald"
            onClick={() => onNavigate("attendance")}
          />
          <KpiCard
            label="On Leave Today"
            value={data.kpis.onLeaveToday}
            subtitle="Approved time off"
            icon={CalendarClock}
            tone="blue"
            onClick={() => onNavigate("leave")}
          />
          <KpiCard
            label="Waiting for Approval"
            value={
              Number(data.kpis.pendingLeaveApprovals || 0) +
              Number(data.kpis.pendingRegularizations || 0)
            }
            subtitle="Leave & time corrections"
            icon={Clock}
            tone="amber"
            onClick={() => onNavigate("leave")}
          />
        </div>

        <QuickActionsRow
          actions={[
            {
              label: "Approve Leave",
              hint: "Review team time off",
              icon: CheckCircle2,
              onClick: () => onNavigate("leave"),
            },
            {
              label: "Approve Corrections",
              hint: "Attendance fixes",
              icon: ClipboardCheck,
              onClick: () => onNavigate("attendance", undefined, "review-regularizations"),
            },
            {
              label: "Team Shifts",
              hint: "View schedules",
              icon: CalendarClock,
              onClick: () => onNavigate("shifts"),
            },
            {
              label: "Apply My Leave",
              hint: "Personal time off",
              icon: CalendarPlus,
              onClick: () => onNavigate("workspace", undefined, "apply-leave"),
            },
            {
              label: "My Team",
              hint: "See all members",
              icon: Users,
              onClick: () => onNavigate("manager"),
            },
          ]}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-6 ${tableCardClass}`}>
            <div className={panelHeaderClass}>
              <div>
                <h2 className="text-base font-semibold text-ink">Waiting for Your Approval</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Review and reply to your team's requests.
                </p>
              </div>
              <span className="text-xs font-semibold text-amber-700 tabular-nums">
                {data.pendingApprovals.length} waiting
              </span>
            </div>
            {data.pendingApprovals.length === 0 ? (
              <div className="px-5 py-12 text-center text-sm text-ink-muted">
                No requests waiting right now. You're all caught up!
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {data.pendingApprovals.map((item: any) => (
                  <ApprovalItemRow
                    key={`${item.kind}-${item.id}`}
                    item={item}
                    busy={busyId === `${item.kind}-${item.id}`}
                    onApprove={() => handleApproval(item.kind, item.id, "approved")}
                    onReject={() => {
                      if (item.kind === "leave") {
                        setRejectLeaveTarget({
                          id: item.id,
                          summary: `${item.employeeName} · ${item.summary}`,
                        });
                      } else {
                        handleApproval(item.kind, item.id, "rejected");
                      }
                    }}
                  />
                ))}
              </div>
            )}
          </div>

          <div className={`lg:col-span-6 ${tableCardClass}`}>
            <div className={panelHeaderClass}>
              <div>
                <h2 className="text-base font-semibold text-ink">Today's Team Attendance</h2>
                <p className="text-xs text-ink-muted mt-0.5">Who is checked in right now</p>
              </div>
              <span className="text-xs font-medium text-ink-muted tabular-nums">
                {data.teamAttendance.length} people
              </span>
            </div>
            <TableSelectionToolbar
              selectedCount={teamAttSelection.selectedCount}
              totalCount={teamAttRows.length}
              onSelectAll={teamAttSelection.selectAll}
              onClear={teamAttSelection.clearSelection}
              actions={[
                {
                  label: "Download CSV",
                  icon: Download,
                  tone: "neutral",
                  onClick: () => {
                    const selected = teamAttRows.filter((m) => teamAttSelection.isSelected(m.id));
                    exportRowsToCsv(
                      "team-attendance.csv",
                      ["Employee", "Code", "Shift", "Check In", "Check Out", "Status"],
                      selected.map((m) => [
                        m.fullName,
                        m.employeeCode,
                        m.shiftName,
                        m.firstIn || "",
                        m.lastOut || "",
                        m.status,
                      ])
                    );
                    onNotify(`Downloaded ${selected.length} attendance record(s).`);
                  },
                },
              ]}
            />
            {data.teamAttendance.length === 0 ? (
              <div className="px-5 py-12 text-center text-sm text-ink-muted">
                No team members found yet.
              </div>
            ) : (
              <>
                <div className="hidden sm:block overflow-x-auto">
                  <table className={tableClass}>
                    <thead>
                      <tr className={tableHeadRowClass}>
                        <th className="py-3 px-4 w-10">
                          <TableSelectAllCheckbox
                            checked={teamAttSelection.allSelected}
                            indeterminate={teamAttSelection.someSelected}
                            onChange={teamAttSelection.toggleAll}
                            ariaLabel="Select all team members"
                          />
                        </th>
                        <th className="py-3 px-4">Name</th>
                        <th className="py-3 px-4">Time</th>
                        <th className="py-3 px-5">Status</th>
                      </tr>
                    </thead>
                    <tbody className={tableBodyClass}>
                      {data.teamAttendance.map((m: any) => {
                        const selected = teamAttSelection.isSelected(m.id);
                        return (
                          <tr key={m.id} className={getTableRowClass(selected)}>
                            <td className="py-3 px-4">
                              <TableRowCheckbox
                                checked={selected}
                                onChange={() => teamAttSelection.toggleRow(m.id)}
                                ariaLabel={`Select ${m.fullName}`}
                              />
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <Avatar src={m.avatarUrl} name={m.fullName} size="sm" />
                                <div className="min-w-0">
                                  <div className="font-medium text-ink truncate">{m.fullName}</div>
                                  <div className="text-xs text-ink-muted truncate">
                                    {m.shiftName}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono text-xs text-ink-muted tabular-nums">
                              {m.firstIn ? `${m.firstIn} – ${m.lastOut || "Working"}` : "—"}
                            </td>
                            <td className="py-3 px-5">
                              <StatusText status={m.status} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="sm:hidden divide-y divide-gray-100">
                  {data.teamAttendance.map((m: any) => (
                    <div key={m.id} className="p-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar src={m.avatarUrl} name={m.fullName} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ink truncate">{m.fullName}</p>
                          <p className="text-xs text-ink-muted">
                            {m.firstIn ? `${m.firstIn} – ${m.lastOut || "Working"}` : "Not checked in"}
                          </p>
                        </div>
                      </div>
                      <StatusText status={m.status} />
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        <AttendanceOverviewChart
          title="Team Attendance This Week"
          dailyData={data.attendanceTrendDaily || []}
          weeklyData={data.attendanceTrendWeekly || []}
          totalHeadcount={data.kpis.teamStrength}
          onViewLogs={() => onNavigate("attendance")}
        />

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

  // 4. HR & ADMIN HOME
  const attendanceRate =
    data.kpis.totalEmployees > 0
      ? Math.round((data.kpis.presentToday / data.kpis.totalEmployees) * 100)
      : 0;

  const summaryItems = [
    { label: "On time", val: Number(data.todaySummary.onTime || 0), color: "#059669" },
    { label: "Late", val: Number(data.todaySummary.late || 0), color: "#D97706" },
    { label: "Missing check-in", val: Number(data.todaySummary.missingPunch || 0), color: "#DC2626" },
    { label: "On leave", val: Number(data.todaySummary.onLeave || 0), color: "#2563EB" },
  ];

  return (
    <div className="space-y-6">
      <div className={heroBannerClass}>
        <div>
          <p className="text-xs font-medium text-ink-muted">{todayFormatted}</p>
          <h1 className="text-2xl font-bold text-ink tracking-tight mt-1">
            Welcome, {user?.fullName.split(" ")[0]}
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            {data.kpis.pendingApprovals > 0
              ? `${data.kpis.pendingApprovals} request${
                  data.kpis.pendingApprovals === 1 ? "" : "s"
                } waiting for your review at ${user?.tenantName}.`
              : `Here's what's happening at ${user?.tenantName} today.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          {hasPermission("employees", "create") && (
            <button
              type="button"
              onClick={() => onNavigate("employees", undefined, "create-employee")}
              className={`${heroPrimaryBtnClass} flex-1 sm:flex-initial`}
            >
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              Add Employee
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate("leave")}
            className={`${heroSecondaryBtnClass} flex-1 sm:flex-initial`}
          >
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            Review Requests
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <KpiCard
          label="Employees"
          value={data.kpis.totalEmployees}
          subtitle="Active staff"
          icon={Users}
          tone="orange"
          onClick={() => onNavigate("employees")}
        />
        <KpiCard
          label="Present Today"
          value={data.kpis.presentToday}
          subtitle={`${attendanceRate}% checked in`}
          icon={UserCheck}
          tone="emerald"
          onClick={() => onNavigate("attendance")}
        />
        <KpiCard
          label="Absent Today"
          value={data.kpis.absentToday}
          subtitle="Not checked in"
          icon={UserMinus}
          tone="rose"
          onClick={() => onNavigate("attendance")}
        />
        <KpiCard
          label="On Leave"
          value={data.kpis.onLeaveToday}
          subtitle="Approved time off"
          icon={CalendarClock}
          tone="blue"
          onClick={() => onNavigate("leave")}
        />
        <KpiCard
          label="Waiting Approval"
          value={data.kpis.pendingApprovals}
          subtitle="Leave & corrections"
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
                  hint: "Add a team member",
                  icon: UserPlus,
                  onClick: () => onNavigate("employees", undefined, "create-employee"),
                },
              ]
            : []),
          {
            label: "Apply Leave",
            hint: "Submit time off",
            icon: CalendarPlus,
            onClick: () => onNavigate("leave", undefined, "apply-leave"),
          },
          {
            label: "Correct Attendance",
            hint: "Review missed punches",
            icon: ClipboardCheck,
            onClick: () => onNavigate("attendance", undefined, "review-regularizations"),
          },
          ...(hasPermission("shifts", "create")
            ? [
                {
                  label: "Assign Shifts",
                  hint: "Set work timings",
                  icon: CalendarClock,
                  onClick: () => onNavigate("shifts", undefined, "bulk-assign"),
                },
              ]
            : []),
          ...(hasPermission("announcements", "create")
            ? [
                {
                  label: "Post Announcement",
                  hint: "Share company news",
                  icon: Megaphone,
                  onClick: () => onNavigate("announcements", undefined, "publish-announcement"),
                },
              ]
            : []),
          {
            label: "Reports",
            hint: "Download summaries",
            icon: BarChart3,
            onClick: () => onNavigate("settings"),
          },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className={`lg:col-span-6 ${tableCardClass} flex flex-col`}>
          <div className={panelHeaderClass}>
            <div>
              <h2 className="text-base font-semibold text-ink">Waiting for Your Approval</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Leave, attendance corrections, and shift changes
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("leave")}
              className="text-sm font-medium text-primary hover:text-primary-hover whitespace-nowrap"
            >
              View All
            </button>
          </div>
          <div className="divide-y divide-gray-100 flex-1 overflow-y-auto max-h-[340px]">
            {data.pendingApprovals.length === 0 ? (
              <div className="px-5 py-12 text-center text-sm text-ink-muted">
                All caught up! There are no requests waiting for review right now.
              </div>
            ) : (
              data.pendingApprovals.map((item: any) => (
                <ApprovalItemRow
                  key={`${item.kind}-${item.id}`}
                  item={item}
                  busy={busyId === `${item.kind}-${item.id}`}
                  onApprove={() => handleApproval(item.kind, item.id, "approved")}
                  onReject={() => {
                    if (item.kind === "leave") {
                      setRejectLeaveTarget({
                        id: item.id,
                        summary: `${item.employeeName} · ${item.summary}`,
                      });
                    } else {
                      handleApproval(item.kind, item.id, "rejected");
                    }
                  }}
                />
              ))
            )}
          </div>
        </div>

        <AttendanceOverviewChart
          title="Attendance Trend"
          dailyData={data.attendanceTrendDaily || data.attendanceTrend || []}
          weeklyData={data.attendanceTrendWeekly || []}
          totalHeadcount={data.kpis.totalEmployees}
          onViewLogs={() => onNavigate("attendance")}
          className="lg:col-span-6"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
        {/* Departments */}
        <div className={`md:col-span-5 ${tableCardClass} p-5`}>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-ink">People by Department</h2>
              <p className="text-xs text-ink-muted mt-0.5">How your team is organized</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("organization")}
              className="text-sm font-medium text-primary hover:text-primary-hover whitespace-nowrap"
            >
              Setup
            </button>
          </div>
          {data.departmentDistribution.length === 0 ? (
            <div className="py-10 text-center text-sm text-ink-muted">
              Departments will appear here once you add employees.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
              <div className="sm:col-span-5 h-40 relative">
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-lg font-semibold text-ink font-mono tabular-nums leading-none">
                    {hoveredDeptIdx !== null && data.departmentDistribution[hoveredDeptIdx]
                      ? data.departmentDistribution[hoveredDeptIdx].count
                      : data.kpis.totalEmployees}
                  </span>
                  <span className="text-[11px] text-ink-muted mt-1 truncate max-w-[78px] text-center">
                    {hoveredDeptIdx !== null && data.departmentDistribution[hoveredDeptIdx]
                      ? data.departmentDistribution[hoveredDeptIdx].name
                      : "Total"}
                  </span>
                </div>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.departmentDistribution}
                      dataKey="count"
                      nameKey="name"
                      innerRadius={42}
                      outerRadius={62}
                      paddingAngle={2}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                      onMouseLeave={() => setHoveredDeptIdx(null)}
                    >
                      {data.departmentDistribution.map((_: any, idx: number) => (
                        <Cell
                          key={idx}
                          fill={DEPT_COLORS[idx % DEPT_COLORS.length]}
                          fillOpacity={hoveredDeptIdx !== null && hoveredDeptIdx !== idx ? 0.35 : 1}
                          onMouseEnter={() => setHoveredDeptIdx(idx)}
                        />
                      ))}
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
                  return (
                    <div
                      key={dept.name}
                      onMouseEnter={() => setHoveredDeptIdx(idx)}
                      onMouseLeave={() => setHoveredDeptIdx(null)}
                      className="flex items-center justify-between gap-2 text-sm"
                    >
                      <span className="text-ink inline-flex items-center gap-2 truncate">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="truncate">{dept.name}</span>
                      </span>
                      <span className="font-mono text-xs text-ink-muted tabular-nums shrink-0">
                        {dept.count} ({pct}%)
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Today's Breakdown */}
        <div className={`md:col-span-3 ${tableCardClass}`}>
          <div className={panelHeaderClass}>
            <h2 className="text-base font-semibold text-ink">Today at a Glance</h2>
            <button
              type="button"
              onClick={() => onNavigate("attendance")}
              className="text-sm font-medium text-primary hover:text-primary-hover whitespace-nowrap"
            >
              Details
            </button>
          </div>
          <div className="px-5 py-2 divide-y divide-gray-100">
            {summaryItems.map((row) => (
              <div key={row.label} className="py-3 flex items-center justify-between gap-2 text-sm">
                <span className="text-ink-muted">{row.label}</span>
                <span className="font-mono font-semibold text-ink tabular-nums">{row.val}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Holidays & Announcements */}
        <div className={`md:col-span-4 ${tableCardClass} p-5 space-y-5`}>
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-base font-semibold text-ink">Upcoming Holidays</h2>
              <button
                type="button"
                onClick={() => onNavigate("organization")}
                className="text-xs font-medium text-primary hover:text-primary-hover whitespace-nowrap"
              >
                Calendar
              </button>
            </div>
            <div className="space-y-2 text-sm">
              {data.upcomingHolidays.length === 0 ? (
                <p className="text-xs text-ink-muted">No upcoming holidays added yet.</p>
              ) : (
                data.upcomingHolidays.slice(0, 3).map((h: any) => (
                  <div key={h.id} className="flex items-center justify-between gap-2">
                    <span className="text-ink truncate">{h.name}</span>
                    <span className="font-mono text-xs text-ink-muted tabular-nums shrink-0">
                      {h.holidayDate}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-border-subtle">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-base font-semibold text-ink">Announcements</h2>
              <button
                type="button"
                onClick={() => onNavigate("announcements")}
                className="text-xs font-medium text-primary hover:text-primary-hover whitespace-nowrap"
              >
                View All
              </button>
            </div>
            <div className="space-y-2.5 text-sm">
              {data.announcements.length === 0 ? (
                <p className="text-xs text-ink-muted">No announcements posted yet.</p>
              ) : (
                data.announcements.slice(0, 2).map((a: any) => (
                  <div key={a.id}>
                    <p className="font-medium text-ink truncate">{a.title}</p>
                    <p className="text-xs text-ink-muted truncate mt-0.5">{a.content}</p>
                  </div>
                ))
              )}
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
    </div>
  );
};
