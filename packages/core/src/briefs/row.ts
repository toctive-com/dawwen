// SPDX-License-Identifier: AGPL-3.0-only
// What holds for a row of `briefs` (02-architecture §2.7, E5 F5.2), on a device and in Postgres. Pure, so that the device
// rows of `sync/rows.ts` and the command share it without importing each other.

/**
 * The most a device may report as heard, in milliseconds: an hour. A brief is about two minutes and never longer than
 * 2:30 (F5.2 AC 3), but a replay at a slower speed and resumed playback add up; an hour keeps a broken counter out.
 */
export const BRIEF_LISTENED_MAX = 3_600_000;

/**
 * Whether a brief's row holds together, as the CHECKs of `briefs` (packages/db) say, in their order: a brief that
 * nobody played has heard nothing, and a `ready` brief has its audio.
 */
export const briefHolds = (row: {
  status: string;
  audio_object_key: string | null;
  played_at: string | null;
  listened_ms: number;
}): boolean =>
  (row.played_at !== null || row.listened_ms === 0) &&
  (row.status !== 'ready' || row.audio_object_key !== null);
