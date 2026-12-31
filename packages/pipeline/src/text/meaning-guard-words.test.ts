// SPDX-License-Identifier: AGPL-3.0-only
// The word lists of the meaning guard in packages/i18n (T2.2-05). Tested here, where core's fold may be imported.
import { normalizeArabic } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import {
  CLEANUP_FILLERS,
  DATE_LEXICON,
  NEGATION_EXCEPTIONS,
  NEGATION_FRANCO_TOKENS,
  NEGATION_FREE_TOKENS,
  NUMBER_WORDS,
  SELF_CORRECTION_MARKERS,
  TIME_WORD_EQUIVALENTS,
} from '@dawwen/i18n';

/** The circumfix patterns of F2.2 Behavior 4 (ii) and (iii), as the guard applies them to folded words. */
const CIRCUMFIX = /^ما?\S{2,}ش$/u;
const FRANCO_CIRCUMFIX = /^ma\S{2,}sh$/u;

describe('meaning guard words (F2.2 Behavior 4)', () => {
  test('there are at least 20 look-alikes, and each one is a word the circumfix pattern matches', () => {
    expect(NEGATION_EXCEPTIONS.length).toBeGreaterThanOrEqual(20);
    for (const word of NEGATION_EXCEPTIONS) {
      const folded = normalizeArabic(word);
      expect(CIRCUMFIX.test(folded) || FRANCO_CIRCUMFIX.test(folded), word).toBe(true);
    }
  });

  test('no list repeats a word, and no exception is a negation token', () => {
    const negations = new Set(
      [...NEGATION_FREE_TOKENS, ...NEGATION_FRANCO_TOKENS].map((word) => normalizeArabic(word)),
    );
    for (const list of [
      NEGATION_EXCEPTIONS,
      NEGATION_FREE_TOKENS,
      NEGATION_FRANCO_TOKENS,
      CLEANUP_FILLERS,
      NUMBER_WORDS,
    ]) {
      expect(new Set(list).size).toBe(list.length);
    }
    for (const word of NEGATION_EXCEPTIONS)
      expect(negations.has(normalizeArabic(word))).toBe(false);
  });

  test('every entry is one word, and no filler is a negation or a number', () => {
    const all = [
      ...NEGATION_EXCEPTIONS,
      ...NEGATION_FREE_TOKENS,
      ...NEGATION_FRANCO_TOKENS,
      ...CLEANUP_FILLERS,
      ...NUMBER_WORDS,
    ];
    for (const word of all) expect(word, word).toMatch(/^\S+$/u);
    const protectedWords = new Set(
      [...NEGATION_FREE_TOKENS, ...NUMBER_WORDS].map((word) => normalizeArabic(word)),
    );
    for (const filler of CLEANUP_FILLERS)
      expect(protectedWords.has(normalizeArabic(filler))).toBe(false);
  });

  test('every time-word equivalent maps a date-lexicon entry to one with the same facts', () => {
    const entries = new Map(DATE_LEXICON.map((entry) => [entry.id, entry]));
    for (const [id, same] of Object.entries(TIME_WORD_EQUIVALENTS)) {
      expect(entries.has(id), id).toBe(true);
      expect(entries.get(id)?.facts, id).toEqual(entries.get(same)?.facts);
      expect(TIME_WORD_EQUIVALENTS[same], same).toBeUndefined();
    }
  });

  test('the self-correction markers are single words, and the free «لا» is one of them', () => {
    for (const word of SELF_CORRECTION_MARKERS) expect(word).toMatch(/^\S+$/u);
    expect(SELF_CORRECTION_MARKERS).toContain('لا');
    expect(new Set(SELF_CORRECTION_MARKERS).size).toBe(SELF_CORRECTION_MARKERS.length);
  });
});
