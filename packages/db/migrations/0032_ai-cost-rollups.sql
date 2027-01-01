-- Daily AI cost rollups per Cairo day, task, model and workspace, and the daily reconciliation with OpenRouter's
-- activity per key and UTC day (F0.8, 02-architecture §2.11, T0.8-08). Both are derived and written only by the worker:
-- a run deletes and writes a day again, so both tables can be recomputed from `ai_usage` at any time. New tables only.
CREATE TABLE "ai_cost_reconciliations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"day" date NOT NULL,
	"scope" "spend_scope" NOT NULL,
	"model" text,
	"our_calls" integer NOT NULL,
	"our_cost_usd" numeric(14, 6) NOT NULL,
	"our_cost_unknown" integer NOT NULL,
	"their_requests" integer NOT NULL,
	"their_cost_usd" numeric(14, 6) NOT NULL,
	"drift_usd" numeric(14, 6) NOT NULL,
	"drift_ratio" double precision NOT NULL,
	"mismatch" boolean NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ai_cost_reconciliations_key" UNIQUE NULLS NOT DISTINCT("tenant_id","day","scope","model"),
	CONSTRAINT "ai_cost_reconciliations_scope_check" CHECK ("ai_cost_reconciliations"."scope" IN ('ai', 'ops')),
	CONSTRAINT "ai_cost_reconciliations_counts_check" CHECK ("ai_cost_reconciliations"."our_calls" >= 0 AND "ai_cost_reconciliations"."our_cost_unknown" >= 0 AND "ai_cost_reconciliations"."their_requests" >= 0 AND "ai_cost_reconciliations"."drift_ratio" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ai_cost_reconciliations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ai_usage_rollups" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"day" date NOT NULL,
	"task_key" text NOT NULL,
	"model" text,
	"workspace_id" uuid,
	"calls" integer NOT NULL,
	"failed" integer NOT NULL,
	"cancelled" integer NOT NULL,
	"fallbacks" integer NOT NULL,
	"hedged" integer NOT NULL,
	"input_tokens" bigint NOT NULL,
	"cached_tokens" bigint NOT NULL,
	"output_tokens" bigint NOT NULL,
	"reasoning_tokens" bigint NOT NULL,
	"audio_seconds" double precision NOT NULL,
	"cost_usd" numeric(14, 6) NOT NULL,
	"estimated" integer NOT NULL,
	"cost_unknown" integer NOT NULL,
	"latency_p50_ms" integer,
	"latency_p95_ms" integer,
	"computed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ai_usage_rollups_key" UNIQUE NULLS NOT DISTINCT("tenant_id","day","task_key","model","workspace_id"),
	CONSTRAINT "ai_usage_rollups_counts_check" CHECK ("ai_usage_rollups"."calls" > 0 AND "ai_usage_rollups"."failed" >= 0 AND "ai_usage_rollups"."cancelled" >= 0 AND "ai_usage_rollups"."fallbacks" >= 0 AND "ai_usage_rollups"."hedged" >= 0 AND "ai_usage_rollups"."estimated" >= 0 AND "ai_usage_rollups"."cost_unknown" >= 0 AND "ai_usage_rollups"."failed" + "ai_usage_rollups"."cancelled" <= "ai_usage_rollups"."calls" AND "ai_usage_rollups"."estimated" + "ai_usage_rollups"."cost_unknown" <= "ai_usage_rollups"."calls"),
	CONSTRAINT "ai_usage_rollups_cost_usd_check" CHECK ("ai_usage_rollups"."cost_usd" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ai_usage_rollups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_cost_reconciliations" ADD CONSTRAINT "ai_cost_reconciliations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_rollups" ADD CONSTRAINT "ai_usage_rollups_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_rollups" ADD CONSTRAINT "ai_usage_rollups_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant" ON "ai_cost_reconciliations" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("ai_cost_reconciliations"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("ai_cost_reconciliations"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "ai_usage_rollups" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("ai_usage_rollups"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("ai_usage_rollups"."tenant_id" = current_setting('app.tenant_id')::uuid);
