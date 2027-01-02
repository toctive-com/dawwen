// SPDX-License-Identifier: AGPL-3.0-only
// Merging people (E4 F4.4 Behavior 6, T4.4-07): `people.merge` moves everything of the people that go to the person
// that stays, in one action group that one undo reverts (F4.4-AC3). It runs offline (02 §3.4.1 "Organization"): the
// command writes what a device holds (the links of items and of businesses, the people), and the server fixes up what
// only it holds, in the same transaction (`packages/db/src/commands/person-merge.ts`): the aliases, the last
// interaction, and later the tables of F3.6, F8.3, F8.4 and F9.4 that name a person.
import { z } from 'zod';
import {
  type AnyCommand,
  type Change,
  type CommandContext,
  defineCommand,
  type Inverse,
} from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Json, Row } from '../commands/repo.js';
import { idSchema } from '../ids.js';
import { itemPersonId } from '../items/create.js';
import {
  invertWorkspaceLink,
  PEOPLE_MERGE_MAX,
  PERSON_EDITABLE,
  personPatchFields,
  personWorkspaceId,
  relinkPersonItem,
  removePersonItemLinks,
  updatePerson,
} from './commands.js';

/** Called only when a change is undone, so it may name a command defined further down. */
const inverse = ({ name, v }: AnyCommand, args: Json): Inverse => ({ name, v, args });

const text = (value: Json | undefined): string => (typeof value === 'string' ? value : '');

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Rows in the order of a column: the device and the server write, and the undo takes back, the same order. */
const orderBy = (column: string) => (a: Row, b: Row) => byId(text(a[column]), text(b[column]));

const MERGE_TOUCHES = {
  people: ['deleted_at', ...PERSON_EDITABLE],
  item_people: ['item_id', 'person_id', 'role', 'deleted_at'],
  person_workspaces: ['person_id', 'workspace_id', 'role_title', 'deleted_at'],
} as const;

type MergeContext = CommandContext<typeof MERGE_TOUCHES>;

/**
 * Moves the live links of items of the people that go to the person that stays, item by item in the order of their ids
 * (people, then items, then links, as every person command locks them). An item that has both keeps one link per role:
 * the one of the person that stays, made live again when it was removed (§2.3).
 */
async function moveItemLinks(
  context: MergeContext,
  into: string,
  merged: readonly string[],
): Promise<void> {
  const links: Row[] = [];
  for (const personId of merged) {
    links.push(...(await context.find('item_people', { person_id: personId, deleted_at: null })));
  }
  const items = [...new Set(links.map((link) => text(link['item_id'])))].sort(byId);
  for (const itemId of items) {
    await context.lock('items', itemId);
    const ofItem = links.filter((link) => link['item_id'] === itemId).sort(orderBy('id'));
    for (const old of ofItem) {
      const id = text(old['id']);
      // Read again under the lock of the item: a link that a concurrent command took off meanwhile stays off.
      const current = await context.lock('item_people', id);
      if (current?.['deleted_at'] !== null) continue;
      await context.update('item_people', id, { deleted_at: context.now });
      const role = text(current['role']);
      const kept = itemPersonId(context.session.tenantId, itemId, into, role);
      const row = await context.lock('item_people', kept);
      if (!row) {
        await context.insert('item_people', {
          id: kept,
          item_id: itemId,
          person_id: into,
          role,
        });
      } else {
        await context.update('item_people', kept, { deleted_at: null });
      }
    }
  }
}

/**
 * Moves the live links of businesses of the people that go to the person that stays. A business both have keeps the
 * link of the person that stays with its role, or the role of the other one when it has none.
 */
async function moveWorkspaceLinks(
  context: MergeContext,
  into: string,
  links: readonly Row[],
): Promise<void> {
  for (const old of links) {
    const id = text(old['id']);
    const current = await context.lock('person_workspaces', id);
    if (current?.['deleted_at'] !== null) continue;
    await context.update('person_workspaces', id, { deleted_at: context.now });
    const workspaceId = text(current['workspace_id']);
    const role = current['role_title'] ?? null;
    const kept = personWorkspaceId(context.session.tenantId, into, workspaceId);
    const row = await context.lock('person_workspaces', kept);
    if (!row) {
      await context.insert('person_workspaces', {
        id: kept,
        person_id: into,
        workspace_id: workspaceId,
        role_title: role,
      });
    } else if (row['deleted_at'] !== null) {
      // A link the person that stays had once: its old role is older than the live one that comes.
      await context.update('person_workspaces', kept, { deleted_at: null, role_title: role });
    } else if (row['role_title'] === null && role !== null) {
      await context.update('person_workspaces', kept, { role_title: role });
    }
  }
}

/** The live links of businesses of the people, by person and then by business. */
async function workspaceLinksOf(
  context: CommandContext,
  merged: readonly string[],
): Promise<Row[]> {
  const links: Row[] = [];
  for (const personId of merged) {
    const own = await context.find('person_workspaces', { person_id: personId, deleted_at: null });
    links.push(...own.sort(orderBy('workspace_id')));
  }
  return links;
}

/**
 * Merges people into one (F4.4 Behavior 6): the links of items (`item_people`) and of businesses (`person_workspaces`)
 * of `ids` go to `into`, `ids` are deleted softly, and `patch` gives `into` the fields that the owner chose in the
 * side-by-side preview. The server moves their aliases to `into` in the same transaction, so each name routes to the
 * person that stays, and gives it the latest `last_interaction_at`. Always `bulk`: the screen and the agent confirm it.
 *
 * Locks: the people in the order of their ids, then each item in the order of its id before its links, then the
 * businesses of the links in the order of their ids before those links (as `people.linkWorkspace` locks a person
 * before a business, and `items.restore` an item before its workspace). So a concurrent merge, edit, delete, relink or
 * link of the same people waits for it instead of deadlocking. One conflict is known and older than this command:
 * `items.create` locks its workspace before its people, so a create that names a person that goes, in a business the
 * merge links the person that stays to, can deadlock with it (40P01, one of the two fails and is retried), as it can
 * with `people.linkWorkspace`.
 *
 * Writes the links first, then the people that go, and the fields of the person that stays last: the undo runs
 * backwards, so it gives the fields back, brings the people back (`people.unmerge`, whose server part gives back the
 * aliases), and only then puts each link back where it was.
 */
export const mergePeople = defineCommand({
  name: 'people.merge',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    /** The person that stays. */
    into: idSchema,
    /** The people that go. */
    ids: z.array(idSchema).min(1).max(PEOPLE_MERGE_MAX),
    /** The fields of `into` that the owner chose from the people that go. Missing: `into` keeps its own. */
    patch: z.strictObject(personPatchFields).optional(),
  }),
  touches: MERGE_TOUCHES,
  run: async (context, { into, ids, patch }) => {
    if (new Set(ids).size !== ids.length) throw new CommandError('E_INVALID_ARGS', ['ids']);
    const merged = [...ids].sort(byId);
    const people = new Map<string, Row | undefined>();
    for (const personId of [...new Set([into, ...merged])].sort(byId)) {
      people.set(personId, await context.lock('people', personId));
    }
    // After the reads: a person of another tenant is not found, whatever the other arguments are.
    for (const personId of merged) {
      const person = people.get(personId);
      if (!person || person['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['ids']);
    }
    const kept = people.get(into);
    if (!kept || kept['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['into']);
    if (merged.includes(into)) throw new CommandError('E_INVALID_ARGS', ['into']);

    // Under the locks of the people, no command makes them another link: every one locks its person first.
    await moveItemLinks(context, into, merged);
    const links = await workspaceLinksOf(context, merged);
    // A new link locks its business (a share lock of the insert): the businesses after the items, as `items.restore`
    // locks an item before its workspace, and after the people, as `people.linkWorkspace` does.
    const businesses = [...new Set(links.map((link) => text(link['workspace_id'])))].sort(byId);
    for (const workspaceId of businesses) await context.lock('workspaces', workspaceId);
    await moveWorkspaceLinks(context, into, links);
    for (const personId of merged) {
      await context.update('people', personId, { deleted_at: context.now });
    }
    if (patch && Object.keys(patch).length > 0) await context.update('people', into, patch);
  },
  invert: invertMerge,
});

/** The undo of one change of a merge: a link goes back where it was, a person that went comes back. */
function invertMerge(change: Change): Inverse | undefined {
  const { entity_type, entity_id, before, after } = change;
  if (entity_type === 'item_people') {
    return before === null || after['deleted_at'] === null
      ? inverse(removePersonItemLinks, { link_ids: [entity_id] })
      : inverse(relinkPersonItem, { link_id: entity_id });
  }
  if (entity_type === 'person_workspaces') return invertWorkspaceLink(change);
  if (entity_type !== 'people') return undefined;
  if (Object.hasOwn(after, 'deleted_at')) return inverse(unmergePerson, { id: entity_id });
  // The person that stays may be deleted by the time of the undo: their fields stay, the rest goes back.
  return before
    ? inverse(updatePerson, { id: entity_id, patch: before, if_live: true })
    : undefined;
}

/**
 * The undo of a merge for one person that went: the person comes back. On the server, the first of them that comes back
 * also gives back the aliases of the merge as they were and the `last_interaction_at` of the person that stayed; the
 * rest of the undo puts the links back. Only an undo runs it.
 *
 * For a device that sends the steps of an undo one by one (`mergeUndo`), one command brings back every person of the
 * merge (`others`: the rest of them, also refused with `E_PERSON_MERGED` on the server when they went by another merge)
 * and gives the person that stayed back the fields that the merge chose (`restore_into`). It is all or nothing: when
 * one of the people is not found (erased since) or the server refuses the unmerge (`E_PERSON_MERGED`), nobody comes
 * back and no field goes back. A person that stayed and is deleted since keeps their fields.
 */
export const unmergePerson = defineCommand({
  name: 'people.unmerge',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: idSchema,
    /** The other people of the same merge: they come back in this command, or nobody does. */
    others: z
      .array(idSchema)
      .min(1)
      .max(PEOPLE_MERGE_MAX - 1)
      .optional(),
    restore_into: z
      .strictObject({
        id: idSchema,
        patch: z.strictObject(personPatchFields).refine((patch) => Object.keys(patch).length > 0),
      })
      .optional(),
  }),
  touches: { people: ['deleted_at', ...PERSON_EDITABLE] },
  run: async (context, { id, others = [], restore_into }) => {
    const back = [id, ...others];
    // The people in the order of their ids, as the merge locked them; every one is read before anything is written.
    const ids = [...new Set([...back, ...(restore_into ? [restore_into.id] : [])])].sort(byId);
    const rows = new Map<string, Row | undefined>();
    for (const personId of ids) rows.set(personId, await context.lock('people', personId));
    // After the reads: a person of another tenant is not found, whatever the other arguments are.
    if (back.some((personId) => !rows.get(personId))) {
      throw new CommandError('E_NOT_FOUND', ['people']);
    }
    if (new Set(back).size !== back.length) throw new CommandError('E_INVALID_ARGS', ['others']);
    if (restore_into && back.includes(restore_into.id)) {
      throw new CommandError('E_INVALID_ARGS', ['restore_into']);
    }
    for (const personId of [...back].sort(byId)) {
      await context.update('people', personId, { deleted_at: null });
    }
    if (restore_into && rows.get(restore_into.id)?.['deleted_at'] === null) {
      await context.update('people', restore_into.id, restore_into.patch);
    }
  },
  invert: ({ entity_id, before }): Inverse =>
    before && !Object.hasOwn(before, 'deleted_at')
      ? inverse(updatePerson, { id: entity_id, patch: before, if_live: true })
      : inverse(remergePerson, { id: entity_id }),
});

/**
 * The redo of a merge, for one person that went: the person goes again, and on the server their aliases go again to the
 * person they were merged into. The rest of the redo moves the links again. Only an undo of an undo runs it.
 */
export const remergePerson = defineCommand({
  name: 'people.remerge',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: idSchema }),
  touches: { people: ['deleted_at'] },
  run: async (context, { id }) => {
    const person = await context.lock('people', id);
    if (!person) throw new CommandError('E_NOT_FOUND', ['people']);
    if (person['deleted_at'] !== null) return;
    await context.update('people', id, { deleted_at: context.now });
  },
  invert: ({ entity_id }): Inverse => inverse(unmergePerson, { id: entity_id }),
});

/** The people of a merge in its recorded changes: those it deleted, which its undo brings back. */
const mergedBy = (changes: readonly Change[]): string[] =>
  changes
    .filter(
      ({ entity_type, after }) =>
        entity_type === 'people' && typeof after['deleted_at'] === 'string',
    )
    .map(({ entity_id }) => entity_id)
    .sort(byId);

/**
 * The undo of a merge as commands that a device sends one by one, from the changes that `people.merge` recorded on it
 * (`local_action_log`). The server settles each on its own, so unlike the undo engine, which runs the inverses of a
 * group in one transaction (02 §5.4), a refusal in the middle would leave half of it done. So:
 *
 * 1. One `people.unmerge` comes first: it brings back every person that went (`id` and `others`) and gives back the
 *    fields of the person that stayed (`restore_into`), after which the server gives back the aliases, as when the
 *    fields go back just before it. When the server refuses it, nobody comes back and no field goes back.
 * 2. Then each link goes back, the last change first, with `if_people_live`: while a person that went is not live
 *    again on the server, no link of the person that stayed comes off and no link of theirs comes back.
 *
 * So a refused unmerge leaves everything as the merge left it, whatever the number of people that went. What this device did not record (a link that another
 * device wrote meanwhile) is not in the changes: the server runs each inverse against its own rows.
 */
export function mergeUndo(changes: readonly Change[]): Inverse[] {
  const merged = mergedBy(changes);
  const patchOf = changes.find(
    ({ entity_type, entity_id, before }) =>
      entity_type === 'people' && !merged.includes(entity_id) && before !== null,
  );
  const [first, ...others] = merged;
  const unmerges = first
    ? [
        inverse(unmergePerson, {
          id: first,
          ...(others.length > 0 && { others }),
          ...(patchOf?.before && {
            restore_into: { id: patchOf.entity_id, patch: patchOf.before },
          }),
        }),
      ]
    : [];
  const links = [...changes]
    .reverse()
    .filter(({ entity_type }) => entity_type !== 'people')
    .flatMap((change) => {
      const step = invertMerge(change);
      if (!step) return [];
      if (merged.length === 0) return [step];
      return [
        { ...step, args: { ...(step.args as Record<string, Json>), if_people_live: merged } },
      ];
    });
  return [...unmerges, ...links];
}

export const PERSON_MERGE_COMMANDS = [mergePeople, unmergePerson, remergePerson] as const;
