// SPDX-License-Identifier: AGPL-3.0-only
// What holds for a row of `briefs` (02-architecture §2.7, E5 F5.2), on a device and in Postgres. Pure, so that the device
// rows of `sync/rows.ts` and the command share it without importing each other.

/**
 * The most a device may report as heard, in milliseconds: an hour. A brief is about two minutes and never longer than
 * 2:30 (F5.2 AC 3), but a replay at a slower speed and resumed playback add up; an hour keeps a broken counter out.
 */
export const BRIEF_LISTENED_MAX = 3_600_000;

const DAY_MS = 86_400_000;

/**
 * The earliest moment a brief of `date` can have been played: the UTC midnight before its day. Its day starts at the
 * earliest at UTC−14 h in the owner's zone, and the worker makes it at most a few hours before, so nobody can hear it
 * earlier. A device whose clock was reset (to 1970, or a year back) would otherwise set the earliest `played_at` for
 * good. It depends only on the row, so every Repo computes the same moment.
 */
export const briefPlayedFloor = (date: string): string =>
  new Date(Date.parse(`${date}T00:00:00.000Z`) - DAY_MS).toISOString();

/**
 * Whether a brief's row holds together, as the CHECKs of `briefs` (packages/db) say, in their order: a brief that
 * nobody played has heard nothing, a `ready` brief has its audio, and nobody played it before its floor.
 */
export const briefHolds = (row: {
  date: string;
  status: string;
  audio_object_key: string | null;
  played_at: string | null;
  listened_ms: number;
}): boolean =>
  (row.played_at !== null || row.listened_ms === 0) &&
  (row.status !== 'ready' || row.audio_object_key !== null) &&
  (row.played_at === null || Date.parse(row.played_at) >= Date.parse(briefPlayedFloor(row.date)));
