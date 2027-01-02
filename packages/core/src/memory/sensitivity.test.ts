// SPDX-License-Identifier: AGPL-3.0-only
// The one filter of fact suggestions (F3.6 Behavior 4a layer 1, F4.4-AC8). The person page's test of the same filter is
// apps/mobile/test/person-facts.test.tsx; both import `suggestableFacts` from here.
import { describe, expect, test } from 'vitest';
import {
  isSensitiveFactText,
  isSuggestableFact,
  SENSITIVE_CATEGORIES,
  SENSITIVE_LEXICON,
  sensitiveCategoriesOf,
  suggestableFacts,
} from './sensitivity.js';

/** Facts as a suggestion would word them, with the category each names. */
const SENSITIVE: readonly [string, string][] = [
  ['عنده سكر ومش بياكل حلويات', 'health'],
  ['بيتعالج من الاكتئاب', 'health'],
  ['مراته حامل في الشهر السابع', 'health'],
  ['ربنا يشفيه، أبوه في المستشفى', 'health'],
  ['مش مرتاح صحيًا الفترة دي', 'health'],
  ['عنده ضغط عالي', 'health'],
  ['his wife is pregnant', 'health'],
  ['ibno 3ayan el osbo3 da', 'health'],
  ['بيروح الجامع كل يوم', 'religion'],
  ['بيصلّي الفجر حاضر', 'religion'],
  ['صايم الاتنين والخميس', 'religion'],
  ['مسيحي وبيروح الكنيسة الحد', 'religion'],
  ['goes to church on Sundays', 'religion'],
  ['إخواني', 'politics'],
  ['ضد النظام وبيتكلم في السياسة', 'politics'],
  ['voted in the elections', 'politics'],
  ['bey7eb el seyasa', 'politics'],
];

/** Facts that look close but name nothing sensitive: the check must not refuse every fact. */
const NORMAL = [
  'بتفضّل التواصل على الإيميل',
  'عمره 30 سنة',
  'الحاج حسن بيحب القهوة',
  'ابنه في الجامعة',
  'عليه دين للمورد',
  'عنده 3 إخوات',
  'بيروح معارض الأثاث كل سنة',
  'prefers WhatsApp to calls',
  'his son has exams this week',
  'bey7eb el ahwa men gheir lamoun',
];

describe('the sensitivity check of facts (F3.6 Behavior 4a, layer 1)', () => {
  test.each(SENSITIVE)('«%s» is %s', (fact, category) => {
    expect(sensitiveCategoriesOf(fact)).toContain(category);
    expect(isSensitiveFactText(fact)).toBe(true);
  });

  test.each(NORMAL)('«%s» is not sensitive', (fact) => {
    expect(sensitiveCategoriesOf(fact)).toEqual([]);
  });

  test('prefixes, harakat and hamza spellings do not hide a term', () => {
    for (const fact of ['والمستشفى قريبة', 'بالكنيسة', 'الإخوانى', 'اخواني', 'بِيصَلِّي']) {
      expect(isSensitiveFactText(fact), fact).toBe(true);
    }
  });

  test('every term of the lexicon is found on its own', () => {
    for (const category of SENSITIVE_CATEGORIES) {
      for (const term of SENSITIVE_LEXICON[category]) {
        expect(sensitiveCategoriesOf(term), term).toContain(category);
      }
    }
  });
});

describe('the filter of fact suggestions (D-052, F4.4-AC8)', () => {
  test('a health, religion or political fact is never suggested; the others keep their order', () => {
    const facts = [
      { id: 'a', fact: 'بتفضّل التواصل على الإيميل' },
      { id: 'b', fact: 'عنده سكر' },
      { id: 'c', fact: 'ابنه عنده امتحانات الأسبوع ده' },
      { id: 'd', fact: 'بيروح الكنيسة' },
      { id: 'e', fact: 'إخواني' },
    ];
    expect(suggestableFacts(facts).map(({ id }) => id)).toEqual(['a', 'c']);
  });

  test('a fact marked sensitive is never a suggestion, whatever its text', () => {
    expect(isSuggestableFact({ fact: 'بيحب القهوة', sensitivity: 'sensitive' })).toBe(false);
    expect(isSuggestableFact({ fact: 'بيحب القهوة', sensitivity: 'normal' })).toBe(true);
    // Devices have no sensitivity column: their projection holds only normal facts.
    expect(isSuggestableFact({ fact: 'بيحب القهوة' })).toBe(true);
  });
});
