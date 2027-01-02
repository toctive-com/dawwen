-- What the server did besides the command when it merged people (E4 F4.4 Behavior 6, T4.4-07): the aliases of the
-- people before the merge, the aliases it made, the facts it moved and the last interaction of the person that
-- stayed, so that the undo (`people.unmerge`) gives them back exactly. Server-only: no device holds it.
CREATE TABLE "person_merges" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"into_id" uuid NOT NULL,
	"person_ids" uuid[] NOT NULL,
	"command_id" uuid,
	"aliases" jsonb NOT NULL,
	"created_alias_ids" uuid[] DEFAULT '{}' NOT NULL,
	"facts" jsonb DEFAULT '[]' NOT NULL,
	"last_interaction_before" timestamp with time zone,
	"last_interaction_after" timestamp with time zone,
	"undone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "person_merges_person_ids_check" CHECK (cardinality("person_merges"."person_ids") >= 1)
);
--> statement-breakpoint
ALTER TABLE "person_merges" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "person_merges" ADD CONSTRAINT "person_merges_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_merges" ADD CONSTRAINT "person_merges_into_fk" FOREIGN KEY ("tenant_id","into_id") REFERENCES "public"."people"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "person_merges_tenant_id_person_ids_idx" ON "person_merges" USING gin ("person_ids");--> statement-breakpoint
CREATE INDEX "person_merges_tenant_id_into_id_idx" ON "person_merges" USING btree ("tenant_id","into_id");--> statement-breakpoint
CREATE POLICY "tenant" ON "person_merges" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("person_merges"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("person_merges"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON person_merges FOR EACH ROW EXECUTE FUNCTION set_updated_at();
