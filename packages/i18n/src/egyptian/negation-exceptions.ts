// SPDX-License-Identifier: AGPL-3.0-only
// The negation words of the meaning guard (E2 F2.2 Behavior 4, T2.2-05). The counter itself is code in
// `core/text/meaning-guard.ts`; these are its words, kept here by rule 2 of 02-architecture §1. Extend the exception
// list from eval misses (a non-negated word the circumfix pattern counts), and add a case to the table test with it.

/**
 * Free negation tokens (Behavior 4 (i)): «مش» and its spelling «موش», «مفيش», «مافيش», «لأ»/«لا», «ماحدش»/«محدش» and
 * «ولا». «لا» inside a `self_correction` replacement ("بكرة… لا بعد بكرة") is the correction marker and the counter
 * leaves it out. Compared after `normalizeArabic` and the spelling fold, so «لأ» is «لا».
 */
export const NEGATION_FREE_TOKENS: readonly string[] = [
  'مش',
  'موش',
  'مفيش',
  'مافيش',
  'لا',
  'لأ',
  'ماحدش',
  'محدش',
  'ولا',
];

/**
 * Franco negation tokens (Behavior 4 (iii)) that the renderer may leave in Latin letters. The `ma…sh` circumfix
 * (`ma3maltsh`) is a pattern of the counter, not a list.
 */
export const NEGATION_FRANCO_TOKENS: readonly string[] = [
  'msh',
  'mesh',
  'mish',
  'mosh',
  'mush',
  'mafeesh',
  'mafish',
  'mafesh',
  'mfeesh',
  'mfish',
  'ma7adsh',
  'm7adsh',
];

/**
 * Words the circumfix patterns `^م[ا]?\S{2,}ش$` and `^ma\S{2,}sh$` match that are not negated (Behavior 4 (ii)):
 * nouns and adjectives that start with «م» and end with «ش», and Arabized English. Spelled as usually written; the
 * counter folds them with `normalizeArabic`.
 */
export const NEGATION_EXCEPTIONS: readonly string[] = [
  'مشمش',
  'منعش',
  'مفتش',
  'مرعش',
  'مدهش',
  'مقرمش',
  'معلش',
  'معاش',
  'ماتش',
  'منقاش',
  'منفوش',
  'منقوش',
  'منكوش',
  'مكرمش',
  'مخربش',
  'مشوش',
  'مغشوش',
  'مفروش',
  'مرشوش',
  'مخدوش',
  'مدشدش',
  'مبرقش',
  'مكشكش',
  'مهمش',
  'منتعش',
  'مرتعش',
  'مندهش',
  'منكمش',
  'ma3lesh',
  'maalesh',
  'ma3lsh',
  'mackintosh',
];
