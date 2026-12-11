import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Minus, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

export type RowId = string | number;

export function getTableRowClass(selected: boolean): string {
  return selected
    ? "group bg-indigo-50/85 hover:bg-indigo-100/60 transition-colors duration-150"
    : "group bg-surface even:bg-stone-50/75 hover:bg-indigo-50/45 transition-colors duration-150";
}

export function exportRowsToCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): void {
  const escapeCell = (val: string | number | boolean | null | undefined) => {
    const raw = val === null || val === undefined ? "" : String(val);
    if (/[",\n\r]/.test(raw)) {
      return `"${raw.replace(/"/g, '""')}"`;
    }
    return raw;
  };

  const csvContent = [
    headers.map(escapeCell).join(","),
    ...rows.map((r) => r.map(escapeCell).join(",")),
  ].join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function useTableSelection<T extends RowId>(visibleIds: T[]) {
  const [selectedIds, setSelectedIds] = useState<T[]>([]);

  // Prune IDs that are no longer in the visible dataset (e.g. after filtering/deletion)
  const visibleKey = visibleIds.join("|");
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.length === 0) return prev;
      const valid = new Set(visibleIds);
      const next = prev.filter((id) => valid.has(id));
      return next.length === prev.length ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleKey]);

  const selectedSet = useMemo(() => new Set<T>(selectedIds), [selectedIds]);
  const isSelected = useCallback((id: T) => selectedSet.has(id), [selectedSet]);

  const toggleRow = useCallback((id: T) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  const selectAll = useCallback(() => {
    setSelectedIds([...visibleIds]);
  }, [visibleIds]);

  const clearSelection = useCallback(() => {
    setSelectedIds([]);
  }, []);

  const allSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));
  const someSelected =
    visibleIds.some((id) => selectedSet.has(id)) && !allSelected;

  const toggleAll = useCallback(() => {
    if (allSelected) {
      clearSelection();
    } else {
      selectAll();
    }
  }, [allSelected, clearSelection, selectAll]);

  return {
    selectedIds,
    selectedSet,
    selectedCount: selectedIds.length,
    allSelected,
    someSelected,
    isSelected,
    toggleRow,
    toggleAll,
    selectAll,
    clearSelection,
    setSelectedIds,
  };
}

export const TableSelectAllCheckbox: React.FC<{
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  ariaLabel?: string;
}> = ({ checked, indeterminate = false, onChange, ariaLabel = "Select all rows" }) => {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <label className="relative inline-flex items-center justify-center cursor-pointer select-none">
      <input
        ref={inputRef}
        type="checkbox"
        checked={checked}
        onChange={onChange}
        aria-label={ariaLabel}
        className="peer sr-only"
      />
      <span
        className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-primary/30 ${
          checked || indeterminate
            ? "bg-primary border-primary text-white shadow-2xs"
            : "bg-surface border-stone-300 text-transparent hover:border-indigo-400"
        }`}
      >
        {indeterminate ? (
          <Minus className="w-3 h-3 stroke-[2.5]" />
        ) : checked ? (
          <Check className="w-3 h-3 stroke-[2.5]" />
        ) : null}
      </span>
    </label>
  );
};

export const TableRowCheckbox: React.FC<{
  checked: boolean;
  onChange: () => void;
  ariaLabel: string;
}> = ({ checked, onChange, ariaLabel }) => (
  <label
    className="relative inline-flex items-center justify-center cursor-pointer select-none"
    onClick={(e) => e.stopPropagation()}
  >
    <input
      type="checkbox"
      checked={checked}
      onChange={onChange}
      aria-label={ariaLabel}
      className="peer sr-only"
    />
    <span
      className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-primary/30 ${
        checked
          ? "bg-primary border-primary text-white shadow-2xs"
          : "bg-surface border-stone-300 text-transparent group-hover:border-indigo-300"
      }`}
    >
      {checked && <Check className="w-3 h-3 stroke-[2.5]" />}
    </span>
  </label>
);

export interface BulkActionItem {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: "primary" | "emerald" | "rose" | "neutral";
  disabled?: boolean;
  onClick: () => void;
}

export interface BulkStatusConfig {
  placeholder?: string;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  onChange: (value: string) => void;
}

const ACTION_TONE_CLASSES: Record<NonNullable<BulkActionItem["tone"]>, string> = {
  primary:
    "bg-primary text-white border-primary hover:bg-primary-hover shadow-2xs",
  emerald:
    "bg-emerald-50 text-emerald-700 border-emerald-200/90 hover:bg-emerald-100",
  rose:
    "bg-rose-50 text-rose-700 border-rose-200/90 hover:bg-rose-100",
  neutral:
    "bg-surface text-ink border-border-subtle hover:bg-surface-subtle hover:border-stone-300 shadow-2xs",
};

export const TableSelectionToolbar: React.FC<{
  selectedCount: number;
  totalCount: number;
  onSelectAll?: () => void;
  onClear: () => void;
  actions: BulkActionItem[];
  statusControl?: BulkStatusConfig;
  stickyTopClass?: string;
}> = ({
  selectedCount,
  totalCount,
  onSelectAll,
  onClear,
  actions,
  statusControl,
  stickyTopClass = "top-14",
}) => {
  const prefersReducedMotion = useReducedMotion();

  return (
    <AnimatePresence initial={false}>
      {selectedCount > 0 && (
        <motion.div
          role="region"
          aria-label="Bulk Actions"
          initial={prefersReducedMotion ? false : { opacity: 0, y: -14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
          className={`sticky ${stickyTopClass} z-20 px-5 py-2.5 bg-indigo-50/95 backdrop-blur-md border-b border-indigo-200/80 flex flex-wrap items-center justify-between gap-3`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-primary tabular-nums whitespace-nowrap">
              <span className="w-5 h-5 rounded-md bg-primary text-white flex items-center justify-center shrink-0">
                <Check className="w-3 h-3 stroke-[2.5]" />
              </span>
              <span>Bulk Actions</span>
              <span className="text-indigo-300 font-normal" aria-hidden="true">
                ·
              </span>
              <span className="text-ink font-semibold">
                {selectedCount} {selectedCount === 1 ? "row" : "rows"} selected
              </span>
            </span>

            {onSelectAll && selectedCount < totalCount && (
              <button
                type="button"
                onClick={onSelectAll}
                className="text-xs font-medium text-primary hover:text-primary-hover underline underline-offset-2 whitespace-nowrap"
              >
                Select all {totalCount}
              </button>
            )}

            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink transition-colors whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {statusControl && (
              <select
                value=""
                disabled={statusControl.disabled}
                aria-label={statusControl.placeholder || "Update status for selected rows"}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val) statusControl.onChange(val);
                }}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-indigo-200 bg-surface text-ink hover:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-2xs"
              >
                <option value="">{statusControl.placeholder || "Update Status..."}</option>
                {statusControl.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
            {actions.map((action) => {
              const Icon = action.icon;
              const toneClass = ACTION_TONE_CLASSES[action.tone || "neutral"];
              return (
                <button
                  key={action.label}
                  type="button"
                  disabled={action.disabled}
                  onClick={action.onClick}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${toneClass}`}
                >
                  {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
                  <span>{action.label}</span>
                </button>
              );
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
