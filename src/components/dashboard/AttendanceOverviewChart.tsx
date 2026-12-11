import React, { useId, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowUpRight, CalendarDays } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

export interface HeadcountTrendPoint {
  iso: string;
  date: string;
  fullDate: string;
  present: number;
  late: number;
  leave: number;
  absent?: number;
  presenceRate?: number;
  daysTracked?: number;
  avgDailyPresent?: number;
}

export interface HoursTrendPoint {
  iso: string;
  date: string;
  fullDate: string;
  hours: number;
  present: number;
  late: number;
  leave: number;
  status?: string;
  daysTracked?: number;
}

export type AttendanceViewGranularity = "daily" | "weekly";

const HEADCOUNT_SERIES = {
  present: {
    color: "#EA580C",
    label: "Present",
    activeClass: "bg-orange-50/80 border-orange-200 text-orange-900",
  },
  late: {
    color: "#D97706",
    label: "Late",
    activeClass: "bg-amber-50/80 border-amber-200 text-amber-900",
  },
  leave: {
    color: "#0D9488",
    label: "On Leave",
    activeClass: "bg-teal-50/80 border-teal-200 text-teal-900",
  },
  absent: {
    color: "#E11D48",
    label: "Absent",
    activeClass: "bg-rose-50/80 border-rose-200 text-rose-900",
  },
} as const;

type HeadcountSeriesKey = keyof typeof HEADCOUNT_SERIES;

interface TooltipPayloadEntry {
  name?: string;
  value?: number;
  dataKey?: string;
  color?: string;
  payload?: Record<string, any>;
}

const HeadcountTooltip: React.FC<{
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
  granularity: AttendanceViewGranularity;
}> = ({ active, payload, label, granularity }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = (payload[0]?.payload || {}) as HeadcountTrendPoint;
  const total = payload.reduce((sum, entry) => sum + Number(entry.value ?? 0), 0);
  const headerTitle = point.fullDate || label || "";
  const rate =
    typeof point.presenceRate === "number"
      ? point.presenceRate
      : total > 0
      ? Math.round(
          ((Number(point.present || 0) + Number(point.late || 0)) / total) * 100
        )
      : 0;

  return (
    <div className="bg-ink/95 backdrop-blur-md border border-slate-700/80 rounded-xl px-4 py-3 shadow-[0_18px_40px_-12px_rgba(15,23,42,0.58)] min-w-[216px]">
      <div className="flex items-start justify-between gap-4 pb-2 mb-2 border-b border-slate-700/80">
        <div>
          <div className="font-mono text-[11px] font-semibold text-white tracking-tight">
            {headerTitle}
          </div>
          {granularity === "weekly" && typeof point.daysTracked === "number" && (
            <div className="text-[10px] text-slate-400 tabular-nums mt-0.5">
              {point.daysTracked} workdays · {point.avgDailyPresent ?? 0} avg/day
            </div>
          )}
        </div>
        <span className="text-[11px] font-semibold text-orange-300 font-mono tabular-nums shrink-0">
          {rate}%
        </span>
      </div>

      <div className="space-y-1.5">
        {payload.map((entry) => {
          const val = Number(entry.value ?? 0);
          const pct = total > 0 ? Math.round((val / total) * 100) : 0;
          return (
            <div
              key={entry.dataKey || entry.name}
              className="flex items-center justify-between gap-5 text-[11px]"
            >
              <span className="inline-flex items-center gap-2 text-slate-200">
                <span
                  className="w-2.5 h-0.5 rounded-full shrink-0"
                  style={{ backgroundColor: entry.color }}
                />
                <span>{entry.name}</span>
              </span>
              <span className="font-mono font-semibold text-white tabular-nums">
                {val}
                <span className="text-slate-400 font-normal ml-1.5 text-[10px]">{pct}%</span>
              </span>
            </div>
          );
        })}
      </div>

      <div className="mt-2.5 pt-2 border-t border-slate-700/70 flex items-center justify-between text-[10px] text-slate-300">
        <span>{granularity === "weekly" ? "Weekly check-ins" : "Tracked records"}</span>
        <span className="font-mono font-semibold text-white tabular-nums">{total}</span>
      </div>
    </div>
  );
};

const HoursTooltip: React.FC<{
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
  granularity: AttendanceViewGranularity;
}> = ({ active, payload, label, granularity }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = (payload[0]?.payload || {}) as HoursTrendPoint;
  const hrs = Number(point.hours || 0);
  const statusLabels: Record<string, string> = {
    present: "On Time",
    late: "Late Check-In",
    half_day: "Half Day",
    on_leave: "On Leave",
    absent: "Absent",
    no_record: "Off / Unlogged",
  };

  return (
    <div className="bg-ink/95 backdrop-blur-md border border-slate-700/80 rounded-xl px-4 py-3 shadow-[0_18px_40px_-12px_rgba(15,23,42,0.58)] min-w-[200px]">
      <div className="flex items-center justify-between gap-4 pb-2 mb-2 border-b border-slate-700/80">
        <span className="font-mono text-[11px] font-semibold text-white tracking-tight">
          {point.fullDate || label}
        </span>
        <span className="text-[11px] font-semibold text-orange-300 font-mono tabular-nums">
          {hrs.toFixed(1)}h
        </span>
      </div>
      {granularity === "daily" ? (
        <div className="space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-300">Status</span>
            <span className="font-medium text-white">
              {statusLabels[point.status || "no_record"] || point.status}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-300">Logged Duration</span>
            <span className="font-mono font-semibold text-orange-300 tabular-nums">
              {hrs.toFixed(2)} hrs
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-300">Days Present</span>
            <span className="font-mono font-semibold text-white tabular-nums">
              {point.present + point.late}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-300">Late Check-Ins</span>
            <span className="font-mono font-semibold text-amber-300 tabular-nums">
              {point.late}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-300">Approved Leave</span>
            <span className="font-mono font-semibold text-teal-300 tabular-nums">
              {point.leave}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

interface AttendanceOverviewChartProps {
  title?: string;
  subtitle?: string;
  dailyData: Array<HeadcountTrendPoint | HoursTrendPoint>;
  weeklyData: Array<HeadcountTrendPoint | HoursTrendPoint>;
  totalHeadcount?: number;
  mode?: "headcount" | "hours";
  onViewLogs?: () => void;
  className?: string;
}

export const AttendanceOverviewChart: React.FC<AttendanceOverviewChartProps> = ({
  title = "Attendance Overview",
  subtitle,
  dailyData,
  weeklyData,
  totalHeadcount = 0,
  mode = "headcount",
  onViewLogs,
  className = "",
}) => {
  const prefersReducedMotion = useReducedMotion();
  const rawUid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [granularity, setGranularity] = useState<AttendanceViewGranularity>("daily");
  const [visibleSeries, setVisibleSeries] = useState<Record<HeadcountSeriesKey, boolean>>({
    present: true,
    late: true,
    leave: true,
    absent: false,
  });

  const activeDataset = granularity === "daily" ? dailyData : weeklyData;

  const toggleSeries = (key: HeadcountSeriesKey) => {
    setVisibleSeries((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.present && !next.late && !next.leave && !next.absent) return prev;
      return next;
    });
  };

  const headcountMetrics = useMemo(() => {
    if (mode !== "headcount") return null;
    const pts = (activeDataset || []) as HeadcountTrendPoint[];
    const totalPresent = pts.reduce((s, d) => s + Number(d.present || 0), 0);
    const totalLate = pts.reduce((s, d) => s + Number(d.late || 0), 0);
    const totalLeave = pts.reduce((s, d) => s + Number(d.leave || 0), 0);
    const peakVal = pts.reduce(
      (max, d) => Math.max(max, Number(d.present || 0) + Number(d.late || 0)),
      0
    );
    const trackedBuckets = pts.filter(
      (d) =>
        Number(d.present || 0) +
          Number(d.late || 0) +
          Number(d.leave || 0) +
          Number(d.absent || 0) >
        0
    );
    const avgPresencePct =
      trackedBuckets.length > 0
        ? Math.round(
            trackedBuckets.reduce((s, d) => s + Number(d.presenceRate || 0), 0) /
              trackedBuckets.length
          )
        : totalHeadcount > 0 && pts.length > 0
        ? Math.round(((totalPresent + totalLate) / (pts.length * totalHeadcount)) * 100)
        : 0;

    return {
      avgPresencePct,
      peakVal,
      totalLate,
      totalLeave,
      hasData: trackedBuckets.length > 0,
    };
  }, [activeDataset, mode, totalHeadcount]);

  const hoursMetrics = useMemo(() => {
    if (mode !== "hours") return null;
    const pts = (activeDataset || []) as HoursTrendPoint[];
    const totalHours = pts.reduce((s, d) => s + Number(d.hours || 0), 0);
    const activePts = pts.filter((d) => Number(d.hours || 0) > 0);
    const avgHours = activePts.length > 0 ? totalHours / activePts.length : 0;
    const peakHours = pts.reduce((max, d) => Math.max(max, Number(d.hours || 0)), 0);
    const onTimeDays = pts.reduce((s, d) => s + Number(d.present || 0), 0);

    return {
      avgHours: avgHours.toFixed(1),
      peakHours: peakHours.toFixed(1),
      totalHours: totalHours.toFixed(1),
      onTimeDays,
      hasData: activePts.length > 0,
    };
  }, [activeDataset, mode]);

  const hasChartData =
    mode === "headcount" ? Boolean(headcountMetrics?.hasData) : Boolean(hoursMetrics?.hasData);

  const resolvedSubtitle =
    subtitle ||
    (mode === "hours"
      ? granularity === "daily"
        ? "Logged shift duration and daily punctuality over 14 days"
        : "Weekly cumulative working hours across recent workweeks"
      : granularity === "daily"
      ? "Daily workforce presence, tardiness, and approved leave"
      : "Weekly aggregated check-ins, late arrivals, and time off");

  const windowCaption =
    granularity === "daily"
      ? `${activeDataset.length || 14}-day window`
      : `${activeDataset.length || 4}-week window`;

  return (
    <motion.section
      aria-label={title}
      initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1], delay: 0.04 }}
      className={`group bg-surface border border-border-subtle hover:border-orange-200/90 rounded-2xl overflow-clip shadow-[0_1px_3px_rgba(15,23,42,0.03),0_10px_28px_-14px_rgba(15,23,42,0.08)] hover:shadow-[0_14px_34px_-14px_rgba(234,88,12,0.16)] transition-[border-color,box-shadow] duration-200 flex flex-col justify-between min-w-0 ${className}`}
    >
      {/* Header Band */}
      <div className="px-6 pt-5 pb-4 border-b border-border-subtle bg-gradient-to-b from-canvas/90 to-surface flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h2>
            <span className="text-[11px] font-medium text-ink-muted whitespace-nowrap hidden sm:inline">
              · {windowCaption}
            </span>
          </div>
          <p className="text-xs text-ink-muted mt-0.5">{resolvedSubtitle}</p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div
            role="group"
            aria-label="Attendance chart timeframe"
            className="relative inline-flex p-1 bg-surface-subtle border border-border-subtle rounded-xl"
          >
            {(["daily", "weekly"] as AttendanceViewGranularity[]).map((tab) => {
              const active = granularity === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setGranularity(tab)}
                  className={`relative z-10 px-3 py-1 text-xs font-medium rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
                    active ? "text-ink font-semibold" : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId={`att-granularity-${rawUid}`}
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 420, damping: 32 }
                      }
                      className="absolute inset-0 bg-surface rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.08)] ring-1 ring-black/5 -z-10"
                    />
                  )}
                  {tab}
                </button>
              );
            })}
          </div>

          {onViewLogs && (
            <button
              type="button"
              onClick={onViewLogs}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-primary hover:text-primary-hover hover:bg-orange-50/70 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              <span>Logs</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Unboxed Summary Strip + Series Filter Bar */}
      <div className="px-6 py-3.5 border-b border-stone-100 bg-surface flex flex-wrap items-center justify-between gap-4">
        {mode === "headcount" && headcountMetrics ? (
          <div className="flex flex-wrap items-center gap-5 sm:gap-6">
            <div>
              <span className="block text-[11px] font-medium text-ink-muted">
                {granularity === "daily" ? "Avg Presence" : "Weekly Rate"}
              </span>
              <span className="mt-0.5 block text-lg font-bold font-mono text-ink tabular-nums leading-tight">
                {headcountMetrics.avgPresencePct}%
              </span>
            </div>
            <div className="h-7 w-px bg-border-subtle" />
            <div>
              <span className="block text-[11px] font-medium text-ink-muted">
                {granularity === "daily" ? "Peak Day" : "Peak Week"}
              </span>
              <span className="mt-0.5 block text-lg font-bold font-mono text-primary tabular-nums leading-tight">
                {headcountMetrics.peakVal}
              </span>
            </div>
            <div className="h-7 w-px bg-border-subtle" />
            <div>
              <span className="block text-[11px] font-medium text-ink-muted">
                {granularity === "daily" ? "Late Arrivals" : "Weekly Late"}
              </span>
              <span className="mt-0.5 block text-lg font-bold font-mono text-amber-600 tabular-nums leading-tight">
                {headcountMetrics.totalLate}
              </span>
            </div>
            <div className="h-7 w-px bg-border-subtle hidden sm:block" />
            <div className="hidden sm:block">
              <span className="block text-[11px] font-medium text-ink-muted">
                {granularity === "daily" ? "On Leave" : "Weekly Leave"}
              </span>
              <span className="mt-0.5 block text-lg font-bold font-mono text-teal-600 tabular-nums leading-tight">
                {headcountMetrics.totalLeave}
              </span>
            </div>
          </div>
        ) : (
          hoursMetrics && (
            <div className="flex flex-wrap items-center gap-5 sm:gap-6">
              <div>
                <span className="block text-[11px] font-medium text-ink-muted">
                  {granularity === "daily" ? "Avg Daily" : "Avg Weekly"}
                </span>
                <span className="mt-0.5 block text-lg font-bold font-mono text-ink tabular-nums leading-tight">
                  {hoursMetrics.avgHours}h
                </span>
              </div>
              <div className="h-7 w-px bg-border-subtle" />
              <div>
                <span className="block text-[11px] font-medium text-ink-muted">
                  {granularity === "daily" ? "Peak Day" : "Peak Week"}
                </span>
                <span className="mt-0.5 block text-lg font-bold font-mono text-primary tabular-nums leading-tight">
                  {hoursMetrics.peakHours}h
                </span>
              </div>
              <div className="h-7 w-px bg-border-subtle" />
              <div>
                <span className="block text-[11px] font-medium text-ink-muted">Total Logged</span>
                <span className="mt-0.5 block text-lg font-bold font-mono text-teal-600 tabular-nums leading-tight">
                  {hoursMetrics.totalHours}h
                </span>
              </div>
              <div className="h-7 w-px bg-border-subtle hidden sm:block" />
              <div className="hidden sm:block">
                <span className="block text-[11px] font-medium text-ink-muted">On-Time Days</span>
                <span className="mt-0.5 block text-lg font-bold font-mono text-ink tabular-nums leading-tight">
                  {hoursMetrics.onTimeDays}
                </span>
              </div>
            </div>
          )
        )}

        {mode === "headcount" ? (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {(["present", "late", "leave", "absent"] as HeadcountSeriesKey[]).map((key) => {
              const active = visibleSeries[key];
              const cfg = HEADCOUNT_SERIES[key];
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleSeries(key)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
                    active
                      ? `${cfg.activeClass} font-medium shadow-2xs`
                      : "bg-canvas border-border-subtle text-slate-400 hover:text-ink-muted"
                  }`}
                >
                  <span
                    className="w-2.5 h-0.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: cfg.color,
                      opacity: active ? 1 : 0.35,
                    }}
                  />
                  <span>{cfg.label}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="inline-flex items-center gap-2 text-xs font-medium text-ink-muted whitespace-nowrap">
            <span className="w-3 h-0.5 rounded-full bg-primary shrink-0" />
            <span>Logged Working Hours</span>
          </div>
        )}
      </div>

      {/* Chart Canvas */}
      <div className="px-5 pt-4 pb-3 flex-1 flex flex-col justify-center">
        {!hasChartData ? (
          <div className="h-60 flex flex-col items-center justify-center text-center px-4">
            <CalendarDays className="w-6 h-6 text-slate-300 mb-2" />
            <p className="text-xs font-semibold text-ink">No attendance logs in this window</p>
            <p className="text-[11px] text-ink-muted mt-0.5 max-w-xs">
              Attendance trends will appear automatically as check-ins are recorded.
            </p>
            {onViewLogs && (
              <button
                type="button"
                onClick={onViewLogs}
                className="mt-3 px-3 py-1.5 text-xs font-medium text-primary bg-orange-50 hover:bg-orange-100/80 rounded-lg transition-colors whitespace-nowrap"
              >
                Open Attendance Logs
              </button>
            )}
          </div>
        ) : (
          <div className="h-60 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              {mode === "headcount" ? (
                <AreaChart
                  key={`headcount-${granularity}`}
                  data={activeDataset}
                  margin={{ top: 10, right: 12, left: -16, bottom: 2 }}
                >
                  <defs>
                    <linearGradient id={`presentFill-${rawUid}`} x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor={HEADCOUNT_SERIES.present.color}
                        stopOpacity={0.26}
                      />
                      <stop
                        offset="65%"
                        stopColor={HEADCOUNT_SERIES.present.color}
                        stopOpacity={0.07}
                      />
                      <stop
                        offset="100%"
                        stopColor={HEADCOUNT_SERIES.present.color}
                        stopOpacity={0}
                      />
                    </linearGradient>
                    <linearGradient id={`lateFill-${rawUid}`} x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor={HEADCOUNT_SERIES.late.color}
                        stopOpacity={0.2}
                      />
                      <stop
                        offset="95%"
                        stopColor={HEADCOUNT_SERIES.late.color}
                        stopOpacity={0.01}
                      />
                    </linearGradient>
                    <linearGradient id={`leaveFill-${rawUid}`} x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor={HEADCOUNT_SERIES.leave.color}
                        stopOpacity={0.18}
                      />
                      <stop
                        offset="95%"
                        stopColor={HEADCOUNT_SERIES.leave.color}
                        stopOpacity={0}
                      />
                    </linearGradient>
                    <linearGradient id={`absentFill-${rawUid}`} x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor={HEADCOUNT_SERIES.absent.color}
                        stopOpacity={0.16}
                      />
                      <stop
                        offset="95%"
                        stopColor={HEADCOUNT_SERIES.absent.color}
                        stopOpacity={0}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 4"
                    stroke="var(--color-border-subtle)"
                    strokeOpacity={0.85}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="date"
                    tick={{
                      fontSize: 10.5,
                      fill: "var(--color-ink-muted)",
                      fontFamily: "var(--font-mono)",
                    }}
                    axisLine={false}
                    tickLine={false}
                    dy={8}
                    minTickGap={20}
                  />
                  <YAxis
                    tick={{
                      fontSize: 10.5,
                      fill: "var(--color-ink-muted)",
                      fontFamily: "var(--font-mono)",
                    }}
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                    width={34}
                  />
                  <Tooltip
                    cursor={{
                      stroke: "#EA580C",
                      strokeOpacity: 0.35,
                      strokeWidth: 1.5,
                      strokeDasharray: "3 3",
                    }}
                    content={<HeadcountTooltip granularity={granularity} />}
                  />
                  {visibleSeries.present && (
                    <Area
                      type="monotone"
                      dataKey="present"
                      name={HEADCOUNT_SERIES.present.label}
                      stroke={HEADCOUNT_SERIES.present.color}
                      strokeWidth={2.35}
                      fill={`url(#presentFill-${rawUid})`}
                      activeDot={{
                        r: 5,
                        stroke: "#FFFFFF",
                        strokeWidth: 2,
                        fill: HEADCOUNT_SERIES.present.color,
                      }}
                      isAnimationActive={!prefersReducedMotion}
                      animationDuration={500}
                      animationEasing="ease-out"
                    />
                  )}
                  {visibleSeries.late && (
                    <Area
                      type="monotone"
                      dataKey="late"
                      name={HEADCOUNT_SERIES.late.label}
                      stroke={HEADCOUNT_SERIES.late.color}
                      strokeWidth={1.85}
                      fill={`url(#lateFill-${rawUid})`}
                      activeDot={{
                        r: 4,
                        stroke: "#FFFFFF",
                        strokeWidth: 2,
                        fill: HEADCOUNT_SERIES.late.color,
                      }}
                      isAnimationActive={!prefersReducedMotion}
                      animationDuration={600}
                      animationEasing="ease-out"
                    />
                  )}
                  {visibleSeries.leave && (
                    <Area
                      type="monotone"
                      dataKey="leave"
                      name={HEADCOUNT_SERIES.leave.label}
                      stroke={HEADCOUNT_SERIES.leave.color}
                      strokeWidth={1.75}
                      strokeDasharray="4 3"
                      fill={`url(#leaveFill-${rawUid})`}
                      activeDot={{
                        r: 4,
                        stroke: "#FFFFFF",
                        strokeWidth: 2,
                        fill: HEADCOUNT_SERIES.leave.color,
                      }}
                      isAnimationActive={!prefersReducedMotion}
                      animationDuration={680}
                      animationEasing="ease-out"
                    />
                  )}
                  {visibleSeries.absent && (
                    <Area
                      type="monotone"
                      dataKey="absent"
                      name={HEADCOUNT_SERIES.absent.label}
                      stroke={HEADCOUNT_SERIES.absent.color}
                      strokeWidth={1.65}
                      strokeDasharray="2 3"
                      fill={`url(#absentFill-${rawUid})`}
                      activeDot={{
                        r: 4,
                        stroke: "#FFFFFF",
                        strokeWidth: 2,
                        fill: HEADCOUNT_SERIES.absent.color,
                      }}
                      isAnimationActive={!prefersReducedMotion}
                      animationDuration={740}
                      animationEasing="ease-out"
                    />
                  )}
                </AreaChart>
              ) : (
                <AreaChart
                  key={`hours-${granularity}`}
                  data={activeDataset}
                  margin={{ top: 10, right: 12, left: -16, bottom: 2 }}
                >
                  <defs>
                    <linearGradient id={`hoursFill-${rawUid}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#EA580C" stopOpacity={0.28} />
                      <stop offset="65%" stopColor="#EA580C" stopOpacity={0.07} />
                      <stop offset="100%" stopColor="#EA580C" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 4"
                    stroke="var(--color-border-subtle)"
                    strokeOpacity={0.85}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="date"
                    tick={{
                      fontSize: 10.5,
                      fill: "var(--color-ink-muted)",
                      fontFamily: "var(--font-mono)",
                    }}
                    axisLine={false}
                    tickLine={false}
                    dy={8}
                    minTickGap={20}
                  />
                  <YAxis
                    tick={{
                      fontSize: 10.5,
                      fill: "var(--color-ink-muted)",
                      fontFamily: "var(--font-mono)",
                    }}
                    axisLine={false}
                    tickLine={false}
                    width={34}
                  />
                  <Tooltip
                    cursor={{
                      stroke: "#EA580C",
                      strokeOpacity: 0.35,
                      strokeWidth: 1.5,
                      strokeDasharray: "3 3",
                    }}
                    content={<HoursTooltip granularity={granularity} />}
                  />
                  <Area
                    type="monotone"
                    dataKey="hours"
                    name="Working Hours"
                    stroke="#EA580C"
                    strokeWidth={2.35}
                    fill={`url(#hoursFill-${rawUid})`}
                    activeDot={{
                      r: 5,
                      stroke: "#FFFFFF",
                      strokeWidth: 2,
                      fill: "#EA580C",
                    }}
                    isAnimationActive={!prefersReducedMotion}
                    animationDuration={500}
                    animationEasing="ease-out"
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Quiet Footer Context Bar */}
      <div className="px-6 py-2.5 bg-canvas/60 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
        <span>
          {mode === "headcount"
            ? "Hover any point for attendance breakdown · Click legend items to isolate series"
            : "Hover any point to inspect logged hours and status"}
        </span>
        <span className="font-mono tabular-nums text-ink-muted">
          {granularity === "daily" ? "Daily view" : "Weekly view"} · {windowCaption}
        </span>
      </div>
    </motion.section>
  );
};
