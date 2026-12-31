// SPDX-License-Identifier: AGPL-3.0-only
import { createFormat, type Day, type Locale, type WallTime } from '@dawwen/i18n';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { DateTimePicker, type DateTimePickerProps, TimePicker } from '../src/index.js';
import { show } from './show.js';

afterEach(cleanup);

const LABELS = {
  ar: {
    previousMonth: 'الشهر اللي فات',
    nextMonth: 'الشهر الجاي',
    dayOff: 'يوم أجازة',
    today: 'النهارده',
  },
  en: {
    previousMonth: 'Previous month',
    nextMonth: 'Next month',
    dayOff: 'Day off',
    today: 'Today',
  },
};
const TIME_LABELS = {
  ar: { hour: 'الساعة', minute: 'الدقايق', dayPeriod: 'الصبح ولا بالليل' },
  en: { hour: 'Hour', minute: 'Minutes', dayPeriod: 'AM or PM' },
};

const onDay = vi.fn<(day: Day) => void>();
const onTime = vi.fn<(time: WallTime) => void>();

function Picker({
  locale = 'ar',
  withTime = false,
  start = '2026-12-19',
  startTime = '15:30',
  clock = 12,
  ...rest
}: {
  locale?: Locale;
  withTime?: boolean;
  start?: Day;
  startTime?: WallTime;
  clock?: 12 | 24;
} & Partial<Pick<DateTimePickerProps, 'weekStart' | 'weekendDays' | 'min' | 'max' | 'today'>>) {
  const [day, setDay] = useState<Day>(start);
  const [time, setTime] = useState<WallTime>(startTime);
  const format = createFormat({ locale, timeZone: 'Africa/Cairo', clock });
  const common = {
    label: locale === 'ar' ? 'ميعاد التسليم' : 'Due date',
    format,
    labels: LABELS[locale],
    day,
    onChangeDay: (next: Day) => {
      onDay(next);
      setDay(next);
    },
    ...rest,
  };
  return withTime ? (
    <DateTimePicker
      {...common}
      time={time}
      timeLabels={TIME_LABELS[locale]}
      onChangeTime={(next) => {
        onTime(next);
        setTime(next);
      }}
    />
  ) : (
    <DateTimePicker {...common} />
  );
}

const grid = () => screen.getByRole('grid');
const headers = () => within(grid()).getAllByRole('columnheader');
const chosen = () => within(grid()).getByRole('gridcell', { selected: true });
/** Down and up, as a real key: a press runs when the key goes up. */
const key = (name: string, extra: object = {}) => {
  fireEvent.keyDown(document.activeElement!, { key: name, ...extra });
  fireEvent.keyUp(document.activeElement!, { key: name, ...extra });
};

test('[D-036] the week starts on Saturday, and on the day of time_prefs when there is one', () => {
  show(<Picker />);
  expect(screen.getByRole('grid', { name: 'ميعاد التسليم' })).toBeDefined();
  expect(headers().map((header) => header.textContent)).toEqual([
    'س',
    'ح',
    'ن',
    'ث',
    'ر',
    'خ',
    'ج',
  ]);
  expect(headers()[0]?.getAttribute('aria-label')).toBe('السبت');
  cleanup();
  show(<Picker locale="en" weekStart={1} />, 'ltr');
  expect(headers().map((header) => header.textContent)).toEqual([
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
    'Sun',
  ]);
});

test('the Gregorian date comes first and the Hijri one under it', () => {
  show(<Picker />);
  expect(screen.getByText('ديسمبر 2026')).toBeDefined();
  // December 2026 runs from Jumada al-Akhirah into Rajab.
  expect(screen.getByText('جمادى الآخرة 1448 هـ – رجب 1448 هـ')).toBeDefined();
  const day = chosen();
  expect(day.getAttribute('aria-label')).toBe('السبت، 19 ديسمبر 2026، 10 رجب 1448 هـ');
  // What shows is behind the button, which has only the name.
  expect(day.parentElement?.textContent).toBe('1910');
  expect(screen.getByText('السبت، 19 ديسمبر 2026')).toBeDefined();
  expect(screen.getByText('10 رجب 1448 هـ')).toBeDefined();
});

test('digits follow the setting of the reader (D-062)', () => {
  function Arabic() {
    const format = createFormat({ locale: 'ar', numerals: 'arab', timeZone: 'Africa/Cairo' });
    return (
      <DateTimePicker
        label="ميعاد"
        format={format}
        labels={LABELS.ar}
        day="2026-12-19"
        onChangeDay={onDay}
      />
    );
  }
  show(<Arabic />);
  expect(chosen().parentElement?.textContent).toBe('١٩١٠');
  expect(screen.getByText('ديسمبر ٢٠٢٦')).toBeDefined();
});

test('[D-097] days off are shaded and said, and can still be chosen', () => {
  onDay.mockClear();
  show(<Picker weekendDays={[5, 6]} />);
  const friday = screen.getByRole('gridcell', { name: /^الجمعة، 25 ديسمبر/ });
  expect(friday.getAttribute('aria-label')).toMatch(/، يوم أجازة$/);
  const shade = getComputedStyle(friday.parentElement!).backgroundColor;
  expect(shade).not.toBe('');
  expect(shade).not.toBe('rgba(0, 0, 0, 0)');
  const sunday = screen.getByRole('gridcell', { name: /^الأحد، 20 ديسمبر/ });
  expect(sunday.getAttribute('aria-label')).not.toMatch(/أجازة/);
  expect(getComputedStyle(sunday.parentElement!).backgroundColor).not.toBe(shade);
  fireEvent.click(friday);
  expect(onDay).toHaveBeenLastCalledWith('2026-12-25');
});

test('no day is off by default (D-097)', () => {
  show(<Picker />);
  const labels = within(grid())
    .getAllByRole('gridcell')
    .map((cell) => cell.getAttribute('aria-label') ?? '');
  expect(labels.some((label) => label.includes('أجازة'))).toBe(false);
});

test('today has a ring and says so', () => {
  show(<Picker today="2026-12-18" />);
  const today = screen.getByRole('gridcell', { name: /^الجمعة، 18 ديسمبر 2026، .*، النهارده$/ });
  expect(getComputedStyle(today.parentElement!).borderTopColor).not.toBe('transparent');
});

test('a press chooses a day, and the buttons turn the month', () => {
  onDay.mockClear();
  show(<Picker />);
  fireEvent.click(screen.getByRole('gridcell', { name: /^الخميس، 24 ديسمبر/ }));
  expect(onDay).toHaveBeenLastCalledWith('2026-12-24');
  fireEvent.click(chosen());
  expect(onDay).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'الشهر الجاي' }));
  expect(screen.getByText('يناير 2027')).toBeDefined();
  expect(within(grid()).queryByRole('gridcell', { selected: true })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'الشهر اللي فات' }));
  fireEvent.click(screen.getByRole('button', { name: 'الشهر اللي فات' }));
  expect(screen.getByText('نوفمبر 2026')).toBeDefined();
});

test('days outside the range cannot be chosen, and the month stops there', () => {
  onDay.mockClear();
  show(<Picker min="2026-12-15" max="2026-12-31" />);
  const early = screen.getByRole('gridcell', { name: /^الاثنين، 14 ديسمبر/ });
  expect(early.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(early);
  expect(onDay).not.toHaveBeenCalled();
  for (const name of ['الشهر اللي فات', 'الشهر الجاي']) {
    expect(screen.getByRole('button', { name }).getAttribute('aria-disabled')).toBe('true');
  }
});

test.each([
  ['rtl', 'ar', 'ArrowLeft', 'ArrowRight'],
  ['ltr', 'en', 'ArrowRight', 'ArrowLeft'],
] as const)(
  'the keyboard moves through the days as they look (%s)',
  (direction, locale, next, previous) => {
    onDay.mockClear();
    show(<Picker locale={locale} />, direction);
    const stops = within(grid())
      .getAllByRole('gridcell')
      .filter((cell) => cell.tabIndex === 0);
    expect(stops).toEqual([chosen()]);
    chosen().focus();
    const at = () => document.activeElement?.getAttribute('aria-label') ?? '';
    key(next);
    expect(at()).toMatch(locale === 'ar' ? /^الأحد، 20 ديسمبر/ : /^Sunday, December 20/);
    key(previous);
    key(previous);
    expect(at()).toMatch(locale === 'ar' ? /^الجمعة، 18 ديسمبر/ : /^Friday, December 18/);
    key('ArrowDown');
    expect(at()).toMatch(/25/);
    key('ArrowUp');
    key('Home'); // the week of 18 December starts on Saturday 12 December
    expect(at()).toMatch(/12/);
    key('End');
    expect(at()).toMatch(/18/);
    expect(onDay).not.toHaveBeenCalled();
    key('Enter');
    expect(onDay).toHaveBeenLastCalledWith('2026-12-18');
    key('PageDown');
    expect(at()).toMatch(locale === 'ar' ? /^الاثنين، 18 يناير 2027/ : /^Monday, January 18, 2027/);
    key('PageUp', { shiftKey: true });
    expect(at()).toMatch(/2026/);
    key(' ');
    expect(onDay).toHaveBeenLastCalledWith('2026-01-18');
    key('ArrowDown', { altKey: true });
    expect(at()).toMatch(/18/);
  },
);

test('the keyboard stays inside the range', () => {
  show(<Picker min="2026-12-15" max="2026-12-20" />);
  chosen().focus();
  key('ArrowDown');
  expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^الأحد، 20 ديسمبر/);
  key('PageUp');
  expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^الثلاثاء، 15 ديسمبر/);
});

test('a day chosen elsewhere, such as by a chip, shows its month', () => {
  function WithChip() {
    const [day, setDay] = useState<Day>('2026-12-19');
    const format = createFormat({ locale: 'ar', timeZone: 'Africa/Cairo' });
    return (
      <>
        <button
          type="button"
          onClick={() => {
            setDay('2027-02-03');
          }}
        >
          chip
        </button>
        <DateTimePicker
          label="ميعاد"
          format={format}
          labels={LABELS.ar}
          day={day}
          onChangeDay={setDay}
        />
      </>
    );
  }
  show(<WithChip />);
  fireEvent.click(screen.getByText('chip'));
  expect(screen.getByText('فبراير 2027')).toBeDefined();
  expect(chosen().getAttribute('aria-label')).toMatch(/^الأربعاء، 3 فبراير 2027/);
});

test('without onChangeTime there is no time', () => {
  show(<Picker />);
  expect(screen.queryByRole('spinbutton')).toBeNull();
});

test('a time on a 12 hour clock with ص and م', () => {
  onTime.mockClear();
  show(<Picker withTime />);
  const hour = screen.getByRole('spinbutton', { name: 'الساعة' });
  const minute = screen.getByRole('spinbutton', { name: 'الدقايق' });
  expect(hour.textContent).toBe('3');
  expect(minute.textContent).toBe('30');
  expect(hour.getAttribute('aria-valuetext')).toBe('3:30 م');
  expect(hour.getAttribute('aria-valuenow')).toBe('3');
  expect(screen.getByRole('radiogroup', { name: 'الصبح ولا بالليل' })).toBeDefined();
  expect(screen.getByRole('radio', { checked: true }).textContent).toBe('م');

  hour.focus();
  key('ArrowUp');
  expect(onTime).toHaveBeenLastCalledWith('16:30');
  minute.focus();
  key('ArrowDown');
  expect(onTime).toHaveBeenLastCalledWith('16:25');
  fireEvent.click(screen.getByRole('radio', { name: 'ص' }));
  expect(onTime).toHaveBeenLastCalledWith('04:25');
  expect(screen.getByRole('spinbutton', { name: 'الساعة' }).getAttribute('aria-valuetext')).toBe(
    '4:25 ص',
  );
});

test.each([
  ['11:00', 'ArrowUp', '00:00'],
  ['12:00', 'ArrowDown', '23:00'],
  ['00:00', 'ArrowDown', '11:00'],
  ['23:00', 'ArrowUp', '12:00'],
] as const)(
  'on a 12 hour clock, the hour %s with %s goes to %s and keeps its half of the day',
  (from, arrow, to) => {
    onTime.mockClear();
    show(<Picker withTime startTime={from} />);
    screen.getByRole('spinbutton', { name: 'الساعة' }).focus();
    key(arrow);
    expect(onTime).toHaveBeenLastCalledWith(to);
  },
);

test.each([
  ['10:07', 'ArrowUp', '10:10'],
  ['10:07', 'ArrowDown', '10:05'],
  ['10:55', 'ArrowUp', '10:00'],
  ['10:00', 'ArrowDown', '10:55'],
] as const)('minutes jump to the next step: %s with %s is %s', (from, arrow, to) => {
  onTime.mockClear();
  show(<Picker withTime startTime={from} />);
  screen.getByRole('spinbutton', { name: 'الدقايق' }).focus();
  key(arrow);
  expect(onTime).toHaveBeenLastCalledWith(to);
});

test('a 24 hour clock has no ص and م', () => {
  onTime.mockClear();
  show(<Picker withTime clock={24} startTime="23:30" />);
  expect(screen.queryByRole('radiogroup')).toBeNull();
  const hour = screen.getByRole('spinbutton', { name: 'الساعة' });
  expect(hour.textContent).toBe('23');
  hour.focus();
  key('ArrowUp');
  expect(onTime).toHaveBeenLastCalledWith('00:30');
});

test('the arrows above and below a number are for fingers, and screen readers skip them', () => {
  onTime.mockClear();
  show(<Picker withTime />);
  // Only the numbers, the months and the choice of ص and م are named controls.
  expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
    'الشهر اللي فات',
    'الشهر الجاي',
  ]);
  const hour = screen.getByRole('spinbutton', { name: 'الساعة' });
  const [up] = hour.parentElement!.querySelectorAll('[aria-hidden="true"][tabindex="-1"]');
  fireEvent.click(up!);
  expect(onTime).toHaveBeenLastCalledWith('16:30');
});

test('the hour stands left of the minutes in Arabic too, as in 3:30 م', () => {
  show(<Picker withTime />);
  const hour = screen.getByRole('spinbutton', { name: 'الساعة' });
  expect(hour.closest('[dir="ltr"]')).not.toBeNull();
});

test('the time alone, without a month, such as the time of the morning brief', () => {
  onTime.mockClear();
  show(
    <TimePicker
      format={createFormat({ locale: 'en', timeZone: 'Africa/Cairo' })}
      time="08:00"
      onChangeTime={onTime}
      timeLabels={TIME_LABELS.en}
      testID="brief"
    />,
    'ltr',
  );
  expect(screen.queryByRole('grid')).toBeNull();
  const minute = screen.getByRole('spinbutton', { name: 'Minutes' });
  expect(minute.getAttribute('aria-valuetext')).toBe('8:00 AM');
  minute.focus();
  key('ArrowUp');
  // Five minutes a step, as in the picker with a day.
  expect(onTime).toHaveBeenLastCalledWith('08:05');
  expect(screen.getByTestId('brief')).toBeTruthy();
});
