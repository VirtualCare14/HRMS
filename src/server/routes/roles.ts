import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  auditLogs,
  employees,
  loginHistory,
  roles,
  users,
  userSessions,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  canAssignRoleSlug,
  PRIVILEGED_ASSIGNMENT_SLUGS,
  requireAuth,
  requirePermission,
} from "../middleware/auth.ts";
import { HRMS_MODULES } from "../permissions.ts";
import { recordAuditLog } from "../services/realtime.ts";
import { csvCell, parsePositiveInt, validatePasswordStrength } from "../services/domainLogic.ts";

const router = Router();
router.use(requireAuth);

const RESERVED_SYSTEM_SLUGS = new Set([
  "platform_super_admin",
  "super_admin",
  "org_owner",
  "org_admin",
  "hr_admin",
  "hr_executive",
  "reporting_manager",
  "department_manager",
  "employee",
]);

// List roles for tenant
router.get("/roles", requirePermission("roles", "read"), async (req: AuthRequest, res) => {
  try {
    const list = await db
      .select()
      .from(roles)
      .where(eq(roles.tenantId, req.auth!.tenantId))
      .orderBy(roles.id);
    res.json({ roles: list, modules: HRMS_MODULES });
  } catch (err) {
    console.error("Failed to fetch roles:", err);
    res.status(500).json({ error: "Failed to load roles" });
  }
});

const roleSchema = z.object({
  name: z.string().min(2),
  description: z.string().optional(),
  permissions: z.record(
    z.string(),
    z.object({
      create: z.boolean(),
      read: z.boolean(),
      update: z.boolean(),
      delete: z.boolean(),
      approve: z.boolean().optional(),
      reject: z.boolean().optional(),
      export: z.boolean().optional(),
    })
  ),
});

router.post("/roles", requirePermission("roles", "create"), async (req: AuthRequest, res) => {
  try {
    const parsed = roleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid role data" });
    }
    const slug = parsed.data.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_");

    if (!slug || RESERVED_SYSTEM_SLUGS.has(slug)) {
      return res.status(400).json({
        error: "Role name conflicts with a reserved system role. Please choose a distinct custom role name.",
      });
    }

    const [created] = await db
      .insert(roles)
      .values({
        tenantId: req.auth!.tenantId,
        name: parsed.data.name.trim(),
        slug,
        description: parsed.data.description || "",
        isSystem: false,
        permissions: parsed.data.permissions,
      })
      .returning();

    await recordAuditLog({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "role.created",
      resourceType: "role",
      resourceId: created.id,
      details: { name: created.name },
      ipAddress: req.ip,
    });

    res.status(201).json({ role: created });
  } catch (err) {
    console.error("Failed to create role:", err);
    res.status(500).json({ error: "Failed to create role" });
  }
});

router.put("/roles/:id", requirePermission("roles", "update"), async (req: AuthRequest, res) => {
  try {
    const roleId = Number(req.params.id);
    if (!Number.isInteger(roleId) || roleId <= 0) {
      return res.status(400).json({ error: "Invalid role ID." });
    }
    const parsed = roleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid role payload" });
    }

    const [existingRole] = await db
      .select()
      .from(roles)
      .where(and(eq(roles.id, roleId), eq(roles.tenantId, req.auth!.tenantId)))
      .limit(1);

    if (!existingRole) {
      return res.status(404).json({ error: "Role not found" });
    }

    if (existingRole.isSystem || RESERVED_SYSTEM_SLUGS.has(existingRole.slug)) {
      return res.status(403).json({
        error: "Forbidden: Built-in system roles cannot be modified.",
      });
    }

    const [updated] = await db
      .update(roles)
      .set({
        name: parsed.data.name.trim(),
        description: parsed.data.description || "",
        permissions: parsed.data.permissions,
      })
      .where(and(eq(roles.id, roleId), eq(roles.tenantId, req.auth!.tenantId), eq(roles.isSystem, false)))
      .returning();

    if (!updated) {
      return res.status(404).json({ error: "Role not found" });
    }

    await recordAuditLog({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "role.permissions_updated",
      resourceType: "role",
      resourceId: updated.id,
      details: { name: updated.name },
      ipAddress: req.ip,
    });

    res.json({ role: updated });
  } catch (err) {
    console.error("Failed to update role:", err);
    res.status(500).json({ error: "Failed to update role" });
  }
});

// List users for tenant
router.get("/users", requirePermission("roles", "read"), async (req: AuthRequest, res) => {
  try {
    const [list, empAvatars] = await Promise.all([
      db
        .select({
          id: users.id,
          uid: users.uid,
          email: users.email,
          mobile: users.mobile,
          fullName: users.fullName,
          avatarUrl: users.avatarUrl,
          roleId: users.roleId,
          isActive: users.isActive,
          isDemo: users.isDemo,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.tenantId, req.auth!.tenantId))
        .orderBy(users.id),
      db
        .select({ userId: employees.userId, avatarUrl: employees.avatarUrl })
        .from(employees)
        .where(eq(employees.tenantId, req.auth!.tenantId)),
    ]);

    const empAvatarMap = new Map<number, string>();
    for (const e of empAvatars) {
      if (e.userId && e.avatarUrl) empAvatarMap.set(e.userId, e.avatarUrl);
    }

    res.json({
      users: list.map((u) => ({
        ...u,
        avatarUrl: empAvatarMap.get(u.id) || u.avatarUrl,
      })),
    });
  } catch (err) {
    console.error("Failed to fetch users:", err);
    res.status(500).json({ error: "Failed to load users" });
  }
});

const createUserSchema = z.object({
  fullName: z.string().trim().min(2),
  email: z.string().trim().max(254).email(),
  mobile: z.string().optional(),
  roleId: z.number().int().positive(),
  password: z.string().min(8),
});

router.post("/users", requirePermission("roles", "create"), async (req: AuthRequest, res) => {
  try {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid user data" });
    }
    const pwCheck = validatePasswordStrength(parsed.data.password);
    if (!pwCheck.ok) {
      return res.status(400).json({ error: pwCheck.error });
    }

    const [targetRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.id, parsed.data.roleId))
      .limit(1);

    if (!targetRole) {
      return res.status(404).json({ error: "Selected role was not found." });
    }
    if (targetRole.tenantId !== req.auth!.tenantId) {
      return res.status(403).json({ error: "Forbidden: Cross-tenant role assignment is not allowed." });
    }
    const assignCheck = canAssignRoleSlug(req.auth!, targetRole.slug);
    if (!assignCheck.ok) {
      return res.status(403).json({ error: assignCheck.error });
    }

    const cleanEmail = parsed.data.email.trim().toLowerCase();
    const [dupEmail] = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`LOWER(TRIM(${users.email})) = ${cleanEmail}`)
      .limit(1);
    if (dupEmail) {
      return res.status(409).json({ error: "A user account with this email already exists." });
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const [created] = await db
      .insert(users)
      .values({
        uid: `usr-${crypto.randomUUID()}`,
        tenantId: req.auth!.tenantId,
        roleId: targetRole.id,
        email: cleanEmail,
        mobile: parsed.data.mobile || null,
        passwordHash,
        fullName: parsed.data.fullName.trim(),
        isActive: true,
        isDemo: false,
      })
      .returning();

    await recordAuditLog({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "user.created",
      resourceType: "user",
      resourceId: created.id,
      details: { email: created.email, roleId: created.roleId },
      ipAddress: req.ip,
    });

    res.status(201).json({
      user: {
        id: created.id,
        email: created.email,
        fullName: created.fullName,
        roleId: created.roleId,
        isActive: created.isActive,
      },
    });
  } catch (err) {
    console.error("Failed to create user:", err);
    res.status(500).json({ error: "Failed to create user. Email may already exist." });
  }
});

router.patch("/users/:id", requirePermission("roles", "update"), async (req: AuthRequest, res) => {
  try {
    const userId = parsePositiveInt(req.params.id);
    if (!userId) {
      return res.status(400).json({ error: "Invalid user ID." });
    }

    const patchUserSchema = z.object({
      isActive: z.boolean().optional(),
      roleId: z.number().int().positive().optional(),
      newPassword: z.string().optional(),
    });
    const parsed = patchUserSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid user update payload." });
    }

    const { isActive, roleId, newPassword } = parsed.data;

    const [existingTarget] = await db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!existingTarget) {
      return res.status(404).json({ error: "User not found" });
    }
    if (existingTarget.tenantId !== req.auth!.tenantId) {
      return res.status(403).json({ error: "Forbidden: Cross-tenant user modification is not allowed." });
    }

    const [currentTargetRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.id, existingTarget.roleId))
      .limit(1);

    if (
      currentTargetRole &&
      PRIVILEGED_ASSIGNMENT_SLUGS.has(currentTargetRole.slug) &&
      !req.auth!.isPlatformAdmin &&
      req.auth!.roleSlug !== "org_owner"
    ) {
      return res.status(403).json({
        error: "Forbidden: Insufficient privileges to modify this privileged account.",
      });
    }

    const updates: Partial<typeof users.$inferInsert> = {};
    if (isActive === false && userId === req.auth!.userId) {
      return res.status(400).json({ error: "You cannot deactivate your own active account." });
    }
    if (typeof isActive === "boolean") updates.isActive = isActive;

    if (typeof roleId === "number") {
      if (userId === req.auth!.userId && roleId !== existingTarget.roleId && !req.auth!.isPlatformAdmin) {
        return res.status(403).json({ error: "Forbidden: You cannot escalate or change your own role." });
      }
      const [newRole] = await db
        .select()
        .from(roles)
        .where(eq(roles.id, roleId))
        .limit(1);

      if (!newRole) {
        return res.status(404).json({ error: "Selected role was not found." });
      }
      if (newRole.tenantId !== req.auth!.tenantId) {
        return res.status(403).json({ error: "Forbidden: Cross-tenant role assignment is not allowed." });
      }
      const assignCheck = canAssignRoleSlug(req.auth!, newRole.slug);
      if (!assignCheck.ok) {
        return res.status(403).json({ error: assignCheck.error });
      }
      updates.roleId = newRole.id;
    }

    if (newPassword !== undefined && newPassword !== "") {
      const pwCheck = validatePasswordStrength(newPassword);
      if (!pwCheck.ok) {
        return res.status(400).json({ error: pwCheck.error });
      }
      updates.passwordHash = await bcrypt.hash(newPassword, 10);
      updates.mustChangePassword = true;
    }

    if (Object.keys(updates).length === 0) {
      return res.json({ ok: true });
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(users)
        .set(updates)
        .where(and(eq(users.id, userId), eq(users.tenantId, req.auth!.tenantId)))
        .returning();

      if (!row) return null;

      if (isActive === false || updates.passwordHash) {
        await tx
          .update(userSessions)
          .set({ revokedAt: new Date() })
          .where(and(eq(userSessions.userId, userId), eq(userSessions.tenantId, req.auth!.tenantId)));
      }

      await tx.insert(auditLogs).values({
        tenantId: req.auth!.tenantId,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: updates.passwordHash ? "user.password_reset" : "user.updated",
        resourceType: "user",
        resourceId: String(row.id),
        details: { email: row.email, isActive: row.isActive, roleId: row.roleId },
        ipAddress: req.ip || "127.0.0.1",
      });

      return row;
    });

    if (!updated) {
      return res.status(404).json({ error: "User not found" });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error("Failed to update user:", err);
    res.status(500).json({ error: "Failed to update user" });
  }
});

// Active sessions across tenant
router.get("/sessions", requirePermission("roles", "read"), async (req: AuthRequest, res) => {
  try {
    const list = await db
      .select({
        id: userSessions.id,
        userId: userSessions.userId,
        deviceInfo: userSessions.deviceInfo,
        ipAddress: userSessions.ipAddress,
        expiresAt: userSessions.expiresAt,
        revokedAt: userSessions.revokedAt,
        createdAt: userSessions.createdAt,
      })
      .from(userSessions)
      .where(eq(userSessions.tenantId, req.auth!.tenantId))
      .orderBy(desc(userSessions.createdAt))
      .limit(50);
    res.json({ sessions: list });
  } catch (err) {
    console.error("Failed to load tenant sessions:", err);
    res.status(500).json({ error: "Failed to load sessions" });
  }
});

router.post("/sessions/:id/revoke", requirePermission("roles", "update"), async (req: AuthRequest, res) => {
  try {
    const sessionId = parsePositiveInt(req.params.id);
    if (!sessionId) {
      return res.status(400).json({ error: "Invalid session ID." });
    }
    const [revoked] = await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.id, sessionId), eq(userSessions.tenantId, req.auth!.tenantId)))
      .returning({ id: userSessions.id, userId: userSessions.userId });
    if (!revoked) {
      return res.status(404).json({ error: "Session not found." });
    }
    await recordAuditLog({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "session.revoked",
      resourceType: "user_session",
      resourceId: revoked.id,
      details: { targetUserId: revoked.userId },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error("Failed to revoke session:", err);
    res.status(500).json({ error: "Failed to revoke session" });
  }
});

// Login history & audit logs
router.get("/login-history", requirePermission("roles", "read"), async (req: AuthRequest, res) => {
  try {
    const list = await db
      .select()
      .from(loginHistory)
      .where(eq(loginHistory.tenantId, req.auth!.tenantId))
      .orderBy(desc(loginHistory.createdAt))
      .limit(60);
    res.json({ history: list });
  } catch (err) {
    console.error("Failed to load login history:", err);
    res.status(500).json({ error: "Failed to load login history" });
  }
});

router.get("/audit-logs", requirePermission("roles", "read"), async (req: AuthRequest, res) => {
  try {
    const actionFilter = String(req.query.action || "").trim().toLowerCase();
    const resourceFilter = String(req.query.resourceType || "").trim().toLowerCase();

    const list = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.tenantId, req.auth!.tenantId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(200);

    let filtered = list;
    if (actionFilter) {
      filtered = filtered.filter((l) => l.action.toLowerCase().includes(actionFilter));
    }
    if (resourceFilter && resourceFilter !== "all") {
      filtered = filtered.filter((l) => l.resourceType.toLowerCase() === resourceFilter);
    }

    res.json({ logs: filtered.slice(0, 100) });
  } catch (err) {
    console.error("Failed to load audit logs:", err);
    res.status(500).json({ error: "Failed to load audit logs" });
  }
});

router.get("/audit-logs/export", requirePermission("roles", "export"), async (req: AuthRequest, res) => {
  try {
    const list = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.tenantId, req.auth!.tenantId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(1000);

    const lines = [
      "Timestamp,Actor,Action,Resource Type,Resource ID,IP Address,Details",
      ...list.map((l) =>
        [
          csvCell(new Date(l.createdAt).toISOString()),
          csvCell(l.actorName),
          csvCell(l.action),
          csvCell(l.resourceType),
          csvCell(l.resourceId || ""),
          csvCell(l.ipAddress || ""),
          csvCell(l.details ? JSON.stringify(l.details) : ""),
        ].join(",")
      ),
    ];

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="audit-logs-${req.auth!.workspaceCode}.csv"`);
    res.send(lines.join("\n"));
  } catch (err) {
    console.error("Failed to export audit logs:", err);
    res.status(500).json({ error: "Failed to export audit logs" });
  }
});

export default router;
