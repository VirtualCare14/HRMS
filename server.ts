import "dotenv/config";
import express from "express";
import http from "http";
import path from "path";
import { pathToFileURL } from "node:url";
import { Server as SocketIOServer } from "socket.io";
import { createServer as createViteServer } from "vite";
import { checkDatabaseHealth, ensureDatabaseInitialized } from "./src/db/index.ts";
import {
  apiRateLimit,
  authenticateBearerToken,
  requireAuth,
  requirePlatformAdmin,
  type AuthContext,
} from "./src/server/middleware/auth.ts";
import {
  centralizedErrorHandler,
  getMetricsSnapshot,
  requestObservability,
  safeCors,
  securityHeaders,
} from "./src/server/middleware/observability.ts";
import { setSocketServer } from "./src/server/services/realtime.ts";
import authRoutes from "./src/server/routes/auth.ts";
import rolesRoutes from "./src/server/routes/roles.ts";
import organizationRoutes from "./src/server/routes/organization.ts";
import employeesRoutes from "./src/server/routes/employees.ts";
import attendanceRoutes from "./src/server/routes/attendance.ts";
import faceAttendanceRoutes from "./src/server/routes/faceAttendance.ts";
import shiftsRoutes from "./src/server/routes/shifts.ts";
import leaveRoutes from "./src/server/routes/leave.ts";
import communicationRoutes from "./src/server/routes/communication.ts";
import dashboardRoutes from "./src/server/routes/dashboard.ts";
import docsRoutes from "./src/server/routes/docs.ts";
import platformRoutes from "./src/server/routes/platform.ts";
import projectsRoutes from "./src/server/routes/projects.ts";
import essRoutes from "./src/server/routes/ess.ts";
import mssRoutes from "./src/server/routes/mss.ts";
import orgHierarchyRoutes from "./src/server/routes/orgHierarchy.ts";

function resolveAllowedOrigins(): string[] {
  return (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function createApp() {
  const app = express();
  app.disable("x-powered-by");

  // Core security & observability middleware
  app.use(securityHeaders);
  app.use(requestObservability);
  app.use("/api", safeCors);
  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ extended: false, limit: "256kb" }));

  // Rate limiting (stricter bucket on login/bootstrap endpoints)
  app.use("/api/auth/login", apiRateLimit(30, 60_000, "auth-login"));
  app.use("/api/auth/platform-admin/bootstrap", apiRateLimit(10, 60_000, "auth-bootstrap"));
  app.use("/api", apiRateLimit(240, 60_000, "api"));

  // Modular Monolith API Routes
  app.use("/api/auth", authRoutes);
  app.use("/api/access", rolesRoutes);
  app.use("/api/organization", organizationRoutes);
  app.use("/api/org-hierarchy", orgHierarchyRoutes);
  app.use("/api/employees", employeesRoutes);
  app.use("/api/attendance/face", faceAttendanceRoutes);
  app.use("/api/attendance", attendanceRoutes);
  app.use("/api/shifts", shiftsRoutes);
  app.use("/api/leave", leaveRoutes);
  app.use("/api/projects", projectsRoutes);
  app.use("/api/ess", essRoutes);
  app.use("/api/mss", mssRoutes);
  app.use("/api/communication", communicationRoutes);
  app.use("/api/dashboard", dashboardRoutes);
  app.use("/api/platform", platformRoutes);
  app.use("/api", docsRoutes);

  // Health / readiness probe
  app.get("/api/health", async (_req, res) => {
    const dbStatus = await checkDatabaseHealth();
    const statusCode = dbStatus.ok ? 200 : 503;
    res.status(statusCode).json({
      status: dbStatus.ok ? "ok" : "degraded",
      service: "StrataHR Modular Monolith",
      uptimeSeconds: Math.floor(process.uptime()),
      database: dbStatus,
      timestamp: new Date().toISOString(),
    });
  });

  // Operational metrics (restricted to Platform Super Admin)
  app.get("/api/metrics", requireAuth, requirePlatformAdmin, (_req, res) => {
    res.json(getMetricsSnapshot());
  });

  // Centralized error handler for API routes
  app.use("/api", centralizedErrorHandler);

  return app;
}

export function attachSocketServer(server: http.Server): SocketIOServer {
  const allowedOrigins = resolveAllowedOrigins();
  const io = new SocketIOServer(server, {
    path: "/socket.io",
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        if (process.env.NODE_ENV !== "production") return callback(null, true);
        return callback(new Error("Origin not allowed by CORS policy"));
      },
      credentials: true,
    },
  });
  setSocketServer(io);

  io.use(async (socket, next) => {
    const authToken =
      typeof socket.handshake.auth?.token === "string"
        ? socket.handshake.auth.token.trim()
        : typeof socket.handshake.headers?.authorization === "string" &&
          socket.handshake.headers.authorization.startsWith("Bearer ")
        ? socket.handshake.headers.authorization.slice(7).trim()
        : "";

    if (!authToken) {
      return next(new Error("Unauthorized: Missing authentication token"));
    }

    const requestedTenant =
      socket.handshake.auth?.tenantId !== undefined
        ? String(socket.handshake.auth.tenantId)
        : undefined;

    const verified = await authenticateBearerToken(authToken, requestedTenant);
    if (!verified.ok) {
      return next(new Error(verified.error));
    }
    if (verified.auth.mustChangePassword && !verified.auth.isPlatformAdmin) {
      return next(new Error("Password change required before accessing real-time workspace."));
    }

    socket.data.auth = verified.auth;
    next();
  });

  io.on("connection", (socket) => {
    const auth = socket.data.auth as AuthContext | undefined;
    if (!auth) {
      socket.disconnect(true);
      return;
    }

    // Automatically join only server-verified tenant & user rooms
    socket.join(`tenant:${auth.tenantId}`);
    socket.join(`user:${auth.userId}`);

    socket.on(
      "join",
      (
        payload: { tenantId?: number; userId?: number } | undefined,
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        if (payload?.userId !== undefined && payload.userId !== auth.userId) {
          ack?.({ ok: false, error: "Forbidden: Cannot join another user's room." });
          return;
        }
        if (
          payload?.tenantId !== undefined &&
          payload.tenantId !== auth.tenantId &&
          !auth.isPlatformAdmin
        ) {
          ack?.({ ok: false, error: "Forbidden: Cross-tenant room access denied." });
          return;
        }
        if (payload?.tenantId && auth.isPlatformAdmin) {
          socket.join(`tenant:${payload.tenantId}`);
        } else {
          socket.join(`tenant:${auth.tenantId}`);
        }
        socket.join(`user:${auth.userId}`);
        ack?.({ ok: true });
      }
    );
  });

  return io;
}

async function startServer() {
  await ensureDatabaseInitialized();

  const app = createApp();
  const server = http.createServer(app);
  const PORT = Number(process.env.PORT || 3000);

  attachSocketServer(server);

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`StrataHR server listening on http://localhost:${PORT}`);
  });
}

const isMainEntry =
  process.env.SKIP_SERVER_START !== "true" &&
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMainEntry) {
  startServer().catch((err) => {
    console.error("Failed to start StrataHR server:", err);
    process.exit(1);
  });
}
