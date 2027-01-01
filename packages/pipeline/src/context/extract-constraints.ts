// SPDX-License-Identifier: AGPL-3.0-only
// The inline-token constraints in the extract stage (03-ai §5.3 code-side rule 3, E2 F2.3 Behavior 2, T1.3-05). Before
// the call, `renderConstraints` fills the `{{constraints}}` slot of `extract.items`: the tokens the owner typed (E1 F1.3,
// `captureConstraints` of `@dawwen/core`), stated to the model as fixed. The model never sees a UUID (§5.3 rule 1): the
// workspace and the known people go as the context handles of this request (`W<n>`, `P<n>`), an unknown person as the
// words typed. After the call, once `validateExtractedItems` has run and the handles are mapped to ids,
// `enforceOnCapture` overwrites the constrained fields of every item whatever the model answered, and names the fields
// whose `item_field_locks` rows filing writes. So the slot only helps the model agree: a model that ignores it files
// nothing wrong.
import {
  type CaptureConstraints,
  type ConstrainedField,
  constrainedFields,
  type ItemPriority,
  type itemPersonRoleSchema,
  normalizeArabic,
} from '@dawwen/core';
import type { z } from 'zod';

const PERSON_HANDLE = /^P\d{1,3}$/;
const WORKSPACE_HANDLE = /^W\d{1,3}$/;

export interface ConstraintHandles {
  /** The handle of the constrained workspace in this request's context, as the handle map of §5.5 gives it. */
  workspace: string | null;
  /** The `P<n>` handle of the person a typed `@handle` is, or `null` for one that no known person has. */
  personOf: (handle: string) => string | null;
}

export interface ConstraintsSlot {
  workspace: string | null;
  priority: ItemPriority | null;
  tags: string[];
  people: { ref: string | null; mention: string }[];
}

/** What the slot holds, before it is written as JSON. Throws on a handle that is not one. */
export function constraintsSlotOf(
  constraints: CaptureConstraints,
  handles: ConstraintHandles,
): ConstraintsSlot {
  const workspace = constraints.workspace === null ? null : handles.workspace;
  if (constraints.workspace !== null && (workspace === null || !WORKSPACE_HANDLE.test(workspace))) {
    throw new Error('The constrained workspace has no W<n> handle in this request');
  }
  return {
    workspace,
    priority: constraints.priority,
    tags: [...constraints.tags],
    people: constraints.people.map((mention) => {
      const ref = handles.personOf(mention);
      if (ref !== null && !PERSON_HANDLE.test(ref)) throw new Error(`Not a person handle: ${ref}`);
      return { ref, mention };
    }),
  };
}

/**
 * The slot's text: one JSON object, `null` and `[]` for what the owner did not fix. JSON keeps a tag or a name exactly
 * as typed, whatever its script, and a token holds only letters, digits, `_`, `-` and `'`, so it cannot close the
 * object or add an instruction.
 */
export function renderConstraints(
  constraints: CaptureConstraints,
  handles: ConstraintHandles,
): string {
  return JSON.stringify(constraintsSlotOf(constraints, handles));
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
