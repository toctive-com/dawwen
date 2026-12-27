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
/** A Franco digit inside a word: "mat3am", "7assan", "3ala", "ma2fool". A number apart, as in "Studio 54", is no letter. */
const FRANCO = new RegExp(
  `\\p{Script=Latin}'?[${FRANCO_DIGITS}]|[${FRANCO_DIGITS}]'?\\p{Script=Latin}`,
  'u',
);

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

/**
 * `arab` when Arabic letters are at least as many as Latin ones, else `franco` when a digit stands for a letter in a
 * word, else `latn`. Franco without such a digit ("Kahwet Sayed") reads as `latn`: only its spelling would tell, and the
 * variant generator of F2.6 (T2.6-02) adds the Arabic forms either way.
 */
export function detectScript(text: string): AliasScript {
  const arabic = count(text, ARABIC);
  const latin = count(text, LATIN);
  if (arabic > 0 && arabic >= latin) return 'arab';
  return FRANCO.test(text) ? 'franco' : 'latn';
}
