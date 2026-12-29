// SPDX-License-Identifier: AGPL-3.0-only
// `eg-spelling-variants` (03-ai §6.3): the one versioned list of Egyptian spelling families («عايز/عاوز», «كده/كدا»,
// «تلاتة/ثلاثة/3»), shared by the eval metrics (CER/WER/CS-WER, keyterm recall), the F2.2 normalizer and the date
// lexicon (T2.4-07), so scoring and production fold the same way. This file is the data; `createSpellingFold` of
// `core` folds with it. The canonical spelling is the one `tools/evals/ANNOTATION.md` mandates.
import type { SpellingFamily } from '@dawwen/core';

/**
 * Bump it whenever a family or a spelling changes: the eval baselines are re-scored and every report prints it.
 * The test keeps a digest of the table per version, so a change without a bump fails.
 */
export const EG_SPELLING_VARIANTS_VERSION = 2;

const family = (canonical: string, ...variants: string[]): SpellingFamily => ({
  canonical,
  variants,
});

/**
 * The families. `normalizeArabic` runs before the table (ة → ه, أ إ آ → ا, ى → ي, Western digits), so pairs that differ
 * only there («بكرة/بكره», «إيه/ايه», «دي/دى») fold without an entry; they are listed anyway, as the spec names them.
 */
export const EG_SPELLING_VARIANTS: readonly SpellingFamily[] = [
  // Words (03-ai §6.3)
  family('عايز', 'عاوز', 'عايزه', 'عاوزه', 'عايزة', 'عاوزة'),
  family('عايزين', 'عاوزين'),
  family('ده', 'دا', 'داه'),
  family('دي', 'دى'),
  family('إيه', 'ايه', 'أيه'),
  family('كده', 'كدا', 'كدة'),
  family('إزاي', 'ازاي', 'ازاى', 'إزاى', 'ازّاي'),
  family('دلوقتي', 'دلوقت', 'دلوقتى', 'دالوقتي'),
  family('بكرة', 'بكره', 'بكرا'),
  family('ليه', 'لية', 'ليى'),
  family('مش', 'موش', 'مِش'),
  family('فين', 'فينن', 'فيين'),
  family('النهارده', 'النهاردة', 'انهارده', 'النهارد'),
  family('امبارح', 'إمبارح', 'مبارح', 'امبارحه'),
  family('الضهر', 'الظهر'),
  family('العشا', 'العشاء', 'العشى'),
  family('بالليل', 'بليل', 'باليل'),
  family('الجاي', 'الجاى'),
  family('الجاية', 'الجايه'),
  family('لحد', 'لحدّ'),
  family('الأسبوع', 'الاسبوع', 'الإسبوع', 'الاسبوغ'),
  // The colloquial weekdays only: «الأحد», «الأربعاء», «الثلاثاء», «الاثنين» name the day alone, while «الحد» is also
  // «the limit» and «الاتنين» «both», so the formal spellings stay apart (the date lexicon reads them as strong).
  family('الأربع', 'الاربع'),
  family('الاتنين', 'الإتنين'),
  // Number words and digits: «تلاتة/ثلاثة/تلاته/٣/3» are one token. Left out because they are also other words:
  // «ست» (lady), «سبع» (lion), «وحده» (alone), «وحدة» (unit), «تنين» (dragon).
  family('0', 'صفر', 'زيرو'),
  family('1', 'واحد', 'واحدة'),
  family('2', 'اتنين', 'اثنين', 'إتنين'),
  family('3', 'تلاتة', 'ثلاثة', 'تلاته', 'تلات', 'ثلاث'),
  family('4', 'أربعة', 'اربعة', 'اربعه', 'أربع', 'اربع'),
  family('5', 'خمسة', 'خمسه', 'خمس'),
  family('6', 'ستة', 'سته'),
  family('7', 'سبعة', 'سبعه'),
  family('8', 'تمانية', 'تمانيه', 'ثمانية', 'ثمانيه', 'تمنية'),
  family('9', 'تسعة', 'تسعه', 'تسع'),
  family('10', 'عشرة', 'عشره', 'عشر'),
  family('11', 'حداشر', 'احداشر', 'إحداشر', 'حداشار'),
  family('12', 'اتناشر', 'اثناشر', 'إتناشر'),
  family('13', 'تلتاشر', 'ثلتاشر'),
  family('14', 'اربعتاشر', 'أربعتاشر', 'أربعطاشر'),
  family('15', 'خمستاشر', 'خمسطاشر'),
  family('16', 'ستاشر', 'سطاشر'),
  family('17', 'سبعتاشر', 'سبعطاشر'),
  family('18', 'تمنتاشر', 'طمنطاشر', 'تمنطاشر'),
  family('19', 'تسعتاشر', 'تسعطاشر'),
  family('20', 'عشرين'),
  family('30', 'تلاتين', 'ثلاثين'),
];
