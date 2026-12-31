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

/**
 * Words that mark a self-correction: the speaker drops what came before and keeps what comes after ("بكرة… لا بعد
 * بكرة", "حسن… قصدي حسين"). The meaning guard accepts a `self_correction` replacement only when one of them stands
 * inside its raw side, between the dropped word and the one that replaces it.
 */
export const SELF_CORRECTION_MARKERS: readonly string[] = [
  'لا',
  'لأ',
  'قصدي',
  'أقصد',
  'اقصد',
  'آسف',
  'اسف',
  'سوري',
  'la2',
  'la',
  '2asdi',
  '2asdy',
  'a2sad',
  'sorry',
];

/**
 * Date-lexicon entries (`DATE_LEXICON` ids) that say the same thing in another form: «يوم السبت», «السبت» and «سبت» are
 * one day. The meaning guard keys a time word by its entry, through this map, so «مارس» → «ابريل» or «أسبوعين» →
 * «الأسبوع» is a loss while «يوم السبت» → «السبت» is not. Only the forms listed here are equal.
 */
export const TIME_WORD_EQUIVALENTS: Readonly<Record<string, string>> = {
  weekday_sat_bare: 'weekday_sat',
  weekday_sat_day: 'weekday_sat',
  weekday_sun_colloquial: 'weekday_sun',
  weekday_sun_bare: 'weekday_sun',
  weekday_sun_day: 'weekday_sun',
  weekday_mon_colloquial: 'weekday_mon',
  weekday_mon_day: 'weekday_mon',
  weekday_tue_colloquial: 'weekday_tue',
  weekday_tue_day: 'weekday_tue',
  weekday_wed_colloquial: 'weekday_wed',
  weekday_wed_day: 'weekday_wed',
  weekday_thu_bare: 'weekday_thu',
  weekday_thu_day: 'weekday_thu',
  weekday_fri_bare: 'weekday_fri',
  weekday_fri_day: 'weekday_fri',
  month_05_en: 'month_05',
  soon_weak: 'soon',
};
