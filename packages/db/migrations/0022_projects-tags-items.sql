-- Projects, their groups, tags and items, with the rows that hang on items (02-architecture §2.3, §2.4, E4 F4.2, T4.2-01):
-- item_tags, item_people (T4.4-01), item_postponements and item_field_locks. The CHECKs of items come from core (a status
-- for tasks and follow-ups only, priority 1-4); the recurrence columns follow with T4.3-04.
CREATE TYPE "public"."due_precision" AS ENUM('exact', 'day', 'week', 'month', 'fuzzy');--> statement-breakpoint
CREATE TYPE "public"."field_lock_actor" AS ENUM('user');--> statement-breakpoint
CREATE TYPE "public"."filing_state" AS ENUM('manual', 'auto_filed', 'needs_review', 'confirmed');--> statement-breakpoint
CREATE TYPE "public"."item_energy" AS ENUM('low', 'medium', 'high');--> statement-breakpoint
CREATE TYPE "public"."item_person_role" AS ENUM('assignee', 'waiting_on', 'mentioned', 'attendee', 'requester');--> statement-breakpoint
CREATE TYPE "public"."item_provenance" AS ENUM('user', 'pipeline', 'agent', 'external', 'import');--> statement-breakpoint
CREATE TYPE "public"."item_status" AS ENUM('inbox', 'todo', 'in_progress', 'waiting', 'done', 'cancelled', 'someday');--> statement-breakpoint
CREATE TYPE "public"."item_type" AS ENUM('note', 'task', 'idea', 'event', 'decision', 'follow_up');--> statement-breakpoint
CREATE TYPE "public"."postponement_source" AS ENUM('ui', 'agent', 'close_day', 'plan');--> statement-breakpoint
CREATE TYPE "public"."project_status" AS ENUM('active', 'paused', 'done', 'archived');--> statement-breakpoint
CREATE TABLE "item_field_locks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"field" text NOT NULL,
	"locked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"unlocked_at" timestamp with time zone,
	"locked_by" "field_lock_actor" DEFAULT 'user' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_field_locks_field_check" CHECK ("item_field_locks"."field" <> '')
);
--> statement-breakpoint
ALTER TABLE "item_field_locks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "item_people" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"role" "item_person_role" NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "item_people" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "item_postponements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date,
	"reason_code" text,
	"reason_text" text,
	"source" "postponement_source" NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"in_window" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "item_postponements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "item_tags" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "item_tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid,
	"goal_id" uuid,
	"parent_item_id" uuid,
	"meeting_id" uuid,
	"type" "item_type" NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"lang" text,
	"status" "item_status",
	"priority" smallint,
	"due_at" timestamp with time zone,
	"due_date" date,
	"due_precision" "due_precision",
	"start_at" timestamp with time zone,
	"end_at" timestamp with time zone,
	"all_day" boolean DEFAULT false NOT NULL,
	"rrule" text,
	"scheduled_for" date,
	"estimate_min" integer,
	"energy" "item_energy",
	"postponed_count" integer DEFAULT 0 NOT NULL,
	"last_postponed_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"sort_key" text COLLATE "C" NOT NULL,
	"source_capture_id" uuid,
	"extraction_item_id" uuid,
	"filing_state" "filing_state" DEFAULT 'manual' NOT NULL,
	"confidence" real,
	"provenance" "item_provenance" DEFAULT 'user' NOT NULL,
	"tainted_fields" text[] DEFAULT '{}' NOT NULL,
	"search_norm" "tsvector",
	"title_norm" text,
	"created_by" jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "items_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "items_status_check" CHECK (("items"."type" IN ('task', 'follow_up')) = ("items"."status" IS NOT NULL)),
	CONSTRAINT "items_priority_check" CHECK ("items"."priority" BETWEEN 1 AND 4),
	CONSTRAINT "items_completed_at_check" CHECK ("items"."completed_at" IS NULL OR "items"."status" = 'done'),
	CONSTRAINT "items_title_check" CHECK (char_length("items"."title") BETWEEN 1 AND 500),
	CONSTRAINT "items_due_check" CHECK (("items"."due_precision" IS NULL) = ("items"."due_at" IS NULL AND "items"."due_date" IS NULL)),
	CONSTRAINT "items_span_check" CHECK ("items"."start_at" <= "items"."end_at"),
	CONSTRAINT "items_parent_check" CHECK ("items"."parent_item_id" <> "items"."id"),
	CONSTRAINT "items_numbers_check" CHECK ("items"."estimate_min" > 0 AND "items"."postponed_count" >= 0 AND "items"."confidence" BETWEEN 0 AND 1),
	CONSTRAINT "items_lang_check" CHECK ("items"."lang" IN ('ar-EG', 'en', 'mixed')),
	CONSTRAINT "items_tainted_fields_check" CHECK ("items"."tainted_fields" <@ ARRAY['title', 'body']::text[])
);
--> statement-breakpoint
ALTER TABLE "items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "project_groups" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_key" text COLLATE "C" NOT NULL,
	"created_by" jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_groups_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "project_groups_tenant_id_workspace_id_id_key" UNIQUE("tenant_id","workspace_id","id"),
	CONSTRAINT "project_groups_name_check" CHECK (char_length("project_groups"."name") BETWEEN 1 AND 60)
);
--> statement-breakpoint
ALTER TABLE "project_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"group_id" uuid,
	"goal_id" uuid,
	"name" text NOT NULL,
	"description" text,
	"status" "project_status" DEFAULT 'active' NOT NULL,
	"color" "workspace_color",
	"start_date" date,
	"target_date" date,
	"sort_key" text COLLATE "C" NOT NULL,
	"created_by" jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "projects_name_check" CHECK (char_length("projects"."name") BETWEEN 1 AND 60),
	CONSTRAINT "projects_dates_check" CHECK ("projects"."start_date" <= "projects"."target_date")
);
--> statement-breakpoint
ALTER TABLE "projects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid,
	"name" text NOT NULL,
	"name_norm" text NOT NULL,
	"color" "workspace_color",
	"created_by" jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tags_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "tags_name_check" CHECK (char_length("tags"."name") BETWEEN 1 AND 60 AND "tags"."name_norm" <> '')
);
--> statement-breakpoint
ALTER TABLE "tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "item_field_locks" ADD CONSTRAINT "item_field_locks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_field_locks" ADD CONSTRAINT "item_field_locks_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_people" ADD CONSTRAINT "item_people_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_people" ADD CONSTRAINT "item_people_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_people" ADD CONSTRAINT "item_people_person_fk" FOREIGN KEY ("tenant_id","person_id") REFERENCES "public"."people"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_postponements" ADD CONSTRAINT "item_postponements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_postponements" ADD CONSTRAINT "item_postponements_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_tags" ADD CONSTRAINT "item_tags_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_tags" ADD CONSTRAINT "item_tags_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_tags" ADD CONSTRAINT "item_tags_tag_fk" FOREIGN KEY ("tenant_id","tag_id") REFERENCES "public"."tags"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."projects"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_parent_fk" FOREIGN KEY ("tenant_id","parent_item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_groups" ADD CONSTRAINT "project_groups_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_groups" ADD CONSTRAINT "project_groups_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_group_fk" FOREIGN KEY ("tenant_id","workspace_id","group_id") REFERENCES "public"."project_groups"("tenant_id","workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "item_field_locks_tenant_id_item_id_field_key" ON "item_field_locks" USING btree ("tenant_id","item_id","field");--> statement-breakpoint
CREATE UNIQUE INDEX "item_people_tenant_id_item_id_person_id_role_key" ON "item_people" USING btree ("tenant_id","item_id","person_id","role");--> statement-breakpoint
CREATE INDEX "item_people_tenant_id_person_id_idx" ON "item_people" USING btree ("tenant_id","person_id");--> statement-breakpoint
CREATE INDEX "item_postponements_tenant_id_item_id_idx" ON "item_postponements" USING btree ("tenant_id","item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "item_tags_tenant_id_item_id_tag_id_key" ON "item_tags" USING btree ("tenant_id","item_id","tag_id");--> statement-breakpoint
CREATE INDEX "item_tags_tenant_id_tag_id_idx" ON "item_tags" USING btree ("tenant_id","tag_id");--> statement-breakpoint
CREATE INDEX "items_tenant_id_workspace_id_status_due_date_idx" ON "items" USING btree ("tenant_id","workspace_id","status","due_date");--> statement-breakpoint
CREATE INDEX "items_tenant_id_scheduled_for_idx" ON "items" USING btree ("tenant_id","scheduled_for");--> statement-breakpoint
CREATE INDEX "items_tenant_id_goal_id_idx" ON "items" USING btree ("tenant_id","goal_id");--> statement-breakpoint
CREATE INDEX "items_tenant_id_source_capture_id_idx" ON "items" USING btree ("tenant_id","source_capture_id");--> statement-breakpoint
CREATE INDEX "items_tenant_id_project_id_idx" ON "items" USING btree ("tenant_id","project_id");--> statement-breakpoint
CREATE INDEX "items_tenant_id_parent_item_id_idx" ON "items" USING btree ("tenant_id","parent_item_id");--> statement-breakpoint
CREATE INDEX "items_search_norm_idx" ON "items" USING gin ("search_norm");--> statement-breakpoint
CREATE INDEX "items_title_norm_idx" ON "items" USING gin ("title_norm" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "projects_tenant_id_workspace_id_idx" ON "projects" USING btree ("tenant_id","workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tags_tenant_id_name_key" ON "tags" USING btree ("tenant_id","name_norm") WHERE "tags"."workspace_id" IS NULL AND "tags"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tags_tenant_id_workspace_id_name_key" ON "tags" USING btree ("tenant_id","workspace_id","name_norm") WHERE "tags"."workspace_id" IS NOT NULL AND "tags"."deleted_at" IS NULL;--> statement-breakpoint
CREATE POLICY "tenant" ON "item_field_locks" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("item_field_locks"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("item_field_locks"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "item_people" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("item_people"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("item_people"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "item_postponements" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("item_postponements"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("item_postponements"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "item_tags" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("item_tags"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("item_tags"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "items" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("items"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("items"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "project_groups" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("project_groups"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("project_groups"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "projects" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("projects"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("projects"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "tags" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("tags"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("tags"."tenant_id" = current_setting('app.tenant_id')::uuid);;--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON project_groups FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON tags FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON items FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON item_tags FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON item_people FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON item_field_locks FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
-- Insert-only: only the window sweep changes a row, and its `in_window` is no change of the row (§2.1).
CREATE TRIGGER set_updated_at BEFORE UPDATE ON item_postponements FOR EACH ROW
  WHEN (OLD.in_window IS NOT DISTINCT FROM NEW.in_window) EXECUTE FUNCTION set_updated_at();
