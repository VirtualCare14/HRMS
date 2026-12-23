import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { AuthRequest } from "./auth.ts";

export interface RequestWithId extends Request {
  requestId?: string;
}

export type ErrorCategory =
  | "auth"
  | "authorization"
  | "validation"
  | "not_found"
  | "conflict"
  | "rate_limit"
  | "database"
  | "external_integration"
  | "internal";

interface RouteMetric {
  count: number;
  errorCount: number;
  totalDurationMs: number;
  maxDurationMs: number;
  recentDurations: number[];
}

const startedAt = Date.now();
const routeMetrics = new Map<string, RouteMetric>();
const errorCategoryCounts = new Map<ErrorCategory, number>();
let totalRequests = 0;
let totalErrors = 0;

function normalizeRouteKey(req: Request): string {
  const base = `${req.baseUrl || ""}${req.path || req.url.split("?")[0]}`;
  return `${req.method} ${base.replace(/\/\d+(?=\/|$)/g, "/:id")}`;
}

export function categorizeStatus(status: number): ErrorCategory | null {
  if (status === 401) return "auth";
  if (status === 403) return "authorization";
  if (status === 400 || status === 422) return "validation";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 429) return "rate_limit";
  if (status === 502 || status === 503 || status === 504) return "external_integration";
  if (status >= 500) return "internal";
  return null;
}

function logStructured(level: "info" | "warn" | "error", payload: Record<string, unknown>) {
  const entry = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    service: "stratahr-api",
    ...payload,
  });
  if (level === "error") console.error(entry);
  else if (level === "warn") console.warn(entry);
  else if (process.env.NODE_ENV !== "test") console.log(entry);
}

/**
 * Security headers compatible with AI Studio iframe previews.
 * Intentionally omits X-Frame-Options so embedded previews keep working.
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-XSS-Protection", "0");
  res.setHeader(
    "Permissions-Policy",
    "camera=(self), geolocation=(self), microphone=()"
  );
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
}

/**
 * Safe CORS handler for API routes. Never emits wildcard '*' on authenticated endpoints.
 */
export function safeCors(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin;
  if (origin) {
    const allowedRaw = process.env.ALLOWED_ORIGINS || "";
    const allowedSet = new Set(
      allowedRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    );
    const reqHost = req.headers["x-forwarded-host"] || req.headers.host;
    let sameHost = false;
    if (reqHost) {
      try {
        sameHost = new URL(origin).host === String(reqHost).split(",")[0].trim();
      } catch {
        sameHost = false;
      }
    }

    if (sameHost || allowedSet.has(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader(
        "Access-Control-Allow-Methods",
        "GET,POST,PUT,PATCH,DELETE,OPTIONS"
      );
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type,Authorization,x-tenant-id,x-request-id,Idempotency-Key"
      );
      res.setHeader("Access-Control-Expose-Headers", "x-request-id");
    }
  }
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  next();
}

/**
 * Assigns a correlation request ID, measures latency, records metrics,
 * and emits structured JSON logs for API requests.
 */
export function requestObservability(req: RequestWithId, res: Response, next: NextFunction) {
  const incomingId = req.headers["x-request-id"];
  const safeIncoming =
    typeof incomingId === "string" && /^[a-zA-Z0-9._-]{8,64}$/.test(incomingId)
      ? incomingId
      : null;
  const requestId = safeIncoming || crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("x-request-id", requestId);

  const startNs = process.hrtime.bigint();
  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    const isApi = req.originalUrl.startsWith("/api");
    if (!isApi) return;

    totalRequests += 1;
    const key = normalizeRouteKey(req);
    const metric = routeMetrics.get(key) ?? {
      count: 0,
      errorCount: 0,
      totalDurationMs: 0,
      maxDurationMs: 0,
      recentDurations: [],
    };
    metric.count += 1;
    metric.totalDurationMs += durationMs;
    if (durationMs > metric.maxDurationMs) metric.maxDurationMs = durationMs;
    metric.recentDurations.push(durationMs);
    if (metric.recentDurations.length > 100) metric.recentDurations.shift();

    const category = categorizeStatus(res.statusCode);
    if (res.statusCode >= 400) {
      totalErrors += 1;
      metric.errorCount += 1;
      if (category) {
        errorCategoryCounts.set(category, (errorCategoryCounts.get(category) ?? 0) + 1);
      }
    }
    routeMetrics.set(key, metric);

    const authReq = req as AuthRequest;
    const logPayload: Record<string, unknown> = {
      requestId,
      method: req.method,
      path: req.originalUrl.split("?")[0],
      status: res.statusCode,
      durationMs: Number(durationMs.toFixed(2)),
      ...(authReq.auth ? { tenantId: authReq.auth.tenantId, userId: authReq.auth.userId } : {}),
      ...(category ? { errorCategory: category } : {}),
    };

    if (res.statusCode >= 500) {
      logStructured("error", logPayload);
    } else if (res.statusCode >= 400 || durationMs > 1500) {
      logStructured("warn", logPayload);
    } else if (req.method !== "GET" || process.env.LOG_ALL_REQUESTS === "true") {
      logStructured("info", logPayload);
    }
  });

  next();
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

export function getMetricsSnapshot() {
  const routes = Array.from(routeMetrics.entries()).map(([route, m]) => ({
    route,
    count: m.count,
    errorCount: m.errorCount,
    avgMs: Number((m.totalDurationMs / Math.max(1, m.count)).toFixed(2)),
    p95Ms: percentile(m.recentDurations, 95),
    maxMs: Number(m.maxDurationMs.toFixed(2)),
  }));

  return {
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    totalRequests,
    totalErrors,
    errorRate: totalRequests > 0 ? Number((totalErrors / totalRequests).toFixed(4)) : 0,
    errorCategories: Object.fromEntries(errorCategoryCounts.entries()),
    routes: routes.sort((a, b) => b.count - a.count).slice(0, 50),
  };
}

/**
 * In-memory Idempotency-Key guard for critical mutating POST endpoints.
 * Scoped per (tenantId, userId, method, path, key) with automatic TTL expiry.
 */
interface CachedIdempotencyEntry {
  status: number;
  body: unknown;
  expiresAt: number;
}

const idempotencyCache = new Map<string, CachedIdempotencyEntry>();
const IDEMPOTENCY_TTL_MS = 10 * 60_000;

export function clearIdempotencyCacheForTests() {
  idempotencyCache.clear();
}

export function idempotencyGuard(req: AuthRequest, res: Response, next: NextFunction) {
  const rawKey = req.headers["idempotency-key"];
  if (typeof rawKey !== "string" || !rawKey.trim()) {
    return next();
  }
  const key = rawKey.trim();
  if (!/^[a-zA-Z0-9._:-]{8,128}$/.test(key)) {
    return res.status(400).json({
      error: "Invalid Idempotency-Key header (8–128 alphanumeric, '.', '_', ':', or '-' chars).",
    });
  }

  const now = Date.now();
  if (idempotencyCache.size > 2000) {
    for (const [k, entry] of idempotencyCache.entries()) {
      if (entry.expiresAt < now) idempotencyCache.delete(k);
    }
  }

  const tenantPart = req.auth?.tenantId ?? "anon";
  const userPart = req.auth?.userId ?? req.ip ?? "anon";
  const cacheKey = `${tenantPart}:${userPart}:${req.method}:${req.originalUrl.split("?")[0]}:${key}`;

  const existing = idempotencyCache.get(cacheKey);
  if (existing && existing.expiresAt >= now) {
    res.setHeader("x-idempotent-replay", "true");
    return res.status(existing.status).json(existing.body);
  }

  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.statusCode >= 200 && res.statusCode < 500) {
      idempotencyCache.set(cacheKey, {
        status: res.statusCode,
        body,
        expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
      });
    }
    return originalJson(body);
  }) as Response["json"];

  next();
}

/**
 * Centralized Express error handler with correlation ID and safe error messages.
 */
export function centralizedErrorHandler(
  err: unknown,
  req: RequestWithId,
  res: Response,
  _next: NextFunction
) {
  const requestId = req.requestId || "unknown";
  const errObj = err as { status?: number; statusCode?: number; message?: string; type?: string; code?: string };

  let status = errObj?.status || errObj?.statusCode || 500;
  let message = "An unexpected server error occurred.";
  let category: ErrorCategory = "internal";

  if (errObj?.type === "entity.parse.failed") {
    status = 400;
    message = "Invalid JSON payload.";
    category = "validation";
  } else if (errObj?.type === "entity.too.large") {
    status = 413;
    message = "Request payload exceeds the maximum allowed size.";
    category = "validation";
  } else if (status >= 400 && status < 500 && errObj?.message) {
    message = errObj.message;
    category = categorizeStatus(status) || "validation";
  }

  errorCategoryCounts.set(category, (errorCategoryCounts.get(category) ?? 0) + 1);

  logStructured("error", {
    requestId,
    method: req.method,
    path: req.originalUrl.split("?")[0],
    status,
    errorCategory: category,
    errorMessage: errObj?.message || String(err),
  });

  if (res.headersSent) {
    return;
  }

  res.status(status).json({
    error: message,
    code: category.toUpperCase(),
    requestId,
  });
}
