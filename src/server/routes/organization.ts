import { Router } from "express";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  branches,
  departments,
  designations,
  employees,
  holidays,
  roles,
  tenants,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  requireAuth,
  requirePermission,
} from "../middleware/auth.ts";
import { DEFAULT_ROLE_DEFINITIONS } from "../permissions.ts";
import { recordAuditLog } from "../services/realtime.ts";

const router = Router();
router.use(requireAuth);

// Get current organization overview (profile, branches, departments, designations, holidays, hierarchy)
router.get("/", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, tid))
      .limit(1);

    const [branchList, deptList, desigList, holidayList, empList] = await Promise.all([
      db.select().from(branches).where(eq(branches.tenantId, tid)).orderBy(asc(branches.id)),
      db.select().from(departments).where(eq(departments.tenantId, tid)).orderBy(asc(departments.id)),
      db.select().from(designations).where(eq(designations.tenantId, tid)).orderBy(asc(designations.id)),
      db.select().from(holidays).where(eq(holidays.tenantId, tid)).orderBy(asc(holidays.holidayDate)),
      db
        .select({
          id: employees.id,
          employeeCode: employees.employeeCode,
          fullName: employees.fullName,
          email: employees.email,
          avatarUrl: employees.avatarUrl,
          departmentId: employees.departmentId,
          designationId: employees.designationId,
          branchId: employees.branchId,
          reportingManagerId: employees.reportingManagerId,
          employmentStatus: employees.employmentStatus,
        })
        .from(employees)
        .where(eq(employees.tenantId, tid))
        .orderBy(asc(employees.id)),
    ]);

    res.json({
      tenant,
      branches: branchList,
      departments: deptList,
      designations: desigList,
      holidays: holidayList,
      hierarchyEmployees: empList,
    });
  } catch (err) {
    console.error("Failed to fetch organization details:", err);
    res.status(500).json({ error: "Failed to load organization details" });
  }
});

// Update organization profile & working days
router.put("/profile", requirePermission("organization", "update"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      industry: z.string().min(2),
      website: z.string().optional(),
      email: z.string().email().optional().or(z.literal("")),
      phone: z.string().optional(),
      address: z.string().optional(),
      timezone: z.string().min(2),
      workingDays: z.array(z.string()).min(1),
      weeklyOffs: z.array(z.string()),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid organization profile" });
    }

    const [updated] = await db
      .update(tenants)
      .set(parsed.data)
      .where(eq(tenants.id, req.auth!.tenantId))
      .returning();

    await recordAuditLog({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "org.updated",
      resourceType: "tenant",
      resourceId: req.auth!.tenantId,
      details: { name: updated.name, timezone: updated.timezone },
      ipAddress: req.ip,
    });

    res.json({ tenant: updated });
  } catch (err) {
    console.error("Failed to update org profile:", err);
    res.status(500).json({ error: "Failed to update organization profile" });
  }
});

// Platform Super Admin: Create new organization tenant
router.post("/tenants", async (req: AuthRequest, res) => {
  try {
    if (!req.auth!.isPlatformAdmin) {
      return res.status(403).json({ error: "Forbidden: Platform Super Admin access required" });
    }
    const schema = z.object({
      name: z.string().min(2),
      workspaceCode: z.string().min(2).max(16),
      subdomain: z.string().min(2).max(32),
      industry: z.string().min(2),
      timezone: z.string().default("UTC"),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid tenant data" });
    }

    const [created] = await db
      .insert(tenants)
      .values({
        name: parsed.data.name.trim(),
        workspaceCode: parsed.data.workspaceCode.trim().toUpperCase(),
        subdomain: parsed.data.subdomain.trim().toLowerCase(),
        industry: parsed.data.industry.trim(),
        timezone: parsed.data.timezone,
        isDemo: false,
      })
      .returning();

    for (const def of DEFAULT_ROLE_DEFINITIONS) {
      await db.insert(roles).values({
        tenantId: created.id,
        name: def.name,
        slug: def.slug,
        description: def.description,
        isSystem: true,
        permissions: def.permissions,
      });
    }

    res.status(201).json({ tenant: created });
  } catch (err) {
    console.error("Failed to create tenant:", err);
    res.status(500).json({ error: "Failed to create organization. Code or subdomain may already exist." });
  }
});

// Branches CRUD
router.post("/branches", requirePermission("organization", "create"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2),
      city: z.string().min(2),
      country: z.string().min(2),
      address: z.string().optional(),
      timezone: z.string().default("UTC"),
      isHeadquarters: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid branch payload" });
    }
    const tid = req.auth!.tenantId;
    const cleanName = parsed.data.name.trim();
    const [dupBranch] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(and(eq(branches.tenantId, tid), sql`LOWER(TRIM(${branches.name})) = ${cleanName.toLowerCase()}`))
      .limit(1);
    if (dupBranch) {
      return res.status(409).json({ error: "A branch with this name already exists in your organization." });
    }

    const [created] = await db
      .insert(branches)
      .values({
        tenantId: tid,
        ...parsed.data,
        name: cleanName,
        code: parsed.data.code.trim().toUpperCase(),
        city: parsed.data.city.trim(),
        country: parsed.data.country.trim(),
      })
      .returning();
    res.status(201).json({ branch: created });
  } catch (err) {
    console.error("Branch create failed:", err);
    res.status(500).json({ error: "Failed to create branch" });
  }
});

router.delete("/branches/:id", requirePermission("organization", "delete"), async (req: AuthRequest, res) => {
  try {
    await db
      .delete(branches)
      .where(and(eq(branches.id, Number(req.params.id)), eq(branches.tenantId, req.auth!.tenantId)));
    res.json({ ok: true });
  } catch (err) {
    console.error("Branch delete failed:", err);
    res.status(500).json({ error: "Cannot delete branch referenced by employees or departments" });
  }
});

// Departments CRUD
router.post("/departments", requirePermission("organization", "create"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2),
      branchId: z.number().int().positive().nullable().optional(),
      headEmployeeId: z.number().int().positive().nullable().optional(),
      description: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid department data" });
    }
    const tid = req.auth!.tenantId;
    const cleanName = parsed.data.name.trim();
    const [dupDept] = await db
      .select({ id: departments.id })
      .from(departments)
      .where(and(eq(departments.tenantId, tid), sql`LOWER(TRIM(${departments.name})) = ${cleanName.toLowerCase()}`))
      .limit(1);
    if (dupDept) {
      return res.status(409).json({ error: "A department with this name already exists in your organization." });
    }

    const [created] = await db
      .insert(departments)
      .values({
        tenantId: tid,
        ...parsed.data,
        name: cleanName,
        code: parsed.data.code.trim().toUpperCase(),
      })
      .returning();
    res.status(201).json({ department: created });
  } catch (err) {
    console.error("Department create failed:", err);
    res.status(500).json({ error: "Failed to create department" });
  }
});

router.delete("/departments/:id", requirePermission("organization", "delete"), async (req: AuthRequest, res) => {
  try {
    await db
      .delete(departments)
      .where(and(eq(departments.id, Number(req.params.id)), eq(departments.tenantId, req.auth!.tenantId)));
    res.json({ ok: true });
  } catch (err) {
    console.error("Department delete failed:", err);
    res.status(500).json({ error: "Cannot delete department with assigned employees" });
  }
});

// Designations CRUD
router.post("/designations", requirePermission("organization", "create"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      title: z.string().min(2),
      level: z.string().default("L3"),
      departmentId: z.number().int().positive().nullable().optional(),
      description: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid designation data" });
    }
    const tid = req.auth!.tenantId;
    const cleanTitle = parsed.data.title.trim();
    const [dupDesig] = await db
      .select({ id: designations.id })
      .from(designations)
      .where(and(eq(designations.tenantId, tid), sql`LOWER(TRIM(${designations.title})) = ${cleanTitle.toLowerCase()}`))
      .limit(1);
    if (dupDesig) {
      return res.status(409).json({ error: "A designation with this title already exists in your organization." });
    }

    const [created] = await db
      .insert(designations)
      .values({
        tenantId: tid,
        ...parsed.data,
        title: cleanTitle,
      })
      .returning();
    res.status(201).json({ designation: created });
  } catch (err) {
    console.error("Designation create failed:", err);
    res.status(500).json({ error: "Failed to create designation" });
  }
});

// Holidays CRUD
router.post("/holidays", requirePermission("organization", "create"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      holidayType: z.enum(["public", "optional", "company"]).default("public"),
      branchId: z.number().int().positive().nullable().optional(),
      description: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid holiday data" });
    }
    const [created] = await db
      .insert(holidays)
      .values({
        tenantId: req.auth!.tenantId,
        ...parsed.data,
      })
      .returning();
    res.status(201).json({ holiday: created });
  } catch (err) {
    console.error("Holiday create failed:", err);
    res.status(500).json({ error: "Failed to add holiday" });
  }
});

router.delete("/holidays/:id", requirePermission("organization", "delete"), async (req: AuthRequest, res) => {
  try {
    await db
      .delete(holidays)
      .where(and(eq(holidays.id, Number(req.params.id)), eq(holidays.tenantId, req.auth!.tenantId)));
    res.json({ ok: true });
  } catch (err) {
    console.error("Holiday delete failed:", err);
    res.status(500).json({ error: "Failed to delete holiday" });
  }
});

export default router;
