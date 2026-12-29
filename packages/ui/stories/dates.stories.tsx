// SPDX-License-Identifier: AGPL-3.0-only
import { createFormat, type Day, type WallTime } from '@dawwen/i18n';
import { useMemo, useState } from 'react';
import { DateTimePicker } from '../src/index.js';
import { Column } from './layout.js';
import { useTexts } from './texts.js';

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
