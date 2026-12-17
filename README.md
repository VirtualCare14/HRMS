# StrataHR — Enterprise Multi-Tenant HRMS

## Repository & Migration Assessment
The workspace started as a Vite + React 19 + Tailwind CSS v4 + Express application. Rather than creating a duplicate application or breaking the active AI Studio Vite runtime on port 3000, the repository was extended into a **Modular Monolith** preserving the Vite + React 19 frontend and pairing it with a modular Express + TypeScript backend (`server.ts`, `src/server/routes/*`), Mongoose + MongoDB (`src/db/*`), Firebase Authentication, and Socket.IO real-time notifications.

## Architecture Modules
- **Auth & Tenant Isolation**: `src/server/routes/auth.ts`, `src/server/middleware/auth.ts` (Workspace Code, Subdomain, Google OAuth, JWT access/refresh tokens, active session revocation).
- **RBAC & Auditability**: `src/server/routes/roles.ts`, `src/server/permissions.ts` (Module-level CRUD + Approve/Reject/Export matrix, custom roles, immutable audit logs, login history).
- **Organization**: `src/server/routes/organization.ts` (Tenant settings, working days, branches, departments, designations, visual reporting hierarchy, holidays).
- **Employees**: `src/server/routes/employees.ts` (Paginated/searchable/filterable directory, CSV import/export, bulk actions, 7-tab detail profile, documents, lifecycle history).
- **Attendance & Biometric Framework**: `src/server/routes/attendance.ts` (Daily/monthly logs, ESS clock-in/out, regularizations, hybrid API/SDK/local-agent biometric device registry with explicit Pending Configuration guards).
- **Shifts & Roster**: `src/server/routes/shifts.ts` (Fixed/rotational/flexible/overnight shifts, interactive calendar roster, bulk assign, swap requests).
- **Leave Management**: `src/server/routes/leave.ts` (Policy configuration, accrual & carry-forward balances, half-day requests, approval queue, calendar).
- **ESS / MSS & Communication**: `src/server/routes/dashboard.ts`, `src/server/routes/communication.ts`, `src/server/routes/docs.ts` (Role-adapted dashboards, personal & team self-service, targeted announcements, live Socket.IO notifications, OpenAPI `/api/docs.json`).

## Development & Deployment Commands
- **Install dependencies**: `npm install`
- **Database**: Set `MONGODB_URI` in `.env`. The server verifies the connection before listening and creates MongoDB collections and indexes through Mongoose.
- **Development server (Port 3000)**: `npm run dev`
- **Typecheck**: `npm run lint`
- **Production build**: `npm run build`
- **Production start**: `npm run start`
