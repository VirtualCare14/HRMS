# StrataHR — Changes & Impact Report

## Missing Reference File Notice
- **`HRMS_REVIEW_AND_ENHANCEMENTS.md`** referenced in the request was **not present or attached** in this repository/workspace (`README.md` is the only pre-existing markdown document).
- All hardening, functional enhancements, testing, and UX/accessibility work below were derived directly from a full inspection of the codebase and the priority roadmap (P0 / P1 / P2) stated in the prompt.

---

## Baseline Already Present Before This Pass
- React 19 + Vite + TypeScript + Tailwind CSS v4 frontend with role-adapted dashboards, modular HR pages, and Framer Motion reduced-motion support.
- Express modular monolith backend with Drizzle ORM schema for tenants, branches, departments, designations, roles, users, sessions, employees, documents, attendance, regularizations, biometric devices, face recognition tables, shifts, roster assignments, leave policies/balances/requests, announcements, notifications, and audit logs.
- Embedded PGlite auto-migration fallback (`ensureDatabaseInitialized()`) added during GitHub import migration so the app boots cleanly without an external PostgreSQL server.
- Basic JWT + Firebase Auth token verification, Socket.IO real-time service, AES-GCM biometric encryption helper, and existing `audit_logs` table.

---

## Summary of Changes Implemented

### P0 — Production Hardening

#### 1. Authorization & Tenant Isolation
- **Centralized scope helper** (`canAccessEmployeeRecord` in `src/server/services/domainLogic.ts`) enforcing strict tenant boundaries and ESS/MSS/HR/Admin/Platform access rules.
- **Cross-tenant bug fixes**:
  - `POST /api/employees/:id/documents` now verifies the target employee belongs to `req.auth.tenantId` and enforces ESS/MSS ownership before inserting.
  - `POST /api/communication/announcements/:id/acknowledge` now verifies the announcement belongs to `req.auth.tenantId` before recording acknowledgment.
  - `POST /api/attendance/manual`, `POST /api/attendance/regularizations/:id/review`, `POST /api/attendance/biometric`, `POST /api/leave/requests`, `POST /api/leave/requests/:id/review`, `POST /api/shifts/assign`, `POST /api/shifts/change-requests`, `POST /api/organization/departments`, `/designations`, `/holidays`, and `POST /api/attendance/face/cameras` now verify every referenced foreign ID belongs to the authenticated tenant.
- **Role/manager scoping tightened**:
  - `GET /api/shifts` now scopes employees, roster assignments, and shift change requests for ESS and MSS users.
  - `GET /api/attendance/export` now enforces ESS/MSS scoping.
  - `GET /api/dashboard/search` scopes employee matches by manager/ESS scope and announcements by audience.
  - `GET /api/dashboard/reports` now denies plain ESS employees (`403`), scopes managers to direct reports, and allows HR/Admin tenant-wide reporting.
- **Mounted `faceAttendance` router** at `/api/attendance/face` in `server.ts` (previously unmounted even though `FaceCaptureModal.tsx` called `/api/attendance/face/*`).
- **Session revocation**: `POST /api/auth/logout` scoped by `userId`; new `POST /api/auth/logout-all` revokes all active sessions transactionally with audit logging; `PATCH /api/access/users/:id` revokes active sessions on deactivation or password reset.
- **Immutable audit visibility**: Added audit log entries across sensitive mutations plus `action`/`resourceType` filters and `GET /api/access/audit-logs/export`.

#### 2. Security
- **Removed hardcoded dev JWT fallback** in `src/server/middleware/auth.ts`; generates an ephemeral `crypto.randomBytes(32)` secret when `JWT_SECRET` is unset.
- **Strong password policy** (`validatePasswordStrength`) enforced on `/api/auth/setup`, `/api/auth/platform-admin/bootstrap`, `POST /api/access/users`, and `PATCH /api/access/users/:id`.
- **Login lockout & scoped rate limiting**: Added per-`tenantId:identifier` lockout (5 failed attempts / 15-minute window returning `429 ACCOUNT_LOCKED` + `Retry-After`). Fixed `apiRateLimit` to use `req.originalUrl`, separate named buckets (`auth-login`: 30/min, `auth-bootstrap`: 10/min, `api`: 240/min), emit `Retry-After`, and prune stale entries.
- **Security headers & safe CORS**: Added `securityHeaders` (omitting `X-Frame-Options` to remain compatible with iframe previews) and allowlist-based `safeCors` + Socket.IO CORS callback. Removed wildcard `Access-Control-Allow-Origin: *` from camera stream/capture endpoints and gated them behind `requirePermission("attendance", "read")`.
- **Strict request limits & input validation**: Enforced `express.json({ limit: "2mb" })`, `express.urlencoded({ extended: false, limit: "256kb" })`, `x-powered-by` disabled, `parsePositiveInt` on route IDs, and Zod schemas on unsafe write paths.
- **External URL & CSV injection protection**: `validateSafeExternalUrl` blocks bad schemes, loopback, private IPs (optional LAN allowance for RTSP cameras), and cloud metadata endpoints (`169.254.169.254`, `metadata.google.internal`). `csvCell` neutralizes spreadsheet formula prefixes across employee, attendance, and audit CSV exports.
- **Biometric privacy controls**: Added `GET /api/attendance/face/consent`, `POST /api/attendance/face/consent`, `POST /api/attendance/face/consent/withdraw` (atomic revocation of active face profiles), and `DELETE /api/attendance/face/profile/:employeeId/purge` (permanent erasure + audit log).

#### 3. Reliability
- **Transactional multi-step writes** (`db.transaction()`) added for:
  - `POST /api/employees` / `PUT /api/employees/:id` / `POST /api/employees/bulk-status` / `POST /api/employees/bulk-import`
  - `POST /api/organization/tenants`
  - `POST /api/attendance/manual` / `POST /api/attendance/clock` / `POST /api/attendance/regularizations/:id/review` (with atomic `status='pending'` guard)
  - `POST /api/leave/types` / `POST /api/leave/requests` / `POST /api/leave/requests/:id/review` / `POST /api/leave/requests/:id/cancel` (with atomic `status='pending'` guard preventing double approval/refund)
  - `POST /api/shifts/assign` / `POST /api/shifts/change-requests/:id/review`
  - `POST /api/communication/announcements`
  - `PATCH /api/access/users/:id` and `POST /api/auth/logout-all`
  - `POST /api/attendance/face/verify-punch` and consent withdrawal
- **Idempotency protection**: Added `idempotencyGuard` supporting `Idempotency-Key` header (returns `x-idempotent-replay: true`) on `/api/attendance/clock`, `/api/leave/requests`, and `/api/organization/tenants`.
- **Retry helper**: Added `withRetry` with exponential backoff for transient external service calls.
- **Centralized error handling & request IDs**: Added `requestObservability` (`x-request-id` on every response) and `centralizedErrorHandler` mapping validation, auth, conflict, and unexpected errors consistently without leaking stack traces.

#### 4. Observability
- **Structured JSON request logging** with `ts`, `level`, `requestId`, `method`, `path`, `status`, `durationMs`, `tenantId`, `userId`, and `errorCategory`.
- **Health & metrics endpoints**:
  - `GET /api/health` now performs a live database `SELECT 1` ping with latency and reports uptime/engine status (`200` healthy / `503` degraded).
  - `GET /api/metrics` exposes uptime, request counts, error categories, and latency snapshot, restricted strictly to Platform Super Admins (`requireAuth, requirePlatformAdmin`).
- **Updated OpenAPI reference** (`src/server/routes/docs.ts`) covering all new endpoints.

#### 5. Automated Testing & CI
- Added zero-dependency Node built-in test suite (`tsx --test`) via `npm test`, `npm run test:unit`, and `npm run test:integration`.
- **`tests/unit/domainLogic.test.ts`**: 15 unit tests covering RBAC permission checks, `parsePositiveInt`, `csvCell`, password strength, URL validation, attendance rule evaluation, overnight hours, leave counting (calendar + business days excluding weekends/holidays), accruals, carry-forward caps, leave overlap detection, shift durations/rest gaps, tenant scope helper, and `withRetry`.
- **`tests/integration/api-security.test.ts`**: 17 integration/E2E tests running against isolated in-memory PGlite (`PGLITE_DATA_DIR=:memory:`) covering health/metrics RBAC, safe headers, unauthenticated 401s, password policy, login lockout, `logout-all` revocation, full Tenant A vs Tenant B isolation (employees, documents, attendance, leave, shifts, org mutations, announcements, roles, sessions), manager/ESS report & search scoping, idempotency replays, double-approval conflict protection, shift rest-gap warnings, biometric consent grant/withdraw/purge, CSV exports, and an end-to-end API smoke flow.
- **`.github/workflows/ci.yml`**: GitHub Actions workflow running `npm ci`, `npm run lint`, `npm run build`, and `npm test`.

---

### P1 — High-Value Functional Enhancements
- **Employees**: Added `GET /api/employees/duplicates` (email/phone duplicate detection) and `POST /api/employees/bulk-import/preview` (row-level Zod validation + duplicate flagging returning `validCount`, `duplicateCount`, `invalidCount`, and normalized rows before commit).
- **Attendance**: Policy-aware working hours/late/early/overtime evaluation and scoped CSV export including `Overtime Hours`.
- **Leave**: Half-day policy validation, overlap detection (`409 Conflict` against pending/approved requests), and audited `POST /api/leave/balances/adjust`.
- **Shifts**: Transactional roster assignment returning consecutive-day rest-gap conflict warnings (<11h rest).
- **Dashboard & Reports**: Date-range filtering (`startDate`/`endDate`) and summary metrics (`totalRecords`, `avgWorkingHours`, `totalOvertimeHours`, `absenteeismRate`, `lateCount`) with role-based gating.
- **Communication**: Targeted announcement delivery (only notifies matching department/branch/selected employees; returns `notifiedCount`) and notification filtering (`q`, `category`, `unreadOnly`).

---

### P2 — Frontend UX & Accessibility Upgrades
- **`src/components/ui/ErrorBoundary.tsx`**: React error boundary with structured error logging hook, Try Again recovery, and reload fallback wrapping the app root.
- **`src/components/ui/CommandPalette.tsx`**: Keyboard-accessible `Ctrl+K` / `Cmd+K` palette combining permitted page navigation and live scoped `/api/dashboard/search` results with Arrow/Enter/Escape controls and focus restoration.
- **`src/components/ui/Primitives.tsx`**: Added reusable accessible `ErrorState` (with Retry) and `ConfirmDialog` (`role="alertdialog"`, Escape close, focus restore); enhanced `Drawer` with focus save/restore on open/close.
- **`src/components/layout/AppShell.tsx`**: Added skip-to-content link, `aria-current="page"` on active nav buttons, keyboard focus rings, Quick Jump (`⌘K`) trigger, and wired `CommandPalette`.
- **`src/App.tsx`**: Wrapped root in `ErrorBoundary` and synchronized URL hash deep links (`#employees/12`, `#leave`, etc.) with `hashchange` handling.

---

## Impact Assessment
- **Security**: Eliminated cross-tenant document/announcement insert bugs, removed hardcoded JWT fallback and wildcard stream CORS, blocked formula/URL abuse vectors, enforced strong passwords + login lockout, and added biometric consent/erasure flows.
- **Reliability**: Prevented double leave approvals, race-prone regularization reviews, and duplicate clock-in/leave submissions through DB transactions and idempotency guards; surfaced previously unmounted face-attendance routes.
- **UX & Accessibility**: Improved keyboard navigation, focus restoration, error recovery, deep-linking, and global search speed without changing the StrataHR visual identity.
- **Operations & Maintainability**: Structured JSON logs with request IDs, DB-backed health checks, admin-only metrics, OpenAPI updates, and CI-verified unit/integration tests reduce regression risk for future releases.

---

## Verification Results
- **Unit + Integration + E2E API Smoke Tests (`npm test`)**: **32 passed, 0 failed** (11 suites, ~17.4s on isolated in-memory PGlite).
- **TypeScript Check (`npm run lint` / `tsc --noEmit`)**: **Passed (0 errors)**.
- **Production Build (`vite build`)**: **Succeeded**.
- **Live Server Verification**: Confirmed after dev server restart via HTTP checks on `/api/health`, `/api/metrics`, `/api/auth/workspaces`, `/api/attendance/face/consent`, and `/`.

---

## Remaining Limitations & Recommended Next Phase
- **MFA enrollment UI & provider configuration**: Firebase MFA enrollment/challenge UI requires Firebase project Identity Platform MFA enablement and client-side enrollment screens.
- **Email / SMS / Push notification channels**: Current notifications are in-app + Socket.IO real-time; SMTP/provider-backed email, SMS, and Web Push workers are not yet configured.
- **Distributed state stores**: Login lockout, rate limiters, and idempotency cache are currently in-memory (single-node); move to Redis/PostgreSQL tables before horizontal multi-instance scaling.
- **Browser-level E2E & automated accessibility audits**: API E2E smoke tests run in Node; adding Playwright browser flows and `axe-core` checks is recommended next.
- **Rich UX workflows**: Drag-and-drop shift roster scheduling, rich-text announcement editor/attachments, and persistent background job queues (exports/scheduled announcements) remain candidates for a future phase.
- **Re-sync with original review doc**: Once `HRMS_REVIEW_AND_ENHANCEMENTS.md` is provided, compare remaining items line-by-line against this implementation.
