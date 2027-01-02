-- Logged time (02-architecture §2.7, E6 F6.5, E5 F5.7 Behavior 6; T6.5-01 pulled forward by T5.7-02): finished spans
-- only, one per active stretch of a focus session or timer. `calendar_link_id` is the calendar event the time was spent
-- in: when the link is deleted (a disconnected calendar, 02 §13) the entry stays and loses only the link, through
-- `ON DELETE SET NULL (calendar_link_id)`, which leaves `tenant_id` alone and which drizzle cannot write. `plan_entry_id`
-- comes with F6.5 once `plan_entries` exists. `focus_sessions.paused_at` is when the running pause began, so that
-- resuming can add the pause to `paused_ms` (F5.7 AC 2); sessions made before it are never paused, so its CHECK holds
-- for them.
CREATE TYPE "public"."time_entry_source" AS ENUM('manual', 'focus', 'inferred', 'calendar');--> statement-breakpoint
CREATE TABLE "time_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"item_id" uuid,
	"calendar_link_id" uuid,
	"focus_session_id" uuid,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone NOT NULL,
	"source" time_entry_source NOT NULL,
	"confidence" real DEFAULT 1 NOT NULL,
	"note" text,
	"confirmed_at" timestamp with time zone,
	"voids_entry_id" uuid,
	"in_window" boolean DEFAULT true NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_entries_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "time_entries_span_check" CHECK ("time_entries"."ended_at" > "time_entries"."started_at"),
	CONSTRAINT "time_entries_confidence_check" CHECK ("time_entries"."confidence" BETWEEN 0 AND 1),
	CONSTRAINT "time_entries_voids_entry_check" CHECK ("time_entries"."voids_entry_id" <> "time_entries"."id"),
	CONSTRAINT "time_entries_note_check" CHECK (char_length("time_entries"."note") BETWEEN 1 AND 2000)
);
--> statement-breakpoint
ALTER TABLE "time_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "focus_sessions" ADD COLUMN "paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_calendar_link_fk" FOREIGN KEY ("tenant_id","calendar_link_id") REFERENCES "public"."calendar_links"("tenant_id","id") ON DELETE SET NULL ("calendar_link_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_focus_session_fk" FOREIGN KEY ("tenant_id","focus_session_id") REFERENCES "public"."focus_sessions"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_voids_entry_fk" FOREIGN KEY ("tenant_id","voids_entry_id") REFERENCES "public"."time_entries"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "time_entries_tenant_id_user_id_started_at_idx" ON "time_entries" USING btree ("tenant_id","user_id","started_at");--> statement-breakpoint
CREATE INDEX "time_entries_tenant_id_focus_session_id_idx" ON "time_entries" USING btree ("tenant_id","focus_session_id") WHERE "time_entries"."focus_session_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "time_entries_tenant_id_item_id_idx" ON "time_entries" USING btree ("tenant_id","item_id") WHERE "time_entries"."item_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "time_entries_tenant_id_calendar_link_id_idx" ON "time_entries" USING btree ("tenant_id","calendar_link_id") WHERE "time_entries"."calendar_link_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "focus_sessions_tenant_id_user_id_ended_at_idx" ON "focus_sessions" USING btree ("tenant_id","user_id","ended_at") WHERE "focus_sessions"."state" = 'ended';--> statement-breakpoint
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_paused_at_check" CHECK (("focus_sessions"."state" = 'paused') = ("focus_sessions"."paused_at" IS NOT NULL) AND "focus_sessions"."paused_at" >= "focus_sessions"."started_at");--> statement-breakpoint
CREATE POLICY "tenant" ON "time_entries" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("time_entries"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("time_entries"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON time_entries FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_unless_swept();--> statement-breakpoint
-- Insert-only (§3.4 rule 7): an edit or a trim inserts a replacement with `voids_entry_id`. An update may set
-- `confirmed_at` and `deleted_at` once each, the server may move `in_window` (the sync window) and `updated_at` follows;
-- the deletion of the calendar link empties `calendar_link_id` alone. Any other change, or a second or cleared value,
-- fails. `tenant_id` is left to row-level security, whose WITH CHECK refuses a move.
CREATE FUNCTION time_entries_insert_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.calendar_link_id IS NOT NULL AND NEW.calendar_link_id IS NULL THEN
    IF (to_jsonb(NEW) - ARRAY['calendar_link_id', 'updated_at'])
        IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['calendar_link_id', 'updated_at']) THEN
      RAISE EXCEPTION 'A time entry loses its calendar link with no other change'
        USING ERRCODE = 'integrity_constraint_violation', TABLE = 'time_entries';
    END IF;
    RETURN NEW;
  END IF;
  IF (OLD.confirmed_at IS NOT NULL AND NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at)
      OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at) THEN
    RAISE EXCEPTION 'The confirmation and the tombstone of a time entry are set once'
      USING ERRCODE = 'integrity_constraint_violation', TABLE = 'time_entries';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['tenant_id', 'confirmed_at', 'deleted_at', 'in_window', 'updated_at'])
      IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['tenant_id', 'confirmed_at', 'deleted_at', 'in_window', 'updated_at']) THEN
    RAISE EXCEPTION 'A time entry never changes'
      USING ERRCODE = 'integrity_constraint_violation', TABLE = 'time_entries';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER insert_only BEFORE UPDATE ON time_entries FOR EACH ROW
  EXECUTE FUNCTION time_entries_insert_only();
