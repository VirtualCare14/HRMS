import React, { useCallback, useEffect, useState } from "react";
import { CalendarDays, Check, CheckCircle2, Clock, Download, Plus, X, XCircle } from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import { ApplyLeaveDrawer } from "../components/leave/ApplyLeaveDrawer.tsx";
import { RejectLeaveDrawer } from "../components/leave/RejectLeaveDrawer.tsx";
import {
  Avatar,
  Drawer,
  EmptyState,
  KpiCard,
  SectionTabs,
  StatusText,
  TableSkeleton,
  tableCardClass,
  tableClass,
  tableBodyClass,
  tableHeadRowClass,
  tableRowClass,
  panelHeaderClass,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
} from "../components/ui/Primitives.tsx";
import {
  TableRowCheckbox,
  TableSelectAllCheckbox,
  TableSelectionToolbar,
  exportRowsToCsv,
  getTableRowClass,
  useTableSelection,
} from "../components/ui/TableSelection.tsx";

const LEAVE_TONES = [
  "bg-indigo-50 text-primary border-indigo-200/80",
  "bg-teal-50 text-[#0D9488] border-teal-200/80",
  "bg-blue-50 text-[#2563EB] border-blue-200/80",
  "bg-amber-50 text-[#D97706] border-amber-200/80",
];

export const LeavePage: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  initialIntent?: string | null;
  onConsumeIntent?: () => void;
}> = ({ onNotify, initialIntent, onConsumeIntent }) => {
  const { apiFetch, hasPermission, user } = useAuth();
  const [tab, setTab] = useState<"requests" | "calendar" | "policies" | "balances">("requests");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved" | "rejected">(
    "all"
  );
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [policyOpen, setPolicyOpen] = useState(false);
  const [policyForm, setPolicyForm] = useState({
    name: "",
    code: "",
    annualAllocation: 12,
    monthlyAccrual: 1,
    carryForwardLimit: 3,
    allowHalfDay: true,
    isPaid: true,
    requiresDocument: false,
    description: "",
  });

  const [applyOpen, setApplyOpen] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<{ ids: number[]; summary: string } | null>(null);
  const [applyForm, setApplyForm] = useState({
    employeeId: "",
    leaveTypeId: "",
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    isHalfDay: false,
    halfDayPeriod: "first_half",
    reason: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/leave");
      setData(res);
      setApplyForm((f) => {
        const types: any[] = res.leaveTypes || [];
        const emps: any[] = res.employees || [];
        const validType = types.some((lt) => String(lt.id) === String(f.leaveTypeId));
        const validEmp = emps.some((e) => String(e.id) === String(f.employeeId));
        const defaultEmpId = user?.employeeId
          ? String(user.employeeId)
          : emps[0]?.id
          ? String(emps[0].id)
          : "";
        return {
          ...f,
          leaveTypeId: validType ? f.leaveTypeId : types[0]?.id ? String(types[0].id) : "",
          employeeId: validEmp ? f.employeeId : defaultEmpId,
        };
      });
    } catch (err: any) {
      onNotify(err.message || "Failed to load leave management", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify, user?.employeeId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (initialIntent === "apply-leave") {
      setApplyOpen(true);
      onConsumeIntent?.();
    }
  }, [initialIntent, onConsumeIntent]);

  const handleReview = async (id: number, decision: "approved" | "rejected", reviewNotes?: string) => {
    try {
      await apiFetch(`/api/leave/requests/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision, reviewNotes }),
      });
      onNotify(`Leave request ${decision}`);
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to review leave", "err");
      throw err;
    }
  };

  const handleCreatePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/leave/types", {
        method: "POST",
        body: JSON.stringify({
          ...policyForm,
          annualAllocation: Number(policyForm.annualAllocation),
          monthlyAccrual: Number(policyForm.monthlyAccrual),
          carryForwardLimit: Number(policyForm.carryForwardLimit),
        }),
      });
      onNotify("Leave type policy created and balances allocated");
      setPolicyOpen(false);
      load();
    } catch (err: any) {
      onNotify(err.message || "Failed to create leave policy", "err");
    }
  };

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setApplyError(null);
    try {
      await apiFetch("/api/leave/requests", {
        method: "POST",
        body: JSON.stringify({
          employeeId: applyForm.employeeId ? Number(applyForm.employeeId) : undefined,
          leaveTypeId: Number(applyForm.leaveTypeId),
          startDate: applyForm.startDate,
          endDate: applyForm.isHalfDay ? applyForm.startDate : applyForm.endDate,
          isHalfDay: applyForm.isHalfDay,
          halfDayPeriod: applyForm.isHalfDay ? applyForm.halfDayPeriod : null,
          reason: applyForm.reason.trim(),
        }),
      });
      onNotify("Leave request submitted");
      setApplyOpen(false);
      setApplyForm((f) => ({ ...f, reason: "" }));
      load();
    } catch (err: any) {
      const msg = err.message || "Leave application failed";
      setApplyError(msg);
      onNotify(msg, "err");
    }
  };

  const requests: any[] = data?.requests || [];
  const filteredRequests =
    statusFilter === "all" ? requests : requests.filter((r) => r.status === statusFilter);
  const leaveTypesList: any[] = data?.leaveTypes || [];
  const balancesList: any[] = data?.balances || [];

  const requestSelection = useTableSelection<number>(filteredRequests.map((r) => r.id));
  const policySelection = useTableSelection<number>(leaveTypesList.map((lt) => lt.id));
  const balanceSelection = useTableSelection<number>(balancesList.map((b) => b.id));

  const handleBulkReview = async (decision: "approved" | "rejected", reviewNotes?: string) => {
    const pendingSelected = filteredRequests.filter(
      (r) => requestSelection.isSelected(r.id) && r.status === "pending"
    );
    if (pendingSelected.length === 0) return;
    if (decision === "rejected" && !reviewNotes) {
      setRejectTarget({
        ids: pendingSelected.map((r) => r.id),
        summary: `${pendingSelected.length} selected pending leave request(s)`,
      });
      return;
    }
    try {
      await Promise.all(
        pendingSelected.map((r) =>
          apiFetch(`/api/leave/requests/${r.id}/review`, {
            method: "POST",
            body: JSON.stringify({ decision, reviewNotes }),
          })
        )
      );
      onNotify(`${pendingSelected.length} leave request(s) ${decision}`);
      requestSelection.clearSelection();
      load();
    } catch (err: any) {
      onNotify(err.message || "Bulk review failed", "err");
      throw err;
    }
  };

  if (loading || !data) return <TableSkeleton rows={7} cols={6} />;

  const pendingCount = requests.filter((r) => r.status === "pending").length;
  const approvedCount = requests.filter((r) => r.status === "approved").length;
  const rejectedCount = requests.filter((r) => r.status === "rejected").length;
  const today = new Date().toISOString().slice(0, 10);
  const upcomingLeaves = requests.filter((r) => r.status === "approved" && r.endDate >= today);

  return (
    <div className="space-y-5">
      {/* Calm Botanical Time-Off Header */}
      <div className="bg-gradient-to-r from-[#F0FDFA] via-[#ECFDF5] to-[#F0F9FF] border border-teal-200/80 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_8px_24px_-12px_rgba(13,148,136,0.16)]">
        <div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-100/90 text-teal-800 text-[10px] font-bold uppercase tracking-wider">
            <CalendarDays className="w-3 h-3" />
            Time Off & Accruals
          </span>
          <h1 className="text-2xl font-bold text-ink tracking-tight mt-1.5">Leave Management</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-teal-900/75 tabular-nums">
            <span className="px-2 py-0.5 rounded-full bg-white border border-amber-200 text-amber-800 font-medium">
              {pendingCount} pending
            </span>
            <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-700 font-medium">
              {approvedCount} approved
            </span>
            <span className="px-2 py-0.5 rounded-full bg-white border border-teal-200 text-teal-700 font-medium">
              {upcomingLeaves.length} upcoming
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setApplyOpen(true)}
            className="px-4 py-2 text-xs font-semibold text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded-full transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-2xs"
          >
            <Plus className="w-3.5 h-3.5 text-teal-600" /> Apply Leave
          </button>
          {hasPermission("leave", "create") && (
            <button
              type="button"
              onClick={() => setPolicyOpen(true)}
              className="btn-shine px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-teal-600 to-emerald-600 hover:brightness-110 rounded-full shadow-[0_6px_16px_-4px_rgba(13,148,136,0.45),inset_0_1px_0_rgba(255,255,255,0.28)] hover:-translate-y-0.5 transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> New Leave Policy
            </button>
          )}
        </div>
      </div>

      {/* 4-Card Leave KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Pending Requests"
          value={pendingCount}
          subtitle="Awaiting manager decision"
          icon={Clock}
          tone="amber"
        />
        <KpiCard
          label="Approved Leaves"
          value={approvedCount}
          subtitle="Cleared applications"
          icon={CheckCircle2}
          tone="teal"
        />
        <KpiCard
          label="Rejected Leaves"
          value={rejectedCount}
          subtitle="Declined requests"
          icon={XCircle}
          tone="rose"
        />
        <KpiCard
          label="Upcoming / Active"
          value={upcomingLeaves.length}
          subtitle="Scheduled time off"
          icon={CalendarDays}
          tone="indigo"
        />
      </div>

      <SectionTabs
        tabs={[
          { key: "requests", label: "Requests & Approvals", count: pendingCount },
          { key: "calendar", label: "Leave Calendar", count: upcomingLeaves.length },
          { key: "policies", label: "Leave Policies & Types", count: data.leaveTypes.length },
          { key: "balances", label: "Employee Balances" },
        ]}
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
      />

      {tab === "requests" && (
        <div className="space-y-3">
          <div className="inline-flex p-1 bg-surface rounded-xl border border-border-subtle shadow-xs">
            {(["all", "pending", "approved", "rejected"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={`px-3 py-1 text-xs font-medium rounded-lg capitalize transition-colors ${
                  statusFilter === s
                    ? "bg-primary text-white shadow-xs"
                    : "text-ink-muted hover:text-ink hover:bg-surface-subtle"
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          {filteredRequests.length === 0 ? (
            <EmptyState
              title="No leave requests match this filter"
              description="Submitted leave applications will appear here for review."
            />
          ) : (
            <div className={tableCardClass}>
              <div className={panelHeaderClass}>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                    Leave Requests
                  </h2>
                  <span className="text-[11px] font-semibold text-primary bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-md tabular-nums">
                    {filteredRequests.length} records
                  </span>
                </div>
              </div>
              <TableSelectionToolbar
                selectedCount={requestSelection.selectedCount}
                totalCount={filteredRequests.length}
                onSelectAll={requestSelection.selectAll}
                onClear={requestSelection.clearSelection}
                actions={[
                  ...(hasPermission("leave", "approve")
                    ? [
                        {
                          label: "Approve Pending",
                          icon: Check,
                          tone: "emerald" as const,
                          disabled: !filteredRequests.some(
                            (r) => requestSelection.isSelected(r.id) && r.status === "pending"
                          ),
                          onClick: () => handleBulkReview("approved"),
                        },
                        {
                          label: "Reject Pending",
                          icon: X,
                          tone: "rose" as const,
                          disabled: !filteredRequests.some(
                            (r) => requestSelection.isSelected(r.id) && r.status === "pending"
                          ),
                          onClick: () => handleBulkReview("rejected"),
                        },
                      ]
                    : []),
                  {
                    label: "Export CSV",
                    icon: Download,
                    tone: "neutral",
                    onClick: () => {
                      const selected = filteredRequests.filter((r) =>
                        requestSelection.isSelected(r.id)
                      );
                      exportRowsToCsv(
                        "leave-requests-selected.csv",
                        ["Employee", "Department", "Leave Type", "Start", "End", "Days", "Status", "Reason"],
                        selected.map((r) => [
                          r.employeeName,
                          r.departmentName,
                          r.leaveTypeName,
                          r.startDate,
                          r.endDate,
                          r.totalDays,
                          r.status,
                          r.reason,
                        ])
                      );
                      onNotify(`Exported ${selected.length} leave request(s)`);
                    },
                  },
                ]}
              />
              <div className="overflow-x-auto">
                <table className={tableClass}>
                  <thead>
                    <tr className={tableHeadRowClass}>
                      <th className="py-3.5 px-4 w-10">
                        <TableSelectAllCheckbox
                          checked={requestSelection.allSelected}
                          indeterminate={requestSelection.someSelected}
                          onChange={requestSelection.toggleAll}
                          ariaLabel="Select all leave requests"
                        />
                      </th>
                      <th className="py-3.5 px-4">Employee</th>
                      <th className="py-3.5 px-4">Leave Type</th>
                      <th className="py-3.5 px-4">Period</th>
                      <th className="py-3.5 px-4 text-right">Days</th>
                      <th className="py-3.5 px-4">Reason</th>
                      <th className="py-3.5 px-4">Status</th>
                      <th className="py-3.5 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className={tableBodyClass}>
                    {filteredRequests.map((r) => {
                      const selected = requestSelection.isSelected(r.id);
                      return (
                        <tr key={r.id} className={getTableRowClass(selected)}>
                          <td className="py-3.5 px-4">
                            <TableRowCheckbox
                              checked={selected}
                              onChange={() => requestSelection.toggleRow(r.id)}
                              ariaLabel={`Select leave request for ${r.employeeName}`}
                            />
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <Avatar src={r.avatarUrl} name={r.employeeName} size="sm" />
                              <div>
                                <p className="font-semibold text-ink">{r.employeeName}</p>
                                <p className="text-xs text-ink-muted">{r.departmentName}</p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-medium text-ink">
                            {r.leaveTypeName}
                            {r.isHalfDay && (
                              <span className="text-xs text-ink-muted ml-1">
                                ({r.halfDayPeriod === "second_half" ? "2nd Half" : "1st Half"})
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-ink-muted">
                            {r.startDate} → {r.endDate}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-ink">
                            {r.totalDays}
                          </td>
                          <td className="py-3.5 px-4 text-ink-muted max-w-xs truncate">{r.reason}</td>
                          <td className="py-3.5 px-4">
                            <StatusText status={r.status} />
                            {r.status === "rejected" && r.reviewNotes && (
                              <p
                                className="mt-1 text-[11px] text-rose-700 max-w-[200px] truncate"
                                title={r.reviewNotes}
                              >
                                Note: {r.reviewNotes}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            {r.status === "pending" && hasPermission("leave", "approve") && (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleReview(r.id, "approved")}
                                  className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-emerald-700 hover:bg-emerald-100 transition-colors"
                                  title="Approve"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRejectTarget({
                                      ids: [r.id],
                                      summary: `${r.employeeName} · ${r.leaveTypeName} (${r.startDate} → ${r.endDate})`,
                                    })
                                  }
                                  className="p-1.5 rounded-lg bg-rose-50 border border-rose-200/80 text-rose-700 hover:bg-rose-100 transition-colors"
                                  title="Reject with reason"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "calendar" && (
        <div className={`${tableCardClass} divide-y divide-stone-100`}>
          <div className={panelHeaderClass}>
            <h2 className="text-sm font-semibold text-ink">
              Approved & Upcoming Leave Schedule
            </h2>
            <span className="text-[11px] font-semibold text-primary bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-md tabular-nums">
              {upcomingLeaves.length} scheduled
            </span>
          </div>
          {upcomingLeaves.length === 0 ? (
            <div className="p-8 text-center text-xs text-ink-muted">
              No upcoming approved leaves scheduled.
            </div>
          ) : (
            upcomingLeaves.map((l) => (
              <div
                key={l.id}
                className="px-5 py-3.5 flex items-center justify-between text-xs hover:bg-indigo-50/35 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <Avatar src={l.avatarUrl} name={l.employeeName} size="sm" />
                  <div>
                    <p className="font-semibold text-ink">{l.employeeName}</p>
                    <p className="text-[11px] text-ink-muted">
                      {l.departmentName} · {l.leaveTypeName}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="font-mono font-medium text-ink tabular-nums">
                    {l.startDate} → {l.endDate}
                  </p>
                  <p className="text-[11px] text-ink-muted tabular-nums">{l.totalDays} day(s)</p>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === "policies" && (
        <div className={tableCardClass}>
          <div className={panelHeaderClass}>
            <div className="flex items-center gap-2.5">
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                Configured Leave Types
              </h2>
              <span className="text-[11px] font-semibold text-primary bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-md tabular-nums">
                {data.leaveTypes.length} policies
              </span>
            </div>
          </div>
          <TableSelectionToolbar
            selectedCount={policySelection.selectedCount}
            totalCount={leaveTypesList.length}
            onSelectAll={policySelection.selectAll}
            onClear={policySelection.clearSelection}
            actions={[
              {
                label: "Export CSV",
                icon: Download,
                tone: "primary",
                onClick: () => {
                  const selected = leaveTypesList.filter((lt) =>
                    policySelection.isSelected(lt.id)
                  );
                  exportRowsToCsv(
                    "leave-policies-selected.csv",
                    ["Name", "Code", "Annual", "Monthly Accrual", "Carry Forward", "Half Day", "Paid"],
                    selected.map((lt) => [
                      lt.name,
                      lt.code,
                      lt.annualAllocation,
                      lt.monthlyAccrual,
                      lt.carryForwardLimit,
                      lt.allowHalfDay ? "Yes" : "No",
                      lt.isPaid ? "Paid" : "Unpaid",
                    ])
                  );
                  onNotify(`Exported ${selected.length} leave policy record(s)`);
                },
              },
            ]}
          />
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-3.5 px-4 w-10">
                    <TableSelectAllCheckbox
                      checked={policySelection.allSelected}
                      indeterminate={policySelection.someSelected}
                      onChange={policySelection.toggleAll}
                      ariaLabel="Select all leave policies"
                    />
                  </th>
                  <th className="py-3.5 px-4">Leave Type</th>
                  <th className="py-3.5 px-4">Code</th>
                  <th className="py-3.5 px-4 text-right">Annual</th>
                  <th className="py-3.5 px-4 text-right">Monthly Accrual</th>
                  <th className="py-3.5 px-4 text-right">Carry Forward</th>
                  <th className="py-3.5 px-4">Half Day</th>
                  <th className="py-3.5 px-5">Paid</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.leaveTypes.map((lt: any, idx: number) => {
                  const selected = policySelection.isSelected(lt.id);
                  return (
                    <tr key={lt.id} className={getTableRowClass(selected)}>
                      <td className="py-3.5 px-4">
                        <TableRowCheckbox
                          checked={selected}
                          onChange={() => policySelection.toggleRow(lt.id)}
                          ariaLabel={`Select ${lt.name}`}
                        />
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-ink">{lt.name}</td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-md border text-xs font-mono font-semibold ${
                            LEAVE_TONES[idx % LEAVE_TONES.length]
                          }`}
                        >
                          {lt.code}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink">
                        {lt.annualAllocation}d
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink-muted">
                        {lt.monthlyAccrual}d/mo
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink-muted">
                        {lt.carryForwardLimit}d
                      </td>
                      <td className="py-3.5 px-4 text-ink-muted">
                        {lt.allowHalfDay ? "Allowed" : "No"}
                      </td>
                      <td className="py-3.5 px-5">
                        <StatusText
                          status={lt.isPaid ? "active" : "pending"}
                          label={lt.isPaid ? "Paid" : "Unpaid"}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "balances" && (
        <div className={tableCardClass}>
          <div className={panelHeaderClass}>
            <div className="flex items-center gap-2.5">
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                Employee Leave Balances
              </h2>
              <span className="text-[11px] font-semibold text-primary bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-md tabular-nums">
                {data.balances.length} records
              </span>
            </div>
          </div>
          <TableSelectionToolbar
            selectedCount={balanceSelection.selectedCount}
            totalCount={balancesList.length}
            onSelectAll={balanceSelection.selectAll}
            onClear={balanceSelection.clearSelection}
            actions={[
              {
                label: "Export CSV",
                icon: Download,
                tone: "primary",
                onClick: () => {
                  const selected = balancesList.filter((b) =>
                    balanceSelection.isSelected(b.id)
                  );
                  exportRowsToCsv(
                    "leave-balances-selected.csv",
                    ["Employee", "Leave Type", "Allocated", "Carried Forward", "Used", "Pending", "Available"],
                    selected.map((b) => [
                      b.employeeName,
                      b.leaveTypeName,
                      b.allocated,
                      b.carriedForward,
                      b.used,
                      b.pending,
                      b.available,
                    ])
                  );
                  onNotify(`Exported ${selected.length} balance record(s)`);
                },
              },
            ]}
          />
          <div className="overflow-x-auto max-h-[520px]">
            <table className={tableClass}>
              <thead className="sticky top-0 z-10 bg-surface-subtle">
                <tr className={`${tableHeadRowClass} bg-surface-subtle`}>
                  <th className="py-3.5 px-4 w-10">
                    <TableSelectAllCheckbox
                      checked={balanceSelection.allSelected}
                      indeterminate={balanceSelection.someSelected}
                      onChange={balanceSelection.toggleAll}
                      ariaLabel="Select all leave balances"
                    />
                  </th>
                  <th className="py-3.5 px-4">Employee</th>
                  <th className="py-3.5 px-4">Leave Type</th>
                  <th className="py-3.5 px-4 text-right">Allocated</th>
                  <th className="py-3.5 px-4 text-right">Carried Fwd</th>
                  <th className="py-3.5 px-4 text-right">Used</th>
                  <th className="py-3.5 px-4 text-right">Pending</th>
                  <th className="py-3.5 px-4 text-right">Available</th>
                  <th className="py-3.5 px-5 w-44">Utilization</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {data.balances.map((b: any) => {
                  const total = Math.max(
                    Number(b.allocated) + Number(b.carriedForward || 0),
                    1
                  );
                  const usedPct = Math.min(
                    100,
                    Math.round(((Number(b.used) + Number(b.pending)) / total) * 100)
                  );
                  const selected = balanceSelection.isSelected(b.id);
                  return (
                    <tr key={b.id} className={getTableRowClass(selected)}>
                      <td className="py-3.5 px-4">
                        <TableRowCheckbox
                          checked={selected}
                          onChange={() => balanceSelection.toggleRow(b.id)}
                          ariaLabel={`Select ${b.employeeName} ${b.leaveTypeName}`}
                        />
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <Avatar src={b.avatarUrl} name={b.employeeName} size="sm" />
                          <span className="font-semibold text-ink">{b.employeeName}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-ink-muted">{b.leaveTypeName}</td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink-muted">
                        {b.allocated}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink-muted">
                        {b.carriedForward}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink-muted">
                        {b.used}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-amber-700">
                        {b.pending}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-primary">
                        {b.available}
                      </td>
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-2.5">
                          <div className="flex-1 h-1.5 bg-surface-subtle rounded-full overflow-hidden">
                            <div
                              className="h-full bg-primary rounded-full"
                              style={{ width: `${usedPct}%` }}
                            />
                          </div>
                          <span className="text-xs font-mono text-ink-muted tabular-nums w-9 text-right">
                            {usedPct}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Leave Policy Drawer */}
      <Drawer open={policyOpen} onClose={() => setPolicyOpen(false)} title="Create Leave Policy">
        <form onSubmit={handleCreatePolicy} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Leave Type Name
              </label>
              <input
                required
                value={policyForm.name}
                onChange={(e) => setPolicyForm({ ...policyForm, name: e.target.value })}
                placeholder="Privilege Leave"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
              <input
                required
                value={policyForm.code}
                onChange={(e) =>
                  setPolicyForm({ ...policyForm, code: e.target.value.toUpperCase() })
                }
                placeholder="PL"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Annual Days</label>
              <input
                type="number"
                step="0.5"
                value={policyForm.annualAllocation}
                onChange={(e) =>
                  setPolicyForm({ ...policyForm, annualAllocation: Number(e.target.value) })
                }
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Monthly Accrual
              </label>
              <input
                type="number"
                step="0.25"
                value={policyForm.monthlyAccrual}
                onChange={(e) =>
                  setPolicyForm({ ...policyForm, monthlyAccrual: Number(e.target.value) })
                }
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Carry Forward
              </label>
              <input
                type="number"
                step="0.5"
                value={policyForm.carryForwardLimit}
                onChange={(e) =>
                  setPolicyForm({ ...policyForm, carryForwardLimit: Number(e.target.value) })
                }
                className={inputClass}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-4 text-xs text-ink">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={policyForm.allowHalfDay}
                onChange={(e) => setPolicyForm({ ...policyForm, allowHalfDay: e.target.checked })}
                className="rounded border-border-subtle text-primary accent-primary"
              />
              Allow Half-Day
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={policyForm.isPaid}
                onChange={(e) => setPolicyForm({ ...policyForm, isPaid: e.target.checked })}
                className="rounded border-border-subtle text-primary accent-primary"
              />
              Paid Leave
            </label>
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setPolicyOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Create Policy
            </button>
          </div>
        </form>
      </Drawer>

      {/* Apply Leave Drawer */}
      <ApplyLeaveDrawer
        open={applyOpen}
        onClose={() => {
          setApplyError(null);
          setApplyOpen(false);
        }}
        leaveTypes={data.leaveTypes || []}
        employees={data.employees || []}
        hasOwnEmployee={Boolean(user?.employeeId)}
        error={applyError}
        balances={
          applyForm.employeeId
            ? (data.balances || []).filter(
                (b: any) => Number(b.employeeId) === Number(applyForm.employeeId)
              )
            : user?.employeeId
            ? (data.balances || []).filter(
                (b: any) => Number(b.employeeId) === Number(user.employeeId)
              )
            : []
        }
        form={applyForm}
        onChange={(next) => {
          setApplyError(null);
          setApplyForm(next);
        }}
        onSubmit={handleApply}
      />

      <RejectLeaveDrawer
        open={rejectTarget !== null}
        summary={rejectTarget?.summary}
        count={rejectTarget?.ids.length || 1}
        onClose={() => setRejectTarget(null)}
        onConfirm={async (reason) => {
          if (!rejectTarget) return;
          if (rejectTarget.ids.length === 1) {
            await handleReview(rejectTarget.ids[0], "rejected", reason);
          } else {
            await handleBulkReview("rejected", reason);
          }
        }}
      />
    </div>
  );
};
