// SPDX-License-Identifier: AGPL-3.0-only
// The F2.4 table tests (T2.4-08, F2.4 AC1): each case is a fixed `now`, settings and a `WhenSpec` (or an R21 holiday
// query), and the resolution it must give. No test framework here: Vitest runs the cases in Node (`table.test.ts`) and
// `apps/mobile/parity/hermes-table.ts` runs the same bundle inside Hermes, so only the engine differs.
// Expected values are written out by hand from the F2.4 rows, never copied from the resolver's output.
import { umAlQura } from '../../calendar/hijri.js';
import { type CalendarOverrideRow, calendarProvider } from '../../calendar/provider.js';
import { type HolidayQuery, resolveHoliday } from '../calendar-events.js';
import { type PrayerTimes, resolveContext, type ResolveContextInput } from '../context.js';
import type { Resolution, ResolvedValue, ResolveResult, RuleId } from '../resolution.js';
import { resolveEgyptianExpression } from '../resolve.js';
import type { WhenPoint, WhenSpec } from '../when-spec.js';
import { fromLocal, type LocalDate } from '../zone.js';

/** The prayer times of every table case (local wall clock), so that the expected instants can be read off by hand. */
export const TABLE_PRAYERS = {
  fajr: [4, 50],
  sunrise: [6, 20],
  dhuhr: [11, 58],
  asr: [14, 50],
  maghrib: [17, 12],
  isha: [18, 35],
} as const satisfies Record<keyof PrayerTimes, readonly [number, number]>;

/** The same wall-clock prayer times every day, in `zone`. */
export function tablePrayers(zone: string): (date: LocalDate) => PrayerTimes {
  return (date) => {
    const at = ([hour, minute]: readonly [number, number]) =>
      fromLocal({ ...date, hour, minute }, zone).instant;
    return {
      fajr: at(TABLE_PRAYERS.fajr),
      sunrise: at(TABLE_PRAYERS.sunrise),
      dhuhr: at(TABLE_PRAYERS.dhuhr),
      asr: at(TABLE_PRAYERS.asr),
      maghrib: at(TABLE_PRAYERS.maghrib),
      isha: at(TABLE_PRAYERS.isha),
    };
  };
}

/** What a case expects; only the fields given are compared. Instants may be written with any offset. */
export interface Expected {
  value?: ResolvedValue;
  precision?: Resolution['precision'];
  /** The `rule` field of the resolution, when it differs from the case's row tag or matters to the case. */
  rule?: RuleId;
  confidence?: number;
  /** `null`: nothing to ask. Options in the order of time, as the resolver gives them. */
  ambiguity?: { key: string; value: ResolvedValue }[] | null;
  rollover_applied?: boolean;
  dst_shift?: Resolution['dst_shift'];
  window?: { start: string; end: string };
  calendar_unconfirmed?: Resolution['calendar_unconfirmed'] | null;
}

export interface Refusal {
  refused: 'invalid' | 'not_implemented';
}

export interface Settings {
  zone?: string;
  /** Stored `time_prefs` fields; missing ones take their defaults. */
  time_prefs?: Record<string, unknown>;
  workspace?: ResolveContextInput['workspace'];
  /** `calendar_overrides` rows over the built-in calendar (owner moves, `source='user'`). */
  overrides?: CalendarOverrideRow[];
}

export interface TableCase {
  /** The F2.4 row the case belongs to: the tag of its test name. */
  rule: RuleId;
  title: string;
  /** The moment it was said, ISO 8601 with an offset. */
  now: string;
  /** A spec, completed by `spec()`; or, for R21 (no WhenSpec v1 field yet), a holiday query. */
  spec?: Partial<WhenSpec>;
  holiday?: HolidayQuery;
  settings?: Settings;
  expected: Expected | Refusal;
}

const POINT: WhenPoint = {
  raw: 'x',
  anchor: 'none',
  weekday: null,
  qualifier: null,
  week_part: null,
  month_part: null,
  date: null,
  hijri_event: null,
  offset: null,
  part_of_day: null,
  time: null,
};

/** A full `WhenSpec` v1 from the fields a case gives. */
export function spec(fields: Partial<WhenSpec>): WhenSpec {
  return {
    ...POINT,
    v: 1,
    role: 'due',
    relation: 'on',
    range_end: null,
    recurrence: null,
    fuzzy: null,
    ambiguity_hint: 'none',
    ...fields,
  };
}

/** A range end point. */
export const point = (fields: Partial<WhenPoint>): WhenPoint => ({ ...POINT, ...fields });

export const offset = (fields: Partial<NonNullable<WhenSpec['offset']>>) => ({
  minutes: 0,
  hours: 0,
  days: 0,
  weeks: 0,
  months: 0,
  ...fields,
});

export const date = (value: string): ResolvedValue => ({ kind: 'date', date: value });
export const instant = (value: string): ResolvedValue => ({ kind: 'instant', at: value });
export const range = (start: string, end: string): ResolvedValue => ({ kind: 'range', start, end });

/** The context of a case: the table prayer times, the Umm al-Qura table and the built-in calendar. */
export function caseContext(row: TableCase) {
  const zone = row.settings?.zone ?? 'Africa/Cairo';
  return resolveContext({
    now: new Date(row.now),
    zone,
    time_prefs: row.settings?.time_prefs,
    ...(row.settings?.workspace ? { workspace: row.settings.workspace } : {}),
    prayer_times: tablePrayers(zone),
    hijri: umAlQura,
    calendar: calendarProvider({ rows: row.settings?.overrides ?? [] }),
  });
}

export function resolveCase(row: TableCase): ResolveResult {
  const ctx = caseContext(row);
  if (row.holiday) return resolveHoliday(row.holiday, ctx);
  return resolveEgyptianExpression(spec(row.spec ?? {}), ctx);
}

/** An instant in UTC ISO form, so that `+02:00` and `Z` spellings compare equal. */
function normalizeValue(value: ResolvedValue): unknown {
  const at = (text: string) => (text.includes('T') ? new Date(text).toISOString() : text);
  switch (value.kind) {
    case 'instant':
      return { kind: 'instant', at: at(value.at) };
    case 'range':
      return { kind: 'range', start: at(value.start), end: at(value.end) };
    case 'recurrence':
      return { ...value, first: at(value.first) };
    case 'date':
    case 'fuzzy':
      return value;
  }
}

const show = (value: unknown) => JSON.stringify(value);

/** The differences between a case's expectation and what the resolver gave; empty when it passes. */
export function checkCase(row: TableCase): string[] {
  let result: ResolveResult;
  try {
    result = resolveCase(row);
  } catch (error) {
    return [`threw ${String(error)}`];
  }
  const { expected } = row;
  if ('refused' in expected) {
    if (result.ok) return [`expected refusal ${expected.refused}, got ${show(result.resolution)}`];
    return result.reason === expected.refused
      ? []
      : [`expected refusal ${expected.refused}, got ${result.reason}`];
  }
  if (!result.ok) return [`not resolved: ${show(result)}`];
  const got = result.resolution;
  const problems: string[] = [];
  const compare = (field: string, want: unknown, have: unknown) => {
    if (show(want) !== show(have))
      problems.push(`${field}: expected ${show(want)}, got ${show(have)}`);
  };
  if (expected.value) compare('value', normalizeValue(expected.value), normalizeValue(got.value));
  compare('rule', expected.rule ?? row.rule, got.rule);
  if (expected.precision !== undefined) compare('precision', expected.precision, got.precision);
  if (expected.confidence !== undefined) compare('confidence', expected.confidence, got.confidence);
  if (expected.rollover_applied !== undefined)
    compare('rollover_applied', expected.rollover_applied, got.rollover_applied);
  if (expected.dst_shift !== undefined) compare('dst_shift', expected.dst_shift, got.dst_shift);
  if (expected.calendar_unconfirmed !== undefined)
    compare(
      'calendar_unconfirmed',
      expected.calendar_unconfirmed,
      got.calendar_unconfirmed ?? null,
    );
  if (expected.window) {
    compare(
      'window',
      {
        start: new Date(expected.window.start).toISOString(),
        end: new Date(expected.window.end).toISOString(),
      },
      got.window,
    );
  }
  if (expected.ambiguity !== undefined) {
    const want =
      expected.ambiguity &&
      expected.ambiguity.map(({ key, value }) => ({ key, value: normalizeValue(value) }));
    const have =
      got.ambiguity &&
      got.ambiguity.options.map(({ key, value }) => ({ key, value: normalizeValue(value) }));
    compare('ambiguity', want, have);
  }
  return problems;
}

export interface TableReport {
  total: number;
  failures: { rule: RuleId; title: string; problems: string[] }[];
}

/** Runs every case: what the Hermes run prints. */
export function runTable(cases: readonly TableCase[]): TableReport {
  const failures: TableReport['failures'] = [];
  for (const row of cases) {
    const problems = checkCase(row);
    if (problems.length > 0) failures.push({ rule: row.rule, title: row.title, problems });
  }
  return { total: cases.length, failures };
}
