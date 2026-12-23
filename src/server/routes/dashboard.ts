import { Router } from "express";
import { and, desc, eq, gte } from "drizzle-orm";
import { db } from "../../db/index.ts";
import {
  announcements,
  attendanceRecords,
  attendanceRegularizations,
  auditLogs,
  branches,
  departments,
  designations,
  employees,
  holidays,
  leaveBalances,
  leaveRequests,
  leaveTypes,
  notifications,
  rosterAssignments,
  shiftChangeRequests,
  shifts,
  tenants,
  users,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  isTenantWideScope,
  requireAuth,
  resolveAccessScope,
  resolveAllowedBranchIds,
} from "../middleware/auth.ts";
import { ensureDefaultLeaveTypes } from "./leave.ts";
import { evaluateAttendanceRule } from "../services/domainLogic.ts";

const router = Router();
router.use(requireAuth);

// Role-adapted dashboard summary
router.get("/overview", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const roleSlug = req.auth!.roleSlug;
    const today = new Date().toISOString().slice(0, 10);

    const formatPctTrend = (pct: number, positiveWhenHigher = true, label?: string) => {
      const rounded = Math.abs(pct) < 0.05 ? 0 : Number(pct.toFixed(1));
      const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "+";
      const positive = positiveWhenHigher ? rounded >= 0 : rounded <= 0;
      return {
        text: `${sign}${Math.abs(rounded).toFixed(1)}%`,
        positive,
        label,
      };
    };

    const daysAgoIso = (days: number) => {
      const d = new Date();
      d.setDate(d.getDate() - days);
      return d.toISOString().slice(0, 10);
    };

    // Platform Super Admin platform-level dashboard (only when in platform workspace)
    if (req.auth!.isPlatformAdmin && req.auth!.workspaceCode === "ORANGE_VIRTUAL") {
      const [allTenants, allUsers, allEmps, recentLogs] = await Promise.all([
        db.select().from(tenants),
        db.select().from(users),
        db.select().from(employees),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(12),
      ]);

      const thirtyDaysAgoDate = new Date(Date.now() - 30 * 86400000);
      const ninetyDaysAgoStr = daysAgoIso(90);

      const prevTenants = allTenants.filter((t) => new Date(t.createdAt) <= thirtyDaysAgoDate).length;
      const orgGrowthPct =
        prevTenants > 0 ? ((allTenants.length - prevTenants) / prevTenants) * 100 : allTenants.length > 0 ? 100 : 0;

      const activeTenants = allTenants.filter((t) => t.status === "active").length;
      const activeRate = allTenants.length > 0 ? (activeTenants / allTenants.length) * 100 : 100;

      const prevUsers = allUsers.filter((u) => new Date(u.createdAt) <= thirtyDaysAgoDate).length;
      const userGrowthPct =
        prevUsers > 0 ? ((allUsers.length - prevUsers) / prevUsers) * 100 : allUsers.length > 0 ? 100 : 0;

      const prevPlatformEmps = allEmps.filter((e) => e.dateOfJoining <= ninetyDaysAgoStr).length;
      const empGrowthPct =
        prevPlatformEmps > 0 ? ((allEmps.length - prevPlatformEmps) / prevPlatformEmps) * 100 : 0;

      return res.json({
        dashboardType: "super_admin",
        kpis: {
          totalOrganizations: allTenants.length,
          activeOrganizations: activeTenants,
          totalRegisteredUsers: allUsers.length,
          totalPlatformEmployees: allEmps.length,
        },
        trends: {
          totalOrganizations: formatPctTrend(orgGrowthPct, true, "vs 30d"),
          activeOrganizations: formatPctTrend(activeRate - 100, true, `${activeRate.toFixed(0)}% active`),
          totalRegisteredUsers: formatPctTrend(userGrowthPct, true, "vs 30d"),
          totalPlatformEmployees: formatPctTrend(empGrowthPct, true, "vs 90d"),
        },
        organizations: allTenants.map((t) => ({
          ...t,
          userCount: allUsers.filter((u) => u.tenantId === t.id).length,
          employeeCount: allEmps.filter((e) => e.tenantId === t.id).length,
        })),
        recentActivity: recentLogs,
      });
    }

    const [
      rawEmpList,
      rawDeptList,
      rawTodayAttendance,
      rawAllAttendance,
      rawLeaveReqs,
      rawRegReqs,
      rawShiftReqs,
      rawHolidayList,
      announcementList,
      leaveTypeList,
    ] = await Promise.all([
      db.select().from(employees).where(eq(employees.tenantId, tid)),
      db.select().from(departments).where(eq(departments.tenantId, tid)),
      db
        .select()
        .from(attendanceRecords)
        .where(and(eq(attendanceRecords.tenantId, tid), eq(attendanceRecords.attendanceDate, today))),
      db
        .select()
        .from(attendanceRecords)
        .where(and(eq(attendanceRecords.tenantId, tid), gte(attendanceRecords.attendanceDate, daysAgoIso(41))))
        .orderBy(desc(attendanceRecords.attendanceDate)),
      db.select().from(leaveRequests).where(eq(leaveRequests.tenantId, tid)).orderBy(desc(leaveRequests.createdAt)),
      db
        .select()
        .from(attendanceRegularizations)
        .where(eq(attendanceRegularizations.tenantId, tid))
        .orderBy(desc(attendanceRegularizations.createdAt)),
      db
        .select()
        .from(shiftChangeRequests)
        .where(eq(shiftChangeRequests.tenantId, tid))
        .orderBy(desc(shiftChangeRequests.createdAt)),
      db
        .select()
        .from(holidays)
        .where(and(eq(holidays.tenantId, tid), gte(holidays.holidayDate, today)))
        .orderBy(holidays.holidayDate)
        .limit(4),
      db
        .select()
        .from(announcements)
        .where(eq(announcements.tenantId, tid))
        .orderBy(desc(announcements.createdAt))
        .limit(4),
      db.select().from(leaveTypes).where(eq(leaveTypes.tenantId, tid)),
    ]);

    const allowedBranchIds = resolveAllowedBranchIds(req.auth!);
    const empList =
      allowedBranchIds === null
        ? rawEmpList
        : rawEmpList.filter((e) => e.branchId !== null && allowedBranchIds.includes(e.branchId));
    const allowedEmpIds = allowedBranchIds === null ? null : new Set(empList.map((e) => e.id));
    const deptList =
      allowedBranchIds === null
        ? rawDeptList
        : rawDeptList.filter(
            (d) =>
              d.branchId === null ||
              allowedBranchIds.includes(d.branchId) ||
              empList.some((e) => e.departmentId === d.id)
          );
    const todayAttendance = allowedEmpIds
      ? rawTodayAttendance.filter((a) => allowedEmpIds.has(a.employeeId))
      : rawTodayAttendance;
    const allAttendance = allowedEmpIds
      ? rawAllAttendance.filter((a) => allowedEmpIds.has(a.employeeId))
      : rawAllAttendance;
    const leaveReqs = allowedEmpIds
      ? rawLeaveReqs.filter((l) => allowedEmpIds.has(l.employeeId))
      : rawLeaveReqs;
    const regReqs = allowedEmpIds
      ? rawRegReqs.filter((r) => allowedEmpIds.has(r.employeeId))
      : rawRegReqs;
    const shiftReqs = allowedEmpIds
      ? rawShiftReqs.filter((s) => allowedEmpIds.has(s.employeeId))
      : rawShiftReqs;
    const holidayList =
      allowedBranchIds === null
        ? rawHolidayList
        : rawHolidayList.filter((h) => h.branchId === null || allowedBranchIds.includes(h.branchId));

    const empMap = Object.fromEntries(empList.map((e) => [e.id, e]));
    const ltMap = Object.fromEntries(leaveTypeList.map((l) => [l.id, l.name]));

    const formatShortDate = (iso: string) =>
      new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });

    const formatFullDate = (iso: string) =>
      new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });

    const getWeekMondayIso = (iso: string) => {
      const d = new Date(`${iso}T12:00:00Z`);
      const day = d.getUTCDay();
      const diffToMonday = (day + 6) % 7;
      d.setUTCDate(d.getUTCDate() - diffToMonday);
      return d.toISOString().slice(0, 10);
    };

    const addDaysIso = (iso: string, delta: number) => {
      const d = new Date(`${iso}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + delta);
      return d.toISOString().slice(0, 10);
    };

    const buildHeadcountTrends = (records: typeof allAttendance, headcount: number) => {
      // 14-day daily buckets
      const dailyMap = new Map<
        string,
        {
          iso: string;
          date: string;
          fullDate: string;
          present: number;
          late: number;
          leave: number;
          absent: number;
          presenceRate: number;
        }
      >();
      for (let i = 13; i >= 0; i--) {
        const iso = daysAgoIso(i);
        dailyMap.set(iso, {
          iso,
          date: formatShortDate(iso),
          fullDate: formatFullDate(iso),
          present: 0,
          late: 0,
          leave: 0,
          absent: 0,
          presenceRate: 0,
        });
      }
      for (const rec of records) {
        const bucket = dailyMap.get(rec.attendanceDate);
        if (!bucket) continue;
        if (rec.status === "present" || rec.status === "half_day") bucket.present += 1;
        else if (rec.status === "late") bucket.late += 1;
        else if (rec.status === "on_leave") bucket.leave += 1;
        else if (rec.status === "absent") bucket.absent += 1;
      }
      const attendanceTrendDaily = Array.from(dailyMap.values()).map((b) => {
        const tracked = b.present + b.late + b.leave + b.absent;
        const denom = Math.max(headcount, tracked);
        return {
          ...b,
          presenceRate: tracked > 0 && denom > 0 ? Math.round(((b.present + b.late) / denom) * 100) : 0,
        };
      });

      // Multi-week weekly buckets (4 to 6 weeks covering available data)
      const currentMonday = getWeekMondayIso(today);
      const earliestRecDate = records.reduce(
        (min, r) => (r.attendanceDate < min ? r.attendanceDate : min),
        today
      );
      const earliestMonday = getWeekMondayIso(earliestRecDate);
      const weekMondays: string[] = [];
      for (let w = 5; w >= 0; w--) {
        const mon = addDaysIso(currentMonday, -w * 7);
        if (mon >= earliestMonday || w <= 3) {
          weekMondays.push(mon);
        }
      }

      const weeklyMap = new Map<
        string,
        {
          iso: string;
          date: string;
          fullDate: string;
          present: number;
          late: number;
          leave: number;
          absent: number;
          trackedDaysSet: Set<string>;
        }
      >();
      for (const mon of weekMondays) {
        const sun = addDaysIso(mon, 6);
        weeklyMap.set(mon, {
          iso: mon,
          date: `Wk ${formatShortDate(mon)}`,
          fullDate: `${formatShortDate(mon)} – ${formatShortDate(sun)}`,
          present: 0,
          late: 0,
          leave: 0,
          absent: 0,
          trackedDaysSet: new Set<string>(),
        });
      }

      for (const rec of records) {
        const mon = getWeekMondayIso(rec.attendanceDate);
        const wb = weeklyMap.get(mon);
        if (!wb) continue;
        wb.trackedDaysSet.add(rec.attendanceDate);
        if (rec.status === "present" || rec.status === "half_day") wb.present += 1;
        else if (rec.status === "late") wb.late += 1;
        else if (rec.status === "on_leave") wb.leave += 1;
        else if (rec.status === "absent") wb.absent += 1;
      }

      const attendanceTrendWeekly = Array.from(weeklyMap.values()).map((wb) => {
        const totalEvents = wb.present + wb.late + wb.leave + wb.absent;
        const daysTracked = wb.trackedDaysSet.size;
        return {
          iso: wb.iso,
          date: wb.date,
          fullDate: wb.fullDate,
          present: wb.present,
          late: wb.late,
          leave: wb.leave,
          absent: wb.absent,
          daysTracked,
          avgDailyPresent: daysTracked > 0 ? Number(((wb.present + wb.late) / daysTracked).toFixed(1)) : 0,
          presenceRate: totalEvents > 0 ? Math.round(((wb.present + wb.late) / totalEvents) * 100) : 0,
        };
      });

      return { attendanceTrendDaily, attendanceTrendWeekly };
    };

    // Employee Self-Service Dashboard
    if (roleSlug === "employee") {
      const myEmpId = req.auth!.employeeId;
      const [myToday] = todayAttendance.filter((a) => a.employeeId === myEmpId);
      const myBalances = myEmpId
        ? await db
            .select()
            .from(leaveBalances)
            .where(and(eq(leaveBalances.tenantId, tid), eq(leaveBalances.employeeId, myEmpId)))
        : [];
      const myRoster = myEmpId
        ? await db
            .select()
            .from(rosterAssignments)
            .where(
              and(
                eq(rosterAssignments.tenantId, tid),
                eq(rosterAssignments.employeeId, myEmpId),
                eq(rosterAssignments.rosterDate, today)
              )
            )
            .limit(1)
        : [];
      const allShifts = await db.select().from(shifts).where(eq(shifts.tenantId, tid));
      const shiftMap = Object.fromEntries(allShifts.map((s) => [s.id, s]));
      const myNotifs = await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.tenantId, tid), eq(notifications.userId, req.auth!.userId)))
        .orderBy(desc(notifications.createdAt))
        .limit(5);

      const myPendingLeaves = leaveReqs.filter((l) => l.employeeId === myEmpId && l.status === "pending");
      const myPendingRegs = regReqs.filter((r) => r.employeeId === myEmpId && r.status === "pending");
      const myResolvedLeaves = leaveReqs.filter((l) => l.employeeId === myEmpId && l.status !== "pending");
      const myResolvedRegs = regReqs.filter((r) => r.employeeId === myEmpId && r.status !== "pending");

      const myPastAtt = allAttendance.filter((a) => a.employeeId === myEmpId && a.attendanceDate < today).slice(0, 7);
      const avgPriorHours =
        myPastAtt.length > 0
          ? myPastAtt.reduce((sum, a) => sum + Number(a.workingHours || 0), 0) / myPastAtt.length
          : 0;
      const todayHours = Number(myToday?.workingHours || 0);
      const hoursDeltaPct =
        avgPriorHours > 0 && myToday?.firstIn
          ? ((todayHours - avgPriorHours) / avgPriorHours) * 100
          : myToday?.firstIn
          ? 0
          : -100;

      const onTimePast = myPastAtt.filter((a) => a.status === "present").length;
      const onTimeRate = myPastAtt.length > 0 ? (onTimePast / myPastAtt.length) * 100 : 100;
      const adherenceDelta = onTimeRate - 85;

      const myPendingTotal = myPendingLeaves.length + myPendingRegs.length;
      const myResolvedTotal = myResolvedLeaves.length + myResolvedRegs.length;
      const myQueueTotal = Math.max(myPendingTotal + myResolvedTotal, 1);
      const myQueueDeltaPct = ((myPendingTotal - myResolvedTotal) / myQueueTotal) * 100;

      const myAttendanceAll = allAttendance.filter((a) => a.employeeId === myEmpId);
      const myDailyMap = new Map<
        string,
        {
          iso: string;
          date: string;
          fullDate: string;
          hours: number;
          present: number;
          late: number;
          leave: number;
          status: string;
        }
      >();
      for (let i = 13; i >= 0; i--) {
        const iso = daysAgoIso(i);
        myDailyMap.set(iso, {
          iso,
          date: formatShortDate(iso),
          fullDate: formatFullDate(iso),
          hours: 0,
          present: 0,
          late: 0,
          leave: 0,
          status: "no_record",
        });
      }
      for (const rec of myAttendanceAll) {
        const b = myDailyMap.get(rec.attendanceDate);
        if (!b) continue;
        b.hours = Number(Number(rec.workingHours || 0).toFixed(2));
        b.status = rec.status;
        if (rec.status === "present" || rec.status === "half_day") b.present = 1;
        else if (rec.status === "late") b.late = 1;
        else if (rec.status === "on_leave") b.leave = 1;
      }
      const myTrendDaily = Array.from(myDailyMap.values());

      const myCurMonday = getWeekMondayIso(today);
      const myEarliest = myAttendanceAll.reduce(
        (min, r) => (r.attendanceDate < min ? r.attendanceDate : min),
        today
      );
      const myEarliestMon = getWeekMondayIso(myEarliest);
      const myWeeklyMap = new Map<
        string,
        {
          iso: string;
          date: string;
          fullDate: string;
          hours: number;
          present: number;
          late: number;
          leave: number;
          daysTracked: number;
        }
      >();
      for (let w = 5; w >= 0; w--) {
        const mon = addDaysIso(myCurMonday, -w * 7);
        if (mon >= myEarliestMon || w <= 3) {
          const sun = addDaysIso(mon, 6);
          myWeeklyMap.set(mon, {
            iso: mon,
            date: `Wk ${formatShortDate(mon)}`,
            fullDate: `${formatShortDate(mon)} – ${formatShortDate(sun)}`,
            hours: 0,
            present: 0,
            late: 0,
            leave: 0,
            daysTracked: 0,
          });
        }
      }
      for (const rec of myAttendanceAll) {
        const mon = getWeekMondayIso(rec.attendanceDate);
        const wb = myWeeklyMap.get(mon);
        if (!wb) continue;
        wb.daysTracked += 1;
        wb.hours = Number((wb.hours + Number(rec.workingHours || 0)).toFixed(2));
        if (rec.status === "present" || rec.status === "half_day") wb.present += 1;
        else if (rec.status === "late") wb.late += 1;
        else if (rec.status === "on_leave") wb.leave += 1;
      }
      const myTrendWeekly = Array.from(myWeeklyMap.values());

      return res.json({
        dashboardType: "employee",
        todayAttendance: myToday || null,
        assignedShift: myRoster[0] ? shiftMap[myRoster[0].shiftId] || allShifts[0] || null : allShifts[0] || null,
        attendanceTrendDaily: myTrendDaily,
        attendanceTrendWeekly: myTrendWeekly,
        trends: {
          todayAttendance: myToday?.firstIn
            ? formatPctTrend(hoursDeltaPct, true, "vs 7d hrs")
            : { text: `${onTimeRate.toFixed(0)}%`, positive: onTimeRate >= 80, label: "7d punctuality" },
          assignedShift: formatPctTrend(adherenceDelta, true, "on-time idx"),
          pendingRequests: formatPctTrend(myQueueDeltaPct, false, "queue net"),
        },
        leaveBalances: myBalances.map((b) => ({
          ...b,
          leaveTypeName: ltMap[b.leaveTypeId] || "Leave",
          available: Math.max(
            0,
            Number(b.allocated) + Number(b.carriedForward) - Number(b.used) - Number(b.pending)
          ).toFixed(1),
        })),
        pendingRequests: [
          ...myPendingLeaves.map((l) => ({
            id: l.id,
            type: "Leave",
            title: `${ltMap[l.leaveTypeId] || "Leave"} · ${l.startDate}`,
            status: l.status,
          })),
          ...myPendingRegs.map((r) => ({
            id: r.id,
            type: "Attendance Correction",
            title: `${r.attendanceDate} (${r.requestedIn} - ${r.requestedOut})`,
            status: r.status,
          })),
        ],
        upcomingHolidays: holidayList,
        announcements: announcementList,
        notifications: myNotifs,
      });
    }

    // Manager Dashboard (scoped to reporting hierarchy!)
    if (roleSlug === "department_manager" || roleSlug === "reporting_manager") {
      const myEmpId = req.auth!.employeeId;
      const teamMembers = empList.filter((e) => e.reportingManagerId === myEmpId);
      const teamIds = new Set(teamMembers.map((t) => t.id));
      const teamToday = todayAttendance.filter((a) => teamIds.has(a.employeeId));
      const teamLeaveReqs = leaveReqs.filter((l) => teamIds.has(l.employeeId) && l.status === "pending");
      const teamRegReqs = regReqs.filter((r) => teamIds.has(r.employeeId) && r.status === "pending");
      const teamShiftReqs = shiftReqs.filter((s) => teamIds.has(s.employeeId) && s.status === "pending");
      const teamRoster = await db
        .select()
        .from(rosterAssignments)
        .where(and(eq(rosterAssignments.tenantId, tid), eq(rosterAssignments.rosterDate, today)));
      const allShifts = await db.select().from(shifts).where(eq(shifts.tenantId, tid));
      const shiftMap = Object.fromEntries(allShifts.map((s) => [s.id, s]));

      const ninetyDaysAgoStr = daysAgoIso(90);
      const prevTeamCount = teamMembers.filter((m) => m.dateOfJoining <= ninetyDaysAgoStr).length;
      const teamGrowthPct =
        prevTeamCount > 0 ? ((teamMembers.length - prevTeamCount) / prevTeamCount) * 100 : 0;

      const teamPresentToday = teamToday.filter((a) => a.status === "present" || a.status === "late").length;
      const teamOnLeaveToday = teamToday.filter((a) => a.status === "on_leave").length;

      const priorDates = Array.from(
        new Set(allAttendance.filter((a) => teamIds.has(a.employeeId) && a.attendanceDate < today).map((a) => a.attendanceDate))
      ).slice(0, 5);
      const priorTeamPresentAvg =
        priorDates.length > 0
          ? priorDates.reduce(
              (acc, dt) =>
                acc +
                allAttendance.filter(
                  (a) => teamIds.has(a.employeeId) && a.attendanceDate === dt && (a.status === "present" || a.status === "late")
                ).length,
              0
            ) / priorDates.length
          : teamPresentToday;
      const priorTeamLeaveAvg =
        priorDates.length > 0
          ? priorDates.reduce(
              (acc, dt) =>
                acc +
                allAttendance.filter((a) => teamIds.has(a.employeeId) && a.attendanceDate === dt && a.status === "on_leave").length,
              0
            ) / priorDates.length
          : teamOnLeaveToday;

      const teamPresentDelta =
        priorTeamPresentAvg > 0 ? ((teamPresentToday - priorTeamPresentAvg) / priorTeamPresentAvg) * 100 : 0;
      const teamLeaveDelta =
        teamMembers.length > 0 ? ((teamOnLeaveToday - priorTeamLeaveAvg) / teamMembers.length) * 100 : 0;

      const teamResolvedLeaves = leaveReqs.filter((l) => teamIds.has(l.employeeId) && l.status !== "pending").length;
      const teamLeaveQueueDelta =
        ((teamLeaveReqs.length - teamResolvedLeaves) / Math.max(teamLeaveReqs.length + teamResolvedLeaves, 1)) * 100;

      const teamResolvedRegs = regReqs.filter((r) => teamIds.has(r.employeeId) && r.status !== "pending").length;
      const teamRegQueueDelta =
        ((teamRegReqs.length - teamResolvedRegs) / Math.max(teamRegReqs.length + teamResolvedRegs, 1)) * 100;

      const teamAttendanceRecords = allAttendance.filter((a) => teamIds.has(a.employeeId));
      const { attendanceTrendDaily, attendanceTrendWeekly } = buildHeadcountTrends(
        teamAttendanceRecords,
        teamMembers.length
      );

      return res.json({
        dashboardType: "manager",
        kpis: {
          teamStrength: teamMembers.length,
          presentToday: teamPresentToday,
          onLeaveToday: teamOnLeaveToday,
          pendingLeaveApprovals: teamLeaveReqs.length,
          pendingRegularizations: teamRegReqs.length,
        },
        trends: {
          teamStrength: formatPctTrend(teamGrowthPct, true, "vs 90d"),
          presentToday: formatPctTrend(teamPresentDelta, true, "vs 5d avg"),
          onLeaveToday: formatPctTrend(teamLeaveDelta, false, "vs 5d avg"),
          pendingLeaveApprovals: formatPctTrend(teamLeaveQueueDelta, false, "queue net"),
          pendingRegularizations: formatPctTrend(teamRegQueueDelta, false, "queue net"),
        },
        attendanceTrendDaily,
        attendanceTrendWeekly,
        teamAttendance: teamMembers.map((m) => {
          const rec = teamToday.find((a) => a.employeeId === m.id);
          const rost = teamRoster.find((r) => r.employeeId === m.id);
          return {
            id: m.id,
            employeeCode: m.employeeCode,
            fullName: m.fullName,
            avatarUrl: m.avatarUrl,
            status: rec?.status || "absent",
            firstIn: rec?.firstIn || null,
            lastOut: rec?.lastOut || null,
            shiftName: rost ? shiftMap[rost.shiftId]?.name || "Standard" : "Core Day Shift",
          };
        }),
        pendingApprovals: [
          ...teamLeaveReqs.map((l) => ({
            id: l.id,
            kind: "leave",
            employeeName: empMap[l.employeeId]?.fullName || "Team Member",
            avatarUrl: empMap[l.employeeId]?.avatarUrl || null,
            summary: `${ltMap[l.leaveTypeId] || "Leave"} · ${l.startDate} (${l.totalDays}d)`,
            reason: l.reason,
          })),
          ...teamRegReqs.map((r) => ({
            id: r.id,
            kind: "regularization",
            employeeName: empMap[r.employeeId]?.fullName || "Team Member",
            avatarUrl: empMap[r.employeeId]?.avatarUrl || null,
            summary: `Correction ${r.attendanceDate} · ${r.requestedIn}–${r.requestedOut}`,
            reason: r.reason,
          })),
          ...teamShiftReqs.map((s) => ({
            id: s.id,
            kind: "shift",
            employeeName: empMap[s.employeeId]?.fullName || "Team Member",
            avatarUrl: empMap[s.employeeId]?.avatarUrl || null,
            summary: `Shift swap effective ${s.effectiveDate}`,
            reason: s.reason,
          })),
        ],
        upcomingHolidays: holidayList,
        announcements: announcementList,
      });
    }

    // Organization Admin / HR Dashboard
    const activeEmps = empList.filter((e) => e.employmentStatus !== "inactive");
    const presentToday = todayAttendance.filter((a) => a.status === "present" || a.status === "late").length;
    const onLeaveToday = todayAttendance.filter((a) => a.status === "on_leave").length;
    const absentToday = Math.max(0, activeEmps.length - presentToday - onLeaveToday);
    const pendingLeaves = leaveReqs.filter((l) => l.status === "pending");
    const pendingRegs = regReqs.filter((r) => r.status === "pending");

    // 14-day daily + multi-week attendance trend charts
    const { attendanceTrendDaily, attendanceTrendWeekly } = buildHeadcountTrends(
      allAttendance,
      activeEmps.length
    );
    const recentSevenDays = attendanceTrendDaily.slice(-7);

    const departmentDistribution = deptList.map((d) => ({
      name: d.name,
      count: activeEmps.filter((e) => e.departmentId === d.id).length,
    }));

    // Real period-over-period KPI trend deltas
    const ninetyDaysAgoStr = daysAgoIso(90);
    const prevHeadcount = activeEmps.filter((e) => e.dateOfJoining <= ninetyDaysAgoStr).length;
    const headcountDeltaPct =
      prevHeadcount > 0 ? ((activeEmps.length - prevHeadcount) / prevHeadcount) * 100 : 0;

    const priorBuckets = recentSevenDays
      .filter((b) => b.iso < today)
      .filter((b) => b.present + b.late + b.leave > 0);

    const avgPriorPresent =
      priorBuckets.length > 0
        ? priorBuckets.reduce((s, b) => s + b.present + b.late, 0) / priorBuckets.length
        : presentToday;
    const avgPriorLeave =
      priorBuckets.length > 0
        ? priorBuckets.reduce((s, b) => s + b.leave, 0) / priorBuckets.length
        : onLeaveToday;
    const avgPriorAbsent = Math.max(0, activeEmps.length - avgPriorPresent - avgPriorLeave);

    const presentDeltaPct = avgPriorPresent > 0 ? ((presentToday - avgPriorPresent) / avgPriorPresent) * 100 : 0;
    const workforceDenominator = Math.max(activeEmps.length, 1);
    const absentDeltaPct = ((absentToday - avgPriorAbsent) / workforceDenominator) * 100;
    const leaveDeltaPct = ((onLeaveToday - avgPriorLeave) / workforceDenominator) * 100;

    const resolvedApprovals =
      leaveReqs.filter((l) => l.status !== "pending").length +
      regReqs.filter((r) => r.status !== "pending").length;
    const pendingCount = pendingLeaves.length + pendingRegs.length;
    const approvalDeltaPct =
      ((pendingCount - resolvedApprovals) / Math.max(pendingCount + resolvedApprovals, 1)) * 100;

    res.json({
      dashboardType: "hr_admin",
      kpis: {
        totalEmployees: activeEmps.length,
        presentToday,
        absentToday,
        onLeaveToday,
        pendingApprovals: pendingCount,
      },
      trends: {
        totalEmployees: formatPctTrend(headcountDeltaPct, true, "vs 90d"),
        presentToday: formatPctTrend(presentDeltaPct, true, "vs 7d avg"),
        absentToday: formatPctTrend(absentDeltaPct, false, "vs 7d avg"),
        onLeaveToday: formatPctTrend(leaveDeltaPct, false, "vs 7d avg"),
        pendingApprovals: formatPctTrend(approvalDeltaPct, false, "queue net"),
      },
      attendanceTrend: recentSevenDays,
      attendanceTrendDaily,
      attendanceTrendWeekly,
      departmentDistribution,
      todaySummary: {
        onTime: todayAttendance.filter((a) => a.status === "present").length,
        late: todayAttendance.filter((a) => a.status === "late").length,
        missingPunch: todayAttendance.filter((a) => a.isMissingPunch).length,
        onLeave: onLeaveToday,
      },
      pendingApprovals: [
        ...pendingLeaves.slice(0, 5).map((l) => ({
          id: l.id,
          kind: "leave",
          employeeName: empMap[l.employeeId]?.fullName || "Employee",
          avatarUrl: empMap[l.employeeId]?.avatarUrl || null,
          summary: `${ltMap[l.leaveTypeId] || "Leave"} · ${l.startDate} (${l.totalDays}d)`,
          reason: l.reason,
        })),
        ...pendingRegs.slice(0, 5).map((r) => ({
          id: r.id,
          kind: "regularization",
          employeeName: empMap[r.employeeId]?.fullName || "Employee",
          avatarUrl: empMap[r.employeeId]?.avatarUrl || null,
          summary: `Regularization · ${r.attendanceDate} (${r.requestedIn}–${r.requestedOut})`,
          reason: r.reason,
        })),
      ],
      upcomingHolidays: holidayList,
      announcements: announcementList,
    });
  } catch (err) {
    console.error("Dashboard overview failed:", err);
    res.status(500).json({ error: "Failed to load dashboard overview" });
  }
});

// ESS / MSS Workspace Endpoint
router.get("/workspace", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const today = new Date().toISOString().slice(0, 10);

    const [
      empList,
      deptList,
      branchList,
      desigList,
      shiftList,
      rawLeaveTypeList,
      holidayList,
    ] = await Promise.all([
      db.select().from(employees).where(eq(employees.tenantId, tid)),
      db.select().from(departments).where(eq(departments.tenantId, tid)),
      db.select().from(branches).where(eq(branches.tenantId, tid)),
      db.select().from(designations).where(eq(designations.tenantId, tid)),
      db.select().from(shifts).where(eq(shifts.tenantId, tid)),
      db.select().from(leaveTypes).where(eq(leaveTypes.tenantId, tid)),
      db.select().from(holidays).where(eq(holidays.tenantId, tid)),
    ]);

    const leaveTypeList =
      rawLeaveTypeList.length > 0 ? rawLeaveTypeList : await ensureDefaultLeaveTypes(tid, empList);

    const myEmp = empId ? empList.find((e) => e.id === empId) || null : null;
    const deptMap = Object.fromEntries(deptList.map((d) => [d.id, d.name]));
    const branchMap = Object.fromEntries(branchList.map((b) => [b.id, b.name]));
    const desigMap = Object.fromEntries(desigList.map((d) => [d.id, d.title]));
    const shiftMap = Object.fromEntries(shiftList.map((s) => [s.id, s]));
    const ltMap = Object.fromEntries(leaveTypeList.map((l) => [l.id, l]));

    const myAttendance = empId
      ? await db
          .select()
          .from(attendanceRecords)
          .where(and(eq(attendanceRecords.tenantId, tid), eq(attendanceRecords.employeeId, empId)))
          .orderBy(desc(attendanceRecords.attendanceDate))
          .limit(20)
      : [];

    const myRoster = empId
      ? await db
          .select()
          .from(rosterAssignments)
          .where(and(eq(rosterAssignments.tenantId, tid), eq(rosterAssignments.employeeId, empId)))
          .orderBy(desc(rosterAssignments.rosterDate))
          .limit(14)
      : [];

    const myLeaves = empId
      ? await db
          .select()
          .from(leaveRequests)
          .where(and(eq(leaveRequests.tenantId, tid), eq(leaveRequests.employeeId, empId)))
          .orderBy(desc(leaveRequests.createdAt))
      : [];

    const myBalances = empId
      ? await db
          .select()
          .from(leaveBalances)
          .where(and(eq(leaveBalances.tenantId, tid), eq(leaveBalances.employeeId, empId)))
      : [];

    const myRegs = empId
      ? await db
          .select()
          .from(attendanceRegularizations)
          .where(and(eq(attendanceRegularizations.tenantId, tid), eq(attendanceRegularizations.employeeId, empId)))
          .orderBy(desc(attendanceRegularizations.createdAt))
      : [];

    const myShiftReqs = empId
      ? await db
          .select()
          .from(shiftChangeRequests)
          .where(and(eq(shiftChangeRequests.tenantId, tid), eq(shiftChangeRequests.employeeId, empId)))
          .orderBy(desc(shiftChangeRequests.createdAt))
      : [];

    // Team (MSS) — strictly employees reporting to current user (or all for HR/Admin preview)
    const isManagerOrAdmin =
      Boolean(req.auth!.permissions?.mss?.read) ||
      req.auth!.isPlatformAdmin ||
      req.auth!.roleSlug === "org_owner";
    const directReports = empList.filter((e) => e.reportingManagerId === empId);
    const teamIds = new Set(directReports.map((e) => e.id));

    let teamPendingLeaves: Array<Record<string, unknown>> = [];
    let teamPendingRegs: Array<Record<string, unknown>> = [];
    let teamPendingShifts: Array<Record<string, unknown>> = [];
    let teamTodayAttendance: Array<Record<string, unknown>> = [];

    if (isManagerOrAdmin && directReports.length > 0) {
      const [allLeaves, allRegs, allShiftReqs, todayAtt] = await Promise.all([
        db.select().from(leaveRequests).where(and(eq(leaveRequests.tenantId, tid), eq(leaveRequests.status, "pending"))),
        db
          .select()
          .from(attendanceRegularizations)
          .where(and(eq(attendanceRegularizations.tenantId, tid), eq(attendanceRegularizations.status, "pending"))),
        db
          .select()
          .from(shiftChangeRequests)
          .where(and(eq(shiftChangeRequests.tenantId, tid), eq(shiftChangeRequests.status, "pending"))),
        db
          .select()
          .from(attendanceRecords)
          .where(and(eq(attendanceRecords.tenantId, tid), eq(attendanceRecords.attendanceDate, today))),
      ]);

      const empMap = Object.fromEntries(empList.map((e) => [e.id, e]));
      teamPendingLeaves = allLeaves
        .filter((l) => teamIds.has(l.employeeId))
        .map((l) => ({
          ...l,
          employeeName: empMap[l.employeeId]?.fullName || "Member",
          avatarUrl: empMap[l.employeeId]?.avatarUrl || null,
          leaveTypeName: ltMap[l.leaveTypeId]?.name || "Leave",
        }));
      teamPendingRegs = allRegs
        .filter((r) => teamIds.has(r.employeeId))
        .map((r) => ({
          ...r,
          employeeName: empMap[r.employeeId]?.fullName || "Member",
          avatarUrl: empMap[r.employeeId]?.avatarUrl || null,
        }));
      teamPendingShifts = allShiftReqs
        .filter((s) => teamIds.has(s.employeeId))
        .map((s) => ({
          ...s,
          employeeName: empMap[s.employeeId]?.fullName || "Member",
          avatarUrl: empMap[s.employeeId]?.avatarUrl || null,
          requestedShiftName: shiftMap[s.requestedShiftId]?.name || "Shift",
        }));
      teamTodayAttendance = directReports.map((m) => {
        const rec = todayAtt.find((a) => a.employeeId === m.id);
        return {
          id: m.id,
          fullName: m.fullName,
          employeeCode: m.employeeCode,
          avatarUrl: m.avatarUrl || null,
          designationTitle: m.designationId ? desigMap[m.designationId] || "Member" : "Member",
          status: rec?.status || "absent",
          firstIn: rec?.firstIn || null,
          lastOut: rec?.lastOut || null,
        };
      });
    }

    res.json({
      profile: myEmp
        ? {
            ...myEmp,
            departmentName: myEmp.departmentId ? deptMap[myEmp.departmentId] : null,
            branchName: myEmp.branchId ? branchMap[myEmp.branchId] : null,
            designationTitle: myEmp.designationId ? desigMap[myEmp.designationId] : null,
          }
        : null,
      todayRecord: myAttendance.find((a) => a.attendanceDate === today) || null,
      attendance: myAttendance,
      roster: myRoster.map((r) => ({
        ...r,
        shiftName: shiftMap[r.shiftId]?.name || "Shift",
        startTime: shiftMap[r.shiftId]?.startTime || "09:00",
        endTime: shiftMap[r.shiftId]?.endTime || "18:00",
      })),
      shifts: shiftList,
      leaveTypes: leaveTypeList,
      employees:
        req.auth!.isPlatformAdmin ||
        req.auth!.roleSlug === "org_owner" ||
        Boolean(req.auth!.permissions?.leave?.create)
          ? empList.map((e) => ({
              id: e.id,
              fullName: e.fullName,
              employeeCode: e.employeeCode,
            }))
          : [],
      leaveBalances: myBalances.map((b) => ({
        ...b,
        leaveTypeName: ltMap[b.leaveTypeId]?.name || "Leave",
        leaveTypeCode: ltMap[b.leaveTypeId]?.code || "LV",
        available: Math.max(
          0,
          Number(b.allocated) + Number(b.carriedForward) - Number(b.used) - Number(b.pending)
        ).toFixed(1),
      })),
      leaveRequests: myLeaves.map((l) => ({
        ...l,
        leaveTypeName: ltMap[l.leaveTypeId]?.name || "Leave",
      })),
      regularizations: myRegs,
      shiftChangeRequests: myShiftReqs.map((s) => ({
        ...s,
        requestedShiftName: shiftMap[s.requestedShiftId]?.name || "Shift",
      })),
      holidays: holidayList,
      team: {
        isManager: isManagerOrAdmin && directReports.length > 0,
        members: directReports.map((m) => ({
          ...m,
          designationTitle: m.designationId ? desigMap[m.designationId] : "Member",
          departmentName: m.departmentId ? deptMap[m.departmentId] : "—",
        })),
        todayAttendance: teamTodayAttendance,
        pendingLeaves: teamPendingLeaves,
        pendingRegularizations: teamPendingRegs,
        pendingShiftChanges: teamPendingShifts,
      },
    });
  } catch (err) {
    console.error("Workspace load failed:", err);
    res.status(500).json({ error: "Failed to load workspace" });
  }
});

// Global Search across Employees, Departments, Announcements (scoped to caller access)
router.get("/search", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const q = String(req.query.q || "").trim().toLowerCase();
    if (!q) return res.json({ results: [] });

    const [empList, deptList, annList] = await Promise.all([
      db.select().from(employees).where(eq(employees.tenantId, tid)),
      db.select().from(departments).where(eq(departments.tenantId, tid)),
      db.select().from(announcements).where(eq(announcements.tenantId, tid)),
    ]);

    const scope = resolveAccessScope(req.auth!);
    const tenantWide = isTenantWideScope(req.auth!);
    const myEmp = req.auth!.employeeId ? empList.find((e) => e.id === req.auth!.employeeId) : null;
    const results: Array<{ type: string; id: number; title: string; subtitle: string; route: string }> = [];

    if (
      req.auth!.permissions?.employees?.read ||
      tenantWide
    ) {
      const visibleEmps = tenantWide
        ? empList
        : req.auth!.employeeId
        ? empList.filter(
            (e) =>
              e.id === req.auth!.employeeId ||
              (scope === "manager_mss" && e.reportingManagerId === req.auth!.employeeId)
          )
        : [];
      for (const e of visibleEmps) {
        if (
          e.fullName.toLowerCase().includes(q) ||
          e.employeeCode.toLowerCase().includes(q) ||
          e.email.toLowerCase().includes(q)
        ) {
          results.push({
            type: "Employee",
            id: e.id,
            title: e.fullName,
            subtitle: `${e.employeeCode} · ${e.email}`,
            route: `/employees/${e.id}`,
          });
        }
      }
    }

    for (const d of deptList) {
      if (d.name.toLowerCase().includes(q) || d.code.toLowerCase().includes(q)) {
        results.push({
          type: "Department",
          id: d.id,
          title: d.name,
          subtitle: `Department · ${d.code}`,
          route: "/organization",
        });
      }
    }

    const canManageAnn = tenantWide || Boolean(req.auth!.permissions?.announcements?.create);
    for (const a of annList) {
      if (!canManageAnn) {
        const visible =
          a.audienceType === "organization" ||
          (a.audienceType === "department" && myEmp?.departmentId === a.targetDepartmentId) ||
          (a.audienceType === "branch" && myEmp?.branchId === a.targetBranchId) ||
          (a.audienceType === "selected" &&
            myEmp &&
            Array.isArray(a.targetEmployeeIds) &&
            a.targetEmployeeIds.includes(myEmp.id));
        if (!visible) continue;
      }
      if (a.title.toLowerCase().includes(q)) {
        results.push({
          type: "Announcement",
          id: a.id,
          title: a.title,
          subtitle: `Audience: ${a.audienceType}`,
          route: "/announcements",
        });
      }
    }

    res.json({ results: results.slice(0, 10) });
  } catch (err) {
    console.error("Global search failed:", err);
    res.status(500).json({ error: "Search failed" });
  }
});

// Reports & Analytics (restricted to HR/Admin tenant-wide or manager direct-reports scope)
router.get("/reports", async (req: AuthRequest, res) => {
  try {
    const scope = resolveAccessScope(req.auth!);
    const tenantWide = isTenantWideScope(req.auth!);
    const canViewReports =
      tenantWide ||
      scope === "manager_mss" ||
      Boolean(req.auth!.permissions?.settings?.read) ||
      Boolean(req.auth!.permissions?.employees?.export);

    if (!canViewReports) {
      return res.status(403).json({
        error: "Forbidden: Analytics reports require HR, Admin, or Manager permissions.",
      });
    }

    const tid = req.auth!.tenantId;
    const startDate =
      typeof req.query.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)
        ? req.query.startDate
        : null;
    const endDate =
      typeof req.query.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)
        ? req.query.endDate
        : null;

    const [allEmps, deptList, rawAttList, rawBalList, rawLeaveReqList, leaveTypeList, rawRosterList, shiftList] =
      await Promise.all([
        db.select().from(employees).where(eq(employees.tenantId, tid)),
        db.select().from(departments).where(eq(departments.tenantId, tid)),
        db.select().from(attendanceRecords).where(eq(attendanceRecords.tenantId, tid)),
        db.select().from(leaveBalances).where(eq(leaveBalances.tenantId, tid)),
        db.select().from(leaveRequests).where(eq(leaveRequests.tenantId, tid)),
        db.select().from(leaveTypes).where(eq(leaveTypes.tenantId, tid)),
        db.select().from(rosterAssignments).where(eq(rosterAssignments.tenantId, tid)),
        db.select().from(shifts).where(eq(shifts.tenantId, tid)),
      ]);

    const empList = tenantWide
      ? allEmps
      : req.auth!.employeeId
      ? allEmps.filter(
          (e) =>
            e.id === req.auth!.employeeId || e.reportingManagerId === req.auth!.employeeId
        )
      : [];
    const allowedEmpIds = new Set(empList.map((e) => e.id));

    const attList = rawAttList.filter((a) => {
      if (!allowedEmpIds.has(a.employeeId)) return false;
      if (startDate && a.attendanceDate < startDate) return false;
      if (endDate && a.attendanceDate > endDate) return false;
      return true;
    });
    const balList = rawBalList.filter((b) => allowedEmpIds.has(b.employeeId));
    const leaveReqList = rawLeaveReqList.filter((l) => allowedEmpIds.has(l.employeeId));
    const rosterList = rawRosterList.filter((r) => allowedEmpIds.has(r.employeeId));

    const deptHeadcount = deptList.map((d) => ({
      department: d.name,
      active: empList.filter((e) => e.departmentId === d.id && e.employmentStatus === "active").length,
      probation: empList.filter((e) => e.departmentId === d.id && e.employmentStatus === "probation").length,
      onLeave: empList.filter((e) => e.departmentId === d.id && e.employmentStatus === "on_leave").length,
      total: empList.filter((e) => e.departmentId === d.id).length,
    }));

    const lateArrivals = attList
      .filter((a) => a.status === "late")
      .slice(0, 30)
      .map((a) => {
        const emp = empList.find((e) => e.id === a.employeeId);
        return {
          date: a.attendanceDate,
          employeeCode: emp?.employeeCode || "",
          employeeName: emp?.fullName || "Employee",
          avatarUrl: emp?.avatarUrl || null,
          firstIn: a.firstIn || "—",
          workingHours: a.workingHours || "0",
        };
      });

    let totalWorkingHours = 0;
    let workedRecords = 0;
    let totalOvertimeHours = 0;
    let absentRecords = 0;
    for (const a of attList) {
      if (a.status === "absent") absentRecords += 1;
      const hrs = Number(a.workingHours || 0);
      if (hrs > 0) {
        totalWorkingHours += hrs;
        workedRecords += 1;
      }
      const ev = evaluateAttendanceRule(a.firstIn, a.lastOut, { breakMinutes: a.breakMinutes });
      totalOvertimeHours += ev.overtimeHours;
    }

    const leaveUtilization = leaveTypeList.map((lt) => {
      const matching = balList.filter((b) => b.leaveTypeId === lt.id);
      const totalAllocated = matching.reduce((s, b) => s + Number(b.allocated), 0);
      const totalUsed = matching.reduce((s, b) => s + Number(b.used), 0);
      return {
        leaveType: lt.name,
        code: lt.code,
        allocated: totalAllocated,
        used: totalUsed,
        utilizationRate: totalAllocated > 0 ? Math.round((totalUsed / totalAllocated) * 100) : 0,
      };
    });

    const shiftAllocation = shiftList.map((sh) => ({
      shiftName: sh.name,
      code: sh.code,
      assignedSlots: rosterList.filter((r) => r.shiftId === sh.id).length,
    }));

    res.json({
      scope: tenantWide ? "organization" : "team",
      dateRange: { startDate, endDate },
      summary: {
        totalRecords: attList.length,
        avgWorkingHours: workedRecords > 0 ? Number((totalWorkingHours / workedRecords).toFixed(2)) : 0,
        totalOvertimeHours: Number(totalOvertimeHours.toFixed(2)),
        absenteeismRate: attList.length > 0 ? Number(((absentRecords / attList.length) * 100).toFixed(1)) : 0,
        lateCount: attList.filter((a) => a.status === "late").length,
      },
      deptHeadcount,
      lateArrivals,
      leaveUtilization,
      shiftAllocation,
      pendingApprovalsCount: leaveReqList.filter((l) => l.status === "pending").length,
    });
  } catch (err) {
    console.error("Reports generation failed:", err);
    res.status(500).json({ error: "Failed to generate analytics reports" });
  }
});

export default router;
