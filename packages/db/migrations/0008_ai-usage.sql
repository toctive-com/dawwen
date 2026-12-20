CREATE TYPE "public"."ai_call_status" AS ENUM('done', 'failed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."ai_cost_source" AS ENUM('provider_reported', 'estimated');--> statement-breakpoint
CREATE TYPE "public"."ai_subject" AS ENUM('capture', 'conversation', 'job');--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid,
	"task_key" text NOT NULL,
	"config_hash" text NOT NULL,
	"prompt_version" text NOT NULL,
	"requested_chain" text[] NOT NULL,
	"served_model" text,
	"served_provider" text,
	"generation_id" text,
	"fallback_depth" smallint,
	"override_source" text,
	"subject_type" "ai_subject",
	"subject_id" uuid,
	"input_tokens" integer,
	"cached_tokens" integer,
	"cache_write_tokens" integer,
	"output_tokens" integer,
	"reasoning_tokens" integer,
	"audio_seconds" real,
	"chars" integer,
	"cost_usd" numeric(12, 6),
	"cost_source" "ai_cost_source",
	"latency_ms" integer NOT NULL,
	"ttft_ms" integer,
	"deadline_ms" integer,
	"hedged" boolean DEFAULT false NOT NULL,
	"zdr" boolean NOT NULL,
	"third_party" boolean NOT NULL,
	"escalated_from" text,
	"escalation_rule" smallint,
	"status" "ai_call_status" NOT NULL,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_third_party_check" CHECK ("ai_usage"."zdr" OR NOT "ai_usage"."third_party"),
	CONSTRAINT "ai_usage_subject_check" CHECK (("ai_usage"."subject_type" IS NULL) = ("ai_usage"."subject_id" IS NULL)),
	CONSTRAINT "ai_usage_cost_check" CHECK (("ai_usage"."cost_usd" IS NULL) = ("ai_usage"."cost_source" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_model_catalog" ADD COLUMN "reasoning" jsonb;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_fkey" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_tenant_id_created_at_idx" ON "ai_usage" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE POLICY "tenant" ON "ai_usage" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("ai_usage"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("ai_usage"."tenant_id" = current_setting('app.tenant_id')::uuid);