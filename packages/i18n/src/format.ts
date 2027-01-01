// SPDX-License-Identifier: AGPL-3.0-only
import { supportsHijri } from './intl-support.js';
import { intlTag, type Locale, type Numerals } from './locale.js';
import { createI18n } from './translate.js';

/** A calendar day without a time, such as `2026-12-19`. */
export type Day = `${number}-${number}-${number}`;

/** A time on the clock of the wall, without a day or a zone, such as `15:30`. Always 24 hours. */
export type WallTime = `${number}:${number}`;

export interface FormatOptions {
  locale: Locale;
  numerals?: Numerals;
  /** The reader's IANA time zone. There is no default: the zone of the server would be wrong. */
  timeZone: string;
  /** 12 hours with ص and م by default. */
  clock?: 12 | 24;
}

/** A day with a time on the clock of the reader's zone: `{ day: '2027-01-16', time: '03:00' }`. */
export interface WallDay {
  day: Day;
  time: WallTime;
}

export interface RelativeTo {
  now: Date;
  /**
   * When the reader's day starts, as local `HH:MM`: the time of Fajr by default (D-037), which `core/time` computes,
   * or `00:00`. Before it, "today" is still the day that the reader has not slept after.
   */
  dayStart: string;
}

interface Local {
  day: Day;
  hour: number;
  minute: number;
  time: string;
}

const DAY_MS = 86_400_000;
const PARTS = { 15: 'quarter', 20: 'third', 30: 'half', 45: 'three_quarters' } as const;
/** Systems differ in the marks that they add for the direction of text. */
const MARKS = /[\u200e\u200f\u061c]/g;

/** Checks the day itself, because engines differ on days such as 30 February. */
function daysSince1970(day: Day): number {
  const [, year, month, date] = (/^(\d{4})-(\d\d)-(\d\d)$/.exec(day) ?? []).map(Number);
  const time = Date.UTC(year ?? NaN, (month ?? NaN) - 1, date);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day) {
    throw new RangeError('Not a day of the form 2026-12-19');
  }
  return time / DAY_MS;
}

/** Hours and minutes of `15:30`. */
export function parseWallTime(wall: string): [hour: number, minute: number] {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(wall);
  if (!match) throw new RangeError('Not a time of the form 15:30');
  return [Number(match[1]), Number(match[2])];
}

export type Format = ReturnType<typeof createFormat>;

/** Dates, times, durations, lists and amounts as Egyptians write them. */
export function createFormat({ locale, numerals = 'latn', timeZone, clock = 12 }: FormatOptions) {
  const tag = intlTag(locale, numerals);
  const { t } = createI18n({ locale, numerals });
  const dates = new Map<string, Intl.DateTimeFormat>();
  const numbers = new Map<string, Intl.NumberFormat>();

  const dateFormat = (options: Intl.DateTimeFormatOptions, calendarTag = tag) => {
    const key = `${calendarTag} ${JSON.stringify(options)}`;
    let format = dates.get(key);
    if (!format) dates.set(key, (format = new Intl.DateTimeFormat(calendarTag, options)));
    return format;
  };
  const number = (value: number, options: Intl.NumberFormatOptions = {}) => {
    const key = JSON.stringify(options);
    if (!Number.isFinite(value)) throw new RangeError('Not a finite number');
    let format = numbers.get(key);
    if (!format) numbers.set(key, (format = new Intl.NumberFormat(tag, options)));
    return format.format(value);
  };

  /** Where the hands and the calendar stand for the reader at this moment. */
  const local = (moment: Date): Local => {
    const parts = Object.fromEntries(
      dateFormat(
        {
          timeZone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        },
        'en-US-u-nu-latn',
      )
        .formatToParts(moment)
        .map(({ type, value }) => [type, value]),
    );
    const { year, month, day, hour = '', minute = '' } = parts;
    return {
      day: `${year}-${month}-${day}` as Day,
      hour: Number(hour),
      minute: Number(minute),
      time: `${hour}:${minute}`,
    };
  };

  const dayOf = (when: Date | Day): Day => (typeof when === 'string' ? when : local(when).day);

  /** Formats a day, not a moment: in UTC, so no time zone can move it. */
  const formatDay = (day: Day, options: Intl.DateTimeFormatOptions, calendarTag = tag) =>
    dateFormat({ ...options, timeZone: 'UTC' }, calendarTag)
      .format(new Date(daysSince1970(day) * DAY_MS))
      .replace(MARKS, '');

  /** `السبت، 19 ديسمبر`. The year only when asked for. */
  const date = (when: Date | Day, { weekday = true, year = false } = {}) =>
    formatDay(dayOf(when), {
      day: 'numeric',
      month: 'long',
      ...(weekday && { weekday: 'long' }),
      ...(year && { year: 'numeric' }),
    });

  /** `ص` before noon, `م` from noon. */
  const dayPeriod = (hour: number) => t(hour < 12 ? 'format.am' : 'format.pm');

  const clockText = (hour: number, minute: number) => {
    const minutes = number(minute, { minimumIntegerDigits: 2 });
    if (clock === 24) return `${number(hour, { minimumIntegerDigits: 2 })}:${minutes}`;
    return `${number(hour % 12 || 12)}:${minutes} ${dayPeriod(hour)}`;
  };

  /** `3:30 م` */
  const time = (moment: Date) => {
    const { hour, minute } = local(moment);
    return clockText(hour, minute);
  };

  const hijriTag = `${tag}-ca-islamic-umalqura`;
  let hijri: boolean | undefined;
  /** Nothing on a device without the Hijri calendar. */
  const hijriDay = (day: Day, options: Intl.DateTimeFormatOptions): string | undefined => {
    hijri ??= supportsHijri();
    return hijri ? formatDay(day, options, hijriTag) : undefined;
  };

  /** `بكرة`, a weekday for the rest of the coming week, or the date. */
  /**
   * `when` is a moment, a day, or a day with a time on the reader's clock (`{ day, time: '03:00' }`), which counts like
   * the moment it names: 03:00 tonight, before the day starts, is still today.
   */
  const relativeDay = (when: Date | Day | WallDay, { now, dayStart }: RelativeTo) => {
    const current = local(now);
    const beforeStart = current.time < dayStart;
    const today = daysSince1970(current.day) - (beforeStart ? 1 : 0);
    const target = typeof when === 'string' ? undefined : when instanceof Date ? local(when) : when;
    const day = target?.day ?? (when as Day);
    // At 01:30, 02:00 is later in the same night: still today. The afternoon after it is tomorrow. Other nights keep
    // the day of the calendar: at 10:00, "today 2:00 AM" would look like a time that has passed.
    const sameNight = beforeStart && target?.day === current.day && target.time < dayStart;
    const distance = sameNight ? 0 : daysSince1970(day) - today;
    switch (distance) {
      case -2:
        return t('format.before_yesterday');
      case -1:
        return t('format.yesterday');
      case 0:
        return t('format.today');
      case 1:
        return t('format.tomorrow');
      case 2:
        return t('format.after_tomorrow');
    }
    if (distance > 2 && distance < 7) return formatDay(day, { weekday: 'long' });
    return date(day, { year: day.slice(0, 4) !== current.day.slice(0, 4) });
  };

  return {
    /** 12 hours with ص and م, or 24. */
    clock,
    date,
    time,
    /** `3:30 م` for `15:30`: a time that a person chose, not a moment. */
    wallTime: (wall: WallTime) => {
      const [hour, minute] = parseWallTime(wall);
      return clockText(hour, minute);
    },
    dayPeriod,
    /** `ديسمبر 2026`, the title of a month in a calendar. */
    month: (day: Day) => formatDay(day, { month: 'long', year: 'numeric' }),
    /** `السبت`. Short is one letter in Arabic (`س`) and three in English (`Sat`), for the head of a calendar. */
    weekday: (day: Day, { isShort = false } = {}) =>
      formatDay(day, { weekday: isShort ? (locale === 'ar' ? 'narrow' : 'short') : 'long' }),
    /** `19` for `2026-12-19`, in the digits of the reader. */
    dayOfMonth: (day: Day) => formatDay(day, { day: 'numeric' }),
    relativeDay,
    /** `بكرة 3:30 م` */
    relativeTime: (moment: Date, to: RelativeTo) =>
      t('format.day_and_time', { day: relativeDay(moment, to), time: time(moment) }),
    /** `10 رجب 1448 هـ`, or nothing on a device without this calendar. Egypt can be a day off: it follows the moon. */
    hijriDate: (when: Date | Day): string | undefined =>
      hijriDay(dayOf(when), { day: 'numeric', month: 'long', year: 'numeric' }),
    /** `10 رجب`, the Hijri day next to a Gregorian one (F4.3 Behavior 2), or nothing without this calendar. */
    hijriDayMonth: (day: Day): string | undefined =>
      hijriDay(day, { day: 'numeric', month: 'long' }),
    /** `رجب 1448 هـ` */
    hijriMonth: (day: Day): string | undefined => hijriDay(day, { month: 'long', year: 'numeric' }),
    /** `10`, the day in the Hijri month. */
    hijriDayOfMonth: (day: Day): string | undefined => hijriDay(day, { day: 'numeric' }),
    /** `ساعة ونص`. Rounds to whole minutes; a duration has no direction, so it cannot be negative. */
    duration: (totalMinutes: number): string => {
      const total = Math.round(totalMinutes);
      if (!Number.isFinite(total) || total < 0) throw new RangeError('Not a duration');
      const minutes = total % 60;
      const hours = (total - minutes) / 60;
      const part = PARTS[minutes as keyof typeof PARTS] as
        (typeof PARTS)[keyof typeof PARTS] | undefined;
      if (hours === 0) {
        return part ? t('format.part_of_hour', { part }) : t('format.minutes', { count: minutes });
      }
      const hoursText = t('format.hours', { count: hours });
      if (minutes === 0) return hoursText;
      if (part && part !== 'three_quarters')
        return t('format.hours_and_part', { hours: hoursText, part });
      // «ساعة و10 دقايق»: one and two minutes have no number, «ساعة ودقيقتين».
      return t('format.hours_and_minutes', {
        hours: hoursText,
        minutes: t('format.minutes', { count: minutes }),
      });
    },
    /** `السبت، 19 ديسمبر، 10 رجب`: parts that describe one thing, as a screen reader says them. Not "and". */
    phrases: (items: readonly string[]) => items.join(locale === 'ar' ? '، ' : ', '),
    /** `حسن ومحمد وسارة` */
    list: (items: readonly string[]) => new Intl.ListFormat(tag).format(items),
    /** `{ minimumIntegerDigits: 2 }` writes 5 as `05`. */
    number: (value: number, options: Pick<Intl.NumberFormatOptions, 'minimumIntegerDigits'> = {}) =>
      number(value, options),
    /** `1,500 ج.م`. Piastres only when there are some. */
    money: (value: number, currency = 'EGP') => {
      // Adding 0 turns -0 into 0.
      const rounded = Math.round(value * 100) / 100 + 0;
      const digits = Number.isInteger(rounded) ? 0 : 2;
      const options = { minimumFractionDigits: digits, maximumFractionDigits: digits };
      const text =
        currency === 'EGP'
          ? t('format.pounds', { amount: number(rounded, options) })
          : number(rounded, { ...options, style: 'currency', currency });
      return text.replace(MARKS, '');
    },
  };
}
