// SPDX-License-Identifier: AGPL-3.0-only
// The settings changes that move the times of a user's nudge runs (E3 F3.7 Behavior 2: "DST and location changes
// recompute"), and the `nudge.materialize` job that recomputes them. `scheduled_runs` is server-only: a device runs
// the same `settings.update` without it, and the worker writes the runs once the upload reaches the server.
import { type Change, nudgeClockMoved, type NudgeClockRow } from '@dawwen/core';
import { inArray } from 'drizzle-orm';
import type { Transaction } from '../database.js';
import { type JobQueue, NUDGE_MATERIALIZE, type NudgeMaterializeJob } from '../jobs.js';
import { user_settings } from '../schema/identity.js';

export interface NudgeClockContext {
  tx: Transaction;
  tenantId: string;
  /** A change that moves nudge runs fails without it, so a missing wiring is never silent. */
  jobs?: JobQueue | undefined;
}

/**
 * Sends `nudge.materialize` for each user whose settings `changes` moved: a new settings row, or a change of the zone,
 * the city, the religious switch, the work days or the prayer settings. In the command's transaction: the job commits
 * with the change, or neither does.
 */
export async function sendNudgeMaterialize(
  changes: readonly Change[],
  { tx, tenantId, jobs }: NudgeClockContext,
): Promise<void> {
  const moved = changes
    .filter(
      ({ entity_type, before, after }) =>
        entity_type === 'user_settings' &&
        nudgeClockMoved(before as NudgeClockRow | null, after as NudgeClockRow),
    )
    .map(({ entity_id }) => entity_id);
  if (moved.length === 0) return;
  if (!jobs) throw new Error(`${NUDGE_MATERIALIZE} needs a job queue`);
  // A change holds only the columns it wrote: the user is read from the row.
  const rows = await tx
    .selectDistinct({ user_id: user_settings.user_id })
    .from(user_settings)
    .where(inArray(user_settings.id, [...new Set(moved)]));
  for (const userId of rows.map(({ user_id }) => user_id).sort()) {
    const data: NudgeMaterializeJob = { tenant_id: tenantId, user_id: userId };
    await jobs.send(tx, { name: NUDGE_MATERIALIZE, data: { ...data }, singletonKey: userId });
  }
}
