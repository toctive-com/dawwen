// SPDX-License-Identifier: AGPL-3.0-only
// The answer of `text.cleanup` (03-ai §1.2, F2.2 "AI", prompt v1). Strings only: the model never gives an offset or a
// count (03-ai §3.7 item 4); code finds every pair in the raw and clean texts (`core/text/alignOffsets`, T2.2-04).
import { z } from 'zod';

/**
 * F2.2 "AI": the one list of replacement kinds. The meaning guard trusts only `self_correction` to remove a protected
 * token (F2.2 Behavior 4). Punctuation needs no entry. Prompt v1 puts Franco renderings in `franco_spans` and does not
 * ask for `franco` entries; the kind stays so a model that sends one still passes and the aligner can use it.
 */
export const CLEANUP_KINDS = [
  'self_correction',
  'glossary',
  'spelling',
  'filler',
  'franco',
] as const;
export type CleanupKind = (typeof CLEANUP_KINDS)[number];

/** Bounds on one answer, so a looping model fails the schema instead of filling the output budget. */
export const CLEANUP_MAX_SPANS = 100;
export const CLEANUP_MAX_REPLACEMENTS = 200;

export const francoSpanSchema = z.object({
  /** The run as typed, character for character from the raw text. */
  franco: z.string().min(1),
  /** Its Arabic-script rendering, character for character from `clean`. */
  arabic: z.string().min(1),
});

/** The kinds that may remove words; the others rewrite them, so their `clean` side is never empty. */
export const CLEANUP_REMOVING_KINDS: readonly CleanupKind[] = ['filler', 'self_correction'];

export const cleanupReplacementSchema = z
  .object({
    /** The changed words as in the raw text. */
    raw: z.string().min(1),
    /** The same words as in `clean`; `""` when they were removed (a filler or a self-correction). */
    clean: z.string(),
    kind: z.enum(CLEANUP_KINDS),
  })
  .refine(({ clean, kind }) => clean !== '' || CLEANUP_REMOVING_KINDS.includes(kind), {
    message: 'only a filler or a self-correction may remove words',
    path: ['clean'],
  });

export const cleanupResultSchema = z.object({
  /** Never empty: the stage sends no blank text, so an empty answer would wipe the note. */
  clean: z.string().min(1),
  franco_spans: z.array(francoSpanSchema).max(CLEANUP_MAX_SPANS),
  replacements: z.array(cleanupReplacementSchema).max(CLEANUP_MAX_REPLACEMENTS),
});

export type FrancoSpan = z.infer<typeof francoSpanSchema>;
export type CleanupReplacement = z.infer<typeof cleanupReplacementSchema>;
export type CleanupResult = z.infer<typeof cleanupResultSchema>;
