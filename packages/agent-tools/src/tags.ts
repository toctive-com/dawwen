// SPDX-License-Identifier: AGPL-3.0-only
// The tag tools of the agent, server half (E3 F3.2 Behavior 2, E4 F4.2 Behavior 5, T4.2-11). A tag name resolves as a
// typed hashtag does (`tagsOfHashtags`): the tag of the item's business first, then a tenant-wide one, compared after
// `normalizeArabic`. `tags.apply` makes a missing tag in the item's business (`tags.create`, then `tags.apply`, one
// action group); `tags.remove` takes off only a tag that is there. The commands refuse a tag of another business.
import {
  applyTag,
  CommandError,
  createTag,
  type Json,
  type KnownTag,
  removeTag,
  type Row,
  tagsOfHashtags,
} from '@dawwen/core';
import { type CallContext, callOf, type CommandCall, defineTool } from './define.js';
import { entityRef } from './executor/handles.js';
import { applyTagSchema, removeTagSchema, tagNameOf } from './schema/tags.js';

const text = (value: Json | undefined): string => (typeof value === 'string' ? value : '');

/** The business of each item, in the order given, once each. An item that is gone is `E_NOT_FOUND`. */
async function workspacesOf(
  { get }: Pick<CallContext, 'get'>,
  itemIds: readonly string[],
): Promise<Map<string, string>> {
  const workspaces = new Map<string, string>();
  for (const id of new Set(itemIds)) {
    const item: Row | undefined = await get('items', id);
    if (!item || item['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['item_ids']);
    workspaces.set(id, text(item['workspace_id']));
  }
  return workspaces;
}

async function liveTags({ find }: Pick<CallContext, 'find'>): Promise<KnownTag[]> {
  return (await find('tags', { deleted_at: null })).map((row) => ({
    id: text(row['id']),
    workspace_id: typeof row['workspace_id'] === 'string' ? row['workspace_id'] : null,
    name: text(row['name']),
  }));
}

const changedLinks = (changes: readonly { entity_type: string }[]) =>
  changes.filter(({ entity_type }) => entity_type === 'item_tags').length;

export const applyTagTool = defineTool(applyTagSchema, {
  command: applyTag,
  also: [createTag],
  args: async ({ item_ids, tag }, context) => {
    const name = tagNameOf(tag);
    const workspaces = await workspacesOf(context, item_ids);
    const tags = await liveTags(context);
    const calls: (CommandCall | { item_id: string; tag_id: string })[] = [];
    const tagOf = new Map<string, string>();
    for (const workspaceId of new Set(workspaces.values())) {
      const found = tagsOfHashtags([name], { workspaceId, tags, newId: context.newId });
      const [tagId] = found.tagIds;
      if (tagId === undefined) throw new CommandError('E_INVALID_ARGS', ['tag']);
      for (const made of found.create) {
        calls.push(callOf(createTag, made));
        tags.push(made);
      }
      tagOf.set(workspaceId, tagId);
    }
    for (const [itemId, workspaceId] of workspaces) {
      calls.push({ item_id: itemId, tag_id: tagOf.get(workspaceId) ?? '' });
    }
    return calls;
  },
  project: ({ changes }, { item_ids, tag }) => ({
    tag: tagNameOf(tag),
    items: [...new Set(item_ids)].map((id) => entityRef('item', id)),
    tagged: changedLinks(changes),
    created: changes.some(({ entity_type, before }) => entity_type === 'tags' && before === null),
  }),
});

export const removeTagTool = defineTool(removeTagSchema, {
  command: removeTag,
  args: async ({ item_ids, tag }, context) => {
    const name = tagNameOf(tag);
    const workspaces = await workspacesOf(context, item_ids);
    const tags = await liveTags(context);
    const calls: { item_id: string; tag_id: string }[] = [];
    for (const [itemId, workspaceId] of workspaces) {
      const found = tagsOfHashtags([name], { workspaceId, tags, newId: () => '' });
      // A name no tag of the item's business has: nothing to take off it.
      if (found.create.length > 0) continue;
      const [tagId] = found.tagIds;
      if (tagId !== undefined) calls.push({ item_id: itemId, tag_id: tagId });
    }
    // No item has such a tag to remove: the model named a tag that is not there.
    if (calls.length === 0) throw new CommandError('E_NOT_FOUND', ['tag']);
    return calls;
  },
  project: ({ changes }, { item_ids, tag }) => ({
    tag: tagNameOf(tag),
    items: [...new Set(item_ids)].map((id) => entityRef('item', id)),
    untagged: changedLinks(changes),
  }),
});

export const TAG_TOOLS = [applyTagTool, removeTagTool] as const;
