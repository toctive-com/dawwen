// SPDX-License-Identifier: AGPL-3.0-only
// Splitting an item in two and merging items into one (E2 F2.5 Behavior 6, T2.5-06): the "اقسم دي" and "ادمجهم" actions
// of the capture result card, and the accepted merge proposal of the duplicate matcher (F2.5 Behavior 5). Each is one
// command, so one action group that one undo reverts (F2.5-AC5), and each runs offline like the other item commands
// (§3.4.1 "Items"). Every change inverts to an item or tag command that the undo engine checks like an upload (§5.4).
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
import { taintableFieldSchema } from '../items.js';
import { invertLink, type LinkContext, linkItemTag, tagFits } from '../tags/commands.js';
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

/** Gives `itemId` the live tags of `from` that fit its workspace. */
async function copyTags(context: LinkContext, from: string, itemId: string, workspaceId: Json) {
  for (const old of await tagLinksOf(context, from)) {
    const tagId = text(old['tag_id']);
    const tag = await context.get('tags', tagId);
    if (tag && tag['deleted_at'] === null && tagFits(tag, workspaceId)) {
      await linkItemTag(context, itemId, tagId);
    }
  }
}

/**
 * The undo of one change of a split or a merge: a new item is deleted, a deleted one restored, a changed text set back,
 * and a tag link taken off or put back.
 */
function invertChange(change: Change): Inverse | null | undefined {
  const { entity_type, entity_id, before, after } = change;
  if (entity_type === 'item_tags') return invertLink(change);
  if (entity_type !== 'items') return undefined;
  if (before === null) return inverse(deleteItem, { id: entity_id });
  if (Object.hasOwn(after, 'deleted_at')) {
    return inverse(after['deleted_at'] === null ? deleteItem : restoreItem, { id: entity_id });
  }
  // The text only: `tainted_fields` is the server's, and a field that was tainted once stays so (§9.3 rule 2a).
  return updateItem.invert?.(change);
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
    /** The item that is split. */
    id: z.uuid(),
    /** The id of the new item. */
    new_id: z.uuid(),
    title: itemTitleSchema,
    body: itemBodySchema.optional(),
    /** What the item keeps, when the span leaves it. Missing: its text stays as it is. */
    rest: z
      .strictObject({ title: itemTitleSchema.optional(), body: itemBodySchema.optional() })
      .optional(),
    /** Where the new item goes in a list. Missing: next to the item. */
    sort_key: sortKeySchema.optional(),
  }),
  touches: { items: ITEM_TOUCHES, item_tags: ['item_id', 'tag_id', 'deleted_at'] },
  // The item first, then the new one, then its tags: the undo goes backwards, so it takes the tags off before it deletes
  // the new item, and gives the text back last.
  run: async (context, { id, new_id, title, body = '', rest, sort_key }) => {
    const item = await liveItem(context, id, 'id');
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
    await copyTags(context, id, new_id, item['workspace_id'] ?? null);
  },
  invert: invertChange,
});

/**
 * Merges items into one (F2.5 Behavior 6, "ادمجهم", and an accepted "ده نفس…" proposal of Behavior 5): the item `id`
 * stays and gets, in its body, the title and the body of each merged item, and their tags that fit its workspace; the
 * merged items are deleted softly, with their links, so that the undo brings them back as they were.
 */
export const mergeItems = defineCommand({
  name: 'items.merge',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    /** The item that stays. */
    id: z.uuid(),
    /** The items that go into it, in the order of their text in its body. */
    from: z.array(z.uuid()).min(1).max(ITEM_MERGE_MAX),
  }),
  touches: {
    items: ['body', 'tainted_fields', 'deleted_at'],
    item_tags: ['item_id', 'tag_id', 'deleted_at'],
  },
  // The tags first, then the merged items, then the body: the undo gives the body back, then the items, then takes the
  // tags off again.
  run: async (context, { id, from }) => {
    const kept = await liveItem(context, id, 'id');
    const merged: Row[] = [];
    for (const other of from) merged.push(await liveItem(context, other, 'from'));
    // After the reads: an item of another tenant is not found, whatever the other ids are (no existence oracle).
    if (new Set([id, ...from]).size !== from.length + 1) {
      throw new CommandError('E_INVALID_ARGS', ['from']);
    }
    for (const other of from) await copyTags(context, other, id, kept['workspace_id'] ?? null);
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
