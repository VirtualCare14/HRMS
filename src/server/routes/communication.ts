import { Router } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  announcementReads,
  announcements,
  branches,
  departments,
  employees,
  notifications,
  users,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  requireAuth,
  requirePermission,
} from "../middleware/auth.ts";
import { createAndEmitNotification, emitTenantEvent, recordAuditLog } from "../services/realtime.ts";
import { parsePositiveInt } from "../services/domainLogic.ts";

const router = Router();
router.use(requireAuth);

// Notifications for authenticated user (with optional search/category/unread filtering)
router.get("/notifications", async (req: AuthRequest, res) => {
  try {
    const q = String(req.query.q || "").trim().toLowerCase();
    const category = String(req.query.category || "").trim().toLowerCase();
    const unreadOnly = req.query.unreadOnly === "true";

    const list = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.tenantId, req.auth!.tenantId),
          eq(notifications.userId, req.auth!.userId)
        )
      )
      .orderBy(desc(notifications.createdAt))
      .limit(60);

    let filtered = list;
    if (unreadOnly) filtered = filtered.filter((n) => !n.isRead);
    if (category && category !== "all") {
      filtered = filtered.filter((n) => n.category.toLowerCase() === category);
    }
    if (q) {
      filtered = filtered.filter(
        (n) => n.title.toLowerCase().includes(q) || n.message.toLowerCase().includes(q)
      );
    }

    res.json({
      notifications: filtered,
      unreadCount: list.filter((n) => !n.isRead).length,
    });
  } catch (err) {
    console.error("Notifications fetch failed:", err);
    res.status(500).json({ error: "Failed to load notifications" });
  }
});

router.post("/notifications/:id/read", async (req: AuthRequest, res) => {
  try {
    const notifId = parsePositiveInt(req.params.id);
    if (!notifId) {
      return res.status(400).json({ error: "Invalid notification ID." });
    }
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.id, notifId),
          eq(notifications.userId, req.auth!.userId),
          eq(notifications.tenantId, req.auth!.tenantId)
        )
      );
    res.json({ ok: true });
  } catch (err) {
    console.error("Mark notification read failed:", err);
    res.status(500).json({ error: "Failed to mark notification as read" });
  }
});

router.post("/notifications/read-all", async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.userId, req.auth!.userId),
          eq(notifications.tenantId, req.auth!.tenantId)
        )
      );
    res.json({ ok: true });
  } catch (err) {
    console.error("Mark all read failed:", err);
    res.status(500).json({ error: "Failed to mark notifications read" });
  }
});

// Announcements (scoped to audience)
router.get("/announcements", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const [list, reads, deptList, branchList, userList, empRow] = await Promise.all([
      db.select().from(announcements).where(eq(announcements.tenantId, tid)).orderBy(desc(announcements.createdAt)),
      db.select().from(announcementReads).where(eq(announcementReads.tenantId, tid)),
      db.select().from(departments).where(eq(departments.tenantId, tid)),
      db.select().from(branches).where(eq(branches.tenantId, tid)),
      db.select({ id: users.id, fullName: users.fullName }).from(users).where(eq(users.tenantId, tid)),
      req.auth!.employeeId
        ? db
            .select()
            .from(employees)
            .where(and(eq(employees.id, req.auth!.employeeId), eq(employees.tenantId, tid)))
            .limit(1)
        : Promise.resolve([]),
    ]);

    const myEmp = empRow[0];
    const deptMap = Object.fromEntries(deptList.map((d) => [d.id, d.name]));
    const branchMap = Object.fromEntries(branchList.map((b) => [b.id, b.name]));
    const userMap = Object.fromEntries(userList.map((u) => [u.id, u.fullName]));

    const canManage =
      req.auth!.isPlatformAdmin ||
      req.auth!.roleSlug === "org_owner" ||
      req.auth!.roleSlug === "super_admin" ||
      Boolean(req.auth!.permissions?.announcements?.create);

    const today = new Date().toISOString().slice(0, 10);
    const visible = canManage
      ? list
      : list.filter((a) => {
          if (a.scheduledFor && a.scheduledFor > today) return false;
          if (a.expiresAt && a.expiresAt < today) return false;
          if (a.audienceType === "organization") return true;
          if (a.audienceType === "department" && myEmp?.departmentId === a.targetDepartmentId) return true;
          if (a.audienceType === "branch" && myEmp?.branchId === a.targetBranchId) return true;
          if (
            a.audienceType === "selected" &&
            myEmp &&
            Array.isArray(a.targetEmployeeIds) &&
            a.targetEmployeeIds.includes(myEmp.id)
          ) {
            return true;
          }
          return false;
        });

    const enriched = visible.map((a) => {
      const annReads = reads.filter((r) => r.announcementId === a.id);
      const myRead = myEmp ? annReads.find((r) => r.employeeId === myEmp.id) : null;
      return {
        ...a,
        authorName: a.createdBy ? userMap[a.createdBy] || "HR Team" : "HR Team",
        targetDepartmentName: a.targetDepartmentId ? deptMap[a.targetDepartmentId] : null,
        targetBranchName: a.targetBranchId ? branchMap[a.targetBranchId] : null,
        readCount: annReads.length,
        ackCount: annReads.filter((r) => Boolean(r.acknowledgedAt)).length,
        isReadByMe: Boolean(myRead),
        isAcknowledgedByMe: Boolean(myRead?.acknowledgedAt),
      };
    });

    res.json({
      announcements: enriched,
      departments: deptList,
      branches: branchList,
    });
  } catch (err) {
    console.error("Failed to fetch announcements:", err);
    res.status(500).json({ error: "Failed to load announcements" });
  }
});

router.post("/announcements", requirePermission("announcements", "create"), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      title: z.string().min(3),
      content: z.string().min(5),
      audienceType: z.enum(["organization", "department", "branch", "selected"]).default("organization"),
      targetDepartmentId: z.number().int().positive().nullable().optional(),
      targetBranchId: z.number().int().positive().nullable().optional(),
      targetEmployeeIds: z.array(z.number().int().positive()).nullable().optional(),
      scheduledFor: z.string().nullable().optional(),
      expiresAt: z.string().nullable().optional(),
      requiresAck: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid announcement" });
    }

    const tid = req.auth!.tenantId;

    // Validate targeted department/branch/employees belong to this tenant
    if (parsed.data.audienceType === "department") {
      if (!parsed.data.targetDepartmentId) {
        return res.status(400).json({ error: "Select a target department for department announcements." });
      }
      const [dept] = await db
        .select({ id: departments.id })
        .from(departments)
        .where(and(eq(departments.id, parsed.data.targetDepartmentId), eq(departments.tenantId, tid)))
        .limit(1);
      if (!dept) {
        return res.status(400).json({ error: "Target department does not belong to this organization." });
      }
    }
    if (parsed.data.audienceType === "branch") {
      if (!parsed.data.targetBranchId) {
        return res.status(400).json({ error: "Select a target branch for branch announcements." });
      }
      const [br] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.id, parsed.data.targetBranchId), eq(branches.tenantId, tid)))
        .limit(1);
      if (!br) {
        return res.status(400).json({ error: "Target branch does not belong to this organization." });
      }
    }
    if (parsed.data.audienceType === "selected") {
      const targetIds = Array.from(new Set(parsed.data.targetEmployeeIds ?? []));
      if (targetIds.length === 0) {
        return res.status(400).json({ error: "Select at least one employee for targeted announcements." });
      }
      const validEmps = await db
        .select({ id: employees.id })
        .from(employees)
        .where(and(eq(employees.tenantId, tid), inArray(employees.id, targetIds)));
      if (validEmps.length !== targetIds.length) {
        return res.status(400).json({ error: "One or more selected employees do not belong to this organization." });
      }
    }

    const { created, recipientUserIds } = await db.transaction(async (tx) => {
      const [ann] = await tx
        .insert(announcements)
        .values({
          tenantId: tid,
          ...parsed.data,
          createdBy: req.auth!.userId,
        })
        .returning();

      // Determine targeted recipient user IDs (never spam users outside the audience)
      const [tenantUsers, tenantEmps] = await Promise.all([
        tx
          .select({ id: users.id, isActive: users.isActive })
          .from(users)
          .where(eq(users.tenantId, tid)),
        tx
          .select({
            id: employees.id,
            userId: employees.userId,
            departmentId: employees.departmentId,
            branchId: employees.branchId,
          })
          .from(employees)
          .where(eq(employees.tenantId, tid)),
      ]);

      let targetUserIds: number[] = [];
      if (ann.audienceType === "organization") {
        targetUserIds = tenantUsers.filter((u) => u.isActive).map((u) => u.id);
      } else if (ann.audienceType === "department") {
        targetUserIds = tenantEmps
          .filter((e) => e.userId && e.departmentId === ann.targetDepartmentId)
          .map((e) => e.userId!);
      } else if (ann.audienceType === "branch") {
        targetUserIds = tenantEmps
          .filter((e) => e.userId && e.branchId === ann.targetBranchId)
          .map((e) => e.userId!);
      } else if (ann.audienceType === "selected") {
        const selectedSet = new Set(ann.targetEmployeeIds ?? []);
        targetUserIds = tenantEmps
          .filter((e) => e.userId && selectedSet.has(e.id))
          .map((e) => e.userId!);
      }

      const uniqueRecipients = Array.from(new Set(targetUserIds)).filter(
        (uid) => uid !== req.auth!.userId
      );
      return { created: ann, recipientUserIds: uniqueRecipients };
    });

    for (const userId of recipientUserIds) {
      await createAndEmitNotification({
        tenantId: tid,
        userId,
        title: `Announcement: ${created.title}`,
        message: created.content.slice(0, 110),
        category: "announcement",
        linkPath: "/announcements",
      });
    }
    emitTenantEvent(tid, "announcement:created", created);

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "announcement.published",
      resourceType: "announcement",
      resourceId: created.id,
      details: {
        audienceType: created.audienceType,
        notifiedCount: recipientUserIds.length,
      },
      ipAddress: req.ip,
    });

    res.status(201).json({ announcement: created, notifiedCount: recipientUserIds.length });
  } catch (err) {
    console.error("Create announcement failed:", err);
    res.status(500).json({ error: "Failed to publish announcement" });
  }
});

router.post("/announcements/:id/acknowledge", async (req: AuthRequest, res) => {
  try {
    const annId = parsePositiveInt(req.params.id);
    if (!annId) {
      return res.status(400).json({ error: "Invalid announcement ID." });
    }
    const tid = req.auth!.tenantId;

    // Verify announcement belongs to this tenant before recording acknowledgement
    const [ann] = await db
      .select({ id: announcements.id })
      .from(announcements)
      .where(and(eq(announcements.id, annId), eq(announcements.tenantId, tid)))
      .limit(1);
    if (!ann) {
      return res.status(404).json({ error: "Announcement not found." });
    }

    if (!req.auth!.employeeId) {
      return res.json({ ok: true });
    }

    const [existing] = await db
      .select()
      .from(announcementReads)
      .where(
        and(
          eq(announcementReads.tenantId, tid),
          eq(announcementReads.announcementId, annId),
          eq(announcementReads.employeeId, req.auth!.employeeId)
        )
      )
      .limit(1);

    if (existing) {
      await db
        .update(announcementReads)
        .set({ acknowledgedAt: new Date() })
        .where(and(eq(announcementReads.id, existing.id), eq(announcementReads.tenantId, tid)));
    } else {
      await db.insert(announcementReads).values({
        tenantId: tid,
        announcementId: annId,
        employeeId: req.auth!.employeeId,
        acknowledgedAt: new Date(),
      });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error("Announcement ack failed:", err);
    res.status(500).json({ error: "Failed to acknowledge announcement" });
  }
});

export default router;
