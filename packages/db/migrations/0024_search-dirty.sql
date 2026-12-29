-- Items whose search index is behind a committed write (02-architecture §2.1 *Text search*, T3.5-01). The Repo adds a
-- row in the command's transaction; the rewrite after the commit deletes it. No foreign key to items and no unique key:
-- either would make a command wait for another transaction, and such waits between commands cause deadlocks.
CREATE TABLE "search_dirty" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "search_dirty" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "search_dirty" ADD CONSTRAINT "search_dirty_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "search_dirty_tenant_id_item_id_idx" ON "search_dirty" USING btree ("tenant_id","item_id");--> statement-breakpoint
CREATE POLICY "tenant" ON "search_dirty" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("search_dirty"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("search_dirty"."tenant_id" = current_setting('app.tenant_id')::uuid);