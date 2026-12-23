import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  CalendarDays,
  Check,
  Clock,
  Download,
  FileText,
  FolderKanban,
  GitPullRequest,
  Layers,
  LifeBuoy,
  Megaphone,
  Plus,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import { ApplyLeaveDrawer } from "../components/leave/ApplyLeaveDrawer.tsx";
import { RejectLeaveDrawer } from "../components/leave/RejectLeaveDrawer.tsx";
import {
  EmployeeHierarchyCard,
  HierarchyExplorer,
  type HierarchyPayload,
} from "../components/organization/HierarchyExplorer.tsx";
import { EssProjectsView } from "../components/ess/EssProjectsView.tsx";
import { EssOnboardingView, EssProfileView } from "../components/ess/EssLifecycleView.tsx";
import { EssDocumentsView } from "../components/ess/EssDocumentsView.tsx";
import { EssAssetsExpensesView } from "../components/ess/EssAssetsExpensesView.tsx";
import { EssGrowthView } from "../components/ess/EssGrowthView.tsx";
import { EssHelpdeskView } from "../components/ess/EssHelpdeskView.tsx";
import { EssExitView } from "../components/ess/EssExitView.tsx";
import { EssAttendanceExtras } from "../components/ess/EssAttendanceExtras.tsx";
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

const BALANCE_COLORS = ["var(--color-primary)", "#2563EB", "#0D9488", "#D97706"];

export const WorkspacePage: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  initialIntent?: string | null;
  onConsumeIntent?: () => void;
}> = ({ onNotify, initialIntent, onConsumeIntent }) => {
  const { apiFetch, user } = useAuth();
  const [data, setData] = useState<any>(null);
  const [essSummary, setEssSummary] = useState<any>(null);
  const [hierarchyData, setHierarchyData] = useState<HierarchyPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [essIntent, setEssIntent] = useState<string | null>(null);
  const [tab, setTab] = useState<
    | "personal"
    | "profile"
    | "onboarding"
    | "projects"
    | "attendance"
    | "leave"
    | "shifts"
    | "documents"
    | "assets"
    | "growth"
    | "helpdesk"
    | "exit"
    | "hierarchy"
    | "team"
  >("personal");

  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [rejectLeaveTarget, setRejectLeaveTarget] = useState<{ id: number; summary: string } | null>(
    null
  );
  const [leaveForm, setLeaveForm] = useState({
    employeeId: "",
    leaveTypeId: "",
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    isHalfDay: false,
    halfDayPeriod: "first_half",
    reason: "",
  });

  const [regOpen, setRegOpen] = useState(false);
  const [regForm, setRegForm] = useState({
    attendanceDate: new Date().toISOString().slice(0, 10),
    requestedIn: "09:00",
    requestedOut: "18:00",
    reason: "",
  });

  const [shiftReqOpen, setShiftReqOpen] = useState(false);
  const [shiftReqForm, setShiftReqForm] = useState({
    requestedShiftId: "",
    effectiveDate: new Date().toISOString().slice(0, 10),
    reason: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, hierRes, sumRes] = await Promise.all([
        apiFetch<any>("/api/dashboard/workspace"),
        apiFetch<HierarchyPayload>("/api/organization/hierarchy").catch(() => null),
        apiFetch<any>("/api/ess/summary").catch(() => null),
      ]);
      setData(res);
      setHierarchyData(hierRes);
      setEssSummary(sumRes);
      setLeaveForm((f) => {
        const types: any[] = res.leaveTypes || [];
        const emps: any[] = res.employees || [];
        const validType = types.some((lt) => String(lt.id) === String(f.leaveTypeId));
        const validEmp = emps.some((e) => String(e.id) === String(f.employeeId));
        const defaultEmpId = user?.employeeId
          ? String(user.employeeId)
          : emps[0]?.id
          ? String(emps[0].id)
          : "";
        return {
          ...f,
          leaveTypeId: validType ? f.leaveTypeId : types[0]?.id ? String(types[0].id) : "",
          employeeId: validEmp ? f.employeeId : defaultEmpId,
        };
      });
      if (res.shifts?.length && !shiftReqForm.requestedShiftId) {
        setShiftReqForm((f) => ({ ...f, requestedShiftId: String(res.shifts[0].id) }));
      }
    } catch (err: any) {
      onNotify(err.message || "Failed to load workspace", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify, shiftReqForm.requestedShiftId, user?.employeeId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!initialIntent) return;
    if (initialIntent === "apply-leave") {
      setLeaveOpen(true);
    } else if (initialIntent === "request-regularization") {
      setTab("attendance");
      setRegOpen(true);
    } else if (initialIntent === "request-shift-change") {
      setTab("shifts");
      setShiftReqOpen(true);
    } else if (initialIntent === "shifts-tab") {
      setTab("shifts");
    } else if (initialIntent === "team-tab") {
      setTab("team");
    }
    onConsumeIntent?.();
  }, [initialIntent, onConsumeIntent]);

  const handleClock = async (action: "in" | "out") => {
    try {
      await apiFetch("/api/attendance/clock", {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      onNotify(action === "in" ? "Checked in" : "Checked out");
      load();
    } catch (err: any) {
      onNotify(err.message || "Punch failed", "err");
    }
  };

  const submitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeaveError(null);
    try {
      await apiFetch("/api/leave/requests", {
        method: "POST",
        body: JSON.stringify({
          employeeId: leaveForm.employeeId ? Number(leaveForm.employeeId) : undefined,
          leaveTypeId: Number(leaveForm.leaveTypeId),
          startDate: leaveForm.startDate,
          endDate: leaveForm.isHalfDay ? leaveForm.startDate : leaveForm.endDate,
          isHalfDay: leaveForm.isHalfDay,
          halfDayPeriod: leaveForm.isHalfDay ? leaveForm.halfDayPeriod : null,
          reason: leaveForm.reason.trim(),
        }),
      });
      onNotify("Leave request submitted");
      setLeaveOpen(false);
      setLeaveForm((f) => ({ ...f, reason: "" }));
      load();
    } catch (err: any) {
      const msg = err.message || "Leave request failed";
      setLeaveError(msg);
      onNotify(msg, "err");
    }
  };

  const cancelLeave = async (id: number) => {
    try {
      await apiFetch(`/api/leave/requests/${id}/cancel`, { method: "POST" });
      onNotify("Leave request cancelled");
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to cancel leave", "err");
    }
  };

  const submitRegularization = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/attendance/regularizations", {
        method: "POST",
        body: JSON.stringify(regForm),
      });
      onNotify("Attendance correction submitted");
      setRegOpen(false);
      setRegForm((f) => ({ ...f, reason: "" }));
      load();
    } catch (err: any) {
      onNotify(err.message || "Regularization failed", "err");
    }
  };

  const submitShiftChange = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/shifts/change-requests", {
        method: "POST",
        body: JSON.stringify({
          requestedShiftId: Number(shiftReqForm.requestedShiftId),
          effectiveDate: shiftReqForm.effectiveDate,
          reason: shiftReqForm.reason,
        }),
      });
      onNotify("Shift change request submitted");
      setShiftReqOpen(false);
      setShiftReqForm((f) => ({ ...f, reason: "" }));
      load();
    } catch (err: any) {
      onNotify(err.message || "Shift change failed", "err");
    }
  };

  const handleTeamReview = async (
    kind: "leave" | "regularization" | "shift",
    id: number,
    decision: "approved" | "rejected",
    reviewNotes?: string
  ) => {
    try {
      const url =
        kind === "leave"
          ? `/api/leave/requests/${id}/review`
          : kind === "regularization"
            ? `/api/attendance/regularizations/${id}/review`
            : `/api/shifts/change-requests/${id}/review`;
      await apiFetch(url, { method: "POST", body: JSON.stringify({ decision, reviewNotes }) });
      onNotify(`Team request ${decision}`);
      load();
    } catch (err: any) {
      onNotify(err.message || "Review failed", "err");
      throw err;
    }
  };

  const attRows = data?.attendance || [];
  const leaveRows = data?.leaveRequests || [];
  const rosterRows = data?.roster || [];

  const attSelection = useTableSelection<number>(attRows.map((a: any) => a.id));
  const leaveSelection = useTableSelection<number>(leaveRows.map((l: any) => l.id));
  const rosterSelection = useTableSelection<number>(rosterRows.map((r: any) => r.id));

  const selectedPendingLeaves = leaveRows.filter(
    (l: any) => leaveSelection.selectedSet.has(l.id) && l.status === "pending"
  );

  const handleBulkCancelLeaves = async () => {
    if (selectedPendingLeaves.length === 0) return;
    try {
      await Promise.all(
        selectedPendingLeaves.map((l: any) =>
          apiFetch(`/api/leave/requests/${l.id}/cancel`, { method: "POST" })
        )
      );
      onNotify(`${selectedPendingLeaves.length} pending leave request(s) cancelled`);
      leaveSelection.clearSelection();
      load();
    } catch (err: any) {
      onNotify(err.message || "Bulk cancellation failed", "err");
    }
  };

  if (loading || !data) return <TableSkeleton rows={6} cols={5} />;

  const profile = data.profile;
  const checkedIn = Boolean(data.todayRecord?.firstIn);
  const checkedOut = Boolean(data.todayRecord?.lastOut);
  const totalAvailableDays = (data.leaveBalances || []).reduce(
    (sum: number, b: any) => sum + Number(b.available || 0),
    0
  );
  const teamPendingCount = data.team?.isManager
    ? (data.team.pendingLeaves?.length || 0) +
    (data.team.pendingRegularizations?.length || 0) +
    (data.team.pendingShiftChanges?.length || 0)
    : 0;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  const workspaceGroupMap: Record<string, "home" | "time" | "profile" | "requests" | "growth"> = {
    personal: "home",
    attendance: "time",
    leave: "time",
    shifts: "time",
    profile: "profile",
    documents: "profile",
    onboarding: "profile",
    exit: "profile",
    assets: "requests",
    helpdesk: "requests",
    projects: "growth",
    growth: "growth",
    hierarchy: "growth",
    team: "growth",
  };

  const activeGroup = workspaceGroupMap[tab] || "home";

  const groupDefaults: Record<string, typeof tab> = {
    home: "personal",
    time: "attendance",
    profile: "profile",
    requests: "assets",
    growth: "projects",
  };

  const subTabs: Array<{ key: typeof tab; label: string; count?: number }> =
    activeGroup === "time"
      ? [
          { key: "attendance", label: "Attendance", count: data.attendance.length || undefined },
          { key: "leave", label: "Leave Requests", count: data.leaveRequests.length || undefined },
          { key: "shifts", label: "My Shifts", count: data.roster.length || undefined },
        ]
      : activeGroup === "profile"
      ? [
          { key: "profile", label: "My Profile" },
          { key: "documents", label: "Documents" },
          { key: "onboarding", label: "Getting Started" },
          { key: "exit", label: "Resignation & Exit" },
        ]
      : activeGroup === "requests"
      ? [
          { key: "assets", label: "Expenses & Assets" },
          { key: "helpdesk", label: "HR Requests", count: essSummary?.openTicketsCount || undefined },
        ]
      : activeGroup === "growth"
      ? [
          { key: "projects", label: "My Projects", count: essSummary?.activeProjects?.length || undefined },
          { key: "growth", label: "Growth & Learning" },
          { key: "hierarchy", label: "Reporting Structure" },
          ...(data.team?.isManager
            ? [{ key: "team" as const, label: "My Direct Team", count: data.team.members.length }]
            : []),
        ]
      : [];

  return (
    <div className="space-y-5">
      {/* Clean Personal Header */}
      <div className="bg-surface border border-border-subtle rounded-xl px-5 py-5 sm:px-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <Avatar src={profile?.avatarUrl} name={profile?.fullName || "My HR"} size="lg" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">{greeting}</p>
            <h1 className="text-2xl font-bold text-ink tracking-tight truncate">
              {profile ? profile.fullName : "My HR"}
            </h1>
            <p className="text-sm text-ink-muted mt-0.5 truncate">
              {profile
                ? `${profile.designationTitle || "Team Member"} · ${profile.departmentName || "Company"}`
                : "Everything about your work, leave, and requests in one place."}
            </p>
          </div>
        </div>

        {profile && (
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            {!checkedIn ? (
              <button
                type="button"
                onClick={() => handleClock("in")}
                className={`${primaryBtnClass} flex-1 sm:flex-initial`}
              >
                <Clock className="w-4 h-4" aria-hidden="true" /> Check In
              </button>
            ) : !checkedOut ? (
              <button
                type="button"
                onClick={() => handleClock("out")}
                className={`${primaryBtnClass} flex-1 sm:flex-initial`}
              >
                <Clock className="w-4 h-4" aria-hidden="true" /> Check Out
              </button>
            ) : (
              <StatusText
                status="completed"
                label={`Shift done (${data.todayRecord?.workingHours || 0}h)`}
              />
            )}
            <button
              type="button"
              onClick={() => setLeaveOpen(true)}
              className={`${secondaryBtnClass} flex-1 sm:flex-initial`}
            >
              <Plus className="w-4 h-4" aria-hidden="true" /> Apply Leave
            </button>
          </div>
        )}
      </div>

      {/* Simple Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Today's Attendance"
          value={
            data.todayRecord?.firstIn
              ? `${data.todayRecord.firstIn} → ${data.todayRecord.lastOut || "Working"}`
              : "Not checked in"
          }
          subtitle={`${data.todayRecord?.workingHours || 0}h worked today`}
          icon={Clock}
          tone="emerald"
        />
        <KpiCard
          label="Leave Balance"
          value={`${totalAvailableDays.toFixed(1)} days`}
          subtitle="Available to use"
          icon={CalendarDays}
          tone="orange"
          onClick={() => setTab("leave")}
        />
        <KpiCard
          label="My Projects"
          value={essSummary?.activeProjects?.length ?? 0}
          subtitle={`${essSummary?.totalActiveAllocation ?? 0}% of your time`}
          icon={FolderKanban}
          tone="blue"
          onClick={() => setTab("projects")}
        />
        <KpiCard
          label={data.team?.isManager ? "Team Approvals" : "Open Requests"}
          value={
            data.team?.isManager
              ? teamPendingCount
              : (essSummary?.pendingTasksCount ?? 0) + (essSummary?.pendingRequestsCount ?? 0)
          }
          subtitle={
            data.team?.isManager
              ? `${data.team.members.length} team members`
              : `${essSummary?.openTicketsCount ?? 0} open HR request(s)`
          }
          icon={data.team?.isManager ? Users : Layers}
          tone="amber"
        />
      </div>

      {/* Friendly Quick Actions */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { label: "Apply Leave", icon: CalendarDays, onClick: () => setLeaveOpen(true) },
          {
            label: "Correct Attendance",
            icon: Clock,
            onClick: () => {
              setTab("attendance");
              setRegOpen(true);
            },
          },
          {
            label: "Request a Document",
            icon: FileText,
            onClick: () => {
              setEssIntent("request-doc");
              setTab("documents");
            },
          },
          {
            label: "Ask HR for Help",
            icon: LifeBuoy,
            onClick: () => {
              setEssIntent("raise-ticket");
              setTab("helpdesk");
            },
          },
          {
            label: "Expense Claims",
            icon: GitPullRequest,
            onClick: () => setTab("assets"),
          },
          { label: "Update Profile", icon: UserCog, onClick: () => setTab("profile") },
        ].map((qa) => {
          const Icon = qa.icon;
          return (
            <button
              key={qa.label}
              type="button"
              onClick={qa.onClick}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-surface border border-border-subtle text-ink hover:bg-surface-subtle hover:border-gray-300 transition-colors whitespace-nowrap min-h-[38px]"
            >
              <Icon className="w-4 h-4 text-ink-muted" aria-hidden="true" />
              {qa.label}
            </button>
          );
        })}
      </div>

      {/* 5 Clear Primary Sections (replacing 14 cramped tabs) */}
      <SectionTabs
        tabs={[
          { key: "home", label: "Summary" },
          { key: "time", label: "Time & Leave" },
          { key: "profile", label: "Profile & Docs" },
          {
            key: "requests",
            label: "Claims & Help",
            count: essSummary?.openTicketsCount || undefined,
          },
          { key: "growth", label: "Projects & Team" },
        ]}
        activeKey={activeGroup}
        onChange={(groupKey) => setTab(groupDefaults[groupKey])}
      />

      {/* Focused Sub-tabs */}
      {subTabs.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {subTabs.map((sub) => {
            const active = tab === sub.key;
            return (
              <button
                key={sub.key}
                type="button"
                onClick={() => setTab(sub.key)}
                className={`px-3.5 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-2 border transition-colors min-h-[36px] ${
                  active
                    ? "bg-ink text-white border-ink"
                    : "bg-surface text-ink-muted border-border-subtle hover:text-ink hover:bg-surface-subtle"
                }`}
              >
                <span>{sub.label}</span>
                {typeof sub.count === "number" && (
                  <span
                    className={`text-xs tabular-nums ${
                      active ? "text-gray-300" : "text-primary font-semibold"
                    }`}
                  >
                    {sub.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {tab === "personal" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-surface border border-border-subtle rounded-2xl p-5 space-y-3 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <h2 className="text-sm font-semibold text-ink">My Leave Balances</h2>
            {data.leaveBalances.length === 0 ? (
              <p className="text-ink-muted">No employee profile linked to display balances.</p>
            ) : (
              <div className="divide-y divide-stone-100">
                {data.leaveBalances.map((b: any, i: number) => {
                  const total = Math.max(Number(b.allocated) + Number(b.carriedForward || 0), 1);
                  const availPct = Math.max(
                    0,
                    Math.min(100, Math.round((Number(b.available) / total) * 100))
                  );
                  const color = BALANCE_COLORS[i % BALANCE_COLORS.length];
                  return (
                    <div key={b.id} className="py-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-semibold text-ink">{b.leaveTypeName}</p>
                          <p className="text-[11px] text-ink-muted tabular-nums">
                            Allocated {b.allocated} · Used {b.used} · Pending {b.pending}
                          </p>
                        </div>
                        <span className="text-base font-bold text-ink tabular-nums">
                          {b.available}d
                        </span>
                      </div>
                      <div className="h-1.5 bg-surface-subtle rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${availPct}%`, backgroundColor: color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="lg:col-span-7 bg-surface border border-border-subtle rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <h2 className="text-sm font-semibold text-ink">Personal & Employment Snapshot</h2>
            {profile ? (
              <div className="grid grid-cols-2 gap-4 text-xs pt-1">
                <div>
                  <p className="text-ink-muted">Work Email</p>
                  <p className="mt-0.5 font-mono text-ink">{profile.email}</p>
                </div>
                <div>
                  <p className="text-ink-muted">Branch</p>
                  <p className="mt-0.5 font-semibold text-ink">{profile.branchName || "—"}</p>
                </div>
                <div>
                  <p className="text-ink-muted">Department</p>
                  <p className="mt-0.5 font-semibold text-ink">
                    {profile.departmentName || "—"}
                  </p>
                </div>
                <div>
                  <p className="text-ink-muted">Date of Joining</p>
                  <p className="mt-0.5 font-mono text-ink">{profile.dateOfJoining}</p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-ink-muted">
                This administrative account is not linked to a personnel file.
              </p>
            )}

            <div className="pt-4 border-t border-border-subtle">
              <h3 className="text-xs font-semibold text-ink mb-2">Upcoming Holidays</h3>
              <div className="divide-y divide-stone-100 text-xs">
                {data.holidays.slice(0, 3).map((h: any) => (
                  <div key={h.id} className="flex justify-between py-2">
                    <span className="text-ink font-medium">{h.name}</span>
                    <span className="font-mono text-ink-muted tabular-nums">{h.holidayDate}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Active Projects Snapshot */}
          <div className="lg:col-span-6 bg-surface border border-border-subtle rounded-2xl p-5 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
                <FolderKanban className="w-4 h-4 text-orange-600" /> Active Projects
              </h2>
              <button
                type="button"
                onClick={() => setTab("projects")}
                className="text-xs font-semibold text-primary hover:underline"
              >
                View All →
              </button>
            </div>
            {(essSummary?.activeProjects || []).length === 0 ? (
              <p className="text-xs text-ink-muted py-3">No active project assignments yet.</p>
            ) : (
              <div className="space-y-2">
                {(essSummary?.activeProjects || []).map((p: any) => (
                  <div
                    key={p.id}
                    className="p-3 rounded-xl border border-border-subtle flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-ink">{p.projectName}</p>
                      <p className="text-[11px] text-ink-muted">
                        {p.projectCode} · {p.role}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                      {p.allocationPct}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Notifications & HR Announcements */}
          <div className="lg:col-span-6 bg-surface border border-border-subtle rounded-2xl p-5 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
              <Megaphone className="w-4 h-4 text-rose-500" /> Announcements & Notifications
            </h2>
            <div className="divide-y divide-stone-100 text-xs">
              {(essSummary?.recentAnnouncements || []).slice(0, 2).map((ann: any) => (
                <div key={`ann-${ann.id}`} className="py-2">
                  <p className="font-semibold text-ink">{ann.title}</p>
                  <p className="text-[11px] text-ink-muted truncate">{ann.content}</p>
                </div>
              ))}
              {(essSummary?.recentNotifications || []).slice(0, 2).map((n: any) => (
                <div key={`not-${n.id}`} className="py-2 flex items-start gap-2">
                  <Bell className="w-3.5 h-3.5 text-amber-500 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-medium text-ink truncate">{n.title}</p>
                    <p className="text-[11px] text-ink-muted truncate">{n.message}</p>
                  </div>
                </div>
              ))}
              {(essSummary?.recentAnnouncements?.length || 0) === 0 &&
                (essSummary?.recentNotifications?.length || 0) === 0 && (
                  <p className="text-ink-muted py-3">All caught up — no recent notifications.</p>
                )}
            </div>
          </div>

          {hierarchyData && profile && (() => {
            const myNode = hierarchyData.allEmployees.find((e) => e.id === profile.id);
            if (!myNode) return null;
            return (
              <div className="lg:col-span-12">
                <EmployeeHierarchyCard
                  employee={myNode}
                  allEmployees={hierarchyData.allEmployees}
                  organizationName={hierarchyData.organization.name}
                  isCurrentUser
                  compact
                  onOpenFullExplorer={() => setTab("hierarchy")}
                />
              </div>
            );
          })()}
        </div>
      )}

      {tab === "profile" && <EssProfileView onNotify={onNotify} />}

      {tab === "onboarding" && <EssOnboardingView onNotify={onNotify} />}

      {tab === "projects" && (
        <EssProjectsView
          onNotify={onNotify}
          mode="employee"
          initialChangeRequestOpen={essIntent === "project-change"}
          onConsumeIntent={() => setEssIntent(null)}
        />
      )}

      {tab === "documents" && (
        <EssDocumentsView
          onNotify={onNotify}
          initialRequestOpen={essIntent === "request-doc"}
          onConsumeIntent={() => setEssIntent(null)}
        />
      )}

      {tab === "assets" && <EssAssetsExpensesView onNotify={onNotify} />}

      {tab === "growth" && <EssGrowthView onNotify={onNotify} />}

      {tab === "helpdesk" && (
        <EssHelpdeskView
          onNotify={onNotify}
          initialRaiseOpen={essIntent === "raise-ticket"}
          onConsumeIntent={() => setEssIntent(null)}
        />
      )}

      {tab === "exit" && <EssExitView onNotify={onNotify} />}

      {tab === "hierarchy" && (
        <HierarchyExplorer
          focusEmployeeId={profile?.id ?? user?.employeeId ?? null}
          title="Organisation Hierarchy"
          subtitle="View every employee's complete path (Org → Branch → Department → Designation → Employee) and reporting line"
        />
      )}

      {tab === "attendance" && (
        <div className={tableCardClass}>
          <div className={panelHeaderClass}>
            <div className="flex items-center gap-2.5">
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                Attendance History
              </h2>
              <span className="text-[11px] font-semibold text-primary bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-md tabular-nums">
                {data.attendance.length} logs
              </span>
            </div>
            <button type="button" onClick={() => setRegOpen(true)} className={primaryBtnClass}>
              Request Attendance Correction
            </button>
          </div>
          <TableSelectionToolbar
            selectedCount={attSelection.selectedCount}
            totalCount={attRows.length}
            onSelectAll={attSelection.selectAll}
            onClear={attSelection.clearSelection}
            actions={[
              {
                label: "Export CSV",
                icon: Download,
                tone: "neutral",
                onClick: () => {
                  const rows = attRows.filter((a: any) => attSelection.selectedSet.has(a.id));
                  exportRowsToCsv(
                    "my-attendance-selected.csv",
                    ["Date", "First In", "Last Out", "Hours", "Status"],
                    rows.map((a: any) => [
                      a.attendanceDate,
                      a.firstIn || "",
                      a.lastOut || "",
                      a.workingHours,
                      a.status,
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
                      checked={attSelection.allSelected}
                      indeterminate={attSelection.someSelected}
                      onChange={attSelection.toggleAll}
                      ariaLabel="Select all attendance logs"
                    />
                  </th>
                  <th className="py-3.5 px-4">Date</th>
                  <th className="py-3.5 px-4">First In</th>
                  <th className="py-3.5 px-4">Last Out</th>
                  <th className="py-3.5 px-4 text-right">Hours</th>
                  <th className="py-3.5 px-5">Status</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.attendance.map((a: any) => {
                  const selected = attSelection.isSelected(a.id);
                  return (
                    <tr key={a.id} className={getTableRowClass(selected)}>
                      <td className="py-3.5 pl-5 pr-2 w-11">
                        <TableRowCheckbox
                          checked={selected}
                          onChange={() => attSelection.toggleRow(a.id)}
                          ariaLabel={`Select ${a.attendanceDate} log`}
                        />
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-ink">
                        {a.attendanceDate}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-ink-muted">
                        {a.firstIn || "—"}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-ink-muted">
                        {a.lastOut || "—"}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-ink">
                        {a.workingHours}h
                      </td>
                      <td className="py-3.5 px-5">
                        <StatusText status={a.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="p-4 border-t border-border-subtle">
            <EssAttendanceExtras onNotify={onNotify} />
          </div>
        </div>
      )}

      {tab === "leave" && (
        <div className={tableCardClass}>
          <div className={panelHeaderClass}>
            <div className="flex items-center gap-2.5">
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                Leave Applications
              </h2>
              <span className="text-[11px] font-semibold text-primary bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-md tabular-nums">
                {data.leaveRequests.length} requests
              </span>
            </div>
            <button type="button" onClick={() => setLeaveOpen(true)} className={primaryBtnClass}>
              New Leave Application
            </button>
          </div>
          <TableSelectionToolbar
            selectedCount={leaveSelection.selectedCount}
            totalCount={leaveRows.length}
            onSelectAll={leaveSelection.selectAll}
            onClear={leaveSelection.clearSelection}
            actions={[
              {
                label: `Cancel Pending${selectedPendingLeaves.length ? ` (${selectedPendingLeaves.length})` : ""
                  }`,
                icon: X,
                tone: "rose",
                disabled: selectedPendingLeaves.length === 0,
                onClick: handleBulkCancelLeaves,
              },
              {
                label: "Export CSV",
                icon: Download,
                tone: "neutral",
                onClick: () => {
                  const rows = leaveRows.filter((l: any) => leaveSelection.selectedSet.has(l.id));
                  exportRowsToCsv(
                    "my-leave-applications-selected.csv",
                    ["Leave Type", "Start Date", "End Date", "Days", "Reason", "Status"],
                    rows.map((l: any) => [
                      l.leaveTypeName,
                      l.startDate,
                      l.endDate,
                      l.totalDays,
                      l.reason,
                      l.status,
                    ])
                  );
                  onNotify(`Exported ${rows.length} leave application(s)`);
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
                      checked={leaveSelection.allSelected}
                      indeterminate={leaveSelection.someSelected}
                      onChange={leaveSelection.toggleAll}
                      ariaLabel="Select all leave applications"
                    />
                  </th>
                  <th className="py-3.5 px-4">Leave Type</th>
                  <th className="py-3.5 px-4">Dates</th>
                  <th className="py-3.5 px-4 text-right">Days</th>
                  <th className="py-3.5 px-4">Reason</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.leaveRequests.map((l: any) => {
                  const selected = leaveSelection.isSelected(l.id);
                  return (
                    <tr key={l.id} className={getTableRowClass(selected)}>
                      <td className="py-3.5 pl-5 pr-2 w-11">
                        <TableRowCheckbox
                          checked={selected}
                          onChange={() => leaveSelection.toggleRow(l.id)}
                          ariaLabel={`Select ${l.leaveTypeName} (${l.startDate})`}
                        />
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-ink">{l.leaveTypeName}</td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-ink-muted">
                        {l.startDate} → {l.endDate}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-ink">
                        {l.totalDays}
                      </td>
                      <td className="py-3.5 px-4 text-ink-muted">{l.reason}</td>
                      <td className="py-3.5 px-4">
                        <StatusText status={l.status} />
                        {l.status === "rejected" && l.reviewNotes && (
                          <p
                            className="mt-1 text-[11px] text-rose-700 max-w-[220px] truncate"
                            title={l.reviewNotes}
                          >
                            Reason: {l.reviewNotes}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        {l.status === "pending" && (
                          <button
                            type="button"
                            onClick={() => cancelLeave(l.id)}
                            className="text-xs font-semibold text-rose-600 hover:text-rose-800"
                          >
                            Cancel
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
      )}

      {tab === "shifts" && (
        <div className={tableCardClass}>
          <div className={panelHeaderClass}>
            <div className="flex items-center gap-2.5">
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                Assigned Shifts
              </h2>
              <span className="text-[11px] font-semibold text-primary bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-md tabular-nums">
                {data.roster.length} entries
              </span>
            </div>
            <button type="button" onClick={() => setShiftReqOpen(true)} className={primaryBtnClass}>
              Request Shift Change
            </button>
          </div>
          <TableSelectionToolbar
            selectedCount={rosterSelection.selectedCount}
            totalCount={rosterRows.length}
            onSelectAll={rosterSelection.selectAll}
            onClear={rosterSelection.clearSelection}
            actions={[
              {
                label: "Export CSV",
                icon: Download,
                tone: "neutral",
                onClick: () => {
                  const rows = rosterRows.filter((r: any) => rosterSelection.selectedSet.has(r.id));
                  exportRowsToCsv(
                    "my-assigned-shifts-selected.csv",
                    ["Roster Date", "Assigned Shift", "Start Time", "End Time", "Status"],
                    rows.map((r: any) => [
                      r.rosterDate,
                      r.shiftName,
                      r.startTime,
                      r.endTime,
                      r.status,
                    ])
                  );
                  onNotify(`Exported ${rows.length} shift assignment(s)`);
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
                      checked={rosterSelection.allSelected}
                      indeterminate={rosterSelection.someSelected}
                      onChange={rosterSelection.toggleAll}
                      ariaLabel="Select all assigned shifts"
                    />
                  </th>
                  <th className="py-3.5 px-4">Roster Date</th>
                  <th className="py-3.5 px-4">Assigned Shift</th>
                  <th className="py-3.5 px-4">Timing</th>
                  <th className="py-3.5 px-5">Status</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.roster.map((r: any) => {
                  const selected = rosterSelection.isSelected(r.id);
                  return (
                    <tr key={r.id} className={getTableRowClass(selected)}>
                      <td className="py-3.5 pl-5 pr-2 w-11">
                        <TableRowCheckbox
                          checked={selected}
                          onChange={() => rosterSelection.toggleRow(r.id)}
                          ariaLabel={`Select ${r.rosterDate} shift`}
                        />
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-ink">
                        {r.rosterDate}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-ink">{r.shiftName}</td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-ink-muted">
                        {r.startTime} – {r.endTime}
                      </td>
                      <td className="py-3.5 px-5">
                        <StatusText status={r.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "team" && data.team?.isManager && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-6 ${tableCardClass}`}>
            <div className={panelHeaderClass}>
              <h2 className="text-sm font-semibold text-ink">Direct Reports Today</h2>
              <span className="text-[11px] font-semibold text-primary bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-md tabular-nums">
                {data.team.todayAttendance.length} members
              </span>
            </div>
            <div className="divide-y divide-stone-100 text-xs">
              {data.team.todayAttendance.map((m: any) => (
                <div
                  key={m.id}
                  className="px-5 py-3.5 flex items-center justify-between hover:bg-indigo-50/35 transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Avatar src={m.avatarUrl} name={m.fullName} size="sm" />
                    <div>
                      <p className="font-semibold text-ink">{m.fullName}</p>
                      <p className="text-[11px] text-ink-muted">{m.designationTitle}</p>
                    </div>
                  </div>
                  <div className="text-right flex items-center gap-3">
                    <span className="font-mono text-ink-muted tabular-nums">
                      {m.firstIn ? `${m.firstIn}–${m.lastOut || "Active"}` : "—"}
                    </span>
                    <StatusText status={m.status} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className={`lg:col-span-6 ${tableCardClass}`}>
            <div className={panelHeaderClass}>
              <h2 className="text-sm font-semibold text-ink">Pending Team Approvals</h2>
              <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200/70 px-2 py-0.5 rounded-md tabular-nums">
                {teamPendingCount} open
              </span>
            </div>
            <div className="divide-y divide-stone-100 text-xs">
              {[
                ...data.team.pendingLeaves.map((l: any) => ({
                  ...l,
                  kind: "leave",
                  label: `${l.leaveTypeName} (${l.startDate})`,
                })),
                ...data.team.pendingRegularizations.map((r: any) => ({
                  ...r,
                  kind: "regularization",
                  label: `Correction ${r.attendanceDate}`,
                })),
                ...data.team.pendingShiftChanges.map((s: any) => ({
                  ...s,
                  kind: "shift",
                  label: `Shift → ${s.requestedShiftName}`,
                })),
              ].map((req: any) => (
                <div
                  key={`${req.kind}-${req.id}`}
                  className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-indigo-50/35 transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Avatar src={req.avatarUrl} name={req.employeeName} size="sm" />
                    <div>
                      <p className="font-semibold text-ink">{req.employeeName}</p>
                      <p className="text-ink-muted mt-0.5">{req.label}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTeamReview(req.kind, req.id, "approved")}
                      className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-emerald-700 hover:bg-emerald-100 transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (req.kind === "leave") {
                          setRejectLeaveTarget({
                            id: req.id,
                            summary: `${req.employeeName} · ${req.label}`,
                          });
                        } else {
                          handleTeamReview(req.kind, req.id, "rejected");
                        }
                      }}
                      className="p-1.5 rounded-lg bg-rose-50 border border-rose-200/80 text-rose-700 hover:bg-rose-100 transition-colors"
                      title={req.kind === "leave" ? "Reject with reason" : "Reject"}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {teamPendingCount === 0 && (
                <div className="px-5 py-8 text-center text-xs text-slate-500">
                  No pending approvals from your team.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Drawers */}
      <ApplyLeaveDrawer
        open={leaveOpen}
        onClose={() => {
          setLeaveError(null);
          setLeaveOpen(false);
        }}
        leaveTypes={data.leaveTypes || []}
        balances={data.leaveBalances || []}
        employees={!user?.employeeId ? data.employees || [] : []}
        hasOwnEmployee={Boolean(user?.employeeId)}
        error={leaveError}
        form={leaveForm}
        onChange={(next) => {
          setLeaveError(null);
          setLeaveForm(next);
        }}
        onSubmit={submitLeave}
      />

      <RejectLeaveDrawer
        open={rejectLeaveTarget !== null}
        summary={rejectLeaveTarget?.summary}
        onClose={() => setRejectLeaveTarget(null)}
        onConfirm={async (reason) => {
          if (!rejectLeaveTarget) return;
          await handleTeamReview("leave", rejectLeaveTarget.id, "rejected", reason);
        }}
      />

      <Drawer
        open={regOpen}
        onClose={() => setRegOpen(false)}
        title="Attendance Regularization Request"
      >
        <form onSubmit={submitRegularization} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
            <input
              type="date"
              required
              value={regForm.attendanceDate}
              onChange={(e) => setRegForm({ ...regForm, attendanceDate: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Requested In</label>
              <input
                type="time"
                required
                value={regForm.requestedIn}
                onChange={(e) => setRegForm({ ...regForm, requestedIn: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Requested Out
              </label>
              <input
                type="time"
                required
                value={regForm.requestedOut}
                onChange={(e) => setRegForm({ ...regForm, requestedOut: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Reason</label>
            <textarea
              required
              rows={3}
              value={regForm.reason}
              onChange={(e) => setRegForm({ ...regForm, reason: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setRegOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Submit Request
            </button>
          </div>
        </form>
      </Drawer>

      <Drawer
        open={shiftReqOpen}
        onClose={() => setShiftReqOpen(false)}
        title="Request Shift Change"
      >
        <form onSubmit={submitShiftChange} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Requested Shift
            </label>
            <select
              value={shiftReqForm.requestedShiftId}
              onChange={(e) =>
                setShiftReqForm({ ...shiftReqForm, requestedShiftId: e.target.value })
              }
              className={inputClass}
            >
              {data.shifts.map((s: any) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.startTime}–{s.endTime})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Effective Date
            </label>
            <input
              type="date"
              required
              value={shiftReqForm.effectiveDate}
              onChange={(e) => setShiftReqForm({ ...shiftReqForm, effectiveDate: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Reason</label>
            <textarea
              required
              rows={3}
              value={shiftReqForm.reason}
              onChange={(e) => setShiftReqForm({ ...shiftReqForm, reason: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShiftReqOpen(false)}
              className={secondaryBtnClass}
            >
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Submit Request
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};
