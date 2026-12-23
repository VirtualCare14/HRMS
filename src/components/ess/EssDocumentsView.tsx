import React, { useCallback, useEffect, useState } from "react";
import { Check, FileText, Plus, Upload } from "lucide-react";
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

const DOC_CATEGORIES = [
  "Offer Letter",
  "Appointment Letter",
  "Joining Letter",
  "Employment Agreement",
  "NDA",
  "Confirmation Letter",
  "Promotion Letter",
  "Transfer Letter",
  "HR Policy",
  "Identity Proof (PAN/ID)",
  "Photograph",
  "Experience Certificate",
  "Relieving Letter",
  "Other",
];

export const EssDocumentsView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  initialRequestOpen?: boolean;
  onConsumeIntent?: () => void;
}> = ({ onNotify, initialRequestOpen = false, onConsumeIntent }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [reqOpen, setReqOpen] = useState(false);
  const [uploadForm, setUploadForm] = useState({
    category: "Identity Proof (PAN/ID)",
    title: "",
    fileName: "",
    expiryDate: "",
    isPolicyDocument: false,
  });
  const [reqForm, setReqForm] = useState({
    documentType: "Bonafide Letter",
    purpose: "",
    notes: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/ess/documents");
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load documents", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (initialRequestOpen) {
      setReqOpen(true);
      onConsumeIntent?.();
    }
  }, [initialRequestOpen, onConsumeIntent]);

  const submitUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/ess/documents", {
        method: "POST",
        body: JSON.stringify({ ...uploadForm, expiryDate: uploadForm.expiryDate || null }),
      });
      onNotify("Document uploaded for HR verification");
      setUploadOpen(false);
      setUploadForm({ category: "Identity Proof (PAN/ID)", title: "", fileName: "", expiryDate: "", isPolicyDocument: false });
      load();
    } catch (err: any) {
      onNotify(err.message || "Upload failed", "err");
    }
  };

  const submitReq = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/ess/document-requests", {
        method: "POST",
        body: JSON.stringify(reqForm),
      });
      onNotify("HR document request submitted");
      setReqOpen(false);
      setReqForm({ documentType: "Bonafide Letter", purpose: "", notes: "" });
      load();
    } catch (err: any) {
      onNotify(err.message || "Request failed", "err");
    }
  };

  const verifyDoc = async (id: number, status: "verified" | "rejected") => {
    try {
      await apiFetch(`/api/ess/documents/${id}/verify`, {
        method: "POST",
        body: JSON.stringify({ status, rejectionReason: status === "rejected" ? "Please upload a clearer copy" : undefined }),
      });
      onNotify(`Document marked ${status}`);
      load();
    } catch (err: any) {
      onNotify(err.message || "Action failed", "err");
    }
  };

  const ackDoc = async (id: number) => {
    try {
      await apiFetch(`/api/ess/documents/${id}/ack`, { method: "POST" });
      onNotify("Document acknowledged");
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to acknowledge", "err");
    }
  };

  if (loading || !data) return <TableSkeleton rows={5} cols={4} />;

  return (
    <div className="space-y-5">
      <div className={`${tableCardClass} p-5 flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-2">
            <FileText className="w-4 h-4 text-orange-600" /> Centralized Document Library
          </h2>
          <p className="text-[11px] text-ink-muted mt-0.5">
            Employment letters, policies, identity documents, and HR document requests
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setReqOpen(true)} className={secondaryBtnClass}>
            <Plus className="w-3.5 h-3.5" /> Request HR Document
          </button>
          <button type="button" onClick={() => setUploadOpen(true)} className={primaryBtnClass}>
            <Upload className="w-3.5 h-3.5" /> Upload Document
          </button>
        </div>
      </div>

      <div className={tableCardClass}>
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr className={tableHeadRowClass}>
                <th className="py-3 px-4">Document</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">File</th>
                <th className="py-3 px-4">Expiry</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className={tableBodyClass}>
              {(data.documents || []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-ink-muted">
                    No documents uploaded yet.
                  </td>
                </tr>
              ) : (
                (data.documents || []).map((d: any) => (
                  <tr key={d.id} className={tableRowClass}>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-ink">{d.title}</p>
                      {d.rejectionReason && <p className="text-[11px] text-rose-600">{d.rejectionReason}</p>}
                    </td>
                    <td className="py-3 px-4 text-ink-muted">{d.category}</td>
                    <td className="py-3 px-4 font-mono text-[11px] text-ink-muted">{d.fileName}</td>
                    <td className="py-3 px-4 font-mono text-[11px] text-ink-muted">{d.expiryDate || "—"}</td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${
                        d.status === "verified" ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : d.status === "rejected" ? "bg-rose-50 text-rose-700 border-rose-200"
                        : "bg-amber-50 text-amber-700 border-amber-200"
                      }`}>
                        {d.status || (d.verified ? "verified" : "pending")}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      {!d.acknowledgedAt && d.isPolicyDocument && (
                        <button type="button" onClick={() => ackDoc(d.id)} className="text-xs font-semibold text-primary hover:underline">
                          Acknowledge
                        </button>
                      )}
                      {data.canVerify && d.status !== "verified" && (
                        <button type="button" onClick={() => verifyDoc(d.id, "verified")} className="text-xs font-semibold text-emerald-700 hover:underline">
                          <Check className="w-3 h-3 inline" /> Verify
                        </button>
                      )}
                      {data.canVerify && d.status !== "rejected" && (
                        <button type="button" onClick={() => verifyDoc(d.id, "rejected")} className="text-xs font-semibold text-rose-600 hover:underline">
                          Reject
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Document Requests */}
      <div className={tableCardClass}>
        <div className="px-5 py-3.5 border-b border-border-subtle">
          <h3 className="text-sm font-semibold text-ink">HR Document Requests ({(data.requests || []).length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr className={tableHeadRowClass}>
                <th className="py-3 px-4">Document Type</th>
                <th className="py-3 px-4">Purpose</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Notes</th>
              </tr>
            </thead>
            <tbody className={tableBodyClass}>
              {(data.requests || []).length === 0 ? (
                <tr><td colSpan={4} className="py-6 text-center text-xs text-ink-muted">No document requests submitted.</td></tr>
              ) : (
                (data.requests || []).map((r: any) => (
                  <tr key={r.id} className={tableRowClass}>
                    <td className="py-3 px-4 font-semibold text-ink">{r.documentType}</td>
                    <td className="py-3 px-4 text-ink-muted">{r.purpose}</td>
                    <td className="py-3 px-4"><span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-stone-100 text-ink">{r.status}</span></td>
                    <td className="py-3 px-4 text-ink-muted">{r.reviewNotes || "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Drawer open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload Document">
        <form onSubmit={submitUpload} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Category</label>
            <select value={uploadForm.category} onChange={(e) => setUploadForm({ ...uploadForm, category: e.target.value })} className={inputClass}>
              {DOC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Title</label>
            <input required value={uploadForm.title} onChange={(e) => setUploadForm({ ...uploadForm, title: e.target.value })} className={inputClass} placeholder="PAN Card" />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">File Name</label>
            <input required value={uploadForm.fileName} onChange={(e) => setUploadForm({ ...uploadForm, fileName: e.target.value })} className={inputClass} placeholder="pan-card.pdf" />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Expiry Date (Optional)</label>
            <input type="date" value={uploadForm.expiryDate} onChange={(e) => setUploadForm({ ...uploadForm, expiryDate: e.target.value })} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setUploadOpen(false)} className={secondaryBtnClass}>Cancel</button>
            <button type="submit" className={primaryBtnClass}>Upload</button>
          </div>
        </form>
      </Drawer>

      <Drawer open={reqOpen} onClose={() => setReqOpen(false)} title="Request HR Document">
        <form onSubmit={submitReq} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Document Type</label>
            <select value={reqForm.documentType} onChange={(e) => setReqForm({ ...reqForm, documentType: e.target.value })} className={inputClass}>
              <option value="Bonafide Letter">Bonafide Letter</option>
              <option value="Experience Certificate">Experience Certificate</option>
              <option value="Employment Verification Letter">Employment Verification Letter</option>
              <option value="Offer / Appointment Copy">Offer / Appointment Copy</option>
              <option value="Address Proof Letter">Address Proof Letter</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Purpose</label>
            <input required value={reqForm.purpose} onChange={(e) => setReqForm({ ...reqForm, purpose: e.target.value })} className={inputClass} placeholder="Visa / Bank / Higher Studies" />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Additional Notes</label>
            <textarea rows={2} value={reqForm.notes} onChange={(e) => setReqForm({ ...reqForm, notes: e.target.value })} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setReqOpen(false)} className={secondaryBtnClass}>Cancel</button>
            <button type="submit" className={primaryBtnClass}>Submit Request</button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};
