// SPDX-License-Identifier: AGPL-3.0-only
// Offline commands on `workspaces`, for the conflict matrix only. The product's commands (`workspace.*`, T4.1-02) have no
// soft delete and no restore, which the matrix needs: deleting a workspace is F0.10, and runs on the server. These
// have the shapes of 02-architecture §3.4 (a create with the device's id, an update that carries only the changed
// fields, a soft delete). Not in the offline inventory: the app never has them.
import { type AnyCommand, COMMANDS, defineCommand } from '@dawwen/core';
import { z } from 'zod';

const columns = [
  'name',
  'name_alt',
  'kind',
  'sort_key',
  'capacity_share_pct',
  'deleted_at',
] as const;

export const createWorkspace = defineCommand({
  name: 'test_workspaces.create',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: z.uuid(),
    name: z.string().min(1),
    sort_key: z.string().min(1).default('a0'),
    capacity_share_pct: z.int().optional(),
  }),
  touches: { workspaces: columns },
  run: ({ insert }, { id, name, sort_key, capacity_share_pct }) =>
    insert('workspaces', { id, name, kind: 'business', sort_key, capacity_share_pct }),
});

/** Only the fields that the user changed (§3.4 rule 2), like `items.update {id, patch}`. */
export const updateWorkspace = defineCommand({
  name: 'test_workspaces.update',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: z.uuid(),
    patch: z
      .strictObject({
        name: z.string().min(1).optional(),
        name_alt: z.string().nullable().optional(),
        sort_key: z.string().min(1).optional(),
        capacity_share_pct: z.int().nullable().optional(),
      })
      .refine((patch) => Object.keys(patch).length > 0),
  }),
  touches: { workspaces: columns },
  run: ({ update }, { id, patch }) => update('workspaces', id, patch),
});

/** A soft delete (§3.4 rule 5). `deleted_at` is set once: a second delete keeps the first moment (rule 7). */
export const deleteWorkspace = defineCommand({
  name: 'test_workspaces.delete',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: z.uuid() }),
  touches: { workspaces: columns },
  run: async ({ lock, update, now }, { id }) => {
    const row = await lock('workspaces', id);
    // A missing row: the update refuses it with E_NOT_FOUND.
    if (row?.['deleted_at']) return;
    await update('workspaces', id, { deleted_at: now });
  },
});

export const restoreWorkspace = defineCommand({
  name: 'test_workspaces.restore',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: z.uuid() }),
  touches: { workspaces: columns },
  run: ({ update }, { id }) => update('workspaces', id, { deleted_at: null }),
});

/** The product's commands and these: what the API of the matrix runs. */
export const MATRIX_COMMANDS: readonly AnyCommand[] = [
  ...COMMANDS,
  createWorkspace,
  updateWorkspace,
  deleteWorkspace,
  restoreWorkspace,
] as AnyCommand[];
