import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  auditLogs,
  branches,
  employees,
  roles,
  tenants,
  users,
  userSessions,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  requireAuth,
  requirePlatformAdmin,
} from "../middleware/auth.ts";
import { DEFAULT_ROLE_DEFINITIONS } from "../permissions.ts";
import { recordAuditLog } from "../services/realtime.ts";

const router = Router();
router.use(requireAuth, requirePlatformAdmin);

const PLATFORM_TENANT_CODE = "ORANGE_VIRTUAL";

function generateSecureTempPassword(): string {
  // 16+ char cryptographically random temporary password
  return `${crypto.randomBytes(10).toString("base64url")}A1!`;
}

function generateSlugBase(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 20);
  return base || "org";
}

function generateCodeBase(name: string): string {
  const base = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 10);
  return base || "ORG";
}

async function getCustomerTenantOrError(tenantId: number) {
  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  if (!tenant) {
    return { ok: false as const, status: 404, error: "Organisation not found." };
  }
  if (tenant.workspaceCode === PLATFORM_TENANT_CODE) {
    return {
      ok: false as const,
      status: 403,
      error: "Forbidden: Platform tenant ORANGE_VIRTUAL cannot be modified here.",
    };
  }
  return { ok: true as const, tenant };
}

// List all customer organisations (excluding ORANGE_VIRTUAL)
router.get("/organizations", async (req: AuthRequest, res) => {
  try {
    const search = String(req.query.search || "").trim().toLowerCase();

    const [orgList, allRoles, allUsers, allEmps] = await Promise.all([
      db
        .select()
        .from(tenants)
        .where(ne(tenants.workspaceCode, PLATFORM_TENANT_CODE))
        .orderBy(desc(tenants.createdAt)),
      db.select().from(roles),
      db
        .select({
          id: users.id,
          tenantId: users.tenantId,
          roleId: users.roleId,
          fullName: users.fullName,
          email: users.email,
          isActive: users.isActive,
          mustChangePassword: users.mustChangePassword,
        })
        .from(users),
      db.select({ id: employees.id, tenantId: employees.tenantId }).from(employees),
    ]);

    const roleSlugById = Object.fromEntries(allRoles.map((r) => [r.id, r.slug]));

    let enriched = orgList.map((t) => {
      const orgUsers = allUsers.filter((u) => u.tenantId === t.id);
      const orgOwner =
        orgUsers.find((u) => roleSlugById[u.roleId] === "org_owner") ||
        orgUsers.find((u) => roleSlugById[u.roleId] === "org_admin") ||
        null;

      return {
        ...t,
        userCount: orgUsers.length,
        employeeCount: allEmps.filter((e) => e.tenantId === t.id).length,
        admin: orgOwner
          ? {
              id: orgOwner.id,
              fullName: orgOwner.fullName,
              email: orgOwner.email,
              isActive: orgOwner.isActive,
              mustChangePassword: orgOwner.mustChangePassword,
              roleSlug: roleSlugById[orgOwner.roleId] || "org_owner",
            }
          : null,
      };
    });

    if (search) {
      enriched = enriched.filter(
        (o) =>
          o.name.toLowerCase().includes(search) ||
          o.workspaceCode.toLowerCase().includes(search) ||
          o.subdomain.toLowerCase().includes(search)
      );
    }

    res.json({ organizations: enriched });
  } catch (err) {
    console.error("Failed to list platform organizations:", err);
    res.status(500).json({ error: "Failed to load organisations" });
  }
});

// Get single customer organisation details + admin + activity logs
router.get("/organizations/:id", async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid organisation ID" });
    }

    const check = await getCustomerTenantOrError(id);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.error });
    }

    const [orgRoles, orgUsers, orgEmps, orgLogs] = await Promise.all([
      db.select().from(roles).where(eq(roles.tenantId, id)),
      db
        .select({
          id: users.id,
          roleId: users.roleId,
          fullName: users.fullName,
          email: users.email,
          isActive: users.isActive,
          mustChangePassword: users.mustChangePassword,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.tenantId, id)),
      db.select({ id: employees.id }).from(employees).where(eq(employees.tenantId, id)),
      db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.tenantId, id))
        .orderBy(desc(auditLogs.createdAt))
        .limit(20),
    ]);

    const roleSlugById = Object.fromEntries(orgRoles.map((r) => [r.id, r.slug]));
    const primaryAdmin =
      orgUsers.find((u) => roleSlugById[u.roleId] === "org_owner") ||
      orgUsers.find((u) => roleSlugById[u.roleId] === "org_admin") ||
      null;

    res.json({
      organization: {
        ...check.tenant,
        userCount: orgUsers.length,
        employeeCount: orgEmps.length,
      },
      admin: primaryAdmin
        ? {
            ...primaryAdmin,
            roleSlug: roleSlugById[primaryAdmin.roleId] || "org_owner",
          }
        : null,
      activityLogs: orgLogs,
    });
  } catch (err) {
    console.error("Failed to fetch organisation details:", err);
    res.status(500).json({ error: "Failed to load organisation details" });
  }
});

// Atomic customer organisation + first org_owner creation
router.post("/organizations", async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().trim().min(2, "Organisation name is required"),
      workspaceCode: z
        .string()
        .trim()
        .max(24)
        .regex(/^[a-zA-Z0-9-]*$/, "Workspace code may only contain letters, numbers, and hyphens")
        .optional(),
      subdomain: z
        .string()
        .trim()
        .max(32)
        .regex(/^[a-zA-Z0-9-]*$/, "Subdomain may only contain letters, numbers, and hyphens")
        .optional(),
      email: z.string().trim().max(254).email("Valid organisation email is required"),
      phone: z.string().trim().min(5, "Organisation phone is required"),
      country: z.string().trim().min(2, "Country is required"),
      state: z.string().trim().min(2, "State is required"),
      city: z.string().trim().min(2, "City is required"),
      address: z.string().trim().min(4, "Address is required"),
      industry: z.string().trim().optional(),
      timezone: z.string().trim().optional(),
      adminFullName: z.string().trim().min(2, "Organisation Admin full name is required"),
      adminEmail: z.string().trim().max(254).email("Valid Organisation Admin email is required"),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid organisation payload" });
    }

    const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
    const rawCode = parsed.data.workspaceCode?.trim();
    const rawSub = parsed.data.subdomain?.trim();
    const cleanCode = (rawCode && rawCode.length >= 2 ? rawCode : `${generateCodeBase(parsed.data.name)}${suffix}`).toUpperCase();
    const cleanSubdomain = (rawSub && rawSub.length >= 2 ? rawSub : `${generateSlugBase(parsed.data.name)}-${suffix.toLowerCase()}`).toLowerCase();
    const cleanOrgEmail = parsed.data.email.toLowerCase();
    const cleanAdminEmail = parsed.data.adminEmail.toLowerCase();

    if (cleanCode === PLATFORM_TENANT_CODE) {
      return res.status(400).json({ error: "Reserved workspace code cannot be used." });
    }

    const tempPassword = generateSecureTempPassword();
    const passwordHash = await bcrypt.hash(tempPassword, 10);

    const outcome = await db.transaction(async (tx) => {
      const [dupAdminEmail] = await tx
        .select({ id: users.id })
        .from(users)
        .where(sql`LOWER(TRIM(${users.email})) = ${cleanAdminEmail}`)
        .limit(1);
      if (dupAdminEmail) {
        return { kind: "dup_admin_email" as const };
      }

      const [dupCode] = await tx
        .select({ id: tenants.id })
        .from(tenants)
        .where(eq(tenants.workspaceCode, cleanCode))
        .limit(1);
      if (dupCode) {
        return { kind: "dup_code" as const };
      }

      const [dupSub] = await tx
        .select({ id: tenants.id })
        .from(tenants)
        .where(eq(tenants.subdomain, cleanSubdomain))
        .limit(1);
      if (dupSub) {
        return { kind: "dup_subdomain" as const };
      }

      const [createdTenant] = await tx
        .insert(tenants)
        .values({
          name: parsed.data.name,
          workspaceCode: cleanCode,
          subdomain: cleanSubdomain,
          industry: parsed.data.industry || "Technology",
          email: cleanOrgEmail,
          phone: parsed.data.phone,
          country: parsed.data.country,
          state: parsed.data.state,
          city: parsed.data.city,
          address: parsed.data.address,
          timezone: parsed.data.timezone || "Asia/Kolkata",
          status: "active",
          isDemo: false,
        })
        .returning();

      let orgOwnerRoleId: number | null = null;
      for (const def of DEFAULT_ROLE_DEFINITIONS) {
        const [r] = await tx
          .insert(roles)
          .values({
            tenantId: createdTenant.id,
            name: def.name,
            slug: def.slug,
            description: def.description,
            isSystem: true,
            permissions: def.permissions,
          })
          .returning();
        if (def.slug === "org_owner") {
          orgOwnerRoleId = r.id;
        }
      }

      if (!orgOwnerRoleId) {
        throw new Error("org_owner role definition missing");
      }

      await tx.insert(branches).values({
        tenantId: createdTenant.id,
        name: "Headquarters",
        code: "HQ",
        city: parsed.data.city,
        country: parsed.data.country,
        address: parsed.data.address,
        timezone: parsed.data.timezone || "Asia/Kolkata",
        isHeadquarters: true,
      });

      const [createdAdmin] = await tx
        .insert(users)
        .values({
          uid: `owner-${crypto.randomUUID()}`,
          tenantId: createdTenant.id,
          roleId: orgOwnerRoleId,
          email: cleanAdminEmail,
          passwordHash,
          fullName: parsed.data.adminFullName,
          isActive: true,
          mustChangePassword: true,
          isDemo: false,
        })
        .returning({
          id: users.id,
          tenantId: users.tenantId,
          fullName: users.fullName,
          email: users.email,
          isActive: users.isActive,
          mustChangePassword: users.mustChangePassword,
        });

      await tx.insert(auditLogs).values({
        tenantId: createdTenant.id,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: "platform.organization.created",
        resourceType: "tenant",
        resourceId: String(createdTenant.id),
        details: {
          workspaceCode: createdTenant.workspaceCode,
          subdomain: createdTenant.subdomain,
          adminEmail: createdAdmin.email,
        },
        ipAddress: req.ip || "127.0.0.1",
      });

      return { kind: "ok" as const, tenant: createdTenant, admin: createdAdmin };
    });

    if (outcome.kind === "dup_admin_email") {
      return res.status(409).json({ error: "An account with this admin email already exists." });
    }
    if (outcome.kind === "dup_code") {
      return res.status(409).json({ error: "Workspace code already exists." });
    }
    if (outcome.kind === "dup_subdomain") {
      return res.status(409).json({ error: "Subdomain already exists." });
    }

    res.status(201).json({
      organization: outcome.tenant,
      admin: {
        ...outcome.admin,
        roleSlug: "org_owner",
      },
      // Returned once for Super Admin handoff; never stored in plaintext
      temporaryPassword: tempPassword,
    });
  } catch (err: any) {
    console.error("Failed to create customer organisation:", err);
    res.status(500).json({ error: "Failed to create organisation." });
  }
});

// Edit customer organisation profile fields (preserves workspaceCode & subdomain)
router.put("/organizations/:id", async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid organisation ID" });
    }

    const check = await getCustomerTenantOrError(id);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.error });
    }

    const schema = z.object({
      name: z.string().trim().min(2),
      email: z.string().trim().max(254).email(),
      phone: z.string().trim().min(5),
      country: z.string().trim().min(2),
      state: z.string().trim().min(2),
      city: z.string().trim().min(2),
      address: z.string().trim().min(4),
      industry: z.string().trim().optional(),
      timezone: z.string().trim().optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid update payload" });
    }

    const [updated] = await db
      .update(tenants)
      .set({
        name: parsed.data.name,
        email: parsed.data.email.toLowerCase(),
        phone: parsed.data.phone,
        country: parsed.data.country,
        state: parsed.data.state,
        city: parsed.data.city,
        address: parsed.data.address,
        ...(parsed.data.industry ? { industry: parsed.data.industry } : {}),
        ...(parsed.data.timezone ? { timezone: parsed.data.timezone } : {}),
      })
      .where(eq(tenants.id, id))
      .returning();

    await recordAuditLog({
      tenantId: id,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "platform.organization.updated",
      resourceType: "tenant",
      resourceId: id,
      details: { name: updated.name },
      ipAddress: req.ip,
    });

    res.json({ organization: updated });
  } catch (err) {
    console.error("Failed to update organisation:", err);
    res.status(500).json({ error: "Failed to update organisation" });
  }
});

// Activate or suspend a customer organisation (preserves all user & employee records)
router.patch("/organizations/:id/status", async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid organisation ID" });
    }

    const check = await getCustomerTenantOrError(id);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.error });
    }

    const schema = z.object({
      status: z.enum(["active", "suspended"]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Status must be 'active' or 'suspended'." });
    }

    const [updated] = await db
      .update(tenants)
      .set({ status: parsed.data.status })
      .where(eq(tenants.id, id))
      .returning();

    if (parsed.data.status === "suspended") {
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(eq(userSessions.tenantId, id));
    }

    await recordAuditLog({
      tenantId: id,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: `platform.organization.${parsed.data.status}`,
      resourceType: "tenant",
      resourceId: id,
      details: { previousStatus: check.tenant.status, newStatus: parsed.data.status },
      ipAddress: req.ip,
    });

    res.json({ organization: updated });
  } catch (err) {
    console.error("Failed to update organisation status:", err);
    res.status(500).json({ error: "Failed to update organisation status" });
  }
});

// Reset the first Organisation Admin's temporary credentials
router.post("/organizations/:id/reset-admin-credentials", async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid organisation ID" });
    }

    const check = await getCustomerTenantOrError(id);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.error });
    }

    const [orgRoles, orgUsers] = await Promise.all([
      db.select().from(roles).where(eq(roles.tenantId, id)),
      db.select().from(users).where(eq(users.tenantId, id)),
    ]);
    const roleSlugById = Object.fromEntries(orgRoles.map((r) => [r.id, r.slug]));

    const targetAdmin =
      orgUsers.find((u) => roleSlugById[u.roleId] === "org_owner") ||
      orgUsers.find((u) => roleSlugById[u.roleId] === "org_admin");

    if (!targetAdmin) {
      return res.status(404).json({ error: "Organisation Admin account not found for this tenant." });
    }

    const tempPassword = generateSecureTempPassword();
    const passwordHash = await bcrypt.hash(tempPassword, 10);

    await db
      .update(users)
      .set({
        passwordHash,
        mustChangePassword: true,
        isActive: true,
      })
      .where(and(eq(users.id, targetAdmin.id), eq(users.tenantId, id)));

    await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.userId, targetAdmin.id), eq(userSessions.tenantId, id)));

    await recordAuditLog({
      tenantId: id,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "platform.organization.admin_credentials_reset",
      resourceType: "user",
      resourceId: targetAdmin.id,
      details: { email: targetAdmin.email },
      ipAddress: req.ip,
    });

    res.json({
      ok: true,
      admin: {
        id: targetAdmin.id,
        fullName: targetAdmin.fullName,
        email: targetAdmin.email,
      },
      temporaryPassword: tempPassword,
    });
  } catch (err) {
    console.error("Failed to reset organisation admin credentials:", err);
    res.status(500).json({ error: "Failed to reset Organisation Admin credentials" });
  }
});

export default router;
