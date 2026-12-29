// SPDX-License-Identifier: AGPL-3.0-only
// Splitting an item in two and merging items into one (E2 F2.5 Behavior 6, T2.5-06): the "اقسم دي" and "ادمجهم" actions
// of the capture result card, and the accepted merge proposal of the duplicate matcher (F2.5 Behavior 5). Each is one
// command, so one action group that one undo reverts (F2.5-AC5), and each runs offline like the other item commands
// (§3.4.1 "Items"). Every change inverts to an item, tag or person command that the undo engine checks like an upload
// (§5.4).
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
import { deterministicId, idSchema } from '../ids.js';
import { taintableFieldSchema } from '../items.js';
import { removePersonItemLinks } from '../people/commands.js';
import { invertLink, linkItemTag, tagFits } from '../tags/commands.js';
import { sortKeySchema } from '../workspace-commands.js';
import {
  deleteItem,
  itemBodySchema,
  itemTitleSchema,
  restoreItem,
  updateItem,
} from './commands.js';

/** At most this many items merge at once: the most that one capture files (F2.5 Behavior 1). */
export const ITEM_MERGE_MAX = 20;

/** The columns that the part split off takes from its item: the same place, type, state, dates and source. */
const COPIED = [
  'workspace_id',
  'project_id',
  'goal_id',
  'parent_item_id',
  'meeting_id',
  'type',
  'lang',
  'status',
  'priority',
  'due_at',
  'due_date',
  'due_precision',
  'start_at',
  'end_at',
  'all_day',
  'scheduled_for',
  'estimate_min',
  'energy',
  'completed_at',
  'source_capture_id',
  'filing_state',
  'provenance',
] as const;

const inverse = ({ name, v }: AnyCommand, args: Json): Inverse => ({ name, v, args });

/** A live item, locked for the rest of the command. A deleted one is gone for commands (F4.2 edge cases). */
async function liveItem(context: CommandContext, id: string, field: string): Promise<Row> {
  const row = await context.lock('items', id);
  if (!row || row['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', [field]);
  return row;
}

const text = (value: Json | undefined): string => (typeof value === 'string' ? value : '');

/** The tainted fields of a row (§9.3 rule 2a): the Repo gives a list, or nothing on a device that does not sync it. */
const taintOf = (row: Row): string[] =>
  Array.isArray(row['tainted_fields'])
    ? row['tainted_fields'].filter((field): field is string => typeof field === 'string')
    : [];

/** The fields in their fixed order, so that the device and the server write the same list. */
const taintList = (fields: Iterable<string>): string[] => {
  const set = new Set(fields);
  return taintableFieldSchema.options.filter((field) => set.has(field));
};

/**
 * The body of the item that stays after a merge: its own body, then, per merged item in the given order, its title and
 * its body, separated by an empty line. Nothing of a merged item is lost, and its checklist lines stay checklist lines.
 */
export function mergedBody(
  body: string,
  merged: readonly { title: string; body: string }[],
): string {
  const parts = [
    body.trimEnd(),
    ...merged.map((item) => [item.title, item.body.trim()].join('\n')),
  ];
  return parts
    .map((part) => part.trimEnd())
    .filter((part) => part.trim() !== '')
    .join('\n\n');
}

/**
 * The live tag links of an item. By tag, because `find` has no order, and the device and the server must write them,
 * and the undo take them back, in the same order.
 */
async function tagLinksOf(context: CommandContext, itemId: string): Promise<Row[]> {
  const links = await context.find('item_tags', { item_id: itemId, deleted_at: null });
  return links.sort((a, b) => (text(a['tag_id']) < text(b['tag_id']) ? -1 : 1));
}

/** The tags and the people that a split or a merge may copy, read under their locks; undefined for one that is gone. */
interface Linked {
  tags: ReadonlyMap<string, Row | undefined>;
  people: ReadonlyMap<string, Row | undefined>;
}

/** The live person links of an item, by person and role, for the same reason as `tagLinksOf`. */
async function personLinksOf(context: CommandContext, itemId: string): Promise<Row[]> {
  const links = await context.find('item_people', { item_id: itemId, deleted_at: null });
  const key = (link: Row) => `${text(link['person_id'])} ${text(link['role'])}`;
  return links.sort((a, b) => (key(a) < key(b) ? -1 : 1));
}

/**
 * Locks the rows of `table` that the live links of `items` name, in the order of their ids, and reads the links again
 * until no new one shows up: the tag that a concurrent `tags.merge` moved a link to is locked too. A later round locks
 * only ids above the highest one it holds, so the locks stay in order; a link to a lower one, made by a command that
 * finished in between, is not copied (`copyLinks` skips what is not held).
 */
async function lockAll(
  context: CommandContext,
  table: string,
  items: readonly string[],
  linksOf: (context: CommandContext, item: string) => Promise<Row[]>,
  column: string,
): Promise<Map<string, Row | undefined>> {
  const locked = new Map<string, Row | undefined>();
  let highest = '';
  for (;;) {
    const seen = new Set<string>();
    for (const item of items) {
      for (const link of await linksOf(context, item)) seen.add(text(link[column]));
    }
    const fresh = [...seen].filter((id) => !locked.has(id) && id > highest).sort();
    if (fresh.length === 0) return locked;
    for (const id of fresh) locked.set(id, await context.lock(table, id));
    highest = fresh.at(-1) ?? highest;
  }
}

/**
 * Locks the tags and the people of the live links of `items`, before any item: every command locks a tag or a person,
 * then an item, then a link (`tags.apply`, `people.relinkItem`), so taking the items first could deadlock with them. A
 * tag or a person held by a concurrent merge or delete is waited for, not read past.
 */
async function lockLinked(context: CommandContext, items: readonly string[]): Promise<Linked> {
  return {
    tags: await lockAll(context, 'tags', items, tagLinksOf, 'tag_id'),
    people: await lockAll(context, 'people', items, personLinksOf, 'person_id'),
  };
}

const LINK_TOUCHES = {
  item_tags: ['item_id', 'tag_id', 'deleted_at'],
  item_people: ['item_id', 'person_id', 'role', 'deleted_at'],
} as const;

/**
 * Gives `itemId` the live tags of `from` that fit its workspace and the live people of `from` in the same roles, from the
 * links as they are now that the items are locked. A link to a tag or a person that `lockLinked` does not hold is left
 * out: it was made by a command that finished in between, and locking it now would break the order.
 */
async function copyLinks(
  context: CommandContext<typeof LINK_TOUCHES>,
  linked: Linked,
  from: string,
  itemId: string,
  workspaceId: Json | undefined,
) {
  for (const link of await tagLinksOf(context, from)) {
    const tagId = text(link['tag_id']);
    const tag = linked.tags.get(tagId);
    if (tag && tag['deleted_at'] === null && tagFits(tag, workspaceId)) {
      await linkItemTag(context, itemId, tagId);
    }
  }
  for (const link of await personLinksOf(context, from)) {
    const personId = text(link['person_id']);
    const person = linked.people.get(personId);
    if (!person || person['deleted_at'] !== null) continue;
    const role = text(link['role']);
    // A link of a link table (§2.3): the same id on every device and on the server.
    const id = deterministicId(context.session.tenantId, 'item_people', itemId, personId, role);
    const row = await context.lock('item_people', id);
    if (!row)
      await context.insert('item_people', { id, item_id: itemId, person_id: personId, role });
    else await context.update('item_people', id, { deleted_at: null });
  }
}

/**
 * The undo of one change of a split or a merge: a new item is deleted, a deleted one restored, a changed text set back,
 * and a tag link taken off or put back.
 */
function invertChange(change: Change): Inverse | null | undefined {
  const { entity_type, entity_id, before, after } = change;
  if (entity_type === 'item_tags') return invertLink(change);
  // Split and merge only make person links live.
  if (entity_type === 'item_people')
    return inverse(removePersonItemLinks, { link_ids: [entity_id] });
  if (entity_type !== 'items') return undefined;
  if (before === null) return inverse(deleteItem, { id: entity_id });
  // Split and merge only delete: a merged item comes back.
  if (Object.hasOwn(after, 'deleted_at')) return inverse(restoreItem, { id: entity_id });
  // The text only: `tainted_fields` is the server's, and a field that was tainted once stays so (§9.3 rule 2a).
  return updateItem.invert?.(change);
}

/**
 * Locks the item that a split copies, with the rows that the new item will point at: its project before it, as the
 * project commands do (project, then items), and its parent with it in the order of their ids, as every command locks
 * items. The insert of the new item then needs no lock that another command holds: its foreign keys point at rows this
 * one has locked already. The project and the parent are read first without a lock. When a concurrent command changed
 * them in between, it refuses (`E_NOT_FOUND`, the code of a row that changed under the command) instead of locking the
 * new ones: it holds the item by then, and a project locked after its item could deadlock with a project command. An
 * item that left its project and its parent needs no new lock, and goes on.
 */
async function lockPlace(context: CommandContext, id: string): Promise<Row> {
  const seen = await context.get('items', id);
  if (!seen || seen['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['id']);
  const project = seen['project_id'] ?? null;
  const parent = seen['parent_item_id'] ?? null;
  if (typeof project === 'string') await context.lock('projects', project);
  let item: Row | undefined;
  for (const one of [id, ...(typeof parent === 'string' ? [parent] : [])].sort()) {
    const row = await context.lock('items', one);
    if (one === id) item = row;
  }
  if (!item || item['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['id']);
  const nowProject = item['project_id'] ?? null;
  const nowParent = item['parent_item_id'] ?? null;
  const same = nowProject === project && nowParent === parent;
  if (!same && (nowProject !== null || nowParent !== null)) {
    throw new CommandError('E_NOT_FOUND', ['id']);
  }
  return item;
}

const ITEM_TOUCHES = [
  ...COPIED,
  'title',
  'body',
  'sort_key',
  'tainted_fields',
  'deleted_at',
] as const;

/**
 * Splits a part off an item (F2.5 Behavior 6, "اقسم دي"): the screen sends the text of the selected span as the new
 * item, and what the item keeps. The new item is in the same place, of the same type and state, from the same capture,
 * and has the same tags; its id comes from the device, so the server makes the same row (§3.4).
 */
export const splitItem = defineCommand({
  name: 'items.split',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    /** The item that is split. Ids in lower case, as every id that ends up in the id of a link. */
    id: idSchema,
    /** The id of the new item. */
    new_id: idSchema,
    title: itemTitleSchema,
    body: itemBodySchema.optional(),
    /** What the item keeps, when the span leaves it. Missing: its text stays as it is. */
    rest: z
      .strictObject({ title: itemTitleSchema.optional(), body: itemBodySchema.optional() })
      .optional(),
    /** Where the new item goes in a list. Missing: next to the item. */
    sort_key: sortKeySchema.optional(),
  }),
  touches: { items: ITEM_TOUCHES, ...LINK_TOUCHES },
  // The item first, then the new one, then its tags: the undo goes backwards, so it takes the tags off before it deletes
  // the new item, and gives the text back last. The tags and people are locked before the item (`lockLinked`).
  run: async (context, { id, new_id, title, body = '', rest, sort_key }) => {
    const linked = await lockLinked(context, [id]);
    const item = await lockPlace(context, id);
    // After the read, as in items.merge.
    if (new_id === id) throw new CommandError('E_INVALID_ARGS', ['new_id']);
    if (rest) await context.update('items', id, rest);
    const copied = Object.fromEntries(COPIED.map((column) => [column, item[column] ?? null]));
    // Text that came from outside stays tainted in every part of it (§9.3 rule 2a).
    const tainted = taintOf(item).length > 0 ? taintList(['title', 'body']) : [];
    await context.insert('items', {
      ...copied,
      id: new_id,
      title,
      body,
      sort_key: sort_key ?? text(item['sort_key']),
      tainted_fields: tainted,
    });
    await copyLinks(context, linked, id, new_id, item['workspace_id']);
  },
  invert: invertChange,
});

/**
 * Merges items into one (F2.5 Behavior 6, "ادمجهم", and an accepted "ده نفس…" proposal of Behavior 5): the item `id`
 * stays and gets, in its body, the title and the body of each merged item, and their tags that fit its workspace; the
 * merged items are deleted softly and keep their own links, so that the undo brings them back as they were.
 */
export const mergeItems = defineCommand({
  name: 'items.merge',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    /** The item that stays. Ids in lower case, as every id that ends up in the id of a link. */
    id: idSchema,
    /** The items that go into it, in the order of their text in its body. */
    from: z.array(idSchema).min(1).max(ITEM_MERGE_MAX),
  }),
  touches: {
    items: ['body', 'tainted_fields', 'deleted_at'],
    ...LINK_TOUCHES,
  },
  // The tags first, then the merged items, then the body: the undo gives the body back, then the items, then takes the
  // tags off again.
  run: async (context, { id, from }) => {
    // The tags and people first (`lockLinked`), then the items in the order of their ids, so that two merges of the same
    // items in opposite ways cannot deadlock.
    const linked = await lockLinked(context, from);
    const ids = [...new Set([id, ...from])];
    for (const one of ids.sort()) await liveItem(context, one, one === id ? 'id' : 'from');
    // After the reads: an item of another tenant is not found, whatever the other ids are (no existence oracle).
    if (ids.length !== from.length + 1) throw new CommandError('E_INVALID_ARGS', ['from']);
    // Read again in the given order, under the locks that are held now.
    const kept = await liveItem(context, id, 'id');
    const merged: Row[] = [];
    for (const other of from) merged.push(await liveItem(context, other, 'from'));
    for (const other of from) await copyLinks(context, linked, other, id, kept['workspace_id']);
    for (const other of from) await context.update('items', other, { deleted_at: context.now });
    const taint = [kept, ...merged].flatMap((row, index) =>
      // Text of a merged item that came from outside taints the body that now holds it.
      index === 0 ? taintOf(row) : taintOf(row).length > 0 ? ['body'] : [],
    );
    await context.update('items', id, {
      body: mergedBody(
        text(kept['body']),
        merged.map((row) => ({ title: text(row['title']), body: text(row['body']) })),
      ),
      tainted_fields: taintList(taint),
    });
  },
  invert: invertChange,
});

export const SPLIT_MERGE_COMMANDS = [splitItem, mergeItems] as const;
