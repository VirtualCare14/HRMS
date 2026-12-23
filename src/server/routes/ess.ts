import { Router } from "express";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  announcements,
  assetRequests,
  assets,
  attendanceRecords,
  branches,
  departments,
  designations,
  documentRequests,
  employeeDocuments,
  employeeExtendedProfiles,
  employees,
  essAttendanceRequests,
  exitRequests,
  expenses,
  helpdeskComments,
  helpdeskTickets,
  holidays,
  leaveBalances,
  leaveTypes,
  notifications,
  onboardingRecords,
  performanceGoals,
  performanceReviews,
  profileChangeRequests,
  projectAssignments,
  projects,
  trainingAssignments,
  trainings,
} from "../../db/schema.ts";
import { type AuthRequest, requireAuth } from "../middleware/auth.ts";
import { createAndEmitNotification, recordAuditLog } from "../services/realtime.ts";
import { parsePositiveInt } from "../services/domainLogic.ts";

const router = Router();
router.use(requireAuth);

function isHrOrAdmin(auth: NonNullable<AuthRequest["auth"]>): boolean {
  if (auth.isPlatformAdmin) return true;
  return ["super_admin", "org_owner", "org_admin", "hr_admin", "hr_executive", "branch_manager"].includes(auth.roleSlug);
}

function isManagerOrAbove(auth: NonNullable<AuthRequest["auth"]>): boolean {
  if (isHrOrAdmin(auth)) return true;
  return ["department_manager", "reporting_manager", "project_manager"].includes(auth.roleSlug);
}

function maskSensitive(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length <= 4) return "••••";
  return `${"•".repeat(Math.min(trimmed.length - 4, 8))}${trimmed.slice(-4)}`;
}

const DEFAULT_ONBOARDING_CHECKLIST = [
  { key: "personal_info", label: "Submit personal, contact & address details", category: "Personal Details", completed: false },
  { key: "emergency_family", label: "Add emergency contact & family details", category: "Personal Details", completed: false },
  { key: "education_exp", label: "Submit education & previous employment", category: "Background", completed: false },
  { key: "identity_docs", label: "Upload PAN / ID proof & photograph", category: "Documents", completed: false },
  { key: "bank_nominee", label: "Submit bank account & nominee details", category: "Bank Details", completed: false },
  { key: "policies_ack", label: "Read & accept company policies & NDA", category: "Policies", completed: false },
  { key: "joining_forms", label: "Complete joining formalities & induction", category: "Joining Formalities", completed: false },
];

const DEFAULT_POLICIES = [
  { key: "code_of_conduct", title: "Code of Conduct & Workplace Ethics" },
  { key: "info_security", title: "Information Security & Data Privacy Policy" },
  { key: "leave_attendance", title: "Leave, Attendance & Work Schedule Policy" },
  { key: "nda_confidentiality", title: "Non-Disclosure & Confidentiality Agreement" },
];

const DEFAULT_EXIT_CHECKLIST = [
  { key: "kt_docs", label: "Prepare knowledge transfer & handover notes", category: "Handover", completed: false },
  { key: "project_handover", label: "Complete active project handover with PM", category: "Handover", completed: false },
  { key: "return_assets", label: "Return laptop, ID card & company assets", category: "Assets", completed: false },
  { key: "exit_interview", label: "Submit exit interview feedback", category: "HR", completed: false },
];

// ============================================================================
// 1. UNIFIED ESS SUMMARY DASHBOARD
// ============================================================================
router.get("/summary", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const userId = req.auth!.userId;
    const today = new Date().toISOString().slice(0, 10);

    const [
      onbRow,
      projAssigns,
      projList,
      myTickets,
      myDocReqs,
      myExpenses,
      myAssets,
      myExits,
      myGoals,
      myTrainings,
      recentNotifs,
      recentAnn,
      holidayList,
      myBalances,
      leaveTypeList,
      todayAtt,
    ] = await Promise.all([
      empId
        ? db.select().from(onboardingRecords).where(and(eq(onboardingRecords.tenantId, tid), eq(onboardingRecords.employeeId, empId))).limit(1)
        : Promise.resolve([]),
      empId
        ? db.select().from(projectAssignments).where(and(eq(projectAssignments.tenantId, tid), eq(projectAssignments.employeeId, empId), eq(projectAssignments.status, "active")))
        : Promise.resolve([]),
      db.select({ id: projects.id, name: projects.name, code: projects.code, status: projects.status }).from(projects).where(eq(projects.tenantId, tid)),
      empId
        ? db.select({ id: helpdeskTickets.id, status: helpdeskTickets.status }).from(helpdeskTickets).where(and(eq(helpdeskTickets.tenantId, tid), eq(helpdeskTickets.employeeId, empId)))
        : Promise.resolve([]),
      empId
        ? db.select({ id: documentRequests.id, status: documentRequests.status }).from(documentRequests).where(and(eq(documentRequests.tenantId, tid), eq(documentRequests.employeeId, empId)))
        : Promise.resolve([]),
      empId
        ? db.select({ id: expenses.id, status: expenses.status }).from(expenses).where(and(eq(expenses.tenantId, tid), eq(expenses.employeeId, empId)))
        : Promise.resolve([]),
      empId
        ? db.select({ id: assets.id, acknowledgedAt: assets.acknowledgedAt }).from(assets).where(and(eq(assets.tenantId, tid), eq(assets.assignedEmployeeId, empId)))
        : Promise.resolve([]),
      empId
        ? db.select({ id: exitRequests.id, status: exitRequests.status }).from(exitRequests).where(and(eq(exitRequests.tenantId, tid), eq(exitRequests.employeeId, empId)))
        : Promise.resolve([]),
      empId
        ? db.select({ id: performanceGoals.id, status: performanceGoals.status }).from(performanceGoals).where(and(eq(performanceGoals.tenantId, tid), eq(performanceGoals.employeeId, empId)))
        : Promise.resolve([]),
      empId
        ? db.select({ id: trainingAssignments.id, status: trainingAssignments.status }).from(trainingAssignments).where(and(eq(trainingAssignments.tenantId, tid), eq(trainingAssignments.employeeId, empId)))
        : Promise.resolve([]),
      db.select().from(notifications).where(and(eq(notifications.tenantId, tid), eq(notifications.userId, userId))).orderBy(desc(notifications.createdAt)).limit(5),
      db.select({ id: announcements.id, title: announcements.title, content: announcements.content, createdAt: announcements.createdAt }).from(announcements).where(eq(announcements.tenantId, tid)).orderBy(desc(announcements.createdAt)).limit(4),
      db.select().from(holidays).where(eq(holidays.tenantId, tid)),
      empId
        ? db.select().from(leaveBalances).where(and(eq(leaveBalances.tenantId, tid), eq(leaveBalances.employeeId, empId)))
        : Promise.resolve([]),
      db.select().from(leaveTypes).where(eq(leaveTypes.tenantId, tid)),
      empId
        ? db.select().from(attendanceRecords).where(and(eq(attendanceRecords.tenantId, tid), eq(attendanceRecords.employeeId, empId), eq(attendanceRecords.attendanceDate, today))).limit(1)
        : Promise.resolve([]),
    ]);

    const projMap = new Map(projList.map((p) => [p.id, p]));
    const onb = onbRow[0] ?? null;
    const checklist = onb?.checklist ?? [];
    const onbDone = checklist.filter((c) => c.completed).length;
    const onbPct = checklist.length > 0 ? Math.round((onbDone / checklist.length) * 100) : 100;

    const pendingTasks =
      checklist.filter((c) => !c.completed).length +
      myAssets.filter((a) => !a.acknowledgedAt).length +
      myTrainings.filter((t) => t.status !== "completed").length +
      myGoals.filter((g) => g.status === "active").length;

    const pendingRequests =
      myTickets.filter((t) => t.status === "open" || t.status === "in_progress" || t.status === "reopened").length +
      myDocReqs.filter((d) => d.status === "pending" || d.status === "processing").length +
      myExpenses.filter((e) => e.status === "pending").length;

    const upcomingHolidays = holidayList
      .filter((h) => h.holidayDate >= today)
      .sort((a, b) => a.holidayDate.localeCompare(b.holidayDate))
      .slice(0, 5);

    const ltMap = new Map(leaveTypeList.map((l) => [l.id, l.name]));
    const leaveSummary = myBalances.map((b) => ({
      leaveTypeName: ltMap.get(b.leaveTypeId) ?? "Leave",
      available: Number(b.allocated) + Number(b.carriedForward) - Number(b.used) - Number(b.pending),
      allocated: Number(b.allocated),
    }));

    res.json({
      lifecycleStage: onb?.lifecycleStage ?? "active",
      onboardingProgressPct: onbPct,
      offerStatus: onb?.offerStatus ?? "accepted",
      activeProjects: projAssigns.map((a) => ({
        id: a.id,
        projectId: a.projectId,
        projectName: projMap.get(a.projectId)?.name ?? "Project",
        projectCode: projMap.get(a.projectId)?.code ?? "—",
        role: a.role,
        allocationPct: a.allocationPct,
        status: a.status,
      })),
      totalActiveAllocation: projAssigns.reduce((s, a) => s + a.allocationPct, 0),
      pendingTasksCount: pendingTasks,
      pendingRequestsCount: pendingRequests,
      openTicketsCount: myTickets.filter((t) => t.status !== "closed" && t.status !== "resolved").length,
      assignedAssetsCount: myAssets.length,
      activeExitStatus: myExits.find((e) => e.status !== "withdrawn" && e.status !== "rejected")?.status ?? null,
      todayAttendance: todayAtt[0] ?? null,
      leaveSummary,
      upcomingHolidays,
      recentNotifications: recentNotifs,
      recentAnnouncements: recentAnn,
    });
  } catch (err) {
    console.error("ESS summary error:", err);
    res.status(500).json({ error: "Failed to load ESS summary" });
  }
});

// ============================================================================
// 2. PRE-ONBOARDING & ONBOARDING
// ============================================================================
router.get("/onboarding", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const hrMode = isHrOrAdmin(req.auth!);
    const targetEmpId =
      hrMode && req.query.employeeId
        ? parsePositiveInt(String(req.query.employeeId))
        : req.auth!.employeeId;

    if (!targetEmpId) {
      return res.json({ record: null, policies: DEFAULT_POLICIES, canVerify: hrMode });
    }

    const [emp] = await db
      .select({
        id: employees.id,
        fullName: employees.fullName,
        employeeCode: employees.employeeCode,
        dateOfJoining: employees.dateOfJoining,
        employmentStatus: employees.employmentStatus,
        departmentId: employees.departmentId,
        designationId: employees.designationId,
        reportingManagerId: employees.reportingManagerId,
      })
      .from(employees)
      .where(and(eq(employees.id, targetEmpId), eq(employees.tenantId, tid)))
      .limit(1);
    if (!emp) return res.status(404).json({ error: "Employee not found" });

    let [rec] = await db
      .select()
      .from(onboardingRecords)
      .where(and(eq(onboardingRecords.tenantId, tid), eq(onboardingRecords.employeeId, targetEmpId)))
      .limit(1);

    if (!rec) {
      [rec] = await db
        .insert(onboardingRecords)
        .values({
          tenantId: tid,
          employeeId: targetEmpId,
          lifecycleStage: emp.employmentStatus === "active" ? "active" : "onboarding",
          offerTitle: `Offer of Employment — ${emp.fullName}`,
          offerStatus: emp.employmentStatus === "active" ? "accepted" : "pending",
          checklist: DEFAULT_ONBOARDING_CHECKLIST,
          inductionSchedule: [],
          acknowledgedPolicies: [],
        })
        .returning();
    }

    const [depts, desigs, mgrs] = await Promise.all([
      db.select({ id: departments.id, name: departments.name }).from(departments).where(eq(departments.tenantId, tid)),
      db.select({ id: designations.id, title: designations.title }).from(designations).where(eq(designations.tenantId, tid)),
      emp.reportingManagerId
        ? db.select({ fullName: employees.fullName }).from(employees).where(and(eq(employees.id, emp.reportingManagerId), eq(employees.tenantId, tid))).limit(1)
        : Promise.resolve([]),
    ]);

    res.json({
      record: rec,
      employee: {
        ...emp,
        departmentName: depts.find((d) => d.id === emp.departmentId)?.name ?? null,
        designationTitle: desigs.find((d) => d.id === emp.designationId)?.title ?? null,
        reportingManagerName: mgrs[0]?.fullName ?? null,
      },
      policies: DEFAULT_POLICIES,
      canVerify: hrMode,
    });
  } catch (err) {
    console.error("Onboarding fetch failed:", err);
    res.status(500).json({ error: "Failed to load onboarding details" });
  }
});

router.post("/onboarding/offer/respond", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });
    const schema = z.object({
      decision: z.enum(["accepted", "rejected"]),
      notes: z.string().trim().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid offer response" });

    const [updated] = await db
      .update(onboardingRecords)
      .set({
        offerStatus: parsed.data.decision,
        offerRespondedAt: new Date(),
        offerNotes: parsed.data.notes || null,
        lifecycleStage: parsed.data.decision === "accepted" ? "pre_onboarding" : "invited",
        updatedAt: new Date(),
      })
      .where(and(eq(onboardingRecords.tenantId, tid), eq(onboardingRecords.employeeId, empId)))
      .returning();
    if (!updated) return res.status(404).json({ error: "Onboarding record not found" });

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: `onboarding.offer_${parsed.data.decision}`,
      resourceType: "onboarding",
      resourceId: updated.id,
      ipAddress: req.ip,
    });
    res.json({ record: updated });
  } catch (err) {
    console.error("Offer respond failed:", err);
    res.status(500).json({ error: "Failed to respond to offer" });
  }
});

router.post("/onboarding/policy/ack", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });
    const schema = z.object({ key: z.string().min(1), title: z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid policy acknowledgement" });

    const [rec] = await db
      .select()
      .from(onboardingRecords)
      .where(and(eq(onboardingRecords.tenantId, tid), eq(onboardingRecords.employeeId, empId)))
      .limit(1);
    if (!rec) return res.status(404).json({ error: "Onboarding record not found" });

    const existingAcks = rec.acknowledgedPolicies || [];
    const nextAcks = existingAcks.some((p) => p.key === parsed.data.key)
      ? existingAcks
      : [...existingAcks, { key: parsed.data.key, title: parsed.data.title, acceptedAt: new Date().toISOString() }];

    const allPoliciesAccepted = DEFAULT_POLICIES.every((dp) => nextAcks.some((a) => a.key === dp.key));
    const nextChecklist = (rec.checklist || []).map((item) =>
      item.key === "policies_ack" && allPoliciesAccepted
        ? { ...item, completed: true, completedAt: new Date().toISOString() }
        : item
    );

    const [updated] = await db
      .update(onboardingRecords)
      .set({ acknowledgedPolicies: nextAcks, checklist: nextChecklist, updatedAt: new Date() })
      .where(eq(onboardingRecords.id, rec.id))
      .returning();

    res.json({ record: updated });
  } catch (err) {
    console.error("Policy ack failed:", err);
    res.status(500).json({ error: "Failed to acknowledge policy" });
  }
});

router.put("/onboarding/checklist", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });
    const schema = z.object({ key: z.string().min(1), completed: z.boolean() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid checklist update" });

    const [rec] = await db
      .select()
      .from(onboardingRecords)
      .where(and(eq(onboardingRecords.tenantId, tid), eq(onboardingRecords.employeeId, empId)))
      .limit(1);
    if (!rec) return res.status(404).json({ error: "Onboarding record not found" });

    const nextChecklist = (rec.checklist || []).map((item) =>
      item.key === parsed.data.key
        ? { ...item, completed: parsed.data.completed, completedAt: parsed.data.completed ? new Date().toISOString() : null }
        : item
    );

    const [updated] = await db
      .update(onboardingRecords)
      .set({ checklist: nextChecklist, updatedAt: new Date() })
      .where(eq(onboardingRecords.id, rec.id))
      .returning();
    res.json({ record: updated });
  } catch (err) {
    console.error("Checklist update failed:", err);
    res.status(500).json({ error: "Failed to update checklist" });
  }
});

router.post("/onboarding/verify", async (req: AuthRequest, res) => {
  try {
    if (!isHrOrAdmin(req.auth!)) return res.status(403).json({ error: "HR authorization required" });
    const schema = z.object({
      employeeId: z.number().int().positive(),
      lifecycleStage: z
        .enum(["invited", "offer_accepted", "pre_onboarding", "onboarding", "active", "notice_period", "separated", "alumni"])
        .optional(),
      checklistKey: z.string().optional(),
      verified: z.boolean().optional(),
      hrNotes: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid verification payload" });
    const tid = req.auth!.tenantId;

    const [rec] = await db
      .select()
      .from(onboardingRecords)
      .where(and(eq(onboardingRecords.tenantId, tid), eq(onboardingRecords.employeeId, parsed.data.employeeId)))
      .limit(1);
    if (!rec) return res.status(404).json({ error: "Onboarding record not found" });

    const nextChecklist = parsed.data.checklistKey
      ? (rec.checklist || []).map((item) =>
          item.key === parsed.data.checklistKey
            ? { ...item, verifiedByHr: Boolean(parsed.data.verified), hrNotes: parsed.data.hrNotes || null }
            : item
        )
      : rec.checklist;

    const [updated] = await db
      .update(onboardingRecords)
      .set({
        ...(parsed.data.lifecycleStage ? { lifecycleStage: parsed.data.lifecycleStage } : {}),
        checklist: nextChecklist,
        updatedAt: new Date(),
      })
      .where(eq(onboardingRecords.id, rec.id))
      .returning();

    res.json({ record: updated });
  } catch (err) {
    console.error("Onboarding verify failed:", err);
    res.status(500).json({ error: "Failed to verify onboarding" });
  }
});

// ============================================================================
// 3. MY PROFILE (EXTENDED + MASKED SENSITIVE + CHANGE REQUEST WORKFLOW)
// ============================================================================
router.get("/profile", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    if (!empId) return res.json({ employee: null, extended: null, changeRequests: [] });

    const [empRows, extRows, reqRows, deptList, branchList, desigList] = await Promise.all([
      db.select().from(employees).where(and(eq(employees.id, empId), eq(employees.tenantId, tid))).limit(1),
      db.select().from(employeeExtendedProfiles).where(and(eq(employeeExtendedProfiles.tenantId, tid), eq(employeeExtendedProfiles.employeeId, empId))).limit(1),
      db.select().from(profileChangeRequests).where(and(eq(profileChangeRequests.tenantId, tid), eq(profileChangeRequests.employeeId, empId))).orderBy(desc(profileChangeRequests.createdAt)),
      db.select().from(departments).where(eq(departments.tenantId, tid)),
      db.select().from(branches).where(eq(branches.tenantId, tid)),
      db.select().from(designations).where(eq(designations.tenantId, tid)),
    ]);

    const emp = empRows[0] ?? null;
    if (!emp) return res.status(404).json({ error: "Employee profile not found" });

    const mgrRow = emp.reportingManagerId
      ? await db.select({ fullName: employees.fullName }).from(employees).where(and(eq(employees.id, emp.reportingManagerId), eq(employees.tenantId, tid))).limit(1)
      : [];

    const ext = extRows[0] ?? null;
    const maskedExt = ext
      ? {
          ...ext,
          bankAccountNumberMasked: maskSensitive(ext.bankAccountNumber),
          panNumberMasked: maskSensitive(ext.panNumber),
          nationalIdNumberMasked: maskSensitive(ext.nationalIdNumber),
          // Never send raw sensitive identifiers in standard GET response
          bankAccountNumber: undefined,
          panNumber: undefined,
          nationalIdNumber: undefined,
        }
      : null;

    res.json({
      employee: {
        id: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        email: emp.email,
        phone: emp.phone,
        dob: emp.dob,
        gender: emp.gender,
        address: emp.address,
        avatarUrl: emp.avatarUrl,
        dateOfJoining: emp.dateOfJoining,
        employmentType: emp.employmentType,
        employmentStatus: emp.employmentStatus,
        branchName: branchList.find((b) => b.id === emp.branchId)?.name ?? null,
        departmentName: deptList.find((d) => d.id === emp.departmentId)?.name ?? null,
        designationTitle: desigList.find((d) => d.id === emp.designationId)?.title ?? null,
        reportingManagerName: mgrRow[0]?.fullName ?? null,
      },
      extended: maskedExt,
      changeRequests: reqRows,
    });
  } catch (err) {
    console.error("Failed to fetch ESS profile:", err);
    res.status(500).json({ error: "Failed to load profile" });
  }
});

router.put("/profile", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });

    // Strictly whitelist employee-editable fields (NO employeeCode, dateOfJoining, designation, department, reportingManager, employmentStatus)
    const schema = z.object({
      phone: z.string().trim().max(30).optional().nullable(),
      address: z.string().trim().max(500).optional().nullable(),
      alternatePhone: z.string().trim().max(30).optional().nullable(),
      personalEmail: z.string().email().optional().nullable().or(z.literal("")),
      bloodGroup: z.string().trim().max(10).optional().nullable(),
      maritalStatus: z.string().trim().max(30).optional().nullable(),
      nationality: z.string().trim().max(60).optional().nullable(),
      currentAddress: z.string().trim().max(500).optional().nullable(),
      permanentAddress: z.string().trim().max(500).optional().nullable(),
      emergencyContacts: z.array(z.object({ name: z.string().min(1), relationship: z.string().min(1), phone: z.string().min(5), email: z.string().optional() })).max(5).optional(),
      familyMembers: z.array(z.object({ name: z.string().min(1), relationship: z.string().min(1), dob: z.string().optional(), dependent: z.boolean().optional() })).max(15).optional(),
      educationHistory: z.array(z.object({ degree: z.string().min(1), institution: z.string().min(1), fieldOfStudy: z.string().optional(), yearOfPassing: z.string().optional(), grade: z.string().optional() })).max(15).optional(),
      previousEmployments: z.array(z.object({ company: z.string().min(1), designation: z.string().min(1), startDate: z.string().optional(), endDate: z.string().optional(), reasonForLeaving: z.string().optional() })).max(15).optional(),
      bankAccountHolder: z.string().trim().max(120).optional().nullable(),
      bankName: z.string().trim().max(120).optional().nullable(),
      bankAccountNumber: z.string().trim().max(40).optional().nullable(),
      bankIfscCode: z.string().trim().max(20).optional().nullable(),
      panNumber: z.string().trim().max(20).optional().nullable(),
      nationalIdNumber: z.string().trim().max(30).optional().nullable(),
      nomineeName: z.string().trim().max(120).optional().nullable(),
      nomineeRelation: z.string().trim().max(60).optional().nullable(),
      nomineeSharePct: z.number().int().min(1).max(100).optional().nullable(),
      skills: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid profile fields" });
    }

    const { phone, address, ...extFields } = parsed.data;
    if (phone !== undefined || address !== undefined) {
      await db
        .update(employees)
        .set({
          ...(phone !== undefined ? { phone: phone || null } : {}),
          ...(address !== undefined ? { address: address || null } : {}),
        })
        .where(and(eq(employees.id, empId), eq(employees.tenantId, tid)));
    }

    const [existing] = await db
      .select()
      .from(employeeExtendedProfiles)
      .where(and(eq(employeeExtendedProfiles.tenantId, tid), eq(employeeExtendedProfiles.employeeId, empId)))
      .limit(1);

    // Preserve existing masked fields when blank string submitted
    const cleanExt: Record<string, unknown> = { ...extFields, updatedAt: new Date() };
    if (!cleanExt.bankAccountNumber) delete cleanExt.bankAccountNumber;
    if (!cleanExt.panNumber) delete cleanExt.panNumber;
    if (!cleanExt.nationalIdNumber) delete cleanExt.nationalIdNumber;
    if (cleanExt.personalEmail === "") cleanExt.personalEmail = null;

    if (existing) {
      await db
        .update(employeeExtendedProfiles)
        .set(cleanExt)
        .where(eq(employeeExtendedProfiles.id, existing.id));
    } else {
      await db.insert(employeeExtendedProfiles).values({
        tenantId: tid,
        employeeId: empId,
        ...cleanExt,
      });
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "ess.profile_updated",
      resourceType: "employee",
      resourceId: empId,
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error("Profile update failed:", err);
    res.status(500).json({ error: "Failed to update profile" });
  }
});

router.post("/profile/change-requests", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });
    const schema = z.object({
      section: z.string().trim().min(2).max(60),
      fieldChanges: z
        .array(
          z.object({
            field: z.string().trim().min(1).max(60),
            currentValue: z.string().nullable().optional(),
            requestedValue: z.string().trim().min(1).max(200),
          })
        )
        .min(1)
        .max(10),
      reason: z.string().trim().min(3).max(800),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid request" });

    const [created] = await db
      .insert(profileChangeRequests)
      .values({
        tenantId: tid,
        employeeId: empId,
        section: parsed.data.section,
        fieldChanges: parsed.data.fieldChanges.map((fc) => ({
          field: fc.field,
          currentValue: fc.currentValue ?? null,
          requestedValue: fc.requestedValue,
        })),
        reason: parsed.data.reason,
        status: "pending",
      })
      .returning();

    res.status(201).json({ request: created });
  } catch (err) {
    console.error("Profile change request failed:", err);
    res.status(500).json({ error: "Failed to submit profile change request" });
  }
});

router.post("/profile/change-requests/:id/review", async (req: AuthRequest, res) => {
  try {
    if (!isHrOrAdmin(req.auth!)) return res.status(403).json({ error: "HR authorization required" });
    const reqId = parsePositiveInt(req.params.id);
    if (!reqId) return res.status(400).json({ error: "Invalid request ID" });
    const schema = z.object({ decision: z.enum(["approved", "rejected"]), notes: z.string().max(500).optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid decision" });

    const [updated] = await db
      .update(profileChangeRequests)
      .set({
        status: parsed.data.decision,
        reviewedBy: req.auth!.userId,
        reviewedAt: new Date(),
        reviewNotes: parsed.data.notes || null,
      })
      .where(and(eq(profileChangeRequests.id, reqId), eq(profileChangeRequests.tenantId, req.auth!.tenantId)))
      .returning();
    if (!updated) return res.status(404).json({ error: "Change request not found" });
    res.json({ request: updated });
  } catch (err) {
    console.error("Profile change review failed:", err);
    res.status(500).json({ error: "Failed to review change request" });
  }
});

// ============================================================================
// 4. MY DOCUMENTS & DOCUMENT REQUESTS
// ============================================================================
router.get("/documents", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const hrMode = isHrOrAdmin(req.auth!);
    if (!empId && !hrMode) return res.json({ documents: [], requests: [], canVerify: false });

    const [docs, reqs, empList] = await Promise.all([
      hrMode
        ? db.select().from(employeeDocuments).where(eq(employeeDocuments.tenantId, tid)).orderBy(desc(employeeDocuments.createdAt))
        : db.select().from(employeeDocuments).where(and(eq(employeeDocuments.tenantId, tid), eq(employeeDocuments.employeeId, empId!))).orderBy(desc(employeeDocuments.createdAt)),
      hrMode
        ? db.select().from(documentRequests).where(eq(documentRequests.tenantId, tid)).orderBy(desc(documentRequests.createdAt))
        : db.select().from(documentRequests).where(and(eq(documentRequests.tenantId, tid), eq(documentRequests.employeeId, empId!))).orderBy(desc(documentRequests.createdAt)),
      db.select({ id: employees.id, fullName: employees.fullName }).from(employees).where(eq(employees.tenantId, tid)),
    ]);

    const empMap = new Map(empList.map((e) => [e.id, e.fullName]));
    res.json({
      documents: docs.map((d) => ({ ...d, employeeName: empMap.get(d.employeeId) ?? "Employee" })),
      requests: reqs.map((r) => ({ ...r, employeeName: empMap.get(r.employeeId) ?? "Employee" })),
      canVerify: hrMode,
    });
  } catch (err) {
    console.error("Failed to fetch documents:", err);
    res.status(500).json({ error: "Failed to load documents" });
  }
});

router.post("/documents", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });
    const schema = z.object({
      category: z.string().trim().min(2).max(60),
      title: z.string().trim().min(2).max(160),
      fileName: z.string().trim().min(2).max(180),
      fileSize: z.string().trim().max(30).optional(),
      expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("")),
      isPolicyDocument: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid document" });

    const [doc] = await db
      .insert(employeeDocuments)
      .values({
        tenantId: tid,
        employeeId: empId,
        category: parsed.data.category,
        title: parsed.data.title,
        fileName: parsed.data.fileName,
        fileUrl: `stored://${tid}/${empId}/${Date.now()}-${parsed.data.fileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`,
        fileSize: parsed.data.fileSize || "142 KB",
        status: "pending",
        verified: false,
        expiryDate: parsed.data.expiryDate || null,
        isPolicyDocument: Boolean(parsed.data.isPolicyDocument),
        uploadedBy: req.auth!.userId,
      })
      .returning();

    res.status(201).json({ document: doc });
  } catch (err) {
    console.error("Upload document failed:", err);
    res.status(500).json({ error: "Failed to save document" });
  }
});

router.put("/documents/:id/replace", async (req: AuthRequest, res) => {
  try {
    const docId = parsePositiveInt(req.params.id);
    if (!docId) return res.status(400).json({ error: "Invalid document ID" });
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const schema = z.object({ fileName: z.string().trim().min(2).max(180) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "File name required" });

    const [existing] = await db
      .select()
      .from(employeeDocuments)
      .where(and(eq(employeeDocuments.id, docId), eq(employeeDocuments.tenantId, tid)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Document not found" });
    if (existing.employeeId !== empId && !isHrOrAdmin(req.auth!)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const [updated] = await db
      .update(employeeDocuments)
      .set({
        fileName: parsed.data.fileName,
        status: "pending",
        verified: false,
        rejectionReason: null,
      })
      .where(eq(employeeDocuments.id, docId))
      .returning();

    res.json({ document: updated });
  } catch (err) {
    console.error("Replace document failed:", err);
    res.status(500).json({ error: "Failed to replace document" });
  }
});

router.post("/documents/:id/verify", async (req: AuthRequest, res) => {
  try {
    if (!isHrOrAdmin(req.auth!)) return res.status(403).json({ error: "HR authorization required" });
    const docId = parsePositiveInt(req.params.id);
    if (!docId) return res.status(400).json({ error: "Invalid document ID" });
    const schema = z.object({
      status: z.enum(["verified", "rejected"]),
      rejectionReason: z.string().trim().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid verification status" });

    const [updated] = await db
      .update(employeeDocuments)
      .set({
        status: parsed.data.status,
        verified: parsed.data.status === "verified",
        rejectionReason: parsed.data.status === "rejected" ? parsed.data.rejectionReason || "Please resubmit a clearer copy" : null,
        verifiedBy: req.auth!.userId,
        verifiedAt: new Date(),
      })
      .where(and(eq(employeeDocuments.id, docId), eq(employeeDocuments.tenantId, req.auth!.tenantId)))
      .returning();
    if (!updated) return res.status(404).json({ error: "Document not found" });

    res.json({ document: updated });
  } catch (err) {
    console.error("Document verify failed:", err);
    res.status(500).json({ error: "Failed to verify document" });
  }
});

router.post("/documents/:id/ack", async (req: AuthRequest, res) => {
  try {
    const docId = parsePositiveInt(req.params.id);
    if (!docId) return res.status(400).json({ error: "Invalid document ID" });
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const [existing] = await db
      .select()
      .from(employeeDocuments)
      .where(and(eq(employeeDocuments.id, docId), eq(employeeDocuments.tenantId, tid)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Document not found" });
    if (existing.employeeId !== empId && !isHrOrAdmin(req.auth!)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const [updated] = await db
      .update(employeeDocuments)
      .set({ acknowledgedAt: new Date() })
      .where(eq(employeeDocuments.id, docId))
      .returning();
    res.json({ document: updated });
  } catch (err) {
    console.error("Document ack failed:", err);
    res.status(500).json({ error: "Failed to acknowledge document" });
  }
});

router.post("/document-requests", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });
    const schema = z.object({
      documentType: z.string().trim().min(2).max(120),
      purpose: z.string().trim().min(3).max(500),
      notes: z.string().trim().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid request" });

    const [created] = await db
      .insert(documentRequests)
      .values({
        tenantId: tid,
        employeeId: empId,
        documentType: parsed.data.documentType,
        purpose: parsed.data.purpose,
        notes: parsed.data.notes || null,
        status: "pending",
      })
      .returning();
    res.status(201).json({ request: created });
  } catch (err) {
    console.error("Document request failed:", err);
    res.status(500).json({ error: "Failed to request document" });
  }
});

router.post("/document-requests/:id/review", async (req: AuthRequest, res) => {
  try {
    if (!isHrOrAdmin(req.auth!)) return res.status(403).json({ error: "HR authorization required" });
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request ID" });
    const schema = z.object({
      status: z.enum(["processing", "fulfilled", "rejected"]),
      reviewNotes: z.string().trim().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid status" });

    const [updated] = await db
      .update(documentRequests)
      .set({
        status: parsed.data.status,
        reviewNotes: parsed.data.reviewNotes || null,
        reviewedBy: req.auth!.userId,
        reviewedAt: new Date(),
      })
      .where(and(eq(documentRequests.id, id), eq(documentRequests.tenantId, req.auth!.tenantId)))
      .returning();
    if (!updated) return res.status(404).json({ error: "Document request not found" });
    res.json({ request: updated });
  } catch (err) {
    console.error("Doc request review failed:", err);
    res.status(500).json({ error: "Failed to review document request" });
  }
});

// ============================================================================
// 5. ATTENDANCE EXTRAS (WFH / ON-DUTY / COMP-OFF)
// ============================================================================
router.get("/attendance-requests", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const hrOrMgr = isManagerOrAbove(req.auth!);
    if (!empId && !hrOrMgr) return res.json({ requests: [] });

    const [rows, empList] = await Promise.all([
      hrOrMgr
        ? db.select().from(essAttendanceRequests).where(eq(essAttendanceRequests.tenantId, tid)).orderBy(desc(essAttendanceRequests.createdAt))
        : db.select().from(essAttendanceRequests).where(and(eq(essAttendanceRequests.tenantId, tid), eq(essAttendanceRequests.employeeId, empId!))).orderBy(desc(essAttendanceRequests.createdAt)),
      db.select({ id: employees.id, fullName: employees.fullName }).from(employees).where(eq(employees.tenantId, tid)),
    ]);
    const empMap = new Map(empList.map((e) => [e.id, e.fullName]));
    res.json({ requests: rows.map((r) => ({ ...r, employeeName: empMap.get(r.employeeId) ?? "Employee" })), canReview: hrOrMgr });
  } catch (err) {
    console.error("Attendance requests load failed:", err);
    res.status(500).json({ error: "Failed to load attendance requests" });
  }
});

router.post("/attendance-requests", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });
    const schema = z.object({
      requestType: z.enum(["wfh", "on_duty", "comp_off"]),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reason: z.string().trim().min(4).max(600),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid request" });
    if (parsed.data.endDate < parsed.data.startDate) {
      return res.status(400).json({ error: "End date cannot be before start date" });
    }
    const [created] = await db
      .insert(essAttendanceRequests)
      .values({ tenantId: tid, employeeId: empId, ...parsed.data, status: "pending" })
      .returning();
    res.status(201).json({ request: created });
  } catch (err) {
    console.error("Create att request failed:", err);
    res.status(500).json({ error: "Failed to submit request" });
  }
});

router.post("/attendance-requests/:id/review", async (req: AuthRequest, res) => {
  try {
    if (!isManagerOrAbove(req.auth!)) return res.status(403).json({ error: "Forbidden" });
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request ID" });
    const schema = z.object({ decision: z.enum(["approved", "rejected"]), reviewNotes: z.string().max(400).optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid decision" });

    const [updated] = await db
      .update(essAttendanceRequests)
      .set({
        status: parsed.data.decision,
        reviewedBy: req.auth!.userId,
        reviewedAt: new Date(),
        reviewNotes: parsed.data.reviewNotes || null,
      })
      .where(and(eq(essAttendanceRequests.id, id), eq(essAttendanceRequests.tenantId, req.auth!.tenantId)))
      .returning();
    if (!updated) return res.status(404).json({ error: "Request not found" });
    res.json({ request: updated });
  } catch (err) {
    console.error("Review att request failed:", err);
    res.status(500).json({ error: "Failed to review request" });
  }
});

// ============================================================================
// 6. MY ASSETS & ASSET REQUESTS
// ============================================================================
router.get("/assets", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const hrMode = isHrOrAdmin(req.auth!);

    const [assetRows, reqRows, empList] = await Promise.all([
      hrMode
        ? db.select().from(assets).where(eq(assets.tenantId, tid)).orderBy(desc(assets.createdAt))
        : empId
        ? db.select().from(assets).where(and(eq(assets.tenantId, tid), eq(assets.assignedEmployeeId, empId))).orderBy(desc(assets.createdAt))
        : Promise.resolve([]),
      hrMode
        ? db.select().from(assetRequests).where(eq(assetRequests.tenantId, tid)).orderBy(desc(assetRequests.createdAt))
        : empId
        ? db.select().from(assetRequests).where(and(eq(assetRequests.tenantId, tid), eq(assetRequests.employeeId, empId))).orderBy(desc(assetRequests.createdAt))
        : Promise.resolve([]),
      db.select({ id: employees.id, fullName: employees.fullName }).from(employees).where(eq(employees.tenantId, tid)),
    ]);

    const empMap = new Map(empList.map((e) => [e.id, e.fullName]));
    res.json({
      assets: assetRows.map((a) => ({
        ...a,
        assignedEmployeeName: a.assignedEmployeeId ? empMap.get(a.assignedEmployeeId) ?? null : null,
      })),
      requests: reqRows.map((r) => ({ ...r, employeeName: empMap.get(r.employeeId) ?? "Employee" })),
      employees: hrMode ? empList : [],
      canManage: hrMode,
    });
  } catch (err) {
    console.error("Failed to fetch assets:", err);
    res.status(500).json({ error: "Failed to load assets" });
  }
});

router.post("/assets", async (req: AuthRequest, res) => {
  try {
    if (!isHrOrAdmin(req.auth!)) return res.status(403).json({ error: "HR/Admin authorization required" });
    const schema = z.object({
      assetTag: z.string().trim().min(2).max(40),
      category: z.enum(["laptop", "mobile", "id_card", "sim_card", "monitor", "accessory", "other"]),
      name: z.string().trim().min(2).max(120),
      brand: z.string().trim().max(80).optional(),
      model: z.string().trim().max(80).optional(),
      serialNumber: z.string().trim().max(80).optional(),
      assignedEmployeeId: z.number().int().positive().optional().nullable(),
      issuedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      condition: z.string().trim().max(40).optional(),
      notes: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid asset data" });

    const [created] = await db
      .insert(assets)
      .values({
        tenantId: req.auth!.tenantId,
        assetTag: parsed.data.assetTag.toUpperCase(),
        category: parsed.data.category,
        name: parsed.data.name,
        brand: parsed.data.brand || null,
        model: parsed.data.model || null,
        serialNumber: parsed.data.serialNumber || null,
        assignedEmployeeId: parsed.data.assignedEmployeeId ?? null,
        issuedDate: parsed.data.issuedDate || new Date().toISOString().slice(0, 10),
        condition: parsed.data.condition || "good",
        clearanceStatus: parsed.data.assignedEmployeeId ? "assigned" : "cleared",
        notes: parsed.data.notes || null,
      })
      .returning();
    res.status(201).json({ asset: created });
  } catch (err) {
    console.error("Asset create failed:", err);
    res.status(500).json({ error: "Failed to add asset" });
  }
});

router.post("/assets/:id/acknowledge", async (req: AuthRequest, res) => {
  try {
    const assetId = parsePositiveInt(req.params.id);
    if (!assetId) return res.status(400).json({ error: "Invalid asset ID" });
    const empId = req.auth!.employeeId;
    const [existing] = await db
      .select()
      .from(assets)
      .where(and(eq(assets.id, assetId), eq(assets.tenantId, req.auth!.tenantId)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Asset not found" });
    if (existing.assignedEmployeeId !== empId) return res.status(403).json({ error: "Forbidden" });

    const [updated] = await db
      .update(assets)
      .set({ acknowledgedAt: new Date(), updatedAt: new Date() })
      .where(eq(assets.id, assetId))
      .returning();
    res.json({ asset: updated });
  } catch (err) {
    console.error("Asset ack failed:", err);
    res.status(500).json({ error: "Failed to acknowledge asset" });
  }
});

router.post("/assets/:id/request", async (req: AuthRequest, res) => {
  try {
    const assetId = parsePositiveInt(req.params.id);
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });
    const schema = z.object({
      requestType: z.enum(["issue", "return", "new_asset"]),
      description: z.string().trim().min(4).max(600),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid request" });

    const [created] = await db
      .insert(assetRequests)
      .values({
        tenantId: req.auth!.tenantId,
        assetId: assetId ?? null,
        employeeId: empId,
        requestType: parsed.data.requestType,
        description: parsed.data.description,
        status: "pending",
      })
      .returning();

    if (assetId && parsed.data.requestType === "return") {
      await db.update(assets).set({ clearanceStatus: "return_requested" }).where(and(eq(assets.id, assetId), eq(assets.tenantId, req.auth!.tenantId)));
    }
    res.status(201).json({ request: created });
  } catch (err) {
    console.error("Asset request failed:", err);
    res.status(500).json({ error: "Failed to submit asset request" });
  }
});

// ============================================================================
// 7. MY EXPENSES & REIMBURSEMENTS (NO PAYROLL DEPENDENCY)
// ============================================================================
router.get("/expenses", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const hrOrMgr = isManagerOrAbove(req.auth!);
    if (!empId && !hrOrMgr) return res.json({ expenses: [], canReview: false });

    const [rows, empList] = await Promise.all([
      hrOrMgr
        ? db.select().from(expenses).where(eq(expenses.tenantId, tid)).orderBy(desc(expenses.createdAt))
        : db.select().from(expenses).where(and(eq(expenses.tenantId, tid), eq(expenses.employeeId, empId!))).orderBy(desc(expenses.createdAt)),
      db.select({ id: employees.id, fullName: employees.fullName }).from(employees).where(eq(employees.tenantId, tid)),
    ]);
    const empMap = new Map(empList.map((e) => [e.id, e.fullName]));
    res.json({
      expenses: rows.map((r) => ({ ...r, employeeName: empMap.get(r.employeeId) ?? "Employee" })),
      canReview: hrOrMgr,
    });
  } catch (err) {
    console.error("Expenses fetch failed:", err);
    res.status(500).json({ error: "Failed to load expenses" });
  }
});

router.post("/expenses", async (req: AuthRequest, res) => {
  try {
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });
    const schema = z.object({
      category: z.enum(["travel", "food", "fuel", "accommodation", "mobile_internet", "other"]),
      title: z.string().trim().min(2).max(160),
      expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      amount: z.number().positive().max(10_000_000),
      currency: z.string().trim().min(3).max(5).default("INR"),
      receiptFileName: z.string().trim().max(180).optional(),
      description: z.string().trim().max(800).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid expense claim" });

    const [created] = await db
      .insert(expenses)
      .values({
        tenantId: req.auth!.tenantId,
        employeeId: empId,
        category: parsed.data.category,
        title: parsed.data.title,
        expenseDate: parsed.data.expenseDate,
        amount: String(parsed.data.amount.toFixed(2)),
        currency: parsed.data.currency,
        receiptFileName: parsed.data.receiptFileName || null,
        description: parsed.data.description || null,
        status: "pending",
      })
      .returning();
    res.status(201).json({ expense: created });
  } catch (err) {
    console.error("Create expense failed:", err);
    res.status(500).json({ error: "Failed to submit expense claim" });
  }
});

router.post("/expenses/:id/review", async (req: AuthRequest, res) => {
  try {
    if (!isManagerOrAbove(req.auth!)) return res.status(403).json({ error: "Forbidden" });
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid expense ID" });
    const schema = z.object({
      status: z.enum(["approved", "rejected", "paid"]),
      rejectionReason: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid status" });

    const [updated] = await db
      .update(expenses)
      .set({
        status: parsed.data.status,
        rejectionReason: parsed.data.status === "rejected" ? parsed.data.rejectionReason || null : null,
        reviewedBy: req.auth!.userId,
        reviewedAt: new Date(),
      })
      .where(and(eq(expenses.id, id), eq(expenses.tenantId, req.auth!.tenantId)))
      .returning();
    if (!updated) return res.status(404).json({ error: "Expense claim not found" });
    res.json({ expense: updated });
  } catch (err) {
    console.error("Expense review failed:", err);
    res.status(500).json({ error: "Failed to review expense" });
  }
});

// ============================================================================
// 8. PERFORMANCE & LEARNING/DEVELOPMENT
// ============================================================================
router.get("/performance", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const hrMode = isHrOrAdmin(req.auth!);
    if (!empId && !hrMode) return res.json({ goals: [], reviews: [], canReview: false });

    const [goals, reviews, empList] = await Promise.all([
      hrMode
        ? db.select().from(performanceGoals).where(eq(performanceGoals.tenantId, tid)).orderBy(desc(performanceGoals.updatedAt))
        : db.select().from(performanceGoals).where(and(eq(performanceGoals.tenantId, tid), eq(performanceGoals.employeeId, empId!))).orderBy(desc(performanceGoals.updatedAt)),
      hrMode
        ? db.select().from(performanceReviews).where(eq(performanceReviews.tenantId, tid)).orderBy(desc(performanceReviews.createdAt))
        : db.select().from(performanceReviews).where(and(eq(performanceReviews.tenantId, tid), eq(performanceReviews.employeeId, empId!))).orderBy(desc(performanceReviews.createdAt)),
      db.select({ id: employees.id, fullName: employees.fullName }).from(employees).where(eq(employees.tenantId, tid)),
    ]);

    const empMap = new Map(empList.map((e) => [e.id, e.fullName]));
    // NEVER leak hrPrivateNotes to employees!
    const safeReviews = reviews.map((r) => ({
      ...r,
      employeeName: empMap.get(r.employeeId) ?? "Employee",
      hrPrivateNotes: hrMode ? r.hrPrivateNotes : undefined,
    }));

    res.json({
      goals: goals.map((g) => ({ ...g, employeeName: empMap.get(g.employeeId) ?? "Employee" })),
      reviews: safeReviews,
      canReview: hrMode || isManagerOrAbove(req.auth!),
    });
  } catch (err) {
    console.error("Performance fetch failed:", err);
    res.status(500).json({ error: "Failed to load performance data" });
  }
});

router.post("/performance/goals", async (req: AuthRequest, res) => {
  try {
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });
    const schema = z.object({
      title: z.string().trim().min(3).max(160),
      cycle: z.string().trim().max(30).default("2026-Q4"),
      kpiMetric: z.string().trim().max(120).optional(),
      targetValue: z.string().trim().max(80).optional(),
      category: z.enum(["goal", "kpi", "development"]).default("goal"),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid goal" });

    const [created] = await db
      .insert(performanceGoals)
      .values({
        tenantId: req.auth!.tenantId,
        employeeId: empId,
        ...parsed.data,
        progressPct: 0,
        status: "active",
        createdBy: req.auth!.userId,
      })
      .returning();
    res.status(201).json({ goal: created });
  } catch (err) {
    console.error("Goal create failed:", err);
    res.status(500).json({ error: "Failed to create goal" });
  }
});

router.put("/performance/goals/:id", async (req: AuthRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid goal ID" });
    const schema = z.object({
      progressPct: z.number().int().min(0).max(100),
      currentValue: z.string().trim().max(80).optional(),
      status: z.enum(["active", "completed", "deferred"]).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid progress update" });

    const [existing] = await db
      .select()
      .from(performanceGoals)
      .where(and(eq(performanceGoals.id, id), eq(performanceGoals.tenantId, req.auth!.tenantId)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Goal not found" });
    if (existing.employeeId !== req.auth!.employeeId && !isHrOrAdmin(req.auth!)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const [updated] = await db
      .update(performanceGoals)
      .set({
        progressPct: parsed.data.progressPct,
        currentValue: parsed.data.currentValue ?? existing.currentValue,
        status: parsed.data.status ?? (parsed.data.progressPct === 100 ? "completed" : "active"),
        updatedAt: new Date(),
      })
      .where(eq(performanceGoals.id, id))
      .returning();
    res.json({ goal: updated });
  } catch (err) {
    console.error("Goal update failed:", err);
    res.status(500).json({ error: "Failed to update goal" });
  }
});

router.post("/performance/reviews/self", async (req: AuthRequest, res) => {
  try {
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });
    const schema = z.object({
      cycle: z.string().trim().min(2).max(40),
      selfRating: z.number().int().min(1).max(5),
      selfAppraisal: z.string().trim().min(10).max(3000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid self-appraisal" });

    const [created] = await db
      .insert(performanceReviews)
      .values({
        tenantId: req.auth!.tenantId,
        employeeId: empId,
        cycle: parsed.data.cycle,
        selfRating: parsed.data.selfRating,
        selfAppraisal: parsed.data.selfAppraisal,
        status: "self_submitted",
        submittedAt: new Date(),
      })
      .returning();
    res.status(201).json({ review: created });
  } catch (err) {
    console.error("Self appraisal failed:", err);
    res.status(500).json({ error: "Failed to submit self-appraisal" });
  }
});

router.get("/training", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const hrMode = isHrOrAdmin(req.auth!);

    const [catalog, assigns] = await Promise.all([
      db.select().from(trainings).where(eq(trainings.tenantId, tid)).orderBy(desc(trainings.scheduledDate)),
      empId
        ? db.select().from(trainingAssignments).where(and(eq(trainingAssignments.tenantId, tid), eq(trainingAssignments.employeeId, empId)))
        : Promise.resolve([]),
    ]);
    const catMap = new Map(catalog.map((t) => [t.id, t]));
    res.json({
      catalog,
      myAssignments: assigns.map((a) => ({
        ...a,
        title: catMap.get(a.trainingId)?.title ?? "Training",
        category: catMap.get(a.trainingId)?.category ?? "General",
        scheduledDate: catMap.get(a.trainingId)?.scheduledDate ?? null,
        durationHours: catMap.get(a.trainingId)?.durationHours ?? "0",
        isMandatory: catMap.get(a.trainingId)?.isMandatory ?? false,
      })),
      canManage: hrMode,
    });
  } catch (err) {
    console.error("Training load failed:", err);
    res.status(500).json({ error: "Failed to load trainings" });
  }
});

router.post("/training", async (req: AuthRequest, res) => {
  try {
    if (!isHrOrAdmin(req.auth!)) return res.status(403).json({ error: "HR authorization required" });
    const schema = z.object({
      title: z.string().trim().min(3).max(160),
      category: z.string().trim().max(60).default("Technical"),
      provider: z.string().trim().max(120).optional(),
      description: z.string().trim().max(1000).optional(),
      scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      durationHours: z.number().positive().max(200).default(2),
      isMandatory: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid training" });
    const [created] = await db
      .insert(trainings)
      .values({
        tenantId: req.auth!.tenantId,
        ...parsed.data,
        durationHours: String(parsed.data.durationHours.toFixed(1)),
        createdBy: req.auth!.userId,
      })
      .returning();
    res.status(201).json({ training: created });
  } catch (err) {
    console.error("Create training failed:", err);
    res.status(500).json({ error: "Failed to create training" });
  }
});

router.post("/training/:id/enroll", async (req: AuthRequest, res) => {
  try {
    const trainingId = parsePositiveInt(req.params.id);
    const empId = req.auth!.employeeId;
    if (!trainingId || !empId) return res.status(400).json({ error: "Invalid training enrollment" });

    const [created] = await db
      .insert(trainingAssignments)
      .values({
        tenantId: req.auth!.tenantId,
        trainingId,
        employeeId: empId,
        status: "assigned",
      })
      .returning();
    res.status(201).json({ assignment: created });
  } catch (err) {
    console.error("Training enroll failed:", err);
    res.status(400).json({ error: "Already enrolled or invalid training" });
  }
});

router.put("/training/assignments/:id", async (req: AuthRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid assignment ID" });
    const schema = z.object({
      status: z.enum(["assigned", "in_progress", "completed"]),
      certificateFileName: z.string().trim().max(180).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid status" });

    const [existing] = await db
      .select()
      .from(trainingAssignments)
      .where(and(eq(trainingAssignments.id, id), eq(trainingAssignments.tenantId, req.auth!.tenantId)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Assignment not found" });
    if (existing.employeeId !== req.auth!.employeeId && !isHrOrAdmin(req.auth!)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const [updated] = await db
      .update(trainingAssignments)
      .set({
        status: parsed.data.status,
        completionDate: parsed.data.status === "completed" ? new Date().toISOString().slice(0, 10) : null,
        certificateFileName: parsed.data.certificateFileName ?? existing.certificateFileName,
        updatedAt: new Date(),
      })
      .where(eq(trainingAssignments.id, id))
      .returning();
    res.json({ assignment: updated });
  } catch (err) {
    console.error("Training update failed:", err);
    res.status(500).json({ error: "Failed to update training" });
  }
});

// ============================================================================
// 9. HR HELPDESK & EMPLOYEE REQUESTS
// ============================================================================
router.get("/helpdesk", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const hrMode = isHrOrAdmin(req.auth!);
    if (!empId && !hrMode) return res.json({ tickets: [], canManage: false });

    const [rows, empList] = await Promise.all([
      hrMode
        ? db.select().from(helpdeskTickets).where(eq(helpdeskTickets.tenantId, tid)).orderBy(desc(helpdeskTickets.createdAt))
        : db.select().from(helpdeskTickets).where(and(eq(helpdeskTickets.tenantId, tid), eq(helpdeskTickets.employeeId, empId!))).orderBy(desc(helpdeskTickets.createdAt)),
      db.select({ id: employees.id, fullName: employees.fullName }).from(employees).where(eq(employees.tenantId, tid)),
    ]);
    const empMap = new Map(empList.map((e) => [e.id, e.fullName]));
    res.json({
      tickets: rows.map((t) => ({ ...t, employeeName: empMap.get(t.employeeId) ?? "Employee" })),
      canManage: hrMode,
    });
  } catch (err) {
    console.error("Helpdesk load failed:", err);
    res.status(500).json({ error: "Failed to load tickets" });
  }
});

router.post("/helpdesk", async (req: AuthRequest, res) => {
  try {
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });
    const schema = z.object({
      category: z.enum(["attendance", "leave", "personal_info", "documents", "project_assignment", "assets", "admin", "hr_query", "general", "complaint"]),
      priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
      subject: z.string().trim().min(3).max(160),
      description: z.string().trim().min(5).max(2000),
      attachmentName: z.string().trim().max(160).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid ticket" });

    const ticketCode = `TKT-${String(Date.now()).slice(-6)}`;
    const slaHours = parsed.data.priority === "urgent" ? 8 : parsed.data.priority === "high" ? 24 : 48;
    const slaDueAt = new Date(Date.now() + slaHours * 3600_000);

    const [created] = await db
      .insert(helpdeskTickets)
      .values({
        tenantId: req.auth!.tenantId,
        ticketCode,
        employeeId: empId,
        category: parsed.data.category,
        priority: parsed.data.priority,
        subject: parsed.data.subject,
        description: parsed.data.description,
        attachmentName: parsed.data.attachmentName || null,
        status: "open",
        slaDueAt,
      })
      .returning();
    res.status(201).json({ ticket: created });
  } catch (err) {
    console.error("Create ticket failed:", err);
    res.status(500).json({ error: "Failed to raise ticket" });
  }
});

router.get("/helpdesk/:id", async (req: AuthRequest, res) => {
  try {
    const ticketId = parsePositiveInt(req.params.id);
    if (!ticketId) return res.status(400).json({ error: "Invalid ticket ID" });
    const tid = req.auth!.tenantId;
    const hrMode = isHrOrAdmin(req.auth!);

    const [ticket] = await db
      .select()
      .from(helpdeskTickets)
      .where(and(eq(helpdeskTickets.id, ticketId), eq(helpdeskTickets.tenantId, tid)))
      .limit(1);
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    if (!hrMode && ticket.employeeId !== req.auth!.employeeId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const comments = await db
      .select()
      .from(helpdeskComments)
      .where(and(eq(helpdeskComments.tenantId, tid), eq(helpdeskComments.ticketId, ticketId)))
      .orderBy(helpdeskComments.createdAt);

    // Strip internal comments from employee view
    const visibleComments = hrMode ? comments : comments.filter((c) => !c.isInternal);
    res.json({ ticket, comments: visibleComments });
  } catch (err) {
    console.error("Ticket detail failed:", err);
    res.status(500).json({ error: "Failed to load ticket" });
  }
});

router.post("/helpdesk/:id/comments", async (req: AuthRequest, res) => {
  try {
    const ticketId = parsePositiveInt(req.params.id);
    if (!ticketId) return res.status(400).json({ error: "Invalid ticket ID" });
    const tid = req.auth!.tenantId;
    const hrMode = isHrOrAdmin(req.auth!);
    const schema = z.object({ message: z.string().trim().min(1).max(1500), isInternal: z.boolean().optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Message required" });

    const [ticket] = await db
      .select()
      .from(helpdeskTickets)
      .where(and(eq(helpdeskTickets.id, ticketId), eq(helpdeskTickets.tenantId, tid)))
      .limit(1);
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    if (!hrMode && ticket.employeeId !== req.auth!.employeeId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const [comment] = await db
      .insert(helpdeskComments)
      .values({
        tenantId: tid,
        ticketId,
        authorUserId: req.auth!.userId,
        authorName: req.auth!.fullName,
        isInternal: hrMode ? Boolean(parsed.data.isInternal) : false,
        message: parsed.data.message,
      })
      .returning();
    res.status(201).json({ comment });
  } catch (err) {
    console.error("Ticket comment failed:", err);
    res.status(500).json({ error: "Failed to post comment" });
  }
});

router.post("/helpdesk/:id/status", async (req: AuthRequest, res) => {
  try {
    const ticketId = parsePositiveInt(req.params.id);
    if (!ticketId) return res.status(400).json({ error: "Invalid ticket ID" });
    const tid = req.auth!.tenantId;
    const hrMode = isHrOrAdmin(req.auth!);
    const schema = z.object({
      status: z.enum(["open", "in_progress", "waiting_employee", "resolved", "closed", "reopened"]),
      resolutionNotes: z.string().trim().max(1000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid status" });

    const [ticket] = await db
      .select()
      .from(helpdeskTickets)
      .where(and(eq(helpdeskTickets.id, ticketId), eq(helpdeskTickets.tenantId, tid)))
      .limit(1);
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });

    if (!hrMode && !(ticket.employeeId === req.auth!.employeeId && parsed.data.status === "reopened")) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const [updated] = await db
      .update(helpdeskTickets)
      .set({
        status: parsed.data.status,
        resolutionNotes: parsed.data.resolutionNotes ?? ticket.resolutionNotes,
        resolvedAt: parsed.data.status === "resolved" ? new Date() : ticket.resolvedAt,
        updatedAt: new Date(),
      })
      .where(eq(helpdeskTickets.id, ticketId))
      .returning();
    res.json({ ticket: updated });
  } catch (err) {
    console.error("Ticket status update failed:", err);
    res.status(500).json({ error: "Failed to update ticket status" });
  }
});

// ============================================================================
// 10. COMPLETE EXIT MANAGEMENT (NO PAYROLL / NO F&F CALCULATIONS)
// ============================================================================
router.get("/exit", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    const hrOrMgr = isManagerOrAbove(req.auth!);
    if (!empId && !hrOrMgr) return res.json({ exits: [], canReview: false });

    const [rows, empList] = await Promise.all([
      hrOrMgr
        ? db.select().from(exitRequests).where(eq(exitRequests.tenantId, tid)).orderBy(desc(exitRequests.createdAt))
        : db.select().from(exitRequests).where(and(eq(exitRequests.tenantId, tid), eq(exitRequests.employeeId, empId!))).orderBy(desc(exitRequests.createdAt)),
      db.select({ id: employees.id, fullName: employees.fullName, employeeCode: employees.employeeCode }).from(employees).where(eq(employees.tenantId, tid)),
    ]);
    const empMap = new Map(empList.map((e) => [e.id, e]));
    res.json({
      exits: rows.map((r) => ({
        ...r,
        employeeName: empMap.get(r.employeeId)?.fullName ?? "Employee",
        employeeCode: empMap.get(r.employeeId)?.employeeCode ?? "—",
      })),
      canReview: hrOrMgr,
      canClearDepartments: isHrOrAdmin(req.auth!),
    });
  } catch (err) {
    console.error("Exit load failed:", err);
    res.status(500).json({ error: "Failed to load exit records" });
  }
});

router.post("/exit", async (req: AuthRequest, res) => {
  try {
    const empId = req.auth!.employeeId;
    if (!empId) return res.status(400).json({ error: "No employee profile linked" });
    const schema = z.object({
      proposedLastWorkingDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reasonCategory: z.string().trim().min(2).max(60).default("career_growth"),
      reason: z.string().trim().min(5).max(1500),
      handoverNotes: z.string().trim().max(2000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid resignation details" });

    const today = new Date().toISOString().slice(0, 10);
    const [created] = await db
      .insert(exitRequests)
      .values({
        tenantId: req.auth!.tenantId,
        employeeId: empId,
        resignationDate: today,
        proposedLastWorkingDay: parsed.data.proposedLastWorkingDay,
        noticePeriodDays: 30,
        reasonCategory: parsed.data.reasonCategory,
        reason: parsed.data.reason,
        handoverNotes: parsed.data.handoverNotes || null,
        status: "submitted",
        checklist: DEFAULT_EXIT_CHECKLIST,
        clearances: {
          it: { status: "pending" },
          admin: { status: "pending" },
          department: { status: "pending" },
          finance: { status: "pending" },
          assets: { status: "pending" },
        },
      })
      .returning();

    await recordAuditLog({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "exit.resignation_submitted",
      resourceType: "exit_request",
      resourceId: created.id,
      ipAddress: req.ip,
    });

    res.status(201).json({ exit: created });
  } catch (err) {
    console.error("Resignation submit failed:", err);
    res.status(500).json({ error: "Failed to submit resignation" });
  }
});

router.post("/exit/:id/withdraw", async (req: AuthRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid exit ID" });
    const [existing] = await db
      .select()
      .from(exitRequests)
      .where(and(eq(exitRequests.id, id), eq(exitRequests.tenantId, req.auth!.tenantId)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Exit request not found" });
    if (existing.employeeId !== req.auth!.employeeId) return res.status(403).json({ error: "Forbidden" });

    const [updated] = await db
      .update(exitRequests)
      .set({ status: "withdrawal_requested", updatedAt: new Date() })
      .where(eq(exitRequests.id, id))
      .returning();
    res.json({ exit: updated });
  } catch (err) {
    console.error("Exit withdraw failed:", err);
    res.status(500).json({ error: "Failed to request withdrawal" });
  }
});

router.put("/exit/:id/checklist", async (req: AuthRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid exit ID" });
    const schema = z.object({ key: z.string().min(1), completed: z.boolean(), notes: z.string().max(400).optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid checklist update" });

    const [existing] = await db
      .select()
      .from(exitRequests)
      .where(and(eq(exitRequests.id, id), eq(exitRequests.tenantId, req.auth!.tenantId)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Exit request not found" });
    if (existing.employeeId !== req.auth!.employeeId && !isHrOrAdmin(req.auth!)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const nextChecklist = (existing.checklist || []).map((c) =>
      c.key === parsed.data.key
        ? { ...c, completed: parsed.data.completed, completedAt: parsed.data.completed ? new Date().toISOString() : null, notes: parsed.data.notes ?? c.notes }
        : c
    );
    const [updated] = await db
      .update(exitRequests)
      .set({ checklist: nextChecklist, updatedAt: new Date() })
      .where(eq(exitRequests.id, id))
      .returning();
    res.json({ exit: updated });
  } catch (err) {
    console.error("Exit checklist update failed:", err);
    res.status(500).json({ error: "Failed to update checklist" });
  }
});

router.post("/exit/:id/interview", async (req: AuthRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid exit ID" });
    const schema = z.object({
      rating: z.number().int().min(1).max(5),
      reasonDetails: z.string().trim().min(5).max(1000),
      feedback: z.string().trim().min(5).max(2000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid interview feedback" });

    const [existing] = await db
      .select()
      .from(exitRequests)
      .where(and(eq(exitRequests.id, id), eq(exitRequests.tenantId, req.auth!.tenantId)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Exit request not found" });
    if (existing.employeeId !== req.auth!.employeeId) return res.status(403).json({ error: "Forbidden" });

    const nextChecklist = (existing.checklist || []).map((c) =>
      c.key === "exit_interview" ? { ...c, completed: true, completedAt: new Date().toISOString() } : c
    );
    const [updated] = await db
      .update(exitRequests)
      .set({
        exitInterview: { ...parsed.data, submittedAt: new Date().toISOString() },
        checklist: nextChecklist,
        updatedAt: new Date(),
      })
      .where(eq(exitRequests.id, id))
      .returning();
    res.json({ exit: updated });
  } catch (err) {
    console.error("Exit interview failed:", err);
    res.status(500).json({ error: "Failed to submit exit interview" });
  }
});

router.post("/exit/:id/review", async (req: AuthRequest, res) => {
  try {
    if (!isManagerOrAbove(req.auth!)) return res.status(403).json({ error: "Forbidden" });
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid exit ID" });
    const schema = z.object({
      status: z.enum(["manager_approved", "hr_review", "notice_period", "withdrawn", "rejected", "separated"]),
      notes: z.string().trim().max(800).optional(),
      approvedLastWorkingDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid status" });

    const hr = isHrOrAdmin(req.auth!);
    if (["hr_review", "notice_period", "separated"].includes(parsed.data.status) && !hr) {
      return res.status(403).json({ error: "HR authorization required" });
    }

    const [updated] = await db
      .update(exitRequests)
      .set({
        status: parsed.data.status,
        ...(parsed.data.approvedLastWorkingDay ? { approvedLastWorkingDay: parsed.data.approvedLastWorkingDay } : {}),
        ...(hr
          ? { hrReviewedBy: req.auth!.userId, hrReviewedAt: new Date(), hrNotes: parsed.data.notes || null }
          : { managerReviewedBy: req.auth!.userId, managerReviewedAt: new Date(), managerNotes: parsed.data.notes || null }),
        updatedAt: new Date(),
      })
      .where(and(eq(exitRequests.id, id), eq(exitRequests.tenantId, req.auth!.tenantId)))
      .returning();
    if (!updated) return res.status(404).json({ error: "Exit request not found" });

    if (parsed.data.status === "notice_period" || parsed.data.status === "separated") {
      await db
        .update(onboardingRecords)
        .set({ lifecycleStage: parsed.data.status === "separated" ? "separated" : "notice_period", updatedAt: new Date() })
        .where(and(eq(onboardingRecords.tenantId, req.auth!.tenantId), eq(onboardingRecords.employeeId, updated.employeeId)));
    }
    res.json({ exit: updated });
  } catch (err) {
    console.error("Exit review failed:", err);
    res.status(500).json({ error: "Failed to review exit request" });
  }
});

router.put("/exit/:id/clearances", async (req: AuthRequest, res) => {
  try {
    if (!isHrOrAdmin(req.auth!)) return res.status(403).json({ error: "HR/Admin authorization required" });
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid exit ID" });
    const schema = z.object({
      department: z.enum(["it", "admin", "department", "finance", "assets"]),
      status: z.enum(["pending", "cleared", "issue"]),
      notes: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid clearance payload" });

    const [existing] = await db
      .select()
      .from(exitRequests)
      .where(and(eq(exitRequests.id, id), eq(exitRequests.tenantId, req.auth!.tenantId)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "Exit request not found" });

    const nextClearances = {
      ...existing.clearances,
      [parsed.data.department]: {
        status: parsed.data.status,
        clearedBy: req.auth!.fullName,
        clearedAt: parsed.data.status === "cleared" ? new Date().toISOString() : null,
        notes: parsed.data.notes || null,
      },
    };
    const [updated] = await db
      .update(exitRequests)
      .set({ clearances: nextClearances, updatedAt: new Date() })
      .where(eq(exitRequests.id, id))
      .returning();
    res.json({ exit: updated });
  } catch (err) {
    console.error("Clearance update failed:", err);
    res.status(500).json({ error: "Failed to update clearance" });
  }
});

export default router;
