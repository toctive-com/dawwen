// SPDX-License-Identifier: AGPL-3.0-only
// The F5.4 counting rule: only a commitment moved later is a postponement (E5 F5.4 Behavior 1). One predicate for
// `items.postpone`, the due-date edits and the F8.5 postponement rate. T5.3-01 (M1) has the clauses that need no plan,
// exact while no plans exist: a locked `scheduled_for` moved later (clause b), and a due date pushed later (the
// owner's own commitment, whatever the plan). T5.4-01 (M2) adds the committed-plan clause (a).

/** A day of an item that a command moves. Days are `YYYY-MM-DD`, which compare as text. */
export interface DayMove {
  /** `scheduled_for`, or the due date (`due_date`, or the day of `due_at` in the item's zone). */
  field: 'scheduled_for' | 'due';
  /** Null: the item had no such day, so it just gets one. */
  from: string | null;
  to: string;
  /** `'scheduled_for' ∈ lockedFields(item)`: the owner, or the agent on his explicit request, chose the day. */
  locked: boolean;
}

/**
 * True when the move postpones a commitment, and so inserts one `item_postponements` row. Moving earlier never counts
 * (F5.4-AC5), and neither does giving an uncommitted item a day.
 */
export function isPostponement({ field, from, to, locked }: DayMove): boolean {
  if (from === null || to <= from) return false;
  return field === 'due' || locked;
}
