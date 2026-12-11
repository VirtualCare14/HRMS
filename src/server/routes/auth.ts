import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { and, desc, eq, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  employees,
  loginHistory,
  roles,
  tenants,
  users,
  userSessions,
} from "../../db/schema.ts";
import { adminAuth } from "../../lib/firebase-admin.ts";
import {
  type AuthRequest,
  requireAuth,
  signAccessToken,
  signRefreshToken,
  verifyJwtToken,
} from "../middleware/auth.ts";
import { ensureSeeded } from "../seed.ts";

const router = Router();

const loginSchema = z.object({
  loginMethod: z.enum(["workspace_code", "subdomain"]).default("workspace_code"),
  workspaceCode: z.string().optional(),
  subdomain: z.string().optional(),
  identifier: z.string().min(2, "Email or mobile is required"),
  password: z.string().min(4, "Password is required"),
});

// Public endpoint to list demo workspaces (distinctly flagged isDemo)
router.get("/workspaces", async (_req, res) => {
  try {
    await ensureSeeded();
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

// Credential login (Workspace Code OR Subdomain + Email/Mobile + Password)
router.post("/login", async (req, res) => {
  try {
    await ensureSeeded();
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid login input" });
    }

    const { loginMethod, workspaceCode, subdomain, identifier, password } = parsed.data;
    const cleanIdentifier = identifier.trim().toLowerCase();

    let tenantRow;
    if (loginMethod === "subdomain" && subdomain) {
      const cleanSub = subdomain.trim().toLowerCase().replace(/\.hrms\.com$/i, "");
      const [t] = await db
        .select()
        .from(tenants)
        .where(eq(tenants.subdomain, cleanSub))
        .limit(1);
      tenantRow = t;
    } else if (workspaceCode) {
      const cleanCode = workspaceCode.trim().toUpperCase();
      const [t] = await db
        .select()
        .from(tenants)
        .where(eq(tenants.workspaceCode, cleanCode))
        .limit(1);
      tenantRow = t;
    }

    if (!tenantRow) {
      return res.status(404).json({ error: "Workspace or organization subdomain not found." });
    }

    if (tenantRow.status !== "active") {
      return res.status(403).json({ error: "This organization workspace is currently suspended." });
    }

    const [userRow] = await db
      .select()
      .from(users)
      .where(
        and(
          eq(users.tenantId, tenantRow.id),
          or(eq(users.email, cleanIdentifier), eq(users.mobile, identifier.trim()))
        )
      )
      .limit(1);

    const ipAddress = req.ip || "127.0.0.1";
    const userAgent = req.headers["user-agent"] || "Browser";

    if (!userRow || !userRow.passwordHash) {
      await db.insert(loginHistory).values({
        tenantId: tenantRow.id,
        email: cleanIdentifier,
        method: loginMethod === "subdomain" ? "subdomain_credentials" : "workspace_credentials",
        status: "failed",
        ipAddress,
        userAgent,
      });
      return res.status(401).json({ error: "Invalid email/mobile or password." });
    }

    if (!userRow.isActive) {
      return res.status(403).json({ error: "Account is deactivated. Contact your organization admin." });
    }

    const passwordValid = await bcrypt.compare(password, userRow.passwordHash);
    if (!passwordValid) {
      await db.insert(loginHistory).values({
        userId: userRow.id,
        tenantId: tenantRow.id,
        email: userRow.email,
        method: loginMethod === "subdomain" ? "subdomain_credentials" : "workspace_credentials",
        status: "failed",
        ipAddress,
        userAgent,
      });
      return res.status(401).json({ error: "Invalid email/mobile or password." });
    }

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
      method: loginMethod === "subdomain" ? "subdomain_credentials" : "workspace_credentials",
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
        tenantId: tenantRow.id,
        tenantName: tenantRow.name,
        workspaceCode: tenantRow.workspaceCode,
        isDemo: tenantRow.isDemo,
      },
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Authentication failed. Please try again." });
  }
});

// Google Sign-In session recording + profile sync
router.post("/google-session", async (req, res) => {
  try {
    await ensureSeeded();
    const { idToken } = req.body as { idToken?: string };
    if (!idToken) {
      return res.status(400).json({ error: "Missing Google ID token." });
    }
    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = decoded.email || `${decoded.uid}@google-user.local`;
    const [defaultTenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.workspaceCode, "STRATA"))
      .limit(1);

    if (defaultTenant) {
      await db.insert(loginHistory).values({
        tenantId: defaultTenant.id,
        email,
        method: "google_oauth",
        status: "success",
        ipAddress: req.ip || "127.0.0.1",
        userAgent: req.headers["user-agent"] || "Browser",
      });
    }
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
    const availableTenants =
      req.auth!.roleSlug === "super_admin"
        ? await db
            .select({
              id: tenants.id,
              name: tenants.name,
              workspaceCode: tenants.workspaceCode,
              subdomain: tenants.subdomain,
              isDemo: tenants.isDemo,
            })
            .from(tenants)
        : [];

    res.json({
      auth: req.auth,
      availableTenants,
    });
  } catch (err) {
    console.error("Failed to load auth profile:", err);
    res.status(500).json({ error: "Failed to load user context" });
  }
});

// Logout / revoke current session
router.post("/logout", requireAuth, async (req: AuthRequest, res) => {
  try {
    if (req.auth?.tokenId) {
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(eq(userSessions.tokenId, req.auth.tokenId));
    }
    res.json({ ok: true });
  } catch (err) {
    console.error("Logout failed:", err);
    res.status(500).json({ error: "Failed to revoke session" });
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
