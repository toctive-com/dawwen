// SPDX-License-Identifier: AGPL-3.0-only
// What `resolveEgyptianExpression` returns (F2.4 Behavior 2), shared by the rule files of `core/time`.
import type { AnchorSpec } from './anchor.js';
import type { WhenSpecIssue } from './when-spec.js';
import type { ZonedInstant } from './zone.js';

/** The stable row ids of the F2.4 rule table. */
export type RuleId =
  | 'R01'
  | 'R02'
  | 'R03'
  | 'R04'
  | 'R05'
  | 'R06'
  | 'R07'
  | 'R08'
  | 'R09'
  | 'R10'
  | 'R11'
  | 'R12'
  | 'R13'
  | 'R14'
  | 'R15'
  | 'R16'
  | 'R17'
  | 'R18'
  | 'R19'
  | 'R20'
  | 'R21';

export type Precision = 'exact' | 'day' | 'week' | 'month' | 'fuzzy';

/** The time of day of every occurrence of a recurrence (`rrule.ts`). */
export type RecurrenceTime =
  /** All-day / day precision: `items.due_date`, `original_date`. */
  | { kind: 'day' }
  /** A wall-clock time in the user's zone. */
  | { kind: 'clock'; hour: number; minute: number }
  /** «كل يوم بعد الفجر»: that day's adhan, moved by the anchor's offset (`reminders.rule = 'prayer_anchor'`). */
  | { kind: 'prayer'; anchor: AnchorSpec };

/** Instants are ISO 8601 in UTC; days are `YYYY-MM-DD` in the user's zone, as `items` stores them. */
export type ResolvedValue =
  | { kind: 'instant'; at: string }
  | { kind: 'date'; date: string }
  | { kind: 'range'; start: string; end: string }
  /**
   * R15 (`rrule.ts`): `rrule` is what `items.rrule` stores; `start` is DTSTART's day, `time` the time of every occurrence
   * (a clock time, a prayer anchor for `reminders.anchor`, or the whole day) and `first` the first occurrence, an
   * instant or, for a day series, a day.
   */
  | { kind: 'recurrence'; rrule: string; start: string; time: RecurrenceTime; first: string }
  | { kind: 'fuzzy' };

export interface AmbiguityOption {
  /** Which reading: the composer of T2.4-07/T2.7-01 turns it into `label_ar`/`label_en`. */
  key: string;
  value: ResolvedValue;
}

export interface Resolution {
  value: ResolvedValue;
  precision: Precision;
  /** The F2.4 row that decided it, for the explanation (F2.7) and the table tests. */
  rule: RuleId;
  /** 1 unless a rule says less, such as R07's 0.5 for a near «الخميس الجاي». */
  confidence: number;
  /** Two or more readings the user must choose from; `value` is the default one. */
  ambiguity: { options: AmbiguityOption[] } | null;
  /** The user-day had not rolled over yet (D-037, D-114): the explanation must say so. */
  rollover_applied: boolean;
  /** A local time that a clock change skipped or repeated (Behavior 5): the explanation may say so. */
  dst_shift: Exclude<ZonedInstant['shift'], 'exact'> | null;
  /**
   * The span a part of the day covers, ISO instants in UTC (R02 «بعد الضهر» = Dhuhr + 30 min, the window running to
   * Asr; R17): for the explanation, not a range. Absent when the phrase names one moment.
   */
  window?: { start: string; end: string };
  /**
   * R16/R21: the day comes from a `calendar_overrides` row the owner has not confirmed. `computed` (Ramadan, the Eids):
   * «حسب التقويم — أكّد بداية رمضان»; `curated` (the built-in holiday list): «حسب القايمة — ممكن تتغيّر بقرار».
   */
  calendar_unconfirmed?: 'computed' | 'curated';
}

export type ResolveResult =
  | { ok: true; resolution: Resolution }
  /** The spec cannot be read: the deterministic trigger 1 of 03-ai §5.4.3. */
  | { ok: false; reason: 'invalid'; issues: WhenSpecIssue[] }
  /** A valid spec whose rule is not built yet. */
  | { ok: false; reason: 'not_implemented'; feature: string };
