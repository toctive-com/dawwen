CREATE TYPE "public"."sync_command_status" AS ENUM('applied', 'reconciled', 'rejected');--> statement-breakpoint
CREATE TABLE "sync_commands" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"name" text NOT NULL,
	"v" integer NOT NULL,
	"build_id" text NOT NULL,
	"args_hash" text NOT NULL,
	"client_seq" bigint NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"offline_delay_ms" bigint NOT NULL,
	"status" "sync_command_status" NOT NULL,
	"error_code" text,
	"root_command_id" uuid,
	"root_error_code" text,
	"arg_ids" uuid[],
	"id_remap" jsonb,
	"action_group_id" uuid,
	"in_window" boolean DEFAULT true NOT NULL,
	CONSTRAINT "sync_commands_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "sync_commands_error_code_check" CHECK (("sync_commands"."status" = 'rejected') = ("sync_commands"."error_code" IS NOT NULL)),
	CONSTRAINT "sync_commands_root_check" CHECK ((coalesce("sync_commands"."error_code", '') = 'E_DEPENDENCY_REJECTED') = ("sync_commands"."root_command_id" IS NOT NULL AND "sync_commands"."root_error_code" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "sync_commands" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sync_commands" ADD CONSTRAINT "sync_commands_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_commands" ADD CONSTRAINT "sync_commands_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_commands" ADD CONSTRAINT "sync_commands_device_fk" FOREIGN KEY ("tenant_id","device_id") REFERENCES "public"."devices"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_commands" ADD CONSTRAINT "sync_commands_action_group_fk" FOREIGN KEY ("tenant_id","action_group_id") REFERENCES "public"."action_groups"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sync_commands_tenant_id_device_id_received_at_idx" ON "sync_commands" USING btree ("tenant_id","device_id","received_at") WHERE "sync_commands"."status" <> 'applied';--> statement-breakpoint
CREATE INDEX "sync_commands_tenant_id_user_id_received_at_idx" ON "sync_commands" USING btree ("tenant_id","user_id","received_at");--> statement-breakpoint
CREATE POLICY "tenant" ON "sync_commands" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("sync_commands"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("sync_commands"."tenant_id" = current_setting('app.tenant_id')::uuid);