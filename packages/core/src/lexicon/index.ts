// SPDX-License-Identifier: AGPL-3.0-only
// Egyptian words as data, without the rules that use them: `time` (F2.4) and `text/normalizeArabic` (SPIKE-08) do.
// It is in core, not in packages/i18n, because core imports no other package.
import { z } from 'zod';

const ARABIC = /^[\p{Script=Arabic}\p{M} ]+$/u;
/** The first form is the usual one. Spellings differ a lot, so compare after normalizing both sides. */
const formsSchema = z.array(z.string().regex(ARABIC)).min(1);

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export const PRAYERS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
/**
 * Some phrases contain others, such as «بعد الضهر» and «الضهر»: match the longest one first.
 * The parts of the day of rule R02 in F2.4, which gives their clock times.
 */
export const DAY_PARTS = [
  'early_morning',
  'morning',
  'noon',
  'afternoon',
  'asr',
  'after_asr',
  'sunset',
  'after_sunset',
  'evening',
  'night',
  'late_night',
  'midnight',
] as const;

export const lexiconSchema = z.strictObject({
  weekdays: z.record(z.enum(WEEKDAYS), formsSchema),
  prayers: z.record(z.enum(PRAYERS), formsSchema),
  dayParts: z.record(z.enum(DAY_PARTS), formsSchema),
  /** Digits that stand for Arabic letters in Franco-Arabic, most likely letter first. */
  francoDigits: z.record(z.string().regex(/^[2-9]'?$/), z.array(z.string().regex(ARABIC)).min(1)),
});

export type Lexicon = z.infer<typeof lexiconSchema>;

export const EGYPTIAN_LEXICON: Lexicon = {
  weekdays: {
    sun: ['الحد', 'الأحد'],
    mon: ['الاتنين', 'الاثنين', 'الإثنين'],
    tue: ['التلات', 'الثلاثاء', 'التلاتاء'],
    wed: ['الأربع', 'الأربعاء'],
    thu: ['الخميس'],
    fri: ['الجمعة'],
    sat: ['السبت'],
  },
  prayers: {
    fajr: ['الفجر'],
    sunrise: ['الشروق'],
    dhuhr: ['الضهر', 'الظهر'],
    asr: ['العصر'],
    maghrib: ['المغرب'],
    isha: ['العشا', 'العشاء'],
  },
  dayParts: {
    early_morning: ['الصبح بدري', 'بدري الصبح'],
    morning: ['الصبح', 'الصباح'],
    noon: ['الضهر', 'الظهر'],
    afternoon: ['بعد الضهر', 'بعد الظهر'],
    asr: ['العصر'],
    after_asr: ['بعد العصر'],
    sunset: ['المغرب'],
    after_sunset: ['بعد المغرب'],
    evening: ['العشا', 'العشاء'],
    night: ['بالليل', 'بليل', 'الليل'],
    late_night: ['آخر الليل'],
    midnight: ['نص الليل', 'منتصف الليل'],
  },
  francoDigits: {
    '2': ['ء', 'أ', 'ق'],
    '3': ['ع'],
    "3'": ['غ'],
    '4': ['ش'],
    '5': ['خ'],
    '6': ['ط'],
    '7': ['ح'],
    "7'": ['خ'],
    '8': ['ق', 'غ'],
    '9': ['ص', 'ق'],
    "9'": ['ض'],
  },
};
