import React, { useCallback, useEffect, useState } from "react";
import { LifeBuoy, MessageSquare, Plus, Send } from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  Drawer,
  TableSkeleton,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
  tableCardClass,
} from "../ui/Primitives.tsx";

const TICKET_CATEGORIES = [
  "attendance",
  "leave",
  "personal_info",
  "documents",
  "project_assignment",
  "assets",
  "admin",
  "hr_query",
  "general",
  "complaint",
];

export const EssHelpdeskView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  initialRaiseOpen?: boolean;
  onConsumeIntent?: () => void;
}> = ({ onNotify, initialRaiseOpen = false, onConsumeIntent }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [activeTicket, setActiveTicket] = useState<any>(null);
  const [comments, setComments] = useState<any[]>([]);
  const [replyText, setReplyText] = useState("");

  const [form, setForm] = useState({
    category: "hr_query",
    priority: "medium",
    subject: "",
    description: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/ess/helpdesk");
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load tickets", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (initialRaiseOpen) {
      setCreateOpen(true);
      onConsumeIntent?.();
    }
  }, [initialRaiseOpen, onConsumeIntent]);

  const openTicket = async (id: number) => {
    try {
      const res = await apiFetch<any>(`/api/ess/helpdesk/${id}`);
      setActiveTicket(res.ticket);
      setComments(res.comments || []);
    } catch (err: any) {
      onNotify(err.message || "Unable to open ticket", "err");
    }
  };

  const raiseTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/ess/helpdesk", { method: "POST", body: JSON.stringify(form) });
      onNotify("HR ticket raised");
      setCreateOpen(false);
      setForm({ category: "hr_query", priority: "medium", subject: "", description: "" });
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to raise ticket", "err");
    }
  };

  const postComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;
    try {
      await apiFetch(`/api/ess/helpdesk/${activeTicket.id}/comments`, {
        method: "POST",
        body: JSON.stringify({ message: replyText.trim() }),
      });
      setReplyText("");
      openTicket(activeTicket.id);
    } catch (err: any) {
      onNotify(err.message || "Reply failed", "err");
    }
  };

  const changeStatus = async (id: number, status: string) => {
    try {
      await apiFetch(`/api/ess/helpdesk/${id}/status`, { method: "POST", body: JSON.stringify({ status }) });
      onNotify(`Ticket marked ${status.replace("_", " ")}`);
      load();
      openTicket(id);
    } catch (err: any) {
      onNotify(err.message || "Status update failed", "err");
    }
  };

  if (loading || !data) return <TableSkeleton rows={5} cols={3} />;

  return (
    <div className="space-y-5">
      <div className={`${tableCardClass} p-5 flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-2">
            <LifeBuoy className="w-4 h-4 text-orange-600" /> HR Helpdesk & Employee Requests
          </h2>
          <p className="text-[11px] text-ink-muted mt-0.5">Raise, track, and resolve HR, IT, document, project, and admin queries</p>
        </div>
        <button type="button" onClick={() => setCreateOpen(true)} className={primaryBtnClass}>
          <Plus className="w-3.5 h-3.5" /> Raise HR Ticket
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3">
        {(data.tickets || []).length === 0 ? (
          <div className={`${tableCardClass} p-8 text-center text-xs text-ink-muted`}>No support tickets raised yet.</div>
        ) : (
          (data.tickets || []).map((t: any) => (
            <button
              key={t.id}
              type="button"
              onClick={() => openTicket(t.id)}
              className="text-left bg-surface border border-border-subtle rounded-2xl p-4 hover:border-orange-300 transition-all flex flex-wrap items-center justify-between gap-3 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10px] font-semibold text-orange-700 bg-orange-50 border border-orange-200 px-2 py-0.5 rounded">{t.ticketCode}</span>
                  <span className="text-[10px] uppercase font-semibold text-ink-muted">{t.category.replace("_", " ")}</span>
                  <span className={`text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded ${t.priority === "urgent" ? "bg-rose-100 text-rose-700" : t.priority === "high" ? "bg-amber-100 text-amber-800" : "bg-stone-100 text-slate-600"}`}>{t.priority}</span>
                </div>
                <p className="text-sm font-semibold text-ink mt-1.5">{t.subject}</p>
                <p className="text-[11px] text-ink-muted mt-0.5 truncate max-w-2xl">{t.description}</p>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase border bg-stone-50 text-ink shrink-0">
                {t.status.replace("_", " ")}
              </span>
            </button>
          ))
        )}
      </div>

      <Drawer open={createOpen} onClose={() => setCreateOpen(false)} title="Raise HR Helpdesk Ticket">
        <form onSubmit={raiseTicket} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputClass}>
              {TICKET_CATEGORIES.map((c) => <option key={c} value={c}>{c.replace("_", " ")}</option>)}
            </select>
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={inputClass}>
              <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option>
            </select>
          </div>
          <input required placeholder="Subject" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className={inputClass} />
          <textarea rows={4} required placeholder="Describe your request or issue..." value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputClass} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setCreateOpen(false)} className={secondaryBtnClass}>Cancel</button><button type="submit" className={primaryBtnClass}>Submit Ticket</button></div>
        </form>
      </Drawer>

      <Drawer open={Boolean(activeTicket)} onClose={() => setActiveTicket(null)} title={activeTicket?.ticketCode || "Ticket"} subtitle={activeTicket?.subject} widthClass="max-w-xl">
        {activeTicket && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-stone-50 border border-border-subtle text-xs space-y-1.5">
              <p className="text-ink">{activeTicket.description}</p>
              <p className="text-[11px] text-ink-muted">Status: <span className="font-semibold uppercase text-ink">{activeTicket.status.replace("_", " ")}</span></p>
            </div>

            <div className="flex flex-wrap gap-2">
              {data.canManage ? (
                <>
                  <button type="button" onClick={() => changeStatus(activeTicket.id, "in_progress")} className={secondaryBtnClass}>In Progress</button>
                  <button type="button" onClick={() => changeStatus(activeTicket.id, "resolved")} className={primaryBtnClass}>Mark Resolved</button>
                </>
              ) : (
                (activeTicket.status === "resolved" || activeTicket.status === "closed") && (
                  <button type="button" onClick={() => changeStatus(activeTicket.id, "reopened")} className={secondaryBtnClass}>Reopen Ticket</button>
                )
              )}
            </div>

            <div className="space-y-2.5 max-h-60 overflow-y-auto">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5" /> Conversation ({comments.length})
              </p>
              {comments.map((c) => (
                <div key={c.id} className="p-3 rounded-xl border border-border-subtle text-xs">
                  <p className="font-semibold text-ink">{c.authorName}</p>
                  <p className="text-ink-muted mt-0.5">{c.message}</p>
                </div>
              ))}
            </div>

            <form onSubmit={postComment} className="flex gap-2">
              <input value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Write a comment..." className={`${inputClass} flex-1`} />
              <button type="submit" className={primaryBtnClass}><Send className="w-3.5 h-3.5" /></button>
            </form>
          </div>
        )}
      </Drawer>
    </div>
  );
};
