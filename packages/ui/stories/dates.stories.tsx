// SPDX-License-Identifier: AGPL-3.0-only
import type { QuickDateKey } from '@dawwen/core';
import {
  createFormat,
  createI18n,
  dateChipText,
  dateFieldTexts,
  type Day,
  dueFieldLabel,
  quickDateLabel,
  type WallTime,
} from '@dawwen/i18n';
import { useMemo, useState } from 'react';
import { currentQuick, DateChip, DateField, type DateValue, DateTimePicker } from '../src/index.js';
import { Column } from './layout.js';
import { nothing, useTexts } from './texts.js';

export default { title: 'Dates' };

const useWords = () =>
  useTexts({
    ar: {
      locale: 'ar' as const,
      label: 'ميعاد التسليم',
      labels: {
        previousMonth: 'الشهر اللي فات',
        nextMonth: 'الشهر الجاي',
        dayOff: 'يوم أجازة',
        today: 'النهارده',
      },
      timeLabels: { hour: 'الساعة', minute: 'الدقايق', dayPeriod: 'الصبح ولا بالليل' },
    },
    en: {
      locale: 'en' as const,
      label: 'Due date',
      labels: {
        previousMonth: 'Previous month',
        nextMonth: 'Next month',
        dayOff: 'Day off',
        today: 'Today',
      },
      timeLabels: { hour: 'Hour', minute: 'Minutes', dayPeriod: 'AM or PM' },
    },
  });

/** A fixed day, so that the pictures do not change with the clock. */
const TODAY: Day = '2026-12-18';

/** Friday and Saturday off, as a user who chose a Sunday-to-Thursday week sees it (D-097). */
export function DateAndTime() {
  const words = useWords();
  const format = useMemo(
    () => createFormat({ locale: words.locale, timeZone: 'Africa/Cairo' }),
    [words.locale],
  );
  const [day, setDay] = useState<Day>('2026-12-20');
  const [time, setTime] = useState<WallTime>('15:30');
  return (
    <Column>
      <DateTimePicker
        label={words.label}
        format={format}
        labels={words.labels}
        day={day}
        onChangeDay={setDay}
        today={TODAY}
        weekendDays={[5, 6]}
        time={time}
        onChangeTime={setTime}
        timeLabels={words.timeLabels}
      />
    </Column>
  );
}

/**
 * The defaults: Saturday first and every day a workday. No day before today, and Arabic-Indic digits for a reader who
 * chose them (D-062).
 */
export function DateOnly() {
  const words = useWords();
  const format = useMemo(
    () =>
      createFormat({
        locale: words.locale,
        numerals: words.locale === 'ar' ? 'arab' : 'latn',
        timeZone: 'Africa/Cairo',
      }),
    [words.locale],
  );
  const [day, setDay] = useState<Day>('2026-12-22');
  return (
    <Column>
      <DateTimePicker
        label={words.label}
        format={format}
        labels={words.labels}
        day={day}
        onChangeDay={setDay}
        today={TODAY}
        min={TODAY}
      />
    </Column>
  );
}

/** Saturday 9 January 2027, 10:00 in Cairo: the quick chips are resolved at this moment, so the pictures stay. */
const NOW = new Date('2027-01-09T08:00:00Z');
const NOW_DAY: Day = '2027-01-09';
const RELATIVE_TO = { now: NOW, dayStart: '05:20' };

/**
 * What `quickDates()` of `core/time` resolves at that moment (core/time/quick-dates.test.ts): the gallery may not run
 * core, so the days are written here.
 */
const QUICK: readonly { key: QuickDateKey; value: DateValue }[] = [
  { key: 'tomorrow', value: { day: '2027-01-10', time: null } },
  { key: 'after_dhuhr', value: { day: '2027-01-09', time: '12:32' } },
  { key: 'week_end', value: { day: '2027-01-15', time: null } },
  { key: 'next_week', value: { day: '2027-01-22', time: null } },
  { key: 'after_eid', value: { day: '2027-03-12', time: null } },
];

const useReader = () => {
  const { locale } = useWords();
  return useMemo(() => {
    const i18n = createI18n({ locale });
    const format = createFormat({ locale, timeZone: 'Africa/Cairo' });
    const quick = QUICK.map(({ key, value }) => ({ key, label: quickDateLabel(i18n, key), value }));
    return { i18n, format, quick, labels: dateFieldTexts(i18n), label: dueFieldLabel(i18n) };
  }, [locale]);
};

/**
 * The chip: the date first, then how it was said (F2.4 Behavior 6). A near day adds its word, a day without a date
 * says so, and the Hijri line shows under the date for a reader who turned it on.
 */
export function DateChips() {
  const { i18n, format, labels, label, quick } = useReader();
  const weekEnd = quick.find(({ key }) => key === 'week_end');
  const chips = [
    {
      text: dateChipText(i18n, format, {
        day: '2027-01-09',
        time: '12:32',
        relative: quick[1]?.label ?? null,
      }),
    },
    {
      text: dateChipText(i18n, format, {
        day: '2027-01-15',
        time: null,
        relative: weekEnd?.label ?? null,
      }),
    },
    {
      text: dateChipText(
        i18n,
        format,
        { day: '2027-01-10', time: '15:30' },
        { relativeTo: RELATIVE_TO },
      ),
      secondary: format.hijriDate('2027-01-10'),
    },
    { text: null },
  ];
  return (
    <Column>
      {chips.map(({ text, secondary }, index) => (
        <DateChip
          // The list never changes.
          key={index}
          label={label}
          text={text}
          secondary={secondary}
          noneLabel={labels.none}
          onPress={nothing}
        />
      ))}
    </Column>
  );
}

/** The editor that the chip opens: a sheet on a phone, a popover at the chip in a wider window (D-100). */
export function OpenDateEditor() {
  const { i18n, format, labels, label, quick } = useReader();
  const [value, setValue] = useState<DateValue | null>(null);
  // The app stores the key (and `quickDateSpec(key)`), never the words: they are found again at each render.
  const [quickKey, setQuickKey] = useState<string | null>(null);
  const said = currentQuick(quick, quickKey, value);
  return (
    <Column>
      <DateField
        label={label}
        format={format}
        labels={labels}
        text={
          value &&
          dateChipText(
            i18n,
            format,
            { ...value, ...(said && { relative: said.label }) },
            { today: NOW_DAY, relativeTo: RELATIVE_TO },
          )
        }
        secondary={value && format.hijriDate(value.day)}
        value={value}
        quickKey={quickKey}
        onChange={(next, option) => {
          setValue(next);
          setQuickKey(option?.key ?? null);
        }}
        quick={quick}
        today={NOW_DAY}
      />
    </Column>
  );
}
OpenDateEditor.tags = ['press-first', 'all-widths'];
