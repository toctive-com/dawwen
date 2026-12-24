CREATE TYPE "public"."alert_channel" AS ENUM('email', 'push');--> statement-breakpoint
CREATE TYPE "public"."alert_delivery" AS ENUM('pending', 'sent', 'collapsed', 'rate_limited', 'failed', 'no_recipient', 'unavailable');--> statement-breakpoint
CREATE TABLE "security_alert_cursors" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"evaluated_until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "security_alert_cursors" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "security_alert_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"channel" "alert_channel" NOT NULL,
	"alerts" uuid[] NOT NULL,
	"payload" jsonb,
	"status" "alert_delivery" NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "security_alert_messages_status_check" CHECK ("security_alert_messages"."status" IN ('pending', 'sent', 'failed') AND "security_alert_messages"."attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "security_alert_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "security_alerts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"rule" text NOT NULL,
	"kind" "security_event_kind" NOT NULL,
	"device_id" uuid,
	"first_event_at" timestamp with time zone NOT NULL,
	"last_event_at" timestamp with time zone NOT NULL,
	"events" integer NOT NULL,
	"repeats" integer DEFAULT 0 NOT NULL,
	"email" "alert_delivery" NOT NULL,
	"push" "alert_delivery" NOT NULL,
	"fired_at" timestamp with time zone NOT NULL,
	CONSTRAINT "security_alerts_events_check" CHECK ("security_alerts"."events" > 0 AND "security_alerts"."repeats" >= 0)
);
--> statement-breakpoint
ALTER TABLE "security_alerts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "security_alert_cursors" ADD CONSTRAINT "security_alert_cursors_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_alert_messages" ADD CONSTRAINT "security_alert_messages_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_alerts" ADD CONSTRAINT "security_alerts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_alerts" ADD CONSTRAINT "security_alerts_device_fk" FOREIGN KEY ("tenant_id","device_id") REFERENCES "public"."devices"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "security_alert_messages_tenant_id_next_attempt_at_idx" ON "security_alert_messages" USING btree ("tenant_id","next_attempt_at");--> statement-breakpoint
CREATE INDEX "security_alert_messages_tenant_id_channel_created_at_idx" ON "security_alert_messages" USING btree ("tenant_id","channel","created_at");--> statement-breakpoint
CREATE INDEX "security_alerts_tenant_id_kind_fired_at_idx" ON "security_alerts" USING btree ("tenant_id","kind","fired_at");--> statement-breakpoint
CREATE POLICY "tenant" ON "security_alert_cursors" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("security_alert_cursors"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("security_alert_cursors"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "security_alert_messages" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("security_alert_messages"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("security_alert_messages"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "security_alerts" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("security_alerts"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("security_alerts"."tenant_id" = current_setting('app.tenant_id')::uuid);