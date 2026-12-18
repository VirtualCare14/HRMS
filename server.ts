import "dotenv/config";
import express from "express";
import http from "http";
import path from "path";
import { Server as SocketIOServer } from "socket.io";
import { createServer as createViteServer } from "vite";
import { apiRateLimit, authenticateBearerToken, type AuthContext } from "./src/server/middleware/auth.ts";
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

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const PORT = Number(process.env.PORT || 3000);

  // Socket.IO for real-time tenant & user notifications
  const io = new SocketIOServer(server, {
    path: "/socket.io",
    cors: { origin: "*" },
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

  app.use(express.json({ limit: "2mb" }));
  app.use("/api", apiRateLimit(240, 60_000));

  // Modular Monolith API Routes
  app.use("/api/auth", authRoutes);
  app.use("/api/access", rolesRoutes);
  app.use("/api/organization", organizationRoutes);
  app.use("/api/employees", employeesRoutes);
  app.use("/api/attendance/face", faceAttendanceRoutes);
  app.use("/api/attendance", attendanceRoutes);
  app.use("/api/shifts", shiftsRoutes);
  app.use("/api/leave", leaveRoutes);
  app.use("/api/communication", communicationRoutes);
  app.use("/api/dashboard", dashboardRoutes);
  app.use("/api/platform", platformRoutes);
  app.use("/api", docsRoutes);

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "StrataHR Modular Monolith" });
  });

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

startServer().catch((err) => {
  console.error("Failed to start StrataHR server:", err);
  process.exit(1);
});
