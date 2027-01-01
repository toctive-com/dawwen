// SPDX-License-Identifier: AGPL-3.0-only
// Candidate selection and scoring for the daily plan (E5 F5.1 Behavior 2, T5.1-02).
// The reference day is Wednesday 2027-01-13 in Cairo (UTC+2 in January). Prayer times are fixed: Fajr 04:50.
import { describe, expect, test } from 'vitest';
import {
  type CalendarProvider,
  type HijriCalendar,
  type PrayerTimes,
  resolveContext,
  type ResolveContextInput,
} from '../time/context.js';
import { fromLocal, type LocalDate } from '../time/zone.js';
import {
  ageTerm,
  CANDIDATE_LIMIT,
  type CandidateInput,
  type CandidateItem,
  type CandidateReason,
  type CandidateWorkspace,
  deadlineTerm,
  goalTerm,
  postponedTerm,
  priorityTerm,
  SCORE_WEIGHTS,
  selectCandidates,
} from './candidates.js';

const unused = (name: string) => () => {
  throw new Error(`${name} was not expected`);
};
const hijri: HijriCalendar = { toHijri: unused('toHijri'), fromHijri: unused('fromHijri') };
const calendar: CalendarProvider = { days: unused('calendar') };

const CAIRO = 'Africa/Cairo';

/** The same prayer times every day, Cairo wall time: Fajr 04:50, Dhuhr 12:00, Asr 15:00, Maghrib 17:15, Isha 18:45. */
const fixedPrayers = (date: LocalDate): PrayerTimes => {
  const at = (hour: number, minute: number) => fromLocal({ ...date, hour, minute }, CAIRO).instant;
  return {
    fajr: at(4, 50),
    sunrise: at(6, 30),
    dhuhr: at(12, 0),
    asr: at(15, 0),
    maghrib: at(17, 15),
    isha: at(18, 45),
  };
};

const context = (now: string, fields: Partial<ResolveContextInput> = {}) =>
  resolveContext({ now: new Date(now), prayer_times: fixedPrayers, hijri, calendar, ...fields });

const MIDNIGHT = { time_prefs: { day_rollover: 'midnight' } };

const WED_NOON = '2027-01-13T12:00:00+02:00';

const BUSINESS: CandidateWorkspace = { id: 'w-factory', kind: 'business', archived: false };
const PERSONAL: CandidateWorkspace = { id: 'w-personal', kind: 'personal', archived: false };
const ARCHIVED: CandidateWorkspace = { id: 'w-old', kind: 'business', archived: true };
const WORKSPACES = [BUSINESS, PERSONAL, ARCHIVED];

let serial = 0;
/** An open task that no reason selects: priority 3, no deadline, nothing scheduled, created today. */
const item = (fields: Partial<CandidateItem> = {}): CandidateItem => ({
  id: `i-${String(++serial).padStart(3, '0')}`,
  type: 'task',
  status: 'todo',
  priority: 3,
  due_precision: null,
  due_at: null,
  due_date: null,
  scheduled_for: null,
  created_at: '2027-01-13T09:00:00+02:00',
  deleted_at: null,
  workspace_id: BUSINESS.id,
  goal_id: null,
  project_status: null,
  postponed_count: 0,
  carried_over: false,
  ...fields,
});

const dueOn = (due_date: string, due_precision: 'day' | 'week' | 'month' | 'fuzzy' = 'day') => ({
  due_precision,
  due_date,
  due_at: null,
});

const input = (items: CandidateItem[], fields: Partial<CandidateInput> = {}): CandidateInput => ({
  items,
  workspaces: WORKSPACES,
  prefs: { postpone_threshold: 3 },
  scope: 'all',
  ...fields,
});

const select = (items: CandidateItem[], fields: Partial<CandidateInput> = {}, now = WED_NOON) =>
  selectCandidates(input(items, fields), context(now));

const only = (candidate: CandidateItem, fields: Partial<CandidateInput> = {}, now = WED_NOON) => {
  const { candidates } = select([candidate], fields, now);
  return candidates[0] ?? null;
};

describe('score terms', () => {
  test('the weights sum to 100', () => {
    expect(Object.values(SCORE_WEIGHTS).reduce((sum, weight) => sum + weight, 0)).toBe(100);
  });

  test.each([
    // [due in days, overdue, fuzzy, term]
    [null, false, false, 0],
    [-3, true, false, 1],
    [0, true, false, 1],
    [0, false, false, 0.9],
    [1, false, false, 0.7],
    [2, false, false, 0.6],
    [6, false, false, 0.2],
    [7, false, false, 0.1],
    [8, false, false, 0],
    [30, false, false, 0],
    [-2, false, true, 0.45],
    [1, false, true, 0.35],
    [8, false, true, 0],
  ] as const)('deadline in %s days, overdue %s, fuzzy %s: %s', (days, overdue, fuzzy, term) => {
    expect(deadlineTerm(days, overdue, fuzzy)).toBeCloseTo(term, 10);
  });

  test.each([
    [1, 1],
    [2, 2 / 3],
    [3, 1 / 3],
    [4, 0],
    [null, 0],
  ] as const)('priority %s: %s', (priority, term) => {
    expect(priorityTerm(priority)).toBeCloseTo(term, 10);
  });

  test.each([
    [null, 0],
    ['g-weekly', 1],
    ['g-other', 0.5],
  ] as const)('goal %s: %s', (goal, term) => {
    expect(goalTerm(goal, new Set(['g-weekly']))).toBe(term);
  });

  test.each([
    [0, 3, 0],
    [1, 3, 1 / 3],
    [3, 3, 1],
    [9, 3, 1],
    [1, 2, 0.5],
    [1, 0, 1],
  ] as const)('%s postponements against a threshold of %s: %s', (count, threshold, term) => {
    expect(postponedTerm(count, threshold)).toBeCloseTo(term, 10);
  });

  test.each([
    [0, 0],
    [15, 0.5],
    [30, 1],
    [400, 1],
  ] as const)('%s days old: %s', (days, term) => {
    expect(ageTerm(days)).toBe(term);
  });
});

describe('selection (Behavior 2)', () => {
  test('empty input: no candidates and nothing left out', () => {
    expect(select([])).toEqual({ candidates: [], left_out: [] });
    expect(
      selectCandidates(
        { items: [], workspaces: [], prefs: { postpone_threshold: 3 }, scope: 'all' },
        context(WED_NOON),
      ),
    ).toEqual({ candidates: [], left_out: [] });
  });

  test.each<[string, Partial<CandidateItem>, Partial<CandidateInput>, CandidateReason[]]>([
    ['overdue', dueOn('2027-01-12'), {}, ['overdue']],
    ['due today', dueOn('2027-01-13'), {}, ['due_soon']],
    ['due in 7 days', dueOn('2027-01-20'), {}, ['due_soon']],
    ['scheduled today', { scheduled_for: '2027-01-13' }, {}, ['scheduled']],
    ['scheduled in the past', { scheduled_for: '2027-01-02' }, {}, ['scheduled']],
    ['priority 1', { priority: 1 }, {}, ['priority']],
    ['priority 2', { priority: 2 }, {}, ['priority']],
    ['carried over', { carried_over: true }, {}, ['carried_over']],
    [
      'linked to a weekly focus goal',
      { goal_id: 'g-weekly' },
      { weekly_goal_ids: new Set(['g-weekly']) },
      ['weekly_goal'],
    ],
    ['a delegation follow-up due', { delegation_due: true }, {}, ['delegation']],
    [
      'several reasons, in their fixed order',
      { ...dueOn('2027-01-10'), priority: 1, carried_over: true, scheduled_for: '2027-01-11' },
      {},
      ['overdue', 'scheduled', 'priority', 'carried_over'],
    ],
    ['in progress', { status: 'in_progress', priority: 1 }, {}, ['priority']],
    ['a follow-up item', { type: 'follow_up', priority: 2 }, {}, ['priority']],
  ])('%s is a candidate', (_name, fields, extra, reasons) => {
    expect(only(item(fields), extra)?.reasons).toEqual(reasons);
  });

  test.each<[string, Partial<CandidateItem>, Partial<CandidateInput>]>([
    ['no reason at all', {}, {}],
    ['due in 8 days', dueOn('2027-01-21'), {}],
    ['scheduled tomorrow', { scheduled_for: '2027-01-14' }, {}],
    ['priority 3', { priority: 3 }, {}],
    ['priority 4', { priority: 4 }, {}],
    ['no priority', { priority: null }, {}],
    ['a goal that is not in the weekly focus', { goal_id: 'g-other' }, {}],
    ['a note', { type: 'note', priority: 1 }, {}],
    ['an idea', { type: 'idea', priority: 1 }, {}],
    ['an event', { type: 'event', status: null, priority: 1 }, {}],
    ['a decision', { type: 'decision', status: null, priority: 1 }, {}],
    ['in the inbox', { status: 'inbox', priority: 1 }, {}],
    ['done', { status: 'done', priority: 1 }, {}],
    ['cancelled', { status: 'cancelled', priority: 1 }, {}],
    ['someday', { status: 'someday', priority: 1 }, {}],
    ['deleted', { deleted_at: '2027-01-12T10:00:00Z', priority: 1 }, {}],
    ['in an archived workspace', { workspace_id: ARCHIVED.id, priority: 1 }, {}],
    ['in a workspace not given', { workspace_id: 'w-unknown', priority: 1 }, {}],
    ['in a paused project', { project_status: 'paused', priority: 1 }, {}],
    ['in an archived project', { project_status: 'archived', priority: 1 }, {}],
    ['in a business on a personal-only day', { priority: 1 }, { scope: 'personal_only' }],
    ['waiting, follow-up due in 3 days', { status: 'waiting', ...dueOn('2027-01-16') }, {}],
    ['waiting, priority 1 without a due follow-up', { status: 'waiting', priority: 1 }, {}],
    ['waiting, scheduled today', { status: 'waiting', scheduled_for: '2027-01-13' }, {}],
  ])('%s is not a candidate', (_name, fields, extra) => {
    expect(only(item(fields), extra)).toBeNull();
  });

  test.each<[string, Partial<CandidateItem>, CandidateReason[]]>([
    ['follow-up due today', dueOn('2027-01-13'), ['due_soon']],
    ['follow-up overdue', dueOn('2027-01-11'), ['overdue']],
    ['a delegation follow-up due today', { delegation_due: true }, ['delegation']],
  ])('waiting with a %s is a candidate', (_name, fields, reasons) => {
    expect(only(item({ status: 'waiting', ...fields }))?.reasons).toEqual(reasons);
  });

  test('a done project keeps its open items', () => {
    expect(only(item({ project_status: 'done', priority: 1 }))).not.toBeNull();
    expect(only(item({ project_status: 'active', priority: 1 }))).not.toBeNull();
  });

  test('a personal-only day keeps Personal items', () => {
    const personal = item({ workspace_id: PERSONAL.id, priority: 1 });
    const business = item({ priority: 1 });
    const { candidates } = select([business, personal], { scope: 'personal_only' });
    expect(candidates.map((candidate) => candidate.item.id)).toEqual([personal.id]);
  });
});

describe('scores', () => {
  test('every term at its maximum scores 100', () => {
    const best = item({
      ...dueOn('2027-01-01'),
      priority: 1,
      goal_id: 'g-weekly',
      postponed_count: 3,
      created_at: '2026-11-01T10:00:00+02:00',
    });
    const candidate = only(best, {
      weekly_goal_ids: new Set(['g-weekly']),
      theme_workspace_ids: new Set([BUSINESS.id]),
      capacity_open: new Map([[BUSINESS.id, 1]]),
    });
    expect(candidate?.terms).toEqual({
      deadline: 1,
      priority: 1,
      goal: 1,
      postponed: 1,
      theme: 1,
      age: 1,
      capacity: 1,
    });
    expect(candidate?.score).toBe(100);
  });

  test('a carried-over item with nothing else scores 0 but is still a candidate', () => {
    const candidate = only(item({ carried_over: true, priority: 4 }));
    expect(candidate?.score).toBe(0);
  });

  test.each<[string, Partial<CandidateItem>, Partial<CandidateInput>, number]>([
    ['overdue only', { ...dueOn('2027-01-12'), priority: 4 }, {}, 35],
    ['due today only', { ...dueOn('2027-01-13'), priority: 4 }, {}, 31.5],
    ['due tomorrow only', { ...dueOn('2027-01-14'), priority: 4 }, {}, 24.5],
    ['fuzzy, its day passed', { ...dueOn('2027-01-10', 'fuzzy'), priority: 4 }, {}, 15.75],
    ['priority 1 only', { priority: 1 }, {}, 25],
    ['priority 2 only', { priority: 2 }, {}, 16.666667],
    ['priority 2 and a goal outside the focus', { priority: 2, goal_id: 'g-other' }, {}, 22.666667],
    ['priority 1 and postponed twice', { priority: 1, postponed_count: 2 }, {}, 31.666667],
    [
      'priority 1 and 15 days old',
      { priority: 1, created_at: '2026-12-29T10:00:00+02:00' },
      {},
      27.5,
    ],
    [
      'priority 1 on its theme day',
      { priority: 1 },
      { theme_workspace_ids: new Set([BUSINESS.id]) },
      33,
    ],
    [
      'priority 1 with half its budget open',
      { priority: 1 },
      { capacity_open: new Map([[BUSINESS.id, 0.5]]) },
      27.5,
    ],
    [
      'priority 1, capacity share out of range is clamped',
      { priority: 1 },
      { capacity_open: new Map([[BUSINESS.id, 3]]) },
      30,
    ],
    [
      'a theme of another workspace gives nothing',
      { priority: 1 },
      { theme_workspace_ids: new Set([PERSONAL.id]) },
      25,
    ],
  ])('%s: %s', (_name, fields, extra, score) => {
    expect(only(item(fields), extra)?.score).toBe(score);
  });

  test('postponements count against the owner threshold', () => {
    const slipping = item({ priority: 1, postponed_count: 2 });
    expect(only(slipping, { prefs: { postpone_threshold: 2 } })?.terms.postponed).toBe(1);
    expect(only(slipping, { prefs: { postpone_threshold: 4 } })?.terms.postponed).toBe(0.5);
  });

  test('energy is carried to the planner and does not change the score', () => {
    const low = item({ priority: 1, id: 'i-low' });
    const high = { ...low, id: 'i-high', energy: 'high' as const };
    const { candidates } = select([high, low]);
    expect(candidates[0]?.score).toBe(candidates[1]?.score);
    expect(candidates.find((c) => c.item.id === 'i-high')?.item).toMatchObject({ energy: 'high' });
  });

  test('an overdue priority-3 task outranks a priority-1 task with no deadline', () => {
    const overdue = item({ ...dueOn('2027-01-12'), priority: 3 });
    const urgent = item({ priority: 1 });
    const { candidates } = select([urgent, overdue]);
    expect(candidates.map((candidate) => candidate.item.id)).toEqual([overdue.id, urgent.id]);
  });
});

describe('order', () => {
  const ids = (selection: ReturnType<typeof select>) =>
    selection.candidates.map((candidate) => candidate.item.id);

  test('highest score first', () => {
    const a = item({ id: 'a', priority: 2 });
    const b = item({ id: 'b', ...dueOn('2027-01-12'), priority: 1 });
    const c = item({ id: 'c', priority: 1 });
    expect(ids(select([a, b, c]))).toEqual(['b', 'c', 'a']);
  });

  test('equal in every term: the smaller id first', () => {
    const y = item({ id: 'y', priority: 2, scheduled_for: '2027-01-13' });
    const x = item({ id: 'x', priority: 2, scheduled_for: '2027-01-13' });
    expect(ids(select([y, x]))).toEqual(['x', 'y']);
  });

  test.each<[string, CandidateItem, CandidateItem]>([
    [
      'the nearer deadline first when the score is equal',
      // Both fuzzy-free, priority 1: deadline in 8 days and in 30 days both score 0 for the deadline term.
      item({ id: 'b-near', priority: 1, ...dueOn('2027-01-21') }),
      item({ id: 'a-far', priority: 1, ...dueOn('2027-02-12') }),
    ],
    [
      'a deadline before none when the score is equal',
      item({ id: 'b-dated', priority: 1, ...dueOn('2027-01-30') }),
      item({ id: 'a-open', priority: 1 }),
    ],
    [
      'the older item first when the score and deadline are equal',
      item({ id: 'b-old', priority: 1, created_at: '2027-01-13T08:00:00+02:00' }),
      item({ id: 'a-new', priority: 1, created_at: '2027-01-13T10:00:00+02:00' }),
    ],
    [
      'the smaller id last of all',
      item({ id: 'a-first', priority: 1 }),
      item({ id: 'b-second', priority: 1 }),
    ],
  ])('%s', (_name, first, second) => {
    const selection = select([second, first]);
    expect(selection.candidates[0]?.score).toBe(selection.candidates[1]?.score);
    expect(ids(selection)).toEqual([first.id, second.id]);
  });

  test('a lower priority loses a tie to a higher one', () => {
    // Priority 1 alone is 25; priority 4 makes up the 25 with a weekly goal (12), a theme (8) and its full budget (5).
    const p1 = item({ id: 'z-p1', priority: 1 });
    const p4 = item({ id: 'a-p4', priority: 4, goal_id: 'g-weekly', workspace_id: PERSONAL.id });
    const selection = select([p4, p1], {
      weekly_goal_ids: new Set(['g-weekly']),
      theme_workspace_ids: new Set([PERSONAL.id]),
      capacity_open: new Map([[PERSONAL.id, 1]]),
    });
    expect(selection.candidates.map((candidate) => candidate.score)).toEqual([25, 25]);
    expect(ids(selection)).toEqual(['z-p1', 'a-p4']);
  });

  test('the order does not depend on the order of the input', () => {
    const items = [
      item({ id: 'a', priority: 1 }),
      item({ id: 'b', priority: 1 }),
      item({ id: 'c', priority: 2, ...dueOn('2027-01-15') }),
      item({ id: 'd', ...dueOn('2027-01-12') }),
      item({ id: 'e', carried_over: true }),
      item({ id: 'f', priority: 1, postponed_count: 5 }),
    ];
    const expected = ids(select(items));
    for (let shift = 1; shift < items.length; shift++) {
      const rotated = [...items.slice(shift), ...items.slice(0, shift)];
      expect(ids(select(rotated))).toEqual(expected);
      expect(ids(select([...rotated].reverse()))).toEqual(expected);
    }
  });

  test(`the top ${CANDIDATE_LIMIT} are candidates and the rest are left out, in order`, () => {
    const items = Array.from({ length: CANDIDATE_LIMIT + 5 }, (_, index) =>
      item({
        id: `i-${String(index).padStart(3, '0')}`,
        priority: 2,
        // Older items score more, so the expected order is the reverse of the index.
        created_at: new Date(Date.parse('2027-01-13T09:00:00+02:00') - index * 86_400_000 * 0.4),
      }),
    );
    const { candidates, left_out } = select(items);
    expect(candidates).toHaveLength(CANDIDATE_LIMIT);
    expect(left_out).toHaveLength(5);
    const all = [...candidates, ...left_out];
    for (let index = 1; index < all.length; index++) {
      expect(all[index - 1]!.score).toBeGreaterThanOrEqual(all[index]!.score);
    }
    expect(left_out.every((candidate) => candidate.score <= candidates.at(-1)!.score)).toBe(true);
  });

  test('exactly the limit leaves nothing out', () => {
    const items = Array.from({ length: CANDIDATE_LIMIT }, () => item({ priority: 1 }));
    const { candidates, left_out } = select(items);
    expect(candidates).toHaveLength(CANDIDATE_LIMIT);
    expect(left_out).toEqual([]);
  });
});

describe('the user-day (D-037, D-114)', () => {
  // Thursday 2027-01-14 at 02:00 Cairo, before Fajr (04:50): with the Fajr rollover the user-day is still Wednesday.
  const BEFORE_FAJR = '2027-01-14T02:00:00+02:00';

  test.each<[string, Partial<ResolveContextInput>, boolean]>([
    ['Fajr rollover: tomorrow is not scheduled yet', {}, false],
    ['midnight rollover: it is today', MIDNIGHT, true],
  ])('scheduled for Thursday at 02:00, %s', (_name, prefs, selected) => {
    const scheduled = item({ scheduled_for: '2027-01-14' });
    const result = selectCandidates(input([scheduled]), context(BEFORE_FAJR, prefs));
    expect(result.candidates.length === 1).toBe(selected);
  });

  test.each<[string, Partial<ResolveContextInput>, number | null]>([
    ['Fajr rollover: 8 user-days away', {}, null],
    ['midnight rollover: 7 days away', MIDNIGHT, 7],
  ])('due Thursday 2027-01-21 at 02:00, %s', (_name, prefs, days) => {
    const due = item(dueOn('2027-01-21'));
    const result = selectCandidates(input([due]), context(BEFORE_FAJR, prefs));
    expect(result.candidates[0]?.due_in_days ?? null).toBe(days);
  });

  test('an exact deadline at 03:00 said at 01:00 is due today, not tomorrow', () => {
    const due = item({
      due_precision: 'exact',
      due_at: '2027-01-14T03:00:00+02:00',
      due_date: null,
    });
    const candidate = selectCandidates(input([due]), context('2027-01-14T01:00:00+02:00'))
      .candidates[0];
    expect(candidate).toMatchObject({ due_in_days: 0, overdue: false, reasons: ['due_soon'] });
    expect(candidate?.terms.deadline).toBe(0.9);
  });

  test('a day deadline is overdue from midnight even before Fajr, counted as 0 days late', () => {
    const due = item(dueOn('2027-01-13'));
    const candidate = selectCandidates(input([due]), context(BEFORE_FAJR)).candidates[0];
    expect(candidate).toMatchObject({ due_in_days: 0, overdue: true, reasons: ['overdue'] });
  });

  test('age counts user-days: created before Fajr belongs to the day before', () => {
    const early = item({ priority: 1, created_at: '2027-01-13T03:00:00+02:00' });
    const candidate = only(early);
    // Created on user-day 2027-01-12, one day old at Wednesday noon.
    expect(candidate?.terms.age).toBeCloseTo(1 / 30, 10);
  });
});

describe('Egyptian summer time in Africa/Cairo', () => {
  // 2027-04-30 is the last Friday of April: 00:00–00:59 does not exist. 01:30 EEST is 22:30 UTC the day before.
  const SPRING_NIGHT = '2027-04-29T22:30:00Z';

  test('the night the clocks go forward is still the Thursday user-day', () => {
    const due = item(dueOn('2027-05-06'));
    const scheduled = item({ scheduled_for: '2027-04-30' });
    const result = selectCandidates(input([due, scheduled]), context(SPRING_NIGHT));
    // Thursday 04-29 is today: Thursday 05-06 is 7 days away, the Friday is tomorrow.
    expect(result.candidates.map((c) => [c.item.id, c.due_in_days])).toEqual([[due.id, 7]]);
  });

  test('age across the switch counts days, not 24-hour spans', () => {
    const old = item({ priority: 1, created_at: '2027-03-30T10:00:00+02:00' });
    expect(selectCandidates(input([old]), context(SPRING_NIGHT)).candidates[0]?.terms.age).toBe(1);
    const younger = item({ priority: 1, created_at: '2027-04-14T10:00:00+02:00' });
    // 04-14 to 04-29 is 15 days: half.
    expect(selectCandidates(input([younger]), context(SPRING_NIGHT)).candidates[0]?.terms.age).toBe(
      0.5,
    );
  });

  // 2027-10-28 is the last Thursday of October: 23:00–23:59 happens twice.
  test.each([
    ['the first 23:30 (EEST)', '2027-10-28T20:30:00Z'],
    ['the repeated 23:30 (EET)', '2027-10-28T21:30:00Z'],
  ])('at %s a deadline of that Thursday is due today, not overdue', (_name, now) => {
    const due = item(dueOn('2027-10-28'));
    expect(selectCandidates(input([due]), context(now)).candidates[0]).toMatchObject({
      due_in_days: 0,
      overdue: false,
    });
  });

  test('after the repeated hour the Thursday deadline is overdue, on the same user-day before Fajr', () => {
    const due = item(dueOn('2027-10-28'));
    const candidate = selectCandidates(input([due]), context('2027-10-29T00:30:00+02:00'))
      .candidates[0];
    expect(candidate).toMatchObject({ due_in_days: 0, overdue: true });
  });
});
