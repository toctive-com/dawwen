// SPDX-License-Identifier: AGPL-3.0-only
// Table tests of the mention normalizer (E2 F2.6 Behavior 3, "Tests: title/prefix normalization"; T2.6-01).
import { describe, expect, test } from 'vitest';
import { normalizeMention, withoutArticle } from './mention.js';
import { normalizePersonName } from './person-name.js';
import type { PersonTitle } from './titles.js';

/** Each row: every mention gives this key (the `alias_norm` of the name). */
const SAME_KEY: readonly (readonly [string, string, readonly string[]])[] = [
  [
    'Egyptian titles before a name',
    'حسن',
    [
      'حسن',
      'أستاذ حسن',
      'الأستاذ حسن',
      'أستاز حسن',
      'الاستاز حسن',
      'أ. حسن',
      'أ/حسن',
      'دكتور حسن',
      'الدكتور حسن',
      'د. حسن',
      'د/ حسن',
      'باشمهندس حسن',
      'الباشمهندس حسن',
      'بشمهندس حسن',
      'مهندس حسن',
      'م. حسن',
      'حاج حسن',
      'الحاج حسن',
      'الحج حسن',
      'عم حسن',
      'عمو حسن',
      'عمي حسن',
      'الواد حسن',
      'الأسطى حسن',
      'الاسطا حسن',
      'المعلم حسن',
      'كابتن حسن',
      'الشيخ حسن',
      'مستر حسن',
      'للأستاذ حسن',
      'الحاج دكتور حسن',
    ],
  ],
  [
    'vocatives',
    'حسن',
    ['يا حسن', 'يا أستاذ حسن', 'ياعم حسن', 'يا عم حسن', 'يسطا حسن', 'ياسطى حسن', 'يا باشمهندس حسن'],
  ],
  ['a vocative glued to a name in «ا»', 'احمد', ['أحمد', 'يا أحمد', 'ياأحمد', 'يااحمد']],
  ['titles after a name', 'حسن', ['حسن باشا', 'حسن بيه', 'حسن بك', 'حسن أفندي', 'يا حسن باشا']],
  [
    'titles of women',
    'سلوي',
    [
      'سلوى',
      'مدام سلوى',
      'المدام سلوى',
      'مادام سلوى',
      'الحاجة سلوى',
      'الحجة سلوى',
      'طنط سلوى',
      'أبلة سلوى',
      'الأستاذة سلوى',
      'الدكتورة سلوى',
      'الباشمهندسة سلوى',
      'البت سلوى',
      'الست سلوى',
      'الآنسة سلوى',
      'سلوى هانم',
      'يا مدام سلوى',
    ],
  ],
  [
    'Latin titles',
    'mona',
    [
      'Mona',
      'Dr. Mona',
      'Dr Mona',
      'dr.mona',
      'Mrs Mona',
      'Ms. Mona',
      'Madame Mona',
      'Prof. Mona',
      'Miss Mona',
    ],
  ],
  [
    'Franco titles and vocatives',
    'sayed',
    [
      'Sayed',
      'ya Sayed',
      'ya 3am Sayed',
      '3amo Sayed',
      'ostaz Sayed',
      'el ostaz Sayed',
      'elostaz Sayed',
      'el 7ag Sayed',
      'el7ag Sayed',
      'Hagg Sayed',
      'el me3alem Sayed',
      'ya osta Sayed',
      'yasta Sayed',
      'Bashmohandes Sayed',
      'Eng. Sayed',
      'Capt. Sayed',
      'Sheikh Sayed',
      'Sayed Bey',
      'Sayed Pasha',
      'Sayed Effendi',
    ],
  ],
  [
    'Latin spellings fold together',
    'mohamed',
    ['Mohamed', 'Mohammed', 'Muhammad', 'ya Mohamad', 'Dr. Mohammad'],
  ],
  ['Franco digits fold to letters', 'حasan', ['7assan', 'ya 7assan', 'el ostaz 7assan', '7asan']],
  [
    'the qualifier is not part of the name',
    'حسن',
    ['الواد حسن بتاع المخزن', 'حسن من الشركة', 'حسن اللي في المخزن'],
  ],
];

describe('normalizeMention: one key per name', () => {
  test.each(
    SAME_KEY.flatMap(([label, key, mentions]) => mentions.map((m) => [label, m, key] as const)),
  )('%s: «%s» → %s', (_label, mention, key) => {
    expect(normalizeMention(mention).key).toBe(key);
  });
});

/** Each row: the titles reported, in order, and whether the mention calls the person. */
const SIGNALS: readonly (readonly [string, readonly PersonTitle[], boolean])[] = [
  ['حسن', [], false],
  ['الواد حسن', ['boy'], false],
  ['أستاذ حسن', ['ustaz'], false],
  ['يا أستاذ حسن', ['ustaz'], true],
  ['أ. حسن', ['ustaz'], false],
  ['د/ منى', ['doctor'], false],
  ['م.كريم', ['engineer'], false],
  ['باشمهندس كريم', ['engineer'], false],
  ['الحاج دكتور حسن بيه', ['hajj', 'doctor', 'bey'], false],
  ['مدام سلوى من البنك', ['madam'], false],
  ['طنط سلوى', ['aunt'], false],
  ['البت سلوى', ['girl'], false],
  ['الست سلوى', ['sitt'], false],
  ['الآنسة سلوى', ['miss'], false],
  ['أبلة سلوى', ['abla'], false],
  ['سلوى هانم', ['hanem'], false],
  ['حسن باشا', ['pasha'], false],
  ['حسن أفندي', ['effendi'], false],
  ['ياعم حسن', ['uncle'], true],
  ['يسطا محمود', ['usta'], true],
  ['الأسطى محمود', ['usta'], false],
  ['المعلم محمود', ['moallem'], false],
  ['كابتن محمود', ['captain'], false],
  ['الشيخ محمود', ['sheikh'], false],
  ['مستر محمود', ['mister'], false],
  ['يا حسن', [], true],
  ['ياأحمد', [], true],
  ['ya Mona', [], true],
  ['ya 3am Sayed', ['uncle'], true],
  ['el 7ag Mahmoud', ['hajj'], false],
  ['Prof. Mona', ['professor'], false],
  ['Dr. Mona Hanem', ['doctor', 'hanem'], false],
  ['يا دكتور', ['doctor'], true],
  ['يا', [], true],
];

describe('normalizeMention: titles and vocative', () => {
  test.each(SIGNALS)('«%s» → %j, vocative %s', (mention, titles, vocative) => {
    const result = normalizeMention(mention);
    expect(result.titles).toEqual(titles);
    expect(result.vocative).toBe(vocative);
  });

  test('"الواد حسن" and "أستاذ حسن" share the key and differ by their titles (F2.6 AC2 signal)', () => {
    const boy = normalizeMention('الواد حسن بتاع المخزن');
    const ustaz = normalizeMention('أستاذ حسن');
    expect(boy.key).toBe(ustaz.key);
    expect(boy.titles).toEqual(['boy']);
    expect(ustaz.titles).toEqual(['ustaz']);
    expect(boy.qualifier).toBe('المخزن');
  });

  test('a mention that is only a title keeps it as its name', () => {
    expect(normalizeMention('يا دكتور')).toMatchObject({
      name: 'دكتور',
      key: 'دكتور',
      keys: ['دكتور'],
    });
    expect(normalizeMention('الحاج')).toMatchObject({
      name: 'الحاج',
      key: 'الحاج',
      titles: ['hajj'],
    });
    expect(normalizeMention('الواد')).toMatchObject({ key: 'الواد', titles: ['boy'] });
  });

  test('a lone vocative or an empty mention names no one', () => {
    for (const mention of ['', '  ', 'يا', 'ya']) {
      expect(normalizeMention(mention)).toMatchObject({ name: '', key: '', bareKey: '', keys: [] });
    }
  });
});

/** Each row: mention → [key, bareKey]. «ال» is written the same before sun and moon letters; Latin assimilates it. */
const ARTICLES: readonly (readonly [string, string, string])[] = [
  // Arabic, sun letters
  ['الشيف', 'الشيف', 'شيف'],
  ['السيد', 'السيد', 'سيد'],
  ['النور', 'النور', 'نور'],
  ['الطحان', 'الطحان', 'طحان'],
  ['الزيات', 'الزيات', 'زيات'],
  ['الدسوقي', 'الدسوقي', 'دسوقي'],
  ['الرفاعي', 'الرفاعي', 'رفاعي'],
  // Arabic, moon letters
  ['المنيو', 'المنيو', 'منيو'],
  ['القاضي', 'القاضي', 'قاضي'],
  ['الجمال', 'الجمال', 'جمال'],
  ['الكومي', 'الكومي', 'كومي'],
  ['البنا', 'البنا', 'بنا'],
  ['الحسيني محمود', 'الحسيني محمود', 'حسيني محمود'],
  // with a title or vocative before it
  ['يا أستاذ السيد', 'السيد', 'سيد'],
  ['الحاج السيد', 'السيد', 'سيد'],
  // Latin, the article as a word
  ['el Sayed', 'elsayed', 'sayed'],
  ['El-Sayed', 'elsayed', 'sayed'],
  ['al-Nour', 'elnor', 'nor'],
  ['el Menu', 'elmeno', 'meno'],
  ['el Kady', 'elkadi', 'kadi'],
  ['Dr. el Gamal', 'elgamal', 'gamal'],
  // Latin, the article assimilated to a sun letter
  ['es-Sayed', 'es sayed', 'sayed'],
  ['esh-Sherif', 'esh sherif', 'sherif'],
  ['en-Nour', 'en nor', 'nor'],
  ['er-Rahman', 'er rahman', 'rahman'],
  ['ez-Zamalek', 'ez zamalek', 'zamalek'],
  ['ed-Dessouky', 'ed desoki', 'desoki'],
  ['et-Tahan', 'et tahan', 'tahan'],
  ['an-Nour', 'an nor', 'nor'],
];

describe('normalizeMention: the article', () => {
  test.each(ARTICLES)('«%s» → %s, bare %s', (mention, key, bareKey) => {
    const result = normalizeMention(mention);
    expect(result.key).toBe(key);
    expect(result.bareKey).toBe(bareKey);
    expect(result.keys).toEqual([key, bareKey]);
  });

  test('only the first word loses its article', () => {
    expect(normalizeMention('محمد السيد').bareKey).toBe('محمد السيد');
    expect(normalizeMention('Salah el Din').bareKey).toBe('sala eldin');
    expect(normalizeMention('نور الدين').bareKey).toBe('نور الدين');
  });
});

/** Real names that look like a title, a vocative or an article: the key and the bare key keep them whole. */
const NOT_STRIPPED: readonly (readonly [string, string])[] = [
  ['ياسر', 'ياسر'],
  ['ياسمين', 'ياسمين'],
  ['يارا', 'يارا'],
  ['ياسين', 'ياسين'],
  ['ياقوت', 'ياقوت'],
  ['إلهام', 'الهام'],
  ['ألفت', 'الفت'],
  ['إلياس', 'الياس'],
  ['أليسا', 'اليسا'],
  ['ألطاف', 'الطاف'],
  ['الماظ', 'الماظ'],
  ['عمر', 'عمر'],
  ['عمرو', 'عمرو'],
  ['حجازي', 'حجازي'],
  ['شيخون', 'شيخون'],
  ['ستيتة', 'ستيته'],
  ['دكروري', 'دكروري'],
  ['مدحت', 'مدحت'],
  ['حسن الشيخ', 'حسن الشيخ'],
  ['محمد الحاج', 'محمد الحاج'],
  ['أحمد بيه', 'احمد'],
  ['بيه', 'بيه'],
  ['الله', 'الله'],
  ['عبد الله', 'عبدالله'],
  ['أبو علي', 'ابو علي'],
  ['أبوعلي', 'ابو علي'],
  ['أم يوسف', 'ام يوسف'],
  ['Abu Ali', 'abo ali'],
  ['Om Youssef', 'om yosef'],
  ['Yasser', 'yaser'],
  ['Yasmine', 'yasmin'],
  ['Essam', 'esam'],
  ['Ezzat', 'ezat'],
  ['Elham', 'elham'],
  ['Alaa', 'ala'],
  ['Ali', 'ali'],
  ['Hagar', 'hagar'],
  ['Amr', 'amr'],
  ['Al Pacino', 'elpacino'],
  ['Ed Davis', 'ed davis'],
  ['En Nour', 'en nor'],
  ['es Sayed', 'es sayed'],
  ['al nour', 'elnor'],
];

describe('normalizeMention: real names are not over-stripped', () => {
  test.each(NOT_STRIPPED)('«%s» → %s', (mention, key) => {
    const result = normalizeMention(mention);
    expect(result.key).toBe(key);
    expect(result.bareKey).toBe(key);
    expect(result.titles).toEqual(mention === 'أحمد بيه' ? ['bey'] : []);
    expect(result.vocative).toBe(false);
  });
});

/** Each row: mention → [name as typed, qualifier]. */
const QUALIFIED: readonly (readonly [string, string, string | null])[] = [
  ['الواد حسن بتاع المخزن', 'حسن', 'المخزن'],
  ['مدام سلوى من البنك', 'سلوى', 'البنك'],
  ['حسن اللي في الشركة', 'حسن', 'في الشركه'],
  ['حسن بتاعة المحل', 'حسن', 'المحل'],
  ['الحاج حسن بتوع النقل', 'حسن', 'النقل'],
  ['حسن بتاعنا', 'حسن', null],
  ['Hassan bta3 el makhzan', 'Hassan', 'el makhzan'],
  ['Salwa from the bank', 'Salwa', 'the bank'],
  ['Salwa men el bank', 'Salwa', 'el bank'],
  ['من', 'من', null],
  ['حسن', 'حسن', null],
];

describe('normalizeMention: qualifier', () => {
  test.each(QUALIFIED)('«%s» → name %s, qualifier %s', (mention, name, qualifier) => {
    const result = normalizeMention(mention);
    expect(result.name).toBe(name);
    expect(result.qualifier).toBe(qualifier);
  });
});

describe('normalizeMention: script', () => {
  test.each([
    ['يا أستاذ حسن', 'arab'],
    ['ya 7assan', 'franco'],
    ['ya ostaz Hassan', 'latn'],
    ['Dr. Mona من البنك', 'latn'],
  ] as const)('«%s» → %s', (mention, script) => {
    expect(normalizeMention(mention).script).toBe(script);
  });
});

const EVERY_MENTION = [
  ...SAME_KEY.flatMap(([, , mentions]) => mentions),
  ...SIGNALS.map(([mention]) => mention),
  ...ARTICLES.map(([mention]) => mention),
  ...NOT_STRIPPED.map(([mention]) => mention),
  ...QUALIFIED.map(([mention]) => mention),
];

describe('normalizeMention: stable', () => {
  test.each(EVERY_MENTION)('«%s» is idempotent', (mention) => {
    const result = normalizeMention(mention);
    // The name normalizes to itself, and the keys are fixed points.
    expect(normalizeMention(result.name).key).toBe(result.key);
    expect(normalizeMention(result.key).key).toBe(result.key);
    expect(normalizeMention(result.bareKey).bareKey).toBe(result.bareKey);
    // A key is the alias_norm of the name: mentions and stored aliases compare the same way.
    expect(result.key).toBe(normalizePersonName(result.name));
  });

  test('a name without titles gives normalizePersonName exactly', () => {
    for (const name of [
      'حسن',
      'Mohammed',
      '7assan',
      'أبو علي',
      'عبد الرحمن',
      'Abdel Rahman',
      'Salah el Din',
    ]) {
      expect(normalizeMention(name).key).toBe(normalizePersonName(name));
    }
  });
});

describe('withoutArticle', () => {
  test.each([
    ['الشيف', 'شيف'],
    ['المنيو', 'منيو'],
    ['السيد', 'سيد'],
    ['القمر', 'قمر'],
    ['شيف', 'شيف'],
    ['الله', 'الله'],
    ['اللي', 'اللي'],
    ['الست', 'الست'],
    ['الفت', 'الفت'],
    ['الهام', 'الهام'],
    ['الياس', 'الياس'],
    ['الالفي', 'الالفي'],
    ['ال', 'ال'],
    ['', ''],
  ])('«%s» → «%s»', (word, expected) => {
    expect(withoutArticle(word)).toBe(expected);
    expect(withoutArticle(withoutArticle(word))).toBe(expected);
  });
});
