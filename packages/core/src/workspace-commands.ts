// SPDX-License-Identifier: AGPL-3.0-only
// The commands of workspaces (E4 F4.1, T4.1-02). All run offline (F4.1-AC6). Names are unique after `normalizeArabic`
// among live workspaces: every Repo refuses a second one, and the server turns a create that met a name of another
// device into the row it has (§3.4 rule 11), so two offline creates leave one workspace.
import { z } from 'zod';
import {
  type AnyCommand,
  type CommandContext,
  defineCommand,
  type Inverse,
} from './commands/define.js';
import { CommandError } from './commands/errors.js';
import type { Json, Row } from './commands/repo.js';
import { workspaceColorSchema, workspaceIconSchema } from './enums.js';
import { someDaysSchema, weeklySpansSchema } from './settings/groups.js';
import { timeZoneSchema } from './settings/update.js';
import { WORKSPACE_NAME_MAX, workspaceVocabularySchema } from './workspaces.js';

const nameSchema = z.string().trim().min(1).max(WORKSPACE_NAME_MAX);
/** A key of fractional indexing, compared by bytes: the app makes one between its neighbours. */
export const sortKeySchema = z
  .string()
  .max(64)
  .regex(/^[0-9A-Za-z]+$/);

/**
 * What the owner edits (F4.1 "Fields"). Not `kind`: a business never becomes Personal, nor the reverse. Not
 * `capacity_share_pct` (F6.2), `sort_key` (`workspace.reorder`) or `archived_at` (`workspace.archive`).
 */
const editable = {
  name: nameSchema,
  name_alt: nameSchema.nullable(),
  color: workspaceColorSchema.nullable(),
  icon: workspaceIconSchema.nullable(),
  /** NULL: the user's time zone. Only for times that other people see (F4.1 "Time-zone rule"). */
  timezone: timeZoneSchema.nullable(),
  vocabulary: workspaceVocabularySchema,
  pulse_enabled: z.boolean(),
  /** NULL: the user's work week (D-097). */
  work_days: someDaysSchema.nullable(),
  work_hours: weeklySpansSchema.nullable(),
  weekend_active: z.boolean(),
};
const EDITABLE = Object.keys(editable) as (keyof typeof editable)[];

const optional = Object.fromEntries(
  Object.entries(editable).map(([field, schema]) => [field, schema.optional()]),
) as { [Field in keyof typeof editable]: z.ZodOptional<(typeof editable)[Field]> };

const idOnly = z.strictObject({ id: z.uuid() });

/** A live workspace, locked for the rest of the command. A deleted one is gone for commands (F0.10). */
async function liveWorkspace(context: CommandContext, id: string): Promise<Row> {
  const row = await context.lock('workspaces', id);
  if (!row || row['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['workspaces']);
  return row;
}

/** Called only when a change is undone, so it may name a command defined further down. */
const inverse = ({ name, v }: AnyCommand, args: Json): Inverse => ({ name, v, args });

export const createWorkspace = defineCommand({
  name: 'workspace.create',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    /** Made by the device, so the server makes the same row (§3.4). */
    id: z.uuid(),
    sort_key: sortKeySchema,
    ...optional,
    name: nameSchema,
  }),
  touches: { workspaces: ['kind', 'sort_key', ...EDITABLE] },
  // Only businesses: the Personal workspace comes with the tenant (F4.1 "Bootstrap").
  run: (context, { id, ...fields }) =>
    context.insert('workspaces', { ...fields, id, kind: 'business' }),
  // There is no delete before F0.10: archiving takes it out of the switcher, and undoing that brings it back.
  invert: ({ entity_id }): Inverse => inverse(archiveWorkspace, { id: entity_id }),
});

export const updateWorkspace = defineCommand({
  name: 'workspace.update',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: z.uuid(),
    /** Only the changed fields, so edits of other fields on other devices survive (§3.4 rule 2). */
    patch: z.strictObject(optional).refine((patch) => Object.keys(patch).length > 0),
  }),
  touches: { workspaces: EDITABLE },
  // The Personal workspace too: it can be renamed and recolored (F4.1 Behavior 1).
  run: async (context, { id, patch }) => {
    await liveWorkspace(context, id);
    await context.update('workspaces', id, patch);
  },
  invert: ({ entity_id, before }): Inverse | undefined =>
    before ? inverse(updateWorkspace, { id: entity_id, patch: before }) : undefined,
});

export const archiveWorkspace = defineCommand({
  name: 'workspace.archive',
  v: 1,
  clientCallable: true,
  args: idOnly,
  touches: { workspaces: ['archived_at'] },
  run: async (context, { id }) => {
    const row = await liveWorkspace(context, id);
    if (row['kind'] === 'personal') throw new CommandError('E_WORKSPACE_PERSONAL_LOCKED');
    // Archived already: the first moment stays.
    if (row['archived_at'] === null)
      await context.update('workspaces', id, { archived_at: context.now });
  },
  invert: ({ entity_id }): Inverse => inverse(unarchiveWorkspace, { id: entity_id }),
});

export const unarchiveWorkspace = defineCommand({
  name: 'workspace.unarchive',
  v: 1,
  clientCallable: true,
  args: idOnly,
  touches: { workspaces: ['archived_at'] },
  run: async (context, { id }) => {
    await liveWorkspace(context, id);
    await context.update('workspaces', id, { archived_at: null });
  },
  invert: ({ entity_id }): Inverse => inverse(archiveWorkspace, { id: entity_id }),
});

export const reorderWorkspace = defineCommand({
  name: 'workspace.reorder',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: z.uuid(), sort_key: sortKeySchema }),
  touches: { workspaces: ['sort_key'] },
  run: async (context, { id, sort_key }) => {
    await liveWorkspace(context, id);
    await context.update('workspaces', id, { sort_key });
  },
  invert: ({ entity_id, before }): Inverse | undefined =>
    typeof before?.['sort_key'] === 'string'
      ? inverse(reorderWorkspace, { id: entity_id, sort_key: before['sort_key'] })
      : undefined,
});

export const WORKSPACE_COMMANDS = [
  createWorkspace,
  updateWorkspace,
  archiveWorkspace,
  unarchiveWorkspace,
  reorderWorkspace,
] as const;
