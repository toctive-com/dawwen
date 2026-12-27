-- Other names of entities (02-architecture §2.6). Only the server writes them: for a workspace, its name and name_alt on
-- every write of either (`deriveAliases`, T4.1-03).
CREATE TYPE "public"."alias_entity_type" AS ENUM('workspace', 'project', 'person', 'tag', 'place', 'goal');--> statement-breakpoint
CREATE TYPE "public"."alias_provenance" AS ENUM('owner', 'external');--> statement-breakpoint
CREATE TYPE "public"."alias_script" AS ENUM('arab', 'latn', 'franco');--> statement-breakpoint
CREATE TYPE "public"."alias_source" AS ENUM('user', 'correction', 'pipeline');--> statement-breakpoint
CREATE TABLE "entity_aliases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid,
	"entity_type" "alias_entity_type" NOT NULL,
	"entity_id" uuid NOT NULL,
	"alias" text NOT NULL,
	"alias_norm" text NOT NULL,
	"script" "alias_script" NOT NULL,
	"weight" real DEFAULT 1 NOT NULL,
	"source" "alias_source" NOT NULL,
	"provenance" "alias_provenance" DEFAULT 'owner' NOT NULL,
	"confirmed_at" timestamp with time zone,
	"last_hit_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entity_aliases_alias_check" CHECK (char_length("entity_aliases"."alias") BETWEEN 1 AND 100 AND "entity_aliases"."alias_norm" <> ''),
	CONSTRAINT "entity_aliases_weight_check" CHECK ("entity_aliases"."weight" BETWEEN 0 AND 1),
	CONSTRAINT "entity_aliases_workspace_check" CHECK ("entity_aliases"."entity_type" <> 'workspace' OR "entity_aliases"."workspace_id" = "entity_aliases"."entity_id")
);
--> statement-breakpoint
ALTER TABLE "entity_aliases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "entity_aliases" ADD CONSTRAINT "entity_aliases_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_aliases" ADD CONSTRAINT "entity_aliases_workspace_fk" FOREIGN KEY ("tenant_id","workspace_id") REFERENCES "public"."workspaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "entity_aliases_tenant_id_entity_key" ON "entity_aliases" USING btree ("tenant_id","entity_type","entity_id","alias_norm");--> statement-breakpoint
CREATE INDEX "entity_aliases_tenant_id_alias_norm_idx" ON "entity_aliases" USING btree ("tenant_id","alias_norm");--> statement-breakpoint
CREATE POLICY "tenant" ON "entity_aliases" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("entity_aliases"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("entity_aliases"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON entity_aliases FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
-- The aliases of the workspaces from before. SQL has no copy of the rules (SPIKE-08): this one of `normalizeArabic` and
-- `detectScript` runs once, and the test of this migration compares it with both. A row's next write derives it anew.
INSERT INTO "entity_aliases" ("id", "tenant_id", "workspace_id", "entity_type", "entity_id", "alias", "alias_norm", "script", "source")
SELECT DISTINCT ON ("tenant_id", "entity_id", "alias_norm")
  gen_random_uuid(), "tenant_id", "entity_id", 'workspace', "entity_id", "alias", "alias_norm",
  CASE
    WHEN "arabic" > 0 AND "arabic" >= "latin" THEN 'arab'
    WHEN EXISTS (
      SELECT FROM regexp_split_to_table("alias", '[^A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F0-9'']+') AS w("word")
      WHERE w."word" ~ '[2-9]' AND w."word" ~ '[a-z\u00DF-\u00F6\u00F8-\u00FF]' AND w."word" ~* '[aeiouy]'
        AND length(regexp_replace(w."word", '[^A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]', '', 'g')) >= 2
    ) THEN 'franco'
    ELSE 'latn'
  END::"alias_script",
  'user'
FROM (
  SELECT w."tenant_id", w."id" AS "entity_id", n."alias", n."ord",
    btrim(regexp_replace(translate(
      regexp_replace(lower(normalize(n."alias", NFKC)), '[\u064B-\u065F\u0670\u0640]', '', 'g'),
      'أإآٱىئةؤ٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹ء', 'ااااييهو01234567890123456789'
    ), '\s+', ' ', 'g')) AS "alias_norm",
    length(regexp_replace(n."alias", '[^\u0620-\u063F\u0641-\u064A\u066E-\u066F\u0671-\u06D3\u06D5\u06E5-\u06E6\u06EE-\u06EF\u06FA-\u06FC\u06FF\u0750-\u077F\u08A0-\u08C9\uFB50-\uFDFB\uFE70-\uFEFC\u0660-\u0669\u06F0-\u06F9]', '', 'g')) AS "arabic",
    length(regexp_replace(n."alias", '[^A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]', '', 'g')) AS "latin"
  FROM "workspaces" w CROSS JOIN LATERAL (VALUES (w."name", 1), (w."name_alt", 2)) AS n("alias", "ord")
  WHERE n."alias" IS NOT NULL
) AS "names"
WHERE "alias_norm" <> ''
ORDER BY "tenant_id", "entity_id", "alias_norm", "ord";