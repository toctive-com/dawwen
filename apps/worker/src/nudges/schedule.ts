// SPDX-License-Identifier: AGPL-3.0-only
// The next due time of a nudge run, in UTC from the user's zone (02-architecture §7.2, E3 F3.7 Behavior 2).
import { addDays, DEFAULT_ZONE, fromLocal, isZone, localDateOf } from '@dawwen/core';
import { schema, type Transaction } from '@dawwen/db';
import { eq } from 'drizzle-orm';
import type { NudgeSchedule } from './trigger.js';

const MINUTE = 60_000;

/**
 * The first due time of `schedule` strictly after `after`. A daily time that the clocks skip in spring moves to the first
 * minute after the gap, and one they repeat in autumn is taken once, the first time (`fromLocal`).
 */
export function nextRunAt(schedule: NudgeSchedule, after: Date, zone: string): Date {
  if (schedule.kind === 'interval') {
    const step = schedule.minutes * MINUTE;
    return new Date((Math.floor(after.getTime() / step) + 1) * step);
  }
  const [hour = 0, minute = 0] = schedule.at.split(':').map(Number);
  const today = localDateOf(after, zone);
  for (const day of [today, addDays(today, 1), addDays(today, 2)]) {
    const { instant } = fromLocal({ ...day, hour, minute }, zone);
    if (instant > after) return instant;
  }
  // Unreachable: a day later is always after `after`, whatever the clocks did.
  throw new Error('No next run within two days');
}

/**
 * The latest due time of `schedule` at or before `at`: the occurrence a run that missed several fires for (§7.2). A daily
 * time the clocks skip counts at the end of the gap, as in `nextRunAt`.
 */
export function lastRunAt(schedule: NudgeSchedule, at: Date, zone: string): Date {
  if (schedule.kind === 'interval') {
    const step = schedule.minutes * MINUTE;
    return new Date(Math.floor(at.getTime() / step) * step);
  }
  const [hour = 0, minute = 0] = schedule.at.split(':').map(Number);
  const today = localDateOf(at, zone);
  for (const day of [today, addDays(today, -1), addDays(today, -2)]) {
    const { instant } = fromLocal({ ...day, hour, minute }, zone);
    if (instant <= at) return instant;
  }
  // Unreachable: a day earlier is always before `at`, whatever the clocks did.
  throw new Error('No last run within two days');
}

/** The user's IANA zone; `Africa/Cairo` when there is none or it is not one the runtime knows. */
export async function userZone(tx: Transaction, userId: string): Promise<string> {
  const [row] = await tx
    .select({ zone: schema.user_settings.timezone })
    .from(schema.user_settings)
    .where(eq(schema.user_settings.user_id, userId))
    .limit(1);
  return row && isZone(row.zone) ? row.zone : DEFAULT_ZONE;
}
