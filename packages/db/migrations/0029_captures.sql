-- Captures (02-architecture §2.5, E1 F1.2, T1.2-07), and the foreign keys that waited for them (§2.14.3):
-- `capture_requests.capture_id` (table of migration 0028, T2.9-13) and `items.source_capture_id`. Both columns had no
-- table to name until now, so no row can break the new keys. `capture_events`, `attachments` and `transcripts` come
-- with their tasks.
CREATE TYPE "public"."capture_content" AS ENUM('audio', 'text', 'media', 'link');--> statement-breakpoint
CREATE TYPE "public"."capture_failure_code" AS ENUM('E_EMPTY_AUDIO', 'E_STT_PARTIAL', 'E_STT_FAILED', 'E_NO_ZDR_PROVIDER', 'E_MEDIA_REJECTED', 'E_AUDIO_MISSING');--> statement-breakpoint
CREATE TYPE "public"."capture_intent" AS ENUM('capture', 'query');--> statement-breakpoint
CREATE TYPE "public"."capture_provenance" AS ENUM('self', 'external', 'mixed');--> statement-breakpoint
CREATE TYPE "public"."capture_source" AS ENUM('app_voice', 'app_text', 'shortcut', 'widget', 'watch', 'share', 'desktop_hotkey', 'car', 'email', 'whatsapp', 'meeting', 'agent_voice', 'future_letter', 'onboarding_test');--> statement-breakpoint
CREATE TYPE "public"."processing_state" AS ENUM('pending', 'normalizing', 'transcribing', 'cleaning', 'extracting', 'routing', 'filed', 'needs_review', 'failed');--> statement-breakpoint
CREATE TYPE "public"."upload_state" AS ENUM('pending', 'stored', 'failed');--> statement-breakpoint
CREATE TABLE "captures" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"device_id" uuid,
	"workspace_hint_id" uuid,
	"source" "capture_source" NOT NULL,
	"kind" "capture_content" NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"duration_ms" integer,
	"raw_text" text,
	"parts" jsonb,
	"audio_object_key" text,
	"audio_sha256" text,
	"audio_mime" text,
	"audio_deleted_at" timestamp with time zone,
	"upload_state" "upload_state" DEFAULT 'pending' NOT NULL,
	"processing_state" "processing_state" DEFAULT 'pending' NOT NULL,
	"failure_stage" text,
	"failure_code" "capture_failure_code",
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"provenance" "capture_provenance" DEFAULT 'self' NOT NULL,
	"intent" "capture_intent" DEFAULT 'capture' NOT NULL,
	"external_ref" jsonb,
	"locale_hint" text,
	"processed_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"window_at" timestamp with time zone GENERATED ALWAYS AS (CASE WHEN processing_state = 'filed' AND deleted_at IS NULL THEN recorded_at END) STORED,
	"in_window" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "captures_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "captures_duration_check" CHECK ("captures"."duration_ms" >= 0),
	CONSTRAINT "captures_attempt_count_check" CHECK ("captures"."attempt_count" >= 0),
	CONSTRAINT "captures_raw_text_check" CHECK (char_length("captures"."raw_text") BETWEEN 1 AND 20000),
	CONSTRAINT "captures_parts_check" CHECK (jsonb_typeof("captures"."parts") = 'array' AND jsonb_array_length("captures"."parts") BETWEEN 1 AND 10),
	CONSTRAINT "captures_audio_sha256_check" CHECK ("captures"."audio_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "captures_failure_check" CHECK (("captures"."failure_code" IS NULL) OR "captures"."upload_state" = 'failed' OR "captures"."processing_state" IN ('failed', 'needs_review'))
);
--> statement-breakpoint
ALTER TABLE "captures" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_device_fk" FOREIGN KEY ("tenant_id","device_id") REFERENCES "public"."devices"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_workspace_hint_fk" FOREIGN KEY ("tenant_id","workspace_hint_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "captures_tenant_id_user_id_recorded_at_idx" ON "captures" USING btree ("tenant_id","user_id","recorded_at");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_source_capture_fk" FOREIGN KEY ("tenant_id","source_capture_id") REFERENCES "public"."captures"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_requests" ADD CONSTRAINT "capture_requests_capture_fk" FOREIGN KEY ("tenant_id","capture_id") REFERENCES "public"."captures"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant" ON "captures" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("captures"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("captures"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON captures FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_unless_swept('window_at');--> statement-breakpoint
-- `upload_state` is monotonic (02-architecture §3.5 step 4): `pending` → `stored`, or → `failed` → `stored` on a retry;
-- a stored capture never goes back. The backstop of the code that writes it.
CREATE FUNCTION captures_upload_state_monotonic() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.upload_state <> NEW.upload_state AND (OLD.upload_state = 'stored' OR NEW.upload_state = 'pending') THEN
    RAISE EXCEPTION 'upload_state cannot go from % to %', OLD.upload_state, NEW.upload_state
      USING ERRCODE = 'check_violation', CONSTRAINT = 'captures_upload_state_check';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER upload_state_monotonic BEFORE UPDATE OF upload_state ON captures FOR EACH ROW
  EXECUTE FUNCTION captures_upload_state_monotonic();
