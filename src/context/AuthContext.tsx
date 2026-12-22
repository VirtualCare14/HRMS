import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import { io, type Socket } from "socket.io-client";
import { auth as firebaseAuth, googleAuthProvider } from "../lib/firebase.ts";

export type ModulePermission = {
  create: boolean;
  read: boolean;
  update: boolean;
  delete: boolean;
  approve?: boolean;
  reject?: boolean;
  export?: boolean;
};

export interface AuthUserContext {
  userId: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  tenantId: number;
  tenantName: string;
  workspaceCode: string;
  subdomain: string;
  roleId: number;
  roleName: string;
  roleSlug: string;
  isPlatformAdmin?: boolean;
  platformRole?: string | null;
  mustChangePassword?: boolean;
  permissions: Record<string, ModulePermission>;
  employeeId: number | null;
}

export interface TenantSummary {
  id: number;
  name: string;
  workspaceCode: string;
  subdomain: string;
  isDemo?: boolean;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  category: string;
  linkPath: string | null;
  isRead: boolean;
  createdAt: string;
}

interface AuthContextValue {
  user: AuthUserContext | null;
  availableTenants: TenantSummary[];
  activeTenantOverride: number | null;
  loading: boolean;
  notifications: NotificationItem[];
  unreadCount: number;
  setActiveTenantOverride: (tenantId: number | null) => void;
  getAccessToken: () => Promise<string | null>;
  apiFetch: <T = unknown>(url: string, options?: RequestInit) => Promise<T>;
  loginWithCredentials: (params: {
    loginMethod: "workspace_code" | "subdomain";
    workspaceCode?: string;
    subdomain?: string;
    identifier: string;
    password: string;
  }) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
  markNotificationRead: (id: number) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  hasPermission: (module: string, action?: keyof ModulePermission) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUserContext | null>(null);
  const [availableTenants, setAvailableTenants] = useState<TenantSummary[]>([]);
  const [activeTenantOverride, setActiveTenantOverride] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Tokens strictly held in memory (never localStorage)
  const tokenRef = useRef<string | null>(null);
  const refreshTokenRef = useRef<string | null>(null);
  const authModeRef = useRef<"jwt" | "firebase" | null>(null);
  const socketRef = useRef<Socket | null>(null);

  const getValidToken = useCallback(async (): Promise<string | null> => {
    if (authModeRef.current === "firebase" && firebaseAuth.currentUser) {
      const idToken = await firebaseAuth.currentUser.getIdToken();
      tokenRef.current = idToken;
      return idToken;
    }
    return tokenRef.current;
  }, []);

  const apiFetch = useCallback(
    async <T = unknown>(url: string, options: RequestInit = {}): Promise<T> => {
      const token = await getValidToken();
      const headers = new Headers(options.headers || {});
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }
      if (!headers.has("Content-Type") && options.body && !(options.body instanceof FormData)) {
        headers.set("Content-Type", "application/json");
      }
      if (activeTenantOverride) {
        headers.set("x-tenant-id", String(activeTenantOverride));
      }

      let res = await fetch(url, {
        ...options,
        credentials: options.credentials ?? "include",
        headers,
      });

      // Attempt refresh if JWT expired
      if (res.status === 401 && authModeRef.current === "jwt") {
        const refreshRes = await fetch("/api/auth/refresh", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            refreshTokenRef.current ? { refreshToken: refreshTokenRef.current } : {}
          ),
        });
        if (refreshRes.ok) {
          const data = (await refreshRes.json()) as { accessToken: string };
          tokenRef.current = data.accessToken;
          headers.set("Authorization", `Bearer ${data.accessToken}`);
          res = await fetch(url, {
            ...options,
            credentials: options.credentials ?? "include",
            headers,
          });
        } else {
          localStorage.removeItem("stratahr_has_session");
          authModeRef.current = null;
          tokenRef.current = null;
          refreshTokenRef.current = null;
          setUser(null);
        }
      }

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Request failed (${res.status})`);
      }

      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("text/csv")) {
        return (await res.text()) as unknown as T;
      }
      return (await res.json()) as T;
    },
    [activeTenantOverride, getValidToken]
  );

  const loadSessionContext = useCallback(async () => {
    try {
      const data = await apiFetch<{
        auth: AuthUserContext;
        availableTenants: TenantSummary[];
      }>("/api/auth/me");
      setUser(data.auth);
      setAvailableTenants(data.availableTenants || []);
    } catch {
      setUser(null);
      setAvailableTenants([]);
    }
  }, [apiFetch]);

  const refreshNotifications = useCallback(async () => {
    if (!tokenRef.current && !firebaseAuth.currentUser) return;
    try {
      const data = await apiFetch<{
        notifications: NotificationItem[];
        unreadCount: number;
      }>("/api/communication/notifications");
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
    } catch {
      // silent
    }
  }, [apiFetch]);

  // Restore JWT session via HttpOnly refresh cookie and listen to Firebase Auth state on mount
  useEffect(() => {
    let cancelled = false;
    let firebaseResolved = false;
    let jwtRestoreDone = false;

    const finishIfReady = () => {
      if (!cancelled && firebaseResolved && jwtRestoreDone) {
        setLoading(false);
      }
    };

    const restoreJwtSession = async () => {
      try {
        if (localStorage.getItem("stratahr_has_session") === "1") {
          const res = await fetch("/api/auth/refresh", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          });
          if (res.ok) {
            const data = (await res.json()) as { accessToken: string };
            if (!cancelled && data.accessToken) {
              authModeRef.current = "jwt";
              tokenRef.current = data.accessToken;
              await loadSessionContext();
              await refreshNotifications();
            }
          } else {
            localStorage.removeItem("stratahr_has_session");
          }
        }
      } catch {
        // Ignore transient network errors; user falls back to login screen
      } finally {
        jwtRestoreDone = true;
        finishIfReady();
      }
    };

    void restoreJwtSession();

    const unsub = onAuthStateChanged(firebaseAuth, async (fbUser) => {
      if (fbUser && authModeRef.current !== "jwt") {
        authModeRef.current = "firebase";
        tokenRef.current = await fbUser.getIdToken();
        await loadSessionContext();
      }
      firebaseResolved = true;
      finishIfReady();
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [loadSessionContext, refreshNotifications]);

  // Reload session & notifications when Super Admin switches tenant
  useEffect(() => {
    if (tokenRef.current || firebaseAuth.currentUser) {
      loadSessionContext().then(() => refreshNotifications());
    }
  }, [activeTenantOverride, loadSessionContext, refreshNotifications]);

  // Socket.IO live notification subscription (authenticated with verified token)
  const socketUserId = user?.userId ?? null;
  const socketTenantId = user?.tenantId ?? null;
  const socketMustChangePwd = Boolean(user?.mustChangePassword);
  const socketIsPlatformAdmin = Boolean(user?.isPlatformAdmin);

  useEffect(() => {
    if (!socketUserId || !socketTenantId || (socketMustChangePwd && !socketIsPlatformAdmin)) {
      if (socketRef.current) {
        socketRef.current.removeAllListeners();
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let activeSocket: Socket | null = null;
    let refreshAttempted = false;

    getValidToken().then((initialToken) => {
      if (cancelled || !initialToken) return;

      if (socketRef.current) {
        socketRef.current.removeAllListeners();
        socketRef.current.disconnect();
        socketRef.current = null;
      }

      const socket = io({
        path: "/socket.io",
        reconnectionAttempts: 5,
        auth: async (cb) => {
          const freshToken = await getValidToken();
          cb({
            token: freshToken || "",
            ...(activeTenantOverride ? { tenantId: activeTenantOverride } : {}),
          });
        },
      });
      activeSocket = socket;
      socketRef.current = socket;

      socket.on("connect", () => {
        refreshAttempted = false;
      });

      socket.on("connect_error", async (err) => {
        if (cancelled) return;
        const msg = err?.message || "Connection error";
        console.warn("Socket.IO connection error:", msg);

        const lower = msg.toLowerCase();
        const isPermanent =
          lower.includes("forbidden") ||
          lower.includes("deactivated") ||
          lower.includes("password change required");

        if (isPermanent) {
          socket.disconnect();
          return;
        }

        const isAuthFailure =
          lower.includes("unauthorized") ||
          lower.includes("expired") ||
          lower.includes("revoked");

        if (isAuthFailure) {
          if (
            !refreshAttempted &&
            authModeRef.current === "jwt" &&
            refreshTokenRef.current
          ) {
            refreshAttempted = true;
            try {
              const refreshRes = await fetch("/api/auth/refresh", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ refreshToken: refreshTokenRef.current }),
              });
              if (refreshRes.ok) {
                const data = (await refreshRes.json()) as { accessToken: string };
                tokenRef.current = data.accessToken;
                return;
              }
            } catch {
              // fall through to disconnect
            }
          }
          socket.disconnect();
        }
      });

      socket.on("notification:new", (item: NotificationItem) => {
        setNotifications((prev) => {
          if (prev.some((n) => n.id === item.id)) return prev;
          return [item, ...prev];
        });
        setUnreadCount((c) => c + 1);
        if (
          typeof window !== "undefined" &&
          "Notification" in window &&
          Notification.permission === "granted"
        ) {
          try {
            new Notification(item.title, { body: item.message });
          } catch {
            // ignore browser notification block
          }
        }
      });
    });

    return () => {
      cancelled = true;
      if (activeSocket) {
        activeSocket.removeAllListeners();
        activeSocket.disconnect();
      }
      socketRef.current = null;
    };
  }, [
    socketUserId,
    socketTenantId,
    socketMustChangePwd,
    socketIsPlatformAdmin,
    activeTenantOverride,
    getValidToken,
  ]);

  const loginWithCredentials = async (params: {
    loginMethod: "workspace_code" | "subdomain";
    workspaceCode?: string;
    subdomain?: string;
    identifier: string;
    password: string;
  }) => {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Sign in failed");
    }
    localStorage.setItem("stratahr_has_session", "1");
    authModeRef.current = "jwt";
    tokenRef.current = data.accessToken;
    refreshTokenRef.current = data.refreshToken;
    setActiveTenantOverride(null);
    await loadSessionContext();
    await refreshNotifications();
  };

  const loginWithGoogle = async () => {
    const cred = await signInWithPopup(firebaseAuth, googleAuthProvider);
    const idToken = await cred.user.getIdToken();
    authModeRef.current = "firebase";
    tokenRef.current = idToken;
    await fetch("/api/auth/google-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    }).catch(() => {});
    setActiveTenantOverride(null);
    await loadSessionContext();
    await refreshNotifications();
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    const res = await apiFetch<{
      ok: boolean;
      accessToken: string;
      refreshToken: string;
      mustChangePassword: boolean;
    }>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    tokenRef.current = res.accessToken;
    refreshTokenRef.current = res.refreshToken;
    await loadSessionContext();
    await refreshNotifications();
  };

  const logout = async () => {
    try {
      if (authModeRef.current === "jwt" && tokenRef.current) {
        await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
      }
      if (firebaseAuth.currentUser) {
        await signOut(firebaseAuth);
      }
    } finally {
      localStorage.removeItem("stratahr_has_session");
      authModeRef.current = null;
      tokenRef.current = null;
      refreshTokenRef.current = null;
      setActiveTenantOverride(null);
      setUser(null);
      setNotifications([]);
      setUnreadCount(0);
    }
  };

  const markNotificationRead = async (id: number) => {
    await apiFetch(`/api/communication/notifications/${id}/read`, { method: "POST" });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    setUnreadCount((c) => Math.max(0, c - 1));
  };

  const markAllNotificationsRead = async () => {
    await apiFetch("/api/communication/notifications/read-all", { method: "POST" });
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
  };

  const hasPermission = useCallback(
    (module: string, action: keyof ModulePermission = "read") => {
      if (!user) return false;
      if (user.isPlatformAdmin || user.roleSlug === "org_owner") return true;
      return Boolean(user.permissions?.[module]?.[action]);
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        availableTenants,
        activeTenantOverride,
        loading,
        notifications,
        unreadCount,
        setActiveTenantOverride,
        getAccessToken: getValidToken,
        apiFetch,
        loginWithCredentials,
        loginWithGoogle,
        changePassword,
        logout,
        markNotificationRead,
        markAllNotificationsRead,
        refreshNotifications,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
