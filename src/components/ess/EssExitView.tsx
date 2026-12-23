import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, LogOut, ShieldCheck } from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  Drawer,
  TableSkeleton,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
  tableCardClass,
} from "../ui/Primitives.tsx";

const CLEARANCE_LABELS: Record<string, string> = {
  it: "IT Clearance",
  admin: "Admin Clearance",
  department: "Department Clearance",
  finance: "Finance Clearance",
  assets: "Asset Return Clearance",
};

export const EssExitView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [interviewOpen, setInterviewOpen] = useState<any>(null);

  const [form, setForm] = useState({
    proposedLastWorkingDay: new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10),
    reasonCategory: "career_growth",
    reason: "",
    handoverNotes: "",
  });

  const [interviewForm, setInterviewForm] = useState({
    rating: 4,
    reasonDetails: "",
    feedback: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/ess/exit");
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load exit details", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const submitResignation = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/ess/exit", {
        method: "POST",
        body: JSON.stringify(form),
      });
      onNotify("Resignation submitted for review");
      setFormOpen(false);
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to submit resignation", "err");
    }
  };

  const requestWithdraw = async (id: number) => {
    try {
      await apiFetch(`/api/ess/exit/${id}/withdraw`, { method: "POST" });
      onNotify("Withdrawal request submitted");
      load();
    } catch (err: any) {
      onNotify(err.message || "Withdrawal failed", "err");
    }
  };

  const toggleChecklist = async (id: number, key: string, completed: boolean) => {
    try {
      await apiFetch(`/api/ess/exit/${id}/checklist`, {
        method: "PUT",
        body: JSON.stringify({ key, completed }),
      });
      load();
    } catch (err: any) {
      onNotify(err.message || "Update failed", "err");
    }
  };

  const submitInterview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!interviewOpen) return;
    try {
      await apiFetch(`/api/ess/exit/${interviewOpen.id}/interview`, {
        method: "POST",
        body: JSON.stringify(interviewForm),
      });
      onNotify("Exit interview feedback submitted");
      setInterviewOpen(null);
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to submit feedback", "err");
    }
  };

  const updateClearance = async (id: number, department: string, status: "pending" | "cleared" | "issue") => {
    try {
      await apiFetch(`/api/ess/exit/${id}/clearances`, {
        method: "PUT",
        body: JSON.stringify({ department, status }),
      });
      onNotify(`${CLEARANCE_LABELS[department]} marked ${status}`);
      load();
    } catch (err: any) {
      onNotify(err.message || "Clearance update failed", "err");
    }
  };

  const reviewExit = async (id: number, status: string) => {
    try {
      await apiFetch(`/api/ess/exit/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      onNotify(`Exit status updated to ${status.replace(/_/g, " ")}`);
      load();
    } catch (err: any) {
      onNotify(err.message || "Review failed", "err");
    }
  };

  if (loading || !data) return <TableSkeleton rows={4} cols={3} />;
  const exits: any[] = data.exits || [];

  return (
    <div className="space-y-5">
      <div className={`${tableCardClass} p-5 flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h2 className="text-sm font-semibold text-ink">Exit & Separation Workflow</h2>
          <p className="text-[11px] text-ink-muted mt-0.5">
            Resignation → Manager Approval → HR Review → Notice Period → Handover → Clearances → Final Exit
          </p>
        </div>
        <button type="button" onClick={() => setFormOpen(true)} className={secondaryBtnClass}>
          <LogOut className="w-3.5 h-3.5 text-rose-600" /> Submit Resignation
        </button>
      </div>

      {exits.length === 0 ? (
        <div className={`${tableCardClass} p-8 text-center text-xs text-ink-muted`}>
          No active resignation or exit requests.
        </div>
      ) : (
        exits.map((ex) => {
          const clearances = ex.clearances || {};
          const allCleared = Object.values(clearances).every((c: any) => c?.status === "cleared");
          return (
            <div key={ex.id} className={`${tableCardClass} p-5 space-y-5`}>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4">
                <div>
                  <h3 className="text-sm font-bold text-ink">
                    {ex.employeeName}{" "}
                    <span className="font-mono font-normal text-ink-muted text-xs">({ex.employeeCode})</span>
                  </h3>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Submitted: <span className="font-mono text-ink">{ex.resignationDate}</span> · Proposed LWD:{" "}
                    <span className="font-mono text-ink">{ex.proposedLastWorkingDay}</span> · Notice:{" "}
                    <span className="font-mono text-ink">{ex.noticePeriodDays}d</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase bg-amber-50 text-amber-800 border border-amber-200">
                    {ex.status.replace(/_/g, " ")}
                  </span>
                  {ex.status === "submitted" && (
                    <button type="button" onClick={() => requestWithdraw(ex.id)} className={secondaryBtnClass}>
                      Request Withdrawal
                    </button>
                  )}
                  {data.canReview && ex.status === "submitted" && (
                    <button type="button" onClick={() => reviewExit(ex.id, "manager_approved")} className={primaryBtnClass}>
                      Approve (Manager)
                    </button>
                  )}
                  {data.canClearDepartments && ex.status === "manager_approved" && (
                    <button type="button" onClick={() => reviewExit(ex.id, "notice_period")} className={primaryBtnClass}>
                      Move to Notice Period
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Handover Checklist */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-ink">Exit Checklist & Handover</p>
                    {!ex.exitInterview && (
                      <button
                        type="button"
                        onClick={() => setInterviewOpen(ex)}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        Complete Exit Interview
                      </button>
                    )}
                  </div>
                  {(ex.checklist || []).map((c: any) => (
                    <label key={c.key} className="flex items-center gap-2.5 p-2.5 rounded-xl border border-border-subtle text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(c.completed)}
                        onChange={(e) => toggleChecklist(ex.id, c.key, e.target.checked)}
                      />
                      <span className={c.completed ? "line-through text-ink-muted" : "text-ink font-medium"}>
                        {c.label}
                      </span>
                    </label>
                  ))}
                </div>

                {/* Department Clearances */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-ink inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" /> Department Clearances & No-Dues
                    </p>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${allCleared ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-ink-muted"}`}>
                      {allCleared ? "No Dues Cleared" : "In Progress"}
                    </span>
                  </div>
                  {Object.keys(CLEARANCE_LABELS).map((deptKey) => {
                    const entry = clearances[deptKey] || { status: "pending" };
                    return (
                      <div key={deptKey} className="flex items-center justify-between p-2.5 rounded-xl border border-border-subtle text-xs">
                        <span className="font-medium text-ink">{CLEARANCE_LABELS[deptKey]}</span>
                        {data.canClearDepartments ? (
                          <select
                            value={entry.status}
                            onChange={(e) => updateClearance(ex.id, deptKey, e.target.value as any)}
                            className="text-xs border border-border-subtle rounded-lg px-2 py-1 bg-surface"
                          >
                            <option value="pending">Pending</option>
                            <option value="cleared">Cleared</option>
                            <option value="issue">Issue</option>
                          </select>
                        ) : (
                          <span className={`font-semibold uppercase text-[10px] ${entry.status === "cleared" ? "text-emerald-700" : entry.status === "issue" ? "text-rose-600" : "text-ink-muted"}`}>
                            {entry.status === "cleared" && <CheckCircle2 className="w-3 h-3 inline mr-1" />}
                            {entry.status}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })
      )}

      <Drawer open={formOpen} onClose={() => setFormOpen(false)} title="Submit Resignation">
        <form onSubmit={submitResignation} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Proposed Last Working Day</label>
            <input type="date" required value={form.proposedLastWorkingDay} onChange={(e) => setForm({ ...form, proposedLastWorkingDay: e.target.value })} className={inputClass} />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Reason Category</label>
            <select value={form.reasonCategory} onChange={(e) => setForm({ ...form, reasonCategory: e.target.value })} className={inputClass}>
              <option value="career_growth">Career Growth</option>
              <option value="relocation">Relocation</option>
              <option value="higher_studies">Higher Studies</option>
              <option value="personal">Personal Reasons</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Reason</label>
            <textarea rows={3} required value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={inputClass} />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Initial Handover Notes</label>
            <textarea rows={2} value={form.handoverNotes} onChange={(e) => setForm({ ...form, handoverNotes: e.target.value })} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFormOpen(false)} className={secondaryBtnClass}>Cancel</button>
            <button type="submit" className={primaryBtnClass}>Submit Resignation</button>
          </div>
        </form>
      </Drawer>

      <Drawer open={Boolean(interviewOpen)} onClose={() => setInterviewOpen(null)} title="Exit Interview Feedback">
        <form onSubmit={submitInterview} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Overall Experience Rating (1–5)</label>
            <input type="number" min={1} max={5} required value={interviewForm.rating} onChange={(e) => setInterviewForm({ ...interviewForm, rating: Number(e.target.value) })} className={inputClass} />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Primary Reason Details</label>
            <textarea rows={2} required value={interviewForm.reasonDetails} onChange={(e) => setInterviewForm({ ...interviewForm, reasonDetails: e.target.value })} className={inputClass} />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Suggestions & Feedback</label>
            <textarea rows={3} required value={interviewForm.feedback} onChange={(e) => setInterviewForm({ ...interviewForm, feedback: e.target.value })} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setInterviewOpen(null)} className={secondaryBtnClass}>Cancel</button>
            <button type="submit" className={primaryBtnClass}>Submit Interview</button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};
