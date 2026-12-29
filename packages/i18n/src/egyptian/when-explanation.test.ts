// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createI18n } from '../translate.js';
import {
  explainWhen,
  type WhenExplanation,
  whenOptionLabel,
  whenQuestion,
} from './when-explanation.js';

const ar = createI18n({ locale: 'ar' });
const en = createI18n({ locale: 'en' });

describe('date explanation templates (F2.4 Behavior 2, F2.7)', () => {
  test.each<[WhenExplanation, string, string]>([
    [
      { kind: 'plain', phrase: 'آخر الأسبوع', date: 'الجمعة 25' },
      'الميعاد: «آخر الأسبوع» = الجمعة 25',
      'Date: “آخر الأسبوع” = الجمعة 25',
    ],
    [
      { kind: 'rollover_tomorrow', phrase: 'بكرة', date: 'الخميس' },
      'الميعاد: «بكرة» = الخميس، عشان لسه قبل الفجر',
      'Date: “بكرة” = الخميس, because it is still before Fajr',
    ],
    [
      { kind: 'rollover_today', phrase: 'النهارده', date: '4:50 ص' },
      'الميعاد: «النهارده» = لحد الفجر (4:50 ص)، عشان النهار لسه ماطلعش',
      'Date: “النهارده” = until Fajr (4:50 ص), because the day has not started yet',
    ],
    [
      { kind: 'before', phrase: 'قبل الخميس', date: 'الأربع' },
      'الميعاد: «قبل الخميس» = لحد الأربع',
      'Date: “قبل الخميس” = by the end of الأربع',
    ],
    [
      { kind: 'by', phrase: 'لحد الخميس', date: 'الخميس' },
      'الميعاد: «لحد الخميس» = الخميس بالكتير',
      'Date: “لحد الخميس” = الخميس at the latest',
    ],
    [
      { kind: 'window', phrase: 'بعد الضهر', time: '12:28 م', from: '11:58 ص', to: '3:15 م' },
      'الميعاد: «بعد الضهر» = 12:28 م، ما بين 11:58 ص و3:15 م',
      'Date: “بعد الضهر” = 12:28 م, between 11:58 ص and 3:15 م',
    ],
    [
      { kind: 'week_end', phrase: 'آخر الأسبوع', date: 'الجمعة' },
      'الميعاد: «آخر الأسبوع» = الجمعة، آخر يوم شغل في الأسبوع',
      'Date: “آخر الأسبوع” = الجمعة, the last workday of the week',
    ],
    [
      { kind: 'week_start', phrase: 'أول الأسبوع الجاي', date: 'السبت' },
      'الميعاد: «أول الأسبوع الجاي» = السبت، أول يوم شغل في الأسبوع',
      'Date: “أول الأسبوع الجاي” = السبت, the first workday of the week',
    ],
    [
      { kind: 'not_workday', phrase: 'الجمعة', date: 'الجمعة 25', weekday: 'جمعة' },
      'الميعاد: «الجمعة» = الجمعة 25، وده يوم جمعة ومش من أيام الشغل',
      'Date: “الجمعة” = الجمعة 25, a جمعة, which is not a workday',
    ],
    [
      { kind: 'fuzzy', phrase: 'في أقرب وقت' },
      'الميعاد: «في أقرب وقت» = من غير ميعاد محدد',
      'Date: “في أقرب وقت” = no set date',
    ],
    [
      { kind: 'holiday_unconfirmed' },
      'حسب القايمة — ممكن تتغيّر بقرار',
      'By the holiday list — a decree may move it',
    ],
    [
      { kind: 'dst', time: '12:00 ص', shift: 'skipped' },
      '12:00 ص، عشان الساعة اتقدمت اليوم ده',
      '12:00 ص, because the clocks went forward that day',
    ],
    [
      { kind: 'dst', time: '11:30 م', shift: 'repeated' },
      '11:30 م، أول مرة، عشان الساعة اترجعت اليوم ده',
      '11:30 م, the first one, because the clocks went back that day',
    ],
  ])('%o', (explanation, arabic, english) => {
    expect(explainWhen(ar, explanation)).toBe(arabic);
    expect(explainWhen(en, explanation)).toBe(english);
  });

  test('[D-101] the unconfirmed-calendar line uses the gendered form when set, neutral wording when unset', () => {
    const ramadan: WhenExplanation = { kind: 'calendar_unconfirmed', event: 'ramadan' };
    const eid: WhenExplanation = { kind: 'calendar_unconfirmed', event: 'eid' };
    expect(explainWhen(createI18n({ locale: 'ar', gender: 'm' }), ramadan)).toBe(
      'حسب التقويم — أكّد بداية رمضان',
    );
    expect(explainWhen(createI18n({ locale: 'ar', gender: 'f' }), ramadan)).toBe(
      'حسب التقويم — أكّدي بداية رمضان',
    );
    expect(explainWhen(ar, ramadan)).toBe('حسب التقويم — بداية رمضان لسه محتاج تأكيد');
    expect(explainWhen(ar, eid)).toBe('حسب التقويم — ميعاد العيد لسه محتاج تأكيد');
    expect(explainWhen(en, eid)).toBe('By the calendar — the Eid date still needs confirming');
  });

  test('[D-101] the question of an ambiguous date and its options', () => {
    const first = whenOptionLabel(ar, 'الخميس 31', 'nearer');
    const second = whenOptionLabel(ar, 'الخميس 7', 'later');
    expect(first).toBe('الخميس 31، الأقرب');
    expect(second).toBe('الخميس 7، اللي بعده');
    expect(whenQuestion(createI18n({ locale: 'ar', gender: 'm' }), first, second)).toBe(
      'تقصد الخميس 31، الأقرب ولا الخميس 7، اللي بعده؟',
    );
    expect(whenQuestion(createI18n({ locale: 'ar', gender: 'f' }), 'a', 'b')).toBe(
      'تقصدي a ولا b؟',
    );
    expect(whenQuestion(ar, 'a', 'b')).toBe('المقصود a ولا b؟');
    expect(whenQuestion(en, whenOptionLabel(en, '8:00 AM'), whenOptionLabel(en, '8:00 PM'))).toBe(
      'Do you mean 8:00 AM or 8:00 PM?',
    );
    expect(whenOptionLabel(en, 'Thu 31', 'nearer')).toBe('Thu 31, the nearer one');
  });
});
