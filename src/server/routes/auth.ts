import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { and, count, desc, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  auditLogs,
  branches,
  employees,
  loginHistory,
  platformAdmins,
  roles,
  tenants,
  users,
  userSessions,
} from "../../db/schema.ts";
import { DEFAULT_ROLE_DEFINITIONS } from "../permissions.ts";
import { adminAuth } from "../../lib/firebase-admin.ts";
import {
  type AuthRequest,
  checkLoginLockout,
  clearLoginFailures,
  recordLoginFailure,
  requireAuth,
  signAccessToken,
  signRefreshToken,
  verifyJwtToken,
} from "../middleware/auth.ts";
import { validatePasswordStrength } from "../services/domainLogic.ts";
import { ensureSeeded as _devOnlySeed } from "../seed.ts";
void _devOnlySeed;

const router = Router();

const loginSchema = z.object({
  loginMethod: z.enum(["credentials", "workspace_code", "subdomain"]).default("credentials"),
  workspaceCode: z.string().optional(),
  subdomain: z.string().optional(),
  identifier: z.string().trim().min(2, "Email or mobile number is required"),
  password: z.string().min(4, "Password is required"),
});

// Public endpoint to check if initial workspace setup is explicitly enabled
router.get("/setup-status", async (_req, res) => {
  try {
    if (process.env.NODE_ENV === "production" || process.env.ALLOW_PUBLIC_SETUP !== "true") {
      return res.json({ needsSetup: false });
    }
    const [{ value }] = await db.select({ value: count() }).from(tenants);
    res.json({ needsSetup: Number(value) === 0 });
  } catch (err) {
    console.error("Failed to check setup status:", err);
    res.status(500).json({ error: "Failed to check setup status" });
  }
});

// Legacy public workspace setup (disabled by default; organisations are provisioned by Platform Super Admin)
router.post("/setup", async (req, res) => {
  try {
    if (process.env.NODE_ENV === "production" || process.env.ALLOW_PUBLIC_SETUP !== "true") {
      return res.status(403).json({
        error: "Forbidden: Public workspace setup is disabled. Contact Platform Super Admin.",
      });
    }
    const [{ value }] = await db.select({ value: count() }).from(tenants);
    if (Number(value) > 0) {
      return res.status(403).json({ error: "Initial workspace setup has already been completed." });
    }

    const schema = z.object({
      companyName: z.string().trim().min(2, "Company name is required"),
      workspaceCode: z
        .string()
        .trim()
        .min(2, "Workspace code must be at least 2 characters")
        .max(24)
        .regex(/^[a-zA-Z0-9-]+$/, "Workspace code can only contain letters, numbers, and hyphens"),
      subdomain: z
        .string()
        .trim()
        .min(2, "Subdomain must be at least 2 characters")
        .max(32)
        .regex(/^[a-zA-Z0-9-]+$/, "Subdomain can only contain letters, numbers, and hyphens"),
      fullName: z.string().trim().min(2, "Full name is required"),
      email: z.string().trim().max(254).email("Valid email is required"),
      password: z.string().min(8, "Password must be at least 8 characters"),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid setup input" });
    }

    const strength = validatePasswordStrength(parsed.data.password);
    if (!strength.ok) {
      return res.status(400).json({ error: strength.error });
    }

    const cleanCode = parsed.data.workspaceCode.toUpperCase();
    const cleanSubdomain = parsed.data.subdomain.toLowerCase();
    const cleanEmail = parsed.data.email.toLowerCase();
    const passwordHash = await bcrypt.hash(parsed.data.password, 10);

    const [tenant] = await db
      .insert(tenants)
      .values({
        name: parsed.data.companyName,
        workspaceCode: cleanCode,
        subdomain: cleanSubdomain,
        status: "active",
        isDemo: false,
      })
      .returning();

    let adminRoleId: number | null = null;
    for (const def of DEFAULT_ROLE_DEFINITIONS) {
      const [createdRole] = await db
        .insert(roles)
        .values({
          tenantId: tenant.id,
          name: def.name,
          slug: def.slug,
          description: def.description,
          isSystem: true,
          permissions: def.permissions,
        })
        .returning();
      if (def.slug === "org_owner") {
        adminRoleId = createdRole.id;
      }
    }

    const [hqBranch] = await db
      .insert(branches)
      .values({
        tenantId: tenant.id,
        name: "Headquarters",
        code: "HQ",
        city: "Main Office",
        country: "Global",
        isHeadquarters: true,
      })
      .returning();

    const [adminUser] = await db
      .insert(users)
      .values({
        uid: `admin-${crypto.randomUUID()}`,
        tenantId: tenant.id,
        roleId: adminRoleId!,
        email: cleanEmail,
        passwordHash,
        fullName: parsed.data.fullName,
        isActive: true,
        isDemo: false,
      })
      .returning();

    await db.insert(employees).values({
      tenantId: tenant.id,
      userId: adminUser.id,
      employeeCode: "EMP-0001",
      fullName: parsed.data.fullName,
      email: cleanEmail,
      dateOfJoining: new Date().toISOString().slice(0, 10),
      branchId: hqBranch.id,
      employmentType: "full_time",
      employmentStatus: "active",
      isDemo: false,
    });

    res.status(201).json({
      created: true,
      workspaceCode: cleanCode,
      subdomain: cleanSubdomain,
      email: cleanEmail,
    });
  } catch (err: any) {
    console.error("Initial setup failed:", err);
    res.status(500).json({ error: err?.message || "Initial workspace setup failed" });
  }
});

// Public endpoint to list active workspaces (never auto-seeds demo data)
router.get("/workspaces", async (_req, res) => {
  try {
    const list = await db
      .select({
        id: tenants.id,
        name: tenants.name,
        workspaceCode: tenants.workspaceCode,
        subdomain: tenants.subdomain,
        industry: tenants.industry,
        isDemo: tenants.isDemo,
      })
      .from(tenants)
      .where(eq(tenants.status, "active"));
    res.json({ workspaces: list });
  } catch (err) {
    console.error("Failed to fetch workspaces:", err);
    res.status(500).json({ error: "Failed to load workspaces" });
  }
});

// Simple email/mobile + password login (maps user directly to their tenant; optional workspaceCode/subdomain still supported)
router.post("/login", async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid login input" });
    }

    const { loginMethod, workspaceCode, subdomain, identifier, password } = parsed.data;
    const rawIdentifier = identifier.trim();
    const cleanIdentifier = rawIdentifier.toLowerCase();
    const ipAddress = req.ip || "127.0.0.1";
    const userAgent = req.headers["user-agent"] || "Browser";

    let tenantRow: typeof tenants.$inferSelect | undefined;
    let userRow: typeof users.$inferSelect | undefined;
    let lockKey = `global:${cleanIdentifier}`;
    let methodLabel = "credentials";

    const explicitSubdomain =
      loginMethod === "subdomain" && subdomain ? subdomain.trim().toLowerCase().replace(/\.hrms\.com$/i, "") : "";
    const explicitCode =
      (loginMethod === "workspace_code" || (!explicitSubdomain && workspaceCode?.trim())) && workspaceCode
        ? workspaceCode.trim().toUpperCase()
        : "";

    if (explicitSubdomain || explicitCode) {
      // Legacy explicit workspace resolution (kept for backward compatibility)
      methodLabel = explicitSubdomain ? "subdomain_credentials" : "workspace_credentials";
      const [t] = await db
        .select()
        .from(tenants)
        .where(
          explicitSubdomain
            ? eq(tenants.subdomain, explicitSubdomain)
            : eq(tenants.workspaceCode, explicitCode)
        )
        .limit(1);
      tenantRow = t;

      if (!tenantRow) {
        return res.status(404).json({ error: "Workspace or organization subdomain not found." });
      }

      lockKey = `${tenantRow.id}:${cleanIdentifier}`;
      const lockStatus = checkLoginLockout(lockKey);
      if (lockStatus.locked) {
        res.setHeader("Retry-After", String(lockStatus.retryAfterSeconds));
        return res.status(429).json({
          error: "Too many failed sign-in attempts. Account temporarily locked. Please try again later.",
          code: "ACCOUNT_LOCKED",
          retryAfterSeconds: lockStatus.retryAfterSeconds,
        });
      }

      const [u] = await db
        .select()
        .from(users)
        .where(
          and(
            eq(users.tenantId, tenantRow.id),
            or(sql`LOWER(TRIM(${users.email})) = ${cleanIdentifier}`, eq(users.mobile, rawIdentifier))
          )
        )
        .limit(1);
      userRow = u;
    } else {
      // Direct username (email/mobile) + password login with automatic tenant mapping
      const globalLock = checkLoginLockout(lockKey);
      if (globalLock.locked) {
        res.setHeader("Retry-After", String(globalLock.retryAfterSeconds));
        return res.status(429).json({
          error: "Too many failed sign-in attempts. Account temporarily locked. Please try again later.",
          code: "ACCOUNT_LOCKED",
          retryAfterSeconds: globalLock.retryAfterSeconds,
        });
      }

      const matches = await db
        .select()
        .from(users)
        .where(or(sql`LOWER(TRIM(${users.email})) = ${cleanIdentifier}`, eq(users.mobile, rawIdentifier)))
        .limit(2);

      if (matches.length > 1) {
        return res.status(409).json({
          error: "Multiple accounts match this email or mobile number. Please contact Super Admin.",
        });
      }

      userRow = matches[0];
      if (userRow) {
        lockKey = `${userRow.tenantId}:${cleanIdentifier}`;
        const tenantLock = checkLoginLockout(lockKey);
        if (tenantLock.locked) {
          res.setHeader("Retry-After", String(tenantLock.retryAfterSeconds));
          return res.status(429).json({
            error: "Too many failed sign-in attempts. Account temporarily locked. Please try again later.",
            code: "ACCOUNT_LOCKED",
            retryAfterSeconds: tenantLock.retryAfterSeconds,
          });
        }
        const [t] = await db
          .select()
          .from(tenants)
          .where(eq(tenants.id, userRow.tenantId))
          .limit(1);
        tenantRow = t;
      }
    }

    if (!userRow || !userRow.passwordHash || !tenantRow) {
      const failure = recordLoginFailure(lockKey);
      if (tenantRow) {
        await db.insert(loginHistory).values({
          tenantId: tenantRow.id,
          email: cleanIdentifier,
          method: methodLabel,
          status: "failed",
          ipAddress,
          userAgent,
        });
      }
      if (failure.locked) {
        res.setHeader("Retry-After", String(failure.retryAfterSeconds));
        return res.status(429).json({
          error: "Too many failed sign-in attempts. Account temporarily locked. Please try again later.",
          code: "ACCOUNT_LOCKED",
          retryAfterSeconds: failure.retryAfterSeconds,
        });
      }
      return res.status(401).json({ error: "Invalid email/mobile or password." });
    }

    const [platformAdminRow] = await db
      .select({ id: platformAdmins.id, role: platformAdmins.role })
      .from(platformAdmins)
      .where(and(eq(platformAdmins.userId, userRow.id), eq(platformAdmins.isActive, true)))
      .limit(1);
    const isPlatformAdmin = Boolean(platformAdminRow);

    if (!isPlatformAdmin && tenantRow.status !== "active") {
      return res.status(403).json({
        error: "This organization is currently disabled. Please contact Super Admin.",
      });
    }

    if (!userRow.isActive) {
      return res.status(403).json({ error: "Account is deactivated. Contact your organization admin." });
    }

    const passwordValid = await bcrypt.compare(password, userRow.passwordHash);
    if (!passwordValid) {
      const failure = recordLoginFailure(lockKey);
      await db.insert(loginHistory).values({
        userId: userRow.id,
        tenantId: tenantRow.id,
        email: userRow.email,
        method: methodLabel,
        status: "failed",
        ipAddress,
        userAgent,
      });
      if (failure.locked) {
        res.setHeader("Retry-After", String(failure.retryAfterSeconds));
        return res.status(429).json({
          error: "Too many failed sign-in attempts. Account temporarily locked. Please try again later.",
          code: "ACCOUNT_LOCKED",
          retryAfterSeconds: failure.retryAfterSeconds,
        });
      }
      return res.status(401).json({ error: "Invalid email/mobile or password." });
    }

    clearLoginFailures(lockKey);
    clearLoginFailures(`global:${cleanIdentifier}`);

    const tokenId = crypto.randomUUID();
    const accessToken = signAccessToken({
      userId: userRow.id,
      tenantId: tenantRow.id,
      tokenId,
    });
    const refreshToken = signRefreshToken({
      userId: userRow.id,
      tenantId: tenantRow.id,
      tokenId,
    });
    const refreshTokenHash = await bcrypt.hash(refreshToken, 8);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await db.insert(userSessions).values({
      userId: userRow.id,
      tenantId: tenantRow.id,
      tokenId,
      refreshTokenHash,
      deviceInfo: String(userAgent).slice(0, 120),
      ipAddress,
      expiresAt,
    });

    await db
      .update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.id, userRow.id));

    await db.insert(loginHistory).values({
      userId: userRow.id,
      tenantId: tenantRow.id,
      email: userRow.email,
      method: methodLabel,
      status: "success",
      ipAddress,
      userAgent,
    });

    const [roleRow] = await db
      .select()
      .from(roles)
      .where(eq(roles.id, userRow.roleId))
      .limit(1);

    const [empRow] = await db
      .select({ avatarUrl: employees.avatarUrl })
      .from(employees)
      .where(and(eq(employees.tenantId, tenantRow.id), eq(employees.userId, userRow.id)))
      .limit(1);

    res.json({
      accessToken,
      refreshToken,
      user: {
        id: userRow.id,
        email: userRow.email,
        fullName: userRow.fullName,
        avatarUrl: empRow?.avatarUrl || userRow.avatarUrl,
        roleName: roleRow?.name,
        roleSlug: roleRow?.slug,
        isPlatformAdmin,
        tenantId: tenantRow.id,
        tenantName: tenantRow.name,
        workspaceCode: tenantRow.workspaceCode,
        isDemo: tenantRow.isDemo,
        mustChangePassword: Boolean(userRow.mustChangePassword),
      },
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Authentication failed. Please try again." });
  }
});

// Google Sign-In session recording (strictly pre-authorized accounts only)
router.post("/google-session", async (req, res) => {
  try {
    const { idToken } = req.body as { idToken?: string };
    if (!idToken) {
      return res.status(400).json({ error: "Missing Google ID token." });
    }
    const decoded = await adminAuth.verifyIdToken(idToken, true);
    const [existingUser] = await db
      .select()
      .from(users)
      .where(eq(users.uid, decoded.uid))
      .limit(1);

    if (!existingUser || !existingUser.isActive) {
      return res.status(401).json({
        error: "Unauthorized: Google account is not authorized for workspace access.",
      });
    }

    const [tenantRow] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, existingUser.tenantId))
      .limit(1);

    if (!tenantRow || tenantRow.status !== "active") {
      return res.status(403).json({ error: "Workspace tenant is inactive or missing." });
    }

    await db.insert(loginHistory).values({
      userId: existingUser.id,
      tenantId: tenantRow.id,
      email: existingUser.email,
      method: "google_oauth",
      status: "success",
      ipAddress: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "Browser",
    });

    res.json({ ok: true });
  } catch (err) {
    console.error("Google session sync error:", err);
    res.status(401).json({ error: "Invalid Google authentication token." });
  }
});

// Refresh JWT access token
router.post("/refresh", async (req, res) => {
  try {
    const { refreshToken } = req.body as { refreshToken?: string };
    if (!refreshToken) {
      return res.status(400).json({ error: "Refresh token required" });
    }
    const decoded = verifyJwtToken(refreshToken);
    if (decoded.type !== "refresh") {
      return res.status(401).json({ error: "Invalid refresh token type" });
    }
    const [session] = await db
      .select()
      .from(userSessions)
      .where(eq(userSessions.tokenId, decoded.tokenId))
      .limit(1);

    if (!session || session.revokedAt || new Date(session.expiresAt) < new Date()) {
      return res.status(401).json({ error: "Refresh session expired or revoked" });
    }

    const accessToken = signAccessToken({
      userId: decoded.userId,
      tenantId: decoded.tenantId,
      tokenId: decoded.tokenId,
    });
    res.json({ accessToken });
  } catch {
    res.status(401).json({ error: "Invalid refresh token" });
  }
});

// Get current authenticated session context
router.get("/me", requireAuth, async (req: AuthRequest, res) => {
  try {
    const availableTenants = req.auth!.isPlatformAdmin
      ? await db
          .select({
            id: tenants.id,
            name: tenants.name,
            workspaceCode: tenants.workspaceCode,
            subdomain: tenants.subdomain,
            status: tenants.status,
            isDemo: tenants.isDemo,
          })
          .from(tenants)
      : [];

    const tenantBranchRows = await db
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
      .where(eq(branches.tenantId, req.auth!.tenantId));

    const availableBranches = req.auth!.isBranchScoped
      ? tenantBranchRows.filter((b) => req.auth!.managedBranchIds.includes(b.id))
      : tenantBranchRows;

    res.json({
      auth: req.auth,
      availableTenants,
      availableBranches,
    });
  } catch (err) {
    console.error("Failed to load auth profile:", err);
    res.status(500).json({ error: "Failed to load user context" });
  }
});

// Mandatory / voluntary password change (revokes old sessions and issues fresh tokens)
router.post("/change-password", requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      currentPassword: z.string().min(1, "Current password is required"),
      newPassword: z
        .string()
        .min(8, "New password must be at least 8 characters")
        .regex(/[A-Z]/, "New password must include an uppercase letter")
        .regex(/[a-z]/, "New password must include a lowercase letter")
        .regex(/[0-9]/, "New password must include a number")
        .regex(/[^A-Za-z0-9]/, "New password must include a special character"),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid password" });
    }

    const [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.id, req.auth!.userId))
      .limit(1);

    if (!userRow || !userRow.passwordHash) {
      return res.status(400).json({ error: "Password authentication is not configured for this account." });
    }

    const currentMatches = await bcrypt.compare(parsed.data.currentPassword, userRow.passwordHash);
    if (!currentMatches) {
      return res.status(401).json({ error: "Current password is incorrect." });
    }

    const sameAsCurrent = await bcrypt.compare(parsed.data.newPassword, userRow.passwordHash);
    if (sameAsCurrent) {
      return res.status(400).json({
        error: "New password must be different from your current temporary password.",
      });
    }

    const newHash = await bcrypt.hash(parsed.data.newPassword, 10);
    const newTokenId = crypto.randomUUID();
    const accessToken = signAccessToken({
      userId: userRow.id,
      tenantId: userRow.tenantId,
      tokenId: newTokenId,
    });
    const refreshToken = signRefreshToken({
      userId: userRow.id,
      tenantId: userRow.tenantId,
      tokenId: newTokenId,
    });
    const refreshTokenHash = await bcrypt.hash(refreshToken, 8);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          passwordHash: newHash,
          mustChangePassword: false,
        })
        .where(eq(users.id, userRow.id));

      // Revoke all previous sessions for this user
      await tx
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(eq(userSessions.userId, userRow.id));

      // Issue fresh active session
      await tx.insert(userSessions).values({
        userId: userRow.id,
        tenantId: userRow.tenantId,
        tokenId: newTokenId,
        refreshTokenHash,
        deviceInfo: String(req.headers["user-agent"] || "Web Browser").slice(0, 120),
        ipAddress: req.ip || "127.0.0.1",
        expiresAt,
      });

      await tx.insert(auditLogs).values({
        tenantId: userRow.tenantId,
        actorUserId: userRow.id,
        actorName: userRow.fullName,
        action: "user.password_changed",
        resourceType: "user",
        resourceId: String(userRow.id),
        details: { outcome: "success" },
        ipAddress: req.ip || "127.0.0.1",
      });
    });

    res.json({
      ok: true,
      accessToken,
      refreshToken,
      mustChangePassword: false,
    });
  } catch (err) {
    console.error("Password change failed:", err);
    res.status(500).json({ error: "Failed to change password" });
  }
});

// Explicitly authorized one-time Platform Super Admin bootstrap (Orange Virtual operators only)
router.post("/platform-admin/bootstrap", async (req, res) => {
  const ipAddress = req.ip || "127.0.0.1";

  const recordBootstrapDenial = async (reason: string) => {
    try {
      const candidateId = Number((req.body as { userId?: unknown })?.userId);
      if (Number.isInteger(candidateId) && candidateId > 0) {
        const [u] = await db
          .select({ id: users.id, tenantId: users.tenantId, fullName: users.fullName })
          .from(users)
          .where(eq(users.id, candidateId))
          .limit(1);
        if (u) {
          await db.insert(auditLogs).values({
            tenantId: u.tenantId,
            actorUserId: u.id,
            actorName: u.fullName,
            action: "platform_admin.bootstrap_denied",
            resourceType: "platform_admin",
            resourceId: String(u.id),
            details: { targetUserId: u.id, outcome: "denied", reason },
            ipAddress,
          });
          return;
        }
      }
      console.warn(`[Security] Platform admin bootstrap denied: ${reason} (ip=${ipAddress})`);
    } catch (auditErr) {
      console.error("Failed to record bootstrap denial audit:", auditErr);
    }
  };

  try {
    const expectedSecret = process.env.PLATFORM_BOOTSTRAP_SECRET?.trim();
    const providedSecret = String(req.headers["x-platform-bootstrap-secret"] || "").trim();

    if (!expectedSecret || !providedSecret) {
      await recordBootstrapDenial("missing_bootstrap_secret");
      return res.status(403).json({
        error: "Forbidden: Platform admin bootstrap is not authorized.",
      });
    }

    const expectedBuf = Buffer.from(expectedSecret, "utf8");
    const providedBuf = Buffer.from(providedSecret, "utf8");
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      await recordBootstrapDenial("invalid_bootstrap_secret");
      return res.status(403).json({
        error: "Forbidden: Invalid platform bootstrap authorization.",
      });
    }

    const schema = z.object({
      userId: z.number().int().positive().optional(),
      email: z.string().trim().max(254).email().optional(),
      fullName: z.string().trim().min(2).optional(),
      password: z.string().min(8).optional(),
      role: z.enum(["platform_super_admin", "platform_support"]).default("platform_super_admin"),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid payload" });
    }

    if (!parsed.data.userId && (!parsed.data.email || !parsed.data.fullName)) {
      return res.status(400).json({
        error: "Provide either userId or both email and fullName for initial platform admin.",
      });
    }

    const tempPassword = parsed.data.password || process.env.PLATFORM_ADMIN_TEMP_PASSWORD?.trim();
    if (!parsed.data.userId) {
      if (!tempPassword) {
        return res.status(400).json({
          error: "A strong temporary password is required via payload or PLATFORM_ADMIN_TEMP_PASSWORD.",
        });
      }
      const pwCheck = validatePasswordStrength(tempPassword);
      if (!pwCheck.ok) {
        return res.status(400).json({ error: pwCheck.error });
      }
    }

    const result = await db.transaction(async (tx) => {
      // Serialize concurrent bootstrap requests at the database level
      await tx.execute(sql`SELECT pg_advisory_xact_lock(948271)`);

      // Check ALL rows (including deactivated) so revoking all admins never reopens bootstrap
      const [{ value: totalPlatformAdmins }] = await tx
        .select({ value: count() })
        .from(platformAdmins);

      if (Number(totalPlatformAdmins) > 0) {
        return { kind: "already_bootstrapped" as const };
      }

      let targetUser:
        | { id: number; tenantId: number; fullName: string; isActive: boolean }
        | undefined;

      if (parsed.data.userId) {
        const [found] = await tx
          .select({
            id: users.id,
            tenantId: users.tenantId,
            fullName: users.fullName,
            isActive: users.isActive,
          })
          .from(users)
          .where(eq(users.id, parsed.data.userId))
          .limit(1);
        targetUser = found;
      } else {
        const cleanEmail = parsed.data.email!.toLowerCase();
        const [existingByEmail] = await tx
          .select({
            id: users.id,
            tenantId: users.tenantId,
            fullName: users.fullName,
            isActive: users.isActive,
          })
          .from(users)
          .where(eq(users.email, cleanEmail))
          .limit(1);

        if (existingByEmail) {
          targetUser = existingByEmail;
        } else {
          // Ensure dedicated Orange Virtual platform tenant exists
          let [platformTenant] = await tx
            .select()
            .from(tenants)
            .where(eq(tenants.workspaceCode, "ORANGE_VIRTUAL"))
            .limit(1);

          if (!platformTenant) {
            [platformTenant] = await tx
              .insert(tenants)
              .values({
                name: "Orange Virtual Global Solutions",
                workspaceCode: "ORANGE_VIRTUAL",
                subdomain: "orange-virtual",
                industry: "SaaS Platform Operations",
                status: "active",
                isDemo: false,
              })
              .returning();

            for (const def of DEFAULT_ROLE_DEFINITIONS) {
              await tx.insert(roles).values({
                tenantId: platformTenant.id,
                name: def.name,
                slug: def.slug,
                description: def.description,
                isSystem: true,
                permissions: def.permissions,
              });
            }
          }

          const [ownerRole] = await tx
            .select()
            .from(roles)
            .where(
              and(
                eq(roles.tenantId, platformTenant.id),
                eq(roles.slug, "org_owner")
              )
            )
            .limit(1);

          const passwordHash = await bcrypt.hash(tempPassword!, 10);
          const [createdUser] = await tx
            .insert(users)
            .values({
              uid: `platform-${crypto.randomUUID()}`,
              tenantId: platformTenant.id,
              roleId: ownerRole.id,
              email: cleanEmail,
              passwordHash,
              fullName: parsed.data.fullName!,
              isActive: true,
              isDemo: false,
            })
            .returning({
              id: users.id,
              tenantId: users.tenantId,
              fullName: users.fullName,
              isActive: users.isActive,
            });
          targetUser = createdUser;
        }
      }

      if (!targetUser || !targetUser.isActive) {
        return { kind: "user_not_found" as const };
      }

      const [granted] = await tx
        .insert(platformAdmins)
        .values({
          userId: targetUser.id,
          role: parsed.data.role,
          isActive: true,
        })
        .returning();

      // Audit inside the same transaction so audit failure rolls back bootstrap
      await tx.insert(auditLogs).values({
        tenantId: targetUser.tenantId,
        actorUserId: targetUser.id,
        actorName: targetUser.fullName,
        action: "platform_admin.bootstrap",
        resourceType: "platform_admin",
        resourceId: String(granted.id),
        details: {
          targetUserId: targetUser.id,
          role: granted.role,
          outcome: "success",
        },
        ipAddress,
      });

      return { kind: "ok" as const, granted, tenantId: targetUser.tenantId };
    });

    if (result.kind === "already_bootstrapped") {
      await recordBootstrapDenial("already_bootstrapped");
      return res.status(403).json({
        error: "Forbidden: Initial platform admin bootstrap has already been completed.",
      });
    }

    if (result.kind === "user_not_found") {
      return res.status(404).json({ error: "Active user not found" });
    }

    res.status(201).json({
      id: result.granted.id,
      userId: result.granted.userId,
      role: result.granted.role,
      isActive: result.granted.isActive,
    });
  } catch (err) {
    console.error("Platform admin bootstrap failed:", err);
    res.status(500).json({ error: "Failed to bootstrap platform admin" });
  }
});

// Logout / revoke current session
router.post("/logout", requireAuth, async (req: AuthRequest, res) => {
  try {
    if (req.auth?.tokenId) {
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(userSessions.tokenId, req.auth.tokenId),
            eq(userSessions.userId, req.auth.userId)
          )
        );
    }
    res.json({ ok: true });
  } catch (err) {
    console.error("Logout failed:", err);
    res.status(500).json({ error: "Failed to revoke session" });
  }
});

// Logout / revoke all active sessions for current user
router.post("/logout-all", requireAuth, async (req: AuthRequest, res) => {
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(eq(userSessions.userId, req.auth!.userId));

      await tx.insert(auditLogs).values({
        tenantId: req.auth!.tenantId,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: "user.sessions_revoked_all",
        resourceType: "user_session",
        resourceId: String(req.auth!.userId),
        details: { outcome: "success" },
        ipAddress: req.ip || "127.0.0.1",
      });
    });
    res.json({ ok: true });
  } catch (err) {
    console.error("Logout all failed:", err);
    res.status(500).json({ error: "Failed to revoke all sessions" });
  }
});

// My active sessions
router.get("/sessions", requireAuth, async (req: AuthRequest, res) => {
  try {
    const list = await db
      .select({
        id: userSessions.id,
        tokenId: userSessions.tokenId,
        deviceInfo: userSessions.deviceInfo,
        ipAddress: userSessions.ipAddress,
        expiresAt: userSessions.expiresAt,
        revokedAt: userSessions.revokedAt,
        createdAt: userSessions.createdAt,
      })
      .from(userSessions)
      .where(
        and(
          eq(userSessions.tenantId, req.auth!.tenantId),
          eq(userSessions.userId, req.auth!.userId)
        )
      )
      .orderBy(desc(userSessions.createdAt))
      .limit(20);
    res.json({ sessions: list });
  } catch (err) {
    console.error("Sessions fetch failed:", err);
    res.status(500).json({ error: "Failed to load sessions" });
  }
});

export default router;
