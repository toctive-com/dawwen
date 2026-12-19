// SPDX-License-Identifier: AGPL-3.0-only
/** A clock that only moves when a test moves it. */
export class FakeClock {
  #now: number;

  constructor(start: Date | string = MOMENTS.sundayMorning) {
    this.#now = toMillis(start);
  }

  now(): Date {
    return new Date(this.#now);
  }

  set(moment: Date | string): void {
    this.#now = toMillis(moment);
  }

  advance(by: { days?: number; hours?: number; minutes?: number; seconds?: number }): void {
    const { days = 0, hours = 0, minutes = 0, seconds = 0 } = by;
    const millis = (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
    this.#now = toMillis(new Date(this.#now + millis));
  }
}

/**
 * Moments that break date logic (06-quality §2.2), written in Africa/Cairo time. Cairo is UTC+2, and
 * UTC+3 from the last Friday of April to the last Thursday of October.
 */
export const MOMENTS = {
  sundayMorning: '2027-01-10T10:00:00+02:00',
  /** Ordinary workdays: the default week has no days off (D-097). */
  friday: '2027-01-08T10:00:00+02:00',
  saturday: '2027-01-09T10:00:00+02:00',
  /** The week runs from Saturday to Friday (D-036): one minute later is next week (D-098). */
  lastMinuteOfWeek: '2027-01-08T23:59:00+02:00',
  /** Labour Day is the next day. */
  thursdayBeforeHoliday: '2026-04-30T10:00:00+03:00',
  /** Rituals start at 08:00, outside the 09:00 to 22:00 nudge window (D-099). */
  minuteBeforeMorningBrief: '2027-01-10T07:59:00+02:00',
  morningBrief: '2027-01-10T08:00:00+02:00',
  lastMinuteOfDay: '2027-01-10T23:59:00+02:00',
  /** Still "النهارده" of Sunday 10 January, because Fajr has not come yet (D-114). */
  afterMidnightBeforeFajr: '2027-01-11T00:30:00+02:00',
  afterFajr: '2027-01-11T06:00:00+02:00',
  /** Hijri dates follow the Umm al-Qura calendar; Egypt's sighting can differ by a day. */
  ramadanDay10: '2027-02-17T13:00:00+02:00',
  eidEve: '2027-03-08T20:00:00+02:00',
  /** One minute later it is 01:00. */
  beforeSpringForward: '2027-04-29T23:59:00+02:00',
  /** One minute later it is 23:00 again. */
  beforeFallBack: '2026-10-29T23:59:00+03:00',
} as const;

function toMillis(moment: Date | string): number {
  if (typeof moment === 'string' && !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(moment)) {
    throw new RangeError(`A moment needs a time and a UTC offset: ${moment}`);
  }
  const millis = new Date(moment).getTime();
  if (Number.isNaN(millis)) throw new RangeError(`Invalid moment: ${String(moment)}`);
  return millis;
}
