import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_ROLE_DEFINITIONS,
  hasModulePermission,
} from "../../src/server/permissions.ts";
import {
  applyCarryForwardCap,
  canAccessEmployeeRecord,
  computeAvailableLeaveBalance,
  computeProRataAccrual,
  computeRestGapHours,
  computeShiftDurationMinutes,
  computeWorkingHours,
  countBusinessLeaveDays,
  countLeaveDays,
  csvCell,
  detectShiftConflicts,
  evaluateAttendanceRule,
  hasLeaveOverlap,
  parsePositiveInt,
  parseTimeToMinutes,
  validatePasswordStrength,
  validateSafeExternalUrl,
  withRetry,
} from "../../src/server/services/domainLogic.ts";

describe("permissions helpers", () => {
  it("grants org_admin full access and denies employee admin modules", () => {
    const orgAdmin = DEFAULT_ROLE_DEFINITIONS.find((r) => r.slug === "org_admin");
    const employee = DEFAULT_ROLE_DEFINITIONS.find((r) => r.slug === "employee");
    assert.ok(orgAdmin);
    assert.ok(employee);
    assert.equal(hasModulePermission(orgAdmin.permissions, "roles", "delete"), true);
    assert.equal(hasModulePermission(orgAdmin.permissions, "employees", "export"), true);
    assert.equal(hasModulePermission(employee.permissions, "ess", "read"), true);
    assert.equal(hasModulePermission(employee.permissions, "employees", "read"), false);
    assert.equal(hasModulePermission(employee.permissions, "roles", "create"), false);
    assert.equal(hasModulePermission(undefined, "employees", "read"), false);
    assert.equal(hasModulePermission(orgAdmin.permissions, "nonexistent", "read"), false);
  });
});

describe("input, CSV, password & URL helpers", () => {
  it("parsePositiveInt accepts positive integers only", () => {
    assert.equal(parsePositiveInt("12"), 12);
    assert.equal(parsePositiveInt(7), 7);
    assert.equal(parsePositiveInt(0), null);
    assert.equal(parsePositiveInt(-3), null);
    assert.equal(parsePositiveInt("1.5"), null);
    assert.equal(parsePositiveInt("abc"), null);
    assert.equal(parsePositiveInt(""), null);
  });

  it("csvCell escapes quotes and neutralizes spreadsheet formula prefixes", () => {
    assert.equal(csvCell("Alice"), '"Alice"');
    assert.equal(csvCell('A "quoted" value'), '"A ""quoted"" value"');
    assert.equal(csvCell("=CMD|' /C calc'!A0"), '"\'=CMD|\' /C calc\'!A0"');
    assert.equal(csvCell("+1+1"), '"\'+1+1"');
    assert.equal(csvCell("-2+3"), '"\'-2+3"');
    assert.equal(csvCell("@SUM(A1)"), '"\'@SUM(A1)"');
    assert.equal(csvCell(null), '""');
  });

  it("validatePasswordStrength enforces complexity rules", () => {
    assert.equal(validatePasswordStrength("Str0ng!Pass").ok, true);
    assert.equal(validatePasswordStrength("short1!A").ok, true);
    assert.equal(validatePasswordStrength("Ab1!").ok, false);
    assert.equal(validatePasswordStrength("alllowercase1!").ok, false);
    assert.equal(validatePasswordStrength("ALLUPPERCASE1!").ok, false);
    assert.equal(validatePasswordStrength("NoNumbers!Aa").ok, false);
    assert.equal(validatePasswordStrength("NoSpecial123Aa").ok, false);
  });

  it("validateSafeExternalUrl blocks bad schemes, loopback, private IPs, and cloud metadata", () => {
    assert.equal(validateSafeExternalUrl("https://api.vendor.example/sync").ok, true);
    assert.equal(validateSafeExternalUrl("http://127.0.0.1/admin").ok, false);
    assert.equal(validateSafeExternalUrl("http://localhost:8080/hook").ok, false);
    assert.equal(validateSafeExternalUrl("http://169.254.169.254/latest/meta-data").ok, false);
    assert.equal(validateSafeExternalUrl("http://192.168.1.50/device").ok, false);
    assert.equal(validateSafeExternalUrl("file:///etc/passwd").ok, false);
    assert.equal(validateSafeExternalUrl("-flag").ok, false);
    assert.equal(
      validateSafeExternalUrl("rtsp://192.168.1.100:554/stream", ["rtsp:", "rtsps:"], {
        allowPrivateNetwork: true,
      }).ok,
      true
    );
    assert.equal(
      validateSafeExternalUrl("rtsp://169.254.169.254/stream", ["rtsp:", "rtsps:"], {
        allowPrivateNetwork: true,
      }).ok,
      false
    );
  });
});

describe("attendance & time rules", () => {
  it("parseTimeToMinutes validates 24h HH:MM format", () => {
    assert.equal(parseTimeToMinutes("00:00"), 0);
    assert.equal(parseTimeToMinutes("09:30"), 570);
    assert.equal(parseTimeToMinutes("23:59"), 1439);
    assert.equal(parseTimeToMinutes("24:00"), null);
    assert.equal(parseTimeToMinutes("9:30"), null);
    assert.equal(parseTimeToMinutes(null), null);
  });

  it("computeWorkingHours handles standard and overnight shifts", () => {
    assert.equal(computeWorkingHours("09:00", "18:00", 60), "8.00");
    assert.equal(computeWorkingHours("22:00", "06:00", 30), "7.50");
    assert.equal(computeWorkingHours("09:00", null, 60), "0.00");
  });

  it("evaluateAttendanceRule detects late, early departure, half_day, overtime, and missing punch", () => {
    const onTime = evaluateAttendanceRule("09:10", "18:05");
    assert.equal(onTime.status, "present");
    assert.equal(onTime.isLate, false);
    assert.equal(onTime.isEarlyDeparture, false);
    assert.equal(onTime.overtimeHours, 0);

    const lateWithOt = evaluateAttendanceRule("09:25", "20:25");
    assert.equal(lateWithOt.status, "late");
    assert.equal(lateWithOt.isLate, true);
    assert.equal(lateWithOt.overtimeHours, 2);

    const halfDay = evaluateAttendanceRule("09:00", "13:00");
    assert.equal(halfDay.status, "half_day");
    assert.equal(halfDay.isEarlyDeparture, true);

    const missingOut = evaluateAttendanceRule("09:00", null);
    assert.equal(missingOut.isMissingPunch, true);
  });
});

describe("leave calculations", () => {
  it("countLeaveDays handles inclusive ranges, half-days, and invalid inputs", () => {
    assert.equal(countLeaveDays("2026-05-01", "2026-05-03", false), 3);
    assert.equal(countLeaveDays("2026-05-01", "2026-05-01", true), 0.5);
    assert.equal(countLeaveDays("2026-05-01", "2026-05-02", true), 0);
    assert.equal(countLeaveDays("2026-05-05", "2026-05-01", false), 0);
  });

  it("countBusinessLeaveDays excludes weekends and holidays", () => {
    // 2026-05-01 is Friday, May 2 Sat, May 3 Sun, May 4 Mon, May 5 Tue
    const days = countBusinessLeaveDays({
      startDate: "2026-05-01",
      endDate: "2026-05-05",
      isHalfDay: false,
      weeklyOffs: ["Sat", "Sun"],
      holidayDates: ["2026-05-04"],
    });
    assert.equal(days, 2);
  });

  it("calculates available balance, pro-rata accrual, carry-forward cap, and overlaps", () => {
    assert.equal(
      computeAvailableLeaveBalance({
        allocated: 12,
        carriedForward: 3,
        used: 4,
        pending: 1.5,
      }),
      9.5
    );
    assert.equal(computeAvailableLeaveBalance({ allocated: 2, carriedForward: 0, used: 5, pending: 0 }), 0);
    assert.equal(computeProRataAccrual(12, 6), 6);
    assert.equal(computeProRataAccrual(18, 15), 18);
    assert.equal(applyCarryForwardCap(10, 5), 5);
    assert.equal(applyCarryForwardCap(-2, 5), 0);

    const existing = [
      { startDate: "2026-06-10", endDate: "2026-06-12", status: "approved" },
      { startDate: "2026-06-20", endDate: "2026-06-22", status: "rejected" },
    ];
    assert.equal(hasLeaveOverlap({ startDate: "2026-06-11", endDate: "2026-06-15" }, existing), true);
    assert.equal(hasLeaveOverlap({ startDate: "2026-06-13", endDate: "2026-06-14" }, existing), false);
    assert.equal(hasLeaveOverlap({ startDate: "2026-06-21", endDate: "2026-06-21" }, existing), false);
  });
});

describe("shift & roster helpers", () => {
  it("computes shift duration and overnight rest gaps", () => {
    assert.equal(computeShiftDurationMinutes("09:00", "17:30", 30), 480);
    assert.equal(computeShiftDurationMinutes("22:00", "06:00", 30), 450);
    assert.equal(computeRestGapHours({ startTime: "14:00", endTime: "23:00" }, { startTime: "07:00" }), 8);
    assert.equal(computeRestGapHours({ startTime: "09:00", endTime: "17:00" }, { startTime: "09:00" }), 16);
  });

  it("detectShiftConflicts flags consecutive shifts under minimum rest hours", () => {
    const shiftsById = new Map([
      [1, { startTime: "14:00", endTime: "23:00", name: "Late" }],
      [2, { startTime: "07:00", endTime: "15:00", name: "Early" }],
    ]);
    const warnings = detectShiftConflicts({
      assignments: [
        { employeeId: 10, rosterDate: "2026-05-01", shiftId: 1 },
        { employeeId: 10, rosterDate: "2026-05-02", shiftId: 2 },
        { employeeId: 10, rosterDate: "2026-05-04", shiftId: 2 },
      ],
      shiftsById,
      minRestHours: 11,
    });
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0]?.restGapHours, 8);
    assert.equal(warnings[0]?.date, "2026-05-02");
  });
});

describe("tenant access scope & retry helpers", () => {
  it("canAccessEmployeeRecord enforces tenant boundary and ESS/MSS scoping", () => {
    assert.equal(
      canAccessEmployeeRecord({
        scope: "tenant_admin",
        actorTenantId: 1,
        actorEmployeeId: 10,
        targetTenantId: 2,
        targetEmployeeId: 20,
        targetReportingManagerId: null,
      }),
      false
    );
    assert.equal(
      canAccessEmployeeRecord({
        scope: "manager_mss",
        actorTenantId: 1,
        actorEmployeeId: 10,
        targetTenantId: 1,
        targetEmployeeId: 11,
        targetReportingManagerId: 10,
      }),
      true
    );
    assert.equal(
      canAccessEmployeeRecord({
        scope: "manager_mss",
        actorTenantId: 1,
        actorEmployeeId: 10,
        targetTenantId: 1,
        targetEmployeeId: 12,
        targetReportingManagerId: 99,
      }),
      false
    );
    assert.equal(
      canAccessEmployeeRecord({
        scope: "employee_ess",
        actorTenantId: 1,
        actorEmployeeId: 10,
        targetTenantId: 1,
        targetEmployeeId: 10,
        targetReportingManagerId: null,
      }),
      true
    );
    assert.equal(
      canAccessEmployeeRecord({
        scope: "platform",
        actorTenantId: 1,
        actorEmployeeId: null,
        targetTenantId: 2,
        targetEmployeeId: 20,
        targetReportingManagerId: null,
      }),
      true
    );
  });

  it("withRetry retries transient errors and stops on permanent ones", async () => {
    let attempts = 0;
    const result = await withRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) throw new Error("transient");
        return "ok";
      },
      { maxAttempts: 4, baseDelayMs: 5 }
    );
    assert.equal(result, "ok");
    assert.equal(attempts, 3);

    let fatalAttempts = 0;
    await assert.rejects(
      () =>
        withRetry(
          async () => {
            fatalAttempts += 1;
            throw new Error("fatal");
          },
          { maxAttempts: 3, baseDelayMs: 5, shouldRetry: () => false }
        ),
      /fatal/
    );
    assert.equal(fatalAttempts, 1);
  });
});
