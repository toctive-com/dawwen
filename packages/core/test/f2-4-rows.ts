// SPDX-License-Identifier: AGPL-3.0-only
// The §5.4.2 fixtures (03-ai, T2.4-90) as tests read them: abridged specs filled with the documented defaults, and the
// fixed context of each row. Shared by the fixture table test and the wire round-trip test.
import { umAlQura } from '../src/calendar/hijri.js';
import { calendarProvider } from '../src/calendar/provider.js';
import {
  resolveContext,
  type ResolveContext,
  type ResolveContextInput,
} from '../src/time/context.js';
import { prayerTimesAt } from '../src/time/prayer.js';
import type { Precision, ResolvedValue, RuleId } from '../src/time/resolution.js';
import type { WhenPoint } from '../src/time/when-spec.js';
import { fromLocal, type LocalDate } from '../src/time/zone.js';
import rows from '../src/time/fixtures/f2_4_rows.json' with { type: 'json' };

/** What a fixture expects of `resolveEgyptianExpression`; `null` until the row's resolution is written down. */
export interface FixtureExpectation {
  rule: RuleId;
  precision: Precision;
  value: ResolvedValue;
  /** Default false. */
  rollover_applied?: boolean;
  /** Default 1. */
  confidence?: number;
  /** Default none. */
  ambiguity_options?: number;
}

export interface FixtureRow {
  id: string;
  example: string;
  decision?: string;
  /** The clean text the phrase was said in: `raw` must be inside it. */
  text?: string;
  now: string;
  context?: {
    fajr_at?: string;
    time_prefs?: Record<string, unknown>;
    workspace?: ResolveContextInput['workspace'];
  };
  /** Why the expectation is what it is, when that is not obvious. */
  note?: string;
  spec: Record<string, unknown>;
  expect: FixtureExpectation | null;
}

export interface FixtureFile {
  about: string;
  /** Rule ids that WhenSpec v1 cannot say, with the reason: the doc-lint accepts them without a fixture. */
  unrepresentable: Record<string, string>;
  fixtures: FixtureRow[];
}

export const F2_4_ROWS = rows as unknown as FixtureFile;

const POINT_DEFAULTS: WhenPoint = {
  raw: '',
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

const OFFSET_ZERO = { minutes: 0, hours: 0, days: 0, weeks: 0, months: 0 };

function point(fields: Record<string, unknown>): Record<string, unknown> {
  const offset = fields.offset ? { ...OFFSET_ZERO, ...fields.offset } : null;
  return { ...POINT_DEFAULTS, ...fields, offset };
}

/**
 * The full spec of a fixture: "only non-null fields shown; defaults `v:1, role:'due', relation:'on',
 * ambiguity_hint:'none'`" (03-ai §5.4.2). Unchecked: the test parses it with `whenSpecSchema`.
 */
export function fullSpec(abridged: Record<string, unknown>): unknown {
  const { range_end, ...fields } = abridged;
  return {
    v: 1,
    role: 'due',
    relation: 'on',
    range_end: range_end ? point(range_end as Record<string, unknown>) : null,
    recurrence: null,
    fuzzy: null,
    ambiguity_hint: 'none',
    ...point(fields),
  };
}

const cairo = prayerTimesAt();

/** The fixed context of a row: Cairo, real prayer times (or a fixed Fajr), the Umm al-Qura table, no overrides. */
export function fixtureContext(row: FixtureRow): ResolveContext {
  const fajrAt = row.context?.fajr_at;
  const prayer_times = (date: LocalDate) => {
    const times = { ...cairo(date) };
    if (fajrAt) {
      const [hour = 0, minute = 0] = fajrAt.split(':').map(Number);
      times.fajr = fromLocal({ ...date, hour, minute }, 'Africa/Cairo').instant;
    }
    return times;
  };
  return resolveContext({
    now: new Date(row.now),
    prayer_times,
    hijri: umAlQura,
    calendar: calendarProvider(),
    ...(row.context?.time_prefs ? { time_prefs: row.context.time_prefs } : {}),
    ...(row.context?.workspace ? { workspace: row.context.workspace } : {}),
  });
}
