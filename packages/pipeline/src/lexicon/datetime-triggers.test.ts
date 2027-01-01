// SPDX-License-Identifier: AGPL-3.0-only
// F2.4 AC8 with the real Egyptian date lexicon: `extract.datetime` runs on the deterministic triggers of 03-ai §5.4.3
// (T2.4-90), never on the model's self-reported confidence.
import {
  calendarProvider,
  datetimeTriggers,
  prayerTimesAt,
  resolveContext,
  toWire,
  umAlQura,
  type WhenSpec,
  type WhenSpecWire,
} from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { egyptianDates } from './egyptian.js';

const ctx = resolveContext({
  now: new Date('2027-01-10T10:00:00+02:00'),
  prayer_times: prayerTimesAt(),
  hijri: umAlQura,
  calendar: calendarProvider(),
});

const spec = (fields: Partial<WhenSpec>): WhenSpec => ({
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
  v: 1,
  role: 'due',
  relation: 'on',
  range_end: null,
  recurrence: null,
  fuzzy: null,
  ambiguity_hint: 'none',
  ...fields,
});

/** A model answer: the wire form plus the self-reported confidence, which the triggers must ignore. */
const answer = (fields: Partial<WhenSpec>, confidence: number) => ({
  ...toWire(spec(fields)),
  confidence,
});

const run = (when: WhenSpecWire & { confidence: number }, text: string) =>
  datetimeTriggers({ when, remind_at: null, text, source_quote: text }, ctx, egyptianDates);

describe('extract.datetime triggers with the Egyptian date lexicon (F2.4 AC8)', () => {
  test('«قبل المغرب» with part_of_day null and confidence 0.95 runs (lexicon coverage miss)', () => {
    const triggers = run(answer({ raw: 'قبل المغرب' }, 0.95), 'كلم الحاج قبل المغرب');
    expect(triggers.map((trigger) => trigger.kind)).toContain('lexicon_miss');
  });

  test('a fully populated, resolvable spec with confidence 0.3 does not run', () => {
    const when = answer({ raw: 'قبل المغرب', part_of_day: 'before_maghrib' }, 0.3);
    expect(run(when, 'كلم الحاج قبل المغرب')).toEqual([]);
  });

  test('a date in the source quote that no raw holds runs (missed date)', () => {
    const when = answer({ raw: 'بكرة', anchor: 'tomorrow' }, 0.9);
    const triggers = run(when, 'خلص العرض بكرة وابعته للعميل يوم الخميس');
    expect(triggers.map((trigger) => trigger.kind)).toEqual(['missed_date']);
  });
});
