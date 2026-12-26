-- Workspace names are unique after the Arabic fold of core (`normalizeArabic`, F4.1-AC2), not only without case. The Repo
-- writes `name_norm` on every write of `name`; SQL has no copy of the rules (SPIKE-08). The copy below runs once, for the
-- rows from before: they are the Personal workspaces, whose name folds to itself, and rows of the test commands.
ALTER TABLE "workspaces" ADD COLUMN "name_norm" text;--> statement-breakpoint
UPDATE "workspaces" SET "name_norm" = btrim(regexp_replace(translate(
  regexp_replace(lower(normalize("name", NFKC)), '[\u064B-\u065F\u0670\u0640]', '', 'g'),
  'أإآٱىئةؤ٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹ء', 'ااااييهو01234567890123456789'
), '\s+', ' ', 'g'));--> statement-breakpoint
-- Live names that only the fold makes equal: the first in the order of the switcher keeps the key, and the others get a
-- key of their own until their name is next written. The names themselves stay as the user typed them.
UPDATE "workspaces" w SET "name_norm" = w."name_norm" || ' #' || w."id" FROM (
  SELECT "id", row_number() OVER (PARTITION BY "tenant_id", "name_norm" ORDER BY "sort_key", "created_at", "id") AS n
  FROM "workspaces" WHERE "deleted_at" IS NULL
) ranked WHERE w."id" = ranked."id" AND ranked.n > 1;--> statement-breakpoint
ALTER TABLE "workspaces" ALTER COLUMN "name_norm" SET NOT NULL;--> statement-breakpoint
DROP INDEX "workspaces_tenant_id_name_key";--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_tenant_id_name_key" ON "workspaces" USING btree ("tenant_id","name_norm") WHERE "workspaces"."deleted_at" IS NULL;
