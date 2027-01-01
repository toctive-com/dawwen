// SPDX-License-Identifier: AGPL-3.0-only
// The Egyptian spoken-form preprocessor (F3.3 Behavior 3, 03-ai §4.1 "Text pre-processing", T3.3-02): the text of an
// Arabic reply rewritten the way an Egyptian reads it aloud, before any TTS provider sees it. Times «٣:٣٠» → «تلاتة
// ونص» and «15:45» → «أربعة إلا ربع العصر»; dates «السبت ١٩ ديسمبر» → «السبت تسعتاشر ديسمبر»; money «EGP 1,500» → «ألف
// وخمسمية جنيه»; percentages; counted nouns «3 تاسكات» → «تلات تاسكات»; phone numbers and codes as digit groups;
// URLs and emails by their name; emoji dropped; Franco words in Arabic letters; English words kept in Latin.
//
// Pure and deterministic: no I/O, no clock, no `Intl` beyond what `core/time` already needs for the part of the day
// (and only when the caller passes the day's prayer times), so a phone (Hermes) and the server say the same words.
// Markdown, lists and the length cap are the shaping rules of T3.3-04, which run before this.
import { normalizeArabic } from '../text/normalize.js';
import { KNOWN_TLDS } from '../text/canonical.js';
import {
  type FrancoAlias,
  type FrancoRenderSpan,
  francoToArabic,
} from '../text/franco-to-arabic.js';
import type { PrayerTimes } from '../time/context.js';
import { type DayPart, dayPartOf } from '../time/due.js';
import { fromLocal, type LocalDate } from '../time/zone.js';
import {
  cardinal,
  clockWords,
  type CountedNoun,
  counted,
  decimalWords,
  digitWords,
  hourWord,
  yearWords,
} from './egyptian-numbers.js';

/** `user_settings.address_gender` (D-101). */
export type AddressGender = 'male' | 'female' | 'unset';

export interface SpokenFormOptions {
  /**
   * The language of the reply (F3.1 Behavior 4). `en` is for an English voice, which reads numbers itself, so only
   * emoji go. Without it a text with an Arabic letter is Arabic; pass it when speaking one sentence of a reply at a time
   * (T3.3-03), since «EGP 1,500.» alone has none.
   */
  language?: 'ar' | 'en';
  /**
   * The owner's `address_gender` (D-034, D-101). Written Arabic leaves «عندك» and «إنت» unvowelled, and a voice has to
   * pick «عندَك» or «عندِك»: `male` and `female` mark the vowel (and write «معاكي», «ليكي»), `unset` leaves the words
   * alone, since the reply is already worded neutrally (F3.1 Behavior 4).
   */
  addressGender?: AddressGender;
  /**
   * The day whose prayer times name the part of a 24-hour time («15:45» → «العصر»), as the agent's time context has it
   * (F3.1 Behavior 3). Without it, fixed Cairo hours are used (`DEFAULT_PART_BOUNDS`).
   */
  day?: { date: LocalDate; zone: string; prayers: PrayerTimes };
  /**
   * The Franco spans of the text, from `detectFranco` of `packages/i18n` on this same text (core imports no other
   * package), and the aliases of the tenant's people and places: Franco words are spoken in Arabic letters, English
   * words stay Latin (03-ai §3.4).
   */
  franco?: readonly FrancoRenderSpan[];
  aliases?: readonly FrancoAlias[];
}

/**
 * Where the parts of the day start without prayer times, in minutes of the day: roughly Cairo's Fajr, Dhuhr, Asr,
 * Maghrib and Isha over the year. The parts are those of `dayPartOf`.
 */
export const DEFAULT_PART_BOUNDS = Object.freeze({
  fajr: 4 * 60 + 30,
  dhuhr: 12 * 60,
  asr: 15 * 60,
  maghrib: 17 * 60 + 30,
  isha: 19 * 60,
});

/** The words of a part of the day after a time, as the due text says them («3 العصر», `catalogs/ar/due.json`). */
const PART_WORDS: Readonly<Record<DayPart, string>> = {
  morning: 'الصبح',
  noon: 'الضهر',
  afternoon: 'العصر',
  evening: 'المغرب',
  night: 'بالليل',
};

// ── Tables ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const noun = (singular: string, plural: string, dual: string, feminine: boolean): CountedNoun => ({
  singular,
  plural,
  dual,
  feminine,
});

/** The nouns a reply counts most, so the number agrees with them (F3.3 Behavior 3: «تلات تاسكات», «تلات حاجات»). */
const NOUNS: readonly CountedNoun[] = [
  noun('حاجة', 'حاجات', 'حاجتين', true),
  noun('تاسك', 'تاسكات', 'تاسكين', false),
  noun('مهمة', 'مهام', 'مهمتين', true),
  noun('ميتنج', 'ميتنجات', 'ميتنجين', false),
  noun('اجتماع', 'اجتماعات', 'اجتماعين', false),
  noun('ميعاد', 'مواعيد', 'ميعادين', false),
  noun('يوم', 'أيام', 'يومين', false),
  noun('أسبوع', 'أسابيع', 'أسبوعين', false),
  noun('شهر', 'شهور', 'شهرين', false),
  noun('سنة', 'سنين', 'سنتين', true),
  noun('ساعة', 'ساعات', 'ساعتين', true),
  noun('دقيقة', 'دقايق', 'دقيقتين', true),
  noun('مرة', 'مرات', 'مرتين', true),
  noun('رسالة', 'رسايل', 'رسالتين', true),
  noun('إيميل', 'إيميلات', 'إيميلين', false),
  noun('مكالمة', 'مكالمات', 'مكالمتين', true),
  noun('ملاحظة', 'ملاحظات', 'ملاحظتين', true),
  noun('تذكير', 'تذكيرات', 'تذكيرين', false),
  noun('مشروع', 'مشاريع', 'مشروعين', false),
  noun('هدف', 'أهداف', 'هدفين', false),
  noun('عادة', 'عادات', 'عادتين', true),
  noun('شخص', 'أشخاص', 'شخصين', false),
  noun('عميل', 'عملا', 'عميلين', false),
  noun('فاتورة', 'فواتير', 'فاتورتين', true),
  noun('طلب', 'طلبات', 'طلبين', false),
  noun('أوردر', 'أوردرات', 'أوردرين', false),
  noun('بند', 'بنود', 'بندين', false),
];

/** Any written form of a counted noun → the noun. Dual forms too, since «2 ساعتين» happens. */
const NOUN_FORMS = new Map<string, CountedNoun>(
  NOUNS.flatMap((entry) =>
    [entry.singular, entry.plural, entry.dual, ...extraForms(entry)].map(
      (form) => [normalizeArabic(form), entry] as const,
    ),
  ),
);

function extraForms(entry: CountedNoun): string[] {
  // Other spellings a model writes: «دقائق», «رسائل», «ساعه» folds by itself.
  if (entry.singular === 'دقيقة') return ['دقائق'];
  if (entry.singular === 'رسالة') return ['رسائل'];
  if (entry.singular === 'ميتنج') return ['ميتينج', 'ميتينجات'];
  if (entry.singular === 'عميل') return ['عملاء'];
  return [];
}

interface Currency {
  one: string;
  two: string;
  /** The hundredth: «قرش», «سنت». */
  sub: string;
}

const EGP: Currency = { one: 'جنيه', two: 'جنيهين', sub: 'قرش' };
const USD: Currency = { one: 'دولار', two: 'دولارين', sub: 'سنت' };
const EUR: Currency = { one: 'يورو', two: 'اتنين يورو', sub: 'سنت' };
const SAR: Currency = { one: 'ريال', two: 'ريالين', sub: 'هللة' };
const AED: Currency = { one: 'درهم', two: 'درهمين', sub: 'فلس' };

/** Currency signs and codes before an amount («EGP 1,500», «$50»). Longest first. */
const CURRENCY_BEFORE: readonly (readonly [string, Currency])[] = [
  ['EGP', EGP],
  ['L.E.', EGP],
  ['L.E', EGP],
  ['LE', EGP],
  ['E£', EGP],
  ['USD', USD],
  ['US$', USD],
  ['$', USD],
  ['EUR', EUR],
  ['€', EUR],
  ['SAR', SAR],
  ['AED', AED],
];

/** …and after one («1500 ج», «1,500 جنيه», «50 دولار»). Longest first. */
const CURRENCY_AFTER: readonly (readonly [string, Currency])[] = [
  ['جنيهات', EGP],
  ['جنيها', EGP],
  ['جنيه', EGP],
  ['ج.م.', EGP],
  ['ج.م', EGP],
  ['ج م', EGP],
  ['ج', EGP],
  ['EGP', EGP],
  ['L.E.', EGP],
  ['LE', EGP],
  ['دولارات', USD],
  ['دولار', USD],
  ['USD', USD],
  ['$', USD],
  ['يورو', EUR],
  ['EUR', EUR],
  ['€', EUR],
  ['ريالات', SAR],
  ['ريال', SAR],
  ['ر.س', SAR],
  ['SAR', SAR],
  ['دراهم', AED],
  ['درهم', AED],
  ['AED', AED],
];

const MONTHS = [
  '',
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

/** Gregorian and Hijri month names after which a four-digit number is a year («١٩ ديسمبر ٢٠٢٦»). */
const MONTH_NAMES = [
  ...MONTHS.slice(1),
  'ابريل',
  'اغسطس',
  'اكتوبر',
  'محرم',
  'صفر',
  'ربيع الأول',
  'ربيع الآخر',
  'ربيع التاني',
  'جمادى الأولى',
  'جمادى الآخرة',
  'رجب',
  'شعبان',
  'رمضان',
  'شوال',
  'ذو القعدة',
  'ذو الحجة',
];

/** Words after a clock time that already say the part of the day. */
const PART_AFTER =
  /^\s*(?:الصبح|الصباح|الضهر|الظهر|بعد الضهر|بعد الظهر|العصر|المغرب|بالليل|بليل|الليل|الفجر|المسا|بالمسا|العشا|الفجرية)(?![\p{L}])/u;

// ── Patterns ───────────────────────────────────────────────────────────────────────────────────────────────────────

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const alternatives = (words: readonly string[]) =>
  [...words]
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join('|');

/** Nothing of a word or a number right before: Arabic letters may stand there, as clitics («ب500»). */
const NUMBER_START = '(?<![A-Za-z0-9.,:/#+\\-])';
/** Nothing of a Latin word or a number right after. */
const NUMBER_END = '(?![A-Za-z0-9]|[.,:/]\\d)';
/** An amount as written: «1,500», «1500», «12.50». */
const AMOUNT = '(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d+))?';

/**
 * Emoji, arrows and pictographs, with the joiners, variation selectors, keycap and tag marks that build them (a
 * keycap «1️⃣» leaves its digit). Code-point ranges, not `\p{Extended_Pictographic}`, so every engine matches the same.
 */
const EMOJI =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{2190}-\u{21FF}\u{E0020}-\u{E007F}]|\u{FE0E}|\u{FE0F}|\u{200D}|\u{20E3}/gu;

const TLDS = alternatives([...KNOWN_TLDS, 'app', 'dev', 'ai', 'info', 'gov', 'edu']);
const EMAIL = /([A-Za-z0-9._%+-]+)@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/gu;
const URL = new RegExp(
  `(?:https?://|www\\.)[^\\s<>()]+|(?<![A-Za-z0-9@.])[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*\\.(?:${TLDS})(?:/[^\\s<>()]*)?(?![A-Za-z0-9])`,
  'giu',
);

/** An Egyptian phone number: mobile «010 1234 5678», «+20 10 1234 5678», landline «02 2345 6789». */
const PHONE = /(?<![\w+])(?:(?:\+|00)20[\s-]?)?0?(?:1[0125]|[2-9]\d?)(?:[\s-]?\d){7,8}(?![\w])/gu;

const ID = new RegExp(
  `(?<![A-Za-z])(رقم|كود|order|Order|ORDER|ID|id|No\\.|no\\.|#)\\s?#?\\s?(\\d+)${NUMBER_END}`,
  'gu',
);

const MONEY_BEFORE = new RegExp(
  `(?<![A-Za-z])(${alternatives(CURRENCY_BEFORE.map(([sign]) => sign))})\\s?${AMOUNT}([kK])?${NUMBER_END}`,
  'gu',
);
const MONEY_AFTER = new RegExp(
  `${NUMBER_START}${AMOUNT}([kK])?\\s?(${alternatives(CURRENCY_AFTER.map(([sign]) => sign))})(?![\\p{L}])`,
  'gu',
);
const PERCENT = new RegExp(`${NUMBER_START}${AMOUNT}\\s?%|%\\s?${AMOUNT}${NUMBER_END}`, 'gu');

const ISO_DATE = /(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/gu;
const DAY_MONTH = /(?<![\d/.:])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])/gu;
const YEAR_AFTER = new RegExp(
  `(${alternatives([...MONTH_NAMES, 'سنة', 'سنه', 'عام'])})\\s(\\d{4})(?:\\s?(هـ|ه|م)(?![\\p{L}]))?${NUMBER_END}`,
  'gu',
);
const HIJRI_YEAR = /(?<![\d])(\d{4})\s?(هـ)(?![\p{L}])/gu;

const TIME = '(\\d{1,2}):(\\d{2})';
const TIME_MARK =
  '(?:\\s?(AM|PM|am|pm|a\\.m\\.|p\\.m\\.|صباحًا|صباحا|مساءً|مساءا|مساء|ص|م)(?![\\p{L}]))?';
const CLOCK = new RegExp(`(?<![\\d:.])${TIME}${TIME_MARK}(?![\\d:])`, 'gu');
const CLOCK_RANGE = new RegExp(
  `(?<![\\d:.])(${TIME}${TIME_MARK})\\s?[-–—]\\s?(?=\\d{1,2}:\\d{2})`,
  'gu',
);
const AT_HOUR = /(الساعة|الساعه)\s(\d{1,2})(?![\d:.,])/gu;

const NUMBER_RANGE = new RegExp(`${NUMBER_START}(\\d+)\\s?[-–]\\s?(\\d+)${NUMBER_END}`, 'gu');
const NEGATIVE = /(?<![\p{L}\p{N}])-(?=\d)/gu;
const NUMBER = new RegExp(`${NUMBER_START}~?${AMOUNT}${NUMBER_END}`, 'gu');
/** A scale word after a number: «3 آلاف», «1.5 مليون». */
const SCALE_AFTER = /^\s(ألف|الف|آلاف|الاف|مليون|ملايين|مليار|مليارات)(?![\p{L}])/u;
const SCALE_VALUES: Readonly<Record<string, number>> = {
  الف: 1000,
  الاف: 1000,
  مليون: 1_000_000,
  ملايين: 1_000_000,
  مليار: 1_000_000_000,
  مليارات: 1_000_000_000,
};
const WORD_AFTER = /^(\s?)([\u0621-\u064A]+)/u;

// ── Passes ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const ARABIC_LETTER = /[\u0621-\u064A]/u;
const EASTERN_DIGIT = /[\u0660-\u0669\u06F0-\u06F9]/gu;

/** Arabic-Indic and Persian digits, and the Arabic decimal point, thousands mark and percent (D-062). */
function foldDigits(text: string): string {
  return text
    .replace(EASTERN_DIGIT, (digit) => String((digit.codePointAt(0) ?? 0) % 16))
    .replace(/\u066B/gu, '.')
    .replace(/\u066C/gu, ',')
    .replace(/\u066A/gu, '%')
    .replace(/(?<=[\u0621-\u064A])\u0640+(?=\d)/gu, '');
}

const amountOf = (whole: string) => Number(whole.replace(/,/gu, ''));

/** «1,500» → «ألف وخمسمية»; «1.5k» → «ألف وخمسمية». */
function amountWords(whole: string, fraction: string | undefined, kilo: boolean): number | null {
  const n = amountOf(whole) + (fraction ? Number(`0.${fraction}`) : 0);
  const value = kilo ? n * 1000 : n;
  return Number.isFinite(value) ? value : null;
}

/** An amount of money: «ألف وخمسمية جنيه», «اتناشر جنيه ونص», «نص جنيه», «جنيه واحد», «جنيهين». */
function moneyWords(value: number, currency: Currency): string {
  const cents = Math.round(value * 100);
  const whole = Math.floor(cents / 100);
  const sub = cents % 100;
  if (whole === 0) {
    if (sub === 50) return `نص ${currency.one}`;
    if (sub === 25) return `ربع ${currency.one}`;
    return `${cardinal(sub)} ${currency.sub}`;
  }
  let head: string;
  if (whole === 1) head = `${currency.one} واحد`;
  else if (whole === 2) head = currency.two;
  else head = `${cardinal(whole)} ${currency.one}`;
  if (sub === 0) return head;
  if (sub === 50) return `${head} ونص`;
  if (sub === 25) return `${head} وربع`;
  return `${head} و${cardinal(sub)} ${currency.sub}`;
}

const currencyOf = (table: readonly (readonly [string, Currency])[], sign: string): Currency =>
  table.find(([written]) => written === sign)?.[1] ?? EGP;

function money(text: string): string {
  return text
    .replace(MONEY_BEFORE, (match, sign: string, whole: string, fraction?: string, k?: string) => {
      const value = amountWords(whole, fraction, Boolean(k));
      return value === null ? match : moneyWords(value, currencyOf(CURRENCY_BEFORE, sign));
    })
    .replace(MONEY_AFTER, (match, whole: string, fraction?: string, k?: string, sign?: string) => {
      const value = amountWords(whole, fraction, Boolean(k));
      return value === null || !sign ? match : moneyWords(value, currencyOf(CURRENCY_AFTER, sign));
    });
}

function percent(text: string): string {
  return text.replace(
    PERCENT,
    (_match, whole?: string, fraction?: string, wholeAfter?: string, fractionAfter?: string) => {
      const digits = whole ?? wholeAfter ?? '0';
      return `${decimalWords(amountOf(digits), (whole ? fraction : fractionAfter) ?? '')} في المية`;
    },
  );
}

/** Groups of a phone number: as written when it is spaced, else 3-4-4 for a mobile and 2-4-4 for a Cairo line. */
function phoneGroups(written: string): string[] {
  let digits = written.replace(/[^\d+]/gu, '');
  const spaced = /[\s-]/u.test(written.trim());
  let groups = written
    .trim()
    .split(/[\s-]+/u)
    .map((group) => group.replace(/\D/gu, ''));
  // +20 / 0020 is Egypt: spoken as the local number, with its 0 (canonical.ts folds the same way).
  const international = /^(?:\+|00)20/u.exec(digits);
  if (international) {
    digits = `0${digits.slice(international[0].length).replace(/^0/u, '')}`;
    if (spaced) {
      const rest = groups.slice(1);
      const first = rest[0] ?? '';
      groups = [first.startsWith('0') ? first : `0${first}`, ...rest.slice(1)];
    }
  }
  if (spaced && groups.every((group) => group.length > 0 && group.length <= 4)) return groups;
  if (digits.length === 11) return [digits.slice(0, 3), digits.slice(3, 7), digits.slice(7)];
  if (digits.length === 10) return [digits.slice(0, 2), digits.slice(2, 6), digits.slice(6)];
  return digits.match(/\d{1,4}/gu) ?? [digits];
}

function phones(text: string): string {
  return text.replace(PHONE, (match) => {
    const digits = match.replace(/\D/gu, '');
    const local = match.trim().startsWith('+') || match.startsWith('00') || digits.startsWith('0');
    if (!local || digits.length < 10 || digits.length > 14) return match;
    return phoneGroups(match).map(digitWords).join('، ');
  });
}

/**
 * A code or an order number (F3.3 edge case): from three digits on it is read as digits, «order 4521» → «order أربعة
 * خمسة اتنين واحد»; a shorter one as a number, «الأوضة رقم 12» → «رقم اتناشر». «#» is said «رقم».
 */
function ids(text: string): string {
  return text.replace(ID, (_match, marker: string, digits: string) => {
    let words: string;
    if (digits.length < 3) words = cardinal(Number(digits));
    else {
      const groups = digits.length <= 4 ? [digits] : (digits.match(/\d{1,3}/gu) ?? [digits]);
      words = groups.map(digitWords).join('، ');
    }
    return marker === '#' ? `رقم ${words}` : `${marker} ${words}`;
  });
}

function dates(text: string): string {
  const date = (day: number, month: number, year?: number) =>
    `${cardinal(day)} ${MONTHS[month] as string}${year === undefined ? '' : ` ${yearWords(year)}`}`;
  return text
    .replace(ISO_DATE, (match, year: string, month: string, day: string) => {
      const [d, m] = [Number(day), Number(month)];
      return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? date(d, m, Number(year)) : match;
    })
    .replace(DAY_MONTH, (match, day: string, month: string, year?: string) => {
      const [d, m] = [Number(day), Number(month)];
      if (m < 1 || m > 12 || d < 1 || d > 31) return match;
      const full =
        year === undefined ? undefined : year.length === 2 ? 2000 + Number(year) : Number(year);
      return date(d, m, full);
    })
    .replace(YEAR_AFTER, (_match, before: string, year: string, era?: string) => {
      const suffix = era === 'م' ? ' ميلادي' : era ? ' هجري' : '';
      return `${before} ${yearWords(Number(year))}${suffix}`;
    })
    .replace(HIJRI_YEAR, (_match, year: string) => `${yearWords(Number(year))} هجري`);
}

type PartOf = (hour: number, minute: number) => DayPart;

function partResolver(day: SpokenFormOptions['day']): PartOf {
  if (day) {
    return (hour, minute) =>
      dayPartOf(fromLocal({ ...day.date, hour, minute }, day.zone).instant, day.prayers);
  }
  const bounds = DEFAULT_PART_BOUNDS;
  return (hour, minute) => {
    const at = hour * 60 + minute;
    if (at >= bounds.isha || at < bounds.fajr) return 'night';
    if (at >= bounds.maghrib) return 'evening';
    if (at >= bounds.asr) return 'afternoon';
    if (at >= bounds.dhuhr) return 'noon';
    return 'morning';
  };
}

const AM = new Set(['am', 'a.m.', 'ص', 'صباحا', 'صباحًا']);

/**
 * A clock time: the words, then the part of the day when the time says it: a 24-hour time («15:45», «08:30», «00:10»)
 * or an AM/PM mark, unless a part word already follows. «3:30» alone stays without one, as Egyptians say it.
 */
function clockTime(
  hourText: string,
  minuteText: string,
  mark: string | undefined,
  following: string,
  partOf: PartOf,
): string | null {
  let hour = Number(hourText);
  const minute = Number(minuteText);
  if (hour > 23 || minute > 59) return null;
  let withPart = hour === 0 || hour > 12 || (hourText.length === 2 && hourText.startsWith('0'));
  if (mark) {
    if (hour === 0 || hour > 12) return null;
    const am = AM.has(mark.toLowerCase());
    hour = am ? hour % 12 : (hour % 12) + 12;
    withPart = true;
  }
  const words = clockWords(hour, minute);
  if (!withPart || PART_AFTER.test(following)) return words;
  return `${words} ${PART_WORDS[partOf(hour, minute)]}`;
}

function times(text: string, partOf: PartOf): string {
  const ranged = text.replace(CLOCK_RANGE, (_match, start: string) => `${start} لحد `);
  return ranged
    .replace(
      CLOCK,
      (
        match,
        hour: string,
        minute: string,
        mark: string | undefined,
        offset: number,
        whole: string,
      ) => {
        const following = whole.slice(offset + match.length);
        return clockTime(hour, minute, mark, following, partOf) ?? match;
      },
    )
    .replace(AT_HOUR, (match, word: string, hourText: string, offset: number, whole: string) => {
      const hour = Number(hourText);
      if (hour > 23) return match;
      const following = whole.slice(offset + match.length);
      const spoken = clockTime(hourText, '00', undefined, following, partOf);
      return spoken === null
        ? match
        : `${word} ${hour <= 12 && hour > 0 ? hourWord(hour) : spoken}`;
    });
}

/** The noun right after a number, if it is one the table counts. */
function nounAfter(following: string): { noun: CountedNoun; length: number; space: string } | null {
  const word = WORD_AFTER.exec(following);
  if (!word) return null;
  const entry = NOUN_FORMS.get(normalizeArabic(word[2] as string));
  return entry ? { noun: entry, length: word[0].length, space: word[1] ?? '' } : null;
}

/** «~20» is «حوالي عشرين». */
const about = (match: string) => (match.startsWith('~') ? 'حوالي ' : '');

function numbers(text: string): string {
  // Ranges first: «3-5 أيام» → «تلاتة لخمس أيام».
  let out = text.replace(
    NUMBER_RANGE,
    (match, from: string, to: string, offset: number, whole: string) => {
      const [a, b] = [Number(from), Number(to)];
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return match;
      // «5-3» is a score or a pair, said with no word between.
      if (a >= b) return `${cardinal(a)} ${cardinal(b)}`;
      const next = nounAfter(whole.slice(offset + match.length));
      const last = next && b >= 3 && b <= 10 ? counted(b, next.noun).split(' ')[0] : cardinal(b);
      return `${cardinal(a)} ل${last as string}`;
    },
  );
  // «-5» on its own is negative.
  out = out.replace(NEGATIVE, 'سالب ');
  // Then the rest, one match at a time, since a counted noun after the number is rewritten with it.
  let result = '';
  let cursor = 0;
  NUMBER.lastIndex = 0;
  for (let match = NUMBER.exec(out); match; match = NUMBER.exec(out)) {
    const [written, whole = '0', fraction] = match;
    const after = out.slice(match.index + written.length);
    let spoken: string;
    let consumed = written.length;
    const n = amountOf(whole);
    const scale = SCALE_AFTER.exec(after);
    const next = fraction === undefined ? nounAfter(after) : null;
    if (!Number.isSafeInteger(n)) {
      spoken = digitWords(whole);
    } else if (scale && n < 1000) {
      // «3 آلاف» → «تلات تلاف», «2 مليون» → «مليونين», «1.5 مليون» → «مليون ونص», «2.5 ألف» → «ألفين ونص»
      const value = SCALE_VALUES[normalizeArabic(scale[1] as string)] ?? 1000;
      const head = n === 0 ? '' : cardinal(n * value);
      const tail = fraction === undefined ? '' : decimalWords(0, fraction);
      if (tail === '' || ((tail === 'نص' || tail === 'ربع') && head !== '')) {
        spoken = tail === '' ? head : `${head} و${tail}`;
      } else {
        spoken = `${decimalWords(n, fraction ?? '')}${scale[0]}`;
      }
      consumed += scale[0].length;
    } else if (next) {
      spoken = counted(n, next.noun);
      consumed += next.length;
    } else {
      spoken = fraction === undefined ? cardinal(n) : decimalWords(n, fraction);
    }
    result += out.slice(cursor, match.index) + about(written) + spoken;
    cursor = match.index + consumed;
    NUMBER.lastIndex = cursor;
  }
  out = result + out.slice(cursor);
  return out;
}

function links(text: string): string {
  const spell = (host: string) =>
    host
      .replace(/^www\./iu, '')
      .split('.')
      .filter(Boolean)
      .join(' دوت ');
  return text
    .replace(EMAIL, (_match, user: string, domain: string) => `${spell(user)} آت ${spell(domain)}`)
    .replace(URL, (match) => {
      const trailing = /[.,;:!?]+$/u.exec(match)?.[0] ?? '';
      const bare = match.slice(0, match.length - trailing.length);
      const host = bare.replace(/^https?:\/\//iu, '').split(/[/?#]/u)[0] ?? bare;
      return `${spell(host)}${trailing}`;
    });
}

// ── Address gender (D-034, D-101) ──────────────────────────────────────────────────────────────────────────────────

/** Words ending in a long vowel + «ك»: the feminine adds «ي» («معاك» → «معاكي»). */
const LONG_VOWEL_YOU = new Set(
  ['معاك', 'ليك', 'عليك', 'فيك', 'بيك', 'وراك', 'زيك', 'إليك', 'عنيك', 'إيديك'].map(
    normalizeArabic,
  ),
);
/** Stems whose «ك» is «you»: the vowel before it is «ـَك» or «ـِك». */
const CONSONANT_YOU = new Set(
  [
    'عند',
    'من',
    'حضرت',
    'بتاع',
    'بتاعت',
    'نفس',
    'شغل',
    'يوم',
    'وقت',
    'جدول',
    'بيت',
    'رقم',
    'ميعاد',
    'مواعيد',
    'حساب',
    'تاسكات',
    'حاجات',
    'رسايل',
    'فلوس',
    'مكتب',
    'أهداف',
    'اسم',
    'صحت',
  ].map(normalizeArabic),
);
const CLITICS = ['و', 'ف', 'ب', 'ل'];
const FATHA = '\u064E';
const KASRA = '\u0650';
const ARABIC_WORD = /(?:[\u0621-\u064A]|[\u064B-\u0652])+/gu;

function youForm(word: string, gender: 'male' | 'female'): string {
  if (/[\u064B-\u0652]/u.test(word)) return word; // already vowelled
  const folded = normalizeArabic(word);
  if (folded === 'انت') return `${word}${gender === 'male' ? FATHA : KASRA}`;
  const bases = [
    folded,
    ...CLITICS.filter((c) => folded.startsWith(c)).map((c) => folded.slice(c.length)),
  ];
  if (bases.some((base) => LONG_VOWEL_YOU.has(base)))
    return gender === 'female' ? `${word}ي` : word;
  if (!word.endsWith('ك')) return word;
  const stem = (base: string) => base.slice(0, -1);
  if (bases.some((base) => base.endsWith('ك') && CONSONANT_YOU.has(stem(base)))) {
    return `${word.slice(0, -1)}${gender === 'male' ? FATHA : KASRA}ك`;
  }
  return word;
}

function addressed(text: string, gender: AddressGender | undefined): string {
  if (gender !== 'male' && gender !== 'female') return text;
  return text.replace(ARABIC_WORD, (word) => youForm(word, gender));
}

// ── Entry point ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Punctuation that takes no space before it. */
const CLOSING_MARKS = new Set(['،', ',', '.', '؟', '?', '!', '؛', ':']);
const SPACE = /\s/u;

/**
 * One space between words, none before a closing mark or at either end of a line; line breaks stay. A single pass
 * over the text: the regex chain it replaces backtracked over long runs of spaces (CodeQL ReDoS).
 */
function tidy(text: string): string {
  let out = '';
  let lineStart = 0;
  let pendingSpace = false;
  for (const char of text) {
    if (char === '\n') {
      out += '\n';
      lineStart = out.length;
      pendingSpace = false;
    } else if (SPACE.test(char)) {
      pendingSpace = out.length > lineStart;
    } else {
      if (pendingSpace && !CLOSING_MARKS.has(char)) out += ' ';
      pendingSpace = false;
      out += char;
    }
  }
  return out;
}

/** The text of a reply, or one sentence of it, as it should be spoken (F3.3 Behavior 3). */
export function spokenForm(text: string, options: SpokenFormOptions = {}): string {
  let out = text;
  if (options.franco?.length) {
    out = francoToArabic(out, options.franco, { aliases: options.aliases ?? [] }).text;
  }
  out = out.replace(EMOJI, '');
  const language = options.language ?? (ARABIC_LETTER.test(out) ? 'ar' : 'en');
  if (language === 'en') return tidy(out);
  out = foldDigits(out);
  out = links(out);
  out = phones(out);
  out = ids(out);
  out = money(out);
  out = percent(out);
  out = dates(out);
  out = times(out, partResolver(options.day));
  out = numbers(out);
  out = addressed(out, options.addressGender);
  return tidy(out);
}
