import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, Users } from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import {
  MssDashboardView,
  type MssTab,
} from "../components/mss/MssDashboardView.tsx";
import { MssTeamView } from "../components/mss/MssTeamView.tsx";
import {
  MssApprovalsView,
  MssAttendanceView,
  MssLeaveView,
  MssProjectsView,
} from "../components/mss/MssOperationsViews.tsx";
import {
  MssAssetsExpensesView,
  MssCommsReportsView,
  MssOnboardingView,
  MssPerformanceView,
  MssShiftsView,
} from "../components/mss/MssGrowthAndInsightsViews.tsx";
import {
  ErrorState,
  SectionTabs,
  TableSkeleton,
  heroBannerClass,
  heroSecondaryBtnClass,
} from "../components/ui/Primitives.tsx";

type MssGroup = "summary" | "approvals" | "people" | "time" | "more";

const TAB_TO_GROUP: Record<MssTab, MssGroup> = {
  overview: "summary",
  approvals: "approvals",
  team: "people",
  onboarding: "people",
  performance: "people",
  leave: "time",
  attendance: "time",
  shifts: "time",
  projects: "more",
  assets: "more",
  reports: "more",
};

const GROUP_DEFAULT_TAB: Record<MssGroup, MssTab> = {
  summary: "overview",
  approvals: "approvals",
  people: "team",
  time: "leave",
  more: "projects",
};

export const ManagerHubPage: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  const { apiFetch, user } = useAuth();
  const [tab, setTab] = useState<MssTab>("overview");
  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch<any>("/api/mss/summary");
      setSummary(res);
    } catch (err: any) {
      const msg = err.message || "We couldn't load your team summary right now.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const handleMutated = useCallback(() => {
    loadSummary();
  }, [loadSummary]);

  const ac = summary?.actionCenter || {};
  const kpis = summary?.kpis || {};
  const attendancePending = (ac.regularization || 0) + (ac.attendanceExtra || 0);
  const activeGroup = TAB_TO_GROUP[tab];
  const timePending = (ac.leave || 0) + attendancePending + (ac.shiftChange || 0);
  const peoplePending = (ac.onboardingTasks || 0) + (ac.performanceReviews || 0);

  const subTabs: Array<{ key: MssTab; label: string; count?: number }> =
    activeGroup === "people"
      ? [
          { key: "team", label: "Team Members", count: kpis.teamSize > 0 ? kpis.teamSize : undefined },
          { key: "onboarding", label: "New Hire Tasks", count: ac.onboardingTasks > 0 ? ac.onboardingTasks : undefined },
          { key: "performance", label: "Reviews & Goals", count: ac.performanceReviews > 0 ? ac.performanceReviews : undefined },
        ]
      : activeGroup === "time"
      ? [
          { key: "leave", label: "Leave Requests", count: ac.leave > 0 ? ac.leave : undefined },
          { key: "attendance", label: "Attendance", count: attendancePending > 0 ? attendancePending : undefined },
          { key: "shifts", label: "Shifts", count: ac.shiftChange > 0 ? ac.shiftChange : undefined },
        ]
      : activeGroup === "more"
      ? [
          { key: "projects", label: "Projects", count: ac.projectChange > 0 ? ac.projectChange : undefined },
          { key: "assets", label: "Expenses & Assets" },
          { key: "reports", label: "Team Reports" },
        ]
      : [];

  return (
    <div className="space-y-5">
      {/* Clean Header */}
      <div className={heroBannerClass}>
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-primary flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-ink">My Team</h1>
            <p className="text-sm text-ink-muted mt-0.5 truncate">
              {summary
                ? `${kpis.teamSize ?? 0} people in your team · ${kpis.directReports ?? 0} reporting directly to you`
                : `Manage your team, ${user?.fullName?.split(" ")[0] || ""}`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            loadSummary();
          }}
          className={heroSecondaryBtnClass}
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Refresh
        </button>
      </div>

      {/* 5 Simple Primary Sections */}
      <SectionTabs
        tabs={[
          { key: "summary", label: "Summary" },
          {
            key: "approvals",
            label: "Waiting Approval",
            count: kpis.pendingApprovals > 0 ? kpis.pendingApprovals : undefined,
          },
          {
            key: "time",
            label: "Time & Leave",
            count: timePending > 0 ? timePending : undefined,
          },
          {
            key: "people",
            label: "People & Reviews",
            count: peoplePending > 0 ? peoplePending : undefined,
          },
          {
            key: "more",
            label: "Projects & Reports",
            count: ac.projectChange > 0 ? ac.projectChange : undefined,
          },
        ]}
        activeKey={activeGroup}
        onChange={(groupKey) => setTab(GROUP_DEFAULT_TAB[groupKey as MssGroup])}
      />

      {/* Clean Secondary Options (Progressive Disclosure) */}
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

      {/* Content */}
      {error && !summary ? (
        <ErrorState
          title="My Team couldn't load"
          message={error}
          onRetry={() => {
            setLoading(true);
            loadSummary();
          }}
        />
      ) : loading && !summary ? (
        <TableSkeleton rows={6} cols={4} />
      ) : (
        <>
          {tab === "overview" && (
            <MssDashboardView summary={summary} onJump={setTab} />
          )}
          {tab === "team" && <MssTeamView onNotify={onNotify} />}
          {tab === "attendance" && (
            <MssAttendanceView onNotify={onNotify} onMutated={handleMutated} />
          )}
          {tab === "leave" && (
            <MssLeaveView onNotify={onNotify} onMutated={handleMutated} />
          )}
          {tab === "projects" && (
            <MssProjectsView onNotify={onNotify} onMutated={handleMutated} />
          )}
          {tab === "approvals" && (
            <MssApprovalsView onNotify={onNotify} onMutated={handleMutated} />
          )}
          {tab === "onboarding" && (
            <MssOnboardingView onNotify={onNotify} onMutated={handleMutated} />
          )}
          {tab === "performance" && (
            <MssPerformanceView onNotify={onNotify} onMutated={handleMutated} />
          )}
          {tab === "shifts" && (
            <MssShiftsView onNotify={onNotify} onMutated={handleMutated} />
          )}
          {tab === "assets" && <MssAssetsExpensesView onNotify={onNotify} />}
          {tab === "reports" && <MssCommsReportsView onNotify={onNotify} />}
        </>
      )}
    </div>
  );
};
