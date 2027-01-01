// SPDX-License-Identifier: AGPL-3.0-only
// Egyptian number words for spoken replies (F3.3 Behavior 3, T3.3-02): numbers as an Egyptian says them, «ألف
// وخمسمية», «تلات حاجات», «أربعة إلا ربع». The reverse of `core/time/spoken-time.ts` and the spelling table of
// `packages/i18n` (`eg-spelling-variants`), which read these words back to digits; the spellings here are the
// canonical ones of that table («تلاتة», «تمانية», «مية»).

const ONES = [
  'صفر',
  'واحد',
  'اتنين',
  'تلاتة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'تمانية',
  'تسعة',
  'عشرة',
  'حداشر',
  'اتناشر',
  'تلاتاشر',
  'أربعتاشر',
  'خمستاشر',
  'ستاشر',
  'سبعتاشر',
  'تمنتاشر',
  'تسعتاشر',
] as const;

const TENS = ['', '', 'عشرين', 'تلاتين', 'أربعين', 'خمسين', 'ستين', 'سبعين', 'تمانين', 'تسعين'];

const HUNDREDS = [
  '',
  'مية',
  'ميتين',
  'تلتمية',
  'ربعمية',
  'خمسمية',
  'ستمية',
  'سبعمية',
  'تمنمية',
  'تسعمية',
];

/** The short form 3–10 take before a counted noun: «تلات حاجات», «عشر دقايق», «خمس تلاف». Egyptian has no polarity. */
const COUNTING: Readonly<Record<number, string>> = {
  3: 'تلات',
  4: 'أربع',
  5: 'خمس',
  6: 'ست',
  7: 'سبع',
  8: 'تمن',
  9: 'تسع',
  10: 'عشر',
};

/** Past this, a number is read digit by digit: nobody says a trillion out loud in a reply. */
export const MAX_CARDINAL = 999_999_999_999;

interface Scale {
  value: number;
  one: string;
  two: string;
  /** 3–10 of it: «تلات تلاف», but «تلاتة مليون». */
  few: (count: number) => string;
}

const SCALES: readonly Scale[] = [
  {
    value: 1_000_000_000,
    one: 'مليار',
    two: 'مليارين',
    few: (count) => `${ONES[count]} مليار`,
  },
  {
    value: 1_000_000,
    one: 'مليون',
    two: 'مليونين',
    few: (count) => `${ONES[count]} مليون`,
  },
  { value: 1000, one: 'ألف', two: 'ألفين', few: (count) => `${COUNTING[count]} تلاف` },
];

/** 0–999 without the zero: «خمسمية وخمسة وعشرين». */
function belowThousand(n: number): string[] {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds > 0) parts.push(HUNDREDS[hundreds] as string);
  if (rest === 0) return parts;
  if (rest < 20) parts.push(ONES[rest] as string);
  else {
    const unit = rest % 10;
    const tens = TENS[Math.floor(rest / 10)] as string;
    parts.push(unit === 0 ? tens : `${ONES[unit] as string} و${tens}`);
  }
  return parts;
}

function scaleWords(count: number, scale: Scale): string {
  if (count === 1) return scale.one;
  if (count === 2) return scale.two;
  if (count <= 10) return scale.few(count);
  return `${cardinal(count)} ${scale.one}`;
}

const isWhole = (n: number) => Number.isSafeInteger(n) && n >= 0;

/**
 * A whole number as a quantity: 1500 → «ألف وخمسمية», 3000 → «تلات تلاف», 2325 → «ألفين وتلتمية وخمسة وعشرين».
 * Past `MAX_CARDINAL` the digits are read one by one.
 */
export function cardinal(n: number): string {
  if (!isWhole(n)) throw new RangeError(`Not a whole number: ${String(n)}`);
  if (n > MAX_CARDINAL) return digitWords(String(n));
  if (n === 0) return ONES[0];
  const parts: string[] = [];
  let rest = n;
  for (const scale of SCALES) {
    const count = Math.floor(rest / scale.value);
    if (count > 0) parts.push(scaleWords(count, scale));
    rest %= scale.value;
  }
  parts.push(...belowThousand(rest));
  return parts.join(' و');
}

/** The digits of a phone number or a code, one word each: «زيرو واحد زيرو». Zero is «زيرو» here, as Egyptians say it. */
export function digitWords(digits: string): string {
  return [...digits]
    .filter((digit) => digit >= '0' && digit <= '9')
    .map((digit) => (digit === '0' ? 'زيرو' : ONES[Number(digit)]))
    .join(' ');
}

/**
 * A year as Egyptians say it, the thousands and hundreds apart and without «و»: 2026 → «ألفين ستة وعشرين», 1448 →
 * «ألف ربعمية تمانية وأربعين»; a lone unit after the hundreds keeps it, 2105 → «ألفين مية وخمسة».
 */
export function yearWords(year: number): string {
  if (!isWhole(year) || year < 1000 || year > 9999) return cardinal(year);
  const thousands = Math.floor(year / 1000);
  const rest = year % 1000;
  const head = scaleWords(thousands, SCALES[2] as Scale);
  if (rest === 0) return head;
  // «ألف تسعمية خمسة وتمانين», but «ألفين مية وخمسة»: a lone unit after the hundreds keeps its «و».
  const parts = belowThousand(rest);
  return `${head} ${parts.length === 2 && rest % 100 < 10 ? parts.join(' و') : parts.join(' ')}`;
}

/** A counted noun in its three forms. `feminine` picks «واحد» or «واحدة». */
export interface CountedNoun {
  singular: string;
  /** The form after 3–10: «حاجات», «أيام». */
  plural: string;
  dual: string;
  feminine: boolean;
}

/**
 * A number with the noun it counts, in Egyptian agreement: 1 → «حاجة واحدة», 2 → «حاجتين», 3–10 → «تلات حاجات», from
 * 11 the singular «حداشر حاجة»; past 100 the last two digits decide («مية وتلات حاجات», «مية حاجة»).
 */
export function counted(n: number, noun: CountedNoun): string {
  if (!isWhole(n)) throw new RangeError(`Not a whole number: ${String(n)}`);
  if (n === 1) return `${noun.singular} ${noun.feminine ? 'واحدة' : 'واحد'}`;
  if (n === 2) return noun.dual;
  if (n >= 3 && n <= 10) return `${COUNTING[n] as string} ${noun.plural}`;
  const last = n % 100;
  if (n > 100 && last >= 3 && last <= 10) {
    return `${cardinal(n - last)} و${COUNTING[last] as string} ${noun.plural}`;
  }
  return `${cardinal(n)} ${noun.singular}`;
}

/** The hour of a 12-hour clock as a time word: 1 is «واحدة» («الساعة واحدة»), 12 «اتناشر». */
export function hourWord(hour: number): string {
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return twelve === 1 ? 'واحدة' : (ONES[twelve] as string);
}

const MINUTE: CountedNoun = {
  singular: 'دقيقة',
  plural: 'دقايق',
  dual: 'دقيقتين',
  feminine: true,
};

/** Minutes a bare number of them after «و» or «إلا»: «ودقيقة», «وسبع دقايق», «واتنين وعشرين دقيقة». */
const minutes = (n: number) => (n === 1 ? MINUTE.singular : counted(n, MINUTE));

/** The five-minute marks, as the hour they belong to (0 this hour, 1 the next) and the words after it. */
const MARKS: Readonly<Record<number, readonly [0 | 1, string]>> = {
  0: [0, ''],
  5: [0, 'وخمسة'],
  10: [0, 'وعشرة'],
  15: [0, 'وربع'],
  20: [0, 'وتلت'],
  25: [0, 'ونص إلا خمسة'],
  30: [0, 'ونص'],
  35: [0, 'ونص وخمسة'],
  40: [1, 'إلا تلت'],
  45: [1, 'إلا ربع'],
  50: [1, 'إلا عشرة'],
  55: [1, 'إلا خمسة'],
};

/**
 * A clock time in Egyptian words, without the part of the day: 3:30 → «تلاتة ونص», 15:45 → «أربعة إلا ربع», 3:07 →
 * «تلاتة وسبع دقايق», 3:52 → «أربعة إلا تمن دقايق». `hour` may be 0–23.
 */
export function clockWords(hour: number, minute: number): string {
  const mark = MARKS[minute];
  let next: 0 | 1;
  let tail: string;
  if (mark) [next, tail] = mark;
  else if (minute > 50) [next, tail] = [1, `إلا ${minutes(60 - minute)}`];
  else [next, tail] = [0, `و${minutes(minute)}`];
  const word = hourWord(hour + next);
  return tail ? `${word} ${tail}` : word;
}

/** «500» → «5», «000» → «». A loop, not `/0+$/`, which backtracks over a long run of zeros (CodeQL ReDoS). */
function withoutTrailingZeros(digits: string): string {
  let end = digits.length;
  while (end > 0 && digits[end - 1] === '0') end -= 1;
  return digits.slice(0, end);
}

/**
 * A number with a fraction, for amounts and percentages: 2.5 → «اتنين ونص», 0.5 → «نص», 1.25 → «واحد وربع», 3.7 →
 * «تلاتة فاصل سبعة», 0.05 → «صفر فاصل زيرو خمسة». `fraction` is the digits after the point, as written.
 */
export function decimalWords(whole: number, fraction: string): string {
  const digits = withoutTrailingZeros(fraction);
  if (digits === '') return cardinal(whole);
  if (digits === '5') return whole === 0 ? 'نص' : `${cardinal(whole)} ونص`;
  if (digits === '25') return whole === 0 ? 'ربع' : `${cardinal(whole)} وربع`;
  const after =
    digits.startsWith('0') || digits.length > 3 ? digitWords(digits) : cardinal(Number(digits));
  return `${cardinal(whole)} فاصل ${after}`;
}
