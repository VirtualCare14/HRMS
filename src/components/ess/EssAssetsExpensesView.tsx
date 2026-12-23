import React, { useCallback, useEffect, useState } from "react";
import { Laptop, Plus, Receipt } from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  Drawer,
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

export const EssAssetsExpensesView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  const { apiFetch } = useAuth();
  const [assetData, setAssetData] = useState<any>(null);
  const [expenseData, setExpenseData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [assetOpen, setAssetOpen] = useState(false);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [reqTarget, setReqTarget] = useState<{ id: number; type: "issue" | "return"; name: string } | null>(null);
  const [reqDesc, setReqDesc] = useState("");

  const [assetForm, setAssetForm] = useState({
    assetTag: "",
    category: "laptop",
    name: "",
    brand: "",
    serialNumber: "",
    assignedEmployeeId: "",
  });

  const [expForm, setExpForm] = useState({
    category: "travel",
    title: "",
    expenseDate: new Date().toISOString().slice(0, 10),
    amount: "",
    currency: "INR",
    receiptFileName: "",
    description: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [a, e] = await Promise.all([
        apiFetch<any>("/api/ess/assets"),
        apiFetch<any>("/api/ess/expenses"),
      ]);
      setAssetData(a);
      setExpenseData(e);
    } catch (err: any) {
      onNotify(err.message || "Failed to load assets & expenses", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const acknowledge = async (id: number) => {
    try {
      await apiFetch(`/api/ess/assets/${id}/acknowledge`, { method: "POST" });
      onNotify("Asset acknowledged");
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed", "err");
    }
  };

  const submitAssetReq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqTarget) return;
    try {
      await apiFetch(`/api/ess/assets/${reqTarget.id}/request`, {
        method: "POST",
        body: JSON.stringify({ requestType: reqTarget.type, description: reqDesc }),
      });
      onNotify("Asset request submitted");
      setReqTarget(null);
      setReqDesc("");
      load();
    } catch (err: any) {
      onNotify(err.message || "Request failed", "err");
    }
  };

  const createAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/ess/assets", {
        method: "POST",
        body: JSON.stringify({
          ...assetForm,
          assignedEmployeeId: assetForm.assignedEmployeeId ? Number(assetForm.assignedEmployeeId) : null,
        }),
      });
      onNotify("Asset added");
      setAssetOpen(false);
      setAssetForm({ assetTag: "", category: "laptop", name: "", brand: "", serialNumber: "", assignedEmployeeId: "" });
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to add asset", "err");
    }
  };

  const createExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/ess/expenses", {
        method: "POST",
        body: JSON.stringify({ ...expForm, amount: Number(expForm.amount) }),
      });
      onNotify("Expense claim submitted");
      setExpenseOpen(false);
      setExpForm({ category: "travel", title: "", expenseDate: new Date().toISOString().slice(0, 10), amount: "", currency: "INR", receiptFileName: "", description: "" });
      load();
    } catch (err: any) {
      onNotify(err.message || "Expense submission failed", "err");
    }
  };

  const reviewExpense = async (id: number, status: "approved" | "rejected" | "paid") => {
    try {
      await apiFetch(`/api/ess/expenses/${id}/review`, { method: "POST", body: JSON.stringify({ status }) });
      onNotify(`Expense marked ${status}`);
      load();
    } catch (err: any) {
      onNotify(err.message || "Review failed", "err");
    }
  };

  if (loading || !assetData || !expenseData) return <TableSkeleton rows={5} cols={4} />;

  return (
    <div className="space-y-6">
      {/* Assets */}
      <div className={tableCardClass}>
        <div className="px-5 py-4 border-b border-border-subtle flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-2">
            <Laptop className="w-4 h-4 text-orange-600" /> My Assets ({assetData.assets.length})
          </h2>
          {assetData.canManage && (
            <button type="button" onClick={() => setAssetOpen(true)} className={secondaryBtnClass}>
              <Plus className="w-3.5 h-3.5" /> Assign Asset
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr className={tableHeadRowClass}>
                <th className="py-3 px-4">Asset</th>
                <th className="py-3 px-4">Serial / Tag</th>
                <th className="py-3 px-4">Issued</th>
                <th className="py-3 px-4">Clearance</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className={tableBodyClass}>
              {assetData.assets.length === 0 ? (
                <tr><td colSpan={5} className="py-8 text-center text-xs text-ink-muted">No company assets assigned yet.</td></tr>
              ) : (
                assetData.assets.map((a: any) => (
                  <tr key={a.id} className={tableRowClass}>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-ink">{a.name}</p>
                      <p className="text-[11px] text-ink-muted uppercase">{a.category.replace("_", " ")} {a.brand ? `· ${a.brand}` : ""}</p>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-ink-muted">{a.assetTag} {a.serialNumber ? `· ${a.serialNumber}` : ""}</td>
                    <td className="py-3 px-4 font-mono text-xs text-ink-muted">{a.issuedDate || "—"}</td>
                    <td className="py-3 px-4"><span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-stone-100 text-ink">{a.clearanceStatus.replace("_", " ")}</span></td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap text-xs">
                      {!a.acknowledgedAt && (
                        <button type="button" onClick={() => acknowledge(a.id)} className="text-emerald-700 font-semibold hover:underline">Acknowledge</button>
                      )}
                      <button type="button" onClick={() => setReqTarget({ id: a.id, type: "issue", name: a.name })} className="text-amber-700 font-semibold hover:underline">Issue</button>
                      <button type="button" onClick={() => setReqTarget({ id: a.id, type: "return", name: a.name })} className="text-rose-600 font-semibold hover:underline">Return</button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Expenses (No Payroll Dependency) */}
      <div className={tableCardClass}>
        <div className="px-5 py-4 border-b border-border-subtle flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-2">
              <Receipt className="w-4 h-4 text-emerald-600" /> Expenses & Reimbursements ({expenseData.expenses.length})
            </h2>
            <p className="text-[11px] text-ink-muted">Standalone reimbursement claims without payroll processing dependency</p>
          </div>
          <button type="button" onClick={() => setExpenseOpen(true)} className={primaryBtnClass}>
            <Plus className="w-3.5 h-3.5" /> New Expense Claim
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr className={tableHeadRowClass}>
                <th className="py-3 px-4">Title</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Status</th>
                {expenseData.canReview && <th className="py-3 px-4 text-right">Review</th>}
              </tr>
            </thead>
            <tbody className={tableBodyClass}>
              {expenseData.expenses.length === 0 ? (
                <tr><td colSpan={6} className="py-8 text-center text-xs text-ink-muted">No expense claims submitted yet.</td></tr>
              ) : (
                expenseData.expenses.map((ex: any) => (
                  <tr key={ex.id} className={tableRowClass}>
                    <td className="py-3 px-4 font-semibold text-ink">{ex.title}</td>
                    <td className="py-3 px-4 text-ink-muted capitalize">{ex.category.replace("_", " ")}</td>
                    <td className="py-3 px-4 font-mono text-xs text-ink-muted">{ex.expenseDate}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-ink">{ex.currency} {ex.amount}</td>
                    <td className="py-3 px-4"><span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${ex.status === "approved" || ex.status === "paid" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : ex.status === "rejected" ? "bg-rose-50 text-rose-700 border-rose-200" : "bg-amber-50 text-amber-700 border-amber-200"}`}>{ex.status}</span></td>
                    {expenseData.canReview && (
                      <td className="py-3 px-4 text-right space-x-2 text-xs">
                        {ex.status === "pending" && (
                          <>
                            <button type="button" onClick={() => reviewExpense(ex.id, "approved")} className="text-emerald-700 font-semibold hover:underline">Approve</button>
                            <button type="button" onClick={() => reviewExpense(ex.id, "rejected")} className="text-rose-600 font-semibold hover:underline">Reject</button>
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
      </div>

      <Drawer open={Boolean(reqTarget)} onClose={() => setReqTarget(null)} title={reqTarget?.type === "return" ? "Request Asset Return" : "Report Asset Issue"} subtitle={reqTarget?.name}>
        <form onSubmit={submitAssetReq} className="space-y-4">
          <textarea rows={3} required value={reqDesc} onChange={(e) => setReqDesc(e.target.value)} className={inputClass} placeholder="Describe the issue or return details..." />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReqTarget(null)} className={secondaryBtnClass}>Cancel</button>
            <button type="submit" className={primaryBtnClass}>Submit</button>
          </div>
        </form>
      </Drawer>

      <Drawer open={assetOpen} onClose={() => setAssetOpen(false)} title="Assign Company Asset">
        <form onSubmit={createAsset} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <input required placeholder="Asset Tag (LAP-01)" value={assetForm.assetTag} onChange={(e) => setAssetForm({ ...assetForm, assetTag: e.target.value })} className={inputClass} />
            <select value={assetForm.category} onChange={(e) => setAssetForm({ ...assetForm, category: e.target.value })} className={inputClass}>
              <option value="laptop">Laptop</option><option value="mobile">Mobile</option><option value="id_card">ID Card</option><option value="sim_card">SIM Card</option><option value="other">Other</option>
            </select>
          </div>
          <input required placeholder="Asset Name (MacBook Pro 14)" value={assetForm.name} onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })} className={inputClass} />
          <input placeholder="Serial Number" value={assetForm.serialNumber} onChange={(e) => setAssetForm({ ...assetForm, serialNumber: e.target.value })} className={inputClass} />
          <select value={assetForm.assignedEmployeeId} onChange={(e) => setAssetForm({ ...assetForm, assignedEmployeeId: e.target.value })} className={inputClass}>
            <option value="">Unassigned (Inventory)</option>
            {(assetData.employees || []).map((e: any) => <option key={e.id} value={e.id}>{e.fullName}</option>)}
          </select>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setAssetOpen(false)} className={secondaryBtnClass}>Cancel</button><button type="submit" className={primaryBtnClass}>Save Asset</button></div>
        </form>
      </Drawer>

      <Drawer open={expenseOpen} onClose={() => setExpenseOpen(false)} title="Submit Expense Claim">
        <form onSubmit={createExpense} className="space-y-4">
          <select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} className={inputClass}>
            <option value="travel">Travel</option><option value="food">Food</option><option value="fuel">Fuel</option><option value="accommodation">Accommodation</option><option value="mobile_internet">Mobile / Internet</option><option value="other">Other</option>
          </select>
          <input required placeholder="Expense title" value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} className={inputClass} />
          <div className="grid grid-cols-2 gap-3">
            <input type="date" required value={expForm.expenseDate} onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })} className={inputClass} />
            <input type="number" step="0.01" required placeholder="Amount" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} className={inputClass} />
          </div>
          <input placeholder="Bill / Receipt filename (optional)" value={expForm.receiptFileName} onChange={(e) => setExpForm({ ...expForm, receiptFileName: e.target.value })} className={inputClass} />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setExpenseOpen(false)} className={secondaryBtnClass}>Cancel</button><button type="submit" className={primaryBtnClass}>Submit Claim</button></div>
        </form>
      </Drawer>
    </div>
  );
};
