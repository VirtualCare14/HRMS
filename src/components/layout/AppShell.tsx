import React, { useEffect, useRef, useState } from "react";
import {
  Bell,
  Briefcase,
  Building2,
  CalendarClock,
  CalendarOff,
  Check,
  ChevronDown,
  Clock,
  FolderKanban,
  HelpCircle,
  Home,
  LogOut,
  Megaphone,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Shield,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useAuth } from "../../context/AuthContext.tsx";
import { Avatar } from "../ui/Primitives.tsx";
import { CommandPalette } from "../ui/CommandPalette.tsx";

export type NavKey =
  | "overview"
  | "platform_orgs"
  | "employees"
  | "organization"
  | "attendance"
  | "shifts"
  | "leave"
  | "projects"
  | "workspace"
  | "manager"
  | "announcements"
  | "access"
  | "settings";

interface NavItem {
  key: NavKey;
  label: string;
  shortLabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  module: string;
  platformOnly?: boolean;
}

interface NavGroup {
  label?: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    items: [
      {
        key: "overview",
        label: "Home",
        shortLabel: "Home",
        icon: Home,
        module: "overview",
      },
      {
        key: "platform_orgs",
        label: "Companies",
        shortLabel: "Companies",
        icon: Building2,
        module: "overview",
        platformOnly: true,
      },
    ],
  },
  {
    label: "Self-Service",
    items: [
      {
        key: "workspace",
        label: "My HR",
        shortLabel: "My HR",
        icon: UserCheck,
        module: "ess",
      },
      {
        key: "manager",
        label: "My Team",
        shortLabel: "Team",
        icon: Briefcase,
        module: "mss",
      },
      {
        key: "announcements",
        label: "Announcements",
        shortLabel: "News",
        icon: Megaphone,
        module: "announcements",
      },
    ],
  },
  {
    label: "Time & Work",
    items: [
      {
        key: "attendance",
        label: "Attendance",
        shortLabel: "Time",
        icon: Clock,
        module: "attendance",
      },
      {
        key: "leave",
        label: "Leave",
        shortLabel: "Leave",
        icon: CalendarOff,
        module: "leave",
      },
      {
        key: "shifts",
        label: "Shifts",
        shortLabel: "Shifts",
        icon: CalendarClock,
        module: "shifts",
      },
      {
        key: "projects",
        label: "Projects",
        shortLabel: "Projects",
        icon: FolderKanban,
        module: "ess",
      },
    ],
  },
  {
    label: "People",
    items: [
      {
        key: "employees",
        label: "Employees",
        shortLabel: "People",
        icon: Users,
        module: "employees",
      },
      {
        key: "organization",
        label: "Company Setup",
        shortLabel: "Setup",
        icon: Building2,
        module: "organization",
      },
    ],
  },
  {
    label: "Admin",
    items: [
      {
        key: "access",
        label: "Roles & Access",
        shortLabel: "Access",
        icon: Shield,
        module: "roles",
      },
      {
        key: "settings",
        label: "Settings",
        shortLabel: "Settings",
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
    availableBranches,
    activeTenantOverride,
    activeBranchOverride,
    setActiveTenantOverride,
    setActiveBranchOverride,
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
  const [paletteOpen, setPaletteOpen] = useState(false);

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
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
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

  const isPlatformMode =
    Boolean(user?.isPlatformAdmin) &&
    (activeTenantOverride === null || user?.workspaceCode === "ORANGE_VIRTUAL");

  const isNavItemVisible = (item: NavItem) => {
    if (isPlatformMode) {
      return item.key === "overview" || item.key === "platform_orgs";
    }
    return item.platformOnly ? Boolean(user?.isPlatformAdmin) : hasPermission(item.module, "read");
  };

  const allFlatItems = NAV_GROUPS.flatMap((g) => g.items);
  const permittedNavItems = allFlatItems
    .filter(isNavItemVisible)
    .map((item) => ({ key: item.key, label: item.label }));

  const activeNavLabel = allFlatItems.find((i) => i.key === activeNav)?.label || "Home";

  // Thumb-friendly bottom tabs for mobile (at most 4 primary items + More button)
  const mobileQuickKeys: NavKey[] = isPlatformMode
    ? ["overview", "platform_orgs"]
    : ["overview", "workspace", "attendance", "leave"];
  const mobileBottomItems = mobileQuickKeys
    .map((key) => allFlatItems.find((item) => item.key === key))
    .filter((item): item is NavItem => Boolean(item && isNavItemVisible(item)));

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
    <div className="flex flex-col h-full bg-surface text-ink">
      {/* Brand Header */}
      <div className="h-14 px-3.5 border-b border-border-subtle flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-primary text-white flex items-center justify-center font-bold text-sm shrink-0">
            S
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <span className="block text-sm font-bold tracking-tight text-ink truncate">
                StrataHR
              </span>
              <span className="block text-[11px] text-ink-muted truncate">
                {user?.tenantName}
              </span>
            </div>
          )}
        </div>
        {!isMobile ? (
          <button
            type="button"
            onClick={toggleCollapsed}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle transition-colors shrink-0"
            title={collapsed ? "Expand menu" : "Collapse menu"}
            aria-label={collapsed ? "Expand menu" : "Collapse menu"}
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
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle"
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Navigation Links */}
      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        {NAV_GROUPS.map((group, groupIdx) => {
          const permittedItems = group.items.filter(isNavItemVisible);
          if (permittedItems.length === 0) return null;
          return (
            <div key={group.label ?? `group-${groupIdx}`}>
              {group.label && (!collapsed || isMobile) && (
                <div className="px-2.5 mb-1.5 text-[11px] font-semibold text-gray-500">
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {permittedItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeNav === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => {
                        onNavigate(item.key);
                        if (isMobile) setMobileMenuOpen(false);
                      }}
                      title={collapsed && !isMobile ? item.label : undefined}
                      className={`group w-full flex items-center gap-2.5 px-2.5 py-2.5 sm:py-2 rounded-lg text-sm transition-colors whitespace-nowrap min-h-[40px] sm:min-h-[38px] ${
                        isActive
                          ? "bg-orange-50 text-orange-700 font-semibold"
                          : "text-ink-muted font-medium hover:text-ink hover:bg-surface-subtle"
                      }`}
                    >
                      <Icon
                        className={`w-[18px] h-[18px] shrink-0 transition-colors ${
                          isActive ? "text-primary" : "text-gray-400 group-hover:text-gray-600"
                        }`}
                        aria-hidden="true"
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

      {/* Bottom User Tile */}
      <div className="p-3 border-t border-border-subtle shrink-0 bg-surface">
        {!collapsed || isMobile ? (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar src={user?.avatarUrl} name={user?.fullName || "User"} size="sm" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink truncate">{user?.fullName}</p>
                <p className="text-[11px] text-ink-muted truncate">{user?.roleName}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="p-2 rounded-lg text-ink-muted hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={logout}
            className="w-full flex justify-center p-2 rounded-lg text-ink-muted hover:text-rose-600 hover:bg-rose-50 transition-colors"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-canvas flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-ink focus:text-white focus:text-sm focus:font-medium focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col border-r border-border-subtle shrink-0 transition-all duration-150 ${
          collapsed ? "w-[64px]" : "w-[236px]"
        }`}
      >
        {renderNavContent(false)}
      </aside>

      {/* Mobile Full Menu Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-gray-900/45 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-surface h-full border-r border-border-subtle shadow-xl">
            {renderNavContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Single-Row Top Header */}
        <header className="h-14 bg-surface/95 backdrop-blur-md border-b border-border-subtle px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden min-w-[40px] min-h-[40px] -ml-2 flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-medium text-ink-muted truncate hidden sm:inline">
                {user?.tenantName}
              </span>
              <span className="text-gray-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-ink truncate">{activeNavLabel}</span>
              {breadcrumbTail && (
                <>
                  <span className="text-gray-300" aria-hidden="true">
                    /
                  </span>
                  <span className="font-medium text-primary truncate">{breadcrumbTail}</span>
                </>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Simple Search */}
            <div ref={searchBoxRef} className="relative hidden md:block w-60 lg:w-64">
              <Search
                className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder="Search people or teams..."
                aria-label="Search people or teams"
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-surface-subtle border border-transparent rounded-lg text-ink placeholder:text-gray-500 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors min-h-[36px]"
              />
              {searchOpen && searchQuery.trim() && (
                <div className="animate-dropdown-in absolute right-0 mt-1.5 w-80 bg-surface border border-border-subtle rounded-xl shadow-lg overflow-hidden z-40">
                  {searchResults.length === 0 ? (
                    <div className="px-4 py-4 text-sm text-ink-muted">
                      No results for "{searchQuery}". Try searching a name or department.
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-100 max-h-72 overflow-y-auto">
                      {searchResults.map((res) => (
                        <button
                          key={`${res.type}-${res.id}`}
                          type="button"
                          onClick={() => handleSearchResultClick(res)}
                          className="w-full text-left px-4 py-3 hover:bg-surface-subtle transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-ink truncate">
                              {res.title}
                            </span>
                            <span className="text-xs text-ink-muted capitalize shrink-0">
                              {res.type}
                            </span>
                          </div>
                          <p className="text-xs text-ink-muted truncate mt-0.5">{res.subtitle}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Branch Switcher */}
            {!isPlatformMode &&
              availableBranches.length > 0 &&
              (!user?.isBranchScoped || availableBranches.length > 1) && (
                <div className="relative hidden sm:block">
                  <select
                    value={activeBranchOverride ?? ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      setActiveBranchOverride(val ? Number(val) : null);
                    }}
                    aria-label="Filter by branch"
                    className="appearance-none pl-3 pr-8 py-1.5 text-sm font-medium bg-surface border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary max-w-[180px] truncate min-h-[36px]"
                  >
                    <option value="">
                      {user?.isBranchScoped ? "All My Branches" : "All Branches"}
                    </option>
                    {availableBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="w-4 h-4 text-gray-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                </div>
              )}

            {/* Assigned Branch Label (Single-Branch Manager) */}
            {!isPlatformMode && user?.isBranchScoped && availableBranches.length === 1 && (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-ink-muted">
                <Building2 className="w-3.5 h-3.5 text-gray-400 shrink-0" aria-hidden="true" />
                <span className="truncate max-w-[140px]">{availableBranches[0].name}</span>
              </span>
            )}

            {/* Super Admin Company Switcher */}
            {user?.isPlatformAdmin && availableTenants.length > 0 && (
              <div className="relative">
                <select
                  value={activeTenantOverride ?? user.tenantId}
                  onChange={(e) => {
                    const nextId = Number(e.target.value);
                    const picked = availableTenants.find((t) => t.id === nextId);
                    if (picked?.workspaceCode === "ORANGE_VIRTUAL") {
                      setActiveTenantOverride(null);
                      if (activeNav !== "overview" && activeNav !== "platform_orgs") {
                        onNavigate("overview");
                      }
                    } else {
                      setActiveTenantOverride(nextId);
                    }
                  }}
                  aria-label="Switch company"
                  className="appearance-none pl-3 pr-8 py-1.5 text-sm font-medium bg-surface-subtle border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary max-w-[180px] truncate min-h-[36px]"
                >
                  {availableTenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.status === "suspended" ? " (Paused)" : ""}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="w-4 h-4 text-gray-500 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>
            )}

            {/* Quick Help */}
            <div ref={helpBoxRef} className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setHelpOpen((o) => !o)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle transition-colors"
                aria-label="Quick help"
                title="Quick help"
              >
                <HelpCircle className="w-[18px] h-[18px]" />
              </button>
              {helpOpen && (
                <div className="animate-dropdown-in absolute right-0 mt-1.5 w-72 bg-surface border border-border-subtle rounded-xl shadow-lg p-4 z-40 space-y-3">
                  <p className="text-sm font-semibold text-ink">Quick tips</p>
                  <div className="space-y-2 text-xs text-ink-muted leading-relaxed">
                    <p>
                      Use <strong className="text-ink">My HR</strong> to check in, apply for leave,
                      view documents, and raise requests.
                    </p>
                    <p>
                      Use the <strong className="text-ink">Search bar</strong> above (or press{" "}
                      <kbd className="px-1.5 py-0.5 rounded bg-surface-subtle border border-border-subtle text-ink font-mono">
                        /
                      </kbd>
                      ) to quickly find any person or page.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setHelpOpen(false);
                        setPaletteOpen(true);
                      }}
                      className="text-primary font-medium hover:underline"
                    >
                      Open quick jump menu
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Notifications */}
            <div ref={notifBoxRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle transition-colors"
                aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
              >
                <Bell className="w-[18px] h-[18px]" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-primary text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="animate-dropdown-in fixed sm:absolute right-3 sm:right-0 left-3 sm:left-auto top-16 sm:top-auto sm:mt-1.5 sm:w-96 bg-surface border border-border-subtle rounded-xl shadow-lg z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-border-subtle bg-surface flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-ink">
                      Notifications
                      {unreadCount > 0 ? ` (${unreadCount} new)` : ""}
                    </span>
                    <div className="flex items-center gap-3">
                      {"Notification" in window && Notification.permission === "default" && (
                        <button
                          type="button"
                          onClick={requestBrowserNotifications}
                          className="text-xs font-medium text-ink-muted hover:text-ink"
                        >
                          Allow alerts
                        </button>
                      )}
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllNotificationsRead}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="divide-y divide-gray-100 max-h-80 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <div className="px-4 py-10 text-center text-sm text-ink-muted">
                        You're all caught up. New updates will show up here.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`px-4 py-3.5 flex items-start justify-between gap-3 ${
                            n.isRead ? "bg-surface" : "bg-orange-50/40"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-ink truncate">{n.title}</p>
                            <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                              {n.message}
                            </p>
                            <p className="text-[11px] text-gray-400 mt-1 capitalize">
                              {n.category} · {new Date(n.createdAt).toLocaleDateString()}
                            </p>
                          </div>
                          {!n.isRead && (
                            <button
                              type="button"
                              onClick={() => markNotificationRead(n.id)}
                              className="p-1.5 text-primary hover:bg-orange-50 rounded-lg shrink-0"
                              title="Mark as read"
                              aria-label="Mark notification as read"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Menu */}
            <div ref={profileBoxRef} className="relative pl-1.5 border-l border-border-subtle">
              <button
                type="button"
                onClick={() => setProfileOpen((o) => !o)}
                className="flex items-center gap-2 p-1 rounded-lg hover:bg-surface-subtle transition-colors"
                aria-label="Account menu"
              >
                <Avatar src={user?.avatarUrl} name={user?.fullName || "User"} size="sm" />
                <div className="hidden xl:block text-left pr-0.5">
                  <p className="text-xs font-semibold text-ink leading-tight">{user?.fullName}</p>
                  <p className="text-[11px] text-ink-muted leading-tight">{user?.roleName}</p>
                </div>
                <ChevronDown
                  className="w-3.5 h-3.5 text-gray-400 hidden sm:block"
                  aria-hidden="true"
                />
              </button>

              {profileOpen && (
                <div className="animate-dropdown-in absolute right-0 mt-1.5 w-60 bg-surface border border-border-subtle rounded-xl shadow-lg overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-border-subtle">
                    <p className="text-sm font-semibold text-ink truncate">{user?.fullName}</p>
                    <p className="text-xs text-ink-muted truncate">{user?.email}</p>
                    <p className="text-[11px] text-gray-500 mt-1">
                      {user?.roleName} · {user?.tenantName}
                    </p>
                  </div>
                  <div className="p-1.5 space-y-0.5">
                    {!isPlatformMode && hasPermission("ess", "read") && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          onNavigate("workspace");
                        }}
                        className="w-full text-left px-3 py-2 text-sm text-ink hover:bg-surface-subtle rounded-lg flex items-center gap-2.5"
                      >
                        <UserCheck className="w-4 h-4 text-ink-muted" />
                        My HR
                      </button>
                    )}
                    {!isPlatformMode && hasPermission("settings", "read") && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          onNavigate("settings");
                        }}
                        className="w-full text-left px-3 py-2 text-sm text-ink hover:bg-surface-subtle rounded-lg flex items-center gap-2.5"
                      >
                        <Settings className="w-4 h-4 text-ink-muted" />
                        Settings & Reports
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        logout();
                      }}
                      className="w-full text-left px-3 py-2 text-sm text-rose-600 hover:bg-rose-50 rounded-lg flex items-center gap-2.5"
                    >
                      <LogOut className="w-4 h-4" />
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Super Admin Acting-On-Behalf Banner */}
        {user?.isPlatformAdmin &&
          activeTenantOverride !== null &&
          user.workspaceCode !== "ORANGE_VIRTUAL" && (
            <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-amber-900">
                Viewing company: <strong>{user.tenantName}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveTenantOverride(null);
                  onNavigate("platform_orgs");
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-900 text-white text-xs font-medium hover:bg-amber-950 transition-colors whitespace-nowrap"
              >
                Back to Companies
              </button>
            </div>
          )}

        {/* Active Branch Scope Banner */}
        {!isPlatformMode &&
          activeBranchOverride !== null &&
          !user?.isBranchScoped &&
          (() => {
            const activeBranch = availableBranches.find((b) => b.id === activeBranchOverride);
            if (!activeBranch) return null;
            return (
              <div className="bg-orange-50 border-b border-orange-200 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-orange-950 inline-flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  Showing data for <strong>{activeBranch.name}</strong> branch only
                </span>
                <button
                  type="button"
                  onClick={() => setActiveBranchOverride(null)}
                  className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-medium hover:bg-primary-hover transition-colors whitespace-nowrap"
                >
                  Show All Branches
                </button>
              </div>
            );
          })()}

        {/* Main Viewport */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 p-4 sm:p-6 pb-24 lg:pb-8 max-w-[1360px] w-full mx-auto focus:outline-none"
        >
          <motion.div
            key={`${activeNav}-${activeTenantOverride ?? "own"}-${activeBranchOverride ?? "all"}`}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: prefersReducedMotion ? 0 : 0.16,
              ease: [0.16, 1, 0.3, 1],
            }}
          >
            {children}
          </motion.div>
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (Thumb-friendly, compact 56px height) */}
      <nav
        aria-label="Quick navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-surface/95 backdrop-blur-md border-t border-border-subtle pb-safe"
      >
        <div
          className="grid items-center h-14"
          style={{
            gridTemplateColumns: `repeat(${mobileBottomItems.length + 1}, minmax(0, 1fr))`,
          }}
        >
          {mobileBottomItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={isActive ? "page" : undefined}
                onClick={() => onNavigate(item.key)}
                className={`flex flex-col items-center justify-center gap-0.5 h-full min-h-[44px] text-[11px] font-medium transition-colors ${
                  isActive ? "text-primary" : "text-ink-muted hover:text-ink"
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="truncate max-w-full px-1">{item.shortLabel || item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 h-full min-h-[44px] text-[11px] font-medium text-ink-muted hover:text-ink transition-colors"
            aria-label="More pages"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
            <span>More</span>
          </button>
        </div>
      </nav>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        navItems={permittedNavItems}
        onNavigate={onNavigate}
        apiFetch={apiFetch}
      />
    </div>
  );
};
