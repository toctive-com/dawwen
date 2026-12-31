// SPDX-License-Identifier: AGPL-3.0-only
import { createFormat, type Day, type Locale } from '@dawwen/i18n';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  DateChip,
  DateEditor,
  DateField,
  type DateFieldLabels,
  type DateValue,
  type QuickDateOption,
} from '../src/index.js';
import { show } from './show.js';

// jsdom never ends the fade of a sheet, so the sheets here open at once, as with "reduce motion".
const matchMedia = window.matchMedia.bind(window);
beforeEach(() => {
  window.matchMedia = (media) =>
    Object.assign(matchMedia(media), { matches: media.includes('prefers-reduced-motion') });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.matchMedia = matchMedia;
});

const LABELS: Record<Locale, DateFieldLabels> = {
  ar: {
    none: 'من غير ميعاد',
    quick: 'اختيارات سريعة',
    addTime: 'إضافة وقت',
    removeTime: 'إزالة الوقت',
    clear: 'إزالة الميعاد',
    done: 'تم',
    close: 'إغلاق',
    picker: {
      previousMonth: 'الشهر السابق',
      nextMonth: 'الشهر التالي',
      dayOff: 'يوم إجازة',
      today: 'النهارده',
    },
    time: { hour: 'الساعة', minute: 'الدقائق', dayPeriod: 'صباحًا أو مساءً' },
  },
  en: {
    none: 'No date',
    quick: 'Quick picks',
    addTime: 'Add time',
    removeTime: 'Remove time',
    clear: 'Clear date',
    done: 'Done',
    close: 'Close',
    picker: {
      previousMonth: 'Previous month',
      nextMonth: 'Next month',
      dayOff: 'Day off',
      today: 'Today',
    },
    time: { hour: 'Hour', minute: 'Minutes', dayPeriod: 'AM or PM' },
  },
};

// Saturday 9 January 2027 at 10:00 in Cairo, as `quickDates()` resolves it (core/time/quick-dates.test.ts).
const TODAY: Day = '2027-01-09';
const QUICK: QuickDateOption[] = [
  { key: 'tomorrow', label: 'بكرة', value: { day: '2027-01-10', time: null } },
  { key: 'after_dhuhr', label: 'بعد الضهر', value: { day: '2027-01-09', time: '12:32' } },
  { key: 'week_end', label: 'آخر الأسبوع', value: { day: '2027-01-15', time: null } },
];

const format = createFormat({ locale: 'ar', timeZone: 'Africa/Cairo' });
const onChange = vi.fn<(value: DateValue | null, quick: QuickDateOption | null) => void>();

/** A wide window, where the editor is a popover at the chip. jsdom has no layout. */
const wideWindow = () => {
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1024);
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(768);
  fireEvent(window, new Event('resize'));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(100, 100, 200, 48),
  );
};

function Field({ start = null }: { start?: DateValue | null }) {
  const [value, setValue] = useState<DateValue | null>(start);
  const text = value
    ? [format.date(value.day), value.time && format.wallTime(value.time)].filter(Boolean).join(' ')
    : null;
  return (
    <DateField
      label="ميعاد التسليم"
      format={format}
      labels={LABELS.ar}
      text={text}
      secondary={value ? format.hijriDate(value.day) : null}
      value={value}
      onChange={(next, option) => {
        onChange(next, option);
        setValue(next);
      }}
      quick={QUICK}
      today={TODAY}
      testID="due"
    />
  );
}

const chip = () => screen.getByRole('button', { name: /^ميعاد التسليم، / });

test('the chip says the field, the date and the Hijri line, and that it opens a panel', () => {
  show(
    <DateChip
      label="ميعاد التسليم"
      text="الجمعة، 15 يناير · آخر الأسبوع"
      secondary="7 شعبان 1448 هـ"
      noneLabel="من غير ميعاد"
      opens={false}
      onPress={vi.fn()}
    />,
  );
  const button = chip();
  expect(button.getAttribute('aria-label')).toBe(
    'ميعاد التسليم، الجمعة، 15 يناير · آخر الأسبوع، 7 شعبان 1448 هـ',
  );
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(screen.getByText('الجمعة، 15 يناير · آخر الأسبوع')).toBeDefined();
  expect(screen.getByText('7 شعبان 1448 هـ')).toBeDefined();
});

test('without a date the chip says so and shows no secondary line', () => {
  show(
    <DateChip
      label="Due date"
      text={null}
      secondary="7 Shaʻban 1448 AH"
      noneLabel="No date"
      onPress={vi.fn()}
    />,
    'ltr',
  );
  expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Due date, No date');
  expect(screen.queryByText('7 Shaʻban 1448 AH')).toBeNull();
});

test('[F2.4-AC4] a quick chip moves the picker to its day and time', () => {
  const changes = vi.fn<(value: DateValue) => void>();
  function Editor() {
    const [value, setValue] = useState<DateValue>({ day: TODAY, time: null });
    return (
      <DateEditor
        label="ميعاد التسليم"
        format={format}
        labels={LABELS.ar}
        value={value}
        onChange={(next) => {
          changes(next);
          setValue(next);
        }}
        quick={QUICK}
        today={TODAY}
      />
    );
  }
  show(<Editor />);
  const group = screen.getByRole('group', { name: 'اختيارات سريعة' });
  fireEvent.click(within(group).getByRole('checkbox', { name: 'بعد الضهر' }));
  expect(changes).toHaveBeenLastCalledWith({ day: '2027-01-09', time: '12:32' });
  expect(
    within(group).getByRole('checkbox', { name: 'بعد الضهر' }).getAttribute('aria-checked'),
  ).toBe('true');
  // The time part shows the chosen time, on the 12 hour clock with ص and م.
  expect(screen.getAllByRole('spinbutton')[0]?.getAttribute('aria-valuetext')).toBe('12:32 م');
  fireEvent.click(within(group).getByRole('checkbox', { name: 'آخر الأسبوع' }));
  expect(changes).toHaveBeenLastCalledWith({ day: '2027-01-15', time: null });
  expect(screen.queryByRole('spinbutton')).toBeNull();
  expect(screen.getByRole('gridcell', { selected: true }).getAttribute('aria-label')).toMatch(
    /^الجمعة، 15 يناير 2027/,
  );
});

test('a time can be added and taken away', () => {
  const changes = vi.fn<(value: DateValue) => void>();
  function Editor() {
    const [value, setValue] = useState<DateValue>({ day: TODAY, time: null });
    return (
      <DateEditor
        label="ميعاد"
        format={format}
        labels={LABELS.ar}
        value={value}
        onChange={(next) => {
          changes(next);
          setValue(next);
        }}
        quick={[]}
        defaultTime="09:00"
      />
    );
  }
  show(<Editor />);
  expect(screen.queryByRole('group')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'إضافة وقت' }));
  expect(changes).toHaveBeenLastCalledWith({ day: TODAY, time: '09:00' });
  fireEvent.click(screen.getByRole('button', { name: 'إزالة الوقت' }));
  expect(changes).toHaveBeenLastCalledWith({ day: TODAY, time: null });
});

test('[D-036] the week of the editor starts on week_start', () => {
  show(
    <DateEditor
      label="Due date"
      format={createFormat({ locale: 'en', timeZone: 'Africa/Cairo' })}
      labels={LABELS.en}
      value={{ day: TODAY, time: null }}
      onChange={vi.fn()}
      quick={[]}
      weekStart={1}
    />,
    'ltr',
  );
  expect(screen.getAllByRole('columnheader')[0]?.getAttribute('aria-label')).toBe('Monday');
});

test('on a phone the chip opens a sheet; Done saves the new day', async () => {
  onChange.mockClear();
  show(<Field />);
  expect(chip().getAttribute('aria-label')).toBe('ميعاد التسليم، من غير ميعاد');
  fireEvent.click(chip());
  const sheet = await screen.findByRole('dialog', { name: 'ميعاد التسليم' });
  // Without a date, the editor starts on today.
  expect(
    within(sheet).getByRole('gridcell', { selected: true }).getAttribute('aria-label'),
  ).toMatch(/^السبت، 9 يناير 2027/);
  fireEvent.click(within(sheet).getByRole('checkbox', { name: 'بكرة' }));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(within(sheet).getByRole('button', { name: 'تم' }));
  expect(onChange).toHaveBeenLastCalledWith({ day: '2027-01-10', time: null }, QUICK[0]);
  await waitFor(() => {
    expect(chip().getAttribute('aria-expanded')).toBe('false');
  });
  expect(chip().getAttribute('aria-label')).toMatch(/^ميعاد التسليم، الأحد، 10 يناير، .*1448 هـ$/);
});

test('closing the editor keeps the old date', async () => {
  onChange.mockClear();
  show(<Field start={{ day: '2027-01-15', time: null }} />);
  fireEvent.click(chip());
  const sheet = await screen.findByRole('dialog');
  fireEvent.click(within(sheet).getByRole('checkbox', { name: 'بكرة' }));
  fireEvent.click(within(sheet).getByRole('button', { name: 'إغلاق' }));
  await waitFor(() => {
    expect(chip().getAttribute('aria-expanded')).toBe('false');
  });
  expect(onChange).not.toHaveBeenCalled();
  expect(chip().getAttribute('aria-label')).toMatch(/الجمعة، 15 يناير/);
});

test('Clear takes the date away; a field without a date has no Clear', async () => {
  onChange.mockClear();
  show(<Field start={{ day: '2027-01-15', time: '15:30' }} />);
  fireEvent.click(chip());
  const sheet = await screen.findByRole('dialog');
  fireEvent.click(within(sheet).getByRole('button', { name: 'إزالة الميعاد' }));
  expect(onChange).toHaveBeenLastCalledWith(null, null);
  await waitFor(() => {
    expect(chip().getAttribute('aria-expanded')).toBe('false');
  });
  fireEvent.click(chip());
  const again = await screen.findByRole('dialog');
  expect(within(again).queryByRole('button', { name: 'إزالة الميعاد' })).toBeNull();
});

test('[D-100] a wide window opens the editor as a popover at the chip', async () => {
  wideWindow();
  onChange.mockClear();
  show(<Field />);
  fireEvent.click(chip());
  const panel = await screen.findByRole('dialog', { name: 'ميعاد التسليم' });
  expect(within(panel).getByRole('heading', { name: 'ميعاد التسليم' })).toBeDefined();
  expect(within(panel).queryByRole('button', { name: 'إغلاق' })).toBeNull();
  expect(chip().getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(within(panel).getByRole('checkbox', { name: 'آخر الأسبوع' }));
  // A day of the month that is not a quick chip's day: no phrase goes with it.
  fireEvent.click(within(panel).getByRole('gridcell', { name: /^الخميس، 14 يناير/ }));
  fireEvent.click(within(panel).getByRole('button', { name: 'تم' }));
  expect(onChange).toHaveBeenLastCalledWith({ day: '2027-01-14', time: null }, null);
});
