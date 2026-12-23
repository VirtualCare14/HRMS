import React from "react";
import {
  AlertCircle,
  ArrowRight,
  CalendarOff,
  CheckCircle2,
  Clock,
  FolderKanban,
  Gift,
  UserPlus,
  Users,
} from "lucide-react";
import {
  Avatar,
  EmptyState,
  KpiCard,
  primaryBtnClass,
  secondaryBtnClass,
  tableCardClass,
} from "../ui/Primitives.tsx";

export type MssTab =
  | "overview"
  | "team"
  | "attendance"
  | "leave"
  | "projects"
  | "approvals"
  | "onboarding"
  | "performance"
  | "shifts"
  | "assets"
  | "reports";

const STATUS_BADGE: Record<string, string> = {
  present: "bg-emerald-50 text-emerald-700 border-emerald-200",
  late: "bg-amber-50 text-amber-700 border-amber-200",
  half_day: "bg-amber-50 text-amber-700 border-amber-200",
  wfh: "bg-sky-50 text-sky-700 border-sky-200",
  on_leave: "bg-violet-50 text-violet-700 border-violet-200",
  absent: "bg-rose-50 text-rose-700 border-rose-200",
  not_checked_in: "bg-stone-100 text-stone-600 border-stone-200",
};

export const MssDashboardView: React.FC<{
  summary: any;
  onJump: (tab: MssTab) => void;
}> = ({ summary, onJump }) => {
  if (!summary) return null;
  const { kpis, actionCenter, todayAttendance, upcomingLeaves, newJoiners, celebrations, recentActivities, permissions } = summary;

  if (kpis.teamSize === 0) {
    return (
      <EmptyState
        title="No reporting employees assigned yet"
        description="Once HR or your organization admin assigns direct or indirect reports to you, your team dashboard, attendance, approvals, and project resources will appear here automatically."
      />
    );
  }

  const actionItems: Array<{ label: string; count: number; tab: MssTab; accent: string }> = [
    { label: "Leave Requests", count: actionCenter.leave, tab: "leave", accent: "text-teal-700 bg-teal-50 border-teal-200" },
    { label: "Attendance Corrections", count: actionCenter.regularization + actionCenter.attendanceExtra, tab: "attendance", accent: "text-cyan-700 bg-cyan-50 border-cyan-200" },
    { label: "Project Changes", count: actionCenter.projectChange, tab: "projects", accent: "text-emerald-700 bg-emerald-50 border-emerald-200" },
    { label: "Shift Changes", count: actionCenter.shiftChange, tab: "shifts", accent: "text-violet-700 bg-violet-50 border-violet-200" },
    { label: "Onboarding Tasks", count: actionCenter.onboardingTasks, tab: "onboarding", accent: "text-amber-700 bg-amber-50 border-amber-200" },
    { label: "Performance Reviews", count: actionCenter.performanceReviews, tab: "performance", accent: "text-orange-700 bg-orange-50 border-orange-200" },
    { label: "Expenses & Other", count: actionCenter.expenses + actionCenter.otherRequests, tab: "approvals", accent: "text-rose-700 bg-rose-50 border-rose-200" },
  ];

  const activeActions = actionItems.filter((a) => a.count > 0);

  return (
    <div className="space-y-5">
      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiCard
          label="My Team"
          value={kpis.teamSize}
          subtitle={`${kpis.directReports} direct · ${kpis.indirectReports} indirect`}
          icon={Users}
          tone="orange"
          onClick={() => onJump("team")}
        />
        <KpiCard
          label="Present Today"
          value={kpis.presentToday}
          subtitle={`${kpis.wfhToday} WFH · ${kpis.onLeaveToday} on leave · ${kpis.absentToday} absent`}
          icon={Clock}
          tone="emerald"
          onClick={() => onJump("attendance")}
        />
        <KpiCard
          label="Waiting for Approval"
          value={kpis.pendingApprovals}
          subtitle={kpis.pendingApprovals > 0 ? "Needs your review" : "All caught up"}
          icon={CheckCircle2}
          tone={kpis.pendingApprovals > 0 ? "amber" : "emerald"}
          onClick={() => onJump("approvals")}
        />
        <KpiCard
          label="Active Projects"
          value={kpis.activeProjectAssignments}
          subtitle={`${kpis.newJoiners} new joiner(s) · ${kpis.onNoticePeriod} notice`}
          icon={FolderKanban}
          tone="teal"
          onClick={() => onJump("projects")}
        />
      </div>

      {/* Quick Action Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => onJump("leave")} className={primaryBtnClass}>
          <CalendarOff className="w-3.5 h-3.5" /> Review Leaves
        </button>
        <button type="button" onClick={() => onJump("attendance")} className={secondaryBtnClass}>
          <Clock className="w-3.5 h-3.5" /> Team Attendance
        </button>
        <button type="button" onClick={() => onJump("team")} className={secondaryBtnClass}>
          <Users className="w-3.5 h-3.5" /> View My Team
        </button>
        {permissions?.canAssignProjects && (
          <button type="button" onClick={() => onJump("projects")} className={secondaryBtnClass}>
            <FolderKanban className="w-3.5 h-3.5" /> Assign Project
          </button>
        )}
        <button type="button" onClick={() => onJump("approvals")} className={secondaryBtnClass}>
          <CheckCircle2 className="w-3.5 h-3.5" /> All Requests
        </button>
      </div>

      {/* Action Center — Prioritized above secondary info */}
      <div className={`${tableCardClass} p-5 space-y-3`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-primary" /> Manager Action Center
            </h2>
            <p className="text-[11px] text-ink-muted mt-0.5">
              Jump straight to pending approvals and open team tasks.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onJump("approvals")}
            className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1"
          >
            Open Queue <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {activeActions.length === 0 ? (
          <div className="rounded-xl bg-emerald-50/60 border border-emerald-200 px-4 py-3 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            All caught up. No pending requests or open manager actions right now.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {activeActions.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => onJump(item.tab)}
                className={`text-left rounded-xl border p-3.5 hover:shadow-sm transition-all flex items-center justify-between gap-2 ${item.accent}`}
              >
                <div className="min-w-0">
                  <p className="text-xl font-bold font-mono leading-none">{item.count}</p>
                  <p className="text-[11px] font-medium mt-1 truncate">{item.label}</p>
                </div>
                <ArrowRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main 2-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Today's Team Attendance */}
        <div className={`${tableCardClass} lg:col-span-7 p-5 space-y-3`}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink">Today&apos;s Team Attendance</h3>
            <button
              type="button"
              onClick={() => onJump("attendance")}
              className="text-xs font-semibold text-primary hover:underline"
            >
              View All
            </button>
          </div>
          <div className="divide-y divide-stone-100">
            {todayAttendance.slice(0, 8).map((row: any) => (
              <div key={row.employeeId} className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar src={row.avatarUrl} name={row.fullName} size="sm" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink truncate">{row.fullName}</p>
                    <p className="text-[11px] text-ink-muted truncate">{row.designation}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-[11px] text-ink-muted hidden sm:inline">
                    {row.firstIn ? `${row.firstIn}${row.lastOut ? `–${row.lastOut}` : ""}` : "—"}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${
                      STATUS_BADGE[row.status] || STATUS_BADGE.not_checked_in
                    }`}
                  >
                    {row.status.replace(/_/g, " ")}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Upcoming Leaves & Celebrations */}
        <div className="lg:col-span-5 space-y-5">
          <div className={`${tableCardClass} p-5 space-y-3`}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">Upcoming Team Leaves</h3>
              <button type="button" onClick={() => onJump("leave")} className="text-xs font-semibold text-primary hover:underline">
                Manage
              </button>
            </div>
            {upcomingLeaves.length === 0 ? (
              <p className="text-xs text-ink-muted py-3">No approved upcoming leaves in the next 30 days.</p>
            ) : (
              <div className="space-y-2.5">
                {upcomingLeaves.map((l: any) => (
                  <div key={l.id} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar src={l.avatarUrl} name={l.employeeName} size="sm" />
                      <div className="min-w-0">
                        <p className="font-semibold text-ink truncate">{l.employeeName}</p>
                        <p className="text-[11px] text-ink-muted truncate">{l.leaveTypeName}</p>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-ink-muted shrink-0">
                      {l.startDate} ({l.totalDays}d)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className={`${tableCardClass} p-5 space-y-3`}>
            <h3 className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
              <Gift className="w-4 h-4 text-orange-500" /> Birthdays & Anniversaries
            </h3>
            {celebrations.length === 0 ? (
              <p className="text-xs text-ink-muted py-2">No upcoming milestones in the next 30 days.</p>
            ) : (
              <div className="space-y-2">
                {celebrations.slice(0, 5).map((c: any, idx: number) => (
                  <div key={`${c.employeeId}-${c.type}-${idx}`} className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink truncate">{c.fullName}</span>
                    <span className="text-[11px] text-ink-muted shrink-0">
                      {c.type === "birthday" ? "Birthday" : `${c.years}y Anniv.`} ·{" "}
                      <span className="font-mono">{c.daysAway === 0 ? "Today" : `${c.daysAway}d`}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: New Joiners & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className={`${tableCardClass} lg:col-span-5 p-5 space-y-3`}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
              <UserPlus className="w-4 h-4 text-emerald-600" /> New Joiners
            </h3>
            <button type="button" onClick={() => onJump("onboarding")} className="text-xs font-semibold text-primary hover:underline">
              Track
            </button>
          </div>
          {newJoiners.length === 0 ? (
            <p className="text-xs text-ink-muted py-2">No recent or upcoming joiners in the 30-day window.</p>
          ) : (
            <div className="space-y-2.5">
              {newJoiners.map((j: any) => (
                <div key={j.id} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Avatar src={j.avatarUrl} name={j.fullName} size="sm" />
                    <div className="min-w-0">
                      <p className="font-semibold text-ink truncate">{j.fullName}</p>
                      <p className="text-[11px] text-ink-muted truncate">{j.designation}</p>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-ink-muted shrink-0">{j.dateOfJoining}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={`${tableCardClass} lg:col-span-7 p-5 space-y-3`}>
          <h3 className="text-sm font-semibold text-ink">Recent Team Activity</h3>
          {recentActivities.length === 0 ? (
            <p className="text-xs text-ink-muted py-2">No recent team actions recorded yet.</p>
          ) : (
            <div className="divide-y divide-stone-100">
              {recentActivities.slice(0, 6).map((a: any) => (
                <div key={a.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <p className="text-ink truncate">
                    <span className="font-semibold">{a.actorName}</span>{" "}
                    <span className="text-ink-muted capitalize">{a.action}</span>
                  </p>
                  <span className="text-[11px] font-mono text-ink-muted shrink-0">
                    {new Date(a.createdAt).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
