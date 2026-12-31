// SPDX-License-Identifier: AGPL-3.0-only
// `resolveEgyptianExpression(spec, ctx)` (F2.4 Behavior 1): a `WhenSpec` to an instant, a day, a range or a recurrence
// in the user's zone. Pure and offline; the client preview (F1.3) and the agent tools (F3.2) call it too.
// The rules of the F2.4 table live in their own files (the relative ones in `relative.ts`, R15 in `rrule.ts`); a spec that needs one not built yet gives
// `not_implemented`, which is not a reason to re-parse it (03-ai §5.4.3 counts only `invalid`).
import { resolveHijriEvent } from './calendar-events.js';
import type { ResolveContext } from './context.js';
import { isRelative, resolveRelative } from './relative.js';
import type { Resolution, ResolvedValue, ResolveResult, RuleId } from './resolution.js';
import { resolveRecurrenceSpec } from './rrule.js';
import {
  AMBIGUOUS_WITHIN_MS,
  clockReadings,
  type SpokenTime,
  spokenTimeOf,
} from './spoken-time.js';
import { type WhenSpec, whenSpecIssues, whenSpecSchema } from './when-spec.js';
import {
  addDays,
  addMonths,
  fromLocal,
  type LocalDate,
  toLocal,
  type ZonedInstant,
} from './zone.js';

export type {
  AmbiguityOption,
  Precision,
  Resolution,
  ResolvedValue,
  ResolveResult,
  RuleId,
} from './resolution.js';

export interface ResolveOptions {
  /** The clean text the spec was taken from: `raw` must be in it. */
  text?: string;
}

const MINUTE = 60_000;
/** R03: a bare hour with two plausible readings. */
const BARE_HOUR_CONFIDENCE = 0.6;

const instant = (zoned: ZonedInstant, rule: RuleId): Resolution => ({
  value: { kind: 'instant', at: zoned.instant.toISOString() },
  precision: 'exact',
  rule,
  confidence: 1,
  ambiguity: null,
  rollover_applied: false,
  dst_shift: zoned.shift === 'exact' ? null : zoned.shift,
});

/**
 * R04 «كمان ساعتين / بعد نص ساعة»: `now` plus the offset. Hours and minutes are elapsed time, so two hours are two hours
 * across a clock change; days, weeks and months keep the wall-clock time («بعد يومين» at 10:00 is 10:00).
 */
function fromNow(spec: WhenSpec, ctx: ResolveContext): ResolveResult {
  const supported =
    spec.relation === 'on' &&
    spec.recurrence === null &&
    spec.time === null &&
    spec.part_of_day === null &&
    spec.fuzzy === null;
  if (!supported) return { ok: false, reason: 'not_implemented', feature: 'now_with_qualifiers' };
  const { minutes = 0, hours = 0, days = 0, weeks = 0, months = 0 } = spec.offset ?? {};
  let start: ZonedInstant = { instant: ctx.now, shift: 'exact' };
  if (days !== 0 || weeks !== 0 || months !== 0) {
    const wall = toLocal(ctx.now, ctx.zone);
    const date: LocalDate = addDays(addMonths(wall, months), days + weeks * 7);
    start = fromLocal({ ...date, hour: wall.hour, minute: wall.minute }, ctx.zone);
    // Keep the seconds of `now`, which the wall clock dropped.
    start.instant = new Date(start.instant.getTime() + (ctx.now.getTime() % MINUTE));
  }
  const at = new Date(start.instant.getTime() + (hours * 60 + minutes) * MINUTE);
  return { ok: true, resolution: instant({ instant: at, shift: start.shift }, 'R04') };
}

/** The first instant at or after `now` at which the clock in the user's zone shows `minuteOfDay`. */
function nextAt(minuteOfDay: number, ctx: ResolveContext): ZonedInstant {
  const today = toLocal(ctx.now, ctx.zone);
  const time = { hour: Math.floor(minuteOfDay / 60), minute: minuteOfDay % 60 };
  const zoned = fromLocal({ ...today, ...time }, ctx.zone);
  if (zoned.instant.getTime() >= ctx.now.getTime()) return zoned;
  return fromLocal({ ...addDays(today, 1), ...time }, ctx.zone);
}

/** The last instant at or before `now` at which the clock in the user's zone showed `minuteOfDay` (a time log). */
function lastAt(minuteOfDay: number, ctx: ResolveContext): ZonedInstant {
  const today = toLocal(ctx.now, ctx.zone);
  const time = { hour: Math.floor(minuteOfDay / 60), minute: minuteOfDay % 60 };
  const zoned = fromLocal({ ...today, ...time }, ctx.zone);
  if (zoned.instant.getTime() <= ctx.now.getTime()) return zoned;
  return fromLocal({ ...addDays(today, -1), ...time }, ctx.zone);
}

/**
 * R03 «الساعة 5», «ستة إلا ربع», «8 الصبح»: the next time the clock shows it; for a time log (F6.5), the last time it
 * showed it, since what is logged has happened («قعدت الساعة 9» at 16:00 is 09:00 today, at 08:00 21:00 yesterday).
 * A spoken hour of 7–11 has two readings inside the waking window; under `waking_window` the nearer wins, and the user
 * is asked only when both are within 18 h of `now` (confidence 0.6). Under `ask` the user is always asked.
 */
function fromClock(time: SpokenTime, spec: WhenSpec, ctx: ResolveContext): ResolveResult {
  const supported =
    spec.relation === 'on' &&
    spec.offset === null &&
    spec.recurrence === null &&
    spec.fuzzy === null;
  if (!supported) return { ok: false, reason: 'not_implemented', feature: 'time_with_qualifiers' };
  const log = spec.role === 'log';
  const distance = (zoned: ZonedInstant) => Math.abs(zoned.instant.getTime() - ctx.now.getTime());
  const options = clockReadings(time)
    .map((reading) => ({
      reading,
      at: (log ? lastAt : nextAt)(reading.minute_of_day, ctx),
    }))
    .sort((a, b) => distance(a.at) - distance(b.at));
  const [nearer, later] = options as [(typeof options)[number], ...typeof options];
  const resolution = instant(nearer.at, 'R03');
  const askAnyway = ctx.time_prefs.bare_hour_policy === 'ask';
  if (later && (askAnyway || distance(later.at) <= AMBIGUOUS_WITHIN_MS)) {
    // In the order of the clock, whichever is the default.
    options.sort((a, b) => a.at.instant.getTime() - b.at.instant.getTime());
    resolution.confidence = BARE_HOUR_CONFIDENCE;
    resolution.ambiguity = {
      options: options.map(({ reading, at }) => ({
        key: reading.half,
        value: { kind: 'instant', at: at.instant.toISOString() },
      })),
    };
  }
  return { ok: true, resolution };
}

/** An instant of a time log, never later than `now`: what is logged has happened. */
function capInstant(at: string, now: Date): string {
  return new Date(at).getTime() > now.getTime() ? now.toISOString() : at;
}

function capValue(value: ResolvedValue, now: Date): ResolvedValue {
  if (value.kind === 'instant') return { kind: 'instant', at: capInstant(value.at, now) };
  // A range of instants (a range of days has `YYYY-MM-DD` ends, which `capInstant` would misread).
  if (value.kind === 'range' && value.start.includes('T')) {
    return { kind: 'range', start: capInstant(value.start, now), end: capInstant(value.end, now) };
  }
  return value;
}

/**
 * A time log (role `log`, F6.5) never resolves after the moment it was said. The rules already look back for a log;
 * this is the safety net for a reading still in progress: «قعدت بعد الضهر» said at 12:15, while Dhuhr + 30 is 12:32,
 * is today's at 12:15. Applied to every rule, to the value and to each ambiguity option.
 */
function capLog(result: ResolveResult, now: Date): ResolveResult {
  if (!result.ok) return result;
  const { resolution } = result;
  // Readings that the cap made the same moment are one reading: nothing is left to ask.
  const seen = new Set<string>();
  const options = (resolution.ambiguity?.options ?? [])
    .map((option) => ({ ...option, value: capValue(option.value, now) }))
    .filter((option) => {
      const key = JSON.stringify(option.value);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return {
    ok: true,
    resolution: {
      ...resolution,
      value: capValue(resolution.value, now),
      ambiguity: options.length > 1 ? { options } : null,
    },
  };
}

/**
 * R20 «في أقرب وقت / قريب / الفترة الجاية»: no due date, precision `fuzzy`; the planner (F5) may schedule it. A bare
 * «قريب» has no relation to apply, so any but `on` is not a reading this rule knows.
 */
function fuzzy(spec: WhenSpec): ResolveResult {
  if (spec.relation !== 'on' || spec.offset !== null || spec.recurrence !== null) {
    return { ok: false, reason: 'not_implemented', feature: 'fuzzy_with_qualifiers' };
  }
  return {
    ok: true,
    resolution: {
      value: { kind: 'fuzzy' },
      precision: 'fuzzy',
      rule: 'R20',
      confidence: 1,
      ambiguity: null,
      rollover_applied: false,
      dst_shift: null,
    },
  };
}

/** Resolves `spec` (parsed, or as it came from the model) against `ctx`. */
export function resolveEgyptianExpression(
  input: unknown,
  ctx: ResolveContext,
  options: ResolveOptions = {},
): ResolveResult {
  const parsed = whenSpecSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: 'invalid', issues: ['schema'] };
  const result = resolveParsed(parsed.data, ctx, options);
  return parsed.data.role === 'log' ? capLog(result, ctx.now) : result;
}

function resolveParsed(
  spec: WhenSpec,
  ctx: ResolveContext,
  options: ResolveOptions,
): ResolveResult {
  const issues = whenSpecIssues(spec, options.text);
  if (issues.length > 0) return { ok: false, reason: 'invalid', issues };
  if (spec.anchor === 'now') return fromNow(spec, ctx);
  if (spec.anchor === 'hijri_event') return resolveHijriEvent(spec, ctx);
  if (spec.recurrence !== null) {
    // R15: the series itself (rule, first day, time or anchor) is in the value.
    const recurrence = resolveRecurrenceSpec(spec, ctx);
    return recurrence.ok ? { ok: true, resolution: recurrence.resolution } : recurrence;
  }
  if (isRelative(spec)) return resolveRelative(spec, ctx);
  if (spec.anchor === 'none') {
    const time = spokenTimeOf(spec);
    if (time) return fromClock(time, spec, ctx);
  }
  if (spec.fuzzy !== null) return fuzzy(spec);
  return { ok: false, reason: 'not_implemented', feature: `anchor:${spec.anchor}` };
}
