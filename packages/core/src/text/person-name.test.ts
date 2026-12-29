// SPDX-License-Identifier: AGPL-3.0-only
// The name normalization table of F4.4 "Tests" (≥ 50 variants incl. honorifics, kunya, Franco, transliterations).
// Each row is one name: every variant must give the same matching form.
import { expect, test } from 'vitest';
import { normalizeArabic } from './normalize.js';
import { kunyaOf, normalizePersonName } from './person-name.js';

const SAME_NAME: readonly (readonly [string, string, readonly string[]])[] = [
  // Arabic fold (F4.1) and honorifics, which are stripped for matching only.
  ['harakat, tatweel and spaces', 'حسن', ['حسن', 'حَسَن', 'حســن', '  حسن ', 'حسن\u00A0']],
  [
    'Arabic titles before the name',
    'حسن',
    [
      'أستاذ حسن',
      'الأستاذ حسن',
      'أ. حسن',
      'أ.حسن',
      'أ/ حسن',
      'دكتور حسن',
      'الدكتور حسن',
      'د. حسن',
      'د/حسن',
      'م. حسن',
      'م/ حسن',
      'مهندس حسن',
      'المهندس حسن',
      'باشمهندس حسن',
      'بشمهندس حسن',
      'حاج حسن',
      'الحاج حسن',
      'الحج حسن',
      'عم حسن',
      'الواد حسن',
      'الأسطى حسن',
      'المعلم حسن',
      'كابتن حسن',
      'الشيخ حسن',
      'مستر حسن',
      'يا حسن',
      'يا أستاذ حسن',
      'الحاج دكتور حسن',
    ],
  ],
  [
    'Arabic titles after the name',
    'حسن',
    ['حسن باشا', 'حسن بيه', 'حسن بك', 'حسن افندي', 'الحاج حسن بيه'],
  ],
  [
    'titles of women',
    'سلوي',
    [
      'سلوى',
      'مدام سلوى',
      'المدام سلوى',
      'الحاجة سلوى',
      'حجة سلوى',
      'طنط سلوى',
      'أبلة سلوى',
      'سلوى هانم',
      'البت سلوى',
    ],
  ],
  [
    'a woman doctor and engineer',
    'مني',
    ['دكتورة منى', 'د/ منى', 'مهندسة منى', 'الأستاذة منى', 'آنسة منى', 'ست منى'],
  ],
  [
    'Latin titles',
    'ahmed',
    [
      'Ahmed',
      'Mr Ahmed',
      'Mr. Ahmed',
      'Dr. Ahmed',
      'Dr.Ahmed',
      'Eng. Ahmed',
      'Eng Ahmed',
      'Prof. Ahmed',
      'Captain Ahmed',
    ],
  ],
  [
    'Franco titles',
    'hasan',
    [
      'Hassan',
      '3am Hassan',
      'Ostaz Hassan',
      'Hag Hassan',
      'Hassan Basha',
      'Hassan Bey',
      'ya Hassan',
    ],
  ],
  // The kunya is a name of its own (F4.4 Behavior 2): kept, and spelled one way.
  [
    'a father kunya',
    'ابو علي',
    ['أبو علي', 'ابو علي', 'أبوعلي', 'أبو عليّ', 'الحاج أبو علي', 'المعلم أبو علي'],
  ],
  ['a mother kunya', 'ام يوسف', ['أم يوسف', 'ام يوسف', 'الحاجة أم يوسف', 'طنط أم يوسف']],
  ['a Latin father kunya', 'abo ali', ['Abu Ali', 'Abo Ali', 'Abou Ali', 'abu aly']],
  ['a Latin mother kunya', 'om yosef', ['Om Youssef', 'Umm Yusuf', 'Oum Youssef', 'Omm Yousef']],
  // Franco digits (2→ء, 3→ع, 5→خ, 7→ح, 8→غ, 9→ق, 3'→غ, 7'→خ).
  ['7 is ح', 'حasan', ['7assan', '7asan', '7ASSAN', 'Ostaz 7assan']],
  ['3 is ع', 'عali', ['3ali', '3aly', '3alli', 'Ostaz 3ali']],
  ['5 is خ', 'خaled', ['5aled', '5aaled', '5alled']],
  ["8 is غ, like 3'", 'غada', ['8ada', "3'ada"]],
  ['9 is ق', 'قasem', ['9asem', '9assem']],
  ['2 is a hamza, which the fold drops', 'rafat', ['Ra2fat', 'Raafat', 'Rafat']],
  ["5 and 7' are both خ", 'خairi', ['5airy', "7'airy"]],
  // Latin transliteration variants.
  [
    'Mohamed',
    'mohamed',
    [
      'Mohamed',
      'Mohammed',
      'Muhammad',
      'Mohamad',
      'Mohammad',
      'Muhammed',
      'MOHAMED',
      'Mouhamed',
      'Eng. Mohammed',
    ],
  ],
  ['Ahmed', 'ahmed', ['Ahmed', 'Ahmad']],
  ['Mahmoud', 'mahmod', ['Mahmoud', 'Mahmood', 'Mahmud']],
  ['Mostafa', 'mostafa', ['Mostafa', 'Mustafa', 'Moustafa', 'Mostapha', 'Mustapha']],
  ['Hussein', 'hosein', ['Hussein', 'Hussain', 'Husayn', 'Hossein', 'Hosein', 'Hussien']],
  ['Hassan', 'hasan', ['Hassan', 'Hasan', 'HASSAN']],
  ['Youssef', 'yosef', ['Youssef', 'Yousef', 'Yusuf', 'Yousif', 'Yossef']],
  ['Khaled', 'khaled', ['Khaled', 'Khalid']],
  ['Tarek', 'tarek', ['Tarek', 'Tariq', 'Tarik', 'Tareq']],
  ['Amr', 'amr', ['Amr', 'Amro', 'Amru']],
  ['Ali', 'ali', ['Ali', 'Aly']],
  ['Omar', 'omar', ['Omar', 'Umar']],
  ['Osama', 'osama', ['Osama', 'Usama', 'Ossama']],
  ['Ibrahim', 'ibrahim', ['Ibrahim', 'Ebrahim', 'Ibraheem']],
  ['Hesham', 'hesham', ['Hesham', 'Hisham']],
  ['Essam', 'esam', ['Essam', 'Esam', 'Issam']],
  ['Sherif', 'sherif', ['Sherif', 'Sharif', 'Cherif']],
  ['Karim', 'karim', ['Karim', 'Kareem']],
  ['Walid', 'walid', ['Walid', 'Waleed']],
  ['Gamal (Egyptian g)', 'gamal', ['Gamal', 'Jamal']],
  ['Magdy', 'magdi', ['Magdy', 'Magdi', 'Majdi']],
  ['Yehia', 'yehia', ['Yehia', 'Yahia', 'Yahya']],
  ['Fatma', 'fatma', ['Fatma', 'Fatima', 'Fatmah']],
  ['Aisha', 'aisha', ['Aisha', 'Aysha', 'Aicha']],
  ['Mariam', 'mariam', ['Mariam', 'Maryam', 'Mariem']],
  ['Zeinab', 'zeinab', ['Zeinab', 'Zainab', 'Zaynab']],
  ['Nour', 'nor', ['Nour', 'Noor', 'Nur']],
  ['Hoda', 'hoda', ['Hoda', 'Huda']],
  ['Yasmin', 'yasmin', ['Yasmin', 'Yasmine', 'Yasmeen']],
  ['Sarah', 'sara', ['Sara', 'Sarah']],
  // "Abd el-…" names and the article.
  [
    'Abdelrahman',
    'abdelrahman',
    [
      'Abdelrahman',
      'Abd El-Rahman',
      'Abd el Rahman',
      'Abdel Rahman',
      'Abdulrahman',
      'Abd al-Rahman',
      'Abdurrahman',
      'Abd Al Rahman',
    ],
  ],
  ['Abdallah', 'abdela', ['Abdallah', 'Abdullah', 'Abdalla', 'Abdulla']],
  ['عبد الرحمن', 'عبدالرحمن', ['عبد الرحمن', 'عبدالرحمن', 'عبد الرّحمن']],
  ['El Sayed', 'elsayed', ['El Sayed', 'El-Sayed', 'Elsayed', 'Al Sayed', 'el sayyed']],
  // Full names: every word folds on its own.
  [
    'a full Latin name',
    'mohamed ahmed hasan',
    ['Mohamed Ahmed Hassan', 'Mohammed Ahmad Hasan', 'Dr. Muhammad Ahmed Hassan'],
  ],
  ['a full Arabic name', 'محمد احمد', ['محمد أحمد', 'م. محمد احمد', 'الحاج محمد أحمد بيه']],
  [
    'punctuation is not a name',
    'حسن المخزن',
    ['حسن (المخزن)', 'حسن - المخزن', 'حسن، المخزن', '"حسن" المخزن'],
  ],
];

test.each(SAME_NAME)('[F4.4] %s: one matching form', (_label, expected, variants) => {
  for (const variant of variants) {
    expect(normalizePersonName(variant), variant).toBe(expected);
  }
});

test('[F4.4] the table has at least 50 variants (F4.4 "Tests")', () => {
  expect(
    SAME_NAME.reduce((sum, [, , variants]) => sum + variants.length, 0),
  ).toBeGreaterThanOrEqual(50);
});

test('[F4.4-AC1] "حسن", "حَسَن", "الواد حسن", "Hassan" and "7assan" each give a stable form for their alias', () => {
  // The aliases are separate rows; the lookup of each spelling gives the same form as the alias of that spelling.
  expect(normalizePersonName('حَسَن')).toBe(normalizePersonName('حسن'));
  expect(normalizePersonName('الواد حسن')).toBe(normalizePersonName('حسن'));
  expect(normalizePersonName('hassan')).toBe(normalizePersonName('Hassan'));
  expect(normalizePersonName('7asan')).toBe(normalizePersonName('7assan'));
});

test.each([
  ['حسن', 'حسين'],
  ['Hassan', 'Hussein'],
  ['Hassan', 'Hosny'],
  ['Amr', 'Omar'],
  ['Ali', 'Alaa'],
  ['Ahmed', 'Mahmoud'],
  ['عمرو', 'عمر'],
  ['ابو علي', 'علي'],
  ['ام يوسف', 'يوسف'],
  ['Abu Ali', 'Ali'],
  ['محمد احمد', 'احمد محمد'],
  ['Studio 54', 'Studio 55'],
])('[F4.4] different names stay different: %s ≠ %s', (one, other) => {
  expect(normalizePersonName(one)).not.toBe(normalizePersonName(other));
});

test('[F4.4] a word that only looks like a title is part of the name', () => {
  expect(normalizePersonName('عمرو دياب')).toBe('عمرو دياب');
  expect(normalizePersonName('مدحت')).toBe('مدحت');
  expect(normalizePersonName('Drew')).toBe('drew');
  expect(normalizePersonName('Marwa')).toBe('marwa');
  // A single letter without its dot or slash is not an abbreviation.
  expect(normalizePersonName('م حسن')).toBe('م حسن');
});

test('[F4.4] a name that is only titles stays itself', () => {
  expect(normalizePersonName('الدكتور')).toBe('الدكتور');
  expect(normalizePersonName('الحاج')).toBe('الحاج');
  expect(normalizePersonName('Dr.')).toBe('dr');
  // Leading titles go first, so the last word stays.
  expect(normalizePersonName('أستاذ باشا')).toBe('باشا');
});

test('[F4.4] an empty name gives an empty form', () => {
  expect(normalizePersonName('')).toBe('');
  expect(normalizePersonName('   ')).toBe('');
  expect(normalizePersonName('...')).toBe('');
});

test('[F4.4] Arabic text folds exactly as normalizeArabic does (no second fold of the rules)', () => {
  for (const name of ['مؤمن', 'إسراء', 'آية', 'هدى', 'رحمة', 'عائشة']) {
    expect(normalizePersonName(name)).toBe(normalizeArabic(name));
  }
  expect(normalizePersonName('٣٠ حسن')).toBe('30 حسن');
});

test('[F4.4] Latin marks go and the form is lower case', () => {
  expect(normalizePersonName('Mostafá')).toBe('mostafa');
  expect(normalizePersonName('ZEINAB')).toBe('zeinab');
});

test('[F4.4] the form is stable: normalizing it again changes nothing', () => {
  for (const [, , variants] of SAME_NAME) {
    for (const variant of variants) {
      const once = normalizePersonName(variant);
      // Franco forms mix Arabic letters into a Latin word, which a second pass leaves alone too.
      expect(normalizePersonName(once), variant).toBe(once);
    }
  }
});

test.each([
  ['أبو علي', 'أبو علي'],
  ['الحاج حسن أبو علي', 'أبو علي'],
  ['أم يوسف', 'أم يوسف'],
  ['الحاجة أم يوسف', 'أم يوسف'],
  ['أبوعلي', 'أبوعلي'],
  ['محمد أبو تريكة', 'أبو تريكة'],
  ['Abu Ali', 'Abu Ali'],
  ['Hassan Abo Ali', 'Abo Ali'],
  ['Om Youssef', 'Om Youssef'],
  ['Umm Yusuf', 'Umm Yusuf'],
])('[F4.4] the kunya of %s is %s, for its own alias', (name, kunya) => {
  expect(kunyaOf(name)).toBe(kunya);
});

test.each(['حسن', 'Hassan', 'أبو', 'أم', 'الحاج أبو', 'Mohamed Ahmed', 'أبو الحاج', ''])(
  '[F4.4] %s has no kunya',
  (name) => {
    expect(kunyaOf(name)).toBeNull();
  },
);
