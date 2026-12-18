import React, { useEffect, useRef, useState } from "react";
import {
  Bell,
  Building2,
  CalendarClock,
  CalendarOff,
  Check,
  ChevronDown,
  Clock,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Shield,
  Sparkles,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useAuth } from "../../context/AuthContext.tsx";
import { Avatar } from "../ui/Primitives.tsx";

export type NavKey =
  | "overview"
  | "platform_orgs"
  | "employees"
  | "organization"
  | "attendance"
  | "shifts"
  | "leave"
  | "workspace"
  | "announcements"
  | "access"
  | "settings";

interface NavItem {
  key: NavKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  module: string;
  platformOnly?: boolean;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV_ACCENTS: Record<NavKey, { pill: string; icon: string; badge: string }> = {
  overview: {
    pill: "bg-orange-500/20 border-orange-400/35 text-white",
    icon: "text-orange-400",
    badge: "text-orange-700 bg-orange-50 border-orange-200/80",
  },
  platform_orgs: {
    pill: "bg-orange-500/20 border-orange-400/35 text-white",
    icon: "text-orange-400",
    badge: "text-orange-700 bg-orange-50 border-orange-200/80",
  },
  employees: {
    pill: "bg-orange-500/15 border-orange-400/30 text-white",
    icon: "text-orange-400",
    badge: "text-orange-700 bg-orange-50 border-orange-200/80",
  },
  organization: {
    pill: "bg-emerald-500/15 border-emerald-400/30 text-white",
    icon: "text-emerald-400",
    badge: "text-emerald-700 bg-emerald-50 border-emerald-200/80",
  },
  attendance: {
    pill: "bg-cyan-500/15 border-cyan-400/30 text-white",
    icon: "text-cyan-400",
    badge: "text-cyan-700 bg-cyan-50 border-cyan-200/80",
  },
  shifts: {
    pill: "bg-violet-500/15 border-violet-400/30 text-white",
    icon: "text-violet-400",
    badge: "text-violet-700 bg-violet-50 border-violet-200/80",
  },
  leave: {
    pill: "bg-teal-500/15 border-teal-400/30 text-white",
    icon: "text-teal-400",
    badge: "text-teal-700 bg-teal-50 border-teal-200/80",
  },
  workspace: {
    pill: "bg-amber-500/15 border-amber-400/30 text-white",
    icon: "text-amber-400",
    badge: "text-amber-700 bg-amber-50 border-amber-200/80",
  },
  announcements: {
    pill: "bg-rose-500/15 border-rose-400/30 text-white",
    icon: "text-rose-400",
    badge: "text-rose-700 bg-rose-50 border-rose-200/80",
  },
  access: {
    pill: "bg-emerald-500/15 border-emerald-400/30 text-white",
    icon: "text-emerald-400",
    badge: "text-emerald-700 bg-emerald-50 border-emerald-200/80",
  },
  settings: {
    pill: "bg-sky-500/15 border-sky-400/30 text-white",
    icon: "text-sky-400",
    badge: "text-sky-700 bg-sky-50 border-sky-200/80",
  },
};

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Main",
    items: [
      {
        key: "overview",
        label: "Overview",
        icon: LayoutDashboard,
        module: "overview",
      },
      {
        key: "platform_orgs",
        label: "Organisations",
        icon: Building2,
        module: "overview",
        platformOnly: true,
      },
    ],
  },
  {
    label: "People",
    items: [
      {
        key: "employees",
        label: "Employees",
        icon: Users,
        module: "employees",
      },
      {
        key: "organization",
        label: "Organization",
        icon: Building2,
        module: "organization",
      },
    ],
  },
  {
    label: "Workforce",
    items: [
      {
        key: "attendance",
        label: "Attendance",
        icon: Clock,
        module: "attendance",
      },
      {
        key: "shifts",
        label: "Shifts & Roster",
        icon: CalendarClock,
        module: "shifts",
      },
      {
        key: "leave",
        label: "Leave Management",
        icon: CalendarOff,
        module: "leave",
      },
    ],
  },
  {
    label: "Workspace",
    items: [
      {
        key: "workspace",
        label: "My Workspace",
        icon: UserCheck,
        module: "ess",
      },
      {
        key: "announcements",
        label: "Announcements",
        icon: Megaphone,
        module: "announcements",
      },
    ],
  },
  {
    label: "Administration",
    items: [
      {
        key: "access",
        label: "Access & Roles",
        icon: Shield,
        module: "roles",
      },
      {
        key: "settings",
        label: "Settings",
        icon: Settings,
        module: "settings",
      },
    ],
  },
];

interface SearchResult {
  type: string;
  id: number;
  title: string;
  subtitle: string;
  route: string;
}

export const AppShell: React.FC<{
  activeNav: NavKey;
  onNavigate: (nav: NavKey, employeeId?: number) => void;
  breadcrumbTail?: string;
  children: React.ReactNode;
}> = ({ activeNav, onNavigate, breadcrumbTail, children }) => {
  const {
    user,
    availableTenants,
    activeTenantOverride,
    setActiveTenantOverride,
    notifications,
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
    hasPermission,
    apiFetch,
    logout,
  } = useAuth();
  const prefersReducedMotion = useReducedMotion();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("stratahr_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);

  const searchBoxRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const notifBoxRef = useRef<HTMLDivElement>(null);
  const helpBoxRef = useRef<HTMLDivElement>(null);
  const profileBoxRef = useRef<HTMLDivElement>(null);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem("stratahr_sidebar_collapsed", String(next));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!searchQuery.trim()) {
        setSearchResults([]);
        return;
      }
      apiFetch<{ results: SearchResult[] }>(
        `/api/dashboard/search?q=${encodeURIComponent(searchQuery.trim())}`
      )
        .then((d) => setSearchResults(d.results || []))
        .catch(() => setSearchResults([]));
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, apiFetch]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchBoxRef.current && !searchBoxRef.current.contains(target)) setSearchOpen(false);
      if (notifBoxRef.current && !notifBoxRef.current.contains(target)) setNotifOpen(false);
      if (helpBoxRef.current && !helpBoxRef.current.contains(target)) setHelpOpen(false);
      if (profileBoxRef.current && !profileBoxRef.current.contains(target)) setProfileOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const requestBrowserNotifications = async () => {
    if ("Notification" in window && Notification.permission === "default") {
      await Notification.requestPermission();
    }
  };

  const activeNavLabel =
    NAV_GROUPS.flatMap((g) => g.items).find((i) => i.key === activeNav)?.label || "Overview";

  const handleSearchResultClick = (r: SearchResult) => {
    setSearchOpen(false);
    setSearchQuery("");
    if (r.route.startsWith("/employees/")) {
      onNavigate("employees", Number(r.route.split("/")[2]));
    } else if (r.route === "/organization") {
      onNavigate("organization");
    } else if (r.route === "/announcements") {
      onNavigate("announcements");
    }
  };

  const renderNavContent = (isMobile = false) => (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#181210] via-[#1C1512] to-[#261710] text-stone-300">
      {/* Brand & Workspace Header */}
      <div className="h-14 px-3.5 border-b border-orange-950/70 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center font-bold text-sm shadow-[0_4px_12px_rgba(234,88,12,0.45)] shrink-0">
            S
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <span className="block text-sm font-bold tracking-tight text-white truncate">
                StrataHR
              </span>
              <span className="block text-[10px] font-medium text-slate-400 truncate">
                {user?.workspaceCode} · {user?.tenantName}
              </span>
            </div>
          )}
        </div>
        {!isMobile ? (
          <button
            type="button"
            onClick={toggleCollapsed}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Organized Menu Groups */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
        {NAV_GROUPS.map((group) => {
          const permittedItems = group.items.filter((item) =>
            item.platformOnly ? Boolean(user?.isPlatformAdmin) : hasPermission(item.module, "read")
          );
          if (permittedItems.length === 0) return null;
          return (
            <div key={group.label}>
              {(!collapsed || isMobile) && (
                <div className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-500">
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {permittedItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeNav === item.key;
                  const accent = NAV_ACCENTS[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        onNavigate(item.key);
                        if (isMobile) setMobileMenuOpen(false);
                      }}
                      title={collapsed && !isMobile ? item.label : undefined}
                      className={`group w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium border transition-all duration-150 whitespace-nowrap ${
                        isActive
                          ? `${accent.pill} shadow-[0_1px_2px_rgba(15,23,42,0.25)]`
                          : "border-transparent text-slate-400 hover:text-white hover:bg-white/[0.05]"
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 transition-colors ${
                          isActive
                            ? accent.icon
                            : "text-slate-500 group-hover:text-slate-300"
                        }`}
                      />
                      {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Bottom User Profile Tile */}
      <div className="p-2.5 border-t border-orange-950/70 shrink-0 bg-[#120D0B]">
        {!collapsed || isMobile ? (
          <div className="flex items-center justify-between gap-2 px-1.5 py-1 rounded-lg">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar src={user?.avatarUrl} name={user?.fullName || "User"} size="sm" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">{user?.fullName}</p>
                <p className="text-[11px] text-slate-400 truncate">{user?.roleName}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={logout}
            className="w-full flex justify-center p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-canvas flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col border-r border-slate-800/90 shrink-0 transition-all duration-200 ${
          collapsed ? "w-[64px]" : "w-[244px]"
        }`}
      >
        {renderNavContent(false)}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-ink h-full border-r border-slate-800 shadow-xl">
            {renderNavContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Top Header */}
        <header className="h-14 bg-canvas/95 backdrop-blur-md border-b border-border-subtle px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-xs sm:text-[13px] min-w-0">
              <span className="font-medium text-slate-400 truncate hidden sm:inline">
                {user?.tenantName}
              </span>
              <span className="text-stone-300 hidden sm:inline">/</span>
              <span className="font-semibold text-ink truncate">{activeNavLabel}</span>
              <span
                className={`hidden md:inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold tracking-wide uppercase ${NAV_ACCENTS[activeNav].badge}`}
              >
                {activeNav}
              </span>
              {breadcrumbTail && (
                <>
                  <span className="text-stone-300">/</span>
                  <span className="font-medium text-primary truncate">{breadcrumbTail}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Global Search */}
            <div ref={searchBoxRef} className="relative hidden md:block w-64 lg:w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder="Search people, departments... (/)"
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-surface-subtle border border-border-subtle rounded-lg text-ink placeholder:text-slate-400 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/15 focus:border-primary transition-all"
              />
              {searchOpen && searchQuery.trim() && (
                <div className="animate-dropdown-in absolute right-0 mt-1.5 w-80 bg-surface border border-border-subtle rounded-xl shadow-xl overflow-hidden z-40">
                  {searchResults.length === 0 ? (
                    <div className="px-4 py-3 text-xs text-ink-muted">
                      No matches found for "{searchQuery}"
                    </div>
                  ) : (
                    <div className="divide-y divide-stone-100 max-h-72 overflow-y-auto">
                      {searchResults.map((res) => (
                        <button
                          key={`${res.type}-${res.id}`}
                          type="button"
                          onClick={() => handleSearchResultClick(res)}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-orange-50/60 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-ink truncate">
                              {res.title}
                            </span>
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 shrink-0">
                              {res.type}
                            </span>
                          </div>
                          <p className="text-[11px] text-ink-muted truncate mt-0.5">
                            {res.subtitle}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Platform Super Admin Workspace Switcher */}
            {user?.isPlatformAdmin && availableTenants.length > 0 && (
              <div className="relative">
                <select
                  value={activeTenantOverride ?? user.tenantId}
                  onChange={(e) => setActiveTenantOverride(Number(e.target.value))}
                  aria-label="Switch workspace"
                  className="appearance-none pl-2.5 pr-7 py-1.5 text-xs font-medium bg-ink border border-slate-700 rounded-lg text-white focus:outline-none focus:border-primary-bright"
                >
                  {availableTenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.workspaceCode})
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-indigo-300 absolute right-2 top-2 pointer-events-none" />
              </div>
            )}

            {/* Help & Quick Reference */}
            <div ref={helpBoxRef} className="relative">
              <button
                type="button"
                onClick={() => setHelpOpen((o) => !o)}
                className="p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle transition-colors"
                aria-label="Help and support"
                title="Quick Help & Support"
              >
                <HelpCircle className="w-4 h-4" />
              </button>
              {helpOpen && (
                <div className="animate-dropdown-in absolute right-0 mt-1.5 w-72 bg-surface border border-border-subtle rounded-xl shadow-xl p-4 z-40 space-y-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-primary" />
                    <span className="text-xs font-semibold text-ink">
                      StrataHR Quick Guide
                    </span>
                  </div>
                  <div className="space-y-2 text-[11px] text-ink-muted">
                    <p>
                      <span className="font-semibold text-ink">Press /</span> anywhere to jump
                      to Global Search.
                    </p>
                    <p>
                      <span className="font-semibold text-ink">Tenant Scope:</span> Data is
                      isolated under{" "}
                      <span className="font-mono text-primary">{user?.workspaceCode}</span>.
                    </p>
                    <p>
                      <span className="font-semibold text-ink">API Docs:</span>{" "}
                      {hasPermission("settings", "read") ? (
                        <button
                          type="button"
                          onClick={() => {
                            setHelpOpen(false);
                            onNavigate("settings");
                          }}
                          className="text-primary font-medium hover:underline"
                        >
                          Open OpenAPI Reference
                        </button>
                      ) : (
                        "Contact your Organization Admin for API credentials."
                      )}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Notifications Center */}
            <div ref={notifBoxRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-primary text-white text-[10px] font-semibold flex items-center justify-center tabular-nums shadow-xs">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="animate-dropdown-in absolute right-0 mt-1.5 w-80 sm:w-96 bg-surface border border-border-subtle rounded-xl shadow-xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-orange-900/40 bg-gradient-to-r from-[#181210] to-[#2B170D] text-white flex items-center justify-between">
                    <span className="text-xs font-semibold">
                      Notifications ({unreadCount} unread)
                    </span>
                    <div className="flex items-center gap-3">
                      {"Notification" in window && Notification.permission === "default" && (
                        <button
                          type="button"
                          onClick={requestBrowserNotifications}
                          className="text-[11px] font-medium text-slate-300 hover:text-white"
                        >
                          Enable Push
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        className="text-[11px] font-medium text-orange-300 hover:underline"
                      >
                        Mark all read
                      </button>
                    </div>
                  </div>
                  <div className="divide-y divide-stone-100 max-h-80 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-ink-muted">
                        You are all caught up.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`px-4 py-3 flex items-start justify-between gap-3 transition-colors ${
                            n.isRead ? "bg-surface" : "bg-orange-50/45"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-ink truncate">
                              {n.title}
                            </p>
                            <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                              {n.message}
                            </p>
                            <p className="text-[10px] text-slate-400 mt-1 capitalize">
                              {n.category} · {new Date(n.createdAt).toLocaleDateString()}
                            </p>
                          </div>
                          {!n.isRead && (
                            <button
                              type="button"
                              onClick={() => markNotificationRead(n.id)}
                              className="p-1 text-primary hover:bg-orange-50 rounded-md shrink-0"
                              title="Mark as read"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile Dropdown */}
            <div ref={profileBoxRef} className="relative pl-1.5 border-l border-border-subtle">
              <button
                type="button"
                onClick={() => setProfileOpen((o) => !o)}
                className="flex items-center gap-2 p-1 rounded-lg hover:bg-surface-subtle transition-colors"
                aria-label="User profile menu"
              >
                <Avatar src={user?.avatarUrl} name={user?.fullName || "User"} size="sm" />
                <div className="hidden xl:block text-left pr-1">
                  <p className="text-xs font-semibold text-ink leading-none">
                    {user?.fullName}
                  </p>
                  <p className="text-[10px] text-ink-muted mt-0.5 leading-none">{user?.roleName}</p>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
              </button>

              {profileOpen && (
                <div className="animate-dropdown-in absolute right-0 mt-1.5 w-60 bg-surface border border-border-subtle rounded-xl shadow-xl overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-orange-900/40 bg-gradient-to-r from-[#181210] to-[#2B170D] text-white">
                    <p className="text-xs font-semibold">{user?.fullName}</p>
                    <p className="text-[11px] font-mono text-stone-300 truncate">{user?.email}</p>
                    <p className="text-[10px] font-medium text-orange-300 mt-1">
                      {user?.roleName} · {user?.workspaceCode}
                    </p>
                  </div>
                  <div className="p-1.5 space-y-0.5">
                    {hasPermission("ess", "read") && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          onNavigate("workspace");
                        }}
                        className="w-full text-left px-3 py-2 text-xs text-ink hover:bg-surface-subtle rounded-lg flex items-center gap-2"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-primary" />
                        My Workspace
                      </button>
                    )}
                    {hasPermission("settings", "read") && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          onNavigate("settings");
                        }}
                        className="w-full text-left px-3 py-2 text-xs text-ink hover:bg-surface-subtle rounded-lg flex items-center gap-2"
                      >
                        <Settings className="w-3.5 h-3.5 text-ink-muted" />
                        Reports & Settings
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        logout();
                      }}
                      className="w-full text-left px-3 py-2 text-xs text-rose-600 hover:bg-rose-50 rounded-lg flex items-center gap-2"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          <motion.div
            key={activeNav}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: prefersReducedMotion ? 0 : 0.2,
              ease: [0.16, 1, 0.3, 1],
            }}
          >
            {children}
          </motion.div>
        </main>
      </div>
    </div>
  );
};
