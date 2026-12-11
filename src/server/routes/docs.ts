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
      "/auth/workspaces": { get: { summary: "List available demo & tenant workspaces" } },
      "/auth/login": { post: { summary: "Authenticate via Workspace Code or Subdomain + Email/Mobile + Password" } },
      "/auth/me": { get: { summary: "Resolve authenticated user, role permissions, and active tenant" } },
      "/organization": { get: { summary: "Fetch organization profile, branches, departments, designations, holidays, hierarchy" } },
      "/employees": {
        get: { summary: "Paginated, searchable, filterable employee directory" },
        post: { summary: "Onboard new employee and initialize leave balances" },
      },
      "/employees/{id}": {
        get: { summary: "Full employee profile, documents, attendance, leave, and employment history" },
        put: { summary: "Update employee details, transfers, promotions, or manager changes" },
      },
      "/attendance": { get: { summary: "Query daily/monthly attendance logs by department, branch, or status" } },
      "/attendance/clock": { post: { summary: "ESS web clock-in / clock-out punch" } },
      "/attendance/biometric": { get: { summary: "List registered biometric terminals and configuration status" } },
      "/shifts": { get: { summary: "Fetch shifts, calendar roster assignments, and shift change requests" } },
      "/leave": { get: { summary: "Fetch leave types, employee balances, and leave request queue" } },
      "/communication/notifications": { get: { summary: "Fetch user in-app notifications" } },
      "/communication/announcements": { get: { summary: "List & publish targeted announcements" } },
      "/dashboard/overview": { get: { summary: "Role-adapted executive, HR, manager, or employee dashboard" } },
      "/dashboard/reports": { get: { summary: "Phase 1 headcount, attendance, late arrival, shift, and leave utilization reports" } },
    },
  });
});

export default router;
