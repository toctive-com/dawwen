-- The handles of an agent conversation (02-architecture §2.9, E3 F3.2 Behavior 3a, T3.2-20): the server-only map from
-- the short handles the model reads (`I12`, `P3`) to UUIDs. Never synced. A handle is never reused in its conversation:
-- a hard-purged entity keeps its row with `entity_id` NULL. The foreign keys of `conversation_id` and `issued_turn_id`
-- come with `agent_conversations` (T3.1-01) and `agent_turns` (T3.1-17).
CREATE TYPE "public"."agent_handle_kind" AS ENUM('item', 'person', 'workspace', 'project', 'goal', 'action_group', 'calendar_event', 'delegation', 'reminder', 'plan_entry');--> statement-breakpoint
CREATE TABLE "agent_handles" (
	"conversation_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"handle" text NOT NULL,
	"entity_kind" "agent_handle_kind" NOT NULL,
	"entity_id" uuid,
	"issued_turn_id" uuid NOT NULL,
	"tainted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_handles_pkey" PRIMARY KEY("conversation_id","handle"),
	CONSTRAINT "agent_handles_entity_key" UNIQUE("conversation_id","entity_kind","entity_id"),
	CONSTRAINT "agent_handles_handle_check" CHECK ("agent_handles"."handle" ~ '^[A-Z][1-9][0-9]{0,5}$' AND left("agent_handles"."handle", 1) = CASE "agent_handles"."entity_kind" WHEN 'item' THEN 'I' WHEN 'person' THEN 'P' WHEN 'workspace' THEN 'W' WHEN 'project' THEN 'J' WHEN 'goal' THEN 'G' WHEN 'action_group' THEN 'A' WHEN 'calendar_event' THEN 'E' WHEN 'delegation' THEN 'D' WHEN 'reminder' THEN 'R' WHEN 'plan_entry' THEN 'L' END)
);
--> statement-breakpoint
ALTER TABLE "agent_handles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_handles" ADD CONSTRAINT "agent_handles_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_handles_entity_idx" ON "agent_handles" USING btree ("tenant_id","entity_kind","entity_id");--> statement-breakpoint
CREATE POLICY "tenant" ON "agent_handles" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("agent_handles"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("agent_handles"."tenant_id" = current_setting('app.tenant_id')::uuid);