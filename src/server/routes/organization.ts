import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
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
  users,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  requireAuth,
  requirePermission,
  resolveAllowedBranchIds,
} from "../middleware/auth.ts";
import { DEFAULT_ROLE_DEFINITIONS } from "../permissions.ts";
import { recordAuditLog } from "../services/realtime.ts";
import { idempotencyGuard } from "../middleware/observability.ts";
import { parsePositiveInt } from "../services/domainLogic.ts";
import {
  buildUnitPath,
  getTenantHierarchyBundle,
  syncLegacyDepartmentToOrgUnit,
} from "../services/orgHierarchy.ts";

const router = Router();
router.use(requireAuth);

function generateBranchTempPassword(): string {
  const random = crypto.randomBytes(6).toString("base64url").slice(0, 6);
  return `Br@${random}9!`;
}

function canManageBranchManagers(auth: NonNullable<AuthRequest["auth"]>): boolean {
  return (
    auth.isPlatformAdmin ||
    auth.roleSlug === "org_owner" ||
    auth.roleSlug === "org_admin" ||
    auth.roleSlug === "super_admin"
  );
}

// Get current organization overview (profile, branches, departments, designations, holidays, hierarchy)
router.get("/", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, tid))
      .limit(1);

    const [branchList, deptList, desigList, holidayList, empList, userList, roleList] =
      await Promise.all([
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
        db
          .select({
            id: users.id,
            fullName: users.fullName,
            email: users.email,
            roleId: users.roleId,
            isActive: users.isActive,
          })
          .from(users)
          .where(eq(users.tenantId, tid))
          .orderBy(asc(users.fullName)),
        db.select({ id: roles.id, name: roles.name, slug: roles.slug }).from(roles).where(eq(roles.tenantId, tid)),
      ]);

    const userMap = new Map(userList.map((u) => [u.id, u]));
    const roleMap = new Map(roleList.map((r) => [r.id, r]));
    const branchNameMap = new Map(branchList.map((b) => [b.id, b.name]));
    const deptById = new Map(deptList.map((d) => [d.id, d]));
    const allowedBranchIds = resolveAllowedBranchIds(req.auth!);

    const visibleBranches = req.auth!.isBranchScoped
      ? branchList.filter((b) => req.auth!.managedBranchIds.includes(b.id))
      : branchList;

    const enrichedBranches = visibleBranches.map((b) => {
      const mgr = b.managerUserId ? userMap.get(b.managerUserId) : null;
      return {
        ...b,
        managerName: mgr?.fullName ?? null,
        managerEmail: mgr?.email ?? null,
        employeeCount: empList.filter((e) => e.branchId === b.id && e.employmentStatus !== "inactive").length,
      };
    });

    const filteredDepartments =
      allowedBranchIds === null
        ? deptList
        : deptList.filter((d) => d.branchId === null || allowedBranchIds.includes(d.branchId));
    const visibleDeptIds = new Set(filteredDepartments.map((d) => d.id));

    const enrichedDepartments = filteredDepartments.map((d) => ({
      ...d,
      branchName: d.branchId ? branchNameMap.get(d.branchId) ?? null : null,
    }));

    const filteredDesignations =
      allowedBranchIds === null
        ? desigList
        : desigList.filter((des) => des.departmentId === null || visibleDeptIds.has(des.departmentId));

    const enrichedDesignations = filteredDesignations.map((des) => {
      const dept = des.departmentId ? deptById.get(des.departmentId) : null;
      return {
        ...des,
        departmentName: dept?.name ?? null,
        branchId: dept?.branchId ?? null,
        branchName: dept?.branchId ? branchNameMap.get(dept.branchId) ?? null : null,
      };
    });

    const visibleHolidays =
      allowedBranchIds === null
        ? holidayList
        : holidayList.filter((h) => h.branchId === null || allowedBranchIds.includes(h.branchId));

    const desigById = new Map(desigList.map((des) => [des.id, des]));
    const empNameMap = new Map(empList.map((e) => [e.id, e.fullName]));

    const visibleHierarchyEmployees = (
      allowedBranchIds === null
        ? empList
        : empList.filter((e) => e.branchId !== null && allowedBranchIds.includes(e.branchId))
    ).map((e) => ({
      ...e,
      branchName: e.branchId ? branchNameMap.get(e.branchId) ?? null : null,
      departmentName: e.departmentId ? deptById.get(e.departmentId)?.name ?? null : null,
      designationTitle: e.designationId ? desigById.get(e.designationId)?.title ?? null : null,
      designationLevel: e.designationId ? desigById.get(e.designationId)?.level ?? null : null,
      reportingManagerName: e.reportingManagerId
        ? empNameMap.get(e.reportingManagerId) ?? null
        : null,
    }));

    const assignableUsers = canManageBranchManagers(req.auth!)
      ? userList
          .filter((u) => u.isActive)
          .map((u) => ({
            id: u.id,
            fullName: u.fullName,
            email: u.email,
            roleName: roleMap.get(u.roleId)?.name ?? "Member",
            roleSlug: roleMap.get(u.roleId)?.slug ?? "employee",
          }))
      : [];

    res.json({
      tenant,
      branches: enrichedBranches,
      departments: enrichedDepartments,
      designations: enrichedDesignations,
      holidays: visibleHolidays,
      hierarchyEmployees: visibleHierarchyEmployees,
      assignableUsers,
    });
  } catch (err) {
    console.error("Failed to fetch organization details:", err);
    res.status(500).json({ error: "Failed to load organization details" });
  }
});

// Read-only complete tenant hierarchy visible to every authenticated role in the organization.
// Returns strictly non-sensitive directory fields (no email, phone, address, DOB, or credentials).
router.get("/hierarchy", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const branchParam = req.query.branchId;
    let filterBranchId: number | null = null;
    if (typeof branchParam === "string" && branchParam.trim() !== "" && branchParam !== "all") {
      const parsedBranchId = parsePositiveInt(branchParam);
      if (!parsedBranchId) {
        return res.status(400).json({ error: "Invalid branchId parameter" });
      }
      filterBranchId = parsedBranchId;
    }

    const [tenantRows, branchList, deptList, desigList, empList, userList] = await Promise.all([
      db
        .select({
          id: tenants.id,
          name: tenants.name,
          workspaceCode: tenants.workspaceCode,
          industry: tenants.industry,
        })
        .from(tenants)
        .where(eq(tenants.id, tid))
        .limit(1),
      db
        .select({
          id: branches.id,
          name: branches.name,
          code: branches.code,
          city: branches.city,
          country: branches.country,
          isHeadquarters: branches.isHeadquarters,
          managerUserId: branches.managerUserId,
        })
        .from(branches)
        .where(eq(branches.tenantId, tid))
        .orderBy(asc(branches.id)),
      db
        .select({
          id: departments.id,
          name: departments.name,
          code: departments.code,
          branchId: departments.branchId,
        })
        .from(departments)
        .where(eq(departments.tenantId, tid))
        .orderBy(asc(departments.id)),
      db
        .select({
          id: designations.id,
          title: designations.title,
          level: designations.level,
          departmentId: designations.departmentId,
        })
        .from(designations)
        .where(eq(designations.tenantId, tid))
        .orderBy(asc(designations.id)),
      db
        .select({
          id: employees.id,
          employeeCode: employees.employeeCode,
          fullName: employees.fullName,
          avatarUrl: employees.avatarUrl,
          branchId: employees.branchId,
          departmentId: employees.departmentId,
          designationId: employees.designationId,
          reportingManagerId: employees.reportingManagerId,
          employmentStatus: employees.employmentStatus,
        })
        .from(employees)
        .where(eq(employees.tenantId, tid))
        .orderBy(asc(employees.fullName)),
      db
        .select({
          id: users.id,
          fullName: users.fullName,
        })
        .from(users)
        .where(eq(users.tenantId, tid)),
    ]);

    const tenant = tenantRows[0] ?? null;
    if (!tenant) {
      return res.status(404).json({ error: "Organization not found" });
    }

    if (filterBranchId !== null && !branchList.some((b) => b.id === filterBranchId)) {
      return res.status(404).json({ error: "Branch not found in this organization" });
    }

    const userNameMap = new Map(userList.map((u) => [u.id, u.fullName]));
    const branchNameMap = new Map(branchList.map((b) => [b.id, b.name]));
    const deptById = new Map(deptList.map((d) => [d.id, d]));
    const desigById = new Map(desigList.map((des) => [des.id, des]));
    const empNameMap = new Map(empList.map((e) => [e.id, e.fullName]));

    const enrichedBranches = branchList.map((b) => ({
      ...b,
      managerName: b.managerUserId ? userNameMap.get(b.managerUserId) ?? null : null,
      employeeCount: empList.filter((e) => e.branchId === b.id).length,
    }));

    const enrichedDepartments = deptList.map((d) => ({
      ...d,
      branchName: d.branchId ? branchNameMap.get(d.branchId) ?? null : null,
    }));

    const enrichedDesignations = desigList.map((des) => {
      const dept = des.departmentId ? deptById.get(des.departmentId) : null;
      return {
        ...des,
        departmentName: dept?.name ?? null,
        branchId: dept?.branchId ?? null,
        branchName: dept?.branchId ? branchNameMap.get(dept.branchId) ?? null : null,
      };
    });

    const hierarchyBundle = await getTenantHierarchyBundle(tid);

    const allEnrichedEmployees = empList.map((e) => {
      const dept = e.departmentId ? deptById.get(e.departmentId) : null;
      const desig = e.designationId ? desigById.get(e.designationId) : null;
      const assign = hierarchyBundle.activeAssignmentByEmp.get(e.id) ?? null;
      const orgPath = assign
        ? buildUnitPath(assign.organizationalUnitId, hierarchyBundle.unitMap, hierarchyBundle.levelMap)
        : [];
      return {
        id: e.id,
        employeeCode: e.employeeCode,
        fullName: e.fullName,
        avatarUrl: e.avatarUrl,
        branchId: e.branchId,
        branchName: e.branchId ? branchNameMap.get(e.branchId) ?? null : null,
        departmentId: e.departmentId,
        departmentName: dept?.name ?? null,
        designationId: e.designationId,
        designationTitle: desig?.title ?? null,
        designationLevel: desig?.level ?? null,
        orgUnitId: assign?.organizationalUnitId ?? null,
        orgPath,
        orgPathText: orgPath.map((p) => p.unitName).join(" / ") || null,
        reportingManagerId: e.reportingManagerId,
        reportingManagerName: e.reportingManagerId
          ? empNameMap.get(e.reportingManagerId) ?? null
          : null,
        employmentStatus: e.employmentStatus,
      };
    });

    const scopedEmployees =
      filterBranchId === null
        ? allEnrichedEmployees
        : allEnrichedEmployees.filter((e) => e.branchId === filterBranchId);

    res.json({
      organization: tenant,
      branches: enrichedBranches,
      departments: enrichedDepartments,
      designations: enrichedDesignations,
      orgLevels: hierarchyBundle.levels,
      employees: scopedEmployees,
      allEmployees: allEnrichedEmployees,
      filteredBranchId: filterBranchId,
    });
  } catch (err) {
    console.error("Failed to fetch organization hierarchy:", err);
    res.status(500).json({ error: "Failed to load organization hierarchy" });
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
router.post("/tenants", idempotencyGuard, async (req: AuthRequest, res) => {
  try {
    if (!req.auth!.isPlatformAdmin) {
      return res.status(403).json({ error: "Forbidden: Platform Super Admin access required" });
    }
    const schema = z.object({
      name: z.string().trim().min(2),
      workspaceCode: z.string().trim().min(2).max(16).regex(/^[a-zA-Z0-9_-]+$/),
      subdomain: z.string().trim().min(2).max(32).regex(/^[a-zA-Z0-9-]+$/),
      industry: z.string().trim().min(2),
      timezone: z.string().default("UTC"),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid tenant data" });
    }

    const created = await db.transaction(async (tx) => {
      const [tenant] = await tx
        .insert(tenants)
        .values({
          name: parsed.data.name,
          workspaceCode: parsed.data.workspaceCode.toUpperCase(),
          subdomain: parsed.data.subdomain.toLowerCase(),
          industry: parsed.data.industry,
          timezone: parsed.data.timezone,
          isDemo: false,
        })
        .returning();

      for (const def of DEFAULT_ROLE_DEFINITIONS) {
        await tx.insert(roles).values({
          tenantId: tenant.id,
          name: def.name,
          slug: def.slug,
          description: def.description,
          isSystem: true,
          permissions: def.permissions,
        });
      }
      return tenant;
    });

    await recordAuditLog({
      tenantId: created.id,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "tenant.created",
      resourceType: "tenant",
      resourceId: created.id,
      details: { workspaceCode: created.workspaceCode, subdomain: created.subdomain },
      ipAddress: req.ip,
    });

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

router.put("/branches/:id", requirePermission("organization", "update"), async (req: AuthRequest, res) => {
  try {
    const branchId = parsePositiveInt(req.params.id);
    if (!branchId) {
      return res.status(400).json({ error: "Invalid branch ID." });
    }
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
    const [existing] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(and(eq(branches.id, branchId), eq(branches.tenantId, tid)))
      .limit(1);
    if (!existing) {
      return res.status(404).json({ error: "Branch not found." });
    }
    const cleanName = parsed.data.name.trim();
    const [dup] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(
        and(
          eq(branches.tenantId, tid),
          sql`LOWER(TRIM(${branches.name})) = ${cleanName.toLowerCase()}`,
          sql`${branches.id} <> ${branchId}`
        )
      )
      .limit(1);
    if (dup) {
      return res.status(409).json({ error: "Another branch with this name already exists." });
    }
    const [updated] = await db
      .update(branches)
      .set({
        name: cleanName,
        code: parsed.data.code.trim().toUpperCase(),
        city: parsed.data.city.trim(),
        country: parsed.data.country.trim(),
        address: parsed.data.address?.trim() || null,
        timezone: parsed.data.timezone,
        isHeadquarters: parsed.data.isHeadquarters,
      })
      .where(and(eq(branches.id, branchId), eq(branches.tenantId, tid)))
      .returning();

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "branch.updated",
      resourceType: "branch",
      resourceId: updated.id,
      details: { name: updated.name, code: updated.code },
      ipAddress: req.ip,
    });
    res.json({ branch: updated });
  } catch (err) {
    console.error("Branch update failed:", err);
    res.status(500).json({ error: "Failed to update branch" });
  }
});

// Assign an existing user, create a new Branch Manager account, or unassign a branch manager
router.put("/branches/:id/manager", async (req: AuthRequest, res) => {
  try {
    if (!canManageBranchManagers(req.auth!)) {
      return res.status(403).json({
        error: "Forbidden: Only an Organisation Owner, Org Admin, or Platform Super Admin can assign Branch Managers.",
      });
    }
    const branchId = parsePositiveInt(req.params.id);
    if (!branchId) {
      return res.status(400).json({ error: "Invalid branch ID." });
    }
    const tid = req.auth!.tenantId;
    const [branch] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.id, branchId), eq(branches.tenantId, tid)))
      .limit(1);
    if (!branch) {
      return res.status(404).json({ error: "Branch not found in this organization." });
    }

    const schema = z.discriminatedUnion("mode", [
      z.object({
        mode: z.literal("assign_existing"),
        userId: z.number().int().positive(),
        promoteToBranchManagerRole: z.boolean().optional().default(true),
      }),
      z.object({
        mode: z.literal("create_new"),
        fullName: z.string().trim().min(2, "Manager name is required"),
        email: z.string().trim().email("Valid manager email is required"),
        tempPassword: z.string().min(8, "Password must be at least 8 characters").optional(),
      }),
      z.object({
        mode: z.literal("unassign"),
      }),
    ]);

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid manager assignment request" });
    }

    const ensureBranchManagerRole = async (executor: Pick<typeof db, "select" | "insert">) => {
      const [existingRole] = await executor
        .select()
        .from(roles)
        .where(and(eq(roles.tenantId, tid), eq(roles.slug, "branch_manager")))
        .limit(1);
      if (existingRole) return existingRole;

      const def = DEFAULT_ROLE_DEFINITIONS.find((d) => d.slug === "branch_manager")!;
      const [createdRole] = await executor
        .insert(roles)
        .values({
          tenantId: tid,
          name: def.name,
          slug: def.slug,
          description: def.description,
          isSystem: true,
          permissions: def.permissions,
        })
        .returning();
      return createdRole;
    };

    if (parsed.data.mode === "unassign") {
      const [updated] = await db
        .update(branches)
        .set({ managerUserId: null })
        .where(and(eq(branches.id, branchId), eq(branches.tenantId, tid)))
        .returning();
      await recordAuditLog({
        tenantId: tid,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: "branch.manager_unassigned",
        resourceType: "branch",
        resourceId: branchId,
        details: { branchName: branch.name },
        ipAddress: req.ip,
      });
      return res.json({ branch: updated, credentials: null });
    }

    if (parsed.data.mode === "assign_existing") {
      const assignData = parsed.data;
      const [targetUser] = await db
        .select()
        .from(users)
        .where(and(eq(users.id, assignData.userId), eq(users.tenantId, tid)))
        .limit(1);
      if (!targetUser) {
        return res.status(404).json({ error: "Selected user not found in this organization." });
      }
      const [targetRole] = await db
        .select()
        .from(roles)
        .where(eq(roles.id, targetUser.roleId))
        .limit(1);

      const shouldPromote =
        assignData.promoteToBranchManagerRole &&
        targetRole &&
        !["org_owner", "org_admin", "super_admin", "hr_admin", "hr_executive", "branch_manager"].includes(
          targetRole.slug
        );

      const updatedBranch = await db.transaction(async (tx) => {
        if (shouldPromote) {
          const bmRole = await ensureBranchManagerRole(tx);
          await tx
            .update(users)
            .set({ roleId: bmRole.id })
            .where(and(eq(users.id, targetUser.id), eq(users.tenantId, tid)));
        }
        const [ub] = await tx
          .update(branches)
          .set({ managerUserId: targetUser.id })
          .where(and(eq(branches.id, branchId), eq(branches.tenantId, tid)))
          .returning();
        return ub;
      });

      await recordAuditLog({
        tenantId: tid,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: "branch.manager_assigned",
        resourceType: "branch",
        resourceId: branchId,
        details: { branchName: branch.name, managerUserId: targetUser.id, managerEmail: targetUser.email },
        ipAddress: req.ip,
      });
      return res.json({ branch: updatedBranch, credentials: null });
    }

    // mode === "create_new"
    const createData = parsed.data;
    const cleanEmail = createData.email.toLowerCase();
    const [dupEmail] = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`LOWER(TRIM(${users.email})) = ${cleanEmail}`)
      .limit(1);
    if (dupEmail) {
      return res.status(409).json({
        error: "An account with this email already exists. Select 'Assign Existing User' instead.",
      });
    }

    const tempPassword = createData.tempPassword?.trim() || generateBranchTempPassword();
    const passwordHash = await bcrypt.hash(tempPassword, 10);

    const result = await db.transaction(async (tx) => {
      const bmRole = await ensureBranchManagerRole(tx);
      const [newUser] = await tx
        .insert(users)
        .values({
          uid: `usr_${crypto.randomUUID()}`,
          tenantId: tid,
          roleId: bmRole.id,
          email: cleanEmail,
          passwordHash,
          fullName: createData.fullName,
          isActive: true,
          mustChangePassword: true,
          isDemo: false,
        })
        .returning({
          id: users.id,
          fullName: users.fullName,
          email: users.email,
        });

      const empCode = `BM-${branch.code.replace(/[^A-Z0-9]/gi, "").slice(0, 6).toUpperCase()}-${Date.now()
        .toString()
        .slice(-4)}`;
      await tx.insert(employees).values({
        tenantId: tid,
        userId: newUser.id,
        employeeCode: empCode,
        fullName: createData.fullName,
        email: cleanEmail,
        dateOfJoining: new Date().toISOString().slice(0, 10),
        branchId,
        employmentType: "full_time",
        employmentStatus: "active",
        isDemo: false,
      });

      const [updatedBranch] = await tx
        .update(branches)
        .set({ managerUserId: newUser.id })
        .where(and(eq(branches.id, branchId), eq(branches.tenantId, tid)))
        .returning();

      return { newUser, updatedBranch };
    });

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "branch.manager_created",
      resourceType: "branch",
      resourceId: branchId,
      details: { branchName: branch.name, managerEmail: result.newUser.email },
      ipAddress: req.ip,
    });

    return res.status(201).json({
      branch: result.updatedBranch,
      credentials: {
        fullName: result.newUser.fullName,
        email: result.newUser.email,
        tempPassword,
        branchName: branch.name,
      },
    });
  } catch (err) {
    console.error("Branch manager assignment failed:", err);
    res.status(500).json({ error: "Failed to assign branch manager" });
  }
});

router.delete("/branches/:id", requirePermission("organization", "delete"), async (req: AuthRequest, res) => {
  try {
    const branchId = parsePositiveInt(req.params.id);
    if (!branchId) {
      return res.status(400).json({ error: "Invalid branch ID." });
    }
    const [deleted] = await db
      .delete(branches)
      .where(and(eq(branches.id, branchId), eq(branches.tenantId, req.auth!.tenantId)))
      .returning({ id: branches.id, name: branches.name });
    if (!deleted) {
      return res.status(404).json({ error: "Branch not found." });
    }
    await recordAuditLog({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "branch.deleted",
      resourceType: "branch",
      resourceId: deleted.id,
      details: { name: deleted.name },
      ipAddress: req.ip,
    });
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
    const effectiveBranchId =
      parsed.data.branchId ?? req.auth!.activeBranchId ?? (req.auth!.isBranchScoped ? req.auth!.managedBranchIds[0] ?? null : null);

    if (req.auth!.isBranchScoped) {
      if (!effectiveBranchId || !req.auth!.managedBranchIds.includes(effectiveBranchId)) {
        return res.status(403).json({ error: "Forbidden: You can only create departments in your assigned branch(es)." });
      }
    }

    if (effectiveBranchId) {
      const [br] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.id, effectiveBranchId), eq(branches.tenantId, tid)))
        .limit(1);
      if (!br) {
        return res.status(400).json({ error: "Selected branch does not belong to this organization." });
      }
    }
    if (parsed.data.headEmployeeId) {
      const [head] = await db
        .select({ id: employees.id })
        .from(employees)
        .where(and(eq(employees.id, parsed.data.headEmployeeId), eq(employees.tenantId, tid)))
        .limit(1);
      if (!head) {
        return res.status(400).json({ error: "Selected department head does not belong to this organization." });
      }
    }

    const cleanName = parsed.data.name.trim();
    const [dupDept] = await db
      .select({ id: departments.id })
      .from(departments)
      .where(
        and(
          eq(departments.tenantId, tid),
          effectiveBranchId ? eq(departments.branchId, effectiveBranchId) : isNull(departments.branchId),
          sql`LOWER(TRIM(${departments.name})) = ${cleanName.toLowerCase()}`
        )
      )
      .limit(1);
    if (dupDept) {
      return res.status(409).json({
        error: effectiveBranchId
          ? "A department with this name already exists in this branch."
          : "An organization-wide department with this name already exists.",
      });
    }

    const [created] = await db
      .insert(departments)
      .values({
        tenantId: tid,
        ...parsed.data,
        branchId: effectiveBranchId,
        name: cleanName,
        code: parsed.data.code.trim().toUpperCase(),
      })
      .returning();
    await syncLegacyDepartmentToOrgUnit(tid, created).catch((syncErr) => {
      console.warn("Legacy department sync warning:", syncErr);
    });
    res.status(201).json({ department: created });
  } catch (err) {
    console.error("Department create failed:", err);
    res.status(500).json({ error: "Failed to create department" });
  }
});

router.delete("/departments/:id", requirePermission("organization", "delete"), async (req: AuthRequest, res) => {
  try {
    const deptId = parsePositiveInt(req.params.id);
    if (!deptId) {
      return res.status(400).json({ error: "Invalid department ID." });
    }
    const [deleted] = await db
      .delete(departments)
      .where(and(eq(departments.id, deptId), eq(departments.tenantId, req.auth!.tenantId)))
      .returning({ id: departments.id, name: departments.name });
    if (!deleted) {
      return res.status(404).json({ error: "Department not found." });
    }
    await recordAuditLog({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "department.deleted",
      resourceType: "department",
      resourceId: deleted.id,
      details: { name: deleted.name },
      ipAddress: req.ip,
    });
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
    const effectiveDepartmentId = parsed.data.departmentId ?? null;
    if (effectiveDepartmentId) {
      const [dept] = await db
        .select({ id: departments.id, branchId: departments.branchId })
        .from(departments)
        .where(and(eq(departments.id, effectiveDepartmentId), eq(departments.tenantId, tid)))
        .limit(1);
      if (!dept) {
        return res.status(400).json({ error: "Selected department does not belong to this organization." });
      }
      if (
        req.auth!.isBranchScoped &&
        dept.branchId !== null &&
        !req.auth!.managedBranchIds.includes(dept.branchId)
      ) {
        return res.status(403).json({ error: "Forbidden: Selected department belongs to another branch." });
      }
    }

    const cleanTitle = parsed.data.title.trim();
    const [dupDesig] = await db
      .select({ id: designations.id })
      .from(designations)
      .where(
        and(
          eq(designations.tenantId, tid),
          effectiveDepartmentId
            ? eq(designations.departmentId, effectiveDepartmentId)
            : isNull(designations.departmentId),
          sql`LOWER(TRIM(${designations.title})) = ${cleanTitle.toLowerCase()}`
        )
      )
      .limit(1);
    if (dupDesig) {
      return res.status(409).json({
        error: effectiveDepartmentId
          ? "A designation with this title already exists in this department."
          : "An organization-wide designation with this title already exists.",
      });
    }

    const [created] = await db
      .insert(designations)
      .values({
        tenantId: tid,
        ...parsed.data,
        departmentId: effectiveDepartmentId,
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
    const tid = req.auth!.tenantId;
    const effectiveBranchId = parsed.data.branchId ?? req.auth!.activeBranchId ?? null;
    if (effectiveBranchId) {
      const [br] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.id, effectiveBranchId), eq(branches.tenantId, tid)))
        .limit(1);
      if (!br) {
        return res.status(400).json({ error: "Selected branch does not belong to this organization." });
      }
    }

    const [created] = await db
      .insert(holidays)
      .values({
        tenantId: tid,
        ...parsed.data,
        branchId: effectiveBranchId,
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
    const holidayId = parsePositiveInt(req.params.id);
    if (!holidayId) {
      return res.status(400).json({ error: "Invalid holiday ID." });
    }
    const [deleted] = await db
      .delete(holidays)
      .where(and(eq(holidays.id, holidayId), eq(holidays.tenantId, req.auth!.tenantId)))
      .returning({ id: holidays.id, name: holidays.name });
    if (!deleted) {
      return res.status(404).json({ error: "Holiday not found." });
    }
    await recordAuditLog({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "holiday.deleted",
      resourceType: "holiday",
      resourceId: deleted.id,
      details: { name: deleted.name },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error("Holiday delete failed:", err);
    res.status(500).json({ error: "Failed to delete holiday" });
  }
});

export default router;
