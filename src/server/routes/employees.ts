import { Router } from "express";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  attendanceRecords,
  branches,
  departments,
  designations,
  employeeDocuments,
  employees,
  employmentHistory,
  leaveBalances,
  leaveRequests,
  leaveTypes,
  users,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  requireAuth,
  requirePermission,
} from "../middleware/auth.ts";
import { recordAuditLog } from "../services/realtime.ts";

const router = Router();
router.use(requireAuth);

// Paginated, searchable, filterable, sortable Employee Directory
router.get("/", requirePermission("employees", "read"), async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const search = String(req.query.search || "").trim();
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : null;
    const branchId = req.query.branchId ? Number(req.query.branchId) : null;
    const status = req.query.status ? String(req.query.status) : null;
    const employmentType = req.query.employmentType ? String(req.query.employmentType) : null;
    const sortBy = String(req.query.sortBy || "employeeCode");
    const sortDir = String(req.query.sortDir || "asc") === "desc" ? "desc" : "asc";
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(100, Math.max(5, Number(req.query.pageSize || 10)));

    const conditions = [eq(employees.tenantId, tid)];
    if (departmentId) conditions.push(eq(employees.departmentId, departmentId));
    if (branchId) conditions.push(eq(employees.branchId, branchId));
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

    const enriched = rows.map((emp) => ({
      ...emp,
      departmentName: emp.departmentId ? deptMap[emp.departmentId] || "Unassigned" : "Unassigned",
      branchName: emp.branchId ? branchMap[emp.branchId] || "Unassigned" : "Unassigned",
      designationTitle: emp.designationId ? desigMap[emp.designationId] || "Member" : "Member",
      reportingManagerName: emp.reportingManagerId ? mgrMap[emp.reportingManagerId] || "—" : "—",
    }));

    res.json({
      employees: enriched,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      meta: {
        departments: deptList,
        branches: branchList,
        designations: desigList,
        managers: allEmps,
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
    const rows = await db
      .select()
      .from(employees)
      .where(eq(employees.tenantId, tid))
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
          r.employeeCode,
          `"${r.fullName.replace(/"/g, '""')}"`,
          r.email,
          r.phone || "",
          `"${(r.departmentId && deptMap[r.departmentId]) || ""}"`,
          `"${(r.designationId && desigMap[r.designationId]) || ""}"`,
          `"${(r.branchId && branchMap[r.branchId]) || ""}"`,
          r.employmentType,
          r.employmentStatus,
          r.dateOfJoining,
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

// Single employee detail (profile, employment, attendance, leave, documents, history)
router.get("/:id", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = Number(req.params.id);

    // Allow employees to view their own record via ESS even without directory permission
    if (req.auth!.employeeId !== empId && req.auth!.roleSlug !== "super_admin") {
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

    res.json({
      employee: {
        ...emp,
        departmentName: emp.departmentId ? deptMap[emp.departmentId] : null,
        branchName: emp.branchId ? branchMap[emp.branchId] : null,
        designationTitle: emp.designationId ? desigMap[emp.designationId] : null,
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
  designationId: z.number().int().positive().nullable().optional(),
  reportingManagerId: z.number().int().positive().nullable().optional(),
  employmentType: z.enum(["full_time", "part_time", "contract", "intern"]).default("full_time"),
  employmentStatus: z.enum(["active", "probation", "on_leave", "inactive"]).default("active"),
  probationEndDate: z.string().optional(),
});

router.post("/", requirePermission("employees", "create"), async (req: AuthRequest, res) => {
  try {
    const parsed = createEmployeeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid employee fields" });
    }
    const tid = req.auth!.tenantId;

    const [created] = await db
      .insert(employees)
      .values({
        tenantId: tid,
        ...parsed.data,
        avatarUrl: parsed.data.avatarUrl ? parsed.data.avatarUrl : null,
        email: parsed.data.email.trim().toLowerCase(),
        isDemo: false,
      })
      .returning();

    // Initialize leave balances for current year
    const tenantLeaveTypes = await db
      .select()
      .from(leaveTypes)
      .where(eq(leaveTypes.tenantId, tid));

    const year = new Date().getFullYear();
    if (tenantLeaveTypes.length > 0) {
      await db.insert(leaveBalances).values(
        tenantLeaveTypes.map((lt) => ({
          tenantId: tid,
          employeeId: created.id,
          leaveTypeId: lt.id,
          year,
          allocated: lt.annualAllocation,
          used: "0.0",
          pending: "0.0",
          carriedForward: "0.0",
        }))
      );
    }

    await db.insert(employmentHistory).values({
      tenantId: tid,
      employeeId: created.id,
      eventType: "hired",
      description: `Added employee ${created.fullName} (${created.employeeCode})`,
      newValue: created.employmentStatus,
      effectiveDate: created.dateOfJoining,
      createdBy: req.auth!.userId,
    });

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "employee.created",
      resourceType: "employee",
      resourceId: created.id,
      details: { employeeCode: created.employeeCode, fullName: created.fullName },
      ipAddress: req.ip,
    });

    res.status(201).json({ employee: created });
  } catch (err) {
    console.error("Create employee failed:", err);
    res.status(500).json({ error: "Failed to create employee. Employee code may already exist." });
  }
});

// Update / transfer / lifecycle changes
router.put("/:id", requirePermission("employees", "update"), async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = Number(req.params.id);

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

    const updatePayload = {
      ...allowed.data,
      ...(allowed.data.avatarUrl !== undefined
        ? { avatarUrl: allowed.data.avatarUrl ? allowed.data.avatarUrl : null }
        : {}),
    };

    const [updated] = await db
      .update(employees)
      .set(updatePayload)
      .where(and(eq(employees.id, empId), eq(employees.tenantId, tid)))
      .returning();

    if (allowed.data.avatarUrl !== undefined && updated.userId) {
      await db
        .update(users)
        .set({ avatarUrl: updated.avatarUrl })
        .where(and(eq(users.id, updated.userId), eq(users.tenantId, tid)));
    }

    // Record lifecycle events when structural fields change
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

    if (events.length > 0) {
      const today = new Date().toISOString().slice(0, 10);
      await db.insert(employmentHistory).values(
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

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "employee.updated",
      resourceType: "employee",
      resourceId: empId,
      details: { fullName: updated.fullName, events: events.map((e) => e.eventType) },
      ipAddress: req.ip,
    });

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
      employeeIds: z.array(z.number().int().positive()).min(1),
      employmentStatus: z.enum(["active", "probation", "on_leave", "inactive"]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid bulk update payload" });
    }
    await db
      .update(employees)
      .set({ employmentStatus: parsed.data.employmentStatus })
      .where(
        and(
          eq(employees.tenantId, req.auth!.tenantId),
          inArray(employees.id, parsed.data.employeeIds)
        )
      );
    res.json({ ok: true, count: parsed.data.employeeIds.length });
  } catch (err) {
    console.error("Bulk status update failed:", err);
    res.status(500).json({ error: "Bulk action failed" });
  }
});

// Bulk CSV Import
router.post("/bulk-import", requirePermission("employees", "create"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      rows: z
        .array(
          z.object({
            employeeCode: z.string().min(2),
            fullName: z.string().min(2),
            email: z.string().trim().max(254).email(),
            phone: z.string().optional(),
            dateOfJoining: z.string().default(new Date().toISOString().slice(0, 10)),
            employmentType: z.string().default("full_time"),
          })
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid import rows" });
    }

    const tid = req.auth!.tenantId;
    const inserted = await db
      .insert(employees)
      .values(
        parsed.data.rows.map((r) => ({
          tenantId: tid,
          employeeCode: r.employeeCode.trim(),
          fullName: r.fullName.trim(),
          email: r.email.trim().toLowerCase(),
          phone: r.phone || null,
          dateOfJoining: r.dateOfJoining,
          employmentType: r.employmentType || "full_time",
          employmentStatus: "active",
          isDemo: false,
        }))
      )
      .onConflictDoNothing()
      .returning();

    res.status(201).json({ importedCount: inserted.length, employees: inserted });
  } catch (err) {
    console.error("Bulk import failed:", err);
    res.status(500).json({ error: "Bulk employee import failed" });
  }
});

// Upload document metadata
router.post("/:id/documents", async (req: AuthRequest, res) => {
  try {
    const empId = Number(req.params.id);
    if (req.auth!.employeeId !== empId && !req.auth!.permissions?.employees?.update && req.auth!.roleSlug !== "super_admin") {
      return res.status(403).json({ error: "Forbidden" });
    }

    const schema = z.object({
      category: z.enum(["identity", "educational", "experience", "employment"]),
      title: z.string().min(2),
      fileName: z.string().min(2),
      fileSize: z.string().default("180 KB"),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid document metadata" });
    }

    const [doc] = await db
      .insert(employeeDocuments)
      .values({
        tenantId: req.auth!.tenantId,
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

    res.status(201).json({ document: doc });
  } catch (err) {
    console.error("Document upload failed:", err);
    res.status(500).json({ error: "Failed to upload document" });
  }
});

export default router;
