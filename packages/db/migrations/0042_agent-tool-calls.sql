-- The agent's tool calls and their confirmation state machine (02-architecture §2.9, E3 F3.4 Behavior 2, T3.4-02). The
-- state lives here, never in API memory: the server moves `status` under a row lock (packages/db agent-tool-calls.ts)
-- and `agent_tool_calls_status_move` refuses every move that core's `TOOL_CALL_TRANSITIONS` does not allow, whoever
-- writes. Devices get the last 30 days (§2.13). The foreign keys of `conversation_id` and `message_id` come with the
-- migration that creates their tables (T3.1).
CREATE TYPE "public"."agent_risk" AS ENUM('read', 'write', 'bulk', 'external');--> statement-breakpoint
CREATE TYPE "public"."agent_tool_call_status" AS ENUM('proposed', 'awaiting_confirmation', 'approved', 'rejected', 'executed', 'failed', 'expired', 'cancelled');--> statement-breakpoint
CREATE TABLE "agent_tool_calls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"turn_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"call_index" integer NOT NULL,
	"tool_name" text NOT NULL,
	"args" jsonb NOT NULL,
	"risk" "agent_risk",
	"status" "agent_tool_call_status" DEFAULT 'proposed' NOT NULL,
	"idempotency_key" text NOT NULL,
	"result" jsonb,
	"action_group_id" uuid,
	"tainted" boolean DEFAULT false NOT NULL,
	"escalations" text[] DEFAULT '{}'::text[] NOT NULL,
	"locked_fields" text[] DEFAULT '{}'::text[] NOT NULL,
	"preview" jsonb,
	"entity_refs" text[] DEFAULT '{}'::text[] NOT NULL,
	"preview_fingerprint" text,
	"repreviewed_at" timestamp with time zone,
	"card_version" integer DEFAULT 1 NOT NULL,
	"expires_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"in_window" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_tool_calls_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "agent_tool_calls_tenant_id_idempotency_key_key" UNIQUE("tenant_id","idempotency_key"),
	CONSTRAINT "agent_tool_calls_call_index_check" CHECK ("agent_tool_calls"."call_index" >= 0),
	CONSTRAINT "agent_tool_calls_card_version_check" CHECK ("agent_tool_calls"."card_version" >= 1),
	CONSTRAINT "agent_tool_calls_risk_check" CHECK ("agent_tool_calls"."risk" IS NOT NULL OR "agent_tool_calls"."status" = 'failed'),
	CONSTRAINT "agent_tool_calls_awaiting_check" CHECK ("agent_tool_calls"."status" <> 'awaiting_confirmation' OR ("agent_tool_calls"."expires_at" IS NOT NULL AND "agent_tool_calls"."preview" IS NOT NULL AND "agent_tool_calls"."preview_fingerprint" IS NOT NULL)),
	CONSTRAINT "agent_tool_calls_decided_check" CHECK ("agent_tool_calls"."status" NOT IN ('approved', 'rejected', 'expired') OR "agent_tool_calls"."decided_at" IS NOT NULL),
	CONSTRAINT "agent_tool_calls_executed_check" CHECK ("agent_tool_calls"."status" <> 'executed' OR "agent_tool_calls"."result" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD CONSTRAINT "agent_tool_calls_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD CONSTRAINT "agent_tool_calls_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD CONSTRAINT "agent_tool_calls_action_group_fk" FOREIGN KEY ("tenant_id","action_group_id") REFERENCES "public"."action_groups"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_tool_calls_awaiting_expires_idx" ON "agent_tool_calls" USING btree ("tenant_id","expires_at") WHERE "agent_tool_calls"."status" = 'awaiting_confirmation';--> statement-breakpoint
CREATE INDEX "agent_tool_calls_awaiting_conversation_idx" ON "agent_tool_calls" USING btree ("tenant_id","conversation_id") WHERE "agent_tool_calls"."status" = 'awaiting_confirmation';--> statement-breakpoint
CREATE POLICY "tenant" ON "agent_tool_calls" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("agent_tool_calls"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("agent_tool_calls"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
-- The moves of core's `TOOL_CALL_TRANSITIONS`, without their events; agent-tool-calls.integration.test.ts checks that the
-- two lists agree. A new row starts as `proposed`, or where `proposed` went at once (held, executed, failed).
CREATE FUNCTION agent_tool_calls_status_move() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('proposed', 'awaiting_confirmation', 'executed', 'failed') THEN
      RAISE EXCEPTION 'a tool call cannot start as %', NEW.status
        USING ERRCODE = 'check_violation', CONSTRAINT = 'agent_tool_calls_status_move';
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND (OLD.status, NEW.status) NOT IN (
    ('proposed', 'awaiting_confirmation'), ('proposed', 'executed'), ('proposed', 'failed'),
    ('awaiting_confirmation', 'approved'), ('awaiting_confirmation', 'rejected'),
    ('awaiting_confirmation', 'expired'),
    ('approved', 'executed'), ('approved', 'failed'), ('approved', 'awaiting_confirmation')
  ) THEN
    RAISE EXCEPTION 'a tool call cannot go from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agent_tool_calls_status_move';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER status_move BEFORE INSERT OR UPDATE OF status ON agent_tool_calls FOR EACH ROW
  EXECUTE FUNCTION agent_tool_calls_status_move();--> statement-breakpoint
CREATE TRIGGER keep_user_id BEFORE UPDATE ON agent_tool_calls FOR EACH ROW WHEN (NEW.user_id IS DISTINCT FROM OLD.user_id) EXECUTE FUNCTION keep_user_id();--> statement-breakpoint
-- The sweep moves `in_window` every night: that alone is no change of the call (migration 0023).
CREATE TRIGGER set_updated_at BEFORE UPDATE ON agent_tool_calls FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_unless_swept();
