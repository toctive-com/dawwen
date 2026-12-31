-- The undo of a postpone (T5.3-01, 02-architecture §3.4 rule 7): `item_postponements` stays insert-only for its values,
-- and the undo sets this tombstone once. Only rows without it count towards `items.postponed_count`.
ALTER TABLE "item_postponements" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
-- The database holds rule 7 too, not only the commands: an update may set `deleted_at` once, the server may move
-- `in_window` (the sync window) and `updated_at` follows; any other change, or a second or cleared tombstone, fails.
-- `tenant_id` is left to row-level security, whose WITH CHECK refuses a move: a trigger before it would hide a gap.
CREATE FUNCTION item_postponements_insert_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RAISE EXCEPTION 'The tombstone of a postponement is set once'
      USING ERRCODE = 'integrity_constraint_violation', TABLE = 'item_postponements';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['tenant_id', 'deleted_at', 'in_window', 'updated_at'])
      IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['tenant_id', 'deleted_at', 'in_window', 'updated_at']) THEN
    RAISE EXCEPTION 'A postponement never changes'
      USING ERRCODE = 'integrity_constraint_violation', TABLE = 'item_postponements';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER insert_only BEFORE UPDATE ON item_postponements FOR EACH ROW
  EXECUTE FUNCTION item_postponements_insert_only();
