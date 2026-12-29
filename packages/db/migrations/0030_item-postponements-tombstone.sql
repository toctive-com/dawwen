-- The undo of a postpone (T5.3-01, 02-architecture §3.4 rule 7): `item_postponements` stays insert-only for its values,
-- and the undo sets this tombstone once. Only rows without it count towards `items.postponed_count`. Additive.
ALTER TABLE "item_postponements" ADD COLUMN "deleted_at" timestamp with time zone;
