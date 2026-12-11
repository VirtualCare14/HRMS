import React, { useEffect, useState } from "react";
import { AlertCircle, MessageSquareWarning, XCircle } from "lucide-react";
import { Drawer, inputClass, secondaryBtnClass } from "../ui/Primitives.tsx";

const REJECTION_PRESETS = [
  "Insufficient team coverage during requested dates",
  "Critical project milestone / release deadline",
  "Overlapping approved leave in the same team",
  "Insufficient advance notice per leave policy",
];

export const RejectLeaveDrawer: React.FC<{
  open: boolean;
  summary?: string;
  count?: number;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void> | void;
}> = ({ open, summary, count = 1, onClose, onConfirm }) => {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setReason("");
      setError(null);
      setSubmitting(false);
    }
  }, [open]);

  const trimmed = reason.trim();
  const isValid = trimmed.length >= 3;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) {
      setError("Please provide a rejection reason (at least 3 characters).");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onConfirm(trimmed);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to reject leave request");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={count > 1 ? `Reject ${count} Leave Requests` : "Reject Leave Request"}
      subtitle="A clear reason is required and will be shared with the employee"
      widthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {summary && (
          <div className="px-4 py-3 rounded-2xl bg-rose-50/75 border border-rose-200/80 flex items-start gap-2.5">
            <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-rose-800">
                Declining Approval
              </p>
              <p className="text-xs text-ink font-medium mt-0.5">{summary}</p>
            </div>
          </div>
        )}

        {error && (
          <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
              <MessageSquareWarning className="w-3.5 h-3.5 text-rose-600" />
              Reason for Not Approving *
            </label>
            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
              {trimmed.length} chars (min 3)
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {REJECTION_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setReason(preset);
                  setError(null);
                }}
                className={`px-2.5 py-1 rounded-full border text-[11px] font-medium text-left transition-colors ${
                  reason === preset
                    ? "bg-rose-100 border-rose-300 text-rose-800"
                    : "bg-surface border-border-subtle text-ink-muted hover:border-rose-200 hover:text-ink"
                }`}
              >
                + {preset}
              </button>
            ))}
          </div>

          <textarea
            required
            minLength={3}
            rows={4}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Explain why this leave request cannot be approved (e.g., team coverage, deadline, policy)..."
            className={`${inputClass} rounded-xl resize-none`}
          />
        </div>

        <div className="pt-3 border-t border-border-subtle flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryBtnClass}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={!isValid || submitting}
            className="btn-shine px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-rose-600 to-pink-600 hover:brightness-110 disabled:opacity-50 rounded-xl shadow-[0_6px_16px_-4px_rgba(225,29,72,0.45),inset_0_1px_0_rgba(255,255,255,0.28)] transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {submitting ? "Rejecting..." : "Confirm Rejection"}
          </button>
        </div>
      </form>
    </Drawer>
  );
};

