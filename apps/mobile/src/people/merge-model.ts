// SPDX-License-Identifier: AGPL-3.0-only
// What the merge screen (E4 F4.4 Behavior 6, T4.4-08) shows and sends, kept apart from the screen so that every rule is
// tested without rendering: the fields that differ, side by side, and the one the owner keeps of each; the `patch` of
// `people.merge`; how many links, names, facts and businesses move, from what this device has synced; and the undo,
// from what the command recorded on this device, in the order and with the guards of core's `mergeUndo`.
import { type Change, type mergePeople, mergeUndo } from '@dawwen/core';
import type { z } from 'zod';
import {
  type AliasRow,
  isLiveAlias,
  keysOf,
  type LinkRow,
  type PersonDetailRow,
  type PersonWorkspaceRow,
  relationshipOf,
} from './directory';

/** The two people of the merge, with every field the owner can choose from. */
export const MERGE_PEOPLE_QUERY =
  'SELECT id, display_name, name_alt, relationship, notes, last_interaction_at, phone_e164, email, wa_id ' +
  'FROM people WHERE id IN (?, ?) AND deleted_at IS NULL';

/** The live links of the two people to live items, in every role: what moves, and what both already have. */
export const MERGE_ITEM_LINKS_QUERY =
  'SELECT item_id, person_id, role FROM item_people WHERE person_id IN (?, ?) AND deleted_at IS NULL ' +
  'AND item_id IN (SELECT id FROM items WHERE deleted_at IS NULL)';

/** The facts about the two people (F3.6, D-052). The server moves them with the merge, whatever their status. */
export const MERGE_FACTS_QUERY =
  "SELECT subject_id, status FROM memory_facts WHERE subject_type = 'person' AND subject_id IN (?, ?)";

export interface FactRow {
  subject_id: string;
  status: string;
}

/** The fields of a person the owner chooses between, in the order of the editor (F4.4 Behavior 1). */
export const MERGE_FIELDS = [
  'display_name',
  'name_alt',
  'phone_e164',
  'email',
  'wa_id',
  'relationship',
  'notes',
] as const;
export type MergeField = (typeof MERGE_FIELDS)[number];

/** The value of a field as the chooser compares and shows it: empty is none, an unknown relationship is `other`. */
export function valueOf(person: PersonDetailRow, field: MergeField): string | null {
  if (field === 'relationship') return relationshipOf(person.relationship);
  const value = person[field];
  return value === null || value.trim() === '' ? null : value;
}

/**
 * A field where the two people differ and the one that goes has something to give: the owner chooses between them. A
 * field the one that goes has empty stays as the one that stays has it, with nothing to choose.
 */
export interface FieldChoice {
  field: MergeField;
  /** The value of the person that stays: null when empty. */
  kept: string | null;
  /** The value of the person that goes. */
  other: string;
  /** Whether the owner keeps the value of the person that goes. */
  takesOther: boolean;
}

/**
 * The choices of a merge of `other` into `kept`. `chosen` has, per field, the id of the person whose value the owner
 * picked; a field not picked yet keeps the value of the person that stays, or takes the other's when it has none.
 */
export function fieldChoicesOf(
  kept: PersonDetailRow,
  other: PersonDetailRow,
  chosen: Readonly<Partial<Record<MergeField, string>>>,
): FieldChoice[] {
  return MERGE_FIELDS.flatMap((field): FieldChoice[] => {
    const mine = valueOf(kept, field);
    const theirs = valueOf(other, field);
    if (theirs === null || theirs === mine) return [];
    const picked = chosen[field];
    const takesOther = picked === undefined ? mine === null : picked === other.id;
    return [{ field, kept: mine, other: theirs, takesOther }];
  });
}

type MergeArgs = z.input<typeof mergePeople.args>;
type MergePatch = NonNullable<MergeArgs['patch']>;

/** The arguments of `people.merge`: only the fields the person that stays takes from the other one. */
export function mergeArgsOf(
  kept: Pick<PersonDetailRow, 'id'>,
  other: Pick<PersonDetailRow, 'id'>,
  choices: readonly FieldChoice[],
): MergeArgs {
  const patch: MergePatch = {};
  for (const choice of choices) {
    if (!choice.takesOther) continue;
    if (choice.field === 'relationship') patch.relationship = relationshipOf(choice.other);
    else patch[choice.field] = choice.other;
  }
  return {
    into: kept.id,
    ids: [other.id],
    ...(Object.keys(patch).length > 0 && { patch }),
  };
}

/** What a merge moves to the person that stays, as this device knows it before the merge. */
export interface MergePreview {
  /** Live items linked to the person that goes. */
  items: number;
  /** Of those, the items the person that stays is on already. */
  sharedItems: number;
  /** The names of the person that goes that the one that stays does not have yet, as written. */
  names: string[];
  /** Facts about the person that goes, accepted or suggested (D-052). */
  facts: number;
  /** Businesses of the person that goes that the one that stays does not work with yet. */
  businesses: number;
}

export function mergePreviewOf({
  kept,
  other,
  links,
  aliases,
  facts,
  workspaceLinks,
  now,
}: {
  kept: PersonDetailRow;
  other: PersonDetailRow;
  links: readonly LinkRow[];
  aliases: readonly AliasRow[];
  facts: readonly FactRow[];
  workspaceLinks: readonly PersonWorkspaceRow[];
  now: number;
}): MergePreview {
  const itemsOf = (personId: string) =>
    new Set(links.filter((link) => link.person_id === personId).map((link) => link.item_id));
  const moving = itemsOf(other.id);
  const staying = itemsOf(kept.id);

  // A name the person that stays is called by already, in any spelling that folds the same, adds nothing.
  const namesOf = (person: PersonDetailRow, visibleOnly: boolean) => {
    const own = [person.display_name, person.name_alt].filter((name): name is string => !!name);
    const named = aliases
      .filter((alias) => alias.entity_id === person.id && isLiveAlias(alias, now))
      .filter((alias) => !visibleOnly || alias.source !== 'pipeline');
    return { own, named };
  };
  const mine = namesOf(kept, false);
  const known = new Set([
    ...mine.own.flatMap(keysOf),
    ...mine.named.flatMap((alias) => [...keysOf(alias.alias), alias.alias_norm]),
  ]);
  const theirs = namesOf(other, true);
  const names: string[] = [];
  const seen = new Set<string>();
  for (const name of [...theirs.own, ...theirs.named.map((alias) => alias.alias)]) {
    const keys = keysOf(name);
    if (keys.length === 0 || keys.some((key) => known.has(key) || seen.has(key))) continue;
    for (const key of keys) seen.add(key);
    names.push(name);
  }

  const businessesOf = (personId: string) =>
    new Set(workspaceLinks.filter((l) => l.person_id === personId).map((l) => l.workspace_id));
  const keptBusinesses = businessesOf(kept.id);

  return {
    items: moving.size,
    sharedItems: [...moving].filter((id) => staying.has(id)).length,
    names,
    facts: facts.filter((fact) => fact.subject_id === other.id && fact.status !== 'rejected')
      .length,
    businesses: [...businessesOf(other.id)].filter((id) => !keptBusinesses.has(id)).length,
  };
}

/** One command of the undo of a merge. */
export interface UndoStep {
  name: string;
  args: Record<string, unknown>;
}

/**
 * The undo of a merge, from the changes `people.merge` recorded on this device, as `mergeUndo` of core orders and
 * guards it for commands that the server settles one by one: `people.unmerge` first, with the fields of the person
 * that stayed, then the links, each only while the person that went is live again. So when the server refuses the
 * unmerge, nothing of the undo changes anything (docs/commands.md, `people.merge`).
 */
export function mergeUndoSteps(changes: readonly Change[]): UndoStep[] {
  return mergeUndo(changes).map(({ name, args }) => ({
    name,
    args: args as Record<string, unknown>,
  }));
}
