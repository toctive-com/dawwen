// SPDX-License-Identifier: AGPL-3.0-only
// When `extract.datetime` re-parses a date phrase (03-ai §5.4.3, F2.4 Behavior 1): only on what code detects, never
// on the model's self-reported `confidence.when` (kept for calibration). The extract stage (T2.4-09) calls
// `datetimeTriggers` per item and re-parses when the list is not empty; F2.9 asks the user if it is still not empty.
import type { ResolveContext } from './context.js';
import type { CoverageMiss, DateMention, DateScanner } from './date-lexicon.js';
import { resolveEgyptianExpression } from './resolve.js';
import type { WhenSpec, WhenSpecIssue } from './when-spec.js';
import { fromWire } from './when-wire.js';

/** The date fields of an extracted item, as the model answered them (`WhenSpecWire`, or null when nothing was said). */
export interface DatetimeTriggerInput {
  when: unknown;
  remind_at: unknown;
  /** The clean text of the capture: each `raw` must be in it. */
  text: string;
  /** The item's `source_quote`: a date word in it outside every `raw` is a date the model missed. */
  source_quote: string;
}

export type DatetimeField = 'when' | 'remind_at';

export type DatetimeTrigger =
  /** Trigger 1: the wire form or the resolver refuses the spec (inconsistent, or `raw` not in the text). */
  | { kind: 'unresolvable'; field: DatetimeField; issues: WhenSpecIssue[] }
  /** Trigger 2 (a): date words of `raw` that no populated field accounts for («قبل المغرب» with no part of day). */
  | { kind: 'lexicon_miss'; field: DatetimeField; misses: CoverageMiss[] }
  /** Trigger 2 (b): date words of the `source_quote` outside every `raw` of the item. */
  | { kind: 'missed_date'; mentions: DateMention[] }
  /** Trigger 3: the resolver found an ambiguity the model did not flag, or the model flagged one it did not find. */
  | {
      kind: 'ambiguity_disagreement';
      field: DatetimeField;
      model: WhenSpec['ambiguity_hint'];
      resolver_ambiguous: boolean;
    };

const FIELDS: readonly DatetimeField[] = ['when', 'remind_at'];

/** The `raw` and `end_raw` texts of an answer, read without trusting its shape: a refused spec still names its words. */
function rawsOf(value: unknown): string[] {
  if (value === null || typeof value !== 'object') return [];
  const { raw, end_raw } = value as { raw?: unknown; end_raw?: unknown };
  return [raw, end_raw].filter((text): text is string => typeof text === 'string' && text !== '');
}

/**
 * The deterministic triggers of 03-ai §5.4.3 for one item. `ctx` is the context the item resolves in (its `now` is
 * the recording time); `scanner` is the Egyptian date lexicon bound by `packages/pipeline` (`egyptianDates`).
 * An empty list means the model's specs stand. A rule not built yet (`not_implemented`) is no trigger: the spec is
 * readable, only the resolver cannot answer yet, so it says nothing about ambiguity either.
 */
export function datetimeTriggers(
  input: DatetimeTriggerInput,
  ctx: ResolveContext,
  scanner: DateScanner,
): DatetimeTrigger[] {
  const triggers: DatetimeTrigger[] = [];
  for (const field of FIELDS) {
    const answer = input[field];
    if (answer === null || answer === undefined) continue;
    const read = fromWire(answer, input.text);
    if (!read.ok) {
      triggers.push({ kind: 'unresolvable', field, issues: read.issues });
      continue;
    }
    const spec = read.spec;
    const misses = scanner.lexiconCoverageMisses(spec);
    if (misses.length > 0) triggers.push({ kind: 'lexicon_miss', field, misses });
    const result = resolveEgyptianExpression(spec, ctx, { text: input.text });
    if (!result.ok) {
      if (result.reason === 'invalid')
        triggers.push({ kind: 'unresolvable', field, issues: result.issues });
      continue;
    }
    const resolverAmbiguous = result.resolution.ambiguity !== null;
    if (resolverAmbiguous !== (spec.ambiguity_hint !== 'none')) {
      triggers.push({
        kind: 'ambiguity_disagreement',
        field,
        model: spec.ambiguity_hint,
        resolver_ambiguous: resolverAmbiguous,
      });
    }
  }
  const raws = FIELDS.flatMap((field) => rawsOf(input[field]));
  const mentions = scanner.missedDateMentions(input.source_quote, raws);
  if (mentions.length > 0) triggers.push({ kind: 'missed_date', mentions });
  return triggers;
}
