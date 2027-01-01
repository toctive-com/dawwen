// SPDX-License-Identifier: AGPL-3.0-only
// The inline tokens of a capture as hard constraints of the pipeline (E1 F1.3 "Inline tokens", T1.3-05; 03-ai §5.3
// code-side rule 3; E2 F2.3 Behavior 2): the contract. The pipeline parses the capture again with `parseInlineTokens`,
// as the authority, and never takes tokens from a device: what the sheet showed as chips is only a preview. The
// constraints go into `extract.items` as `{clean_text, now, context, constraints}` and are stated in the prompt as
// fixed; after the call, code overwrites the model's fields with them whatever it answered, and filing writes one
// `item_field_locks` row per constrained field (02 §2.4, §3.4 rule 6), so neither the pipeline nor the agent changes
// them later. The prompt slot and the overwrite are stage code, in `@dawwen/pipeline` (`context/extract-constraints`).
//
// Only the owner's own words give constraints: `raw_text` and the `self` parts. A `#tag` or `@name` inside external
// content (a forwarded chat, an e-mail) is someone else's text, not the owner's instruction (02 §9.3), so it is read as
// text like any other word and fixes nothing.
import { z } from 'zod';
import { itemPrioritySchema } from '../enums.js';
import { idSchema } from '../ids.js';
import { normalizeArabic } from '../text/normalize.js';
import { tagNameSchema } from '../tags/commands.js';
import { CAPTURE_TEXT_MAX } from './limits.js';
import { parseInlineTokens } from './inline-tokens.js';

/** The fields a constraint fixes, as `item_field_locks.field` names them (the names of `LOCKED_ON_CREATE`, and `workspace`). */
export const CONSTRAINED_FIELDS = ['workspace', 'priority', 'tags', 'people'] as const;
export type ConstrainedField = (typeof CONSTRAINED_FIELDS)[number];

/** More than this many distinct tags or people in one capture is no typed capture: the rest are not constraints. */
export const CAPTURE_CONSTRAINTS_MAX = 50;

const handleSchema = z.string().trim().min(1).max(CAPTURE_TEXT_MAX);
const uniqueByNorm = (values: readonly string[]): boolean =>
  new Set(values.map((value) => normalizeArabic(value))).size === values.length;

/**
 * The constraints of one capture, the `constraints` input of `extract.items` (03-ai §5.3 rule 3). Tags and people keep
 * the spelling typed, without the sign, first spelling of each normalized form; people are handles ("7assan"), which
 * the F2.6 alias lookup turns into people. `workspace` is set only when the capture fixes it; a `workspace_hint_id`
 * is a prior of routing (F2.6), not a constraint.
 */
export const captureConstraintsSchema = z.strictObject({
  workspace: idSchema.nullable(),
  priority: itemPrioritySchema.nullable(),
  tags: z
    .array(tagNameSchema)
    .max(CAPTURE_CONSTRAINTS_MAX)
    .refine(uniqueByNorm, { message: 'A tag is given twice' }),
  people: z
    .array(handleSchema)
    .max(CAPTURE_CONSTRAINTS_MAX)
    .refine(uniqueByNorm, { message: 'A person is given twice' }),
});
export type CaptureConstraints = z.infer<typeof captureConstraintsSchema>;

export const NO_CONSTRAINTS: CaptureConstraints = Object.freeze({
  workspace: null,
  priority: null,
  tags: [],
  people: [],
});

/** The fields that `constraints` fixes, in `CONSTRAINED_FIELDS` order: the `item_field_locks` rows of each filed item. */
export function constrainedFields(constraints: CaptureConstraints): ConstrainedField[] {
  const set: Record<ConstrainedField, boolean> = {
    workspace: constraints.workspace !== null,
    priority: constraints.priority !== null,
    tags: constraints.tags.length > 0,
    people: constraints.people.length > 0,
  };
  return CONSTRAINED_FIELDS.filter((field) => set[field]);
}

export const hasConstraints = (constraints: CaptureConstraints): boolean =>
  constrainedFields(constraints).length > 0;

/** What the pipeline reads of a capture row (02 §2.5). */
export interface ConstrainedCapture {
  raw_text: string | null;
  parts: readonly { ix: number; role: string; text?: string | null | undefined }[] | null;
}

/**
 * The owner's own words of a capture: `raw_text`, then the text of each `self` part in `ix` order, a line apart.
 * External parts are left out. A line break ends a token, so no token is made across two parts.
 */
export function ownerTextOf({ raw_text, parts }: ConstrainedCapture): string {
  const own = [...(parts ?? [])]
    .filter((part) => part.role === 'self' && typeof part.text === 'string')
    .sort((a, b) => a.ix - b.ix)
    .map((part) => part.text as string);
  return [raw_text ?? '', ...own].filter((text) => text.trim() !== '').join('\n');
}

const firstN = <T>(values: readonly T[]): T[] => values.slice(0, CAPTURE_CONSTRAINTS_MAX);

/**
 * The constraints of a capture, parsed from the owner's own words. `workspace` is the workspace the caller fixes, if
 * any (`null` by default: see `captureConstraintsSchema`). A tag too long for a tag name is not a constraint; it stays
 * text.
 */
export function captureConstraints(
  capture: ConstrainedCapture,
  { workspace = null }: { workspace?: string | null } = {},
): CaptureConstraints {
  const parsed = parseInlineTokens(ownerTextOf(capture));
  return captureConstraintsSchema.parse({
    workspace,
    priority: parsed.priority,
    tags: firstN(parsed.tags.filter((tag) => tagNameSchema.safeParse(tag).success)),
    people: firstN(parsed.people),
  });
}
