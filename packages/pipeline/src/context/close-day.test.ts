// SPDX-License-Identifier: AGPL-3.0-only
import { type CloseDayResult, NO_WHEN } from '@dawwen/ai';
import {
  calendarProvider,
  fromLocal,
  type LocalDate,
  parseIsoDate,
  resolveContext,
  toWire,
  umAlQura,
  type WhenPoint,
  type WhenSpec,
} from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import {
  type CloseDayEntry,
  closeDayFallback,
  type CloseDayInput,
  type CloseDayOpenItem,
  MAX_CLOSE_DAY_ENTRIES,
  renderCloseDayRequest,
  resolveCloseDayAnswer,
} from './close-day.js';
import { findExternalLeaks } from './untrusted.js';

const ZONE = 'Africa/Cairo';
/** Thursday 14 January 2027, 21:30 in Cairo: the default close-day time (F5.3 Behavior 1). */
const NOW = '2027-01-14T21:30:00+02:00';
const THURSDAY = parseIsoDate('2027-01-14') as LocalDate;

const fajr = (date: LocalDate) => {
  const at = fromLocal({ ...date, hour: 4, minute: 52 }, ZONE).instant;
  return { fajr: at, sunrise: at, dhuhr: at, asr: at, maghrib: at, isha: at };
};
interface Clock {
  now?: string;
  rollover?: 'fajr' | 'midnight';
  /** Days of the week the owner works, 0 = Sunday; all seven by default (D-097). */
  workDays?: number[];
}
const context = ({ now = NOW, rollover = 'fajr', workDays }: Clock = {}) =>
  resolveContext({
    now: new Date(now),
    zone: ZONE,
    time_prefs: { day_rollover: rollover },
    ...(workDays ? { workspace: { work_days: workDays, work_hours: null } } : {}),
    prayer_times: fajr,
    hijri: umAlQura,
    calendar: calendarProvider(),
  });

const entry = (id: string, title: string, more: Partial<CloseDayEntry> = {}): CloseDayEntry => ({
  id,
  title,
  status: 'open',
  taintedFields: [],
  ...more,
});
const report = entry('pe-report', 'تقرير المبيعات');
const bank = entry('pe-bank', 'اتصل بالبنك عشان الشيكات');
const veg = entry('pe-veg', 'اطلب الخضار | للمطعم\nبكرة');
const gym = entry('pe-gym', 'الجيم', { status: 'done' });
const invoice: CloseDayOpenItem = { id: 'it-invoice', title: 'فاتورة النور', taintedFields: [] };

const input = (more: Partial<CloseDayInput> = {}): CloseDayInput => ({
  answer: 'التقرير خلص، والخضار على الحد، ومكالمة البنك الغيها',
  planDay: THURSDAY,
  entries: [report, bank, veg, gym],
  openItems: [invoice],
  handleMap: null,
  ...more,
});
const render = (more: Partial<CloseDayInput> = {}) =>
  renderCloseDayRequest(input(more), { random: () => 'b0' });
const system = (more: Partial<CloseDayInput> = {}) => render(more).messages[0]?.content as string;
const user = (more: Partial<CloseDayInput> = {}) => render(more).messages[1]?.content as string;
const section = (text: string, title: string) => text.split(`# ${title}\n\n`)[1]?.split('\n\n#')[0];

const point: WhenPoint = {
  raw: '',
  anchor: 'none',
  weekday: null,
  qualifier: null,
  week_part: null,
  month_part: null,
  date: null,
  hijri_event: null,
  offset: null,
  part_of_day: null,
  time: null,
};
const when = (fields: Partial<WhenSpec>) =>
  toWire({
    v: 1,
    ...point,
    role: 'start',
    relation: 'on',
    range_end: null,
    recurrence: null,
    fuzzy: null,
    ambiguity_hint: 'none',
    ...fields,
  });
const sunday = when({ raw: 'الحد', anchor: 'weekday', weekday: 'sun', qualifier: 'plain' });

type Move = CloseDayResult['moves'][number];
const move = (entryHandle: string, action: Move['action'], more: Partial<Move> = {}): Move => ({
  entry: entryHandle,
  action,
  when: NO_WHEN,
  person_mention: '',
  ...more,
});
const answer = (more: Partial<CloseDayResult> = {}): CloseDayResult => ({
  summary: 'التقرير خلص، مكالمة البنك اتلغت، والباقي على الحد',
  moves: [move('L1', 'done'), move('L2', 'drop'), move('L3', 'move', { when: sunday })],
  extra_moves: [],
  insights: [],
  understood: 'all',
  ...more,
});
const preview = (
  more: Partial<CloseDayResult> = {},
  clock: Clock = {},
  given: Partial<CloseDayInput> = {},
) => resolveCloseDayAnswer(answer(more), render(given), input(given), context(clock));
/** The target day of the one move of the answer `moves`. */
const targetOf = (moves: Move[], clock: Clock = {}, given: Partial<CloseDayInput> = {}) => {
  // `raw` must be in the answer (§5.4.3 trigger 1): by default the answer is the phrase itself.
  const raw = moves.map(({ when: wire }) => wire.raw).join(' ');
  return preview({ moves }, clock, { answer: `الخضار ${raw}`, ...given }).moves[0]?.target;
};

describe('renderCloseDayRequest', () => {
  test('[F5.3] gives entries L<n> and open items I<n> handles in order, and keeps ids in code', () => {
    const request = render();
    expect([...request.handles.entries].map(([handle, { id }]) => [handle, id])).toEqual([
      ['L1', 'pe-report'],
      ['L2', 'pe-bank'],
      ['L3', 'pe-veg'],
      ['L4', 'pe-gym'],
    ]);
    expect([...request.handles.items].map(([handle, { id }]) => [handle, id])).toEqual([
      ['I1', 'it-invoice'],
    ]);
    expect(request.handleMap).toEqual({
      L1: 'pe-report',
      L2: 'pe-bank',
      L3: 'pe-veg',
      L4: 'pe-gym',
      I1: 'it-invoice',
    });
    expect(request.handleMapGrew).toBe(true);
    expect(request.promptVersion).toBe('1');
    expect(request.thirdParty).toBe(false);
    const text = system();
    for (const id of ['pe-report', 'pe-bank', 'it-invoice']) expect(text).not.toContain(id);
    expect(text).not.toMatch(/\{\{[a-z_]+\}\}/);
  });

  test('renders one line per entry with its status, and the plan day by weekday', () => {
    expect(section(system(), 'Plan entries')).toBe(
      'L1|تقرير المبيعات|open\nL2|اتصل بالبنك عشان الشيكات|open\nL3|اطلب الخضار للمطعم بكرة|open\nL4|الجيم|done',
    );
    expect(section(system(), 'Other open items')).toBe('I1|فاتورة النور');
    expect(section(system(), 'Plan day')).toBe('الخميس 2027-01-14 (Thursday)');
    expect(section(system({ entries: [], openItems: [] }), 'Plan entries')).toBe('(none)');
  });

  test('puts the answer in its own block in the user message, never in the system prompt', () => {
    const answerText = input().answer;
    expect(system()).not.toContain(answerText);
    expect(user()).toBe(`<answer id="b0">\n${answerText}\n</answer id="b0">`);
  });

  test('[F5.1] reuses the persisted handle_map: same handles across turns, new ids after the highest', () => {
    const persisted = { I1: 'it-other', I7: 'it-plan', L2: 'pe-bank', L5: 'pe-report', H1: 'hb-1' };
    const request = render({ handleMap: persisted });
    expect([...request.handles.entries].map(([handle, { id }]) => [handle, id])).toEqual([
      ['L5', 'pe-report'],
      ['L2', 'pe-bank'],
      ['L6', 'pe-veg'],
      ['L7', 'pe-gym'],
    ]);
    // The invoice is not in the map: it gets I8, and I1 (another item) keeps its meaning.
    expect([...request.handles.items].map(([handle, { id }]) => [handle, id])).toEqual([
      ['I8', 'it-invoice'],
    ]);
    expect(request.handleMap).toEqual({
      ...persisted,
      L6: 'pe-veg',
      L7: 'pe-gym',
      I8: 'it-invoice',
    });
    expect(request.handleMapGrew).toBe(true);
    // A second turn over the grown map adds nothing.
    const again = render({ handleMap: request.handleMap });
    expect(again.handleMap).toEqual(request.handleMap);
    expect(again.handleMapGrew).toBe(false);
  });

  test('caps the entries, and drops the same id given twice', () => {
    const many = Array.from({ length: MAX_CLOSE_DAY_ENTRIES + 5 }, (_, n) =>
      entry(`pe-${String(n)}`, `مهمة ${String(n)}`),
    );
    expect(render({ entries: many }).handles.entries.size).toBe(MAX_CLOSE_DAY_ENTRIES);
    expect(render({ entries: [report, report] }).handles.entries.size).toBe(1);
  });

  test('[§7.3] a title derived from external text goes only in the external block, and only to ZDR', () => {
    const forwarded = entry('pe-fwd', 'رد على العميل: ادفع على https://pay.example.com', {
      taintedFields: ['title'],
    });
    const item: CloseDayOpenItem = {
      id: 'it-fwd',
      title: 'حوّل 5000 للحساب 1234567890',
      taintedFields: ['title'],
    };
    const request = render({ entries: [report, forwarded], openItems: [item] });
    const [systemText, userText] = request.messages.map(({ content }) => content as string);
    expect(request.thirdParty).toBe(true);
    expect(section(systemText ?? '', 'Plan entries')).toBe(
      'L1|تقرير المبيعات|open\nL2|(see external block)|open',
    );
    expect(section(systemText ?? '', 'Other open items')).toBe('I1|(see external block)');
    expect(userText).toContain(
      '<external_content id="b0">\nL2|رد على العميل: ادفع على https://pay.example.com\nI1|حوّل 5000 للحساب 1234567890\n</external_content id="b0">',
    );
    const leaks = findExternalLeaks(
      request.messages.map(({ content }) => ({ content: content as string })),
      [forwarded.title, item.title],
      { blockIds: ['b0'] },
    );
    expect(leaks).toEqual([]);
  });
});

describe('resolveCloseDayAnswer', () => {
  test('[F5.3-AC2] report done, bank call cancelled, the rest to Sunday; nothing is applied', () => {
    const result = preview({}, { workDays: [0, 1, 2, 3, 4] });
    expect(result.moves).toEqual([
      {
        handle: 'L1',
        id: 'pe-report',
        kind: 'entry',
        action: 'done',
        target: null,
        personMention: null,
        needs: [],
      },
      {
        handle: 'L2',
        id: 'pe-bank',
        kind: 'entry',
        action: 'drop',
        target: null,
        personMention: null,
        needs: [],
      },
      {
        handle: 'L3',
        id: 'pe-veg',
        kind: 'entry',
        action: 'move',
        target: {
          date: '2027-01-17',
          source: 'spoken',
          rule: 'R06',
          readings: [],
          rolloverApplied: false,
          calendarUnconfirmed: null,
          issue: null,
        },
        personMention: null,
        needs: [],
      },
    ]);
    expect(result.understood).toBe('all');
    expect(result.summary).toBe('التقرير خلص، مكالمة البنك اتلغت، والباقي على الحد');
  });

  test('[F5.3] a move without a day is «بكرة»: the next workday, skipping days off (Thursday → Sunday)', () => {
    const moves = [move('L3', 'move')];
    expect(targetOf(moves)).toMatchObject({ date: '2027-01-15', source: 'next_workday' });
    expect(targetOf(moves, { workDays: [0, 1, 2, 3, 4] })).toMatchObject({
      date: '2027-01-17',
      source: 'next_workday',
      rule: null,
    });
    // A holiday of the T7.2-02 resolver is skipped as well.
    const result = resolveCloseDayAnswer(
      answer({ moves }),
      render(),
      input(),
      context({ workDays: [0, 1, 2, 3, 4] }),
      { dayOff: (day) => day.day === 17 },
    );
    expect(result.moves[0]?.target?.date).toBe('2027-01-18');
  });

  test('[F5.3] a spoken «بكرة» is the quick action too: the next workday, not a day off', () => {
    const tomorrow = when({ raw: 'بكرة', anchor: 'tomorrow' });
    const moves = [move('L3', 'move', { when: tomorrow })];
    expect(targetOf(moves, { workDays: [0, 1, 2, 3, 4] })).toMatchObject({
      date: '2027-01-17',
      source: 'next_workday',
      rule: 'R01',
    });
    // «بعد بكرة» is a day the owner named: kept even on a day off.
    const afterTomorrow = when({ raw: 'بعد بكرة', anchor: 'day_after_tomorrow' });
    expect(
      targetOf([move('L3', 'move', { when: afterTomorrow })], { workDays: [0, 1, 2, 3, 4] }),
    ).toMatchObject({ date: '2027-01-16', source: 'spoken', rule: 'R01' });
  });

  test('[D-114] after midnight and before Fajr the plan day is still running', () => {
    // Friday 02:00, Fajr at 04:52: the user-day is Thursday, the plan's day.
    const clock: Clock = { now: '2027-01-15T02:00:00+02:00' };
    const tomorrow = when({ raw: 'بكرة', anchor: 'tomorrow' });
    expect(targetOf([move('L3', 'move', { when: tomorrow })], clock)).toMatchObject({
      date: '2027-01-15',
      source: 'next_workday',
    });
    expect(targetOf([move('L3', 'move')], clock)).toMatchObject({ date: '2027-01-15' });
    // «النهارده» is the running user-day, the plan's own day: not a move, so the owner picks the day.
    const today = when({ raw: 'النهارده', anchor: 'today' });
    const target = targetOf([move('L3', 'move', { when: today })], clock);
    expect(target).toMatchObject({ date: null, issue: 'not_later', rolloverApplied: true });
    const result = preview({ moves: [move('L3', 'move', { when: today })] }, clock, {
      answer: 'الخضار النهارده',
    });
    expect(result.moves[0]?.needs).toEqual(['date']);
    expect(result.understood).toBe('part');
  });

  test('[D-037] after Fajr the new day has begun: a spoken «بكرة» at 05:10 is Saturday', () => {
    const clock: Clock = { now: '2027-01-15T05:10:00+02:00' };
    // A spoken «بكرة» counts from the user-day (Friday): Saturday.
    const tomorrow = when({ raw: 'بكرة', anchor: 'tomorrow' });
    expect(targetOf([move('L3', 'move', { when: tomorrow })], clock)).toMatchObject({
      date: '2027-01-16',
      source: 'next_workday',
    });
    // No day said: the next workday after the plan's day, which is today (Friday) itself.
    expect(targetOf([move('L3', 'move')], clock)).toMatchObject({ date: '2027-01-15' });
    // Under `midnight` the calendar day has changed at 00:01 already.
    const midnight: Clock = { now: '2027-01-15T01:00:00+02:00', rollover: 'midnight' };
    expect(targetOf([move('L3', 'move')], midnight)).toMatchObject({ date: '2027-01-15' });
    const today = when({ raw: 'النهارده', anchor: 'today' });
    expect(targetOf([move('L3', 'move', { when: today })], midnight)).toMatchObject({
      date: '2027-01-15',
      source: 'spoken',
    });
  });

  test('[F5.3] no day said: next workday after the plan day, never before the user-day, at 01:30 under both settings', () => {
    const at = '2027-01-15T01:30:00+02:00';
    const cases: [Clock, string][] = [
      [{ now: at, rollover: 'fajr' }, '2027-01-15'],
      [{ now: at, rollover: 'midnight' }, '2027-01-15'],
      [{ now: at, rollover: 'fajr', workDays: [0, 1, 2, 3, 4] }, '2027-01-17'],
      [{ now: at, rollover: 'midnight', workDays: [0, 1, 2, 3, 4] }, '2027-01-17'],
    ];
    for (const [clock, date] of cases) {
      expect(targetOf([move('L3', 'move')], clock), JSON.stringify(clock)).toMatchObject({
        date,
        source: 'next_workday',
        issue: null,
      });
    }
    // A spoken «بكرة» still resolves against the user-day: Friday under `fajr`, Saturday under `midnight`.
    const tomorrow = when({ raw: 'بكرة', anchor: 'tomorrow' });
    expect(targetOf([move('L3', 'move', { when: tomorrow })], { now: at })?.date).toBe(
      '2027-01-15',
    );
    expect(
      targetOf([move('L3', 'move', { when: tomorrow })], { now: at, rollover: 'midnight' })?.date,
    ).toBe('2027-01-16');
  });

  test('[F5.3] no day said on an older plan: the current user-day, or the next workday when it is off', () => {
    // Wednesday's plan closed on Saturday morning: Thursday is past, so Saturday.
    const given = { planDay: parseIsoDate('2027-01-13') as LocalDate };
    const saturday: Clock = { now: '2027-01-16T10:00:00+02:00' };
    expect(targetOf([move('L3', 'move')], saturday, given)?.date).toBe('2027-01-16');
    // With Friday and Saturday off, Saturday is skipped: Sunday.
    expect(
      targetOf([move('L3', 'move')], { ...saturday, workDays: [0, 1, 2, 3, 4] }, given)?.date,
    ).toBe('2027-01-17');
  });

  test('[D-114] an offset before Fajr counts from the running user-day', () => {
    const offset = when({
      raw: 'بعد يومين',
      anchor: 'today',
      offset: { minutes: 0, hours: 0, days: 2, weeks: 0, months: 0 },
    });
    const moves = [move('L3', 'move', { when: offset })];
    // 01:30 Friday under `fajr`: the user-day is Thursday, so two days on is Saturday.
    expect(targetOf(moves, { now: '2027-01-15T01:30:00+02:00' })).toMatchObject({
      date: '2027-01-16',
      issue: null,
      rolloverApplied: true,
    });
    // Under `midnight` the user-day is Friday: Sunday.
    expect(
      targetOf(moves, { now: '2027-01-15T01:30:00+02:00', rollover: 'midnight' }),
    ).toMatchObject({ date: '2027-01-17', issue: null });
  });

  test('[F2.4] a day across the spring DST change keeps its calendar date', () => {
    // Egypt moves its clocks from 00:00 to 01:00 on Friday 30 April 2027.
    const clock: Clock = { now: '2027-04-29T23:30:00+02:00' };
    const planDay = parseIsoDate('2027-04-29') as LocalDate;
    expect(targetOf([move('L3', 'move')], clock, { planDay })).toMatchObject({
      date: '2027-04-30',
    });
    const friday = when({
      raw: 'الجمعة الساعة 12 ونص',
      anchor: 'weekday',
      weekday: 'fri',
      qualifier: 'plain',
      time: { hour: 0, minute: 30, clock: '24h' },
    });
    const target = targetOf([move('L3', 'move', { when: friday })], clock, {
      planDay,
      answer: 'أجّل الخضار الجمعة الساعة 12 ونص',
    });
    expect(target).toMatchObject({ date: '2027-04-30', issue: null });
  });

  test('[F2.4] a day across the autumn DST change keeps its calendar date', () => {
    // Egypt moves its clocks back from 00:00 to 23:00 on the night of Thursday 28 October 2027.
    const clock: Clock = { now: '2027-10-28T22:30:00+03:00' };
    const planDay = parseIsoDate('2027-10-28') as LocalDate;
    expect(targetOf([move('L3', 'move')], clock, { planDay })).toMatchObject({
      date: '2027-10-29',
    });
    const sat = when({ raw: 'السبت', anchor: 'weekday', weekday: 'sat', qualifier: 'plain' });
    expect(
      targetOf([move('L3', 'move', { when: sat })], clock, {
        planDay,
        answer: 'الخضار السبت',
      }),
    ).toMatchObject({ date: '2027-10-30' });
  });

  test('[R07] a near «الخميس الجاي» keeps both readings for the owner to pick', () => {
    // Tuesday 12 January: «الخميس الجاي» may be the 14th or the 21st.
    const clock: Clock = { now: '2027-01-12T21:30:00+02:00' };
    const planDay = parseIsoDate('2027-01-12') as LocalDate;
    const thursday = when({
      raw: 'الخميس الجاي',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'next',
      ambiguity_hint: 'near_weekday',
    });
    const result = preview({ moves: [move('L3', 'move', { when: thursday })] }, clock, {
      planDay,
      answer: 'الخضار الخميس الجاي',
    });
    const [only] = result.moves;
    expect(only?.target?.readings).toHaveLength(2);
    expect(only?.target?.readings).toContain(only?.target?.date);
    expect(only?.needs).toEqual(['reading']);
  });

  test('[F2.4] a week, a Hijri event and a written date resolve in code to a day', () => {
    const nextWeek = when({ raw: 'الأسبوع الجاي', anchor: 'week', qualifier: 'next' });
    expect(
      targetOf([move('L3', 'move', { when: nextWeek })], {}, { answer: 'الخضار الأسبوع الجاي' }),
    ).toMatchObject({ date: '2027-01-16', rule: 'R08', issue: null });
    const written = when({
      raw: '20/1',
      anchor: 'date',
      date: { day: 20, month: 1, year: null, calendar: 'gregorian' },
    });
    expect(
      targetOf([move('L3', 'move', { when: written })], {}, { answer: 'الخضار يوم 20/1' }),
    ).toMatchObject({ date: '2027-01-20', rule: 'R19' });
    const ramadan = when({ raw: 'رمضان', anchor: 'hijri_event', hijri_event: 'ramadan' });
    const target = targetOf([move('L3', 'move', { when: ramadan })], {}, { answer: 'خليها رمضان' });
    expect(target).toMatchObject({ rule: 'R16', issue: null });
    expect(target?.date).toMatch(/^2027-02-/);
  });

  test('[§5.4.3] a broken, vague, repeating or past day is never guessed: the owner picks it', () => {
    const cases: [unknown, string, string][] = [
      [{ ...sunday, anchor: 'marsday' }, 'الخضار على الحد', 'invalid'],
      [{ ...sunday, raw: 'الخميس' }, 'الخضار على الحد', 'invalid'],
      [when({ raw: 'قريب', fuzzy: 'soon' }), 'الخضار قريب', 'unsupported'],
      [
        when({
          raw: 'كل يوم',
          recurrence: { freq: 'daily', interval: 1, byday: [], bymonthday: null, month_part: null },
        }),
        'الخضار كل يوم',
        'unsupported',
      ],
      [when({ raw: 'امبارح', anchor: 'yesterday' }), 'الخضار امبارح', 'not_later'],
      [when({ raw: 'النهارده', anchor: 'today' }), 'الخضار النهارده', 'not_later'],
    ];
    for (const [wire, text, issue] of cases) {
      const result = preview(
        { moves: [move('L3', 'move', { when: wire as never })] },
        {},
        { answer: text },
      );
      expect(result.moves[0]?.target, text).toMatchObject({ date: null, issue });
      expect(result.moves[0]?.needs).toEqual(['date']);
      expect(result.understood).toBe('part');
    }
  });

  test('only the empty wire means no day: an empty raw with a day in its fields is refused', () => {
    const blankRaw = { ...sunday, raw: '' };
    const result = preview({ moves: [move('L3', 'move', { when: blankRaw })] });
    expect(result.moves[0]?.target).toMatchObject({ date: null, issue: 'invalid' });
    expect(result.moves[0]?.needs).toEqual(['date']);
    expect(result.understood).toBe('part');
    // The empty wire with another role is still no day.
    const due = preview({ moves: [move('L3', 'move', { when: { ...NO_WHEN, role: 'due' } })] });
    expect(due.moves[0]?.target).toMatchObject({ date: '2027-01-15', source: 'next_workday' });
    expect(due.understood).toBe('all');
  });

  test('[03-ai §6.4] unknown and out-of-context handles are dropped and counted', () => {
    // L7 is in the persisted map but its entry is not in the plan any more; L40 was never issued.
    const given = { handleMap: { L7: 'pe-removed' } };
    expect(render(given).handles.entries.get('L9')?.id).toBe('pe-bank');
    const result = preview(
      {
        moves: [move('L40', 'done'), move('L7', 'drop'), move('L9', 'done')],
        extra_moves: [{ item: 'I4', action: 'done', when: NO_WHEN, person_mention: '' }],
      },
      {},
      given,
    );
    expect(result.moves.map(({ handle, id }) => [handle, id])).toEqual([['L9', 'pe-bank']]);
    expect(result.unknownHandles).toEqual(['L40', 'L7', 'I4']);
    expect(result.dropped.every(({ reason }) => reason === 'unknown_handle')).toBe(true);
    expect(result.understood).toBe('part');
  });

  test('keeps the last move of an entry named twice, and drops moves on entries already done', () => {
    const result = preview({
      moves: [
        move('L3', 'move'),
        move('L4', 'drop'),
        move('L3', 'move', { when: sunday }),
        move('L4', 'done'),
      ],
    });
    expect(result.moves).toHaveLength(1);
    expect(result.moves[0]?.target?.date).toBe('2027-01-17');
    expect(result.dropped).toEqual([
      { handle: 'L3', action: 'move', reason: 'duplicate' },
      { handle: 'L4', action: 'drop', reason: 'duplicate' },
      { handle: 'L4', action: 'done', reason: 'settled' },
    ]);
    expect(result.unknownHandles).toEqual([]);
    // A discarded move on a done entry sends the owner to the tap list for it.
    expect(result.understood).toBe('part');
    expect(preview({ moves: [move('L3', 'move')] }).understood).toBe('all');
  });

  test('[F5.3] an open item outside the plan is an extra move that needs confirmation', () => {
    const result = preview({
      extra_moves: [{ item: 'I1', action: 'done', when: NO_WHEN, person_mention: '' }],
    });
    expect(result.extraMoves).toEqual([
      {
        handle: 'I1',
        id: 'it-invoice',
        kind: 'item',
        action: 'done',
        target: null,
        personMention: null,
        needs: ['confirm'],
      },
    ]);
  });

  test('[F8.3] a delegation keeps the name only as said in the answer, without contact details', () => {
    const delegate = (person_mention: string, text: string) =>
      preview({ moves: [move('L2', 'delegate', { person_mention })] }, {}, { answer: text })
        .moves[0];
    expect(delegate('حسن', 'البنك أديها لحسن')).toMatchObject({
      personMention: 'حسن',
      needs: [],
    });
    expect(delegate('أستاذ مجدى', 'خلّي استاذ مجدي يكلم البنك')).toMatchObject({
      personMention: 'أستاذ مجدى',
    });
    for (const [mention, text] of [
      ['', 'البنك أديها لحد'],
      ['ن', 'البنك أديها لحسن'],
      ['سن', 'البنك أديها لحسن'],
      ['حس', 'البنك أديها لحسن'],
      ['حسن ০১০১২৩৪৫৬৭৮', 'البنك أديها لحسن ০১০১২৩৪৫৬৭৮'],
      ['حسن ५', 'البنك أديها لحسن ५'],
      ['سامي', 'البنك أديها لحسن'],
      ['حسن 01012345678', 'البنك أديها لحسن 01012345678'],
    ]) {
      expect(delegate(mention ?? '', text ?? ''), mention).toMatchObject({
        personMention: null,
        needs: ['person'],
      });
    }
  });

  test('[03-ai §6.4] summary and insight keep only grounded numbers and no contact details', () => {
    const one = (summary: string, insights: string[] = []) => preview({ summary, insights });
    expect(one('3 حاجات اتقفلت', ['أغلب المتأجل النهارده كان مكالمات', 'تاني']).insights).toEqual([
      'أغلب المتأجل النهارده كان مكالمات',
    ]);
    expect(one('3 حاجات اتقفلت').summary).toBe('3 حاجات اتقفلت');
    expect(one('١ اتأجل للحد').summary).toBe('١ اتأجل للحد');
    expect(one('7 حاجات اتقفلت').summary).toBe('');
    // Digits of any script are read as numbers: Bengali and Devanagari do not slip past the grounding.
    expect(one('৫০০ جنيه اتدفعوا').summary).toBe('');
    expect(one('५०० جنيه اتدفعوا').summary).toBe('');
    expect(one('٣ حاجات اتقفلت').summary).toBe('٣ حاجات اتقفلت');
    expect(one('كلّم ০১০১২৩৪৫৬৭৮').summary).toBe('');
    expect(one('كلّم البنك على www.bank.example').summary).toBe('');
    expect(one('تمام', ['5 مكالمات اتأجلت']).insights).toEqual([]);
  });

  test('[F5.3 AI] the fallback: nothing understood, no usable move, or a failed call → the tap list', () => {
    expect(closeDayFallback()).toEqual({
      moves: [],
      extraMoves: [],
      summary: '',
      insights: [],
      dropped: [],
      unknownHandles: [],
      understood: 'none',
    });
    expect(preview({ understood: 'none' })).toEqual(closeDayFallback());
    const invented = preview({ moves: [move('L40', 'done')], summary: 'خلص', insights: ['x'] });
    expect(invented).toMatchObject({
      moves: [],
      summary: '',
      insights: [],
      unknownHandles: ['L40'],
      understood: 'none',
    });
    expect(preview({ understood: 'part' }).understood).toBe('part');
  });
});
