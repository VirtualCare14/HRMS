import React, { useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { primaryBtnClass } from "../ui/Primitives.tsx";

export interface HolidayItem {
  id: number;
  name: string;
  holidayDate: string;
  holidayType: string;
  description?: string | null;
}

const WEEKDAY_HEADERS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const TYPE_STYLES: Record<string, { cellBg: string; pill: string; dot: string; label: string }> = {
  public: {
    cellBg: "bg-orange-50/75 border-orange-300/90",
    pill: "bg-orange-600 text-white",
    dot: "bg-orange-500",
    label: "Public",
  },
  company: {
    cellBg: "bg-emerald-50/75 border-emerald-300/90",
    pill: "bg-emerald-600 text-white",
    dot: "bg-emerald-500",
    label: "Company",
  },
  optional: {
    cellBg: "bg-amber-50/80 border-amber-300/90",
    pill: "bg-amber-500 text-white",
    dot: "bg-amber-500",
    label: "Optional",
  },
};

function toIsoDate(year: number, monthIndex: number, day: number): string {
  const m = String(monthIndex + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

function getMondayBasedWeekdayIndex(date: Date): number {
  // 0 = Mon .. 6 = Sun
  return (date.getDay() + 6) % 7;
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T12:00:00Z`).getTime();
  const b = new Date(`${toIso}T12:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

export const HolidayCalendarView: React.FC<{
  holidays: HolidayItem[];
  weeklyOffs?: string[];
  canCreate: boolean;
  canDelete: boolean;
  onAddHolidayForDate: (isoDate: string) => void;
  onDeleteHoliday: (id: number) => void;
}> = ({
  holidays,
  weeklyOffs = ["Sat", "Sun"],
  canCreate,
  canDelete,
  onAddHolidayForDate,
  onDeleteHoliday,
}) => {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const initialDate = useMemo(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, []);

  const [viewYear, setViewYear] = useState(initialDate.year);
  const [viewMonth, setViewMonth] = useState(initialDate.month);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);

  const holidayMap = useMemo(() => {
    const map = new Map<string, HolidayItem[]>();
    for (const h of holidays) {
      const list = map.get(h.holidayDate) || [];
      list.push(h);
      map.set(h.holidayDate, list);
    }
    return map;
  }, [holidays]);

  const monthHolidayCounts = useMemo(() => {
    const counts = Array(12).fill(0) as number[];
    for (const h of holidays) {
      const parts = h.holidayDate.split("-");
      if (Number(parts[0]) === viewYear) {
        const mIdx = Number(parts[1]) - 1;
        if (mIdx >= 0 && mIdx < 12) counts[mIdx] += 1;
      }
    }
    return counts;
  }, [holidays, viewYear]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const startOffset = getMondayBasedWeekdayIndex(firstDay);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

    const cells: Array<{
      iso: string;
      day: number;
      inCurrentMonth: boolean;
      weekdayName: string;
    }> = [];

    for (let i = startOffset - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const pm = viewMonth === 0 ? 11 : viewMonth - 1;
      const py = viewMonth === 0 ? viewYear - 1 : viewYear;
      const dt = new Date(py, pm, d);
      cells.push({
        iso: toIsoDate(py, pm, d),
        day: d,
        inCurrentMonth: false,
        weekdayName: WEEKDAY_HEADERS[getMondayBasedWeekdayIndex(dt)],
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(viewYear, viewMonth, d);
      cells.push({
        iso: toIsoDate(viewYear, viewMonth, d),
        day: d,
        inCurrentMonth: true,
        weekdayName: WEEKDAY_HEADERS[getMondayBasedWeekdayIndex(dt)],
      });
    }

    const totalCells = Math.ceil(cells.length / 7) * 7;
    let nextDay = 1;
    while (cells.length < totalCells) {
      const nm = viewMonth === 11 ? 0 : viewMonth + 1;
      const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
      const dt = new Date(ny, nm, nextDay);
      cells.push({
        iso: toIsoDate(ny, nm, nextDay),
        day: nextDay,
        inCurrentMonth: false,
        weekdayName: WEEKDAY_HEADERS[getMondayBasedWeekdayIndex(dt)],
      });
      nextDay++;
    }

    return cells;
  }, [viewMonth, viewYear]);

  const monthHolidays = useMemo(() => {
    const prefix = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}`;
    return holidays
      .filter((h) => h.holidayDate.startsWith(prefix))
      .sort((a, b) => a.holidayDate.localeCompare(b.holidayDate));
  }, [holidays, viewMonth, viewYear]);

  const selectedDayHolidays = useMemo(
    () => holidayMap.get(selectedDate) || [],
    [holidayMap, selectedDate]
  );

  const nextUpcoming = useMemo(() => {
    const sorted = [...holidays]
      .filter((h) => h.holidayDate >= todayIso)
      .sort((a, b) => a.holidayDate.localeCompare(b.holidayDate));
    return sorted[0] || null;
  }, [holidays, todayIso]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setSelectedDate(todayIso);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* Left: Interactive Monthly Calendar Grid */}
      <div className="xl:col-span-8 bg-surface border border-border-subtle rounded-2xl overflow-hidden shadow-[0_2px_8px_rgba(15,23,42,0.04),0_12px_28px_-14px_rgba(15,23,42,0.08)]">
        {/* Calendar Header Controls */}
        <div className="px-5 py-4 border-b border-border-subtle bg-gradient-to-r from-stone-50/90 via-white to-orange-50/35 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center shadow-[0_6px_14px_-3px_rgba(234,88,12,0.4)]">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight text-ink">
                {MONTH_NAMES[viewMonth]} {viewYear}
              </h2>
              <p className="text-[11px] text-ink-muted tabular-nums">
                {monthHolidays.length} holiday{monthHolidays.length === 1 ? "" : "s"} in{" "}
                {MONTH_SHORT[viewMonth]} · Click any date to inspect or schedule
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={goPrevMonth}
              className="p-2 rounded-xl border border-border-subtle bg-surface hover:border-orange-300 hover:text-orange-700 text-ink-muted transition-colors"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={goToday}
              className="px-3 py-1.5 rounded-xl border border-border-subtle bg-surface hover:border-orange-300 hover:text-orange-700 text-xs font-semibold text-ink transition-colors"
            >
              Today
            </button>
            <button
              type="button"
              onClick={goNextMonth}
              className="p-2 rounded-xl border border-border-subtle bg-surface hover:border-orange-300 hover:text-orange-700 text-ink-muted transition-colors"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 12-Month Quick Jump Strip */}
        <div className="px-5 py-2.5 border-b border-border-subtle bg-canvas/70 flex items-center gap-1.5 overflow-x-auto">
          {MONTH_SHORT.map((mLabel, idx) => {
            const active = idx === viewMonth;
            const count = monthHolidayCounts[idx];
            return (
              <button
                key={mLabel}
                type="button"
                onClick={() => setViewMonth(idx)}
                className={`relative px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  active
                    ? "bg-gradient-to-r from-orange-600 to-amber-500 text-white shadow-xs"
                    : "text-ink-muted hover:text-ink hover:bg-surface"
                }`}
              >
                <span>{mLabel}</span>
                {count > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono tabular-nums ${
                      active ? "bg-white/25 text-white" : "bg-orange-100 text-orange-700"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Weekday Headers */}
        <div className="grid grid-cols-7 border-b border-border-subtle bg-stone-50/80">
          {WEEKDAY_HEADERS.map((wd) => {
            const isOff = weeklyOffs.includes(wd);
            return (
              <div
                key={wd}
                className={`py-2.5 px-2 text-center text-[11px] font-bold uppercase tracking-wider ${
                  isOff ? "text-orange-700/80" : "text-ink-muted"
                }`}
              >
                {wd}
              </div>
            );
          })}
        </div>

        {/* Day Cells Grid */}
        <div className="grid grid-cols-7 divide-x divide-y divide-stone-100">
          {calendarCells.map((cell) => {
            const dayHolidays = holidayMap.get(cell.iso) || [];
            const isToday = cell.iso === todayIso;
            const isSelected = cell.iso === selectedDate;
            const isWeeklyOff = weeklyOffs.includes(cell.weekdayName);
            const primaryHoliday = dayHolidays[0];
            const holidayStyle = primaryHoliday
              ? TYPE_STYLES[primaryHoliday.holidayType] || TYPE_STYLES.public
              : null;

            return (
              <button
                key={cell.iso}
                type="button"
                onClick={() => {
                  setSelectedDate(cell.iso);
                  const [cy, cm] = cell.iso.split("-").map(Number);
                  if (cy && cm) {
                    setViewYear(cy);
                    setViewMonth(cm - 1);
                  }
                }}
                className={`group relative min-h-[86px] sm:min-h-[98px] p-2 text-left flex flex-col justify-between transition-all ${
                  !cell.inCurrentMonth
                    ? "bg-stone-50/50 text-slate-400"
                    : holidayStyle
                    ? holidayStyle.cellBg
                    : isWeeklyOff
                    ? "bg-stone-50/80 text-ink-muted"
                    : "bg-surface hover:bg-orange-50/35"
                } ${isSelected ? "ring-2 ring-inset ring-orange-500 z-10" : ""}`}
              >
                <div className="flex items-center justify-between gap-1 w-full">
                  <span
                    className={`w-6 h-6 rounded-full text-xs font-semibold tabular-nums flex items-center justify-center transition-colors ${
                      isToday
                        ? "bg-orange-600 text-white shadow-xs"
                        : isSelected
                        ? "bg-orange-100 text-orange-800"
                        : cell.inCurrentMonth
                        ? "text-ink"
                        : "text-slate-400"
                    }`}
                  >
                    {cell.day}
                  </span>
                  {isWeeklyOff && cell.inCurrentMonth && dayHolidays.length === 0 && (
                    <span className="text-[9px] font-medium uppercase tracking-wider text-stone-400">
                      Off
                    </span>
                  )}
                </div>

                {dayHolidays.length > 0 && (
                  <div className="mt-1 space-y-1 w-full">
                    {dayHolidays.slice(0, 2).map((h) => {
                      const st = TYPE_STYLES[h.holidayType] || TYPE_STYLES.public;
                      return (
                        <div
                          key={h.id}
                          title={`${h.name} (${h.holidayType})`}
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold truncate shadow-2xs ${st.pill}`}
                        >
                          {h.name}
                        </div>
                      );
                    })}
                    {dayHolidays.length > 2 && (
                      <span className="block text-[9px] font-semibold text-orange-700">
                        +{dayHolidays.length - 2} more
                      </span>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Legend Footer */}
        <div className="px-5 py-3 border-t border-border-subtle bg-canvas/80 flex flex-wrap items-center justify-between gap-3 text-[11px] text-ink-muted">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-orange-500" /> Public
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Company
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Optional
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-stone-200 border border-stone-300" /> Weekly Off
            </span>
          </div>
          {canCreate && (
            <button
              type="button"
              onClick={() => onAddHolidayForDate(selectedDate)}
              className="text-xs font-semibold text-orange-700 hover:text-orange-800 inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add on {selectedDate}
            </button>
          )}
        </div>
      </div>

      {/* Right: Upcoming Countdown & Month Holiday Inspector */}
      <div className="xl:col-span-4 space-y-4">
        {/* Next Upcoming Holiday Spotlight */}
        <div className="bg-gradient-to-br from-[#181210] via-[#2B170D] to-[#1E1B18] text-white border border-orange-500/35 rounded-2xl p-5 shadow-[0_14px_30px_-12px_rgba(234,88,12,0.35)]">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-orange-500/20 border border-orange-400/30 text-[10px] font-semibold uppercase tracking-wider text-orange-200">
            <Sparkles className="w-3 h-3" />
            Next Upcoming Holiday
          </span>
          {nextUpcoming ? (
            <div className="mt-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-white leading-snug">
                    {nextUpcoming.name}
                  </h3>
                  <p className="text-xs font-mono text-orange-200/90 mt-1">
                    {new Date(`${nextUpcoming.holidayDate}T12:00:00Z`).toLocaleDateString("en-US", {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-orange-500/25 border border-orange-400/40 font-mono text-xs font-bold text-orange-200 shrink-0 tabular-nums">
                  {daysBetween(todayIso, nextUpcoming.holidayDate) === 0
                    ? "Today"
                    : `In ${daysBetween(todayIso, nextUpcoming.holidayDate)}d`}
                </span>
              </div>
              {nextUpcoming.description && (
                <p className="text-xs text-stone-300 mt-2.5 leading-relaxed">
                  {nextUpcoming.description}
                </p>
              )}
            </div>
          ) : (
            <p className="mt-3 text-xs text-stone-300">
              No upcoming holidays scheduled yet. Add a holiday to populate the countdown.
            </p>
          )}
        </div>

        {/* Selected Date / Month List Panel */}
        <div className="bg-surface border border-border-subtle rounded-2xl overflow-hidden shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
          <div className="px-4 py-3.5 border-b border-border-subtle bg-gradient-to-r from-stone-50/90 via-white to-orange-50/30 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                {selectedDayHolidays.length > 0
                  ? `Selected · ${selectedDate}`
                  : `${MONTH_NAMES[viewMonth]} Holidays`}
              </h3>
              <p className="text-[11px] text-ink-muted mt-0.5 tabular-nums">
                {selectedDayHolidays.length > 0
                  ? `${selectedDayHolidays.length} holiday(s) on this date`
                  : `${monthHolidays.length} scheduled this month`}
              </p>
            </div>
            {canCreate && (
              <button
                type="button"
                onClick={() => onAddHolidayForDate(selectedDate)}
                className={primaryBtnClass}
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            )}
          </div>

          <div className="divide-y divide-stone-100 max-h-[340px] overflow-y-auto">
            {(selectedDayHolidays.length > 0 ? selectedDayHolidays : monthHolidays).length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-xs font-semibold text-ink">
                  No holidays in {MONTH_NAMES[viewMonth]}
                </p>
                <p className="text-[11px] text-ink-muted mt-1">
                  Select a highlighted month above or click Add to schedule one on {selectedDate}.
                </p>
              </div>
            ) : (
              (selectedDayHolidays.length > 0 ? selectedDayHolidays : monthHolidays).map((h) => {
                const st = TYPE_STYLES[h.holidayType] || TYPE_STYLES.public;
                return (
                  <div
                    key={h.id}
                    className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-orange-50/30 transition-colors"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${st.dot}`} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs font-semibold text-ink truncate">{h.name}</p>
                          <span className="px-1.5 py-0.5 rounded bg-surface-subtle text-[10px] font-medium capitalize text-ink-muted">
                            {st.label}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-orange-700 mt-0.5 tabular-nums">
                          {h.holidayDate}
                        </p>
                        {h.description && (
                          <p className="text-[11px] text-ink-muted mt-0.5">{h.description}</p>
                        )}
                      </div>
                    </div>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => onDeleteHoliday(h.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                        title="Delete holiday"
                        aria-label={`Delete ${h.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

