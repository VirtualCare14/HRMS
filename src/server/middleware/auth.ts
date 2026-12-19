import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { and, eq, isNull } from "drizzle-orm";
import { adminAuth } from "../../lib/firebase-admin.ts";
import { db } from "../../db/index.ts";
import {
  employees,
  platformAdmins,
  roles,
  tenants,
  users,
  userSessions,
  type ModulePermission,
  type PermissionsMap,
} from "../../db/schema.ts";
import { hasModulePermission } from "../permissions.ts";

function resolveJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured) {
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("FATAL: JWT_SECRET environment variable must be set in production.");
  }
  return "stratahr-enterprise-jwt-secret-key-2026";
}

const JWT_SECRET = resolveJwtSecret();

export interface AuthContext {
  userId: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  tenantId: number;
  tenantName: string;
  workspaceCode: string;
  subdomain: string;
  roleId: number;
  roleName: string;
  roleSlug: string;
  isPlatformAdmin: boolean;
  platformRole: string | null;
  mustChangePassword: boolean;
  permissions: PermissionsMap;
  employeeId: number | null;
  tokenId?: string;
}

export interface AuthRequest extends Request {
  auth?: AuthContext;
}

export type AccessScope =
  | "platform"
  | "tenant_admin"
  | "tenant_hr"
  | "manager_mss"
  | "employee_ess";

const TRUSTED_TENANT_ADMIN_SLUGS = new Set(["org_owner", "super_admin", "org_admin"]);
const TRUSTED_TENANT_HR_SLUGS = new Set(["hr_admin", "hr_executive"]);

/**
 * Resolves the authoritative data-visibility scope for an authenticated user.
 * Fails closed: custom or unknown roles never receive tenant-wide access.
 */
export function resolveAccessScope(auth: AuthContext): AccessScope {
  if (auth.isPlatformAdmin === true) {
    return "platform";
  }
  if (TRUSTED_TENANT_ADMIN_SLUGS.has(auth.roleSlug)) {
    return "tenant_admin";
  }
  if (TRUSTED_TENANT_HR_SLUGS.has(auth.roleSlug)) {
    return "tenant_hr";
  }

  const p = auth.permissions;
  const hasTeamOrMssPermission = Boolean(
    p?.employees?.read ||
      p?.employees?.export ||
      p?.attendance?.read ||
      p?.attendance?.approve ||
      p?.attendance?.reject ||
      p?.leave?.read ||
      p?.leave?.approve ||
      p?.leave?.reject ||
      p?.mss?.read ||
      p?.mss?.approve ||
      p?.mss?.reject,
  );

  if (hasTeamOrMssPermission) {
    return "manager_mss";
  }

  return "employee_ess";
}

export function isTenantWideScope(auth: AuthContext): boolean {
  const scope = resolveAccessScope(auth);
  return scope === "platform" || scope === "tenant_admin" || scope === "tenant_hr";
}

export const PRIVILEGED_ASSIGNMENT_SLUGS = new Set([
  "org_owner",
  "super_admin",
  "org_admin",
  "hr_admin",
  "hr_executive",
]);

export function canAssignRoleSlug(
  auth: AuthContext,
  targetRoleSlug: string,
): { ok: true } | { ok: false; error: string } {
  if (targetRoleSlug === "platform_super_admin") {
    return { ok: false, error: "Forbidden: Platform Super Admin role cannot be assigned here." };
  }
  if (
    PRIVILEGED_ASSIGNMENT_SLUGS.has(targetRoleSlug) &&
    !auth.isPlatformAdmin &&
    auth.roleSlug !== "org_owner"
  ) {
    return {
      ok: false,
      error: "Forbidden: Only an Organisation Owner or Platform Super Admin can assign this privileged role.",
    };
  }
  return { ok: true };
}

export function signAccessToken(payload: {
  userId: number;
  tenantId: number;
  tokenId: string;
}) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "8h" });
}

export function signRefreshToken(payload: {
  userId: number;
  tenantId: number;
  tokenId: string;
}) {
  return jwt.sign({ ...payload, type: "refresh" }, JWT_SECRET, { expiresIn: "7d" });
}

export function verifyJwtToken(token: string): {
  userId: number;
  tenantId: number;
  tokenId: string;
  type?: string;
} {
  return jwt.verify(token, JWT_SECRET) as {
    userId: number;
    tenantId: number;
    tokenId: string;
    type?: string;
  };
}

// Simple in-memory sliding window rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function apiRateLimit(maxRequests = 120, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || "unknown"}:${req.path.startsWith("/api/auth") ? "auth" : "api"}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      return res.status(429).json({
        error: "Rate limit exceeded. Please wait a moment before trying again.",
      });
    }
    next();
  };
}

/**
 * Verifies an internal JWT (including active non-revoked session) or Firebase ID token
 * and resolves the authoritative AuthContext from the database.
 */
export async function authenticateBearerToken(
  token: string,
  requestedTenantHeader?: string | string[]
): Promise<{ ok: true; auth: AuthContext } | { ok: false; status: number; error: string }> {
  try {
    let resolvedUser: typeof users.$inferSelect | undefined;
    let tokenId: string | undefined;

    // Decode header strictly for token-type routing (never trust unverified claims)
    const unverified = jwt.decode(token, { complete: true }) as {
      header?: { alg?: unknown; kid?: unknown };
    } | null;
    const headerAlg = typeof unverified?.header?.alg === "string" ? unverified.header.alg : null;
    const headerKid = typeof unverified?.header?.kid === "string" ? unverified.header.kid : null;
    const isFirebaseTokenCandidate = Boolean(headerKid && headerAlg && headerAlg !== "HS256");

    if (!isFirebaseTokenCandidate) {
      // 1. Verify internal HS256 JWT; never fall through to Firebase Admin for non-Firebase tokens
      let decoded: ReturnType<typeof verifyJwtToken>;
      try {
        decoded = verifyJwtToken(token);
      } catch {
        return { ok: false, status: 401, error: "Unauthorized: Invalid or expired token" };
      }

      if (decoded?.type === "refresh" || !decoded?.userId || !decoded?.tokenId) {
        return { ok: false, status: 401, error: "Unauthorized: Invalid or expired token" };
      }

      const [session] = await db
        .select()
        .from(userSessions)
        .where(
          and(
            eq(userSessions.tokenId, decoded.tokenId),
            isNull(userSessions.revokedAt)
          )
        )
        .limit(1);

      if (!session || new Date(session.expiresAt) < new Date()) {
        return { ok: false, status: 401, error: "Session expired or revoked. Please sign in again." };
      }

      const [u] = await db
        .select()
        .from(users)
        .where(eq(users.id, decoded.userId))
        .limit(1);
      resolvedUser = u;
      tokenId = decoded.tokenId;
    } else {
      // 2. Verify Firebase ID Token (RS256 with kid; strictly existing, pre-authorized UIDs only)
      const decodedFirebase = await adminAuth.verifyIdToken(token, true);
      const [existingByUid] = await db
        .select()
        .from(users)
        .where(eq(users.uid, decodedFirebase.uid))
        .limit(1);

      if (!existingByUid) {
        return {
          ok: false,
          status: 401,
          error: "Unauthorized: Google account is not authorized for this workspace.",
        };
      }
      resolvedUser = existingByUid;
    }

    if (!resolvedUser || !resolvedUser.isActive) {
      return { ok: false, status: 403, error: "User account is deactivated or unavailable." };
    }

    const [role] = await db
      .select()
      .from(roles)
      .where(eq(roles.id, resolvedUser.roleId))
      .limit(1);

    if (!role || role.tenantId !== resolvedUser.tenantId) {
      return { ok: false, status: 403, error: "Assigned role could not be resolved for this tenant." };
    }

    const [platformAdminRow] = await db
      .select({
        id: platformAdmins.id,
        role: platformAdmins.role,
      })
      .from(platformAdmins)
      .where(
        and(
          eq(platformAdmins.userId, resolvedUser.id),
          eq(platformAdmins.isActive, true)
        )
      )
      .limit(1);

    const isPlatformAdmin = Boolean(platformAdminRow);
    const platformRole = platformAdminRow?.role ?? null;

    let effectiveTenantId = resolvedUser.tenantId;
    if (requestedTenantHeader !== undefined && String(requestedTenantHeader).trim() !== "") {
      if (!isPlatformAdmin) {
        return {
          ok: false,
          status: 403,
          error: "Forbidden: Cross-tenant switching requires Platform Super Admin privileges.",
        };
      }
      const parsedTenantId = Number(requestedTenantHeader);
      if (!Number.isInteger(parsedTenantId) || parsedTenantId <= 0) {
        return { ok: false, status: 400, error: "Invalid x-tenant-id header." };
      }
      effectiveTenantId = parsedTenantId;
    }

    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, effectiveTenantId))
      .limit(1);

    if (!tenant || tenant.status !== "active") {
      return { ok: false, status: 403, error: "Workspace tenant is inactive or missing." };
    }

    const [emp] = await db
      .select({ id: employees.id, avatarUrl: employees.avatarUrl })
      .from(employees)
      .where(
        and(
          eq(employees.tenantId, effectiveTenantId),
          eq(employees.userId, resolvedUser.id)
        )
      )
      .limit(1);

    return {
      ok: true,
      auth: {
        userId: resolvedUser.id,
        uid: resolvedUser.uid,
        email: resolvedUser.email,
        fullName: resolvedUser.fullName,
        avatarUrl: emp?.avatarUrl || resolvedUser.avatarUrl,
        tenantId: tenant.id,
        tenantName: tenant.name,
        workspaceCode: tenant.workspaceCode,
        subdomain: tenant.subdomain,
        roleId: role.id,
        roleName: role.name,
        roleSlug: role.slug,
        isPlatformAdmin,
        platformRole,
        mustChangePassword: Boolean(resolvedUser.mustChangePassword),
        permissions: role.permissions,
        employeeId: emp?.id ?? null,
        tokenId,
      },
    };
  } catch (err) {
    console.error("Authentication verification failed:", err);
    return { ok: false, status: 401, error: "Unauthorized: Invalid or expired token" };
  }
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized: Missing bearer token" });
  }

  const token = authHeader.split("Bearer ")[1]?.trim();
  if (!token) {
    return res.status(401).json({ error: "Unauthorized: Empty token" });
  }

  const verified = await authenticateBearerToken(token, req.headers["x-tenant-id"]);
  if (!verified.ok) {
    return res.status(verified.status).json({ error: verified.error });
  }

  // Enforce mandatory password change across all non-auth HRMS API endpoints
  if (
    verified.auth.mustChangePassword &&
    !verified.auth.isPlatformAdmin &&
    req.baseUrl !== "/api/auth"
  ) {
    return res.status(403).json({
      error: "Password change required before accessing workspace resources.",
      code: "PASSWORD_CHANGE_REQUIRED",
    });
  }

  req.auth = verified.auth;
  next();
}

export function requirePlatformAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.auth) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  if (!req.auth.isPlatformAdmin) {
    return res.status(403).json({
      error: "Forbidden: Platform Super Admin privileges required.",
    });
  }
  next();
}

export function requirePermission(
  module: string,
  action: keyof ModulePermission
) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    if (req.auth.isPlatformAdmin || req.auth.roleSlug === "org_owner") {
      return next();
    }
    if (!hasModulePermission(req.auth.permissions, module, action)) {
      return res.status(403).json({
        error: `Forbidden: Missing '${action}' permission for '${module}' module.`,
      });
    }
    next();
  };
}
