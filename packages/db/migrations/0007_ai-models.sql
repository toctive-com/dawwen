CREATE TYPE "public"."ai_model_kind" AS ENUM('chat', 'embedding', 'transcription', 'speech');--> statement-breakpoint
CREATE TYPE "public"."ai_model_path" AS ENUM('chat', 'embeddings', 'audio.transcriptions', 'audio.speech');--> statement-breakpoint
CREATE TABLE "ai_model_catalog" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"model_id" text NOT NULL,
	"kind" "ai_model_kind" NOT NULL,
	"path" "ai_model_path" NOT NULL,
	"dims" integer[],
	"capabilities" text[] NOT NULL,
	"price" jsonb NOT NULL,
	"context_length" integer,
	"has_batch" boolean NOT NULL,
	"has_zdr" boolean NOT NULL,
	"expires_on" date,
	"first_seen" timestamp with time zone NOT NULL,
	"last_seen" timestamp with time zone NOT NULL,
	"deprecated_at" timestamp with time zone,
	CONSTRAINT "ai_model_catalog_tenant_id_model_id_key" UNIQUE("tenant_id","model_id")
);
--> statement-breakpoint
ALTER TABLE "ai_model_catalog" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ai_task_config" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"task_key" text NOT NULL,
	"primary_model" text,
	"fallback_models" text[],
	"budget_fallback_model" text,
	"params" jsonb,
	"provider_prefs" jsonb,
	"prompt_version" text,
	"max_cost_usd" numeric(12, 6),
	"enabled" boolean DEFAULT true NOT NULL,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_task_config_tenant_id_task_key_key" UNIQUE("tenant_id","task_key")
);
--> statement-breakpoint
ALTER TABLE "ai_task_config" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_model_catalog" ADD CONSTRAINT "ai_model_catalog_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_task_config" ADD CONSTRAINT "ai_task_config_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_task_config" ADD CONSTRAINT "ai_task_config_updated_by_fkey" FOREIGN KEY ("tenant_id","updated_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant" ON "ai_model_catalog" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("ai_model_catalog"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("ai_model_catalog"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "system" ON "ai_model_catalog" AS PERMISSIVE FOR SELECT TO "dawwen_app" USING ("ai_model_catalog"."tenant_id" = '00000000-0000-0000-0000-000000000000'::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "ai_task_config" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("ai_task_config"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("ai_task_config"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON ai_task_config FOR EACH ROW EXECUTE FUNCTION set_updated_at();
