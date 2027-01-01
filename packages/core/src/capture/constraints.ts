// SPDX-License-Identifier: AGPL-3.0-only
// The inline tokens of a capture as hard constraints of the pipeline (E1 F1.3 "Inline tokens", T1.3-05; 03-ai §5.3
// code-side rule 3; E2 F2.3 Behavior 2). The pipeline parses the capture again with `parseInlineTokens`, as the
// authority, and never takes tokens from a device: what the sheet showed as chips is only a preview. The constraints go
// into `extract.items` as `{clean_text, now, context, constraints}` and are stated in the prompt as fixed; after the
// call, code overwrites the model's fields with them whatever it answered, and filing writes one `item_field_locks` row
// per constrained field (02 §2.4, §3.4 rule 6), so neither the pipeline nor the agent changes them later.
//
// Only the owner's own words give constraints: `raw_text` and the `self` parts. A `#tag` or `@name` inside external
// content (a forwarded chat, an e-mail) is someone else's text, not the owner's instruction (02 §9.3), so it is read as
// text like any other word and fixes nothing.
import { z } from 'zod';
import { type ItemPriority, type itemPersonRoleSchema, itemPrioritySchema } from '../enums.js';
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

/** One person of an extracted item, after the handle map of 03-ai §5.3 rule 1 (`ref` → `person_id`). */
export interface ConstrainablePerson {
  person_id: string | null;
  /** As said or written ("الواد حسن", "7assan"). */
  mention: string;
  role: z.infer<typeof itemPersonRoleSchema>;
}

/** The fields of an extracted item that constraints fix, after the handle map (03-ai §5.3 rule 1). */
export interface ConstrainableItem {
  workspace_id: string | null;
  priority: ItemPriority | null;
  tags: readonly string[];
  people: readonly ConstrainablePerson[];
}

export interface EnforceOptions {
  /**
   * The person of a handle, by the F2.6 alias lookup, or `null` when no one has it: that person is then proposed, never
   * made (F1.3 edge case "@name that matches no person", D-050).
   */
  personOf: (handle: string) => string | null;
}

export interface Enforced<T> {
  item: T;
  /** The fields to lock on the filed item: every constrained field, whatever the model answered. */
  locked: ConstrainedField[];
  /** The fields where the model's answer differed from the constraint and was overwritten, for the eval and the log. */
  overridden: ConstrainedField[];
}

const norm = (value: string): string => normalizeArabic(value.replace(/^[@＠#＃]/u, ''));

const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  const left = new Set(a);
  return left.size === new Set(b).size && [...b].every((value) => left.has(value));
};

/**
 * The people of a constrained item: exactly the typed people, in typed order. A model entry for the same person (same
 * `person_id`, or the same handle once normalized) keeps its role and the words it was said with; a typed person the
 * model missed is `mentioned` (the role of a plain `@name`, as `items.create` links it).
 */
function constrainedPeople(
  model: readonly ConstrainablePerson[],
  handles: readonly string[],
  personOf: EnforceOptions['personOf'],
): ConstrainablePerson[] {
  const out: ConstrainablePerson[] = [];
  const seen = new Set<string>();
  for (const handle of handles) {
    const personId = personOf(handle);
    const matches = model.filter((one) =>
      personId !== null
        ? one.person_id === personId ||
          (one.person_id === null && norm(one.mention) === norm(handle))
        : one.person_id === null && norm(one.mention) === norm(handle),
    );
    const entries =
      matches.length > 0
        ? matches.map((one) => ({ ...one, person_id: personId }))
        : [{ person_id: personId, mention: handle, role: 'mentioned' as const }];
    for (const entry of entries) {
      const key = `${entry.person_id ?? `?${norm(handle)}`}|${entry.role}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(entry);
    }
  }
  return out;
}

const peopleKeys = (people: readonly ConstrainablePerson[]): string[] =>
  people.map((one) => `${one.person_id ?? `?${norm(one.mention)}`}|${one.role}`);

/**
 * Overwrites the constrained fields of one extracted item with the constraint values, whatever the model answered
 * (03-ai §5.3 rule 3): `workspace_id` and `priority` become the constraint, `tags` the typed tags, `people` the typed
 * people (see `constrainedPeople`). A field without a constraint is left as the model gave it. The item is not changed
 * in place.
 */
export function enforceConstraints<T extends ConstrainableItem>(
  item: T,
  constraints: CaptureConstraints,
  { personOf }: EnforceOptions,
): Enforced<T> {
  const locked = constrainedFields(constraints);
  const overridden: ConstrainedField[] = [];
  let next: T = item;
  for (const field of locked) {
    if (field === 'workspace') {
      if (item.workspace_id !== constraints.workspace) overridden.push(field);
      next = { ...next, workspace_id: constraints.workspace };
    } else if (field === 'priority') {
      if (item.priority !== constraints.priority) overridden.push(field);
      next = { ...next, priority: constraints.priority };
    } else if (field === 'tags') {
      if (!sameSet(item.tags.map(norm), constraints.tags.map(norm))) overridden.push(field);
      next = { ...next, tags: [...constraints.tags] };
    } else {
      const people = constrainedPeople(item.people, constraints.people, personOf);
      if (!sameSet(peopleKeys(item.people), peopleKeys(people))) overridden.push(field);
      next = { ...next, people };
    }
  }
  return { item: next, locked, overridden };
}

/**
 * The constraints over every item of a capture: they are the capture's, so each item filed from it gets them. The
 * handle lookup runs once per handle.
 */
export function enforceOnCapture<T extends ConstrainableItem>(
  items: readonly T[],
  constraints: CaptureConstraints,
  { personOf }: EnforceOptions,
): Enforced<T>[] {
  const cache = new Map<string, string | null>();
  const cached = (handle: string): string | null => {
    const key = norm(handle);
    if (!cache.has(key)) cache.set(key, personOf(handle));
    return cache.get(key) ?? null;
  };
  return items.map((item) => enforceConstraints(item, constraints, { personOf: cached }));
}
