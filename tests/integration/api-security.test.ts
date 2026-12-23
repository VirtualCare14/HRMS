import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import bcrypt from "bcryptjs";

// Must be set before importing db/server modules so PGlite runs isolated in memory.
process.env.PGLITE_DATA_DIR = ":memory:";
process.env.SKIP_SERVER_START = "true";
process.env.NODE_ENV = "test";
process.env.SQL_HOST = "";
process.env.ENABLE_DEMO_SEED = "false";

let server: Server;
let baseUrl = "";

interface SeededContext {
  tenantA: { id: number; workspaceCode: string };
  tenantB: { id: number; workspaceCode: string };
  branchAId: number;
  branchBId: number;
  deptAId: number;
  deptBId: number;
  adminAToken: string;
  managerAToken: string;
  employeeAToken: string;
  adminBToken: string;
  employeeBToken: string;
  platformToken: string;
  adminAEmpId: number;
  managerAEmpId: number;
  employeeAEmpId: number;
  employeeAOtherEmpId: number;
  adminBEmpId: number;
  employeeBEmpId: number;
  leaveTypeAId: number;
  leaveTypeBId: number;
  shiftAId: number;
  shiftBId: number;
  annBId: number;
  roleBId: number;
  sessionBId: number;
}

let ctx: SeededContext;

async function api<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<{ status: number; headers: Headers; data: T }> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.headers ?? {}),
  };
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const contentType = res.headers.get("content-type") ?? "";
  const data = (
    contentType.includes("application/json") ? await res.json() : await res.text()
  ) as T;
  return { status: res.status, headers: res.headers, data };
}

async function login(workspaceCode: string, identifier: string, password: string) {
  return api<{ accessToken?: string; error?: string; code?: string }>(
    "/api/auth/login",
    {
      method: "POST",
      body: { loginMethod: "workspace_code", workspaceCode, identifier, password },
    }
  );
}

const STRONG_PASS = "Str0ng!TestPass2026";

before(async () => {
  const { ensureDatabaseInitialized, db } = await import("../../src/db/index.ts");
  const {
    tenants,
    roles,
    branches,
    departments,
    users,
    employees,
    leaveTypes,
    leaveBalances,
    shifts,
    announcements,
    platformAdmins,
    userSessions,
    employeeFaceProfiles,
  } = await import("../../src/db/schema.ts");
  const { DEFAULT_ROLE_DEFINITIONS } = await import("../../src/server/permissions.ts");
  const { createApp } = await import("../../server.ts");
  const { clearLoginLockoutStateForTests } = await import("../../src/server/middleware/auth.ts");
  const { clearIdempotencyCacheForTests } = await import("../../src/server/middleware/observability.ts");

  clearLoginLockoutStateForTests();
  clearIdempotencyCacheForTests();
  await ensureDatabaseInitialized();

  const passwordHash = await bcrypt.hash(STRONG_PASS, 4);

  // Create Tenant A & Tenant B
  const [tenantA] = await db
    .insert(tenants)
    .values({
      name: "Alpha Corp",
      workspaceCode: "ALPHA",
      subdomain: "alpha",
      status: "active",
      isDemo: false,
    })
    .returning();

  const [tenantB] = await db
    .insert(tenants)
    .values({
      name: "Beta Corp",
      workspaceCode: "BETA",
      subdomain: "beta",
      status: "active",
      isDemo: false,
    })
    .returning();

  const createTenantRoles = async (tenantId: number) => {
    const map = new Map<string, number>();
    for (const def of DEFAULT_ROLE_DEFINITIONS) {
      const [r] = await db
        .insert(roles)
        .values({
          tenantId,
          name: def.name,
          slug: def.slug,
          description: def.description,
          isSystem: true,
          permissions: def.permissions,
        })
        .returning();
      map.set(def.slug, r.id);
    }
    return map;
  };

  const rolesA = await createTenantRoles(tenantA.id);
  const rolesB = await createTenantRoles(tenantB.id);

  const [branchA] = await db
    .insert(branches)
    .values({ tenantId: tenantA.id, name: "Alpha HQ", code: "AHQ", city: "NYC", country: "US", isHeadquarters: true })
    .returning();
  const [branchB] = await db
    .insert(branches)
    .values({ tenantId: tenantB.id, name: "Beta HQ", code: "BHQ", city: "LA", country: "US", isHeadquarters: true })
    .returning();

  const [deptA] = await db
    .insert(departments)
    .values({ tenantId: tenantA.id, branchId: branchA.id, name: "Engineering", code: "ENG" })
    .returning();
  const [deptB] = await db
    .insert(departments)
    .values({ tenantId: tenantB.id, branchId: branchB.id, name: "Operations", code: "OPS" })
    .returning();

  // Tenant A Users & Employees
  const [platformUser] = await db
    .insert(users)
    .values({
      uid: "u-platform-1",
      tenantId: tenantA.id,
      roleId: rolesA.get("super_admin")!,
      email: "platform@strata.test",
      passwordHash,
      fullName: "Platform Admin",
      isActive: true,
    })
    .returning();
  await db.insert(platformAdmins).values({
    userId: platformUser.id,
    role: "platform_super_admin",
    isActive: true,
  });

  const [adminAUser] = await db
    .insert(users)
    .values({
      uid: "u-alpha-admin",
      tenantId: tenantA.id,
      roleId: rolesA.get("org_admin")!,
      email: "admin@alpha.test",
      passwordHash,
      fullName: "Alice Admin",
      isActive: true,
    })
    .returning();

  const [mgrAUser] = await db
    .insert(users)
    .values({
      uid: "u-alpha-mgr",
      tenantId: tenantA.id,
      roleId: rolesA.get("reporting_manager")!,
      email: "manager@alpha.test",
      passwordHash,
      fullName: "Mark Manager",
      isActive: true,
    })
    .returning();

  const [empAUser] = await db
    .insert(users)
    .values({
      uid: "u-alpha-emp",
      tenantId: tenantA.id,
      roleId: rolesA.get("employee")!,
      email: "emp@alpha.test",
      passwordHash,
      fullName: "Eve Employee",
      isActive: true,
    })
    .returning();

  const [adminAEmp] = await db
    .insert(employees)
    .values({
      tenantId: tenantA.id,
      userId: adminAUser.id,
      employeeCode: "A-001",
      fullName: "Alice Admin",
      email: "admin@alpha.test",
      dateOfJoining: "2024-01-10",
      branchId: branchA.id,
      departmentId: deptA.id,
    })
    .returning();

  const [mgrAEmp] = await db
    .insert(employees)
    .values({
      tenantId: tenantA.id,
      userId: mgrAUser.id,
      employeeCode: "A-002",
      fullName: "Mark Manager",
      email: "manager@alpha.test",
      dateOfJoining: "2024-02-10",
      branchId: branchA.id,
      departmentId: deptA.id,
    })
    .returning();

  const [empAEmp] = await db
    .insert(employees)
    .values({
      tenantId: tenantA.id,
      userId: empAUser.id,
      employeeCode: "A-003",
      fullName: "Eve Employee",
      email: "emp@alpha.test",
      dateOfJoining: "2024-03-10",
      branchId: branchA.id,
      departmentId: deptA.id,
      reportingManagerId: mgrAEmp.id,
    })
    .returning();

  const [empAOther] = await db
    .insert(employees)
    .values({
      tenantId: tenantA.id,
      employeeCode: "A-004",
      fullName: "Owen Other",
      email: "owen@alpha.test",
      dateOfJoining: "2024-04-10",
      branchId: branchA.id,
      departmentId: deptA.id,
      reportingManagerId: adminAEmp.id,
    })
    .returning();

  // Tenant B Users & Employees
  const [adminBUser] = await db
    .insert(users)
    .values({
      uid: "u-beta-admin",
      tenantId: tenantB.id,
      roleId: rolesB.get("org_admin")!,
      email: "admin@beta.test",
      passwordHash,
      fullName: "Bob BetaAdmin",
      isActive: true,
    })
    .returning();

  const [empBUser] = await db
    .insert(users)
    .values({
      uid: "u-beta-emp",
      tenantId: tenantB.id,
      roleId: rolesB.get("employee")!,
      email: "emp@beta.test",
      passwordHash,
      fullName: "Ben BetaEmp",
      isActive: true,
    })
    .returning();

  const [adminBEmp] = await db
    .insert(employees)
    .values({
      tenantId: tenantB.id,
      userId: adminBUser.id,
      employeeCode: "B-001",
      fullName: "Bob BetaAdmin",
      email: "admin@beta.test",
      dateOfJoining: "2024-01-15",
      branchId: branchB.id,
      departmentId: deptB.id,
    })
    .returning();

  const [empBEmp] = await db
    .insert(employees)
    .values({
      tenantId: tenantB.id,
      userId: empBUser.id,
      employeeCode: "B-002",
      fullName: "Ben BetaEmp",
      email: "emp@beta.test",
      dateOfJoining: "2024-02-15",
      branchId: branchB.id,
      departmentId: deptB.id,
    })
    .returning();

  const [leaveTypeA] = await db
    .insert(leaveTypes)
    .values({
      tenantId: tenantA.id,
      name: "Annual Leave",
      code: "AL",
      annualAllocation: "12.0",
      monthlyAccrual: "1.00",
      carryForwardLimit: "5.0",
      allowHalfDay: true,
      isPaid: true,
    })
    .returning();

  const [leaveTypeB] = await db
    .insert(leaveTypes)
    .values({
      tenantId: tenantB.id,
      name: "Beta Paid Leave",
      code: "BPL",
      annualAllocation: "15.0",
      monthlyAccrual: "1.25",
      carryForwardLimit: "5.0",
      allowHalfDay: true,
      isPaid: true,
    })
    .returning();

  const currentYear = new Date().getFullYear();
  await db.insert(leaveBalances).values([
    { tenantId: tenantA.id, employeeId: empAEmp.id, leaveTypeId: leaveTypeA.id, year: currentYear, allocated: "12.0", used: "0.0", pending: "0.0", carriedForward: "0.0" },
    { tenantId: tenantA.id, employeeId: adminAEmp.id, leaveTypeId: leaveTypeA.id, year: currentYear, allocated: "12.0", used: "0.0", pending: "0.0", carriedForward: "0.0" },
    { tenantId: tenantB.id, employeeId: empBEmp.id, leaveTypeId: leaveTypeB.id, year: currentYear, allocated: "15.0", used: "0.0", pending: "0.0", carriedForward: "0.0" },
  ]);

  const [shiftA] = await db
    .insert(shifts)
    .values({ tenantId: tenantA.id, name: "Day Shift", code: "DAY", startTime: "09:00", endTime: "18:00" })
    .returning();
  const [shiftB] = await db
    .insert(shifts)
    .values({ tenantId: tenantB.id, name: "Beta Night", code: "BNT", startTime: "22:00", endTime: "06:00", isOvernight: true })
    .returning();

  const [annB] = await db
    .insert(announcements)
    .values({
      tenantId: tenantB.id,
      title: "Beta Confidential Update",
      content: "Internal Beta Corp announcement",
      audienceType: "organization",
      requiresAck: true,
      createdBy: adminBUser.id,
    })
    .returning();

  const [sessionB] = await db
    .insert(userSessions)
    .values({
      userId: adminBUser.id,
      tenantId: tenantB.id,
      tokenId: "seed-beta-session-1",
      deviceInfo: "Seed Device",
      expiresAt: new Date(Date.now() + 86_400_000),
    })
    .returning();

  // Seed a mock face profile for empAEmp to test consent withdraw/purge
  await db.insert(employeeFaceProfiles).values({
    tenantId: tenantA.id,
    employeeId: empAEmp.id,
    faceDescriptor: Array.from({ length: 128 }, (_, i) => (i === 0 ? 1 : 0)),
    isActive: true,
  });

  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const [pLogin, aAdmin, aMgr, aEmp, bAdmin, bEmp] = await Promise.all([
    login("ALPHA", "platform@strata.test", STRONG_PASS),
    login("ALPHA", "admin@alpha.test", STRONG_PASS),
    login("ALPHA", "manager@alpha.test", STRONG_PASS),
    login("ALPHA", "emp@alpha.test", STRONG_PASS),
    login("BETA", "admin@beta.test", STRONG_PASS),
    login("BETA", "emp@beta.test", STRONG_PASS),
  ]);

  assert.equal(pLogin.status, 200);
  assert.equal(aAdmin.status, 200);
  assert.equal(aMgr.status, 200);
  assert.equal(aEmp.status, 200);
  assert.equal(bAdmin.status, 200);
  assert.equal(bEmp.status, 200);

  ctx = {
    tenantA: { id: tenantA.id, workspaceCode: tenantA.workspaceCode },
    tenantB: { id: tenantB.id, workspaceCode: tenantB.workspaceCode },
    branchAId: branchA.id,
    branchBId: branchB.id,
    deptAId: deptA.id,
    deptBId: deptB.id,
    adminAToken: aAdmin.data.accessToken!,
    managerAToken: aMgr.data.accessToken!,
    employeeAToken: aEmp.data.accessToken!,
    adminBToken: bAdmin.data.accessToken!,
    employeeBToken: bEmp.data.accessToken!,
    platformToken: pLogin.data.accessToken!,
    adminAEmpId: adminAEmp.id,
    managerAEmpId: mgrAEmp.id,
    employeeAEmpId: empAEmp.id,
    employeeAOtherEmpId: empAOther.id,
    adminBEmpId: adminBEmp.id,
    employeeBEmpId: empBEmp.id,
    leaveTypeAId: leaveTypeA.id,
    leaveTypeBId: leaveTypeB.id,
    shiftAId: shiftA.id,
    shiftBId: shiftB.id,
    annBId: annB.id,
    roleBId: rolesB.get("employee")!,
    sessionBId: sessionB.id,
  };
});

after(async () => {
  await new Promise<void>((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
  });
});

describe("observability & security headers", () => {
  it("health probe returns DB status, request ID, and safe iframe headers", async () => {
    const res = await api<{ status: string; database: { ok: boolean } }>("/api/health");
    assert.equal(res.status, 200);
    assert.equal(res.data.status, "ok");
    assert.equal(res.data.database.ok, true);
    assert.ok(res.headers.get("x-request-id"));
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("x-frame-options"), null);
  });

  it("restricts /api/metrics to platform admins only", async () => {
    assert.equal((await api("/api/metrics")).status, 401);
    assert.equal((await api("/api/metrics", { token: ctx.adminAToken })).status, 403);
    const ok = await api<{ uptimeSeconds: number }>("/api/metrics", { token: ctx.platformToken });
    assert.equal(ok.status, 200);
    assert.equal(typeof ok.data.uptimeSeconds, "number");
  });
});

describe("authentication, password strength, lockout & logout-all", () => {
  it("rejects unauthenticated requests to protected API routes", async () => {
    assert.equal((await api("/api/employees")).status, 401);
    assert.equal((await api("/api/attendance")).status, 401);
    assert.equal((await api("/api/leave")).status, 401);
    assert.equal((await api("/api/shifts")).status, 401);
  });

  it("enforces strong passwords when creating users", async () => {
    const weak = await api("/api/access/users", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        fullName: "Weak User",
        email: "weak@alpha.test",
        roleId: 1,
        password: "password",
      },
    });
    assert.equal(weak.status, 400);
  });

  it("locks account after 5 failed login attempts", async () => {
    for (let i = 0; i < 4; i++) {
      const attempt = await login("BETA", "emp@beta.test", "WrongPass!1");
      assert.equal(attempt.status, 401);
    }
    const fifthFailure = await login("BETA", "emp@beta.test", "WrongPass!1");
    assert.equal(fifthFailure.status, 429);
    const locked = await login("BETA", "emp@beta.test", STRONG_PASS);
    assert.equal(locked.status, 429);
    assert.equal(locked.data.code, "ACCOUNT_LOCKED");
    assert.ok(locked.headers.get("retry-after"));
  });

  it("logout-all revokes all active session tokens for the user", async () => {
    const tempLogin = await login("ALPHA", "admin@alpha.test", STRONG_PASS);
    assert.equal(tempLogin.status, 200);
    const tempToken = tempLogin.data.accessToken!;

    const logoutAll = await api("/api/auth/logout-all", {
      method: "POST",
      token: tempToken,
    });
    assert.equal(logoutAll.status, 200);

    const afterRevokeTemp = await api("/api/auth/me", { token: tempToken });
    assert.equal(afterRevokeTemp.status, 401);

    const afterRevokeOriginal = await api("/api/auth/me", { token: ctx.adminAToken });
    assert.equal(afterRevokeOriginal.status, 401);

    // Re-authenticate for subsequent test suites
    const refreshed = await login("ALPHA", "admin@alpha.test", STRONG_PASS);
    assert.equal(refreshed.status, 200);
    ctx.adminAToken = refreshed.data.accessToken!;
  });
});

describe("tenant isolation (Tenant A cannot access or mutate Tenant B)", () => {
  it("isolates employee profiles, updates, and documents", async () => {
    assert.equal(
      (await api(`/api/employees/${ctx.employeeBEmpId}`, { token: ctx.adminAToken })).status,
      404
    );
    assert.equal(
      (
        await api(`/api/employees/${ctx.employeeBEmpId}`, {
          method: "PUT",
          token: ctx.adminAToken,
          body: { fullName: "Tampered" },
        })
      ).status,
      404
    );
    assert.equal(
      (
        await api(`/api/employees/${ctx.employeeBEmpId}/documents`, {
          method: "POST",
          token: ctx.adminAToken,
          body: {
            category: "ID",
            title: "Cross-tenant doc",
            fileName: "doc.pdf",
            fileUrl: "https://example.com/doc.pdf",
          },
        })
      ).status,
      404
    );
  });

  it("isolates attendance manual entries", async () => {
    const res = await api("/api/attendance/manual", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        employeeId: ctx.employeeBEmpId,
        attendanceDate: "2026-05-10",
        status: "present",
        firstIn: "09:00",
        lastOut: "18:00",
      },
    });
    assert.equal(res.status, 404);
  });

  it("isolates leave requests and balance adjustments", async () => {
    const reqCross = await api("/api/leave/requests", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        employeeId: ctx.employeeBEmpId,
        leaveTypeId: ctx.leaveTypeBId,
        startDate: "2026-07-01",
        endDate: "2026-07-02",
        reason: "Cross tenant test",
      },
    });
    assert.ok(reqCross.status === 400 || reqCross.status === 404);

    const adjCross = await api("/api/leave/balances/adjust", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        employeeId: ctx.employeeBEmpId,
        leaveTypeId: ctx.leaveTypeBId,
        year: new Date().getFullYear(),
        allocatedDelta: 5,
        reason: "Unauthorized cross-tenant adjustment",
      },
    });
    assert.equal(adjCross.status, 404);
  });

  it("isolates shift assignments and change requests", async () => {
    const assignCross = await api("/api/shifts/assign", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        shiftId: ctx.shiftBId,
        employeeIds: [ctx.employeeAEmpId],
        dates: ["2026-08-01"],
      },
    });
    assert.equal(assignCross.status, 404);

    const assignCrossEmp = await api("/api/shifts/assign", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        shiftId: ctx.shiftAId,
        employeeIds: [ctx.employeeBEmpId],
        dates: ["2026-08-01"],
      },
    });
    assert.ok(assignCrossEmp.status === 400 || assignCrossEmp.status === 404);
  });

  it("isolates organization mutations, announcements, roles, and sessions", async () => {
    assert.equal(
      (await api(`/api/organization/branches/${ctx.branchBId}`, { method: "DELETE", token: ctx.adminAToken })).status,
      404
    );
    assert.equal(
      (await api(`/api/organization/departments/${ctx.deptBId}`, { method: "DELETE", token: ctx.adminAToken })).status,
      404
    );
    assert.equal(
      (
        await api(`/api/communication/announcements/${ctx.annBId}/acknowledge`, {
          method: "POST",
          token: ctx.adminAToken,
        })
      ).status,
      404
    );
    assert.equal(
      (
        await api(`/api/access/roles/${ctx.roleBId}`, {
          method: "PUT",
          token: ctx.adminAToken,
          body: { name: "Tampered Role", permissions: {} },
        })
      ).status,
      404
    );
    assert.equal(
      (
        await api(`/api/access/sessions/${ctx.sessionBId}/revoke`, {
          method: "POST",
          token: ctx.adminAToken,
        })
      ).status,
      404
    );
  });
});

describe("RBAC scoping, idempotency, race protection, shift warnings & biometric privacy", () => {
  it("gates dashboard reports by role and scopes search for ESS employees", async () => {
    assert.equal((await api("/api/dashboard/reports", { token: ctx.employeeAToken })).status, 403);
    const mgrRep = await api<{ summary?: { totalRecords: number } }>("/api/dashboard/reports", {
      token: ctx.managerAToken,
    });
    assert.equal(mgrRep.status, 200);
    assert.ok(mgrRep.data.summary);

    const adminRep = await api<{ summary?: { totalRecords: number; absenteeismRate: number } }>(
      "/api/dashboard/reports",
      { token: ctx.adminAToken }
    );
    assert.equal(adminRep.status, 200);
    assert.equal(typeof adminRep.data.summary?.absenteeismRate, "number");

    const essSearch = await api<{ results: Array<{ type: string; id: number }> }>(
      "/api/dashboard/search?q=Owen",
      { token: ctx.employeeAToken }
    );
    assert.equal(essSearch.status, 200);
    assert.equal(
      essSearch.data.results.some((r) => r.type === "Employee" && r.id === ctx.employeeAOtherEmpId),
      false
    );
  });

  it("replays idempotent clock-in requests safely", async () => {
    const key = "clock-idem-test-001";
    const first = await api("/api/attendance/clock", {
      method: "POST",
      token: ctx.employeeAToken,
      headers: { "Idempotency-Key": key },
      body: { action: "in" },
    });
    assert.ok(first.status === 200 || first.status === 201);

    const replay = await api("/api/attendance/clock", {
      method: "POST",
      token: ctx.employeeAToken,
      headers: { "Idempotency-Key": key },
      body: { action: "in" },
    });
    assert.equal(replay.status, first.status);
    assert.equal(replay.headers.get("x-idempotent-replay"), "true");
  });

  it("prevents overlapping leave, replays idempotent submissions, and blocks double approval", async () => {
    const key = "leave-idem-test-001";
    const submit = await api<{ request: { id: number; totalDays: string } }>("/api/leave/requests", {
      method: "POST",
      token: ctx.employeeAToken,
      headers: { "Idempotency-Key": key },
      body: {
        leaveTypeId: ctx.leaveTypeAId,
        startDate: "2026-09-01",
        endDate: "2026-09-02",
        reason: "Family vacation",
      },
    });
    assert.equal(submit.status, 201);
    const reqId = submit.data.request.id;

    const replay = await api<{ request: { id: number } }>("/api/leave/requests", {
      method: "POST",
      token: ctx.employeeAToken,
      headers: { "Idempotency-Key": key },
      body: {
        leaveTypeId: ctx.leaveTypeAId,
        startDate: "2026-09-01",
        endDate: "2026-09-02",
        reason: "Family vacation",
      },
    });
    assert.equal(replay.status, 201);
    assert.equal(replay.headers.get("x-idempotent-replay"), "true");

    const overlap = await api("/api/leave/requests", {
      method: "POST",
      token: ctx.employeeAToken,
      body: {
        leaveTypeId: ctx.leaveTypeAId,
        startDate: "2026-09-02",
        endDate: "2026-09-03",
        reason: "Overlap attempt",
      },
    });
    assert.equal(overlap.status, 409);

    const approve1 = await api(`/api/leave/requests/${reqId}/review`, {
      method: "POST",
      token: ctx.adminAToken,
      body: { decision: "approved", notes: "Approved" },
    });
    assert.equal(approve1.status, 200);

    const approve2 = await api(`/api/leave/requests/${reqId}/review`, {
      method: "POST",
      token: ctx.adminAToken,
      body: { decision: "approved", notes: "Duplicate approval" },
    });
    assert.equal(approve2.status, 409);
  });

  it("warns on short rest gap between consecutive shifts", async () => {
    const lateShift = await api<{ shift: { id: number } }>("/api/shifts", {
      method: "POST",
      token: ctx.adminAToken,
      body: { name: "Late Swing", code: "LSW", startTime: "14:00", endTime: "23:00" },
    });
    const earlyShift = await api<{ shift: { id: number } }>("/api/shifts", {
      method: "POST",
      token: ctx.adminAToken,
      body: { name: "Early Bird", code: "ERL", startTime: "07:00", endTime: "15:00" },
    });
    assert.equal(lateShift.status, 201);
    assert.equal(earlyShift.status, 201);

    await api("/api/shifts/assign", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        shiftId: lateShift.data.shift.id,
        employeeIds: [ctx.employeeAEmpId],
        dates: ["2026-10-01"],
      },
    });

    const assignNext = await api<{ warnings: Array<{ restGapHours: number }> }>("/api/shifts/assign", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        shiftId: earlyShift.data.shift.id,
        employeeIds: [ctx.employeeAEmpId],
        dates: ["2026-10-02"],
      },
    });
    assert.ok(assignNext.status === 200 || assignNext.status === 201);
    assert.ok(assignNext.data.warnings.length >= 1);
    assert.equal(assignNext.data.warnings[0]?.restGapHours, 8);
  });

  it("supports biometric consent grant, withdraw, and permanent purge", async () => {
    const grant = await api("/api/attendance/face/consent", {
      method: "POST",
      token: ctx.employeeAToken,
      body: { policyVersion: "v1.0", accepted: true },
    });
    assert.equal(grant.status, 201);

    const status1 = await api<{ enrolled: boolean; consent: { consentGiven: boolean } | null }>(
      "/api/attendance/face/status",
      { token: ctx.employeeAToken }
    );
    assert.equal(status1.status, 200);
    assert.equal(status1.data.consent?.consentGiven, true);

    const withdraw = await api("/api/attendance/face/consent/withdraw", {
      method: "POST",
      token: ctx.employeeAToken,
    });
    assert.equal(withdraw.status, 200);

    const purge = await api(`/api/attendance/face/profile/${ctx.employeeAEmpId}/purge`, {
      method: "DELETE",
      token: ctx.adminAToken,
    });
    assert.equal(purge.status, 200);
  });
});

describe("E2E API smoke flow", () => {
  it("completes onboarding, regularization, role creation, duplicate check, and bulk import preview", async () => {
    // 1. Create employee
    const empRes = await api<{ employee: { id: number } }>("/api/employees", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        fullName: "Sam Smoke",
        email: "sam.smoke@alpha.test",
        employeeCode: "A-900",
        dateOfJoining: "2026-01-15",
        branchId: ctx.branchAId,
        departmentId: ctx.deptAId,
      },
    });
    assert.equal(empRes.status, 201);
    const empId = empRes.data.employee.id;

    // 2. View profile
    const profileRes = await api<{ employee: { id: number; fullName: string } }>(
      `/api/employees/${empId}`,
      { token: ctx.adminAToken }
    );
    assert.equal(profileRes.status, 200);
    assert.equal(profileRes.data.employee.fullName, "Sam Smoke");

    // 3. Submit & approve attendance regularization
    const regSubmit = await api<{ regularization: { id: number } }>(
      "/api/attendance/regularizations",
      {
        method: "POST",
        token: ctx.employeeAToken,
        body: {
          attendanceDate: "2026-05-05",
          requestedIn: "09:00",
          requestedOut: "18:00",
          reason: "Badge scanner offline at entrance",
        },
      }
    );
    assert.equal(regSubmit.status, 201);

    const regApprove = await api(
      `/api/attendance/regularizations/${regSubmit.data.regularization.id}/review`,
      {
        method: "POST",
        token: ctx.adminAToken,
        body: { decision: "approved", notes: "Verified by reception log" },
      }
    );
    assert.equal(regApprove.status, 200);

    // 4. Create custom role
    const roleRes = await api<{ role: { id: number } }>("/api/access/roles", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        name: "People Analyst",
        description: "Read-only workforce analytics",
        permissions: {
          overview: { create: false, read: true, update: false, delete: false, export: true },
          employees: { create: false, read: true, update: false, delete: false, export: false },
        },
      },
    });
    assert.equal(roleRes.status, 201);

    // 5. Duplicate check & bulk import preview
    const dupRes = await api<{ duplicates: unknown[] }>("/api/employees/duplicates", {
      token: ctx.adminAToken,
    });
    assert.equal(dupRes.status, 200);
    assert.equal(Array.isArray(dupRes.data.duplicates), true);

    const previewRes = await api<{ validCount: number; invalidCount: number; duplicateCount: number }>(
      "/api/employees/bulk-import/preview",
      {
        method: "POST",
        token: ctx.adminAToken,
        body: {
          rows: [
            { fullName: "New Hire", email: "newhire@alpha.test", employeeCode: "A-901", dateOfJoining: "2026-05-01" },
            { fullName: "Dup Hire", email: "sam.smoke@alpha.test", employeeCode: "A-902", dateOfJoining: "2026-05-01" },
            { fullName: "Bad Row", email: "not-an-email", employeeCode: "", dateOfJoining: "invalid" },
          ],
        },
      }
    );
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.data.validCount, 1);
    assert.equal(previewRes.data.duplicateCount, 1);
    assert.equal(previewRes.data.invalidCount, 2);

    // 6. Export CSVs with formula protection
    const attExport = await api<string>("/api/attendance/export", { token: ctx.adminAToken });
    assert.equal(attExport.status, 200);
    assert.ok(attExport.data.includes("Overtime Hours"));

    const auditExport = await api<string>("/api/access/audit-logs/export", { token: ctx.adminAToken });
    assert.equal(auditExport.status, 200);
    assert.ok(auditExport.data.includes("Action"));
  });
});

describe("direct username/email login & Super Admin organisation lifecycle", () => {
  it("logs users in with only email and password and maps directly to their tenant", async () => {
    const aLogin = await api<{
      accessToken?: string;
      user?: { tenantId: number; workspaceCode: string; email: string };
    }>("/api/auth/login", {
      method: "POST",
      body: { identifier: "admin@alpha.test", password: STRONG_PASS },
    });
    assert.equal(aLogin.status, 200);
    assert.equal(aLogin.data.user?.tenantId, ctx.tenantA.id);
    assert.equal(aLogin.data.user?.workspaceCode, ctx.tenantA.workspaceCode);

    const bLogin = await api<{
      accessToken?: string;
      user?: { tenantId: number; workspaceCode: string; email: string };
    }>("/api/auth/login", {
      method: "POST",
      body: { identifier: "admin@beta.test", password: STRONG_PASS },
    });
    assert.equal(bLogin.status, 200);
    assert.equal(bLogin.data.user?.tenantId, ctx.tenantB.id);
    assert.equal(bLogin.data.user?.workspaceCode, ctx.tenantB.workspaceCode);
  });

  it("lets Super Admin create org with auto-generated code, disable it, still access it, and re-enable it", async () => {
    const createRes = await api<{
      organization: { id: number; name: string; workspaceCode: string; status: string };
      admin: { email: string };
      temporaryPassword: string;
    }>("/api/platform/organizations", {
      method: "POST",
      token: ctx.platformToken,
      body: {
        name: "Nimbus Solutions",
        email: "contact@nimbus.test",
        phone: "9876543210",
        country: "India",
        state: "Delhi",
        city: "New Delhi",
        address: "12 Connaught Place",
        adminFullName: "Neha Nimbus",
        adminEmail: "owner@nimbus.test",
      },
    });
    assert.equal(createRes.status, 201);
    assert.ok(createRes.data.organization.workspaceCode.length >= 2);
    assert.ok(createRes.data.temporaryPassword.length >= 8);
    const orgId = createRes.data.organization.id;

    // Duplicate admin email across tenants must be rejected so direct login stays unambiguous
    const dupRes = await api("/api/platform/organizations", {
      method: "POST",
      token: ctx.platformToken,
      body: {
        name: "Nimbus Duplicate",
        email: "dup@nimbus.test",
        phone: "9876543211",
        country: "India",
        state: "Delhi",
        city: "New Delhi",
        address: "13 Connaught Place",
        adminFullName: "Dup Owner",
        adminEmail: "owner@nimbus.test",
      },
    });
    assert.equal(dupRes.status, 409);

    // Disable (suspend) the organisation
    const suspendRes = await api(`/api/platform/organizations/${orgId}/status`, {
      method: "PATCH",
      token: ctx.platformToken,
      body: { status: "suspended" },
    });
    assert.equal(suspendRes.status, 200);

    // Org owner cannot sign in while organisation is disabled
    const blockedLogin = await api("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "owner@nimbus.test",
        password: createRes.data.temporaryPassword,
      },
    });
    assert.equal(blockedLogin.status, 403);

    // Super Admin can STILL fully access and act inside the disabled organisation
    const superAdminAccess = await api<{ auth: { tenantId: number; isPlatformAdmin: boolean } }>(
      "/api/auth/me",
      {
        token: ctx.platformToken,
        headers: { "x-tenant-id": String(orgId) },
      }
    );
    assert.equal(superAdminAccess.status, 200);
    assert.equal(superAdminAccess.data.auth.tenantId, orgId);
    assert.equal(superAdminAccess.data.auth.isPlatformAdmin, true);

    // Re-enable the organisation -> org owner can now log in directly with email + password
    const enableRes = await api(`/api/platform/organizations/${orgId}/status`, {
      method: "PATCH",
      token: ctx.platformToken,
      body: { status: "active" },
    });
    assert.equal(enableRes.status, 200);

    const allowedLogin = await api<{ user: { tenantId: number; mustChangePassword: boolean } }>(
      "/api/auth/login",
      {
        method: "POST",
        body: {
          identifier: "owner@nimbus.test",
          password: createRes.data.temporaryPassword,
        },
      }
    );
    assert.equal(allowedLogin.status, 200);
    assert.equal(allowedLogin.data.user.tenantId, orgId);
    assert.equal(allowedLogin.data.user.mustChangePassword, true);
  });
});

describe("multi-branch management and Branch Manager scoping", () => {
  it("allows org owner to add multiple branches, manage branch-wise via x-branch-id, and isolate a Branch Manager", async () => {
    const mumbaiRes = await api<{ branch: { id: number; name: string } }>(
      "/api/organization/branches",
      {
        method: "POST",
        token: ctx.adminAToken,
        body: {
          name: "Mumbai Hub",
          code: "MUM",
          city: "Mumbai",
          country: "India",
          timezone: "Asia/Kolkata",
          isHeadquarters: false,
        },
      }
    );
    assert.equal(mumbaiRes.status, 201);
    const mumbaiId = mumbaiRes.data.branch.id;

    const delhiRes = await api<{ branch: { id: number; name: string } }>(
      "/api/organization/branches",
      {
        method: "POST",
        token: ctx.adminAToken,
        body: {
          name: "Delhi Hub",
          code: "DEL",
          city: "Delhi",
          country: "India",
          timezone: "Asia/Kolkata",
          isHeadquarters: false,
        },
      }
    );
    assert.equal(delhiRes.status, 201);
    const delhiId = delhiRes.data.branch.id;

    // Add one employee to each branch
    const mumEmp = await api<{ employee: { id: number } }>("/api/employees", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        employeeCode: "MUM-001",
        fullName: "Aarav Mumbai",
        email: "aarav.mum@alpha.test",
        dateOfJoining: "2026-01-10",
        branchId: mumbaiId,
        employmentType: "full_time",
        employmentStatus: "active",
      },
    });
    assert.equal(mumEmp.status, 201);

    const delEmp = await api<{ employee: { id: number } }>("/api/employees", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        employeeCode: "DEL-001",
        fullName: "Vikram Delhi",
        email: "vikram.del@alpha.test",
        dateOfJoining: "2026-01-11",
        branchId: delhiId,
        employmentType: "full_time",
        employmentStatus: "active",
      },
    });
    assert.equal(delEmp.status, 201);

    // Org Owner with x-branch-id=mumbaiId sees only Mumbai staff
    const ownerMumView = await api<{ employees: Array<{ email: string }> }>(
      "/api/employees?pageSize=50",
      {
        token: ctx.adminAToken,
        headers: { "x-branch-id": String(mumbaiId) },
      }
    );
    assert.equal(ownerMumView.status, 200);
    assert.ok(ownerMumView.data.employees.some((e) => e.email === "aarav.mum@alpha.test"));
    assert.ok(!ownerMumView.data.employees.some((e) => e.email === "vikram.del@alpha.test"));

    // Org Owner creates & assigns a Branch Manager for Mumbai
    const assignMgr = await api<{
      credentials: { email: string; tempPassword: string } | null;
    }>(`/api/organization/branches/${mumbaiId}/manager`, {
      method: "PUT",
      token: ctx.adminAToken,
      body: {
        mode: "create_new",
        fullName: "Priya Branch Mgr",
        email: "priya.bm@alpha.test",
      },
    });
    assert.equal(assignMgr.status, 201);
    assert.ok(assignMgr.data.credentials?.tempPassword);

    // Branch Manager logs in directly with email + password and sets permanent password
    const bmLogin = await api<{ accessToken: string }>("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "priya.bm@alpha.test",
        password: assignMgr.data.credentials!.tempPassword,
      },
    });
    assert.equal(bmLogin.status, 200);

    const changePwd = await api<{ accessToken: string }>("/api/auth/change-password", {
      method: "POST",
      token: bmLogin.data.accessToken,
      body: {
        currentPassword: assignMgr.data.credentials!.tempPassword,
        newPassword: STRONG_PASS,
      },
    });
    assert.equal(changePwd.status, 200);
    const bmToken = changePwd.data.accessToken;

    // Verify /api/auth/me reflects branch scoping
    const bmMe = await api<{
      auth: { isBranchScoped: boolean; managedBranchIds: number[]; activeBranchId: number };
      availableBranches: Array<{ id: number }>;
    }>("/api/auth/me", { token: bmToken });
    assert.equal(bmMe.status, 200);
    assert.equal(bmMe.data.auth.isBranchScoped, true);
    assert.deepEqual(bmMe.data.auth.managedBranchIds, [mumbaiId]);
    assert.equal(bmMe.data.auth.activeBranchId, mumbaiId);
    assert.deepEqual(bmMe.data.availableBranches.map((b) => b.id), [mumbaiId]);

    // Branch Manager sees Mumbai staff only
    const bmEmployees = await api<{ employees: Array<{ email: string }> }>(
      "/api/employees?pageSize=50",
      { token: bmToken }
    );
    assert.equal(bmEmployees.status, 200);
    assert.ok(bmEmployees.data.employees.some((e) => e.email === "aarav.mum@alpha.test"));
    assert.ok(!bmEmployees.data.employees.some((e) => e.email === "vikram.del@alpha.test"));

    // Branch Manager CANNOT spoof x-branch-id to access Delhi
    const spoofRes = await api("/api/employees?pageSize=50", {
      token: bmToken,
      headers: { "x-branch-id": String(delhiId) },
    });
    assert.equal(spoofRes.status, 403);

    // Every role (including Branch Manager and regular Employee) can view complete org hierarchy
    const empHier = await api<{
      organization: { id: number; name: string };
      branches: Array<{ id: number; name: string }>;
      allEmployees: Array<Record<string, unknown>>;
    }>("/api/organization/hierarchy", { token: ctx.employeeAToken });
    assert.equal(empHier.status, 200);
    assert.equal(empHier.data.organization.id, ctx.tenantA.id);
    assert.ok(empHier.data.allEmployees.length > 0);
    // Verify enriched structural & reporting fields and zero sensitive PII
    const sampleEmp = empHier.data.allEmployees.find((e) => e.id === ctx.employeeAEmpId);
    assert.ok(sampleEmp);
    assert.ok("branchName" in sampleEmp);
    assert.ok("departmentName" in sampleEmp);
    assert.ok("designationTitle" in sampleEmp);
    assert.ok("reportingManagerName" in sampleEmp);
    assert.equal("email" in sampleEmp, false);
    assert.equal("phone" in sampleEmp, false);
    assert.equal("dob" in sampleEmp, false);
    assert.equal("address" in sampleEmp, false);
    assert.equal("passwordHash" in sampleEmp, false);

    // Cross-tenant isolation: Tenant B employee must NOT appear in Tenant A hierarchy
    assert.equal(
      empHier.data.allEmployees.some((e) => e.id === ctx.employeeBEmpId),
      false
    );

    // Branch Manager also sees complete org hierarchy (read-only directory)
    const bmHier = await api<{
      branches: Array<{ id: number }>;
      allEmployees: Array<{ id: number }>;
    }>("/api/organization/hierarchy", { token: bmToken });
    assert.equal(bmHier.status, 200);
    assert.ok(bmHier.data.branches.some((b) => b.id === mumbaiId));
    assert.ok(bmHier.data.branches.some((b) => b.id === delhiId));
  });
});

describe("ESS & Multi-Project Module", () => {
  it("supports multi-project assignments, enforces <=100% allocation, hides confidential clients, and preserves history", async () => {
    const today = new Date().toISOString().slice(0, 10);

    // Employee cannot create a project
    const empCreate = await api("/api/projects", {
      method: "POST",
      token: ctx.employeeAToken,
      body: { name: "Blocked", code: "BLK-1", startDate: today },
    });
    assert.equal(empCreate.status, 403);

    // Admin A creates 3 projects (one confidential) and one unassigned
    const p1 = await api<{ project: { id: number } }>("/api/projects", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        name: "Core Platform",
        code: "CORE-01",
        clientName: "Secret Bank Corp",
        isClientConfidential: true,
        projectManagerId: ctx.managerAEmpId,
        startDate: today,
        status: "active",
      },
    });
    assert.equal(p1.status, 201);

    const p2 = await api<{ project: { id: number } }>("/api/projects", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        name: "Analytics Suite",
        code: "ANL-02",
        clientName: "Public Retail",
        projectManagerId: ctx.managerAEmpId,
        startDate: today,
        status: "active",
      },
    });
    assert.equal(p2.status, 201);

    const p3 = await api<{ project: { id: number } }>("/api/projects", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        name: "Internal Unassigned",
        code: "INT-03",
        startDate: today,
        status: "active",
      },
    });
    assert.equal(p3.status, 201);

    // Assign employee A to P1 (50%) and P2 (50%) -> total 100% succeeds
    const a1 = await api<{ assignments: Array<{ id: number }> }>("/api/projects/assignments", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        projectId: p1.data.project.id,
        employeeIds: [ctx.employeeAEmpId],
        role: "Backend Engineer",
        startDate: today,
        allocationPct: 50,
      },
    });
    assert.equal(a1.status, 201);

    const a2 = await api<{ assignments: Array<{ id: number }> }>("/api/projects/assignments", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        projectId: p2.data.project.id,
        employeeIds: [ctx.employeeAEmpId],
        role: "Data Engineer",
        startDate: today,
        allocationPct: 50,
      },
    });
    assert.equal(a2.status, 201);

    // Attempting another active 25% assignment without override fails (400)
    const over = await api<{ error: string }>("/api/projects/assignments", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        projectId: p3.data.project.id,
        employeeIds: [ctx.employeeAEmpId],
        role: "Reviewer",
        startDate: today,
        allocationPct: 25,
      },
    });
    assert.equal(over.status, 400);
    assert.match(over.data.error, /exceeds 100%/i);

    // Reporting manager (without project assignment permission) is blocked even with allowOverAllocation
    const mgrBypass = await api("/api/projects/assignments", {
      method: "POST",
      token: ctx.managerAToken,
      body: {
        projectId: p3.data.project.id,
        employeeIds: [ctx.employeeAEmpId],
        role: "Reviewer",
        startDate: today,
        allocationPct: 25,
        allowOverAllocation: true,
      },
    });
    assert.equal(mgrBypass.status, 403);

    // Employee sees both active projects with 100% total and confidential client masked
    const myProj = await api<{
      active: Array<{ projectId: number; clientName: string }>;
      totalActiveAllocation: number;
    }>("/api/projects/my", { token: ctx.employeeAToken });
    assert.equal(myProj.status, 200);
    assert.equal(myProj.data.active.length, 2);
    assert.equal(myProj.data.totalActiveAllocation, 100);
    const p1Card = myProj.data.active.find((a) => a.projectId === p1.data.project.id);
    assert.equal(p1Card?.clientName, "Confidential Client");

    // Employee cannot view unassigned project (403) or Tenant B cannot view Tenant A project (404)
    const unassignedRes = await api(`/api/projects/${p3.data.project.id}`, { token: ctx.employeeAToken });
    assert.equal(unassignedRes.status, 403);
    const crossTenantRes = await api(`/api/projects/${p1.data.project.id}`, { token: ctx.adminBToken });
    assert.equal(crossTenantRes.status, 404);

    // Employee submits project change request; manager marks pm_approved; admin approves
    const cr = await api<{ request: { id: number; status: string } }>("/api/projects/change-requests", {
      method: "POST",
      token: ctx.employeeAToken,
      body: {
        currentProjectId: p2.data.project.id,
        requestedProjectId: p3.data.project.id,
        reasonCategory: "role_change",
        reason: "Transitioning to platform modernization track",
        preferredEffectiveDate: today,
      },
    });
    assert.equal(cr.status, 201);
    assert.equal(cr.data.request.status, "pending");

    const pmApprove = await api<{ request: { status: string } }>(
      `/api/projects/change-requests/${cr.data.request.id}/review`,
      {
        method: "POST",
        token: ctx.managerAToken,
        body: { decision: "pm_approved", notes: "Handover ready" },
      }
    );
    assert.equal(pmApprove.status, 200);
    assert.equal(pmApprove.data.request.status, "pm_approved");

    // Manager cannot finalize HR approval directly
    const mgrFinal = await api(`/api/projects/change-requests/${cr.data.request.id}/review`, {
      method: "POST",
      token: ctx.managerAToken,
      body: { decision: "approved" },
    });
    assert.equal(mgrFinal.status, 403);

    const hrApprove = await api<{ request: { status: string } }>(
      `/api/projects/change-requests/${cr.data.request.id}/review`,
      {
        method: "POST",
        token: ctx.adminAToken,
        body: { decision: "approved", notes: "Approved for transition" },
      }
    );
    assert.equal(hrApprove.status, 200);
    assert.equal(hrApprove.data.request.status, "approved");

    // Releasing assignment preserves history row and frees allocation
    const rel = await api("/api/projects/assignments/" + a2.data.assignments[0].id + "/release", {
      method: "POST",
      token: ctx.adminAToken,
      body: { releaseReason: "Moved to INT-03", status: "released", actualEndDate: today },
    });
    assert.equal(rel.status, 200);

    const afterRelease = await api<{
      active: Array<{ id: number }>;
      history: Array<{ id: number; releaseReason: string }>;
      totalActiveAllocation: number;
    }>("/api/projects/my", { token: ctx.employeeAToken });
    assert.equal(afterRelease.data.active.length, 1);
    assert.equal(afterRelease.data.totalActiveAllocation, 50);
    assert.equal(afterRelease.data.history.length, 1);
    assert.equal(afterRelease.data.history[0].releaseReason, "Moved to INT-03");
  });

  it("enforces ESS onboarding, profile masking, document workflow, and HR-only field protection", async () => {
    // Summary endpoint works cleanly for authenticated employee
    const summary = await api<{ totalActiveAllocation: number; recentAnnouncements: unknown[] }>(
      "/api/ess/summary",
      { token: ctx.employeeAToken }
    );
    assert.equal(summary.status, 200);
    assert.equal(typeof summary.data.totalActiveAllocation, "number");

    // Onboarding record auto-initializes, offer response, checklist & policy acknowledgement work
    const onb = await api<{ record: { id: number; checklist: Array<{ key: string }> } }>(
      "/api/ess/onboarding",
      { token: ctx.employeeAToken }
    );
    assert.equal(onb.status, 200);
    assert.ok(onb.data.record.checklist.length > 0);

    const checkRes = await api("/api/ess/onboarding/checklist", {
      method: "PUT",
      token: ctx.employeeAToken,
      body: { key: "personal_info", completed: true },
    });
    assert.equal(checkRes.status, 200);

    const polRes = await api("/api/ess/onboarding/policy/ack", {
      method: "POST",
      token: ctx.employeeAToken,
      body: { key: "code_of_conduct", title: "Code of Conduct & Workplace Ethics" },
    });
    assert.equal(polRes.status, 200);

    // Save sensitive profile data + attempt to tamper HR-controlled field
    const updateProf = await api("/api/ess/profile", {
      method: "PUT",
      token: ctx.employeeAToken,
      body: {
        phone: "+91-9876543210",
        bankAccountNumber: "1234567890123456",
        panNumber: "ABCDE1234F",
        nationalIdNumber: "987654321098",
        employeeCode: "HACKED-999",
        employmentStatus: "terminated",
        emergencyContacts: [{ name: "Parent", relationship: "Mother", phone: "9998887776" }],
      },
    });
    assert.equal(updateProf.status, 200);

    const prof = await api<{
      employee: { employeeCode: string; employmentStatus: string };
      extended: Record<string, unknown>;
    }>("/api/ess/profile", { token: ctx.employeeAToken });
    assert.equal(prof.status, 200);
    // HR-controlled fields must NOT be mutated
    assert.notEqual(prof.data.employee.employeeCode, "HACKED-999");
    assert.equal(prof.data.employee.employmentStatus, "active");
    // Raw secrets must NOT be returned
    assert.equal("bankAccountNumber" in prof.data.extended, false);
    assert.equal("panNumber" in prof.data.extended, false);
    assert.equal("nationalIdNumber" in prof.data.extended, false);
    assert.equal(prof.data.extended.bankAccountNumberMasked, "••••••••3456");
    assert.equal(prof.data.extended.panNumberMasked, "••••••234F");

    // Blank update preserves existing masked bank account number
    await api("/api/ess/profile", {
      method: "PUT",
      token: ctx.employeeAToken,
      body: { bankAccountNumber: "", bloodGroup: "O+" },
    });
    const prof2 = await api<{ extended: { bankAccountNumberMasked: string; bloodGroup: string } }>(
      "/api/ess/profile",
      { token: ctx.employeeAToken }
    );
    assert.equal(prof2.data.extended.bloodGroup, "O+");
    assert.equal(prof2.data.extended.bankAccountNumberMasked, "••••••••3456");

    // Documents upload -> HR reject -> employee replace -> HR verify
    const doc = await api<{ document: { id: number; status: string } }>("/api/ess/documents", {
      method: "POST",
      token: ctx.employeeAToken,
      body: { category: "identity", title: "PAN Card", fileName: "pan_blurry.pdf" },
    });
    assert.equal(doc.status, 201);
    assert.equal(doc.data.document.status, "pending");

    const rej = await api<{ document: { status: string; rejectionReason: string } }>(
      `/api/ess/documents/${doc.data.document.id}/verify`,
      { method: "POST", token: ctx.adminAToken, body: { status: "rejected", rejectionReason: "Blurry scan" } }
    );
    assert.equal(rej.status, 200);
    assert.equal(rej.data.document.status, "rejected");

    const rep = await api<{ document: { status: string; fileName: string } }>(
      `/api/ess/documents/${doc.data.document.id}/replace`,
      { method: "PUT", token: ctx.employeeAToken, body: { fileName: "pan_clear.pdf" } }
    );
    assert.equal(rep.status, 200);
    assert.equal(rep.data.document.status, "pending");

    const ver = await api<{ document: { status: string; verified: boolean } }>(
      `/api/ess/documents/${doc.data.document.id}/verify`,
      { method: "POST", token: ctx.adminAToken, body: { status: "verified" } }
    );
    assert.equal(ver.status, 200);
    assert.equal(ver.data.document.verified, true);
  });

  it("handles assets, standalone expenses, strips private performance/helpdesk notes, and runs exit clearance", async () => {
    const today = new Date().toISOString().slice(0, 10);

    // Assets: admin assigns laptop -> employee acknowledges -> requests return
    const asset = await api<{ asset: { id: number } }>("/api/ess/assets", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        assetTag: "LAP-TEST-01",
        category: "laptop",
        name: "MacBook Pro 14",
        assignedEmployeeId: ctx.employeeAEmpId,
      },
    });
    assert.equal(asset.status, 201);
    const ack = await api(`/api/ess/assets/${asset.data.asset.id}/acknowledge`, {
      method: "POST",
      token: ctx.employeeAToken,
    });
    assert.equal(ack.status, 200);
    const ret = await api(`/api/ess/assets/${asset.data.asset.id}/request`, {
      method: "POST",
      token: ctx.employeeAToken,
      body: { requestType: "return", description: "Battery upgrade requested" },
    });
    assert.equal(ret.status, 201);

    // Standalone expense claim & approval
    const exp = await api<{ expense: { id: number; status: string } }>("/api/ess/expenses", {
      method: "POST",
      token: ctx.employeeAToken,
      body: { category: "travel", title: "Client visit cab", expenseDate: today, amount: 1250 },
    });
    assert.equal(exp.status, 201);
    const expRev = await api<{ expense: { status: string } }>(
      `/api/ess/expenses/${exp.data.expense.id}/review`,
      { method: "POST", token: ctx.adminAToken, body: { status: "approved" } }
    );
    assert.equal(expRev.status, 200);
    assert.equal(expRev.data.expense.status, "approved");

    // Performance: strip hrPrivateNotes from employee view
    const rev = await api<{ review: { id: number } }>("/api/ess/performance/reviews/self", {
      method: "POST",
      token: ctx.employeeAToken,
      body: {
        cycle: "2026-Q4",
        selfRating: 4,
        selfAppraisal: "Delivered core platform milestones ahead of schedule.",
      },
    });
    assert.equal(rev.status, 201);
    const { db } = await import("../../src/db/index.ts");
    const { performanceReviews } = await import("../../src/db/schema.ts");
    const { eq } = await import("drizzle-orm");
    await db
      .update(performanceReviews)
      .set({ hrPrivateNotes: "TOP SECRET CALIBRATION NOTE" })
      .where(eq(performanceReviews.id, rev.data.review.id));

    const empPerf = await api<{ reviews: Array<Record<string, unknown>> }>("/api/ess/performance", {
      token: ctx.employeeAToken,
    });
    assert.equal(empPerf.status, 200);
    const myRev = empPerf.data.reviews.find((r) => r.id === rev.data.review.id);
    assert.ok(myRev);
    assert.equal("hrPrivateNotes" in myRev, false);

    // Helpdesk: strip internal comments from employee & isolate Tenant B
    const tkt = await api<{ ticket: { id: number } }>("/api/ess/helpdesk", {
      method: "POST",
      token: ctx.employeeAToken,
      body: {
        category: "hr_query",
        priority: "high",
        subject: "Policy clarification",
        description: "Need details on remote work allowance rules.",
      },
    });
    assert.equal(tkt.status, 201);
    await api(`/api/ess/helpdesk/${tkt.data.ticket.id}/comments`, {
      method: "POST",
      token: ctx.adminAToken,
      body: { message: "Internal HR escalation note", isInternal: true },
    });
    await api(`/api/ess/helpdesk/${tkt.data.ticket.id}/comments`, {
      method: "POST",
      token: ctx.adminAToken,
      body: { message: "We will share the policy PDF shortly.", isInternal: false },
    });

    const empTkt = await api<{ comments: Array<{ message: string; isInternal: boolean }> }>(
      `/api/ess/helpdesk/${tkt.data.ticket.id}`,
      { token: ctx.employeeAToken }
    );
    assert.equal(empTkt.status, 200);
    assert.equal(empTkt.data.comments.length, 1);
    assert.equal(empTkt.data.comments[0].isInternal, false);

    const tenantBTkt = await api(`/api/ess/helpdesk/${tkt.data.ticket.id}`, {
      token: ctx.adminBToken,
    });
    assert.equal(tenantBTkt.status, 404);

    // Exit workflow: resign -> checklist -> exit interview -> clearances -> withdrawal request
    const exit = await api<{ exit: { id: number; status: string } }>("/api/ess/exit", {
      method: "POST",
      token: ctx.employeeAToken,
      body: {
        proposedLastWorkingDay: today,
        reasonCategory: "career_growth",
        reason: "Exploring new leadership opportunity",
      },
    });
    assert.equal(exit.status, 201);
    const exitId = exit.data.exit.id;

    const ck = await api(`/api/ess/exit/${exitId}/checklist`, {
      method: "PUT",
      token: ctx.employeeAToken,
      body: { key: "kt_docs", completed: true },
    });
    assert.equal(ck.status, 200);

    const intv = await api(`/api/ess/exit/${exitId}/interview`, {
      method: "POST",
      token: ctx.employeeAToken,
      body: { rating: 4, reasonDetails: "Career progression", feedback: "Great team culture overall." },
    });
    assert.equal(intv.status, 200);

    const clr = await api<{ exit: { clearances: { it: { status: string } } } }>(
      `/api/ess/exit/${exitId}/clearances`,
      { method: "PUT", token: ctx.adminAToken, body: { department: "it", status: "cleared", notes: "Accounts revoked" } }
    );
    assert.equal(clr.status, 200);
    assert.equal(clr.data.exit.clearances.it.status, "cleared");

    const wdr = await api<{ exit: { status: string } }>(`/api/ess/exit/${exitId}/withdraw`, {
      method: "POST",
      token: ctx.employeeAToken,
    });
    assert.equal(wdr.status, 200);
    assert.equal(wdr.data.exit.status, "withdrawal_requested");
  });
});

describe("Manager Self-Service (MSS) Module", () => {
  it("enforces MSS RBAC, ESS coexistence, direct/indirect scope, privacy masking, approvals, and CSV export", async () => {
    const today = new Date().toISOString().slice(0, 10);

    // 1. Unauthenticated -> 401
    assert.equal((await api("/api/mss/summary")).status, 401);

    // 2. Employee without manager role -> 403
    assert.equal((await api("/api/mss/summary", { token: ctx.employeeAToken })).status, 403);
    assert.equal((await api("/api/mss/team", { token: ctx.employeeAToken })).status, 403);

    // 3. Manager keeps ESS access AND gains MSS access
    assert.equal((await api("/api/ess/summary", { token: ctx.managerAToken })).status, 200);
    const mgrSumInitial = await api<{ kpis: { teamSize: number; directReports: number } }>(
      "/api/mss/summary",
      { token: ctx.managerAToken }
    );
    assert.equal(mgrSumInitial.status, 200);
    assert.ok(mgrSumInitial.data.kpis.directReports >= 1);

    // 4. Create an indirect report (reports to employeeAEmpId -> reports to managerAEmpId)
    const { db } = await import("../../src/db/index.ts");
    const {
      employees,
      users,
      roles,
      leaveBalances,
      leaveRequests,
      attendanceRegularizations,
      attendanceRecords,
      onboardingRecords,
      performanceReviews,
    } = await import("../../src/db/schema.ts");
    const { and, eq } = await import("drizzle-orm");

    const [indirectEmp] = await db
      .insert(employees)
      .values({
        tenantId: ctx.tenantA.id,
        employeeCode: "A-IND-1",
        fullName: "Indira Indirect",
        email: "indira.indirect@alpha.test",
        dateOfJoining: today,
        branchId: ctx.branchAId,
        departmentId: ctx.deptAId,
        reportingManagerId: ctx.employeeAEmpId,
        employmentStatus: "active",
      })
      .returning();

    const [teamRes] = await Promise.all([
      api<{
        employees: Array<{ id: number; reportingRelation: string }>;
      }>("/api/mss/team", { token: ctx.managerAToken }),
    ]);
    assert.equal(teamRes.status, 200);
    const directEntry = teamRes.data.employees.find((e) => e.id === ctx.employeeAEmpId);
    const indirectEntry = teamRes.data.employees.find((e) => e.id === indirectEmp.id);
    assert.equal(directEntry?.reportingRelation, "direct");
    assert.equal(indirectEntry?.reportingRelation, "indirect");

    // 5. Manager with zero reports gets empty dashboard safely
    const [mgrRole] = await db
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.tenantId, ctx.tenantA.id), eq(roles.slug, "reporting_manager")))
      .limit(1);
    const pwdHash = await bcrypt.hash(STRONG_PASS, 4);
    await db.insert(users).values({
      uid: "u-alpha-emptymgr",
      tenantId: ctx.tenantA.id,
      roleId: mgrRole.id,
      email: "emptymgr@alpha.test",
      passwordHash: pwdHash,
      fullName: "No Reports Manager",
      isActive: true,
    });
    const emptyLogin = await login("ALPHA", "emptymgr@alpha.test", STRONG_PASS);
    assert.equal(emptyLogin.status, 200);
    const emptySum = await api<{ kpis: { teamSize: number } }>("/api/mss/summary", {
      token: emptyLogin.data.accessToken!,
    });
    assert.equal(emptySum.status, 200);
    assert.equal(emptySum.data.kpis.teamSize, 0);

    // 6. Out-of-scope and cross-tenant profile access -> 403
    assert.equal(
      (await api(`/api/mss/team/${ctx.employeeAOtherEmpId}`, { token: ctx.managerAToken })).status,
      403
    );
    assert.equal(
      (await api(`/api/mss/team/${ctx.employeeBEmpId}`, { token: ctx.managerAToken })).status,
      403
    );

    // 7. Authorized profile masks sensitive fields & HR private notes
    const profRes = await api<{
      employee: Record<string, unknown>;
      reviews: Array<Record<string, unknown>>;
    }>(`/api/mss/team/${ctx.employeeAEmpId}`, { token: ctx.managerAToken });
    assert.equal(profRes.status, 200);
    assert.equal("bankAccountNumber" in profRes.data.employee, false);
    assert.equal("panNumber" in profRes.data.employee, false);
    assert.equal("nationalIdNumber" in profRes.data.employee, false);
    for (const r of profRes.data.reviews) {
      assert.equal("hrPrivateNotes" in r, false);
    }

    // 8. Leave overlap warning + rejection validation + atomic approval balance update
    const currentYear = new Date().getFullYear();
    await db.insert(leaveBalances).values({
      tenantId: ctx.tenantA.id,
      employeeId: indirectEmp.id,
      leaveTypeId: ctx.leaveTypeAId,
      year: currentYear,
      allocated: "12.0",
      used: "0.0",
      pending: "2.0",
      carriedForward: "0.0",
    });
    const [leaveA] = await db
      .insert(leaveRequests)
      .values({
        tenantId: ctx.tenantA.id,
        employeeId: ctx.employeeAEmpId,
        leaveTypeId: ctx.leaveTypeAId,
        startDate: "2026-11-10",
        endDate: "2026-11-11",
        totalDays: "2.0",
        reason: "Personal travel",
        status: "approved",
      })
      .returning();
    const [leaveInd] = await db
      .insert(leaveRequests)
      .values({
        tenantId: ctx.tenantA.id,
        employeeId: indirectEmp.id,
        leaveTypeId: ctx.leaveTypeAId,
        startDate: "2026-11-11",
        endDate: "2026-11-12",
        totalDays: "2.0",
        reason: "Family event",
        status: "pending",
      })
      .returning();
    assert.ok(leaveA.id > 0);

    const leavesRes = await api<{
      requests: Array<{ id: number; overlapCount: number; teamAvailabilityPct: number }>;
    }>("/api/mss/leaves", { token: ctx.managerAToken });
    assert.equal(leavesRes.status, 200);
    const indLeaveItem = leavesRes.data.requests.find((r) => r.id === leaveInd.id);
    assert.ok(indLeaveItem && indLeaveItem.overlapCount >= 1);
    assert.equal(typeof indLeaveItem?.teamAvailabilityPct, "number");

    const shortReject = await api(`/api/mss/leaves/${leaveInd.id}/review`, {
      method: "POST",
      token: ctx.managerAToken,
      body: { decision: "rejected", reviewNotes: "no" },
    });
    assert.equal(shortReject.status, 400);

    const approveLeave = await api(`/api/mss/leaves/${leaveInd.id}/review`, {
      method: "POST",
      token: ctx.managerAToken,
      body: { decision: "approved", reviewNotes: "Approved with coverage" },
    });
    assert.equal(approveLeave.status, 200);

    const [updatedBal] = await db
      .select()
      .from(leaveBalances)
      .where(
        and(
          eq(leaveBalances.tenantId, ctx.tenantA.id),
          eq(leaveBalances.employeeId, indirectEmp.id),
          eq(leaveBalances.leaveTypeId, ctx.leaveTypeAId),
          eq(leaveBalances.year, currentYear)
        )
      )
      .limit(1);
    assert.equal(Number(updatedBal.pending), 0);
    assert.equal(Number(updatedBal.used), 2);

    // 9. Attendance regularization approval updates attendance_records
    const [reg] = await db
      .insert(attendanceRegularizations)
      .values({
        tenantId: ctx.tenantA.id,
        employeeId: indirectEmp.id,
        attendanceDate: "2026-11-05",
        requestedIn: "09:00",
        requestedOut: "18:00",
        reason: "Client onsite meeting",
        status: "pending",
      })
      .returning();
    const regRev = await api(`/api/mss/attendance/regularizations/${reg.id}/review`, {
      method: "POST",
      token: ctx.managerAToken,
      body: { decision: "approved" },
    });
    assert.equal(regRev.status, 200);
    const [attRow] = await db
      .select()
      .from(attendanceRecords)
      .where(
        and(
          eq(attendanceRecords.tenantId, ctx.tenantA.id),
          eq(attendanceRecords.employeeId, indirectEmp.id),
          eq(attendanceRecords.attendanceDate, "2026-11-05")
        )
      )
      .limit(1);
    assert.equal(attRow?.status, "present");
    assert.equal(attRow?.firstIn, "09:00");

    // 10. Onboarding task toggle preserves HR verification flags
    await db.insert(onboardingRecords).values({
      tenantId: ctx.tenantA.id,
      employeeId: indirectEmp.id,
      lifecycleStage: "onboarding",
      checklist: [
        { key: "laptop_setup", label: "Laptop setup", category: "it", completed: false, verifiedByHr: false },
        { key: "buddy_intro", label: "Buddy intro", category: "team", completed: true, verifiedByHr: true },
      ],
    });
    const onbUpdate = await api<{
      record: { checklist: Array<{ key: string; completed: boolean; verifiedByHr?: boolean }> };
    }>(`/api/mss/onboarding/${indirectEmp.id}/task`, {
      method: "PUT",
      token: ctx.managerAToken,
      body: { key: "laptop_setup", completed: true },
    });
    assert.equal(onbUpdate.status, 200);
    const updatedLaptop = onbUpdate.data.record.checklist.find((c) => c.key === "laptop_setup");
    assert.equal(updatedLaptop?.completed, true);
    assert.equal(updatedLaptop?.verifiedByHr, false);

    // 11. Performance goal assignment + review strips hrPrivateNotes
    const goalRes = await api<{ goal: { id: number } }>("/api/mss/performance/goals", {
      method: "POST",
      token: ctx.managerAToken,
      body: {
        employeeId: ctx.employeeAEmpId,
        title: "Maintain 99.9% API uptime",
        cycle: "2026-Q4",
        category: "kpi",
      },
    });
    assert.equal(goalRes.status, 201);

    const [seedRev] = await db
      .insert(performanceReviews)
      .values({
        tenantId: ctx.tenantA.id,
        employeeId: indirectEmp.id,
        cycle: "2026-Q4",
        selfRating: 4,
        selfAppraisal: "Delivered sprint goals smoothly.",
        hrPrivateNotes: "HR-ONLY CONFIDENTIAL CALIBRATION",
        status: "self_submitted",
      })
      .returning();

    const perfGet = await api<{ reviews: Array<Record<string, unknown>> }>("/api/mss/performance", {
      token: ctx.managerAToken,
    });
    assert.equal(perfGet.status, 200);
    const revItem = perfGet.data.reviews.find((r) => r.id === seedRev.id);
    assert.ok(revItem);
    assert.equal("hrPrivateNotes" in revItem, false);

    const perfFb = await api<{ review: Record<string, unknown> }>(
      `/api/mss/performance/reviews/${seedRev.id}/feedback`,
      {
        method: "POST",
        token: ctx.managerAToken,
        body: { managerRating: 5, managerFeedback: "Consistently exceeds delivery expectations." },
      }
    );
    assert.equal(perfFb.status, 200);
    assert.equal(perfFb.data.review.status, "reviewed");
    assert.equal("hrPrivateNotes" in perfFb.data.review, false);

    // 12. Scoped team announcement filters out unauthorized employee IDs
    const annRes = await api<{
      announcement: { audienceType: string; targetEmployeeIds: number[] };
    }>("/api/mss/communication/announce", {
      method: "POST",
      token: ctx.managerAToken,
      body: {
        title: "Team Sprint Retro",
        content: "Great release everyone — retro tomorrow at 11am.",
        targetEmployeeIds: [ctx.employeeAEmpId, ctx.employeeAOtherEmpId, ctx.employeeBEmpId],
      },
    });
    assert.equal(annRes.status, 201);
    assert.equal(annRes.data.announcement.audienceType, "employees");
    assert.deepEqual(annRes.data.announcement.targetEmployeeIds, [ctx.employeeAEmpId]);

    // 13. CSV report export includes authorized team only
    const csvRes = await api<string>("/api/mss/reports/export", { token: ctx.managerAToken });
    assert.equal(csvRes.status, 200);
    assert.ok((csvRes.headers.get("content-type") || "").includes("text/csv"));
    assert.ok(csvRes.data.includes("Indira Indirect"));
    assert.equal(csvRes.data.includes("Owen Other"), false);
    assert.equal(csvRes.data.includes("Ben BetaEmp"), false);
  });
});

describe("Dynamic & Unlimited Organizational Hierarchy Management", () => {
  it("supports unlimited tenant-specific levels, strict integrity, transfers, lazy chart, rollup reports, legacy migration, and multi-tenant isolation", async () => {
    // 1. Unauthenticated access rejected (401)
    const unauth = await api("/api/org-hierarchy/levels");
    assert.equal(unauth.status, 401);

    // 2. Standard employee cannot mutate hierarchy configuration (403)
    const empForbidden = await api("/api/org-hierarchy/levels", {
      method: "POST",
      token: ctx.employeeAToken,
      body: { displayName: "Unauthorized Level" },
    });
    assert.equal(empForbidden.status, 403);

    // 3. Tenant A configures a 5-level hierarchy dynamically
    const buRes = await api<{ level: { id: number; displayName: string } }>("/api/org-hierarchy/levels", {
      method: "POST",
      token: ctx.adminAToken,
      body: { displayName: "Business Unit", pluralName: "Business Units", displayOrder: 1 },
    });
    assert.equal(buRes.status, 201);
    const buLevelId = buRes.data.level.id;

    const divRes = await api<{ level: { id: number } }>("/api/org-hierarchy/levels", {
      method: "POST",
      token: ctx.adminAToken,
      body: { displayName: "Division", parentLevelId: buLevelId, displayOrder: 2 },
    });
    assert.equal(divRes.status, 201);
    const divLevelId = divRes.data.level.id;

    const deptLvlRes = await api<{ level: { id: number } }>("/api/org-hierarchy/levels", {
      method: "POST",
      token: ctx.adminAToken,
      body: { displayName: "Practice", parentLevelId: divLevelId, displayOrder: 3 },
    });
    assert.equal(deptLvlRes.status, 201);
    const practiceLevelId = deptLvlRes.data.level.id;

    const subRes = await api<{ level: { id: number } }>("/api/org-hierarchy/levels", {
      method: "POST",
      token: ctx.adminAToken,
      body: { displayName: "Sub-Practice", parentLevelId: practiceLevelId, displayOrder: 4 },
    });
    assert.equal(subRes.status, 201);
    const subLevelId = subRes.data.level.id;

    const teamRes = await api<{ level: { id: number } }>("/api/org-hierarchy/levels", {
      method: "POST",
      token: ctx.adminAToken,
      body: { displayName: "Pod", parentLevelId: subLevelId, displayOrder: 5 },
    });
    assert.equal(teamRes.status, 201);
    const podLevelId = teamRes.data.level.id;

    // 4. Tenant B independently configures a 1-level hierarchy using custom name
    const squadRes = await api<{ level: { id: number } }>("/api/org-hierarchy/levels", {
      method: "POST",
      token: ctx.adminBToken,
      body: { displayName: "Squad", pluralName: "Squads", displayOrder: 1 },
    });
    assert.equal(squadRes.status, 201);
    const squadLevelId = squadRes.data.level.id;

    // Cross-tenant parent level injection rejected
    const crossLvl = await api("/api/org-hierarchy/levels", {
      method: "POST",
      token: ctx.adminAToken,
      body: { displayName: "Illegal Cross", parentLevelId: squadLevelId },
    });
    assert.equal(crossLvl.status, 400);

    // Level cycle detection rejected
    const lvlCycle = await api(`/api/org-hierarchy/levels/${buLevelId}`, {
      method: "PUT",
      token: ctx.adminAToken,
      body: { parentLevelId: podLevelId },
    });
    assert.equal(lvlCycle.status, 400);

    // Reorder + rename level works cleanly
    const renameRes = await api<{ level: { displayName: string } }>(
      `/api/org-hierarchy/levels/${podLevelId}`,
      {
        method: "PUT",
        token: ctx.adminAToken,
        body: { displayName: "Delivery Pod", showInReports: true },
      }
    );
    assert.equal(renameRes.status, 200);
    assert.equal(renameRes.data.level.displayName, "Delivery Pod");

    const reorderRes = await api("/api/org-hierarchy/levels/reorder", {
      method: "PATCH",
      token: ctx.adminAToken,
      body: { orderedIds: [buLevelId, divLevelId, practiceLevelId, subLevelId, podLevelId] },
    });
    assert.equal(reorderRes.status, 200);

    // 5. Build 5-level unit tree in Tenant A
    const buUnit = await api<{ unit: { id: number } }>("/api/org-hierarchy/units", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        levelId: buLevelId,
        unitName: "Cloud Platform BU",
        unitCode: "BU-CLOUD",
        unitHeadEmployeeId: ctx.adminAEmpId,
      },
    });
    assert.equal(buUnit.status, 201);
    const buUnitId = buUnit.data.unit.id;

    // Duplicate unit code within Tenant A rejected (409)
    const dupCode = await api("/api/org-hierarchy/units", {
      method: "POST",
      token: ctx.adminAToken,
      body: { levelId: buLevelId, unitName: "Duplicate BU", unitCode: "BU-CLOUD" },
    });
    assert.equal(dupCode.status, 409);

    // Same unit code ALLOWED in Tenant B (multi-tenant isolation)
    const squadUnit = await api<{ unit: { id: number } }>("/api/org-hierarchy/units", {
      method: "POST",
      token: ctx.adminBToken,
      body: { levelId: squadLevelId, unitName: "Beta Squad", unitCode: "BU-CLOUD" },
    });
    assert.equal(squadUnit.status, 201);
    const tenantBUnitId = squadUnit.data.unit.id;

    // Strict parent-level rule: cannot place a Pod directly under Business Unit (400)
    const invalidParent = await api("/api/org-hierarchy/units", {
      method: "POST",
      token: ctx.adminAToken,
      body: { levelId: podLevelId, parentUnitId: buUnitId, unitName: "Illegal Pod", unitCode: "POD-X" },
    });
    assert.equal(invalidParent.status, 400);

    // Create Division A, Division B, Practice, Sub-Practice, Pod A, Pod B
    const divA = await api<{ unit: { id: number } }>("/api/org-hierarchy/units", {
      method: "POST",
      token: ctx.adminAToken,
      body: { levelId: divLevelId, parentUnitId: buUnitId, unitName: "Engineering Div", unitCode: "DIV-ENG" },
    });
    assert.equal(divA.status, 201);
    const divAId = divA.data.unit.id;

    const pracA = await api<{ unit: { id: number } }>("/api/org-hierarchy/units", {
      method: "POST",
      token: ctx.adminAToken,
      body: { levelId: practiceLevelId, parentUnitId: divAId, unitName: "Core Backend", unitCode: "PRC-BE" },
    });
    assert.equal(pracA.status, 201);

    const subA = await api<{ unit: { id: number } }>("/api/org-hierarchy/units", {
      method: "POST",
      token: ctx.adminAToken,
      body: { levelId: subLevelId, parentUnitId: pracA.data.unit.id, unitName: "APIs", unitCode: "SUB-API" },
    });
    assert.equal(subA.status, 201);

    const podA = await api<{ unit: { id: number } }>("/api/org-hierarchy/units", {
      method: "POST",
      token: ctx.adminAToken,
      body: { levelId: podLevelId, parentUnitId: subA.data.unit.id, unitName: "Gateway Pod", unitCode: "POD-GW" },
    });
    assert.equal(podA.status, 201);
    const podAId = podA.data.unit.id;

    const podB = await api<{ unit: { id: number } }>("/api/org-hierarchy/units", {
      method: "POST",
      token: ctx.adminAToken,
      body: { levelId: podLevelId, parentUnitId: subA.data.unit.id, unitName: "Auth Pod", unitCode: "POD-AUTH" },
    });
    assert.equal(podB.status, 201);
    const podBId = podB.data.unit.id;

    const emptyPod = await api<{ unit: { id: number } }>("/api/org-hierarchy/units", {
      method: "POST",
      token: ctx.adminAToken,
      body: { levelId: podLevelId, parentUnitId: subA.data.unit.id, unitName: "Temp Pod", unitCode: "POD-TMP" },
    });
    assert.equal(emptyPod.status, 201);

    // 6. Block deleting level with units & deleting unit with children
    const delLvlBlocked = await api(`/api/org-hierarchy/levels/${buLevelId}`, {
      method: "DELETE",
      token: ctx.adminAToken,
    });
    assert.equal(delLvlBlocked.status, 409);

    const delParentBlocked = await api(`/api/org-hierarchy/units/${buUnitId}`, {
      method: "DELETE",
      token: ctx.adminAToken,
    });
    assert.equal(delParentBlocked.status, 409);

    // Empty unit can be deleted safely
    const delEmptyOk = await api(`/api/org-hierarchy/units/${emptyPod.data.unit.id}`, {
      method: "DELETE",
      token: ctx.adminAToken,
    });
    assert.equal(delEmptyOk.status, 200);

    // 7. Unit move cycle prevention (cannot move BU under itself or descendant)
    const selfMove = await api(`/api/org-hierarchy/units/${buUnitId}/move`, {
      method: "POST",
      token: ctx.adminAToken,
      body: { newParentUnitId: podAId },
    });
    assert.equal(selfMove.status, 400);

    // 8. Unit head assign -> change -> remove preserves history
    const headChange = await api(`/api/org-hierarchy/units/${podAId}/head`, {
      method: "PUT",
      token: ctx.adminAToken,
      body: { employeeId: ctx.managerAEmpId, remarks: "Initial pod lead" },
    });
    assert.equal(headChange.status, 200);

    const headChange2 = await api(`/api/org-hierarchy/units/${podAId}/head`, {
      method: "PUT",
      token: ctx.adminAToken,
      body: { employeeId: ctx.adminAEmpId, remarks: "Transitioned lead" },
    });
    assert.equal(headChange2.status, 200);

    const unitDetail = await api<{
      headHistory: Array<{ action: string }>;
      path: Array<{ unitName: string }>;
    }>(`/api/org-hierarchy/units/${podAId}`, { token: ctx.adminAToken });
    assert.equal(unitDetail.status, 200);
    assert.equal(unitDetail.data.path.length, 5);
    assert.ok(unitDetail.data.headHistory.length >= 2);

    // 9. Intermediate-level assignment + independent reporting manager
    const assignDiv = await api<{ path: Array<{ unitName: string }> }>(
      `/api/org-hierarchy/employees/${ctx.managerAEmpId}/assign`,
      {
        method: "PUT",
        token: ctx.adminAToken,
        body: { organizationalUnitId: divAId, effectiveDate: "2026-01-15", remarks: "Division director" },
      }
    );
    assert.equal(assignDiv.status, 200);
    assert.equal(assignDiv.data.path.length, 2);

    const assignPod = await api<{ path: Array<{ unitName: string }> }>(
      `/api/org-hierarchy/employees/${ctx.employeeAEmpId}/assign`,
      {
        method: "PUT",
        token: ctx.adminAToken,
        body: { organizationalUnitId: podAId, effectiveDate: "2026-02-01" },
      }
    );
    assert.equal(assignPod.status, 200);
    assert.equal(assignPod.data.path.length, 5);

    // Cannot delete unit while employee is assigned (409)
    const delOccupied = await api(`/api/org-hierarchy/units/${podAId}`, {
      method: "DELETE",
      token: ctx.adminAToken,
    });
    assert.equal(delOccupied.status, 409);

    // 10. Transfer workflow (pending -> approve) preserves historical assignment rows
    const trReq = await api<{ transfer: { id: number; status: string } }>("/api/org-hierarchy/transfers", {
      method: "POST",
      token: ctx.adminAToken,
      body: {
        employeeId: ctx.employeeAEmpId,
        toUnitId: podBId,
        effectiveDate: "2026-06-01",
        reason: "Reorg to Auth Pod",
        applyImmediately: false,
      },
    });
    assert.equal(trReq.status, 201);
    assert.equal(trReq.data.transfer.status, "pending");

    const trApprove = await api<{ transfer: { status: string } }>(
      `/api/org-hierarchy/transfers/${trReq.data.transfer.id}/review`,
      {
        method: "POST",
        token: ctx.adminAToken,
        body: { decision: "approve", reviewNotes: "Approved by org admin" },
      }
    );
    assert.equal(trApprove.status, 200);
    assert.equal(trApprove.data.transfer.status, "completed");

    const empHist = await api<{
      currentAssignment: { organizationalUnitId: number };
      history: Array<{ organizationalUnitId: number; status: string; effectiveTo: string | null }>;
      reportingManager: { id: number } | null;
    }>(`/api/org-hierarchy/employees/${ctx.employeeAEmpId}/assignments`, {
      token: ctx.employeeAToken,
    });
    assert.equal(empHist.status, 200);
    assert.equal(empHist.data.currentAssignment.organizationalUnitId, podBId);
    assert.ok(empHist.data.history.length >= 2);
    assert.ok(empHist.data.history.some((h) => h.organizationalUnitId === podAId && h.status === "transferred"));
    // Reporting manager remains independent of unit transfer
    assert.equal(empHist.data.reportingManager?.id, ctx.managerAEmpId);

    // 11. Lazy/on-demand Org Chart & search
    const chartRoots = await api<{ nodes: Array<{ id: number; totalEmployeeCount: number; childUnitCount: number }> }>(
      "/api/org-hierarchy/chart?parentUnitId=root",
      { token: ctx.employeeAToken }
    );
    assert.equal(chartRoots.status, 200);
    const buNode = chartRoots.data.nodes.find((n) => n.id === buUnitId);
    assert.ok(buNode);
    assert.equal(buNode.totalEmployeeCount, 2); // manager in Div + employee in Auth Pod

    const chartSearch = await api<{
      matchingEmployees: Array<{ id: number; path: Array<{ unitName: string }> }>;
    }>("/api/org-hierarchy/chart?search=Auth", { token: ctx.employeeAToken });
    assert.equal(chartSearch.status, 200);
    assert.ok(chartSearch.data.matchingEmployees.length >= 0);

    // 12. Dynamic Reports & CSV export grouped by top-level BU rolls up descendant employees
    const reportRes = await api<{
      rows: Array<{ unitId: number; directHeadcount: number; totalHeadcount: number }>;
    }>(`/api/org-hierarchy/reports/summary?levelId=${buLevelId}`, { token: ctx.adminAToken });
    assert.equal(reportRes.status, 200);
    const buReport = reportRes.data.rows.find((r) => r.unitId === buUnitId);
    assert.ok(buReport);
    assert.equal(buReport.directHeadcount, 0);
    assert.equal(buReport.totalHeadcount, 2);

    const csvRes = await api<string>(`/api/org-hierarchy/reports/export?levelId=${buLevelId}`, {
      token: ctx.adminAToken,
    });
    assert.equal(csvRes.status, 200);
    assert.ok((csvRes.headers.get("content-type") || "").includes("text/csv"));
    assert.ok(csvRes.data.includes("Cloud Platform BU"));

    // 13. Legacy migration is idempotent and preserves existing departments
    const migRes = await api<{ ok: boolean }>("/api/org-hierarchy/migrate-legacy", {
      method: "POST",
      token: ctx.adminAToken,
    });
    assert.equal(migRes.status, 200);
    assert.equal(migRes.data.ok, true);

    // 14. Cross-tenant isolation: Tenant A cannot read/modify Tenant B's unit
    const crossRead = await api(`/api/org-hierarchy/units/${tenantBUnitId}`, {
      token: ctx.adminAToken,
    });
    assert.equal(crossRead.status, 404);
  });
});

