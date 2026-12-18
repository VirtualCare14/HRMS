import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { AuthProvider, useAuth } from "./context/AuthContext.tsx";
import { AppShell, type NavKey } from "./components/layout/AppShell.tsx";
import { LoginPage } from "./pages/LoginPage.tsx";
import { ChangePasswordPage } from "./pages/ChangePasswordPage.tsx";
import { OverviewPage } from "./pages/OverviewPage.tsx";
import { EmployeesPage } from "./pages/EmployeesPage.tsx";
import { OrganizationPage } from "./pages/OrganizationPage.tsx";
import { AttendancePage } from "./pages/AttendancePage.tsx";
import { ShiftsPage } from "./pages/ShiftsPage.tsx";
import { LeavePage } from "./pages/LeavePage.tsx";
import { WorkspacePage } from "./pages/WorkspacePage.tsx";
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
  "workspace",
  "announcements",
  "access",
  "settings",
];

function HrmsAppInner() {
  const { user, loading, hasPermission } = useAuth();
  const [activeNav, setActiveNav] = useState<NavKey>(() => {
    try {
      const saved = localStorage.getItem("stratahr_active_nav") as NavKey | null;
      return saved && VALID_NAVS.includes(saved) ? saved : "overview";
    } catch {
      return "overview";
    }
  });
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(null);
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

  const handleNavigate = (nav: NavKey, employeeId?: number, intent?: string) => {
    setActiveNav(nav);
    setSelectedEmployeeId(employeeId ?? null);
    setNavIntent(intent ?? null);
    try {
      localStorage.setItem("stratahr_active_nav", nav);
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
      workspace: "ess",
      announcements: "announcements",
      access: "roles",
      settings: "settings",
    };
    if (
      (activeNav === "platform_orgs" && !user.isPlatformAdmin) ||
      !hasPermission(moduleMap[activeNav], "read")
    ) {
      setActiveNav("overview");
    }
  }, [activeNav, hasPermission, user]);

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
          <PlatformOrganizationsPage onNotify={onNotify} />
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
        {activeNav === "organization" && <OrganizationPage onNotify={onNotify} />}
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
        {activeNav === "workspace" && (
          <WorkspacePage
            onNotify={onNotify}
            initialIntent={navIntent}
            onConsumeIntent={() => setNavIntent(null)}
          />
        )}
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
          className={`animate-dropdown-in fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl border shadow-xl text-xs font-medium inline-flex items-center gap-2 ${
            toast.tone === "err"
              ? "bg-surface border-rose-200 text-rose-700"
              : "bg-ink border-slate-800 text-white"
          }`}
        >
          {toast.tone === "err" ? (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-indigo-400 shrink-0" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <HrmsAppInner />
    </AuthProvider>
  );
}
