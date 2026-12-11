import React, { useEffect } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  MinusCircle,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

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

const ORANGE_TONE = {
  iconBg:
    "bg-gradient-to-br from-orange-500 to-amber-500 shadow-[0_6px_14px_-3px_rgba(234,88,12,0.45)] ring-1 ring-orange-400/40",
  iconText: "text-white",
  borderHover: "hover:border-orange-300",
  glowBg: "bg-orange-400/15",
  topBar: "from-orange-500 via-amber-500 to-orange-400",
  dot: "bg-orange-500",
};

const INDIGO_TONE = {
  iconBg:
    "bg-gradient-to-br from-violet-600 to-indigo-500 shadow-[0_6px_14px_-3px_rgba(124,58,237,0.4)] ring-1 ring-violet-400/40",
  iconText: "text-white",
  borderHover: "hover:border-violet-300",
  glowBg: "bg-violet-400/15",
  topBar: "from-violet-600 via-indigo-500 to-purple-400",
  dot: "bg-violet-500",
};

const BLUE_TONE = {
  iconBg:
    "bg-gradient-to-br from-blue-600 to-sky-500 shadow-[0_6px_14px_-3px_rgba(37,99,235,0.4)] ring-1 ring-blue-400/40",
  iconText: "text-white",
  borderHover: "hover:border-blue-300",
  glowBg: "bg-sky-400/15",
  topBar: "from-blue-600 via-sky-500 to-cyan-400",
  dot: "bg-blue-500",
};

const TEAL_TONE = {
  iconBg:
    "bg-gradient-to-br from-teal-600 to-emerald-500 shadow-[0_6px_14px_-3px_rgba(13,148,136,0.4)] ring-1 ring-teal-400/40",
  iconText: "text-white",
  borderHover: "hover:border-teal-300",
  glowBg: "bg-teal-400/15",
  topBar: "from-teal-500 via-emerald-500 to-cyan-400",
  dot: "bg-teal-500",
};

const TONE_CLASSES: Record<
  AccentTone,
  {
    iconBg: string;
    iconText: string;
    borderHover: string;
    glowBg: string;
    topBar: string;
    dot: string;
  }
> = {
  orange: ORANGE_TONE,
  indigo: ORANGE_TONE,
  obsidian: ORANGE_TONE,
  violet: INDIGO_TONE,
  blue: BLUE_TONE,
  sky: BLUE_TONE,
  teal: TEAL_TONE,
  cyan: TEAL_TONE,
  emerald: {
    iconBg:
      "bg-gradient-to-br from-emerald-600 to-teal-500 shadow-[0_6px_14px_-3px_rgba(5,150,105,0.4)] ring-1 ring-emerald-400/40",
    iconText: "text-white",
    borderHover: "hover:border-emerald-300",
    glowBg: "bg-emerald-400/15",
    topBar: "from-emerald-500 via-green-500 to-teal-400",
    dot: "bg-emerald-500",
  },
  amber: {
    iconBg:
      "bg-gradient-to-br from-amber-500 to-yellow-500 shadow-[0_6px_14px_-3px_rgba(217,119,6,0.4)] ring-1 ring-amber-400/40",
    iconText: "text-white",
    borderHover: "hover:border-amber-300",
    glowBg: "bg-amber-400/20",
    topBar: "from-amber-500 via-orange-400 to-yellow-400",
    dot: "bg-amber-500",
  },
  rose: {
    iconBg:
      "bg-gradient-to-br from-rose-600 to-pink-500 shadow-[0_6px_14px_-3px_rgba(225,29,72,0.4)] ring-1 ring-rose-400/40",
    iconText: "text-white",
    borderHover: "hover:border-rose-300",
    glowBg: "bg-rose-400/15",
    topBar: "from-rose-600 via-pink-500 to-orange-400",
    dot: "bg-rose-500",
  },
  slate: {
    iconBg:
      "bg-gradient-to-br from-slate-700 to-slate-600 shadow-[0_6px_14px_-3px_rgba(51,65,85,0.35)] ring-1 ring-slate-400/40",
    iconText: "text-white",
    borderHover: "hover:border-slate-300",
    glowBg: "bg-slate-400/15",
    topBar: "from-slate-600 via-slate-500 to-stone-400",
    dot: "bg-slate-500",
  },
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
}> = ({ label, value, subtitle, trend, icon: Icon, tone, onClick, index = 0 }) => {
  const prefersReducedMotion = useReducedMotion();
  const styles = TONE_CLASSES[tone];
  const baseClass = `group w-full text-left relative overflow-hidden bg-gradient-to-b from-white to-stone-50/70 border border-border-subtle ${styles.borderHover} rounded-2xl p-5 shadow-[0_2px_6px_rgba(15,23,42,0.04),0_10px_24px_-12px_rgba(15,23,42,0.08)] hover:shadow-[0_18px_34px_-10px_rgba(234,88,12,0.2)] transition-[border-color,box-shadow] duration-200 ease-out`;

  const motionProps = {
    initial: prefersReducedMotion ? false : { opacity: 0, y: 12, scale: 0.98 },
    animate: {
      opacity: 1,
      y: 0,
      scale: 1,
      transition: {
        duration: 0.28,
        delay: prefersReducedMotion ? 0 : Math.min(index, 6) * 0.045,
        ease: [0.16, 1, 0.3, 1] as const,
      },
    },
    whileHover: prefersReducedMotion
      ? undefined
      : {
          y: -4,
          scale: 1.015,
          transition: { duration: 0.16, ease: [0.16, 1, 0.3, 1] as const },
        },
    whileTap:
      !prefersReducedMotion && onClick
        ? {
            y: -1,
            scale: 0.99,
            transition: { duration: 0.1, ease: [0.16, 1, 0.3, 1] as const },
          }
        : undefined,
  };

  const content = (
    <>
      <span
        aria-hidden="true"
        className={`absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r ${styles.topBar} opacity-90`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute -right-6 -top-6 w-24 h-24 rounded-full blur-2xl opacity-75 group-hover:opacity-100 transition-opacity ${styles.glowBg}`}
      />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 truncate">
            {label}
          </p>
          <div className="mt-2.5 flex items-baseline gap-2 flex-wrap">
            <p className="text-[28px] leading-none font-extrabold tracking-tight text-ink tabular-nums">
              {value}
            </p>
            {trend && (
              <span
                title={trend.label ? `${trend.text} ${trend.label}` : trend.text}
                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full border text-[10px] font-semibold leading-none tabular-nums whitespace-nowrap shrink-0 ${
                  trend.positive
                    ? "bg-emerald-50 border-emerald-200/80 text-emerald-700"
                    : "bg-rose-50 border-rose-200/80 text-rose-700"
                }`}
              >
                {trend.positive ? (
                  <TrendingUp className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                ) : (
                  <TrendingDown className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                )}
                <span>{trend.text}</span>
              </span>
            )}
          </div>
        </div>
        <div
          className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-200 ease-out group-hover:scale-110 group-hover:-rotate-3 ${styles.iconBg} ${styles.iconText}`}
        >
          <Icon className="w-5 h-5" />
        </div>
      </div>
      {(subtitle || trend?.label) && (
        <div className="relative mt-4 pt-2.5 border-t border-stone-200/70 flex items-center justify-between gap-2 text-[11px]">
          {subtitle && (
            <span className="inline-flex items-center gap-1.5 text-ink-muted truncate">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${styles.dot}`} />
              <span className="truncate">{subtitle}</span>
            </span>
          )}
          {trend?.label && (
            <span className="text-[10px] font-medium text-slate-400 truncate shrink-0">
              {trend.label}
            </span>
          )}
        </div>
      )}
    </>
  );

  if (onClick) {
    return (
      <motion.button
        type="button"
        onClick={onClick}
        {...motionProps}
        className={`${baseClass} cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30`}
      >
        {content}
      </motion.button>
    );
  }

  return (
    <motion.div {...motionProps} className={baseClass}>
      {content}
    </motion.div>
  );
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

  if (["active", "present", "approved", "completed", "configured", "success", "verified"].includes(s)) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200/80 text-[11px] font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-600" />
        <span>{display}</span>
      </span>
    );
  }
  if (["pending", "probation", "late", "half_day", "pending_configuration", "scheduled", "swap_requested"].includes(s)) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200/80 text-[11px] font-medium text-amber-800 whitespace-nowrap">
        <Clock className="w-3 h-3 shrink-0 text-amber-600" />
        <span>{display}</span>
      </span>
    );
  }
  if (["absent", "rejected", "inactive", "failed", "offline", "suspended"].includes(s)) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200/80 text-[11px] font-medium text-rose-700 whitespace-nowrap">
        <AlertCircle className="w-3 h-3 shrink-0 text-rose-600" />
        <span>{display}</span>
      </span>
    );
  }
  if (["on_leave"].includes(s)) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200/80 text-[11px] font-medium text-primary whitespace-nowrap">
        <Clock className="w-3 h-3 shrink-0 text-primary" />
        <span>{display}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-surface-subtle border border-border-subtle text-[11px] font-medium text-ink-muted whitespace-nowrap">
      <MinusCircle className="w-3 h-3 shrink-0" />
      <span>{display}</span>
    </span>
  );
};

const AVATAR_TONES = [
  "bg-indigo-50 text-indigo-700 border-indigo-200/80",
  "bg-blue-50 text-blue-700 border-blue-200/80",
  "bg-teal-50 text-teal-700 border-teal-200/80",
  "bg-slate-100 text-slate-800 border-slate-300/80",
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
    size === "sm" ? "w-7 h-7 text-[11px]" : size === "lg" ? "w-12 h-12 text-sm" : "w-9 h-9 text-xs";
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  const toneIndex = name.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % AVATAR_TONES.length;

  if (!src || failed) {
    return (
      <div
        className={`${dims} rounded-xl border font-semibold flex items-center justify-center shrink-0 select-none ${AVATAR_TONES[toneIndex]}`}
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
      className={`${dims} rounded-xl object-cover border border-border-subtle shrink-0 bg-surface-subtle`}
    />
  );
};

export const SectionTabs: React.FC<{
  tabs: Array<{ key: string; label: string; count?: number }>;
  activeKey: string;
  onChange: (key: string) => void;
}> = ({ tabs, activeKey, onChange }) => (
  <div className="bg-surface/95 border border-border-subtle rounded-2xl p-1.5 flex items-center gap-1.5 overflow-x-auto shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
    {tabs.map((t) => {
      const active = activeKey === t.key;
      return (
        <button
          key={t.key}
          type="button"
          onClick={() => onChange(t.key)}
          className={`px-3.5 py-2 text-xs font-medium rounded-xl transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-2 ${
            active
              ? "btn-shine bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500 text-white font-semibold shadow-[0_4px_12px_-3px_rgba(234,88,12,0.45)]"
              : "text-slate-600 hover:text-ink hover:bg-stone-100/80"
          }`}
        >
          <span>{t.label}</span>
          {typeof t.count === "number" && (
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums ${
                active ? "bg-white/20 text-white" : "bg-surface-subtle text-slate-600"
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
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[2px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`animate-drawer-in relative z-10 w-full ${widthClass} bg-canvas h-full border-l border-border-subtle shadow-2xl flex flex-col`}
      >
        <div className="px-6 py-4 border-b border-orange-900/40 bg-gradient-to-r from-[#181210] via-[#2B170D] to-[#1E1B18] text-white flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white truncate">{title}</h2>
            {subtitle && <p className="text-xs text-slate-300 mt-0.5 truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6">{children}</div>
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
  <div className="bg-surface border border-border-subtle rounded-2xl px-6 py-12 text-center shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
    <p className="text-sm font-semibold text-ink">{title}</p>
    <p className="text-xs text-ink-muted mt-1 max-w-md mx-auto leading-relaxed">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-4 px-4 py-2 text-xs font-medium text-white bg-primary hover:bg-primary-hover rounded-lg shadow-xs transition-colors whitespace-nowrap"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const TableSkeleton: React.FC<{ rows?: number; cols?: number }> = ({ rows = 5, cols = 5 }) => (
  <div className="bg-surface border border-border-subtle rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.06)]">
    <div className="h-12 bg-surface-subtle/90 border-b border-border-subtle px-5 flex items-center gap-4">
      {Array.from({ length: cols }).map((_, idx) => (
        <div key={idx} className="h-3 bg-stone-200/90 rounded animate-pulse flex-1" />
      ))}
    </div>
    <div className="divide-y divide-stone-100/90">
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div
          key={rIdx}
          className="px-5 py-4 bg-surface even:bg-stone-50/75 flex items-center gap-4"
        >
          {Array.from({ length: cols }).map((__, cIdx) => (
            <div key={cIdx} className="h-3.5 bg-surface-subtle rounded animate-pulse flex-1" />
          ))}
        </div>
      ))}
    </div>
  </div>
);

/* Shared architectural surface & table tokens */
export const heroBannerClass =
  "bg-gradient-to-br from-[#181210] via-[#2B170D] to-[#1E1B18] text-white border border-orange-900/40 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-[0_12px_30px_-10px_rgba(234,88,12,0.28)]";

export const heroPrimaryBtnClass =
  "btn-shine px-4 py-2 text-xs font-semibold text-ink bg-gradient-to-b from-white to-orange-50 hover:from-white hover:to-orange-100 border border-white/80 rounded-xl shadow-[0_6px_18px_-4px_rgba(255,255,255,0.35),inset_0_1px_0_rgba(255,255,255,0.9)] hover:-translate-y-0.5 transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0";

export const heroSecondaryBtnClass =
  "px-4 py-2 text-xs font-medium text-white bg-white/10 backdrop-blur-xs border border-white/20 hover:bg-white/20 hover:border-white/35 rounded-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] hover:-translate-y-0.5 transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0";

export const tableCardClass =
  "bg-surface border border-border-subtle rounded-2xl overflow-clip shadow-[0_2px_6px_rgba(15,23,42,0.04),0_12px_28px_-14px_rgba(15,23,42,0.08)]";

export const tableClass =
  "w-full text-left border-collapse text-[13px] leading-5";

export const tableHeadRowClass =
  "bg-stone-50/95 border-b border-border-subtle text-[11px] uppercase tracking-wider font-semibold text-ink-muted";

export const tableBodyClass =
  "divide-y divide-stone-100/90 text-[13px] leading-5";

export const tableRowClass =
  "group bg-surface even:bg-stone-50/75 hover:bg-orange-50/45 transition-colors duration-150";

export const panelHeaderClass =
  "px-5 py-4 border-b border-border-subtle bg-gradient-to-r from-stone-50/90 via-white to-orange-50/30 flex items-center justify-between gap-3";

export const inputClass =
  "w-full px-3 py-2 text-xs bg-surface border border-border-subtle rounded-lg text-ink placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors";

export const primaryBtnClass =
  "btn-shine px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500 hover:brightness-110 rounded-xl shadow-[0_6px_16px_-4px_rgba(234,88,12,0.5),inset_0_1px_0_rgba(255,255,255,0.28)] hover:-translate-y-0.5 hover:shadow-[0_10px_22px_-4px_rgba(234,88,12,0.55)] transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0";

export const secondaryBtnClass =
  "px-4 py-2 text-xs font-medium text-slate-700 bg-gradient-to-b from-white to-stone-50 border border-border-subtle hover:border-orange-300 hover:text-orange-700 hover:bg-orange-50/40 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.05),inset_0_1px_0_rgba(255,255,255,0.9)] hover:-translate-y-0.5 transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0";
