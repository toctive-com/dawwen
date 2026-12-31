// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createSpellingFold } from './spelling-fold.js';

const fold = createSpellingFold([
  { canonical: 'عايز', variants: ['عاوز'] },
  { canonical: 'بكرة', variants: ['بكرا'] },
  { canonical: '3', variants: ['تلاتة', 'ثلاثة'] },
]);

describe('createSpellingFold (03-ai §6.3)', () => {
  test('a family folds to its canonical key, after normalizeArabic', () => {
    expect(fold.text('عاوز')).toBe('عايز');
    expect(fold.text('بكرا')).toBe(fold.text('بكره'));
    expect(fold.text('تلاته')).toBe('3');
    expect(fold.text('٣')).toBe('3');
  });

  test('a sentence folds word by word; other words keep their spelling', () => {
    expect(fold.text('أنا  عاوز أمشي بكرا')).toBe('انا عايز امشي بكره');
  });

  test('elongations fold; doubled consonants and Latin letters stay', () => {
    expect(fold.text('كتيييير')).toBe('كتير');
    expect(fold.text('بييجي')).toBe('بيجي');
    expect(fold.text('عاااوز')).toBe('عايز');
    expect(fold.word('حدد')).toBe('حدد');
    expect(fold.word('sooon')).toBe('sooon');
    // The «يي» of the plural «ـيين» is two letters, not an elongation.
    expect(fold.word('سنيين')).toBe('سنيين');
    expect(fold.word('مصريين')).toBe('مصريين');
  });

  test('a spelling in two families, or of two words, is refused', () => {
    expect(() =>
      createSpellingFold([
        { canonical: 'ده', variants: ['دا'] },
        { canonical: 'دي', variants: ['دا'] },
      ]),
    ).toThrow(/two|families/u);
    expect(() => createSpellingFold([{ canonical: 'النهارده', variants: ['النهار ده'] }])).toThrow(
      /one word/u,
    );
  });
});
