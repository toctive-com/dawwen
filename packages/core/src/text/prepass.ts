// SPDX-License-Identifier: AGPL-3.0-only
// The deterministic pre-pass of F2.2 Behavior 1: it tidies text that is stored and shown (`text_clean` when no cleanup
// runs), so it keeps every letter as written. Comparing and searching fold more letters on top of it
// (`normalizeArabic`, `searchKeys`).

/** Harakat, Quranic marks and the superscript alef, then tatweel (the same set as `normalizeArabic`). */
const MARKS = /[\u064B-\u065F\u0670\u0640]/g;
/** Arabic-Indic and Persian digits. */
const DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;
/** An Arabic letter written three or more times in a row, for emphasis ("كتييييير"). */
const STRETCHED = /((?=\p{L})\p{Script=Arabic})\1{2,}/gu;
/** A Latin comma, semicolon or question mark (or the reversed ⸮) right after an Arabic letter. */
const LATIN_PUNCTUATION = /(?<=(?=\p{L})\p{Script=Arabic}[^\S\n]*)[,;?\u2E2E]/gu;
const ARABIC_PUNCTUATION: Readonly<Record<string, string>> = {
  ',': '،',
  ';': '؛',
  '?': '؟',
  '\u2E2E': '؟',
};
/** Spaces before an Arabic comma, semicolon or question mark. */
const SPACE_BEFORE = /[^\S\n]+(?=[،؛؟])/gu;

/**
 * The pre-pass of F2.2 Behavior 1, for text that is stored and shown: Unicode NFC, Eastern digits to 0–9, no harakat or
 * tatweel, an Arabic letter written more than twice kept twice ("كتييييير" → "كتيير"), and the Arabic comma, semicolon
 * and question mark after Arabic words ("ليه?" → "ليه؟", "تمام ," → "تمام،"). Spaces and tabs become one space;
 * line breaks stay. Letters such as أ or ة stay as written: folding them is for comparing (`normalizeArabic`).
 * Franco rendering (T2.2-12) runs after this.
 */
export function prepassArabic(text: string): string {
  return text
    .normalize('NFC')
    .replace(DIGITS, (digit) => String((digit.codePointAt(0) ?? 0) % 16))
    .replace(MARKS, '')
    .replace(STRETCHED, '$1$1')
    .replace(LATIN_PUNCTUATION, (sign) => ARABIC_PUNCTUATION[sign] ?? sign)
    .replace(SPACE_BEFORE, '')
    .replace(/[^\S\n]+/gu, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim();
}
