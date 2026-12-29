// SPDX-License-Identifier: AGPL-3.0-only
// The Egyptian spelling-variant fold (03-ai §6.3). Egyptian orthography is not standardized, so «عايز» and «عاوز»,
// «كده» and «كدا», «تلاتة» and «3» are one word written several ways. The families are data: the versioned
// `eg-spelling-variants` table of `packages/i18n` (rule 2 of 02-architecture §1 keeps the code here and the words
// there). The eval metrics, the F2.2 normalizer and the date lexicon (T2.4-07) fold with the same table, so scoring and
// production compare the same way. A fold gives a comparison key only: stored and shown text keeps its spelling.
import { normalizeArabic } from './normalize.js';

/** One word and its spellings, each a single word. Only spellings of the *same word* belong together. */
export interface SpellingFamily {
  /** The key every spelling folds to: the canonical spelling, or the digits of a number word. */
  readonly canonical: string;
  readonly variants: readonly string[];
}

export interface SpellingFold {
  /** Folds one word that is already in the form `normalizeArabic` gives. */
  word: (normalized: string) => string;
  /**
   * The comparison key of a text: `normalizeArabic`, then elongations to one letter and each spelling of a family to
   * its canonical key. Apply it to **both** sides of a comparison (reference and hypothesis, phrase and lexicon form).
   */
  text: (text: string) => string;
}

/** An Arabic letter written three or more times in a row: «كتيييير». Latin is left alone («sooon»). */
const STRETCHED = /((?=\p{L})\p{Script=Arabic})\1{2,}/gu;
/**
 * A long vowel written twice: «كتيير», «بييجي». Consonants stay doubled, since «حدد» and «حد» are different words, and
 * so does the «يي» of the plural ending «ـيين» («سنيين», «مصريين», «ماشيين» are not «سنين», «مصرين», «ماشين»).
 */
const DOUBLED_VOWEL = /([اوي])\1(?!ن$)/gu;

/**
 * A fold over the given families. `normalizeArabic` runs first (ة → ه, أ إ آ → ا, ى → ي, Western digits), so pairs that
 * differ only there fold without a family. Throws when a spelling belongs to two families: that would merge two words.
 */
export function createSpellingFold(families: readonly SpellingFamily[]): SpellingFold {
  const keys = new Map<string, string>();
  for (const { canonical, variants } of families) {
    const key = normalizeArabic(canonical);
    for (const spelling of [canonical, ...variants]) {
      const normalized = normalizeArabic(spelling);
      if (normalized.includes(' ')) throw new Error(`«${spelling}»: a spelling is one word`);
      const before = keys.get(normalized);
      if (before !== undefined && before !== key) {
        throw new Error(`«${spelling}» is in the families of «${before}» and «${key}»`);
      }
      keys.set(normalized, key);
    }
  }
  const word = (normalized: string): string => {
    const direct = keys.get(normalized);
    if (direct !== undefined) return direct;
    const shortened = normalized.replace(STRETCHED, '$1').replace(DOUBLED_VOWEL, '$1');
    return keys.get(shortened) ?? shortened;
  };
  return {
    word,
    text: (text) =>
      normalizeArabic(text)
        .split(' ')
        .filter((part) => part !== '')
        .map(word)
        .join(' '),
  };
}
