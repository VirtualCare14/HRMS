import { Router } from "express";
import { and, desc, eq } from "drizzle-orm";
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
import { createAndEmitNotification, emitTenantEvent } from "../services/realtime.ts";

const router = Router();
router.use(requireAuth);

// Notifications for authenticated user
router.get("/notifications", async (req: AuthRequest, res) => {
  try {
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
      .limit(40);
    res.json({
      notifications: list,
      unreadCount: list.filter((n) => !n.isRead).length,
    });
  } catch (err) {
    console.error("Notifications fetch failed:", err);
    res.status(500).json({ error: "Failed to load notifications" });
  }
});

router.post("/notifications/:id/read", async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.id, Number(req.params.id)),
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
        ? db.select().from(employees).where(eq(employees.id, req.auth!.employeeId)).limit(1)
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
    const [created] = await db
      .insert(announcements)
      .values({
        tenantId: tid,
        ...parsed.data,
        createdBy: req.auth!.userId,
      })
      .returning();

    // Notify targeted users in real time
    const tenantUsers = await db.select().from(users).where(eq(users.tenantId, tid));
    for (const u of tenantUsers) {
      if (u.id !== req.auth!.userId) {
        await createAndEmitNotification({
          tenantId: tid,
          userId: u.id,
          title: `Announcement: ${created.title}`,
          message: created.content.slice(0, 110),
          category: "announcement",
          linkPath: "/announcements",
        });
      }
    }
    emitTenantEvent(tid, "announcement:created", created);

    res.status(201).json({ announcement: created });
  } catch (err) {
    console.error("Create announcement failed:", err);
    res.status(500).json({ error: "Failed to publish announcement" });
  }
});

router.post("/announcements/:id/acknowledge", async (req: AuthRequest, res) => {
  try {
    const annId = Number(req.params.id);
    if (!req.auth!.employeeId) {
      return res.json({ ok: true });
    }
    const tid = req.auth!.tenantId;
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
        .where(eq(announcementReads.id, existing.id));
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
