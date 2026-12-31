// SPDX-License-Identifier: AGPL-3.0-only
// The words of the date chip and its editor (F2.4 Behavior 6, T2.4-11): the chip reads «الجمعة 25 ديسمبر · آخر الأسبوع»,
// the date first and then how it was said, and the editor offers the quick chips of `core/time` `quickDates`.
import type { QuickDateKey } from '@dawwen/core';
import type { Day, Format, RelativeTo, WallTime } from './format.js';
import type { I18n, MessageKey } from './translate.js';

/** One key per chip: a new chip of core has no label until it is added here. */
const QUICK_LABELS: Record<QuickDateKey, MessageKey> = {
  tomorrow: 'dates.quick_tomorrow',
  after_dhuhr: 'dates.quick_after_dhuhr',
  week_end: 'dates.quick_week_end',
  next_week: 'dates.quick_next_week',
  after_eid: 'dates.quick_after_eid',
};

export const quickDateLabel = ({ t }: Pick<I18n, 't'>, key: QuickDateKey): string =>
  t(QUICK_LABELS[key]);

/** Every word of `DateField` of `@dawwen/ui`, in the reader's language. */
export function dateFieldTexts({ t }: Pick<I18n, 't'>) {
  return {
    none: t('dates.none'),
    quick: t('dates.quick'),
    addTime: t('dates.add_time'),
    removeTime: t('dates.remove_time'),
    clear: t('dates.clear'),
    done: t('dates.done'),
    close: t('dates.close'),
    picker: {
      previousMonth: t('dates.previous_month'),
      nextMonth: t('dates.next_month'),
      dayOff: t('dates.day_off'),
      today: t('dates.today'),
    },
    time: { hour: t('dates.hour'), minute: t('dates.minute'), dayPeriod: t('dates.day_period') },
  };
}
export type DateFieldTexts = ReturnType<typeof dateFieldTexts>;

/** The name of the due-date field, which screen readers say before the chip's date. */
export const dueFieldLabel = ({ t }: Pick<I18n, 't'>): string => t('dates.due');

export interface DateChipValue {
  day: Day;
  /** A time on the clock of the reader's zone, or null for a day only. */
  time: WallTime | null;
  /**
   * How the date was said or chosen, such as «آخر الأسبوع» or «بعد الضهر», or the label of `formatDue` (F4.3). Only
   * while it still holds: a phrase is relative to the day it was said, so pass a quick chip's label only while
   * `currentQuick()` of `@dawwen/ui` finds it, and leave it out otherwise to get the near-day word of today.
   */
  relative?: string | null;
}

export interface DateChipOptions {
  /** The reader's day: the year shows only for a date in another year. */
  today?: Day;
  /** Without a `relative` text, adds «النهارده», «بكرة» or «بعد بكرة» when the day is that near. */
  relativeTo?: RelativeTo;
}

/**
 * The chip's text: the weekday and the date, the time when there is one, and then the relative part when it says more
 * than the date: «الجمعة، 15 يناير · آخر الأسبوع», «السبت، 9 يناير 12:32 م · بعد الضهر», «Friday, January 15».
 */
export function dateChipText(
  { t }: Pick<I18n, 't'>,
  format: Format,
  { day, time, relative }: DateChipValue,
  { today, relativeTo }: DateChipOptions = {},
): string {
  const date = format.date(day, {
    year: today !== undefined && today.slice(0, 4) !== day.slice(0, 4),
  });
  const absolute = time
    ? t('format.day_and_time', { day: date, time: format.wallTime(time) })
    : date;
  let said = relative ?? undefined;
  if (said === undefined && relativeTo) {
    // With a time, the same-night rule applies: 03:00 before Fajr is still «النهارده».
    const word = format.relativeDay(time ? { day, time } : day, relativeTo);
    // A weekday or a date only repeats what the chip already shows.
    if (word !== format.weekday(day) && !date.includes(word)) said = word;
  }
  return said ? t('dates.chip', { date: absolute, relative: said }) : absolute;
}
