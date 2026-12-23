ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "manager_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "branches_tenant_manager_idx" ON "branches" ("tenant_id", "manager_user_id");
