CREATE TYPE "public"."passkey_ceremony" AS ENUM('register', 'sign_in', 'step_up');--> statement-breakpoint
CREATE TABLE "auth_challenges" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid,
	"device_id" uuid,
	"ceremony" "passkey_ceremony" NOT NULL,
	"challenge_hash" "bytea" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_challenges_owner_check" CHECK (("auth_challenges"."ceremony" = 'sign_in') = ("auth_challenges"."user_id" IS NULL) AND ("auth_challenges"."user_id" IS NULL) = ("auth_challenges"."device_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "auth_challenges" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth_challenges" ADD CONSTRAINT "auth_challenges_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_challenges" ADD CONSTRAINT "auth_challenges_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_challenges" ADD CONSTRAINT "auth_challenges_device_fk" FOREIGN KEY ("tenant_id","device_id") REFERENCES "public"."devices"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "auth_challenges_challenge_hash_key" ON "auth_challenges" USING btree ("challenge_hash");--> statement-breakpoint
CREATE POLICY "tenant" ON "auth_challenges" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("auth_challenges"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("auth_challenges"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON auth_challenges FOR EACH ROW EXECUTE FUNCTION set_updated_at();