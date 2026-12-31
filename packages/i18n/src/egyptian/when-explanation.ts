// SPDX-License-Identifier: AGPL-3.0-only
// The explanation templates of a resolved date (F2.4 Behavior 2 `explanation_ar`/`explanation_en`, F2.7 Behavior 1):
// one whole sentence per case, in Arabic and English (catalog `when`). The composer (T2.7-01) picks the case from the
// resolution (`rule`, `rollover_applied`, `dst_shift`, `ambiguity`) and formats the dates and times itself
// (`createFormat`), since ICU messages take no dates. Arabic addresses the reader by `address_gender` (D-101).
import type { I18n } from '../translate.js';

/** `phrase` is what was said, verbatim; `date`, `time`, `from` and `to` are already formatted for the reader. */
export type WhenExplanation =
  /** Any rule: «آخر الأسبوع» = الجمعة 25. */
  | { kind: 'plain'; phrase: string; date: string }
  /** R01, D-037: «بكرة» before Fajr. */
  | { kind: 'rollover_tomorrow'; phrase: string; date: string }
  /** R01, D-114: a date-only «النهارده» before Fajr. */
  | { kind: 'rollover_today'; phrase: string; date: string }
  /** R12: «قبل الخميس», `date` is the day before. */
  | { kind: 'before'; phrase: string; date: string }
  /** R13: «لحد الخميس», inclusive. */
  | { kind: 'by'; phrase: string; date: string }
  /** R02: a part of the day with its window. */
  | { kind: 'window'; phrase: string; time: string; from: string; to: string }
  /** R08, R09: the last workday of the week. */
  | { kind: 'week_end'; phrase: string; date: string }
  /** R10: the first workday of the week. */
  | { kind: 'week_start'; phrase: string; date: string }
  /** Behavior 4: a due date on a day off is kept and the day named. */
  | { kind: 'not_workday'; phrase: string; date: string; weekday: string }
  /** R20 */
  | { kind: 'fuzzy'; phrase: string }
  /** R16: Ramadan or Eid dates computed but not confirmed by the owner (F7.2). */
  | { kind: 'calendar_unconfirmed'; event: 'ramadan' | 'eid' }
  /** R21: a holiday from the list whose date may move by decree. */
  | { kind: 'holiday_unconfirmed' }
  /** Behavior 5: a time a clock change skipped (moved to the next valid minute) or repeated (the first one). */
  | { kind: 'dst'; time: string; shift: 'skipped' | 'repeated' };

/** The explanation sentence in the reader's language. */
export function explainWhen({ t }: Pick<I18n, 't'>, explanation: WhenExplanation): string {
  switch (explanation.kind) {
    case 'plain':
      return t('when.explain', { phrase: explanation.phrase, date: explanation.date });
    case 'rollover_tomorrow':
      return t('when.explain_rollover_tomorrow', {
        phrase: explanation.phrase,
        date: explanation.date,
      });
    case 'rollover_today':
      return t('when.explain_rollover_today', {
        phrase: explanation.phrase,
        date: explanation.date,
      });
    case 'before':
      return t('when.explain_before', { phrase: explanation.phrase, date: explanation.date });
    case 'by':
      return t('when.explain_by', { phrase: explanation.phrase, date: explanation.date });
    case 'window':
      return t('when.explain_window', {
        phrase: explanation.phrase,
        time: explanation.time,
        from: explanation.from,
        to: explanation.to,
      });
    case 'week_end':
      return t('when.explain_week_end', { phrase: explanation.phrase, date: explanation.date });
    case 'week_start':
      return t('when.explain_week_start', { phrase: explanation.phrase, date: explanation.date });
    case 'not_workday':
      return t('when.explain_not_workday', {
        phrase: explanation.phrase,
        date: explanation.date,
        weekday: explanation.weekday,
      });
    case 'fuzzy':
      return t('when.explain_fuzzy', { phrase: explanation.phrase });
    case 'calendar_unconfirmed':
      return t('when.explain_calendar_unconfirmed', {
        event: explanation.event === 'eid' ? 'eid' : 'other',
      });
    case 'holiday_unconfirmed':
      return t('when.explain_holiday_unconfirmed');
    case 'dst':
      return t('when.explain_dst', {
        time: explanation.time,
        shift: explanation.shift === 'skipped' ? 'skipped' : 'other',
      });
  }
}

/**
 * The question of an ambiguous date (F2.9): «تقصد الخميس 31 ولا الخميس 7؟». The labels come from `whenOptionLabel`.
 */
export const whenQuestion = ({ t }: Pick<I18n, 't'>, first: string, second: string): string =>
  t('when.question', { first, second });

/**
 * The label of one reading (`AmbiguityOption`): R07's two Thursdays say which is nearer; a bare hour (R03, keys
 * `am`/`pm`) or an Eid (R16) is its formatted value alone.
 */
export const whenOptionLabel = (
  { t }: Pick<I18n, 't'>,
  date: string,
  which: 'nearer' | 'later' | 'value' = 'value',
): string => t('when.option', { date, which: which === 'value' ? 'other' : which });
