// SPDX-License-Identifier: AGPL-3.0-only
// `formatDue` (F4.3 Behavior 2, T4.3-02): the due label that `core/time` `describeDue` decided, in Arabic or English.
// Relative within the coming week («النهارده 3 العصر», «بكرة», «الخميس», «متأخرة يومين», «آخر الأسبوع»), the date
// beyond it («15 يناير»), Western digits unless the reader chose Arabic-Indic (D-062), and the Hijri day as a
// secondary line when the caller enables it («15 رجب»). Arabic 12-hour times take the Egyptian part of the day as a word
// next to the clock time, never instead of it.
import type { DayPart, DueDescription, WallClock } from '@dawwen/core';
import { createFormat, type Day, type FormatOptions, type WallTime } from './format.js';
import { createI18n } from './translate.js';

export interface DueFormatOptions extends FormatOptions {
  /** Adds the Hijri day as the secondary line, when the engine has the calendar. Off by default. */
  hijri?: boolean;
}

export interface FormattedDue {
  /** The label: «النهارده 3 العصر», «متأخرة يومين». */
  text: string;
  /** «15 رجب», or null when off, for a fuzzy deadline or without the calendar on this device. */
  hijri: string | null;
  /** `overdue` is shown as late; `near` is a fuzzy deadline whose day has passed. */
  tone: 'overdue' | 'near' | 'normal';
}

const pad = (value: number) => String(value).padStart(2, '0');

/** One formatter per reader: the label and its digits come from the same locale and numerals. */
export function createDueFormat(options: DueFormatOptions): (due: DueDescription) => FormattedDue {
  const { hijri = false, ...formatOptions } = options;
  const format = createFormat(formatOptions);
  const { t } = createI18n({
    locale: options.locale,
    ...(options.numerals && { numerals: options.numerals }),
  });
  const arabic12 = options.locale === 'ar' && format.clock === 12;

  /** «3 العصر», «3:30 العصر»; «3:30 PM» in English; «15:30» on a 24-hour clock. */
  const clock = ({ hour, minute }: WallClock, part: DayPart | null) => {
    if (!arabic12 || !part) return format.wallTime(`${pad(hour)}:${pad(minute)}` as WallTime);
    const hours = format.number(hour % 12 || 12);
    const time =
      minute === 0 ? hours : `${hours}:${format.number(minute, { minimumIntegerDigits: 2 })}`;
    return t('due.clock', { time, part });
  };

  const day = (due: Extract<DueDescription, { kind: 'upcoming' }>) => {
    const date = due.date as Day;
    switch (due.day) {
      case 'today':
        return t('format.today');
      case 'tomorrow':
        return t('format.tomorrow');
      case 'after_tomorrow':
        return t('format.after_tomorrow');
      case 'weekday':
        return format.weekday(date);
      case 'date':
        return format.date(date, { weekday: false, year: due.year });
    }
  };

  const text = (due: DueDescription): string => {
    switch (due.kind) {
      case 'fuzzy':
        return t('due.fuzzy', { state: due.near ? 'near' : 'other' });
      case 'week_end':
        return t('due.week_end', { which: due.next ? 'next' : 'other' });
      case 'month_end':
        return t('due.month_end', { which: due.next ? 'next' : 'other' });
      case 'overdue':
        // `describeDue` decides between the time, the count and the date, so the limit lives in one place.
        if (due.say === 'date') {
          return t('due.overdue_since', {
            when: format.date(due.date as Day, { weekday: false, year: due.year }),
          });
        }
        if (due.say === 'time' && due.time) {
          return t('due.overdue_since', { when: clock(due.time, due.part) });
        }
        return t('due.overdue_days', { count: due.days });
      case 'upcoming': {
        const label = day(due);
        if (!due.time) return label;
        return t('format.day_and_time', { day: label, time: clock(due.time, due.part) });
      }
    }
  };

  return (due) => ({
    text: text(due),
    // A fuzzy deadline has no day to show: its stored day is only when it starts to be near.
    hijri: hijri && due.kind !== 'fuzzy' ? (format.hijriDayMonth(due.date as Day) ?? null) : null,
    tone: due.kind === 'overdue' ? 'overdue' : due.kind === 'fuzzy' && due.near ? 'near' : 'normal',
  });
}

/** One label; for a list, make one `createDueFormat` and call it per item. */
export const formatDue = (due: DueDescription, options: DueFormatOptions): FormattedDue =>
  createDueFormat(options)(due);
