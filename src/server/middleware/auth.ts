import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { and, eq, isNull } from "../../db/query.ts";
import { adminAuth } from "../../lib/firebase-admin.ts";
import { db } from "../../db/index.ts";
import {
  employees,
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
  permissions: PermissionsMap;
  employeeId: number | null;
  tokenId?: string;
}

export interface AuthRequest extends Request {
  auth?: AuthContext;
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

  try {
    let resolvedUser: typeof users.$inferSelect | undefined;
    let tokenId: string | undefined;

    // 1. Try internal JWT first
    try {
      const decoded = verifyJwtToken(token);
      if (decoded?.userId && decoded?.tokenId) {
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
          return res.status(401).json({ error: "Session expired or revoked. Please sign in again." });
        }

        const [u] = await db
          .select()
          .from(users)
          .where(eq(users.id, decoded.userId))
          .limit(1);
        resolvedUser = u;
        tokenId = decoded.tokenId;
      }
    } catch {
      // Not an internal JWT; fall through to Firebase ID Token verification
    }

    // 2. Try Firebase ID Token
    if (!resolvedUser) {
      const decodedFirebase = await adminAuth.verifyIdToken(token);
      const email = decodedFirebase.email || `${decodedFirebase.uid}@google-user.local`;
      const [existingByUid] = await db
        .select()
        .from(users)
        .where(eq(users.uid, decodedFirebase.uid))
        .limit(1);

      if (existingByUid) {
        resolvedUser = existingByUid;
      } else {
        // Auto-provision Google user into default Strata Labs workspace as Org Admin or matching email
        const [existingByEmail] = await db
          .select()
          .from(users)
          .where(eq(users.email, email))
          .limit(1);

        if (existingByEmail) {
          const [updated] = await db
            .update(users)
            .set({
              uid: decodedFirebase.uid,
              avatarUrl: existingByEmail.avatarUrl || decodedFirebase.picture || null,
              lastLoginAt: new Date(),
            })
            .where(eq(users.id, existingByEmail.id))
            .returning();
          resolvedUser = updated;
        } else {
          const [defaultTenant] = await db
            .select()
            .from(tenants)
            .where(eq(tenants.workspaceCode, "STRATA"))
            .limit(1);

          if (!defaultTenant) {
            return res.status(401).json({ error: "No active workspace provisioned." });
          }

          const [defaultRole] = await db
            .select()
            .from(roles)
            .where(
              and(
                eq(roles.tenantId, defaultTenant.id),
                eq(roles.slug, "org_admin")
              )
            )
            .limit(1);

          if (!defaultRole) {
            return res.status(401).json({ error: "Default role not initialized." });
          }

          const [inserted] = await db
            .insert(users)
            .values({
              uid: decodedFirebase.uid,
              tenantId: defaultTenant.id,
              roleId: defaultRole.id,
              email,
              fullName: decodedFirebase.name || email.split("@")[0],
              avatarUrl: decodedFirebase.picture || null,
              isActive: true,
              lastLoginAt: new Date(),
            })
            .onConflictDoUpdate({
              target: users.uid,
              set: { email, lastLoginAt: new Date() },
            })
            .returning();

          resolvedUser = inserted;
        }
      }
    }

    if (!resolvedUser || !resolvedUser.isActive) {
      return res.status(403).json({ error: "User account is deactivated or unavailable." });
    }

    const [role] = await db
      .select()
      .from(roles)
      .where(eq(roles.id, resolvedUser.roleId))
      .limit(1);

    if (!role) {
      return res.status(403).json({ error: "Assigned role could not be resolved." });
    }

    // Tenant resolution + Super Admin optional workspace switch header
    let effectiveTenantId = resolvedUser.tenantId;
    const requestedTenantHeader = req.headers["x-tenant-id"];
    if (role.slug === "super_admin" && requestedTenantHeader) {
      const parsedTenantId = Number(requestedTenantHeader);
      if (Number.isInteger(parsedTenantId) && parsedTenantId > 0) {
        effectiveTenantId = parsedTenantId;
      }
    }

    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, effectiveTenantId))
      .limit(1);

    if (!tenant || tenant.status !== "active") {
      return res.status(403).json({ error: "Workspace tenant is inactive or missing." });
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

    req.auth = {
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
      permissions: role.permissions,
      employeeId: emp?.id ?? null,
      tokenId,
    };

    next();
  } catch (err) {
    console.error("Authentication verification failed:", err);
    return res.status(401).json({ error: "Unauthorized: Invalid or expired token" });
  }
}

export function requirePermission(
  module: string,
  action: keyof ModulePermission
) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    if (req.auth.roleSlug === "super_admin") {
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
