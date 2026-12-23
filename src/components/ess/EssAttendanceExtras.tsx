import React, { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  Drawer,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
  tableBodyClass,
  tableCardClass,
  tableClass,
  tableHeadRowClass,
  tableRowClass,
} from "../ui/Primitives.tsx";

export const EssAttendanceExtras: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<any>({ requests: [], canReview: false });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    requestType: "wfh" as "wfh" | "on_duty" | "comp_off",
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    reason: "",
  });

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<any>("/api/ess/attendance-requests");
      setData(res);
    } catch {
      // keep silent
    }
  }, [apiFetch]);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/ess/attendance-requests", { method: "POST", body: JSON.stringify(form) });
      onNotify("Request submitted");
      setOpen(false);
      setForm((f) => ({ ...f, reason: "" }));
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed", "err");
    }
  };

  const review = async (id: number, decision: "approved" | "rejected") => {
    try {
      await apiFetch(`/api/ess/attendance-requests/${id}/review`, { method: "POST", body: JSON.stringify({ decision }) });
      onNotify(`Request ${decision}`);
      load();
    } catch (err: any) {
      onNotify(err.message || "Review failed", "err");
    }
  };

  return (
    <div className={tableCardClass}>
      <div className="px-5 py-4 border-b border-border-subtle flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-ink">WFH, On-Duty & Comp-Off Requests</h3>
          <p className="text-[11px] text-ink-muted">Remote work, official duty, and compensatory off requests</p>
        </div>
        <button type="button" onClick={() => setOpen(true)} className={secondaryBtnClass}>
          <Plus className="w-3.5 h-3.5" /> New Request
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className={tableClass}>
          <thead>
            <tr className={tableHeadRowClass}>
              <th className="py-2.5 px-4">Type</th>
              <th className="py-2.5 px-4">Dates</th>
              <th className="py-2.5 px-4">Reason</th>
              <th className="py-2.5 px-4">Status</th>
              {data.canReview && <th className="py-2.5 px-4 text-right">Action</th>}
            </tr>
          </thead>
          <tbody className={tableBodyClass}>
            {data.requests.length === 0 ? (
              <tr><td colSpan={5} className="py-6 text-center text-xs text-ink-muted">No WFH / On-Duty / Comp-Off requests yet.</td></tr>
            ) : (
              data.requests.map((r: any) => (
                <tr key={r.id} className={tableRowClass}>
                  <td className="py-2.5 px-4 font-semibold uppercase text-[11px] text-ink">{r.requestType.replace("_", " ")}</td>
                  <td className="py-2.5 px-4 font-mono text-xs text-ink-muted">{r.startDate} → {r.endDate}</td>
                  <td className="py-2.5 px-4 text-xs text-ink-muted">{r.reason}</td>
                  <td className="py-2.5 px-4"><span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-stone-100 text-ink">{r.status}</span></td>
                  {data.canReview && (
                    <td className="py-2.5 px-4 text-right space-x-2 text-xs">
                      {r.status === "pending" && (
                        <>
                          <button type="button" onClick={() => review(r.id, "approved")} className="text-emerald-700 font-semibold hover:underline">Approve</button>
                          <button type="button" onClick={() => review(r.id, "rejected")} className="text-rose-600 font-semibold hover:underline">Reject</button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Drawer open={open} onClose={() => setOpen(false)} title="Submit WFH / On-Duty / Comp-Off Request">
        <form onSubmit={submit} className="space-y-4">
          <select value={form.requestType} onChange={(e) => setForm({ ...form, requestType: e.target.value as any })} className={inputClass}>
            <option value="wfh">Work From Home</option>
            <option value="on_duty">On Duty</option>
            <option value="comp_off">Comp-Off</option>
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input type="date" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className={inputClass} />
            <input type="date" required value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className={inputClass} />
          </div>
          <textarea rows={3} required placeholder="Reason..." value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={inputClass} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setOpen(false)} className={secondaryBtnClass}>Cancel</button><button type="submit" className={primaryBtnClass}>Submit</button></div>
        </form>
      </Drawer>
    </div>
  );
};
