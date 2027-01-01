-- Facts about people and workspaces (02-architecture §2.6, E3 F3.6): suggestions the owner accepts (D-052), sensitive
-- facts only by the owner's confirmed act (D-090), each with its AI opt-in (D-102). Devices get a projection (§2.13).
-- A fact about a person goes with the person's row (`person_id`), also one written while `person.erase` runs.
CREATE TYPE "public"."fact_sensitivity" AS ENUM('normal', 'sensitive');--> statement-breakpoint
CREATE TYPE "public"."memory_fact_status" AS ENUM('suggested', 'accepted', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."memory_subject_type" AS ENUM('person', 'workspace');--> statement-breakpoint
CREATE TABLE "memory_facts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"workspace_id" uuid,
	"subject_type" "memory_subject_type" NOT NULL,
	"subject_id" uuid NOT NULL,
	"person_id" uuid GENERATED ALWAYS AS (CASE WHEN subject_type = 'person' THEN subject_id END) STORED,
	"fact" text NOT NULL,
	"source_item_id" uuid NOT NULL,
	"source_capture_id" uuid,
	"confidence" real DEFAULT 1 NOT NULL,
	"sensitivity" "fact_sensitivity" DEFAULT 'normal' NOT NULL,
	"ai_use_allowed" boolean DEFAULT false NOT NULL,
	"status" "memory_fact_status" DEFAULT 'suggested' NOT NULL,
	"decided_at" timestamp with time zone,
	"created_by" jsonb NOT NULL,
	"expires_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memory_facts_fact_check" CHECK (char_length("memory_facts"."fact") BETWEEN 1 AND 500),
	CONSTRAINT "memory_facts_confidence_check" CHECK ("memory_facts"."confidence" BETWEEN 0 AND 1),
	CONSTRAINT "memory_facts_workspace_check" CHECK ("memory_facts"."subject_type" <> 'workspace' OR "memory_facts"."workspace_id" = "memory_facts"."subject_id"),
	CONSTRAINT "memory_facts_sensitivity_check" CHECK ("memory_facts"."sensitivity" = 'normal' OR ("memory_facts"."created_by"->>'kind' = 'user' AND "memory_facts"."status" = 'accepted' AND "memory_facts"."created_by"->'ref'->>'confirmed' IS DISTINCT FROM 'instruction')),
	CONSTRAINT "memory_facts_ai_use_check" CHECK (NOT "memory_facts"."ai_use_allowed" OR "memory_facts"."sensitivity" = 'sensitive'),
	CONSTRAINT "memory_facts_decided_check" CHECK ("memory_facts"."status" <> 'suggested' OR "memory_facts"."decided_at" IS NULL),
	CONSTRAINT "memory_facts_created_by_check" CHECK ("memory_facts"."created_by"->>'kind' IS NOT NULL AND "memory_facts"."created_by"->>'kind' IN ('user', 'agent', 'pipeline', 'system', 'external') AND ("memory_facts"."created_by"->>'kind' <> 'user' OR "memory_facts"."created_by"->'ref'->>'via' IS NULL OR ("memory_facts"."created_by"->'ref'->>'via' = 'ui' AND "memory_facts"."created_by"->'ref'->>'confirmed' = 'ui' AND "memory_facts"."created_by"->'ref'->>'turn_id' IS NULL) OR ("memory_facts"."created_by"->'ref'->>'via' = 'agent_instruction' AND "memory_facts"."created_by"->'ref'->>'confirmed' IN ('instruction', 'tap') AND "memory_facts"."created_by"->'ref'->>'turn_id' IS NOT NULL)))
);
--> statement-breakpoint
ALTER TABLE "memory_facts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "memory_facts" ADD CONSTRAINT "memory_facts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_facts" ADD CONSTRAINT "memory_facts_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_facts" ADD CONSTRAINT "memory_facts_person_fk" FOREIGN KEY ("tenant_id","person_id") REFERENCES "public"."people"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_facts" ADD CONSTRAINT "memory_facts_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_facts" ADD CONSTRAINT "memory_facts_source_item_fk" FOREIGN KEY ("tenant_id","source_item_id") REFERENCES "public"."items"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_facts" ADD CONSTRAINT "memory_facts_source_capture_fk" FOREIGN KEY ("tenant_id","source_capture_id") REFERENCES "public"."captures"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "memory_facts_tenant_id_subject_idx" ON "memory_facts" USING btree ("tenant_id","subject_type","subject_id");--> statement-breakpoint
CREATE INDEX "memory_facts_tenant_id_person_id_idx" ON "memory_facts" USING btree ("tenant_id","person_id") WHERE "memory_facts"."person_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "memory_facts_tenant_id_source_item_id_idx" ON "memory_facts" USING btree ("tenant_id","source_item_id");--> statement-breakpoint
CREATE INDEX "memory_facts_tenant_id_source_capture_id_idx" ON "memory_facts" USING btree ("tenant_id","source_capture_id") WHERE "memory_facts"."source_capture_id" IS NOT NULL;--> statement-breakpoint
CREATE POLICY "tenant" ON "memory_facts" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("memory_facts"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("memory_facts"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON memory_facts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
