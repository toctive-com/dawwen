// SPDX-License-Identifier: AGPL-3.0-only
// Civil dates and IANA zones for `core/time` (F2.4 Behavior 5). The zone data comes from the engine's
// `Intl.DateTimeFormat`, not from a time-zone library: Node and the browsers carry the IANA data in ICU, and on Hermes
// `apps/mobile` loads FormatJS with every zone when the engine's own formatter fails the `@dawwen/i18n` probe (which
// also checks Cairo summer time, so stale device data is replaced too). Never a fixed offset: Egypt's summer time
// (since 2023) runs from the last Friday of April to the last Thursday of October.

/** A day of the ISO (Gregorian) calendar, without a zone. */
export interface LocalDate {
  year: number;
  /** 1–12 */
  month: number;
  /** 1–31 */
  day: number;
}

export interface LocalDateTime extends LocalDate {
  /** 0–23 */
  hour: number;
  /** 0–59 */
  minute: number;
}

/** The zone of a user without one (`user_settings.timezone`, 02 §2.2). */
export const DEFAULT_ZONE = 'Africa/Cairo';

const MINUTE = 60_000;
const DAY = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(zone: string): Intl.DateTimeFormat {
  let format = formatters.get(zone);
  if (!format) {
    // Latin digits and the Gregorian calendar whatever the device locale; `h23` so midnight is 00, not 24.
    format = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(zone, format);
  }
  return format;
}

/** True when the engine knows the IANA zone. */
export function isZone(zone: string): boolean {
  try {
    formatter(zone);
    return true;
  } catch {
    return false;
  }
}

/** The wall clock of `instant` in `zone`, to the second. */
function wallClock(instant: Date, zone: string): LocalDateTime & { second: number } {
  const parts: Record<string, number> = {};
  for (const { type, value } of formatter(zone).formatToParts(instant)) {
    if (type !== 'literal') parts[type] = Number(value);
  }
  return {
    year: parts.year ?? 0,
    month: parts.month ?? 0,
    day: parts.day ?? 0,
    // Some engines still write midnight as 24 despite `h23`.
    hour: (parts.hour ?? 0) % 24,
    minute: parts.minute ?? 0,
    second: parts.second ?? 0,
  };
}

/** The date and time that a clock in `zone` shows at `instant` (seconds dropped). */
export function toLocal(instant: Date, zone: string): LocalDateTime {
  const { year, month, day, hour, minute } = wallClock(instant, zone);
  return { year, month, day, hour, minute };
}

/** The day that a calendar in `zone` shows at `instant`. */
export function localDateOf(instant: Date, zone: string): LocalDate {
  const { year, month, day } = wallClock(instant, zone);
  return { year, month, day };
}

/** Minutes ahead of UTC in `zone` at `instant` (Cairo: 120 in winter, 180 in summer). */
export function offsetMinutes(instant: Date, zone: string): number {
  const wall = wallClock(instant, zone);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  const seconds = Math.floor(instant.getTime() / 1000) * 1000;
  return Math.round((asUtc - seconds) / MINUTE);
}

const utcOf = (local: LocalDateTime) =>
  Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);

const sameWall = (a: LocalDateTime, b: LocalDateTime) =>
  a.year === b.year &&
  a.month === b.month &&
  a.day === b.day &&
  a.hour === b.hour &&
  a.minute === b.minute;

export interface ZonedInstant {
  instant: Date;
  /**
   * `exact`: the time exists once. `skipped`: it falls in the spring-forward gap and moved to the first valid minute
   * after it. `repeated`: it happens twice at fall-back and the first one is taken (F2.4 Behavior 5).
   */
  shift: 'exact' | 'skipped' | 'repeated';
}

/** The instant at which a clock in `zone` shows `local`. */
export function fromLocal(local: LocalDateTime, zone: string): ZonedInstant {
  const guess = utcOf(local);
  // A transition near the guess has its two offsets on either side of it; Egypt's is one hour.
  const offsets = new Set([
    offsetMinutes(new Date(guess - DAY), zone),
    offsetMinutes(new Date(guess + DAY), zone),
  ]);
  const matches = [...offsets]
    .map((offset) => new Date(guess - offset * MINUTE))
    .filter((instant) => sameWall(toLocal(instant, zone), local))
    .sort((a, b) => a.getTime() - b.getTime());
  const [first] = matches;
  if (first) {
    const repeated = new Set(matches.map((instant) => instant.getTime())).size > 1;
    return { instant: first, shift: repeated ? 'repeated' : 'exact' };
  }
  // In the gap: the transition lies between the two readings of the guess. Find its minute.
  const [low, high] = [...offsets].map((offset) => guess - offset * MINUTE).sort((a, b) => a - b);
  let before = (low ?? guess) - MINUTE;
  let after = high ?? guess;
  const later = offsetMinutes(new Date(after), zone);
  while (after - before > MINUTE) {
    const middle = before + Math.floor((after - before) / 2 / MINUTE) * MINUTE;
    if (offsetMinutes(new Date(middle), zone) === later) after = middle;
    else before = middle;
  }
  return { instant: new Date(after), shift: 'skipped' };
}

/**
 * The instants that a calendar day of `zone` covers: from its first minute up to, not including, the first minute of the
 * next day. 23 hours on the day the clocks go forward and 25 on the day they go back; in Cairo the spring day starts at
 * 01:00, since its 00:00 does not exist. Daily sums of a zone (Cairo days of F0.8) read `start <= t < end`.
 */
export function dayBounds(date: LocalDate, zone: string): { start: Date; end: Date } {
  const midnight = (of: LocalDate) => fromLocal({ ...of, hour: 0, minute: 0 }, zone).instant;
  return { start: midnight(date), end: midnight(addDays(date, 1)) };
}

const asDate = ({ year, month, day }: LocalDate) => new Date(Date.UTC(year, month - 1, day));
const fromUtcDate = (date: Date): LocalDate => ({
  year: date.getUTCFullYear(),
  month: date.getUTCMonth() + 1,
  day: date.getUTCDate(),
});

/** 0 is Sunday, as in `Date.getDay()` and `time_prefs`. */
export function weekdayOf(date: LocalDate): number {
  return asDate(date).getUTCDay();
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return fromUtcDate(new Date(asDate(date).getTime() + days * DAY));
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Whole months, keeping the day when the month has it and else its last day (31 January + 1 month = 28 February). */
export function addMonths(date: LocalDate, months: number): LocalDate {
  const index = date.year * 12 + (date.month - 1) + months;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  return { year, month, day: Math.min(date.day, daysInMonth(year, month)) };
}

/** Days from `a` to `b`: positive when `b` is later. */
export function daysBetween(a: LocalDate, b: LocalDate): number {
  return Math.round((asDate(b).getTime() - asDate(a).getTime()) / DAY);
}

export function compareDates(a: LocalDate, b: LocalDate): number {
  return Math.sign(daysBetween(b, a));
}

/** `YYYY-MM-DD`, as `items.due_date` stores it (02 §3, «date»). */
export function isoDate({ year, month, day }: LocalDate): string {
  const pad = (value: number, width: number) => String(value).padStart(width, '0');
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** Reads `YYYY-MM-DD`; null when it is not a real date. */
export function parseIsoDate(text: string): LocalDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const date = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  const valid =
    date.month >= 1 &&
    date.month <= 12 &&
    date.day >= 1 &&
    date.day <= daysInMonth(date.year, date.month);
  return valid ? date : null;
}
