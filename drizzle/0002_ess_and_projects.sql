ALTER TABLE "employee_documents" ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'pending' NOT NULL;
--> statement-breakpoint
ALTER TABLE "employee_documents" ADD COLUMN IF NOT EXISTS "rejection_reason" text;
--> statement-breakpoint
ALTER TABLE "employee_documents" ADD COLUMN IF NOT EXISTS "expiry_date" text;
--> statement-breakpoint
ALTER TABLE "employee_documents" ADD COLUMN IF NOT EXISTS "is_policy_document" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "employee_documents" ADD COLUMN IF NOT EXISTS "acknowledged_at" timestamp;
--> statement-breakpoint
ALTER TABLE "employee_documents" ADD COLUMN IF NOT EXISTS "verified_by" integer REFERENCES "users"("id");
--> statement-breakpoint
ALTER TABLE "employee_documents" ADD COLUMN IF NOT EXISTS "verified_at" timestamp;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "projects" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "branch_id" integer REFERENCES "branches"("id"),
  "name" text NOT NULL,
  "code" text NOT NULL,
  "description" text,
  "objectives" text,
  "client_name" text,
  "is_client_confidential" boolean DEFAULT false NOT NULL,
  "project_manager_id" integer REFERENCES "employees"("id") ON DELETE SET NULL,
  "location" text,
  "tech_stack" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "milestones" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "start_date" text NOT NULL,
  "expected_end_date" text,
  "status" text DEFAULT 'active' NOT NULL,
  "created_by" integer REFERENCES "users"("id"),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "projects_tenant_code_idx" ON "projects" ("tenant_id", "code");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "projects_tenant_status_idx" ON "projects" ("tenant_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_assignments" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "project_id" integer NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "employee_id" integer NOT NULL REFERENCES "employees"("id") ON DELETE CASCADE,
  "role" text NOT NULL,
  "project_manager_id" integer REFERENCES "employees"("id") ON DELETE SET NULL,
  "joining_date" text NOT NULL,
  "start_date" text NOT NULL,
  "expected_end_date" text,
  "actual_end_date" text,
  "allocation_pct" integer DEFAULT 100 NOT NULL CHECK ("allocation_pct" >= 1 AND "allocation_pct" <= 100),
  "work_location" text,
  "responsibilities" text,
  "remarks" text,
  "release_reason" text,
  "status" text DEFAULT 'active' NOT NULL,
  "assigned_by" integer REFERENCES "users"("id"),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "proj_assign_tenant_emp_idx" ON "project_assignments" ("tenant_id", "employee_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "proj_assign_tenant_proj_idx" ON "project_assignments" ("tenant_id", "project_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_change_requests" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "employee_id" integer NOT NULL REFERENCES "employees"("id"),
  "assignment_id" integer REFERENCES "project_assignments"("id") ON DELETE SET NULL,
  "current_project_id" integer NOT NULL REFERENCES "projects"("id"),
  "requested_project_id" integer REFERENCES "projects"("id"),
  "reason_category" text DEFAULT 'other' NOT NULL,
  "reason" text NOT NULL,
  "preferred_effective_date" text NOT NULL,
  "remarks" text,
  "status" text DEFAULT 'pending' NOT NULL,
  "pm_reviewed_by" integer REFERENCES "users"("id"),
  "pm_reviewed_at" timestamp,
  "pm_notes" text,
  "hr_reviewed_by" integer REFERENCES "users"("id"),
  "hr_reviewed_at" timestamp,
  "hr_notes" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "proj_chg_tenant_emp_idx" ON "project_change_requests" ("tenant_id", "employee_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "employee_extended_profiles" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "employee_id" integer NOT NULL UNIQUE REFERENCES "employees"("id") ON DELETE CASCADE,
  "alternate_phone" text,
  "personal_email" text,
  "blood_group" text,
  "marital_status" text,
  "nationality" text,
  "current_address" text,
  "permanent_address" text,
  "emergency_contacts" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "family_members" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "education_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "previous_employments" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "bank_account_holder" text,
  "bank_name" text,
  "bank_account_number" text,
  "bank_ifsc_code" text,
  "pan_number" text,
  "national_id_number" text,
  "nominee_name" text,
  "nominee_relation" text,
  "nominee_share_pct" integer,
  "skills" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "emp_ext_profile_tenant_emp_idx" ON "employee_extended_profiles" ("tenant_id", "employee_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "profile_change_requests" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "employee_id" integer NOT NULL REFERENCES "employees"("id"),
  "section" text NOT NULL,
  "field_changes" jsonb NOT NULL,
  "reason" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "reviewed_by" integer REFERENCES "users"("id"),
  "reviewed_at" timestamp,
  "review_notes" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "prof_chg_tenant_emp_idx" ON "profile_change_requests" ("tenant_id", "employee_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "onboarding_records" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "employee_id" integer NOT NULL UNIQUE REFERENCES "employees"("id") ON DELETE CASCADE,
  "lifecycle_stage" text DEFAULT 'active' NOT NULL,
  "offer_title" text,
  "offer_summary" text,
  "offer_issued_at" timestamp,
  "offer_status" text DEFAULT 'accepted' NOT NULL,
  "offer_responded_at" timestamp,
  "offer_notes" text,
  "induction_schedule" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "acknowledged_policies" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "checklist" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "onboarding_tenant_emp_idx" ON "onboarding_records" ("tenant_id", "employee_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "document_requests" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "employee_id" integer NOT NULL REFERENCES "employees"("id"),
  "document_type" text NOT NULL,
  "purpose" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "fulfilled_document_id" integer REFERENCES "employee_documents"("id") ON DELETE SET NULL,
  "notes" text,
  "reviewed_by" integer REFERENCES "users"("id"),
  "reviewed_at" timestamp,
  "review_notes" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "doc_req_tenant_emp_idx" ON "document_requests" ("tenant_id", "employee_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ess_attendance_requests" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "employee_id" integer NOT NULL REFERENCES "employees"("id"),
  "request_type" text NOT NULL,
  "start_date" text NOT NULL,
  "end_date" text NOT NULL,
  "reason" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "reviewed_by" integer REFERENCES "users"("id"),
  "reviewed_at" timestamp,
  "review_notes" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ess_att_req_tenant_emp_idx" ON "ess_attendance_requests" ("tenant_id", "employee_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "assets" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "asset_tag" text NOT NULL,
  "category" text DEFAULT 'laptop' NOT NULL,
  "name" text NOT NULL,
  "brand" text,
  "model" text,
  "serial_number" text,
  "assigned_employee_id" integer REFERENCES "employees"("id") ON DELETE SET NULL,
  "issued_date" text,
  "returned_date" text,
  "acknowledged_at" timestamp,
  "condition" text DEFAULT 'good' NOT NULL,
  "clearance_status" text DEFAULT 'assigned' NOT NULL,
  "notes" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "assets_tenant_tag_idx" ON "assets" ("tenant_id", "asset_tag");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "assets_tenant_emp_idx" ON "assets" ("tenant_id", "assigned_employee_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "asset_requests" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "asset_id" integer REFERENCES "assets"("id") ON DELETE SET NULL,
  "employee_id" integer NOT NULL REFERENCES "employees"("id"),
  "request_type" text NOT NULL,
  "description" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "resolution_notes" text,
  "reviewed_by" integer REFERENCES "users"("id"),
  "reviewed_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "asset_req_tenant_emp_idx" ON "asset_requests" ("tenant_id", "employee_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "expenses" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "employee_id" integer NOT NULL REFERENCES "employees"("id"),
  "category" text NOT NULL,
  "title" text NOT NULL,
  "expense_date" text NOT NULL,
  "amount" numeric(12, 2) NOT NULL,
  "currency" text DEFAULT 'INR' NOT NULL,
  "receipt_file_name" text,
  "description" text,
  "status" text DEFAULT 'pending' NOT NULL,
  "rejection_reason" text,
  "reviewed_by" integer REFERENCES "users"("id"),
  "reviewed_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expenses_tenant_emp_idx" ON "expenses" ("tenant_id", "employee_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "performance_goals" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "employee_id" integer NOT NULL REFERENCES "employees"("id"),
  "cycle" text DEFAULT '2026-Q4' NOT NULL,
  "title" text NOT NULL,
  "kpi_metric" text,
  "target_value" text,
  "current_value" text,
  "progress_pct" integer DEFAULT 0 NOT NULL,
  "category" text DEFAULT 'goal' NOT NULL,
  "due_date" text,
  "status" text DEFAULT 'active' NOT NULL,
  "created_by" integer REFERENCES "users"("id"),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "perf_goals_tenant_emp_idx" ON "performance_goals" ("tenant_id", "employee_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "performance_reviews" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "employee_id" integer NOT NULL REFERENCES "employees"("id"),
  "cycle" text NOT NULL,
  "self_rating" integer,
  "self_appraisal" text,
  "manager_rating" integer,
  "manager_feedback" text,
  "hr_private_notes" text,
  "peer_feedback" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "status" text DEFAULT 'draft' NOT NULL,
  "submitted_at" timestamp,
  "reviewed_by" integer REFERENCES "users"("id"),
  "reviewed_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "perf_rev_tenant_emp_idx" ON "performance_reviews" ("tenant_id", "employee_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "trainings" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "title" text NOT NULL,
  "category" text DEFAULT 'Technical' NOT NULL,
  "provider" text,
  "description" text,
  "scheduled_date" text NOT NULL,
  "duration_hours" numeric(5, 1) DEFAULT '2.0' NOT NULL,
  "is_mandatory" boolean DEFAULT false NOT NULL,
  "created_by" integer REFERENCES "users"("id"),
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trainings_tenant_date_idx" ON "trainings" ("tenant_id", "scheduled_date");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "training_assignments" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "training_id" integer NOT NULL REFERENCES "trainings"("id") ON DELETE CASCADE,
  "employee_id" integer NOT NULL REFERENCES "employees"("id") ON DELETE CASCADE,
  "status" text DEFAULT 'assigned' NOT NULL,
  "completion_date" text,
  "certificate_file_name" text,
  "certificate_url" text,
  "score" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "training_assign_unique_idx" ON "training_assignments" ("tenant_id", "training_id", "employee_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "helpdesk_tickets" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "ticket_code" text NOT NULL,
  "employee_id" integer NOT NULL REFERENCES "employees"("id"),
  "category" text NOT NULL,
  "priority" text DEFAULT 'medium' NOT NULL,
  "subject" text NOT NULL,
  "description" text NOT NULL,
  "attachment_name" text,
  "assigned_department_id" integer REFERENCES "departments"("id"),
  "assigned_to_user_id" integer REFERENCES "users"("id"),
  "status" text DEFAULT 'open' NOT NULL,
  "sla_due_at" timestamp,
  "resolution_notes" text,
  "resolved_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "helpdesk_tenant_code_idx" ON "helpdesk_tickets" ("tenant_id", "ticket_code");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "helpdesk_tenant_emp_idx" ON "helpdesk_tickets" ("tenant_id", "employee_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "helpdesk_comments" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "ticket_id" integer NOT NULL REFERENCES "helpdesk_tickets"("id") ON DELETE CASCADE,
  "author_user_id" integer NOT NULL REFERENCES "users"("id"),
  "author_name" text NOT NULL,
  "is_internal" boolean DEFAULT false NOT NULL,
  "message" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "helpdesk_comments_ticket_idx" ON "helpdesk_comments" ("tenant_id", "ticket_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "exit_requests" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
  "employee_id" integer NOT NULL REFERENCES "employees"("id"),
  "resignation_date" text NOT NULL,
  "proposed_last_working_day" text NOT NULL,
  "approved_last_working_day" text,
  "notice_period_days" integer DEFAULT 30 NOT NULL,
  "reason_category" text DEFAULT 'career_growth' NOT NULL,
  "reason" text NOT NULL,
  "status" text DEFAULT 'submitted' NOT NULL,
  "manager_reviewed_by" integer REFERENCES "users"("id"),
  "manager_reviewed_at" timestamp,
  "manager_notes" text,
  "hr_reviewed_by" integer REFERENCES "users"("id"),
  "hr_reviewed_at" timestamp,
  "hr_notes" text,
  "checklist" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "clearances" jsonb NOT NULL,
  "exit_interview" jsonb,
  "handover_notes" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "exit_req_tenant_emp_idx" ON "exit_requests" ("tenant_id", "employee_id", "status");
