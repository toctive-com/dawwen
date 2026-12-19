CREATE TYPE "public"."action_source" AS ENUM('ui', 'agent', 'pipeline', 'whatsapp', 'system');--> statement-breakpoint
CREATE TABLE "action_groups" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"actor" jsonb NOT NULL,
	"source" "action_source" NOT NULL,
	"source_ref" jsonb,
	"summary" jsonb,
	"reversible" boolean DEFAULT true NOT NULL,
	"undone_at" timestamp with time zone,
	"undo_group_id" uuid,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "action_groups_tenant_id_id_key" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "action_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "action_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"command" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"before" jsonb,
	"after" jsonb NOT NULL,
	"inverse" jsonb,
	"explanation" text,
	"at" timestamp with time zone NOT NULL,
	"redacted_at" timestamp with time zone,
	CONSTRAINT "action_log_tenant_id_group_id_seq_key" UNIQUE("tenant_id","group_id","seq")
);
--> statement-breakpoint
ALTER TABLE "action_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "action_groups" ADD CONSTRAINT "action_groups_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_groups" ADD CONSTRAINT "action_groups_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_groups" ADD CONSTRAINT "action_groups_undo_group_fk" FOREIGN KEY ("tenant_id","undo_group_id") REFERENCES "public"."action_groups"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_log" ADD CONSTRAINT "action_log_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_log" ADD CONSTRAINT "action_log_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_log" ADD CONSTRAINT "action_log_group_fk" FOREIGN KEY ("tenant_id","group_id") REFERENCES "public"."action_groups"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "action_groups_tenant_id_user_id_created_at_idx" ON "action_groups" USING btree ("tenant_id","user_id","created_at");--> statement-breakpoint
CREATE INDEX "action_log_tenant_id_entity_idx" ON "action_log" USING btree ("tenant_id","entity_type","entity_id","at");--> statement-breakpoint
CREATE POLICY "tenant" ON "action_groups" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("action_groups"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("action_groups"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "action_log" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("action_log"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("action_log"."tenant_id" = current_setting('app.tenant_id')::uuid);