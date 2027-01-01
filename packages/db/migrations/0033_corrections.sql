-- What the owner corrected of what the AI decided (02-architecture §2.6, §2.14.3, E2 F2.8, T2.8-11): the table
-- `corrections` with `capture_id`, `embedding_id` and `action_group_id`. `capture_id` gets its composite foreign key
-- to `captures` (migration 0029) here, and it cascades. `extraction_items` and `embeddings` do not exist yet: their
-- migrations (T2.3-04, T3.5-02) add the foreign keys of `extraction_item_id` and `embedding_id`. A new table only.
CREATE TABLE "corrections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"capture_id" uuid,
	"extraction_item_id" uuid,
	"action_group_id" uuid NOT NULL,
	"field" text NOT NULL,
	"ai_value" jsonb NOT NULL,
	"user_value" jsonb NOT NULL,
	"context_snippet" text,
	"embedding_id" uuid,
	"applied_at" timestamp with time zone,
	"in_window" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "corrections_field_check" CHECK ("corrections"."field" ~ '^[a-z][a-z0-9_]*$'),
	CONSTRAINT "corrections_context_snippet_check" CHECK (char_length("corrections"."context_snippet") BETWEEN 1 AND 200)
);
--> statement-breakpoint
ALTER TABLE "corrections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "corrections" ADD CONSTRAINT "corrections_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corrections" ADD CONSTRAINT "corrections_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corrections" ADD CONSTRAINT "corrections_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corrections" ADD CONSTRAINT "corrections_capture_fk" FOREIGN KEY ("tenant_id","capture_id") REFERENCES "public"."captures"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corrections" ADD CONSTRAINT "corrections_action_group_fk" FOREIGN KEY ("tenant_id","action_group_id") REFERENCES "public"."action_groups"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "corrections_tenant_id_item_id_idx" ON "corrections" USING btree ("tenant_id","item_id");--> statement-breakpoint
CREATE INDEX "corrections_tenant_id_workspace_id_created_at_idx" ON "corrections" USING btree ("tenant_id","workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "corrections_tenant_id_action_group_id_idx" ON "corrections" USING btree ("tenant_id","action_group_id");--> statement-breakpoint
CREATE INDEX "corrections_tenant_id_capture_id_idx" ON "corrections" USING btree ("tenant_id","capture_id");--> statement-breakpoint
CREATE INDEX "corrections_tenant_id_extraction_item_id_idx" ON "corrections" USING btree ("tenant_id","extraction_item_id");--> statement-breakpoint
CREATE INDEX "corrections_tenant_id_embedding_id_idx" ON "corrections" USING btree ("tenant_id","embedding_id");--> statement-breakpoint
CREATE POLICY "tenant" ON "corrections" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("corrections"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("corrections"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON corrections FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_unless_swept();--> statement-breakpoint
-- Insert-only (§3.4 rule 7, `keep_appended` of migration 0028): the server sets `embedding_id` and `applied_at` later,
-- and the purge of the source transcript (§9.4.1) and the erasure of a person (D-053) empty `context_snippet`.
CREATE TRIGGER keep_appended BEFORE UPDATE ON corrections FOR EACH ROW
  EXECUTE FUNCTION keep_appended('embedding_id', 'applied_at', 'context_snippet');
