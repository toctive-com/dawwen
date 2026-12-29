-- Reminders, notifications, their deliveries and the scheduled runs that fire reminders (02-architecture §2.8, §7.2,
-- E4 F4.3, T4.3-01). The rule and snooze CHECKs of reminders come from core (`reminderRuleHolds`, `snoozeHolds`).
-- `notifications.class`/`body_purged_at` (T3.7-14) and `feedback` (F3.7) follow with their tasks; further
-- `scheduled_run_kind` values with the jobs that use them.
CREATE TYPE "public"."delivery_status" AS ENUM('sent', 'delivered', 'failed');--> statement-breakpoint
CREATE TYPE "public"."notification_status" AS ENUM('queued', 'sent', 'failed', 'read', 'dismissed');--> statement-breakpoint
CREATE TYPE "public"."notify_channel" AS ENUM('push', 'local', 'web_push', 'desktop', 'email', 'whatsapp');--> statement-breakpoint
CREATE TYPE "public"."prayer" AS ENUM('fajr', 'dhuhr', 'asr', 'maghrib', 'isha');--> statement-breakpoint
CREATE TYPE "public"."reminder_rule" AS ENUM('absolute', 'relative_to_due', 'prayer_anchor');--> statement-breakpoint
CREATE TYPE "public"."reminder_status" AS ENUM('scheduled', 'fired', 'snoozed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."scheduled_run_kind" AS ENUM('reminder');--> statement-breakpoint
CREATE TABLE "notification_deliveries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"notification_id" uuid NOT NULL,
	"device_id" uuid,
	"channel" "notify_channel" NOT NULL,
	"provider_message_id" text,
	"status" "delivery_status" NOT NULL,
	"error" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_deliveries_target_key" UNIQUE NULLS NOT DISTINCT("tenant_id","notification_id","channel","device_id")
);
--> statement-breakpoint
ALTER TABLE "notification_deliveries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text,
	"body" text,
	"deep_link" text,
	"payload" jsonb,
	"priority" smallint,
	"channels" text[] DEFAULT '{}' NOT NULL,
	"dedupe_key" text NOT NULL,
	"status" "notification_status" DEFAULT 'queued' NOT NULL,
	"sent_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"related_entity" jsonb,
	"in_window" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "notifications_tenant_id_dedupe_key_key" UNIQUE("tenant_id","dedupe_key"),
	CONSTRAINT "notifications_kind_check" CHECK ("notifications"."kind" ~ '^[a-z][a-z0-9_]*$'),
	CONSTRAINT "notifications_priority_check" CHECK ("notifications"."priority" BETWEEN 1 AND 4),
	CONSTRAINT "notifications_channels_check" CHECK ("notifications"."channels" <@ ARRAY['push', 'local', 'web_push', 'desktop', 'email', 'whatsapp']::text[]),
	CONSTRAINT "notifications_dedupe_key_check" CHECK ("notifications"."dedupe_key" <> ''),
	CONSTRAINT "notifications_read_check" CHECK ("notifications"."status" <> 'read' OR "notifications"."read_at" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "reminders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"fire_at" timestamp with time zone NOT NULL,
	"rule" "reminder_rule" NOT NULL,
	"offset_min" integer,
	"anchor" "prayer",
	"channel_pref" text[] DEFAULT '{}' NOT NULL,
	"status" "reminder_status" DEFAULT 'scheduled' NOT NULL,
	"snoozed_until" timestamp with time zone,
	"finished_at" timestamp with time zone GENERATED ALWAYS AS (CASE WHEN status IN ('fired', 'cancelled') THEN updated_at END) STORED,
	"in_window" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reminders_rule_check" CHECK (CASE "reminders"."rule"
        WHEN 'absolute' THEN "reminders"."offset_min" IS NULL AND "reminders"."anchor" IS NULL
        WHEN 'relative_to_due' THEN "reminders"."anchor" IS NULL AND ("reminders"."offset_min" IS NULL OR "reminders"."offset_min" >= 0)
        WHEN 'prayer_anchor' THEN "reminders"."anchor" IS NOT NULL AND "reminders"."offset_min" IS NOT NULL
        ELSE false
      END),
	CONSTRAINT "reminders_snooze_check" CHECK ("reminders"."status" <> 'snoozed' OR "reminders"."snoozed_until" IS NOT NULL),
	CONSTRAINT "reminders_channel_pref_check" CHECK ("reminders"."channel_pref" <@ ARRAY['push', 'local', 'web_push', 'desktop', 'email', 'whatsapp']::text[])
);
--> statement-breakpoint
ALTER TABLE "reminders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "scheduled_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"rule_id" uuid,
	"kind" "scheduled_run_kind" NOT NULL,
	"next_run_at" timestamp with time zone,
	"last_run_at" timestamp with time zone,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"lock_version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scheduled_runs_rule_key" UNIQUE NULLS NOT DISTINCT("tenant_id","user_id","kind","rule_id"),
	CONSTRAINT "scheduled_runs_rule_check" CHECK ("scheduled_runs"."kind" <> 'reminder' OR "scheduled_runs"."rule_id" IS NOT NULL),
	CONSTRAINT "scheduled_runs_lock_version_check" CHECK ("scheduled_runs"."lock_version" >= 0)
);
--> statement-breakpoint
ALTER TABLE "scheduled_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_fk" FOREIGN KEY ("tenant_id","notification_id") REFERENCES "public"."notifications"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_device_fk" FOREIGN KEY ("tenant_id","device_id") REFERENCES "public"."devices"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduled_runs" ADD CONSTRAINT "scheduled_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduled_runs" ADD CONSTRAINT "scheduled_runs_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_deliveries_tenant_id_provider_message_id_idx" ON "notification_deliveries" USING btree ("tenant_id","provider_message_id");--> statement-breakpoint
CREATE INDEX "notifications_tenant_id_user_id_created_at_idx" ON "notifications" USING btree ("tenant_id","user_id","created_at");--> statement-breakpoint
CREATE INDEX "reminders_tenant_id_item_id_idx" ON "reminders" USING btree ("tenant_id","item_id");--> statement-breakpoint
CREATE INDEX "scheduled_runs_next_run_at_idx" ON "scheduled_runs" USING btree ("next_run_at") WHERE "scheduled_runs"."next_run_at" IS NOT NULL;--> statement-breakpoint
CREATE POLICY "tenant" ON "notification_deliveries" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("notification_deliveries"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("notification_deliveries"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "notifications" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("notifications"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("notifications"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "reminders" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("reminders"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("reminders"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "scheduled_runs" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("scheduled_runs"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("scheduled_runs"."tenant_id" = current_setting('app.tenant_id')::uuid);;--> statement-breakpoint
-- `updated_at` for tables of which the sweep moves `in_window` (§2.1): a change of `in_window` alone, or of the columns
-- named as arguments (generated ones, which are not computed yet in a BEFORE trigger), is no change of the row.
CREATE FUNCTION set_updated_at_unless_swept() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  ignored text[] := ARRAY['in_window', 'updated_at'] || TG_ARGV::text[];
BEGIN
  IF (to_jsonb(NEW) - ignored) IS DISTINCT FROM (to_jsonb(OLD) - ignored) THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
-- `finished_at` derives from `updated_at`, so a fired reminder leaves devices 30 days after it fired, not after a sweep.
CREATE TRIGGER set_updated_at BEFORE UPDATE ON reminders FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_unless_swept('finished_at');--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON notifications FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_unless_swept();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON scheduled_runs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
