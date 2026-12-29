// SPDX-License-Identifier: AGPL-3.0-only
// The Egyptian date lexicon (E2 F2.4, T2.4-07): the words people say for a day, a part of the day, a week, a month, a
// Hijri event, a duration or a repeat, in Arabic, in English inside Arabic (code-switching) and in Franco. Each entry
// names the `WhenSpec` v1 facts (03-ai §5.4.1) its words carry, so code can tell whether a spec accounts for every date
// word of its `raw`, and whether a quote holds a date outside every `raw` (the deterministic trigger 2 of 03-ai
// §5.4.3). This file is the data; `createDateScanner` of `core/time` reads it. Which date the words mean is the
// resolver's job.
import type {
  DateFact,
  DateLexiconEntry,
  HijriEvent,
  PartOfDay,
  WhenQualifier,
  WhenWeekday,
} from '@dawwen/core';
import { FRANCO_LEXICON } from '../franco/lexicon.js';

/** Bump it when an entry, a form or a fact changes, like `EG_SPELLING_VARIANTS_VERSION`. */
export const DATE_LEXICON_VERSION = 1;

interface Forms {
  ar?: readonly string[];
  en?: readonly string[];
  /**
   * Arabic words whose Franco spellings the Franco lexicon of F2.2 (T2.2-02) lists: they are taken from there, so one
   * list holds them. The test checks that each word is in it.
   */
  francoOf?: readonly string[];
  /** Franco forms that list does not have: phrases, «el …» forms. */
  franco?: readonly string[];
}

/** The Franco spellings of an Arabic word in `FRANCO_LEXICON`, none when it has no entry. */
export const francoSpellingsOf = (arabic: string): readonly string[] =>
  FRANCO_LEXICON.find((candidate) => candidate.arabic === arabic)?.forms ?? [];

interface Options {
  weak?: boolean;
  clitics?: boolean;
  unit?: boolean;
}

const entry = (
  id: string,
  forms: Forms,
  facts: readonly DateFact[],
  options: Options = {},
): DateLexiconEntry => ({
  id,
  ar: [...new Set(forms.ar)],
  en: [...new Set(forms.en)],
  franco: [
    ...new Set([...(forms.francoOf ?? []).flatMap(francoSpellingsOf), ...(forms.franco ?? [])]),
  ],
  facts,
  weak: options.weak ?? false,
  clitics: options.clitics ?? false,
  unit: options.unit ?? false,
});

const anchor = (value: Extract<DateFact, { field: 'anchor' }>['anchor']): DateFact => ({
  field: 'anchor',
  anchor: value,
});
const parts = (...values: PartOfDay[]): DateFact => ({ field: 'part_of_day', parts: values });
const events = (...values: HijriEvent[]): DateFact => ({ field: 'hijri_event', events: values });
const qualifier = (value: WhenQualifier): DateFact => ({ field: 'qualifier', qualifier: value });
const weekday = (value: WhenWeekday): DateFact => ({ field: 'weekday', weekday: value });
const relation = (value: 'before' | 'by' | 'after'): DateFact => ({
  field: 'relation',
  relation: value,
});
const withPrefix = (prefixes: readonly string[], forms: readonly string[]): string[] =>
  prefixes.flatMap((prefix) => forms.map((form) => `${prefix} ${form}`));
const WEEK: DateFact = { field: 'week' };
const MONTH: DateFact = { field: 'month' };
const OFFSET: DateFact = { field: 'offset' };
const DATE: DateFact = { field: 'date' };
const RECURRENCE: DateFact = { field: 'recurrence' };

// ── Days ────────────────────────────────────────────────────────────────────────────────────────────────────────────

const DAYS: readonly DateLexiconEntry[] = [
  entry(
    'today',
    {
      ar: ['النهارده', 'إنهارده'],
      en: ['today'],
      francoOf: ['النهارده'],
      franco: ['el naharda'],
    },
    [anchor('today')],
    { clitics: true },
  ),
  entry(
    'tomorrow',
    {
      ar: ['بكرة'],
      en: ['tomorrow', 'tmrw', 'tmw'],
      francoOf: ['بكرة'],
    },
    [anchor('tomorrow')],
    { clitics: true },
  ),
  entry(
    'day_after_tomorrow',
    {
      ar: ['بعد بكرة'],
      en: ['day after tomorrow', 'the day after tomorrow'],
      franco: ['ba3d bokra', 'ba3d bukra', 'b3d bokra', 'baad bokra'],
    },
    [anchor('day_after_tomorrow')],
    { clitics: true },
  ),
  entry(
    'yesterday',
    {
      ar: ['امبارح'],
      en: ['yesterday'],
      francoOf: ['امبارح'],
    },
    [anchor('yesterday')],
  ),
  entry(
    'day_before_yesterday',
    { ar: ['أول امبارح'], en: ['day before yesterday'], franco: ['awel embare7', 'awel imbare7'] },
    [anchor('yesterday'), OFFSET],
  ),
  entry(
    'now',
    {
      ar: ['دلوقتي', 'حالا', 'حالًا', 'دلوقتي حالا'],
      en: ['now', 'right now'],
      francoOf: ['دلوقتي'],
      franco: ['7alan'],
    },
    [anchor('now')],
    { weak: true },
  ),
  // «كمان ساعتين»: in two hours.
  entry('in_time', { ar: ['كمان', 'كمان كده'], franco: ['kaman', 'kman'] }, [anchor('now')], {
    weak: true,
  }),
  // «يوم الخميس», «يوم 15»: no fact of its own.
  entry(
    'day_word',
    { ar: ['يوم', 'اليوم'], en: ['day'], francoOf: ['يوم'], franco: ['el yom'] },
    [],
    {
      weak: true,
      clitics: true,
    },
  ),
];

// ── Weekdays ────────────────────────────────────────────────────────────────────────────────────────────────────────

interface WeekdayWords {
  day: WhenWeekday;
  /** With «الـ». */
  ar: string[];
  /**
   * Without it: «كل خميس», «يوم خميس». None for Monday to Wednesday: «اتنين», «تلات» and «أربع» are the numbers, and
   * the spelling fold makes them digits.
   */
  bare: string[];
  /**
   * Formal spellings that name only the day («الأحد», «الأربعاء»): strong even when `ar` is weak. They are not in the
   * spelling families of `ar`, so the fold keeps them apart.
   */
  formal: string[];
  en: string[];
  franco: string[];
  /**
   * The «الـ» form is also an ordinary word: «الحد» (the limit), «الاتنين» (both), «التلات» (the three), «الأربع»
   * (the four). It counts only with «يوم», «كل» or a qualifier next to it. Only those «الـ» forms are weak; the
   * formal, English and Franco forms are strong.
   */
  weak: boolean;
}

const WEEKDAY_WORDS: readonly WeekdayWords[] = [
  {
    day: 'sat',
    ar: ['السبت'],
    bare: ['سبت'],
    formal: [],
    en: ['saturday'],
    franco: ['el sabt', 'elsabt'],
    weak: false,
  },
  {
    day: 'sun',
    ar: ['الحد'],
    bare: ['حد'],
    formal: ['الأحد'],
    en: ['sunday'],
    franco: ['el 7ad', 'el had', 'el a7ad'],
    weak: true,
  },
  {
    day: 'mon',
    ar: ['الاتنين'],
    bare: [],
    formal: ['الاثنين', 'الإثنين'],
    en: ['monday'],
    franco: ['el etnein', 'el etnen', 'el itnein', 'el etneen'],
    weak: true,
  },
  {
    day: 'tue',
    ar: ['التلات'],
    bare: [],
    formal: ['الثلاثاء', 'التلاتاء'],
    en: ['tuesday'],
    franco: ['el talat', 'el tala'],
    weak: true,
  },
  {
    day: 'wed',
    ar: ['الأربع'],
    bare: [],
    formal: ['الأربعاء', 'الاربعا'],
    en: ['wednesday'],
    franco: ['el arba3', 'el arb3', 'el arbe3'],
    weak: true,
  },
  {
    day: 'thu',
    ar: ['الخميس'],
    bare: ['خميس'],
    formal: [],
    en: ['thursday'],
    franco: ['el khamis', 'el 5amis', 'el khamees', 'el 5ames', 'elkhamis'],
    weak: false,
  },
  {
    day: 'fri',
    ar: ['الجمعة'],
    bare: ['جمعة'],
    formal: [],
    en: ['friday'],
    franco: ['el gom3a', 'el gum3a', 'el gom3aa', 'elgom3a'],
    weak: false,
  },
];

/** «كل حد» is «everyone» and «كل اتنين» «every two»: only these bare weekdays make a repeat after «كل». */
const REPEATED_BARE = new Set<WhenWeekday>(['sat', 'thu', 'fri']);

const WEEKDAYS: readonly DateLexiconEntry[] = WEEKDAY_WORDS.flatMap((words) => [
  entry(
    `weekday_${words.day}`,
    {
      ar: [...words.formal, ...(words.weak ? [] : words.ar)],
      en: words.en,
      franco: words.franco,
    },
    [weekday(words.day)],
    { clitics: true },
  ),
  ...(words.weak
    ? [
        entry(`weekday_${words.day}_colloquial`, { ar: words.ar }, [weekday(words.day)], {
          weak: true,
          clitics: true,
        }),
      ]
    : []),
  ...(words.bare.length > 0
    ? [entry(`weekday_${words.day}_bare`, { ar: words.bare }, [weekday(words.day)], { weak: true })]
    : []),
  entry(
    `weekday_${words.day}_day`,
    {
      ar: [...words.ar, ...words.formal, ...words.bare].map((form) => `يوم ${form}`),
      franco: words.franco.map((form) => `yom ${form}`),
    },
    [weekday(words.day)],
    { clitics: true },
  ),
  entry(
    `weekday_${words.day}_every`,
    {
      ar: [
        ...[...words.ar, ...words.formal, ...words.bare].map((form) => `كل يوم ${form}`),
        ...(REPEATED_BARE.has(words.day) ? words.bare.map((form) => `كل ${form}`) : []),
      ],
      en: words.en.map((form) => `every ${form}`),
      franco: words.franco.map((form) => `kol ${form.replace(/^el ?/u, '')}`),
    },
    [RECURRENCE, weekday(words.day)],
  ),
]);

// ── Qualifiers and relations (weak: they only qualify another date word) ────────────────────────────────────────────

const QUALIFIERS: readonly DateLexiconEntry[] = [
  entry(
    'next',
    {
      ar: ['الجاي', 'الجاية', 'اللي جاي', 'اللي جاية', 'الي جاي', 'الي جاية', 'القادم', 'القادمة'],
      en: ['next', 'coming', 'upcoming'],
      francoOf: ['الجاي'],
      // «el gai», «elly gai»: the spellings of «جاي» in the Franco lexicon after «el» / «elly» / «elli».
      franco: [
        ...withPrefix(['el', 'elly', 'elli'], francoSpellingsOf('جاي')),
        ...withPrefix(['el', 'elly', 'elli'], ['gaya', 'gaia']),
        'elgaya',
      ],
    },
    [qualifier('next')],
    { weak: true },
  ),
  entry(
    'this',
    { ar: ['ده', 'دي', 'دة', 'الحالي'], en: ['this'], francoOf: ['ده', 'دي'] },
    [qualifier('this')],
    {
      weak: true,
    },
  ),
  entry(
    'last',
    {
      ar: ['اللي فات', 'اللي فاتت', 'الي فات', 'الماضي', 'الماضية'],
      en: ['last', 'previous'],
      franco: ['elly fat', 'elli fat', 'elly fatet'],
    },
    [qualifier('last')],
    { weak: true },
  ),
  entry(
    'after_next',
    {
      ar: ['اللي بعد الجاي', 'بعد الجاي', 'اللي بعد اللي جاي'],
      en: ['after next'],
      franco: ['elly ba3d el gay', 'ba3d el gay'],
    },
    [qualifier('after_next')],
    { weak: true },
  ),
  entry('before', { ar: ['قبل'], en: ['before'], francoOf: ['قبل'] }, [relation('before')], {
    weak: true,
  }),
  entry('after', { ar: ['بعد'], en: ['after'], francoOf: ['بعد'] }, [relation('after')], {
    weak: true,
  }),
  entry(
    'by',
    {
      ar: ['لحد', 'لغاية', 'لغايت', 'بالكتير', 'بالكثير', 'في موعد أقصاه'],
      en: ['by', 'until', 'till', 'no later than'],
      francoOf: ['لحد'],
      franco: ['la7ad', 'lghayet', 'belketeer'],
    },
    [relation('by')],
    { weak: true },
  ),
  entry('every', { ar: ['كل'], en: ['every'], francoOf: ['كل'] }, [RECURRENCE], {
    weak: true,
  }),
];

// ── Weeks and months ────────────────────────────────────────────────────────────────────────────────────────────────

const WEEKS_AND_MONTHS: readonly DateLexiconEntry[] = [
  entry(
    'week',
    { ar: ['الأسبوع'], franco: ['el esbo3', 'el osbo3', 'el esboo3', 'elesbo3', 'el asbo3'] },
    [WEEK],
    {
      clitics: true,
    },
  ),
  entry('this_week', { en: ['this week'] }, [WEEK, qualifier('this')]),
  entry('next_week', { en: ['next week'] }, [WEEK, qualifier('next')]),
  entry('last_week', { en: ['last week'] }, [WEEK, qualifier('last')]),
  entry('month', { ar: ['الشهر'], franco: ['el shahr', 'el shahar', 'elshahr'] }, [MONTH], {
    clitics: true,
  }),
  entry('this_month', { en: ['this month'] }, [MONTH, qualifier('this')]),
  entry('next_month', { en: ['next month'] }, [MONTH, qualifier('next')]),
  entry('last_month', { en: ['last month'] }, [MONTH, qualifier('last')]),
  entry(
    'week_end',
    {
      ar: ['آخر الأسبوع', 'اخر الاسبوع', 'نهاية الأسبوع', 'آخر الأسبوع ده'],
      en: ['end of the week', 'end of week', 'weekend', 'the weekend'],
      franco: ['akher el esbo3', 'a5er el esbo3', 'akhr el esbo3', 'a5r el esbo3'],
    },
    [{ field: 'week_part', part: 'end' }],
    { clitics: true },
  ),
  entry(
    'week_start',
    {
      ar: ['أول الأسبوع', 'بداية الأسبوع'],
      en: ['start of the week', 'beginning of the week', 'start of week'],
      franco: ['awel el esbo3', 'awwel el esbo3', 'awl el esbo3'],
    },
    [{ field: 'week_part', part: 'start' }],
    { clitics: true },
  ),
  entry(
    'month_end',
    {
      ar: ['آخر الشهر', 'نهاية الشهر'],
      en: ['end of the month', 'end of month', 'month end'],
      franco: ['akher el shahr', 'a5er el shahr', 'a5r el shahr'],
    },
    [{ field: 'month_part', part: 'end' }],
    { clitics: true },
  ),
  entry(
    'month_start',
    {
      ar: ['أول الشهر', 'بداية الشهر'],
      en: ['start of the month', 'beginning of the month', 'first of the month', 'start of month'],
      franco: ['awel el shahr', 'awwel el shahr'],
    },
    [{ field: 'month_part', part: 'start' }],
    { clitics: true },
  ),
  entry(
    'month_mid',
    {
      ar: ['نص الشهر', 'منتصف الشهر'],
      en: ['mid month', 'middle of the month', 'mid of the month'],
      franco: ['nos el shahr', 'noss el shahr', 'nus el shahr'],
    },
    [{ field: 'month_part', part: 'mid' }],
    { clitics: true },
  ),
];

// ── Durations: the units are weak, a number or «كمان» before them makes them a date word ────────────────────────────

const DURATIONS: readonly DateLexiconEntry[] = [
  entry(
    'minutes',
    {
      ar: ['دقيقة', 'دقايق', 'دقائق'],
      en: ['minute', 'minutes', 'min', 'mins'],
      francoOf: ['دقيقة'],
      franco: ['de2aye2', 'da2aye2'],
    },
    [OFFSET],
    { weak: true, clitics: true, unit: true },
  ),
  entry(
    'hours',
    {
      ar: ['ساعة', 'ساعات'],
      en: ['hour', 'hours', 'hrs'],
      francoOf: ['ساعة'],
      franco: ['sa3at', 'saa3a'],
    },
    [OFFSET],
    { weak: true, clitics: true, unit: true },
  ),
  entry('days', { ar: ['أيام'], en: ['days'], franco: ['ayam', 'ayyam'] }, [OFFSET], {
    weak: true,
    clitics: true,
    unit: true,
  }),
  entry(
    'weeks',
    { ar: ['أسبوع', 'أسابيع'], en: ['week', 'weeks'], francoOf: ['أسبوع'], franco: ['asabee3'] },
    [WEEK],
    {
      weak: true,
      clitics: true,
      unit: true,
    },
  ),
  entry(
    'months',
    {
      ar: ['شهر', 'شهور', 'أشهر'],
      en: ['month', 'months'],
      franco: ['shahr', 'shohoor', 'shohour'],
    },
    [MONTH],
    {
      weak: true,
      clitics: true,
      unit: true,
    },
  ),
  // Durations that are date words by themselves.
  entry('two_minutes', { ar: ['دقيقتين'], en: [], franco: ['de2i2teen', 'd2i2tein'] }, [OFFSET], {
    clitics: true,
  }),
  entry(
    'hour_parts',
    {
      ar: ['ساعتين', 'نص ساعة', 'ربع ساعة', 'تلت ساعة', 'ساعة ونص', 'ساعة وربع', 'ساعة إلا ربع'],
      en: [
        'half an hour',
        'an hour',
        'a quarter of an hour',
        'quarter of an hour',
        'two hours',
        'couple of hours',
      ],
      franco: [
        'sa3teen',
        'sa3tein',
        'nos sa3a',
        'noss sa3a',
        'rob3 sa3a',
        'telt sa3a',
        'sa3a w nos',
      ],
    },
    [OFFSET],
    { clitics: true },
  ),
  entry(
    'two_days',
    { ar: ['يومين'], en: ['two days', 'couple of days'], franco: ['yomeen', 'yomein', 'youmein'] },
    [OFFSET],
    {
      clitics: true,
    },
  ),
  entry(
    'two_weeks',
    {
      ar: ['أسبوعين'],
      en: ['two weeks', 'fortnight'],
      franco: ['esbo3een', 'esbo3ein', 'osbo3een'],
    },
    [WEEK],
    {
      clitics: true,
    },
  ),
  entry(
    'two_months',
    { ar: ['شهرين'], en: ['two months'], franco: ['shahreen', 'shahrein'] },
    [MONTH],
    {
      clitics: true,
    },
  ),
];

// ── Parts of the day (R02, R05, R17) ────────────────────────────────────────────────────────────────────────────────

interface Prayer {
  name: 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
  ar: string[];
  en: string[];
  franco: string[];
  /** Everyday words for the same part of the day. */
  also: PartOfDay[];
}

// English «noon», «midday» and «midnight» are clock times: `parseSpokenTime` reads them, so they are not listed here.
const PRAYERS: readonly Prayer[] = [
  {
    name: 'fajr',
    ar: ['الفجر'],
    en: ['fajr', 'dawn'],
    franco: ['el fagr', 'elfagr', 'el fajr'],
    also: ['early_morning'],
  },
  {
    name: 'dhuhr',
    ar: ['الضهر'],
    en: ['dhuhr', 'zuhr'],
    franco: ['el dohr', 'el zohr', 'el dhohr', 'eldohr', 'el dor'],
    also: ['noon'],
  },
  {
    name: 'asr',
    ar: ['العصر'],
    en: ['asr'],
    franco: ['el 3asr', 'el asr', 'el3asr'],
    also: ['afternoon'],
  },
  {
    name: 'maghrib',
    ar: ['المغرب'],
    en: ['maghrib', 'sunset'],
    franco: ['el maghreb', 'el maghrib', 'elmaghreb'],
    also: ['evening'],
  },
  {
    name: 'isha',
    ar: ['العشا'],
    en: ['isha'],
    franco: ['el 3esha', 'el 3asha', 'el esha', 'el3esha'],
    also: ['night'],
  },
];

const PRAYER_PARTS: readonly DateLexiconEntry[] = PRAYERS.flatMap((prayer) => [
  entry(
    `part_${prayer.name}`,
    {
      ar: [...prayer.ar, ...withPrefix(['صلاة', 'وقت'], prayer.ar)],
      en: prayer.en,
      franco: prayer.franco,
    },
    [parts(prayer.name, ...prayer.also)],
    { clitics: true },
  ),
  entry(
    `part_after_${prayer.name}`,
    {
      ar: withPrefix(['بعد', 'بعد صلاة'], prayer.ar),
      en: withPrefix(['after'], prayer.en),
      franco: withPrefix(['ba3d', 'b3d', 'baad'], prayer.franco),
    },
    [parts(`after_${prayer.name}`, ...(prayer.name === 'dhuhr' ? (['afternoon'] as const) : []))],
    { clitics: true },
  ),
  entry(
    `part_before_${prayer.name}`,
    {
      ar: withPrefix(['قبل', 'قبل صلاة'], prayer.ar),
      en: withPrefix(['before'], prayer.en),
      franco: withPrefix(['abl', '2abl'], prayer.franco),
    },
    [
      parts(
        `before_${prayer.name}`,
        ...(prayer.name === 'fajr' ? (['suhoor', 'late_night'] as const) : []),
      ),
    ],
    { clitics: true },
  ),
]);

const DAY_PARTS: readonly DateLexiconEntry[] = [
  ...PRAYER_PARTS,
  entry(
    'part_early_morning',
    {
      ar: ['الصبح بدري', 'بدري الصبح', 'الفجرية'],
      en: ['early morning', 'early in the morning'],
      franco: ['el sob7 badry', 'sob7 badry', 'elsob7 badry', 'badry el sob7'],
    },
    [parts('early_morning')],
  ),
  entry(
    'part_morning',
    {
      ar: ['الصبح', 'الصباح', 'صباحا'],
      en: ['morning', 'in the morning', 'this morning'],
      francoOf: ['الصبح'],
      franco: ['el sob7', 'el sobh', 'el sb7'],
    },
    [parts('morning', 'early_morning')],
    { clitics: true },
  ),
  entry(
    'early',
    { ar: ['بدري'], en: ['early'], francoOf: ['بدري'] },
    [parts('early_morning', 'morning')],
    {
      weak: true,
    },
  ),
  entry(
    'part_afternoon',
    {
      ar: ['العصرية'],
      en: ['afternoon', 'in the afternoon', 'this afternoon'],
      franco: ['el 3asreya'],
    },
    [parts('afternoon', 'after_dhuhr', 'asr', 'after_asr')],
  ),
  entry(
    'part_evening',
    {
      ar: ['المسا', 'المساء', 'مساء'],
      en: ['evening', 'in the evening', 'this evening'],
      franco: ['el masa', 'masa'],
    },
    [parts('evening', 'maghrib', 'after_maghrib', 'night')],
    { clitics: true },
  ),
  entry(
    'part_night',
    {
      ar: ['بالليل', 'الليل', 'الليلة', 'الليلة دي'],
      en: ['at night', 'night', 'tonight'],
      francoOf: ['بالليل'],
      franco: ['bel leil', 'bel lail', 'el leila'],
    },
    [parts('night', 'late_night', 'evening')],
    { clitics: true },
  ),
  entry(
    'part_late_night',
    {
      ar: ['آخر الليل', 'وش الصبح'],
      en: ['late at night', 'late night'],
      franco: ['akher el leil', 'a5er el leil'],
    },
    [parts('late_night')],
  ),
  entry(
    'part_midnight',
    { ar: ['نص الليل', 'منتصف الليل'], en: [], franco: ['nos el leil', 'noss el leil'] },
    [parts('midnight')],
  ),
  entry(
    'part_work_end',
    {
      ar: ['آخر النهار', 'آخر اليوم', 'نهاية اليوم'],
      en: ['end of the day', 'end of day', 'eod'],
      franco: ['akher el nahar', 'akher el yom', 'a5er el yom', 'a5er el nahar'],
    },
    [parts('work_end')],
  ),
  entry(
    'part_jumuah',
    {
      ar: ['صلاة الجمعة'],
      en: ['jumuah', 'jummah', 'friday prayer'],
      franco: ['salat el gom3a', 'salah el gom3a'],
    },
    [parts('jumuah', 'after_jumuah')],
  ),
  entry(
    'part_after_jumuah',
    {
      ar: ['بعد صلاة الجمعة'],
      en: ['after friday prayer', 'after jumuah'],
      franco: ['ba3d salat el gom3a'],
    },
    [parts('after_jumuah')],
  ),
  // «كل جمعة بعد الصلاة»: the prayer of that day.
  entry(
    'part_after_prayer',
    {
      ar: ['بعد الصلاة'],
      en: ['after prayer', 'after the prayer'],
      franco: ['ba3d el salah', 'ba3d el sala'],
    },
    [
      parts(
        'after_jumuah',
        'after_fajr',
        'after_dhuhr',
        'after_asr',
        'after_maghrib',
        'after_isha',
      ),
    ],
  ),
  // Ramadan (R17)
  entry(
    'part_iftar',
    { ar: ['الفطار', 'الإفطار'], en: ['iftar'], franco: ['el fetar', 'el fitar', 'elfetar'] },
    [parts('iftar')],
    {
      clitics: true,
    },
  ),
  entry(
    'part_after_iftar',
    {
      ar: ['بعد الفطار', 'بعد الإفطار'],
      en: ['after iftar'],
      franco: ['ba3d el fetar', 'b3d el fetar'],
    },
    [parts('after_iftar')],
  ),
  entry(
    'part_before_iftar',
    {
      ar: ['قبل الفطار', 'قبل الإفطار'],
      en: ['before iftar'],
      franco: ['abl el fetar', '2abl el fetar'],
    },
    [parts('before_iftar')],
  ),
  entry(
    'part_suhoor',
    {
      ar: ['السحور'],
      en: ['suhoor', 'sohour', 'suhur'],
      franco: ['el so7oor', 'el so7our', 'el sohour'],
    },
    [parts('suhoor')],
    {
      clitics: true,
    },
  ),
  entry(
    'part_taraweeh',
    { ar: ['التراويح'], en: ['taraweeh', 'tarawih'], franco: ['el tarawee7', 'el tarawe7'] },
    [parts('taraweeh')],
    {
      clitics: true,
    },
  ),
  entry(
    'part_after_taraweeh',
    {
      ar: ['بعد التراويح'],
      en: ['after taraweeh'],
      franco: ['ba3d el tarawee7', 'ba3d el tarawe7'],
    },
    [parts('after_taraweeh')],
  ),
];

// ── Hijri events (R16) ──────────────────────────────────────────────────────────────────────────────────────────────

const HIJRI: readonly DateLexiconEntry[] = [
  entry(
    'ramadan',
    {
      ar: ['رمضان', 'شهر رمضان'],
      en: ['ramadan', 'ramadhan'],
      franco: ['ramadan', 'ramadhan', 'ramdan'],
    },
    [events('ramadan', 'ramadan_start', 'ramadan_end', 'ramadan_last_ten')],
    { clitics: true },
  ),
  entry(
    'ramadan_start',
    {
      ar: ['أول رمضان', 'أول يوم رمضان', 'أول يوم في رمضان', 'بداية رمضان', 'أول يوم من رمضان'],
      en: ['start of ramadan', 'first day of ramadan', 'beginning of ramadan'],
      franco: ['awel ramadan', 'awel yom ramadan', 'awel youm ramadan', 'awel yom f ramadan'],
    },
    [events('ramadan_start')],
    { clitics: true },
  ),
  entry(
    'ramadan_end',
    {
      ar: ['آخر رمضان', 'نهاية رمضان', 'آخر يوم رمضان', 'آخر يوم في رمضان'],
      en: ['end of ramadan', 'last day of ramadan'],
      franco: ['akher ramadan', 'a5er ramadan'],
    },
    [events('ramadan_end', 'ramadan_last_ten')],
    { clitics: true },
  ),
  entry(
    'ramadan_last_ten',
    {
      ar: ['العشر الأواخر', 'العشرة الأواخر', 'العشر الاواخر'],
      en: ['last ten days', 'last ten nights', 'last 10 days'],
      franco: ['el 3ashr el awakher', 'el 3ashr el awa5er'],
    },
    [events('ramadan_last_ten')],
  ),
  entry(
    'eid',
    { ar: ['العيد'], en: ['eid'], franco: ['el 3eed', 'el 3id', 'el eid', '3eed', 'el3eed'] },
    [events('eid', 'eid_fitr', 'eid_adha')],
    { clitics: true },
  ),
  entry(
    'eid_fitr',
    {
      ar: ['عيد الفطر', 'العيد الصغير', 'عيد الفطر المبارك'],
      en: ['eid al fitr', 'eid el fitr', 'eid ul fitr', 'eid al-fitr', 'small eid'],
      franco: ['3eed el fetr', '3eed el fitr', 'el 3eed el soghayar', 'el 3eed el so3'],
    },
    [events('eid_fitr')],
    { clitics: true },
  ),
  entry(
    'eid_adha',
    {
      ar: ['عيد الأضحى', 'العيد الكبير', 'عيد الاضحي'],
      en: ['eid al adha', 'eid el adha', 'eid ul adha', 'eid al-adha', 'big eid'],
      franco: ['3eed el adha', '3eed el ad7a', 'el 3eed el kebir', 'el 3eed el kbeer'],
    },
    [events('eid_adha')],
    { clitics: true },
  ),
];

// ── Months (R19): a month name is a date; «15 مارس» joins the number to it ───────────────────────────────────────────

const GREGORIAN: readonly (readonly [ar: string[], en: string[], franco: string[]])[] = [
  [['يناير'], ['january', 'jan'], ['yanayer', 'yanayr']],
  [['فبراير'], ['february', 'feb'], ['febrayer', 'febrayr', 'fobrayer']],
  [['مارس'], ['march'], ['mares', 'mars']],
  [
    ['أبريل', 'إبريل'],
    ['april', 'apr'],
    ['abril', 'ebril'],
  ],
  [['مايو'], [], ['mayo']],
  [
    ['يونيو', 'يونية'],
    ['june', 'jun'],
    ['yonyo', 'younyo', 'yunyu'],
  ],
  [
    ['يوليو', 'يوليه'],
    ['july', 'jul'],
    ['yolyo', 'youlyo', 'yulyu'],
  ],
  [['أغسطس'], ['august', 'aug'], ['aghostos', 'aghustus', 'aghostus']],
  [['سبتمبر'], ['september', 'sep', 'sept'], ['sebtamber', 'septamber']],
  [['أكتوبر'], ['october', 'oct'], ['oktober', 'oktobar']],
  [['نوفمبر'], ['november', 'nov'], ['novamber', 'nofamber']],
  [['ديسمبر'], ['december', 'dec'], ['desamber', 'disamber']],
];

/** Hijri month names other than Ramadan, which is an event. «صفر» is left out: it is also «zero». */
const HIJRI_MONTHS: readonly string[] = [
  'محرم',
  'ربيع الأول',
  'ربيع التاني',
  'ربيع الآخر',
  'جمادى الأولى',
  'جمادى الآخرة',
  'رجب',
  'شعبان',
  'شوال',
  'ذو القعدة',
  'ذو الحجة',
];

const MONTHS: readonly DateLexiconEntry[] = [
  ...GREGORIAN.map(([ar, en, franco], index) =>
    entry(`month_${String(index + 1).padStart(2, '0')}`, { ar, en, franco }, [DATE], {
      clitics: true,
    }),
  ),
  // «may» is also the English modal: a date word only with a number next to it.
  entry('month_05_en', { en: ['may'] }, [DATE], { weak: true }),
  entry('month_hijri', { ar: HIJRI_MONTHS }, [DATE], { clitics: true }),
];

// ── Repeats (R15) and fuzzy times (R20) ─────────────────────────────────────────────────────────────────────────────

const REPEATS: readonly DateLexiconEntry[] = [
  entry(
    'daily',
    {
      ar: ['كل يوم', 'يوميا', 'يوميًا', 'كل يوم بيومه'],
      en: ['every day', 'daily', 'everyday'],
      franco: ['kol yom', 'kol youm', 'koll yom', 'yomeyan'],
    },
    [RECURRENCE],
  ),
  entry(
    'weekly',
    {
      ar: ['كل أسبوع', 'أسبوعيا', 'أسبوعيًا'],
      en: ['every week', 'weekly'],
      franco: ['kol esbo3', 'kol osbo3'],
    },
    [RECURRENCE],
  ),
  entry(
    'monthly',
    { ar: ['كل شهر', 'شهريا', 'شهريًا'], en: ['every month', 'monthly'], franco: ['kol shahr'] },
    [RECURRENCE],
  ),
  entry(
    'yearly',
    {
      ar: ['كل سنة', 'سنويا', 'سنويًا'],
      en: ['every year', 'yearly', 'annually'],
      franco: ['kol sana'],
    },
    [RECURRENCE],
  ),
  entry(
    'monthly_start',
    {
      ar: ['كل أول شهر', 'أول كل شهر'],
      en: ['every first of the month', 'first of every month'],
      franco: ['kol awel shahr'],
    },
    [RECURRENCE, { field: 'month_part', part: 'start' }],
  ),
  entry(
    'monthly_end',
    {
      ar: ['كل آخر شهر', 'آخر كل شهر'],
      en: ['end of every month', 'every end of month'],
      franco: ['kol akher shahr'],
    },
    [RECURRENCE, { field: 'month_part', part: 'end' }],
  ),
];

const FUZZY: readonly DateLexiconEntry[] = [
  entry(
    'asap',
    {
      ar: ['في أقرب وقت', 'أقرب وقت', 'بأسرع وقت', 'في أسرع وقت', 'في أقرب فرصة', 'أول ما أقدر'],
      en: ['asap', 'as soon as possible', 'a.s.a.p'],
      franco: ['f a2rab wa2t', 'fi a2rab wa2t', 'a2rab wa2t', 'b asra3 wa2t'],
    },
    [{ field: 'fuzzy', fuzzy: 'asap' }],
  ),
  entry(
    'soon',
    {
      ar: ['قريبا', 'قريبًا', 'قريب أوي'],
      en: ['soon', 'shortly'],
      franco: ['2orayeb awy', 'orayeb awy'],
    },
    [{ field: 'fuzzy', fuzzy: 'soon' }],
  ),
  // «قريب» is also «near» and «a relative».
  entry(
    'soon_weak',
    { ar: ['قريب'], franco: ['2orayeb', 'orayeb', '2oryb'] },
    [{ field: 'fuzzy', fuzzy: 'soon' }],
    {
      weak: true,
    },
  ),
  entry(
    'coming_period',
    {
      ar: [
        'الفترة الجاية',
        'الفترة اللي جاية',
        'الأيام الجاية',
        'الأيام اللي جاية',
        'الفترة القادمة',
      ],
      en: [
        'coming period',
        'the coming period',
        'coming days',
        'the coming days',
        'in the coming days',
      ],
      franco: ['el fatra el gaya', 'el ayam el gaya', 'el fatra elly gaya'],
    },
    [{ field: 'fuzzy', fuzzy: 'coming_period' }],
  ),
];

/** Every entry. A form belongs to one entry only (the test checks it, after the spelling fold). */
export const DATE_LEXICON: readonly DateLexiconEntry[] = [
  ...DAYS,
  ...WEEKDAYS,
  ...QUALIFIERS,
  ...WEEKS_AND_MONTHS,
  ...DURATIONS,
  ...DAY_PARTS,
  ...HIJRI,
  ...MONTHS,
  ...REPEATS,
  ...FUZZY,
];
