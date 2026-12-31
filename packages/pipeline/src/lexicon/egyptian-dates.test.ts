// SPDX-License-Identifier: AGPL-3.0-only
import type { WhenPoint, WhenSpec } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { DATE_LEXICON } from '@dawwen/i18n';
import { egyptianDates } from './egyptian.js';

const { findDateMentions, lexiconCoverageMisses, missedDateMentions, keysOf } = egyptianDates;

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
const point = (fields: Partial<WhenPoint>): WhenPoint => ({ ...POINT, ...fields });
/** The defaults of 03-ai §5.4.2: only the fields that differ are written. */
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
const spoken = (hour: number) => ({ hour, minute: 0, clock: '12h_spoken' as const });
const weekly = (...byday: NonNullable<WhenSpec['recurrence']>['byday']) => ({
  freq: 'weekly' as const,
  interval: 1,
  byday,
  bymonthday: null,
  month_part: null,
});

/** The mention texts of a text and the sources of their tokens. */
const scan = (text: string) =>
  findDateMentions(text).map((mention) => [
    mention.text,
    mention.tokens.map((token) => token.source),
  ]);

describe('findDateMentions: the F2.4 rows in Arabic, code-switched and Franco forms', () => {
  test.each<[string, string, string, string[]]>([
    ['R01', 'بكرة', 'بكرة', ['tomorrow']],
    ['R01', 'بعد بكرة', 'بعد بكرة', ['day_after_tomorrow']],
    ['R01', 'لازم أخلص ده النهارده', 'النهارده', ['today']],
    ['R02', 'بعد الضهر', 'بعد الضهر', ['part_after_dhuhr']],
    ['R02', 'الصبح بدري', 'الصبح بدري', ['part_early_morning']],
    ['R02', 'نص الليل', 'نص الليل', ['part_midnight']],
    ['R02', 'العشا', 'العشا', ['part_isha']],
    ['R03', 'الساعة ٥', 'الساعة ٥', ['time']],
    ['R03', 'ستة إلا ربع', 'ستة إلا ربع', ['time']],
    ['R03', '8 الصبح', '8 الصبح', ['time', 'part_morning']],
    ['R04', 'كمان ساعتين', 'كمان ساعتين', ['in_time', 'hour_parts']],
    ['R04', 'بعد نص ساعة', 'بعد نص ساعة', ['after', 'hour_parts']],
    ['R04', 'خلال 3 ساعات', '3 ساعات', ['number', 'hours']],
    ['R05', 'آخر النهار', 'آخر النهار', ['part_work_end']],
    ['R06', 'يوم الخميس', 'يوم الخميس', ['weekday_thu_day']],
    ['R06', 'الخميس ده', 'الخميس ده', ['weekday_thu', 'this']],
    ['R07', 'الخميس اللي جاي', 'الخميس اللي جاي', ['weekday_thu', 'next']],
    ['R08', 'الأسبوع الجاي', 'الأسبوع الجاي', ['week', 'next']],
    ['R09', 'آخر الأسبوع', 'آخر الأسبوع', ['week_end']],
    ['R10', 'أول الأسبوع الجاي', 'أول الأسبوع الجاي', ['week_start', 'next']],
    ['R11', 'آخر الشهر', 'آخر الشهر', ['month_end']],
    ['R11', 'نص الشهر', 'نص الشهر', ['month_mid']],
    ['R12', 'لازم أخلص قبل الخميس', 'قبل الخميس', ['before', 'weekday_thu']],
    ['R13', 'الخميس بالكتير', 'الخميس بالكتير', ['weekday_thu', 'by']],
    ['R14', 'من الحد للخميس', 'الحد للخميس', ['weekday_sun_colloquial', 'weekday_thu']],
    ['R15', 'كل يوم حد', 'كل يوم حد', ['weekday_sun_every']],
    ['R15', 'كل أول شهر', 'كل أول شهر', ['monthly_start']],
    ['R15', 'كل جمعة بعد الصلاة', 'كل جمعة بعد الصلاة', ['weekday_fri_every', 'part_after_prayer']],
    ['R16', 'قبل رمضان بأسبوع', 'قبل رمضان بأسبوع', ['before', 'ramadan', 'weeks']],
    ['R16', 'في العشر الأواخر', 'العشر الأواخر', ['ramadan_last_ten']],
    ['R16', 'بعد العيد الكبير', 'بعد العيد الكبير', ['after', 'eid_adha']],
    ['R17', 'بعد الفطار', 'بعد الفطار', ['part_after_iftar']],
    ['R17', 'السحور', 'السحور', ['part_suhoor']],
    ['R18', 'Sunday الجاية', 'Sunday الجاية', ['weekday_sun', 'next']],
    ['R18', 'next Sunday', 'next Sunday', ['next', 'weekday_sun']],
    ['R18', 'el sob7', 'el sob7', ['part_morning']],
    ['R18', 'bokra 3al sob7', 'bokra 3al sob7', ['tomorrow', 'part_morning']],
    ['R18', 'el khamis el gay', 'el khamis el gay', ['weekday_thu', 'next']],
    ['R18', 'ba3d el dohr', 'ba3d el dohr', ['part_after_dhuhr']],
    ['R18', 'akher el esbo3', 'akher el esbo3', ['week_end']],
    ['R18', 'tomorrow at 5pm', 'tomorrow at 5pm', ['tomorrow', 'time']],
    ['R19', '15/3', '15/3', ['written_date']],
    ['R19', '١٥ مارس', '١٥ مارس', ['number', 'month_03']],
    ['R19', '15 March', '15 March', ['number', 'month_03']],
    ['R19', 'يوم 15', 'يوم 15', ['day_word', 'number']],
    ['R20', 'في أقرب وقت', 'في أقرب وقت', ['asap']],
    ['R20', 'الفترة الجاية', 'الفترة الجاية', ['coming_period']],
  ])('%s «%s» → «%s»', (_row, text, mention, sources) => {
    expect(scan(text)).toEqual([[mention, sources]]);
  });

  test.each([
    ['والخميس', 'weekday_thu'],
    ['للخميس', 'weekday_thu'],
    ['بالليل', 'part_night'],
    ['لبكرة', 'tomorrow'],
    ['وبكره', 'tomorrow'],
    ['فالعيد', 'eid'],
  ])('«%s» reads through its proclitic', (text, source) => {
    expect(scan(text)).toEqual([[text, [source]]]);
  });

  test('spelling variants and Eastern digits match', () => {
    expect(scan('بكرا الضهر')).toEqual([['بكرا الضهر', ['tomorrow', 'part_dhuhr']]]);
    expect(scan('النهاردة الظهر')).toEqual([['النهاردة الظهر', ['today', 'part_dhuhr']]]);
    expect(scan('١٥/٣')).toEqual([['١٥/٣', ['written_date']]]);
  });

  test.each([
    'قبل ما أخلص',
    'الحد الأدنى للطلب',
    'خلي الاتنين يجوا',
    'قريب من البيت',
    'ده كويس',
    'اشتري 3 كيلو',
    'بعيد عن هنا',
    'كل حد عنده رأيه',
    'May I come in',
  ])('«%s» holds no date', (text) => {
    expect(findDateMentions(text)).toEqual([]);
  });

  test('a weak weekday counts with a qualifier or «يوم»', () => {
    expect(scan('الحد الجاي')).toEqual([['الحد الجاي', ['weekday_sun_colloquial', 'next']]]);
    expect(scan('يوم الاتنين')).toEqual([['يوم الاتنين', ['weekday_mon_day']]]);
    expect(scan('الاتنين')).toEqual([]);
    expect(scan('التلات')).toEqual([]);
    expect(scan('الأربع')).toEqual([]);
  });

  test.each<[string, string, string]>([
    ['الأحد', 'الأحد', 'weekday_sun'],
    ['الاثنين', 'الاثنين', 'weekday_mon'],
    ['الإثنين', 'الإثنين', 'weekday_mon'],
    ['الثلاثاء', 'الثلاثاء', 'weekday_tue'],
    ['الأربعاء', 'الأربعاء', 'weekday_wed'],
    ['sunday', 'sunday', 'weekday_sun'],
    ['monday', 'monday', 'weekday_mon'],
    ['tuesday', 'tuesday', 'weekday_tue'],
    ['wednesday', 'wednesday', 'weekday_wed'],
    ['meeting monday', 'monday', 'weekday_mon'],
    ['تسليم التقرير wednesday', 'wednesday', 'weekday_wed'],
    ['el 7ad', 'el 7ad', 'weekday_sun'],
    ['el etnein', 'el etnein', 'weekday_mon'],
    ['el talat', 'el talat', 'weekday_tue'],
    ['el arba3', 'el arba3', 'weekday_wed'],
    ['والأربعاء', 'والأربعاء', 'weekday_wed'],
  ])('formal, English and Franco weekdays are strong: «%s»', (text, mention, source) => {
    expect(scan(text)).toEqual([[mention, [source]]]);
  });

  test.each<[string, string[]]>([
    ['el 5amis el gai', ['weekday_thu', 'next']],
    ['el 5amis elly gai', ['weekday_thu', 'next']],
    ['el khamis elli gai', ['weekday_thu', 'next']],
    ['el esbo3 el gai', ['week', 'next']],
    ['el gom3a el gaya', ['weekday_fri', 'next']],
  ])('Franco «next» after a date word: «%s»', (text, sources) => {
    expect(scan(text)).toEqual([[text, sources]]);
  });

  test('punctuation ends a mention; offsets point into the text', () => {
    const text = 'كلم أحمد بكرة، وابعتله العرض الخميس الساعة 5';
    const mentions = findDateMentions(text);
    expect(mentions.map((mention) => mention.text)).toEqual(['بكرة', 'الخميس الساعة 5']);
    for (const mention of mentions) {
      expect(text.slice(mention.start, mention.end)).toBe(mention.text);
      for (const token of mention.tokens)
        expect(text.slice(token.start, token.end)).toBe(token.text);
    }
  });
});

/** One spec per example of the 03-ai §5.4.2 table: a correct spec leaves no date word unaccounted for. */
const COVERED: WhenSpec[] = [
  spec({ raw: 'بكرة', anchor: 'tomorrow' }),
  spec({ raw: 'بعد الضهر', part_of_day: 'after_dhuhr' }),
  spec({ raw: 'الصبح بدري', part_of_day: 'early_morning' }),
  spec({ raw: 'آخر الليل', part_of_day: 'late_night' }),
  spec({ raw: 'نص الليل', part_of_day: 'midnight' }),
  spec({ raw: 'الساعة ٥', time: spoken(5), ambiguity_hint: 'bare_hour' }),
  spec({ raw: 'كمان ساعتين', anchor: 'now', offset: offset({ hours: 2 }) }),
  spec({ raw: 'بعد نص ساعة', anchor: 'now', offset: offset({ minutes: 30 }) }),
  spec({ raw: 'آخر النهار', anchor: 'today', part_of_day: 'work_end' }),
  spec({ raw: 'الخميس', anchor: 'weekday', weekday: 'thu', qualifier: 'plain' }),
  spec({ raw: 'الخميس ده', anchor: 'weekday', weekday: 'thu', qualifier: 'this' }),
  spec({
    raw: 'الخميس الجاي',
    anchor: 'weekday',
    weekday: 'thu',
    qualifier: 'next',
    ambiguity_hint: 'near_weekday',
  }),
  spec({ raw: 'الأسبوع الجاي', anchor: 'week', qualifier: 'next', relation: 'by' }),
  spec({ raw: 'آخر الأسبوع', anchor: 'week', qualifier: 'this', week_part: 'end' }),
  spec({ raw: 'أول الأسبوع الجاي', anchor: 'week', qualifier: 'next', week_part: 'start' }),
  spec({ raw: 'آخر الشهر', anchor: 'month', qualifier: 'this', month_part: 'end' }),
  spec({ raw: 'أول الشهر الجاي', anchor: 'month', qualifier: 'next', month_part: 'start' }),
  spec({ raw: 'نص الشهر', anchor: 'month', qualifier: 'this', month_part: 'mid' }),
  spec({
    raw: 'قبل الخميس',
    relation: 'before',
    anchor: 'weekday',
    weekday: 'thu',
    qualifier: 'plain',
  }),
  spec({
    raw: 'لحد الخميس',
    relation: 'by',
    anchor: 'weekday',
    weekday: 'thu',
    qualifier: 'plain',
  }),
  spec({
    raw: 'الخميس بالكتير',
    relation: 'by',
    anchor: 'weekday',
    weekday: 'thu',
    qualifier: 'plain',
  }),
  spec({
    raw: 'من الحد للخميس',
    relation: 'range',
    anchor: 'weekday',
    weekday: 'sun',
    range_end: point({ raw: 'الخميس', anchor: 'weekday', weekday: 'thu' }),
  }),
  spec({ raw: 'كل يوم حد', recurrence: weekly('sun') }),
  spec({
    raw: 'كل أول شهر',
    recurrence: { freq: 'monthly', interval: 1, byday: [], bymonthday: 1, month_part: null },
  }),
  spec({
    raw: 'كل يوم الصبح',
    part_of_day: 'morning',
    recurrence: { freq: 'daily', interval: 1, byday: [], bymonthday: null, month_part: null },
  }),
  spec({ raw: 'كل جمعة بعد الصلاة', part_of_day: 'after_jumuah', recurrence: weekly('fri') }),
  spec({
    raw: 'بعد العيد',
    relation: 'after',
    anchor: 'hijri_event',
    hijri_event: 'eid',
    ambiguity_hint: 'which_eid',
  }),
  spec({
    raw: 'قبل رمضان بأسبوع',
    anchor: 'hijri_event',
    hijri_event: 'ramadan_start',
    offset: offset({ weeks: -1 }),
  }),
  spec({ raw: 'أول يوم رمضان', anchor: 'hijri_event', hijri_event: 'ramadan_start' }),
  spec({ raw: 'في العشر الأواخر', anchor: 'hijri_event', hijri_event: 'ramadan_last_ten' }),
  spec({ raw: 'بعد الفطار', part_of_day: 'after_iftar' }),
  spec({ raw: 'قبل الفطار', part_of_day: 'before_iftar' }),
  spec({ raw: 'بعد التراويح', part_of_day: 'after_taraweeh' }),
  spec({ raw: 'السحور', part_of_day: 'suhoor' }),
  spec({ raw: 'Sunday الجاية', anchor: 'weekday', weekday: 'sun', qualifier: 'next' }),
  spec({ raw: 'el sobh', part_of_day: 'morning' }),
  spec({
    raw: '15/3',
    anchor: 'date',
    date: { day: 15, month: 3, year: null, calendar: 'gregorian' },
  }),
  spec({
    raw: '١٥ مارس',
    anchor: 'date',
    date: { day: 15, month: 3, year: null, calendar: 'gregorian' },
  }),
  spec({ raw: 'في أقرب وقت', fuzzy: 'asap' }),
  spec({ raw: 'الفترة الجاية', fuzzy: 'coming_period' }),
  spec({
    raw: 'بعد صلاة الجمعة',
    anchor: 'weekday',
    weekday: 'fri',
    qualifier: 'plain',
    part_of_day: 'after_jumuah',
  }),
  spec({
    raw: 'الخميس الساعة ١١',
    role: 'start',
    anchor: 'weekday',
    weekday: 'thu',
    time: spoken(11),
  }),
  spec({
    raw: 'الخميس الصبح',
    role: 'remind',
    anchor: 'weekday',
    weekday: 'thu',
    part_of_day: 'morning',
  }),
  spec({ raw: '8 الصبح', time: spoken(8) }),
  spec({ raw: 'في رمضان', relation: 'range', anchor: 'hijri_event', hijri_event: 'ramadan' }),
  spec({ raw: 'بكرة', anchor: 'tomorrow' }),
  spec({
    raw: 'لازم يخلص الأسبوع الجاي',
    role: 'due',
    relation: 'by',
    anchor: 'week',
    qualifier: 'next',
  }),
];

describe('lexiconCoverageMisses: 03-ai §5.4.3 trigger 2 (a)', () => {
  test.each(COVERED.map((covered) => [covered.raw, covered] as const))(
    'a correct spec for «%s» has no miss',
    (_raw, covered) => {
      expect(lexiconCoverageMisses(covered)).toEqual([]);
    },
  );

  test('[F2.4-AC8] «قبل المغرب» with part_of_day null is a miss, whatever confidence.when says', () => {
    const misses = lexiconCoverageMisses(spec({ raw: 'قبل المغرب', anchor: 'none' }));
    expect(misses.map((miss) => [miss.token.text, miss.facts])).toEqual([
      ['قبل المغرب', [{ field: 'part_of_day', parts: ['before_maghrib'] }]],
    ]);
    expect(
      lexiconCoverageMisses(spec({ raw: 'قبل المغرب', part_of_day: 'before_maghrib' })),
    ).toEqual([]);
  });

  test.each<[string, Partial<WhenSpec>, string]>([
    [
      '«الجاي» read as plain',
      { raw: 'الخميس الجاي', anchor: 'weekday', weekday: 'thu', qualifier: 'plain' },
      'الجاي',
    ],
    [
      '«قبل» read as on',
      { raw: 'قبل الخميس', anchor: 'weekday', weekday: 'thu', qualifier: 'plain' },
      'قبل',
    ],
    ['«لحد» read as on', { raw: 'لحد الخميس', anchor: 'weekday', weekday: 'thu' }, 'لحد'],
    ['the wrong weekday', { raw: 'الخميس', anchor: 'weekday', weekday: 'wed' }, 'الخميس'],
    ['«بكرة» dropped', { raw: 'بكرة الساعة 5', time: spoken(5) }, 'بكرة'],
    ['the hour dropped', { raw: 'بكرة الساعة 5', anchor: 'tomorrow' }, 'الساعة 5'],
    [
      '«آخر الأسبوع» as a plain week',
      { raw: 'آخر الأسبوع', anchor: 'week', qualifier: 'this' },
      'آخر الأسبوع',
    ],
    ['the repeat dropped', { raw: 'كل يوم حد', anchor: 'weekday', weekday: 'sun' }, 'كل يوم حد'],
    [
      'the wrong Eid',
      { raw: 'العيد الكبير', anchor: 'hijri_event', hijri_event: 'eid_fitr' },
      'العيد الكبير',
    ],
    [
      'the offset dropped',
      { raw: 'قبل رمضان بأسبوع', anchor: 'hijri_event', hijri_event: 'ramadan_start' },
      'قبل',
    ],
    ['Franco «bokra» dropped', { raw: 'bokra el sob7', part_of_day: 'morning' }, 'bokra'],
  ])('%s is a miss', (_why, fields, missed) => {
    expect(lexiconCoverageMisses(spec(fields)).map((miss) => miss.token.text)).toContain(missed);
  });

  test('a range checks the words of its end too', () => {
    const range = spec({
      raw: 'من الحد',
      relation: 'range',
      anchor: 'weekday',
      weekday: 'sun',
      range_end: point({ raw: 'للخميس', anchor: 'weekday', weekday: 'wed' }),
    });
    expect(lexiconCoverageMisses(range).map((miss) => miss.token.text)).toEqual(['للخميس']);
  });
});

describe('missedDateMentions: 03-ai §5.4.3 trigger 2 (b)', () => {
  test('a formal weekday with no raw is a missed date', () => {
    expect(missedDateMentions('خلص التقرير الأربعاء', []).map((mention) => mention.text)).toEqual([
      'الأربعاء',
    ]);
  });

  const quote = 'كلم أحمد بكرة الصبح وابعتله العرض قبل الخميس';

  test('a date in the quote outside every raw is missed', () => {
    expect(missedDateMentions(quote, ['بكرة الصبح']).map((mention) => mention.text)).toEqual([
      'قبل الخميس',
    ]);
  });

  test('no miss when every date is inside a raw, also when the raw is spelled differently', () => {
    expect(missedDateMentions(quote, ['بكرة الصبح', 'قبل الخميس'])).toEqual([]);
    expect(missedDateMentions(quote, ['بكره الصبح', 'قبل الخميس'])).toEqual([]);
  });

  test('a raw that covers only part of a mention leaves the rest missed', () => {
    expect(
      missedDateMentions(quote, ['بكرة', 'قبل الخميس']).map((mention) => mention.text),
    ).toEqual(['بكرة الصبح']);
  });

  test('weak words outside the raw do not count', () => {
    expect(missedDateMentions('ده الخميس', ['الخميس'])).toEqual([]);
    expect(missedDateMentions('قبل ما أخلص الخميس', ['الخميس'])).toEqual([]);
  });
});

describe('the date lexicon after the spelling fold (T2.4-07)', () => {
  const formsOf = (entry: (typeof DATE_LEXICON)[number]) => [
    ...entry.ar,
    ...entry.en,
    ...entry.franco,
  ];

  test('a form belongs to one entry only', () => {
    const owner = new Map<string, string>();
    for (const entry of DATE_LEXICON) {
      for (const form of formsOf(entry)) {
        const key = keysOf(form).join(' ');
        const before = owner.get(key);
        expect(
          before === undefined || before === entry.id,
          `«${form}»: ${before} and ${entry.id}`,
        ).toBe(true);
        owner.set(key, entry.id);
      }
    }
  });

  test('no form starts with a number: the fold turns «تلات» and «اتنين» into digits', () => {
    for (const entry of DATE_LEXICON) {
      for (const form of formsOf(entry)) {
        expect(keysOf(form)[0], `${entry.id}: «${form}»`).not.toMatch(/^\d+$/u);
      }
    }
  });

  test('every form is found as a mention of its own entry', () => {
    for (const entry of DATE_LEXICON.filter((candidate) => !candidate.weak)) {
      for (const form of formsOf(entry)) {
        const mentions = findDateMentions(form);
        expect(
          mentions.map((mention) => mention.text),
          `${entry.id}: «${form}»`,
        ).toEqual([form]);
        expect(
          mentions[0]?.tokens.map((token) => token.source),
          `${entry.id}: «${form}»`,
        ).toContain(entry.id);
      }
    }
  });
});

describe('scanner cost', () => {
  test('a 14 000-word transcript is scanned in linear time', () => {
    const sentence = 'هكلم حسن بكرة الساعة 5 ونص عشان الفاتورة ومش هروح المخزن يوم السبت الصبح. ';
    const text = sentence.repeat(1000);
    const started = performance.now();
    const mentions = findDateMentions(text);
    const elapsed = performance.now() - started;
    expect(mentions).toHaveLength(2000);
    // About 0.1 s on a dev machine; it took > 3 s when every clock time re-read the rest of the text.
    expect(elapsed).toBeLessThan(1000);
  });
});
