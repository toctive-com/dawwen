// SPDX-License-Identifier: AGPL-3.0-only
// Spoken clock times (F2.4 R03 and its edge case «ستة إلا ربع» / «اتنين ونص»): the words of a time in Egyptian Arabic,
// Franco-Arabic or English, read into the hour that was said, a signed number of minutes from it and the part of the
// day that qualifies it. Which of the two 12-hour readings is meant is not decided here: `clockReadings` and
// `resolveClockTime` apply the `bare_hour_policy` (R03) to it.
import { normalizeArabic } from '../text/normalize.js';
import type { PartOfDay, WhenPoint } from './when-spec.js';

/**
 * The part of the day said with a time, which picks one of its two 12-hour readings: «8 الصبح» is 08:00,
 * «8 بالليل» 20:00, «2 بالليل» 02:00 and «12 الضهر» noon.
 */
export type ClockQualifier = 'am' | 'morning' | 'noon' | 'pm' | 'evening' | 'night';

export interface SpokenTime {
  /** The hour that was said: 1–12 on the spoken 12-hour clock, 0–23 when `clock` is `24h`. */
  hour: number;
  /** Signed minutes from that hour: «ستة إلا ربع» is hour 6, −15; «اتنين ونص» is hour 2, +30. */
  offset_min: number;
  /** `24h` when the hour cannot be on a 12-hour clock (0, 13–23, «08:30») or a word names it («noon»). */
  clock: '12h_spoken' | '24h';
  qualifier: ClockQualifier | null;
  /** The words of the normalized text that made the time, for the lexicon coverage check (03-ai §5.4.3). */
  text: string;
}

// Every word below is compared in the form `normalizeArabic` gives (ة → ه, أ إ آ → ا, no ء, lower case, Western
// digits), and folded to it when the tables are built.

/** Hour words, Arabic then Franco then English. Several spellings of each, since nobody agrees on one. */
const HOUR_WORDS: Readonly<Record<string, number>> = {
  ...words(1, 'واحده', 'وحده', 'wa7da', 'wahda', 'wa7ida', 'one'),
  ...words(2, 'اتنين', 'اثنين', 'تنين', 'etnen', 'etnein', 'etneen', 'itnein', 'itnen', 'two'),
  ...words(3, 'تلاته', 'ثلاثه', 'تلات', 'talata', 'tlata', 'talatta', 'tlatta', 'three'),
  ...words(4, 'اربعه', 'اربع', 'arba3a', 'arb3a', 'arba3', 'four'),
  ...words(5, 'خمسه', 'خمس', '5amsa', 'khamsa', 'hamsa', 'five'),
  ...words(6, 'سته', 'ست', 'setta', 'sitta', 'seta', 'six'),
  ...words(7, 'سبعه', 'سبع', 'sab3a', 'saba3a', 'seven'),
  ...words(8, 'تمانيه', 'ثمانيه', 'تمنيه', 'tamanya', 'tmanya', 'tamania', 'eight'),
  ...words(9, 'تسعه', 'تسع', 'tes3a', 'tis3a', 'nine'),
  ...words(10, 'عشره', 'عشر', '3ashra', 'ashra', '3ashara', 'ten'),
  ...words(11, 'حداشر', 'احداشر', 'حداش', '7edashar', '7dashar', 'hdashar', 'hidashar', 'eleven'),
  ...words(12, 'اتناشر', 'اثناشر', 'اتناش', 'etnashar', 'itnashar', 'etnash', 'twelve'),
};

/** Minutes that follow «و» (after the hour) or «إلا» (before it). */
const MINUTE_WORDS: Readonly<Record<string, number>> = {
  ...words(5, 'خمسه', 'خمس', '5amsa', 'khamsa', 'five'),
  ...words(10, 'عشره', 'عشر', '3ashra', 'ashra', 'ten'),
  ...words(15, 'ربع', 'rob3', 'rub3', 'ro2', 'rob', 'quarter'),
  ...words(20, 'تلت', 'ثلث', 'عشرين', 'telt', 'tilt', 'tolt', '3eshreen', '3ishrin', 'twenty'),
  ...words(30, 'نص', 'نصف', 'nos', 'noss', 'nus', 'nuss', 'half'),
};

const AND = fold(['و', 'w', 'wi', 'we', 'wa', 'and']);
const BUT = fold(['إلا', 'ella', 'illa', 'ela', 'ila', 'elle']);
/** «الساعة 5», «sa3a 5», «at 5». */
const MARKERS = fold(['الساعة', 'sa3a', 'el-sa3a', 'elsa3a', 'saa', 'at']);
/** «و 10 دقايق»: a unit after minutes. Right after an hour («5 دقايق») it says the number is not one. */
const MINUTE_UNITS = fold([
  'دقيقة',
  'دقايق',
  'دقائق',
  'd2ee2a',
  'd2aye2',
  'minutes',
  'minute',
  'min',
]);
/**
 * Units after a number that make it a count, not an hour: «بعد العيد بـ 3 أيام الصبح» is three days, and the
 * «الصبح» after it is the time of that day, not 03:00. «كمان 3 ساعات» is a duration (R04).
 */
const COUNT_UNITS = fold([
  'يوم',
  'أيام',
  'ايام',
  'اسبوع',
  'أسبوع',
  'اسابيع',
  'أسابيع',
  'شهر',
  'شهور',
  'أشهر',
  'سنة',
  'سنين',
  'سنوات',
  'ساعة',
  'ساعات',
  'yom',
  'youm',
  'ayam',
  'ayyam',
  'esbo3',
  'osbo3',
  'asabee3',
  'shahr',
  'shohor',
  'sana',
  'sneen',
  'sa3a',
  'sa3at',
  'day',
  'days',
  'week',
  'weeks',
  'month',
  'months',
  'year',
  'years',
  'hour',
  'hours',
  'hr',
  'hrs',
]);
/** «5 o'clock», «5 بالظبط»: words after a time that say it is one. */
const EXACTLY = fold(["o'clock", 'oclock', 'بالظبط', 'بالضبط', 'sharp']);

/** Qualifier phrases, longest first, so that «بعد الضهر» is read before «الضهر». */
const QUALIFIER_PHRASES: readonly (readonly [string, ClockQualifier])[] = [
  ['in the morning', 'morning'],
  ['in the afternoon', 'pm'],
  ['in the evening', 'evening'],
  ['at night', 'night'],
  ['ba3d el dohr', 'pm'],
  ['ba3d el zohr', 'pm'],
  ['بعد الضهر', 'pm'],
  ['بعد الظهر', 'pm'],
  ['قبل الضهر', 'morning'],
  ['قبل الظهر', 'morning'],
  ['الصبح', 'morning'],
  ['الصباح', 'morning'],
  ['صباحا', 'morning'],
  ['بدري', 'morning'],
  ['الفجر', 'morning'],
  ['el sob7', 'morning'],
  ['elsob7', 'morning'],
  ['sob7', 'morning'],
  ['sobh', 'morning'],
  ['الضهر', 'noon'],
  ['الظهر', 'noon'],
  ['el dohr', 'noon'],
  ['eldohr', 'noon'],
  ['dohr', 'noon'],
  ['zohr', 'noon'],
  ['العصر', 'pm'],
  ['el 3asr', 'pm'],
  ['3asr', 'pm'],
  ['المغرب', 'evening'],
  ['المسا', 'evening'],
  ['مساءً', 'evening'],
  ['المساء', 'evening'],
  ['بالمسا', 'evening'],
  ['العشا', 'evening'],
  ['el maghrib', 'evening'],
  ['maghrib', 'evening'],
  ['bel masa', 'evening'],
  ['masa2an', 'evening'],
  ['بالليل', 'night'],
  ['بليل', 'night'],
  ['الليل', 'night'],
  ['bel leil', 'night'],
  ['bel lel', 'night'],
  ['bellel', 'night'],
  ['belleil', 'night'],
  ['b el leil', 'night'],
  ['am', 'am'],
  ['a.m.', 'am'],
  ['a.m', 'am'],
  ['pm', 'pm'],
  ['p.m.', 'pm'],
  ['p.m', 'pm'],
];
const QUALIFIERS = QUALIFIER_PHRASES.map(
  ([phrase, qualifier]) => [normalizeArabic(phrase), qualifier] as const,
);

/** «نص الليل» and «آخر الليل» are parts of the day of their own (R02), not «الليل» after a time. */
const NOT_QUALIFIERS = ['نص الليل', 'منتصف الليل', 'آخر الليل'].map(normalizeArabic);

/** Words that are a time by themselves. */
const NAMED_TIMES: Readonly<Record<string, number>> = {
  noon: 12,
  midday: 12,
  midnight: 0,
};

function words(value: number, ...forms: string[]): Record<string, number> {
  return Object.fromEntries(forms.map((form) => [normalizeArabic(form), value]));
}

function fold(forms: readonly string[]): ReadonlySet<string> {
  return new Set(forms.map(normalizeArabic));
}

/**
 * The text in the form the tables use, with the attached words apart: «وربع» → «و ربع», «5pm» → «5 pm»,
 * «٥:٣٠» → «5:30», «etnein w nos» stays.
 */
function tokenize(raw: string): string[] {
  const text = normalizeArabic(raw)
    // «و» written onto the minutes: «ونص», «وربع», «وعشرين», «و5». Not «واحده».
    .replace(/(^|\s)و(?=نص|ربع|تلت|ثلث|خمس|عشر|\d)/gu, '$1و ')
    // Letters stuck to digits: «5pm», «الساعه5», «ل5». The digits of a Franco word («wa7da», «3ashra») stay in it.
    .replace(/(\d)(?=\p{Script=Arabic})|(\p{Script=Arabic})(?=\d)/gu, '$1$2 ')
    .replace(/(\d)(?=(?:am|pm|a\.m|p\.m)\b)/gu, '$1 ')
    // Punctuation around words, but not the «:» of «5:30» or the «.» of «a.m.».
    .replace(/[،,؛;!?؟()«»"]/gu, ' ');
  return text.split(/\s+/u).filter((word) => word !== '');
}

interface Hour {
  hour: number;
  clock: SpokenTime['clock'];
  /** Minutes written with the hour, as in «5:30». */
  minute: number | null;
}

/** An hour on its own: a digit, «5:30», a word, «noon». */
function readHour(word: string): Hour | null {
  const digits = /^(\d{1,2})(?:[:.](\d{2}))?$/u.exec(word);
  if (digits) {
    const [, hourText = '', minuteText] = digits;
    const hour = Number(hourText);
    const minute = minuteText === undefined ? null : Number(minuteText);
    if (hour > 23 || (minute !== null && minute > 59)) return null;
    // A leading zero («08:30») or an hour past 12 is the 24-hour clock; nobody says «zero».
    const clock =
      hour === 0 || hour > 12 || (hourText.length === 2 && hourText.startsWith('0'))
        ? '24h'
        : '12h_spoken';
    return { hour, clock, minute };
  }
  const named = NAMED_TIMES[word];
  if (named !== undefined) return { hour: named, clock: '24h', minute: null };
  const hour = HOUR_WORDS[word];
  return hour === undefined ? null : { hour, clock: '12h_spoken', minute: null };
}

/** A count of minutes: a word, or digits up to 59. */
function readMinutes(word: string | undefined): number | null {
  if (word === undefined) return null;
  if (/^\d{1,2}$/u.test(word)) {
    const minutes = Number(word);
    return minutes <= 59 ? minutes : null;
  }
  return MINUTE_WORDS[word] ?? null;
}

interface Minutes {
  offset: number;
  /** Words read. */
  length: number;
}

/**
 * The minutes after an hour: «و ربع» +15 · «الا تلت» −20 · «و نص الا خمسه» +25 · «و نص و خمسه» +35 ·
 * «و خمسه و عشرين» +25 · «و 10 دقايق» +10.
 */
function readOffset(tokens: readonly string[], at: number): Minutes | null {
  const link = tokens[at];
  const sign =
    link !== undefined && AND.has(link) ? 1 : link !== undefined && BUT.has(link) ? -1 : 0;
  const first = readMinutes(tokens[at + 1]);
  if (sign === 0 || first === null) return null;
  let offset = sign * first;
  let length = 2;
  const next = tokens[at + 2];
  const more = readMinutes(tokens[at + 3]);
  if (next !== undefined && more !== null && (AND.has(next) || BUT.has(next))) {
    const total = offset + (AND.has(next) ? more : -more);
    // «و نص الا خمسه» and «و خمسه و عشرين» are real; «و نص و نص» is not a time.
    if (sign === 1 && total > 0 && total < 60 && more < 30 && first + more !== 60) {
      offset = total;
      length = 4;
    }
  }
  return { offset, length };
}

/** English «half past five», «quarter to six», «ten past two»: the minutes come first. */
function readEnglishOffset(tokens: readonly string[], at: number): Minutes | null {
  const minutes = readMinutes(tokens[at]);
  const link = tokens[at + 1];
  if (minutes === null || (link !== 'past' && link !== 'after' && link !== 'to')) return null;
  return { offset: link === 'to' ? -minutes : minutes, length: 2 };
}

/** «five thirty»: an English hour then its minutes. */
function readEnglishMinutes(tokens: readonly string[], at: number): number | null {
  const word = tokens[at];
  if (word === undefined) return null;
  const minutes: Readonly<Record<string, number>> = {
    fifteen: 15,
    thirty: 30,
    'forty-five': 45,
    fortyfive: 45,
  };
  return minutes[word] ?? null;
}

function findQualifier(text: string): ClockQualifier | null {
  let rest = ` ${text} `;
  for (const phrase of NOT_QUALIFIERS) rest = rest.replaceAll(` ${phrase} `, ' ');
  for (const [phrase, qualifier] of QUALIFIERS) {
    if (rest.includes(` ${phrase} `)) return qualifier;
  }
  return null;
}

/**
 * Reads the clock time in `raw`, or null when there is none. A number counts as an hour only when something says it is
 * one: «الساعة» / «sa3a» / «at» before it, minutes or a part of the day after it, «5:30», or nothing else in `raw`.
 * So «5 مارس», «يوم 5» and «كمان ساعتين» are not times.
 */
export function parseSpokenTime(raw: string): SpokenTime | null {
  const tokens = tokenize(raw);
  const text = tokens.join(' ');
  const qualifier = findQualifier(text);
  for (let at = 0; at < tokens.length; at += 1) {
    const english = readEnglishOffset(tokens, at);
    const start = english ? at + english.length : at;
    const word = tokens[start];
    const hour = word === undefined ? null : readHour(word);
    if (!hour) continue;
    let end = start + 1;
    if (MINUTE_UNITS.has(tokens[end] ?? '') || COUNT_UNITS.has(tokens[end] ?? '')) continue;
    let offset = english?.offset ?? hour.minute ?? 0;
    let spokenMinutes = false;
    const minutes = english || hour.minute !== null ? null : readOffset(tokens, end);
    if (minutes) {
      offset = minutes.offset;
      end += minutes.length;
      if (MINUTE_UNITS.has(tokens[end] ?? '')) end += 1;
    } else if (!english && hour.minute === null) {
      const spoken = readEnglishMinutes(tokens, end);
      if (spoken !== null) {
        offset = spoken;
        end += 1;
        spokenMinutes = true;
      }
    }
    const exactly = EXACTLY.has(tokens[end] ?? '');
    if (exactly) end += 1;
    const marked = at > 0 && MARKERS.has(tokens[at - 1] ?? '');
    const alone = end - at === tokens.length;
    const evidence =
      marked ||
      alone ||
      exactly ||
      spokenMinutes ||
      english !== null ||
      minutes !== null ||
      hour.minute !== null ||
      NAMED_TIMES[word ?? ''] !== undefined ||
      (qualifier !== null && qualifierFollows(tokens, end));
    if (!evidence) continue;
    // «12:75», «اتناشر الا ستين»: an offset that leaves the hour is not a time.
    if (Math.abs(offset) >= 60) continue;
    return {
      hour: hour.hour,
      offset_min: offset,
      clock: hour.clock,
      qualifier: hour.clock === '24h' ? null : qualifier,
      text: tokens.slice(marked ? at - 1 : at, end).join(' '),
    };
  }
  return null;
}

/** A part of the day right after the time, as in «8 الصبح», is what makes «8» an hour. */
function qualifierFollows(tokens: readonly string[], at: number): boolean {
  return findQualifier(tokens.slice(at, at + 3).join(' ')) !== null;
}

/** The half of the day that a `part_of_day` puts a spoken hour in. `work_end` depends on the workspace: none. */
const QUALIFIER_OF_PART: Readonly<Partial<Record<PartOfDay, ClockQualifier>>> = {
  early_morning: 'morning',
  morning: 'morning',
  fajr: 'morning',
  after_fajr: 'morning',
  before_dhuhr: 'morning',
  noon: 'noon',
  dhuhr: 'noon',
  jumuah: 'noon',
  after_jumuah: 'pm',
  afternoon: 'pm',
  after_dhuhr: 'pm',
  before_asr: 'pm',
  asr: 'pm',
  after_asr: 'pm',
  before_maghrib: 'pm',
  before_iftar: 'pm',
  evening: 'evening',
  maghrib: 'evening',
  iftar: 'evening',
  after_iftar: 'evening',
  after_maghrib: 'evening',
  before_isha: 'evening',
  isha: 'evening',
  after_isha: 'evening',
  taraweeh: 'night',
  after_taraweeh: 'night',
  night: 'night',
  late_night: 'night',
  midnight: 'night',
  suhoor: 'night',
  before_fajr: 'night',
};

/** The qualifier a `WhenSpec` gives through `part_of_day` when the words of `raw` gave none. */
export function qualifierOfPartOfDay(part: PartOfDay | null): ClockQualifier | null {
  return part === null ? null : (QUALIFIER_OF_PART[part] ?? null);
}

/** The 24-hour hour that a qualifier gives a spoken hour of 1–12. */
function qualifiedHour(hour: number, qualifier: ClockQualifier): number {
  const pm = hour === 12 ? 12 : hour + 12;
  switch (qualifier) {
    case 'am':
      return hour === 12 ? 0 : hour;
    // «12 الصبح» is said of the end of the morning, not of midnight.
    case 'morning':
      return hour;
    // «11 الضهر» is just before noon, «2 الضهر» just after.
    case 'noon':
      return hour >= 7 && hour <= 12 ? hour : pm;
    case 'pm':
      return pm;
    case 'evening':
      return hour === 12 ? 0 : pm;
    // «2 بالليل» is after midnight, «10 بالليل» before it.
    case 'night':
      return hour === 12 ? 0 : hour <= 4 ? hour : pm;
  }
}

/** R03: a bare hour is read inside 07:00–23:00, the hours a person is awake. */
export const WAKING_WINDOW = { first: 7, last: 23 } as const;

/** R03: both readings within this much of `now` are both plausible, so the user is asked. */
export const AMBIGUOUS_WITHIN_MS = 18 * 3_600_000;

export interface ClockReading {
  /** 0–23 */
  hour: number;
  /** Minutes after midnight, 0–1439, with the offset applied. */
  minute_of_day: number;
  /** `am` for the first half of the day, `pm` for the second: the key of the ambiguity option. */
  half: 'am' | 'pm';
}

const reading = (hour: number, offset: number): ClockReading => ({
  hour,
  minute_of_day: (((hour * 60 + offset) % 1440) + 1440) % 1440,
  half: hour < 12 ? 'am' : 'pm',
});

/**
 * The readings of a spoken time that R03 keeps: one when the clock, a qualifier or the waking window leaves one
 * (1–6 → afternoon, 12 → noon), two for 7–11 («8» is 08:00 or 20:00). The window is checked on the hour said, so
 * «سبعة إلا ربع» keeps both 06:45 and 18:45, like «سبعة».
 */
export function clockReadings(time: SpokenTime): [ClockReading, ...ClockReading[]] {
  if (time.clock === '24h') return [reading(time.hour, time.offset_min)];
  if (time.qualifier) return [reading(qualifiedHour(time.hour, time.qualifier), time.offset_min)];
  const hours = time.hour === 12 ? [12, 0] : [time.hour, time.hour + 12];
  const awake = hours.filter((hour) => hour >= WAKING_WINDOW.first && hour <= WAKING_WINDOW.last);
  // One of h and h + 12 is always inside 07–23, so a reading is always left.
  return awake.map((hour) => reading(hour, time.offset_min)) as [ClockReading, ...ClockReading[]];
}

/**
 * The time a spec names: the words of `raw` read by `parseSpokenTime` win (T2.4-04); the model's `time` is the fallback,
 * read as a spoken hour and its minutes. `part_of_day` qualifies it when the words did not.
 */
export function spokenTimeOf(spec: WhenPoint): SpokenTime | null {
  const parsed = parseSpokenTime(spec.raw);
  const time: SpokenTime | null =
    parsed ??
    (spec.time && {
      hour: spec.time.hour,
      offset_min: spec.time.minute,
      clock: spec.time.clock === '24h' || spec.time.hour === 0 ? '24h' : '12h_spoken',
      qualifier: null,
      text: '',
    });
  if (!time || time.clock === '24h' || time.qualifier) return time;
  return { ...time, qualifier: qualifierOfPartOfDay(spec.part_of_day) };
}
