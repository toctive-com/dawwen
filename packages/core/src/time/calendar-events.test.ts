// SPDX-License-Identifier: AGPL-3.0-only
// R16 (Hijri events) and R21 (Egyptian public holidays) through `core/calendar`, with the clock injected.
import { describe, expect, test } from 'vitest';
import { umAlQura } from '../calendar/hijri.js';
import { type CalendarOverrideRow, calendarProvider } from '../calendar/provider.js';
import { type HolidayQuery, resolveHijriEvent, resolveHoliday } from './calendar-events.js';
import { type CalendarDay, resolveContext, type ResolveContextInput } from './context.js';
import { resolveEgyptianExpression, type ResolveResult } from './resolve.js';
import type { WhenPoint, WhenSpec } from './when-spec.js';
import { parseIsoDate, type LocalDate } from './zone.js';

const fail = () => {
  throw new Error('prayer times were not expected');
};

const context = (now: string, fields: Partial<ResolveContextInput> = {}) =>
  resolveContext({
    now: new Date(now),
    prayer_times: fail,
    hijri: umAlQura,
    calendar: calendarProvider(),
    ...fields,
  });

const point = (raw: string, fields: Partial<WhenPoint> = {}): WhenPoint => ({
  raw,
  anchor: 'hijri_event',
  weekday: null,
  qualifier: null,
  week_part: null,
  month_part: null,
  date: null,
  hijri_event: null,
  offset: null,
  part_of_day: null,
  time: null,
  ...fields,
});

const spec = (raw: string, fields: Partial<WhenSpec> = {}): WhenSpec => ({
  ...point(raw),
  v: 1,
  role: 'due',
  relation: 'on',
  range_end: null,
  recurrence: null,
  fuzzy: null,
  ambiguity_hint: 'none',
  ...fields,
});

const offset = (fields: Partial<NonNullable<WhenSpec['offset']>>) => ({
  minutes: 0,
  hours: 0,
  days: 0,
  weeks: 0,
  months: 0,
  ...fields,
});

const userRow = (fields: Partial<CalendarOverrideRow>): CalendarOverrideRow => ({
  id: 'override',
  user_id: null,
  workspace_id: null,
  kind: 'public_holiday',
  name: '',
  name_alt: null,
  start_date: '',
  end_date: '',
  hijri_year: null,
  holiday_key: null,
  source: 'user',
  confirmed_at: null,
  updated_at: '2026-12-20T00:00:00Z',
  deleted_at: null,
  ...fields,
});

function resolved(result: ResolveResult) {
  if (!result.ok) throw new Error(`not resolved: ${JSON.stringify(result)}`);
  return result.resolution;
}

// Cairo, Tuesday 29 December 2026, 10:00 (UTC+2).
const NOW = '2026-12-29T08:00:00Z';

describe('R16: Hijri events', () => {
  test('«أول يوم رمضان»: the first day of the next Ramadan, unconfirmed', () => {
    const resolution = resolved(
      resolveEgyptianExpression(
        spec('أول يوم رمضان', { hijri_event: 'ramadan_start' }),
        context(NOW),
      ),
    );
    expect(resolution).toMatchObject({
      value: { kind: 'date', date: '2027-02-08' },
      precision: 'day',
      rule: 'R16',
      confidence: 1,
      ambiguity: null,
      calendar_unconfirmed: 'computed',
    });
  });

  test.each([
    [true, true],
    [false, false],
  ])('AC9: an owner-shifted Ramadan wins, religious features %s', (enabled) => {
    const shifted = userRow({
      kind: 'ramadan',
      name: 'رمضان',
      start_date: '2027-02-09',
      end_date: '2027-03-10',
      hijri_year: 1448,
    });
    const ctx = context(NOW, {
      calendar: calendarProvider({ rows: [shifted] }),
      // `religious_features_enabled` lives outside `time_prefs` and the resolver never reads it.
      time_prefs: { day_rollover: enabled ? 'fajr' : 'midnight' },
    });
    const resolution = resolved(
      resolveEgyptianExpression(spec('أول يوم رمضان', { hijri_event: 'ramadan_start' }), ctx),
    );
    expect(resolution.value).toEqual({ kind: 'date', date: '2027-02-09' });
    expect(resolution.calendar_unconfirmed).toBeUndefined();
  });

  test('«في رمضان»: the whole month as a range', () => {
    const resolution = resolved(
      resolveEgyptianExpression(
        spec('في رمضان', { hijri_event: 'ramadan', relation: 'range' }),
        context(NOW),
      ),
    );
    expect(resolution.value).toEqual({ kind: 'range', start: '2027-02-08', end: '2027-03-08' });
  });

  test('«في العشر الأواخر»: from the 21st to the last day of Ramadan', () => {
    const resolution = resolved(
      resolveEgyptianExpression(
        spec('في العشر الأواخر', { hijri_event: 'ramadan_last_ten' }),
        context(NOW),
      ),
    );
    expect(resolution).toMatchObject({
      value: { kind: 'range', start: '2027-02-28', end: '2027-03-08' },
      precision: 'day',
      rule: 'R16',
    });
  });

  test('«العشر الأواخر» said during them: the running ones', () => {
    const resolution = resolved(
      resolveEgyptianExpression(
        spec('في العشر الأواخر', { hijri_event: 'ramadan_last_ten' }),
        context('2027-03-05T08:00:00Z'),
      ),
    );
    expect(resolution.value).toEqual({ kind: 'range', start: '2027-02-28', end: '2027-03-08' });
  });

  test('«آخر رمضان»: its last day', () => {
    const resolution = resolved(
      resolveEgyptianExpression(spec('آخر رمضان', { hijri_event: 'ramadan_end' }), context(NOW)),
    );
    expect(resolution.value).toEqual({ kind: 'date', date: '2027-03-08' });
  });

  test('«بعد العيد»: the day after the next Eid ends, a loose week', () => {
    const resolution = resolved(
      resolveEgyptianExpression(
        spec('بعد العيد', { hijri_event: 'eid', relation: 'after', ambiguity_hint: 'which_eid' }),
        context(NOW),
      ),
    );
    expect(resolution).toMatchObject({
      // Eid al-Fitr 1448: 9–11 March 2027.
      value: { kind: 'date', date: '2027-03-12' },
      precision: 'week',
      ambiguity: null,
    });
  });

  test('«بعد العيد» said on the second day of the Eid: after this one', () => {
    const resolution = resolved(
      resolveEgyptianExpression(
        spec('بعد العيد', { hijri_event: 'eid', relation: 'after' }),
        context('2027-03-10T08:00:00Z'),
      ),
    );
    expect(resolution.value).toEqual({ kind: 'date', date: '2027-03-12' });
  });

  test('«بعد العيد بيومين»: two days after it ends', () => {
    const resolution = resolved(
      resolveEgyptianExpression(
        spec('بعد العيد بيومين', {
          hijri_event: 'eid',
          relation: 'after',
          offset: offset({ days: 2 }),
        }),
        context(NOW),
      ),
    );
    expect(resolution).toMatchObject({
      value: { kind: 'date', date: '2027-03-13' },
      precision: 'day',
    });
  });

  test('«بعد عيد الأضحى» follows its own row', () => {
    const resolution = resolved(
      resolveEgyptianExpression(
        spec('بعد عيد الأضحى', { hijri_event: 'eid_adha', relation: 'after' }),
        context(NOW),
      ),
    );
    expect(resolution.value).toEqual({ kind: 'date', date: '2027-05-20' });
  });

  test('«قبل رمضان بأسبوع»: a week before its first day (03-ai §5.4.2)', () => {
    const resolution = resolved(
      resolveEgyptianExpression(
        spec('قبل رمضان بأسبوع', { hijri_event: 'ramadan_start', offset: offset({ weeks: -1 }) }),
        context(NOW),
      ),
    );
    expect(resolution.value).toEqual({ kind: 'date', date: '2027-02-01' });
  });

  test.each([
    ['قبل العيد', 'before', null, '2027-03-08'],
    ['قبل العيد بيومين', 'before', offset({ days: -2 }), '2027-03-07'],
    ['لحد العيد', 'by', null, '2027-03-09'],
    ['يوم العيد', 'on', null, '2027-03-09'],
    ['تاني يوم العيد', 'on', offset({ days: 1 }), '2027-03-10'],
    ['بعد رمضان بشهر', 'after', offset({ months: 1 }), '2027-04-08'],
  ] as const)('«%s»', (raw, relation, shift, date) => {
    const event = raw.includes('رمضان') ? 'ramadan' : 'eid';
    const resolution = resolved(
      resolveEgyptianExpression(
        spec(raw, { hijri_event: event, relation, offset: shift }),
        context(NOW),
      ),
    );
    expect(resolution.value).toEqual({ kind: 'date', date });
  });

  test('«من أول رمضان لحد العيد»: a range between two events, to the first day of the Eid (R13)', () => {
    const resolution = resolved(
      resolveEgyptianExpression(
        spec('من أول رمضان لحد العيد', {
          hijri_event: 'ramadan_start',
          relation: 'range',
          range_end: point('لحد العيد', { hijri_event: 'eid_fitr' }),
        }),
        context(NOW),
      ),
    );
    expect(resolution.value).toEqual({ kind: 'range', start: '2027-02-08', end: '2027-03-09' });
  });

  test('«العيد» alone is ambiguous when both Eids start within 60 days', () => {
    const day = (kind: CalendarDay['kind'], start: string, end: string): CalendarDay => ({
      kind,
      key: kind,
      name: kind,
      start: parseIsoDate(start) as LocalDate,
      end: parseIsoDate(end) as LocalDate,
      source: 'user',
      confirmed: true,
    });
    const calendar = {
      days: () => [
        day('eid_fitr', '2027-01-10', '2027-01-12'),
        day('eid_adha', '2027-02-20', '2027-02-23'),
        day('eid_fitr', '2027-12-10', '2027-12-12'),
      ],
    };
    const resolution = resolved(
      resolveEgyptianExpression(
        spec('العيد', { hijri_event: 'eid', ambiguity_hint: 'which_eid' }),
        context(NOW, { calendar }),
      ),
    );
    expect(resolution).toMatchObject({
      value: { kind: 'date', date: '2027-01-10' },
      confidence: 0.5,
      ambiguity: {
        options: [
          { key: 'eid_fitr', value: { kind: 'date', date: '2027-01-10' } },
          { key: 'eid_adha', value: { kind: 'date', date: '2027-02-20' } },
        ],
      },
    });
    expect(resolution.calendar_unconfirmed).toBeUndefined();
  });

  test('«العيد» alone is the next Eid when the other is far', () => {
    const resolution = resolved(
      resolveEgyptianExpression(
        spec('العيد', { hijri_event: 'eid' }),
        context('2027-04-20T08:00:00Z'),
      ),
    );
    expect(resolution).toMatchObject({
      value: { kind: 'date', date: '2027-05-16' },
      ambiguity: null,
    });
  });

  test.each([
    [
      {
        recurrence: {
          freq: 'yearly' as const,
          interval: 1,
          byday: [],
          bymonthday: null,
          month_part: null,
        },
      },
      'hijri_event_recurrence',
    ],
    [{ offset: offset({ hours: 2 }) }, 'hijri_event_offset_hours'],
    [
      {
        relation: 'range' as const,
        range_end: point('للخميس', { anchor: 'weekday', weekday: 'thu' }),
      },
      'hijri_event_range_end',
    ],
  ])('a combination no rule takes yet: %j', (fields, feature) => {
    const result = resolveEgyptianExpression(
      spec('أول يوم رمضان', { hijri_event: 'ramadan_start', ...fields }),
      context(NOW),
    );
    expect(result).toEqual({ ok: false, reason: 'not_implemented', feature });
  });

  describe('a clock time on the event day (R16 × R03)', () => {
    const FIRST_DAY = '2027-02-08';
    const cairo = (time: string) => new Date(`${FIRST_DAY}T${time}:00+02:00`).toISOString();
    const at = (time: string) => ({ kind: 'instant', at: cairo(time) });
    const clock = (hour: number) => ({ time: { hour, minute: 0, clock: '12h_spoken' as const } });
    const firstDay = (raw: string, fields: Partial<WhenSpec> = {}) =>
      spec(raw, { role: 'remind', hijri_event: 'ramadan_start', ...fields });

    test('the hour in the words applies when the model left `time` empty', () => {
      const resolution = resolved(
        resolveEgyptianExpression(firstDay('أول يوم رمضان الساعة 5'), context(NOW)),
      );
      expect(resolution).toMatchObject({
        value: at('17:00'),
        precision: 'exact',
        rule: 'R16',
        ambiguity: null,
        calendar_unconfirmed: 'computed',
      });
    });

    test('the model’s `time` applies too, and the words win over it (T2.4-04)', () => {
      expect(
        resolved(
          resolveEgyptianExpression(firstDay('أول يوم رمضان الساعة 5', clock(5)), context(NOW)),
        ).value,
      ).toEqual(at('17:00'));
      expect(
        resolved(
          resolveEgyptianExpression(firstDay('أول يوم رمضان الساعة 4', clock(5)), context(NOW)),
        ).value,
      ).toEqual(at('16:00'));
    });

    test('a bare 7–11 far ahead is its morning reading; `ask` asks which half', () => {
      expect(
        resolved(resolveEgyptianExpression(firstDay('أول يوم رمضان الساعة 8'), context(NOW))),
      ).toMatchObject({ value: at('08:00'), ambiguity: null, confidence: 1 });
      const ask = context(NOW, { time_prefs: { bare_hour_policy: 'ask' } });
      expect(
        resolved(resolveEgyptianExpression(firstDay('أول يوم رمضان الساعة 8'), ask)),
      ).toMatchObject({
        value: at('08:00'),
        confidence: 0.6,
        ambiguity: {
          options: [
            { key: 'am', value: at('08:00') },
            { key: 'pm', value: at('20:00') },
          ],
        },
      });
    });

    test('said on the day: both readings asked within 18 h; once the first is over, refused', () => {
      expect(
        resolved(
          resolveEgyptianExpression(
            firstDay('أول يوم رمضان الساعة 8'),
            context(`${FIRST_DAY}T07:00:00+02:00`),
          ),
        ),
      ).toMatchObject({
        value: at('08:00'),
        confidence: 0.6,
        ambiguity: { options: [{ key: 'am' }, { key: 'pm' }] },
      });
      // 08:00 is over and 20:00 is still ahead: the hour is not re-read as 20:00 without asking (R06's rule).
      expect(
        resolveEgyptianExpression(
          firstDay('أول يوم رمضان الساعة 8'),
          context(`${FIRST_DAY}T09:00:00+02:00`),
        ),
      ).toEqual({ ok: false, reason: 'not_implemented', feature: 'hijri_event_time_passed' });
    });

    test('a time already over on the event day is refused, never a past instant', () => {
      expect(
        resolveEgyptianExpression(
          firstDay('أول يوم رمضان الساعة 5'),
          context(`${FIRST_DAY}T18:00:00+02:00`),
        ),
      ).toEqual({ ok: false, reason: 'not_implemented', feature: 'hijri_event_time_passed' });
    });

    test('a count of days is not read as an hour: «بعد العيد بـ 3 أيام الصبح» is 09:00', () => {
      for (const [raw, relation, days] of [
        ['بعد العيد بـ 3 أيام الصبح', 'after', 3],
        ['عيد الفطر بـ 3 ايام الصبح', 'on', 3],
      ] as const) {
        const resolution = resolved(
          resolveEgyptianExpression(
            spec(raw, {
              role: 'remind',
              relation,
              hijri_event: 'eid_fitr',
              part_of_day: 'morning',
              offset: offset({ days }),
            }),
            context(NOW),
          ),
        );
        expect(resolution.value.kind).toBe('instant');
        if (resolution.value.kind === 'instant') {
          const hour = new Date(resolution.value.at).toLocaleString('en-GB', {
            timeZone: 'Africa/Cairo',
            hour: '2-digit',
            minute: '2-digit',
          });
          expect(hour).toBe('09:00');
        }
      }
    });

    test('a time log, a range or «بعد العيد» with a time is not built yet: F2.9 asks', () => {
      const refused = { ok: false, reason: 'not_implemented', feature: 'hijri_event_with_time' };
      expect(
        resolveEgyptianExpression(
          firstDay('فطرت أول يوم رمضان الساعة 5', { role: 'log' }),
          context(NOW),
        ),
      ).toEqual(refused);
      expect(
        resolveEgyptianExpression(
          firstDay('من أول يوم رمضان الساعة 5 للعيد', {
            relation: 'range',
            range_end: point('للعيد', { hijri_event: 'eid_fitr' }),
          }),
          context(NOW),
        ),
      ).toEqual(refused);
      // «بعد العيد» is a loose week, not one day.
      expect(
        resolveEgyptianExpression(
          spec('بعد العيد الساعة 5', { role: 'remind', relation: 'after', hijri_event: 'eid' }),
          context(NOW),
        ),
      ).toEqual(refused);
    });
  });

  test('beyond the calendar', () => {
    const empty = context(NOW, { calendar: { days: () => [] } });
    expect(resolveEgyptianExpression(spec('العيد', { hijri_event: 'eid' }), empty)).toEqual({
      ok: false,
      reason: 'not_implemented',
      feature: 'hijri_event_beyond_calendar',
    });
    const onlyRamadan = context(NOW, {
      calendar: {
        days: (from, to) =>
          calendarProvider()
            .days(from, to)
            .filter((d) => d.kind === 'ramadan'),
      },
    });
    expect(
      resolveEgyptianExpression(
        spec('من أول رمضان لحد العيد', {
          hijri_event: 'ramadan_start',
          relation: 'range',
          range_end: point('لحد العيد', { hijri_event: 'eid_fitr' }),
        }),
        onlyRamadan,
      ),
    ).toEqual({ ok: false, reason: 'not_implemented', feature: 'hijri_event_beyond_calendar' });
  });

  test('a spec without its event is refused', () => {
    expect(resolveHijriEvent(spec('العيد'), context(NOW))).toEqual({
      ok: false,
      reason: 'invalid',
      issues: ['hijri_event_mismatch'],
    });
  });
});

describe('R14 with a Hijri end: the relative ranges of T2.4-02 read the end from core/calendar', () => {
  const rangeTo = (raw: string, start: Partial<WhenPoint>, end: Partial<WhenPoint>) =>
    spec(raw, { ...start, relation: 'range', range_end: point(raw, end) });
  // At midnight rollover «بكرة» needs no Fajr, so the prayer times stay out of these tests.
  const midnight = { time_prefs: { day_rollover: 'midnight' } };

  test('«من بكرة لحد العيد»: tomorrow to the first day of the next Eid, unconfirmed', () => {
    const resolution = resolved(
      resolveEgyptianExpression(
        rangeTo('من بكرة لحد العيد', { anchor: 'tomorrow' }, { hijri_event: 'eid' }),
        context(NOW, midnight),
      ),
    );
    expect(resolution).toMatchObject({
      value: { kind: 'range', start: '2026-12-30', end: '2027-03-09' },
      rule: 'R14',
      calendar_unconfirmed: 'computed',
    });
  });

  test('«من الأسبوع الجاي لحد آخر رمضان», with an owner-shifted Ramadan', () => {
    const shifted = userRow({
      kind: 'ramadan',
      name: 'رمضان',
      start_date: '2027-02-09',
      end_date: '2027-03-10',
      hijri_year: 1448,
    });
    const resolution = resolved(
      resolveEgyptianExpression(
        rangeTo(
          'من الأسبوع الجاي لحد آخر رمضان',
          { anchor: 'week', qualifier: 'next' },
          { hijri_event: 'ramadan_end' },
        ),
        context(NOW, { calendar: calendarProvider({ rows: [shifted] }) }),
      ),
    );
    expect(resolution.value).toMatchObject({ kind: 'range', end: '2027-03-10' });
    expect(resolution.calendar_unconfirmed).toBeUndefined();
  });

  test('beyond the calendar, or with an offset in hours, it is not built', () => {
    expect(
      resolveEgyptianExpression(
        rangeTo('من بكرة لحد العيد', { anchor: 'tomorrow' }, { hijri_event: 'eid' }),
        context(NOW, { ...midnight, calendar: { days: () => [] } }),
      ),
    ).toEqual({ ok: false, reason: 'not_implemented', feature: 'hijri_event_beyond_calendar' });
    const hours = { minutes: 0, hours: 2, days: 0, weeks: 0, months: 0 };
    expect(
      resolveEgyptianExpression(
        rangeTo('من بكرة لحد العيد', { anchor: 'tomorrow' }, { hijri_event: 'eid', offset: hours }),
        context(NOW, midnight),
      ),
    ).toEqual({ ok: false, reason: 'not_implemented', feature: 'hijri_event_offset_hours' });
    expect(
      resolveEgyptianExpression(
        spec('من أول رمضان لحد العيد', {
          hijri_event: 'ramadan_start',
          relation: 'range',
          range_end: point('لحد العيد', { hijri_event: 'eid_fitr', offset: hours }),
        }),
        context(NOW),
      ),
    ).toEqual({ ok: false, reason: 'not_implemented', feature: 'hijri_event_offset_hours' });
  });
});

describe('R21: Egyptian public holidays (D-041)', () => {
  const holiday = (query: HolidayQuery, now = NOW, fields: Partial<ResolveContextInput> = {}) =>
    resolved(resolveHoliday(query, context(now, fields)));

  test('AC12: «بعد شم النسيم» is the next day, and a decree move confirmed by the owner wins', () => {
    const moved = userRow({
      name: 'عيد تحرير سيناء',
      start_date: '2027-04-22',
      end_date: '2027-04-22',
    });
    const fields = { calendar: calendarProvider({ rows: [moved] }) };
    expect(holiday({ holiday: 'sham_el_nessim', relation: 'after' }, NOW, fields)).toMatchObject({
      value: { kind: 'date', date: '2027-05-04' },
      precision: 'day',
      rule: 'R21',
      calendar_unconfirmed: 'curated',
    });
    const sinai = holiday({ holiday: 'sinai_liberation', relation: 'on' }, NOW, fields);
    expect(sinai.value).toEqual({ kind: 'date', date: '2027-04-22' });
    expect(sinai.calendar_unconfirmed).toBeUndefined();
  });

  test('a named «بعد X» is the next day even when it is not a workday or starts another holiday', () => {
    // Tuesday is off: «بعد شم النسيم» (Monday 3 May 2027) is still Tuesday 4 May.
    const noTuesday = { time_prefs: { work_days: [0, 1, 3, 4, 5, 6] } };
    expect(holiday({ holiday: 'sham_el_nessim', relation: 'after' }, NOW, noTuesday).value).toEqual(
      {
        kind: 'date',
        date: '2027-05-04',
      },
    );
    // «بعد وقفة عرفات» (15 May 2027) is the first day of Eid al-Adha, not the day after the block.
    expect(holiday({ holiday: 'arafat', relation: 'after' }).value).toEqual({
      kind: 'date',
      date: '2027-05-16',
    });
    // The unnamed «بعد الإجازة» said that week still waits for the end of the block and a workday.
    expect(
      holiday({ holiday: null, relation: 'after' }, '2027-05-10T08:00:00Z', noTuesday).value,
    ).toEqual({
      kind: 'date',
      date: '2027-05-20',
    });
  });

  test('an owner row with another spelling of Ramadan still wins for «أول يوم رمضان»', () => {
    const shifted = userRow({
      kind: 'ramadan',
      name: 'Ramadan',
      start_date: '2027-02-09',
      end_date: '2027-03-10',
      hijri_year: 1448,
    });
    const resolution = resolved(
      resolveEgyptianExpression(
        spec('أول يوم رمضان', { hijri_event: 'ramadan_start' }),
        context(NOW, { calendar: calendarProvider({ rows: [shifted] }) }),
      ),
    );
    expect(resolution.value).toEqual({ kind: 'date', date: '2027-02-09' });
    expect(resolution.calendar_unconfirmed).toBeUndefined();
  });

  test.each([
    ['coptic_christmas', '2027-01-07'],
    ['january_25', '2027-01-25'],
    ['sinai_liberation', '2027-04-25'],
    ['labour_day', '2027-05-01'],
    ['june_30', '2027-06-30'],
    ['july_23', '2027-07-23'],
    ['armed_forces_day', '2027-10-06'],
    ['eid_fitr', '2027-03-09'],
    ['mawlid', '2027-08-14'],
  ])('«يوم %s» is %s', (key, date) => {
    expect(holiday({ holiday: key, relation: 'on' }).value).toEqual({ kind: 'date', date });
  });

  test('«قبل إجازة ٦ أكتوبر» is the day before', () => {
    expect(holiday({ holiday: 'armed_forces_day', relation: 'before' }).value).toEqual({
      kind: 'date',
      date: '2027-10-05',
    });
    expect(holiday({ holiday: 'armed_forces_day', relation: 'by' }).value).toEqual({
      kind: 'date',
      date: '2027-10-06',
    });
  });

  test('«بعد الإجازة»: the first workday after the next holiday block', () => {
    // Said 20 May 2027 (Thursday): the next block is the Islamic New Year, 6 June 2027.
    expect(holiday({ holiday: null, relation: 'after' }, '2027-05-20T08:00:00Z').value).toEqual({
      kind: 'date',
      date: '2027-06-07',
    });
    // Arafat (15 May) and Eid al-Adha (16–19 May 2027) are one block; with Fridays off, Thursday 20 May is a workday.
    const friday = { time_prefs: { work_days: [0, 1, 2, 3, 4, 6] } };
    expect(
      holiday({ holiday: null, relation: 'after' }, '2027-05-10T08:00:00Z', friday).value,
    ).toEqual({
      kind: 'date',
      date: '2027-05-20',
    });
    // 30 June 2027 is a Wednesday; with Thursday and Friday off, the next workday is Saturday 3 July.
    const long = { time_prefs: { work_days: [0, 1, 2, 3, 6] } };
    expect(
      holiday({ holiday: null, relation: 'after' }, '2027-06-20T08:00:00Z', long).value,
    ).toEqual({
      kind: 'date',
      date: '2027-07-03',
    });
  });

  test('«الإجازة» alone: the next holiday, ambiguous when another starts within 14 days', () => {
    expect(holiday({ holiday: null, relation: 'on' }, '2027-06-20T08:00:00Z')).toMatchObject({
      value: { kind: 'date', date: '2027-06-30' },
      ambiguity: null,
      confidence: 1,
    });
    // 20 April 2027: Sinai (25 Apr) and Labour Day (1 May) both within 14 days.
    expect(holiday({ holiday: null, relation: 'on' }, '2027-04-20T08:00:00Z')).toMatchObject({
      value: { kind: 'date', date: '2027-04-25' },
      confidence: 0.5,
      ambiguity: {
        options: [
          { key: 'sinai_liberation', value: { kind: 'date', date: '2027-04-25' } },
          { key: 'labour_day', value: { kind: 'date', date: '2027-05-01' } },
          { key: 'sham_el_nessim', value: { kind: 'date', date: '2027-05-03' } },
        ],
      },
    });
  });

  test('a holiday beyond the calendar', () => {
    const empty = { calendar: { days: () => [] } };
    expect(resolveHoliday({ holiday: 'june_30', relation: 'on' }, context(NOW, empty))).toEqual({
      ok: false,
      reason: 'not_implemented',
      feature: 'holiday_beyond_calendar',
    });
    expect(resolveHoliday({ holiday: null, relation: 'on' }, context(NOW, empty))).toEqual({
      ok: false,
      reason: 'not_implemented',
      feature: 'holiday_beyond_calendar',
    });
  });

  test('«بعد الإجازة» when no workday follows within two weeks keeps the day after', () => {
    const day = (start: string, end: string): CalendarDay => ({
      kind: 'public_holiday',
      key: null,
      name: 'إجازة طويلة',
      start: parseIsoDate(start) as LocalDate,
      end: parseIsoDate(end) as LocalDate,
      source: 'user',
      confirmed: true,
    });
    const calendar = {
      days: () => [day('2027-01-01', '2027-01-02'), day('2027-01-03', '2027-01-30')],
    };
    expect(holiday({ holiday: null, relation: 'after' }, NOW, { calendar }).value).toEqual({
      kind: 'date',
      date: '2027-01-31',
    });
    // The block is the two rows: the second starts the day after the first ends.
    const split = {
      days: () => [day('2027-01-01', '2027-01-02'), day('2027-01-05', '2027-01-30')],
    };
    const result = holiday({ holiday: null, relation: 'after' }, NOW, { calendar: split });
    expect(result.value).toEqual({ kind: 'date', date: '2027-01-03' });
  });
});
