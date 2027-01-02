// SPDX-License-Identifier: AGPL-3.0-only
// The brief of a day as the device holds it (02-architecture §2.7, §2.13: the owner's last 30 days).
import type { BriefStatus } from '@dawwen/core';
import { isoDate, localDateOf } from '@dawwen/core/zone';

/** One row per user and day; a device holds only its user's briefs. */
export const BRIEF_QUERY =
  'SELECT id, date, locale, script, duration_ms, status, audio_object_key, listened_ms ' +
  'FROM briefs WHERE date = ? LIMIT 1';

export interface BriefRow {
  id: string;
  date: string;
  locale: string;
  /** JSON text on the device. */
  script: string | null;
  duration_ms: number | null;
  status: BriefStatus;
  audio_object_key: string | null;
  listened_ms: number | null;
}

/** The script of the row: JSON text on the device, which the player reads with `briefTimeline` of core. */
export function scriptOf(row: Pick<BriefRow, 'script'>): unknown {
  if (row.script === null) return null;
  try {
    return JSON.parse(row.script) as unknown;
  } catch {
    return null;
  }
}

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * The day of a link `dawwen://brief/:date`: a `YYYY-MM-DD`, or `today` in the owner's time zone (E4 F4.7 route map).
 * `undefined` for anything else.
 */
export function briefDayOf(param: string | undefined, now: Date, zone: string): string | undefined {
  if (param === 'today') return isoDate(localDateOf(now, zone));
  return param !== undefined && DAY.test(param) ? param : undefined;
}
