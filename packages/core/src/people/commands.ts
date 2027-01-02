// SPDX-License-Identifier: AGPL-3.0-only
// The commands of the people directory (E4 F4.4, T4.4-03): a person is made, edited, deleted and restored, and linked to
// the businesses they work with, offline (02 §3.4.1 "Organization": `people.create`/`people.update`, person-workspace
// link). Their names become aliases on the server (`ALIASED_TABLES`), and a deleted person's aliases stop routing until
// the person comes back. The other names that the owner adds or takes away are `entity_aliases` rows, which only the
// server writes: `people.addAlias` and `people.removeAlias` are online-only. Merging people is in merge.ts (T4.4-07).
import { z } from 'zod';
import { ALIAS_MAX, ALIASED_TABLES, aliasNormOf, aliasTextsOf } from '../aliases.js';
import {
  type AnyCommand,
  type CommandContext,
  defineCommand,
  type Inverse,
} from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Json, Row } from '../commands/repo.js';
import { aliasProvenanceSchema, aliasSourceSchema, personRelationshipSchema } from '../enums.js';
import { deterministicId, idSchema } from '../ids.js';
import { instantSchema } from '../instant.js';
import {
  emailSchema,
  PERSON_NAME_MAX,
  phoneE164Schema,
  ROLE_TITLE_MAX,
  whatsappIdSchema,
} from '../people.js';
import { normalizePhone } from '../phone.js';
import { detectScript } from '../text/script.js';

const nameSchema = z.string().trim().min(1).max(PERSON_NAME_MAX);
const roleTitleSchema = z.string().trim().min(1).max(ROLE_TITLE_MAX);
/** Markdown, as long as the description of a project. */
const NOTES_MAX = 10_000;
/** More links than an undo names at once. */
const LINKS_MAX = 1000;
/** Businesses a new person can be linked to at once: more than an owner has. */
const NEW_LINKS_MAX = 20;

/** What the owner edits on a person (F4.4 Behavior 1). `avatar_key` comes with the upload of the avatar. */
const editable = {
  display_name: nameSchema,
  name_alt: nameSchema.nullable(),
  phone_e164: phoneE164Schema.nullable(),
  email: emailSchema.nullable(),
  wa_id: whatsappIdSchema.nullable(),
  relationship: personRelationshipSchema,
  notes: z.string().max(NOTES_MAX).nullable(),
};
export const PERSON_EDITABLE = Object.keys(editable) as (keyof typeof editable)[];
/** Each field that the owner edits, optional: the patch of `people.update`, and the chosen fields of a merge. */
export const personPatchFields = Object.fromEntries(
  Object.entries(editable).map(([field, schema]) => [field, schema.optional()]),
) as { [Field in keyof typeof editable]: z.ZodOptional<(typeof editable)[Field]> };

/** The id of the link of a person and a workspace: the same on every device and on the server (§2.3). */
export const personWorkspaceId = (
  tenantId: string,
  personId: string,
  workspaceId: string,
): string =>
  deterministicId(
    tenantId.toLowerCase(),
    'person_workspaces',
    personId.toLowerCase(),
    workspaceId.toLowerCase(),
  );

/** The id of an alias that the owner adds to a person: one row per spelling (`entity_aliases_tenant_id_entity_key`). */
export const personAliasId = (tenantId: string, personId: string, aliasNorm: string): string =>
  deterministicId(
    tenantId.toLowerCase(),
    'entity_aliases',
    'person',
    personId.toLowerCase(),
    aliasNorm,
  );

/**
 * What the editor saves for a typed phone (F4.4 Behavior 3, F4.4-AC2): the number as E.164, or, when it does not parse,
 * no number and the typed text kept at the end of the notes (unless it is there already or the notes would grow past
 * their limit), with `invalid` for the inline warning. The person is saved either way. An empty field clears the number.
 */
export function phoneFields(
  typed: string,
  notes: string | null,
): { phone_e164: string | null; notes: string | null; invalid: boolean } {
  const phone = normalizePhone(typed);
  if (phone.ok) return { phone_e164: phone.e164, notes, invalid: false };
  if (phone.reason === 'empty') return { phone_e164: null, notes, invalid: false };
  const kept = typed.trim();
  const joined = [notes, kept].filter(Boolean).join('\n');
  // Kept once, and only while the notes stay within their limit: the save must not fail for it.
  const keep = !(notes?.split('\n').includes(kept) ?? false) && joined.length <= NOTES_MAX;
  return { phone_e164: null, notes: keep ? joined : notes, invalid: true };
}

/** Called only when a change is undone, so it may name a command defined further down. */
const inverse = ({ name, v }: AnyCommand, args: Json): Inverse => ({ name, v, args });

/** An id that a row holds. The Repo gives text for every uuid column. */
function idIn(row: Row, column = 'id'): string {
  const value = row[column];
  if (typeof value !== 'string') throw new TypeError(`${column} is no id`);
  return value;
}

const text = (value: Json | undefined): string => (typeof value === 'string' ? value : '');

/** A row that is not deleted, locked for the rest of the command. A deleted one is gone for commands (F0.10). */
async function live(context: CommandContext, table: string, id: string, field = table) {
  const row = await context.lock(table, id);
  if (!row || row['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', [field]);
  return row;
}

/** People that one merge takes at once: the duplicates of one person that a screen or the agent shows together. */
export const PEOPLE_MERGE_MAX = 10;

/**
 * `if_people_live` of the link steps of an undo of `people.merge` that a device sends one by one (`mergeUndo` of
 * merge.ts): the people that the merge took in. The step changes something only while all of them are live again. Their
 * `people.unmerge` goes first, so when the server refuses it (a later merge took one of them in, `E_PERSON_MERGED`, or
 * one was erased), the links stay as the merge left them instead of half of the undo going through.
 */
const ifPeopleLiveSchema = z.array(idSchema).min(1).max(PEOPLE_MERGE_MAX).optional();

/**
 * Locks the people in the order of their ids, as every person command does, and says whether those of
 * `if_people_live` are all live. Returns the locked rows by id, for the command's own person among them.
 */
async function lockPeople(
  context: CommandContext,
  ids: readonly string[],
  ifPeopleLive: readonly string[] = [],
): Promise<{ rows: Map<string, Row | undefined>; isAllowed: boolean }> {
  const rows = new Map<string, Row | undefined>();
  for (const id of [...new Set([...ids, ...ifPeopleLive])].sort()) {
    rows.set(id, await context.lock('people', id));
  }
  const isAllowed = ifPeopleLive.every((id) => rows.get(id)?.['deleted_at'] === null);
  return { rows, isAllowed };
}

/** Rows in the order of their ids: the device and the server write, and the undo takes back, the same order. */
async function sorted(
  context: CommandContext,
  table: string,
  where: Record<string, string | null>,
) {
  const rows = await context.find(table, where);
  return rows.sort((a, b) => (idIn(a) < idIn(b) ? -1 : 1));
}

type WorkspaceLinkContext = CommandContext<{
  person_workspaces: readonly ['person_id', 'workspace_id', 'role_title', 'deleted_at'];
}>;

/**
 * Makes the link of a person and a live workspace live, with the role when one is given: a new row, or the removed one
 * again (§2.3: two adds of one pair are one row). A live link keeps its role unless another is given.
 */
async function linkWorkspace(
  context: WorkspaceLinkContext,
  personId: string,
  workspaceId: string,
  role: { role_title?: string | null },
): Promise<void> {
  await live(context, 'workspaces', workspaceId, 'workspace_id');
  const id = personWorkspaceId(context.session.tenantId, personId, workspaceId);
  const row = await context.lock('person_workspaces', id);
  if (!row) {
    await context.insert('person_workspaces', {
      id,
      person_id: personId,
      workspace_id: workspaceId,
      role_title: role.role_title ?? null,
    });
  } else {
    await context.update('person_workspaces', id, { deleted_at: null, ...role });
  }
}

/** A person, by the screens: a new id, the name as typed, and the businesses (F4.4 Behaviors 1 and 4). */
export const createPerson = defineCommand({
  name: 'people.create',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    /** Made by the device, so the server makes the same row (§3.4). */
    id: idSchema,
    ...personPatchFields,
    display_name: nameSchema,
    /** The businesses the person works with, such as the one of the D-050 card. None: a personal contact. */
    workspaces: z
      .array(z.strictObject({ workspace_id: idSchema, role_title: roleTitleSchema.optional() }))
      .max(NEW_LINKS_MAX)
      .optional(),
  }),
  touches: {
    people: PERSON_EDITABLE,
    person_workspaces: ['person_id', 'workspace_id', 'role_title', 'deleted_at'],
  },
  // No natural key: two people may have one name ("محمد" of two businesses, F4.4 "Edge cases").
  run: async (context, { id, workspaces = [], ...fields }) => {
    await context.insert('people', { ...fields, id });
    const seen = new Set<string>();
    for (const { workspace_id, role_title } of workspaces) {
      if (seen.has(workspace_id)) throw new CommandError('E_INVALID_ARGS', ['workspaces']);
      seen.add(workspace_id);
      await linkWorkspace(context, id, workspace_id, { role_title: role_title ?? null });
    }
  },
  // Deleting the person hides the links too: a deleted person is in no business's list.
  invert: ({ entity_type, entity_id }): Inverse | null =>
    entity_type === 'people' ? inverse(deletePerson, { id: entity_id }) : null,
});

export const updatePerson = defineCommand({
  name: 'people.update',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: idSchema,
    /** Only the changed fields, so edits of other fields on other devices survive (§3.4 rule 2). */
    patch: z.strictObject(personPatchFields).refine((patch) => Object.keys(patch).length > 0),
    /**
     * For an undo that gives back fields as part of a larger group, such as that of `people.merge`: a person deleted
     * since keeps their fields, and the rest of the undo still goes through (02 §5.4), instead of `E_NOT_FOUND`.
     */
    if_live: z.literal(true).optional(),
  }),
  touches: { people: PERSON_EDITABLE },
  // A new name keeps the old one as an alias for 90 days, on the server (`deriveAliases`).
  run: async (context, { id, patch, if_live }) => {
    if (if_live) {
      const person = await context.lock('people', id);
      if (!person || person['deleted_at'] !== null) return;
    } else {
      await live(context, 'people', id);
    }
    await context.update('people', id, patch);
  },
  invert: ({ entity_id, before }): Inverse | undefined =>
    before ? inverse(updatePerson, { id: entity_id, patch: before }) : undefined,
});

/**
 * A soft delete (F4.4 Behavior 8, F0.5 Recently deleted): the person's items keep the mention text and lose the link,
 * and the server expires the person's aliases, so routing stops finding them. The links of the businesses stay for the
 * restore. The item links go first, so that the undo brings the person back before it puts them back.
 */
export const deletePerson = defineCommand({
  name: 'people.delete',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: idSchema }),
  touches: { people: ['deleted_at'], item_people: ['deleted_at'] },
  run: async (context, { id }) => {
    await live(context, 'people', id);
    for (const link of await sorted(context, 'item_people', { person_id: id, deleted_at: null })) {
      await context.update('item_people', idIn(link), { deleted_at: context.now });
    }
    await context.update('people', id, { deleted_at: context.now });
  },
  // The person comes back first, then each link, which `people.relinkItem` finds by its id: a change holds only
  // `deleted_at`, not the person or the item.
  invert: ({ entity_type, entity_id }): Inverse =>
    entity_type === 'people'
      ? inverse(restorePerson, { id: entity_id })
      : inverse(relinkPersonItem, { link_id: entity_id }),
});

/** Brings a deleted person back, without the links of the items: the undo of a delete puts each back. */
export const restorePerson = defineCommand({
  name: 'people.restore',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: idSchema }),
  touches: { people: ['deleted_at'] },
  run: async (context, { id }) => {
    const person = await context.lock('people', id);
    if (!person) throw new CommandError('E_NOT_FOUND', ['people']);
    await context.update('people', id, { deleted_at: null });
  },
  invert: ({ entity_id }): Inverse => inverse(deletePerson, { id: entity_id }),
});

/**
 * Takes links of items off their people, as `people.delete` does with all of a person's: the undo of putting one back
 * with `people.relinkItem`. A link that is removed already stays as it is.
 */
export const removePersonItemLinks = defineCommand({
  name: 'people.removeItemLinks',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    link_ids: z.array(idSchema).min(1).max(LINKS_MAX),
    /** A step of the undo of a merge: nothing changes unless these people are live again (`ifPeopleLiveSchema`). */
    if_people_live: ifPeopleLiveSchema,
  }),
  touches: { item_people: ['deleted_at'] },
  run: async (context, { link_ids, if_people_live }) => {
    if (if_people_live && !(await lockPeople(context, [], if_people_live)).isAllowed) return;
    for (const linkId of [...new Set(link_ids)].sort()) {
      const link = await context.lock('item_people', linkId);
      if (link && link['deleted_at'] === null) {
        await context.update('item_people', linkId, { deleted_at: context.now });
      }
    }
  },
  invert: ({ entity_id }): Inverse => inverse(relinkPersonItem, { link_id: entity_id }),
});

/**
 * The undo of `people.delete` and of `people.removeItemLinks`: the link of an item comes back while its person is live,
 * also on a deleted item, which keeps its links for its restore. A person deleted since, or an item purged, leaves it
 * removed, so that the rest of the undo still goes through (02 §5.4).
 */
export const relinkPersonItem = defineCommand({
  name: 'people.relinkItem',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    link_id: idSchema,
    /** A step of the undo of a merge: nothing changes unless these people are live again (`ifPeopleLiveSchema`). */
    if_people_live: ifPeopleLiveSchema,
  }),
  touches: { item_people: ['deleted_at'] },
  run: async (context, { link_id, if_people_live }) => {
    const found = await context.get('item_people', link_id);
    if (!found) throw new CommandError('E_NOT_FOUND', ['link_id']);
    // People, item, then link: a concurrent delete of the person or of the item is waited for, not read past.
    const personId = idIn(found, 'person_id');
    const { rows, isAllowed } = await lockPeople(context, [personId], if_people_live);
    const item = await context.lock('items', idIn(found, 'item_id'));
    await context.lock('item_people', link_id);
    if (!isAllowed || rows.get(personId)?.['deleted_at'] !== null || !item) return;
    await context.update('item_people', link_id, { deleted_at: null });
  },
  invert: ({ entity_id }): Inverse => inverse(removePersonItemLinks, { link_ids: [entity_id] }),
});

/**
 * A link of a person and a workspace, by the pair (the screens, the D-050 card) or by its own id (the undo, which names
 * the link that it changed: a change holds only the columns that changed).
 */
const workspaceLinkSchema = z.union([
  z.strictObject({
    person_id: idSchema,
    workspace_id: idSchema,
    /** "مدير الفرع". Missing: a new link has none, a live one keeps its own. NULL clears it. */
    role_title: roleTitleSchema.nullable().optional(),
  }),
  z.strictObject({
    link_id: idSchema,
    role_title: roleTitleSchema.nullable().optional(),
    /** A step of the undo of a merge: nothing changes unless these people are live again (`ifPeopleLiveSchema`). */
    if_people_live: ifPeopleLiveSchema,
  }),
]);
type WorkspaceLinkArgs = z.output<typeof workspaceLinkSchema>;

/** The role as it was, for an inverse that also puts it back. */
const roleBefore = (before: Row | null): { role_title?: Json } =>
  before && Object.hasOwn(before, 'role_title') ? { role_title: before['role_title'] ?? null } : {};

/** The inverse of a change of a workspace link: removed links come back, live ones go, a role goes back. */
export function invertWorkspaceLink({
  entity_id,
  before,
  after,
}: {
  entity_id: string;
  before: Row | null;
  after: Row;
}) {
  const role = roleBefore(before);
  if (before === null) return inverse(unlinkPersonWorkspace, { link_id: entity_id });
  if (Object.hasOwn(after, 'deleted_at')) {
    return after['deleted_at'] === null
      ? inverse(unlinkPersonWorkspace, { link_id: entity_id, ...role })
      : inverse(linkPersonWorkspace, { link_id: entity_id, ...role });
  }
  return inverse(linkPersonWorkspace, { link_id: entity_id, ...role });
}

/** Links a person to a business they work with (F4.4 Behavior 1), or changes their role there. Twice is once. */
export const linkPersonWorkspace = defineCommand({
  name: 'people.linkWorkspace',
  v: 1,
  clientCallable: true,
  args: workspaceLinkSchema,
  touches: { person_workspaces: ['person_id', 'workspace_id', 'role_title', 'deleted_at'] },
  run: async (context, args: WorkspaceLinkArgs) => {
    const role = args.role_title === undefined ? {} : { role_title: args.role_title };
    if ('link_id' in args) {
      // The undo of an unlink: the link as it was, once its person and workspace are there again. One that is deleted
      // since leaves the link removed, so that the rest of the undo still goes through (02 §5.4).
      const found = await context.get('person_workspaces', args.link_id);
      if (!found) throw new CommandError('E_NOT_FOUND', ['link_id']);
      const personId = idIn(found, 'person_id');
      const { rows, isAllowed } = await lockPeople(context, [personId], args.if_people_live);
      const workspace = await context.lock('workspaces', idIn(found, 'workspace_id'));
      await context.lock('person_workspaces', args.link_id);
      const person = rows.get(personId);
      if (!isAllowed || person?.['deleted_at'] !== null || workspace?.['deleted_at'] !== null) {
        return;
      }
      await context.update('person_workspaces', args.link_id, { deleted_at: null, ...role });
      return;
    }
    await live(context, 'people', args.person_id, 'person_id');
    await linkWorkspace(context, args.person_id, args.workspace_id, role);
  },
  invert: invertWorkspaceLink,
});

/** Takes a business off a person: a soft delete of the link (§2.3). A link that is not there, or removed, is no change. */
export const unlinkPersonWorkspace = defineCommand({
  name: 'people.unlinkWorkspace',
  v: 1,
  clientCallable: true,
  args: workspaceLinkSchema,
  touches: { person_workspaces: ['role_title', 'deleted_at'] },
  run: async (context, args: WorkspaceLinkArgs) => {
    if ('link_id' in args && args.if_people_live) {
      if (!(await lockPeople(context, [], args.if_people_live)).isAllowed) return;
    }
    const id =
      'link_id' in args
        ? args.link_id
        : personWorkspaceId(context.session.tenantId, args.person_id, args.workspace_id);
    const row = await context.lock('person_workspaces', id);
    if (!row || row['deleted_at'] !== null) return;
    const role = args.role_title === undefined ? {} : { role_title: args.role_title };
    await context.update('person_workspaces', id, { deleted_at: context.now, ...role });
  },
  invert: invertWorkspaceLink,
});

// Other names (F4.4 Behavior 2). Written by the server only (02 §2.6), so these never run on a device.

const aliasSchema = z.string().trim().min(1).max(ALIAS_MAX);
const PERSON_ALIASES = ALIASED_TABLES['people'];

/** Whether an alias still routes: no end, or an end that has not come. */
const isLive = (alias: Row, now: string) => {
  const end = alias['expires_at'];
  return typeof end !== 'string' || end > now;
};

/**
 * What an undo gives back to an alias besides its end: the source, weight and provenance of a generated variant that
 * `people.addAlias` made the owner's, or that `people.removeAlias` set aside (F2.6 Behavior 5).
 */
const restoreSchema = z
  .strictObject({
    source: aliasSourceSchema.optional(),
    weight: z.number().min(0).max(1).optional(),
    provenance: aliasProvenanceSchema.optional(),
  })
  .refine((restore) => Object.keys(restore).length > 0);

/** The columns of `restoreSchema` that a change wrote, as they were before it. */
function restoreOf(before: Row | null): { restore?: Record<string, Json> } {
  if (!before) return {};
  const restore = Object.fromEntries(
    (['source', 'weight', 'provenance'] as const)
      .filter((column) => Object.hasOwn(before, column))
      .map((column) => [column, before[column] ?? null]),
  );
  return Object.keys(restore).length > 0 ? { restore } : {};
}

/**
 * The weight of a generated variant that the owner removed: it stays, ended, so that the next rename does not generate
 * it again, and the retention keeps it while the person exists (`entity_aliases` in `registry.ts` of `@dawwen/db`).
 */
export const REMOVED_VARIANT_WEIGHT = 0;

/** The alias of a person, locked, and checked to be one: an id of another entity is not found. */
async function personAlias(context: CommandContext, id: string): Promise<Row> {
  const alias = await context.lock('entity_aliases', id);
  if (alias?.['entity_type'] !== 'person') throw new CommandError('E_NOT_FOUND', ['alias_id']);
  return alias;
}

/**
 * Adds another name of a person, such as "الواد حسن", "Hassan" or "7assan", so that routing finds them without a model
 * (F4.4-AC1). A spelling the person has already (after `normalizePersonName`) is no change; one with an end, such as
 * an old name in its 90 days or a removed alias, loses the end and stays. `workspace_id` scopes it to a business, for the two "محمد" of two
 * businesses (F4.4 "Edge cases"). A generated variant ("ميدو") becomes the owner's: `source='user'`, weight 1. By
 * `alias_id`: an undo, which gives back the end it had and, with `restore`, what it was before (the undo of making a
 * variant the owner's, or of removing one).
 */
export const addPersonAlias = defineCommand({
  name: 'people.addAlias',
  v: 1,
  clientCallable: false,
  args: z.union([
    z.strictObject({
      id: idSchema,
      alias: aliasSchema,
      workspace_id: idSchema.nullable().optional(),
    }),
    z.strictObject({
      alias_id: idSchema,
      expires_at: instantSchema.nullable().optional(),
      restore: restoreSchema.optional(),
    }),
  ]),
  touches: {
    entity_aliases: [
      'workspace_id',
      'entity_type',
      'entity_id',
      'alias',
      'alias_norm',
      'script',
      'source',
      'weight',
      'provenance',
      'expires_at',
    ],
  },
  run: async (context, args) => {
    if ('alias_id' in args) {
      const alias = await personAlias(context, args.alias_id);
      const person = await context.get('people', idIn(alias, 'entity_id'));
      // A person deleted since keeps the alias expired with them.
      if (person?.['deleted_at'] !== null) return;
      await context.update('entity_aliases', args.alias_id, {
        expires_at: args.expires_at ?? null,
        ...args.restore,
      });
      return;
    }
    const { id, alias, workspace_id = null } = args;
    await live(context, 'people', id);
    if (workspace_id !== null) await live(context, 'workspaces', workspace_id, 'workspace_id');
    const alias_norm = aliasNormOf('person', alias);
    if (alias_norm === '') throw new CommandError('E_INVALID_ARGS', ['alias']);
    const [found] = await context.find('entity_aliases', {
      entity_type: 'person',
      entity_id: id,
      alias_norm,
    });
    if (found) {
      // An end of any kind goes: an old name in its 90 days is the owner's again, for good. A spelling that the
      // pipeline guessed or learned ("ميدو", F2.6 Behavior 5) is the owner's now, at full weight.
      await context.update('entity_aliases', idIn(found), {
        expires_at: null,
        ...(found['source'] === 'pipeline'
          ? { source: 'user', weight: 1, provenance: 'owner' }
          : {}),
      });
      return;
    }
    await context.insert('entity_aliases', {
      id: personAliasId(context.session.tenantId, id, alias_norm),
      workspace_id,
      entity_type: 'person',
      entity_id: id,
      alias,
      alias_norm,
      script: detectScript(alias),
      source: 'user',
    });
  },
  invert: ({ entity_id, before }): Inverse => {
    const restored = restoreOf(before);
    // A variant made the owner's (or a restore by an undo) goes back to what it was, and keeps routing.
    if (restored.restore) {
      return inverse(addPersonAlias, {
        alias_id: entity_id,
        expires_at: before?.['expires_at'] ?? null,
        ...restored,
      });
    }
    return inverse(removePersonAlias, {
      alias_id: entity_id,
      ...(typeof before?.['expires_at'] === 'string' ? { expires_at: before['expires_at'] } : {}),
    });
  },
});

/**
 * Takes a name off a person: the alias ends now, so routing stops finding it, and the retention purges it (02 §9.4).
 * The names of the person themselves stay: rename the person instead. A generated variant that the owner removes also
 * gets `REMOVED_VARIANT_WEIGHT`, so that it is not generated again. By `alias_id` with `expires_at`: the undo of
 * bringing an old name back, which gives back its end.
 */
export const removePersonAlias = defineCommand({
  name: 'people.removeAlias',
  v: 1,
  clientCallable: false,
  args: z.union([
    z.strictObject({ id: idSchema, alias: aliasSchema }),
    z.strictObject({ alias_id: idSchema, expires_at: instantSchema.optional() }),
  ]),
  touches: { entity_aliases: ['expires_at', 'weight'] },
  run: async (context, args) => {
    let row: Row | undefined;
    if ('alias_id' in args) {
      row = await personAlias(context, args.alias_id);
    } else {
      await live(context, 'people', args.id);
      const [found] = await context.find('entity_aliases', {
        entity_type: 'person',
        entity_id: args.id,
        alias_norm: aliasNormOf('person', args.alias),
      });
      row = found && (await context.lock('entity_aliases', idIn(found)));
    }
    if (!row || !isLive(row, context.now)) return;
    const person = await context.get('people', idIn(row, 'entity_id'));
    if (person && person['deleted_at'] === null && PERSON_ALIASES) {
      const names = aliasTextsOf(PERSON_ALIASES, person).map((name) => aliasNormOf('person', name));
      // A name of the person routes while it is their name. The undo of an add leaves it to the name.
      if (names.includes(text(row['alias_norm']))) {
        if ('alias_id' in args) return;
        throw new CommandError('E_INVALID_ARGS', ['alias']);
      }
    }
    if ('alias_id' in args) {
      await context.update('entity_aliases', idIn(row), {
        expires_at: args.expires_at ?? context.now,
      });
      return;
    }
    await context.update('entity_aliases', idIn(row), {
      expires_at: context.now,
      ...(row['source'] === 'pipeline' ? { weight: REMOVED_VARIANT_WEIGHT } : {}),
    });
  },
  invert: ({ entity_id, before }): Inverse =>
    inverse(addPersonAlias, {
      alias_id: entity_id,
      expires_at: before?.['expires_at'] ?? null,
      ...restoreOf(before),
    }),
});

export const PERSON_COMMANDS = [
  createPerson,
  updatePerson,
  deletePerson,
  restorePerson,
  removePersonItemLinks,
  relinkPersonItem,
  linkPersonWorkspace,
  unlinkPersonWorkspace,
  addPersonAlias,
  removePersonAlias,
] as const;
