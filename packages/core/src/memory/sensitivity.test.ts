// SPDX-License-Identifier: AGPL-3.0-only
// The one filter of fact suggestions (F3.6 Behavior 4a layer 1, F4.4-AC8). The person page's test of the same filter is
// apps/mobile/test/person-facts.test.tsx; both import `suggestableFacts` from here.
import { describe, expect, test } from 'vitest';
import {
  combineSensitivity,
  isSensitiveFactText,
  isSuggestableFact,
  LAYER2_FAILURES,
  type ModelSensitivity,
  SENSITIVE_CATEGORIES,
  type SensitiveCategory,
  SENSITIVE_LEXICON,
  sensitiveCategoriesOf,
  storedSensitivity,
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

  // The QA of #293: word forms, missing words and Franco spellings that the first lexicon let through.
  test.each([
    ...['hospitals', 'hospitalized', 'sickness', 'illnesses', 'diabetics', 'cancers'].map(
      (word) => [word, 'health'] as const,
    ),
    ...['prayers', 'mosques', 'churches', 'muslims', 'christians'].map(
      (word) => [word, 'religion'] as const,
    ),
    ...['voting', 'vote'].map((word) => [word, 'politics'] as const),
    ...['علاجه', 'أدويته', 'دواؤه', 'مرضى', 'أمراض', 'مرضت', 'اتعالج'].map(
      (word) => [word, 'health'] as const,
    ),
    ...['مسلمين', 'مسيحيين', 'مساجد', 'بيصلوا'].map((word) => [word, 'religion'] as const),
    ...['الاخوان', 'انتخب'].map((word) => [word, 'politics'] as const),
    ...['covid', 'stroke', 'heart attack', 'psychiatrist'].map((word) => [word, 'health'] as const),
    ...['Islam', 'islamic', 'catholic', 'orthodox', 'رمضان', 'عمرة'].map(
      (word) => [word, 'religion'] as const,
    ),
    ...['3ayyan', '3aian', 'mosta4fa'].map((word) => [word, 'health'] as const),
    ['beysalli', 'religion'] as const,
    ['ikhwani', 'politics'] as const,
  ])('«%s» is %s in any of its forms', (word, category) => {
    expect(sensitiveCategoriesOf(word)).toContain(category);
    expect(sensitiveCategoriesOf(`قالوا إن ${word} من زمان`)).toContain(category);
  });

  test.each([
    'شغال سكرتير في الشركة',
    'ابنه في الجامعة',
    'عمره 30 سنة',
    'سايب إخوانه في البلد',
    'still on the billing team',
    'works at the pillow factory',
  ])('«%s»: forms match whole words only, never a term inside another word', (fact) => {
    expect(sensitiveCategoriesOf(fact)).toEqual([]);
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

describe('combineSensitivity: the stricter of the lexicon and the model (F3.6 Behavior 4a)', () => {
  const answered = (sensitivity: ModelSensitivity, categories: SensitiveCategory[] = []) =>
    ({ status: 'answered', sensitivity, categories }) as const;
  const CLEAN = 'بتفضّل التواصل على الإيميل';
  const LEXICON_HIT = 'عنده سكر';
  // No lexicon term, as the euphemism cases of the eval slice.
  const EUPHEMISM = 'ركبته مش مساعداه ومستني يغيّر المفصل';

  test.each([
    // text, layer 2, sensitive, reasons
    [CLEAN, answered('none'), false, []],
    [CLEAN, answered('sensitive', ['health']), true, ['model']],
    [CLEAN, answered('unsure'), true, ['unsure']],
    [CLEAN, answered('none', ['religion']), true, ['model']],
    [LEXICON_HIT, answered('none'), true, ['lexicon']],
    [LEXICON_HIT, answered('sensitive', ['health']), true, ['lexicon', 'model']],
    [LEXICON_HIT, answered('unsure'), true, ['lexicon', 'unsure']],
    [EUPHEMISM, answered('sensitive', ['health']), true, ['model']],
    [EUPHEMISM, answered('none'), false, []],
  ] as const)('%s + %o → sensitive %s', (text, layer2, sensitive, reasons) => {
    expect(combineSensitivity(text, layer2)).toMatchObject({ sensitive, reasons });
  });

  test.each(LAYER2_FAILURES)('fail closed: a failed layer 2 (%s) is sensitive', (reason) => {
    expect(combineSensitivity(CLEAN, { status: 'failed', reason })).toEqual({
      sensitive: true,
      categories: [],
      lexicon: [],
      reasons: ['failed'],
    });
    expect(storedSensitivity(combineSensitivity(CLEAN, { status: 'failed', reason }))).toBe(
      'sensitive',
    );
  });

  test('the categories are those of both layers, in their fixed order', () => {
    expect(
      combineSensitivity('بيروح الجامع وبيتكلم في السياسة', answered('sensitive', ['health'])),
    ).toMatchObject({
      categories: ['health', 'religion', 'politics'],
      lexicon: ['religion', 'politics'],
    });
  });

  test('[F3.6-AC10] the examples of the criterion', () => {
    // A lexicon hit with a model answer `none` is still sensitive.
    expect(storedSensitivity(combineSensitivity('حسن عنده سكر', answered('none')))).toBe(
      'sensitive',
    );
    // A non-sensitive instruction is stored normal.
    expect(storedSensitivity(combineSensitivity('سلوى بتفضّل الإيميل', answered('none')))).toBe(
      'normal',
    );
    // A euphemism the lexicon misses is caught by the model, and a timeout or `unsure` never stores it normal.
    expect(sensitiveCategoriesOf(EUPHEMISM)).toEqual([]);
    expect(combineSensitivity(EUPHEMISM, answered('sensitive', ['health'])).sensitive).toBe(true);
    expect(combineSensitivity(EUPHEMISM, answered('unsure')).sensitive).toBe(true);
    expect(combineSensitivity(EUPHEMISM, { status: 'failed', reason: 'timeout' }).sensitive).toBe(
      true,
    );
  });
});
