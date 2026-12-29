// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import spikeQueries from '../../../../docs/spikes/SPIKE-08-queries.tsv?raw';
import { normalizeArabic } from './normalize.js';
import {
  consonantSigns,
  foldWords,
  queryKeys,
  SEARCH_KEYS_VERSION,
  searchKeys,
  stemWord,
  type WordKeys,
  wordKeys,
} from './search.js';

test('the keys carry a version', () => {
  expect(Number.isInteger(SEARCH_KEYS_VERSION) && SEARCH_KEYS_VERSION >= 1).toBe(true);
});

test.each([
  ['أدفع فاتورة الكهرباء!', ['ادفع', 'فاتوره', 'الكهربا']],
  ['الْمَطْعَمُ، والمطـــعم', ['المطعم', 'والمطعم']],
  ['فرع ١٢-ب (الدقي)', ['فرع', '12', 'ب', 'الدقي']],
  ["A&B 3'ada el-Ma3adi", ['a', 'b', "3'ada", 'el', 'ma3adi']],
  ["Sayed's shop", ['sayed', 's', 'shop']],
  ['', []],
])('folded words of %j', (text, words) => {
  expect(foldWords(text)).toEqual(words);
});

test('the folded word is normalizeArabic of the word', () => {
  for (const word of foldWords('أحمد إسلام آخر مستشفى شاطئ مؤسسة سماء ٣')) {
    expect(normalizeArabic(word)).toBe(word);
  }
});

// Word, stem and sound keys (SPIKE-08 "The keys").
test.each<[string, string, string, string[]]>([
  // Prefixes, one at most, also after و or ف.
  ['الكهرباء', 'الكهربا', 'كهربا', ['كحرب']],
  ['بالفاتورة', 'بالفاتوره', 'فاتور', ['فتر']],
  ['كالعادة', 'كالعاده', 'عاد', ['عد']],
  ['للمكتب', 'للمكتب', 'مكتب', ['مكتب']],
  ['والعربية', 'والعربيه', 'عرب', ['عرب']],
  ['فالمحل', 'فالمحل', 'محل', ['محل']],
  ['وبالمحل', 'وبالمحل', 'محل', ['محل']],
  // Suffixes, one at most.
  ['فواتير', 'فواتير', 'فواتير', ['فتر']],
  ['مرتبات', 'مرتبات', 'مرتب', ['مرتب']],
  ['الموظفين', 'الموظفين', 'موظف', ['مزف']],
  ['مهندسون', 'مهندسون', 'مهندس', ['محندس']],
  ['عربيه', 'عربيه', 'عرب', ['عرب']],
  ['شغلنا', 'شغلنا', 'شغل', ['شغل']],
  ['بتاعها', 'بتاعها', 'بتاع', ['بتع']],
  ['عندهم', 'عندهم', 'عند', ['عند']],
  ['كتابي', 'كتابي', 'كتاب', ['كتب']],
  // At least three letters stay; a single و or ف stays too.
  ['الجو', 'الجو', 'الجو', ['لج']],
  ['بيته', 'بيته', 'بيت', ['بت']],
  ['فاتورة', 'فاتوره', 'فاتور', ['فتر']],
  ['وصلت', 'وصلت', 'وصلت', ['سلت']],
  // Letters that sound alike share a sign; doubled signs count once.
  ['صيانة', 'صيانه', 'صيان', ['سن']],
  ['ثلاجة', 'ثلاجه', 'ثلاج', ['سلج']],
  ['ظرف', 'ظرف', 'ظرف', ['زرف']],
  ['ذهب', 'ذهب', 'ذهب', ['زحب']],
  ['طلب', 'طلب', 'طلب', ['تلب']],
  ['ضرب', 'ضرب', 'ضرب', ['درب']],
  ['گول', 'گول', 'گول', ['جل']],
  ['مرتّبات', 'مرتبات', 'مرتب', ['مرتب']],
  ['ددد', 'ددد', 'ددد', ['ددد']],
  // Fewer than two consonants: the vowels stay, then the word.
  ['يوم', 'يوم', 'يوم', ['يوم']],
  ['انا', 'انا', 'انا', ['انا']],
  ['و', 'و', 'و', ['و']],
  // A number is its own key.
  ['٤٥٢', '452', '452', ['452']],
  ['2026', '2026', '2026', ['2026']],
  // Franco and Latin words: the same signs, without vowels, w, y, el and the Egyptian endings.
  ['fatoora', 'fatoora', 'fatoora', ['فتر']],
  ['fatoret', 'fatoret', 'fatoret', ['فتر']],
  ['kahraba', 'kahraba', 'kahraba', ['كحرب']],
  ['elkahraba', 'elkahraba', 'elkahraba', ['كحرب']],
  ['7assan', '7assan', '7assan', ['حسن']],
  ['Hassan', 'hassan', 'hassan', ['حسن']],
  ['a7mad', 'a7mad', 'a7mad', ['حمد']],
  ['5alas', '5alas', '5alas', ['خلس']],
  ['khalas', 'khalas', 'khalas', ['خلس']],
  ["3'ada", "3'ada", "3'ada", ['غد']],
  ['ghada', 'ghada', 'ghada', ['غد']],
  ['e3lan', 'e3lan', 'e3lan', ['علن']],
  ['shakwa', 'shakwa', 'shakwa', ['شك']],
  ['3arabeya', '3arabeya', '3arabeya', ['عرب']],
  ['mowazafeen', 'mowazafeen', 'mowazafeen', ['مزف']],
  ['morattabat', 'morattabat', 'morattabat', ['مرتب']],
  ['6ayara', '6ayara', '6ayara', ['تر']],
  ['9ala', '9ala', '9ala', ['سل']],
  ['qahwa', 'qahwa', 'qahwa', ['قح']],
  ['yom', 'yom', 'yom', ['يوم']],
  ['Café', 'café', 'café', ['كف']],
  // A `2` reads as ق, and a second key reads it as a hamza.
  ['2ahwa', '2ahwa', '2ahwa', ['قح', 'احوا']],
  ['ta2meen', 'ta2meen', 'ta2meen', ['تقم', 'تم']],
])('%s → %s, %s, %j', (input, word, stem, sounds) => {
  const [keys] = searchKeys(input);
  expect(keys).toEqual<WordKeys>({ word, stem, sounds });
});

test('Franco and Arabic spellings of the same word share a sound key', () => {
  const pairs = [
    ['fatoora', 'فاتورة'],
    ['fatoret', 'فواتير'],
    ['kahraba', 'الكهرباء'],
    ['7assan', 'حسان'],
    ['a7mad', 'أحمد'],
    ['3arabeya', 'العربيات'],
    ['mowazafeen', 'الموظفين'],
    ['morattabat', 'مرتبات'],
    ['e3lan', 'إعلان'],
    ['2ahwa', 'قهوة'],
    ['ta2meen', 'التأمين'],
    ['yom', 'يوم'],
  ];
  for (const [franco, arabic] of pairs) {
    const sounds = new Set(wordKeys(foldWords(arabic ?? '')[0] ?? '').sounds);
    expect(
      wordKeys(franco ?? '').sounds.some((sound) => sounds.has(sound)),
      `${franco} ~ ${arabic}`,
    ).toBe(true);
  }
});

test('every sound key is letters only, so FTS5 keeps it one token', () => {
  const words = foldWords(
    "fatoora 2ahwa ta2meen x-ray الكهرباء صيانة ٤٥٢ 3'ada 9'arba ڤيديو پيتزا ی و Café naïve",
  );
  for (const sound of words.flatMap((word) => wordKeys(word).sounds)) {
    expect(sound).toMatch(/^[\p{L}\p{N}]+$/u);
  }
});

test('the stem leaves other words alone', () => {
  expect(stemWord('meeting')).toBe('meeting');
  expect(stemWord('452')).toBe('452');
});

test('a search leaves out في، من، على، مع، عن and el, al, il; the index keeps them', () => {
  const text = 'اجتماع مع فريق المبيعات على الخطة في المكتب من بكرة عن العرض el meeting al il';
  expect(queryKeys(text).map((keys) => keys.word)).toEqual([
    'اجتماع',
    'فريق',
    'المبيعات',
    'الخطه',
    'المكتب',
    'بكره',
    'العرض',
    'meeting',
  ]);
  expect(searchKeys(text)).toHaveLength(16);
});

// The searches of SPIKE-08: each must find its own note by all its words (any key). The bars sit at the SPIKE-08
// numbers for this rule, so a change to the keys that loses ground fails here (T3.5-01 tests the ranking).
test('the searches of SPIKE-08 find their notes', () => {
  const rows = spikeQueries
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'));
  expect(rows).toHaveLength(60);
  const columns = ['same words', 'spelling', 'other form', 'Franco or mixed', 'typo'] as const;
  const found = Object.fromEntries(columns.map((column) => [column, 0])) as Record<
    (typeof columns)[number],
    number
  >;
  for (const [, note = '', ...searches] of rows) {
    const keys = searchKeys(note);
    const words = new Set(keys.map((k) => k.word));
    const stems = new Set(keys.map((k) => k.stem));
    const sounds = new Set(keys.flatMap((k) => k.sounds));
    columns.forEach((column, i) => {
      const hit = queryKeys(searches[i] ?? '').every(
        (k) => words.has(k.word) || stems.has(k.stem) || k.sounds.some((s) => sounds.has(s)),
      );
      if (hit) found[column] += 1;
    });
  }
  expect(found['same words']).toBeGreaterThanOrEqual(57);
  expect(found.spelling).toBeGreaterThanOrEqual(56);
  expect(found['other form']).toBeGreaterThanOrEqual(46);
  expect(found['Franco or mixed']).toBeGreaterThanOrEqual(52);
  expect(found.typo).toBeGreaterThanOrEqual(36);
});

describe('consonantSigns', () => {
  test.each([
    ['7assan', 'حسن'],
    ['hassan', 'حسن'],
    ['حسن', 'حسن'],
    ['7as', 'حس'],
    ['7a', 'ح'],
    ['mat3am', 'متعم'],
    ['المطعم', 'متعم'],
    ['elmat3am', 'متعم'],
    ['ana', 'ن'],
    ['1500', '1500'],
  ])('%s → %s', (word, signs) => {
    expect(consonantSigns(word)).toBe(signs);
  });
});
