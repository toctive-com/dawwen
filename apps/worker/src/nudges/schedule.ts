// SPDX-License-Identifier: AGPL-3.0-only
// What the times of a user's nudge runs are computed from, read in the user's tenant (02-architecture §7.2, E3 F3.7
// Behavior 2). The arithmetic itself is `core/notifications/nudge-schedule.ts`, shared with the API's change check.
import { type NudgeClock, nudgeClockOf } from '@dawwen/core';
import { schema, type Transaction } from '@dawwen/db';
import { eq } from 'drizzle-orm';

/** The clock of a user: zone, work days and prayer holds; the defaults (Cairo, every day, none) without settings. */
export async function userClock(tx: Transaction, userId: string): Promise<NudgeClock> {
  const s = schema.user_settings;
  const [row] = await tx
    .select({
      timezone: s.timezone,
      time_prefs: s.time_prefs,
      religious_prefs: s.religious_prefs,
      religious_features_enabled: s.religious_features_enabled,
      location_city: s.location_city,
      location_lat: s.location_lat,
      location_lng: s.location_lng,
    })
    .from(s)
    .where(eq(s.user_id, userId))
    .limit(1);
  return nudgeClockOf(row);
}

/** The user's IANA zone; `Africa/Cairo` when there is none or it is not one the runtime knows. */
export async function userZone(tx: Transaction, userId: string): Promise<string> {
  return (await userClock(tx, userId)).zone;
}
