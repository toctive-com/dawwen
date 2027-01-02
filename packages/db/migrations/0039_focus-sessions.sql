-- The running timer (02-architecture §2.7, E5 F5.7, E6 F6.5, T5.7-01): focus sessions (`mode='focus'`) and manual
-- timers (`mode='timer'`). Devices write it through the focus and timer commands and get the open sessions and those
-- that ended within 90 days (§2.13). `timer.start` ends any open session of the user; `focus_sessions_open_key` is the
-- backstop behind that rule.
CREATE TYPE "public"."focus_mode" AS ENUM('focus', 'timer');--> statement-breakpoint
CREATE TYPE "public"."focus_outcome" AS ENUM('done', 'partial', 'abandoned');--> statement-breakpoint
CREATE TYPE "public"."focus_state" AS ENUM('active', 'paused', 'ended');--> statement-breakpoint
CREATE TABLE "focus_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"item_id" uuid,
	"workspace_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"mode" "focus_mode" NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"planned_end_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"paused_ms" integer DEFAULT 0 NOT NULL,
	"state" "focus_state" DEFAULT 'active' NOT NULL,
	"outcome" "focus_outcome",
	"next_step" text,
	"continued_from_id" uuid,
	"in_window" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "focus_sessions_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "focus_sessions_ended_check" CHECK (("focus_sessions"."state" = 'ended') = ("focus_sessions"."ended_at" IS NOT NULL)),
	CONSTRAINT "focus_sessions_outcome_check" CHECK ("focus_sessions"."outcome" IS NULL OR "focus_sessions"."state" = 'ended'),
	CONSTRAINT "focus_sessions_ended_at_check" CHECK ("focus_sessions"."ended_at" >= "focus_sessions"."started_at"),
	CONSTRAINT "focus_sessions_planned_end_at_check" CHECK ("focus_sessions"."planned_end_at" > "focus_sessions"."started_at"),
	CONSTRAINT "focus_sessions_continued_from_check" CHECK ("focus_sessions"."continued_from_id" <> "focus_sessions"."id"),
	CONSTRAINT "focus_sessions_paused_ms_check" CHECK ("focus_sessions"."paused_ms" >= 0),
	CONSTRAINT "focus_sessions_next_step_check" CHECK (char_length("focus_sessions"."next_step") BETWEEN 1 AND 500)
);
--> statement-breakpoint
ALTER TABLE "focus_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_device_fk" FOREIGN KEY ("tenant_id","device_id") REFERENCES "public"."devices"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_continued_from_fk" FOREIGN KEY ("tenant_id","continued_from_id") REFERENCES "public"."focus_sessions"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "focus_sessions_open_key" ON "focus_sessions" USING btree ("tenant_id","user_id") WHERE "focus_sessions"."state" <> 'ended';--> statement-breakpoint
CREATE INDEX "focus_sessions_tenant_id_item_id_idx" ON "focus_sessions" USING btree ("tenant_id","item_id") WHERE "focus_sessions"."item_id" IS NOT NULL;--> statement-breakpoint
CREATE POLICY "tenant" ON "focus_sessions" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("focus_sessions"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("focus_sessions"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
-- The sweep moves `in_window` every night: that alone is no change of the session (migration 0023).
CREATE TRIGGER set_updated_at BEFORE UPDATE ON focus_sessions FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_unless_swept();
