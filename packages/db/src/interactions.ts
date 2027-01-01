// SPDX-License-Identifier: AGPL-3.0-only
// `people.last_interaction_at` (F3.6 Behavior 5, F4.4 Behavior 5): when the owner last dealt with a person. Commands
// send `people.interaction` in their transaction (commands/interactions.ts); the worker then reads the latest
// interaction from the rows of every source and moves the column forward, never back.
//
// The time comes from the rows, not from the job: a replay or a retry writes the same value, and an interaction older
// than the stored one changes nothing. Each command sends its own job (no singleton key, jobs.ts), so a job claimed
// before a later command commits never stands in for that command's job.
import { sql, type SQL } from 'drizzle-orm';
import type { Database, Transaction } from './database.js';
import { type JobQueue, PERSON_INTERACTION, type PersonInteractionJob } from './jobs.js';

/**
 * Where interactions with a person are recorded: each gives a scalar subquery of the latest moment for the person,
 * or NULL. Rows deleted softly do not count.
 *
 * Hook points for sources that do not exist yet; each adds its subquery here and sends the job with
 * `sendPersonInteraction()` in the transaction that writes its rows:
 * - meetings (F8.4): `meeting_people` of a live meeting, at the meeting's start;
 * - WhatsApp (F9.4): `whatsapp_messages.person_id`, inbound and outbound, at the message's time;
 * - calendar (F4.6): `calendar_links` events with the person, at the event's start once it began.
 */
export const INTERACTION_SOURCES: Readonly<Record<string, (personId: string) => SQL>> = {
  /**
   * Items with the person (F3.6 Behavior 5, F4.4 Behavior 5): when the person was put on the item, and when the item
   * was completed.
   */
  items: (personId) => sql`(
    SELECT max(GREATEST(ip.created_at, i.completed_at))
    FROM item_people ip
    JOIN items i ON i.tenant_id = ip.tenant_id AND i.id = ip.item_id
    WHERE ip.person_id = ${personId} AND ip.deleted_at IS NULL AND i.deleted_at IS NULL
  )`,
};

/** The latest interaction with the person over every source, or null. */
export function latestInteraction(personId: string): SQL {
  const sources = Object.values(INTERACTION_SOURCES).map((source) => source(personId));
  // GREATEST skips NULLs, so a source without rows does not hide the others.
  return sql`GREATEST(${sql.join(sources, sql`, `)})`;
}

export interface TouchResult {
  /** What the column holds after the run: null when the person has no interaction, is deleted or does not exist. */
  lastInteractionAt: Date | null;
  /** The run moved the column. */
  moved: boolean;
}

/**
 * Moves `last_interaction_at` of the person to their latest interaction, capped at `now` so that a row with a clock
 * ahead cannot hold the column in the future. Only forward: the condition is evaluated again on the row that the
 * update locks, so two runs at once cannot move it back either. A deleted person is left alone.
 */
export async function touchLastInteraction(
  tx: Transaction,
  personId: string,
  now: Date,
): Promise<TouchResult> {
  const { rows } = await tx.execute<{ at: Date | string | null; moved: boolean }>(sql`
    WITH found AS (SELECT ${latestInteraction(personId)} AS at),
    -- No row when there is no interaction: LEAST would skip the NULL and give now.
    latest AS (SELECT LEAST(at, ${now.toISOString()}::timestamptz) AS at FROM found WHERE at IS NOT NULL),
    moved AS (
      UPDATE people SET last_interaction_at = latest.at
      FROM latest
      WHERE people.id = ${personId} AND people.deleted_at IS NULL
        AND (people.last_interaction_at IS NULL OR people.last_interaction_at < latest.at)
      RETURNING people.last_interaction_at AS at
    )
    SELECT at, true AS moved FROM moved
    UNION ALL
    SELECT last_interaction_at, false FROM people
    WHERE id = ${personId} AND deleted_at IS NULL AND NOT EXISTS (SELECT FROM moved)`);
  const [row] = rows;
  if (!row) return { lastInteractionAt: null, moved: false };
  return {
    lastInteractionAt: row.at === null ? null : new Date(row.at),
    moved: row.moved,
  };
}

/** `touchLastInteraction()` as the worker runs it: in the job's tenant, under its row-level security. */
export function runPersonInteraction(
  db: Database,
  job: PersonInteractionJob,
  now: Date,
): Promise<TouchResult> {
  return db.withTenant({ tenantId: job.tenant_id }, (tx) =>
    touchLastInteraction(tx, job.person_id, now),
  );
}

/**
 * Sends `people.interaction` for the person in the caller's transaction. The hook of every source: commands through
 * `sendInteractions()`, and later the WhatsApp, calendar and meeting writers after they write their rows.
 */
export async function sendPersonInteraction(
  tx: Transaction,
  jobs: JobQueue,
  tenantId: string,
  personId: string,
): Promise<void> {
  const data: PersonInteractionJob = { tenant_id: tenantId, person_id: personId };
  await jobs.send(tx, { name: PERSON_INTERACTION, data: { ...data } });
}
