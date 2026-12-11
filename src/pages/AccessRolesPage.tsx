import React, { useCallback, useEffect, useState } from "react";
import { Activity, Check, Download, KeyRound, Plus, Shield, ShieldCheck, UserCheck, UserX, Users, X } from "lucide-react";
import { useAuth, type ModulePermission } from "../context/AuthContext.tsx";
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
  tableRowClass,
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

export const AccessRolesPage: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  const { apiFetch, hasPermission, user: currentUser } = useAuth();
  const [tab, setTab] = useState<"users" | "roles" | "audit">("users");
  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [modules, setModules] = useState<Array<{ key: string; label: string }>>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loginHistory, setLoginHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [userOpen, setUserOpen] = useState(false);
  const [userForm, setUserForm] = useState({
    fullName: "",
    email: "",
    mobile: "",
    roleId: "",
    password: "",
  });

  const [roleOpen, setRoleOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<any>(null);
  const [roleForm, setRoleForm] = useState<{
    name: string;
    description: string;
    permissions: Record<string, ModulePermission>;
  }>({ name: "", description: "", permissions: {} });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, rRes, sRes, aRes, lRes] = await Promise.all([
        apiFetch<any>("/api/access/users"),
        apiFetch<any>("/api/access/roles"),
        apiFetch<any>("/api/access/sessions"),
        apiFetch<any>("/api/access/audit-logs"),
        apiFetch<any>("/api/access/login-history"),
      ]);
      setUsers(uRes.users || []);
      setRoles(rRes.roles || []);
      setModules(rRes.modules || []);
      setSessions(sRes.sessions || []);
      setAuditLogs(aRes.logs || []);
      setLoginHistory(lRes.history || []);
      if (rRes.roles?.length && !userForm.roleId) {
        setUserForm((f) => ({ ...f, roleId: String(rRes.roles[rRes.roles.length - 1].id) }));
      }
    } catch (err: any) {
      onNotify(err.message || "Failed to load access control", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify, userForm.roleId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/access/users", {
        method: "POST",
        body: JSON.stringify({ ...userForm, roleId: Number(userForm.roleId) }),
      });
      onNotify("User account created");
      setUserOpen(false);
      setUserForm({
        fullName: "",
        email: "",
        mobile: "",
        roleId: String(roles[0]?.id || ""),
        password: "",
      });
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to create user", "err");
    }
  };

  const toggleUserActive = async (u: any) => {
    try {
      await apiFetch(`/api/access/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      onNotify(u.isActive ? "User deactivated & sessions revoked" : "User activated");
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to update user", "err");
    }
  };

  const resetUserPassword = async (u: any) => {
    try {
      await apiFetch(`/api/access/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ newPassword: "TempPassword@2026" }),
      });
      onNotify(`Password reset to TempPassword@2026 for ${u.email}`);
    } catch (err: any) {
      onNotify(err.message || "Password reset failed", "err");
    }
  };

  const revokeSession = async (id: number) => {
    try {
      await apiFetch(`/api/access/sessions/${id}/revoke`, { method: "POST" });
      onNotify("Session revoked");
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to revoke session", "err");
    }
  };

  const openRoleEditor = (role?: any) => {
    permSelection.clearSelection();
    if (role) {
      setEditingRole(role);
      setRoleForm({
        name: role.name,
        description: role.description || "",
        permissions: role.permissions,
      });
    } else {
      setEditingRole(null);
      const emptyPerms: Record<string, ModulePermission> = {};
      for (const m of modules) {
        emptyPerms[m.key] = {
          create: false,
          read: true,
          update: false,
          delete: false,
          approve: false,
          reject: false,
          export: false,
        };
      }
      setRoleForm({ name: "", description: "", permissions: emptyPerms });
    }
    setRoleOpen(true);
  };

  const toggleRolePerm = (modKey: string, action: keyof ModulePermission) => {
    setRoleForm((prev) => ({
      ...prev,
      permissions: {
        ...prev.permissions,
        [modKey]: {
          ...(prev.permissions[modKey] || {
            create: false,
            read: false,
            update: false,
            delete: false,
          }),
          [action]: !prev.permissions[modKey]?.[action],
        },
      },
    }));
  };

  const saveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingRole) {
        await apiFetch(`/api/access/roles/${editingRole.id}`, {
          method: "PUT",
          body: JSON.stringify(roleForm),
        });
        onNotify("Role permissions updated");
      } else {
        await apiFetch("/api/access/roles", {
          method: "POST",
          body: JSON.stringify(roleForm),
        });
        onNotify("Custom role created");
      }
      setRoleOpen(false);
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to save role", "err");
    }
  };

  const visibleSessions = sessions.slice(0, 8);

  const userSelection = useTableSelection<number>(users.map((u) => u.id));
  const sessionSelection = useTableSelection<number>(visibleSessions.map((s) => s.id));
  const permSelection = useTableSelection<string>(modules.map((m) => m.key));

  const selectedInactiveUsers = users.filter(
    (u) => userSelection.selectedSet.has(u.id) && !u.isActive
  );
  const selectedActiveUsers = users.filter(
    (u) => userSelection.selectedSet.has(u.id) && u.isActive && u.id !== currentUser?.userId
  );
  const selectedActiveSessions = visibleSessions.filter(
    (s) => sessionSelection.selectedSet.has(s.id) && !s.revokedAt
  );

  const handleBulkUserActive = async (isActive: boolean) => {
    const targets = isActive ? selectedInactiveUsers : selectedActiveUsers;
    if (targets.length === 0) return;
    try {
      await Promise.all(
        targets.map((u) =>
          apiFetch(`/api/access/users/${u.id}`, {
            method: "PATCH",
            body: JSON.stringify({ isActive }),
          })
        )
      );
      onNotify(
        isActive
          ? `${targets.length} user account(s) activated`
          : `${targets.length} user account(s) deactivated & sessions revoked`
      );
      userSelection.clearSelection();
      load();
    } catch (err: any) {
      onNotify(err.message || "Bulk user update failed", "err");
    }
  };

  const handleBulkRevokeSessions = async () => {
    if (selectedActiveSessions.length === 0) return;
    try {
      await Promise.all(
        selectedActiveSessions.map((s) =>
          apiFetch(`/api/access/sessions/${s.id}/revoke`, { method: "POST" })
        )
      );
      onNotify(`${selectedActiveSessions.length} session(s) revoked`);
      sessionSelection.clearSelection();
      load();
    } catch (err: any) {
      onNotify(err.message || "Bulk revoke failed", "err");
    }
  };

  const applyBulkPermissions = (mode: "read" | "full" | "clear") => {
    if (permSelection.selectedIds.length === 0) return;
    const template: ModulePermission =
      mode === "full"
        ? { create: true, read: true, update: true, delete: true, approve: true, export: true }
        : mode === "read"
          ? { create: false, read: true, update: false, delete: false, approve: false, export: false }
          : { create: false, read: false, update: false, delete: false, approve: false, export: false };

    setRoleForm((prev) => {
      const nextPerms = { ...prev.permissions };
      for (const modKey of permSelection.selectedIds) {
        nextPerms[modKey] = { ...(nextPerms[modKey] || {}), ...template };
      }
      return { ...prev, permissions: nextPerms };
    });
  };

  if (loading) return <TableSkeleton rows={7} cols={5} />;

  const roleMap = Object.fromEntries(roles.map((r) => [r.id, r.name]));
  const activeSessionsCount = sessions.filter((s) => !s.revokedAt).length;

  return (
    <div className="space-y-5">
      {/* Zero-Trust Security Vault Header */}
      <div className="relative overflow-hidden bg-zinc-950 bg-vault-mesh text-white border border-zinc-800 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_14px_34px_-12px_rgba(9,9,11,0.65)]">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 font-mono text-[10px] font-bold uppercase tracking-widest text-emerald-300">
              <ShieldCheck className="w-3 h-3" />
              RBAC Enforced · Security Vault
            </span>
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight mt-2">
            Access, Roles & Audit
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            Tenant-scoped RBAC permissions, user lifecycle, active sessions, and immutable audit
            trail
          </p>
        </div>
        <div className="flex items-center gap-2">
          {tab === "roles" && hasPermission("roles", "create") && (
            <button
              type="button"
              onClick={() => openRoleEditor()}
              className="btn-shine px-4 py-2 text-xs font-semibold text-zinc-950 bg-gradient-to-r from-emerald-400 to-teal-300 hover:brightness-105 rounded-xl shadow-[0_6px_18px_-4px_rgba(52,211,153,0.45),inset_0_1px_0_rgba(255,255,255,0.55)] hover:-translate-y-0.5 transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Create Custom Role
            </button>
          )}
          {tab === "users" && hasPermission("roles", "create") && (
            <button
              type="button"
              onClick={() => setUserOpen(true)}
              className="btn-shine px-4 py-2 text-xs font-semibold text-zinc-950 bg-gradient-to-r from-emerald-400 to-teal-300 hover:brightness-105 rounded-xl shadow-[0_6px_18px_-4px_rgba(52,211,153,0.45),inset_0_1px_0_rgba(255,255,255,0.55)] hover:-translate-y-0.5 transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Provision User
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="Provisioned Users"
          value={users.length}
          subtitle={`${users.filter((u) => u.isActive).length} active accounts`}
          icon={Users}
          tone="indigo"
        />
        <KpiCard
          label="Configured Roles"
          value={roles.length}
          subtitle="Granular RBAC policies"
          icon={ShieldCheck}
          tone="teal"
        />
        <KpiCard
          label="Active Sessions"
          value={activeSessionsCount}
          subtitle={`${auditLogs.length} recent audit events`}
          icon={Activity}
          tone="blue"
        />
      </div>

      <SectionTabs
        tabs={[
          { key: "users", label: "Users & Sessions", count: users.length },
          { key: "roles", label: "Roles & Permission Matrix", count: roles.length },
          { key: "audit", label: "Audit Logs & Login History", count: auditLogs.length },
        ]}
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
      />

      {tab === "users" && (
        <div className="space-y-5">
          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <div className="flex items-center gap-2.5">
                <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                  Provisioned User Accounts
                </h2>
                <span className="text-[11px] font-semibold text-primary bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-md tabular-nums">
                  {users.length} users
                </span>
              </div>
            </div>
            <TableSelectionToolbar
              selectedCount={userSelection.selectedCount}
              totalCount={users.length}
              onSelectAll={userSelection.selectAll}
              onClear={userSelection.clearSelection}
              actions={[
                ...(hasPermission("roles", "update")
                  ? [
                    {
                      label: `Activate${selectedInactiveUsers.length ? ` (${selectedInactiveUsers.length})` : ""
                        }`,
                      icon: UserCheck,
                      tone: "emerald" as const,
                      disabled: selectedInactiveUsers.length === 0,
                      onClick: () => handleBulkUserActive(true),
                    },
                    {
                      label: `Deactivate${selectedActiveUsers.length ? ` (${selectedActiveUsers.length})` : ""
                        }`,
                      icon: UserX,
                      tone: "rose" as const,
                      disabled: selectedActiveUsers.length === 0,
                      onClick: () => handleBulkUserActive(false),
                    },
                  ]
                  : []),
                {
                  label: "Export CSV",
                  icon: Download,
                  tone: "neutral",
                  onClick: () => {
                    const rows = users.filter((u) => userSelection.selectedSet.has(u.id));
                    exportRowsToCsv(
                      "provisioned-users-selected.csv",
                      ["Full Name", "Email", "Role", "Status", "Last Login"],
                      rows.map((u) => [
                        u.fullName,
                        u.email,
                        roleMap[u.roleId] || "Role",
                        u.isActive ? "Active" : "Inactive",
                        u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : "Never",
                      ])
                    );
                    onNotify(`Exported ${rows.length} user account(s)`);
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
                        checked={userSelection.allSelected}
                        indeterminate={userSelection.someSelected}
                        onChange={userSelection.toggleAll}
                        ariaLabel="Select all user accounts"
                      />
                    </th>
                    <th className="py-3.5 px-4">User</th>
                    <th className="py-3.5 px-4">Role</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4">Last Login</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {users.map((u) => {
                    const selected = userSelection.isSelected(u.id);
                    return (
                      <tr key={u.id} className={getTableRowClass(selected)}>
                        <td className="py-3.5 pl-5 pr-2 w-11">
                          <TableRowCheckbox
                            checked={selected}
                            onChange={() => userSelection.toggleRow(u.id)}
                            ariaLabel={`Select ${u.fullName}`}
                          />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <Avatar src={u.avatarUrl} name={u.fullName} size="sm" />
                            <div>
                              <p className="font-semibold text-ink">{u.fullName}</p>
                              <p className="text-xs font-mono text-ink-muted">{u.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-medium text-ink">
                          {roleMap[u.roleId] || "Role"}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusText status={u.isActive ? "active" : "inactive"} />
                        </td>
                        <td className="py-3.5 px-4 font-mono text-ink-muted tabular-nums">
                          {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "Never"}
                        </td>
                        <td className="py-3.5 px-5 text-right space-x-3">
                          {hasPermission("roles", "update") && (
                            <>
                              <button
                                type="button"
                                onClick={() => resetUserPassword(u)}
                                className="text-xs font-medium text-ink-muted hover:text-primary inline-flex items-center gap-1 transition-colors"
                              >
                                <KeyRound className="w-3.5 h-3.5" /> Reset Password
                              </button>
                              <button
                                type="button"
                                disabled={u.isActive && u.id === currentUser?.userId}
                                title={
                                  u.isActive && u.id === currentUser?.userId
                                    ? "You cannot deactivate your own active session"
                                    : undefined
                                }
                                onClick={() => toggleUserActive(u)}
                                className={`text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed ${u.isActive ? "text-rose-600" : "text-emerald-600"
                                  } hover:underline`}
                              >
                                {u.isActive ? "Deactivate" : "Activate"}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <div className="flex items-center gap-2.5">
                <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                  Active & Recent Sessions
                </h2>
                <span className="text-[11px] font-semibold text-teal-700 bg-teal-50 border border-teal-200/80 px-2 py-0.5 rounded-md tabular-nums">
                  {activeSessionsCount} active
                </span>
              </div>
            </div>
            <TableSelectionToolbar
              selectedCount={sessionSelection.selectedCount}
              totalCount={visibleSessions.length}
              onSelectAll={sessionSelection.selectAll}
              onClear={sessionSelection.clearSelection}
              actions={[
                ...(hasPermission("roles", "update")
                  ? [
                    {
                      label: `Revoke Selected${selectedActiveSessions.length ? ` (${selectedActiveSessions.length})` : ""
                        }`,
                      icon: X,
                      tone: "rose" as const,
                      disabled: selectedActiveSessions.length === 0,
                      onClick: handleBulkRevokeSessions,
                    },
                  ]
                  : []),
                {
                  label: "Export CSV",
                  icon: Download,
                  tone: "neutral",
                  onClick: () => {
                    const rows = visibleSessions.filter((s) =>
                      sessionSelection.selectedSet.has(s.id)
                    );
                    exportRowsToCsv(
                      "sessions-selected.csv",
                      ["User ID", "Device", "IP Address", "State"],
                      rows.map((s) => [
                        `#${s.userId}`,
                        s.deviceInfo,
                        s.ipAddress,
                        s.revokedAt ? "Revoked" : "Active",
                      ])
                    );
                    onNotify(`Exported ${rows.length} session(s)`);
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
                        checked={sessionSelection.allSelected}
                        indeterminate={sessionSelection.someSelected}
                        onChange={sessionSelection.toggleAll}
                        ariaLabel="Select all sessions"
                      />
                    </th>
                    <th className="py-3.5 px-4">User ID</th>
                    <th className="py-3.5 px-4">Device</th>
                    <th className="py-3.5 px-4">IP Address</th>
                    <th className="py-3.5 px-4">State</th>
                    <th className="py-3.5 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {visibleSessions.map((s) => {
                    const selected = sessionSelection.isSelected(s.id);
                    return (
                      <tr key={s.id} className={getTableRowClass(selected)}>
                        <td className="py-3.5 pl-5 pr-2 w-11">
                          <TableRowCheckbox
                            checked={selected}
                            onChange={() => sessionSelection.toggleRow(s.id)}
                            ariaLabel={`Select session #${s.id}`}
                          />
                        </td>
                        <td className="py-3.5 px-4 font-mono text-ink">#{s.userId}</td>
                        <td className="py-3.5 px-4 text-ink-muted max-w-xs truncate">
                          {s.deviceInfo}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-ink-muted">{s.ipAddress}</td>
                        <td className="py-3.5 px-4">
                          <StatusText
                            status={s.revokedAt ? "inactive" : "active"}
                            label={s.revokedAt ? "Revoked" : "Active"}
                          />
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          {!s.revokedAt && hasPermission("roles", "update") && (
                            <button
                              type="button"
                              onClick={() => revokeSession(s.id)}
                              className="text-xs font-semibold text-rose-600 hover:underline"
                            >
                              Revoke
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
        </div>
      )}

      {tab === "roles" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {roles.map((r) => {
            const enabledModules = Object.values(r.permissions || {}).filter(
              (p: any) => p?.read
            ).length;
            return (
              <div
                key={r.id}
                className="bg-surface border border-border-subtle rounded-2xl p-5 flex flex-col justify-between shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-indigo-300 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200/80 flex items-center justify-center">
                        <Shield className="w-4 h-4 text-primary" />
                      </div>
                      <h3 className="text-sm font-semibold text-ink">{r.name}</h3>
                    </div>
                    <span className="text-[11px] font-medium text-ink-muted">
                      {r.isSystem ? "Default" : "Custom"}
                    </span>
                  </div>
                  <p className="text-xs text-ink-muted mt-2.5 leading-relaxed">{r.description}</p>
                  <p className="text-[11px] font-semibold text-primary mt-2 tabular-nums">
                    {enabledModules} accessible modules
                  </p>
                </div>
                {hasPermission("roles", "update") && (
                  <button
                    type="button"
                    onClick={() => openRoleEditor(r)}
                    className={`${secondaryBtnClass} mt-4 w-full justify-center`}
                  >
                    Configure Permissions
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === "audit" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <h2 className="text-sm font-semibold text-ink">Audit Logs</h2>
              <span className="text-[11px] font-semibold text-primary bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-md tabular-nums">
                {auditLogs.length} events
              </span>
            </div>
            <div className="divide-y divide-stone-100 max-h-96 overflow-y-auto text-xs">
              {auditLogs.map((l) => (
                <div
                  key={l.id}
                  className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-indigo-50/35 transition-colors"
                >
                  <div>
                    <p className="font-mono font-semibold text-ink">{l.action}</p>
                    <p className="text-ink-muted mt-0.5">
                      {l.actorName} · {l.resourceType} {l.resourceId ? `#${l.resourceId}` : ""}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-ink-muted shrink-0 tabular-nums">
                    {new Date(l.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <h2 className="text-sm font-semibold text-ink">Login History</h2>
              <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 px-2 py-0.5 rounded-md tabular-nums">
                {loginHistory.length} attempts
              </span>
            </div>
            <div className="divide-y divide-stone-100 max-h-96 overflow-y-auto text-xs">
              {loginHistory.map((h) => (
                <div
                  key={h.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-indigo-50/35 transition-colors"
                >
                  <div>
                    <p className="font-mono font-medium text-ink">{h.email}</p>
                    <p className="text-[11px] text-ink-muted">
                      {h.method} · {h.ipAddress}
                    </p>
                  </div>
                  <StatusText status={h.status} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Provision User Drawer */}
      <Drawer open={userOpen} onClose={() => setUserOpen(false)} title="Provision User Account">
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
            <input
              required
              value={userForm.fullName}
              onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
            <input
              type="email"
              required
              value={userForm.email}
              onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
            <select
              value={userForm.roleId}
              onChange={(e) => setUserForm({ ...userForm, roleId: e.target.value })}
              className={inputClass}
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Initial Password
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={userForm.password}
              onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setUserOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Create User
            </button>
          </div>
        </form>
      </Drawer>

      {/* Role & Permissions Matrix Drawer */}
      <Drawer
        open={roleOpen}
        onClose={() => setRoleOpen(false)}
        title={editingRole ? `Edit Role: ${editingRole.name}` : "Create Custom Role"}
        widthClass="max-w-2xl"
      >
        <form onSubmit={saveRole} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Role Name</label>
              <input
                required
                value={roleForm.name}
                onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
              <input
                value={roleForm.description}
                onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>

          <div className={tableCardClass}>
            <TableSelectionToolbar
              selectedCount={permSelection.selectedCount}
              totalCount={modules.length}
              onSelectAll={permSelection.selectAll}
              onClear={permSelection.clearSelection}
              stickyTopClass="top-0"
              actions={[
                {
                  label: "Enable Read",
                  icon: Check,
                  tone: "primary",
                  onClick: () => applyBulkPermissions("read"),
                },
                {
                  label: "Full Access",
                  icon: ShieldCheck,
                  tone: "emerald",
                  onClick: () => applyBulkPermissions("full"),
                },
                {
                  label: "Clear Access",
                  icon: X,
                  tone: "rose",
                  onClick: () => applyBulkPermissions("clear"),
                },
              ]}
            />
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead>
                  <tr className={tableHeadRowClass}>
                    <th className="py-3.5 pl-4 pr-2 w-10">
                      <TableSelectAllCheckbox
                        checked={permSelection.allSelected}
                        indeterminate={permSelection.someSelected}
                        onChange={permSelection.toggleAll}
                        ariaLabel="Select all permission modules"
                      />
                    </th>
                    <th className="py-3.5 px-3">Module</th>
                    <th className="py-3.5 px-2.5 text-center">Create</th>
                    <th className="py-3.5 px-2.5 text-center">Read</th>
                    <th className="py-3.5 px-2.5 text-center">Update</th>
                    <th className="py-3.5 px-2.5 text-center">Delete</th>
                    <th className="py-3.5 px-2.5 text-center">Approve</th>
                    <th className="py-3.5 px-2.5 text-center">Export</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {modules.map((m) => {
                    const p = roleForm.permissions[m.key] || {
                      create: false,
                      read: false,
                      update: false,
                      delete: false,
                    };
                    const selected = permSelection.isSelected(m.key);
                    return (
                      <tr key={m.key} className={getTableRowClass(selected)}>
                        <td className="py-3 pl-4 pr-2 w-10">
                          <TableRowCheckbox
                            checked={selected}
                            onChange={() => permSelection.toggleRow(m.key)}
                            ariaLabel={`Select ${m.label} module`}
                          />
                        </td>
                        <td className="py-3 px-3 font-medium text-ink">{m.label}</td>
                        {(["create", "read", "update", "delete", "approve", "export"] as const).map(
                          (act) => {
                            const enabled = Boolean(p[act]);
                            return (
                              <td key={act} className="py-3 px-2.5 text-center">
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={enabled}
                                  aria-label={`${m.label} ${act}`}
                                  onClick={() => toggleRolePerm(m.key, act)}
                                  className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${enabled ? "bg-primary" : "bg-stone-200"
                                    }`}
                                >
                                  <span
                                    className={`inline-block h-3 w-3 transform rounded-full bg-surface transition-transform ${enabled ? "translate-x-3.5" : "translate-x-0.5"
                                      }`}
                                  />
                                </button>
                              </td>
                            );
                          }
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setRoleOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Save Permissions
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};
