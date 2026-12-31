// SPDX-License-Identifier: AGPL-3.0-only
// What the resolver may know (F2.4 Behavior 1): `now` is passed in, never read, so the same spec gives the same answer
// on the server, a phone and in a test. Prayer times and the calendar are functions given by the caller, which keeps
// `adhan` (T2.4-03, `core/time/prayer.ts`) and `calendar_overrides` (T2.4-05, `core/calendar`) out of this file.
import type { z } from 'zod';
import type { calendarOverrideKindSchema, calendarOverrideSourceSchema } from '../enums.js';
import { type GroupSettings, readSettings } from '../settings/groups.js';
import { effectiveWorkWeek, type WorkHours, type WorkWeek } from '../settings/work-week.js';
import { DEFAULT_ZONE, isZone, type LocalDate } from './zone.js';

export type TimePrefs = GroupSettings<'time_prefs'>;

/** The prayer times of one day at the user's city, as instants. */
export interface PrayerTimes {
  fajr: Date;
  sunrise: Date;
  dhuhr: Date;
  asr: Date;
  maghrib: Date;
  isha: Date;
}

/** A day of the Umm al-Qura calendar (SPIKE-09: from the table in `core/calendar/hijri.ts`, never the device). */
export interface HijriDate {
  year: number;
  /** 1–12; 9 is Ramadan. */
  month: number;
  day: number;
}

export interface HijriCalendar {
  toHijri(date: LocalDate): HijriDate;
  /** Null when the table does not reach that month. */
  fromHijri(date: HijriDate): LocalDate | null;
}

/** A row of `calendar_overrides` as the resolver needs it (02 §2.7). */
export interface CalendarDay {
  kind: z.infer<typeof calendarOverrideKindSchema>;
  /** The built-in holiday it is (`HolidayKey` of `core/calendar`), whatever its `name`; null for a day off. */
  key: string | null;
  name: string;
  start: LocalDate;
  /** Inclusive. */
  end: LocalDate;
  source: z.infer<typeof calendarOverrideSourceSchema>;
  /** False until the owner confirms it (F7.2); the explanation then says the date may move. */
  confirmed: boolean;
}

/** `core/calendar` over `calendar_overrides`: rows that touch the days `from`…`to`, a user-shifted row winning. */
export interface CalendarProvider {
  days(from: LocalDate, to: LocalDate): CalendarDay[];
}

export interface ResolveContext {
  /** The moment the phrase was said: `captures.recorded_at`, not the processing time. */
  now: Date;
  /** IANA zone: the workspace's, else the user's. */
  zone: string;
  time_prefs: TimePrefs;
  /** The work week in force for the item, with the workspace override applied (D-097). */
  work_week: WorkWeek;
  prayer_times: (date: LocalDate) => PrayerTimes;
  hijri: HijriCalendar;
  calendar: CalendarProvider;
}

export interface ResolveContextInput {
  now: Date;
  /** Null or missing: `Africa/Cairo`. */
  zone?: string | null;
  /** The stored group; missing fields take their defaults. */
  time_prefs?: unknown;
  workspace?: { work_days: readonly number[] | null; work_hours: WorkHours | null };
  prayer_times: ResolveContext['prayer_times'];
  hijri: HijriCalendar;
  calendar: CalendarProvider;
}

/** Builds the context from stored settings, refusing an unknown zone or an invalid `now`. */
export function resolveContext(input: ResolveContextInput): ResolveContext {
  const zone = input.zone ?? DEFAULT_ZONE;
  if (!isZone(zone)) throw new RangeError(`Unknown time zone: ${zone}`);
  if (Number.isNaN(input.now.getTime())) throw new RangeError('Invalid now');
  const time_prefs = readSettings('time_prefs', input.time_prefs);
  return {
    now: input.now,
    zone,
    time_prefs,
    work_week: effectiveWorkWeek(time_prefs, input.workspace),
    prayer_times: input.prayer_times,
    hijri: input.hijri,
    calendar: input.calendar,
  };
}
