import React, { useCallback, useEffect, useState } from "react";
import { Building2, CheckCircle2, MapPin, Megaphone, Plus, Users } from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import {
  Drawer,
  EmptyState,
  StatusText,
  TableSkeleton,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
} from "../components/ui/Primitives.tsx";

const AUDIENCE_STYLES: Record<string, { bg: string; icon: React.ComponentType<{ className?: string }> }> = {
  organization: { bg: "bg-indigo-50 border-indigo-200/80 text-primary", icon: Building2 },
  department: { bg: "bg-teal-50 border-teal-200/80 text-[#0D9488]", icon: Users },
  branch: { bg: "bg-blue-50 border-blue-200/80 text-[#2563EB]", icon: MapPin },
};

export const AnnouncementsPage: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  initialIntent?: string | null;
  onConsumeIntent?: () => void;
}> = ({ onNotify, initialIntent, onConsumeIntent }) => {
  const { apiFetch, hasPermission } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    title: "",
    content: "",
    audienceType: "organization",
    targetDepartmentId: "",
    targetBranchId: "",
    scheduledFor: "",
    expiresAt: "",
    requiresAck: false,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/communication/announcements");
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load announcements", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (initialIntent === "publish-announcement" && hasPermission("announcements", "create")) {
      setOpen(true);
      onConsumeIntent?.();
    }
  }, [hasPermission, initialIntent, onConsumeIntent]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/communication/announcements", {
        method: "POST",
        body: JSON.stringify({
          title: form.title,
          content: form.content,
          audienceType: form.audienceType,
          targetDepartmentId:
            form.audienceType === "department" && form.targetDepartmentId
              ? Number(form.targetDepartmentId)
              : null,
          targetBranchId:
            form.audienceType === "branch" && form.targetBranchId
              ? Number(form.targetBranchId)
              : null,
          scheduledFor: form.scheduledFor || null,
          expiresAt: form.expiresAt || null,
          requiresAck: form.requiresAck,
        }),
      });
      onNotify("Announcement published and live notifications dispatched");
      setOpen(false);
      setForm({
        title: "",
        content: "",
        audienceType: "organization",
        targetDepartmentId: "",
        targetBranchId: "",
        scheduledFor: "",
        expiresAt: "",
        requiresAck: false,
      });
      load();
    } catch (err: any) {
      onNotify(err.message || "Publish failed", "err");
    }
  };

  const handleAck = async (id: number) => {
    try {
      await apiFetch(`/api/communication/announcements/${id}/acknowledge`, { method: "POST" });
      onNotify("Announcement acknowledged");
      load();
    } catch (err: any) {
      onNotify(err.message || "Acknowledgement failed", "err");
    }
  };

  if (loading || !data) return <TableSkeleton rows={5} cols={3} />;

  return (
    <div className="space-y-5">
      {/* Editorial Newsroom Broadsheet Masthead */}
      <div className="bg-surface border border-border-subtle border-t-4 border-t-rose-600 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_8px_24px_-14px_rgba(225,29,72,0.2)]">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 font-mono text-[10px] font-bold uppercase tracking-widest text-rose-700">
              Internal Dispatch
            </span>
            <span className="text-[11px] font-mono text-ink-muted tabular-nums">
              {data.announcements.length} bulletins
            </span>
          </div>
          <h1 className="text-2xl font-bold text-ink tracking-tight mt-2">
            Company Announcements
          </h1>
          <p className="text-xs text-ink-muted mt-1">
            Organization, department, and branch-targeted updates with verified read acknowledgements
          </p>
        </div>
        {hasPermission("announcements", "create") && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="btn-shine px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-rose-600 to-pink-600 hover:brightness-110 rounded-xl shadow-[0_6px_16px_-4px_rgba(225,29,72,0.45),inset_0_1px_0_rgba(255,255,255,0.28)] hover:-translate-y-0.5 transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Publish Announcement
          </button>
        )}
      </div>

      {data.announcements.length === 0 ? (
        <EmptyState
          title="No active announcements"
          description="Published organization or department updates will appear here."
        />
      ) : (
        <div className="space-y-3">
          {data.announcements.map((a: any) => {
            const style = AUDIENCE_STYLES[a.audienceType] || {
              bg: "bg-indigo-50 border-indigo-200/80 text-primary",
              icon: Megaphone,
            };
            const AudIcon = style.icon;
            return (
              <article
                key={a.id}
                className="bg-surface border border-border-subtle border-l-4 border-l-rose-500 rounded-2xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-rose-300 transition-colors"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5 max-w-3xl">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${style.bg}`}
                    >
                      <AudIcon className="w-4 h-4" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                        <span className="capitalize font-semibold text-ink">
                          {a.audienceType}
                        </span>
                        {a.targetDepartmentName && <span>· {a.targetDepartmentName}</span>}
                        {a.targetBranchName && <span>· {a.targetBranchName}</span>}
                        <span>· Posted by {a.authorName}</span>
                        <span className="tabular-nums">· {new Date(a.createdAt).toLocaleDateString()}</span>
                      </div>
                      <h2 className="text-base font-semibold text-ink">{a.title}</h2>
                      <p className="text-xs text-ink-muted leading-relaxed pt-0.5">{a.content}</p>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-2 shrink-0">
                    {a.requiresAck &&
                      (a.isAcknowledgedByMe ? (
                        <StatusText status="completed" label="Acknowledged" />
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAck(a.id)}
                          className="px-3.5 py-1.5 text-xs font-medium text-white bg-primary hover:bg-primary-hover rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shadow-xs"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-indigo-200" />
                          Acknowledge Read
                        </button>
                      ))}
                    <span className="text-[11px] text-ink-muted tabular-nums">
                      {a.ackCount} acknowledged
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Drawer open={open} onClose={() => setOpen(false)} title="Publish Announcement">
        <form onSubmit={handlePublish} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Title</label>
            <input
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Updated Travel & Expense Guidelines"
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Audience Scope
            </label>
            <select
              value={form.audienceType}
              onChange={(e) => setForm({ ...form, audienceType: e.target.value })}
              className={inputClass}
            >
              <option value="organization">Organization-Wide</option>
              <option value="department">Specific Department</option>
              <option value="branch">Specific Branch</option>
            </select>
          </div>
          {form.audienceType === "department" && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Target Department
              </label>
              <select
                required
                value={form.targetDepartmentId}
                onChange={(e) => setForm({ ...form, targetDepartmentId: e.target.value })}
                className={inputClass}
              >
                <option value="">Select department</option>
                {data.departments.map((d: any) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {form.audienceType === "branch" && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Target Branch
              </label>
              <select
                required
                value={form.targetBranchId}
                onChange={(e) => setForm({ ...form, targetBranchId: e.target.value })}
                className={inputClass}
              >
                <option value="">Select branch</option>
                {data.branches.map((b: any) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Schedule Date (Optional)
              </label>
              <input
                type="date"
                value={form.scheduledFor}
                onChange={(e) => setForm({ ...form, scheduledFor: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Expiry Date (Optional)
              </label>
              <input
                type="date"
                value={form.expiresAt}
                onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Message</label>
            <textarea
              required
              rows={5}
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              className={inputClass}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={form.requiresAck}
              onChange={(e) => setForm({ ...form, requiresAck: e.target.checked })}
              className="rounded border-border-subtle text-primary accent-primary"
            />
            Require explicit employee read acknowledgement
          </label>
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Publish
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};
