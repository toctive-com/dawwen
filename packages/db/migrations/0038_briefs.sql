-- The morning brief (02-architecture §2.7, E5 F5.2, T5.2-01): one per user and day, written by the worker. Devices get
-- the last 30 days (§2.13) and change only `played_at` and `listened_ms`, through `brief.markPlayed`. `plan_id` gets its
-- foreign key with the migration that creates `plans` (T5.1-01).
CREATE TYPE "public"."brief_status" AS ENUM('scheduled', 'scripting', 'synthesizing', 'ready', 'text_only', 'failed');--> statement-breakpoint
CREATE TYPE "public"."content_provenance" AS ENUM('self', 'external');--> statement-breakpoint
CREATE TABLE "briefs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"plan_id" uuid,
	"date" date NOT NULL,
	"locale" "locale" NOT NULL,
	"script" jsonb,
	"script_hash" text,
	"voice" text,
	"audio_object_key" text,
	"duration_ms" integer,
	"status" "brief_status" DEFAULT 'scheduled' NOT NULL,
	"played_at" timestamp with time zone,
	"listened_ms" integer DEFAULT 0 NOT NULL,
	"content_provenance" "content_provenance" DEFAULT 'self' NOT NULL,
	"in_window" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "briefs_tenant_id_user_id_date_key" UNIQUE("tenant_id","user_id","date"),
	CONSTRAINT "briefs_duration_ms_check" CHECK ("briefs"."duration_ms" >= 0),
	CONSTRAINT "briefs_listened_ms_check" CHECK ("briefs"."listened_ms" BETWEEN 0 AND 3600000),
	CONSTRAINT "briefs_played_check" CHECK ("briefs"."played_at" IS NOT NULL OR "briefs"."listened_ms" = 0),
	CONSTRAINT "briefs_ready_check" CHECK ("briefs"."status" <> 'ready' OR "briefs"."audio_object_key" IS NOT NULL),
	CONSTRAINT "briefs_played_at_check" CHECK ("briefs"."played_at" >= ("briefs"."date" - 1)::timestamp AT TIME ZONE 'UTC'),
	CONSTRAINT "briefs_audio_object_key_check" CHECK ("briefs"."audio_object_key" <> ''),
	CONSTRAINT "briefs_script_hash_check" CHECK ("briefs"."script_hash" <> '')
);
--> statement-breakpoint
ALTER TABLE "briefs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant" ON "briefs" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("briefs"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("briefs"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
-- The sweep moves `in_window` every night: that alone is no change of the brief (migration 0023).
CREATE TRIGGER set_updated_at BEFORE UPDATE ON briefs FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_unless_swept();
