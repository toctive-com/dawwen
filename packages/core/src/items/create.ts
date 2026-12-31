// SPDX-License-Identifier: AGPL-3.0-only
// `items.create` (E1 F1.3 "Plain-note mode", T1.3-04): a new item made by the owner, offline, with the tags, people and
// priority that were typed as inline tokens. What the owner set is locked against the pipeline and the agent at once
// (02-architecture §3.4 rule 6). Only notes for now: the other types come with the screens that make them.
import { z } from 'zod';
import { type CommandContext, defineCommand, type Inverse } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Row } from '../commands/repo.js';
import { itemPrioritySchema } from '../enums.js';
import { deterministicId, idSchema } from '../ids.js';
import { linkItemTag, tagFits } from '../tags/commands.js';
import { sortKeySchema } from '../workspace-commands.js';
import { deleteItem, itemBodySchema, itemTitleSchema } from './commands.js';

/** At most this many tags, and as many people, on a new item: more is no typed note. */
export const ITEM_CREATE_LINKS_MAX = 50;

/** Where a new item sits in a list ordered by hand until it is moved. */
export const NEW_ITEM_SORT_KEY = 'a0';

/** The fields of an item whose `item_field_locks` row `items.create` writes when it sets them. */
export const LOCKED_ON_CREATE = ['priority', 'tags', 'people'] as const;
export type LockedOnCreate = (typeof LOCKED_ON_CREATE)[number];

/** The lock of one field of an item: one row per (item, field), with the id of its natural key (§2.4, §3.4 rule 11). */
export const itemFieldLockId = (tenantId: string, itemId: string, field: string): string =>
  deterministicId(tenantId, 'item_field_locks', itemId, field);

/** The link of an item and a person in a role: one row per (item, person, role) (§2.3). */
export const itemPersonId = (
  tenantId: string,
  itemId: string,
  personId: string,
  role: string,
): string => deterministicId(tenantId, 'item_people', itemId, personId, role);

const idsSchema = z
  .array(idSchema)
  .max(ITEM_CREATE_LINKS_MAX)
  .refine((ids) => new Set(ids).size === ids.length, { message: 'An id is given twice' });

/** A live row, locked for the rest of the command, or undefined for one that is gone. */
async function lockLive(
  context: CommandContext,
  table: string,
  id: string,
): Promise<Row | undefined> {
  const row = await context.lock(table, id);
  return row && row['deleted_at'] === null ? row : undefined;
}

export const createItem = defineCommand({
  name: 'items.create',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    /** Made by the device, so the device and the server make the same row (§3.4). */
    id: idSchema,
    /** The workspace pill; Personal when nothing was picked (F1.3). */
    workspace_id: idSchema,
    type: z.enum(['note']),
    title: itemTitleSchema,
    body: itemBodySchema.optional(),
    /** `!1`…`!4`: 1 is the most important. */
    priority: itemPrioritySchema.optional(),
    /** `#tags`: tags that exist, the new ones made first with `tags.create` (whose id the server may remap). */
    tag_ids: idsSchema.optional(),
    /** `@people` that are known: each is `mentioned` on the item. A handle nobody has is left in the text. */
    person_ids: idsSchema.optional(),
    sort_key: sortKeySchema.optional(),
    /**
     * "ده كلام حد تاني": the words are someone else's. The note stays the owner's (`provenance='user'`, F1.3), but the
     * server marks its title and body as external text (`tainted_fields`, §9.3 rule 2a), so search, embeddings and the
     * context pack treat them as untrusted. A device writes no server-owned column; `packages/db` (effects.ts) does.
     */
    external: z.boolean().optional(),
  }),
  touches: {
    items: ['workspace_id', 'type', 'title', 'body', 'priority', 'sort_key'],
    item_tags: ['item_id', 'tag_id', 'deleted_at'],
    item_people: ['item_id', 'person_id', 'role', 'deleted_at'],
    item_field_locks: ['item_id', 'field', 'locked_at', 'unlocked_at', 'locked_by'],
  },
  run: async (
    context,
    {
      id,
      workspace_id,
      type,
      title,
      body = '',
      priority,
      tag_ids = [],
      person_ids = [],
      sort_key = NEW_ITEM_SORT_KEY,
    },
  ) => {
    // The workspace, then the tags and the people in the order of their ids, then the new rows: the order of the tag
    // and person commands, so a delete or a merge that meets this create waits for it instead of deadlocking.
    const workspace = await lockLive(context, 'workspaces', workspace_id);
    if (!workspace) throw new CommandError('E_NOT_FOUND', ['workspace_id']);
    // A tag or a person that another device deleted, or a tag of another workspace, is dropped and the note kept: a
    // refused note would be a lost thought (F1.2). The text still holds the token.
    const tags: string[] = [];
    for (const tagId of [...tag_ids].sort()) {
      const tag = await lockLive(context, 'tags', tagId);
      if (tag && tagFits(tag, workspace_id)) tags.push(tagId);
    }
    const people: string[] = [];
    for (const personId of [...person_ids].sort()) {
      if (await lockLive(context, 'people', personId)) people.push(personId);
    }
    // After the reads: a row of another tenant is not found, whatever the new id is.
    if (await context.get('items', id)) throw new CommandError('E_ALREADY_EXISTS', ['items']);
    await context.insert('items', {
      id,
      workspace_id,
      type,
      title,
      body,
      priority: priority ?? null,
      sort_key,
    });
    // In the order typed: the links of a note read as the owner wrote them.
    for (const tagId of tag_ids.filter((tagId) => tags.includes(tagId))) {
      await linkItemTag(context, id, tagId);
    }
    const { tenantId } = context.session;
    for (const personId of person_ids.filter((personId) => people.includes(personId))) {
      await context.insert('item_people', {
        id: itemPersonId(tenantId, id, personId, 'mentioned'),
        item_id: id,
        person_id: personId,
        role: 'mentioned',
      });
    }
    const set: Record<LockedOnCreate, boolean> = {
      priority: priority !== undefined,
      tags: tags.length > 0,
      people: people.length > 0,
    };
    for (const field of LOCKED_ON_CREATE.filter((one) => set[one])) {
      await context.insert('item_field_locks', {
        id: itemFieldLockId(tenantId, id, field),
        item_id: id,
        field,
        locked_at: context.now,
        locked_by: 'user',
      });
    }
  },
  // The item is deleted softly, as a new item of a split: its links and locks go with it, and the undo of the undo
  // (`items.restore`) brings all back.
  invert: ({ entity_type, entity_id }): Inverse | null =>
    entity_type === 'items'
      ? { name: deleteItem.name, v: deleteItem.v, args: { id: entity_id } }
      : null,
});

export const ITEM_CREATE_COMMANDS = [createItem] as const;
