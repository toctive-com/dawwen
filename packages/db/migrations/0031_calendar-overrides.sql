-- Ramadan, the Eids and days off (02-architecture §2.7, E7 F7.2, T7.2-01): reference data with the variant
-- `system_readable` (§2.1). The curated national holidays are rows of the system tenant (D-041), which every tenant
-- reads and only `dawwen_ops` and the owner write. `system_write` holds that for the application whatever its scope,
-- here and on `ai_model_catalog`, where it changes nothing because the application only reads that table.
-- `holiday_key` names the built-in holiday a row is (`HolidayKey` of core/calendar); its CHECK is a format, so a new
-- holiday needs no migration.
CREATE TYPE "public"."calendar_override_kind" AS ENUM('ramadan', 'eid_fitr', 'eid_adha', 'public_holiday', 'company_day_off', 'personal_day_off');--> statement-breakpoint
CREATE TYPE "public"."calendar_override_source" AS ENUM('computed', 'curated', 'user');--> statement-breakpoint
CREATE TABLE "calendar_overrides" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid,
	"workspace_id" uuid,
	"kind" "calendar_override_kind" NOT NULL,
	"holiday_key" text,
	"name" text NOT NULL,
	"name_alt" text,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"hijri_year" smallint,
	"source" "calendar_override_source" NOT NULL,
	"confirmed_at" timestamp with time zone,
	"created_by" jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"in_window" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_overrides_dates_check" CHECK ("calendar_overrides"."end_date" >= "calendar_overrides"."start_date"),
	CONSTRAINT "calendar_overrides_name_check" CHECK (char_length(btrim("calendar_overrides"."name")) BETWEEN 1 AND 100 AND char_length(btrim("calendar_overrides"."name_alt")) BETWEEN 1 AND 100),
	CONSTRAINT "calendar_overrides_holiday_key_check" CHECK ("calendar_overrides"."holiday_key" IS NULL OR ("calendar_overrides"."holiday_key" ~ '^[a-z][a-z0-9]*(_[a-z0-9]+)*$' AND char_length("calendar_overrides"."holiday_key") <= 40 AND "calendar_overrides"."kind" IN ('ramadan', 'eid_fitr', 'eid_adha', 'public_holiday'))),
	CONSTRAINT "calendar_overrides_hijri_year_check" CHECK ("calendar_overrides"."hijri_year" BETWEEN 1400 AND 1600),
	CONSTRAINT "calendar_overrides_curated_check" CHECK (("calendar_overrides"."source" = 'curated') = ("calendar_overrides"."tenant_id" = '00000000-0000-0000-0000-000000000000'::uuid)),
	CONSTRAINT "calendar_overrides_computed_check" CHECK ("calendar_overrides"."source" <> 'computed' OR ("calendar_overrides"."hijri_year" IS NOT NULL AND "calendar_overrides"."kind" IN ('ramadan', 'eid_fitr', 'eid_adha')))
);
--> statement-breakpoint
ALTER TABLE "calendar_overrides" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "calendar_overrides" ADD CONSTRAINT "calendar_overrides_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_overrides" ADD CONSTRAINT "calendar_overrides_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_overrides" ADD CONSTRAINT "calendar_overrides_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_overrides_tenant_id_computed_key" ON "calendar_overrides" USING btree ("tenant_id","kind","hijri_year") WHERE "calendar_overrides"."source" = 'computed';--> statement-breakpoint
CREATE INDEX "calendar_overrides_tenant_id_start_date_idx" ON "calendar_overrides" USING btree ("tenant_id","start_date");--> statement-breakpoint
CREATE POLICY "system_write" ON "ai_model_catalog" AS RESTRICTIVE FOR ALL TO "dawwen_app" USING (true) WITH CHECK (NOT ("ai_model_catalog"."tenant_id" = '00000000-0000-0000-0000-000000000000'::uuid));--> statement-breakpoint
CREATE POLICY "tenant" ON "calendar_overrides" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("calendar_overrides"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("calendar_overrides"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "system" ON "calendar_overrides" AS PERMISSIVE FOR SELECT TO "dawwen_app" USING ("calendar_overrides"."tenant_id" = '00000000-0000-0000-0000-000000000000'::uuid);--> statement-breakpoint
CREATE POLICY "system_write" ON "calendar_overrides" AS RESTRICTIVE FOR ALL TO "dawwen_app" USING (true) WITH CHECK (NOT ("calendar_overrides"."tenant_id" = '00000000-0000-0000-0000-000000000000'::uuid));--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON calendar_overrides FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_unless_swept();
