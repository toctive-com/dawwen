// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { EG_SPELLING_VARIANTS, EG_SPELLING_VARIANTS_VERSION } from './spelling-variants.js';

/**
 * The digest of the table for each version. A change to the table without a version bump fails here: bump
 * `EG_SPELLING_VARIANTS_VERSION`, add its digest, and re-score the eval baselines (03-ai §6.3).
 */
const DIGESTS: Readonly<Record<number, string>> = {
  1: 'cb1555d3',
  2: 'e1cdce63',
};

/** FNV-1a over the table's JSON: enough to notice a change, and the package has no Node types for `node:crypto`. */
function digest(): string {
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(EG_SPELLING_VARIANTS)) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

describe('eg-spelling-variants table (03-ai §6.3)', () => {
  test('the table digest matches its version', () => {
    expect(DIGESTS[EG_SPELLING_VARIANTS_VERSION]).toBe(digest());
  });

  test('every spelling is one word and appears once', () => {
    const seen = new Set<string>();
    for (const { canonical, variants } of EG_SPELLING_VARIANTS) {
      for (const spelling of [canonical, ...variants]) {
        expect(spelling, spelling).not.toMatch(/\s/u);
        expect(seen.has(spelling), spelling).toBe(false);
        seen.add(spelling);
      }
    }
  });

  test('the families the spec names are there', () => {
    const canonicals = EG_SPELLING_VARIANTS.map((family) => family.canonical);
    for (const word of [
      'عايز',
      'ده',
      'دي',
      'إيه',
      'كده',
      'إزاي',
      'دلوقتي',
      'بكرة',
      'ليه',
      'مش',
      'فين',
      '3',
    ]) {
      expect(canonicals, word).toContain(word);
    }
  });
});
