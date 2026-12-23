/**
 * Pure, testable HRMS domain logic helpers shared across backend routes
 * and automated unit tests. No DB or Express dependencies.
 */

export function parsePositiveInt(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

/**
 * Neutralizes CSV formula injection (Excel/Sheets evaluating =, +, -, @, tab, CR)
 * and quotes fields safely according to RFC 4180.
 */
export function csvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Enforces strong password policy for new accounts and password changes.
 */
export function validatePasswordStrength(
  password: string
): { ok: true } | { ok: false; error: string } {
  if (typeof password !== "string" || password.length < 8) {
    return { ok: false, error: "Password must be at least 8 characters long." };
  }
  if (password.length > 128) {
    return { ok: false, error: "Password must be 128 characters or fewer." };
  }
  if (!/[A-Z]/.test(password)) {
    return { ok: false, error: "Password must include at least one uppercase letter." };
  }
  if (!/[a-z]/.test(password)) {
    return { ok: false, error: "Password must include at least one lowercase letter." };
  }
  if (!/[0-9]/.test(password)) {
    return { ok: false, error: "Password must include at least one number." };
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return { ok: false, error: "Password must include at least one special character." };
  }
  return { ok: true };
}

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^\[::1\]$/,
  /^169\.254\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /\.local$/i,
  /\.internal$/i,
];

/**
 * Validates external URLs against allowed schemes and blocks loopback, private,
 * and cloud metadata endpoints to prevent SSRF.
 */
export function validateSafeExternalUrl(
  rawUrl: string,
  allowedSchemes: string[] = ["https:", "http:"],
  options?: { allowPrivateNetwork?: boolean }
): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: "URL cannot be empty." };
  }
  if (trimmed.startsWith("-")) {
    return { ok: false, error: "Invalid URL format." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Please provide a valid URL." };
  }

  if (!allowedSchemes.includes(parsed.protocol)) {
    return {
      ok: false,
      error: `URL scheme must be one of: ${allowedSchemes.join(", ")}.`,
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!options?.allowPrivateNetwork && PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) {
    return {
      ok: false,
      error: "URL cannot point to loopback, private, or link-local metadata addresses.",
    };
  }

  // Always block cloud metadata endpoint even when private LAN cameras are allowed
  if (host === "169.254.169.254" || host === "metadata.google.internal") {
    return { ok: false, error: "URL cannot point to cloud metadata endpoints." };
  }

  return { ok: true, url: parsed };
}

/**
 * Parses HH:MM (24-hour) to minutes since midnight.
 */
export function parseTimeToMinutes(timeStr: string | null | undefined): number | null {
  if (!timeStr || typeof timeStr !== "string") return null;
  const match = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

/**
 * Computes net working hours supporting overnight shifts.
 */
export function computeWorkingHours(
  firstIn?: string | null,
  lastOut?: string | null,
  breakMinutes = 60
): string {
  const inMin = parseTimeToMinutes(firstIn);
  const outMin = parseTimeToMinutes(lastOut);
  if (inMin === null || outMin === null) return "0.00";
  let diff = outMin - inMin;
  if (diff < 0) diff += 24 * 60;
  const netMinutes = Math.max(0, diff - Math.max(0, breakMinutes));
  return (netMinutes / 60).toFixed(2);
}

export interface AttendancePolicyConfig {
  shiftStart?: string;
  shiftEnd?: string;
  graceMinutes?: number;
  earlyDepartureMinutes?: number;
  standardDailyHours?: number;
  halfDayThresholdHours?: number;
  breakMinutes?: number;
}

export interface AttendanceEvaluation {
  status: "present" | "late" | "half_day";
  workingHours: string;
  overtimeHours: number;
  isLate: boolean;
  isEarlyDeparture: boolean;
  isMissingPunch: boolean;
}

/**
 * Evaluates an attendance punch pair against shift/policy rules.
 */
export function evaluateAttendanceRule(
  firstIn: string | null | undefined,
  lastOut: string | null | undefined,
  policy: AttendancePolicyConfig = {}
): AttendanceEvaluation {
  const shiftStartMin = parseTimeToMinutes(policy.shiftStart ?? "09:00") ?? 9 * 60;
  const shiftEndMin = parseTimeToMinutes(policy.shiftEnd ?? "18:00") ?? 18 * 60;
  const graceMinutes = policy.graceMinutes ?? 15;
  const earlyDepMinutes = policy.earlyDepartureMinutes ?? 15;
  const standardDailyHours = policy.standardDailyHours ?? 8;
  const halfDayThresholdHours = policy.halfDayThresholdHours ?? 4.5;
  const breakMinutes = policy.breakMinutes ?? 60;

  const inMin = parseTimeToMinutes(firstIn);
  const outMin = parseTimeToMinutes(lastOut);

  const isLate = inMin !== null && inMin > shiftStartMin + graceMinutes;
  const isMissingPunch = Boolean(firstIn && !lastOut);

  let isEarlyDeparture = false;
  if (outMin !== null && inMin !== null) {
    const isOvernight = shiftEndMin < shiftStartMin;
    if (!isOvernight) {
      isEarlyDeparture = outMin < shiftEndMin - earlyDepMinutes;
    } else {
      const normalizedOut = outMin < shiftStartMin ? outMin + 24 * 60 : outMin;
      const normalizedEnd = shiftEndMin + 24 * 60;
      isEarlyDeparture = normalizedOut < normalizedEnd - earlyDepMinutes;
    }
  }

  const workingHours = computeWorkingHours(firstIn, lastOut, breakMinutes);
  const numericHours = Number(workingHours);
  const overtimeHours =
    lastOut && numericHours > standardDailyHours
      ? Number((numericHours - standardDailyHours).toFixed(2))
      : 0;

  let status: "present" | "late" | "half_day" = "present";
  if (lastOut && numericHours > 0 && numericHours < halfDayThresholdHours) {
    status = "half_day";
  } else if (isLate) {
    status = "late";
  }

  return {
    status,
    workingHours,
    overtimeHours,
    isLate,
    isEarlyDeparture,
    isMissingPunch,
  };
}

/**
 * Counts inclusive calendar days between two YYYY-MM-DD dates.
 */
export function countLeaveDays(
  startDate: string,
  endDate: string,
  isHalfDay: boolean
): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return 0;
  }
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return 0;
  }
  if (isHalfDay) {
    return startDate === endDate ? 0.5 : 0;
  }
  const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, diffDays);
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/**
 * Counts leave days excluding weekly offs and tenant holidays.
 */
export function countBusinessLeaveDays(params: {
  startDate: string;
  endDate: string;
  isHalfDay: boolean;
  weeklyOffs?: string[];
  holidayDates?: string[];
}): number {
  const { startDate, endDate, isHalfDay } = params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return 0;
  }
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return 0;
  }
  if (isHalfDay) {
    return startDate === endDate ? 0.5 : 0;
  }

  const offSet = new Set((params.weeklyOffs ?? ["Sat", "Sun"]).map((d) => d.slice(0, 3)));
  const holidaySet = new Set(params.holidayDates ?? []);

  let count = 0;
  const cursor = new Date(start.getTime());
  while (cursor <= end) {
    const iso = cursor.toISOString().slice(0, 10);
    const dayName = DAY_NAMES[cursor.getUTCDay()];
    if (!offSet.has(dayName) && !holidaySet.has(iso)) {
      count += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return count;
}

export function computeAvailableLeaveBalance(balance: {
  allocated: number | string;
  carriedForward: number | string;
  used: number | string;
  pending: number | string;
}): number {
  const raw =
    Number(balance.allocated) +
    Number(balance.carriedForward) -
    Number(balance.used) -
    Number(balance.pending);
  return Number(Math.max(0, raw).toFixed(1));
}

export function computeProRataAccrual(
  annualAllocation: number,
  monthsWorkedInYear: number
): number {
  const clampedMonths = Math.max(0, Math.min(12, monthsWorkedInYear));
  return Number(((annualAllocation / 12) * clampedMonths).toFixed(1));
}

export function applyCarryForwardCap(
  remainingDays: number,
  carryForwardLimit: number
): number {
  return Number(Math.max(0, Math.min(remainingDays, Math.max(0, carryForwardLimit))).toFixed(1));
}

export function hasLeaveOverlap(
  candidate: { startDate: string; endDate: string },
  existing: Array<{ startDate: string; endDate: string; status: string }>
): boolean {
  return existing.some(
    (item) =>
      (item.status === "pending" || item.status === "approved") &&
      candidate.startDate <= item.endDate &&
      candidate.endDate >= item.startDate
  );
}

/**
 * Computes shift duration in minutes (supports overnight shifts).
 */
export function computeShiftDurationMinutes(
  startTime: string,
  endTime: string,
  breakMinutes = 0
): number {
  const s = parseTimeToMinutes(startTime);
  const e = parseTimeToMinutes(endTime);
  if (s === null || e === null) return 0;
  let total = e - s;
  if (total <= 0) total += 24 * 60;
  return Math.max(0, total - Math.max(0, breakMinutes));
}

/**
 * Computes rest gap (in hours) between end of one shift and start of the next day's shift.
 */
export function computeRestGapHours(
  previousShift: { startTime: string; endTime: string },
  nextShift: { startTime: string }
): number {
  const prevStart = parseTimeToMinutes(previousShift.startTime);
  const prevEnd = parseTimeToMinutes(previousShift.endTime);
  const nextStart = parseTimeToMinutes(nextShift.startTime);
  if (prevStart === null || prevEnd === null || nextStart === null) return 24;

  // Previous shift ends on day 0 (or day 1 if overnight)
  const endOffsetMinutes = prevEnd <= prevStart ? prevEnd + 24 * 60 : prevEnd;
  const nextStartMinutes = 24 * 60 + nextStart;
  return Number(((nextStartMinutes - endOffsetMinutes) / 60).toFixed(2));
}

export interface ShiftConflictWarning {
  employeeId: number;
  date: string;
  previousDate: string;
  restGapHours: number;
  reason: string;
}

/**
 * Detects rest-gap violations (< minRestHours) across consecutive roster dates.
 */
export function detectShiftConflicts(params: {
  assignments: Array<{ employeeId: number; rosterDate: string; shiftId: number }>;
  shiftsById: Map<number, { startTime: string; endTime: string; name?: string }>;
  minRestHours?: number;
}): ShiftConflictWarning[] {
  const minRestHours = params.minRestHours ?? 11;
  const byEmp = new Map<number, Array<{ rosterDate: string; shiftId: number }>>();
  for (const a of params.assignments) {
    const list = byEmp.get(a.employeeId) ?? [];
    list.push({ rosterDate: a.rosterDate, shiftId: a.shiftId });
    byEmp.set(a.employeeId, list);
  }

  const warnings: ShiftConflictWarning[] = [];
  for (const [employeeId, list] of byEmp.entries()) {
    list.sort((a, b) => a.rosterDate.localeCompare(b.rosterDate));
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1];
      const curr = list[i];
      const prevDate = new Date(`${prev.rosterDate}T00:00:00Z`).getTime();
      const currDate = new Date(`${curr.rosterDate}T00:00:00Z`).getTime();
      const diffDays = Math.round((currDate - prevDate) / 86_400_000);
      if (diffDays !== 1) continue;

      const prevShift = params.shiftsById.get(prev.shiftId);
      const currShift = params.shiftsById.get(curr.shiftId);
      if (!prevShift || !currShift) continue;

      const gap = computeRestGapHours(prevShift, currShift);
      if (gap < minRestHours) {
        warnings.push({
          employeeId,
          date: curr.rosterDate,
          previousDate: prev.rosterDate,
          restGapHours: gap,
          reason: `Only ${gap}h rest gap between ${prev.rosterDate} (${prevShift.endTime}) and ${curr.rosterDate} (${currShift.startTime}). Minimum recommended is ${minRestHours}h.`,
        });
      }
    }
  }
  return warnings;
}

/**
 * Centralized access check for employee-owned or manager-scoped records.
 */
export function canAccessEmployeeRecord(params: {
  scope: "platform" | "tenant_admin" | "tenant_hr" | "manager_mss" | "employee_ess";
  actorTenantId: number;
  actorEmployeeId: number | null;
  targetTenantId: number;
  targetEmployeeId: number;
  targetReportingManagerId: number | null;
}): boolean {
  if (params.scope !== "platform" && params.actorTenantId !== params.targetTenantId) {
    return false;
  }
  if (
    params.scope === "platform" ||
    params.scope === "tenant_admin" ||
    params.scope === "tenant_hr"
  ) {
    return true;
  }
  if (params.actorEmployeeId && params.actorEmployeeId === params.targetEmployeeId) {
    return true;
  }
  if (
    params.scope === "manager_mss" &&
    params.actorEmployeeId &&
    params.targetReportingManagerId === params.actorEmployeeId
  ) {
    return true;
  }
  return false;
}

/**
 * Generic retry helper with exponential backoff and jitter for external calls.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number; shouldRetry?: (err: unknown) => boolean } = {}
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const baseDelayMs = Math.max(1, options.baseDelayMs ?? 150);
  const shouldRetry = options.shouldRetry ?? (() => true);

  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxAttempts || !shouldRetry(err)) {
        throw err;
      }
      const delay = baseDelayMs * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastErr;
}
