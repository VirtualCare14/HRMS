import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { AuthProvider, useAuth } from "./context/AuthContext.tsx";
import { AppShell, type NavKey } from "./components/layout/AppShell.tsx";
import { ErrorBoundary } from "./components/ui/ErrorBoundary.tsx";
import { LoginPage } from "./pages/LoginPage.tsx";
import { ChangePasswordPage } from "./pages/ChangePasswordPage.tsx";
import { OverviewPage } from "./pages/OverviewPage.tsx";
import { EmployeesPage } from "./pages/EmployeesPage.tsx";
import { OrganizationPage } from "./pages/OrganizationPage.tsx";
import { AttendancePage } from "./pages/AttendancePage.tsx";
import { ShiftsPage } from "./pages/ShiftsPage.tsx";
import { LeavePage } from "./pages/LeavePage.tsx";
import { ProjectsPage } from "./pages/ProjectsPage.tsx";
import { WorkspacePage } from "./pages/WorkspacePage.tsx";
import { ManagerHubPage } from "./pages/ManagerHubPage.tsx";
import { AnnouncementsPage } from "./pages/AnnouncementsPage.tsx";
import { AccessRolesPage } from "./pages/AccessRolesPage.tsx";
import { SettingsReportsPage } from "./pages/SettingsReportsPage.tsx";
import { PlatformOrganizationsPage } from "./pages/PlatformOrganizationsPage.tsx";

const VALID_NAVS: NavKey[] = [
  "overview",
  "platform_orgs",
  "employees",
  "organization",
  "attendance",
  "shifts",
  "leave",
  "projects",
  "workspace",
  "manager",
  "announcements",
  "access",
  "settings",
];

function parseHashLocation(): { nav: NavKey; employeeId: number | null } | null {
  if (typeof window === "undefined") return null;
  const raw = window.location.hash.replace(/^#\/?/, "").trim();
  if (!raw) return null;
  const [segment, idSegment] = raw.split("/");
  if (!VALID_NAVS.includes(segment as NavKey)) return null;
  const parsedId = idSegment && /^\d+$/.test(idSegment) ? Number(idSegment) : null;
  return { nav: segment as NavKey, employeeId: parsedId && parsedId > 0 ? parsedId : null };
}

function HrmsAppInner() {
  const {
    user,
    loading,
    hasPermission,
    activeTenantOverride,
    setActiveTenantOverride,
    setActiveBranchOverride,
  } = useAuth();
  const [activeNav, setActiveNav] = useState<NavKey>(() => {
    const fromHash = parseHashLocation();
    if (fromHash) return fromHash.nav;
    try {
      const saved = localStorage.getItem("stratahr_active_nav") as NavKey | null;
      return saved && VALID_NAVS.includes(saved) ? saved : "overview";
    } catch {
      return "overview";
    }
  });
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(() => {
    const fromHash = parseHashLocation();
    return fromHash?.employeeId ?? null;
  });
  const [navIntent, setNavIntent] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "err" } | null>(null);

  const onNotify = useCallback((msg: string, tone: "ok" | "err" = "ok") => {
    setToast({ msg, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const onHashChange = () => {
      const fromHash = parseHashLocation();
      if (!fromHash) return;
      setActiveNav(fromHash.nav);
      setSelectedEmployeeId(fromHash.employeeId);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const handleNavigate = (nav: NavKey, employeeId?: number, intent?: string) => {
    setActiveNav(nav);
    setSelectedEmployeeId(employeeId ?? null);
    setNavIntent(intent ?? null);
    try {
      localStorage.setItem("stratahr_active_nav", nav);
      const nextHash = nav === "employees" && employeeId ? `#employees/${employeeId}` : `#${nav}`;
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, "", nextHash);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!user) return;
    const moduleMap: Record<NavKey, string> = {
      overview: "overview",
      platform_orgs: "overview",
      employees: "employees",
      organization: "organization",
      attendance: "attendance",
      shifts: "shifts",
      leave: "leave",
      projects: "ess",
      workspace: "ess",
      manager: "mss",
      announcements: "announcements",
      access: "roles",
      settings: "settings",
    };
    const isPlatformMode =
      Boolean(user.isPlatformAdmin) &&
      (activeTenantOverride === null || user.workspaceCode === "ORANGE_VIRTUAL");
    if (
      (isPlatformMode && activeNav !== "overview" && activeNav !== "platform_orgs") ||
      (activeNav === "platform_orgs" && !user.isPlatformAdmin) ||
      !hasPermission(moduleMap[activeNav], "read")
    ) {
      setActiveNav("overview");
    }
  }, [activeNav, activeTenantOverride, hasPermission, user]);

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <div className="text-xs font-medium text-ink-muted">Loading workspace...</div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  if (user.mustChangePassword && !user.isPlatformAdmin) {
    return <ChangePasswordPage />;
  }

  return (
    <>
      <AppShell
        activeNav={activeNav}
        onNavigate={handleNavigate}
        breadcrumbTail={
          activeNav === "employees" && selectedEmployeeId
            ? `Profile #${selectedEmployeeId}`
            : undefined
        }
      >
        {activeNav === "overview" && (
          <OverviewPage onNavigate={handleNavigate} onNotify={onNotify} />
        )}
        {activeNav === "platform_orgs" && user.isPlatformAdmin && (
          <PlatformOrganizationsPage
            onNotify={onNotify}
            onOpenOrganization={(tenantId) => {
              setActiveTenantOverride(tenantId);
              handleNavigate("overview");
            }}
          />
        )}
        {activeNav === "employees" && (
          <EmployeesPage
            selectedEmployeeId={selectedEmployeeId}
            onSelectEmployee={setSelectedEmployeeId}
            onNotify={onNotify}
            initialIntent={navIntent}
            onConsumeIntent={() => setNavIntent(null)}
          />
        )}
        {activeNav === "organization" && (
          <OrganizationPage
            onNotify={onNotify}
            onManageBranch={(branchId) => {
              setActiveBranchOverride(branchId);
              handleNavigate("overview");
            }}
          />
        )}
        {activeNav === "attendance" && (
          <AttendancePage
            onNotify={onNotify}
            initialIntent={navIntent}
            onConsumeIntent={() => setNavIntent(null)}
          />
        )}
        {activeNav === "shifts" && (
          <ShiftsPage
            onNotify={onNotify}
            initialIntent={navIntent}
            onConsumeIntent={() => setNavIntent(null)}
          />
        )}
        {activeNav === "leave" && (
          <LeavePage
            onNotify={onNotify}
            initialIntent={navIntent}
            onConsumeIntent={() => setNavIntent(null)}
          />
        )}
        {activeNav === "projects" && <ProjectsPage onNotify={onNotify} />}
        {activeNav === "workspace" && (
          <WorkspacePage
            onNotify={onNotify}
            initialIntent={navIntent}
            onConsumeIntent={() => setNavIntent(null)}
          />
        )}
        {activeNav === "manager" && <ManagerHubPage onNotify={onNotify} />}
        {activeNav === "announcements" && (
          <AnnouncementsPage
            onNotify={onNotify}
            initialIntent={navIntent}
            onConsumeIntent={() => setNavIntent(null)}
          />
        )}
        {activeNav === "access" && <AccessRolesPage onNotify={onNotify} />}
        {activeNav === "settings" && <SettingsReportsPage onNotify={onNotify} />}
      </AppShell>

      {toast && (
        <div
          role="status"
          className={`animate-dropdown-in fixed bottom-20 lg:bottom-5 right-4 left-4 sm:left-auto sm:right-5 z-50 px-4 py-3 rounded-xl border shadow-lg text-sm font-medium inline-flex items-center gap-2.5 sm:max-w-sm ${
            toast.tone === "err"
              ? "bg-surface border-rose-200 text-rose-700"
              : "bg-ink border-ink text-white"
          }`}
        >
          {toast.tone === "err" ? (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <HrmsAppInner />
      </AuthProvider>
    </ErrorBoundary>
  );
}
