-- The Personal workspace and the field limits of F4.1. Rows from before are repaired first, so the checks hold.
-- A deleted Personal workspace stays deleted as a business; an archived one comes back.
UPDATE "workspaces" SET "kind" = 'business' WHERE "kind" = 'personal' AND "deleted_at" IS NOT NULL;--> statement-breakpoint
UPDATE "workspaces" SET "archived_at" = NULL WHERE "kind" = 'personal' AND "archived_at" IS NOT NULL;--> statement-breakpoint
-- One Personal workspace per tenant: the first in the order of the switcher keeps it.
UPDATE "workspaces" w SET "kind" = 'business' FROM (
  SELECT "id", row_number() OVER (PARTITION BY "tenant_id" ORDER BY "sort_key", "created_at", "id") AS n
  FROM "workspaces" WHERE "kind" = 'personal'
) ranked WHERE w."id" = ranked."id" AND ranked.n > 1;--> statement-breakpoint
-- Vocabulary terms were plain strings before F4.1 gave them variants and a kind.
UPDATE "workspaces" SET "vocabulary" = (
  SELECT coalesce(jsonb_agg(CASE WHEN jsonb_typeof(term) = 'string'
    THEN jsonb_build_object('term', term, 'variants', '[]'::jsonb, 'kind', 'jargon') ELSE term END), '[]'::jsonb)
  FROM jsonb_array_elements("vocabulary") AS term
) WHERE jsonb_path_exists("vocabulary", '$[*] ? (@.type() == "string")');--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_tenant_id_personal_key" ON "workspaces" USING btree ("tenant_id") WHERE "workspaces"."kind" = 'personal';--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_personal_check" CHECK ("workspaces"."kind" <> 'personal' OR ("workspaces"."archived_at" IS NULL AND "workspaces"."deleted_at" IS NULL));--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_name_check" CHECK (char_length("workspaces"."name") BETWEEN 1 AND 60 AND char_length("workspaces"."name_alt") BETWEEN 1 AND 60);--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_vocabulary_check" CHECK (jsonb_typeof("workspaces"."vocabulary") = 'array' AND jsonb_array_length("workspaces"."vocabulary") <= 200);--> statement-breakpoint
-- Every tenant has its Personal workspace; new ones get it from createAccount. A tenant that already uses the name
-- for another workspace keeps it, and the Personal one takes the English name.
INSERT INTO "workspaces" ("id", "tenant_id", "name", "name_alt", "kind", "color", "icon", "pulse_enabled", "sort_key", "created_by")
SELECT gen_random_uuid(), t."id",
  CASE WHEN EXISTS (
    SELECT FROM "workspaces" w WHERE w."tenant_id" = t."id" AND lower(w."name") = 'شخصي' AND w."deleted_at" IS NULL
  ) THEN 'Personal' ELSE 'شخصي' END,
  'Personal', 'personal', 'green', 'user', false, 'a0', '{"kind": "system"}'::jsonb
FROM "tenants" t
WHERE t."id" <> '00000000-0000-0000-0000-000000000000'
  AND NOT EXISTS (SELECT FROM "workspaces" w WHERE w."tenant_id" = t."id" AND w."kind" = 'personal');
