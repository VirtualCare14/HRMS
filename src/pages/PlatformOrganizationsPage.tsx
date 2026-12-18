import React, { useCallback, useEffect, useState } from "react";
import {
  Building2,
  Check,
  Copy,
  Edit3,
  Eye,
  KeyRound,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import {
  Drawer,
  EmptyState,
  StatusText,
  TableSkeleton,
  inputClass,
  panelHeaderClass,
  primaryBtnClass,
  secondaryBtnClass,
  tableBodyClass,
  tableCardClass,
  tableClass,
  tableHeadRowClass,
} from "../components/ui/Primitives.tsx";

interface OrgRecord {
  id: number;
  name: string;
  workspaceCode: string;
  subdomain: string;
  industry: string;
  email: string | null;
  phone: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  address: string | null;
  timezone: string;
  status: string;
  isDemo: boolean;
  createdAt: string;
  userCount: number;
  employeeCount: number;
  admin: {
    id: number;
    fullName: string;
    email: string;
    isActive: boolean;
    mustChangePassword: boolean;
    roleSlug: string;
  } | null;
}

export const PlatformOrganizationsPage: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  const { apiFetch, user } = useAuth();
  const [organizations, setOrganizations] = useState<OrgRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: "",
    workspaceCode: "",
    subdomain: "",
    email: "",
    phone: "",
    country: "",
    state: "",
    city: "",
    address: "",
    adminFullName: "",
    adminEmail: "",
  });

  const [editOrg, setEditOrg] = useState<OrgRecord | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    email: "",
    phone: "",
    country: "",
    state: "",
    city: "",
    address: "",
  });

  const [detailData, setDetailData] = useState<{
    organization: OrgRecord;
    admin: any;
    activityLogs: any[];
  } | null>(null);

  const [credentialsModal, setCredentialsModal] = useState<{
    title: string;
    workspaceCode: string;
    adminEmail: string;
    temporaryPassword: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
      const res = await apiFetch<{ organizations: OrgRecord[] }>(
        `/api/platform/organizations${qs}`
      );
      setOrganizations(res.organizations || []);
    } catch (err: any) {
      onNotify(err.message || "Failed to load organisations", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify, search]);

  useEffect(() => {
    if (user?.isPlatformAdmin) {
      load();
    }
  }, [load, user?.isPlatformAdmin]);

  if (!user?.isPlatformAdmin) {
    return (
      <EmptyState
        title="Platform Super Admin Access Required"
        description="This workspace section is restricted to Orange Virtual Platform Super Admins."
      />
    );
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{
        organization: OrgRecord;
        admin: { email: string };
        temporaryPassword: string;
      }>("/api/platform/organizations", {
        method: "POST",
        body: JSON.stringify(createForm),
      });
      setCreateOpen(false);
      setCreateForm({
        name: "",
        workspaceCode: "",
        subdomain: "",
        email: "",
        phone: "",
        country: "",
        state: "",
        city: "",
        address: "",
        adminFullName: "",
        adminEmail: "",
      });
      setCredentialsModal({
        title: `Organisation Created — ${res.organization.name}`,
        workspaceCode: res.organization.workspaceCode,
        adminEmail: res.admin.email,
        temporaryPassword: res.temporaryPassword,
      });
      onNotify(`Organisation ${res.organization.name} created`);
      await load();
    } catch (err: any) {
      onNotify(err.message || "Failed to create organisation", "err");
    } finally {
      setBusy(false);
    }
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editOrg) return;
    setBusy(true);
    try {
      await apiFetch(`/api/platform/organizations/${editOrg.id}`, {
        method: "PUT",
        body: JSON.stringify(editForm),
      });
      onNotify("Organisation profile updated");
      setEditOrg(null);
      await load();
    } catch (err: any) {
      onNotify(err.message || "Failed to update organisation", "err");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStatus = async (org: OrgRecord) => {
    const nextStatus = org.status === "active" ? "suspended" : "active";
    setBusy(true);
    try {
      await apiFetch(`/api/platform/organizations/${org.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      onNotify(`Organisation ${org.name} ${nextStatus}`);
      await load();
    } catch (err: any) {
      onNotify(err.message || "Failed to update status", "err");
    } finally {
      setBusy(false);
    }
  };

  const handleResetAdmin = async (org: OrgRecord) => {
    setBusy(true);
    try {
      const res = await apiFetch<{
        admin: { email: string };
        temporaryPassword: string;
      }>(`/api/platform/organizations/${org.id}/reset-admin-credentials`, {
        method: "POST",
      });
      setCredentialsModal({
        title: `Credentials Reset — ${org.name}`,
        workspaceCode: org.workspaceCode,
        adminEmail: res.admin.email,
        temporaryPassword: res.temporaryPassword,
      });
      onNotify(`Reset temporary credentials for ${res.admin.email}`);
      await load();
    } catch (err: any) {
      onNotify(err.message || "Failed to reset credentials", "err");
    } finally {
      setBusy(false);
    }
  };

  const openDetails = async (orgId: number) => {
    try {
      const data = await apiFetch<any>(`/api/platform/organizations/${orgId}`);
      setDetailData(data);
    } catch (err: any) {
      onNotify(err.message || "Failed to load organisation details", "err");
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-surface border border-border-subtle rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex items-center gap-2.5 flex-1 min-w-[240px] max-w-md relative">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by organisation name, code, or subdomain..."
            className={`${inputClass} pl-9`}
          />
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className={primaryBtnClass}
        >
          <Plus className="w-3.5 h-3.5" />
          Create Organisation
        </button>
      </div>

      <div className={tableCardClass}>
        <div className={panelHeaderClass}>
          <div>
            <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
              <Building2 className="w-4 h-4 text-primary" />
              Customer Organisations ({organizations.length})
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              Independent customer tenants provisioned and managed by Platform Super Admin.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="p-5">
            <TableSkeleton rows={5} cols={6} />
          </div>
        ) : organizations.length === 0 ? (
          <EmptyState
            title="No customer organisations found"
            description="Create a new customer organisation to provision its workspace and Organisation Owner."
            actionLabel="Create Organisation"
            onAction={() => setCreateOpen(true)}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-3.5 px-5">Organisation</th>
                  <th className="py-3.5 px-4">Location</th>
                  <th className="py-3.5 px-4">Organisation Admin</th>
                  <th className="py-3.5 px-4 text-right">Users / Staff</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {organizations.map((org) => (
                  <tr key={org.id} className="hover:bg-surface-subtle/60 transition-colors">
                    <td className="py-3 px-5">
                      <div className="text-xs font-semibold text-ink">
                        {org.name}
                        {org.isDemo && (
                          <span className="ml-2 px-1.5 py-0.5 text-[10px] rounded bg-stone-100 text-stone-600">
                            DEMO
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-ink-muted font-mono">
                        {org.workspaceCode} · {org.subdomain}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-ink-muted">
                      {[org.city, org.state, org.country].filter(Boolean).join(", ") || "—"}
                    </td>
                    <td className="py-3 px-4">
                      {org.admin ? (
                        <div>
                          <div className="text-xs font-medium text-ink">{org.admin.fullName}</div>
                          <div className="text-[11px] text-ink-muted font-mono">
                            {org.admin.email}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-ink-muted">Unassigned</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-mono text-ink">
                      {org.userCount} / {org.employeeCount}
                    </td>
                    <td className="py-3 px-4">
                      <StatusText
                        status={org.status === "active" ? "active" : "rejected"}
                        label={org.status}
                      />
                    </td>
                    <td className="py-3 px-5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDetails(org.id)}
                          title="View Details"
                          className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditOrg(org);
                            setEditForm({
                              name: org.name,
                              email: org.email || "",
                              phone: org.phone || "",
                              country: org.country || "",
                              state: org.state || "",
                              city: org.city || "",
                              address: org.address || "",
                            });
                          }}
                          title="Edit Profile"
                          className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleResetAdmin(org)}
                          title="Reset Admin Credentials"
                          className="p-1.5 rounded-lg text-ink-muted hover:text-amber-600 hover:bg-amber-50"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleStatus(org)}
                          title={org.status === "active" ? "Suspend Organisation" : "Activate Organisation"}
                          className="p-1.5 rounded-lg text-ink-muted hover:text-primary hover:bg-orange-50"
                        >
                          {org.status === "active" ? (
                            <PauseCircle className="w-3.5 h-3.5" />
                          ) : (
                            <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Organisation Drawer */}
      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Customer Organisation"
        subtitle="Provisions an isolated workspace, default roles, HQ branch, and first Organisation Owner"
      >
        <form onSubmit={handleCreate} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Organisation Name
            </label>
            <input
              type="text"
              required
              value={createForm.name}
              onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
              placeholder="Acme Global Solutions Pvt. Ltd."
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Workspace Code
              </label>
              <input
                type="text"
                required
                value={createForm.workspaceCode}
                onChange={(e) =>
                  setCreateForm({ ...createForm, workspaceCode: e.target.value.toUpperCase() })
                }
                placeholder="ACME"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Subdomain</label>
              <input
                type="text"
                required
                value={createForm.subdomain}
                onChange={(e) =>
                  setCreateForm({ ...createForm, subdomain: e.target.value.toLowerCase() })
                }
                placeholder="acme"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Organisation Email
              </label>
              <input
                type="email"
                required
                maxLength={254}
                value={createForm.email}
                onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
              <input
                type="text"
                required
                value={createForm.phone}
                onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Country</label>
              <input
                type="text"
                required
                value={createForm.country}
                onChange={(e) => setCreateForm({ ...createForm, country: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
              <input
                type="text"
                required
                value={createForm.state}
                onChange={(e) => setCreateForm({ ...createForm, state: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
              <input
                type="text"
                required
                value={createForm.city}
                onChange={(e) => setCreateForm({ ...createForm, city: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
            <input
              type="text"
              required
              value={createForm.address}
              onChange={(e) => setCreateForm({ ...createForm, address: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="pt-2 border-t border-border-subtle">
            <div className="text-xs font-semibold text-ink mb-2">
              First Organisation Admin (org_owner)
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Admin Full Name
                </label>
                <input
                  type="text"
                  required
                  value={createForm.adminFullName}
                  onChange={(e) =>
                    setCreateForm({ ...createForm, adminFullName: e.target.value })
                  }
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Admin Email
                </label>
                <input
                  type="email"
                  required
                  maxLength={254}
                  value={createForm.adminEmail}
                  onChange={(e) => setCreateForm({ ...createForm, adminEmail: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className={secondaryBtnClass}
            >
              Cancel
            </button>
            <button type="submit" disabled={busy} className={primaryBtnClass}>
              {busy ? "Provisioning..." : "Create Organisation"}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Edit Organisation Drawer */}
      <Drawer
        open={Boolean(editOrg)}
        onClose={() => setEditOrg(null)}
        title={`Edit Organisation — ${editOrg?.name || ""}`}
        subtitle={`Workspace ${editOrg?.workspaceCode || ""} (code & subdomain are immutable)`}
      >
        <form onSubmit={handleEdit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Organisation Name
            </label>
            <input
              type="text"
              required
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                required
                maxLength={254}
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
              <input
                type="text"
                required
                value={editForm.phone}
                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Country</label>
              <input
                type="text"
                required
                value={editForm.country}
                onChange={(e) => setEditForm({ ...editForm, country: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
              <input
                type="text"
                required
                value={editForm.state}
                onChange={(e) => setEditForm({ ...editForm, state: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
              <input
                type="text"
                required
                value={editForm.city}
                onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
            <input
              type="text"
              required
              value={editForm.address}
              onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditOrg(null)}
              className={secondaryBtnClass}
            >
              Cancel
            </button>
            <button type="submit" disabled={busy} className={primaryBtnClass}>
              {busy ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Organisation Details Drawer */}
      <Drawer
        open={Boolean(detailData)}
        onClose={() => setDetailData(null)}
        title={detailData?.organization.name || "Organisation Details"}
        subtitle={`${detailData?.organization.workspaceCode || ""} · ${detailData?.organization.subdomain || ""}`}
      >
        {detailData && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-surface-subtle border border-border-subtle">
              <div>
                <div className="text-ink-muted">Status</div>
                <div className="font-semibold text-ink mt-0.5">{detailData.organization.status}</div>
              </div>
              <div>
                <div className="text-ink-muted">Users / Employees</div>
                <div className="font-semibold text-ink mt-0.5">
                  {detailData.organization.userCount} / {detailData.organization.employeeCount}
                </div>
              </div>
              <div>
                <div className="text-ink-muted">Email</div>
                <div className="font-medium text-ink mt-0.5">{detailData.organization.email || "—"}</div>
              </div>
              <div>
                <div className="text-ink-muted">Phone</div>
                <div className="font-medium text-ink mt-0.5">{detailData.organization.phone || "—"}</div>
              </div>
              <div className="col-span-2">
                <div className="text-ink-muted">Location</div>
                <div className="font-medium text-ink mt-0.5">
                  {[
                    detailData.organization.address,
                    detailData.organization.city,
                    detailData.organization.state,
                    detailData.organization.country,
                  ]
                    .filter(Boolean)
                    .join(", ") || "—"}
                </div>
              </div>
            </div>

            {detailData.admin && (
              <div className="p-3.5 rounded-xl border border-border-subtle space-y-1">
                <div className="font-semibold text-ink">Primary Organisation Admin</div>
                <div className="text-ink">{detailData.admin.fullName}</div>
                <div className="font-mono text-ink-muted">{detailData.admin.email}</div>
                <div className="text-[11px] text-ink-muted">
                  Role: {detailData.admin.roleSlug} · Must Change Password:{" "}
                  {detailData.admin.mustChangePassword ? "Yes" : "No"}
                </div>
              </div>
            )}

            <div>
              <div className="font-semibold text-ink mb-2">Recent Activity</div>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {(detailData.activityLogs || []).map((l: any) => (
                  <div
                    key={l.id}
                    className="p-2.5 rounded-lg bg-surface-subtle border border-border-subtle flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-medium text-ink">{l.action}</div>
                      <div className="text-[11px] text-ink-muted">by {l.actorName}</div>
                    </div>
                    <div className="text-[11px] font-mono text-ink-muted">
                      {new Date(l.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* One-Time Temporary Credentials Modal */}
      {credentialsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-surface border border-border-subtle rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>{credentialsModal.title}</span>
            </div>
            <p className="text-xs text-ink-muted">
              Copy and share these credentials securely. The temporary password is shown{" "}
              <strong>only once</strong> and will not be displayed again.
            </p>
            <div className="p-3.5 rounded-xl bg-surface-subtle border border-border-subtle space-y-2 text-xs font-mono">
              <div>
                <span className="text-ink-muted">Workspace Code: </span>
                <span className="text-ink font-semibold">{credentialsModal.workspaceCode}</span>
              </div>
              <div>
                <span className="text-ink-muted">Admin Email: </span>
                <span className="text-ink font-semibold">{credentialsModal.adminEmail}</span>
              </div>
              <div>
                <span className="text-ink-muted">Temporary Password: </span>
                <span className="text-primary font-semibold">
                  {credentialsModal.temporaryPassword}
                </span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(
                    `Workspace: ${credentialsModal.workspaceCode}\nEmail: ${credentialsModal.adminEmail}\nTemporary Password: ${credentialsModal.temporaryPassword}`
                  );
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className={secondaryBtnClass}
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? "Copied" : "Copy Credentials"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCredentialsModal(null);
                  setCopied(false);
                }}
                className={primaryBtnClass}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
