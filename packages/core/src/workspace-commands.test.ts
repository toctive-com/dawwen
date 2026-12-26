// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { createMemoryBench } from '../test/memory-repo.js';
import type { AnyCommand, Change } from './commands/define.js';
import { executeCommand, parseArgs } from './commands/execute.js';
import { COMMANDS, resolveUpload } from './commands/registry.js';
import type { Row } from './commands/repo.js';
import {
  archiveWorkspace,
  createWorkspace,
  reorderWorkspace,
  unarchiveWorkspace,
  updateWorkspace,
  WORKSPACE_COMMANDS,
} from './workspace-commands.js';
import { PERSONAL_WORKSPACE } from './workspaces.js';

/** A tenant with its Personal workspace, as sign-up leaves it. */
async function setUp() {
  const bench = createMemoryBench();
  const personal = bench.newId();
  await bench.transact((repo) =>
    repo.insert('workspaces', { ...PERSONAL_WORKSPACE, id: personal }),
  );
  const run = (command: AnyCommand, args: unknown) =>
    bench.transact((repo) =>
      executeCommand(command, args as never, { repo, session: bench.session, now: new Date() }),
    );
  const row = (id: string) => bench.transact((repo) => repo.get('workspaces', id));
  /** Undoes what a command changed as the undo engine will: each inverse checked like an upload, in reverse order. */
  const undo = async (command: AnyCommand, changes: Change[]) => {
    for (const change of [...changes].reverse()) {
      const inverse = command.invert?.(change);
      if (!inverse) throw new Error(`${command.name} has no inverse`);
      const resolved = resolveUpload(inverse, {});
      await run(resolved.command, parseArgs(resolved.command, resolved.args));
    }
  };
  return { ...bench, personal, run, row, undo };
}

const pick = (row: Row | undefined, columns: string[]) =>
  Object.fromEntries(columns.map((column) => [column, row?.[column] ?? null]));

test('[F4.1-AC1] the Personal workspace is never archived, but can be renamed and recolored', async () => {
  const { personal, run, row } = await setUp();
  await expect(run(archiveWorkspace, { id: personal })).rejects.toMatchObject({
    code: 'E_WORKSPACE_PERSONAL_LOCKED',
  });
  await run(updateWorkspace, { id: personal, patch: { name: 'أنا', color: 'pink' } });
  expect(await row(personal)).toMatchObject({ name: 'أنا', color: 'pink', kind: 'personal' });
  // Its kind cannot change, and no command makes a second one.
  await expect(
    run(updateWorkspace, { id: personal, patch: { kind: 'business' } }),
  ).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });
});

test('a new workspace is always a business, with the id of the device', async () => {
  const { newId, run, row } = await setUp();
  const id = newId();
  await expect(
    run(createWorkspace, { id, name: 'البيت', sort_key: 'a1', kind: 'personal' }),
  ).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });
  const [change] = await run(createWorkspace, {
    id,
    name: '  مطعم زايد ',
    name_alt: 'Zayed Kitchen',
    color: 'orange',
    icon: 'utensils',
    sort_key: 'a1',
  });
  expect(change).toMatchObject({ entity_type: 'workspaces', entity_id: id, before: null });
  expect(await row(id)).toMatchObject({
    name: 'مطعم زايد',
    name_alt: 'Zayed Kitchen',
    kind: 'business',
    pulse_enabled: true,
    archived_at: null,
  });
});

test('[F4.1-AC2] a name that equals another after the Arabic fold is refused, also as a rename', async () => {
  const { newId, run } = await setUp();
  const [restaurant, factory] = [newId(), newId()];
  await run(createWorkspace, { id: restaurant, name: 'المطعم', sort_key: 'a1' });
  await run(createWorkspace, { id: factory, name: 'المصنع', sort_key: 'a2' });
  for (const name of ['المطعم ', 'المطعّم', 'الـمطعم']) {
    await expect(run(createWorkspace, { id: newId(), name, sort_key: 'a3' })).rejects.toMatchObject(
      { code: 'E_CONFLICT_NATURAL_KEY' },
    );
  }
  await expect(
    run(updateWorkspace, { id: factory, patch: { name: 'المطعّم' } }),
  ).rejects.toMatchObject({ code: 'E_CONFLICT_NATURAL_KEY' });
  // An archived workspace keeps its name: restoring it must not meet a twin.
  await run(archiveWorkspace, { id: restaurant });
  await expect(
    run(createWorkspace, { id: newId(), name: 'المطعم', sort_key: 'a3' }),
  ).rejects.toMatchObject({ code: 'E_CONFLICT_NATURAL_KEY' });
});

test('archive and unarchive set and clear the moment, and archiving twice keeps the first one', async () => {
  const { newId, run, row, tick } = await setUp();
  const id = newId();
  await run(createWorkspace, { id, name: 'الورشة', sort_key: 'a1' });
  const [archived] = await run(archiveWorkspace, { id });
  const moment = archived?.after['archived_at'];
  expect(moment).toEqual(expect.any(String));
  await tick();
  expect(await run(archiveWorkspace, { id })).toEqual([]);
  expect((await row(id))?.['archived_at']).toBe(moment);
  await run(unarchiveWorkspace, { id });
  expect((await row(id))?.['archived_at']).toBeNull();
});

test('commands do not reach a workspace that does not exist or was deleted', async () => {
  const { newId, run, transact } = await setUp();
  const [missing, deleted] = [newId(), newId()];
  await run(createWorkspace, { id: deleted, name: 'قديم', sort_key: 'a1' });
  await transact((repo) =>
    repo.update('workspaces', deleted, { deleted_at: '2026-12-19T10:00:00.000Z' }),
  );
  for (const id of [missing, deleted]) {
    for (const [command, args] of [
      [updateWorkspace, { id, patch: { color: 'red' } }],
      [archiveWorkspace, { id }],
      [unarchiveWorkspace, { id }],
      [reorderWorkspace, { id, sort_key: 'b0' }],
    ] as const) {
      await expect(run(command, args)).rejects.toMatchObject({ code: 'E_NOT_FOUND' });
    }
  }
});

test('an update needs a field, and refuses values that the database would refuse', async () => {
  const { personal, run } = await setUp();
  for (const patch of [
    {},
    { name: ' ' },
    { name: 'م'.repeat(61) },
    { timezone: '+02:00' },
    { work_days: [] },
    { work_days: [7] },
    { capacity_share_pct: 50 },
    { sort_key: 'b0' },
    { archived_at: null },
  ]) {
    await expect(run(updateWorkspace, { id: personal, patch })).rejects.toMatchObject({
      code: 'E_INVALID_ARGS',
    });
  }
  await expect(run(reorderWorkspace, { id: personal, sort_key: 'a 1' })).rejects.toMatchObject({
    code: 'E_INVALID_ARGS',
  });
});

test.each([
  [
    'update',
    updateWorkspace,
    (id: string) => ({
      id,
      patch: { name: 'المطعم الجديد', color: 'red', work_days: [0, 1], vocabulary: [] },
    }),
  ],
  ['archive', archiveWorkspace, (id: string) => ({ id })],
  ['reorder', reorderWorkspace, (id: string) => ({ id, sort_key: 'Zz' })],
] as const)('undoing %s gives back the workspace as it was', async (_name, command, argsOf) => {
  const { newId, run, row, undo } = await setUp();
  const id = newId();
  await run(createWorkspace, {
    id,
    name: 'المطعم',
    color: 'orange',
    vocabulary: [{ term: 'المورد', variants: [], kind: 'jargon' }],
    sort_key: 'a1',
  });
  const columns = ['name', 'color', 'work_days', 'vocabulary', 'archived_at', 'sort_key'];
  const before = pick(await row(id), columns);
  const changes = await run(command, argsOf(id));
  expect(pick(await row(id), columns)).not.toEqual(before);
  await undo(command, changes);
  expect(pick(await row(id), columns)).toEqual(before);
});

test('undoing a create archives the workspace, and undoing that brings it back', async () => {
  const { newId, run, row, undo } = await setUp();
  const id = newId();
  const created = await run(createWorkspace, { id, name: 'الفرع', sort_key: 'a1' });
  await undo(createWorkspace, created);
  expect((await row(id))?.['archived_at']).toEqual(expect.any(String));
  const [inverse] = created.map((change) => createWorkspace.invert?.(change));
  expect(inverse).toEqual({ name: 'workspace.archive', v: 1, args: { id } });
  expect(
    unarchiveWorkspace.invert?.({
      entity_type: 'workspaces',
      entity_id: id,
      before: null,
      after: {},
    }),
  ).toEqual({ name: 'workspace.archive', v: 1, args: { id } });
  expect(
    archiveWorkspace.invert?.({
      entity_type: 'workspaces',
      entity_id: id,
      before: null,
      after: {},
    }),
  ).toEqual({ name: 'workspace.unarchive', v: 1, args: { id } });
});

test('[F4.1-AC6] every workspace command runs offline and declares its inverse', () => {
  for (const command of WORKSPACE_COMMANDS) {
    expect(command.clientCallable).toBe(true);
    expect(command.invert).toBeTypeOf('function');
    expect(COMMANDS).toContain(command);
  }
});
