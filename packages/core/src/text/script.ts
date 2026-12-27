// SPDX-License-Identifier: AGPL-3.0-only
// The writing of a name or alias (02-architecture §2.6 `entity_aliases.script`, E4 F4.1 Behavior 3).
import type { z } from 'zod';
import type { aliasScriptSchema } from '../enums.js';
import { EGYPTIAN_LEXICON } from '../lexicon/index.js';

export type AliasScript = z.infer<typeof aliasScriptSchema>;

/** Arabic letters (not harakat or signs) and Arabic-Indic or Persian digits. */
const ARABIC = /(?=\p{L})\p{Script=Arabic}|[\u0660-\u0669\u06F0-\u06F9]/gu;
const LATIN = /\p{Script=Latin}/gu;
/** The digits of the lexicon that stand for letters: 2, 3, 4, 5, 6, 7, 8 and 9. */
const FRANCO_DIGITS = [
  ...new Set(Object.keys(EGYPTIAN_LEXICON.francoDigits).map((key) => key[0])),
].join('');
const FRANCO_DIGIT = new RegExp(`[${FRANCO_DIGITS}]`, 'u');
/** Latin letters, digits and the apostrophe of "3'" (غ). */
const WORDS = /[\p{Script=Latin}0-9']+/gu;

/**
 * A word where a digit stands for a letter: "mat3am", "7assan", "3ala", "ma2fool", "3'ada". Not a number apart ("Studio
 * 54"), and not the usual shapes of Latin names with digits: one letter ("4x4", "3D", "W3"), only capitals ("B2B",
 * "H2O") or no vowel ("mp3"). A Franco word without vowels ("sh3'l") reads as Latin: rare in names.
 */
const isFrancoWord = (word: string) =>
  FRANCO_DIGIT.test(word) &&
  count(word, LATIN) >= 2 &&
  /\p{Ll}/u.test(word) &&
  /[aeiouy]/iu.test(word);

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

/**
 * `arab` when Arabic letters are at least as many as Latin ones, else `franco` when a digit stands for a letter in a
 * word (`isFrancoWord`), else `latn`. Franco without such a digit ("Kahwet Sayed") reads as `latn`: only its spelling would tell, and the
 * variant generator of F2.6 (T2.6-02) adds the Arabic forms either way.
 */
export function detectScript(text: string): AliasScript {
  const arabic = count(text, ARABIC);
  const latin = count(text, LATIN);
  if (arabic > 0 && arabic >= latin) return 'arab';
  return (text.match(WORDS) ?? []).some(isFrancoWord) ? 'franco' : 'latn';
}
