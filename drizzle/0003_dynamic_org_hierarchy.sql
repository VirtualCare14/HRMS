CREATE TABLE IF NOT EXISTS "org_hierarchy_levels" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
	"level_name" text NOT NULL,
	"display_name" text NOT NULL,
	"plural_name" text NOT NULL,
	"description" text,
	"display_order" integer DEFAULT 0 NOT NULL,
	"parent_level_id" integer REFERENCES "org_hierarchy_levels"("id") ON DELETE restrict,
	"is_required" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"show_in_employee_form" boolean DEFAULT true NOT NULL,
	"show_in_reports" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "org_hierarchy_levels_tenant_name_idx" ON "org_hierarchy_levels" ("tenant_id", "level_name");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "org_hierarchy_levels_tenant_order_idx" ON "org_hierarchy_levels" ("tenant_id", "display_order");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "org_units" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
	"level_id" integer NOT NULL REFERENCES "org_hierarchy_levels"("id") ON DELETE restrict,
	"parent_unit_id" integer REFERENCES "org_units"("id") ON DELETE restrict,
	"branch_id" integer REFERENCES "branches"("id") ON DELETE set null,
	"unit_name" text NOT NULL,
	"unit_code" text NOT NULL,
	"unit_head_employee_id" integer REFERENCES "employees"("id") ON DELETE set null,
	"description" text,
	"status" text DEFAULT 'active' NOT NULL,
	"legacy_department_id" integer REFERENCES "departments"("id") ON DELETE set null,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "org_units_status_check" CHECK ("status" IN ('active', 'inactive'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "org_units_tenant_code_idx" ON "org_units" ("tenant_id", "unit_code");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "org_units_tenant_level_idx" ON "org_units" ("tenant_id", "level_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "org_units_tenant_parent_idx" ON "org_units" ("tenant_id", "parent_unit_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "org_units_tenant_status_idx" ON "org_units" ("tenant_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "org_units_tenant_legacy_dept_idx" ON "org_units" ("tenant_id", "legacy_department_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "org_unit_head_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
	"org_unit_id" integer NOT NULL REFERENCES "org_units"("id") ON DELETE cascade,
	"employee_id" integer REFERENCES "employees"("id") ON DELETE set null,
	"action" text NOT NULL,
	"effective_from" text NOT NULL,
	"effective_to" text,
	"changed_by" integer REFERENCES "users"("id") ON DELETE set null,
	"remarks" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "org_unit_head_action_check" CHECK ("action" IN ('assigned', 'changed', 'removed'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "org_unit_head_history_tenant_unit_idx" ON "org_unit_head_history" ("tenant_id", "org_unit_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "employee_org_assignments" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
	"employee_id" integer NOT NULL REFERENCES "employees"("id") ON DELETE cascade,
	"organizational_unit_id" integer NOT NULL REFERENCES "org_units"("id") ON DELETE restrict,
	"effective_from" text NOT NULL,
	"effective_to" text,
	"assigned_by" integer REFERENCES "users"("id") ON DELETE set null,
	"remarks" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "emp_org_assign_status_check" CHECK ("status" IN ('active', 'transferred', 'ended'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "emp_org_assign_tenant_emp_idx" ON "employee_org_assignments" ("tenant_id", "employee_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "emp_org_assign_tenant_unit_idx" ON "employee_org_assignments" ("tenant_id", "organizational_unit_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "org_transfer_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant_id" integer NOT NULL REFERENCES "tenants"("id"),
	"employee_id" integer NOT NULL REFERENCES "employees"("id") ON DELETE cascade,
	"from_unit_id" integer REFERENCES "org_units"("id") ON DELETE set null,
	"to_unit_id" integer NOT NULL REFERENCES "org_units"("id") ON DELETE restrict,
	"effective_date" text NOT NULL,
	"reason" text NOT NULL,
	"remarks" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by" integer REFERENCES "users"("id") ON DELETE set null,
	"reviewed_by" integer REFERENCES "users"("id") ON DELETE set null,
	"reviewed_at" timestamp,
	"review_notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "org_transfer_status_check" CHECK ("status" IN ('pending', 'approved', 'rejected', 'completed'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "org_transfer_tenant_emp_idx" ON "org_transfer_requests" ("tenant_id", "employee_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "org_transfer_tenant_status_idx" ON "org_transfer_requests" ("tenant_id", "status");
--> statement-breakpoint
INSERT INTO "org_hierarchy_levels" (
	"tenant_id", "level_name", "display_name", "plural_name", "description",
	"display_order", "parent_level_id", "is_required", "is_active",
	"show_in_employee_form", "show_in_reports"
)
SELECT DISTINCT d."tenant_id", 'department', 'Department', 'Departments',
	'Default migrated department level', 1, NULL::integer, false, true, true, true
FROM "departments" d
WHERE NOT EXISTS (
	SELECT 1 FROM "org_hierarchy_levels" l
	WHERE l."tenant_id" = d."tenant_id" AND l."level_name" = 'department'
);
--> statement-breakpoint
INSERT INTO "org_units" (
	"tenant_id", "level_id", "parent_unit_id", "branch_id", "unit_name",
	"unit_code", "unit_head_employee_id", "description", "status", "legacy_department_id"
)
SELECT
	d."tenant_id",
	l."id",
	NULL::integer,
	d."branch_id",
	d."name",
	CASE
		WHEN EXISTS (
			SELECT 1 FROM "departments" d2
			WHERE d2."tenant_id" = d."tenant_id"
			  AND UPPER(TRIM(d2."code")) = UPPER(TRIM(d."code"))
			  AND d2."id" < d."id"
		) THEN UPPER(TRIM(d."code")) || '-D' || d."id"::text
		ELSE UPPER(TRIM(d."code"))
	END,
	CASE
		WHEN d."head_employee_id" IS NOT NULL AND EXISTS (
			SELECT 1 FROM "employees" e
			WHERE e."id" = d."head_employee_id" AND e."tenant_id" = d."tenant_id"
		) THEN d."head_employee_id"
		ELSE NULL::integer
	END,
	d."description",
	'active',
	d."id"
FROM "departments" d
JOIN "org_hierarchy_levels" l
	ON l."tenant_id" = d."tenant_id" AND l."level_name" = 'department'
WHERE NOT EXISTS (
	SELECT 1 FROM "org_units" u
	WHERE u."tenant_id" = d."tenant_id" AND u."legacy_department_id" = d."id"
);
--> statement-breakpoint
INSERT INTO "employee_org_assignments" (
	"tenant_id", "employee_id", "organizational_unit_id", "effective_from",
	"effective_to", "remarks", "status"
)
SELECT
	e."tenant_id",
	e."id",
	u."id",
	e."date_of_joining",
	NULL::text,
	'Migrated from legacy department assignment',
	'active'
FROM "employees" e
JOIN "org_units" u
	ON u."tenant_id" = e."tenant_id" AND u."legacy_department_id" = e."department_id"
WHERE e."department_id" IS NOT NULL
  AND NOT EXISTS (
	SELECT 1 FROM "employee_org_assignments" a
	WHERE a."tenant_id" = e."tenant_id" AND a."employee_id" = e."id" AND a."status" = 'active'
);
