import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Circle,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  Drawer,
  TableSkeleton,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
  tableCardClass,
} from "../ui/Primitives.tsx";

const LIFECYCLE_STEPS = [
  { key: "personal_info", label: "Personal Details" },
  { key: "identity_docs", label: "Documents" },
  { key: "bank_nominee", label: "Bank Details" },
  { key: "policies_ack", label: "Policies" },
  { key: "joining_forms", label: "Joining Formalities" },
];

export const EssOnboardingView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/ess/onboarding");
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load onboarding", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const respondOffer = async (decision: "accepted" | "rejected") => {
    try {
      await apiFetch("/api/ess/onboarding/offer/respond", {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      onNotify(decision === "accepted" ? "Offer accepted! Welcome aboard." : "Offer declined.");
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to respond", "err");
    }
  };

  const toggleItem = async (key: string, completed: boolean) => {
    try {
      await apiFetch("/api/ess/onboarding/checklist", {
        method: "PUT",
        body: JSON.stringify({ key, completed }),
      });
      load();
    } catch (err: any) {
      onNotify(err.message || "Update failed", "err");
    }
  };

  const ackPolicy = async (key: string, title: string) => {
    try {
      await apiFetch("/api/ess/onboarding/policy/ack", {
        method: "POST",
        body: JSON.stringify({ key, title }),
      });
      onNotify(`Acknowledged: ${title}`);
      load();
    } catch (err: any) {
      onNotify(err.message || "Acknowledgement failed", "err");
    }
  };

  if (loading || !data) return <TableSkeleton rows={5} cols={3} />;
  if (!data.record) {
    return (
      <div className={`${tableCardClass} p-6 text-xs text-ink-muted`}>
        No employee record is linked to this account for onboarding tracking.
      </div>
    );
  }

  const rec = data.record;
  const checklist: any[] = rec.checklist || [];
  const completedCount = checklist.filter((c) => c.completed).length;
  const pct = checklist.length ? Math.round((completedCount / checklist.length) * 100) : 100;
  const ackedKeys = new Set((rec.acknowledgedPolicies || []).map((p: any) => p.key));

  return (
    <div className="space-y-5">
      {/* Lifecycle Visual Stepper */}
      <div className={`${tableCardClass} p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-ink">Onboarding & Lifecycle Progress</h2>
            <p className="text-[11px] text-ink-muted mt-0.5">
              Stage: <span className="font-semibold uppercase text-orange-700">{rec.lifecycleStage.replace(/_/g, " ")}</span> · Joining Date:{" "}
              <span className="font-mono text-ink">{data.employee?.dateOfJoining || "—"}</span>
            </p>
          </div>
          <span className="font-mono text-sm font-bold text-emerald-700">{pct}% Complete</span>
        </div>

        <div className="h-2 rounded-full bg-stone-100 overflow-hidden">
          <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {LIFECYCLE_STEPS.map((st) => {
            const done = checklist.find((c) => c.key === st.key)?.completed;
            return (
              <span
                key={st.key}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium ${
                  done
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-stone-50 border-border-subtle text-ink-muted"
                }`}
              >
                {done ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <Circle className="w-3.5 h-3.5 text-slate-400" />}
                {st.label}
              </span>
            );
          })}
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium ${
              pct === 100
                ? "bg-stone-900 border-stone-900 text-white"
                : "bg-stone-50 border-border-subtle text-ink-muted"
            }`}
          >
            Completed
          </span>
        </div>
      </div>

      {/* Offer Letter Card */}
      {rec.offerStatus === "pending" && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-amber-950">{rec.offerTitle || "Offer of Employment"}</h3>
            <p className="text-xs text-amber-800 mt-0.5">
              Please review and respond to your offer to begin pre-onboarding formalities.
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => respondOffer("rejected")} className={secondaryBtnClass}>
              Decline Offer
            </button>
            <button type="button" onClick={() => respondOffer("accepted")} className={primaryBtnClass}>
              Accept Offer
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Checklist */}
        <div className={`${tableCardClass} lg:col-span-7 p-5 space-y-3`}>
          <h3 className="text-sm font-semibold text-ink">Onboarding Checklist</h3>
          <div className="divide-y divide-stone-100">
            {checklist.map((item) => (
              <div key={item.key} className="py-3 flex items-start justify-between gap-3">
                <label className="flex items-start gap-2.5 cursor-pointer flex-1">
                  <input
                    type="checkbox"
                    checked={Boolean(item.completed)}
                    onChange={(e) => toggleItem(item.key, e.target.checked)}
                    className="mt-0.5"
                  />
                  <div>
                    <p className={`text-xs font-medium ${item.completed ? "line-through text-ink-muted" : "text-ink"}`}>
                      {item.label}
                    </p>
                    <p className="text-[10px] text-ink-muted">{item.category}</p>
                  </div>
                </label>
                {item.verifiedByHr ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                    <ShieldCheck className="w-3 h-3" /> Verified
                  </span>
                ) : (
                  <span className="text-[10px] text-ink-muted">{item.completed ? "Pending HR" : "Pending"}</span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Policies */}
        <div className={`${tableCardClass} lg:col-span-5 p-5 space-y-3`}>
          <h3 className="text-sm font-semibold text-ink">Company Policies & Acknowledgement</h3>
          <div className="space-y-2.5">
            {(data.policies || []).map((pol: any) => {
              const accepted = ackedKeys.has(pol.key);
              return (
                <div key={pol.key} className="p-3 rounded-xl border border-border-subtle flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-ink">{pol.title}</p>
                    <p className="text-[10px] text-ink-muted">
                      {accepted ? "Electronically acknowledged" : "Pending your acceptance"}
                    </p>
                  </div>
                  {accepted ? (
                    <span className="text-[11px] font-semibold text-emerald-700">Accepted</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => ackPolicy(pol.key, pol.title)}
                      className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-stone-900 text-white hover:bg-stone-800 whitespace-nowrap"
                    >
                      Accept
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export const EssProfileView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reqOpen, setReqOpen] = useState(false);
  const [reqForm, setReqForm] = useState({ field: "designation", requestedValue: "", reason: "" });

  const [form, setForm] = useState({
    phone: "",
    alternatePhone: "",
    personalEmail: "",
    bloodGroup: "",
    maritalStatus: "",
    nationality: "",
    currentAddress: "",
    permanentAddress: "",
    bankAccountHolder: "",
    bankName: "",
    bankAccountNumber: "",
    bankIfscCode: "",
    panNumber: "",
    nationalIdNumber: "",
    nomineeName: "",
    nomineeRelation: "",
    nomineeSharePct: 100,
    skillsText: "",
    emergencyContacts: [] as Array<{ name: string; relationship: string; phone: string }>,
    familyMembers: [] as Array<{ name: string; relationship: string; dob?: string }>,
    educationHistory: [] as Array<{ degree: string; institution: string; yearOfPassing?: string }>,
    previousEmployments: [] as Array<{ company: string; designation: string; startDate?: string; endDate?: string }>,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/ess/profile");
      setData(res);
      const emp = res.employee;
      const ext = res.extended || {};
      if (emp) {
        setForm({
          phone: emp.phone || "",
          alternatePhone: ext.alternatePhone || "",
          personalEmail: ext.personalEmail || "",
          bloodGroup: ext.bloodGroup || "",
          maritalStatus: ext.maritalStatus || "",
          nationality: ext.nationality || "",
          currentAddress: ext.currentAddress || emp.address || "",
          permanentAddress: ext.permanentAddress || "",
          bankAccountHolder: ext.bankAccountHolder || "",
          bankName: ext.bankName || "",
          bankAccountNumber: "",
          bankIfscCode: ext.bankIfscCode || "",
          panNumber: "",
          nationalIdNumber: "",
          nomineeName: ext.nomineeName || "",
          nomineeRelation: ext.nomineeRelation || "",
          nomineeSharePct: ext.nomineeSharePct || 100,
          skillsText: (ext.skills || []).join(", "),
          emergencyContacts: ext.emergencyContacts || [],
          familyMembers: ext.familyMembers || [],
          educationHistory: ext.educationHistory || [],
          previousEmployments: ext.previousEmployments || [],
        });
      }
    } catch (err: any) {
      onNotify(err.message || "Failed to load profile", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch("/api/ess/profile", {
        method: "PUT",
        body: JSON.stringify({
          phone: form.phone,
          alternatePhone: form.alternatePhone,
          personalEmail: form.personalEmail,
          bloodGroup: form.bloodGroup,
          maritalStatus: form.maritalStatus,
          nationality: form.nationality,
          address: form.currentAddress,
          currentAddress: form.currentAddress,
          permanentAddress: form.permanentAddress,
          bankAccountHolder: form.bankAccountHolder,
          bankName: form.bankName,
          bankAccountNumber: form.bankAccountNumber || undefined,
          bankIfscCode: form.bankIfscCode,
          panNumber: form.panNumber || undefined,
          nationalIdNumber: form.nationalIdNumber || undefined,
          nomineeName: form.nomineeName,
          nomineeRelation: form.nomineeRelation,
          nomineeSharePct: Number(form.nomineeSharePct) || 100,
          skills: form.skillsText.split(",").map((s) => s.trim()).filter(Boolean),
          emergencyContacts: form.emergencyContacts.filter((c) => c.name && c.phone),
          familyMembers: form.familyMembers.filter((m) => m.name),
          educationHistory: form.educationHistory.filter((ed) => ed.degree && ed.institution),
          previousEmployments: form.previousEmployments.filter((p) => p.company && p.designation),
        }),
      });
      onNotify("Profile saved securely");
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to save profile", "err");
    } finally {
      setSaving(false);
    }
  };

  const submitChangeReq = async (e?: React.FormEvent) => {
    e?.preventDefault();
    try {
      await apiFetch("/api/ess/profile/change-requests", {
        method: "POST",
        body: JSON.stringify({
          section: "employment",
          fieldChanges: [{ field: reqForm.field, currentValue: null, requestedValue: reqForm.requestedValue }],
          reason: reqForm.reason,
        }),
      });
      onNotify("Change request sent to HR for approval");
      setReqOpen(false);
      setReqForm({ field: "designation", requestedValue: "", reason: "" });
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to submit request", "err");
    }
  };

  if (loading || !data) return <TableSkeleton rows={6} cols={3} />;
  if (!data.employee) {
    return (
      <div className={`${tableCardClass} p-6 text-xs text-ink-muted`}>
        This account is not linked to an employee profile.
      </div>
    );
  }

  const emp = data.employee;
  const ext = data.extended || {};

  return (
    <form onSubmit={saveProfile} className="space-y-5">
      {/* HR-Controlled Read-Only Employment Info */}
      <div className={`${tableCardClass} p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-slate-400" /> Employment Information (HR-Controlled)
            </h2>
            <p className="text-[11px] text-ink-muted mt-0.5">
              Protected master fields require HR approval to modify.
            </p>
          </div>
          <button type="button" onClick={() => setReqOpen(true)} className={secondaryBtnClass}>
            Request HR Change
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div><p className="text-ink-muted">Employee ID</p><p className="font-mono font-semibold text-ink mt-0.5">{emp.employeeCode}</p></div>
          <div><p className="text-ink-muted">Joining Date</p><p className="font-mono font-semibold text-ink mt-0.5">{emp.dateOfJoining}</p></div>
          <div><p className="text-ink-muted">Designation</p><p className="font-semibold text-ink mt-0.5">{emp.designationTitle || "—"}</p></div>
          <div><p className="text-ink-muted">Department</p><p className="font-semibold text-ink mt-0.5">{emp.departmentName || "—"}</p></div>
          <div><p className="text-ink-muted">Branch</p><p className="font-semibold text-ink mt-0.5">{emp.branchName || "—"}</p></div>
          <div><p className="text-ink-muted">Reporting Manager</p><p className="font-semibold text-ink mt-0.5">{emp.reportingManagerName || "Executive"}</p></div>
          <div><p className="text-ink-muted">Employment Status</p><p className="font-semibold text-emerald-700 uppercase mt-0.5">{emp.employmentStatus}</p></div>
          <div><p className="text-ink-muted">Work Email</p><p className="font-mono text-ink mt-0.5 truncate">{emp.email}</p></div>
        </div>
      </div>

      {/* Contact, Personal & Address */}
      <div className={`${tableCardClass} p-5 space-y-4`}>
        <h3 className="text-sm font-semibold text-ink">Personal, Contact & Address</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div><label className="block text-ink-muted mb-1">Phone</label><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputClass} /></div>
          <div><label className="block text-ink-muted mb-1">Alternate Phone</label><input value={form.alternatePhone} onChange={(e) => setForm({ ...form, alternatePhone: e.target.value })} className={inputClass} /></div>
          <div><label className="block text-ink-muted mb-1">Personal Email</label><input type="email" value={form.personalEmail} onChange={(e) => setForm({ ...form, personalEmail: e.target.value })} className={inputClass} /></div>
          <div><label className="block text-ink-muted mb-1">Blood Group</label><input value={form.bloodGroup} onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })} className={inputClass} placeholder="O+" /></div>
          <div><label className="block text-ink-muted mb-1">Marital Status</label><input value={form.maritalStatus} onChange={(e) => setForm({ ...form, maritalStatus: e.target.value })} className={inputClass} /></div>
          <div><label className="block text-ink-muted mb-1">Nationality</label><input value={form.nationality} onChange={(e) => setForm({ ...form, nationality: e.target.value })} className={inputClass} /></div>
          <div className="sm:col-span-3"><label className="block text-ink-muted mb-1">Current Address</label><input value={form.currentAddress} onChange={(e) => setForm({ ...form, currentAddress: e.target.value })} className={inputClass} /></div>
          <div className="sm:col-span-3"><label className="block text-ink-muted mb-1">Permanent Address</label><input value={form.permanentAddress} onChange={(e) => setForm({ ...form, permanentAddress: e.target.value })} className={inputClass} /></div>
          <div className="sm:col-span-3"><label className="block text-ink-muted mb-1">Skills (comma separated)</label><input value={form.skillsText} onChange={(e) => setForm({ ...form, skillsText: e.target.value })} className={inputClass} placeholder="React, TypeScript, SQL, Project Management" /></div>
        </div>
      </div>

      {/* Bank, Identity & Nominee (Masked) */}
      <div className={`${tableCardClass} p-5 space-y-4`}>
        <div>
          <h3 className="text-sm font-semibold text-ink">Bank, Identity & Nominee (Protected)</h3>
          <p className="text-[11px] text-ink-muted">Sensitive values are masked after saving. Leave blank to keep existing value.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div><label className="block text-ink-muted mb-1">Account Holder</label><input value={form.bankAccountHolder} onChange={(e) => setForm({ ...form, bankAccountHolder: e.target.value })} className={inputClass} /></div>
          <div><label className="block text-ink-muted mb-1">Bank Name</label><input value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} className={inputClass} /></div>
          <div><label className="block text-ink-muted mb-1">Account Number {ext.bankAccountNumberMasked && <span className="font-mono text-emerald-700">({ext.bankAccountNumberMasked})</span>}</label><input value={form.bankAccountNumber} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} className={inputClass} placeholder={ext.bankAccountNumberMasked || "Enter account number"} /></div>
          <div><label className="block text-ink-muted mb-1">IFSC / Routing Code</label><input value={form.bankIfscCode} onChange={(e) => setForm({ ...form, bankIfscCode: e.target.value })} className={inputClass} /></div>
          <div><label className="block text-ink-muted mb-1">PAN / Tax ID {ext.panNumberMasked && <span className="font-mono text-emerald-700">({ext.panNumberMasked})</span>}</label><input value={form.panNumber} onChange={(e) => setForm({ ...form, panNumber: e.target.value })} className={inputClass} placeholder={ext.panNumberMasked || "Enter PAN"} /></div>
          <div><label className="block text-ink-muted mb-1">National ID {ext.nationalIdNumberMasked && <span className="font-mono text-emerald-700">({ext.nationalIdNumberMasked})</span>}</label><input value={form.nationalIdNumber} onChange={(e) => setForm({ ...form, nationalIdNumber: e.target.value })} className={inputClass} placeholder={ext.nationalIdNumberMasked || "Enter ID"} /></div>
          <div><label className="block text-ink-muted mb-1">Nominee Name</label><input value={form.nomineeName} onChange={(e) => setForm({ ...form, nomineeName: e.target.value })} className={inputClass} /></div>
          <div><label className="block text-ink-muted mb-1">Relationship</label><input value={form.nomineeRelation} onChange={(e) => setForm({ ...form, nomineeRelation: e.target.value })} className={inputClass} /></div>
          <div><label className="block text-ink-muted mb-1">Nominee Share %</label><input type="number" min={1} max={100} value={form.nomineeSharePct} onChange={(e) => setForm({ ...form, nomineeSharePct: Number(e.target.value) })} className={inputClass} /></div>
        </div>
      </div>

      {/* Emergency Contacts */}
      <div className={`${tableCardClass} p-5 space-y-3`}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">Emergency Contacts</h3>
          <button
            type="button"
            onClick={() => setForm({ ...form, emergencyContacts: [...form.emergencyContacts, { name: "", relationship: "", phone: "" }] })}
            className="text-xs font-semibold text-primary inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Add Contact
          </button>
        </div>
        {form.emergencyContacts.map((c, idx) => (
          <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
            <input placeholder="Name" value={c.name} onChange={(e) => { const n = [...form.emergencyContacts]; n[idx].name = e.target.value; setForm({ ...form, emergencyContacts: n }); }} className={inputClass} />
            <input placeholder="Relationship" value={c.relationship} onChange={(e) => { const n = [...form.emergencyContacts]; n[idx].relationship = e.target.value; setForm({ ...form, emergencyContacts: n }); }} className={inputClass} />
            <input placeholder="Phone" value={c.phone} onChange={(e) => { const n = [...form.emergencyContacts]; n[idx].phone = e.target.value; setForm({ ...form, emergencyContacts: n }); }} className={inputClass} />
            <button type="button" onClick={() => setForm({ ...form, emergencyContacts: form.emergencyContacts.filter((_, i) => i !== idx) })} className="p-2 text-rose-600 justify-self-start"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
      </div>

      <div className="flex justify-end">
        <button type="submit" disabled={saving} className={primaryBtnClass}>
          {saving ? "Saving..." : "Save Profile Changes"}
        </button>
      </div>

      <Drawer open={reqOpen} onClose={() => setReqOpen(false)} title="Request Change to HR-Controlled Field">
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Field</label>
            <select value={reqForm.field} onChange={(e) => setReqForm({ ...reqForm, field: e.target.value })} className={inputClass}>
              <option value="designation">Designation</option>
              <option value="department">Department</option>
              <option value="branch">Branch</option>
              <option value="reporting_manager">Reporting Manager</option>
              <option value="date_of_joining">Date of Joining</option>
              <option value="name">Legal Name Correction</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Requested Value</label>
            <input required value={reqForm.requestedValue} onChange={(e) => setReqForm({ ...reqForm, requestedValue: e.target.value })} className={inputClass} />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Reason</label>
            <textarea rows={3} required value={reqForm.reason} onChange={(e) => setReqForm({ ...reqForm, reason: e.target.value })} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReqOpen(false)} className={secondaryBtnClass}>Cancel</button>
            <button type="button" onClick={submitChangeReq} className={primaryBtnClass}>Submit to HR</button>
          </div>
        </div>
      </Drawer>
    </form>
  );
};
