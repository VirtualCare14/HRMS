import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CalendarOff,
  Download,
  FolderKanban,
  GraduationCap,
  Megaphone,
  Plus,
  Send,
  Star,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  Drawer,
  EmptyState,
  KpiCard,
  TableSkeleton,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
  tableBodyClass,
  tableCardClass,
  tableClass,
  tableHeadRowClass,
  tableRowClass,
} from "../ui/Primitives.tsx";

// ============================================================================
// ONBOARDING TRACKER
// ============================================================================
export const MssOnboardingView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  onMutated?: () => void;
}> = ({ onNotify, onMutated }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/mss/onboarding");
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load onboarding tracker", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleTask = async (employeeId: number, key: string, completed: boolean) => {
    try {
      await apiFetch(`/api/mss/onboarding/${employeeId}/task`, {
        method: "PUT",
        body: JSON.stringify({ key, completed }),
      });
      onNotify("Onboarding task updated");
      load();
      onMutated?.();
    } catch (err: any) {
      onNotify(err.message || "Update failed", "err");
    }
  };

  if (loading && !data) return <TableSkeleton rows={4} cols={3} />;
  const members: any[] = data?.members || [];

  if (members.length === 0) {
    return <EmptyState title="No team onboarding records" description="New joiners in your reporting tree will appear here." />;
  }

  return (
    <div className="space-y-4">
      {members.map((m) => (
        <div key={m.employeeId} className={`${tableCardClass} p-5 space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-ink">{m.fullName}</h4>
              <p className="text-xs text-ink-muted">
                {m.designationTitle} · {m.departmentName} · Joined <span className="font-mono">{m.dateOfJoining}</span> · Stage: <span className="uppercase font-semibold">{m.lifecycleStage.replace(/_/g, " ")}</span>
              </p>
            </div>
            <span className="font-mono text-sm font-bold text-emerald-700">{m.progressPct}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-stone-100 overflow-hidden">
            <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${m.progressPct}%` }} />
          </div>
          {m.checklist.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
              {m.checklist.map((c: any) => (
                <label key={c.key} className="flex items-start gap-2 text-xs p-2 rounded-lg border border-stone-100 hover:bg-stone-50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(c.completed)}
                    onChange={(e) => toggleTask(m.employeeId, c.key, e.target.checked)}
                    className="mt-0.5"
                  />
                  <span className={c.completed ? "line-through text-ink-muted" : "text-ink"}>{c.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

// ============================================================================
// PERFORMANCE & GOALS VIEW
// ============================================================================
export const MssPerformanceView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  onMutated?: () => void;
}> = ({ onNotify, onMutated }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [goalOpen, setGoalOpen] = useState(false);
  const [goalForm, setGoalForm] = useState({ employeeId: "", title: "", cycle: "2026-Q4", kpiMetric: "", targetValue: "", category: "kpi" });
  const [reviewTarget, setReviewTarget] = useState<any>(null);
  const [feedbackForm, setFeedbackForm] = useState({ managerRating: 4, managerFeedback: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/mss/performance");
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load performance", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const submitGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/mss/performance/goals", {
        method: "POST",
        body: JSON.stringify({ ...goalForm, employeeId: Number(goalForm.employeeId) }),
      });
      onNotify("Goal / KPI assigned");
      setGoalOpen(false);
      setGoalForm({ employeeId: "", title: "", cycle: "2026-Q4", kpiMetric: "", targetValue: "", category: "kpi" });
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to assign goal", "err");
    }
  };

  const submitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    try {
      await apiFetch(`/api/mss/performance/reviews/${reviewTarget.id}/feedback`, {
        method: "POST",
        body: JSON.stringify(feedbackForm),
      });
      onNotify("Manager review submitted");
      setReviewTarget(null);
      setFeedbackForm({ managerRating: 4, managerFeedback: "" });
      load();
      onMutated?.();
    } catch (err: any) {
      onNotify(err.message || "Failed to submit feedback", "err");
    }
  };

  if (loading && !data) return <TableSkeleton rows={4} cols={4} />;

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <button type="button" onClick={() => setGoalOpen(true)} className={primaryBtnClass}>
          <Plus className="w-3.5 h-3.5" /> Assign Goal / KPI
        </button>
      </div>

      {/* Self-Appraisals to Review */}
      <div className={tableCardClass}>
        <div className="px-5 py-3.5 border-b border-border-subtle">
          <h3 className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
            <Star className="w-4 h-4 text-amber-500" /> Team Performance Reviews
          </h3>
        </div>
        {(data?.reviews || []).length === 0 ? (
          <p className="p-5 text-xs text-ink-muted">No employee self-appraisals submitted yet.</p>
        ) : (
          <div className="divide-y divide-stone-100">
            {data.reviews.map((r: any) => (
              <div key={r.id} className="p-4 flex flex-wrap items-start justify-between gap-3 text-xs">
                <div className="max-w-2xl space-y-1">
                  <p className="font-semibold text-ink">{r.employeeName} · <span className="font-mono">{r.cycle}</span></p>
                  <p className="text-ink-muted">Self Rating: <strong>{r.selfRating}/5</strong> · Status: <span className="uppercase font-semibold">{r.status.replace("_", " ")}</span></p>
                  <p className="text-ink">{r.selfAppraisal}</p>
                  {r.managerFeedback && (
                    <p className="text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 mt-1">
                      Manager ({r.managerRating}/5): {r.managerFeedback}
                    </p>
                  )}
                </div>
                {r.status === "self_submitted" && (
                  <button type="button" onClick={() => setReviewTarget(r)} className={secondaryBtnClass}>
                    Submit Feedback
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Goals */}
      <div className={tableCardClass}>
        <div className="px-5 py-3.5 border-b border-border-subtle">
          <h3 className="text-sm font-semibold text-ink">Team Goals & KPIs ({(data?.goals || []).length})</h3>
        </div>
        {(data?.goals || []).length === 0 ? (
          <p className="p-5 text-xs text-ink-muted">Assign goals or KPIs to track your team&apos;s progress.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-2.5 px-4">Employee</th>
                  <th className="py-2.5 px-4">Goal</th>
                  <th className="py-2.5 px-4">Cycle</th>
                  <th className="py-2.5 px-4">Progress</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.goals.map((g: any) => (
                  <tr key={g.id} className={tableRowClass}>
                    <td className="py-2.5 px-4 font-semibold text-ink">{g.employeeName}</td>
                    <td className="py-2.5 px-4 text-xs text-ink">{g.title}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-ink-muted">{g.cycle}</td>
                    <td className="py-2.5 px-4 font-mono text-xs font-bold text-emerald-700">{g.progressPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Drawer open={goalOpen} onClose={() => setGoalOpen(false)} title="Assign Goal / KPI">
        <form onSubmit={submitGoal} className="space-y-4">
          <select required value={goalForm.employeeId} onChange={(e) => setGoalForm({ ...goalForm, employeeId: e.target.value })} className={inputClass}>
            <option value="">Select employee</option>
            {(data?.teamEmployees || []).map((e: any) => (
              <option key={e.id} value={e.id}>{e.fullName}</option>
            ))}
          </select>
          <input required placeholder="Goal or KPI title" value={goalForm.title} onChange={(e) => setGoalForm({ ...goalForm, title: e.target.value })} className={inputClass} />
          <div className="grid grid-cols-2 gap-3">
            <input placeholder="Metric (optional)" value={goalForm.kpiMetric} onChange={(e) => setGoalForm({ ...goalForm, kpiMetric: e.target.value })} className={inputClass} />
            <input placeholder="Target (e.g. 99.9%)" value={goalForm.targetValue} onChange={(e) => setGoalForm({ ...goalForm, targetValue: e.target.value })} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setGoalOpen(false)} className={secondaryBtnClass}>Cancel</button>
            <button type="submit" className={primaryBtnClass}>Assign</button>
          </div>
        </form>
      </Drawer>

      <Drawer open={Boolean(reviewTarget)} onClose={() => setReviewTarget(null)} title="Submit Manager Review" subtitle={reviewTarget?.employeeName}>
        <form onSubmit={submitFeedback} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Rating (1–5)</label>
            <input type="number" min={1} max={5} required value={feedbackForm.managerRating} onChange={(e) => setFeedbackForm({ ...feedbackForm, managerRating: Number(e.target.value) })} className={inputClass} />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Constructive Feedback</label>
            <textarea rows={4} required value={feedbackForm.managerFeedback} onChange={(e) => setFeedbackForm({ ...feedbackForm, managerFeedback: e.target.value })} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReviewTarget(null)} className={secondaryBtnClass}>Cancel</button>
            <button type="submit" className={primaryBtnClass}>Submit Review</button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};

// ============================================================================
// SHIFTS & ROSTER VIEW
// ============================================================================
export const MssShiftsView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  onMutated?: () => void;
}> = ({ onNotify, onMutated }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [assignOpen, setAssignOpen] = useState(false);
  const [form, setForm] = useState({ employeeId: "", shiftId: "", date: new Date().toISOString().slice(0, 10) });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/mss/shifts");
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load shifts", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const assign = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/mss/shifts/assign", {
        method: "POST",
        body: JSON.stringify({
          employeeIds: [Number(form.employeeId)],
          shiftId: Number(form.shiftId),
          dates: [form.date],
        }),
      });
      onNotify("Shift assigned");
      setAssignOpen(false);
      load();
    } catch (err: any) {
      onNotify(err.message || "Shift assignment failed", "err");
    }
  };

  const reviewReq = async (id: number, decision: "approved" | "rejected") => {
    try {
      await apiFetch(`/api/mss/shifts/change-requests/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      onNotify(`Shift change ${decision}`);
      load();
      onMutated?.();
    } catch (err: any) {
      onNotify(err.message || "Review failed", "err");
    }
  };

  if (loading && !data) return <TableSkeleton rows={4} cols={4} />;

  return (
    <div className="space-y-5">
      {data?.canAssign && (
        <div className="flex justify-end">
          <button type="button" onClick={() => setAssignOpen(true)} className={primaryBtnClass}>
            <Plus className="w-3.5 h-3.5" /> Assign Shift
          </button>
        </div>
      )}

      {(data?.conflicts || []).length > 0 && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900 space-y-1">
          <p className="font-semibold inline-flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-600" /> Shift Rest-Gap Conflicts ({data.conflicts.length})
          </p>
          {data.conflicts.slice(0, 3).map((c: any, idx: number) => (
            <p key={idx}>{c.employeeName}: {c.reason}</p>
          ))}
        </div>
      )}

      <div className={tableCardClass}>
        <div className="px-5 py-3.5 border-b border-border-subtle">
          <h3 className="text-sm font-semibold text-ink">Shift Change Requests</h3>
        </div>
        {(data?.changeRequests || []).length === 0 ? (
          <p className="p-5 text-xs text-ink-muted">No pending shift change or swap requests.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-2.5 px-4">Employee</th>
                  <th className="py-2.5 px-4">Change</th>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.changeRequests.map((r: any) => (
                  <tr key={r.id} className={tableRowClass}>
                    <td className="py-2.5 px-4 font-semibold text-ink">{r.employeeName}</td>
                    <td className="py-2.5 px-4 text-xs">{r.currentShiftName} → <strong>{r.requestedShiftName}</strong></td>
                    <td className="py-2.5 px-4 font-mono text-xs">{r.effectiveDate}</td>
                    <td className="py-2.5 px-4 text-xs uppercase font-semibold">{r.status}</td>
                    <td className="py-2.5 px-4 text-right space-x-2">
                      {r.status === "pending" && (
                        <>
                          <button type="button" onClick={() => reviewReq(r.id, "approved")} className="text-xs font-semibold text-emerald-700 hover:underline">Approve</button>
                          <button type="button" onClick={() => reviewReq(r.id, "rejected")} className="text-xs font-semibold text-rose-600 hover:underline">Reject</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Drawer open={assignOpen} onClose={() => setAssignOpen(false)} title="Assign Team Shift">
        <form onSubmit={assign} className="space-y-4">
          <select required value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })} className={inputClass}>
            <option value="">Select team member</option>
            {(data?.teamEmployees || []).map((e: any) => (
              <option key={e.id} value={e.id}>{e.fullName}</option>
            ))}
          </select>
          <select required value={form.shiftId} onChange={(e) => setForm({ ...form, shiftId: e.target.value })} className={inputClass}>
            <option value="">Select shift</option>
            {(data?.shifts || []).map((s: any) => (
              <option key={s.id} value={s.id}>{s.name} ({s.startTime}–{s.endTime})</option>
            ))}
          </select>
          <input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputClass} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAssignOpen(false)} className={secondaryBtnClass}>Cancel</button>
            <button type="submit" className={primaryBtnClass}>Assign Shift</button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};

// ============================================================================
// ASSETS & EXPENSES VIEW
// ============================================================================
export const MssAssetsExpensesView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/mss/assets-expenses");
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load team assets/expenses", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const reviewExpense = async (id: number, status: "approved" | "rejected") => {
    try {
      await apiFetch(`/api/mss/expenses/${id}/review`, { method: "POST", body: JSON.stringify({ status }) });
      onNotify(`Expense claim ${status}`);
      load();
    } catch (err: any) {
      onNotify(err.message || "Review failed", "err");
    }
  };

  if (loading && !data) return <TableSkeleton rows={4} cols={4} />;

  return (
    <div className="space-y-5">
      <div className={tableCardClass}>
        <div className="px-5 py-3.5 border-b border-border-subtle">
          <h3 className="text-sm font-semibold text-ink">Team Expense Claims</h3>
        </div>
        {(data?.expenses || []).length === 0 ? (
          <p className="p-5 text-xs text-ink-muted">No expense claims submitted by your team.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-2.5 px-4">Employee</th>
                  <th className="py-2.5 px-4">Claim</th>
                  <th className="py-2.5 px-4">Amount</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.expenses.map((x: any) => (
                  <tr key={x.id} className={tableRowClass}>
                    <td className="py-2.5 px-4 font-semibold text-ink">{x.employeeName}</td>
                    <td className="py-2.5 px-4 text-xs">{x.title} <span className="text-ink-muted">({x.category})</span></td>
                    <td className="py-2.5 px-4 font-mono text-xs font-bold">{x.currency} {x.amount}</td>
                    <td className="py-2.5 px-4 text-xs uppercase font-semibold">{x.status}</td>
                    <td className="py-2.5 px-4 text-right space-x-2">
                      {x.status === "pending" && (
                        <>
                          <button type="button" onClick={() => reviewExpense(x.id, "approved")} className="text-xs font-semibold text-emerald-700 hover:underline">Approve</button>
                          <button type="button" onClick={() => reviewExpense(x.id, "rejected")} className="text-xs font-semibold text-rose-600 hover:underline">Reject</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={tableCardClass}>
        <div className="px-5 py-3.5 border-b border-border-subtle">
          <h3 className="text-sm font-semibold text-ink">Assigned Team Assets ({(data?.assets || []).length})</h3>
        </div>
        {(data?.assets || []).length === 0 ? (
          <p className="p-5 text-xs text-ink-muted">No company assets assigned to your reporting team.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-2.5 px-4">Asset</th>
                  <th className="py-2.5 px-4">Tag</th>
                  <th className="py-2.5 px-4">Assigned To</th>
                  <th className="py-2.5 px-4">Clearance</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.assets.map((a: any) => (
                  <tr key={a.id} className={tableRowClass}>
                    <td className="py-2.5 px-4 font-semibold text-ink text-xs">{a.name}</td>
                    <td className="py-2.5 px-4 font-mono text-xs">{a.assetTag}</td>
                    <td className="py-2.5 px-4 text-xs text-ink-muted">{a.employeeName}</td>
                    <td className="py-2.5 px-4 text-xs uppercase font-semibold">{a.clearanceStatus.replace(/_/g, " ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// TEAM COMMUNICATION & SCOPED REPORTS + CSV EXPORT
// ============================================================================
export const MssCommsReportsView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  const { apiFetch } = useAuth();
  const [reports, setReports] = useState<any>(null);
  const [comms, setComms] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState({ title: "", content: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [rep, com] = await Promise.all([
        apiFetch<any>("/api/mss/reports"),
        apiFetch<any>("/api/mss/communication"),
      ]);
      setReports(rep);
      setComms(com);
    } catch (err: any) {
      onNotify(err.message || "Failed to load reports", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const sendUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/mss/communication/announce", {
        method: "POST",
        body: JSON.stringify(msg),
      });
      onNotify("Team update sent");
      setMsg({ title: "", content: "" });
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to send update", "err");
    }
  };

  const downloadCsv = async () => {
    try {
      const csvText = await apiFetch<string>("/api/mss/reports/export");
      const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `team-report-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      onNotify(err.message || "CSV export failed", "err");
    }
  };

  if (loading && !reports) return <TableSkeleton rows={5} cols={4} />;
  const m = reports?.metrics || {};

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">Team Summary Report (Last 30 Days)</h3>
        <button type="button" onClick={downloadCsv} className={secondaryBtnClass}>
          <Download className="w-3.5 h-3.5" /> Export CSV
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <KpiCard
          label="Attendance Rate"
          value={`${m.attendanceRatePct || 0}%`}
          icon={BarChart3}
          tone="emerald"
        />
        <KpiCard
          label="Avg Allocation"
          value={`${m.avgAllocationPct || 0}%`}
          subtitle={`${m.benchCount || 0} on bench`}
          icon={FolderKanban}
          tone="teal"
        />
        <KpiCard
          label="Leave Days Taken"
          value={m.totalLeaveDays || 0}
          subtitle={`${m.overtimeHours || 0}h overtime`}
          icon={CalendarOff}
          tone="amber"
        />
        <KpiCard
          label="Training Done"
          value={`${m.trainingCompletionPct || 0}%`}
          subtitle={`Avg rating: ${m.avgRating || "—"}`}
          icon={GraduationCap}
          tone="orange"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Team Announcement / Recognition */}
        <div className={`${tableCardClass} lg:col-span-5 p-5 space-y-3`}>
          <h3 className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
            <Megaphone className="w-4 h-4 text-primary" /> Send Team Update / Recognition
          </h3>
          <p className="text-[11px] text-ink-muted">Visible only to your authorized reporting team.</p>
          <form onSubmit={sendUpdate} className="space-y-3">
            <input required placeholder="Title (e.g. Great sprint launch!)" value={msg.title} onChange={(e) => setMsg({ ...msg, title: e.target.value })} className={inputClass} />
            <textarea rows={3} required placeholder="Share an update or shoutout..." value={msg.content} onChange={(e) => setMsg({ ...msg, content: e.target.value })} className={inputClass} />
            <button type="submit" className={primaryBtnClass}>
              <Send className="w-3.5 h-3.5" /> Send to My Team
            </button>
          </form>
        </div>

        {/* Team Member Metrics Table */}
        <div className={`${tableCardClass} lg:col-span-7 overflow-hidden`}>
          <div className="px-5 py-3.5 border-b border-border-subtle">
            <h3 className="text-sm font-semibold text-ink">Member Breakdown</h3>
          </div>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-2.5 px-4">Employee</th>
                  <th className="py-2.5 px-4">Present</th>
                  <th className="py-2.5 px-4">Hours</th>
                  <th className="py-2.5 px-4">Leave</th>
                  <th className="py-2.5 px-4">Alloc %</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {(reports?.breakdown || []).map((b: any) => (
                  <tr key={b.employeeId} className={tableRowClass}>
                    <td className="py-2.5 px-4 font-semibold text-ink text-xs">{b.fullName}</td>
                    <td className="py-2.5 px-4 font-mono text-xs">{b.presentDays}</td>
                    <td className="py-2.5 px-4 font-mono text-xs">{b.hoursWorked}h</td>
                    <td className="py-2.5 px-4 font-mono text-xs">{b.leaveDays}d</td>
                    <td className="py-2.5 px-4 font-mono text-xs font-bold">{b.allocationPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {(comms?.announcements || []).length > 0 && (
        <div className={`${tableCardClass} p-5 space-y-2.5`}>
          <h3 className="text-sm font-semibold text-ink">Recent Announcements</h3>
          {comms.announcements.slice(0, 4).map((a: any) => (
            <div key={a.id} className="border-b last:border-b-0 border-stone-100 pb-2.5 last:pb-0">
              <p className="text-xs font-semibold text-ink">{a.title}</p>
              <p className="text-xs text-ink-muted mt-0.5">{a.content}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
