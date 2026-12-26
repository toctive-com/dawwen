CREATE TYPE "public"."person_relationship" AS ENUM('staff', 'client', 'supplier', 'partner', 'family', 'other');--> statement-breakpoint
CREATE TABLE "people" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"name_alt" text,
	"phone_e164" text,
	"email" text,
	"wa_id" text,
	"relationship" "person_relationship" DEFAULT 'other' NOT NULL,
	"notes" text,
	"avatar_key" text,
	"last_interaction_at" timestamp with time zone,
	"created_by" jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "people_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "people_name_check" CHECK (char_length("people"."display_name") BETWEEN 1 AND 100 AND char_length("people"."name_alt") BETWEEN 1 AND 100),
	CONSTRAINT "people_phone_e164_check" CHECK ("people"."phone_e164" ~ '^\+[1-9][0-9]{6,14}$'),
	CONSTRAINT "people_wa_id_check" CHECK ("people"."wa_id" ~ '^[1-9][0-9]{6,14}$'),
	CONSTRAINT "people_email_check" CHECK (char_length("people"."email") <= 254 AND "people"."email" ~ '^[^@[:space:]]+@[^@[:space:]]+$')
);
--> statement-breakpoint
ALTER TABLE "people" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "person_workspaces" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"role_title" text,
	"created_by" jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "person_workspaces_role_title_check" CHECK (char_length("person_workspaces"."role_title") BETWEEN 1 AND 60)
);
--> statement-breakpoint
ALTER TABLE "person_workspaces" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_workspaces" ADD CONSTRAINT "person_workspaces_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_workspaces" ADD CONSTRAINT "person_workspaces_person_fk" FOREIGN KEY ("tenant_id","person_id") REFERENCES "public"."people"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_workspaces" ADD CONSTRAINT "person_workspaces_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "people_tenant_id_phone_e164_idx" ON "people" USING btree ("tenant_id","phone_e164") WHERE "people"."phone_e164" IS NOT NULL AND "people"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "person_workspaces_tenant_id_person_id_workspace_id_key" ON "person_workspaces" USING btree ("tenant_id","person_id","workspace_id");--> statement-breakpoint
CREATE INDEX "person_workspaces_tenant_id_workspace_id_idx" ON "person_workspaces" USING btree ("tenant_id","workspace_id");--> statement-breakpoint
CREATE POLICY "tenant" ON "people" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("people"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("people"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "person_workspaces" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("person_workspaces"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("person_workspaces"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON people FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON person_workspaces FOR EACH ROW EXECUTE FUNCTION set_updated_at();
