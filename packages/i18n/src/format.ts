// SPDX-License-Identifier: AGPL-3.0-only
import { supportsHijri } from './intl-support.js';
import { intlTag, type Locale, type Numerals } from './locale.js';
import { createI18n } from './translate.js';

/** A calendar day without a time, such as `2026-12-19`. */
export type Day = `${number}-${number}-${number}`;

export interface FormatOptions {
  locale: Locale;
  numerals?: Numerals;
  /** The reader's IANA time zone. There is no default: the zone of the server would be wrong. */
  timeZone: string;
  /** 12 hours with ص and م by default. */
  clock?: 12 | 24;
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

const daysSince1970 = (day: Day) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;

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

  /** `الخميس، 19 ديسمبر`. The year only when asked for. */
  const date = (when: Date | Day, { weekday = true, year = false } = {}) =>
    formatDay(dayOf(when), {
      day: 'numeric',
      month: 'long',
      ...(weekday && { weekday: 'long' }),
      ...(year && { year: 'numeric' }),
    });

  /** `3:30 م` */
  const time = (moment: Date) => {
    const { hour, minute } = local(moment);
    const minutes = number(minute, { minimumIntegerDigits: 2 });
    if (clock === 24) return `${number(hour, { minimumIntegerDigits: 2 })}:${minutes}`;
    return `${number(hour % 12 || 12)}:${minutes} ${t(hour < 12 ? 'format.am' : 'format.pm')}`;
  };

  /** `بكرة`, a weekday for the rest of the coming week, or the date. */
  const relativeDay = (when: Date | Day, { now, dayStart }: RelativeTo) => {
    const current = local(now);
    const beforeStart = current.time < dayStart;
    const today = daysSince1970(current.day) - (beforeStart ? 1 : 0);
    const target = typeof when === 'string' ? undefined : local(when);
    const day = target?.day ?? (when as Day);
    // At 01:30, 02:00 is later in the same night: still today. The afternoon after it is tomorrow.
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

  /** `1,500`: digits and separators of the reader. */
  const amountOf = (value: number) =>
    number(
      value,
      Number.isInteger(value) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 },
    );

  return {
    date,
    time,
    relativeDay,
    /** `بكرة 3:30 م` */
    relativeTime: (moment: Date, to: RelativeTo) =>
      t('format.day_and_time', { day: relativeDay(moment, to), time: time(moment) }),
    /** `10 رجب 1448 هـ`, or nothing on a device without this calendar. Egypt can be a day off: it follows the moon. */
    hijriDate: (when: Date | Day): string | undefined =>
      supportsHijri()
        ? formatDay(
            dayOf(when),
            { day: 'numeric', month: 'long', year: 'numeric' },
            `${tag}-ca-islamic-umalqura`,
          )
        : undefined,
    /** `ساعة ونص`. Rounds to whole minutes. */
    duration: (totalMinutes: number): string => {
      const total = Math.round(totalMinutes);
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
    /** `حسن ومحمد وسارة` */
    list: (items: readonly string[]) => new Intl.ListFormat(tag).format(items),
    number: (value: number) => number(value),
    /** `1,500 ج.م`. Piastres only when there are some. */
    money: (value: number, currency = 'EGP') =>
      currency === 'EGP'
        ? t('format.pounds', { amount: amountOf(value) })
        : number(value, {
            style: 'currency',
            currency,
            ...(Number.isInteger(value) && { minimumFractionDigits: 0 }),
          }).replace(MARKS, ''),
  };
}
