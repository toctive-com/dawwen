// SPDX-License-Identifier: AGPL-3.0-only
// «Which user-day is instant X» (T5.3-14): the shared table behind every test that asks what day it is for the user.
// The user-day follows `time_prefs.day_rollover` (D-037): with `fajr` (the default) the hours after midnight and
// before that calendar day's Fajr still belong to the day before; with `midnight` the user-day is the calendar date in
// the user's zone. A date-only «النهارده» said in those hours ends at the next Fajr (D-114), the `rollover` below.
// E5 tests use it (F5.3 AC 7, F5.5), and E2 (T2.4-08), E6 (T6.1-02) and E8 unit tests reuse it; the F2.4 helper
// `userDayAt` of `core/time/relative.ts` runs the whole table in `core/time/user-day-fixture.test.ts`.
//
// Plain data, no import of another workspace package and no `Intl`. Instants carry their UTC offset, so each row
// states the wall clock too. The Fajr of each row is the Fajr of the instant's calendar date in Cairo, computed by
// `core/time/prayer.ts` (Egyptian method, rounded to the minute); the core test checks it still is.
//
// Cairo's daylight saving (since 2023): the last Friday of April jumps from 00:00 to 01:00 (UTC+2 → UTC+3), and the
// night after the last Thursday of October goes from 24:00 back to 23:00 (UTC+3 → UTC+2), so Thursday 23:00–23:59
// happens twice. In 2027 those are Friday 30 April and Thursday 28 October. Ramadan 1448 runs from 8 February to
// 8 March 2027 (Umm al-Qura), so 9 March is Eid al-Fitr.

export type DayRollover = 'fajr' | 'midnight';

export const DAY_ROLLOVERS: readonly DayRollover[] = ['fajr', 'midnight'];

/** What a row is about; the fixture's own test checks each tag has a row. */
export const USER_DAY_TAGS = [
  /** F5.3 AC 7: 03:30 and 05:10 on a day with Fajr 04:52. */
  'ac7',
  /** The minute before Fajr and Fajr itself. */
  'fajr-edge',
  /** 23:59, 00:00 and 00:01. */
  'midnight',
  /** After noon the prayer times are not consulted. */
  'noon',
  /** The spring-forward night: 00:00–00:59 does not exist. */
  'dst-spring',
  /** The fall-back night: Thursday 23:00–23:59 happens twice. */
  'dst-autumn',
  /** Summer time, UTC+3, outside the switch nights. */
  'summer',
  /** Ramadan suhoor before Fajr. */
  'ramadan',
  /** The night before Eid al-Fitr, still the last day of Ramadan until Fajr. */
  'eid',
  /** D-114: «النهارده» said after midnight and before Fajr ends at the next Fajr. */
  'd114',
] as const;
export type UserDayTag = (typeof USER_DAY_TAGS)[number];

export interface UserDayRow {
  /** Unique, used as the test title. */
  name: string;
  /** The instant, ISO 8601 with the zone's offset at that instant (the wall clock as shown). */
  instant: string;
  /** IANA zone of `user_settings.timezone`. */
  zone: string;
  /** The Fajr adhan of the instant's calendar date, with offset. */
  fajr: string;
  /** The instant's calendar date in `zone`, `YYYY-MM-DD`. */
  calendar: string;
  /** The expected user-day, `YYYY-MM-DD`, for each `day_rollover`. */
  user_day: Readonly<Record<DayRollover, string>>;
  /** The Hijri date of the calendar date, when it matters to the row (Umm al-Qura). */
  hijri?: string;
  tags: readonly UserDayTag[];
  note?: string;
}

const CAIRO = 'Africa/Cairo';

export const USER_DAY_ROWS: readonly UserDayRow[] = [
  // F5.3 AC 7, a day with Fajr at 04:52 (Thursday 4 March 2027, 25 Ramadan 1448).
  {
    name: '03:30 with Fajr 04:52',
    instant: '2027-03-04T03:30:00+02:00',
    zone: CAIRO,
    fajr: '2027-03-04T04:52:00+02:00',
    calendar: '2027-03-04',
    user_day: { fajr: '2027-03-03', midnight: '2027-03-04' },
    hijri: '1448-09-25',
    tags: ['ac7', 'ramadan', 'd114'],
    note: 'Closing the day at 03:30 closes the previous day’s plan under `fajr`.',
  },
  {
    name: '05:10 with Fajr 04:52',
    instant: '2027-03-04T05:10:00+02:00',
    zone: CAIRO,
    fajr: '2027-03-04T04:52:00+02:00',
    calendar: '2027-03-04',
    user_day: { fajr: '2027-03-04', midnight: '2027-03-04' },
    hijri: '1448-09-25',
    tags: ['ac7', 'ramadan'],
    note: 'Closing the day at 05:10 closes today’s plan.',
  },
  {
    name: 'the minute before Fajr 04:52',
    instant: '2027-03-04T04:51:00+02:00',
    zone: CAIRO,
    fajr: '2027-03-04T04:52:00+02:00',
    calendar: '2027-03-04',
    user_day: { fajr: '2027-03-03', midnight: '2027-03-04' },
    tags: ['fajr-edge'],
  },
  {
    name: 'Fajr 04:52 itself',
    instant: '2027-03-04T04:52:00+02:00',
    zone: CAIRO,
    fajr: '2027-03-04T04:52:00+02:00',
    calendar: '2027-03-04',
    user_day: { fajr: '2027-03-04', midnight: '2027-03-04' },
    tags: ['fajr-edge'],
    note: 'The user-day opens at the Fajr instant, inclusive.',
  },
  // Midnight edges on an ordinary winter night (Thursday 14 → Friday 15 January 2027, UTC+2, Fajr 05:21).
  {
    name: 'Thursday 23:59 in winter',
    instant: '2027-01-14T23:59:00+02:00',
    zone: CAIRO,
    fajr: '2027-01-14T05:21:00+02:00',
    calendar: '2027-01-14',
    user_day: { fajr: '2027-01-14', midnight: '2027-01-14' },
    tags: ['midnight'],
  },
  {
    name: 'Friday 00:00 in winter',
    instant: '2027-01-15T00:00:00+02:00',
    zone: CAIRO,
    fajr: '2027-01-15T05:21:00+02:00',
    calendar: '2027-01-15',
    user_day: { fajr: '2027-01-14', midnight: '2027-01-15' },
    tags: ['midnight', 'd114'],
  },
  {
    name: 'Friday 00:01 in winter',
    instant: '2027-01-15T00:01:00+02:00',
    zone: CAIRO,
    fajr: '2027-01-15T05:21:00+02:00',
    calendar: '2027-01-15',
    user_day: { fajr: '2027-01-14', midnight: '2027-01-15' },
    tags: ['midnight'],
    note: 'Still 14 January in UTC (22:01Z): the day is read in the user’s zone, not UTC.',
  },
  {
    name: 'Friday 00:30, the D-114 «النهارده» case',
    instant: '2027-01-15T00:30:00+02:00',
    zone: CAIRO,
    fajr: '2027-01-15T05:21:00+02:00',
    calendar: '2027-01-15',
    user_day: { fajr: '2027-01-14', midnight: '2027-01-15' },
    tags: ['d114'],
    note: 'A date-only «النهارده» here is due at the row’s Fajr under `fajr`.',
  },
  {
    name: 'Friday 11:59 in winter',
    instant: '2027-01-15T11:59:00+02:00',
    zone: CAIRO,
    fajr: '2027-01-15T05:21:00+02:00',
    calendar: '2027-01-15',
    user_day: { fajr: '2027-01-15', midnight: '2027-01-15' },
    tags: ['noon'],
  },
  {
    name: 'Friday 12:00 in winter',
    instant: '2027-01-15T12:00:00+02:00',
    zone: CAIRO,
    fajr: '2027-01-15T05:21:00+02:00',
    calendar: '2027-01-15',
    user_day: { fajr: '2027-01-15', midnight: '2027-01-15' },
    tags: ['noon'],
  },
  // Spring forward: Thursday 29 April 2027 23:59 (UTC+2), then Friday 30 April 01:00 (UTC+3); Fajr 04:39 (UTC+3).
  {
    name: 'Thursday 23:59 before the spring-forward night',
    instant: '2027-04-29T23:59:00+02:00',
    zone: CAIRO,
    fajr: '2027-04-29T03:40:00+02:00',
    calendar: '2027-04-29',
    user_day: { fajr: '2027-04-29', midnight: '2027-04-29' },
    tags: ['dst-spring', 'midnight'],
  },
  {
    name: 'Friday 01:00, the first minute after the spring-forward gap',
    instant: '2027-04-30T01:00:00+03:00',
    zone: CAIRO,
    fajr: '2027-04-30T04:39:00+03:00',
    calendar: '2027-04-30',
    user_day: { fajr: '2027-04-29', midnight: '2027-04-30' },
    tags: ['dst-spring'],
    note: 'One minute after Thursday 23:59 (UTC+2): 22:00Z.',
  },
  {
    name: 'Friday 04:38, the minute before Fajr on the spring-forward night',
    instant: '2027-04-30T04:38:00+03:00',
    zone: CAIRO,
    fajr: '2027-04-30T04:39:00+03:00',
    calendar: '2027-04-30',
    user_day: { fajr: '2027-04-29', midnight: '2027-04-30' },
    tags: ['dst-spring', 'fajr-edge'],
  },
  {
    name: 'Friday 04:39, Fajr on the spring-forward night',
    instant: '2027-04-30T04:39:00+03:00',
    zone: CAIRO,
    fajr: '2027-04-30T04:39:00+03:00',
    calendar: '2027-04-30',
    user_day: { fajr: '2027-04-30', midnight: '2027-04-30' },
    tags: ['dst-spring', 'fajr-edge'],
  },
  // Summer time outside the switch nights (Monday 21 June 2027, UTC+3, Fajr 04:08).
  {
    name: 'Monday 03:30 in summer',
    instant: '2027-06-21T03:30:00+03:00',
    zone: CAIRO,
    fajr: '2027-06-21T04:08:00+03:00',
    calendar: '2027-06-21',
    user_day: { fajr: '2027-06-20', midnight: '2027-06-21' },
    tags: ['summer'],
  },
  // Fall back: Thursday 28 October 2027 23:00–23:59 happens at UTC+3 and again at UTC+2; Friday Fajr 04:39 (UTC+2).
  {
    name: 'Thursday 23:30, the first time, on the fall-back night',
    instant: '2027-10-28T23:30:00+03:00',
    zone: CAIRO,
    fajr: '2027-10-28T05:38:00+03:00',
    calendar: '2027-10-28',
    user_day: { fajr: '2027-10-28', midnight: '2027-10-28' },
    tags: ['dst-autumn'],
  },
  {
    name: 'Thursday 23:30, the second time, on the fall-back night',
    instant: '2027-10-28T23:30:00+02:00',
    zone: CAIRO,
    fajr: '2027-10-28T05:38:00+03:00',
    calendar: '2027-10-28',
    user_day: { fajr: '2027-10-28', midnight: '2027-10-28' },
    tags: ['dst-autumn'],
    note: 'An hour after the first 23:30; the same wall clock, the same day.',
  },
  {
    name: 'Friday 00:30 after the fall-back night',
    instant: '2027-10-29T00:30:00+02:00',
    zone: CAIRO,
    fajr: '2027-10-29T04:39:00+02:00',
    calendar: '2027-10-29',
    user_day: { fajr: '2027-10-28', midnight: '2027-10-29' },
    tags: ['dst-autumn', 'midnight'],
  },
  {
    name: 'Friday 04:40 after the fall-back night',
    instant: '2027-10-29T04:40:00+02:00',
    zone: CAIRO,
    fajr: '2027-10-29T04:39:00+02:00',
    calendar: '2027-10-29',
    user_day: { fajr: '2027-10-29', midnight: '2027-10-29' },
    tags: ['dst-autumn', 'fajr-edge'],
  },
  // Ramadan 1448: suhoor an hour before Fajr on day 10 (Wednesday 17 February 2027, Fajr 05:06).
  {
    name: 'suhoor 04:06 on 10 Ramadan',
    instant: '2027-02-17T04:06:00+02:00',
    zone: CAIRO,
    fajr: '2027-02-17T05:06:00+02:00',
    calendar: '2027-02-17',
    user_day: { fajr: '2027-02-16', midnight: '2027-02-17' },
    hijri: '1448-09-10',
    tags: ['ramadan'],
    note: 'Suhoor belongs to the night of the day before, the fast to the day that opens at Fajr.',
  },
  {
    name: '05:30 on 10 Ramadan, after Fajr',
    instant: '2027-02-17T05:30:00+02:00',
    zone: CAIRO,
    fajr: '2027-02-17T05:06:00+02:00',
    calendar: '2027-02-17',
    user_day: { fajr: '2027-02-17', midnight: '2027-02-17' },
    hijri: '1448-09-10',
    tags: ['ramadan'],
  },
  // Eid eve: the night after 29 Ramadan; Eid al-Fitr is Tuesday 9 March 2027 (Fajr 04:46).
  {
    name: '01:00 on the night before Eid al-Fitr',
    instant: '2027-03-09T01:00:00+02:00',
    zone: CAIRO,
    fajr: '2027-03-09T04:46:00+02:00',
    calendar: '2027-03-09',
    user_day: { fajr: '2027-03-08', midnight: '2027-03-09' },
    hijri: '1448-10-01',
    tags: ['eid', 'midnight'],
    note: 'Under `fajr` the user is still on the last day of Ramadan (8 March) until the Eid Fajr.',
  },
];

/** One row under one `day_rollover`, with what the F2.4 helper returns. */
export interface UserDayCase {
  name: string;
  row: UserDayRow;
  day_rollover: DayRollover;
  /** The expected user-day, `YYYY-MM-DD`. */
  user_day: string;
  /** The instant the running user-day ends when it has not rolled over yet (D-114): the row's Fajr, else null. */
  rollover: string | null;
}

/** Every row under both `day_rollover` values. */
export const USER_DAY_CASES: readonly UserDayCase[] = USER_DAY_ROWS.flatMap((row) =>
  DAY_ROLLOVERS.map((day_rollover) => {
    const user_day = row.user_day[day_rollover];
    return {
      name: `${row.name} (${day_rollover})`,
      row,
      day_rollover,
      user_day,
      rollover: user_day === row.calendar ? null : row.fajr,
    };
  }),
);
