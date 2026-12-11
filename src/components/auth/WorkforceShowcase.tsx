import React, { useEffect, useState } from "react";
import { CalendarCheck2, CalendarClock, Clock, ShieldCheck, Users } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

const PILLARS = [
  {
    key: "people",
    label: "People Directory",
    detail: "Unified profiles, org tree & docs",
    icon: Users,
  },
  {
    key: "time",
    label: "Live Attendance",
    detail: "Biometrics, punch logs & alerts",
    icon: Clock,
  },
  {
    key: "shifts",
    label: "Smart Rosters",
    detail: "24/7 shift coverage & swaps",
    icon: CalendarClock,
  },
  {
    key: "leave",
    label: "Leave & Policies",
    detail: "Instant accruals & approvals",
    icon: CalendarCheck2,
  },
];

export const BrandLogoMark: React.FC = () => {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className="flex items-center gap-3">
      <div className="relative w-10 h-10 flex items-center justify-center shrink-0">
        <motion.svg
          viewBox="0 0 48 48"
          className="absolute inset-0 w-full h-full"
          animate={prefersReducedMotion ? undefined : { rotate: 360 }}
          transition={
            prefersReducedMotion
              ? undefined
              : { duration: 10, repeat: Infinity, ease: "linear" }
          }
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="brand-orbit-ring" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#EA580C" />
              <stop offset="55%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#EA580C" stopOpacity="0.15" />
            </linearGradient>
          </defs>
          <circle
            cx="24"
            cy="24"
            r="21"
            fill="none"
            stroke="url(#brand-orbit-ring)"
            strokeWidth="2.5"
            strokeDasharray="96 36"
            strokeLinecap="round"
          />
          <circle cx="24" cy="3" r="2.5" fill="#F97316" />
        </motion.svg>

        <div className="w-7.5 h-7.5 rounded-xl bg-gradient-to-br from-orange-600 via-orange-500 to-amber-500 text-white flex items-center justify-center font-extrabold text-sm shadow-[0_6px_16px_-3px_rgba(234,88,12,0.55)]">
          S
        </div>
      </div>

      <div>
        <div className="flex items-center gap-2">
          <span className="text-lg font-extrabold tracking-tight text-ink">StrataHR</span>
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200/90">
            Enterprise
          </span>
        </div>
        <p className="text-[11px] text-ink-muted">Connected Workforce Platform</p>
      </div>
    </div>
  );
};

export const WorkforceOrbitCard: React.FC = () => {
  const prefersReducedMotion = useReducedMotion();
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (prefersReducedMotion) return;
    const id = setInterval(() => {
      setActiveIdx((i) => (i + 1) % PILLARS.length);
    }, 2400);
    return () => clearInterval(id);
  }, [prefersReducedMotion]);

  return (
    <div className="rounded-2xl border border-orange-200/80 bg-gradient-to-br from-orange-50/90 via-white to-amber-50/60 p-3.5 shadow-[0_8px_24px_-12px_rgba(234,88,12,0.18)]">
      <div className="flex flex-col sm:flex-row items-center gap-3.5">
        <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
          <motion.div
            className="absolute inset-0 rounded-full border border-dashed border-orange-300/80"
            animate={prefersReducedMotion ? undefined : { rotate: 360 }}
            transition={
              prefersReducedMotion
                ? undefined
                : { duration: 18, repeat: Infinity, ease: "linear" }
            }
          >
            <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-orange-500 shadow-[0_0_8px_rgba(234,88,12,0.85)]" />
          </motion.div>

          <motion.div
            className="absolute inset-2 rounded-full border border-amber-400/50"
            animate={prefersReducedMotion ? undefined : { rotate: -360 }}
            transition={
              prefersReducedMotion
                ? undefined
                : { duration: 12, repeat: Infinity, ease: "linear" }
            }
          >
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-amber-500" />
          </motion.div>

          <motion.div
            className="relative w-10 h-10 rounded-xl bg-gradient-to-br from-orange-600 via-orange-500 to-amber-500 text-white flex items-center justify-center font-extrabold text-sm shadow-[0_8px_20px_-4px_rgba(234,88,12,0.55)]"
            animate={prefersReducedMotion ? undefined : { scale: [1, 1.06, 1] }}
            transition={
              prefersReducedMotion
                ? undefined
                : { duration: 3, repeat: Infinity, ease: "easeInOut" }
            }
          >
            S
          </motion.div>
        </div>

        <div className="flex-1 w-full grid grid-cols-2 gap-1.5">
          {PILLARS.map((p, idx) => {
            const Icon = p.icon;
            const active = idx === activeIdx;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => setActiveIdx(idx)}
                className={`text-left px-2.5 py-1.5 rounded-xl border transition-all duration-200 ${
                  active
                    ? "bg-white border-orange-400 shadow-[0_6px_14px_-6px_rgba(234,88,12,0.35)] -translate-y-0.5"
                    : "bg-white/65 border-orange-100 hover:border-orange-200"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? "text-orange-600" : "text-ink-muted"
                    }`}
                  />
                  <span
                    className={`text-[11px] font-bold truncate ${
                      active ? "text-orange-700" : "text-ink"
                    }`}
                  >
                    {p.label}
                  </span>
                </div>
                <p className="text-[10px] text-ink-muted truncate">{p.detail}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-2.5 pt-2 border-t border-orange-200/60 flex items-center justify-between text-[10px] text-ink-muted">
        <span className="inline-flex items-center gap-1.5 font-medium text-orange-800">
          <ShieldCheck className="w-3.5 h-3.5 text-orange-600" />
          Unified Enterprise Workforce Operations
        </span>
        <span className="font-mono text-orange-700 font-semibold">LIVE SYNC</span>
      </div>
    </div>
  );
};

