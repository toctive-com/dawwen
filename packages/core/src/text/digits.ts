// SPDX-License-Identifier: AGPL-3.0-only
// Decimal digits of every script as Western 0–9 (03-ai §6.4 numeric grounding, §7.3 rule 6). `normalizeArabic` and
// `canonicalizeForChecks` map Arabic-Indic and Persian digits only, so a model answer in Bengali «৫০০» or Devanagari
// «५००» digits would slip past a check that reads `\d`. The output validators read numbers through this helper.
// (The `nudge.compose` validator of PR #272 has a private `numbersIn` of the same rule; it can switch to this one.)

const DIGIT = /\p{Nd}/u;
const DIGITS = /\p{Nd}/gu;
const WESTERN = /[0-9]/;

/**
 * The value of a decimal digit. Unicode gives every script's digits as a contiguous run starting at zero, and runs that
 * touch each other are whole runs too, so the distance to the start of the contiguous block, modulo ten, is it.
 */
function digitValue(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  let back = 0;
  while (code - back - 1 >= 0 && DIGIT.test(String.fromCodePoint(code - back - 1))) back += 1;
  return back % 10;
}

/** `text` with NFKC applied (full-width «９», mathematical digits) and every other decimal digit as its Western digit. */
export function toWesternDigits(text: string): string {
  return text
    .normalize('NFKC')
    .replace(DIGITS, (digit) => (WESTERN.test(digit) ? digit : String(digitValue(digit))));
}

/** The numbers of a text, in Western digits, whatever script they were written in. */
export function numbersIn(text: string): string[] {
  return toWesternDigits(text).match(/[0-9]+/g) ?? [];
}
