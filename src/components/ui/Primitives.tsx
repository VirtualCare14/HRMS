import React, { useEffect, useRef } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  MinusCircle,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";

export type AccentTone =
  | "orange"
  | "indigo"
  | "blue"
  | "teal"
  | "slate"
  | "amber"
  | "rose"
  | "emerald"
  | "obsidian"
  | "sky"
  | "cyan"
  | "violet";

const NEUTRAL_ICON_STYLE = {
  iconBg: "bg-gray-100 text-gray-700",
  dot: "bg-gray-400",
};

const TONE_CLASSES: Record<AccentTone, { iconBg: string; dot: string }> = {
  orange: { iconBg: "bg-orange-50 text-orange-700", dot: "bg-orange-500" },
  indigo: { iconBg: "bg-orange-50 text-orange-700", dot: "bg-orange-500" },
  obsidian: { iconBg: "bg-gray-100 text-gray-700", dot: "bg-gray-600" },
  violet: NEUTRAL_ICON_STYLE,
  blue: { iconBg: "bg-blue-50 text-blue-700", dot: "bg-blue-500" },
  sky: { iconBg: "bg-blue-50 text-blue-700", dot: "bg-blue-500" },
  teal: { iconBg: "bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" },
  cyan: { iconBg: "bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" },
  emerald: { iconBg: "bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" },
  amber: { iconBg: "bg-amber-50 text-amber-700", dot: "bg-amber-500" },
  rose: { iconBg: "bg-rose-50 text-rose-700", dot: "bg-rose-500" },
  slate: NEUTRAL_ICON_STYLE,
};

export const KpiCard: React.FC<{
  label: string;
  value: string | number;
  subtitle?: string;
  trend?: { text: string; positive?: boolean; label?: string };
  icon: React.ComponentType<{ className?: string }>;
  tone: AccentTone;
  onClick?: () => void;
  index?: number;
}> = ({ label, value, subtitle, trend, icon: Icon, tone, onClick }) => {
  const styles = TONE_CLASSES[tone];
  const baseClass =
    "group w-full text-left bg-surface border border-border-subtle rounded-xl p-4 sm:p-5 transition-colors duration-150";

  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-ink-muted truncate">{label}</p>
          <div className="mt-2 flex items-baseline gap-2 flex-wrap">
            <p className="text-2xl leading-none font-semibold tracking-tight text-ink tabular-nums">
              {value}
            </p>
            {trend && (
              <span
                title={trend.label ? `${trend.text} ${trend.label}` : trend.text}
                className={`inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums whitespace-nowrap shrink-0 ${
                  trend.positive ? "text-emerald-700" : "text-rose-700"
                }`}
              >
                {trend.positive ? (
                  <TrendingUp className="w-3 h-3 shrink-0" aria-hidden="true" />
                ) : (
                  <TrendingDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                )}
                <span>{trend.text}</span>
              </span>
            )}
          </div>
        </div>
        <div
          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${styles.iconBg}`}
        >
          <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
        </div>
      </div>
      {(subtitle || trend?.label) && (
        <div className="mt-3 flex items-center justify-between gap-2 text-xs text-ink-muted">
          {subtitle && <span className="truncate">{subtitle}</span>}
          {trend?.label && (
            <span className="text-[11px] text-gray-400 truncate shrink-0">{trend.label}</span>
          )}
        </div>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${baseClass} hover:border-gray-300 hover:bg-gray-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30`}
      >
        {content}
      </button>
    );
  }

  return <div className={baseClass}>{content}</div>;
};

export const StatusText: React.FC<{
  status: string;
  label?: string;
}> = ({ status, label }) => {
  const s = status.toLowerCase();
  const display =
    label ||
    status
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());

  if (
    ["active", "present", "approved", "completed", "configured", "success", "verified"].includes(s)
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
        <span>{display}</span>
      </span>
    );
  }
  if (
    [
      "pending",
      "probation",
      "late",
      "half_day",
      "pending_configuration",
      "scheduled",
      "swap_requested",
    ].includes(s)
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0 text-amber-600" aria-hidden="true" />
        <span>{display}</span>
      </span>
    );
  }
  if (["absent", "rejected", "inactive", "failed", "offline", "suspended"].includes(s)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 whitespace-nowrap">
        <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-600" aria-hidden="true" />
        <span>{display}</span>
      </span>
    );
  }
  if (["on_leave"].includes(s)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-orange-700 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0 text-orange-600" aria-hidden="true" />
        <span>{display}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted whitespace-nowrap">
      <MinusCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{display}</span>
    </span>
  );
};

const AVATAR_TONES = [
  "bg-orange-50 text-orange-700 border-orange-200/70",
  "bg-blue-50 text-blue-700 border-blue-200/70",
  "bg-emerald-50 text-emerald-700 border-emerald-200/70",
  "bg-gray-100 text-gray-700 border-gray-200",
];

export const Avatar: React.FC<{
  src?: string | null;
  name: string;
  size?: "sm" | "md" | "lg";
}> = ({ src, name, size = "md" }) => {
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
  }, [src]);

  const dims =
    size === "sm" ? "w-8 h-8 text-xs" : size === "lg" ? "w-12 h-12 text-sm" : "w-9 h-9 text-xs";
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  const toneIndex =
    name.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % AVATAR_TONES.length;

  if (!src || failed) {
    return (
      <div
        className={`${dims} rounded-full border font-semibold flex items-center justify-center shrink-0 select-none ${AVATAR_TONES[toneIndex]}`}
        aria-label={name}
      >
        {initials || "U"}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${dims} rounded-full object-cover border border-border-subtle shrink-0 bg-surface-subtle`}
    />
  );
};

export const SectionTabs: React.FC<{
  tabs: Array<{ key: string; label: string; count?: number }>;
  activeKey: string;
  onChange: (key: string) => void;
}> = ({ tabs, activeKey, onChange }) => (
  <div
    role="tablist"
    className="flex items-center gap-1 border-b border-border-subtle overflow-x-auto -mx-1 px-1"
  >
    {tabs.map((t) => {
      const active = activeKey === t.key;
      return (
        <button
          key={t.key}
          role="tab"
          aria-selected={active}
          type="button"
          onClick={() => onChange(t.key)}
          className={`relative px-3.5 py-2.5 text-sm font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-2 border-b-2 -mb-px transition-colors min-h-[42px] ${
            active
              ? "border-primary text-ink font-semibold"
              : "border-transparent text-ink-muted hover:text-ink hover:border-gray-300"
          }`}
        >
          <span>{t.label}</span>
          {typeof t.count === "number" && (
            <span
              className={`text-xs tabular-nums ${
                active ? "text-primary font-semibold" : "text-gray-400"
              }`}
            >
              {t.count}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

export const Drawer: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  widthClass?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, widthClass = "max-w-lg", children }) => {
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => closeBtnRef.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
      prevFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-gray-900/40 backdrop-blur-[1px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`animate-drawer-in relative z-10 w-full ${widthClass} bg-surface h-full border-l border-border-subtle shadow-xl flex flex-col`}
      >
        <div className="px-5 sm:px-6 py-4 border-b border-border-subtle bg-surface flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink truncate">{title}</h2>
            {subtitle && <p className="text-xs text-ink-muted mt-0.5">{subtitle}</p>}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle transition-colors"
            aria-label="Close panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 bg-canvas/50">{children}</div>
      </aside>
    </div>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => (
  <div className="bg-surface border border-border-subtle rounded-xl px-6 py-12 text-center">
    <p className="text-sm font-semibold text-ink">{title}</p>
    <p className="text-sm text-ink-muted mt-1.5 max-w-md mx-auto leading-relaxed">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className={`mt-5 ${primaryBtnClass}`}
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const ErrorState: React.FC<{
  title?: string;
  message: string;
  onRetry?: () => void;
}> = ({ title = "We couldn't load this right now", message, onRetry }) => (
  <div
    role="alert"
    className="bg-rose-50/70 border border-rose-200 rounded-xl px-6 py-8 text-center"
  >
    <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
      <AlertCircle className="w-5 h-5" aria-hidden="true" />
    </div>
    <p className="mt-3 text-sm font-semibold text-ink">{title}</p>
    <p className="mt-1 text-sm text-rose-700 max-w-md mx-auto leading-relaxed">{message}</p>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 px-4 py-2 text-sm font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors inline-flex items-center gap-1.5 min-h-[40px]"
      >
        <RefreshCw className="w-4 h-4" aria-hidden="true" />
        Try Again
      </button>
    )}
  </div>
);

export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}) => {
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);
  const loadingRef = useRef(loading);
  onCancelRef.current = onCancel;
  loadingRef.current = loading;

  useEffect(() => {
    if (!open) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => cancelBtnRef.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loadingRef.current) onCancelRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
      prevFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/45 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !loading) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-desc"
        className="w-full max-w-md bg-surface border border-border-subtle rounded-xl p-6 shadow-xl"
      >
        <h2 id="confirm-dialog-title" className="text-base font-semibold text-ink">
          {title}
        </h2>
        <p id="confirm-dialog-desc" className="mt-2 text-sm text-ink-muted leading-relaxed">
          {description}
        </p>
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            ref={cancelBtnRef}
            type="button"
            disabled={loading}
            onClick={onCancel}
            className={`${secondaryBtnClass} disabled:opacity-50`}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors disabled:opacity-50 min-h-[40px] ${
              destructive
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-primary hover:bg-primary-hover"
            }`}
          >
            {loading ? "Saving..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const TableSkeleton: React.FC<{ rows?: number; cols?: number }> = ({ rows = 5, cols = 5 }) => (
  <div className="bg-surface border border-border-subtle rounded-xl overflow-hidden">
    <div className="h-11 bg-surface-subtle border-b border-border-subtle px-5 flex items-center gap-4">
      {Array.from({ length: cols }).map((_, idx) => (
        <div key={idx} className="h-3 bg-gray-200 rounded flex-1" />
      ))}
    </div>
    <div className="divide-y divide-gray-100">
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div key={rIdx} className="px-5 py-4 bg-surface flex items-center gap-4">
          {Array.from({ length: cols }).map((__, cIdx) => (
            <div key={cIdx} className="h-3.5 bg-gray-100 rounded flex-1" />
          ))}
        </div>
      ))}
    </div>
  </div>
);

/* Clean, unified, single-elevation light surface tokens */
export const heroBannerClass =
  "bg-surface border border-border-subtle text-ink rounded-xl px-5 py-5 sm:px-6 flex flex-wrap items-center justify-between gap-4";

export const heroPrimaryBtnClass =
  "px-4 py-2 text-sm font-medium text-white bg-primary hover:bg-primary-hover rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 min-h-[40px]";

export const heroSecondaryBtnClass =
  "px-4 py-2 text-sm font-medium text-ink bg-surface border border-border-subtle hover:bg-surface-subtle rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 min-h-[40px]";

export const tableCardClass =
  "bg-surface border border-border-subtle rounded-xl overflow-clip";

export const tableClass = "w-full text-left border-collapse text-sm leading-5";

export const tableHeadRowClass =
  "bg-gray-50 border-b border-border-subtle text-xs font-semibold text-ink-muted";

export const tableBodyClass = "divide-y divide-gray-100 text-sm leading-5";

export const tableRowClass =
  "group bg-surface hover:bg-gray-50/80 transition-colors duration-100";

export const panelHeaderClass =
  "px-5 py-4 border-b border-border-subtle bg-surface flex flex-wrap items-center justify-between gap-3";

export const inputClass =
  "w-full px-3.5 py-2.5 text-sm bg-surface border border-border-subtle rounded-lg text-ink placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors min-h-[40px]";

export const primaryBtnClass =
  "px-4 py-2 text-sm font-medium text-white bg-primary hover:bg-primary-hover rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 min-h-[40px]";

export const secondaryBtnClass =
  "px-4 py-2 text-sm font-medium text-ink bg-surface border border-border-subtle hover:bg-surface-subtle hover:border-gray-300 rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 min-h-[40px]";
