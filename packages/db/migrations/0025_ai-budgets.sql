-- The spend caps per tenant, scope and month of Cairo (02-architecture §2.11, 03-ai §8.2, D-026). Only the server writes
-- them: each AI call adds its cost, the agent counts its escalations, and a worker job reconciles the sums every 15
-- minutes (T0.8-92).
CREATE TYPE "public"."budget_period" AS ENUM('month');--> statement-breakpoint
CREATE TYPE "public"."budget_state" AS ENUM('ok', 'warn', 'degraded', 'capped');--> statement-breakpoint
CREATE TYPE "public"."spend_scope" AS ENUM('ai', 'whatsapp', 'ops');--> statement-breakpoint
CREATE TABLE "ai_budgets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"period" "budget_period" DEFAULT 'month' NOT NULL,
	"period_start" date NOT NULL,
	"scope" "spend_scope" DEFAULT 'ai' NOT NULL,
	"cap_usd" numeric(10, 2) DEFAULT 50 NOT NULL,
	"spent_usd" numeric(12, 6) DEFAULT 0 NOT NULL,
	"alert_levels" integer[] DEFAULT '{50,80,100}' NOT NULL,
	"state" "budget_state" DEFAULT 'ok' NOT NULL,
	"escalations_today" integer DEFAULT 0 NOT NULL,
	"escalations_day" date,
	"escalation_cap" smallint DEFAULT 4 NOT NULL,
	"non_owner_capture_pct" smallint DEFAULT 10 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_budgets_tenant_id_scope_period_start_key" UNIQUE("tenant_id","scope","period_start"),
	CONSTRAINT "ai_budgets_period_start_check" CHECK (extract(day FROM "ai_budgets"."period_start") = 1),
	CONSTRAINT "ai_budgets_cap_usd_check" CHECK ("ai_budgets"."cap_usd" >= 0),
	CONSTRAINT "ai_budgets_spent_usd_check" CHECK ("ai_budgets"."spent_usd" >= 0),
	CONSTRAINT "ai_budgets_alert_levels_check" CHECK (cardinality("ai_budgets"."alert_levels") <= 10 AND 0 < ALL ("ai_budgets"."alert_levels") AND 100 >= ALL ("ai_budgets"."alert_levels")),
	CONSTRAINT "ai_budgets_escalations_check" CHECK ("ai_budgets"."escalations_today" >= 0 AND ("ai_budgets"."escalations_day" IS NOT NULL OR "ai_budgets"."escalations_today" = 0)),
	CONSTRAINT "ai_budgets_escalation_cap_check" CHECK ("ai_budgets"."escalation_cap" BETWEEN 0 AND 50),
	CONSTRAINT "ai_budgets_non_owner_capture_pct_check" CHECK ("ai_budgets"."non_owner_capture_pct" BETWEEN 0 AND 100)
);
--> statement-breakpoint
ALTER TABLE "ai_budgets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_budgets" ADD CONSTRAINT "ai_budgets_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant" ON "ai_budgets" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("ai_budgets"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("ai_budgets"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON ai_budgets FOR EACH ROW EXECUTE FUNCTION set_updated_at();