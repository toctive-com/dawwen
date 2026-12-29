// SPDX-License-Identifier: AGPL-3.0-only
// The mechanics of the date scanner with a small inline lexicon. The real lexicon (packages/i18n) is tested with this
// code in packages/pipeline/src/lexicon, the one place that may load both (rule 2 of 02-architecture §1).
import { describe, expect, test } from 'vitest';
import { createSpellingFold } from '../text/spelling-fold.js';
import {
  createDateScanner,
  type DateFact,
  type DateLexiconEntry,
  factCovered,
} from './date-lexicon.js';
import type { WhenPoint, WhenSpec } from './when-spec.js';

const entry = (
  id: string,
  ar: string[],
  facts: DateFact[],
  options: Partial<Pick<DateLexiconEntry, 'weak' | 'clitics' | 'unit' | 'en' | 'franco'>> = {},
): DateLexiconEntry => ({
  id,
  ar,
  en: options.en ?? [],
  franco: options.franco ?? [],
  facts,
  weak: options.weak ?? false,
  clitics: options.clitics ?? false,
  unit: options.unit ?? false,
});

const LEXICON: DateLexiconEntry[] = [
  entry('tomorrow', ['بكرة'], [{ field: 'anchor', anchor: 'tomorrow' }], {
    clitics: true,
    franco: ['bokra'],
  }),
  entry('weekday_thu', ['الخميس'], [{ field: 'weekday', weekday: 'thu' }]),
  entry('weekday_sun', ['الحد'], [{ field: 'weekday', weekday: 'sun' }], { weak: true }),
  entry('next', ['الجاي'], [{ field: 'qualifier', qualifier: 'next' }], {
    weak: true,
    en: ['next'],
  }),
  entry('this', ['ده'], [{ field: 'qualifier', qualifier: 'this' }], { weak: true }),
  entry('before', ['قبل'], [{ field: 'relation', relation: 'before' }], { weak: true }),
  entry('in_time', ['كمان'], [{ field: 'anchor', anchor: 'now' }], { weak: true }),
  entry('hours', ['ساعة', 'ساعات'], [{ field: 'offset' }], {
    weak: true,
    clitics: true,
    unit: true,
  }),
  entry('weeks', ['أسبوع'], [{ field: 'week' }], { weak: true, clitics: true, unit: true }),
  entry('day_word', ['يوم'], [], { weak: true }),
  entry('part_morning', ['الصبح'], [{ field: 'part_of_day', parts: ['morning'] }], {
    franco: ['sob7'],
  }),
  entry(
    'part_before_maghrib',
    ['قبل المغرب'],
    [{ field: 'part_of_day', parts: ['before_maghrib'] }],
  ),
  entry('eid', ['العيد'], [{ field: 'hijri_event', events: ['eid', 'eid_fitr', 'eid_adha'] }]),
  entry('month_03', ['مارس'], [{ field: 'date' }], { en: ['march'] }),
  entry('month_05_en', [], [{ field: 'date' }], { weak: true, en: ['may'] }),
  // Without `clitics`: «بعيد» (far) must not read as «ب» + «عيد».
  entry('eid_bare', ['عيد'], [{ field: 'hijri_event', events: ['eid'] }]),
];

const scanner = createDateScanner(
  LEXICON,
  createSpellingFold([
    { canonical: 'بكرة', variants: ['بكرا'] },
    { canonical: '3', variants: ['تلاتة'] },
  ]),
);
const scan = (text: string) =>
  scanner
    .findDateMentions(text)
    .map((mention) => [mention.text, mention.tokens.map((token) => token.source)]);

const POINT: WhenPoint = {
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
const spec = (fields: Partial<WhenSpec>): WhenSpec => ({
  ...POINT,
  v: 1,
  role: 'due',
  relation: 'on',
  range_end: null,
  recurrence: null,
  fuzzy: null,
  ambiguity_hint: 'none',
  ...fields,
});
const offset = (fields: Partial<NonNullable<WhenPoint['offset']>>) => ({
  minutes: 0,
  hours: 0,
  days: 0,
  weeks: 0,
  months: 0,
  ...fields,
});

describe('createDateScanner: finding mentions', () => {
  test('longest phrase wins: «قبل المغرب» is one part of the day, not «قبل» + a word', () => {
    expect(scan('قبل المغرب')).toEqual([['قبل المغرب', ['part_before_maghrib']]]);
    expect(scan('قبل الخميس')).toEqual([['قبل الخميس', ['before', 'weekday_thu']]]);
  });

  test('weak words never make a mention alone', () => {
    expect(scan('قبل ما أمشي')).toEqual([]);
    expect(scan('الحد الأدنى')).toEqual([]);
    expect(scan('ده كويس')).toEqual([]);
    expect(scan('يوم حلو')).toEqual([]);
  });

  test('a leading Arabic qualifier belongs to the word before it, not to the next date', () => {
    expect(scan('أخلص ده بكرة')).toEqual([['بكرة', ['tomorrow']]]);
    expect(scan('next الخميس')).toEqual([['next الخميس', ['next', 'weekday_thu']]]);
  });

  test('proclitics: «و», «ف», «بالـ», «للـ» always; a bare «بـ»/«لـ» only for entries that take it', () => {
    expect(scan('وبكرة')).toEqual([['وبكرة', ['tomorrow']]]);
    expect(scan('لبكرا')).toEqual([['لبكرا', ['tomorrow']]]);
    expect(scan('للخميس')).toEqual([['للخميس', ['weekday_thu']]]);
    expect(scan('بالصبح')).toEqual([['بالصبح', ['part_morning']]]);
    expect(scan('بعيد')).toEqual([]);
  });

  test('promotions: a number with «يوم» or a month, a unit with a number or «كمان», a weekday with a qualifier', () => {
    expect(scan('يوم 15')).toEqual([['يوم 15', ['day_word', 'number']]]);
    expect(scan('15 may')).toEqual([['15 may', ['number', 'month_05_en']]]);
    expect(scan('تلاتة ساعات')).toEqual([['تلاتة ساعات', ['number', 'hours']]]);
    expect(scan('كمان ساعة')).toEqual([['كمان ساعة', ['in_time', 'hours']]]);
    expect(scan('الحد الجاي')).toEqual([['الحد الجاي', ['weekday_sun', 'next']]]);
    expect(scan('may I')).toEqual([]);
    expect(scan('ساعة حلوة')).toEqual([]);
  });

  test('clock times come from parseSpokenTime, in Arabic, Franco and English', () => {
    expect(scan('الخميس الساعة ٥')).toEqual([['الخميس الساعة ٥', ['weekday_thu', 'time']]]);
    expect(scan('ستة إلا ربع')).toEqual([['ستة إلا ربع', ['time']]]);
    expect(scan('bokra at 5pm')).toEqual([['bokra at 5pm', ['tomorrow', 'time']]]);
    expect(scan('8 الصبح')).toEqual([['8 الصبح', ['time', 'part_morning']]]);
    // A number with no sign of being an hour is not one.
    expect(scan('اشتري 5 كيلو')).toEqual([]);
  });

  test('written dates and a glue word between date words', () => {
    expect(scan('15/3')).toEqual([['15/3', ['written_date']]]);
    expect(scan('١٥/٣/٢٠٢٧')).toEqual([['١٥/٣/٢٠٢٧', ['written_date']]]);
    expect(scan('bokra 3al sob7')).toEqual([['bokra 3al sob7', ['tomorrow', 'part_morning']]]);
    expect(scan('الخميس على الساعة 5')).toEqual([['الخميس على الساعة 5', ['weekday_thu', 'time']]]);
  });

  test('punctuation splits mentions; offsets point into the original text', () => {
    const text = 'كلّم أحمد بكرة، والخميس الجاي ابعت العرض';
    const mentions = scanner.findDateMentions(text);
    expect(mentions.map((mention) => mention.text)).toEqual(['بكرة', 'والخميس الجاي']);
    for (const mention of mentions) {
      expect(text.slice(mention.start, mention.end)).toBe(mention.text);
      for (const token of mention.tokens)
        expect(text.slice(token.start, token.end)).toBe(token.text);
    }
  });
});

describe('factCovered and the coverage triggers (03-ai §5.4.3 trigger 2)', () => {
  test('[F2.4-AC8] «قبل المغرب» with part_of_day null is a miss; populated, it is not', () => {
    const missing = scanner.lexiconCoverageMisses(spec({ raw: 'قبل المغرب' }));
    expect(missing.map((miss) => miss.token.source)).toEqual(['part_before_maghrib']);
    expect(
      scanner.lexiconCoverageMisses(spec({ raw: 'قبل المغرب', part_of_day: 'before_maghrib' })),
    ).toEqual([]);
  });

  test.each<[string, DateFact, Partial<WhenSpec>, boolean]>([
    ['«ده» accepts plain', { field: 'qualifier', qualifier: 'this' }, { qualifier: 'plain' }, true],
    [
      '«الجاي» needs next',
      { field: 'qualifier', qualifier: 'next' },
      { qualifier: 'plain' },
      false,
    ],
    [
      '«قبل» as a negative offset',
      { field: 'relation', relation: 'before' },
      { offset: offset({ weeks: -1 }) },
      true,
    ],
    ['«قبل» as on', { field: 'relation', relation: 'before' }, {}, false],
    [
      '«بعد» as now + offset',
      { field: 'relation', relation: 'after' },
      { anchor: 'now', offset: offset({ hours: 1 }) },
      true,
    ],
    ['«لحد» as by', { field: 'relation', relation: 'by' }, { relation: 'by' }, true],
    ['«لحد» as before', { field: 'relation', relation: 'by' }, { relation: 'before' }, false],
    [
      '«كمان» as an offset',
      { field: 'anchor', anchor: 'now' },
      { offset: offset({ minutes: 30 }) },
      true,
    ],
    [
      'a weekday in a repeat',
      { field: 'weekday', weekday: 'sun' },
      {
        recurrence: {
          freq: 'weekly',
          interval: 1,
          byday: ['sun'],
          bymonthday: null,
          month_part: null,
        },
      },
      true,
    ],
    ['a week as an offset', { field: 'week' }, { offset: offset({ weeks: 2 }) }, true],
    ['a week with nothing', { field: 'week' }, {}, false],
    [
      'month start as bymonthday 1',
      { field: 'month_part', part: 'start' },
      { recurrence: { freq: 'monthly', interval: 1, byday: [], bymonthday: 1, month_part: null } },
      true,
    ],
    [
      'any listed Eid',
      { field: 'hijri_event', events: ['eid', 'eid_fitr'] },
      { hijri_event: 'eid_fitr' },
      true,
    ],
    [
      'another Eid',
      { field: 'hijri_event', events: ['eid_adha'] },
      { hijri_event: 'eid_fitr' },
      false,
    ],
    ['a time as part of the day', { field: 'time' }, { part_of_day: 'noon' }, true],
    ['a date', { field: 'date' }, { anchor: 'date' }, true],
    ['the wrong fuzzy kind', { field: 'fuzzy', fuzzy: 'asap' }, { fuzzy: 'soon' }, false],
  ])('%s', (_why, fact, fields, covered) => {
    expect(factCovered(fact, spec(fields))).toBe(covered);
  });

  test('a part of the day next to a clock time may live in `time`', () => {
    const fact: DateFact = { field: 'part_of_day', parts: ['morning'] };
    const timed = spec({ time: { hour: 8, minute: 0, clock: '12h_spoken' } });
    expect(factCovered(fact, timed, true)).toBe(true);
    expect(factCovered(fact, timed, false)).toBe(false);
    expect(scanner.lexiconCoverageMisses({ ...timed, raw: '8 الصبح' })).toEqual([]);
  });

  test('the range end is checked too', () => {
    const range = spec({
      raw: 'من بكرة',
      relation: 'range',
      anchor: 'tomorrow',
      range_end: { ...POINT, raw: 'للخميس', anchor: 'weekday', weekday: 'thu' },
    });
    expect(scanner.lexiconCoverageMisses(range)).toEqual([]);
    const wrong = {
      ...range,
      range_end: { ...POINT, raw: 'للخميس', anchor: 'weekday' as const, weekday: 'wed' as const },
    };
    expect(scanner.lexiconCoverageMisses(wrong).map((miss) => miss.token.text)).toEqual(['للخميس']);
  });

  test('missedDateMentions: strong date words of the quote outside every raw', () => {
    const quote = 'كلم أحمد بكرة الصبح وابعتله العرض قبل الخميس';
    expect(
      scanner.missedDateMentions(quote, ['بكرة الصبح']).map((mention) => mention.text),
    ).toEqual(['قبل الخميس']);
    expect(scanner.missedDateMentions(quote, ['بكرا الصبح', 'قبل الخميس'])).toEqual([]);
    expect(scanner.missedDateMentions('ده الخميس', ['الخميس'])).toEqual([]);
  });
});
