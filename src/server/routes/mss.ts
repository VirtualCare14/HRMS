import { Router } from "express";
import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  announcements,
  assetRequests,
  assets,
  attendanceRecords,
  attendanceRegularizations,
  auditLogs,
  branches,
  departments,
  designations,
  documentRequests,
  employees,
  essAttendanceRequests,
  exitRequests,
  expenses,
  leaveBalances,
  leaveRequests,
  leaveTypes,
  onboardingRecords,
  performanceGoals,
  performanceReviews,
  profileChangeRequests,
  projectAssignments,
  projectChangeRequests,
  projects,
  rosterAssignments,
  shiftChangeRequests,
  shifts,
  trainingAssignments,
  trainings,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  requireAuth,
  requirePermission,
} from "../middleware/auth.ts";
import { hasModulePermission } from "../permissions.ts";
import { createAndEmitNotification, recordAuditLog } from "../services/realtime.ts";
import {
  computeWorkingHours,
  csvCell,
  detectShiftConflicts,
  parsePositiveInt,
} from "../services/domainLogic.ts";
import { assertEmployeeInScope, resolveTeamScope } from "../services/teamScope.ts";

const router = Router();
router.use(requireAuth);

// Guard all MSS endpoints on server-side `mss.read` permission (or platform admin)
router.use((req: AuthRequest, res, next) => {
  if (req.auth!.isPlatformAdmin) return next();
  if (hasModulePermission(req.auth!.permissions, "mss", "read")) return next();
  return res.status(403).json({ error: "Forbidden: Manager Self-Service access is required." });
});

function addDaysIso(iso: string, delta: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function datesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

function upcomingAnnualDates(
  isoDate: string | null | undefined,
  todayIso: string,
  windowDays = 30
): { date: string; daysAway: number; years: number } | null {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const origYear = Number(isoDate.slice(0, 4));
  const mmdd = isoDate.slice(5);
  const thisYear = Number(todayIso.slice(0, 4));
  for (const yr of [thisYear, thisYear + 1]) {
    const candidate = `${yr}-${mmdd}`;
    if (candidate >= todayIso) {
      const diffMs =
        new Date(`${candidate}T00:00:00Z`).getTime() -
        new Date(`${todayIso}T00:00:00Z`).getTime();
      const daysAway = Math.round(diffMs / 86_400_000);
      if (daysAway <= windowDays) {
        return { date: candidate, daysAway, years: Math.max(0, yr - origYear) };
      }
      return null;
    }
  }
  return null;
}

function isHrOnlyRole(auth: NonNullable<AuthRequest["auth"]>): boolean {
  return (
    auth.isPlatformAdmin ||
    ["super_admin", "org_owner", "org_admin", "hr_admin"].includes(auth.roleSlug)
  );
}

function canAssignShifts(auth: NonNullable<AuthRequest["auth"]>): boolean {
  return (
    auth.isPlatformAdmin ||
    ["super_admin", "org_owner", "org_admin", "hr_admin", "branch_manager", "department_manager"].includes(
      auth.roleSlug
    ) ||
    hasModulePermission(auth.permissions, "shifts", "create")
  );
}

function canManageProjectsInMss(auth: NonNullable<AuthRequest["auth"]>): boolean {
  return (
    auth.isPlatformAdmin ||
    [
      "super_admin",
      "org_owner",
      "org_admin",
      "hr_admin",
      "hr_executive",
      "branch_manager",
      "project_manager",
    ].includes(auth.roleSlug) ||
    hasModulePermission(auth.permissions, "projects", "create") ||
    hasModulePermission(auth.permissions, "projects", "update")
  );
}

async function loadTenantMeta(tid: number) {
  const [empList, deptList, desigList, branchList, projList, ltList] = await Promise.all([
    db
      .select({
        id: employees.id,
        employeeCode: employees.employeeCode,
        fullName: employees.fullName,
        email: employees.email,
        phone: employees.phone,
        dob: employees.dob,
        avatarUrl: employees.avatarUrl,
        dateOfJoining: employees.dateOfJoining,
        branchId: employees.branchId,
        departmentId: employees.departmentId,
        designationId: employees.designationId,
        reportingManagerId: employees.reportingManagerId,
        employmentType: employees.employmentType,
        employmentStatus: employees.employmentStatus,
        userId: employees.userId,
        probationEndDate: employees.probationEndDate,
        confirmationDate: employees.confirmationDate,
      })
      .from(employees)
      .where(eq(employees.tenantId, tid)),
    db.select().from(departments).where(eq(departments.tenantId, tid)),
    db.select().from(designations).where(eq(designations.tenantId, tid)),
    db.select().from(branches).where(eq(branches.tenantId, tid)),
    db.select().from(projects).where(eq(projects.tenantId, tid)),
    db.select().from(leaveTypes).where(eq(leaveTypes.tenantId, tid)),
  ]);
  return {
    empList,
    empMap: new Map(empList.map((e) => [e.id, e])),
    deptList,
    deptMap: new Map(deptList.map((d) => [d.id, d.name])),
    desigList,
    desigMap: new Map(desigList.map((d) => [d.id, d.title])),
    branchList,
    branchMap: new Map(branchList.map((b) => [b.id, b.name])),
    projList,
    projMap: new Map(projList.map((p) => [p.id, p])),
    ltList,
    ltMap: new Map(ltList.map((l) => [l.id, l])),
  };
}

// ============================================================================
// 1. MANAGER DASHBOARD & CENTRALIZED ACTION CENTER
// ============================================================================
router.get("/summary", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const today = new Date().toISOString().slice(0, 10);
    const thirtyDaysAgo = addDaysIso(today, -30);
    const thirtyDaysAhead = addDaysIso(today, 30);

    const meta = await loadTenantMeta(tid);
    const teamEmps = meta.empList.filter((e) => scope.allowedEmployeeIds.has(e.id));
    const teamIds = teamEmps.map((e) => e.id);

    if (teamIds.length === 0) {
      return res.json({
        kpis: {
          teamSize: 0,
          directReports: 0,
          indirectReports: 0,
          presentToday: 0,
          absentToday: 0,
          onLeaveToday: 0,
          wfhToday: 0,
          pendingApprovals: 0,
          newJoiners: 0,
          onNoticePeriod: 0,
          activeProjectAssignments: 0,
        },
        actionCenter: {
          leave: 0,
          regularization: 0,
          attendanceExtra: 0,
          shiftChange: 0,
          projectChange: 0,
          onboardingTasks: 0,
          performanceReviews: 0,
          expenses: 0,
          otherRequests: 0,
        },
        todayAttendance: [],
        upcomingLeaves: [],
        newJoiners: [],
        celebrations: [],
        recentActivities: [],
        permissions: {
          canAssignProjects: canManageProjectsInMss(req.auth!),
          canAssignShifts: canAssignShifts(req.auth!),
          isAdminOrHrScope: scope.isAdminOrHrScope,
        },
      });
    }

    const [
      todayAttRows,
      leaveRows,
      regRows,
      extraAttRows,
      shiftReqRows,
      projAssignRows,
      projChgRows,
      onbRows,
      perfRevRows,
      expenseRows,
      profChgRows,
      docReqRows,
      exitRows,
      auditRows,
    ] = await Promise.all([
      db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.tenantId, tid),
            eq(attendanceRecords.attendanceDate, today),
            inArray(attendanceRecords.employeeId, teamIds)
          )
        ),
      db
        .select()
        .from(leaveRequests)
        .where(and(eq(leaveRequests.tenantId, tid), inArray(leaveRequests.employeeId, teamIds)))
        .orderBy(desc(leaveRequests.createdAt)),
      db
        .select()
        .from(attendanceRegularizations)
        .where(
          and(
            eq(attendanceRegularizations.tenantId, tid),
            inArray(attendanceRegularizations.employeeId, teamIds)
          )
        ),
      db
        .select()
        .from(essAttendanceRequests)
        .where(
          and(
            eq(essAttendanceRequests.tenantId, tid),
            inArray(essAttendanceRequests.employeeId, teamIds)
          )
        ),
      db
        .select()
        .from(shiftChangeRequests)
        .where(
          and(
            eq(shiftChangeRequests.tenantId, tid),
            inArray(shiftChangeRequests.employeeId, teamIds)
          )
        ),
      db
        .select()
        .from(projectAssignments)
        .where(
          and(
            eq(projectAssignments.tenantId, tid),
            inArray(projectAssignments.employeeId, teamIds),
            eq(projectAssignments.status, "active")
          )
        ),
      db
        .select()
        .from(projectChangeRequests)
        .where(
          and(
            eq(projectChangeRequests.tenantId, tid),
            inArray(projectChangeRequests.employeeId, teamIds)
          )
        ),
      db
        .select()
        .from(onboardingRecords)
        .where(
          and(
            eq(onboardingRecords.tenantId, tid),
            inArray(onboardingRecords.employeeId, teamIds)
          )
        ),
      db
        .select({
          id: performanceReviews.id,
          employeeId: performanceReviews.employeeId,
          status: performanceReviews.status,
        })
        .from(performanceReviews)
        .where(
          and(
            eq(performanceReviews.tenantId, tid),
            inArray(performanceReviews.employeeId, teamIds)
          )
        ),
      db
        .select()
        .from(expenses)
        .where(and(eq(expenses.tenantId, tid), inArray(expenses.employeeId, teamIds))),
      db
        .select({ id: profileChangeRequests.id, status: profileChangeRequests.status })
        .from(profileChangeRequests)
        .where(
          and(
            eq(profileChangeRequests.tenantId, tid),
            inArray(profileChangeRequests.employeeId, teamIds)
          )
        ),
      db
        .select({ id: documentRequests.id, status: documentRequests.status })
        .from(documentRequests)
        .where(
          and(
            eq(documentRequests.tenantId, tid),
            inArray(documentRequests.employeeId, teamIds)
          )
        ),
      db
        .select({ employeeId: exitRequests.employeeId, status: exitRequests.status })
        .from(exitRequests)
        .where(and(eq(exitRequests.tenantId, tid), inArray(exitRequests.employeeId, teamIds))),
      db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.tenantId, tid))
        .orderBy(desc(auditLogs.createdAt))
        .limit(20),
    ]);

    const attByEmp = new Map(todayAttRows.map((a) => [a.employeeId, a]));
    const wfhApprovedToday = new Set(
      extraAttRows
        .filter(
          (r) =>
            r.requestType === "wfh" &&
            r.status === "approved" &&
            r.startDate <= today &&
            r.endDate >= today
        )
        .map((r) => r.employeeId)
    );
    const onApprovedLeaveToday = new Set(
      leaveRows
        .filter((l) => l.status === "approved" && l.startDate <= today && l.endDate >= today)
        .map((l) => l.employeeId)
    );

    let presentToday = 0;
    let onLeaveToday = 0;
    let wfhToday = 0;
    let absentToday = 0;

    const todayAttendance = teamEmps
      .filter((e) => e.employmentStatus === "active" || e.employmentStatus === "probation")
      .slice(0, 12)
      .map((e) => {
        const rec = attByEmp.get(e.id);
        let derivedStatus = rec?.status || "not_checked_in";
        if (onApprovedLeaveToday.has(e.id)) derivedStatus = "on_leave";
        else if (wfhApprovedToday.has(e.id)) derivedStatus = "wfh";
        return {
          employeeId: e.id,
          fullName: e.fullName,
          employeeCode: e.employeeCode,
          avatarUrl: e.avatarUrl,
          designation: e.designationId ? meta.desigMap.get(e.designationId) ?? "—" : "—",
          status: derivedStatus,
          firstIn: rec?.firstIn ?? null,
          lastOut: rec?.lastOut ?? null,
          workingHours: rec?.workingHours ?? "0.00",
        };
      });

    for (const e of teamEmps) {
      if (e.employmentStatus !== "active" && e.employmentStatus !== "probation") continue;
      const rec = attByEmp.get(e.id);
      if (onApprovedLeaveToday.has(e.id) || rec?.status === "on_leave") onLeaveToday += 1;
      else if (wfhApprovedToday.has(e.id)) wfhToday += 1;
      else if (rec && (rec.status === "present" || rec.status === "late" || rec.status === "half_day"))
        presentToday += 1;
      else absentToday += 1;
    }

    const pendingLeave = leaveRows.filter((l) => l.status === "pending").length;
    const pendingReg = regRows.filter((r) => r.status === "pending").length;
    const pendingExtra = extraAttRows.filter((r) => r.status === "pending").length;
    const pendingShift = shiftReqRows.filter((s) => s.status === "pending").length;
    const pendingProjChg = projChgRows.filter(
      (p) => p.status === "pending" || (scope.canFinalizeHrApprovals && p.status === "pm_approved")
    ).length;
    const pendingExpenses = expenseRows.filter((x) => x.status === "pending").length;
    const pendingOther =
      profChgRows.filter((r) => r.status === "pending").length +
      docReqRows.filter((r) => r.status === "pending").length;
    const pendingOnboardingTasks = onbRows.reduce(
      (sum, o) => sum + (o.checklist || []).filter((c) => !c.completed).length,
      0
    );
    const pendingPerfReviews = perfRevRows.filter((r) => r.status === "self_submitted").length;

    const newJoiners = teamEmps
      .filter((e) => e.dateOfJoining >= thirtyDaysAgo && e.dateOfJoining <= thirtyDaysAhead)
      .sort((a, b) => b.dateOfJoining.localeCompare(a.dateOfJoining))
      .slice(0, 6)
      .map((e) => ({
        id: e.id,
        fullName: e.fullName,
        employeeCode: e.employeeCode,
        avatarUrl: e.avatarUrl,
        designation: e.designationId ? meta.desigMap.get(e.designationId) ?? "—" : "—",
        dateOfJoining: e.dateOfJoining,
      }));

    const onNoticePeriod = new Set(
      exitRows
        .filter((x) => ["submitted", "manager_approved", "hr_review", "notice_period"].includes(x.status))
        .map((x) => x.employeeId)
    ).size;

    const upcomingLeaves = leaveRows
      .filter((l) => l.status === "approved" && l.endDate >= today && l.startDate <= thirtyDaysAhead)
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
      .slice(0, 6)
      .map((l) => ({
        id: l.id,
        employeeId: l.employeeId,
        employeeName: meta.empMap.get(l.employeeId)?.fullName ?? "Employee",
        avatarUrl: meta.empMap.get(l.employeeId)?.avatarUrl ?? null,
        leaveTypeName: meta.ltMap.get(l.leaveTypeId)?.name ?? "Leave",
        startDate: l.startDate,
        endDate: l.endDate,
        totalDays: l.totalDays,
      }));

    const celebrations: Array<{
      employeeId: number;
      fullName: string;
      avatarUrl: string | null;
      type: "birthday" | "anniversary";
      date: string;
      daysAway: number;
      years: number;
    }> = [];
    for (const e of teamEmps) {
      if (e.employmentStatus === "terminated" || e.employmentStatus === "resigned") continue;
      const bday = upcomingAnnualDates(e.dob, today, 30);
      if (bday) {
        celebrations.push({
          employeeId: e.id,
          fullName: e.fullName,
          avatarUrl: e.avatarUrl,
          type: "birthday",
          date: bday.date,
          daysAway: bday.daysAway,
          years: bday.years,
        });
      }
      const anniv = upcomingAnnualDates(e.dateOfJoining, today, 30);
      if (anniv && anniv.years >= 1) {
        celebrations.push({
          employeeId: e.id,
          fullName: e.fullName,
          avatarUrl: e.avatarUrl,
          type: "anniversary",
          date: anniv.date,
          daysAway: anniv.daysAway,
          years: anniv.years,
        });
      }
    }
    celebrations.sort((a, b) => a.daysAway - b.daysAway);

    const recentActivities = auditRows
      .filter(
        (a) =>
          a.action.startsWith("leave.") ||
          a.action.startsWith("attendance.") ||
          a.action.startsWith("project.") ||
          a.action.startsWith("shift.") ||
          a.action.startsWith("mss.") ||
          a.action.startsWith("exit.")
      )
      .slice(0, 8)
      .map((a) => ({
        id: a.id,
        actorName: a.actorName,
        action: a.action.replace(/\./g, " ").replace(/_/g, " "),
        resourceType: a.resourceType,
        createdAt: a.createdAt,
      }));

    const pendingApprovals =
      pendingLeave +
      pendingReg +
      pendingExtra +
      pendingShift +
      pendingProjChg +
      pendingExpenses +
      pendingOther;

    res.json({
      kpis: {
        teamSize: teamEmps.length,
        directReports: scope.directReportIds.size,
        indirectReports: scope.indirectReportIds.size,
        presentToday,
        absentToday,
        onLeaveToday,
        wfhToday,
        pendingApprovals,
        newJoiners: newJoiners.length,
        onNoticePeriod,
        activeProjectAssignments: projAssignRows.length,
      },
      actionCenter: {
        leave: pendingLeave,
        regularization: pendingReg,
        attendanceExtra: pendingExtra,
        shiftChange: pendingShift,
        projectChange: pendingProjChg,
        onboardingTasks: pendingOnboardingTasks,
        performanceReviews: pendingPerfReviews,
        expenses: pendingExpenses,
        otherRequests: pendingOther,
      },
      todayAttendance,
      upcomingLeaves,
      newJoiners,
      celebrations: celebrations.slice(0, 8),
      recentActivities,
      permissions: {
        canAssignProjects: canManageProjectsInMss(req.auth!),
        canAssignShifts: canAssignShifts(req.auth!),
        isAdminOrHrScope: scope.isAdminOrHrScope,
      },
    });
  } catch (err) {
    console.error("MSS summary error:", err);
    res.status(500).json({ error: "Failed to load manager dashboard" });
  }
});

// ============================================================================
// 2. MY TEAM ROSTER & AUTHORIZED EMPLOYEE PROFILE
// ============================================================================
router.get("/team", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const today = new Date().toISOString().slice(0, 10);
    const meta = await loadTenantMeta(tid);

    const search = String(req.query.search || "").trim().toLowerCase();
    const deptFilter = parsePositiveInt(req.query.departmentId);
    const desigFilter = parsePositiveInt(req.query.designationId);
    const projFilter = parsePositiveInt(req.query.projectId);
    const statusFilter = String(req.query.status || "").trim();
    const reportType = String(req.query.reportType || "all").trim();

    let teamEmps = meta.empList.filter((e) => scope.allowedEmployeeIds.has(e.id));
    const teamIds = teamEmps.map((e) => e.id);

    const [attRows, assignRows, extraAttRows, leaveRows] = teamIds.length
      ? await Promise.all([
          db
            .select()
            .from(attendanceRecords)
            .where(
              and(
                eq(attendanceRecords.tenantId, tid),
                eq(attendanceRecords.attendanceDate, today),
                inArray(attendanceRecords.employeeId, teamIds)
              )
            ),
          db
            .select()
            .from(projectAssignments)
            .where(
              and(
                eq(projectAssignments.tenantId, tid),
                inArray(projectAssignments.employeeId, teamIds),
                eq(projectAssignments.status, "active")
              )
            ),
          db
            .select()
            .from(essAttendanceRequests)
            .where(
              and(
                eq(essAttendanceRequests.tenantId, tid),
                inArray(essAttendanceRequests.employeeId, teamIds),
                eq(essAttendanceRequests.status, "approved"),
                eq(essAttendanceRequests.requestType, "wfh")
              )
            ),
          db
            .select()
            .from(leaveRequests)
            .where(
              and(
                eq(leaveRequests.tenantId, tid),
                inArray(leaveRequests.employeeId, teamIds),
                eq(leaveRequests.status, "approved")
              )
            ),
        ])
      : [[], [], [], []];

    const attByEmp = new Map(attRows.map((a) => [a.employeeId, a]));
    const wfhSet = new Set(
      extraAttRows.filter((r) => r.startDate <= today && r.endDate >= today).map((r) => r.employeeId)
    );
    const leaveSet = new Set(
      leaveRows.filter((l) => l.startDate <= today && l.endDate >= today).map((l) => l.employeeId)
    );

    const assignsByEmp = new Map<number, typeof assignRows>();
    for (const a of assignRows) {
      const list = assignsByEmp.get(a.employeeId) ?? [];
      list.push(a);
      assignsByEmp.set(a.employeeId, list);
    }

    if (search) {
      teamEmps = teamEmps.filter(
        (e) =>
          e.fullName.toLowerCase().includes(search) ||
          e.employeeCode.toLowerCase().includes(search) ||
          e.email.toLowerCase().includes(search)
      );
    }
    if (deptFilter) teamEmps = teamEmps.filter((e) => e.departmentId === deptFilter);
    if (desigFilter) teamEmps = teamEmps.filter((e) => e.designationId === desigFilter);
    if (statusFilter) teamEmps = teamEmps.filter((e) => e.employmentStatus === statusFilter);
    if (reportType === "direct") {
      teamEmps = teamEmps.filter((e) => scope.directReportIds.has(e.id));
    } else if (reportType === "indirect") {
      teamEmps = teamEmps.filter((e) => scope.indirectReportIds.has(e.id));
    }
    if (projFilter) {
      teamEmps = teamEmps.filter((e) =>
        (assignsByEmp.get(e.id) || []).some((a) => a.projectId === projFilter)
      );
    }

    res.json({
      employees: teamEmps.map((e) => {
        const activeAssigns = assignsByEmp.get(e.id) || [];
        const totalAllocationPct = activeAssigns.reduce((s, a) => s + a.allocationPct, 0);
        const rec = attByEmp.get(e.id);
        let attendanceStatus = rec?.status || "not_checked_in";
        if (leaveSet.has(e.id)) attendanceStatus = "on_leave";
        else if (wfhSet.has(e.id)) attendanceStatus = "wfh";

        return {
          id: e.id,
          employeeCode: e.employeeCode,
          fullName: e.fullName,
          email: e.email,
          phone: e.phone,
          avatarUrl: e.avatarUrl,
          dateOfJoining: e.dateOfJoining,
          departmentId: e.departmentId,
          departmentName: e.departmentId ? meta.deptMap.get(e.departmentId) ?? "—" : "—",
          designationId: e.designationId,
          designationTitle: e.designationId ? meta.desigMap.get(e.designationId) ?? "—" : "—",
          branchName: e.branchId ? meta.branchMap.get(e.branchId) ?? "—" : "—",
          reportingManagerName: e.reportingManagerId
            ? meta.empMap.get(e.reportingManagerId)?.fullName ?? "—"
            : "Executive",
          reportingRelation: scope.relationshipMap.get(e.id) ?? "managed",
          employmentStatus: e.employmentStatus,
          attendanceStatus,
          currentProjects: activeAssigns.map((a) => ({
            id: a.projectId,
            name: meta.projMap.get(a.projectId)?.name ?? "Project",
            code: meta.projMap.get(a.projectId)?.code ?? "—",
            role: a.role,
            allocationPct: a.allocationPct,
          })),
          totalAllocationPct,
          workLocation: activeAssigns[0]?.workLocation || (e.branchId ? meta.branchMap.get(e.branchId) ?? "HQ" : "HQ"),
        };
      }),
      filters: {
        departments: meta.deptList.map((d) => ({ id: d.id, name: d.name })),
        designations: meta.desigList.map((d) => ({ id: d.id, title: d.title })),
        projects: meta.projList.map((p) => ({ id: p.id, name: p.name, code: p.code })),
      },
    });
  } catch (err) {
    console.error("MSS team list error:", err);
    res.status(500).json({ error: "Failed to load team members" });
  }
});

// Authorized employee profile for managers (NO bank, PAN, national ID, or HR private notes!)
router.get("/team/:employeeId", async (req: AuthRequest, res) => {
  try {
    const empId = parsePositiveInt(req.params.employeeId);
    if (!empId) return res.status(400).json({ error: "Invalid employee ID" });

    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    if (!assertEmployeeInScope(scope, empId)) {
      return res.status(403).json({ error: "Forbidden: Employee is outside your authorized reporting scope." });
    }

    const meta = await loadTenantMeta(tid);
    const emp = meta.empMap.get(empId);
    if (!emp) return res.status(404).json({ error: "Employee not found" });

    const thirtyDaysAgo = addDaysIso(new Date().toISOString().slice(0, 10), -30);
    const hrCaller = isHrOnlyRole(req.auth!);

    const [attRows, balRows, leaveRows, projRows, rosterRows, shiftList, onbRows, goalRows, revRows, docReqs, profReqs, expRows] =
      await Promise.all([
        db
          .select()
          .from(attendanceRecords)
          .where(
            and(
              eq(attendanceRecords.tenantId, tid),
              eq(attendanceRecords.employeeId, empId),
              gte(attendanceRecords.attendanceDate, thirtyDaysAgo)
            )
          )
          .orderBy(desc(attendanceRecords.attendanceDate)),
        db
          .select()
          .from(leaveBalances)
          .where(and(eq(leaveBalances.tenantId, tid), eq(leaveBalances.employeeId, empId))),
        db
          .select()
          .from(leaveRequests)
          .where(and(eq(leaveRequests.tenantId, tid), eq(leaveRequests.employeeId, empId)))
          .orderBy(desc(leaveRequests.createdAt))
          .limit(10),
        db
          .select()
          .from(projectAssignments)
          .where(and(eq(projectAssignments.tenantId, tid), eq(projectAssignments.employeeId, empId)))
          .orderBy(desc(projectAssignments.startDate)),
        db
          .select()
          .from(rosterAssignments)
          .where(and(eq(rosterAssignments.tenantId, tid), eq(rosterAssignments.employeeId, empId)))
          .orderBy(desc(rosterAssignments.rosterDate))
          .limit(14),
        db.select().from(shifts).where(eq(shifts.tenantId, tid)),
        db
          .select()
          .from(onboardingRecords)
          .where(and(eq(onboardingRecords.tenantId, tid), eq(onboardingRecords.employeeId, empId)))
          .limit(1),
        db
          .select()
          .from(performanceGoals)
          .where(and(eq(performanceGoals.tenantId, tid), eq(performanceGoals.employeeId, empId))),
        db
          .select()
          .from(performanceReviews)
          .where(and(eq(performanceReviews.tenantId, tid), eq(performanceReviews.employeeId, empId)))
          .orderBy(desc(performanceReviews.createdAt)),
        db
          .select({ id: documentRequests.id, documentType: documentRequests.documentType, status: documentRequests.status, createdAt: documentRequests.createdAt })
          .from(documentRequests)
          .where(and(eq(documentRequests.tenantId, tid), eq(documentRequests.employeeId, empId), eq(documentRequests.status, "pending"))),
        db
          .select({ id: profileChangeRequests.id, section: profileChangeRequests.section, status: profileChangeRequests.status, createdAt: profileChangeRequests.createdAt })
          .from(profileChangeRequests)
          .where(and(eq(profileChangeRequests.tenantId, tid), eq(profileChangeRequests.employeeId, empId), eq(profileChangeRequests.status, "pending"))),
        db
          .select({ id: expenses.id, title: expenses.title, amount: expenses.amount, status: expenses.status, createdAt: expenses.createdAt })
          .from(expenses)
          .where(and(eq(expenses.tenantId, tid), eq(expenses.employeeId, empId), eq(expenses.status, "pending"))),
      ]);

    const shiftMap = new Map(shiftList.map((s) => [s.id, s]));
    const onb = onbRows[0] ?? null;
    const onbTotal = onb?.checklist?.length || 0;
    const onbDone = (onb?.checklist || []).filter((c) => c.completed).length;

    const attendanceSummary = {
      present: attRows.filter((a) => a.status === "present").length,
      late: attRows.filter((a) => a.status === "late").length,
      absent: attRows.filter((a) => a.status === "absent").length,
      halfDay: attRows.filter((a) => a.status === "half_day").length,
      onLeave: attRows.filter((a) => a.status === "on_leave").length,
      totalHours: attRows.reduce((s, a) => s + Number(a.workingHours || 0), 0).toFixed(1),
    };

    res.json({
      employee: {
        id: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        email: emp.email,
        phone: emp.phone,
        avatarUrl: emp.avatarUrl,
        dateOfJoining: emp.dateOfJoining,
        employmentType: emp.employmentType,
        employmentStatus: emp.employmentStatus,
        departmentName: emp.departmentId ? meta.deptMap.get(emp.departmentId) ?? "—" : "—",
        designationTitle: emp.designationId ? meta.desigMap.get(emp.designationId) ?? "—" : "—",
        branchName: emp.branchId ? meta.branchMap.get(emp.branchId) ?? "—" : "—",
        reportingManagerName: emp.reportingManagerId
          ? meta.empMap.get(emp.reportingManagerId)?.fullName ?? "—"
          : "Executive",
        reportingRelation: scope.relationshipMap.get(emp.id) ?? "managed",
      },
      attendanceSummary,
      recentAttendance: attRows.slice(0, 10),
      leaveBalances: balRows.map((b) => ({
        leaveTypeName: meta.ltMap.get(b.leaveTypeId)?.name ?? "Leave",
        allocated: Number(b.allocated),
        used: Number(b.used),
        pending: Number(b.pending),
        available: Math.max(0, Number(b.allocated) + Number(b.carriedForward) - Number(b.used) - Number(b.pending)),
      })),
      leaveHistory: leaveRows.map((l) => ({
        ...l,
        leaveTypeName: meta.ltMap.get(l.leaveTypeId)?.name ?? "Leave",
      })),
      projects: projRows.map((a) => ({
        ...a,
        projectName: meta.projMap.get(a.projectId)?.name ?? "Project",
        projectCode: meta.projMap.get(a.projectId)?.code ?? "—",
      })),
      shifts: rosterRows.map((r) => ({
        ...r,
        shiftName: shiftMap.get(r.shiftId)?.name ?? "Shift",
        timings: shiftMap.get(r.shiftId)
          ? `${shiftMap.get(r.shiftId)!.startTime}–${shiftMap.get(r.shiftId)!.endTime}`
          : "—",
      })),
      onboarding: onb
        ? {
            lifecycleStage: onb.lifecycleStage,
            progressPct: onbTotal ? Math.round((onbDone / onbTotal) * 100) : 100,
            completedCount: onbDone,
            totalCount: onbTotal,
          }
        : null,
      goals: goalRows,
      reviews: revRows.map((r) => ({
        ...r,
        // Never leak confidential HR calibration notes to non-HR managers!
        hrPrivateNotes: hrCaller ? r.hrPrivateNotes : undefined,
      })),
      pendingRequests: {
        documents: docReqs,
        profileChanges: profReqs,
        expenses: expRows,
      },
    });
  } catch (err) {
    console.error("MSS employee profile error:", err);
    res.status(500).json({ error: "Failed to load team member profile" });
  }
});

// ============================================================================
// 3. TEAM ATTENDANCE & REGULARIZATION / WFH / ON-DUTY / COMP-OFF APPROVALS
// ============================================================================
router.get("/attendance", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const today = new Date().toISOString().slice(0, 10);
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || ""))
      ? String(req.query.date)
      : today;
    const monthPrefix = /^\d{4}-\d{2}$/.test(String(req.query.month || ""))
      ? String(req.query.month)
      : targetDate.slice(0, 7);

    const meta = await loadTenantMeta(tid);
    const teamEmps = meta.empList.filter((e) => scope.allowedEmployeeIds.has(e.id));
    const teamIds = teamEmps.map((e) => e.id);
    if (teamIds.length === 0) {
      return res.json({ date: targetDate, daily: [], summary: { present: 0, absent: 0, late: 0, earlyDeparture: 0, missingPunch: 0, wfh: 0, onDuty: 0 }, regularizations: [], extraRequests: [] });
    }

    const [dailyRows, monthRows, regRows, extraRows] = await Promise.all([
      db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.tenantId, tid),
            eq(attendanceRecords.attendanceDate, targetDate),
            inArray(attendanceRecords.employeeId, teamIds)
          )
        ),
      db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.tenantId, tid),
            gte(attendanceRecords.attendanceDate, `${monthPrefix}-01`),
            lte(attendanceRecords.attendanceDate, `${monthPrefix}-31`),
            inArray(attendanceRecords.employeeId, teamIds)
          )
        ),
      db
        .select()
        .from(attendanceRegularizations)
        .where(
          and(
            eq(attendanceRegularizations.tenantId, tid),
            inArray(attendanceRegularizations.employeeId, teamIds)
          )
        )
        .orderBy(desc(attendanceRegularizations.createdAt)),
      db
        .select()
        .from(essAttendanceRequests)
        .where(
          and(
            eq(essAttendanceRequests.tenantId, tid),
            inArray(essAttendanceRequests.employeeId, teamIds)
          )
        )
        .orderBy(desc(essAttendanceRequests.createdAt)),
    ]);

    const attByEmp = new Map(dailyRows.map((a) => [a.employeeId, a]));
    const approvedWfh = new Set(
      extraRows
        .filter((r) => r.requestType === "wfh" && r.status === "approved" && r.startDate <= targetDate && r.endDate >= targetDate)
        .map((r) => r.employeeId)
    );
    const approvedOnDuty = new Set(
      extraRows
        .filter((r) => r.requestType === "on_duty" && r.status === "approved" && r.startDate <= targetDate && r.endDate >= targetDate)
        .map((r) => r.employeeId)
    );

    const daily = teamEmps.map((e) => {
      const rec = attByEmp.get(e.id);
      return {
        employeeId: e.id,
        fullName: e.fullName,
        employeeCode: e.employeeCode,
        avatarUrl: e.avatarUrl,
        departmentName: e.departmentId ? meta.deptMap.get(e.departmentId) ?? "—" : "—",
        status: approvedWfh.has(e.id)
          ? "wfh"
          : approvedOnDuty.has(e.id)
          ? "on_duty"
          : rec?.status || "absent",
        firstIn: rec?.firstIn ?? null,
        lastOut: rec?.lastOut ?? null,
        workingHours: rec?.workingHours ?? "0.00",
        isEarlyDeparture: Boolean(rec?.isEarlyDeparture),
        isMissingPunch: Boolean(rec?.isMissingPunch),
        notes: rec?.notes ?? null,
      };
    });

    res.json({
      date: targetDate,
      month: monthPrefix,
      monthTotalRecords: monthRows.length,
      summary: {
        present: daily.filter((d) => d.status === "present" || d.status === "half_day").length,
        absent: daily.filter((d) => d.status === "absent").length,
        late: daily.filter((d) => d.status === "late").length,
        earlyDeparture: daily.filter((d) => d.isEarlyDeparture).length,
        missingPunch: daily.filter((d) => d.isMissingPunch).length,
        wfh: daily.filter((d) => d.status === "wfh").length,
        onDuty: daily.filter((d) => d.status === "on_duty").length,
      },
      daily,
      regularizations: regRows.map((r) => ({
        ...r,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        employeeCode: meta.empMap.get(r.employeeId)?.employeeCode ?? "",
      })),
      extraRequests: extraRows.map((r) => ({
        ...r,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        employeeCode: meta.empMap.get(r.employeeId)?.employeeCode ?? "",
      })),
    });
  } catch (err) {
    console.error("MSS attendance error:", err);
    res.status(500).json({ error: "Failed to load team attendance" });
  }
});

router.post("/attendance/regularizations/:id/review", async (req: AuthRequest, res) => {
  try {
    const regId = parsePositiveInt(req.params.id);
    if (!regId) return res.status(400).json({ error: "Invalid regularization ID" });
    const schema = z.object({
      decision: z.enum(["approved", "rejected"]),
      reviewNotes: z.string().trim().max(800).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Decision must be approved or rejected" });
    if (parsed.data.decision === "rejected" && (parsed.data.reviewNotes || "").length < 3) {
      return res.status(400).json({ error: "Please provide a rejection reason (at least 3 characters)." });
    }

    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const [existing] = await db
      .select()
      .from(attendanceRegularizations)
      .where(and(eq(attendanceRegularizations.id, regId), eq(attendanceRegularizations.tenantId, tid)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Regularization request not found" });
    if (!assertEmployeeInScope(scope, existing.employeeId)) {
      return res.status(403).json({ error: "Forbidden: Employee is outside your reporting scope." });
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(attendanceRegularizations)
        .set({
          status: parsed.data.decision,
          reviewedBy: req.auth!.userId,
          reviewedAt: new Date(),
          reviewNotes: parsed.data.reviewNotes || null,
        })
        .where(
          and(
            eq(attendanceRegularizations.id, regId),
            eq(attendanceRegularizations.tenantId, tid),
            eq(attendanceRegularizations.status, "pending")
          )
        )
        .returning();
      if (!row) return null;

      if (parsed.data.decision === "approved") {
        const hours = computeWorkingHours(row.requestedIn, row.requestedOut, 60);
        const [att] = await tx
          .select()
          .from(attendanceRecords)
          .where(
            and(
              eq(attendanceRecords.tenantId, tid),
              eq(attendanceRecords.employeeId, row.employeeId),
              eq(attendanceRecords.attendanceDate, row.attendanceDate)
            )
          )
          .limit(1);
        if (att) {
          await tx
            .update(attendanceRecords)
            .set({
              status: "present",
              firstIn: row.requestedIn,
              lastOut: row.requestedOut,
              workingHours: hours,
              isMissingPunch: false,
              notes: `Regularized by manager: ${row.reason}`,
            })
            .where(eq(attendanceRecords.id, att.id));
        } else {
          await tx.insert(attendanceRecords).values({
            tenantId: tid,
            employeeId: row.employeeId,
            attendanceDate: row.attendanceDate,
            status: "present",
            firstIn: row.requestedIn,
            lastOut: row.requestedOut,
            workingHours: hours,
            source: "manual",
            notes: `Regularized by manager: ${row.reason}`,
          });
        }
      }
      return row;
    });

    if (!updated) return res.status(409).json({ error: "Regularization request was already processed." });

    const [emp] = await db.select({ userId: employees.userId }).from(employees).where(eq(employees.id, updated.employeeId)).limit(1);
    if (emp?.userId) {
      await createAndEmitNotification({
        tenantId: tid,
        userId: emp.userId,
        title: `Attendance regularization ${parsed.data.decision}`,
        message: `Your attendance request for ${updated.attendanceDate} was ${parsed.data.decision}.`,
        category: "attendance",
        linkPath: "#workspace",
      });
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: `attendance.regularization_${parsed.data.decision}`,
      resourceType: "attendance_regularization",
      resourceId: updated.id,
      details: { employeeId: updated.employeeId, date: updated.attendanceDate, source: "mss" },
      ipAddress: req.ip,
    });

    res.json({ regularization: updated });
  } catch (err) {
    console.error("MSS review regularization error:", err);
    res.status(500).json({ error: "Failed to review regularization" });
  }
});

router.post("/attendance/extras/:id/review", async (req: AuthRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request ID" });
    const schema = z.object({
      decision: z.enum(["approved", "rejected"]),
      reviewNotes: z.string().trim().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid decision" });

    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const [existing] = await db
      .select()
      .from(essAttendanceRequests)
      .where(and(eq(essAttendanceRequests.id, id), eq(essAttendanceRequests.tenantId, tid)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Request not found" });
    if (!assertEmployeeInScope(scope, existing.employeeId)) {
      return res.status(403).json({ error: "Forbidden: Employee is outside your reporting scope." });
    }

    const [updated] = await db
      .update(essAttendanceRequests)
      .set({
        status: parsed.data.decision,
        reviewedBy: req.auth!.userId,
        reviewedAt: new Date(),
        reviewNotes: parsed.data.reviewNotes || null,
      })
      .where(and(eq(essAttendanceRequests.id, id), eq(essAttendanceRequests.status, "pending")))
      .returning();
    if (!updated) return res.status(409).json({ error: "Request already processed." });

    const [emp] = await db.select({ userId: employees.userId }).from(employees).where(eq(employees.id, updated.employeeId)).limit(1);
    if (emp?.userId) {
      await createAndEmitNotification({
        tenantId: tid,
        userId: emp.userId,
        title: `${updated.requestType.replace("_", " ").toUpperCase()} request ${parsed.data.decision}`,
        message: `Your request (${updated.startDate} to ${updated.endDate}) was ${parsed.data.decision}.`,
        category: "attendance",
        linkPath: "#workspace",
      });
    }

    res.json({ request: updated });
  } catch (err) {
    console.error("MSS extra attendance review error:", err);
    res.status(500).json({ error: "Failed to review request" });
  }
});

// ============================================================================
// 4. TEAM LEAVE MANAGEMENT (WITH OVERLAP WARNINGS & AVAILABILITY %)
// ============================================================================
router.get("/leaves", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const meta = await loadTenantMeta(tid);
    const teamEmps = meta.empList.filter((e) => scope.allowedEmployeeIds.has(e.id));
    const teamIds = teamEmps.map((e) => e.id);
    if (teamIds.length === 0) {
      return res.json({ requests: [], balances: [], teamSize: 0 });
    }

    const [reqRows, balRows] = await Promise.all([
      db
        .select()
        .from(leaveRequests)
        .where(and(eq(leaveRequests.tenantId, tid), inArray(leaveRequests.employeeId, teamIds)))
        .orderBy(desc(leaveRequests.createdAt)),
      db
        .select()
        .from(leaveBalances)
        .where(and(eq(leaveBalances.tenantId, tid), inArray(leaveBalances.employeeId, teamIds))),
    ]);

    const balMap = new Map<string, number>();
    for (const b of balRows) {
      const avail = Math.max(0, Number(b.allocated) + Number(b.carriedForward) - Number(b.used) - Number(b.pending));
      balMap.set(`${b.employeeId}:${b.leaveTypeId}`, Number(avail.toFixed(1)));
    }

    const activeTeamSize = Math.max(
      1,
      teamEmps.filter((e) => e.employmentStatus === "active" || e.employmentStatus === "probation").length
    );

    const enrichedRequests = reqRows.map((r) => {
      const overlappingMembers = reqRows
        .filter(
          (other) =>
            other.id !== r.id &&
            other.employeeId !== r.employeeId &&
            (other.status === "approved" || other.status === "pending") &&
            datesOverlap(r.startDate, r.endDate, other.startDate, other.endDate)
        )
        .map((other) => ({
          employeeId: other.employeeId,
          employeeName: meta.empMap.get(other.employeeId)?.fullName ?? "Teammate",
          status: other.status,
          startDate: other.startDate,
          endDate: other.endDate,
        }));

      const uniqueOverlapEmpCount = new Set(overlappingMembers.map((m) => m.employeeId)).size;
      const teamAvailabilityPct = Math.max(
        0,
        Math.round(((activeTeamSize - uniqueOverlapEmpCount - 1) / activeTeamSize) * 100)
      );

      return {
        ...r,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        employeeCode: meta.empMap.get(r.employeeId)?.employeeCode ?? "",
        avatarUrl: meta.empMap.get(r.employeeId)?.avatarUrl ?? null,
        departmentName: meta.empMap.get(r.employeeId)?.departmentId
          ? meta.deptMap.get(meta.empMap.get(r.employeeId)!.departmentId!) ?? "—"
          : "—",
        leaveTypeName: meta.ltMap.get(r.leaveTypeId)?.name ?? "Leave",
        leaveTypeCode: meta.ltMap.get(r.leaveTypeId)?.code ?? "LV",
        availableBalance: balMap.get(`${r.employeeId}:${r.leaveTypeId}`) ?? 0,
        overlappingMembers,
        overlapCount: uniqueOverlapEmpCount,
        teamAvailabilityPct,
      };
    });

    res.json({
      teamSize: activeTeamSize,
      requests: enrichedRequests,
      balances: balRows.map((b) => ({
        ...b,
        employeeName: meta.empMap.get(b.employeeId)?.fullName ?? "Employee",
        leaveTypeName: meta.ltMap.get(b.leaveTypeId)?.name ?? "Leave",
        available: Math.max(0, Number(b.allocated) + Number(b.carriedForward) - Number(b.used) - Number(b.pending)).toFixed(1),
      })),
    });
  } catch (err) {
    console.error("MSS leaves load error:", err);
    res.status(500).json({ error: "Failed to load team leave data" });
  }
});

router.post("/leaves/:id/review", async (req: AuthRequest, res) => {
  try {
    const reqId = parsePositiveInt(req.params.id);
    if (!reqId) return res.status(400).json({ error: "Invalid leave request ID" });
    const schema = z.object({
      decision: z.enum(["approved", "rejected"]),
      reviewNotes: z.string().trim().max(1000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Decision must be approved or rejected" });
    if (parsed.data.decision === "rejected" && (parsed.data.reviewNotes || "").length < 3) {
      return res.status(400).json({ error: "Please provide a rejection reason (at least 3 characters)." });
    }

    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const [existing] = await db
      .select()
      .from(leaveRequests)
      .where(and(eq(leaveRequests.id, reqId), eq(leaveRequests.tenantId, tid)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Leave request not found" });
    if (!assertEmployeeInScope(scope, existing.employeeId)) {
      return res.status(403).json({ error: "Forbidden: Employee is outside your reporting scope." });
    }

    const days = Number(existing.totalDays);
    const year = new Date(`${existing.startDate}T00:00:00Z`).getUTCFullYear();

    const updated = await db.transaction(async (tx) => {
      const [nextRow] = await tx
        .update(leaveRequests)
        .set({
          status: parsed.data.decision,
          reviewedBy: req.auth!.userId,
          reviewedAt: new Date(),
          reviewNotes: parsed.data.reviewNotes || null,
        })
        .where(
          and(
            eq(leaveRequests.id, reqId),
            eq(leaveRequests.tenantId, tid),
            eq(leaveRequests.status, "pending")
          )
        )
        .returning();
      if (!nextRow) return null;

      const [bal] = await tx
        .select()
        .from(leaveBalances)
        .where(
          and(
            eq(leaveBalances.tenantId, tid),
            eq(leaveBalances.employeeId, existing.employeeId),
            eq(leaveBalances.leaveTypeId, existing.leaveTypeId),
            eq(leaveBalances.year, year)
          )
        )
        .limit(1);
      if (bal) {
        const nextPending = Math.max(0, Number(bal.pending) - days);
        const nextUsed = parsed.data.decision === "approved" ? Number(bal.used) + days : Number(bal.used);
        await tx
          .update(leaveBalances)
          .set({ pending: nextPending.toFixed(1), used: nextUsed.toFixed(1) })
          .where(eq(leaveBalances.id, bal.id));
      }
      return nextRow;
    });

    if (!updated) return res.status(409).json({ error: "Leave request has already been processed." });

    const [emp] = await db.select({ userId: employees.userId }).from(employees).where(eq(employees.id, updated.employeeId)).limit(1);
    if (emp?.userId) {
      await createAndEmitNotification({
        tenantId: tid,
        userId: emp.userId,
        title: `Leave request ${parsed.data.decision}`,
        message: `Your leave (${updated.startDate} to ${updated.endDate}) was ${parsed.data.decision}.`,
        category: "leave",
        linkPath: "#workspace",
      });
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: `leave.request_${parsed.data.decision}`,
      resourceType: "leave_request",
      resourceId: updated.id,
      details: { employeeId: updated.employeeId, startDate: updated.startDate, endDate: updated.endDate, source: "mss" },
      ipAddress: req.ip,
    });

    res.json({ request: updated });
  } catch (err) {
    console.error("MSS leave review error:", err);
    res.status(500).json({ error: "Failed to review leave request" });
  }
});

// ============================================================================
// 5. TEAM PROJECTS & RESOURCE AVAILABILITY
// ============================================================================
router.get("/projects", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const meta = await loadTenantMeta(tid);
    const teamEmps = meta.empList.filter((e) => scope.allowedEmployeeIds.has(e.id));
    const teamIds = teamEmps.map((e) => e.id);
    const today = new Date().toISOString().slice(0, 10);
    const in30Days = addDaysIso(today, 30);

    const [assignRows, chgRows] = teamIds.length
      ? await Promise.all([
          db
            .select()
            .from(projectAssignments)
            .where(and(eq(projectAssignments.tenantId, tid), inArray(projectAssignments.employeeId, teamIds)))
            .orderBy(desc(projectAssignments.startDate)),
          db
            .select()
            .from(projectChangeRequests)
            .where(and(eq(projectChangeRequests.tenantId, tid), inArray(projectChangeRequests.employeeId, teamIds)))
            .orderBy(desc(projectChangeRequests.createdAt)),
        ])
      : [[], []];

    const allocByEmp = new Map<number, number>();
    const releasingSoon = new Set<number>();
    for (const a of assignRows) {
      if (a.status === "active") {
        allocByEmp.set(a.employeeId, (allocByEmp.get(a.employeeId) ?? 0) + a.allocationPct);
        if (a.expectedEndDate && a.expectedEndDate >= today && a.expectedEndDate <= in30Days) {
          releasingSoon.add(a.employeeId);
        }
      }
    }

    const resourceAvailability = teamEmps.map((e) => {
      const total = allocByEmp.get(e.id) ?? 0;
      const bucket = total === 0 ? "bench" : total < 100 ? "partial" : total === 100 ? "full" : "overallocated";
      return {
        employeeId: e.id,
        fullName: e.fullName,
        employeeCode: e.employeeCode,
        designationTitle: e.designationId ? meta.desigMap.get(e.designationId) ?? "—" : "—",
        totalAllocationPct: total,
        bucket,
        releasingSoon: releasingSoon.has(e.id),
      };
    });

    res.json({
      assignments: assignRows.map((a) => ({
        ...a,
        employeeName: meta.empMap.get(a.employeeId)?.fullName ?? "Employee",
        projectName: meta.projMap.get(a.projectId)?.name ?? "Project",
        projectCode: meta.projMap.get(a.projectId)?.code ?? "—",
        projectStatus: meta.projMap.get(a.projectId)?.status ?? "active",
        projectManagerName: meta.projMap.get(a.projectId)?.projectManagerId
          ? meta.empMap.get(meta.projMap.get(a.projectId)!.projectManagerId!)?.fullName ?? null
          : null,
      })),
      resourceAvailability,
      summary: {
        bench: resourceAvailability.filter((r) => r.bucket === "bench").length,
        partial: resourceAvailability.filter((r) => r.bucket === "partial").length,
        full: resourceAvailability.filter((r) => r.bucket === "full").length,
        overallocated: resourceAvailability.filter((r) => r.bucket === "overallocated").length,
        releasingSoon: releasingSoon.size,
      },
      changeRequests: chgRows.map((r) => ({
        ...r,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        currentProjectName: meta.projMap.get(r.currentProjectId)?.name ?? "Project",
        requestedProjectName: r.requestedProjectId ? meta.projMap.get(r.requestedProjectId)?.name ?? null : null,
      })),
      availableProjects: meta.projList
        .filter((p) => p.status === "active" || p.status === "planned")
        .map((p) => ({ id: p.id, name: p.name, code: p.code, status: p.status })),
      teamEmployees: teamEmps.map((e) => ({ id: e.id, fullName: e.fullName, employeeCode: e.employeeCode })),
      canAssign: canManageProjectsInMss(req.auth!),
      canFinalize: scope.canFinalizeHrApprovals,
    });
  } catch (err) {
    console.error("MSS projects error:", err);
    res.status(500).json({ error: "Failed to load team projects" });
  }
});

// ============================================================================
// 6. ONBOARDING TRACKING & MANAGER CHECKLIST TASKS
// ============================================================================
router.get("/onboarding", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const meta = await loadTenantMeta(tid);
    const teamEmps = meta.empList.filter((e) => scope.allowedEmployeeIds.has(e.id));
    const teamIds = teamEmps.map((e) => e.id);
    if (teamIds.length === 0) return res.json({ members: [] });

    const records = await db
      .select()
      .from(onboardingRecords)
      .where(and(eq(onboardingRecords.tenantId, tid), inArray(onboardingRecords.employeeId, teamIds)));
    const recMap = new Map(records.map((r) => [r.employeeId, r]));

    const members = teamEmps
      .map((e) => {
        const rec = recMap.get(e.id);
        const checklist = rec?.checklist ?? [];
        const completed = checklist.filter((c) => c.completed).length;
        const pct = checklist.length ? Math.round((completed / checklist.length) * 100) : 100;
        return {
          employeeId: e.id,
          fullName: e.fullName,
          employeeCode: e.employeeCode,
          avatarUrl: e.avatarUrl,
          dateOfJoining: e.dateOfJoining,
          designationTitle: e.designationId ? meta.desigMap.get(e.designationId) ?? "—" : "—",
          departmentName: e.departmentId ? meta.deptMap.get(e.departmentId) ?? "—" : "—",
          lifecycleStage: rec?.lifecycleStage ?? "active",
          progressPct: pct,
          checklist,
          acknowledgedPolicyCount: rec?.acknowledgedPolicies?.length ?? 0,
        };
      })
      .sort((a, b) => a.progressPct - b.progressPct || b.dateOfJoining.localeCompare(a.dateOfJoining));

    res.json({ members });
  } catch (err) {
    console.error("MSS onboarding error:", err);
    res.status(500).json({ error: "Failed to load onboarding tracker" });
  }
});

router.put("/onboarding/:employeeId/task", async (req: AuthRequest, res) => {
  try {
    const empId = parsePositiveInt(req.params.employeeId);
    if (!empId) return res.status(400).json({ error: "Invalid employee ID" });
    const schema = z.object({
      key: z.string().trim().min(1).max(80),
      completed: z.boolean(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid task payload" });

    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    if (!assertEmployeeInScope(scope, empId)) {
      return res.status(403).json({ error: "Forbidden: Employee is outside your reporting scope." });
    }

    const [existing] = await db
      .select()
      .from(onboardingRecords)
      .where(and(eq(onboardingRecords.tenantId, tid), eq(onboardingRecords.employeeId, empId)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Onboarding record not found" });

    // Managers update completion only — HR-only verification flag remains intact
    const nextChecklist = (existing.checklist || []).map((c) =>
      c.key === parsed.data.key ? { ...c, completed: parsed.data.completed } : c
    );
    const [updated] = await db
      .update(onboardingRecords)
      .set({ checklist: nextChecklist, updatedAt: new Date() })
      .where(eq(onboardingRecords.id, existing.id))
      .returning();

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "mss.onboarding_task_updated",
      resourceType: "onboarding_record",
      resourceId: updated.id,
      details: { employeeId: empId, taskKey: parsed.data.key, completed: parsed.data.completed },
      ipAddress: req.ip,
    });

    res.json({ record: updated });
  } catch (err) {
    console.error("MSS onboarding task error:", err);
    res.status(500).json({ error: "Failed to update onboarding task" });
  }
});

// ============================================================================
// 7. PERFORMANCE MANAGEMENT (GOALS, KPIs & MANAGER REVIEWS — NO HR PRIVATE NOTES)
// ============================================================================
router.get("/performance", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const hrCaller = isHrOnlyRole(req.auth!);
    const meta = await loadTenantMeta(tid);
    const teamEmps = meta.empList.filter((e) => scope.allowedEmployeeIds.has(e.id));
    const teamIds = teamEmps.map((e) => e.id);
    if (teamIds.length === 0) return res.json({ goals: [], reviews: [], trainings: [], teamEmployees: [] });

    const [goals, reviews, trCatalog, trAssigns] = await Promise.all([
      db
        .select()
        .from(performanceGoals)
        .where(and(eq(performanceGoals.tenantId, tid), inArray(performanceGoals.employeeId, teamIds)))
        .orderBy(desc(performanceGoals.updatedAt)),
      db
        .select()
        .from(performanceReviews)
        .where(and(eq(performanceReviews.tenantId, tid), inArray(performanceReviews.employeeId, teamIds)))
        .orderBy(desc(performanceReviews.createdAt)),
      db.select().from(trainings).where(eq(trainings.tenantId, tid)),
      db
        .select()
        .from(trainingAssignments)
        .where(and(eq(trainingAssignments.tenantId, tid), inArray(trainingAssignments.employeeId, teamIds))),
    ]);

    const trMap = new Map(trCatalog.map((t) => [t.id, t]));
    res.json({
      goals: goals.map((g) => ({ ...g, employeeName: meta.empMap.get(g.employeeId)?.fullName ?? "Employee" })),
      reviews: reviews.map((r) => ({
        ...r,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        // Strictly strip confidential HR calibration notes from managers!
        hrPrivateNotes: hrCaller ? r.hrPrivateNotes : undefined,
      })),
      trainings: trAssigns.map((ta) => ({
        ...ta,
        employeeName: meta.empMap.get(ta.employeeId)?.fullName ?? "Employee",
        title: trMap.get(ta.trainingId)?.title ?? "Training",
        category: trMap.get(ta.trainingId)?.category ?? "General",
      })),
      teamEmployees: teamEmps.map((e) => ({ id: e.id, fullName: e.fullName })),
    });
  } catch (err) {
    console.error("MSS performance error:", err);
    res.status(500).json({ error: "Failed to load team performance data" });
  }
});

router.post("/performance/goals", async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      employeeId: z.number().int().positive(),
      title: z.string().trim().min(3).max(160),
      cycle: z.string().trim().max(30).default("2026-Q4"),
      kpiMetric: z.string().trim().max(120).optional(),
      targetValue: z.string().trim().max(80).optional(),
      category: z.enum(["goal", "kpi", "development"]).default("kpi"),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid goal" });

    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    if (!assertEmployeeInScope(scope, parsed.data.employeeId)) {
      return res.status(403).json({ error: "Forbidden: Employee is outside your reporting scope." });
    }

    const [created] = await db
      .insert(performanceGoals)
      .values({
        tenantId: tid,
        employeeId: parsed.data.employeeId,
        title: parsed.data.title,
        cycle: parsed.data.cycle,
        kpiMetric: parsed.data.kpiMetric || null,
        targetValue: parsed.data.targetValue || null,
        category: parsed.data.category,
        dueDate: parsed.data.dueDate || null,
        progressPct: 0,
        status: "active",
        createdBy: req.auth!.userId,
      })
      .returning();

    res.status(201).json({ goal: created });
  } catch (err) {
    console.error("MSS goal assign error:", err);
    res.status(500).json({ error: "Failed to assign goal" });
  }
});

router.post("/performance/reviews/:id/feedback", async (req: AuthRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid review ID" });
    const schema = z.object({
      managerRating: z.number().int().min(1).max(5),
      managerFeedback: z.string().trim().min(5).max(3000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid feedback" });

    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const [existing] = await db
      .select()
      .from(performanceReviews)
      .where(and(eq(performanceReviews.id, id), eq(performanceReviews.tenantId, tid)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Review not found" });
    if (!assertEmployeeInScope(scope, existing.employeeId)) {
      return res.status(403).json({ error: "Forbidden: Employee is outside your reporting scope." });
    }

    const [updated] = await db
      .update(performanceReviews)
      .set({
        managerRating: parsed.data.managerRating,
        managerFeedback: parsed.data.managerFeedback,
        status: "reviewed",
        reviewedBy: req.auth!.userId,
        reviewedAt: new Date(),
      })
      .where(eq(performanceReviews.id, id))
      .returning();

    const hrCaller = isHrOnlyRole(req.auth!);
    res.json({
      review: { ...updated, hrPrivateNotes: hrCaller ? updated.hrPrivateNotes : undefined },
    });
  } catch (err) {
    console.error("MSS performance feedback error:", err);
    res.status(500).json({ error: "Failed to submit manager feedback" });
  }
});

// ============================================================================
// 8. TEAM SHIFT & ROSTER MANAGEMENT
// ============================================================================
router.get("/shifts", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const meta = await loadTenantMeta(tid);
    const teamEmps = meta.empList.filter((e) => scope.allowedEmployeeIds.has(e.id));
    const teamIds = teamEmps.map((e) => e.id);
    const today = new Date().toISOString().slice(0, 10);
    const endRange = addDaysIso(today, 14);

    const [shiftList, rosterRows, changeReqs] = await Promise.all([
      db.select().from(shifts).where(eq(shifts.tenantId, tid)),
      teamIds.length
        ? db
            .select()
            .from(rosterAssignments)
            .where(
              and(
                eq(rosterAssignments.tenantId, tid),
                inArray(rosterAssignments.employeeId, teamIds),
                gte(rosterAssignments.rosterDate, addDaysIso(today, -3)),
                lte(rosterAssignments.rosterDate, endRange)
              )
            )
            .orderBy(rosterAssignments.rosterDate)
        : Promise.resolve([]),
      teamIds.length
        ? db
            .select()
            .from(shiftChangeRequests)
            .where(and(eq(shiftChangeRequests.tenantId, tid), inArray(shiftChangeRequests.employeeId, teamIds)))
            .orderBy(desc(shiftChangeRequests.createdAt))
        : Promise.resolve([]),
    ]);

    const shiftMap = new Map(shiftList.map((s) => [s.id, s]));
    const conflicts = detectShiftConflicts({
      assignments: rosterRows,
      shiftsById: new Map(shiftList.map((s) => [s.id, { startTime: s.startTime, endTime: s.endTime, name: s.name }])),
      minRestHours: 11,
    });

    res.json({
      shifts: shiftList,
      roster: rosterRows.map((r) => ({
        ...r,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        shiftName: shiftMap.get(r.shiftId)?.name ?? "Shift",
        timings: shiftMap.get(r.shiftId)
          ? `${shiftMap.get(r.shiftId)!.startTime}–${shiftMap.get(r.shiftId)!.endTime}`
          : "—",
      })),
      changeRequests: changeReqs.map((r) => ({
        ...r,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        currentShiftName: r.currentShiftId ? shiftMap.get(r.currentShiftId)?.name ?? "Unassigned" : "Unassigned",
        requestedShiftName: shiftMap.get(r.requestedShiftId)?.name ?? "Shift",
      })),
      conflicts: conflicts.map((c) => ({
        ...c,
        employeeName: meta.empMap.get(c.employeeId)?.fullName ?? "Employee",
      })),
      teamEmployees: teamEmps.map((e) => ({ id: e.id, fullName: e.fullName })),
      canAssign: canAssignShifts(req.auth!),
    });
  } catch (err) {
    console.error("MSS shifts error:", err);
    res.status(500).json({ error: "Failed to load team shifts" });
  }
});

router.post("/shifts/assign", async (req: AuthRequest, res) => {
  try {
    if (!canAssignShifts(req.auth!)) {
      return res.status(403).json({ error: "Forbidden: You do not have shift assignment permission." });
    }
    const schema = z.object({
      employeeIds: z.array(z.number().int().positive()).min(1).max(50),
      shiftId: z.number().int().positive(),
      dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1).max(31),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid shift assignment payload" });

    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    for (const empId of parsed.data.employeeIds) {
      if (!assertEmployeeInScope(scope, empId)) {
        return res.status(403).json({ error: "Forbidden: One or more employees are outside your reporting scope." });
      }
    }

    const [shift] = await db
      .select()
      .from(shifts)
      .where(and(eq(shifts.id, parsed.data.shiftId), eq(shifts.tenantId, tid)))
      .limit(1);
    if (!shift) return res.status(404).json({ error: "Shift not found" });

    await db.transaction(async (tx) => {
      await tx
        .delete(rosterAssignments)
        .where(
          and(
            eq(rosterAssignments.tenantId, tid),
            inArray(rosterAssignments.employeeId, parsed.data.employeeIds),
            inArray(rosterAssignments.rosterDate, parsed.data.dates)
          )
        );
      const rows = parsed.data.employeeIds.flatMap((employeeId) =>
        parsed.data.dates.map((rosterDate) => ({
          tenantId: tid,
          employeeId,
          shiftId: shift.id,
          rosterDate,
          status: "scheduled",
        }))
      );
      await tx.insert(rosterAssignments).values(rows);
    });

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "shift.roster_assigned",
      resourceType: "shift",
      resourceId: shift.id,
      details: { count: parsed.data.employeeIds.length, dates: parsed.data.dates.length, source: "mss" },
      ipAddress: req.ip,
    });

    res.status(201).json({ ok: true });
  } catch (err) {
    console.error("MSS shift assign error:", err);
    res.status(500).json({ error: "Failed to assign shift" });
  }
});

router.post("/shifts/change-requests/:id/review", async (req: AuthRequest, res) => {
  try {
    const reqId = parsePositiveInt(req.params.id);
    if (!reqId) return res.status(400).json({ error: "Invalid request ID" });
    const schema = z.object({
      decision: z.enum(["approved", "rejected"]),
      reviewNotes: z.string().trim().max(800).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid decision" });

    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const [existing] = await db
      .select()
      .from(shiftChangeRequests)
      .where(and(eq(shiftChangeRequests.id, reqId), eq(shiftChangeRequests.tenantId, tid)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Shift change request not found" });
    if (!assertEmployeeInScope(scope, existing.employeeId)) {
      return res.status(403).json({ error: "Forbidden: Employee is outside your reporting scope." });
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(shiftChangeRequests)
        .set({
          status: parsed.data.decision,
          reviewedBy: req.auth!.userId,
          reviewedAt: new Date(),
          reviewNotes: parsed.data.reviewNotes || null,
        })
        .where(
          and(
            eq(shiftChangeRequests.id, reqId),
            eq(shiftChangeRequests.tenantId, tid),
            eq(shiftChangeRequests.status, "pending")
          )
        )
        .returning();
      if (!row) return null;
      if (parsed.data.decision === "approved") {
        await tx
          .delete(rosterAssignments)
          .where(
            and(
              eq(rosterAssignments.tenantId, tid),
              eq(rosterAssignments.employeeId, row.employeeId),
              eq(rosterAssignments.rosterDate, row.effectiveDate)
            )
          );
        await tx.insert(rosterAssignments).values({
          tenantId: tid,
          employeeId: row.employeeId,
          shiftId: row.requestedShiftId,
          rosterDate: row.effectiveDate,
          status: "scheduled",
          notes: "Updated via approved shift change (MSS)",
        });
      }
      return row;
    });

    if (!updated) return res.status(409).json({ error: "Request already processed." });

    const [emp] = await db.select({ userId: employees.userId }).from(employees).where(eq(employees.id, updated.employeeId)).limit(1);
    if (emp?.userId) {
      await createAndEmitNotification({
        tenantId: tid,
        userId: emp.userId,
        title: `Shift change ${parsed.data.decision}`,
        message: `Your shift change for ${updated.effectiveDate} was ${parsed.data.decision}.`,
        category: "shift",
        linkPath: "#workspace",
      });
    }

    res.json({ request: updated });
  } catch (err) {
    console.error("MSS shift review error:", err);
    res.status(500).json({ error: "Failed to review shift request" });
  }
});

// ============================================================================
// 9. CENTRALIZED TEAM REQUESTS & APPROVALS QUEUE
// ============================================================================
router.get("/requests", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const meta = await loadTenantMeta(tid);
    const teamEmps = meta.empList.filter((e) => scope.allowedEmployeeIds.has(e.id));
    const teamIds = teamEmps.map((e) => e.id);
    if (teamIds.length === 0) return res.json({ requests: [], employees: [] });

    const typeFilter = String(req.query.type || "all");
    const statusFilter = String(req.query.status || "all");
    const empFilter = parsePositiveInt(req.query.employeeId);

    const [leaves, regs, extras, shiftsReq, projReq, profReq, docReq, expRows, assetReqs] =
      await Promise.all([
        db.select().from(leaveRequests).where(and(eq(leaveRequests.tenantId, tid), inArray(leaveRequests.employeeId, teamIds))),
        db.select().from(attendanceRegularizations).where(and(eq(attendanceRegularizations.tenantId, tid), inArray(attendanceRegularizations.employeeId, teamIds))),
        db.select().from(essAttendanceRequests).where(and(eq(essAttendanceRequests.tenantId, tid), inArray(essAttendanceRequests.employeeId, teamIds))),
        db.select().from(shiftChangeRequests).where(and(eq(shiftChangeRequests.tenantId, tid), inArray(shiftChangeRequests.employeeId, teamIds))),
        db.select().from(projectChangeRequests).where(and(eq(projectChangeRequests.tenantId, tid), inArray(projectChangeRequests.employeeId, teamIds))),
        db.select().from(profileChangeRequests).where(and(eq(profileChangeRequests.tenantId, tid), inArray(profileChangeRequests.employeeId, teamIds))),
        db.select().from(documentRequests).where(and(eq(documentRequests.tenantId, tid), inArray(documentRequests.employeeId, teamIds))),
        db.select().from(expenses).where(and(eq(expenses.tenantId, tid), inArray(expenses.employeeId, teamIds))),
        db.select().from(assetRequests).where(and(eq(assetRequests.tenantId, tid), inArray(assetRequests.employeeId, teamIds))),
      ]);

    const items: Array<{
      uid: string;
      id: number;
      type: string;
      label: string;
      employeeId: number;
      employeeName: string;
      submittedAt: string;
      details: string;
      status: string;
      canAct: boolean;
      canForwardHr: boolean;
    }> = [];

    const push = (row: typeof items[number]) => items.push(row);

    for (const r of leaves) {
      push({
        uid: `leave-${r.id}`,
        id: r.id,
        type: "leave",
        label: "Leave Request",
        employeeId: r.employeeId,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        submittedAt: String(r.createdAt),
        details: `${meta.ltMap.get(r.leaveTypeId)?.name ?? "Leave"}: ${r.startDate} to ${r.endDate} (${r.totalDays}d) — ${r.reason}`,
        status: r.status,
        canAct: r.status === "pending",
        canForwardHr: r.status === "pending",
      });
    }
    for (const r of regs) {
      push({
        uid: `reg-${r.id}`,
        id: r.id,
        type: "regularization",
        label: "Attendance Regularization",
        employeeId: r.employeeId,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        submittedAt: String(r.createdAt),
        details: `${r.attendanceDate} (${r.requestedIn}–${r.requestedOut}) — ${r.reason}`,
        status: r.status,
        canAct: r.status === "pending",
        canForwardHr: r.status === "pending",
      });
    }
    for (const r of extras) {
      push({
        uid: `extra-${r.id}`,
        id: r.id,
        type: "attendance_extra",
        label: r.requestType.replace("_", " ").toUpperCase(),
        employeeId: r.employeeId,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        submittedAt: String(r.createdAt),
        details: `${r.startDate} to ${r.endDate} — ${r.reason}`,
        status: r.status,
        canAct: r.status === "pending",
        canForwardHr: false,
      });
    }
    for (const r of shiftsReq) {
      push({
        uid: `shift-${r.id}`,
        id: r.id,
        type: "shift_change",
        label: "Shift Change",
        employeeId: r.employeeId,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        submittedAt: String(r.createdAt),
        details: `Effective ${r.effectiveDate} — ${r.reason}`,
        status: r.status,
        canAct: r.status === "pending",
        canForwardHr: false,
      });
    }
    for (const r of projReq) {
      push({
        uid: `project-${r.id}`,
        id: r.id,
        type: "project_change",
        label: "Project Change",
        employeeId: r.employeeId,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        submittedAt: String(r.createdAt),
        details: `${meta.projMap.get(r.currentProjectId)?.name ?? "Project"} → ${r.requestedProjectId ? meta.projMap.get(r.requestedProjectId)?.name ?? "Project" : "Release"} — ${r.reason}`,
        status: r.status,
        canAct: r.status === "pending" || (scope.canFinalizeHrApprovals && r.status === "pm_approved"),
        canForwardHr: r.status === "pending",
      });
    }
    for (const r of profReq) {
      push({
        uid: `profile-${r.id}`,
        id: r.id,
        type: "profile_change",
        label: "Profile Change",
        employeeId: r.employeeId,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        submittedAt: String(r.createdAt),
        details: `Section: ${r.section} — ${r.reason}`,
        status: r.status,
        canAct: false,
        canForwardHr: r.status === "pending",
      });
    }
    for (const r of docReq) {
      push({
        uid: `doc-${r.id}`,
        id: r.id,
        type: "document",
        label: "Document Request",
        employeeId: r.employeeId,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        submittedAt: String(r.createdAt),
        details: `${r.documentType} — ${r.purpose}`,
        status: r.status,
        canAct: false,
        canForwardHr: r.status === "pending",
      });
    }
    for (const r of expRows) {
      push({
        uid: `expense-${r.id}`,
        id: r.id,
        type: "expense",
        label: "Expense Claim",
        employeeId: r.employeeId,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        submittedAt: String(r.createdAt),
        details: `${r.title} (${r.currency} ${r.amount}) — ${r.category}`,
        status: r.status,
        canAct: r.status === "pending",
        canForwardHr: false,
      });
    }
    for (const r of assetReqs) {
      push({
        uid: `asset-${r.id}`,
        id: r.id,
        type: "asset",
        label: `Asset ${r.requestType.replace("_", " ")}`,
        employeeId: r.employeeId,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
        submittedAt: String(r.createdAt),
        details: r.description,
        status: r.status,
        canAct: false,
        canForwardHr: r.status === "pending",
      });
    }

    let filtered = items;
    if (typeFilter !== "all") filtered = filtered.filter((i) => i.type === typeFilter);
    if (statusFilter !== "all") filtered = filtered.filter((i) => i.status === statusFilter);
    if (empFilter) filtered = filtered.filter((i) => i.employeeId === empFilter);
    filtered.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

    res.json({
      requests: filtered,
      employees: teamEmps.map((e) => ({ id: e.id, fullName: e.fullName })),
    });
  } catch (err) {
    console.error("MSS requests error:", err);
    res.status(500).json({ error: "Failed to load team requests" });
  }
});

router.post("/requests/forward", async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      type: z.string().trim().min(2).max(40),
      id: z.number().int().positive(),
      employeeId: z.number().int().positive(),
      remarks: z.string().trim().min(3).max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Please provide forwarding remarks." });

    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    if (!assertEmployeeInScope(scope, parsed.data.employeeId)) {
      return res.status(403).json({ error: "Forbidden: Employee is outside your reporting scope." });
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "mss.request_forwarded_to_hr",
      resourceType: parsed.data.type,
      resourceId: parsed.data.id,
      details: { employeeId: parsed.data.employeeId, remarks: parsed.data.remarks },
      ipAddress: req.ip,
    });

    res.json({ ok: true, message: "Request forwarded to HR with your remarks." });
  } catch (err) {
    console.error("MSS forward error:", err);
    res.status(500).json({ error: "Failed to forward request" });
  }
});

// ============================================================================
// 10. TEAM ASSETS & EXPENSES
// ============================================================================
router.get("/assets-expenses", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const meta = await loadTenantMeta(tid);
    const teamIds = meta.empList.filter((e) => scope.allowedEmployeeIds.has(e.id)).map((e) => e.id);
    if (teamIds.length === 0) return res.json({ assets: [], assetRequests: [], expenses: [] });

    const [assetRows, assetReqRows, expRows] = await Promise.all([
      db.select().from(assets).where(and(eq(assets.tenantId, tid), inArray(assets.assignedEmployeeId, teamIds))),
      db.select().from(assetRequests).where(and(eq(assetRequests.tenantId, tid), inArray(assetRequests.employeeId, teamIds))).orderBy(desc(assetRequests.createdAt)),
      db.select().from(expenses).where(and(eq(expenses.tenantId, tid), inArray(expenses.employeeId, teamIds))).orderBy(desc(expenses.createdAt)),
    ]);

    res.json({
      assets: assetRows.map((a) => ({
        ...a,
        employeeName: a.assignedEmployeeId ? meta.empMap.get(a.assignedEmployeeId)?.fullName ?? "Employee" : null,
      })),
      assetRequests: assetReqRows.map((r) => ({
        ...r,
        employeeName: meta.empMap.get(r.employeeId)?.fullName ?? "Employee",
      })),
      expenses: expRows.map((e) => ({
        ...e,
        employeeName: meta.empMap.get(e.employeeId)?.fullName ?? "Employee",
      })),
    });
  } catch (err) {
    console.error("MSS assets/expenses error:", err);
    res.status(500).json({ error: "Failed to load team assets and expenses" });
  }
});

router.post("/expenses/:id/review", async (req: AuthRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid expense ID" });
    const schema = z.object({
      status: z.enum(["approved", "rejected"]),
      rejectionReason: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid decision" });

    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const [existing] = await db.select().from(expenses).where(and(eq(expenses.id, id), eq(expenses.tenantId, tid))).limit(1);
    if (!existing) return res.status(404).json({ error: "Expense claim not found" });
    if (!assertEmployeeInScope(scope, existing.employeeId)) {
      return res.status(403).json({ error: "Forbidden: Employee is outside your reporting scope." });
    }

    const [updated] = await db
      .update(expenses)
      .set({
        status: parsed.data.status,
        rejectionReason: parsed.data.status === "rejected" ? parsed.data.rejectionReason || null : null,
        reviewedBy: req.auth!.userId,
        reviewedAt: new Date(),
      })
      .where(and(eq(expenses.id, id), eq(expenses.status, "pending")))
      .returning();
    if (!updated) return res.status(409).json({ error: "Expense claim already processed." });

    const [emp] = await db.select({ userId: employees.userId }).from(employees).where(eq(employees.id, updated.employeeId)).limit(1);
    if (emp?.userId) {
      await createAndEmitNotification({
        tenantId: tid,
        userId: emp.userId,
        title: `Expense claim ${parsed.data.status}`,
        message: `Your expense "${updated.title}" was ${parsed.data.status}.`,
        category: "approval",
        linkPath: "#workspace",
      });
    }

    res.json({ expense: updated });
  } catch (err) {
    console.error("MSS expense review error:", err);
    res.status(500).json({ error: "Failed to review expense claim" });
  }
});

// ============================================================================
// 11. TEAM COMMUNICATION & RECOGNITION (AUTO-SCOPED TO AUTHORIZED TEAM)
// ============================================================================
router.get("/communication", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const meta = await loadTenantMeta(tid);
    const today = new Date().toISOString().slice(0, 10);
    const teamEmps = meta.empList.filter((e) => scope.allowedEmployeeIds.has(e.id));

    const annList = await db
      .select()
      .from(announcements)
      .where(eq(announcements.tenantId, tid))
      .orderBy(desc(announcements.createdAt))
      .limit(20);

    const celebrations: Array<{ employeeId: number; fullName: string; type: "birthday" | "anniversary"; date: string; years: number; daysAway: number }> = [];
    for (const e of teamEmps) {
      const b = upcomingAnnualDates(e.dob, today, 30);
      if (b) celebrations.push({ employeeId: e.id, fullName: e.fullName, type: "birthday", date: b.date, years: b.years, daysAway: b.daysAway });
      const a = upcomingAnnualDates(e.dateOfJoining, today, 30);
      if (a && a.years >= 1) celebrations.push({ employeeId: e.id, fullName: e.fullName, type: "anniversary", date: a.date, years: a.years, daysAway: a.daysAway });
    }
    celebrations.sort((x, y) => x.daysAway - y.daysAway);

    res.json({
      announcements: annList,
      celebrations,
      teamEmployees: teamEmps.map((e) => ({ id: e.id, fullName: e.fullName })),
    });
  } catch (err) {
    console.error("MSS communication error:", err);
    res.status(500).json({ error: "Failed to load team communication" });
  }
});

router.post("/communication/announce", async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      title: z.string().trim().min(3).max(160),
      content: z.string().trim().min(5).max(2000),
      targetEmployeeIds: z.array(z.number().int().positive()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid announcement" });

    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    if (scope.allowedEmployeeIds.size === 0) {
      return res.status(403).json({ error: "No authorized team members to message." });
    }

    const targets = parsed.data.targetEmployeeIds?.length
      ? parsed.data.targetEmployeeIds.filter((id) => scope.allowedEmployeeIds.has(id))
      : Array.from(scope.allowedEmployeeIds);

    if (targets.length === 0) {
      return res.status(403).json({ error: "Selected employees are outside your reporting scope." });
    }

    const [created] = await db
      .insert(announcements)
      .values({
        tenantId: tid,
        title: parsed.data.title,
        content: parsed.data.content,
        audienceType: "employees",
        targetEmployeeIds: targets,
        createdBy: req.auth!.userId,
      })
      .returning();

    const targetUsers = await db
      .select({ userId: employees.userId })
      .from(employees)
      .where(and(eq(employees.tenantId, tid), inArray(employees.id, targets)));
    for (const u of targetUsers) {
      if (u.userId) {
        await createAndEmitNotification({
          tenantId: tid,
          userId: u.userId,
          title: parsed.data.title,
          message: parsed.data.content.slice(0, 180),
          category: "announcement",
          linkPath: "#workspace",
        });
      }
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "mss.team_announcement_sent",
      resourceType: "announcement",
      resourceId: created.id,
      details: { targetCount: targets.length },
      ipAddress: req.ip,
    });

    res.status(201).json({ announcement: created });
  } catch (err) {
    console.error("MSS announce error:", err);
    res.status(500).json({ error: "Failed to send team update" });
  }
});

// ============================================================================
// 12. SCOPED TEAM REPORTS & CSV EXPORT
// ============================================================================
router.get("/reports", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const today = new Date().toISOString().slice(0, 10);
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.startDate || ""))
      ? String(req.query.startDate)
      : addDaysIso(today, -30);
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.endDate || ""))
      ? String(req.query.endDate)
      : today;

    const meta = await loadTenantMeta(tid);
    const teamEmps = meta.empList.filter((e) => scope.allowedEmployeeIds.has(e.id));
    const teamIds = teamEmps.map((e) => e.id);
    if (teamIds.length === 0) {
      return res.json({ startDate, endDate, metrics: { headcount: 0, activeCount: 0, newJoiners: 0, attritionCount: 0, attendanceRatePct: 0, totalLeaveDays: 0, avgAllocationPct: 0, benchCount: 0, avgRating: 0, trainingCompletionPct: 0, overtimeHours: 0 }, breakdown: [] });
    }

    const [attRows, leaveRows, projRows, revRows, trRows] = await Promise.all([
      db.select().from(attendanceRecords).where(and(eq(attendanceRecords.tenantId, tid), inArray(attendanceRecords.employeeId, teamIds), gte(attendanceRecords.attendanceDate, startDate), lte(attendanceRecords.attendanceDate, endDate))),
      db.select().from(leaveRequests).where(and(eq(leaveRequests.tenantId, tid), inArray(leaveRequests.employeeId, teamIds), eq(leaveRequests.status, "approved"), gte(leaveRequests.startDate, startDate), lte(leaveRequests.startDate, endDate))),
      db.select().from(projectAssignments).where(and(eq(projectAssignments.tenantId, tid), inArray(projectAssignments.employeeId, teamIds), eq(projectAssignments.status, "active"))),
      db.select({ managerRating: performanceReviews.managerRating }).from(performanceReviews).where(and(eq(performanceReviews.tenantId, tid), inArray(performanceReviews.employeeId, teamIds))),
      db.select({ status: trainingAssignments.status }).from(trainingAssignments).where(and(eq(trainingAssignments.tenantId, tid), inArray(trainingAssignments.employeeId, teamIds))),
    ]);

    const presentRecords = attRows.filter((a) => ["present", "late", "half_day"].includes(a.status)).length;
    const attendanceRatePct = attRows.length ? Math.round((presentRecords / attRows.length) * 100) : 0;
    const overtimeHours = attRows.reduce((s, a) => s + Math.max(0, Number(a.workingHours || 0) - 8), 0);
    const totalLeaveDays = leaveRows.reduce((s, l) => s + Number(l.totalDays || 0), 0);

    const allocByEmp = new Map<number, number>();
    for (const p of projRows) allocByEmp.set(p.employeeId, (allocByEmp.get(p.employeeId) ?? 0) + p.allocationPct);
    const totalAlloc = teamEmps.reduce((s, e) => s + (allocByEmp.get(e.id) ?? 0), 0);
    const avgAllocationPct = Math.round(totalAlloc / teamEmps.length);
    const benchCount = teamEmps.filter((e) => (allocByEmp.get(e.id) ?? 0) === 0).length;

    const rated = revRows.filter((r) => typeof r.managerRating === "number").map((r) => r.managerRating!);
    const avgRating = rated.length ? Number((rated.reduce((s, n) => s + n, 0) / rated.length).toFixed(2)) : 0;
    const trDone = trRows.filter((t) => t.status === "completed").length;
    const trainingCompletionPct = trRows.length ? Math.round((trDone / trRows.length) * 100) : 0;

    const breakdown = teamEmps.map((e) => {
      const empAtt = attRows.filter((a) => a.employeeId === e.id);
      const empLeave = leaveRows.filter((l) => l.employeeId === e.id).reduce((s, l) => s + Number(l.totalDays || 0), 0);
      return {
        employeeId: e.id,
        employeeCode: e.employeeCode,
        fullName: e.fullName,
        departmentName: e.departmentId ? meta.deptMap.get(e.departmentId) ?? "—" : "—",
        presentDays: empAtt.filter((a) => ["present", "late", "half_day"].includes(a.status)).length,
        hoursWorked: empAtt.reduce((s, a) => s + Number(a.workingHours || 0), 0).toFixed(1),
        leaveDays: empLeave,
        allocationPct: allocByEmp.get(e.id) ?? 0,
      };
    });

    res.json({
      startDate,
      endDate,
      metrics: {
        headcount: teamEmps.length,
        activeCount: teamEmps.filter((e) => e.employmentStatus === "active" || e.employmentStatus === "probation").length,
        newJoiners: teamEmps.filter((e) => e.dateOfJoining >= startDate && e.dateOfJoining <= endDate).length,
        attritionCount: teamEmps.filter((e) => e.employmentStatus === "resigned" || e.employmentStatus === "terminated").length,
        attendanceRatePct,
        totalLeaveDays,
        avgAllocationPct,
        benchCount,
        avgRating,
        trainingCompletionPct,
        overtimeHours: Number(overtimeHours.toFixed(1)),
      },
      breakdown,
    });
  } catch (err) {
    console.error("MSS reports error:", err);
    res.status(500).json({ error: "Failed to load team reports" });
  }
});

router.get("/reports/export", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const scope = await resolveTeamScope(req.auth!);
    const meta = await loadTenantMeta(tid);
    const teamEmps = meta.empList.filter((e) => scope.allowedEmployeeIds.has(e.id));
    const teamIds = teamEmps.map((e) => e.id);
    const projRows = teamIds.length
      ? await db.select().from(projectAssignments).where(and(eq(projectAssignments.tenantId, tid), inArray(projectAssignments.employeeId, teamIds), eq(projectAssignments.status, "active")))
      : [];
    const allocMap = new Map<number, number>();
    for (const p of projRows) allocMap.set(p.employeeId, (allocMap.get(p.employeeId) ?? 0) + p.allocationPct);

    const header = ["Employee Code", "Full Name", "Department", "Designation", "Relation", "Status", "Allocation %"];
    const lines = [header.map(csvCell).join(",")];
    for (const e of teamEmps) {
      lines.push(
        [
          e.employeeCode,
          e.fullName,
          e.departmentId ? meta.deptMap.get(e.departmentId) ?? "—" : "—",
          e.designationId ? meta.desigMap.get(e.designationId) ?? "—" : "—",
          scope.relationshipMap.get(e.id) ?? "managed",
          e.employmentStatus,
          allocMap.get(e.id) ?? 0,
        ]
          .map(csvCell)
          .join(",")
      );
    }

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="team-report-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(lines.join("\n"));
  } catch (err) {
    console.error("MSS export error:", err);
    res.status(500).json({ error: "Failed to export team report" });
  }
});

// Explicit permission check export helper for leave/attendance/shift routes if needed
export { requirePermission };
export default router;
