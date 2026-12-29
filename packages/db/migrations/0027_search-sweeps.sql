-- When the worker's search sweep last served each tenant (02-architecture §2.1 *Text search*): a run serves the tenants it
-- served longest ago first, so every tenant moves on in turn across workers and restarts. A new table only.
CREATE TABLE "search_sweeps" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"swept_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "search_sweeps" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "search_sweeps" ADD CONSTRAINT "search_sweeps_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant" ON "search_sweeps" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("search_sweeps"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("search_sweeps"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "jobs" ON "search_sweeps" AS PERMISSIVE FOR SELECT TO "dawwen_ops" USING (true);