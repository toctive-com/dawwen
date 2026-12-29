// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { egyptianSpelling } from './egyptian.js';

describe('eg-spelling-variants fold (03-ai §6.3)', () => {
  test.each([
    ['عايز', 'عاوز'],
    ['عايز', 'عايزه'],
    ['ده', 'دا'],
    ['دي', 'دى'],
    ['إيه', 'ايه'],
    ['إيه', 'أيه'],
    ['كده', 'كدا'],
    ['ازاي', 'إزاي'],
    ['دلوقتي', 'دلوقت'],
    ['بكرة', 'بكره'],
    ['بكرة', 'بكرا'],
    ['ليه', 'لية'],
    ['مش', 'موش'],
    ['فين', 'فينن'],
    ['تلاتة', 'ثلاثة'],
    ['تلاتة', 'تلاته'],
    ['تلاتة', '٣'],
    ['تلاتة', '3'],
    ['الضهر', 'الظهر'],
    ['النهارده', 'النهاردة'],
  ])('«%s» and «%s» fold to one key', (left, right) => {
    expect(egyptianSpelling.text(left)).toBe(egyptianSpelling.text(right));
  });

  test.each([
    ['حد', 'حدد'],
    ['الخميس', 'الخمس'],
    ['ست', '6'],
    ['سبع', '7'],
    ['عايز', 'عايزين'],
    ['ده', 'دي'],
    ['بكرة', 'امبارح'],
    ['سنيين', 'سنين'],
    ['مصريين', 'مصرين'],
    ['ماشيين', 'ماشين'],
    ['وحده', '1'],
    ['وحدة', '1'],
    ['تنين', '2'],
    ['الأحد', 'الحد'],
    ['الأربعاء', 'الأربع'],
    ['الثلاثاء', 'التلات'],
    ['الاثنين', 'الاتنين'],
  ])('different words «%s» and «%s» stay apart', (left, right) => {
    expect(egyptianSpelling.text(left)).not.toBe(egyptianSpelling.text(right));
  });

  test('elongations fold to one letter; doubled consonants stay', () => {
    expect(egyptianSpelling.text('كتيييير')).toBe(egyptianSpelling.text('كتير'));
    expect(egyptianSpelling.text('بييجي')).toBe(egyptianSpelling.text('بيجي'));
    expect(egyptianSpelling.word('ممكن')).toBe('ممكن');
    expect(egyptianSpelling.word('sooon')).toBe('sooon');
  });

  test('a sentence folds word by word', () => {
    expect(egyptianSpelling.text('أنا عاوز أخلص دا بكره')).toBe(
      egyptianSpelling.text('انا عايز اخلص ده بكرة'),
    );
  });
});
