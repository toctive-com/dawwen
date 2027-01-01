-- Recurrence (E4 F4.3 Behavior 3, 02-architecture §2.4 and §2.14.3, T4.3-04): a series is an item with `rrule`, and an
-- occurrence that needs its own state becomes an item that points at it (`series_id`, keyed by `original_start`, the
-- RFC 5545 RECURRENCE-ID; for a day series its day at 00:00 UTC, also in `original_date`). What one occurrence changes
-- without a row of its own lives in `item_occurrence_overrides`, and a series split by «دي والجاية» names the one it
-- continues (`split_from_id`). The CHECKs on `items` hold on rows that exist: every
-- existing item has none of the new columns, and no released app writes them. Numbered after main's 0031; it may move
-- again after the migrations of open pull requests.
CREATE TABLE "item_occurrence_overrides" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"original_start" timestamp with time zone NOT NULL,
	"new_start_at" timestamp with time zone,
	"new_end_at" timestamp with time zone,
	"cancelled" boolean DEFAULT false NOT NULL,
	"fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"materialized_item_id" uuid,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_occurrence_overrides_span_check" CHECK ("item_occurrence_overrides"."new_start_at" <= "item_occurrence_overrides"."new_end_at"),
	CONSTRAINT "item_occurrence_overrides_fields_check" CHECK (jsonb_typeof("item_occurrence_overrides"."fields") = 'object')
);
--> statement-breakpoint
ALTER TABLE "item_occurrence_overrides" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "series_id" uuid;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "original_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "original_date" date;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "split_from_id" uuid;--> statement-breakpoint
ALTER TABLE "item_occurrence_overrides" ADD CONSTRAINT "item_occurrence_overrides_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_occurrence_overrides" ADD CONSTRAINT "item_occurrence_overrides_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_occurrence_overrides" ADD CONSTRAINT "item_occurrence_overrides_materialized_item_fk" FOREIGN KEY ("tenant_id","materialized_item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "item_occurrence_overrides_tenant_id_item_id_original_start_key" ON "item_occurrence_overrides" USING btree ("tenant_id","item_id","original_start");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_series_fk" FOREIGN KEY ("tenant_id","series_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_split_from_fk" FOREIGN KEY ("tenant_id","split_from_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "items_tenant_id_series_id_original_start_key" ON "items" USING btree ("tenant_id","series_id","original_start");--> statement-breakpoint
CREATE INDEX "items_tenant_id_split_from_id_idx" ON "items" USING btree ("tenant_id","split_from_id");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_occurrence_check" CHECK (("items"."series_id" IS NULL) = ("items"."original_start" IS NULL) AND ("items"."original_date" IS NULL OR "items"."series_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_occurrence_rule_check" CHECK ("items"."series_id" IS NULL OR "items"."rrule" IS NULL);--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_series_check" CHECK ("items"."series_id" <> "items"."id");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_split_from_check" CHECK ("items"."split_from_id" IS NULL OR ("items"."split_from_id" <> "items"."id" AND "items"."series_id" IS NULL));--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_original_date_check" CHECK ("items"."original_date" IS NULL OR "items"."original_start" = ("items"."original_date"::timestamp AT TIME ZONE 'UTC'));--> statement-breakpoint
CREATE POLICY "tenant" ON "item_occurrence_overrides" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("item_occurrence_overrides"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("item_occurrence_overrides"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON item_occurrence_overrides FOR EACH ROW EXECUTE FUNCTION set_updated_at();
