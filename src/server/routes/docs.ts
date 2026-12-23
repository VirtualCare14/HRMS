import { Router } from "express";

const router = Router();

router.get("/docs.json", (_req, res) => {
  res.json({
    openapi: "3.0.3",
    info: {
      title: "StrataHR Enterprise Multi-Tenant HRMS API",
      version: "1.0.0",
      description:
        "Modular Monolith REST API scoped by authenticated tenant context, JWT/Firebase verification, and granular RBAC.",
    },
    servers: [{ url: "/api", description: "Application API Base" }],
    paths: {
      "/health": { get: { summary: "Service uptime and database connectivity health check" } },
      "/metrics": { get: { summary: "Platform-admin operational request latency and error metrics snapshot" } },
      "/auth/workspaces": { get: { summary: "List available demo & tenant workspaces" } },
      "/auth/login": { post: { summary: "Authenticate via Workspace Code or Subdomain + Email/Mobile + Password (with account lockout)" } },
      "/auth/logout-all": { post: { summary: "Revoke all active sessions for the authenticated user" } },
      "/auth/me": { get: { summary: "Resolve authenticated user, role permissions, and active tenant" } },
      "/organization": { get: { summary: "Fetch organization profile, branches, departments, designations, holidays, hierarchy" } },
      "/employees": {
        get: { summary: "Paginated, searchable, filterable employee directory" },
        post: { summary: "Onboard new employee and initialize leave balances" },
      },
      "/employees/duplicates": { get: { summary: "Detect potential duplicate employees by email or phone within tenant" } },
      "/employees/bulk-import/preview": { post: { summary: "Validate and preview bulk employee CSV rows before import" } },
      "/employees/{id}": {
        get: { summary: "Full employee profile, documents, attendance, leave, and employment history" },
        put: { summary: "Update employee details, transfers, promotions, or manager changes" },
      },
      "/attendance": { get: { summary: "Query daily/monthly attendance logs by department, branch, or status" } },
      "/attendance/clock": { post: { summary: "ESS web clock-in / clock-out punch (supports Idempotency-Key)" } },
      "/attendance/export": { get: { summary: "Role-scoped attendance CSV export with overtime hours and formula escaping" } },
      "/attendance/biometric": { get: { summary: "List registered biometric terminals and configuration status" } },
      "/attendance/face/consent": {
        get: { summary: "Fetch biometric face recognition consent status" },
        post: { summary: "Record biometric consent with policy version" },
      },
      "/attendance/face/consent/withdraw": { post: { summary: "Withdraw biometric consent and revoke active face templates" } },
      "/attendance/face/profile/{employeeId}/purge": { delete: { summary: "Permanently purge biometric templates for right-to-erasure compliance" } },
      "/shifts": { get: { summary: "Fetch role-scoped shifts, calendar roster assignments, and shift change requests" } },
      "/shifts/assign": { post: { summary: "Assign employees to roster dates transactionally with rest-gap conflict warnings" } },
      "/leave": { get: { summary: "Fetch leave types, employee balances, and leave request queue" } },
      "/leave/requests": { post: { summary: "Submit leave request with overlap detection (supports Idempotency-Key)" } },
      "/leave/balances/adjust": { post: { summary: "Audited HR leave balance adjustment" } },
      "/communication/notifications": { get: { summary: "Fetch filtered user in-app notifications (q, category, unreadOnly)" } },
      "/communication/announcements": { get: { summary: "List & publish targeted announcements with scoped notifications" } },
      "/access/audit-logs/export": { get: { summary: "Export tenant audit logs as CSV" } },
      "/dashboard/overview": { get: { summary: "Role-adapted executive, HR, manager, or employee dashboard" } },
      "/dashboard/reports": { get: { summary: "Role-gated headcount, attendance, overtime, absenteeism, shift, and leave reports" } },
    },
  });
});

export default router;
