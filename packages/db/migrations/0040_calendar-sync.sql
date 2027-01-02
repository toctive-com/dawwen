-- Connected external calendars (02-architecture §2.10, §2.13, §2.14.3, E4 F4.6, T4.6-02): accounts, their calendars, the
-- imported events and the links between provider events and items. The credentials are in `tenant_secrets`, which gets
-- the key `(tenant_id, id)` that `calendar_accounts.secret_id` needs; no row could name a secret before this table.
-- Devices get the calendars (mapping only), the links, and the events of −60 … +60 days (§2.13).
CREATE TYPE "public"."calendar_provider" AS ENUM('google', 'microsoft', 'caldav');--> statement-breakpoint
CREATE TYPE "public"."calendar_account_status" AS ENUM('connected', 'needs_reconsent', 'error', 'disconnected');--> statement-breakpoint
CREATE TYPE "public"."calendar_event_status" AS ENUM('confirmed', 'tentative', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."calendar_link_origin" AS ENUM('dawwen', 'external');--> statement-breakpoint
CREATE TYPE "public"."calendar_response" AS ENUM('accepted', 'tentative', 'declined', 'needs_action');--> statement-breakpoint
CREATE TYPE "public"."calendar_sync_direction" AS ENUM('read', 'read_write');--> statement-breakpoint
ALTER TABLE "tenant_secrets" ADD CONSTRAINT "tenant_secrets_tenant_id_id_key" UNIQUE("tenant_id","id");--> statement-breakpoint
CREATE TABLE "calendar_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" "calendar_provider" NOT NULL,
	"account_email" "citext" NOT NULL,
	"secret_id" uuid,
	"status" "calendar_account_status" DEFAULT 'connected' NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_accounts_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "calendar_accounts_tenant_id_user_id_provider_account_email_key" UNIQUE("tenant_id","user_id","provider","account_email"),
	CONSTRAINT "calendar_accounts_secret_check" CHECK ("calendar_accounts"."secret_id" IS NOT NULL OR "calendar_accounts"."status" = 'disconnected'),
	CONSTRAINT "calendar_accounts_account_email_check" CHECK (char_length("calendar_accounts"."account_email") >= 3),
	CONSTRAINT "calendar_accounts_last_error_check" CHECK (char_length("calendar_accounts"."last_error") BETWEEN 1 AND 500)
);
--> statement-breakpoint
ALTER TABLE "calendar_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "calendar_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"calendar_id" uuid NOT NULL,
	"workspace_id" uuid,
	"provider_event_id" text NOT NULL,
	"ical_uid" text,
	"recurring_event_id" text,
	"original_start" timestamp with time zone,
	"title" text,
	"description" text,
	"location" text,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"all_day" boolean DEFAULT false NOT NULL,
	"source_tz" text,
	"status" "calendar_event_status" DEFAULT 'confirmed' NOT NULL,
	"my_response" "calendar_response",
	"attendee_count" integer DEFAULT 0 NOT NULL,
	"organizer_is_self" boolean NOT NULL,
	"etag" text,
	"promoted_item_id" uuid,
	"in_window" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "calendar_events_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "calendar_events_tenant_id_calendar_id_provider_event_id_key" UNIQUE("tenant_id","calendar_id","provider_event_id"),
	CONSTRAINT "calendar_events_end_at_check" CHECK ("calendar_events"."end_at" >= "calendar_events"."start_at"),
	CONSTRAINT "calendar_events_attendee_count_check" CHECK ("calendar_events"."attendee_count" >= 0),
	CONSTRAINT "calendar_events_instance_check" CHECK (("calendar_events"."recurring_event_id" IS NULL) = ("calendar_events"."original_start" IS NULL)),
	CONSTRAINT "calendar_events_provider_event_id_check" CHECK ("calendar_events"."provider_event_id" <> '')
);
--> statement-breakpoint
ALTER TABLE "calendar_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "calendar_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"calendar_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"external_event_id" text NOT NULL,
	"recurring_event_id" text,
	"instance_key" timestamp with time zone,
	"etag" text,
	"last_synced_at" timestamp with time zone,
	"origin" "calendar_link_origin" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_links_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "calendar_links_event_instance_key" UNIQUE NULLS NOT DISTINCT("tenant_id","calendar_id","external_event_id","instance_key"),
	CONSTRAINT "calendar_links_instance_check" CHECK ("calendar_links"."instance_key" IS NULL OR "calendar_links"."recurring_event_id" IS NOT NULL),
	CONSTRAINT "calendar_links_external_event_id_check" CHECK ("calendar_links"."external_event_id" <> '')
);
--> statement-breakpoint
ALTER TABLE "calendar_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "calendars" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"workspace_id" uuid,
	"sync_direction" "calendar_sync_direction" DEFAULT 'read' NOT NULL,
	"is_dawwen_target" boolean DEFAULT false NOT NULL,
	"sync_token" text,
	"push_channel_id" text,
	"push_token_hash" "bytea",
	"push_expires_at" timestamp with time zone,
	"color" "workspace_color",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendars_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "calendars_tenant_id_account_id_external_id_key" UNIQUE("tenant_id","account_id","external_id"),
	CONSTRAINT "calendars_dawwen_target_check" CHECK (NOT "calendars"."is_dawwen_target" OR "calendars"."sync_direction" = 'read_write'),
	CONSTRAINT "calendars_push_check" CHECK (("calendars"."push_channel_id" IS NULL) = ("calendars"."push_token_hash" IS NULL) AND ("calendars"."push_channel_id" IS NULL) = ("calendars"."push_expires_at" IS NULL)),
	CONSTRAINT "calendars_name_check" CHECK (char_length("calendars"."name") BETWEEN 1 AND 255),
	CONSTRAINT "calendars_external_id_check" CHECK ("calendars"."external_id" <> ''),
	CONSTRAINT "calendars_push_channel_id_check" CHECK ("calendars"."push_channel_id" <> '')
);
--> statement-breakpoint
ALTER TABLE "calendars" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "calendar_accounts" ADD CONSTRAINT "calendar_accounts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_accounts" ADD CONSTRAINT "calendar_accounts_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_accounts" ADD CONSTRAINT "calendar_accounts_secret_fk" FOREIGN KEY ("tenant_id","secret_id") REFERENCES "public"."tenant_secrets"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_calendar_fk" FOREIGN KEY ("tenant_id","calendar_id") REFERENCES "public"."calendars"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_promoted_item_fk" FOREIGN KEY ("tenant_id","promoted_item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_links" ADD CONSTRAINT "calendar_links_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_links" ADD CONSTRAINT "calendar_links_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_links" ADD CONSTRAINT "calendar_links_calendar_fk" FOREIGN KEY ("tenant_id","calendar_id") REFERENCES "public"."calendars"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_links" ADD CONSTRAINT "calendar_links_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendars" ADD CONSTRAINT "calendars_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendars" ADD CONSTRAINT "calendars_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendars" ADD CONSTRAINT "calendars_account_fk" FOREIGN KEY ("tenant_id","account_id") REFERENCES "public"."calendar_accounts"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendars" ADD CONSTRAINT "calendars_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calendar_events_tenant_id_user_id_start_at_idx" ON "calendar_events" USING btree ("tenant_id","user_id","start_at");--> statement-breakpoint
CREATE INDEX "calendar_events_tenant_id_ical_uid_idx" ON "calendar_events" USING btree ("tenant_id","ical_uid","original_start") WHERE "calendar_events"."ical_uid" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "calendar_events_tenant_id_calendar_id_recurring_event_id_idx" ON "calendar_events" USING btree ("tenant_id","calendar_id","recurring_event_id","original_start") WHERE "calendar_events"."recurring_event_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "calendar_events_tenant_id_promoted_item_id_idx" ON "calendar_events" USING btree ("tenant_id","promoted_item_id") WHERE "calendar_events"."promoted_item_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "calendar_links_tenant_id_item_id_idx" ON "calendar_links" USING btree ("tenant_id","item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "calendars_dawwen_target_key" ON "calendars" USING btree ("tenant_id","account_id") WHERE "calendars"."is_dawwen_target";--> statement-breakpoint
CREATE UNIQUE INDEX "calendars_push_channel_id_key" ON "calendars" USING btree ("push_channel_id") WHERE "calendars"."push_channel_id" IS NOT NULL;--> statement-breakpoint
CREATE POLICY "tenant" ON "calendar_accounts" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("calendar_accounts"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("calendar_accounts"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "calendar_events" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("calendar_events"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("calendar_events"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "calendar_links" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("calendar_links"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("calendar_links"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "calendars" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("calendars"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("calendars"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
-- `updated_at` moves with every change; for the events not with the nightly move of `in_window` (migration 0023).
CREATE TRIGGER set_updated_at BEFORE UPDATE ON calendar_accounts FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON calendars FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON calendar_events FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_unless_swept();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON calendar_links FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
-- The owner of a calendar, event or link is copied from its parent and never changes (§2.1, migration 0004).
CREATE TRIGGER keep_user_id BEFORE UPDATE ON calendars FOR EACH ROW WHEN (NEW.user_id IS DISTINCT FROM OLD.user_id) EXECUTE FUNCTION keep_user_id();--> statement-breakpoint
CREATE TRIGGER keep_user_id BEFORE UPDATE ON calendar_events FOR EACH ROW WHEN (NEW.user_id IS DISTINCT FROM OLD.user_id) EXECUTE FUNCTION keep_user_id();--> statement-breakpoint
CREATE TRIGGER keep_user_id BEFORE UPDATE ON calendar_links FOR EACH ROW WHEN (NEW.user_id IS DISTINCT FROM OLD.user_id) EXECUTE FUNCTION keep_user_id();
