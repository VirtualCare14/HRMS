import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  attendanceRecords,
  auditLogs,
  branches,
  departments,
  designations,
  employeeDocuments,
  employees,
  employmentHistory,
  leaveBalances,
  leaveRequests,
  leaveTypes,
  orgUnits,
  platformAdmins,
  roles,
  users,
  userSessions,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  canAssignRoleSlug,
  isTenantWideScope,
  PRIVILEGED_ASSIGNMENT_SLUGS,
  requireAuth,
  requirePermission,
  resolveAccessScope,
  resolveAllowedBranchIds,
} from "../middleware/auth.ts";
import { recordAuditLog } from "../services/realtime.ts";
import { csvCell, parsePositiveInt } from "../services/domainLogic.ts";
import {
  assignEmployeeToOrgUnit,
  buildUnitPath,
  getTenantHierarchyBundle,
  getUnitDescendantIds,
} from "../services/orgHierarchy.ts";

const router = Router();
router.use(requireAuth);

interface TenantRefInput {
  branchId?: number | null;
  departmentId?: number | null;
  designationId?: number | null;
  reportingManagerId?: number | null;
}

async function validateTenantReferences(
  tid: number,
  refs: TenantRefInput,
  currentEmpId?: number,
): Promise<{ status: number; error: string } | null> {
  if (refs.branchId !== undefined && refs.branchId !== null) {
    const [branch] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(and(eq(branches.id, refs.branchId), eq(branches.tenantId, tid)))
      .limit(1);
    if (!branch) {
      return { status: 400, error: "Selected branch does not belong to this organization" };
    }
  }

  if (refs.departmentId !== undefined && refs.departmentId !== null) {
    const [dept] = await db
      .select({ id: departments.id })
      .from(departments)
      .where(and(eq(departments.id, refs.departmentId), eq(departments.tenantId, tid)))
      .limit(1);
    if (!dept) {
      return { status: 400, error: "Selected department does not belong to this organization" };
    }
  }

  if (refs.designationId !== undefined && refs.designationId !== null) {
    const [desig] = await db
      .select({ id: designations.id })
      .from(designations)
      .where(and(eq(designations.id, refs.designationId), eq(designations.tenantId, tid)))
      .limit(1);
    if (!desig) {
      return { status: 400, error: "Selected designation does not belong to this organization" };
    }
  }

  if (refs.reportingManagerId !== undefined && refs.reportingManagerId !== null) {
    if (currentEmpId !== undefined && refs.reportingManagerId === currentEmpId) {
      return { status: 400, error: "An employee cannot be their own reporting manager" };
    }

    const [manager] = await db
      .select({
        id: employees.id,
        employmentStatus: employees.employmentStatus,
        reportingManagerId: employees.reportingManagerId,
      })
      .from(employees)
      .where(and(eq(employees.id, refs.reportingManagerId), eq(employees.tenantId, tid)))
      .limit(1);

    if (!manager) {
      return { status: 400, error: "Selected reporting manager does not belong to this organization" };
    }

    if (manager.employmentStatus === "inactive") {
      return { status: 400, error: "Cannot assign an inactive employee as reporting manager" };
    }

    if (currentEmpId !== undefined) {
      const visited = new Set<number>([currentEmpId, refs.reportingManagerId]);
      let nextManagerId = manager.reportingManagerId;
      while (nextManagerId !== null && nextManagerId !== undefined) {
        if (nextManagerId === currentEmpId) {
          return { status: 400, error: "Reporting manager assignment would create a reporting cycle" };
        }
        if (visited.has(nextManagerId)) {
          break;
        }
        visited.add(nextManagerId);
        const [ancestor] = await db
          .select({ reportingManagerId: employees.reportingManagerId })
          .from(employees)
          .where(and(eq(employees.id, nextManagerId), eq(employees.tenantId, tid)))
          .limit(1);
        nextManagerId = ancestor?.reportingManagerId ?? null;
      }
    }
  }

  return null;
}

async function checkDuplicateEmployeeEmail(
  tid: number,
  rawEmail: string,
  excludeEmpId?: number,
): Promise<{ status: number; error: string } | null> {
  const cleanEmail = rawEmail.trim().toLowerCase();
  if (!cleanEmail) return null;

  const conditions = [
    eq(employees.tenantId, tid),
    sql`LOWER(TRIM(${employees.email})) = ${cleanEmail}`,
  ];
  if (excludeEmpId !== undefined) {
    conditions.push(ne(employees.id, excludeEmpId));
  }

  const [dup] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(and(...conditions))
    .limit(1);

  if (dup) {
    return { status: 409, error: "An employee with this email already exists in this organization" };
  }
  return null;
}

function generateSecureTempPassword(): string {
  return `${crypto.randomBytes(10).toString("base64url")}A1!`;
}

async function resolveProvisionRole(
  tid: number,
  requestedRoleId: number | null | undefined,
  auth: NonNullable<AuthRequest["auth"]>,
): Promise<{ ok: true; role: typeof roles.$inferSelect } | { ok: false; status: number; error: string }> {
  let targetRole: typeof roles.$inferSelect | undefined;

  if (requestedRoleId !== undefined && requestedRoleId !== null) {
    const [found] = await db
      .select()
      .from(roles)
      .where(eq(roles.id, requestedRoleId))
      .limit(1);

    if (!found) {
      return { ok: false, status: 404, error: "Selected role was not found." };
    }
    if (found.tenantId !== tid) {
      return { ok: false, status: 403, error: "Forbidden: Cross-tenant role assignment is not allowed." };
    }
    targetRole = found;
  } else {
    const [defaultEmpRole] = await db
      .select()
      .from(roles)
      .where(and(eq(roles.tenantId, tid), eq(roles.slug, "employee")))
      .limit(1);

    if (!defaultEmpRole) {
      return { ok: false, status: 400, error: "Default employee role was not found for this organization." };
    }
    targetRole = defaultEmpRole;
  }

  const assignCheck = canAssignRoleSlug(auth, targetRole.slug);
  if (!assignCheck.ok) {
    return {
      ok: false,
      status: 403,
      error: assignCheck.error,
    };
  }

  return { ok: true, role: targetRole };
}

async function checkDuplicateUserEmail(
  _tid: number,
  cleanEmail: string,
): Promise<{ status: number; error: string } | null> {
  const [dupUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`LOWER(TRIM(${users.email})) = ${cleanEmail}`)
    .limit(1);

  if (dupUser) {
    return { status: 409, error: "A user account with this email already exists." };
  }
  return null;
}

function canManageEmployeeAccounts(auth: NonNullable<AuthRequest["auth"]>): boolean {
  return (
    auth.isPlatformAdmin ||
    auth.roleSlug === "org_owner" ||
    auth.roleSlug === "super_admin" ||
    Boolean(auth.permissions?.employees?.create)
  );
}

// Paginated, searchable, filterable, sortable Employee Directory
router.get("/", requirePermission("employees", "read"), async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const isBranchMgr = req.auth!.isBranchScoped;
    const allowedBranchIds = resolveAllowedBranchIds(req.auth!);
    const managerScoped = !isTenantWideScope(req.auth!) && !isBranchMgr;
    if (managerScoped && !req.auth!.employeeId) {
      const [deptList, branchList, desigList] = await Promise.all([
        db.select().from(departments).where(eq(departments.tenantId, tid)),
        db.select().from(branches).where(eq(branches.tenantId, tid)),
        db.select().from(designations).where(eq(designations.tenantId, tid)),
      ]);
      return res.json({
        employees: [],
        pagination: { page: 1, pageSize: 10, total: 0, totalPages: 1 },
        meta: {
          departments: deptList,
          branches: branchList,
          designations: desigList,
          managers: [],
        },
      });
    }

    const search = String(req.query.search || "").trim();
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : null;
    const branchId = req.query.branchId ? Number(req.query.branchId) : null;
    const orgUnitId = req.query.orgUnitId ? parsePositiveInt(req.query.orgUnitId) : null;
    const status = req.query.status ? String(req.query.status) : null;
    const employmentType = req.query.employmentType ? String(req.query.employmentType) : null;
    const sortBy = String(req.query.sortBy || "employeeCode");
    const sortDir = String(req.query.sortDir || "asc") === "desc" ? "desc" : "asc";
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(100, Math.max(5, Number(req.query.pageSize || 10)));

    const conditions = [eq(employees.tenantId, tid)];
    if (allowedBranchIds !== null) {
      if (allowedBranchIds.length === 0) {
        const [deptList, branchList, desigList] = await Promise.all([
          db.select().from(departments).where(eq(departments.tenantId, tid)),
          db.select().from(branches).where(eq(branches.tenantId, tid)),
          db.select().from(designations).where(eq(designations.tenantId, tid)),
        ]);
        return res.json({
          employees: [],
          pagination: { page: 1, pageSize, total: 0, totalPages: 1 },
          meta: { departments: deptList, branches: [], designations: desigList, managers: [] },
        });
      }
      conditions.push(inArray(employees.branchId, allowedBranchIds));
    }
    if (managerScoped && req.auth!.employeeId) {
      conditions.push(eq(employees.reportingManagerId, req.auth!.employeeId));
    }
    const hierarchyBundle = await getTenantHierarchyBundle(tid);
    if (orgUnitId) {
      const targetSubtree = getUnitDescendantIds(orgUnitId, hierarchyBundle.units);
      const matchingEmpIds = hierarchyBundle.assignments
        .filter((a) => targetSubtree.has(a.organizationalUnitId))
        .map((a) => a.employeeId);
      if (matchingEmpIds.length === 0) {
        return res.json({
          employees: [],
          pagination: { page: 1, pageSize, total: 0, totalPages: 1 },
          meta: { departments: [], branches: [], designations: [], managers: [], orgLevels: hierarchyBundle.levels },
        });
      }
      conditions.push(inArray(employees.id, matchingEmpIds));
    }
    if (departmentId) conditions.push(eq(employees.departmentId, departmentId));
    if (branchId && (allowedBranchIds === null || allowedBranchIds.includes(branchId))) {
      conditions.push(eq(employees.branchId, branchId));
    }
    if (status && status !== "all") conditions.push(eq(employees.employmentStatus, status));
    if (employmentType && employmentType !== "all") {
      conditions.push(eq(employees.employmentType, employmentType));
    }
    if (search) {
      conditions.push(
        or(
          ilike(employees.fullName, `%${search}%`),
          ilike(employees.email, `%${search}%`),
          ilike(employees.employeeCode, `%${search}%`)
        )!
      );
    }

    const whereClause = and(...conditions);

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(employees)
      .where(whereClause);

    const sortColumn =
      sortBy === "fullName"
        ? employees.fullName
        : sortBy === "dateOfJoining"
        ? employees.dateOfJoining
        : sortBy === "employmentStatus"
        ? employees.employmentStatus
        : employees.employeeCode;

    const rows = await db
      .select()
      .from(employees)
      .where(whereClause)
      .orderBy(sortDir === "desc" ? desc(sortColumn) : asc(sortColumn))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const [deptList, branchList, desigList, allEmps] = await Promise.all([
      db.select().from(departments).where(eq(departments.tenantId, tid)),
      db.select().from(branches).where(eq(branches.tenantId, tid)),
      db.select().from(designations).where(eq(designations.tenantId, tid)),
      db
        .select({ id: employees.id, fullName: employees.fullName })
        .from(employees)
        .where(eq(employees.tenantId, tid)),
    ]);

    const deptMap = Object.fromEntries(deptList.map((d) => [d.id, d.name]));
    const branchMap = Object.fromEntries(branchList.map((b) => [b.id, b.name]));
    const desigMap = Object.fromEntries(desigList.map((d) => [d.id, d.title]));
    const mgrMap = Object.fromEntries(allEmps.map((e) => [e.id, e.fullName]));

    const enriched = rows.map((emp) => {
      const assign = hierarchyBundle.activeAssignmentByEmp.get(emp.id) ?? null;
      const orgPath = assign
        ? buildUnitPath(assign.organizationalUnitId, hierarchyBundle.unitMap, hierarchyBundle.levelMap)
        : [];
      return {
        ...emp,
        departmentName: emp.departmentId ? deptMap[emp.departmentId] || "Unassigned" : "Unassigned",
        branchName: emp.branchId ? branchMap[emp.branchId] || "Unassigned" : "Unassigned",
        designationTitle: emp.designationId ? desigMap[emp.designationId] || "Member" : "Member",
        reportingManagerName: emp.reportingManagerId ? mgrMap[emp.reportingManagerId] || "—" : "—",
        orgUnitId: assign?.organizationalUnitId ?? null,
        orgPath,
        orgPathText: orgPath.map((p) => p.unitName).join(" / ") || null,
      };
    });

    const visibleBranchMeta =
      allowedBranchIds === null
        ? branchList
        : branchList.filter((b) => allowedBranchIds.includes(b.id));
    const visibleDeptMeta =
      allowedBranchIds === null
        ? deptList
        : deptList.filter((d) => d.branchId === null || allowedBranchIds.includes(d.branchId));
    const visibleDeptMetaIds = new Set(visibleDeptMeta.map((d) => d.id));
    const visibleDesigMeta =
      allowedBranchIds === null
        ? desigList
        : desigList.filter((d) => d.departmentId === null || visibleDeptMetaIds.has(d.departmentId));

    res.json({
      employees: enriched,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      meta: {
        departments: visibleDeptMeta,
        branches: visibleBranchMeta,
        designations: visibleDesigMeta,
        orgLevels: hierarchyBundle.levels,
        managers: managerScoped
          ? allEmps.filter((e) => e.id === req.auth!.employeeId)
          : allEmps,
      },
    });
  } catch (err) {
    console.error("Employee directory query failed:", err);
    res.status(500).json({ error: "Failed to load employees" });
  }
});

// CSV Export
router.get("/export", requirePermission("employees", "export"), async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const managerScoped = !isTenantWideScope(req.auth!);
    if (managerScoped && !req.auth!.employeeId) {
      return res.status(403).json({
        error: "Forbidden: No employee profile is linked to your manager account.",
      });
    }

    const rows = await db
      .select()
      .from(employees)
      .where(
        managerScoped && req.auth!.employeeId
          ? and(eq(employees.tenantId, tid), eq(employees.reportingManagerId, req.auth!.employeeId))
          : eq(employees.tenantId, tid)
      )
      .orderBy(asc(employees.employeeCode));

    const [deptList, branchList, desigList] = await Promise.all([
      db.select().from(departments).where(eq(departments.tenantId, tid)),
      db.select().from(branches).where(eq(branches.tenantId, tid)),
      db.select().from(designations).where(eq(designations.tenantId, tid)),
    ]);
    const deptMap = Object.fromEntries(deptList.map((d) => [d.id, d.name]));
    const branchMap = Object.fromEntries(branchList.map((b) => [b.id, b.name]));
    const desigMap = Object.fromEntries(desigList.map((d) => [d.id, d.title]));

    const header = [
      "Employee Code",
      "Full Name",
      "Email",
      "Phone",
      "Department",
      "Designation",
      "Branch",
      "Employment Type",
      "Status",
      "Date of Joining",
    ];
    const csvLines = [
      header.join(","),
      ...rows.map((r) =>
        [
          csvCell(r.employeeCode),
          csvCell(r.fullName),
          csvCell(r.email),
          csvCell(r.phone || ""),
          csvCell((r.departmentId && deptMap[r.departmentId]) || ""),
          csvCell((r.designationId && desigMap[r.designationId]) || ""),
          csvCell((r.branchId && branchMap[r.branchId]) || ""),
          csvCell(r.employmentType),
          csvCell(r.employmentStatus),
          csvCell(r.dateOfJoining),
        ].join(",")
      ),
    ];

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="employees-${req.auth!.workspaceCode}.csv"`);
    res.send(csvLines.join("\n"));
  } catch (err) {
    console.error("Employee CSV export failed:", err);
    res.status(500).json({ error: "Failed to export employee directory" });
  }
});

// P1: Detect potential duplicate employee records (matching email or employee code)
router.get("/duplicates", requirePermission("employees", "read"), async (req: AuthRequest, res) => {
  try {
    if (!isTenantWideScope(req.auth!)) {
      return res.status(403).json({ error: "Forbidden: Tenant-wide employee read access required." });
    }
    const tid = req.auth!.tenantId;
    const rows = await db
      .select({
        id: employees.id,
        employeeCode: employees.employeeCode,
        fullName: employees.fullName,
        email: employees.email,
        phone: employees.phone,
        employmentStatus: employees.employmentStatus,
      })
      .from(employees)
      .where(eq(employees.tenantId, tid))
      .orderBy(asc(employees.id));

    const byEmail = new Map<string, typeof rows>();
    const byPhone = new Map<string, typeof rows>();
    for (const r of rows) {
      const em = r.email.trim().toLowerCase();
      if (em) {
        const list = byEmail.get(em) ?? [];
        list.push(r);
        byEmail.set(em, list);
      }
      const ph = (r.phone || "").replace(/\D+/g, "");
      if (ph.length >= 7) {
        const list = byPhone.get(ph) ?? [];
        list.push(r);
        byPhone.set(ph, list);
      }
    }

    const emailDuplicates = Array.from(byEmail.entries())
      .filter(([, list]) => list.length > 1)
      .map(([value, records]) => ({ field: "email", value, records }));
    const phoneDuplicates = Array.from(byPhone.entries())
      .filter(([, list]) => list.length > 1)
      .map(([value, records]) => ({ field: "phone", value, records }));

    res.json({ duplicates: [...emailDuplicates, ...phoneDuplicates] });
  } catch (err) {
    console.error("Duplicate detection failed:", err);
    res.status(500).json({ error: "Failed to check duplicate employees" });
  }
});

// P1: Preview bulk CSV import with row-level validation & duplicate flagging
router.post("/bulk-import/preview", requirePermission("employees", "create"), async (req: AuthRequest, res) => {
  try {
    const rawRows: unknown[] | null = Array.isArray(req.body?.rows) ? req.body.rows : null;
    if (!rawRows || rawRows.length === 0) {
      return res.status(400).json({ error: "Provide at least one row to preview." });
    }
    if (rawRows.length > 500) {
      return res.status(400).json({ error: "Maximum 500 rows can be previewed at once." });
    }

    const tid = req.auth!.tenantId;
    const existing = await db
      .select({ email: employees.email, employeeCode: employees.employeeCode })
      .from(employees)
      .where(eq(employees.tenantId, tid));

    const existingEmails = new Set(existing.map((e) => e.email.trim().toLowerCase()));
    const existingCodes = new Set(existing.map((e) => e.employeeCode.trim().toUpperCase()));
    const seenEmails = new Set<string>();
    const seenCodes = new Set<string>();

    const rowSchema = z.object({
      employeeCode: z.string().trim().min(2, "Employee code must be at least 2 characters."),
      fullName: z.string().trim().min(2, "Full name must be at least 2 characters."),
      email: z.string().trim().max(254).email("Invalid email address."),
      phone: z.string().trim().optional(),
      dateOfJoining: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format.").optional(),
      employmentType: z.enum(["full_time", "part_time", "contract", "intern"]).optional(),
    });

    interface PreviewRow {
      rowIndex: number;
      valid: boolean;
      isDuplicate: boolean;
      errors: string[];
      warnings: string[];
      normalized: {
        employeeCode: string;
        fullName: string;
        email: string;
        phone: string;
        dateOfJoining: string;
        employmentType: "full_time" | "part_time" | "contract" | "intern";
      } | null;
    }

    const preview: PreviewRow[] = rawRows.map((row: unknown, index: number) => {
      const parsed = rowSchema.safeParse(row);
      if (!parsed.success) {
        return {
          rowIndex: index + 1,
          valid: false,
          isDuplicate: false,
          errors: parsed.error.issues.map((i) => i.message),
          warnings: [],
          normalized: null,
        };
      }
      const code = parsed.data.employeeCode.toUpperCase();
      const email = parsed.data.email.toLowerCase();
      const errors: string[] = [];
      const warnings: string[] = [];
      let isDuplicate = false;

      if (existingCodes.has(code) || seenCodes.has(code)) {
        errors.push(`Duplicate employee code: ${code}`);
        isDuplicate = true;
      }
      if (existingEmails.has(email) || seenEmails.has(email)) {
        errors.push(`Duplicate email address: ${email}`);
        isDuplicate = true;
      }
      if (!parsed.data.dateOfJoining) {
        warnings.push("Date of joining missing; today's date will be used.");
      }
      seenCodes.add(code);
      seenEmails.add(email);

      return {
        rowIndex: index + 1,
        valid: errors.length === 0,
        isDuplicate,
        errors,
        warnings,
        normalized: {
          employeeCode: code,
          fullName: parsed.data.fullName,
          email,
          phone: parsed.data.phone || "",
          dateOfJoining: parsed.data.dateOfJoining || new Date().toISOString().slice(0, 10),
          employmentType: parsed.data.employmentType || "full_time",
        },
      };
    });

    const validCount = preview.filter((r) => r.valid).length;
    const duplicateCount = preview.filter((r) => r.isDuplicate).length;
    res.json({
      totalRows: preview.length,
      validCount,
      duplicateCount,
      invalidCount: preview.length - validCount,
      rows: preview,
    });
  } catch (err) {
    console.error("Bulk import preview failed:", err);
    res.status(500).json({ error: "Failed to preview import rows" });
  }
});

// Single employee detail (profile, employment, attendance, leave, documents, history)
router.get("/:id", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = parsePositiveInt(req.params.id);
    if (!empId) {
      return res.status(400).json({ error: "Invalid employee ID." });
    }

    // Allow employees to view their own record via ESS even without directory permission
    if (
      req.auth!.employeeId !== empId &&
      !req.auth!.isPlatformAdmin &&
      req.auth!.roleSlug !== "org_owner" &&
      req.auth!.roleSlug !== "super_admin"
    ) {
      const canReadEmployees = req.auth!.permissions?.employees?.read;
      if (!canReadEmployees) {
        return res.status(403).json({ error: "Forbidden" });
      }
    }

    const [emp] = await db
      .select()
      .from(employees)
      .where(and(eq(employees.id, empId), eq(employees.tenantId, tid)))
      .limit(1);

    if (!emp) {
      return res.status(404).json({ error: "Employee not found" });
    }

    const scope = resolveAccessScope(req.auth!);
    if (
      (scope === "manager_mss" || scope === "employee_ess") &&
      emp.id !== req.auth!.employeeId &&
      !(scope === "manager_mss" && req.auth!.employeeId && emp.reportingManagerId === req.auth!.employeeId)
    ) {
      return res.status(403).json({
        error: "Forbidden: You can only view your own profile or your direct reports.",
      });
    }

    const [
      deptList,
      branchList,
      desigList,
      docs,
      history,
      recentAttendance,
      balances,
      leaves,
      types,
    ] = await Promise.all([
      db.select().from(departments).where(eq(departments.tenantId, tid)),
      db.select().from(branches).where(eq(branches.tenantId, tid)),
      db.select().from(designations).where(eq(designations.tenantId, tid)),
      db
        .select()
        .from(employeeDocuments)
        .where(and(eq(employeeDocuments.tenantId, tid), eq(employeeDocuments.employeeId, empId)))
        .orderBy(desc(employeeDocuments.createdAt)),
      db
        .select()
        .from(employmentHistory)
        .where(and(eq(employmentHistory.tenantId, tid), eq(employmentHistory.employeeId, empId)))
        .orderBy(desc(employmentHistory.createdAt)),
      db
        .select()
        .from(attendanceRecords)
        .where(and(eq(attendanceRecords.tenantId, tid), eq(attendanceRecords.employeeId, empId)))
        .orderBy(desc(attendanceRecords.attendanceDate))
        .limit(20),
      db
        .select()
        .from(leaveBalances)
        .where(and(eq(leaveBalances.tenantId, tid), eq(leaveBalances.employeeId, empId))),
      db
        .select()
        .from(leaveRequests)
        .where(and(eq(leaveRequests.tenantId, tid), eq(leaveRequests.employeeId, empId)))
        .orderBy(desc(leaveRequests.createdAt))
        .limit(15),
      db.select().from(leaveTypes).where(eq(leaveTypes.tenantId, tid)),
    ]);

    const manager = emp.reportingManagerId
      ? (
          await db
            .select({ id: employees.id, fullName: employees.fullName, employeeCode: employees.employeeCode })
            .from(employees)
            .where(and(eq(employees.id, emp.reportingManagerId), eq(employees.tenantId, tid)))
            .limit(1)
        )[0] || null
      : null;

    const deptMap = Object.fromEntries(deptList.map((d) => [d.id, d.name]));
    const branchMap = Object.fromEntries(branchList.map((b) => [b.id, b.name]));
    const desigMap = Object.fromEntries(desigList.map((d) => [d.id, d.title]));
    const leaveTypeMap = Object.fromEntries(types.map((t) => [t.id, t]));

    const hierarchyBundle = await getTenantHierarchyBundle(tid);
    const activeOrgAssign = hierarchyBundle.activeAssignmentByEmp.get(emp.id) ?? null;
    const orgPath = activeOrgAssign
      ? buildUnitPath(activeOrgAssign.organizationalUnitId, hierarchyBundle.unitMap, hierarchyBundle.levelMap)
      : [];

    res.json({
      employee: {
        ...emp,
        departmentName: emp.departmentId ? deptMap[emp.departmentId] : null,
        branchName: emp.branchId ? branchMap[emp.branchId] : null,
        designationTitle: emp.designationId ? desigMap[emp.designationId] : null,
        orgUnitId: activeOrgAssign?.organizationalUnitId ?? null,
        orgPath,
        orgPathText: orgPath.map((p) => p.unitName).join(" / ") || null,
        reportingManager: manager,
      },
      documents: docs,
      history,
      attendance: recentAttendance,
      leaveBalances: balances.map((b) => ({
        ...b,
        leaveTypeName: leaveTypeMap[b.leaveTypeId]?.name || "Leave",
        leaveTypeCode: leaveTypeMap[b.leaveTypeId]?.code || "LV",
      })),
      leaveRequests: leaves.map((l) => ({
        ...l,
        leaveTypeName: leaveTypeMap[l.leaveTypeId]?.name || "Leave",
      })),
    });
  } catch (err) {
    console.error("Failed to fetch employee details:", err);
    res.status(500).json({ error: "Failed to load employee details" });
  }
});

const createEmployeeSchema = z.object({
  employeeCode: z.string().min(2),
  fullName: z.string().min(2),
  email: z
    .string()
    .trim()
    .max(254, "Email must be 254 characters or fewer")
    .email("Please enter a valid email address"),
  phone: z.string().optional(),
  dob: z.string().optional(),
  gender: z.string().optional(),
  address: z.string().optional(),
  avatarUrl: z
    .string()
    .max(1_000_000, "Photo payload is too large")
    .refine(
      (val) =>
        val === "" ||
        val.startsWith("data:image/") ||
        val.startsWith("https://") ||
        val.startsWith("http://") ||
        val.startsWith("/"),
      "Photo must be an image upload or valid image URL"
    )
    .nullable()
    .optional(),
  dateOfJoining: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  branchId: z.number().int().positive().nullable().optional(),
  departmentId: z.number().int().positive().nullable().optional(),
  organizationalUnitId: z.number().int().positive().nullable().optional(),
  designationId: z.number().int().positive().nullable().optional(),
  reportingManagerId: z.number().int().positive().nullable().optional(),
  employmentType: z.enum(["full_time", "part_time", "contract", "intern"]).default("full_time"),
  employmentStatus: z.enum(["active", "probation", "notice_period", "on_leave", "inactive"]).default("active"),
  probationEndDate: z.string().optional(),
  createLogin: z.boolean().optional(),
  roleId: z.number().int().positive().nullable().optional(),
});

router.post("/", requirePermission("employees", "create"), async (req: AuthRequest, res) => {
  try {
    const parsed = createEmployeeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid employee fields" });
    }
    const tid = req.auth!.tenantId;
    const {
      createLogin,
      roleId: requestedRoleId,
      organizationalUnitId: requestedOrgUnitId,
      ...employeeFields
    } = parsed.data;
    const cleanEmail = employeeFields.email.trim().toLowerCase();

    const allowedBranchIds = resolveAllowedBranchIds(req.auth!);
    if (req.auth!.isBranchScoped) {
      const targetBranchId = employeeFields.branchId ?? req.auth!.activeBranchId ?? allowedBranchIds?.[0] ?? null;
      if (!targetBranchId || !allowedBranchIds?.includes(targetBranchId)) {
        return res.status(403).json({ error: "Forbidden: You can only add employees to your assigned branch(es)." });
      }
      employeeFields.branchId = targetBranchId;
    } else if (!employeeFields.branchId && req.auth!.activeBranchId !== null) {
      employeeFields.branchId = req.auth!.activeBranchId;
    }

    if (requestedOrgUnitId !== undefined && requestedOrgUnitId !== null) {
      const [unit] = await db
        .select()
        .from(orgUnits)
        .where(and(eq(orgUnits.id, requestedOrgUnitId), eq(orgUnits.tenantId, tid)))
        .limit(1);
      if (!unit) {
        return res.status(400).json({ error: "Selected organizational unit does not belong to this organization" });
      }
      if (unit.status !== "active") {
        return res.status(400).json({ error: "Cannot assign employee to an inactive organizational unit" });
      }
    }

    const refError = await validateTenantReferences(tid, employeeFields);
    if (refError) {
      return res.status(refError.status).json({ error: refError.error });
    }

    const dupEmailError = await checkDuplicateEmployeeEmail(tid, cleanEmail);
    if (dupEmailError) {
      return res.status(dupEmailError.status).json({ error: dupEmailError.error });
    }

    let resolvedRole: typeof roles.$inferSelect | null = null;
    let tempPassword: string | null = null;
    let passwordHash: string | null = null;

    if (createLogin) {
      const dupUserError = await checkDuplicateUserEmail(tid, cleanEmail);
      if (dupUserError) {
        return res.status(dupUserError.status).json({ error: dupUserError.error });
      }

      const roleResult = await resolveProvisionRole(tid, requestedRoleId, req.auth!);
      if (!roleResult.ok) {
        return res.status(roleResult.status).json({ error: roleResult.error });
      }
      resolvedRole = roleResult.role;
      tempPassword = generateSecureTempPassword();
      passwordHash = await bcrypt.hash(tempPassword, 10);
    }

    const result = await db.transaction(async (tx) => {
      let createdUser: typeof users.$inferSelect | null = null;

      if (createLogin && resolvedRole && passwordHash) {
        const [u] = await tx
          .insert(users)
          .values({
            uid: `usr-${crypto.randomUUID()}`,
            tenantId: tid,
            roleId: resolvedRole.id,
            email: cleanEmail,
            mobile: employeeFields.phone || null,
            passwordHash,
            fullName: employeeFields.fullName.trim(),
            isActive: true,
            mustChangePassword: true,
            isDemo: false,
          })
          .returning();
        createdUser = u;
      }

      const [created] = await tx
        .insert(employees)
        .values({
          tenantId: tid,
          userId: createdUser ? createdUser.id : null,
          ...employeeFields,
          avatarUrl: employeeFields.avatarUrl ? employeeFields.avatarUrl : null,
          email: cleanEmail,
          isDemo: false,
        })
        .returning();

      const tenantLeaveTypes = await tx
        .select()
        .from(leaveTypes)
        .where(eq(leaveTypes.tenantId, tid));

      const year = new Date().getFullYear();
      if (tenantLeaveTypes.length > 0) {
        await tx.insert(leaveBalances).values(
          tenantLeaveTypes.map((lt) => ({
            tenantId: tid,
            employeeId: created.id,
            leaveTypeId: lt.id,
            year,
            allocated: lt.annualAllocation,
            used: "0.0",
            pending: "0.0",
            carriedForward: "0.0",
          })),
        );
      }

      await tx.insert(employmentHistory).values({
        tenantId: tid,
        employeeId: created.id,
        eventType: "hired",
        description: `Added employee ${created.fullName} (${created.employeeCode})`,
        newValue: created.employmentStatus,
        effectiveDate: created.dateOfJoining,
        createdBy: req.auth!.userId,
      });

      await tx.insert(auditLogs).values({
        tenantId: tid,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: "employee.created",
        resourceType: "employee",
        resourceId: String(created.id),
        details: {
          employeeCode: created.employeeCode,
          fullName: created.fullName,
          loginProvisioned: Boolean(createdUser),
          ...(createdUser ? { userId: createdUser.id, roleId: createdUser.roleId } : {}),
        },
        ipAddress: req.ip || null,
      });

      return { created, createdUser };
    });

    if (requestedOrgUnitId !== undefined && requestedOrgUnitId !== null) {
      await assignEmployeeToOrgUnit(tid, {
        employeeId: result.created.id,
        organizationalUnitId: requestedOrgUnitId,
        effectiveDate: result.created.dateOfJoining,
        assignedByUserId: req.auth!.userId,
        remarks: "Initial assignment on employee creation",
      });
    } else if (result.created.departmentId) {
      const [legacyUnit] = await db
        .select({ id: orgUnits.id })
        .from(orgUnits)
        .where(and(eq(orgUnits.tenantId, tid), eq(orgUnits.legacyDepartmentId, result.created.departmentId)))
        .limit(1);
      if (legacyUnit) {
        await assignEmployeeToOrgUnit(tid, {
          employeeId: result.created.id,
          organizationalUnitId: legacyUnit.id,
          effectiveDate: result.created.dateOfJoining,
          assignedByUserId: req.auth!.userId,
          remarks: "Initial assignment synced from department",
        });
      }
    }

    if (result.createdUser && tempPassword) {
      return res.status(201).json({
        employee: result.created,
        user: {
          id: result.createdUser.id,
          email: result.createdUser.email,
          roleId: result.createdUser.roleId,
          mustChangePassword: result.createdUser.mustChangePassword,
          isActive: result.createdUser.isActive,
        },
        temporaryPassword: tempPassword,
      });
    }

    res.status(201).json({ employee: result.created });
  } catch (err) {
    console.error("Create employee failed:", err);
    res.status(500).json({ error: "Failed to create employee. Employee code may already exist." });
  }
});

const provisionAccessSchema = z.object({
  roleId: z.number().int().positive().nullable().optional(),
});

router.post("/:id/provision-access", requirePermission("employees", "create"), async (req: AuthRequest, res) => {
  try {
    if (!canManageEmployeeAccounts(req.auth!)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const tid = req.auth!.tenantId;
    const empId = Number(req.params.id);
    if (!Number.isInteger(empId) || empId <= 0) {
      return res.status(400).json({ error: "Invalid employee ID" });
    }

    const parsed = provisionAccessSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid request payload" });
    }

    const [emp] = await db
      .select()
      .from(employees)
      .where(and(eq(employees.id, empId), eq(employees.tenantId, tid)))
      .limit(1);

    if (!emp) {
      return res.status(404).json({ error: "Employee not found" });
    }

    const scope = resolveAccessScope(req.auth!);
    if (
      (scope === "manager_mss" || scope === "employee_ess") &&
      emp.id !== req.auth!.employeeId &&
      !(scope === "manager_mss" && req.auth!.employeeId && emp.reportingManagerId === req.auth!.employeeId)
    ) {
      return res.status(403).json({
        error: "Forbidden: You can only view your own profile or your direct reports.",
      });
    }

    if (emp.userId !== null) {
      return res.status(409).json({
        error: "Employee already has a linked login account. Use reset-login to issue new credentials.",
      });
    }

    const cleanEmail = (emp.email || "").trim().toLowerCase();
    if (!cleanEmail) {
      return res.status(400).json({ error: "Employee must have a valid email address before provisioning login access." });
    }

    const dupUserError = await checkDuplicateUserEmail(tid, cleanEmail);
    if (dupUserError) {
      return res.status(dupUserError.status).json({ error: dupUserError.error });
    }

    const roleResult = await resolveProvisionRole(tid, parsed.data.roleId, req.auth!);
    if (!roleResult.ok) {
      return res.status(roleResult.status).json({ error: roleResult.error });
    }

    const tempPassword = generateSecureTempPassword();
    const passwordHash = await bcrypt.hash(tempPassword, 10);

    const createdUser = await db.transaction(async (tx) => {
      const [freshEmp] = await tx
        .select({ id: employees.id, userId: employees.userId })
        .from(employees)
        .where(and(eq(employees.id, empId), eq(employees.tenantId, tid)))
        .limit(1);

      if (!freshEmp || freshEmp.userId !== null) {
        throw Object.assign(new Error("ALREADY_LINKED"), { code: "ALREADY_LINKED" });
      }

      const [u] = await tx
        .insert(users)
        .values({
          uid: `usr-${crypto.randomUUID()}`,
          tenantId: tid,
          roleId: roleResult.role.id,
          email: cleanEmail,
          mobile: emp.phone || null,
          passwordHash,
          fullName: emp.fullName.trim(),
          isActive: true,
          mustChangePassword: true,
          isDemo: false,
        })
        .returning();

      const updatedRows = await tx
        .update(employees)
        .set({ userId: u.id })
        .where(and(eq(employees.id, empId), eq(employees.tenantId, tid), isNull(employees.userId)))
        .returning({ id: employees.id });

      if (updatedRows.length === 0) {
        throw Object.assign(new Error("ALREADY_LINKED"), { code: "ALREADY_LINKED" });
      }

      await tx.insert(auditLogs).values({
        tenantId: tid,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: "employee.access_provisioned",
        resourceType: "employee",
        resourceId: String(empId),
        details: { userId: u.id, roleId: u.roleId, email: u.email },
        ipAddress: req.ip || null,
      });

      return u;
    });

    return res.status(201).json({
      employeeId: emp.id,
      user: {
        id: createdUser.id,
        email: createdUser.email,
        roleId: createdUser.roleId,
        mustChangePassword: createdUser.mustChangePassword,
        isActive: createdUser.isActive,
      },
      temporaryPassword: tempPassword,
    });
  } catch (err: any) {
    if (err?.code === "ALREADY_LINKED") {
      return res.status(409).json({
        error: "Employee already has a linked login account. Use reset-login to issue new credentials.",
      });
    }
    console.error("Provision employee access failed:", err);
    return res.status(500).json({ error: "Failed to provision employee login access" });
  }
});

router.post("/:id/reset-login", requirePermission("employees", "create"), async (req: AuthRequest, res) => {
  try {
    if (!canManageEmployeeAccounts(req.auth!)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const tid = req.auth!.tenantId;
    const empId = Number(req.params.id);
    if (!Number.isInteger(empId) || empId <= 0) {
      return res.status(400).json({ error: "Invalid employee ID" });
    }

    const [emp] = await db
      .select()
      .from(employees)
      .where(and(eq(employees.id, empId), eq(employees.tenantId, tid)))
      .limit(1);

    if (!emp) {
      return res.status(404).json({ error: "Employee not found" });
    }

    const scope = resolveAccessScope(req.auth!);
    if (
      (scope === "manager_mss" || scope === "employee_ess") &&
      emp.id !== req.auth!.employeeId &&
      !(scope === "manager_mss" && req.auth!.employeeId && emp.reportingManagerId === req.auth!.employeeId)
    ) {
      return res.status(403).json({
        error: "Forbidden: You can only view your own profile or your direct reports.",
      });
    }
    if (!emp.userId) {
      return res.status(400).json({ error: "Employee does not have a linked login account yet." });
    }

    const [linkedUser] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, emp.userId), eq(users.tenantId, tid)))
      .limit(1);

    if (!linkedUser) {
      return res.status(404).json({ error: "Linked user account not found" });
    }

    const [platformRow] = await db
      .select({ id: platformAdmins.id })
      .from(platformAdmins)
      .where(eq(platformAdmins.userId, linkedUser.id))
      .limit(1);

    if (platformRow) {
      return res.status(403).json({ error: "Forbidden: Platform admin accounts cannot be reset here." });
    }

    const [linkedRole] = await db
      .select({ slug: roles.slug })
      .from(roles)
      .where(and(eq(roles.id, linkedUser.roleId), eq(roles.tenantId, tid)))
      .limit(1);

    if (
      linkedRole &&
      PRIVILEGED_ASSIGNMENT_SLUGS.has(linkedRole.slug) &&
      !req.auth!.isPlatformAdmin &&
      req.auth!.roleSlug !== "org_owner"
    ) {
      return res.status(403).json({
        error: "Forbidden: Only an Organisation Owner or Platform Admin can reset this account.",
      });
    }

    const tempPassword = generateSecureTempPassword();
    const passwordHash = await bcrypt.hash(tempPassword, 10);

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash, mustChangePassword: true })
        .where(and(eq(users.id, linkedUser.id), eq(users.tenantId, tid)));

      await tx
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(userSessions.userId, linkedUser.id),
            eq(userSessions.tenantId, tid),
            isNull(userSessions.revokedAt),
          ),
        );

      await tx.insert(auditLogs).values({
        tenantId: tid,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: "employee.login_reset",
        resourceType: "employee",
        resourceId: String(empId),
        details: { userId: linkedUser.id },
        ipAddress: req.ip || null,
      });
    });

    return res.json({
      employeeId: emp.id,
      userId: linkedUser.id,
      mustChangePassword: true,
      temporaryPassword: tempPassword,
    });
  } catch (err) {
    console.error("Reset employee login failed:", err);
    return res.status(500).json({ error: "Failed to reset employee login credentials" });
  }
});

const accountStatusSchema = z.object({
  isActive: z.boolean(),
});

router.patch("/:id/account-status", requirePermission("employees", "update"), async (req: AuthRequest, res) => {
  try {
    if (!canManageEmployeeAccounts(req.auth!)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const tid = req.auth!.tenantId;
    const empId = Number(req.params.id);
    if (!Number.isInteger(empId) || empId <= 0) {
      return res.status(400).json({ error: "Invalid employee ID" });
    }

    const parsed = accountStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid account status payload" });
    }

    const [emp] = await db
      .select()
      .from(employees)
      .where(and(eq(employees.id, empId), eq(employees.tenantId, tid)))
      .limit(1);

    if (!emp) {
      return res.status(404).json({ error: "Employee not found" });
    }

    const scope = resolveAccessScope(req.auth!);
    if (
      (scope === "manager_mss" || scope === "employee_ess") &&
      emp.id !== req.auth!.employeeId &&
      !(scope === "manager_mss" && req.auth!.employeeId && emp.reportingManagerId === req.auth!.employeeId)
    ) {
      return res.status(403).json({
        error: "Forbidden: You can only view your own profile or your direct reports.",
      });
    }
    if (!emp.userId) {
      return res.status(400).json({ error: "Employee does not have a linked login account." });
    }

    const [linkedUser] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, emp.userId), eq(users.tenantId, tid)))
      .limit(1);

    if (!linkedUser) {
      return res.status(404).json({ error: "Linked user account not found" });
    }

    if (linkedUser.id === req.auth!.userId && !parsed.data.isActive) {
      return res.status(400).json({ error: "You cannot deactivate your own active login account." });
    }

    const [platformRow] = await db
      .select({ id: platformAdmins.id })
      .from(platformAdmins)
      .where(eq(platformAdmins.userId, linkedUser.id))
      .limit(1);

    if (platformRow) {
      return res.status(403).json({ error: "Forbidden: Platform admin accounts cannot be modified here." });
    }

    const [linkedRole] = await db
      .select({ slug: roles.slug })
      .from(roles)
      .where(and(eq(roles.id, linkedUser.roleId), eq(roles.tenantId, tid)))
      .limit(1);

    if (
      linkedRole &&
      PRIVILEGED_ASSIGNMENT_SLUGS.has(linkedRole.slug) &&
      !req.auth!.isPlatformAdmin &&
      req.auth!.roleSlug !== "org_owner"
    ) {
      return res.status(403).json({
        error: "Forbidden: Only an Organisation Owner or Platform Admin can modify this account's status.",
      });
    }

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ isActive: parsed.data.isActive })
        .where(and(eq(users.id, linkedUser.id), eq(users.tenantId, tid)));

      if (!parsed.data.isActive) {
        await tx
          .update(userSessions)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(userSessions.userId, linkedUser.id),
              eq(userSessions.tenantId, tid),
              isNull(userSessions.revokedAt),
            ),
          );
      }

      await tx.insert(auditLogs).values({
        tenantId: tid,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: parsed.data.isActive ? "employee.account_activated" : "employee.account_deactivated",
        resourceType: "employee",
        resourceId: String(empId),
        details: { userId: linkedUser.id, isActive: parsed.data.isActive },
        ipAddress: req.ip || null,
      });
    });

    return res.json({
      employeeId: emp.id,
      userId: linkedUser.id,
      isActive: parsed.data.isActive,
    });
  } catch (err) {
    console.error("Update employee account status failed:", err);
    return res.status(500).json({ error: "Failed to update employee account status" });
  }
});

// Update / transfer / lifecycle changes
router.put("/:id", requirePermission("employees", "update"), async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = parsePositiveInt(req.params.id);
    if (!empId) {
      return res.status(400).json({ error: "Invalid employee ID." });
    }

    const [existing] = await db
      .select()
      .from(employees)
      .where(and(eq(employees.id, empId), eq(employees.tenantId, tid)))
      .limit(1);

    if (!existing) {
      return res.status(404).json({ error: "Employee not found" });
    }

    const allowed = createEmployeeSchema.partial().safeParse(req.body);
    if (!allowed.success) {
      return res.status(400).json({ error: allowed.error.issues[0]?.message || "Invalid update fields" });
    }

    const refError = await validateTenantReferences(tid, allowed.data, empId);
    if (refError) {
      return res.status(refError.status).json({ error: refError.error });
    }

    const normalizedEmail =
      allowed.data.email !== undefined ? allowed.data.email.trim().toLowerCase() : undefined;

    if (normalizedEmail !== undefined) {
      const dupEmailError = await checkDuplicateEmployeeEmail(tid, normalizedEmail, empId);
      if (dupEmailError) {
        return res.status(dupEmailError.status).json({ error: dupEmailError.error });
      }
    }

    const { organizationalUnitId: requestedOrgUnitId, ...employeePatch } = allowed.data;

    if (requestedOrgUnitId !== undefined && requestedOrgUnitId !== null) {
      const [unit] = await db
        .select()
        .from(orgUnits)
        .where(and(eq(orgUnits.id, requestedOrgUnitId), eq(orgUnits.tenantId, tid)))
        .limit(1);
      if (!unit) {
        return res.status(400).json({ error: "Selected organizational unit does not belong to this organization" });
      }
      if (unit.status !== "active") {
        return res.status(400).json({ error: "Cannot assign employee to an inactive organizational unit" });
      }
    }

    const updatePayload = {
      ...employeePatch,
      ...(normalizedEmail !== undefined ? { email: normalizedEmail } : {}),
      ...(employeePatch.avatarUrl !== undefined
        ? { avatarUrl: employeePatch.avatarUrl ? employeePatch.avatarUrl : null }
        : {}),
    };

    const events: Array<{ eventType: string; description: string; prev: string; next: string }> = [];
    if (allowed.data.departmentId !== undefined && allowed.data.departmentId !== existing.departmentId) {
      events.push({
        eventType: "department_change",
        description: "Department assignment updated",
        prev: String(existing.departmentId ?? "None"),
        next: String(allowed.data.departmentId ?? "None"),
      });
    }
    if (allowed.data.designationId !== undefined && allowed.data.designationId !== existing.designationId) {
      events.push({
        eventType: "promoted",
        description: "Designation updated",
        prev: String(existing.designationId ?? "None"),
        next: String(allowed.data.designationId ?? "None"),
      });
    }
    if (allowed.data.branchId !== undefined && allowed.data.branchId !== existing.branchId) {
      events.push({
        eventType: "transferred",
        description: "Branch transfer recorded",
        prev: String(existing.branchId ?? "None"),
        next: String(allowed.data.branchId ?? "None"),
      });
    }
    if (allowed.data.reportingManagerId !== undefined && allowed.data.reportingManagerId !== existing.reportingManagerId) {
      events.push({
        eventType: "manager_change",
        description: "Reporting manager changed",
        prev: String(existing.reportingManagerId ?? "None"),
        next: String(allowed.data.reportingManagerId ?? "None"),
      });
    }
    if (allowed.data.employmentStatus && allowed.data.employmentStatus !== existing.employmentStatus) {
      events.push({
        eventType: allowed.data.employmentStatus === "inactive" ? "deactivated" : "confirmed",
        description: `Employment status changed from ${existing.employmentStatus} to ${allowed.data.employmentStatus}`,
        prev: existing.employmentStatus,
        next: allowed.data.employmentStatus,
      });
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(employees)
        .set(updatePayload)
        .where(and(eq(employees.id, empId), eq(employees.tenantId, tid)))
        .returning();

      if (allowed.data.avatarUrl !== undefined && row.userId) {
        await tx
          .update(users)
          .set({ avatarUrl: row.avatarUrl })
          .where(and(eq(users.id, row.userId), eq(users.tenantId, tid)));
      }

      if (events.length > 0) {
        const today = new Date().toISOString().slice(0, 10);
        await tx.insert(employmentHistory).values(
          events.map((ev) => ({
            tenantId: tid,
            employeeId: empId,
            eventType: ev.eventType,
            description: ev.description,
            previousValue: ev.prev,
            newValue: ev.next,
            effectiveDate: today,
            createdBy: req.auth!.userId,
          }))
        );
      }

      await tx.insert(auditLogs).values({
        tenantId: tid,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: "employee.updated",
        resourceType: "employee",
        resourceId: String(empId),
        details: { fullName: row.fullName, events: events.map((e) => e.eventType) },
        ipAddress: req.ip || null,
      });

      return row;
    });

    if (requestedOrgUnitId !== undefined) {
      await assignEmployeeToOrgUnit(tid, {
        employeeId: empId,
        organizationalUnitId: requestedOrgUnitId,
        effectiveDate: new Date().toISOString().slice(0, 10),
        assignedByUserId: req.auth!.userId,
        remarks: "Updated from employee profile",
      });
    } else if (allowed.data.departmentId !== undefined && allowed.data.departmentId !== existing.departmentId) {
      if (allowed.data.departmentId) {
        const [legacyUnit] = await db
          .select({ id: orgUnits.id })
          .from(orgUnits)
          .where(and(eq(orgUnits.tenantId, tid), eq(orgUnits.legacyDepartmentId, allowed.data.departmentId)))
          .limit(1);
        if (legacyUnit) {
          await assignEmployeeToOrgUnit(tid, {
            employeeId: empId,
            organizationalUnitId: legacyUnit.id,
            effectiveDate: new Date().toISOString().slice(0, 10),
            assignedByUserId: req.auth!.userId,
            remarks: "Synced from legacy department update",
          });
        }
      }
    }

    res.json({ employee: updated });
  } catch (err) {
    console.error("Update employee failed:", err);
    res.status(500).json({ error: "Failed to update employee" });
  }
});

// Bulk status action
router.post("/bulk-status", requirePermission("employees", "update"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      employeeIds: z.array(z.number().int().positive()).min(1).max(200),
      employmentStatus: z.enum(["active", "probation", "on_leave", "inactive"]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid bulk update payload" });
    }
    const tid = req.auth!.tenantId;
    const uniqueIds = Array.from(new Set(parsed.data.employeeIds));

    const updatedRows = await db.transaction(async (tx) => {
      const rows = await tx
        .update(employees)
        .set({ employmentStatus: parsed.data.employmentStatus })
        .where(and(eq(employees.tenantId, tid), inArray(employees.id, uniqueIds)))
        .returning({ id: employees.id });

      await tx.insert(auditLogs).values({
        tenantId: tid,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: "employee.bulk_status_updated",
        resourceType: "employee",
        resourceId: `bulk:${rows.length}`,
        details: { employmentStatus: parsed.data.employmentStatus, count: rows.length },
        ipAddress: req.ip || null,
      });

      return rows;
    });

    res.json({ ok: true, count: updatedRows.length });
  } catch (err) {
    console.error("Bulk status update failed:", err);
    res.status(500).json({ error: "Bulk action failed" });
  }
});

// Bulk CSV Import (transactional + duplicate-safe + leave balance seeding)
router.post("/bulk-import", requirePermission("employees", "create"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      rows: z
        .array(
          z.object({
            employeeCode: z.string().trim().min(2),
            fullName: z.string().trim().min(2),
            email: z.string().trim().max(254).email(),
            phone: z.string().optional(),
            dateOfJoining: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(new Date().toISOString().slice(0, 10)),
            employmentType: z.enum(["full_time", "part_time", "contract", "intern"]).default("full_time"),
          })
        )
        .min(1)
        .max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid import rows" });
    }

    const tid = req.auth!.tenantId;
    const { inserted, skippedCount } = await db.transaction(async (tx) => {
      const existing = await tx
        .select({ email: employees.email, employeeCode: employees.employeeCode })
        .from(employees)
        .where(eq(employees.tenantId, tid));

      const existingEmails = new Set(existing.map((e) => e.email.trim().toLowerCase()));
      const existingCodes = new Set(existing.map((e) => e.employeeCode.trim().toUpperCase()));
      const toInsert: Array<{
        tenantId: number;
        employeeCode: string;
        fullName: string;
        email: string;
        phone: string | null;
        dateOfJoining: string;
        employmentType: string;
        employmentStatus: string;
        isDemo: boolean;
      }> = [];

      let skipped = 0;
      for (const r of parsed.data.rows) {
        const code = r.employeeCode.trim().toUpperCase();
        const email = r.email.trim().toLowerCase();
        if (existingCodes.has(code) || existingEmails.has(email)) {
          skipped += 1;
          continue;
        }
        existingCodes.add(code);
        existingEmails.add(email);
        toInsert.push({
          tenantId: tid,
          employeeCode: code,
          fullName: r.fullName.trim(),
          email,
          phone: r.phone || null,
          dateOfJoining: r.dateOfJoining,
          employmentType: r.employmentType,
          employmentStatus: "active",
          isDemo: false,
        });
      }

      const created =
        toInsert.length > 0
          ? await tx.insert(employees).values(toInsert).onConflictDoNothing().returning()
          : [];

      if (created.length > 0) {
        const tenantLeaveTypes = await tx
          .select()
          .from(leaveTypes)
          .where(eq(leaveTypes.tenantId, tid));
        const year = new Date().getFullYear();
        if (tenantLeaveTypes.length > 0) {
          await tx.insert(leaveBalances).values(
            created.flatMap((emp) =>
              tenantLeaveTypes.map((lt) => ({
                tenantId: tid,
                employeeId: emp.id,
                leaveTypeId: lt.id,
                year,
                allocated: lt.annualAllocation,
                used: "0.0",
                pending: "0.0",
                carriedForward: "0.0",
              }))
            )
          );
        }
      }

      await tx.insert(auditLogs).values({
        tenantId: tid,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: "employee.bulk_imported",
        resourceType: "employee",
        resourceId: `import:${created.length}`,
        details: { importedCount: created.length, skippedCount: skipped },
        ipAddress: req.ip || null,
      });

      return { inserted: created, skippedCount: skipped };
    });

    res.status(201).json({ importedCount: inserted.length, skippedCount, employees: inserted });
  } catch (err) {
    console.error("Bulk import failed:", err);
    res.status(500).json({ error: "Bulk employee import failed" });
  }
});

// Upload document metadata (tenant-verified)
router.post("/:id/documents", async (req: AuthRequest, res) => {
  try {
    const empId = parsePositiveInt(req.params.id);
    if (!empId) {
      return res.status(400).json({ error: "Invalid employee ID." });
    }
    const tid = req.auth!.tenantId;
    if (
      req.auth!.employeeId !== empId &&
      !req.auth!.permissions?.employees?.update &&
      !req.auth!.isPlatformAdmin &&
      req.auth!.roleSlug !== "org_owner" &&
      req.auth!.roleSlug !== "super_admin"
    ) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const [targetEmp] = await db
      .select({ id: employees.id, reportingManagerId: employees.reportingManagerId })
      .from(employees)
      .where(and(eq(employees.id, empId), eq(employees.tenantId, tid)))
      .limit(1);
    if (!targetEmp) {
      return res.status(404).json({ error: "Employee not found in this organization." });
    }

    const scope = resolveAccessScope(req.auth!);
    if (
      (scope === "manager_mss" || scope === "employee_ess") &&
      targetEmp.id !== req.auth!.employeeId &&
      !(scope === "manager_mss" && req.auth!.employeeId && targetEmp.reportingManagerId === req.auth!.employeeId)
    ) {
      return res.status(403).json({
        error: "Forbidden: You can only upload documents for yourself or your direct reports.",
      });
    }

    const schema = z.object({
      category: z.enum(["identity", "educational", "experience", "employment"]),
      title: z.string().trim().min(2).max(160),
      fileName: z.string().trim().min(2).max(200),
      fileSize: z.string().max(40).default("180 KB"),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid document metadata" });
    }

    const [doc] = await db
      .insert(employeeDocuments)
      .values({
        tenantId: tid,
        employeeId: empId,
        category: parsed.data.category,
        title: parsed.data.title,
        fileName: parsed.data.fileName,
        fileUrl: `#doc-${Date.now()}`,
        fileSize: parsed.data.fileSize,
        verified: false,
        uploadedBy: req.auth!.userId,
      })
      .returning();

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "employee.document_uploaded",
      resourceType: "employee_document",
      resourceId: doc.id,
      details: { employeeId: empId, category: doc.category, fileName: doc.fileName },
      ipAddress: req.ip,
    });

    res.status(201).json({ document: doc });
  } catch (err) {
    console.error("Document upload failed:", err);
    res.status(500).json({ error: "Failed to upload document" });
  }
});

export default router;
