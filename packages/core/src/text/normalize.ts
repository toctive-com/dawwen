// SPDX-License-Identifier: AGPL-3.0-only
// The one Arabic fold of the plan (SPIKE-08 "Folded word", 02-architecture §2.1 *Text search*). Devices and the server
// both use this function, and SQL keeps no copy of the rules, so a name or a word compares the same everywhere.
// (Migration 0020 copied them once for the rows from before; its test compares the result with this function.)

/** Harakat, Quranic marks and the superscript alef, then tatweel. */
const MARKS = /[\u064B-\u065F\u0670\u0640]/g;
const LETTERS: Readonly<Record<string, string>> = {
  أ: 'ا',
  إ: 'ا',
  آ: 'ا',
  ٱ: 'ا',
  ى: 'ي',
  ئ: 'ي',
  ة: 'ه',
  ؤ: 'و',
  ء: '',
};
const FOLDED = new RegExp(`[${Object.keys(LETTERS).join('')}]`, 'g');
/** Arabic-Indic and Persian digits. NFKC keeps them, so they are mapped by hand. */
const DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;
/** Any character of `MARKS`, `FOLDED` or `DIGITS`. Not global, so `test` keeps no state. */
const TO_FOLD = new RegExp(
  `[\\u064B-\\u065F\\u0670\\u0640${Object.keys(LETTERS).join('')}\\u0660-\\u0669\\u06F0-\\u06F9]`,
  'u',
);
/** Spacing that the fold changes: a run of spaces, or a space other than U+0020. Without it only `trim` is left. */
const UNEVEN_SPACE = /\s\s|[^\S ]/u;

/**
 * Folds text for comparison: NFKC, lower case, no harakat or tatweel, أ إ آ ٱ → ا, ى ئ → ي, ة → ه, ؤ → و, no ء, digits
 * to 0–9, and one space between words. "المطعّم " and "المطعم" give the same text. Other signs stay: splitting words
 * for search is a later step (T3.5-01).
 */
export function normalizeArabic(text: string): string {
  let folded = text.normalize('NFKC').toLowerCase();
  // Most words hold none of the letters below: one test then spares the three replacements (a name index folds
  // thousands of words per build).
  if (TO_FOLD.test(folded)) {
    folded = folded
      .replace(MARKS, '')
      .replace(FOLDED, (letter) => LETTERS[letter] ?? letter)
      .replace(DIGITS, (digit) => String((digit.codePointAt(0) ?? 0) % 16));
  }
  return (UNEVEN_SPACE.test(folded) ? folded.replace(/\s+/gu, ' ') : folded).trim();
}
