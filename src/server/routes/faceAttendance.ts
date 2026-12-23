import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { Router } from "express";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
  attendanceCameras,
  attendanceFaceLogs,
  attendanceRecords,
  branches,
  employeeFaceProfiles,
  employees,
  faceConsentRecords,
  faceProfiles,
} from "../../db/schema.ts";
import {
  type AuthRequest,
  isTenantWideScope,
  requireAuth,
  requirePermission,
  resolveAccessScope,
} from "../middleware/auth.ts";
import { recordAuditLog } from "../services/realtime.ts";
import {
  computeWorkingHours,
  parsePositiveInt,
  validateSafeExternalUrl,
} from "../services/domainLogic.ts";

const router = Router();

// Allow <img> MJPEG stream requests to pass short-lived JWT via ?token= query param
router.use((req, _res, next) => {
  if (!req.headers.authorization && typeof req.query.token === "string" && req.query.token.trim()) {
    req.headers.authorization = `Bearer ${req.query.token.trim()}`;
  }
  next();
});

router.use(requireAuth);

export type LivenessChallengeType = "BLINK" | "TURN_LEFT" | "TURN_RIGHT" | "SMILE";

const ALL_CHALLENGES: LivenessChallengeType[] = [
  "BLINK",
  "TURN_LEFT",
  "TURN_RIGHT",
  "SMILE",
];

interface PendingChallenge {
  challengeId: string;
  nonce: string;
  tenantId: number;
  userId: number;
  employeeId: number | null;
  kioskMode: boolean;
  actionType: "ENROLL" | "CHECK_IN" | "CHECK_OUT";
  challenges: LivenessChallengeType[];
  expiresAt: number;
}

const challengeStore = new Map<string, PendingChallenge>();
const failedAttemptBuckets = new Map<string, { count: number; resetAt: number }>();

const CHALLENGE_TTL_MS = 30_000;
const MAX_FAILED_ATTEMPTS = 5;
const FAIL_WINDOW_MS = 10 * 60_000;

function cleanupExpiredChallenges() {
  const now = Date.now();
  for (const [id, item] of challengeStore.entries()) {
    if (item.expiresAt < now) {
      challengeStore.delete(id);
    }
  }
}

function pickRandomChallenges(count = 2): LivenessChallengeType[] {
  const pool = [...ALL_CHALLENGES];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const picked = pool.slice(0, count);
  if (picked.includes("TURN_LEFT") && picked.includes("TURN_RIGHT")) {
    return ["BLINK", picked[0]];
  }
  return picked;
}

function checkFailedAttemptLimit(tenantId: number, userId: number): string | null {
  const key = `${tenantId}:${userId}`;
  const now = Date.now();
  const bucket = failedAttemptBuckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    return null;
  }
  if (bucket.count >= MAX_FAILED_ATTEMPTS) {
    const mins = Math.ceil((bucket.resetAt - now) / 60_000);
    return `Too many failed face verification attempts. Please wait ${mins} minute(s) or use attendance regularization.`;
  }
  return null;
}

function recordFailedAttempt(tenantId: number, userId: number) {
  const key = `${tenantId}:${userId}`;
  const now = Date.now();
  const bucket = failedAttemptBuckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    failedAttemptBuckets.set(key, { count: 1, resetAt: now + FAIL_WINDOW_MS });
  } else {
    bucket.count += 1;
  }
}

function clearFailedAttempts(tenantId: number, userId: number) {
  failedAttemptBuckets.delete(`${tenantId}:${userId}`);
}

function normalizeDescriptor(vec: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0 || !Number.isFinite(norm)) {
    throw new Error("Invalid zero-norm face descriptor");
  }
  return vec.map((v) => v / norm);
}

function computeSimilarity(a: number[], b: number[]): {
  euclideanDistance: number;
  cosineSimilarity: number;
} {
  if (a.length !== b.length || a.length === 0) {
    return { euclideanDistance: 999, cosineSimilarity: -1 };
  }
  let sumSq = 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sumSq += diff * diff;
    dot += a[i] * b[i];
  }
  return {
    euclideanDistance: Math.sqrt(sumSq),
    cosineSimilarity: dot,
  };
}

function validateCameraRtspUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("-")) {
    return { ok: false, error: "Invalid RTSP URL." };
  }
  const check = validateSafeExternalUrl(trimmed, ["rtsp:", "rtsps:"], {
    allowPrivateNetwork: true,
  });
  if (!check.ok) {
    return check;
  }
  return { ok: true, url: trimmed };
}

function buildEffectiveRtspUrl(camera: {
  rtspUrl: string | null;
  onvifHost: string | null;
  username: string | null;
  password: string | null;
}): string | null {
  let url = camera.rtspUrl?.trim() || "";
  if (!url && camera.onvifHost?.trim()) {
    const host = camera.onvifHost.trim();
    if (!/^[a-zA-Z0-9.:-]+$/.test(host) || host.startsWith("-")) return null;
    url = `rtsp://${host}:554/Streaming/Channels/101`;
  }
  if (!url) return null;

  const validated = validateCameraRtspUrl(url);
  if (!validated.ok) return null;
  url = validated.url;

  if (camera.username && !url.includes("@")) {
    const auth = camera.password
      ? `${encodeURIComponent(camera.username)}:${encodeURIComponent(camera.password)}`
      : encodeURIComponent(camera.username);
    url = url.replace(/^(rtsps?):\/\//i, `$1://${auth}@`);
  }
  return url;
}

const descriptorSchema = z
  .array(z.number().finite())
  .refine((arr) => arr.length === 128 || arr.length === 512, {
    message: "Face descriptor must be a 128-d or 512-d vector",
  });

// Get face enrollment & biometric consent status for current user or specified employee (HR/Admin/Manager)
router.get("/status", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const requestedEmpId = req.query.employeeId ? parsePositiveInt(req.query.employeeId) : null;
    if (req.query.employeeId && !requestedEmpId) {
      return res.status(400).json({ error: "Invalid employeeId query parameter." });
    }

    const scope = resolveAccessScope(req.auth!);
    const tenantWide = isTenantWideScope(req.auth!);
    let targetEmpId = req.auth!.employeeId;

    if (requestedEmpId && requestedEmpId !== req.auth!.employeeId) {
      if (!tenantWide && scope !== "manager_mss") {
        return res.status(403).json({ error: "Forbidden: Cannot inspect another employee's biometric status." });
      }
      const [emp] = await db
        .select({ id: employees.id, reportingManagerId: employees.reportingManagerId })
        .from(employees)
        .where(and(eq(employees.id, requestedEmpId), eq(employees.tenantId, tid)))
        .limit(1);
      if (!emp) {
        return res.status(404).json({ error: "Employee not found in this workspace." });
      }
      if (!tenantWide && emp.reportingManagerId !== req.auth!.employeeId) {
        return res.status(403).json({ error: "Forbidden: You can only view status for your direct reports." });
      }
      targetEmpId = emp.id;
    }

    if (!targetEmpId) {
      return res.json({ enrolled: false, isActive: false, profile: null, consent: null });
    }

    const [[profile], [consent]] = await Promise.all([
      db
        .select({
          id: employeeFaceProfiles.id,
          employeeId: employeeFaceProfiles.employeeId,
          referenceImageUrl: employeeFaceProfiles.referenceImageUrl,
          enrolledAt: employeeFaceProfiles.enrolledAt,
          updatedAt: employeeFaceProfiles.updatedAt,
          isActive: employeeFaceProfiles.isActive,
        })
        .from(employeeFaceProfiles)
        .where(
          and(
            eq(employeeFaceProfiles.tenantId, tid),
            eq(employeeFaceProfiles.employeeId, targetEmpId)
          )
        )
        .limit(1),
      db
        .select()
        .from(faceConsentRecords)
        .where(
          and(
            eq(faceConsentRecords.tenantId, tid),
            eq(faceConsentRecords.employeeId, targetEmpId)
          )
        )
        .orderBy(desc(faceConsentRecords.createdAt))
        .limit(1),
    ]);

    res.json({
      enrolled: Boolean(profile && profile.isActive),
      isActive: Boolean(profile?.isActive),
      profile: profile || null,
      consent: consent
        ? {
            id: consent.id,
            consentGiven: Boolean(consent.consentGiven && !consent.withdrawnAt),
            policyVersion: consent.policyVersion,
            consentedAt: consent.consentedAt,
            withdrawnAt: consent.withdrawnAt,
          }
        : null,
    });
  } catch (err) {
    console.error("Failed to fetch face status:", err);
    res.status(500).json({ error: "Failed to check face enrollment status" });
  }
});

// Biometric Privacy Controls: Consent Tracking, Withdrawal & Permanent Purge
router.get("/consent", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = req.auth!.employeeId;
    if (!empId) {
      return res.json({ consent: null, retentionPolicyDays: 365 });
    }
    const [latest] = await db
      .select()
      .from(faceConsentRecords)
      .where(and(eq(faceConsentRecords.tenantId, tid), eq(faceConsentRecords.employeeId, empId)))
      .orderBy(desc(faceConsentRecords.createdAt))
      .limit(1);

    res.json({
      consent: latest || null,
      retentionPolicyDays: 365,
    });
  } catch (err) {
    console.error("Failed to fetch biometric consent:", err);
    res.status(500).json({ error: "Failed to load biometric consent status" });
  }
});

router.post("/consent", async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      policyVersion: z.string().trim().min(1).max(32).default("v1.0"),
      accepted: z.literal(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Explicit biometric consent acceptance is required." });
    }
    const empId = req.auth!.employeeId;
    if (!empId) {
      return res.status(400).json({ error: "No employee profile linked to your account." });
    }
    const tid = req.auth!.tenantId;

    const [created] = await db
      .insert(faceConsentRecords)
      .values({
        tenantId: tid,
        employeeId: empId,
        consentGiven: true,
        policyVersion: parsed.data.policyVersion,
        consentedAt: new Date(),
        withdrawnAt: null,
      })
      .returning();

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "biometric.consent_granted",
      resourceType: "face_consent",
      resourceId: created.id,
      details: { employeeId: empId, policyVersion: created.policyVersion },
      ipAddress: req.ip,
    });

    res.status(201).json({ consent: created });
  } catch (err) {
    console.error("Failed to record biometric consent:", err);
    res.status(500).json({ error: "Failed to record biometric consent" });
  }
});

router.post("/consent/withdraw", async (req: AuthRequest, res) => {
  try {
    const empId = req.auth!.employeeId;
    if (!empId) {
      return res.status(400).json({ error: "No employee profile linked to your account." });
    }
    const tid = req.auth!.tenantId;
    const now = new Date();

    const result = await db.transaction(async (tx) => {
      await tx
        .update(faceConsentRecords)
        .set({ consentGiven: false, withdrawnAt: now })
        .where(and(eq(faceConsentRecords.tenantId, tid), eq(faceConsentRecords.employeeId, empId)));

      const [revokedLegacy] = await tx
        .update(employeeFaceProfiles)
        .set({ isActive: false, updatedAt: now })
        .where(and(eq(employeeFaceProfiles.tenantId, tid), eq(employeeFaceProfiles.employeeId, empId)))
        .returning({ id: employeeFaceProfiles.id });

      await tx
        .update(faceProfiles)
        .set({ status: "revoked", revokedAt: now, revokedBy: req.auth!.userId, revokeReason: "consent_withdrawn" })
        .where(and(eq(faceProfiles.tenantId, tid), eq(faceProfiles.employeeId, empId)));

      return { revokedProfile: Boolean(revokedLegacy) };
    });

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "biometric.consent_withdrawn",
      resourceType: "face_consent",
      resourceId: empId,
      details: { employeeId: empId, revokedProfile: result.revokedProfile },
      ipAddress: req.ip,
    });

    res.json({ withdrawn: true, revokedProfile: result.revokedProfile });
  } catch (err) {
    console.error("Failed to withdraw biometric consent:", err);
    res.status(500).json({ error: "Failed to withdraw biometric consent" });
  }
});

// Issue short-lived single-use liveness challenge
router.post("/challenge", async (req: AuthRequest, res) => {
  try {
    cleanupExpiredChallenges();
    const schema = z.object({
      actionType: z.enum(["ENROLL", "CHECK_IN", "CHECK_OUT"]).default("CHECK_IN"),
      employeeId: z.number().int().positive().optional(),
      kioskMode: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid challenge request" });
    }

    const tid = req.auth!.tenantId;
    const canActOnBehalf =
      req.auth!.permissions?.employees?.update ||
      req.auth!.permissions?.attendance?.create ||
      req.auth!.isPlatformAdmin || req.auth!.roleSlug === "org_owner";

    const kioskMode = Boolean(parsed.data.kioskMode && canActOnBehalf);

    const targetEmpId =
      parsed.data.employeeId && canActOnBehalf
        ? parsed.data.employeeId
        : req.auth!.employeeId ?? null;

    if (!kioskMode && !targetEmpId) {
      return res.status(400).json({
        error:
          "No employee profile linked to your account. Enable Kiosk Auto-Identify mode or select an employee.",
      });
    }

    if (parsed.data.actionType !== "ENROLL") {
      const limitErr = checkFailedAttemptLimit(tid, req.auth!.userId);
      if (limitErr) {
        return res.status(429).json({ error: limitErr });
      }
    }

    const challengeId = crypto.randomUUID();
    const nonce = crypto.randomBytes(16).toString("hex");
    const expiresAt = Date.now() + CHALLENGE_TTL_MS;
    const challenges = pickRandomChallenges(2);

    challengeStore.set(challengeId, {
      challengeId,
      nonce,
      tenantId: tid,
      userId: req.auth!.userId,
      employeeId: kioskMode ? null : targetEmpId,
      kioskMode,
      actionType: parsed.data.actionType,
      challenges,
      expiresAt,
    });

    res.json({
      challengeId,
      nonce,
      expiresAt,
      challenges,
    });
  } catch (err) {
    console.error("Face challenge creation failed:", err);
    res.status(500).json({ error: "Failed to create liveness challenge" });
  }
});

// Enroll or re-enroll an employee's face descriptor (requires live liveness challenge)
router.post("/enroll", async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      challengeId: z.string().min(1),
      nonce: z.string().min(1),
      employeeId: z.number().int().positive().optional(),
      faceDescriptor: descriptorSchema,
      livenessPassed: z.boolean(),
      livenessChallenges: z.array(z.string()).default([]),
      referenceImageUrl: z.string().max(300_000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid enrollment payload" });
    }

    const tid = req.auth!.tenantId;
    const pending = challengeStore.get(parsed.data.challengeId);
    challengeStore.delete(parsed.data.challengeId);

    if (
      !pending ||
      pending.nonce !== parsed.data.nonce ||
      pending.tenantId !== tid ||
      pending.userId !== req.auth!.userId ||
      pending.actionType !== "ENROLL" ||
      pending.expiresAt < Date.now()
    ) {
      return res.status(400).json({ error: "Liveness challenge expired or invalid. Please retry." });
    }

    if (!parsed.data.livenessPassed) {
      return res.status(403).json({ error: "Liveness verification did not pass during enrollment." });
    }

    const canEnrollOthers =
      req.auth!.permissions?.employees?.update ||
      req.auth!.permissions?.attendance?.create ||
      req.auth!.isPlatformAdmin || req.auth!.roleSlug === "org_owner";

    const targetEmpId =
      parsed.data.employeeId && canEnrollOthers ? parsed.data.employeeId : req.auth!.employeeId;

    if (!targetEmpId || targetEmpId !== pending.employeeId) {
      return res.status(403).json({ error: "Unauthorized employee enrollment target." });
    }

    const [emp] = await db
      .select({ id: employees.id, fullName: employees.fullName })
      .from(employees)
      .where(and(eq(employees.id, targetEmpId), eq(employees.tenantId, tid)))
      .limit(1);

    if (!emp) {
      return res.status(404).json({ error: "Employee not found in this workspace." });
    }

    const normalized = normalizeDescriptor(parsed.data.faceDescriptor);
    const now = new Date();

    const [existing] = await db
      .select()
      .from(employeeFaceProfiles)
      .where(
        and(
          eq(employeeFaceProfiles.tenantId, tid),
          eq(employeeFaceProfiles.employeeId, targetEmpId)
        )
      )
      .limit(1);

    let saved;
    if (existing) {
      [saved] = await db
        .update(employeeFaceProfiles)
        .set({
          faceDescriptor: normalized,
          referenceImageUrl: parsed.data.referenceImageUrl ?? existing.referenceImageUrl,
          updatedAt: now,
          isActive: true,
        })
        .where(eq(employeeFaceProfiles.id, existing.id))
        .returning({
          id: employeeFaceProfiles.id,
          employeeId: employeeFaceProfiles.employeeId,
          enrolledAt: employeeFaceProfiles.enrolledAt,
          updatedAt: employeeFaceProfiles.updatedAt,
          isActive: employeeFaceProfiles.isActive,
        });
    } else {
      [saved] = await db
        .insert(employeeFaceProfiles)
        .values({
          tenantId: tid,
          employeeId: targetEmpId,
          faceDescriptor: normalized,
          referenceImageUrl: parsed.data.referenceImageUrl ?? null,
          enrolledAt: now,
          updatedAt: now,
          isActive: true,
        })
        .returning({
          id: employeeFaceProfiles.id,
          employeeId: employeeFaceProfiles.employeeId,
          enrolledAt: employeeFaceProfiles.enrolledAt,
          updatedAt: employeeFaceProfiles.updatedAt,
          isActive: employeeFaceProfiles.isActive,
        });
    }

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: existing ? "face_profile.reenroll" : "face_profile.enroll",
      resourceType: "employee_face_profile",
      resourceId: saved.id,
      details: { employeeId: targetEmpId, employeeName: emp.fullName },
      ipAddress: req.ip,
    });

    res.status(201).json({ enrolled: true, profile: saved });
  } catch (err: any) {
    console.error("Face enrollment failed:", err);
    res.status(500).json({ error: err?.message || "Failed to enroll face profile" });
  }
});

// Verify live face descriptor + liveness challenge and record Check-In / Check-Out
router.post("/verify-punch", async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      challengeId: z.string().min(1),
      nonce: z.string().min(1),
      actionType: z.enum(["CHECK_IN", "CHECK_OUT"]),
      employeeId: z.number().int().positive().optional(),
      kioskMode: z.boolean().optional(),
      faceDescriptor: descriptorSchema,
      livenessPassed: z.boolean(),
      livenessChallenges: z.array(z.string()).default([]),
      deviceInfo: z.string().max(255).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid verification payload" });
    }

    const tid = req.auth!.tenantId;
    const canActOnBehalf =
      req.auth!.permissions?.employees?.update ||
      req.auth!.permissions?.attendance?.create ||
      req.auth!.isPlatformAdmin || req.auth!.roleSlug === "org_owner";

    const limitErr = checkFailedAttemptLimit(tid, req.auth!.userId);
    if (limitErr) {
      return res.status(429).json({ error: limitErr });
    }

    const pending = challengeStore.get(parsed.data.challengeId);
    challengeStore.delete(parsed.data.challengeId);

    const ipAddress = req.ip || "127.0.0.1";
    const deviceInfo = parsed.data.deviceInfo || req.headers["user-agent"] || "Web Browser";

    const kioskMode = Boolean(parsed.data.kioskMode && canActOnBehalf && pending?.kioskMode);
    let targetEmpId: number | null = kioskMode
      ? null
      : parsed.data.employeeId && canActOnBehalf
      ? parsed.data.employeeId
      : req.auth!.employeeId ?? null;

    if (
      !pending ||
      pending.nonce !== parsed.data.nonce ||
      pending.tenantId !== tid ||
      pending.userId !== req.auth!.userId ||
      pending.actionType !== parsed.data.actionType ||
      (!kioskMode && pending.employeeId !== targetEmpId) ||
      pending.expiresAt < Date.now()
    ) {
      recordFailedAttempt(tid, req.auth!.userId);
      if (targetEmpId) {
        await db.insert(attendanceFaceLogs).values({
          tenantId: tid,
          employeeId: targetEmpId,
          actionType: parsed.data.actionType,
          matchScore: 0,
          livenessPassed: false,
          livenessChallenges: parsed.data.livenessChallenges,
          deviceInfo,
          ipAddress,
          status: "REJECTED_SPOOF",
          failureReason: "Expired or invalid liveness challenge token",
        });
      }
      return res.status(403).json({
        error: "Liveness session expired or invalid. Please complete a fresh live check.",
      });
    }

    if (!parsed.data.livenessPassed) {
      recordFailedAttempt(tid, req.auth!.userId);
      if (targetEmpId) {
        await db.insert(attendanceFaceLogs).values({
          tenantId: tid,
          employeeId: targetEmpId,
          actionType: parsed.data.actionType,
          matchScore: 0,
          livenessPassed: false,
          livenessChallenges: parsed.data.livenessChallenges,
          deviceInfo,
          ipAddress,
          status: "REJECTED_SPOOF",
          failureReason: "Anti-spoofing liveness check failed",
        });
      }
      return res.status(403).json({
        error: "Liveness check failed. Please ensure good lighting and complete the live prompts.",
      });
    }

    const liveNormalized = normalizeDescriptor(parsed.data.faceDescriptor);
    let matchedSimilarity = 0;
    let matchedDist = 999;

    if (kioskMode) {
      const profiles = await db
        .select()
        .from(employeeFaceProfiles)
        .where(
          and(
            eq(employeeFaceProfiles.tenantId, tid),
            eq(employeeFaceProfiles.isActive, true)
          )
        );

      if (profiles.length === 0) {
        return res.status(400).json({
          error: "No active face profiles enrolled in this workspace.",
        });
      }

      let bestProfile: (typeof profiles)[number] | null = null;
      for (const prof of profiles) {
        const storedNorm = normalizeDescriptor(prof.faceDescriptor);
        const sim = computeSimilarity(liveNormalized, storedNorm);
        if (sim.cosineSimilarity > matchedSimilarity) {
          matchedSimilarity = sim.cosineSimilarity;
          matchedDist = sim.euclideanDistance;
          bestProfile = prof;
        }
      }

      if (!bestProfile || (matchedDist >= 0.45 && matchedSimilarity <= 0.82)) {
        recordFailedAttempt(tid, req.auth!.userId);
        return res.status(403).json({
          error: "Kiosk could not match your face to any enrolled employee.",
          matchScore: Number(matchedSimilarity.toFixed(4)),
        });
      }
      targetEmpId = bestProfile.employeeId;
    } else {
      if (!targetEmpId) {
        return res.status(400).json({ error: "No employee profile linked to your account." });
      }

      const [profile] = await db
        .select()
        .from(employeeFaceProfiles)
        .where(
          and(
            eq(employeeFaceProfiles.tenantId, tid),
            eq(employeeFaceProfiles.employeeId, targetEmpId),
            eq(employeeFaceProfiles.isActive, true)
          )
        )
        .limit(1);

      if (!profile) {
        return res.status(400).json({
          error: "No active face profile enrolled. Please enroll your face in My Workspace first.",
        });
      }

      const storedNormalized = normalizeDescriptor(profile.faceDescriptor);
      const sim = computeSimilarity(liveNormalized, storedNormalized);
      matchedDist = sim.euclideanDistance;
      matchedSimilarity = sim.cosineSimilarity;

      const isMatch = matchedDist < 0.45 || matchedSimilarity > 0.82;
      if (!isMatch) {
        recordFailedAttempt(tid, req.auth!.userId);
        await db.insert(attendanceFaceLogs).values({
          tenantId: tid,
          employeeId: targetEmpId,
          actionType: parsed.data.actionType,
          matchScore: Number(matchedSimilarity.toFixed(4)),
          livenessPassed: true,
          livenessChallenges: parsed.data.livenessChallenges,
          deviceInfo,
          ipAddress,
          status: "REJECTED_MISMATCH",
          failureReason: `Face mismatch (similarity=${matchedSimilarity.toFixed(3)}, dist=${matchedDist.toFixed(3)})`,
        });
        return res.status(403).json({
          error: "Face did not match the enrolled profile. Please retry or submit a regularization request.",
          matchScore: Number(matchedSimilarity.toFixed(4)),
        });
      }
    }

    const [empRow] = await db
      .select({ id: employees.id, fullName: employees.fullName, employeeCode: employees.employeeCode })
      .from(employees)
      .where(and(eq(employees.id, targetEmpId!), eq(employees.tenantId, tid)))
      .limit(1);

    if (!empRow) {
      return res.status(404).json({ error: "Matched employee record not found in this tenant." });
    }

    // Verified! Persist attendance punch and face verification log atomically
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const timeStr = now.toTimeString().slice(0, 5);

    let txOutcome:
      | { ok: false; status: number; error: string }
      | { ok: true; savedRecord: typeof attendanceRecords.$inferSelect; faceLog: typeof attendanceFaceLogs.$inferSelect };

    try {
      txOutcome = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(attendanceRecords)
          .where(
            and(
              eq(attendanceRecords.tenantId, tid),
              eq(attendanceRecords.employeeId, targetEmpId!),
              eq(attendanceRecords.attendanceDate, today)
            )
          )
          .limit(1);

        let record: typeof attendanceRecords.$inferSelect;
        if (parsed.data.actionType === "CHECK_IN") {
          if (existing?.firstIn) {
            return {
              ok: false as const,
              status: 409,
              error: `${empRow.fullName} already checked in today at ${existing.firstIn}.`,
            };
          }
          const isLate = timeStr > "09:15";
          if (existing) {
            [record] = await tx
              .update(attendanceRecords)
              .set({
                firstIn: timeStr,
                status: isLate ? "late" : "present",
                isMissingPunch: true,
                source: kioskMode ? "face_kiosk" : "face_web",
              })
              .where(and(eq(attendanceRecords.id, existing.id), eq(attendanceRecords.tenantId, tid)))
              .returning();
          } else {
            [record] = await tx
              .insert(attendanceRecords)
              .values({
                tenantId: tid,
                employeeId: targetEmpId!,
                attendanceDate: today,
                status: isLate ? "late" : "present",
                firstIn: timeStr,
                isMissingPunch: true,
                source: kioskMode ? "face_kiosk" : "face_web",
              })
              .returning();
          }
        } else {
          if (!existing || !existing.firstIn) {
            return {
              ok: false as const,
              status: 400,
              error: `Cannot check out ${empRow.fullName} before checking in today.`,
            };
          }
          if (existing.lastOut) {
            return {
              ok: false as const,
              status: 409,
              error: `${empRow.fullName} already checked out today at ${existing.lastOut}.`,
            };
          }
          const hours = computeWorkingHours(existing.firstIn, timeStr, existing.breakMinutes);
          const isEarly = timeStr < "17:45";
          [record] = await tx
            .update(attendanceRecords)
            .set({
              lastOut: timeStr,
              workingHours: hours,
              isEarlyDeparture: isEarly,
              isMissingPunch: false,
            })
            .where(and(eq(attendanceRecords.id, existing.id), eq(attendanceRecords.tenantId, tid)))
            .returning();
        }

        const [log] = await tx
          .insert(attendanceFaceLogs)
          .values({
            tenantId: tid,
            employeeId: targetEmpId!,
            attendanceId: record.id,
            actionType: parsed.data.actionType,
            matchScore: Number(matchedSimilarity.toFixed(4)),
            livenessPassed: true,
            livenessChallenges: parsed.data.livenessChallenges,
            deviceInfo,
            ipAddress,
            status: "VERIFIED",
          })
          .returning();

        return { ok: true as const, savedRecord: record, faceLog: log };
      });
    } catch (dbErr: any) {
      console.error("Failed to save attendance record after face verification:", dbErr);
      return res.status(500).json({
        error: `Face verified, but saving attendance record failed: ${dbErr?.message || "Database error"}`,
      });
    }

    if (!txOutcome.ok) {
      return res.status(txOutcome.status).json({ error: txOutcome.error });
    }

    const { savedRecord, faceLog } = txOutcome;
    clearFailedAttempts(tid, req.auth!.userId);

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: `attendance.face_${parsed.data.actionType.toLowerCase()}`,
      resourceType: "attendance_record",
      resourceId: savedRecord.id,
      details: {
        employeeId: targetEmpId,
        employeeName: empRow.fullName,
        kioskMode,
        matchScore: Number(matchedSimilarity.toFixed(4)),
        livenessChallenges: parsed.data.livenessChallenges,
      },
      ipAddress,
    });

    res.json({
      verified: true,
      employeeId: empRow.id,
      employeeName: empRow.fullName,
      employeeCode: empRow.employeeCode,
      matchScore: Number(matchedSimilarity.toFixed(4)),
      record: savedRecord,
      log: faceLog,
    });
  } catch (err: any) {
    console.error("Face verify-punch failed:", err);
    res.status(500).json({ error: err?.message || "Failed to verify face attendance punch" });
  }
});

// Admin/HR Face Verification Audit Logs
router.get("/logs", requirePermission("attendance", "read"), async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const [logs, empList] = await Promise.all([
      db
        .select()
        .from(attendanceFaceLogs)
        .where(eq(attendanceFaceLogs.tenantId, tid))
        .orderBy(desc(attendanceFaceLogs.createdAt))
        .limit(150),
      db
        .select({
          id: employees.id,
          fullName: employees.fullName,
          employeeCode: employees.employeeCode,
          avatarUrl: employees.avatarUrl,
        })
        .from(employees)
        .where(eq(employees.tenantId, tid)),
    ]);

    const empMap = Object.fromEntries(empList.map((e) => [e.id, e]));

    res.json({
      logs: logs.map((l) => ({
        ...l,
        employeeName: empMap[l.employeeId]?.fullName || "Unknown",
        employeeCode: empMap[l.employeeId]?.employeeCode || "",
        avatarUrl: empMap[l.employeeId]?.avatarUrl || null,
      })),
    });
  } catch (err) {
    console.error("Failed to fetch face logs:", err);
    res.status(500).json({ error: "Failed to load face verification logs" });
  }
});

// Admin/HR revoke employee face profile (requires re-enrollment)
router.delete(
  "/profile/:employeeId",
  requirePermission("attendance", "update"),
  async (req: AuthRequest, res) => {
    try {
      const tid = req.auth!.tenantId;
      const empId = parsePositiveInt(req.params.employeeId);
      if (!empId) {
        return res.status(400).json({ error: "Invalid employee ID." });
      }
      const [updated] = await db
        .update(employeeFaceProfiles)
        .set({ isActive: false, updatedAt: new Date() })
        .where(
          and(
            eq(employeeFaceProfiles.tenantId, tid),
            eq(employeeFaceProfiles.employeeId, empId)
          )
        )
        .returning({ id: employeeFaceProfiles.id });

      if (!updated) {
        return res.status(404).json({ error: "Face profile not found" });
      }

      await recordAuditLog({
        tenantId: tid,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: "face_profile.revoke",
        resourceType: "employee_face_profile",
        resourceId: updated.id,
        details: { employeeId: empId },
        ipAddress: req.ip,
      });

      res.json({ revoked: true });
    } catch (err) {
      console.error("Failed to revoke face profile:", err);
      res.status(500).json({ error: "Failed to revoke face profile" });
    }
  }
);

// Biometric right-to-erasure: permanently purge biometric templates & mark consent withdrawn
router.delete("/profile/:employeeId/purge", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const empId = parsePositiveInt(req.params.employeeId);
    if (!empId) {
      return res.status(400).json({ error: "Invalid employee ID." });
    }
    const isSelf = req.auth!.employeeId === empId;
    const isPrivileged =
      isTenantWideScope(req.auth!) || Boolean(req.auth!.permissions?.attendance?.delete);
    if (!isSelf && !isPrivileged) {
      return res.status(403).json({ error: "Forbidden: Cannot purge another employee's biometric data." });
    }

    const [emp] = await db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.id, empId), eq(employees.tenantId, tid)))
      .limit(1);
    if (!emp) {
      return res.status(404).json({ error: "Employee not found in this workspace." });
    }

    await db.transaction(async (tx) => {
      await tx
        .delete(employeeFaceProfiles)
        .where(and(eq(employeeFaceProfiles.tenantId, tid), eq(employeeFaceProfiles.employeeId, empId)));
      await tx
        .delete(faceProfiles)
        .where(and(eq(faceProfiles.tenantId, tid), eq(faceProfiles.employeeId, empId)));
      await tx
        .update(faceConsentRecords)
        .set({ consentGiven: false, withdrawnAt: new Date() })
        .where(and(eq(faceConsentRecords.tenantId, tid), eq(faceConsentRecords.employeeId, empId)));
    });

    await recordAuditLog({
      tenantId: tid,
      actorUserId: req.auth!.userId,
      actorName: req.auth!.fullName,
      action: "biometric.data_purged",
      resourceType: "employee_face_profile",
      resourceId: empId,
      details: { employeeId: empId, selfRequested: isSelf },
      ipAddress: req.ip,
    });

    res.json({ purged: true });
  } catch (err) {
    console.error("Failed to purge biometric data:", err);
    res.status(500).json({ error: "Failed to purge biometric data" });
  }
});

// ============================================================================
// External ONVIF / RTSP IP Camera Management & Stream Proxy
// ============================================================================

router.get("/cameras", async (req: AuthRequest, res) => {
  try {
    const tid = req.auth!.tenantId;
    const [cams, branchList] = await Promise.all([
      db
        .select({
          id: attendanceCameras.id,
          name: attendanceCameras.name,
          cameraType: attendanceCameras.cameraType,
          onvifHost: attendanceCameras.onvifHost,
          onvifPort: attendanceCameras.onvifPort,
          rtspUrl: attendanceCameras.rtspUrl,
          username: attendanceCameras.username,
          branchId: attendanceCameras.branchId,
          isActive: attendanceCameras.isActive,
          createdAt: attendanceCameras.createdAt,
        })
        .from(attendanceCameras)
        .where(
          and(eq(attendanceCameras.tenantId, tid), eq(attendanceCameras.isActive, true))
        )
        .orderBy(attendanceCameras.id),
      db.select().from(branches).where(eq(branches.tenantId, tid)),
    ]);

    const branchMap = Object.fromEntries(branchList.map((b) => [b.id, b.name]));

    res.json({
      cameras: cams.map((c) => ({
        ...c,
        branchName: c.branchId ? branchMap[c.branchId] || "All Branches" : "All Branches",
      })),
    });
  } catch (err) {
    console.error("Failed to fetch attendance cameras:", err);
    res.status(500).json({ error: "Failed to load cameras" });
  }
});

router.post(
  "/cameras",
  requirePermission("attendance", "create"),
  async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        name: z.string().min(2),
        cameraType: z.enum(["WEBCAM", "ONVIF_RTSP"]).default("ONVIF_RTSP"),
        onvifHost: z.string().optional(),
        onvifPort: z.number().int().positive().max(65535).default(80),
        rtspUrl: z.string().optional(),
        username: z.string().optional(),
        password: z.string().optional(),
        branchId: z.number().int().positive().nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid camera configuration" });
      }

      if (
        parsed.data.cameraType === "ONVIF_RTSP" &&
        !parsed.data.rtspUrl?.trim() &&
        !parsed.data.onvifHost?.trim()
      ) {
        return res.status(400).json({
          error: "Provide either an RTSP URL or an ONVIF Host IP/hostname.",
        });
      }

      if (parsed.data.branchId) {
        const [br] = await db
          .select({ id: branches.id })
          .from(branches)
          .where(and(eq(branches.id, parsed.data.branchId), eq(branches.tenantId, req.auth!.tenantId)))
          .limit(1);
        if (!br) {
          return res.status(400).json({ error: "Selected branch does not belong to this organization." });
        }
      }

      if (parsed.data.rtspUrl?.trim()) {
        const rtspCheck = validateCameraRtspUrl(parsed.data.rtspUrl);
        if (!rtspCheck.ok) {
          return res.status(400).json({ error: rtspCheck.error });
        }
      }

      if (parsed.data.onvifHost?.trim()) {
        const host = parsed.data.onvifHost.trim();
        if (!/^[a-zA-Z0-9.:-]+$/.test(host) || host.startsWith("-") || host === "169.254.169.254") {
          return res.status(400).json({ error: "Invalid ONVIF host address." });
        }
      }

      const [created] = await db
        .insert(attendanceCameras)
        .values({
          tenantId: req.auth!.tenantId,
          name: parsed.data.name.trim(),
          cameraType: parsed.data.cameraType,
          onvifHost: parsed.data.onvifHost?.trim() || null,
          onvifPort: parsed.data.onvifPort,
          rtspUrl: parsed.data.rtspUrl?.trim() || null,
          username: parsed.data.username?.trim() || null,
          password: parsed.data.password || null,
          branchId: parsed.data.branchId ?? null,
          isActive: true,
        })
        .returning({
          id: attendanceCameras.id,
          name: attendanceCameras.name,
          cameraType: attendanceCameras.cameraType,
          onvifHost: attendanceCameras.onvifHost,
          onvifPort: attendanceCameras.onvifPort,
          rtspUrl: attendanceCameras.rtspUrl,
          username: attendanceCameras.username,
          branchId: attendanceCameras.branchId,
          isActive: attendanceCameras.isActive,
          createdAt: attendanceCameras.createdAt,
        });

      await recordAuditLog({
        tenantId: req.auth!.tenantId,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.fullName,
        action: "attendance_camera.create",
        resourceType: "attendance_camera",
        resourceId: created.id,
        details: { name: created.name, cameraType: created.cameraType },
        ipAddress: req.ip,
      });

      res.status(201).json({ camera: created });
    } catch (err: any) {
      console.error("Camera create failed:", err);
      res.status(500).json({ error: err?.message || "Failed to save camera configuration" });
    }
  }
);

router.delete(
  "/cameras/:id",
  requirePermission("attendance", "delete"),
  async (req: AuthRequest, res) => {
    try {
      const camId = parsePositiveInt(req.params.id);
      if (!camId) {
        return res.status(400).json({ error: "Invalid camera ID." });
      }
      const [updated] = await db
        .update(attendanceCameras)
        .set({ isActive: false })
        .where(
          and(
            eq(attendanceCameras.id, camId),
            eq(attendanceCameras.tenantId, req.auth!.tenantId)
          )
        )
        .returning({ id: attendanceCameras.id });

      if (!updated) {
        return res.status(404).json({ error: "Camera not found" });
      }
      res.json({ deleted: true });
    } catch (err) {
      console.error("Camera delete failed:", err);
      res.status(500).json({ error: "Failed to remove camera" });
    }
  }
);

// Live MJPEG stream proxy (RTSP -> multipart/x-mixed-replace via ffmpeg)
router.get("/stream/:cameraId", requirePermission("attendance", "read"), async (req: AuthRequest, res) => {
  const camId = parsePositiveInt(req.params.cameraId);
  if (!camId) {
    return res.status(400).json({ error: "Invalid camera ID." });
  }
  const [camera] = await db
    .select()
    .from(attendanceCameras)
    .where(
      and(
        eq(attendanceCameras.id, camId),
        eq(attendanceCameras.tenantId, req.auth!.tenantId),
        eq(attendanceCameras.isActive, true)
      )
    )
    .limit(1);

  if (!camera) {
    return res.status(404).json({ error: "Camera not found" });
  }

  const rtspUrl = buildEffectiveRtspUrl(camera);
  if (!rtspUrl) {
    return res.status(400).json({ error: "Camera RTSP URL is invalid or not configured" });
  }

  const boundary = "ffmpeg";
  const ff = spawn("ffmpeg", [
    "-rtsp_transport",
    "tcp",
    "-i",
    rtspUrl,
    "-f",
    "mpjpeg",
    "-q:v",
    "5",
    "-r",
    "10",
    "pipe:1",
  ]);

  let headersSent = false;

  ff.on("error", (err: NodeJS.ErrnoException) => {
    if (!headersSent && !res.headersSent) {
      const msg =
        err.code === "ENOENT"
          ? "FFmpeg is not installed on the server. Install FFmpeg to stream RTSP/ONVIF cameras."
          : `Camera stream error: ${err.message}`;
      res.status(503).json({ error: msg });
    }
  });

  ff.stdout.on("data", (chunk: Buffer) => {
    if (!headersSent) {
      headersSent = true;
      res.writeHead(200, {
        "Content-Type": `multipart/x-mixed-replace; boundary=${boundary}`,
        "Cache-Control": "no-cache, no-store, must-revalidate",
        Pragma: "no-cache",
        Connection: "keep-alive",
      });
    }
    res.write(chunk);
  });

  ff.on("close", () => {
    if (!res.writableEnded) {
      if (!headersSent && !res.headersSent) {
        res.status(502).json({ error: "Unable to connect to RTSP camera stream." });
      } else {
        res.end();
      }
    }
  });

  req.on("close", () => {
    ff.kill("SIGKILL");
  });
});

// Single JPEG snapshot fallback from RTSP stream
router.post("/capture-frame/:cameraId", requirePermission("attendance", "read"), async (req: AuthRequest, res) => {
  const camId = parsePositiveInt(req.params.cameraId);
  if (!camId) {
    return res.status(400).json({ error: "Invalid camera ID." });
  }
  const [camera] = await db
    .select()
    .from(attendanceCameras)
    .where(
      and(
        eq(attendanceCameras.id, camId),
        eq(attendanceCameras.tenantId, req.auth!.tenantId),
        eq(attendanceCameras.isActive, true)
      )
    )
    .limit(1);

  if (!camera) {
    return res.status(404).json({ error: "Camera not found" });
  }

  const rtspUrl = buildEffectiveRtspUrl(camera);
  if (!rtspUrl) {
    return res.status(400).json({ error: "Camera RTSP URL is not configured" });
  }

  const ff = spawn("ffmpeg", [
    "-rtsp_transport",
    "tcp",
    "-i",
    rtspUrl,
    "-frames:v",
    "1",
    "-f",
    "image2",
    "-vcodec",
    "mjpeg",
    "pipe:1",
  ]);

  const chunks: Buffer[] = [];
  ff.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));

  ff.on("error", (err: NodeJS.ErrnoException) => {
    if (!res.headersSent) {
      const msg =
        err.code === "ENOENT"
          ? "FFmpeg is not installed on the server."
          : `Snapshot error: ${err.message}`;
      res.status(503).json({ error: msg });
    }
  });

  ff.on("close", (code) => {
    if (res.headersSent) return;
    if (code === 0 && chunks.length > 0) {
      res.setHeader("Content-Type", "image/jpeg");
      res.send(Buffer.concat(chunks));
    } else {
      res.status(502).json({ error: "Failed to capture frame from RTSP camera." });
    }
  });
});

export default router;
