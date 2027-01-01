// SPDX-License-Identifier: AGPL-3.0-only
// What the person editor (E4 F4.4 Behaviors 1 and 3, T4.4-06) saves: the form as the owner typed it, checked, and turned
// into the commands of T4.4-03. Kept apart from the screen so that every rule is tested without rendering.
import {
  type createPerson,
  emailSchema,
  type linkPersonWorkspace,
  normalizePhone,
  PERSON_NAME_MAX,
  phoneFields,
  ROLE_TITLE_MAX,
  type unlinkPersonWorkspace,
  type updatePerson,
} from '@dawwen/core';
import type { z } from 'zod';
import { type Relationship, relationshipOf } from './directory';

/** The fields of the editor, as text: what the owner sees and types. */
export interface PersonForm {
  display_name: string;
  name_alt: string;
  phone: string;
  email: string;
  relationship: Relationship;
  notes: string;
  /** The businesses the person works with, by workspace id, each with a role ("" for none). */
  workspaces: Readonly<Record<string, string>>;
}

/** A person as the editor reads them (`PERSON_QUERY`). */
export interface EditedPerson {
  id: string;
  display_name: string;
  name_alt: string | null;
  phone_e164: string | null;
  email: string | null;
  relationship: string;
  notes: string | null;
}

export const EMPTY_FORM: PersonForm = {
  display_name: '',
  name_alt: '',
  phone: '',
  email: '',
  relationship: 'other',
  notes: '',
  workspaces: {},
};

/** The form of a saved person and their business links. */
export function formOf(
  person: EditedPerson,
  links: readonly { workspace_id: string; role_title: string | null }[],
): PersonForm {
  return {
    display_name: person.display_name,
    name_alt: person.name_alt ?? '',
    phone: person.phone_e164 ?? '',
    email: person.email ?? '',
    relationship: relationshipOf(person.relationship),
    notes: person.notes ?? '',
    workspaces: Object.fromEntries(links.map((link) => [link.workspace_id, link.role_title ?? ''])),
  };
}

/** A workspace as the editor reads it (`EDITOR_WORKSPACES_QUERY`). */
export interface ChoiceRow {
  id: string;
  name: string;
  kind: string;
  color: string | null;
  icon: string | null;
  archived_at: string | null;
}

/**
 * The businesses the editor offers (F4.4 Behavior 1): live ones, and an archived one only while the person is linked to
 * it, so that a save never drops an old link. The personal workspace is no business: a person with no link is personal.
 */
export function businessChoices(
  rows: readonly ChoiceRow[],
  linked: Readonly<Record<string, string>>,
): ChoiceRow[] {
  return rows.filter(
    (row) => row.kind !== 'personal' && (row.archived_at === null || row.id in linked),
  );
}

/** What the editor says next to a field. A phone that does not parse is no error of the form: the person is saved. */
export type FieldProblem = 'required' | 'too_long' | 'email';
export type FormProblems = Partial<
  Record<'display_name' | 'name_alt' | 'email' | `role:${string}`, FieldProblem>
>;

/** The checks that stop a save. The commands check the same again; this gives the owner the reason at the field. */
export function problemsOf(form: PersonForm): FormProblems {
  const problems: FormProblems = {};
  const name = form.display_name.trim();
  if (name === '') problems.display_name = 'required';
  else if (name.length > PERSON_NAME_MAX) problems.display_name = 'too_long';
  if (form.name_alt.trim().length > PERSON_NAME_MAX) problems.name_alt = 'too_long';
  const email = form.email.trim();
  if (email !== '' && !emailSchema.safeParse(email).success) problems.email = 'email';
  for (const [workspace, role] of Object.entries(form.workspaces)) {
    if (role.trim().length > ROLE_TITLE_MAX) problems[`role:${workspace}`] = 'too_long';
  }
  return problems;
}

/**
 * How a typed phone reads, for the hint under the field while typing: its E.164 form when it parses (with "+20" for
 * an Egyptian number typed without it), `invalid` when it does not, nothing when it is empty.
 */
export function phonePreview(typed: string): { e164: string } | 'invalid' | null {
  const phone = normalizePhone(typed);
  if (phone.ok) return { e164: phone.e164 };
  return phone.reason === 'empty' ? null : 'invalid';
}

type CreateArgs = z.input<typeof createPerson.args>;
type UpdateArgs = z.input<typeof updatePerson.args>;
type LinkArgs = z.input<typeof linkPersonWorkspace.args>;
type UnlinkArgs = z.input<typeof unlinkPersonWorkspace.args>;

/** One command to write, in order. */
export type PersonWrite =
  | { command: 'create'; args: CreateArgs }
  | { command: 'update'; args: UpdateArgs }
  | { command: 'link'; args: LinkArgs }
  | { command: 'unlink'; args: UnlinkArgs };

export interface SavePlan {
  writes: PersonWrite[];
  /** The typed phone did not parse: it was kept in the notes, and the field says so (F4.4-AC2). */
  isPhoneInvalid: boolean;
  /** The form as it is after the save: the notes may hold the phone now, and the number is in its E.164 form. */
  saved: PersonForm;
}

const orNull = (text: string): string | null => (text.trim() === '' ? null : text.trim());

/** The number a form's phone stands for in the row: an invalid one left in the field after a save is none. */
function storedPhone(typed: string): string | null {
  const phone = normalizePhone(typed);
  return phone.ok ? phone.e164 : null;
}

/**
 * The commands that make the saved person what the form says. A new person (`before` is null) is one `people.create`
 * with their businesses; an edit sends only the changed fields (02 §3.4 rule 2: edits of other fields on other devices
 * survive) and links, unlinks or re-roles only the changed businesses.
 */
export function planSave(id: string, before: PersonForm | null, form: PersonForm): SavePlan {
  const typedPhone = form.phone.trim();
  // Every save parses the number again: one that still does not parse keeps its error, and is not added to the notes
  // twice.
  const phone = phoneFields(typedPhone, orNull(form.notes));
  const fields = {
    display_name: form.display_name.trim(),
    name_alt: orNull(form.name_alt),
    phone_e164: phone.phone_e164,
    email: orNull(form.email),
    relationship: form.relationship,
    notes: phone.notes,
  };
  const saved: PersonForm = {
    ...form,
    display_name: fields.display_name,
    name_alt: fields.name_alt ?? '',
    // An invalid number stays in the field with its error, so the owner can correct it.
    phone: phone.invalid ? typedPhone : (fields.phone_e164 ?? ''),
    email: fields.email ?? '',
    notes: fields.notes ?? '',
    workspaces: Object.fromEntries(
      Object.entries(form.workspaces).map(([workspace, role]) => [workspace, role.trim()]),
    ),
  };
  const writes: PersonWrite[] = [];

  if (before === null) {
    const workspaces = Object.entries(saved.workspaces)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([workspace_id, role]) => ({ workspace_id, ...(role ? { role_title: role } : {}) }));
    const set = Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== null),
    ) as typeof fields;
    writes.push({
      command: 'create',
      args: { id, ...set, ...(workspaces.length > 0 ? { workspaces } : {}) },
    });
    return { writes, isPhoneInvalid: phone.invalid, saved };
  }

  const was = {
    display_name: before.display_name.trim(),
    name_alt: orNull(before.name_alt),
    phone_e164: storedPhone(before.phone),
    email: orNull(before.email),
    relationship: before.relationship,
    notes: orNull(before.notes),
  };
  const patch = Object.fromEntries(
    Object.entries(fields).filter(([field, value]) => was[field as keyof typeof was] !== value),
  );
  if (Object.keys(patch).length > 0) writes.push({ command: 'update', args: { id, patch } });

  const workspaces = new Set([...Object.keys(before.workspaces), ...Object.keys(saved.workspaces)]);
  for (const workspace_id of [...workspaces].sort()) {
    const old = before.workspaces[workspace_id];
    const role = saved.workspaces[workspace_id];
    if (role === undefined) {
      writes.push({ command: 'unlink', args: { person_id: id, workspace_id } });
    } else if (old === undefined) {
      writes.push({
        command: 'link',
        args: { person_id: id, workspace_id, ...(role ? { role_title: role } : {}) },
      });
    } else if (old.trim() !== role) {
      writes.push({
        command: 'link',
        args: { person_id: id, workspace_id, role_title: orNull(role) },
      });
    }
  }
  return { writes, isPhoneInvalid: phone.invalid, saved };
}
