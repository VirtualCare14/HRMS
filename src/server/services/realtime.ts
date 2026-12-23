import type { Server as SocketIOServer } from "socket.io";
import { db } from "../../db/index.ts";
import { auditLogs, notifications } from "../../db/schema.ts";

let ioInstance: SocketIOServer | null = null;

export function setSocketServer(io: SocketIOServer) {
  ioInstance = io;
}

export function getSocketServer(): SocketIOServer | null {
  return ioInstance;
}

export async function recordAuditLog(params: {
  tenantId: number;
  actorUserId?: number | null;
  actorName: string;
  action: string;
  resourceType: string;
  resourceId?: string | number | null;
  details?: Record<string, unknown>;
  ipAddress?: string;
}) {
  try {
    await db.insert(auditLogs).values({
      tenantId: params.tenantId,
      actorUserId: params.actorUserId ?? null,
      actorName: params.actorName,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId != null ? String(params.resourceId) : null,
      details: params.details ?? {},
      ipAddress: params.ipAddress ?? "127.0.0.1",
    });
  } catch (err) {
    console.error("Failed to record audit log:", err);
  }
}

export async function createAndEmitNotification(params: {
  tenantId: number;
  userId: number;
  title: string;
  message: string;
  category:
    | "leave"
    | "attendance"
    | "shift"
    | "approval"
    | "announcement"
    | "project"
    | "ess"
    | "helpdesk"
    | "exit"
    | "system";
  linkPath?: string;
}) {
  try {
    const [inserted] = await db
      .insert(notifications)
      .values({
        tenantId: params.tenantId,
        userId: params.userId,
        title: params.title,
        message: params.message,
        category: params.category,
        linkPath: params.linkPath ?? null,
      })
      .returning();

    if (ioInstance && inserted) {
      ioInstance.to(`user:${params.userId}`).emit("notification:new", inserted);
    }
    return inserted;
  } catch (err) {
    console.error("Failed to create notification:", err);
    return null;
  }
}

export function emitTenantEvent(tenantId: number, event: string, payload: unknown) {
  if (ioInstance) {
    ioInstance.to(`tenant:${tenantId}`).emit(event, payload);
  }
}
