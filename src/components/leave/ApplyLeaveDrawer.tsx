import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  CalendarRange,
  Check,
  Clock,
  FileText,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  UserCheck,
} from "lucide-react";
import { Drawer, inputClass, primaryBtnClass, secondaryBtnClass } from "../ui/Primitives.tsx";

export interface ApplyLeaveTypeOption {
  id: number;
  name: string;
  code: string;
  isPaid?: boolean;
  allowHalfDay?: boolean;
  requiresDocument?: boolean;
}

export interface ApplyLeaveBalanceOption {
  leaveTypeId: number;
  available: string | number;
}

export interface ApplyLeaveEmployeeOption {
  id: number;
  fullName: string;
  employeeCode?: string;
}

export interface ApplyLeaveFormState {
  employeeId: string;
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  isHalfDay: boolean;
  halfDayPeriod: string;
  reason: string;
}

const REASON_PRESETS = [
  "Personal errand",
  "Family occasion",
  "Medical appointment",
  "Planned vacation",
];

function computeInclusiveDays(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 0;
  const s = new Date(`${startDate}T12:00:00Z`).getTime();
  const e = new Date(`${endDate}T12:00:00Z`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
  return Math.round((e - s) / 86400000) + 1;
}

function formatReadableDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export const ApplyLeaveDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  leaveTypes: ApplyLeaveTypeOption[];
  balances?: ApplyLeaveBalanceOption[];
  employees?: ApplyLeaveEmployeeOption[];
  hasOwnEmployee?: boolean;
  error?: string | null;
  form: ApplyLeaveFormState;
  onChange: (next: ApplyLeaveFormState) => void;
  onSubmit: (e: React.FormEvent) => Promise<void> | void;
}> = ({
  open,
  onClose,
  leaveTypes,
  balances = [],
  employees = [],
  hasOwnEmployee = true,
  error,
  form,
  onChange,
  onSubmit,
}) => {
  const [submitting, setSubmitting] = useState(false);

  const balanceByType = useMemo(() => {
    const map = new Map<number, string>();
    for (const b of balances) {
      map.set(Number(b.leaveTypeId), String(b.available));
    }
    return map;
  }, [balances]);

  const selectedType = useMemo(
    () => leaveTypes.find((lt) => String(lt.id) === String(form.leaveTypeId)) || leaveTypes[0],
    [form.leaveTypeId, leaveTypes]
  );

  const allowHalfDay = selectedType ? selectedType.allowHalfDay !== false : true;
  const rawDays = form.isHalfDay
    ? 0.5
    : computeInclusiveDays(form.startDate, form.endDate);
  const invalidRange =
    !form.isHalfDay && Boolean(form.startDate && form.endDate && form.endDate < form.startDate);
  const selectedBalanceStr = selectedType ? balanceByType.get(Number(selectedType.id)) : undefined;
  const insufficientBalance =
    selectedBalanceStr !== undefined && rawDays > Number(selectedBalanceStr);
  const reasonTooShort = form.reason.trim().length > 0 && form.reason.trim().length < 2;

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalidRange || submitting || !form.leaveTypeId) return;
    setSubmitting(true);
    try {
      await onSubmit(e);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Apply for Leave"
      subtitle="Choose a leave balance, schedule dates, and submit for approval"
      widthClass="max-w-xl"
    >
      <form onSubmit={handleFormSubmit} className="space-y-5">
        {error && (
          <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {/* Applicant Selector when HR/Admin/SuperAdmin can apply on behalf */}
        {employees.length > 0 && (
          <section className="bg-surface border border-border-subtle rounded-2xl p-3.5 space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-orange-500" />
              {hasOwnEmployee ? "Applying For (Self or Team Member)" : "Select Employee"}
            </label>
            <select
              required={!hasOwnEmployee}
              value={form.employeeId || ""}
              onChange={(e) => onChange({ ...form, employeeId: e.target.value })}
              className={inputClass}
            >
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.fullName} {emp.employeeCode ? `(${emp.employeeCode})` : ""}
                </option>
              ))}
            </select>
          </section>
        )}

        {/* Step 1: Leave Type Visual Selector */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-bold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-orange-500" />
              1. Select Leave Type
            </label>
            {selectedType?.requiresDocument && (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
                Supporting doc may be required
              </span>
            )}
          </div>

          {leaveTypes.length === 0 ? (
            <div className="px-4 py-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
              No leave types are configured for this workspace yet. Create a Leave Policy first.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {leaveTypes.map((lt) => {
                const selected = String(lt.id) === String(form.leaveTypeId);
                const avail = balanceByType.get(Number(lt.id));
                return (
                  <button
                    key={lt.id}
                    type="button"
                    onClick={() => {
                      const nextHalf = lt.allowHalfDay === false ? false : form.isHalfDay;
                      onChange({
                        ...form,
                        leaveTypeId: String(lt.id),
                        isHalfDay: nextHalf,
                      });
                    }}
                    className={`relative text-left p-3.5 rounded-2xl border transition-all duration-150 ${
                      selected
                        ? "bg-gradient-to-br from-orange-50 via-amber-50/60 to-white border-orange-400 ring-2 ring-orange-500/20 shadow-[0_8px_20px_-8px_rgba(234,88,12,0.35)]"
                        : "bg-surface border-border-subtle hover:border-orange-200 hover:bg-orange-50/20"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold ${
                              selected
                                ? "bg-orange-600 text-white"
                                : "bg-surface-subtle text-ink-muted"
                            }`}
                          >
                            {lt.code}
                          </span>
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${
                              lt.isPaid === false
                                ? "bg-stone-100 text-stone-600"
                                : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {lt.isPaid === false ? "Unpaid" : "Paid"}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs font-semibold text-ink truncate">{lt.name}</p>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                          selected
                            ? "bg-orange-600 text-white shadow-xs"
                            : "border border-border-subtle bg-canvas text-transparent"
                        }`}
                      >
                        <Check className="w-3 h-3" />
                      </span>
                    </div>

                    {avail !== undefined && (
                      <div className="mt-2 pt-2 border-t border-stone-200/70 flex items-center justify-between text-[11px]">
                        <span className="text-ink-muted">Available</span>
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            Number(avail) > 0 ? "text-orange-700" : "text-rose-600"
                          }`}
                        >
                          {avail}d
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Step 2: Duration Mode & Dates */}
        <section className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-4 shadow-[0_2px_8px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
              <CalendarRange className="w-3.5 h-3.5 text-orange-500" />
              2. Schedule & Duration
            </span>

            {/* Segmented Full Day vs Half Day Pill */}
            <div className="inline-flex p-1 rounded-xl bg-surface-subtle border border-border-subtle">
              <button
                type="button"
                onClick={() => onChange({ ...form, isHalfDay: false })}
                className={`px-3 py-1 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1.5 transition-all ${
                  !form.isHalfDay
                    ? "bg-gradient-to-r from-orange-600 to-amber-500 text-white shadow-xs"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                <Sun className="w-3 h-3" />
                Full Day(s)
              </button>
              <button
                type="button"
                disabled={!allowHalfDay}
                onClick={() =>
                  onChange({
                    ...form,
                    isHalfDay: true,
                    endDate: form.startDate,
                  })
                }
                title={allowHalfDay ? "Request half-day leave" : "Not allowed for this leave type"}
                className={`px-3 py-1 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1.5 transition-all disabled:opacity-45 ${
                  form.isHalfDay
                    ? "bg-gradient-to-r from-orange-600 to-amber-500 text-white shadow-xs"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                <Clock className="w-3 h-3" />
                Half Day
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-ink-muted mb-1">
                {form.isHalfDay ? "Leave Date" : "Start Date"}
              </label>
              <input
                type="date"
                required
                value={form.startDate}
                onChange={(e) => {
                  const nextStart = e.target.value;
                  onChange({
                    ...form,
                    startDate: nextStart,
                    endDate:
                      form.isHalfDay || !form.endDate || form.endDate < nextStart
                        ? nextStart
                        : form.endDate,
                  });
                }}
                className={inputClass}
              />
            </div>

            {form.isHalfDay ? (
              <div>
                <label className="block text-[11px] font-medium text-ink-muted mb-1">
                  Session Period
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { key: "first_half", label: "First Half", Icon: Sunrise },
                    { key: "second_half", label: "Second Half", Icon: Sunset },
                  ].map(({ key, label, Icon }) => {
                    const active = form.halfDayPeriod === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onChange({ ...form, halfDayPeriod: key })}
                        className={`px-2.5 py-2 text-[11px] font-semibold rounded-lg border inline-flex items-center justify-center gap-1.5 transition-all ${
                          active
                            ? "bg-orange-50 border-orange-400 text-orange-800 shadow-2xs"
                            : "bg-canvas border-border-subtle text-ink-muted hover:text-ink"
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 text-orange-500" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-[11px] font-medium text-ink-muted mb-1">
                  End Date
                </label>
                <input
                  type="date"
                  required
                  min={form.startDate}
                  value={form.endDate}
                  onChange={(e) => onChange({ ...form, endDate: e.target.value })}
                  className={inputClass}
                />
              </div>
            )}
          </div>

          {/* Live Date & Duration Preview Banner */}
          {invalidRange ? (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>End date cannot be earlier than start date.</span>
            </div>
          ) : (
            <div className="px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-orange-50/90 via-amber-50/60 to-stone-50 border border-orange-200/80 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-ink min-w-0">
                <CalendarDays className="w-4 h-4 text-orange-600 shrink-0" />
                <span className="truncate font-medium">
                  {form.isHalfDay
                    ? `${formatReadableDate(form.startDate)} · ${
                        form.halfDayPeriod === "second_half" ? "Second Half" : "First Half"
                      }`
                    : `${formatReadableDate(form.startDate)} → ${formatReadableDate(form.endDate)}`}
                </span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-white border border-orange-300/80 font-mono text-[11px] font-bold text-orange-700 tabular-nums shrink-0 shadow-2xs">
                {rawDays} {rawDays === 1 ? "day" : "days"}
              </span>
            </div>
          )}

          {insufficientBalance && (
            <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
              <span>
                Only <strong>{selectedBalanceStr}d</strong> available for{" "}
                {selectedType?.name || "this leave type"} ({rawDays}d requested).
              </span>
            </div>
          )}
        </section>

        {/* Step 3: Reason & Quick Presets */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-orange-500" />
              3. Reason for Leave
            </label>
            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
              {form.reason.trim().length} chars {reasonTooShort ? "(min 2)" : ""}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {REASON_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onChange({ ...form, reason: preset })}
                className={`px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors ${
                  form.reason === preset
                    ? "bg-orange-100 border-orange-300 text-orange-800"
                    : "bg-surface border-border-subtle text-ink-muted hover:border-orange-200 hover:text-ink"
                }`}
              >
                + {preset}
              </button>
            ))}
          </div>

          <textarea
            required
            minLength={2}
            rows={3}
            value={form.reason}
            onChange={(e) => onChange({ ...form, reason: e.target.value })}
            placeholder="Share brief context or handover notes for your manager..."
            className={`${inputClass} rounded-xl resize-none`}
          />
        </section>

        {/* Footer Actions */}
        <div className="pt-3 border-t border-border-subtle flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-ink-muted">
            {selectedType ? (
              <span>
                Requesting{" "}
                <strong className="text-ink font-semibold">
                  {rawDays} {rawDays === 1 ? "day" : "days"}
                </strong>{" "}
                of <strong className="text-orange-700 font-semibold">{selectedType.name}</strong>
              </span>
            ) : (
              "Select a leave type to continue"
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className={secondaryBtnClass}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={invalidRange || submitting || !form.leaveTypeId || insufficientBalance}
              className={primaryBtnClass}
            >
              {submitting ? "Submitting..." : "Submit Leave Request"}
            </button>
          </div>
        </div>
      </form>
    </Drawer>
  );
};
