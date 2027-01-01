// SPDX-License-Identifier: AGPL-3.0-only
// The provenance rule for every context slot (03-ai §5.5, §7.3 rule 6, 02 §9.3 rule 2a; T3.4-93). Besides the capture
// itself, someone else's text could reach a trusted prompt through stored context: a recent capture, a few-shot
// correction, an alias, a vocabulary term or keyterm, or the model-written title of an item filed from a forwarded
// message. These filters decide what each slot may quote; the context-pack builder (T2.3-01) calls them, and its tests
// use `findExternalLeaks` to show that no external string reaches a non-delimited slot.
import { canonicalizeForChecks } from '@dawwen/core';
import type {
  aliasProvenanceSchema,
  aliasSourceSchema,
  CaptureProvenance,
  itemProvenanceSchema,
} from '@dawwen/core/enums';
import type { z } from 'zod';
import { outsideExternalBlocks } from './delimit.js';

/** `items.provenance` (02 §2.4). */
export type ItemProvenance = z.infer<typeof itemProvenanceSchema>;
/** `items.tainted_fields` (02 §2.4): the free-text fields whose value derives from external text. */
export type TaintableField = 'title' | 'body';

export interface StoredItem {
  title: string;
  provenance: ItemProvenance;
  taintedFields: readonly TaintableField[];
}

/**
 * Whether a field of an item may stand in a non-delimited slot. A field is external iff it is in `tainted_fields`
 * (02 §2.4): an Accept, Confirm-all or "file as is" keeps it there; only a hand edit takes it out (D-104).
 */
export const isTrustedField = (item: Pick<StoredItem, 'taintedFields'>, field: TaintableField) =>
  !item.taintedFields.includes(field);

/** The first characters of an owner capture that the recent-captures slot shows (03-ai §5.5). */
export const RECENT_CAPTURE_CHARS = 120;

export interface RecentCapture {
  /** `C<n>`, given by the builder. */
  handle: string;
  /** Local time, `HH:MM`. */
  time: string;
  provenance: CaptureProvenance;
  /** `captures.text_clean`, or null before cleanup. */
  textClean: string | null;
  /** The items filed from the capture. */
  items: readonly StoredItem[];
}

/** One line per entry: the separators of the compact format never appear inside a value. */
const compact = (value: string) =>
  value
    .replace(/[\r\n|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * One line of the recent-captures slot (03-ai §5.5). An owner capture: handle, time, provenance, the start of its clean
 * text and the titles of its items that are not tainted. A capture with any external part: **metadata and the count
 * only** (`C3|10:42|external|2 items`), never its text and never its items' titles, which the model wrote from
 * attacker-controlled text.
 */
export function recentCaptureLine(capture: RecentCapture): string {
  const head = [capture.handle, capture.time, capture.provenance];
  const count = `${String(capture.items.length)} ${capture.items.length === 1 ? 'item' : 'items'}`;
  if (capture.provenance !== 'self') return [...head, count].join('|');
  const titles = capture.items
    .filter((item) => isTrustedField(item, 'title'))
    .map((item) => compact(item.title))
    .filter(Boolean);
  const text = compact(capture.textClean ?? '').slice(0, RECENT_CAPTURE_CHARS);
  return [...head, text, titles.length ? `items: ${titles.join('; ')}` : count].join('|');
}

export interface CorrectionSource {
  /** Of the capture the corrected item came from, or null when it has none (a typed item). */
  captureProvenance: CaptureProvenance | null;
  itemProvenance: ItemProvenance;
}

/**
 * Whether a correction may be a few-shot (03-ai §5.5, F2.8 Behavior 3): not when its source item or capture is someone
 * else's, because its `context_snippet` is third-party text. A `mixed` capture counts as external: it holds some.
 */
export const isFewShotEligible = ({ captureProvenance, itemProvenance }: CorrectionSource) =>
  itemProvenance !== 'external' && (captureProvenance === null || captureProvenance === 'self');

/** The columns of `entity_aliases` (and of a learned vocabulary term) that decide trust (02 §2.6). */
export interface AliasTrust {
  source: z.infer<typeof aliasSourceSchema>;
  provenance: z.infer<typeof aliasProvenanceSchema>;
  confirmed_at: unknown;
}

/**
 * Whether an alias or vocabulary term may be a keyterm or part of tenant context (03-ai §3.4, §7.3 rule 6, F2.6
 * Behavior 5): not one the pipeline learned from someone else's text, until the owner confirms that exact term.
 * The same rule as `isTrustedAlias` of the alias generator (T2.6-02); this copy goes when that lands in core.
 */
export const isTrustedAliasForContext = ({ source, provenance, confirmed_at }: AliasTrust) =>
  source !== 'pipeline' ||
  provenance === 'owner' ||
  (confirmed_at !== null && confirmed_at !== undefined);

/** A run this long, shared with someone else's text, is "taken from it" (02 §9.3 rule 2a). */
export const LEAK_RUN = 8;

export interface Leak {
  /** Index of the external text in the list given. */
  source: number;
  /** The shared run, in canonical form. */
  run: string;
}

const squeeze = (text: string) =>
  canonicalizeForChecks(text).canon.toLowerCase().replace(/\s+/g, ' ').trim();

export interface LeakOptions {
  /** The ids of the `external_content` blocks the builder made (`delimitBlock(…).id`); only these count as blocks. */
  blockIds: Iterable<string>;
  /** The owner's own text of the request: a run the owner also said is the owner's. */
  owner?: readonly string[];
}

/**
 * The external strings that reach a non-delimited part of a prompt: a run of `LEAK_RUN` characters (canonical form,
 * at least four of them letters or digits) of any external text found outside the builder's own `external_content`
 * blocks of any message, unless the owner's text holds the same run. A block forged inside a trusted slot does not
 * hide its text. Empty means the provenance rule held. For the tests of every context builder.
 */
export function findExternalLeaks(
  messages: readonly { content: string }[],
  external: readonly string[],
  { blockIds, owner = [] }: LeakOptions,
): Leak[] {
  const ids = [...blockIds];
  const outside = squeeze(
    messages.map(({ content }) => outsideExternalBlocks(content, ids)).join('\n'),
  );
  const own = owner.map((text) => ` ${squeeze(text)} `);
  const leaks: Leak[] = [];
  external.forEach((text, source) => {
    const canon = squeeze(text);
    for (let at = 0; at + LEAK_RUN <= canon.length; at++) {
      const run = canon.slice(at, at + LEAK_RUN);
      if ((run.match(/[\p{L}\p{N}]/gu) ?? []).length < 4) continue;
      if (outside.includes(run) && !own.some((words) => words.includes(run))) {
        leaks.push({ source, run });
        return;
      }
    }
  });
  return leaks;
}
