// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import type { CalendarDay } from '../time/context.js';
import { isoDate, type LocalDate, parseIsoDate } from '../time/zone.js';
import { type CalendarOverrideRow, calendarProvider } from './provider.js';

const date = (text: string) => parseIsoDate(text) as LocalDate;

let next = 0;
const row = (fields: Partial<CalendarOverrideRow>): CalendarOverrideRow => ({
  id: `row-${(next += 1)}`,
  user_id: null,
  workspace_id: null,
  kind: 'public_holiday',
  name: 'شم النسيم',
  name_alt: null,
  start_date: '2027-05-03',
  end_date: '2027-05-03',
  hijri_year: null,
  holiday_key: null,
  source: 'curated',
  confirmed_at: null,
  updated_at: '2026-12-01T00:00:00Z',
  deleted_at: null,
  ...fields,
});

const show = (days: CalendarDay[]) =>
  days.map(
    (day) => `${day.key ?? day.name} ${isoDate(day.start)}…${isoDate(day.end)} ${day.source}`,
  );

const daysOf = (provider: ReturnType<typeof calendarProvider>, from: string, to: string) =>
  show(provider.days(date(from), date(to)));

describe('the stub provider (no rows until T7.2-01)', () => {
  test('serves the computed and curated built-in days that touch the range', () => {
    expect(daysOf(calendarProvider(), '2027-02-01', '2027-03-10')).toEqual([
      'ramadan 2027-02-08…2027-03-08 computed',
      'eid_fitr 2027-03-09…2027-03-11 computed',
    ]);
    // A span that began before the range still touches it.
    expect(daysOf(calendarProvider(), '2027-03-01', '2027-03-01')).toEqual([
      'ramadan 2027-02-08…2027-03-08 computed',
    ]);
  });

  test('crosses years', () => {
    expect(daysOf(calendarProvider(), '2027-12-30', '2028-01-08')).toEqual([
      'coptic_christmas 2028-01-07…2028-01-07 curated',
    ]);
  });

  test('marks nothing as confirmed', () => {
    expect(
      calendarProvider()
        .days(date('2027-01-01'), date('2027-12-31'))
        .every((d) => !d.confirmed),
    ).toBe(true);
  });
});

describe('overrides', () => {
  test.each(['Ramadan', 'رمضان ١٤٤٨', 'شهر رمضان', 'Ramadan 2027'])(
    'an owner Ramadan named %s replaces the computed one: Hijri kinds are one per Hijri year',
    (name) => {
      const provider = calendarProvider({
        rows: [
          row({
            kind: 'ramadan',
            name,
            start_date: '2027-02-09',
            end_date: '2027-03-09',
            hijri_year: 1448,
            source: 'user',
          }),
        ],
      });
      expect(daysOf(provider, '2027-02-01', '2027-02-28')).toEqual([
        'ramadan 2027-02-09…2027-03-09 user',
      ]);
    },
  );

  test('shifting Ramadan does not move Eid al-Fitr: each row is confirmed on its own', () => {
    const provider = calendarProvider({
      rows: [
        row({
          kind: 'ramadan',
          name: 'رمضان',
          start_date: '2027-02-09',
          end_date: '2027-03-09',
          source: 'user',
        }),
      ],
    });
    expect(daysOf(provider, '2027-03-09', '2027-03-09')).toEqual([
      'ramadan 2027-02-09…2027-03-09 user',
      'eid_fitr 2027-03-09…2027-03-11 computed',
    ]);
  });

  test.each([
    ['إجازة ٦ أكتوبر', null, null],
    ['عيد القوات المسلّحة', null, null],
    ['إجازة رسمية', 'Armed Forces Day (moved)', null],
    ['إجازة رسمية', null, 'armed_forces_day'],
  ])('a decree move named %s / %s / key %s replaces 6 October', (name, nameAlt, key) => {
    const provider = calendarProvider({
      rows: [
        row({
          name,
          name_alt: nameAlt,
          holiday_key: key,
          start_date: '2027-10-07',
          end_date: '2027-10-07',
          source: 'user',
        }),
      ],
    });
    expect(daysOf(provider, '2027-10-01', '2027-10-31')).toEqual([
      'armed_forces_day 2027-10-07…2027-10-07 user',
    ]);
  });

  test('a decree row whose name names no holiday stands beside the built-in day', () => {
    const provider = calendarProvider({
      rows: [
        row({
          name: 'إجازة رسمية',
          start_date: '2027-10-07',
          end_date: '2027-10-07',
          source: 'user',
        }),
      ],
    });
    expect(daysOf(provider, '2027-10-01', '2027-10-31')).toEqual([
      'armed_forces_day 2027-10-06…2027-10-06 curated',
      'إجازة رسمية 2027-10-07…2027-10-07 user',
    ]);
  });

  test('an owner-shifted Ramadan wins over the computed one (AC9)', () => {
    const provider = calendarProvider({
      rows: [
        row({
          kind: 'ramadan',
          name: 'رمضان',
          start_date: '2027-02-09',
          end_date: '2027-03-09',
          hijri_year: 1448,
          source: 'user',
        }),
      ],
    });
    const [ramadan] = provider.days(date('2027-02-01'), date('2027-02-28'));
    expect(ramadan).toMatchObject({
      kind: 'ramadan',
      key: 'ramadan',
      source: 'user',
      confirmed: true,
    });
    expect(isoDate(ramadan?.start as LocalDate)).toBe('2027-02-09');
    expect(provider.days(date('2027-02-01'), date('2027-02-28'))).toHaveLength(1);
  });

  test('a Hijri row without hijri_year is matched by the Hijri year of its start', () => {
    const provider = calendarProvider({
      rows: [
        row({
          kind: 'eid_fitr',
          name: 'عيد الفطر',
          start_date: '2027-03-10',
          end_date: '2027-03-13',
          source: 'user',
        }),
      ],
    });
    expect(daysOf(provider, '2027-03-09', '2027-03-20')).toEqual([
      'eid_fitr 2027-03-10…2027-03-13 user',
    ]);
  });

  test('a decree move confirmed by the owner wins over the curated day, even into another week (D-041)', () => {
    const provider = calendarProvider({
      rows: [
        row({
          name: 'عيد القوات المسلحة',
          start_date: '2027-10-07',
          end_date: '2027-10-07',
          source: 'user',
        }),
      ],
    });
    expect(daysOf(provider, '2027-10-01', '2027-10-31')).toEqual([
      'armed_forces_day 2027-10-07…2027-10-07 user',
    ]);
  });

  test('a stored curated row replaces the built-in one; a confirmed one is confirmed', () => {
    const provider = calendarProvider({
      rows: [row({ confirmed_at: '2026-12-20T00:00:00Z' })],
    });
    const [sham] = provider.days(date('2027-05-03'), date('2027-05-03'));
    expect(sham).toMatchObject({ key: 'sham_el_nessim', source: 'curated', confirmed: true });
  });

  test('a computed row does not replace a curated one', () => {
    const provider = calendarProvider({
      rows: [row({ source: 'computed', start_date: '2027-05-04', end_date: '2027-05-04' })],
    });
    expect(daysOf(provider, '2027-05-01', '2027-05-10')).toEqual([
      'labour_day 2027-05-01…2027-05-01 curated',
      'sham_el_nessim 2027-05-03…2027-05-03 curated',
    ]);
  });

  test('among the owner rows, the narrower scope, then the confirmed, then the latest wins', () => {
    const tenant = row({ source: 'user', start_date: '2027-05-04', end_date: '2027-05-04' });
    const workspace = row({
      source: 'user',
      workspace_id: 'w',
      start_date: '2027-05-06',
      end_date: '2027-05-06',
    });
    const user = row({
      source: 'user',
      user_id: 'u',
      start_date: '2027-05-05',
      end_date: '2027-05-05',
    });
    expect(
      daysOf(calendarProvider({ rows: [workspace, tenant, user] }), '2027-05-02', '2027-05-09'),
    ).toEqual(['sham_el_nessim 2027-05-06…2027-05-06 user']);
    const older = row({
      updated_at: '2026-01-01T00:00:00Z',
      start_date: '2027-05-04',
      end_date: '2027-05-04',
    });
    const newer = row({
      updated_at: '2026-06-01T00:00:00Z',
      start_date: '2027-05-05',
      end_date: '2027-05-05',
    });
    expect(
      daysOf(
        calendarProvider({ rows: [newer, older], builtIn: false }),
        '2027-05-01',
        '2027-05-09',
      ),
    ).toEqual(['sham_el_nessim 2027-05-05…2027-05-05 curated']);
    const confirmed = row({
      confirmed_at: '2026-01-01T00:00:00Z',
      updated_at: '2025-01-01T00:00:00Z',
    });
    expect(
      calendarProvider({ rows: [newer, confirmed], builtIn: false }).days(
        date('2027-05-01'),
        date('2027-05-09'),
      )[0],
    ).toMatchObject({ confirmed: true });
  });

  test('ignores deleted rows and rows with broken dates', () => {
    const provider = calendarProvider({
      builtIn: false,
      rows: [
        row({ deleted_at: '2026-12-01T00:00:00Z' }),
        row({ start_date: '2027-02-30' }),
        row({ start_date: '2027-05-04', end_date: '2027-05-03' }),
      ],
    });
    expect(provider.days(date('2027-01-01'), date('2027-12-31'))).toEqual([]);
  });

  test('keeps every day off as its own row, and names that are not built in', () => {
    const provider = calendarProvider({
      builtIn: false,
      rows: [
        row({
          kind: 'company_day_off',
          name: 'إجازة الشركة',
          start_date: '2027-05-04',
          end_date: '2027-05-04',
          source: 'user',
        }),
        row({
          kind: 'company_day_off',
          name: 'إجازة الشركة',
          start_date: '2027-05-04',
          end_date: '2027-05-05',
          source: 'user',
        }),
        row({
          kind: 'personal_day_off',
          name: 'سفر',
          start_date: '2027-05-10',
          end_date: '2027-05-12',
          source: 'user',
        }),
        row({ name: 'إجازة محلية', start_date: '2027-05-20', end_date: '2027-05-20' }),
      ],
    });
    expect(daysOf(provider, '2027-05-01', '2027-05-31')).toEqual([
      'إجازة الشركة 2027-05-04…2027-05-04 user',
      'إجازة الشركة 2027-05-04…2027-05-05 user',
      'سفر 2027-05-10…2027-05-12 user',
      'إجازة محلية 2027-05-20…2027-05-20 curated',
    ]);
  });
});
