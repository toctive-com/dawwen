// SPDX-License-Identifier: AGPL-3.0-only
// `resolveEgyptianExpression(spec, ctx)` (F2.4 Behavior 1): a `WhenSpec` to an instant, a day, a range or a recurrence
// in the user's zone. Pure and offline; the client preview (F1.3) and the agent tools (F3.2) call it too.
// The rules of the F2.4 table arrive task by task (T2.4-02…T2.4-06); a spec that needs one not built yet gives
// `not_implemented`, which is not a reason to re-parse it (03-ai §5.4.3 counts only `invalid`).
import type { ResolveContext } from './context.js';
import { type WhenSpec, type WhenSpecIssue, whenSpecIssues, whenSpecSchema } from './when-spec.js';
import {
  addDays,
  addMonths,
  fromLocal,
  type LocalDate,
  toLocal,
  type ZonedInstant,
} from './zone.js';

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

/** Instants are ISO 8601 in UTC; days are `YYYY-MM-DD` in the user's zone, as `items` stores them. */
export type ResolvedValue =
  | { kind: 'instant'; at: string }
  | { kind: 'date'; date: string }
  | { kind: 'range'; start: string; end: string }
  | { kind: 'recurrence'; rrule: string }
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
}

export type ResolveResult =
  | { ok: true; resolution: Resolution }
  /** The spec cannot be read: the deterministic trigger 1 of 03-ai §5.4.3. */
  | { ok: false; reason: 'invalid'; issues: WhenSpecIssue[] }
  /** A valid spec whose rule is not built yet. */
  | { ok: false; reason: 'not_implemented'; feature: string };

export interface ResolveOptions {
  /** The clean text the spec was taken from: `raw` must be in it. */
  text?: string;
}

const MINUTE = 60_000;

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

/** Resolves `spec` (parsed, or as it came from the model) against `ctx`. */
export function resolveEgyptianExpression(
  input: unknown,
  ctx: ResolveContext,
  options: ResolveOptions = {},
): ResolveResult {
  const parsed = whenSpecSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: 'invalid', issues: ['schema'] };
  const spec = parsed.data;
  const issues = whenSpecIssues(spec, options.text);
  if (issues.length > 0) return { ok: false, reason: 'invalid', issues };
  if (spec.anchor === 'now') return fromNow(spec, ctx);
  return { ok: false, reason: 'not_implemented', feature: `anchor:${spec.anchor}` };
}
