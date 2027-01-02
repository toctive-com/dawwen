// SPDX-License-Identifier: AGPL-3.0-only
// Table tests of the relative day, week and month rules (T2.4-02). Each title starts with its F2.4 row id.
// The reference week, Saturday-first (D-036): Sat 2027-01-09 … Fri 2027-01-15; next week Sat 01-16 … Fri 01-22.
import { describe, expect, test } from 'vitest';
import {
  type CalendarProvider,
  type HijriCalendar,
  type PrayerTimes,
  resolveContext,
  type ResolveContextInput,
} from './context.js';
import { prayerTimes, prayerTimesAt } from './prayer.js';
import { resolveRelative, userDay, weekStartOf } from './relative.js';
import {
  type Resolution,
  type ResolvedValue,
  type ResolveResult,
  resolveEgyptianExpression,
} from './resolve.js';
import type { WhenPoint, WhenSpec } from './when-spec.js';
import { fromLocal, type LocalDate, toLocal } from './zone.js';

const unused = (name: string) => () => {
  throw new Error(`${name} was not expected`);
};
const hijri: HijriCalendar = { toHijri: unused('toHijri'), fromHijri: unused('fromHijri') };
const calendar: CalendarProvider = { days: unused('calendar') };

/** Fajr at 04:50 Cairo time every day (F2.4 AC5a's example), the other prayers unused. */
const fajrAt0450 = (date: LocalDate): PrayerTimes => {
  const fajr = fromLocal({ ...date, hour: 4, minute: 50 }, 'Africa/Cairo').instant;
  return { fajr, sunrise: fajr, dhuhr: fajr, asr: fajr, maghrib: fajr, isha: fajr };
};

const context = (now: string, fields: Partial<ResolveContextInput> = {}) =>
  resolveContext({ now: new Date(now), prayer_times: fajrAt0450, hijri, calendar, ...fields });

const point = (fields: Partial<WhenPoint>): WhenPoint => ({
  raw: 'x',
  anchor: 'none',
  weekday: null,
  qualifier: null,
  week_part: null,
  month_part: null,
  date: null,
  hijri_event: null,
  offset: null,
  part_of_day: null,
  time: null,
  ...fields,
});

const spec = (fields: Partial<WhenSpec>): WhenSpec => ({
  ...point(fields),
  v: 1,
  role: 'due',
  relation: 'on',
  range_end: null,
  recurrence: null,
  fuzzy: null,
  ambiguity_hint: 'none',
  ...fields,
});

const ok = (result: ResolveResult): Resolution => {
  if (!result.ok) throw new Error(`not resolved: ${JSON.stringify(result)}`);
  return result.resolution;
};
const resolve = (fields: Partial<WhenSpec>, ctx: ReturnType<typeof context>) =>
  ok(resolveEgyptianExpression(spec(fields), ctx));

const date = (value: string): ResolvedValue => ({ kind: 'date', date: value });
const instant = (value: string): ResolvedValue => ({
  kind: 'instant',
  at: new Date(value).toISOString(),
});
const range = (start: string, end: string): ResolvedValue => ({ kind: 'range', start, end });

const offset = (fields: Partial<NonNullable<WhenSpec['offset']>>) => ({
  minutes: 0,
  hours: 0,
  days: 0,
  weeks: 0,
  months: 0,
  ...fields,
});
const clock = (hour: number, minute = 0, kind: '12h_spoken' | '24h' = '12h_spoken') => ({
  hour,
  minute,
  clock: kind,
});

const SUN = '2027-01-10T10:00:00+02:00';
const TUE = '2027-01-12T10:00:00+02:00';
const WED = '2027-01-13T10:00:00+02:00';
const WED_0130 = '2027-01-13T01:30:00+02:00';

interface Row {
  title: string;
  now: string;
  spec: Partial<WhenSpec>;
  settings?: Partial<ResolveContextInput>;
  expected: Partial<Resolution>;
}

const rows: Row[] = [
  // R01: day words, from the user-day.
  {
    title: 'R01 «النهارده» in the day is today',
    now: SUN,
    spec: { raw: 'النهارده', anchor: 'today' },
    expected: { value: date('2027-01-10'), precision: 'day', rule: 'R01', rollover_applied: false },
  },
  {
    title: 'R01 «بكرة» is the next day',
    now: SUN,
    spec: { raw: 'بكرة', anchor: 'tomorrow' },
    expected: { value: date('2027-01-11'), precision: 'day', rule: 'R01', rollover_applied: false },
  },
  {
    title: 'R01 «بعد بكرة» is two days on',
    now: SUN,
    spec: { raw: 'بعد بكرة', anchor: 'day_after_tomorrow' },
    expected: { value: date('2027-01-12'), rule: 'R01' },
  },
  {
    title: 'R01 «امبارح» is the day before, for a time log',
    now: SUN,
    spec: { raw: 'امبارح', anchor: 'yesterday', role: 'log' },
    expected: { value: date('2027-01-09'), rule: 'R01' },
  },
  {
    title: '[F2.4-AC5] R01 «بكرة» before Fajr is the calendar date of recording, and says so',
    now: WED_0130,
    spec: { raw: 'بكرة', anchor: 'tomorrow' },
    expected: { value: date('2027-01-13'), rule: 'R01', rollover_applied: true },
  },
  {
    title: 'R01 «بكرة» before midnight-rollover is the next calendar date',
    now: WED_0130,
    spec: { raw: 'بكرة', anchor: 'tomorrow' },
    settings: { time_prefs: { day_rollover: 'midnight' }, prayer_times: unused('prayer_times') },
    expected: { value: date('2027-01-14'), rollover_applied: false },
  },
  {
    title: 'R01 «بعد بكرة» before Fajr counts from the running user-day',
    now: WED_0130,
    spec: { raw: 'بعد بكرة', anchor: 'day_after_tomorrow' },
    expected: { value: date('2027-01-14'), rollover_applied: true },
  },
  {
    title: 'R01 «بكرة» after Fajr is the next calendar date',
    now: '2027-01-13T04:50:00+02:00',
    spec: { raw: 'بكرة', anchor: 'tomorrow' },
    expected: { value: date('2027-01-14'), rollover_applied: false },
  },
  {
    title:
      '[F2.4-AC5a] R01 a date-only «النهارده» before Fajr is due when the user-day ends, at Fajr',
    now: WED_0130,
    spec: { raw: 'النهارده', anchor: 'today' },
    expected: {
      value: instant('2027-01-13T04:50:00+02:00'),
      precision: 'day',
      rule: 'R01',
      rollover_applied: true,
    },
  },
  {
    title:
      '[F2.4-AC5a] R01 a date-only «النهارده» after midnight with the midnight rollover is that date',
    now: WED_0130,
    spec: { raw: 'النهارده', anchor: 'today' },
    settings: { time_prefs: { day_rollover: 'midnight' }, prayer_times: unused('prayer_times') },
    expected: { value: date('2027-01-13'), precision: 'day', rollover_applied: false },
  },
  {
    title: 'R01 «لحد النهارده» before Fajr is also due at Fajr',
    now: WED_0130,
    spec: { raw: 'لحد النهارده', anchor: 'today', relation: 'by' },
    expected: { value: instant('2027-01-13T04:50:00+02:00'), rollover_applied: true },
  },
  {
    title: 'R01 a time log «النهارده» before Fajr is the running user-day',
    now: WED_0130,
    spec: { raw: 'النهارده', anchor: 'today', role: 'log' },
    expected: { value: date('2027-01-12'), rollover_applied: true },
  },
  {
    title: 'R01 «النهارده الساعة 11» before Fajr is the next 11 the clock shows',
    now: WED_0130,
    spec: { raw: 'النهارده الساعة 11', anchor: 'today', time: clock(11) },
    expected: {
      value: instant('2027-01-13T11:00:00+02:00'),
      precision: 'exact',
      rule: 'R01',
      rollover_applied: false,
      ambiguity: null,
    },
  },
  {
    title: 'R01 «بكرة الساعة 5» is 17:00 the next day (R03 inside the day)',
    now: SUN,
    spec: { raw: 'بكرة الساعة 5', anchor: 'tomorrow', time: clock(5) },
    expected: { value: instant('2027-01-11T17:00:00+02:00'), precision: 'exact', rule: 'R01' },
  },
  {
    title: 'R01 «النهارده الساعة 9» at 10:00 is 21:00, the reading that has not passed',
    now: SUN,
    spec: { raw: 'النهارده الساعة 9', anchor: 'today', time: clock(9) },
    expected: { value: instant('2027-01-10T21:00:00+02:00'), ambiguity: null },
  },
  {
    title: 'R01 «النهارده 8 الصبح» once passed is tomorrow’s',
    now: SUN,
    spec: { raw: 'النهارده 8 الصبح', anchor: 'today', time: clock(8), part_of_day: 'morning' },
    expected: { value: instant('2027-01-11T08:00:00+02:00') },
  },
  {
    title: 'R01 a time log «النهارده 8 الصبح» keeps the past',
    now: SUN,
    spec: {
      raw: 'النهارده 8 الصبح',
      anchor: 'today',
      time: clock(8),
      part_of_day: 'morning',
      role: 'log',
    },
    expected: { value: instant('2027-01-10T08:00:00+02:00') },
  },
  {
    title: 'R01 an offset in days moves the day: «بعد بكرة بيومين»',
    now: SUN,
    spec: { raw: 'بعد بكرة بيومين', anchor: 'day_after_tomorrow', offset: offset({ days: 2 }) },
    expected: { value: date('2027-01-14') },
  },
  {
    title: 'R01 an offset in hours moves the time: «بكرة الساعة 5 وساعتين»',
    now: SUN,
    spec: {
      raw: 'بكرة الساعة 5 وساعتين',
      anchor: 'tomorrow',
      time: clock(5),
      offset: offset({ hours: 2 }),
    },
    expected: { value: instant('2027-01-11T19:00:00+02:00') },
  },

  // R05: the end of the work hours.
  {
    title: '[F2.4-AC11] R05 «آخر النهار» is 21:00 by default',
    now: SUN,
    spec: { raw: 'آخر النهار', anchor: 'today', part_of_day: 'work_end' },
    expected: { value: instant('2027-01-10T21:00:00+02:00'), precision: 'exact', rule: 'R05' },
  },
  {
    title: '[F2.4-AC13] R05 a workspace with 10:00–18:00 resolves to 18:00',
    now: SUN,
    spec: { raw: 'آخر النهار', anchor: 'today', part_of_day: 'work_end' },
    settings: {
      workspace: {
        work_days: null,
        work_hours: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '10:00', end: '18:00' }],
      },
    },
    expected: { value: instant('2027-01-10T18:00:00+02:00'), rule: 'R05' },
  },
  {
    title: 'R05 without a day word is today’s',
    now: SUN,
    spec: { raw: 'آخر النهار', anchor: 'none', part_of_day: 'work_end' },
    expected: { value: instant('2027-01-10T21:00:00+02:00'), rule: 'R05' },
  },
  {
    title: 'R05 after the work hours is the next day’s',
    now: '2027-01-10T22:00:00+02:00',
    spec: { raw: 'آخر النهار', anchor: 'today', part_of_day: 'work_end' },
    expected: { value: instant('2027-01-11T21:00:00+02:00') },
  },
  {
    title: 'R05 before Fajr is the coming day’s end of work',
    now: WED_0130,
    spec: { raw: 'آخر النهار', anchor: 'today', part_of_day: 'work_end' },
    expected: { value: instant('2027-01-13T21:00:00+02:00'), rollover_applied: false },
  },
  {
    title: 'R05 work hours that end after midnight end on the next date',
    now: SUN,
    spec: { raw: 'آخر النهار', anchor: 'today', part_of_day: 'work_end' },
    settings: {
      time_prefs: { work_hours: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '18:00', end: '02:00' }] },
    },
    expected: { value: instant('2027-01-11T02:00:00+02:00') },
  },
  {
    title: 'R05 «بكرة آخر النهار» uses the hours of that weekday',
    now: SUN,
    spec: { raw: 'بكرة آخر النهار', anchor: 'tomorrow', part_of_day: 'work_end' },
    settings: {
      time_prefs: {
        work_hours: [
          { days: [0], start: '09:00', end: '21:00' },
          { days: [1, 2, 3, 4, 5, 6], start: '09:00', end: '17:00' },
        ],
      },
    },
    expected: { value: instant('2027-01-11T17:00:00+02:00') },
  },
  {
    title:
      'R05 on a day off takes the first hours instead of failing (Behavior 4: never moved silently)',
    now: SUN,
    spec: { raw: 'الجمعة آخر النهار', anchor: 'weekday', weekday: 'fri', part_of_day: 'work_end' },
    settings: {
      time_prefs: {
        work_days: [0, 1, 2, 3, 4],
        work_hours: [{ days: [0, 1, 2, 3, 4], start: '08:00', end: '16:00' }],
      },
    },
    expected: { value: instant('2027-01-15T16:00:00+02:00') },
  },

  // R06: a weekday.
  {
    title: 'R06 «الخميس» is the next Thursday',
    now: SUN,
    spec: { raw: 'الخميس', anchor: 'weekday', weekday: 'thu', qualifier: 'plain' },
    expected: { value: date('2027-01-14'), precision: 'day', rule: 'R06', ambiguity: null },
  },
  {
    title: 'R06 «الخميس ده» is the same Thursday',
    now: SUN,
    spec: { raw: 'الخميس ده', anchor: 'weekday', weekday: 'thu', qualifier: 'this' },
    expected: { value: date('2027-01-14'), rule: 'R06' },
  },
  {
    title: 'R06 a weekday without a qualifier is read as plain',
    now: SUN,
    spec: { raw: 'السبت', anchor: 'weekday', weekday: 'sat' },
    expected: { value: date('2027-01-16'), rule: 'R06' },
  },
  {
    title: 'R06 «الحد» said on Sunday is today',
    now: SUN,
    spec: { raw: 'الحد', anchor: 'weekday', weekday: 'sun', qualifier: 'plain' },
    expected: { value: date('2027-01-10') },
  },
  {
    // The weekday names the day, so 11 keeps its 11:00 reading (as on any other Sunday), which has passed: R06 rolls a
    // week. Tonight's 23:00 is still within 18 h, so it is the other option and F2.9 asks.
    title:
      'R06 «الحد الساعة 11» said Sunday at noon is next Sunday 11:00, asking about tonight 23:00',
    now: '2027-01-10T12:00:00+02:00',
    spec: { raw: 'الحد الساعة 11', anchor: 'weekday', weekday: 'sun', time: clock(11) },
    expected: {
      value: instant('2027-01-17T11:00:00+02:00'),
      rule: 'R06',
      confidence: 0.6,
      ambiguity: {
        options: [
          { key: 'pm', value: instant('2027-01-10T23:00:00+02:00') },
          { key: 'am', value: instant('2027-01-17T11:00:00+02:00') },
        ],
      },
    },
  },
  {
    title: 'R06 «الحد الساعة 11» said Sunday at 11:30 asks the same',
    now: '2027-01-10T11:30:00+02:00',
    spec: { raw: 'الحد الساعة 11', anchor: 'weekday', weekday: 'sun', time: clock(11) },
    expected: {
      value: instant('2027-01-17T11:00:00+02:00'),
      confidence: 0.6,
      ambiguity: {
        options: [
          { key: 'pm', value: instant('2027-01-10T23:00:00+02:00') },
          { key: 'am', value: instant('2027-01-17T11:00:00+02:00') },
        ],
      },
    },
  },
  {
    title: 'R06 «الحد الساعة 11» under `ask`, said Sunday at noon, offers tonight',
    now: '2027-01-10T12:00:00+02:00',
    spec: { raw: 'الحد الساعة 11', anchor: 'weekday', weekday: 'sun', time: clock(11) },
    settings: { time_prefs: { bare_hour_policy: 'ask' } },
    expected: {
      value: instant('2027-01-17T11:00:00+02:00'),
      confidence: 0.6,
      ambiguity: {
        options: [
          { key: 'pm', value: instant('2027-01-10T23:00:00+02:00') },
          { key: 'am', value: instant('2027-01-17T11:00:00+02:00') },
        ],
      },
    },
  },
  {
    title: 'R06 «الحد ده الساعة 11» said Sunday at noon is tonight 23:00, asking about next Sunday',
    now: '2027-01-10T12:00:00+02:00',
    spec: {
      raw: 'الحد ده الساعة 11',
      anchor: 'weekday',
      weekday: 'sun',
      qualifier: 'this',
      time: clock(11),
    },
    expected: {
      value: instant('2027-01-10T23:00:00+02:00'),
      confidence: 0.6,
      ambiguity: {
        options: [
          { key: 'pm', value: instant('2027-01-10T23:00:00+02:00') },
          { key: 'am', value: instant('2027-01-17T11:00:00+02:00') },
        ],
      },
    },
  },
  {
    title: 'R06 «الحد الساعة 11» said Sunday at 23:30 is next Sunday 11:00 with no question',
    now: '2027-01-10T23:30:00+02:00',
    spec: { raw: 'الحد الساعة 11', anchor: 'weekday', weekday: 'sun', time: clock(11) },
    expected: { value: instant('2027-01-17T11:00:00+02:00'), ambiguity: null, confidence: 1 },
  },
  {
    title: 'R06 «الحد الساعة 11» said Sunday at 10:00 is today 11:00, asking about 23:00 (R03)',
    now: SUN,
    spec: { raw: 'الحد الساعة 11', anchor: 'weekday', weekday: 'sun', time: clock(11) },
    expected: {
      value: instant('2027-01-10T11:00:00+02:00'),
      confidence: 0.6,
      ambiguity: {
        options: [
          { key: 'am', value: instant('2027-01-10T11:00:00+02:00') },
          { key: 'pm', value: instant('2027-01-10T23:00:00+02:00') },
        ],
      },
    },
  },
  {
    title:
      'R06 «الحد الساعة 11» with the hour only in the words, said Sunday at noon, is next Sunday',
    now: '2027-01-10T12:00:00+02:00',
    spec: { raw: 'الحد الساعة 11', anchor: 'weekday', weekday: 'sun' },
    expected: { value: instant('2027-01-17T11:00:00+02:00'), confidence: 0.6 },
  },
  {
    title: 'R06 «الحد الساعة 5» said Sunday at noon is 17:00 today (one reading, still ahead)',
    now: '2027-01-10T12:00:00+02:00',
    spec: { raw: 'الحد الساعة 5', anchor: 'weekday', weekday: 'sun', time: clock(5) },
    expected: { value: instant('2027-01-10T17:00:00+02:00') },
  },
  {
    title: 'R06 «الحد الساعة 11 بالليل» said Sunday at noon is 23:00 today (the qualifier wins)',
    now: '2027-01-10T12:00:00+02:00',
    spec: {
      raw: 'الحد الساعة 11 بالليل',
      anchor: 'weekday',
      weekday: 'sun',
      time: clock(11),
      part_of_day: 'night',
    },
    expected: { value: instant('2027-01-10T23:00:00+02:00') },
  },
  {
    title: 'R01 «النهارده الساعة 11» said at noon is still 23:00 today (the next occurrence)',
    now: '2027-01-10T12:00:00+02:00',
    spec: { raw: 'النهارده الساعة 11', anchor: 'today', time: clock(11) },
    expected: { value: instant('2027-01-10T23:00:00+02:00') },
  },
  {
    title:
      'R14 «الحد من 8 لـ10» said Sunday at noon is next Sunday 08:00–10:00, asking about tonight',
    now: '2027-01-10T12:00:00+02:00',
    spec: {
      raw: 'الحد من 8 لـ10',
      role: 'start',
      relation: 'range',
      anchor: 'weekday',
      weekday: 'sun',
      time: clock(8),
      range_end: point({ raw: '', time: clock(10) }),
    },
    expected: {
      value: range('2027-01-17T06:00:00.000Z', '2027-01-17T08:00:00.000Z'),
      confidence: 0.6,
      ambiguity: {
        options: [
          { key: 'pm', value: range('2027-01-10T18:00:00.000Z', '2027-01-10T20:00:00.000Z') },
          { key: 'am', value: range('2027-01-17T06:00:00.000Z', '2027-01-17T08:00:00.000Z') },
        ],
      },
    },
  },
  {
    title:
      'R14 «الحد ده من 8 لـ10» said Sunday at noon is tonight 20:00–22:00, asking about next Sunday',
    now: '2027-01-10T12:00:00+02:00',
    spec: {
      raw: 'الحد ده من 8 لـ10',
      role: 'start',
      relation: 'range',
      anchor: 'weekday',
      weekday: 'sun',
      qualifier: 'this',
      time: clock(8),
      range_end: point({ raw: '', time: clock(10) }),
    },
    expected: {
      value: range('2027-01-10T18:00:00.000Z', '2027-01-10T20:00:00.000Z'),
      confidence: 0.6,
    },
  },
  {
    // «3 أيام» is a count of days: the «الصبح» after it is the time of that day (09:00), not 03:00.
    title: 'R02 «بعد 3 ايام الصبح» is 09:00 three days on, not 03:00',
    now: SUN,
    spec: {
      raw: 'بعد 3 ايام الصبح',
      anchor: 'today',
      part_of_day: 'morning',
      offset: offset({ days: 3 }),
    },
    expected: { value: instant('2027-01-13T09:00:00+02:00') },
  },
  {
    title: 'R06 «الحد 8 الصبح» said Sunday at noon is next Sunday',
    now: '2027-01-10T12:00:00+02:00',
    spec: {
      raw: 'الحد 8 الصبح',
      anchor: 'weekday',
      weekday: 'sun',
      time: clock(8),
      part_of_day: 'morning',
    },
    expected: { value: instant('2027-01-17T08:00:00+02:00'), rule: 'R06' },
  },
  {
    title: 'R06 (role start) «عندي ميتنج الخميس الساعة ١١» is Thursday 11:00',
    now: SUN,
    spec: {
      raw: 'الخميس الساعة ١١',
      role: 'start',
      anchor: 'weekday',
      weekday: 'thu',
      time: clock(11),
    },
    expected: { value: instant('2027-01-14T11:00:00+02:00'), rule: 'R06', ambiguity: null },
  },
  {
    title: 'R06 «الخميس اللي فات» is the Thursday before',
    now: SUN,
    spec: {
      raw: 'الخميس اللي فات',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'last',
      role: 'log',
    },
    expected: { value: date('2027-01-07') },
  },
  {
    title: 'R06 «الحد اللي فات» said on Sunday is a week ago',
    now: SUN,
    spec: {
      raw: 'الحد اللي فات',
      anchor: 'weekday',
      weekday: 'sun',
      qualifier: 'last',
      role: 'log',
    },
    expected: { value: date('2027-01-03') },
  },

  // R07: a weekday with «الجاي».
  {
    title: 'R07 «الخميس الجاي» three or more days ahead is that Thursday',
    now: SUN,
    spec: { raw: 'الخميس الجاي', anchor: 'weekday', weekday: 'thu', qualifier: 'next' },
    expected: { value: date('2027-01-14'), rule: 'R07', confidence: 1, ambiguity: null },
  },
  {
    title: '[F2.4-AC3] R07 «الخميس الجاي» said on Wednesday asks which, defaulting to the later',
    now: WED,
    spec: {
      raw: 'الخميس الجاي',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'next',
      ambiguity_hint: 'near_weekday',
    },
    expected: {
      value: date('2027-01-21'),
      rule: 'R07',
      confidence: 0.5,
      ambiguity: {
        options: [
          { key: 'nearer', value: date('2027-01-14') },
          { key: 'later', value: date('2027-01-21') },
        ],
      },
    },
  },
  {
    title: 'R07 two days ahead is still near',
    now: TUE,
    spec: { raw: 'الخميس الجاي', anchor: 'weekday', weekday: 'thu', qualifier: 'next' },
    expected: { value: date('2027-01-21'), confidence: 0.5 },
  },
  {
    title: 'R07 «الخميس الجاي» said on Thursday is a week away, with no question',
    now: '2027-01-14T10:00:00+02:00',
    spec: { raw: 'الخميس الجاي', anchor: 'weekday', weekday: 'thu', qualifier: 'next' },
    expected: { value: date('2027-01-21'), ambiguity: null },
  },
  {
    title: 'R07 «الخميس اللي بعد الجاي» is a week after the next one',
    now: SUN,
    spec: {
      raw: 'الخميس اللي بعد الجاي',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'after_next',
    },
    expected: { value: date('2027-01-21'), rule: 'R07' },
  },
  {
    title: 'R07 a near «الخميس الجاي الساعة 5» asks which Thursday at 17:00',
    now: WED,
    spec: {
      raw: 'الخميس الجاي الساعة 5',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'next',
      time: clock(5),
    },
    expected: {
      value: instant('2027-01-21T17:00:00+02:00'),
      confidence: 0.5,
      ambiguity: {
        options: [
          { key: 'nearer', value: instant('2027-01-14T17:00:00+02:00') },
          { key: 'later', value: instant('2027-01-21T17:00:00+02:00') },
        ],
      },
    },
  },
  {
    title: 'R07 (R18) «Sunday الجاية» resolves by the same rule',
    now: SUN,
    spec: { raw: 'Sunday الجاية', anchor: 'weekday', weekday: 'sun', qualifier: 'next' },
    expected: { value: date('2027-01-17'), rule: 'R07', ambiguity: null },
  },

  // R08: weeks by `week_start`; a deadline on a week is its last workday.
  {
    title: '[F2.4-AC11] R08 «الأسبوع الجاي» said on a Tuesday is due next week’s Friday (D-098)',
    now: TUE,
    spec: { raw: 'الأسبوع الجاي', anchor: 'week', qualifier: 'next', relation: 'by' },
    expected: { value: date('2027-01-22'), precision: 'week', rule: 'R08' },
  },
  {
    title: 'R08 «الأسبوع الجاي» on (no «لحد») is also due on Friday',
    now: TUE,
    spec: { raw: 'الأسبوع الجاي', anchor: 'week', qualifier: 'next' },
    expected: { value: date('2027-01-22'), precision: 'week', rule: 'R08' },
  },
  {
    title: 'R08 «الأسبوع ده» is due this Friday',
    now: SUN,
    spec: { raw: 'الأسبوع ده', anchor: 'week', qualifier: 'this' },
    expected: { value: date('2027-01-15'), precision: 'week' },
  },
  {
    title: 'R08 said on Saturday, «الأسبوع الجاي» is the week after the one that just began',
    now: '2027-01-16T10:00:00+02:00',
    spec: { raw: 'الأسبوع الجاي', anchor: 'week', qualifier: 'next' },
    expected: { value: date('2027-01-29') },
  },
  {
    title: 'R08 said on Friday, «الأسبوع الجاي» is the next Saturday-to-Friday week',
    now: '2027-01-15T10:00:00+02:00',
    spec: { raw: 'الأسبوع الجاي', anchor: 'week', qualifier: 'next' },
    expected: { value: date('2027-01-22') },
  },
  {
    title: 'R08 with a Sunday week start, next week ends on Saturday',
    now: TUE,
    spec: { raw: 'الأسبوع الجاي', anchor: 'week', qualifier: 'next' },
    settings: { time_prefs: { week_start: 0 } },
    expected: { value: date('2027-01-23') },
  },
  {
    title: 'R08 with a Sunday–Thursday work week, next week is due on its Thursday',
    now: TUE,
    spec: { raw: 'الأسبوع الجاي', anchor: 'week', qualifier: 'next' },
    settings: { time_prefs: { work_days: [0, 1, 2, 3, 4] } },
    expected: { value: date('2027-01-21') },
  },
  {
    title: 'R08 a meeting «الأسبوع الجاي» spans the week',
    now: TUE,
    spec: { raw: 'الأسبوع الجاي', anchor: 'week', qualifier: 'next', role: 'start' },
    expected: { value: range('2027-01-16', '2027-01-22'), precision: 'week' },
  },
  {
    title: 'R08 «الأسبوع اللي بعد الجاي» and «الأسبوع اللي فات»',
    now: TUE,
    spec: { raw: 'الأسبوع اللي بعد الجاي', anchor: 'week', qualifier: 'after_next' },
    expected: { value: date('2027-01-29') },
  },
  {
    title: 'R08 «الأسبوع اللي فات» for a time log spans last week',
    now: TUE,
    spec: { raw: 'الأسبوع اللي فات', anchor: 'week', qualifier: 'last', role: 'log' },
    expected: { value: range('2027-01-02', '2027-01-08') },
  },

  // R09: the last workday of the week.
  {
    title: '[F2.4-AC2] R09 «آخر الأسبوع» said Sunday 10:00 is that Friday, precision week',
    now: SUN,
    spec: { raw: 'آخر الأسبوع', anchor: 'week', qualifier: 'this', week_part: 'end' },
    expected: { value: date('2027-01-15'), precision: 'week', rule: 'R09' },
  },
  {
    title: '[F2.4-AC2] R09 a workspace whose work days exclude Friday ends on Thursday',
    now: SUN,
    spec: { raw: 'آخر الأسبوع', anchor: 'week', qualifier: 'this', week_part: 'end' },
    settings: { workspace: { work_days: [6, 0, 1, 2, 3, 4], work_hours: null } },
    expected: { value: date('2027-01-14'), precision: 'week', rule: 'R09' },
  },
  {
    title: 'R09 said on Friday within work hours is today',
    now: '2027-01-15T20:00:00+02:00',
    spec: { raw: 'آخر الأسبوع', anchor: 'week', qualifier: 'this', week_part: 'end' },
    expected: { value: date('2027-01-15') },
  },
  {
    title: 'R09 said on Friday after work hours is next week’s Friday',
    now: '2027-01-15T21:30:00+02:00',
    spec: { raw: 'آخر الأسبوع', anchor: 'week', qualifier: 'this', week_part: 'end' },
    expected: { value: date('2027-01-22') },
  },
  {
    title: 'R09 work days with gaps (Sat, Mon, Wed): the week ends on Wednesday',
    now: SUN,
    spec: { raw: 'آخر الأسبوع', anchor: 'week', qualifier: 'this', week_part: 'end' },
    settings: { time_prefs: { work_days: [6, 1, 3] } },
    expected: { value: date('2027-01-13') },
  },
  {
    title: 'R09 work days with gaps, said after the last one: next week’s Wednesday',
    now: '2027-01-14T10:00:00+02:00',
    spec: { raw: 'آخر الأسبوع', anchor: 'week', qualifier: 'this', week_part: 'end' },
    settings: { time_prefs: { work_days: [6, 1, 3] } },
    expected: { value: date('2027-01-20') },
  },
  {
    title: 'R09 «آخر الأسبوع الجاي» is next week’s last workday',
    now: '2027-01-15T22:00:00+02:00',
    spec: { raw: 'آخر الأسبوع الجاي', anchor: 'week', qualifier: 'next', week_part: 'end' },
    expected: { value: date('2027-01-22'), rule: 'R09' },
  },

  // R10: the first workday of next week.
  {
    title: 'R10 «أول الأسبوع الجاي» is next Saturday by default',
    now: TUE,
    spec: { raw: 'أول الأسبوع الجاي', anchor: 'week', qualifier: 'next', week_part: 'start' },
    expected: { value: date('2027-01-16'), rule: 'R10', precision: 'week' },
  },
  {
    title: 'R10 work days with gaps (Mon, Wed): next week starts on Monday',
    now: TUE,
    spec: { raw: 'أول الأسبوع الجاي', anchor: 'week', qualifier: 'next', week_part: 'start' },
    settings: { time_prefs: { work_days: [1, 3] } },
    expected: { value: date('2027-01-18') },
  },
  {
    title: 'R10 «أول الأسبوع» said on Saturday is today',
    now: '2027-01-16T10:00:00+02:00',
    spec: { raw: 'أول الأسبوع', anchor: 'week', qualifier: 'this', week_part: 'start' },
    expected: { value: date('2027-01-16') },
  },
  {
    title: 'R10 «أول الأسبوع» said midweek is next week’s first workday',
    now: TUE,
    spec: { raw: 'أول الأسبوع', anchor: 'week', qualifier: 'this', week_part: 'start' },
    expected: { value: date('2027-01-16') },
  },

  // R11: month parts, Gregorian.
  {
    title: 'R11 «آخر الشهر» is the last calendar day',
    now: SUN,
    spec: { raw: 'آخر الشهر', anchor: 'month', qualifier: 'this', month_part: 'end' },
    expected: { value: date('2027-01-31'), precision: 'day', rule: 'R11' },
  },
  {
    title: 'R11 «آخر الشهر» in a leap February is the 29th',
    now: '2028-02-10T10:00:00+02:00',
    spec: { raw: 'آخر الشهر', anchor: 'month', qualifier: 'this', month_part: 'end' },
    expected: { value: date('2028-02-29') },
  },
  {
    title: 'R11 «أول الشهر الجاي» is the 1st of next month',
    now: SUN,
    spec: { raw: 'أول الشهر الجاي', anchor: 'month', qualifier: 'next', month_part: 'start' },
    expected: { value: date('2027-02-01'), rule: 'R11' },
  },
  {
    title: 'R11 «أول الشهر الجاي» in December is in January',
    now: '2026-12-29T10:00:00+02:00',
    spec: { raw: 'أول الشهر الجاي', anchor: 'month', qualifier: 'next', month_part: 'start' },
    expected: { value: date('2027-01-01') },
  },
  {
    title: 'R11 «نص الشهر» is the 15th',
    now: SUN,
    spec: { raw: 'نص الشهر', anchor: 'month', qualifier: 'this', month_part: 'mid' },
    expected: { value: date('2027-01-15') },
  },
  {
    title: 'R11 «نص الشهر» said on the 20th is next month’s 15th',
    now: '2027-01-20T10:00:00+02:00',
    spec: { raw: 'نص الشهر', anchor: 'month', qualifier: 'this', month_part: 'mid' },
    expected: { value: date('2027-02-15') },
  },
  {
    title: 'R11 «أول الشهر» said on the 10th is the 1st of next month',
    now: SUN,
    spec: { raw: 'أول الشهر', anchor: 'month', qualifier: 'this', month_part: 'start' },
    expected: { value: date('2027-02-01') },
  },
  {
    title: 'R11 «الشهر الجاي» as a deadline is its last day, precision month',
    now: SUN,
    spec: { raw: 'الشهر الجاي', anchor: 'month', qualifier: 'next' },
    expected: { value: date('2027-02-28'), precision: 'month', rule: 'R11' },
  },
  {
    title: 'R11 «في الشهر الجاي» for a start spans the month',
    now: SUN,
    spec: { raw: 'الشهر الجاي', anchor: 'month', qualifier: 'next', role: 'start' },
    expected: { value: range('2027-02-01', '2027-02-28'), precision: 'month' },
  },

  // R12: before.
  {
    title: 'R12 «قبل الخميس» is due Wednesday',
    now: SUN,
    spec: {
      raw: 'قبل الخميس',
      relation: 'before',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'plain',
    },
    expected: { value: date('2027-01-13'), precision: 'day', rule: 'R06' },
  },
  {
    title: 'R12 «قبل الأسبوع الجاي» is due the day before it starts',
    now: TUE,
    spec: { raw: 'قبل الأسبوع الجاي', relation: 'before', anchor: 'week', qualifier: 'next' },
    expected: { value: date('2027-01-15'), precision: 'day' },
  },
  {
    title: 'R12 «قبل الخميس الجاي» near it asks between the two Wednesdays',
    now: WED,
    spec: {
      raw: 'قبل الخميس الجاي',
      relation: 'before',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'next',
    },
    expected: {
      value: date('2027-01-20'),
      ambiguity: {
        options: [
          { key: 'nearer', value: date('2027-01-13') },
          { key: 'later', value: date('2027-01-20') },
        ],
      },
    },
  },
  {
    title: 'R12 «قبل بكرة الساعة 5» is the instant itself',
    now: SUN,
    spec: { raw: 'قبل بكرة الساعة 5', relation: 'before', anchor: 'tomorrow', time: clock(5) },
    expected: { value: instant('2027-01-11T17:00:00+02:00') },
  },

  // R13: until, inclusive.
  {
    title: 'R13 «لحد الخميس» is Thursday inclusive',
    now: SUN,
    spec: {
      raw: 'لحد الخميس',
      relation: 'by',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'plain',
    },
    expected: { value: date('2027-01-14'), precision: 'day' },
  },
  {
    title: 'R13 «الشهر ده بالكتير» is the last day of the month',
    now: SUN,
    spec: { raw: 'الشهر ده بالكتير', relation: 'by', anchor: 'month', qualifier: 'this' },
    expected: { value: date('2027-01-31'), precision: 'month' },
  },
  {
    title: 'R13 «بعد الخميس» is the day after it',
    now: SUN,
    spec: {
      raw: 'بعد الخميس',
      relation: 'after',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'plain',
    },
    expected: { value: date('2027-01-15'), precision: 'day' },
  },

  // R14: ranges.
  {
    title: 'R14 «من الحد للخميس» said on Tuesday is next Sunday to Thursday',
    now: TUE,
    spec: {
      raw: 'من الحد للخميس',
      relation: 'range',
      role: 'start',
      anchor: 'weekday',
      weekday: 'sun',
      range_end: point({ raw: 'الخميس', anchor: 'weekday', weekday: 'thu' }),
    },
    expected: { value: range('2027-01-17', '2027-01-21'), precision: 'day', rule: 'R14' },
  },
  {
    title: 'R14 «من الحد للخميس» said on Sunday starts today',
    now: SUN,
    spec: {
      raw: 'من الحد للخميس',
      relation: 'range',
      anchor: 'weekday',
      weekday: 'sun',
      range_end: point({ raw: 'الخميس', anchor: 'weekday', weekday: 'thu' }),
    },
    expected: { value: range('2027-01-10', '2027-01-14') },
  },
  {
    title: 'R14 «من الخميس للحد» crosses the week end',
    now: SUN,
    spec: {
      raw: 'من الخميس للحد',
      relation: 'range',
      anchor: 'weekday',
      weekday: 'thu',
      range_end: point({ raw: 'الحد', anchor: 'weekday', weekday: 'sun' }),
    },
    expected: { value: range('2027-01-14', '2027-01-17') },
  },
  {
    title: 'R14 «من النهارده لآخر الشهر»',
    now: SUN,
    spec: {
      raw: 'من النهارده لآخر الشهر',
      relation: 'range',
      anchor: 'today',
      range_end: point({ raw: 'آخر الشهر', anchor: 'month', qualifier: 'this', month_part: 'end' }),
    },
    expected: { value: range('2027-01-10', '2027-01-31') },
  },
  {
    title: 'R14 «الأسبوع الجاي كله» is the whole week',
    now: TUE,
    spec: { raw: 'الأسبوع الجاي كله', relation: 'range', anchor: 'week', qualifier: 'next' },
    expected: { value: range('2027-01-16', '2027-01-22'), precision: 'week', rule: 'R14' },
  },
  {
    title: 'R14 (role log) «قعدت من ٣ لـ٥» today is 15:00–17:00',
    now: '2027-01-10T18:00:00+02:00',
    spec: {
      raw: 'من ٣ لـ٥',
      role: 'log',
      relation: 'range',
      anchor: 'today',
      time: clock(3),
      range_end: point({ raw: '', anchor: 'today', time: clock(5) }),
    },
    expected: {
      value: range('2027-01-10T13:00:00.000Z', '2027-01-10T15:00:00.000Z'),
      precision: 'exact',
      rule: 'R14',
    },
  },
  {
    title: 'R14 «بكرة من 11 لـ1» ends at 13:00 the same day',
    now: SUN,
    spec: {
      raw: 'بكرة من 11 لـ1',
      role: 'start',
      relation: 'range',
      anchor: 'tomorrow',
      time: clock(11),
      range_end: point({ raw: '', time: clock(1) }),
    },
    expected: { value: range('2027-01-11T09:00:00.000Z', '2027-01-11T11:00:00.000Z') },
  },
  {
    title: 'R14 «بكرة من 10 بالليل لـ2» ends after midnight',
    now: SUN,
    spec: {
      raw: 'بكرة من 10 بالليل لـ2',
      role: 'start',
      relation: 'range',
      anchor: 'tomorrow',
      time: clock(10),
      part_of_day: 'night',
      range_end: point({ raw: '', time: clock(2), part_of_day: 'night' }),
    },
    expected: { value: range('2027-01-11T20:00:00.000Z', '2027-01-12T00:00:00.000Z') },
  },
  {
    title: 'R14 «من بكرة الساعة 10 لآخر النهار» ends with the work hours',
    now: SUN,
    spec: {
      raw: 'من بكرة الساعة 10 لآخر النهار',
      role: 'start',
      relation: 'range',
      anchor: 'tomorrow',
      time: clock(10, 0, '24h'),
      range_end: point({ raw: 'آخر النهار', part_of_day: 'work_end' }),
    },
    expected: { value: range('2027-01-11T08:00:00.000Z', '2027-01-11T19:00:00.000Z') },
  },
  {
    title: 'R14 a range from a near «الخميس الجاي» asks which week',
    now: WED,
    spec: {
      raw: 'من الخميس الجاي للحد',
      relation: 'range',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'next',
      range_end: point({ raw: 'الحد', anchor: 'weekday', weekday: 'sun' }),
    },
    expected: {
      value: range('2027-01-21', '2027-01-24'),
      ambiguity: {
        options: [
          { key: 'nearer', value: range('2027-01-14', '2027-01-17') },
          { key: 'later', value: range('2027-01-21', '2027-01-24') },
        ],
      },
    },
  },
];

describe('relative day, week and month rules (T2.4-02)', () => {
  test.each(rows)('$title', ({ now, spec: fields, settings, expected }) => {
    expect(resolve(fields, context(now, settings))).toMatchObject(expected);
  });

  test('every row id of T2.4-02 has a table test', () => {
    const ids = new Set(rows.map(({ title }) => /\bR\d\d\b/.exec(title)?.[0]));
    for (const id of [
      'R01',
      'R05',
      'R06',
      'R07',
      'R08',
      'R09',
      'R10',
      'R11',
      'R12',
      'R13',
      'R14',
    ]) {
      expect(ids).toContain(id);
    }
  });
});

describe('R03 inside a day', () => {
  test('R01 «بكرة الساعة 8» at 23:00 is 08:00, the nearer reading, without a question', () => {
    const resolution = resolve(
      { raw: 'بكرة الساعة 8', anchor: 'tomorrow', time: clock(8) },
      context('2027-01-10T23:00:00+02:00'),
    );
    expect(resolution.value).toEqual(instant('2027-01-11T08:00:00+02:00'));
    expect(resolution.ambiguity).toBeNull();
  });

  test('R01 under `ask`, «بكرة الساعة 8» asks morning or evening', () => {
    const resolution = resolve(
      { raw: 'بكرة الساعة 8', anchor: 'tomorrow', time: clock(8) },
      context('2027-01-10T23:00:00+02:00', { time_prefs: { bare_hour_policy: 'ask' } }),
    );
    expect(resolution).toMatchObject({
      value: instant('2027-01-11T08:00:00+02:00'),
      confidence: 0.6,
      ambiguity: {
        options: [
          { key: 'am', value: instant('2027-01-11T08:00:00+02:00') },
          { key: 'pm', value: instant('2027-01-11T20:00:00+02:00') },
        ],
      },
    });
  });

  test('R01 «النهارده الساعة 9» at 05:00 has both readings within 18 h and asks', () => {
    const resolution = resolve(
      { raw: 'النهارده الساعة 9', anchor: 'today', time: clock(9) },
      context('2027-01-10T05:00:00+02:00'),
    );
    expect(resolution.value).toEqual(instant('2027-01-10T09:00:00+02:00'));
    expect(resolution.ambiguity?.options.map(({ key }) => key)).toEqual(['am', 'pm']);
  });
});

describe('the Fajr rollover with real prayer times (D-037)', () => {
  const cairo = { prayer_times: prayerTimesAt() };

  test('[F2.4-AC5] «بكرة» a few minutes before the Cairo Fajr is the same calendar date', () => {
    const fajr = prayerTimes({ year: 2027, month: 1, day: 13 }).fajr;
    const before = new Date(fajr.getTime() - 5 * 60_000).toISOString();
    const after = new Date(fajr.getTime() + 60_000).toISOString();
    const tomorrow = { raw: 'بكرة', anchor: 'tomorrow' } as const;
    expect(resolve(tomorrow, context(before, cairo))).toMatchObject({
      value: date('2027-01-13'),
      rollover_applied: true,
    });
    expect(resolve(tomorrow, context(after, cairo))).toMatchObject({
      value: date('2027-01-14'),
      rollover_applied: false,
    });
  });

  test('the user-day helper: the running day and when it ends', () => {
    const ctx = context(WED_0130);
    expect(userDay(ctx)).toEqual({
      date: { year: 2027, month: 1, day: 12 },
      calendar: { year: 2027, month: 1, day: 13 },
      rollover: new Date('2027-01-13T04:50:00+02:00'),
    });
    // In the afternoon the prayer times are not read.
    const afternoon = context('2027-01-13T15:00:00+02:00', {
      prayer_times: unused('prayer_times'),
    });
    expect(userDay(afternoon).rollover).toBeNull();
  });

  test('weeks start on `week_start`', () => {
    const tuesday = { year: 2027, month: 1, day: 12 };
    expect(weekStartOf(tuesday, 6)).toEqual({ year: 2027, month: 1, day: 9 });
    expect(weekStartOf(tuesday, 0)).toEqual({ year: 2027, month: 1, day: 10 });
    expect(weekStartOf(tuesday, 2)).toEqual(tuesday);
  });
});

describe('Egypt’s clock changes (F2.4 Behavior 5)', () => {
  // 2026: summer time from Friday 24 April 00:00 (→ 01:00) to the end of Thursday 29 October (24:00 → 23:00).
  test('R01 «بكرة 00:30» into the spring gap moves to 01:00 summer time and says so', () => {
    const resolution = resolve(
      { raw: 'بكرة 00:30', anchor: 'tomorrow', time: clock(0, 30, '24h') },
      context('2026-04-23T10:00:00+02:00'),
    );
    expect(resolution.value).toEqual(instant('2026-04-24T01:00:00+03:00'));
    expect(resolution.dst_shift).toBe('skipped');
  });

  test('R06 «الخميس 23:30» in the repeated autumn hour takes the first one', () => {
    const resolution = resolve(
      { raw: 'الخميس 23:30', anchor: 'weekday', weekday: 'thu', time: clock(23, 30, '24h') },
      context('2026-10-26T10:00:00+03:00'),
    );
    expect(resolution.value).toEqual(instant('2026-10-29T23:30:00+03:00'));
    expect(resolution.dst_shift).toBe('repeated');
  });

  test('R05 on the first summer day is 21:00 summer time', () => {
    const resolution = resolve(
      { raw: 'آخر النهار', anchor: 'today', part_of_day: 'work_end' },
      context('2026-04-24T10:00:00+03:00'),
    );
    expect(resolution.value).toEqual(instant('2026-04-24T21:00:00+03:00'));
    expect(resolution.dst_shift).toBeNull();
  });

  test('R01 a date-only «النهارده» on the night the clocks go forward is due at that morning’s Fajr', () => {
    const ctx = context('2026-04-24T01:30:00+03:00', { prayer_times: prayerTimesAt() });
    const { fajr } = prayerTimes({ year: 2026, month: 4, day: 24 });
    expect(resolve({ raw: 'النهارده', anchor: 'today' }, ctx)).toMatchObject({
      value: { kind: 'instant', at: fajr.toISOString() },
      precision: 'day',
      rollover_applied: true,
    });
    expect(toLocal(fajr, 'Africa/Cairo').hour).toBe(4);
  });

  test('R14 a range over the autumn change keeps both wall times', () => {
    const resolution = resolve(
      {
        raw: 'الخميس من 10 بالليل لـ1',
        role: 'start',
        relation: 'range',
        anchor: 'weekday',
        weekday: 'thu',
        time: clock(10),
        part_of_day: 'night',
        range_end: point({ raw: '', time: clock(1), part_of_day: 'night' }),
      },
      context('2026-10-26T10:00:00+03:00'),
    );
    expect(resolution.value).toEqual(
      range(
        new Date('2026-10-29T22:00:00+03:00').toISOString(),
        new Date('2026-10-30T01:00:00+02:00').toISOString(),
      ),
    );
  });

  test('property: «بكرة» at a fixed wall time is that wall time the next date, all year', () => {
    // A fixed LCG, so the run is the same every time.
    let seed = 42;
    const random = () => (seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31;
    const start = new Date('2026-01-01T12:00:00+02:00').getTime();
    for (let index = 0; index < 400; index += 1) {
      const now = new Date(start + Math.floor(random() * 365 * 86_400_000));
      const hour = 5 + Math.floor(random() * 18);
      const minute = Math.floor(random() * 60);
      const ctx = context(now.toISOString(), { time_prefs: { day_rollover: 'midnight' } });
      const resolution = resolve(
        { raw: 'بكرة', anchor: 'tomorrow', time: clock(hour, minute, '24h') },
        ctx,
      );
      const local = toLocal(now, 'Africa/Cairo');
      const at = toLocal(new Date((resolution.value as { at: string }).at), 'Africa/Cairo');
      const next = new Date(Date.UTC(local.year, local.month - 1, local.day + 1));
      expect(at).toEqual({
        year: next.getUTCFullYear(),
        month: next.getUTCMonth() + 1,
        day: next.getUTCDate(),
        hour,
        minute,
      });
    }
  });
});

describe('what T2.4-02 leaves to other tasks', () => {
  const ctx = context(SUN);
  const notImplemented = (fields: Partial<WhenSpec>) =>
    resolveEgyptianExpression(spec(fields), ctx);

  test('recurrences go to R15 (rrule.ts, T2.4-06), not to the relative rules', () => {
    expect(
      resolveRelative(
        spec({
          raw: 'كل يوم حد',
          recurrence: {
            freq: 'weekly',
            interval: 1,
            byday: ['sun'],
            bymonthday: null,
            month_part: null,
          },
        }),
        context('2027-01-07T10:00:00+02:00'),
      ),
    ).toMatchObject({ feature: 'recurrence' });
    expect(
      resolveEgyptianExpression(
        spec({
          raw: 'كل يوم حد',
          anchor: 'weekday',
          weekday: 'sun',
          recurrence: {
            freq: 'weekly',
            interval: 1,
            byday: ['sun'],
            bymonthday: null,
            month_part: null,
          },
        }),
        context('2027-01-07T10:00:00+02:00'),
      ),
    ).toMatchObject({
      ok: true,
      resolution: { rule: 'R15', value: { rrule: 'FREQ=WEEKLY;BYDAY=SU' } },
    });
  });

  test('a time on a whole week, hours on a date, and a range of a day and a time', () => {
    expect(
      notImplemented({
        raw: 'الأسبوع الجاي الساعة 5',
        anchor: 'week',
        qualifier: 'next',
        time: clock(5),
      }),
    ).toMatchObject({ feature: 'time_on_span' });
    expect(
      notImplemented({ raw: 'بكرة بساعتين', anchor: 'tomorrow', offset: offset({ hours: 2 }) }),
    ).toMatchObject({
      feature: 'hours_on_day',
    });
    expect(
      notImplemented({
        raw: 'من بكرة للخميس الساعة 5',
        relation: 'range',
        anchor: 'tomorrow',
        range_end: point({
          raw: 'الخميس الساعة 5',
          anchor: 'weekday',
          weekday: 'thu',
          time: clock(5),
        }),
      }),
    ).toMatchObject({ feature: 'range_mixed' });
  });
});

describe('QA findings on #179', () => {
  const THU = '2027-01-14T10:00:00+02:00';

  test('R12 «قبل الخميس» said on Thursday is next Wednesday, not yesterday', () => {
    const resolution = resolve(
      {
        raw: 'قبل الخميس',
        relation: 'before',
        anchor: 'weekday',
        weekday: 'thu',
        qualifier: 'plain',
      },
      context(THU),
    );
    expect(resolution).toMatchObject({ value: date('2027-01-20'), precision: 'day' });
  });

  test('R12 «قبل بكرة» before Fajr is due when the running user-day ends', () => {
    const resolution = resolve(
      { raw: 'قبل بكرة', relation: 'before', anchor: 'tomorrow' },
      context('2027-01-13T03:30:00+02:00'),
    );
    expect(resolution).toMatchObject({
      value: instant('2027-01-13T04:50:00+02:00'),
      precision: 'day',
    });
  });

  test('R12 «قبل النهارده», «قبل الأسبوع ده» and «قبل الشهر ده» never give a past day', () => {
    const midnight = context(SUN, {
      time_prefs: { day_rollover: 'midnight' },
      prayer_times: unused('prayer_times'),
    });
    expect(
      resolve({ raw: 'قبل النهارده', relation: 'before', anchor: 'today' }, midnight).value,
    ).toEqual(date('2027-01-10'));
    const ctx = context(SUN);
    expect(
      resolve({ raw: 'قبل الأسبوع ده', relation: 'before', anchor: 'week', qualifier: 'this' }, ctx)
        .value,
    ).toEqual(date('2027-01-15'));
    expect(
      resolve({ raw: 'قبل الشهر ده', relation: 'before', anchor: 'month', qualifier: 'this' }, ctx)
        .value,
    ).toEqual(date('2027-01-31'));
  });

  const timedRange = (fields: Partial<WhenSpec>): Partial<WhenSpec> => ({
    raw: 'من 3 لـ5',
    role: 'start',
    relation: 'range',
    time: clock(3),
    range_end: point({ raw: '', time: clock(5) }),
    ...fields,
  });

  test('R14 a meeting «النهارده من 3 لـ5» said at 18:00 is tomorrow’s, as R01 moves a passed time', () => {
    const resolution = resolve(
      timedRange({ anchor: 'today' }),
      context('2027-01-13T18:00:00+02:00'),
    );
    expect(resolution.value).toEqual(range('2027-01-14T13:00:00.000Z', '2027-01-14T15:00:00.000Z'));
  });

  test('R14 «الأربع من 3 لـ5» said Wednesday evening is next Wednesday’s', () => {
    const resolution = resolve(
      timedRange({ anchor: 'weekday', weekday: 'wed' }),
      context('2027-01-13T18:00:00+02:00'),
    );
    expect(resolution.value).toEqual(range('2027-01-20T13:00:00.000Z', '2027-01-20T15:00:00.000Z'));
  });

  test('R14 a time log of a passed range keeps it', () => {
    const resolution = resolve(
      timedRange({ anchor: 'today', role: 'log' }),
      context('2027-01-13T18:00:00+02:00'),
    );
    expect(resolution.value).toEqual(range('2027-01-13T13:00:00.000Z', '2027-01-13T15:00:00.000Z'));
  });

  test('R14 «النهارده من 11 لـ1» said at 20:00 is 23:00 to 01:00, the first end after the start', () => {
    const resolution = resolve(
      timedRange({
        raw: 'النهارده من 11 لـ1',
        anchor: 'today',
        time: clock(11),
        range_end: point({ raw: '', time: clock(1) }),
      }),
      context('2027-01-10T20:00:00+02:00'),
    );
    expect(resolution.value).toEqual(range('2027-01-10T21:00:00.000Z', '2027-01-10T23:00:00.000Z'));
  });

  test('R14 «من 3 لـ5» without a day word is today’s, or tomorrow’s once it has passed', () => {
    expect(resolve(timedRange({}), context('2027-01-13T10:00:00+02:00'))).toMatchObject({
      value: range('2027-01-13T13:00:00.000Z', '2027-01-13T15:00:00.000Z'),
      precision: 'exact',
      rule: 'R14',
    });
    expect(resolve(timedRange({}), context('2027-01-13T18:00:00+02:00')).value).toEqual(
      range('2027-01-14T13:00:00.000Z', '2027-01-14T15:00:00.000Z'),
    );
  });

  test('R14 a time log «قعدت من 3 لـ5» without a day word looks back', () => {
    expect(
      resolve(timedRange({ role: 'log' }), context('2027-01-13T18:00:00+02:00')).value,
    ).toEqual(range('2027-01-13T13:00:00.000Z', '2027-01-13T15:00:00.000Z'));
    expect(
      resolve(timedRange({ role: 'log' }), context('2027-01-13T11:00:00+02:00')).value,
    ).toEqual(range('2027-01-12T13:00:00.000Z', '2027-01-12T15:00:00.000Z'));
  });

  const overnight = {
    time_prefs: { work_hours: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '18:00', end: '02:00' }] },
  };
  const workEnd = { raw: 'آخر النهار', anchor: 'today', part_of_day: 'work_end' } as const;

  test('R05 «آخر النهار» during an 18:00–02:00 shift is the end of the running shift', () => {
    expect(resolve(workEnd, context('2027-01-14T01:00:00+02:00', overnight)).value).toEqual(
      instant('2027-01-14T02:00:00+02:00'),
    );
  });

  test('R05 after the overnight shift ended, it is tonight’s shift', () => {
    expect(resolve(workEnd, context('2027-01-14T03:00:00+02:00', overnight)).value).toEqual(
      instant('2027-01-15T02:00:00+02:00'),
    );
  });
});
