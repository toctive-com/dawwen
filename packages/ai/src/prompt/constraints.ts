// SPDX-License-Identifier: AGPL-3.0-only
// The `{{constraints}}` slot of `extract.items` (03-ai §5.3 code-side rule 3, E2 F2.3 Behavior 2): the inline tokens
// the owner typed (E1 F1.3), stated to the model as fixed. The model never sees a UUID (§5.3 rule 1): the workspace and
// the known people go as the context handles of this request (`W<n>`, `P<n>`), an unknown person as the words typed.
// The slot only helps the model agree; code overwrites the fields whatever it answers (`enforceConstraints` of
// `@dawwen/core`), so a model that ignores it files nothing wrong.
import type { CaptureConstraints } from '@dawwen/core';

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
  priority: 1 | 2 | 3 | 4 | null;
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
