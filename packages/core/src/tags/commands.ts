// SPDX-License-Identifier: AGPL-3.0-only
// The commands of tags and of their links to items (E4 F4.2 Behavior 5, T4.2-04). All run offline (02 §3.4.1:
// "Organization" for tags, "Items" for the link). A tag is tenant-wide (`workspace_id` NULL) or of one workspace, and
// its name is unique after `normalizeArabic` among the live tags of the same scope: every Repo refuses a second one
// (`DEVICE_NATURAL_KEYS`, migration 0022), and the server turns a create that met a name of another device into the row
// it has (§3.4 rule 11), so two offline creates of «مورّدين» leave one tag.
import { z } from 'zod';
import {
  type AnyCommand,
  type CommandContext,
  defineCommand,
  type Inverse,
} from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Json, Row } from '../commands/repo.js';
import { workspaceColorSchema } from '../enums.js';
import { deterministicId, idSchema } from '../ids.js';
import { PLACE_NAME_MAX } from '../items.js';

export const tagNameSchema = z.string().trim().min(1).max(PLACE_NAME_MAX);
/**
 * A merge that re-points more links than this is a `bulk` action: the screen and the agent confirm it with the count
 * first (F4.2 Behavior 5, 02 §5.3).
 */
export const TAG_MERGE_BULK_ITEMS = 5;
export const isBulkTagMerge = (items: number): boolean => items > TAG_MERGE_BULK_ITEMS;

/** The id of the link of an item and a tag: the same on every device and on the server (§2.3). */
export const itemTagId = (tenantId: string, itemId: string, tagId: string): string =>
  deterministicId(tenantId, 'item_tags', itemId, tagId);

const idOnly = z.strictObject({ id: z.uuid() });
/**
 * A link, by its item and tag (the screens, the agent, capture), or by its own id: the undo names the link that it
 * changed, because a change holds only the columns that changed.
 */
const linkSchema = z.union([
  z.strictObject({ item_id: idSchema, tag_id: idSchema }),
  z.strictObject({ link_id: idSchema }),
]);
type LinkArgs = z.output<typeof linkSchema>;

/** Called only when a change is undone, so it may name a command defined further down. */
const inverse = ({ name, v }: AnyCommand, args: Json): Inverse => ({ name, v, args });

/** A row that is not deleted, locked for the rest of the command. A deleted one is gone for commands (F0.10). */
async function live(context: CommandContext, table: string, id: string, field = table) {
  return liveRow(await context.lock(table, id), field);
}

/** A row that exists and is not deleted, or `E_NOT_FOUND` naming `field`. */
function liveRow(row: Row | undefined, field: string): Row {
  if (!row || row['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', [field]);
  return row;
}

/** An id that a row holds. The Repo gives text for every uuid column. */
function idIn(row: Row, column: string): string {
  const value = row[column];
  if (typeof value !== 'string') throw new TypeError(`${column} is no id`);
  return value;
}

/** Whether a tag may be on items of the workspace: a tenant-wide tag on any, a tag of a workspace on its own only. */
export const tagFits = (tag: Row, workspaceId: Json | undefined) =>
  tag['workspace_id'] === null || tag['workspace_id'] === workspaceId;

export type LinkContext = CommandContext<{
  item_tags: readonly ['item_id', 'tag_id', 'deleted_at'];
}>;

/**
 * Makes the link live: a new row, or the soft-deleted one again (§2.3: two adds of the same link are one row). A live
 * link stays as it is, so it is no change.
 */
export async function linkItemTag(
  context: LinkContext,
  itemId: string,
  tagId: string,
): Promise<void> {
  const id = itemTagId(context.session.tenantId, itemId, tagId);
  const row = await context.lock('item_tags', id);
  if (!row) await context.insert('item_tags', { id, item_id: itemId, tag_id: tagId });
  else await context.update('item_tags', id, { deleted_at: null });
}

/**
 * The live links of a tag, of live and deleted items alike: they go with the tag. By item, because `find` has no order,
 * and the device and the server must write them, and the undo take them back, in the same order.
 */
async function linksOf(context: CommandContext, tagId: string): Promise<Row[]> {
  const links = await context.find('item_tags', { tag_id: tagId, deleted_at: null });
  return links.sort((a, b) => (idIn(a, 'item_id') < idIn(b, 'item_id') ? -1 : 1));
}

/** The links of a delete or a merge come back with `tags.apply` of their id, removed ones with `tags.remove`. */
export function invertLink({ entity_id, after }: { entity_id: string; after: Row }): Inverse {
  return after['deleted_at'] === null || after['deleted_at'] === undefined
    ? inverse(removeTag, { link_id: entity_id })
    : inverse(applyTag, { link_id: entity_id });
}

export const createTag = defineCommand({
  name: 'tags.create',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    /** Made by the device, so the server makes the same row (§3.4). */
    id: z.uuid(),
    /** NULL or missing: tenant-wide. */
    workspace_id: z.uuid().nullable().optional(),
    name: tagNameSchema,
    color: workspaceColorSchema.nullable().optional(),
  }),
  touches: { tags: ['workspace_id', 'name', 'color'] },
  // Only the tag: when its name exists already, the server keeps its own row and remaps the id (docs/commands.md).
  run: async (context, { id, workspace_id = null, ...fields }) => {
    if (workspace_id !== null) await live(context, 'workspaces', workspace_id, 'workspace_id');
    await context.insert('tags', { ...fields, id, workspace_id });
  },
  invert: ({ entity_id }): Inverse => inverse(deleteTag, { id: entity_id }),
});

export const updateTag = defineCommand({
  name: 'tags.update',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: z.uuid(),
    /** A rename, a colour, or both. A name of another live tag of the scope is `E_CONFLICT_NATURAL_KEY`: merge it. */
    patch: z
      .strictObject({
        name: tagNameSchema.optional(),
        color: workspaceColorSchema.nullable().optional(),
      })
      .refine((patch) => Object.keys(patch).length > 0),
  }),
  touches: { tags: ['name', 'color'] },
  run: async (context, { id, patch }) => {
    await live(context, 'tags', id);
    await context.update('tags', id, patch);
  },
  invert: ({ entity_id, before }): Inverse | undefined =>
    before ? inverse(updateTag, { id: entity_id, patch: before }) : undefined,
});

/** Puts a tag on an item. Twice is once. */
export const applyTag = defineCommand({
  name: 'tags.apply',
  v: 1,
  clientCallable: true,
  args: linkSchema,
  touches: { item_tags: ['item_id', 'tag_id', 'deleted_at'] },
  run: async (context, args: LinkArgs) => {
    if ('link_id' in args) {
      // The undo of a remove, a delete, a merge or a project's move: the link as it was, once its tag is back. A tag
      // that is deleted since, or that does not fit the item's workspace now, leaves the link removed: the rest of the
      // undo still goes through (02 §5.4), and a workspace tag never sits on an item of another workspace.
      // Locks go tag, item, then link, the order tags.delete and tags.merge take them, so a concurrent delete, merge
      // or move is waited for rather than read past (the link's tag and item never change, so the plain read is safe).
      const found = await context.get('item_tags', args.link_id);
      if (!found) throw new CommandError('E_NOT_FOUND', ['link_id']);
      const tag = await context.lock('tags', idIn(found, 'tag_id'));
      const item = await context.lock('items', idIn(found, 'item_id'));
      await context.lock('item_tags', args.link_id);
      if (!tag || tag['deleted_at'] !== null || !item || !tagFits(tag, item['workspace_id']))
        return;
      await context.update('item_tags', args.link_id, { deleted_at: null });
      return;
    }
    // Tag before item, then link, the order of every tag command, so two commands on one tag and item wait for each
    // other instead of deadlocking. The checks keep their order: an item that is gone is named first.
    const lockedTag = await context.lock('tags', args.tag_id);
    const item = await live(context, 'items', args.item_id, 'item_id');
    if (!lockedTag || lockedTag['deleted_at'] !== null) {
      throw new CommandError('E_NOT_FOUND', ['tag_id']);
    }
    const tag = lockedTag;
    // A tag of another workspace is no tag of this item, as a group of another workspace is no group of a project.
    if (!tagFits(tag, item['workspace_id'])) throw new CommandError('E_NOT_FOUND', ['tag_id']);
    await linkItemTag(context, args.item_id, args.tag_id);
  },
  invert: invertLink,
});

/** Takes a tag off an item: a soft delete of the link (§2.3). A link that is not there, or removed, is no change. */
export const removeTag = defineCommand({
  name: 'tags.remove',
  v: 1,
  clientCallable: true,
  args: linkSchema,
  touches: { item_tags: ['deleted_at'] },
  run: async (context, args: LinkArgs) => {
    const id =
      'link_id' in args
        ? args.link_id
        : itemTagId(context.session.tenantId, args.item_id, args.tag_id);
    const row = await context.lock('item_tags', id);
    if (row && row['deleted_at'] === null) {
      await context.update('item_tags', id, { deleted_at: context.now });
    }
  },
  invert: invertLink,
});

/**
 * Merges a tag into another (F4.2 Behavior 5, F4.2-AC5): every item of `id` gets `into` instead, and `id` is deleted,
 * in one action group that one undo reverts. An item that has both keeps one link. The screen shows the count first and
 * confirms a `bulk` merge (`isBulkTagMerge`). The merged name keeps routing to `into` through its alias (T4.2-10).
 */
export const mergeTag = defineCommand({
  name: 'tags.merge',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    /** The tag that goes. In lower case, as every id that ends up in the id of a link. */
    id: idSchema,
    /** The tag that stays: tenant-wide, or of the same workspace as `id`. */
    into: idSchema,
  }),
  touches: { tags: ['deleted_at'], item_tags: ['item_id', 'tag_id', 'deleted_at'] },
  // The links come first and the tag last, so that the undo, which goes backwards, brings the tag back before it puts
  // its links back.
  run: async (context, { id, into }) => {
    // Both tags in the order of their ids, as every command that locks several tags (items.split and items.merge), so
    // that they cannot deadlock; then checked in the order of the arguments, so the errors stay the same.
    const rows = new Map<string, Row | undefined>();
    for (const tagId of [...new Set([id, into])].sort())
      rows.set(tagId, await context.lock('tags', tagId));
    const merged = liveRow(rows.get(id), 'tags');
    const kept = liveRow(rows.get(into), 'into');
    // After the reads: a tag of another tenant is not found, whatever the other argument is.
    if (id === into) throw new CommandError('E_INVALID_ARGS', ['into']);
    if (!tagFits(kept, merged['workspace_id'])) throw new CommandError('E_NOT_FOUND', ['into']);
    for (const old of await linksOf(context, id)) {
      // The item, then the link again, the order of every tag command: a `project.move` of the item that took the link
      // off meanwhile is waited for, and its item then gets no tag of the workspace it left (F4.2 Behavior 5).
      const itemId = idIn(old, 'item_id');
      await context.lock('items', itemId);
      const current = await context.lock('item_tags', idIn(old, 'id'));
      if (current?.['deleted_at'] !== null) continue;
      await context.update('item_tags', idIn(old, 'id'), { deleted_at: context.now });
      await linkItemTag(context, itemId, into);
    }
    await context.update('tags', id, { deleted_at: context.now });
  },
  invert: (change): Inverse =>
    change.entity_type === 'tags'
      ? inverse(restoreTag, { id: change.entity_id })
      : invertLink(change),
});

/** A soft delete (F0.5 Recently deleted) that takes the tag off its items too; one undo brings both back. */
export const deleteTag = defineCommand({
  name: 'tags.delete',
  v: 1,
  clientCallable: true,
  args: idOnly,
  touches: { tags: ['deleted_at'], item_tags: ['deleted_at'] },
  run: async (context, { id }) => {
    await live(context, 'tags', id);
    for (const old of await linksOf(context, id)) {
      await context.update('item_tags', idIn(old, 'id'), { deleted_at: context.now });
    }
    await context.update('tags', id, { deleted_at: context.now });
  },
  invert: (change): Inverse =>
    change.entity_type === 'tags'
      ? inverse(restoreTag, { id: change.entity_id })
      : invertLink(change),
});

/**
 * Brings a deleted tag back, without its links: the undo of a delete or a merge puts each one back with `tags.apply`.
 * Its name may have been taken meanwhile: then the Repo refuses it with `E_CONFLICT_NATURAL_KEY`.
 */
export const restoreTag = defineCommand({
  name: 'tags.restore',
  v: 1,
  clientCallable: true,
  args: idOnly,
  touches: { tags: ['deleted_at'] },
  run: async (context, { id }) => {
    const tag = await context.lock('tags', id);
    if (!tag) throw new CommandError('E_NOT_FOUND', ['tags']);
    const workspace = tag['workspace_id'];
    if (typeof workspace === 'string') await live(context, 'workspaces', workspace, 'workspace_id');
    await context.update('tags', id, { deleted_at: null });
  },
  invert: ({ entity_id }): Inverse => inverse(deleteTag, { id: entity_id }),
});

export const TAG_COMMANDS = [
  createTag,
  updateTag,
  applyTag,
  removeTag,
  mergeTag,
  deleteTag,
  restoreTag,
] as const;
