// SPDX-License-Identifier: AGPL-3.0-only
// Prayer anchors (F5.6 Behavior 3, T5.6-03): «بعد العصر بربع ساعة», «قبل المغرب». One shape for
// `reminders.rule='prayer_anchor'` (F4.3), `plan_entries.anchor`, `habits.anchor` (F7.3) and the F2.4 resolver's
// prayer parts of the day, and one function that turns it into an instant.
//
// Pure: the prayer times and the moment of asking are passed in, never read. The times come from
// `core/time/prayer.ts` (`prayerTimesAt(location)`) or from `ResolveContext.prayer_times`, so the city (D-042) and the
// method are the caller's.
import { z } from 'zod';

import { type Prayer, prayerSchema } from '../enums.js';
import type { GroupSettings } from '../settings/groups.js';
import type { PrayerTimes } from './context.js';
import type { PartOfDay } from './when-spec.js';
import { addDays, type LocalDate, localDateOf } from './zone.js';

export const anchorRelationSchema = z.enum(['after', 'before']);
export type AnchorRelation = z.infer<typeof anchorRelationSchema>;

/**
 * The most minutes an anchor may sit away from its prayer: half a day, enough for «قبل الفجر بأربع ساعات» and far
 * enough that an anchor stays nearer its own day than the next one.
 */
export const MAX_ANCHOR_OFFSET_MIN = 720;

/** F5.6 Behavior 3: «قبل X» is 30 min before the adhan of X. */
export const DEFAULT_BEFORE_PRAYER_MIN = 30;

/**
 * F5.6 Behavior 3: a prayer of the day, and minutes after or before its adhan. `offset_min` is never negative; the
 * relation gives the side. A spec at the adhan itself is `{relation: 'after', offset_min: 0}`.
 */
export const anchorSpecSchema = z
  .object({
    prayer: prayerSchema,
    relation: anchorRelationSchema,
    offset_min: z.number().int().min(0).max(MAX_ANCHOR_OFFSET_MIN),
  })
  .strict();
export type AnchorSpec = z.infer<typeof anchorSpecSchema>;

/** The prayer times of a day at the user's city: `prayerTimesAt(location)` or `ResolveContext.prayer_times`. */
export type PrayerTimesOf = (date: LocalDate) => PrayerTimes;

/** `religious_prefs.prayer_buffer_min` (02 §2.14.2): minutes kept free after each adhan, 15 each by default. */
export type PrayerBuffers = GroupSettings<'religious_prefs'>['prayer_buffer_min'];

const DEFAULT_BUFFER_MIN = 15;
const MINUTE = 60_000;

/** Throws a `RangeError` naming the problems when `spec` is not an `AnchorSpec`. */
export function assertAnchorSpec(spec: AnchorSpec): AnchorSpec {
  const parsed = anchorSpecSchema.safeParse(spec);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      ({ path, message }) => `${path.join('.')}: ${message}`,
    );
    throw new RangeError(`Not an anchor: ${problems.join('; ')}`);
  }
  return parsed.data;
}

/**
 * The default anchor of «بعد X» and «قبل X» (F5.6 Behavior 3): after X by the user's buffer for X
 * (`religious_prefs.prayer_buffer_min`, 15 when not given), before X by 30 min.
 */
export function defaultAnchor(
  prayer: Prayer,
  relation: AnchorRelation,
  buffers?: Partial<PrayerBuffers>,
): AnchorSpec {
  const offset_min =
    relation === 'before' ? DEFAULT_BEFORE_PRAYER_MIN : (buffers?.[prayer] ?? DEFAULT_BUFFER_MIN);
  return assertAnchorSpec({ prayer, relation, offset_min });
}

const PRAYER_OF_PART: Partial<Record<PartOfDay, readonly [Prayer, AnchorRelation | 'at']>> = {
  fajr: ['fajr', 'at'],
  dhuhr: ['dhuhr', 'at'],
  asr: ['asr', 'at'],
  maghrib: ['maghrib', 'at'],
  isha: ['isha', 'at'],
  before_fajr: ['fajr', 'before'],
  before_dhuhr: ['dhuhr', 'before'],
  before_asr: ['asr', 'before'],
  before_maghrib: ['maghrib', 'before'],
  before_isha: ['isha', 'before'],
  after_fajr: ['fajr', 'after'],
  after_dhuhr: ['dhuhr', 'after'],
  after_asr: ['asr', 'after'],
  after_maghrib: ['maghrib', 'after'],
  after_isha: ['isha', 'after'],
};

/**
 * The anchor a reminder, habit or plan entry stores for a prayer part of the day the F2.4 resolver read («بعد الضهر»
 * → `after_dhuhr`), with the F5.6 default offsets. Null for the parts that are not one of the five prayers: clock
 * parts («الصبح», «بالليل»), Jumu'ah (a Friday only) and the Ramadan parts (suhoor, iftar, taraweeh; E7 F7.2 anchors).
 */
export function anchorForPart(
  part: PartOfDay,
  buffers?: Partial<PrayerBuffers>,
): AnchorSpec | null {
  const entry = PRAYER_OF_PART[part];
  if (!entry) return null;
  const [prayer, relation] = entry;
  return relation === 'at'
    ? { prayer, relation: 'after', offset_min: 0 }
    : defaultAnchor(prayer, relation, buffers);
}

/** Minutes from the adhan, negative before it: the signed `offset_min` of `reminders` and `habits.anchor_offset_min`. */
export function signedOffset({ relation, offset_min }: AnchorSpec): number {
  return relation === 'before' ? -offset_min : offset_min;
}

/** The spec of the stored columns: `reminders.anchor` + `offset_min`, `habits.anchor` + `anchor_offset_min`. */
export function anchorFromColumns(prayer: Prayer, offsetMin: number): AnchorSpec {
  return assertAnchorSpec({
    prayer,
    relation: offsetMin < 0 ? 'before' : 'after',
    offset_min: Math.abs(offsetMin),
  });
}

/** The stored columns of a spec: the inverse of `anchorFromColumns`. */
export function anchorToColumns(spec: AnchorSpec): { anchor: Prayer; offset_min: number } {
  const { prayer } = assertAnchorSpec(spec);
  return { anchor: prayer, offset_min: signedOffset(spec) };
}

/**
 * The instant `spec` names on `date`: the adhan of its prayer on that day, moved by its offset. `date` is the calendar
 * day of the prayer; with `day_rollover = fajr` (D-037) it is also the user-day the five prayers belong to, since a
 * user-day opens at its own Fajr (so «قبل الفجر» of `date` falls in the night of the day before).
 *
 * The prayer times are instants and the offset is elapsed time, so the answer is right on the days the clocks move
 * (F5.6 edge case): an anchor that lands in the hour Cairo repeats in October is the elapsed minute after the adhan,
 * and none can land in the hour it skips in April, because no instant does.
 */
export function anchorToInstant(
  date: LocalDate,
  spec: AnchorSpec,
  prayerTimes: PrayerTimesOf,
): Date {
  const valid = assertAnchorSpec(spec);
  const adhan = prayerTimes(date)[valid.prayer];
  return new Date(adhan.getTime() + signedOffset(valid) * MINUTE);
}

/**
 * The first instant `spec` names at or after `now` in `zone`: today's when it has not passed, else the next day's
 * (F5.6 edge case: «بعد الضهر» said after Asr is tomorrow's). This is how a daily anchored reminder or habit finds its
 * next fire time. `now` is the caller's, never the clock's.
 */
export function nextAnchorInstant(
  now: Date,
  spec: AnchorSpec,
  zone: string,
  prayerTimes: PrayerTimesOf,
): { date: LocalDate; instant: Date } {
  if (Number.isNaN(now.getTime())) throw new RangeError('Invalid now');
  const today = localDateOf(now, zone);
  // An offset of up to 12 hours can put yesterday's anchor after now (late «بعد العشا») or tomorrow's before the end
  // of today (an early «قبل الفجر»), so the search starts a day back. Anchors move forward a day at a time, so one of
  // the next three days is late enough unless the prayer times are wrong.
  for (let days = -1; days <= 2; days += 1) {
    const date = addDays(today, days);
    const instant = anchorToInstant(date, spec, prayerTimes);
    if (instant.getTime() >= now.getTime()) return { date, instant };
  }
  throw new RangeError(
    `No ${spec.prayer} anchor after ${now.toISOString()}: check the prayer times`,
  );
}
