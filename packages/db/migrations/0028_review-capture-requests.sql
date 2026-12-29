-- Review decisions and capture requests (02-architecture §2.5, §3.4 rules 7 and 12, E2 F2.9, T2.9-13), and the type of
-- `extraction_items.decision` with its value `accepted` (§2.14.3). `captures` and `extraction_items` do not exist yet:
-- their migrations (T1.2-03, T2.3-04) add the foreign keys of `capture_id` and `extraction_item_id` and use the type.
-- New types and tables only.
CREATE TYPE "public"."capture_request_kind" AS ENUM('reprocess', 'needs_review', 'retry', 'audio_missing');--> statement-breakpoint
CREATE TYPE "public"."capture_request_status" AS ENUM('queued', 'applied', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."extraction_decision" AS ENUM('auto_filed', 'needs_confirmation', 'accepted', 'rejected', 'merged');--> statement-breakpoint
CREATE TYPE "public"."extraction_review_status" AS ENUM('applied', 'rejected', 'superseded');--> statement-breakpoint
CREATE TYPE "public"."review_decision" AS ENUM('accept', 'reject', 'edit', 'answer');--> statement-breakpoint
CREATE TABLE "capture_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"capture_id" uuid NOT NULL,
	"kind" "capture_request_kind" NOT NULL,
	"from_stage" text,
	"command_id" uuid NOT NULL,
	"status" "capture_request_status" DEFAULT 'queued' NOT NULL,
	"in_window" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "capture_requests_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "capture_requests_command_key" UNIQUE("tenant_id","command_id","capture_id"),
	CONSTRAINT "capture_requests_from_stage_check" CHECK (CASE "capture_requests"."kind"
        WHEN 'reprocess' THEN "capture_requests"."from_stage" IS NOT NULL
        WHEN 'retry' THEN true
        ELSE "capture_requests"."from_stage" IS NULL
      END),
	CONSTRAINT "capture_requests_stage_name_check" CHECK ("capture_requests"."from_stage" ~ '^[a-z][a-z0-9_]*$')
);
--> statement-breakpoint
ALTER TABLE "capture_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "extraction_reviews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"extraction_item_id" uuid NOT NULL,
	"decision" "review_decision" NOT NULL,
	"edited_payload" jsonb,
	"option_id" text,
	"command_id" uuid NOT NULL,
	"status" "extraction_review_status" DEFAULT 'applied' NOT NULL,
	"in_window" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "extraction_reviews_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "extraction_reviews_command_key" UNIQUE("tenant_id","command_id","extraction_item_id"),
	CONSTRAINT "extraction_reviews_edit_check" CHECK (("extraction_reviews"."decision" = 'edit') = ("extraction_reviews"."edited_payload" IS NOT NULL)),
	CONSTRAINT "extraction_reviews_answer_check" CHECK (("extraction_reviews"."decision" = 'answer') = ("extraction_reviews"."option_id" IS NOT NULL)),
	CONSTRAINT "extraction_reviews_edited_payload_check" CHECK ("extraction_reviews"."edited_payload" IS NULL OR jsonb_typeof("extraction_reviews"."edited_payload") = 'object'),
	CONSTRAINT "extraction_reviews_option_id_check" CHECK (char_length("extraction_reviews"."option_id") BETWEEN 1 AND 64)
);
--> statement-breakpoint
ALTER TABLE "extraction_reviews" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "capture_requests" ADD CONSTRAINT "capture_requests_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_requests" ADD CONSTRAINT "capture_requests_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "extraction_reviews" ADD CONSTRAINT "extraction_reviews_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "extraction_reviews" ADD CONSTRAINT "extraction_reviews_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "capture_requests_tenant_id_capture_id_idx" ON "capture_requests" USING btree ("tenant_id","capture_id");--> statement-breakpoint
CREATE INDEX "capture_requests_tenant_id_user_id_created_at_idx" ON "capture_requests" USING btree ("tenant_id","user_id","created_at");--> statement-breakpoint
CREATE INDEX "extraction_reviews_tenant_id_extraction_item_id_idx" ON "extraction_reviews" USING btree ("tenant_id","extraction_item_id");--> statement-breakpoint
CREATE INDEX "extraction_reviews_tenant_id_user_id_created_at_idx" ON "extraction_reviews" USING btree ("tenant_id","user_id","created_at");--> statement-breakpoint
CREATE POLICY "tenant" ON "capture_requests" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("capture_requests"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("capture_requests"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "extraction_reviews" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("extraction_reviews"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("extraction_reviews"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON extraction_reviews FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_unless_swept();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON capture_requests FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_unless_swept();--> statement-breakpoint
CREATE TRIGGER keep_user_id BEFORE UPDATE ON extraction_reviews FOR EACH ROW WHEN (NEW.user_id IS DISTINCT FROM OLD.user_id) EXECUTE FUNCTION keep_user_id();--> statement-breakpoint
CREATE TRIGGER keep_user_id BEFORE UPDATE ON capture_requests FOR EACH ROW WHEN (NEW.user_id IS DISTINCT FROM OLD.user_id) EXECUTE FUNCTION keep_user_id();--> statement-breakpoint
-- Insert-only tables (§3.4 rule 7): an update may change only the columns named as arguments, besides `in_window` and
-- `updated_at`. For every role, also the jobs. `tenant_id` is left to the tenant policy, which must be what refuses a
-- move to another tenant (rls.integration.test.ts), and to the foreign key of the owner.
CREATE FUNCTION keep_appended() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  changeable text[] := ARRAY['tenant_id', 'in_window', 'updated_at'] || TG_ARGV::text[];
BEGIN
  IF (to_jsonb(NEW) - changeable) IS DISTINCT FROM (to_jsonb(OLD) - changeable) THEN
    RAISE EXCEPTION '% is insert-only', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER keep_appended BEFORE UPDATE ON extraction_reviews FOR EACH ROW EXECUTE FUNCTION keep_appended('status');--> statement-breakpoint
CREATE TRIGGER keep_appended BEFORE UPDATE ON capture_requests FOR EACH ROW EXECUTE FUNCTION keep_appended('status');
