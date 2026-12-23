import React, { useCallback, useEffect, useState } from "react";
import { Award, GraduationCap, Plus, Target } from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  Drawer,
  TableSkeleton,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
  tableCardClass,
} from "../ui/Primitives.tsx";

export const EssGrowthView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  const { apiFetch } = useAuth();
  const [perf, setPerf] = useState<any>(null);
  const [train, setTrain] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [goalOpen, setGoalOpen] = useState(false);
  const [selfOpen, setSelfOpen] = useState(false);
  const [trainOpen, setTrainOpen] = useState(false);

  const [goalForm, setGoalForm] = useState({ title: "", kpiMetric: "", targetValue: "", cycle: "2026-Q4", category: "goal" });
  const [selfForm, setSelfForm] = useState({ cycle: "2026-Q4", selfRating: 4, selfAppraisal: "" });
  const [trainForm, setTrainForm] = useState({ title: "", category: "Technical", scheduledDate: new Date().toISOString().slice(0, 10), durationHours: 2, isMandatory: false });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, t] = await Promise.all([
        apiFetch<any>("/api/ess/performance"),
        apiFetch<any>("/api/ess/training"),
      ]);
      setPerf(p);
      setTrain(t);
    } catch (err: any) {
      onNotify(err.message || "Failed to load growth data", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const addGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/ess/performance/goals", { method: "POST", body: JSON.stringify(goalForm) });
      onNotify("Goal added");
      setGoalOpen(false);
      setGoalForm({ title: "", kpiMetric: "", targetValue: "", cycle: "2026-Q4", category: "goal" });
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed", "err");
    }
  };

  const updateProgress = async (id: number, progressPct: number) => {
    try {
      await apiFetch(`/api/ess/performance/goals/${id}`, { method: "PUT", body: JSON.stringify({ progressPct }) });
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed", "err");
    }
  };

  const submitSelf = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/ess/performance/reviews/self", { method: "POST", body: JSON.stringify(selfForm) });
      onNotify("Self-appraisal submitted");
      setSelfOpen(false);
      setSelfForm({ cycle: "2026-Q4", selfRating: 4, selfAppraisal: "" });
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed", "err");
    }
  };

  const createTraining = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/ess/training", { method: "POST", body: JSON.stringify(trainForm) });
      onNotify("Training added to catalog");
      setTrainOpen(false);
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed", "err");
    }
  };

  const enrollTraining = async (id: number) => {
    try {
      await apiFetch(`/api/ess/training/${id}/enroll`, { method: "POST" });
      onNotify("Enrolled in training");
      load();
    } catch (err: any) {
      onNotify(err.message || "Already enrolled", "err");
    }
  };

  const completeTraining = async (id: number) => {
    try {
      await apiFetch(`/api/ess/training/assignments/${id}`, { method: "PUT", body: JSON.stringify({ status: "completed" }) });
      onNotify("Training marked completed");
      load();
    } catch (err: any) {
      onNotify(err.message || "Update failed", "err");
    }
  };

  if (loading || !perf || !train) return <TableSkeleton rows={5} cols={3} />;

  return (
    <div className="space-y-6">
      {/* Performance Goals & KPIs */}
      <div className={`${tableCardClass} p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-2">
            <Target className="w-4 h-4 text-orange-600" /> My Goals & KPIs ({perf.goals.length})
          </h2>
          <div className="flex gap-2">
            <button type="button" onClick={() => setSelfOpen(true)} className={secondaryBtnClass}>
              <Award className="w-3.5 h-3.5" /> Self-Appraisal
            </button>
            <button type="button" onClick={() => setGoalOpen(true)} className={primaryBtnClass}>
              <Plus className="w-3.5 h-3.5" /> Add Goal
            </button>
          </div>
        </div>
        {perf.goals.length === 0 ? (
          <p className="text-xs text-ink-muted py-4">No goals or KPIs created yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {perf.goals.map((g: any) => (
              <div key={g.id} className="p-4 rounded-xl border border-border-subtle space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-ink">{g.title}</p>
                    <p className="text-[10px] text-ink-muted uppercase">{g.cycle} · {g.category} {g.targetValue ? `· Target: ${g.targetValue}` : ""}</p>
                  </div>
                  <span className="font-mono text-xs font-bold text-primary">{g.progressPct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={g.progressPct}
                  onChange={(e) => updateProgress(g.id, Number(e.target.value))}
                  className="w-full accent-orange-600"
                />
              </div>
            ))}
          </div>
        )}

        {perf.reviews.length > 0 && (
          <div className="pt-4 border-t border-border-subtle space-y-2">
            <h3 className="text-xs font-semibold text-ink">Appraisal History</h3>
            {perf.reviews.map((r: any) => (
              <div key={r.id} className="p-3 rounded-xl bg-stone-50 border border-border-subtle text-xs flex flex-wrap justify-between gap-2">
                <div>
                  <p className="font-semibold text-ink">{r.cycle} — Self Rating: {r.selfRating || "—"}/5</p>
                  <p className="text-ink-muted mt-0.5">{r.selfAppraisal}</p>
                  {r.managerFeedback && <p className="text-emerald-700 mt-1 font-medium">Manager Feedback: {r.managerFeedback}</p>}
                </div>
                <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full bg-white border border-border-subtle h-fit">
                  {r.status.replace("_", " ")}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Learning & Development */}
      <div className={`${tableCardClass} p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-emerald-600" /> Learning & Development
          </h2>
          {train.canManage && (
            <button type="button" onClick={() => setTrainOpen(true)} className={secondaryBtnClass}>
              <Plus className="w-3.5 h-3.5" /> Add Training
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {train.myAssignments.map((a: any) => (
            <div key={a.id} className="p-3.5 rounded-xl border border-border-subtle flex items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-semibold text-ink">{a.title}</p>
                <p className="text-[11px] text-ink-muted">{a.category} · {a.durationHours}h · {a.scheduledDate}</p>
              </div>
              {a.status === "completed" ? (
                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">Completed</span>
              ) : (
                <button type="button" onClick={() => completeTraining(a.id)} className="text-xs font-semibold text-primary hover:underline">Mark Done</button>
              )}
            </div>
          ))}
        </div>

        {train.catalog.length > 0 && (
          <div className="pt-3 border-t border-border-subtle space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Training Calendar</p>
            <div className="divide-y divide-stone-100">
              {train.catalog.map((t: any) => {
                const enrolled = train.myAssignments.some((a: any) => a.trainingId === t.id);
                return (
                  <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-medium text-ink">{t.title} {t.isMandatory && <span className="ml-1 text-[10px] text-rose-600 font-semibold">Mandatory</span>}</p>
                      <p className="text-[11px] text-ink-muted">{t.scheduledDate} · {t.durationHours}h</p>
                    </div>
                    {!enrolled && (
                      <button type="button" onClick={() => enrollTraining(t.id)} className="text-xs font-semibold text-primary hover:underline">Enroll</button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <Drawer open={goalOpen} onClose={() => setGoalOpen(false)} title="Add Performance Goal / KPI">
        <form onSubmit={addGoal} className="space-y-4">
          <input required placeholder="Goal title" value={goalForm.title} onChange={(e) => setGoalForm({ ...goalForm, title: e.target.value })} className={inputClass} />
          <div className="grid grid-cols-2 gap-3">
            <input placeholder="KPI Metric" value={goalForm.kpiMetric} onChange={(e) => setGoalForm({ ...goalForm, kpiMetric: e.target.value })} className={inputClass} />
            <input placeholder="Target (e.g. 95%)" value={goalForm.targetValue} onChange={(e) => setGoalForm({ ...goalForm, targetValue: e.target.value })} className={inputClass} />
          </div>
          <select value={goalForm.category} onChange={(e) => setGoalForm({ ...goalForm, category: e.target.value })} className={inputClass}>
            <option value="goal">Goal</option><option value="kpi">KPI</option><option value="development">Development Goal</option>
          </select>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setGoalOpen(false)} className={secondaryBtnClass}>Cancel</button><button type="submit" className={primaryBtnClass}>Save Goal</button></div>
        </form>
      </Drawer>

      <Drawer open={selfOpen} onClose={() => setSelfOpen(false)} title="Submit Self-Appraisal">
        <form onSubmit={submitSelf} className="space-y-4">
          <input required placeholder="Cycle (e.g. 2026-Q4)" value={selfForm.cycle} onChange={(e) => setSelfForm({ ...selfForm, cycle: e.target.value })} className={inputClass} />
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Self Rating (1–5)</label>
            <input type="number" min={1} max={5} required value={selfForm.selfRating} onChange={(e) => setSelfForm({ ...selfForm, selfRating: Number(e.target.value) })} className={inputClass} />
          </div>
          <textarea rows={4} required placeholder="Summarize your achievements, impact, and growth areas..." value={selfForm.selfAppraisal} onChange={(e) => setSelfForm({ ...selfForm, selfAppraisal: e.target.value })} className={inputClass} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setSelfOpen(false)} className={secondaryBtnClass}>Cancel</button><button type="submit" className={primaryBtnClass}>Submit Appraisal</button></div>
        </form>
      </Drawer>

      <Drawer open={trainOpen} onClose={() => setTrainOpen(false)} title="Create Training Session">
        <form onSubmit={createTraining} className="space-y-4">
          <input required placeholder="Training title" value={trainForm.title} onChange={(e) => setTrainForm({ ...trainForm, title: e.target.value })} className={inputClass} />
          <div className="grid grid-cols-2 gap-3">
            <input type="date" required value={trainForm.scheduledDate} onChange={(e) => setTrainForm({ ...trainForm, scheduledDate: e.target.value })} className={inputClass} />
            <input type="number" step="0.5" min={0.5} value={trainForm.durationHours} onChange={(e) => setTrainForm({ ...trainForm, durationHours: Number(e.target.value) })} className={inputClass} />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-ink"><input type="checkbox" checked={trainForm.isMandatory} onChange={(e) => setTrainForm({ ...trainForm, isMandatory: e.target.checked })} /> Mandatory training</label>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setTrainOpen(false)} className={secondaryBtnClass}>Cancel</button><button type="submit" className={primaryBtnClass}>Publish</button></div>
        </form>
      </Drawer>
    </div>
  );
};
