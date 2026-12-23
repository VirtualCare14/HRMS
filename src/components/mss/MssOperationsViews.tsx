import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarOff,
  Check,
  CheckCircle2,
  Clock,
  FolderKanban,
  Forward,
  Laptop,
  Plus,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  Avatar,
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

const BADGE: Record<string, string> = {
  pending: "bg-amber-50 text-amber-700 border-amber-200",
  pm_approved: "bg-indigo-50 text-indigo-700 border-indigo-200",
  approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rejected: "bg-rose-50 text-rose-700 border-rose-200",
  present: "bg-emerald-50 text-emerald-700 border-emerald-200",
  late: "bg-amber-50 text-amber-700 border-amber-200",
  wfh: "bg-sky-50 text-sky-700 border-sky-200",
  on_duty: "bg-indigo-50 text-indigo-700 border-indigo-200",
  absent: "bg-rose-50 text-rose-700 border-rose-200",
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  released: "bg-stone-100 text-stone-600 border-stone-200",
  completed: "bg-stone-100 text-stone-600 border-stone-200",
  bench: "bg-amber-50 text-amber-700 border-amber-200",
  partial: "bg-sky-50 text-sky-700 border-sky-200",
  full: "bg-emerald-50 text-emerald-700 border-emerald-200",
  overallocated: "bg-rose-50 text-rose-700 border-rose-200",
};

const Pill: React.FC<{ value: string }> = ({ value }) => (
  <span
    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border whitespace-nowrap ${
      BADGE[value] || "bg-stone-100 text-stone-700 border-stone-200"
    }`}
  >
    {value.replace(/_/g, " ")}
  </span>
);

const ReasonModal: React.FC<{
  open: boolean;
  title: string;
  placeholder: string;
  confirmLabel: string;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}> = ({ open, title, placeholder, confirmLabel, onClose, onConfirm }) => {
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (open) setReason("");
  }, [open]);
  return (
    <Drawer open={open} onClose={onClose} title={title}>
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-ink mb-1">Reason / Remarks</label>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={placeholder}
            className={inputClass}
          />
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryBtnClass}>Cancel</button>
          <button
            type="button"
            disabled={reason.trim().length < 3}
            onClick={() => onConfirm(reason.trim())}
            className={primaryBtnClass}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Drawer>
  );
};

// ============================================================================
// TEAM ATTENDANCE VIEW
// ============================================================================
export const MssAttendanceView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  onMutated?: () => void;
}> = ({ onNotify, onMutated }) => {
  const { apiFetch } = useAuth();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [rejectTarget, setRejectTarget] = useState<{ kind: "reg" | "extra"; id: number } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>(`/api/mss/attendance?date=${date}`);
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load attendance", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, date, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const reviewReg = async (id: number, decision: "approved" | "rejected", reviewNotes?: string) => {
    try {
      await apiFetch(`/api/mss/attendance/regularizations/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision, reviewNotes }),
      });
      onNotify(`Regularization ${decision}`);
      setRejectTarget(null);
      load();
      onMutated?.();
    } catch (err: any) {
      onNotify(err.message || "Failed to review request", "err");
    }
  };

  const reviewExtra = async (id: number, decision: "approved" | "rejected", reviewNotes?: string) => {
    try {
      await apiFetch(`/api/mss/attendance/extras/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision, reviewNotes }),
      });
      onNotify(`Request ${decision}`);
      setRejectTarget(null);
      load();
      onMutated?.();
    } catch (err: any) {
      onNotify(err.message || "Failed to review request", "err");
    }
  };

  if (loading && !data) return <TableSkeleton rows={5} cols={5} />;
  const s = data?.summary || {};

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1">
          <KpiCard label="Present" value={s.present || 0} icon={CheckCircle2} tone="emerald" />
          <KpiCard label="Late" value={s.late || 0} icon={Clock} tone="amber" />
          <KpiCard label="WFH / On-Duty" value={(s.wfh || 0) + (s.onDuty || 0)} icon={Laptop} tone="sky" />
          <KpiCard
            label="Absent / Missing"
            value={(s.absent || 0) + (s.missingPunch || 0)}
            icon={AlertTriangle}
            tone={s.absent > 0 ? "rose" : "slate"}
          />
        </div>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className={`${inputClass} w-auto`}
          aria-label="Attendance date"
        />
      </div>

      {/* Pending Regularizations */}
      <div className={tableCardClass}>
        <div className="px-5 py-3.5 border-b border-border-subtle">
          <h3 className="text-sm font-semibold text-ink inline-flex items-center gap-2">
            <Clock className="w-4 h-4 text-primary" /> Attendance Regularization Requests
          </h3>
        </div>
        {(data?.regularizations || []).length === 0 ? (
          <p className="p-5 text-xs text-ink-muted">No attendance regularization requests found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-2.5 px-4">Employee</th>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Requested In/Out</th>
                  <th className="py-2.5 px-4">Reason</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.regularizations.map((r: any) => (
                  <tr key={r.id} className={tableRowClass}>
                    <td className="py-2.5 px-4 font-semibold text-ink">{r.employeeName}</td>
                    <td className="py-2.5 px-4 font-mono text-xs">{r.attendanceDate}</td>
                    <td className="py-2.5 px-4 font-mono text-xs">{r.requestedIn}–{r.requestedOut}</td>
                    <td className="py-2.5 px-4 text-xs text-ink-muted max-w-xs truncate">{r.reason}</td>
                    <td className="py-2.5 px-4"><Pill value={r.status} /></td>
                    <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                      {r.status === "pending" && (
                        <>
                          <button type="button" onClick={() => reviewReg(r.id, "approved")} className="text-xs font-semibold text-emerald-700 hover:underline">Approve</button>
                          <button type="button" onClick={() => setRejectTarget({ kind: "reg", id: r.id })} className="text-xs font-semibold text-rose-600 hover:underline">Reject</button>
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

      {/* WFH / On-Duty / Comp-Off Requests */}
      {(data?.extraRequests || []).length > 0 && (
        <div className={tableCardClass}>
          <div className="px-5 py-3.5 border-b border-border-subtle">
            <h3 className="text-sm font-semibold text-ink">WFH, On-Duty & Comp-Off Requests</h3>
          </div>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-2.5 px-4">Employee</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Dates</th>
                  <th className="py-2.5 px-4">Reason</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.extraRequests.map((r: any) => (
                  <tr key={r.id} className={tableRowClass}>
                    <td className="py-2.5 px-4 font-semibold text-ink">{r.employeeName}</td>
                    <td className="py-2.5 px-4 text-xs uppercase font-medium">{r.requestType.replace("_", " ")}</td>
                    <td className="py-2.5 px-4 font-mono text-xs">{r.startDate} → {r.endDate}</td>
                    <td className="py-2.5 px-4 text-xs text-ink-muted max-w-xs truncate">{r.reason}</td>
                    <td className="py-2.5 px-4"><Pill value={r.status} /></td>
                    <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                      {r.status === "pending" && (
                        <>
                          <button type="button" onClick={() => reviewExtra(r.id, "approved")} className="text-xs font-semibold text-emerald-700 hover:underline">Approve</button>
                          <button type="button" onClick={() => setRejectTarget({ kind: "extra", id: r.id })} className="text-xs font-semibold text-rose-600 hover:underline">Reject</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Daily Team Attendance Table */}
      <div className={tableCardClass}>
        <div className="px-5 py-3.5 border-b border-border-subtle">
          <h3 className="text-sm font-semibold text-ink">Daily Status ({date})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr className={tableHeadRowClass}>
                <th className="py-2.5 px-4">Employee</th>
                <th className="py-2.5 px-4">Department</th>
                <th className="py-2.5 px-4">Check In / Out</th>
                <th className="py-2.5 px-4">Hours</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className={tableBodyClass}>
              {(data?.daily || []).map((d: any) => (
                <tr key={d.employeeId} className={tableRowClass}>
                  <td className="py-2.5 px-4">
                    <div className="flex items-center gap-2">
                      <Avatar src={d.avatarUrl} name={d.fullName} size="sm" />
                      <span className="font-semibold text-ink text-xs">{d.fullName}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-xs text-ink-muted">{d.departmentName}</td>
                  <td className="py-2.5 px-4 font-mono text-xs">{d.firstIn || "—"} / {d.lastOut || "—"}</td>
                  <td className="py-2.5 px-4 font-mono text-xs">{d.workingHours}h</td>
                  <td className="py-2.5 px-4"><Pill value={d.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ReasonModal
        open={Boolean(rejectTarget)}
        title="Reject Attendance Request"
        placeholder="Explain why this attendance request cannot be approved..."
        confirmLabel="Confirm Rejection"
        onClose={() => setRejectTarget(null)}
        onConfirm={(reason) => {
          if (!rejectTarget) return;
          if (rejectTarget.kind === "reg") reviewReg(rejectTarget.id, "rejected", reason);
          else reviewExtra(rejectTarget.id, "rejected", reason);
        }}
      />
    </div>
  );
};

// ============================================================================
// TEAM LEAVE VIEW (WITH OVERLAP WARNINGS & TEAM AVAILABILITY %)
// ============================================================================
export const MssLeaveView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  onMutated?: () => void;
}> = ({ onNotify, onMutated }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [rejectId, setRejectId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/mss/leaves");
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load team leaves", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const review = async (id: number, decision: "approved" | "rejected", reviewNotes?: string) => {
    try {
      await apiFetch(`/api/mss/leaves/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision, reviewNotes }),
      });
      onNotify(`Leave request ${decision}`);
      setRejectId(null);
      load();
      onMutated?.();
    } catch (err: any) {
      onNotify(err.message || "Leave review failed", "err");
    }
  };

  if (loading && !data) return <TableSkeleton rows={5} cols={5} />;

  const requests: any[] = (data?.requests || []).filter((r: any) =>
    filter === "pending" ? r.status === "pending" : true
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          {(["pending", "all"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border ${
                filter === k
                  ? "bg-stone-900 text-white border-stone-900"
                  : "bg-surface text-ink-muted border-border-subtle"
              }`}
            >
              {k === "pending" ? `Pending (${(data?.requests || []).filter((r: any) => r.status === "pending").length})` : "All History"}
            </button>
          ))}
        </div>
        <span className="text-xs text-ink-muted">Active team size: <strong className="text-ink">{data?.teamSize || 0}</strong></span>
      </div>

      {requests.length === 0 ? (
        <EmptyState
          title={filter === "pending" ? "No pending leave requests" : "No leave history yet"}
          description="Requests submitted by your direct and indirect reports will appear here with team overlap warnings."
        />
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <div key={r.id} className={`${tableCardClass} p-5 space-y-3`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Avatar src={r.avatarUrl} name={r.employeeName} size="sm" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-semibold text-ink">{r.employeeName}</h4>
                      <Pill value={r.status} />
                    </div>
                    <p className="text-xs text-ink-muted mt-0.5">
                      {r.leaveTypeName} · <span className="font-mono text-ink">{r.startDate} → {r.endDate}</span> ({r.totalDays} day{Number(r.totalDays) !== 1 ? "s" : ""}{r.isHalfDay ? " · Half Day" : ""})
                    </p>
                    <p className="text-xs text-ink mt-1">{r.reason}</p>
                    <p className="text-[11px] text-ink-muted mt-1">
                      Available balance: <span className="font-mono font-semibold text-ink">{r.availableBalance} days</span> · Estimated team availability: <span className="font-mono font-semibold text-ink">{r.teamAvailabilityPct}%</span>
                    </p>
                  </div>
                </div>
                {r.status === "pending" && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button type="button" onClick={() => setRejectId(r.id)} className={secondaryBtnClass}>
                      <X className="w-3.5 h-3.5" /> Reject
                    </button>
                    <button type="button" onClick={() => review(r.id, "approved")} className={primaryBtnClass}>
                      <Check className="w-3.5 h-3.5" /> Approve
                    </button>
                  </div>
                )}
              </div>

              {r.overlapCount > 0 && r.status === "pending" && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <strong>Overlap warning:</strong> {r.overlapCount} other teammate(s) also have approved or pending leave overlapping these dates:{" "}
                    {r.overlappingMembers.map((m: any) => m.employeeName).join(", ")}.
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {(data?.balances || []).length > 0 && (
        <div className={tableCardClass}>
          <div className="px-5 py-3.5 border-b border-border-subtle flex items-center gap-2">
            <CalendarOff className="w-4 h-4 text-teal-600" />
            <h3 className="text-sm font-semibold text-ink">Team Leave Balances</h3>
          </div>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-2.5 px-4">Employee</th>
                  <th className="py-2.5 px-4">Leave Type</th>
                  <th className="py-2.5 px-4">Allocated</th>
                  <th className="py-2.5 px-4">Used</th>
                  <th className="py-2.5 px-4">Pending</th>
                  <th className="py-2.5 px-4">Available</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.balances.slice(0, 25).map((b: any) => (
                  <tr key={b.id} className={tableRowClass}>
                    <td className="py-2.5 px-4 font-medium text-ink">{b.employeeName}</td>
                    <td className="py-2.5 px-4 text-xs text-ink-muted">{b.leaveTypeName}</td>
                    <td className="py-2.5 px-4 font-mono text-xs">{b.allocated}</td>
                    <td className="py-2.5 px-4 font-mono text-xs">{b.used}</td>
                    <td className="py-2.5 px-4 font-mono text-xs">{b.pending}</td>
                    <td className="py-2.5 px-4 font-mono text-xs font-bold text-emerald-700">{b.available}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ReasonModal
        open={Boolean(rejectId)}
        title="Reject Leave Request"
        placeholder="Provide a clear reason for rejecting this leave..."
        confirmLabel="Confirm Rejection"
        onClose={() => setRejectId(null)}
        onConfirm={(reason) => rejectId && review(rejectId, "rejected", reason)}
      />
    </div>
  );
};

// ============================================================================
// TEAM PROJECTS & RESOURCE AVAILABILITY VIEW
// ============================================================================
export const MssProjectsView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  onMutated?: () => void;
}> = ({ onNotify, onMutated }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignForm, setAssignForm] = useState({
    projectId: "",
    employeeId: "",
    role: "Developer",
    startDate: new Date().toISOString().slice(0, 10),
    expectedEndDate: "",
    allocationPct: 50,
    remarks: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/mss/projects");
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load team projects", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const submitAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/projects/assignments", {
        method: "POST",
        body: JSON.stringify({
          projectId: Number(assignForm.projectId),
          employeeIds: [Number(assignForm.employeeId)],
          role: assignForm.role,
          startDate: assignForm.startDate,
          expectedEndDate: assignForm.expectedEndDate || null,
          allocationPct: Number(assignForm.allocationPct),
          remarks: assignForm.remarks || null,
        }),
      });
      onNotify("Employee assigned to project");
      setAssignOpen(false);
      load();
      onMutated?.();
    } catch (err: any) {
      onNotify(err.message || "Assignment failed", "err");
    }
  };

  const reviewChange = async (id: number, decision: "pm_approved" | "approved" | "rejected") => {
    try {
      await apiFetch(`/api/projects/change-requests/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      onNotify(`Project change marked ${decision.replace("_", " ")}`);
      load();
      onMutated?.();
    } catch (err: any) {
      onNotify(err.message || "Review failed", "err");
    }
  };

  if (loading && !data) return <TableSkeleton rows={5} cols={5} />;
  const s = data?.summary || {};

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 flex-1">
          <KpiCard label="On Bench" value={s.bench || 0} icon={Users} tone={s.bench > 0 ? "amber" : "slate"} />
          <KpiCard label="Partial (<100%)" value={s.partial || 0} icon={FolderKanban} tone="sky" />
          <KpiCard label="Fully Allocated" value={s.full || 0} icon={CheckCircle2} tone="emerald" />
          <KpiCard label="Over-Allocated" value={s.overallocated || 0} icon={AlertTriangle} tone={s.overallocated > 0 ? "rose" : "slate"} />
          <KpiCard label="Releasing ≤30d" value={s.releasingSoon || 0} icon={Clock} tone="orange" />
        </div>
        {data?.canAssign && (
          <button type="button" onClick={() => setAssignOpen(true)} className={primaryBtnClass}>
            <Plus className="w-3.5 h-3.5" /> Assign Resource
          </button>
        )}
      </div>

      {/* Resource Availability */}
      <div className={tableCardClass}>
        <div className="px-5 py-3.5 border-b border-border-subtle flex items-center gap-2">
          <FolderKanban className="w-4 h-4 text-emerald-600" />
          <h3 className="text-sm font-semibold text-ink">Resource Availability Matrix</h3>
        </div>
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr className={tableHeadRowClass}>
                <th className="py-2.5 px-4">Employee</th>
                <th className="py-2.5 px-4">Designation</th>
                <th className="py-2.5 px-4">Total Allocation</th>
                <th className="py-2.5 px-4">Availability</th>
              </tr>
            </thead>
            <tbody className={tableBodyClass}>
              {(data?.resourceAvailability || []).map((r: any) => (
                <tr key={r.employeeId} className={tableRowClass}>
                  <td className="py-2.5 px-4 font-semibold text-ink">{r.fullName}</td>
                  <td className="py-2.5 px-4 text-xs text-ink-muted">{r.designationTitle}</td>
                  <td className="py-2.5 px-4 font-mono text-xs font-bold">{r.totalAllocationPct}%</td>
                  <td className="py-2.5 px-4">
                    <Pill value={r.bucket} />
                    {r.releasingSoon && (
                      <span className="ml-2 text-[10px] font-semibold text-amber-700">Releasing soon</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Project Change Requests */}
      {(data?.changeRequests || []).length > 0 && (
        <div className={tableCardClass}>
          <div className="px-5 py-3.5 border-b border-border-subtle">
            <h3 className="text-sm font-semibold text-ink">Team Project Change Requests</h3>
          </div>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-2.5 px-4">Employee</th>
                  <th className="py-2.5 px-4">Transition</th>
                  <th className="py-2.5 px-4">Reason</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.changeRequests.map((r: any) => (
                  <tr key={r.id} className={tableRowClass}>
                    <td className="py-2.5 px-4 font-semibold text-ink">{r.employeeName}</td>
                    <td className="py-2.5 px-4 text-xs">{r.currentProjectName} → <strong>{r.requestedProjectName || "Release"}</strong></td>
                    <td className="py-2.5 px-4 text-xs text-ink-muted max-w-xs truncate">{r.reason}</td>
                    <td className="py-2.5 px-4"><Pill value={r.status} /></td>
                    <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                      {r.status === "pending" && !data.canFinalize && (
                        <button type="button" onClick={() => reviewChange(r.id, "pm_approved")} className="text-xs font-semibold text-indigo-700 hover:underline">Forward HR</button>
                      )}
                      {(r.status === "pending" || r.status === "pm_approved") && data.canFinalize && (
                        <button type="button" onClick={() => reviewChange(r.id, "approved")} className="text-xs font-semibold text-emerald-700 hover:underline">Approve</button>
                      )}
                      {(r.status === "pending" || r.status === "pm_approved") && (
                        <button type="button" onClick={() => reviewChange(r.id, "rejected")} className="text-xs font-semibold text-rose-600 hover:underline">Reject</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Drawer open={assignOpen} onClose={() => setAssignOpen(false)} title="Assign Team Member to Project">
        <form onSubmit={submitAssign} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Employee</label>
            <select required value={assignForm.employeeId} onChange={(e) => setAssignForm({ ...assignForm, employeeId: e.target.value })} className={inputClass}>
              <option value="">Select team member</option>
              {(data?.teamEmployees || []).map((e: any) => (
                <option key={e.id} value={e.id}>{e.fullName} ({e.employeeCode})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Project</label>
            <select required value={assignForm.projectId} onChange={(e) => setAssignForm({ ...assignForm, projectId: e.target.value })} className={inputClass}>
              <option value="">Select project</option>
              {(data?.availableProjects || []).map((p: any) => (
                <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Role</label>
              <input required value={assignForm.role} onChange={(e) => setAssignForm({ ...assignForm, role: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Allocation %</label>
              <input type="number" min={1} max={100} required value={assignForm.allocationPct} onChange={(e) => setAssignForm({ ...assignForm, allocationPct: Number(e.target.value) })} className={inputClass} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Start Date</label>
              <input type="date" required value={assignForm.startDate} onChange={(e) => setAssignForm({ ...assignForm, startDate: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Expected End Date</label>
              <input type="date" value={assignForm.expectedEndDate} onChange={(e) => setAssignForm({ ...assignForm, expectedEndDate: e.target.value })} className={inputClass} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAssignOpen(false)} className={secondaryBtnClass}>Cancel</button>
            <button type="submit" className={primaryBtnClass}>Assign</button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};

// ============================================================================
// CENTRALIZED TEAM REQUESTS & APPROVALS QUEUE
// ============================================================================
export const MssApprovalsView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  onMutated?: () => void;
}> = ({ onNotify, onMutated }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("pending");
  const [employeeId, setEmployeeId] = useState("");
  const [forwardTarget, setForwardTarget] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ type, status });
      if (employeeId) qs.set("employeeId", employeeId);
      const res = await apiFetch<any>(`/api/mss/requests?${qs.toString()}`);
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load approvals", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, employeeId, onNotify, status, type]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (item: any, decision: "approved" | "rejected") => {
    try {
      const notes = decision === "rejected" ? "Reviewed and declined via Manager Hub" : undefined;
      if (item.type === "leave") {
        await apiFetch(`/api/mss/leaves/${item.id}/review`, { method: "POST", body: JSON.stringify({ decision, reviewNotes: notes }) });
      } else if (item.type === "regularization") {
        await apiFetch(`/api/mss/attendance/regularizations/${item.id}/review`, { method: "POST", body: JSON.stringify({ decision, reviewNotes: notes }) });
      } else if (item.type === "attendance_extra") {
        await apiFetch(`/api/mss/attendance/extras/${item.id}/review`, { method: "POST", body: JSON.stringify({ decision, reviewNotes: notes }) });
      } else if (item.type === "shift_change") {
        await apiFetch(`/api/mss/shifts/change-requests/${item.id}/review`, { method: "POST", body: JSON.stringify({ decision, reviewNotes: notes }) });
      } else if (item.type === "project_change") {
        await apiFetch(`/api/projects/change-requests/${item.id}/review`, { method: "POST", body: JSON.stringify({ decision: decision === "approved" ? "pm_approved" : "rejected" }) });
      } else if (item.type === "expense") {
        await apiFetch(`/api/mss/expenses/${item.id}/review`, { method: "POST", body: JSON.stringify({ status: decision, rejectionReason: notes }) });
      }
      onNotify(`${item.label} updated`);
      load();
      onMutated?.();
    } catch (err: any) {
      onNotify(err.message || "Action failed", "err");
    }
  };

  const forwardToHr = async (remarks: string) => {
    if (!forwardTarget) return;
    try {
      await apiFetch("/api/mss/requests/forward", {
        method: "POST",
        body: JSON.stringify({
          type: forwardTarget.type,
          id: forwardTarget.id,
          employeeId: forwardTarget.employeeId,
          remarks,
        }),
      });
      onNotify("Request forwarded to HR");
      setForwardTarget(null);
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to forward request", "err");
    }
  };

  if (loading && !data) return <TableSkeleton rows={5} cols={5} />;
  const items: any[] = data?.requests || [];

  return (
    <div className="space-y-4">
      <div className={`${tableCardClass} p-4 flex flex-wrap gap-2.5`}>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="pending">Pending</option>
          <option value="all">All Statuses</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
        <select value={type} onChange={(e) => setType(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="all">All Request Types</option>
          <option value="leave">Leave</option>
          <option value="regularization">Attendance Regularization</option>
          <option value="attendance_extra">WFH / On-Duty / Comp-Off</option>
          <option value="shift_change">Shift Change</option>
          <option value="project_change">Project Change</option>
          <option value="expense">Expense</option>
          <option value="profile_change">Profile Change</option>
          <option value="document">Document Request</option>
          <option value="asset">Asset Request</option>
        </select>
        <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">All Team Members</option>
          {(data?.employees || []).map((e: any) => (
            <option key={e.id} value={e.id}>{e.fullName}</option>
          ))}
        </select>
      </div>

      {items.length === 0 ? (
        <EmptyState title="No matching requests" description="Your team request queue is clear for the selected filters." />
      ) : (
        <div className={tableCardClass}>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Details</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {items.map((item) => (
                  <tr key={item.uid} className={tableRowClass}>
                    <td className="py-3 px-4 font-semibold text-ink whitespace-nowrap">{item.employeeName}</td>
                    <td className="py-3 px-4 text-xs font-medium text-ink-muted whitespace-nowrap">{item.label}</td>
                    <td className="py-3 px-4 text-xs text-ink max-w-md">{item.details}</td>
                    <td className="py-3 px-4"><Pill value={item.status} /></td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      {item.canAct && (
                        <>
                          <button type="button" onClick={() => act(item, "approved")} className="text-xs font-semibold text-emerald-700 hover:underline">Approve</button>
                          <button type="button" onClick={() => act(item, "rejected")} className="text-xs font-semibold text-rose-600 hover:underline">Reject</button>
                        </>
                      )}
                      {item.canForwardHr && (
                        <button type="button" onClick={() => setForwardTarget(item)} className="text-xs font-semibold text-indigo-700 hover:underline inline-flex items-center gap-1">
                          <Forward className="w-3 h-3" /> Forward HR
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ReasonModal
        open={Boolean(forwardTarget)}
        title="Forward Request to HR"
        placeholder="Add context or recommendation for HR..."
        confirmLabel="Forward to HR"
        onClose={() => setForwardTarget(null)}
        onConfirm={forwardToHr}
      />
    </div>
  );
};
