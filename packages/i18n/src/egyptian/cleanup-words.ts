// SPDX-License-Identifier: AGPL-3.0-only
// Words the meaning guard (E2 F2.2 Behavior 4, T2.2-05) needs beside the negation list: the fillers `text.cleanup` may
// remove (Behavior 3, the same list as prompt v1), and number words that the `eg-spelling-variants` table does not
// already fold to digits.

/** Fillers (Behavior 3): one word each, compared after `normalizeArabic`. «يا عم» is two words. */
export const CLEANUP_FILLERS: readonly string[] = [
  'آآ',
  'آ',
  'اا',
  'ااه',
  'امم',
  'اممم',
  'ممم',
  'يعني',
  'إيه',
  'بص',
  'طب',
  'هو',
  'يا',
  'عم',
  'uh',
  'um',
  'umm',
  'hmm',
];

/**
 * Number words that are not in the spelling table (which folds «تلاتة», «اتنين», «عشرين» to digits): tens, hundreds,
 * thousands and fractions. Fractions count, since «الساعة 5 ونص» and «الساعة 5» are not the same time.
 */
export const NUMBER_WORDS: readonly string[] = [
  'أربعين',
  'اربعين',
  'خمسين',
  'ستين',
  'سبعين',
  'تمانين',
  'ثمانين',
  'تسعين',
  'مية',
  'مائة',
  'ميت',
  'ميتين',
  'تلتمية',
  'ربعمية',
  'خمسمية',
  'ألف',
  'الف',
  'ألفين',
  'الفين',
  'آلاف',
  'الاف',
  'مليون',
  'مليونين',
  'ملايين',
  'مليار',
  'نص',
  'ربع',
  'تلت',
  'تلتين',
];
