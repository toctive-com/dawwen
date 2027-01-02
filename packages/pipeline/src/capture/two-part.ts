// SPDX-License-Identifier: AGPL-3.0-only
// The hand-off of a two-part capture to the pipeline (E1 F1.6 T1.6-08, E2 F2.3 Behavior 2, 02 §2.5, §9.3): the owner's
// own note (`raw_text`, `self` parts) and someone else's content (`external` parts: shared text, the transcript of a
// forwarded voice note, the text of a shared image) go in together, and
//
// - each part is cleaned in its own call, so the owner's note is processed normally and an external part alone goes
//   to `text.cleanup` as `thirdParty` in an `<external_content>` block;
// - extraction sees the whole capture once, so the note can say what to do with the shared content (F1.6 AC 2). With
//   any external text in it, that call is in quarantine: every external part in its own random-boundary block,
//   `thirdParty` (ZDR only), and no tools;
// - whatever comes out of a call that carried external text is derived-external (02 §9.3 rule 2a): `items.provenance
//   ='external'`, `tainted_fields={title, body}`, the `external: true` of `items.create` (T1.3-04).
//
// The routing itself is enforced in `@dawwen/ai`: the client sends a `thirdParty` request only to models with a ZDR
// endpoint and refuses tools for a task that reads untrusted input. Here a refusal of the guard (`E_AI_NO_ZDR`) ends
// the capture `failed` with `E_NO_ZDR_PROVIDER` at the stage that needed the call (03-ai §7.5), never `needs_review`.
import { AiError } from '@dawwen/ai';
import { type CaptureProvenance, captureProvenanceOf, type VocabularyTerm } from '@dawwen/core';
import { delimitBlock, type DelimitOptions } from '../context/delimit.js';
import { type CleanupRequest, renderCleanupRequest } from '../context/text-cleanup.js';
import type { ItemProvenance, TaintableField } from '../context/untrusted.js';

export type PartRole = 'self' | 'external';

/** One part of `captures.parts` (02 §2.5). A part without text is media that waits for its text (STT, `extract.image`). */
export interface HandOffPart {
  ix: number;
  role: PartRole;
  text?: string | undefined;
  attachment_id?: string | undefined;
}

export interface HandOffCapture {
  /** The owner's own words only (02 §2.5): always a `self` segment. */
  raw_text: string | null;
  parts: readonly HandOffPart[] | null;
  /** As stored. It only moves away from `self` (02 §3.4), so a capture stored external stays in quarantine. */
  provenance: CaptureProvenance;
  /** The transcript of the capture's own audio. It is someone else's unless the capture is `self`. */
  transcript?: string | null | undefined;
}

/** A piece of the capture's text with its owner. `ix` is the part's; null for `raw_text` and the transcript. */
export interface Segment {
  ix: number | null;
  role: PartRole;
  text: string;
}

export interface Segments {
  /** In order: `raw_text`, the transcript, then the parts by `ix`. */
  segments: Segment[];
  /** Parts with media and no text yet (T1.6-11): they are not extracted until their text is there. */
  waiting: number[];
  /** Whether extraction runs in quarantine: any external segment, or a capture stored as not the owner's. */
  quarantined: boolean;
}

/**
 * Splits a capture into its segments. `mediaText` is the text that STT or `extract.image` made of a media part, by
 * `ix`; the part keeps its role, so the text of a shared screenshot stays external. Blank text is left out.
 */
export function captureSegments(
  capture: HandOffCapture,
  mediaText: ReadonlyMap<number, string> = new Map(),
): Segments {
  const segments: Segment[] = [];
  const waiting: number[] = [];
  const add = (ix: number | null, role: PartRole, text: string | null | undefined) => {
    if (text && text.trim() !== '') segments.push({ ix, role, text });
  };
  add(null, 'self', capture.raw_text);
  // A recording without parts is one voice: the owner's only when the capture is `self` (fail closed on `mixed`).
  add(null, capture.provenance === 'self' ? 'self' : 'external', capture.transcript);
  for (const part of [...(capture.parts ?? [])].sort((a, b) => a.ix - b.ix)) {
    const text = part.text ?? mediaText.get(part.ix);
    if (text === undefined && part.attachment_id !== undefined) waiting.push(part.ix);
    else add(part.ix, part.role, text);
  }
  const derived = captureProvenanceOf(capture.raw_text, capture.parts);
  const quarantined =
    capture.provenance !== 'self' ||
    derived !== 'self' ||
    segments.some(({ role }) => role === 'external');
  return { segments, waiting, quarantined };
}

/** Only the delimiting options, never the rest of an options object. */
const delimitOf = ({ random }: DelimitOptions): DelimitOptions => (random ? { random } : {});

export interface CleanupOptions extends DelimitOptions {
  source: 'voice' | 'typed';
  /** The caller filters the terms first learned from someone else's text (03-ai §3.4). */
  vocabulary: readonly VocabularyTerm[];
}

/** One `text.cleanup` request per segment: an external part never shares a call with the owner's note. */
export function cleanupRequests(
  segments: readonly Segment[],
  options: CleanupOptions,
): { segment: Segment; request: CleanupRequest }[] {
  const { source, vocabulary } = options;
  return segments.map((segment) => ({
    segment,
    request: renderCleanupRequest(
      { raw: segment.text, source, provenance: segment.role, vocabulary },
      delimitOf(options),
    ),
  }));
}

/** The derived provenance of what extraction makes of a capture (02 §9.3 rule 2a). */
export interface DerivedProvenance {
  provenance: Extract<ItemProvenance, 'pipeline' | 'external'>;
  taintedFields: readonly TaintableField[];
  /** The flag of `items.create` (T1.3-04): the server then sets `tainted_fields`. */
  external: boolean;
}

const OWN: DerivedProvenance = { provenance: 'pipeline', taintedFields: [], external: false };
const DERIVED_EXTERNAL: DerivedProvenance = {
  provenance: 'external',
  taintedFields: ['title', 'body'],
  external: true,
};

/** The `{{clean_text}}` of `extract.items` and how the call must be made. */
export interface ExtractionInput {
  /** The owner's text in `transcript` blocks and each external part in its own `external_content` block. */
  text: string;
  /** The ids of the external blocks, for `outsideExternalBlocks` and the leak check. */
  externalIds: string[];
  /** For `ChatRequest.thirdParty`: the call goes only to models that keep nothing. */
  thirdParty: boolean;
  /** Always false: quarantine gives no tools, and the client refuses tools for `extract.items` anyway. */
  tools: false;
  /** What the items made of this call are (02 §9.3 rule 2a). */
  derived: DerivedProvenance;
}

/**
 * The text extraction reads. Every segment is its own block with its own boundary, so an external part cannot close
 * the owner's block or another part's. Blocks carry the part's `ix` (a number of ours, never text of the capture).
 */
export function extractionInput(
  split: Pick<Segments, 'segments' | 'quarantined'>,
  options: DelimitOptions = {},
): ExtractionInput {
  const externalIds: string[] = [];
  const blocks = split.segments.map(({ ix, role, text }) => {
    const attributes = ix === null ? {} : { part: String(ix) };
    const { block, id } = delimitBlock(text, 'transcript', role, {
      ...delimitOf(options),
      attributes,
    });
    if (role === 'external') externalIds.push(id);
    return block;
  });
  return {
    text: blocks.join('\n\n'),
    externalIds,
    thirdParty: split.quarantined,
    tools: false,
    derived: split.quarantined ? DERIVED_EXTERNAL : OWN,
  };
}

export type HandOffStage = 'cleaning' | 'extracting';

export type HandOffResult<T> =
  | {
      status: 'extracted';
      items: (T & { derived: DerivedProvenance })[];
      /** Media parts left out on purpose (`proceedWithoutMedia`): their text is extracted later (T1.6-11). */
      waiting: number[];
    }
  /**
   * A media part has no text yet. The capture waits for it as a whole, so the owner's note is never extracted without
   * the image or audio it is about (F1.6 AC 2), which would lose its intent or make the same items twice.
   */
  | { status: 'waiting'; waiting: number[] }
  /** The call needed a ZDR route and the chain had none; nothing was sent (03-ai §7.5, 02 §2.5). */
  | { status: 'failed'; failureCode: 'E_NO_ZDR_PROVIDER'; failureStage: HandOffStage };

export interface HandOffDeps<T> extends CleanupOptions {
  /**
   * Cleans one segment (the `text.cleanup` stage, T2.2-04, decides whether to call the model at all) and returns the
   * text to extract from. Without it the raw text is extracted.
   */
  cleanup?: ((segment: Segment, request: CleanupRequest) => Promise<string>) | undefined;
  /** The `extract.items` call (T2.3-04) with `input.text` in its slot and `thirdParty: input.thirdParty`, no tools. */
  extract: (input: ExtractionInput) => Promise<T[]>;
  mediaText?: ReadonlyMap<number, string> | undefined;
  /**
   * Extract the text that is there while media still waits: only when the media cannot get its text now (the
   * `extract.image` flag is off, or its budget rung is `pause`; F1.6, D-031), so the owner's note is the capture text.
   * A capture with an external part stays in quarantine all the same.
   */
  proceedWithoutMedia?: boolean | undefined;
}

/** Whether the error, or any error it wraps, is a refusal for privacy (`E_AI_NO_ZDR`), however a stage reports it. */
function isNoZdr(error: unknown, seen = new Set<unknown>()): boolean {
  if (error === null || typeof error !== 'object' || seen.has(error)) return false;
  seen.add(error);
  if (error instanceof AiError && error.code === 'E_AI_NO_ZDR') return true;
  if (error instanceof AggregateError && error.errors.some((inner) => isNoZdr(inner, seen))) {
    return true;
  }
  return 'cause' in error && isNoZdr(error.cause, seen);
}

/**
 * The capture failure of a stage error (02 §2.5, 03-ai §7.5): `E_NO_ZDR_PROVIDER` for a refusal for privacy from any
 * path (chat, transcription, speech, a direct adapter, `acrossAdapters`), undefined for anything else. Stages outside
 * this hand-off (STT, `extract.image`) use it too, so the code is the same from every path.
 */
export const captureFailureOf = (error: unknown): 'E_NO_ZDR_PROVIDER' | undefined =>
  isNoZdr(error) ? 'E_NO_ZDR_PROVIDER' : undefined;

/** Runs the hand-off: cleanup per segment, then one extraction, then the derived provenance on every item. */
export async function handOffCapture<T extends object>(
  capture: HandOffCapture,
  deps: HandOffDeps<T>,
): Promise<HandOffResult<T>> {
  const split = captureSegments(capture, deps.mediaText);
  const waits = split.waiting.length > 0 && deps.proceedWithoutMedia !== true;
  if (waits || split.segments.length === 0) return { status: 'waiting', waiting: split.waiting };
  const at = async <R>(stage: HandOffStage, run: () => Promise<R>) => {
    try {
      return { value: await run() };
    } catch (error) {
      if (captureFailureOf(error)) {
        return {
          failed: {
            status: 'failed',
            failureCode: 'E_NO_ZDR_PROVIDER',
            failureStage: stage,
          } as const,
        };
      }
      throw error;
    }
  };

  const { cleanup } = deps;
  let segments = split.segments;
  if (cleanup) {
    const cleaned = await at('cleaning', () =>
      Promise.all(
        cleanupRequests(split.segments, deps).map(async ({ segment, request }) => ({
          ...segment,
          text: await cleanup(segment, request),
        })),
      ),
    );
    if ('failed' in cleaned) return cleaned.failed;
    segments = cleaned.value;
  }

  const input = extractionInput({ segments, quarantined: split.quarantined }, deps);
  const extracted = await at('extracting', () => deps.extract(input));
  if ('failed' in extracted) return extracted.failed;
  return {
    status: 'extracted',
    items: extracted.value.map((item) => ({ ...item, derived: input.derived })),
    waiting: split.waiting,
  };
}
