// SPDX-License-Identifier: AGPL-3.0-only
import { createFormat, type Day, type Locale } from '@dawwen/i18n';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  currentQuick,
  DateChip,
  type DateDraft,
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

function Field({
  start = null,
  startQuick = null,
  quick = QUICK,
}: {
  start?: DateValue | null;
  startQuick?: string | null;
  quick?: QuickDateOption[];
}) {
  const [value, setValue] = useState<DateValue | null>(start);
  const [quickKey, setQuickKey] = useState<string | null>(startQuick);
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
      quickKey={quickKey}
      onChange={(next, option) => {
        onChange(next, option);
        setValue(next);
        setQuickKey(option?.key ?? null);
      }}
      quick={quick}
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

const changes = vi.fn<(value: DateDraft) => void>();

function Editor({
  quick = QUICK,
  start = { day: TODAY, time: null, quick: null },
}: {
  quick?: QuickDateOption[];
  start?: DateDraft;
}) {
  const [value, setValue] = useState<DateDraft>(start);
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
      quick={quick}
      today={TODAY}
      defaultTime="09:00"
    />
  );
}

const quickChip = (name: string) =>
  within(screen.getByRole('group', { name: 'اختيارات سريعة' })).getByRole('checkbox', { name });
const checked = () =>
  within(screen.getByRole('group', { name: 'اختيارات سريعة' }))
    .getAllByRole('checkbox')
    .filter((chip) => chip.getAttribute('aria-checked') === 'true')
    .map((chip) => chip.getAttribute('aria-label'));

test('[F2.4-AC4] a quick chip moves the picker to its day and time', () => {
  show(<Editor />);
  fireEvent.click(quickChip('بعد الضهر'));
  expect(changes).toHaveBeenLastCalledWith({
    day: '2027-01-09',
    time: '12:32',
    quick: 'after_dhuhr',
  });
  expect(checked()).toEqual(['بعد الضهر']);
  // The time part shows the chosen time, on the 12 hour clock with ص and م.
  expect(screen.getAllByRole('spinbutton')[0]?.getAttribute('aria-valuetext')).toBe('12:32 م');
  fireEvent.click(quickChip('آخر الأسبوع'));
  expect(changes).toHaveBeenLastCalledWith({ day: '2027-01-15', time: null, quick: 'week_end' });
  expect(screen.queryByRole('spinbutton')).toBeNull();
  expect(screen.getByRole('gridcell', { selected: true }).getAttribute('aria-label')).toMatch(
    /^الجمعة، 15 يناير 2027/,
  );
});

// Thursday 2027-01-14: «بكرة» and «آخر الأسبوع» are both Friday 15 (quickDates, core/time/quick-dates.test.ts).
const THURSDAY: QuickDateOption[] = [
  { key: 'tomorrow', label: 'بكرة', value: { day: '2027-01-15', time: null } },
  { key: 'week_end', label: 'آخر الأسبوع', value: { day: '2027-01-15', time: null } },
  { key: 'next_week', label: 'الأسبوع الجاي', value: { day: '2027-01-22', time: null } },
];

test('two chips on the same day: only the pressed one is chosen', () => {
  show(<Editor quick={THURSDAY} start={{ day: '2027-01-14', time: null, quick: null }} />);
  fireEvent.click(quickChip('آخر الأسبوع'));
  expect(changes).toHaveBeenLastCalledWith({ day: '2027-01-15', time: null, quick: 'week_end' });
  expect(checked()).toEqual(['آخر الأسبوع']);
  fireEvent.click(quickChip('بكرة'));
  expect(checked()).toEqual(['بكرة']);
});

test('a day or a time changed by hand is no quick chip any more, even on the same day', () => {
  show(<Editor quick={THURSDAY} start={{ day: '2027-01-14', time: null, quick: null }} />);
  fireEvent.click(quickChip('آخر الأسبوع'));
  fireEvent.click(screen.getByRole('gridcell', { name: /^السبت، 16 يناير/ }));
  fireEvent.click(screen.getByRole('gridcell', { name: /^الجمعة، 15 يناير/ }));
  expect(changes).toHaveBeenLastCalledWith({ day: '2027-01-15', time: null, quick: null });
  expect(checked()).toEqual([]);
  fireEvent.click(quickChip('آخر الأسبوع'));
  fireEvent.click(screen.getByRole('button', { name: 'إضافة وقت' }));
  expect(changes).toHaveBeenLastCalledWith({ day: '2027-01-15', time: '09:00', quick: null });
  expect(checked()).toEqual([]);
});

test('a time can be added and taken away', () => {
  show(<Editor quick={[]} />);
  expect(screen.queryByRole('group')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'إضافة وقت' }));
  expect(changes).toHaveBeenLastCalledWith({ day: TODAY, time: '09:00', quick: null });
  fireEvent.click(screen.getByRole('button', { name: 'إزالة الوقت' }));
  expect(changes).toHaveBeenLastCalledWith({ day: TODAY, time: null, quick: null });
});

test('[D-036] the week of the editor starts on week_start', () => {
  show(
    <DateEditor
      label="Due date"
      format={createFormat({ locale: 'en', timeZone: 'Africa/Cairo' })}
      labels={LABELS.en}
      value={{ day: TODAY, time: null, quick: null }}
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

// Thursday 2027-03-11, the last day of Eid al-Fitr 1448: «بكرة», «آخر الأسبوع» and «بعد العيد» are all Friday 12
// (quickDates, core/time/quick-dates.test.ts).
const EID_LAST_DAY: QuickDateOption[] = [
  { key: 'tomorrow', label: 'بكرة', value: { day: '2027-03-12', time: null } },
  { key: 'week_end', label: 'آخر الأسبوع', value: { day: '2027-03-12', time: null } },
  { key: 'after_eid', label: 'بعد العيد', value: { day: '2027-03-12', time: null } },
];

test('Done saves the chip that was pressed, not the first one on the same day', async () => {
  onChange.mockClear();
  show(<Field quick={EID_LAST_DAY} start={{ day: '2027-03-11', time: null }} />);
  fireEvent.click(chip());
  let sheet = await screen.findByRole('dialog');
  fireEvent.click(within(sheet).getByRole('checkbox', { name: 'بعد العيد' }));
  fireEvent.click(within(sheet).getByRole('button', { name: 'تم' }));
  expect(onChange).toHaveBeenLastCalledWith({ day: '2027-03-12', time: null }, EID_LAST_DAY[2]);
  await waitFor(() => {
    expect(chip().getAttribute('aria-expanded')).toBe('false');
  });

  // Open again: the saved chip is the chosen one, and Done without a change saves nothing.
  fireEvent.click(chip());
  sheet = (await screen.findAllByRole('dialog')).at(-1)!;
  const chosen = within(sheet)
    .getAllByRole('checkbox')
    .filter((box) => box.getAttribute('aria-checked') === 'true')
    .map((box) => box.getAttribute('aria-label'));
  expect(chosen).toEqual(['بعد العيد']);
  fireEvent.click(within(sheet).getByRole('button', { name: 'تم' }));
  expect(onChange).toHaveBeenCalledTimes(1);

  // Another chip on the same day is a change: its phrase is saved.
  await waitFor(() => {
    expect(chip().getAttribute('aria-expanded')).toBe('false');
  });
  fireEvent.click(chip());
  sheet = (await screen.findAllByRole('dialog')).at(-1)!;
  fireEvent.click(within(sheet).getByRole('checkbox', { name: 'آخر الأسبوع' }));
  fireEvent.click(within(sheet).getByRole('button', { name: 'تم' }));
  expect(onChange).toHaveBeenLastCalledWith({ day: '2027-03-12', time: null }, EID_LAST_DAY[1]);
});

test('a saved chip whose day has moved on is not chosen again', async () => {
  // Saved as «آخر الأسبوع» for Sunday 10 January; today (Saturday 9) «آخر الأسبوع» is the 15th.
  show(<Field start={{ day: '2027-01-10', time: null }} startQuick="week_end" />);
  fireEvent.click(chip());
  const sheet = await screen.findByRole('dialog');
  expect(
    within(sheet)
      .getAllByRole('checkbox')
      .filter((box) => box.getAttribute('aria-checked') === 'true'),
  ).toEqual([]);
});

test('currentQuick keeps a saved phrase only while its chip still gives the saved value', () => {
  expect(currentQuick(QUICK, 'tomorrow', { day: '2027-01-10', time: null })).toBe(QUICK[0]);
  expect(currentQuick(QUICK, 'tomorrow', { day: '2027-01-09', time: null })).toBeNull();
  expect(currentQuick(QUICK, 'after_dhuhr', { day: '2027-01-09', time: '12:00' })).toBeNull();
  expect(currentQuick(QUICK, null, { day: '2027-01-10', time: null })).toBeNull();
  expect(currentQuick(QUICK, 'tomorrow', null)).toBeNull();
});
