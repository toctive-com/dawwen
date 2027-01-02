// SPDX-License-Identifier: AGPL-3.0-only
// What holds for a row of `focus_sessions` and of `time_entries` (02-architecture §2.7, E5 F5.7, E6 F6.5), on a device
// and in Postgres. Pure, so that the device rows of `sync/rows.ts` and the focus commands share it without importing
// each other.
import type { FocusOutcome, FocusState } from '../enums.js';

/** The longest "next step" line of a session (F5.7 Behavior 2), in characters: one short sentence. */
export const FOCUS_NEXT_STEP_MAX = 500;

/** The longest note of a time entry (F5.7 Behavior 6 «وقفت عند…», F6.5 retroactive logs), in characters. */
export const TIME_ENTRY_NOTE_MAX = 2000;

/** The columns of a session that its CHECKs read. Moments are ISO strings in UTC with milliseconds (§3.4.2). */
export interface FocusSessionFields {
  id: string;
  state: FocusState;
  outcome: FocusOutcome | null;
  started_at: string;
  planned_end_at: string | null;
  ended_at: string | null;
  paused_at: string | null;
  continued_from_id: string | null;
}

/**
 * Whether a session holds together, as the CHECKs of `focus_sessions` (packages/db focus.ts) say, in their order: a
 * session has `ended_at` exactly when it is `ended`, only an ended session has an outcome, it ends no earlier and is
 * planned to end later than it started, it does not continue itself, and it has `paused_at` exactly when it is
 * `paused`, no earlier than it started. Moments of the same form compare as text.
 */
export const focusSessionHolds = (row: FocusSessionFields): boolean =>
  (row.state === 'ended') === (row.ended_at !== null) &&
  (row.outcome === null || row.state === 'ended') &&
  (row.ended_at === null || row.ended_at >= row.started_at) &&
  (row.planned_end_at === null || row.planned_end_at > row.started_at) &&
  row.continued_from_id !== row.id &&
  (row.state === 'paused') === (row.paused_at !== null) &&
  (row.paused_at === null || row.paused_at >= row.started_at);

/** The columns of a time entry that its CHECKs read. */
export interface TimeEntryFields {
  id: string;
  started_at: string;
  ended_at: string;
  confidence: number;
  voids_entry_id: string | null;
}

/**
 * Whether a time entry holds together, as the CHECKs of `time_entries` (packages/db time.ts) say, in their order: a
 * finished span that ends after it starts (the commands log no empty span), a confidence between 0 and 1, and no entry
 * that voids itself.
 */
export const timeEntryHolds = (row: TimeEntryFields): boolean =>
  row.ended_at > row.started_at &&
  row.confidence >= 0 &&
  row.confidence <= 1 &&
  row.voids_entry_id !== row.id;
