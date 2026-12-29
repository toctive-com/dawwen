// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import type { AnyCommand, Change } from '../commands/define.js';
import { executeCommand, parseArgs } from '../commands/execute.js';
import { resolveUpload } from '../commands/registry.js';
import type { Row } from '../commands/repo.js';
import { itemStatusSchema } from '../enums.js';
import { deterministicId } from '../ids.js';
import {
  completeTask,
  ITEM_COMMANDS,
  lockField,
  reopenTask,
  setPriority,
  setStatus,
  unlockField,
} from './commands.js';
import { STATUS_TRANSITIONS } from './status-machine.js';

const NOW = new Date('2026-12-29T10:00:00.000Z');
const LATER = new Date('2026-12-29T12:00:00.000Z');
const FIRST_DONE = '2026-12-20T08:30:00.000Z';

/** A tenant with a workspace and one item in it. */
async function setUp(item: Row = { type: 'task', status: 'todo' }) {
  const bench = createMemoryBench();
  const [workspace, id] = [bench.newId(), bench.newId()];
  await bench.transact(async (repo) => {
    await repo.insert('workspaces', {
      id: workspace,
      name: 'الشغل',
      kind: 'business',
      sort_key: 'a0',
    });
    await repo.insert('items', {
      id,
      workspace_id: workspace,
      title: 'كلم المحاسب',
      sort_key: 'a0',
      ...item,
    });
  });
  const run = (command: AnyCommand, args: unknown, now = NOW) =>
    bench.transact((repo) =>
      executeCommand(command, args as never, { repo, session: bench.session, now }),
    );
  const row = (table = 'items', rowId = id) => bench.transact((repo) => repo.get(table, rowId));
  /**
   * Undoes the changes of one action group as the undo engine will (§5.4): each inverse checked like an upload, in
   * reverse order. Returns the changes of the undo, whose undo is the redo.
   */
  const undo = async (command: AnyCommand, changes: Change[], now = LATER) => {
    const done: { command: AnyCommand; changes: Change[] }[] = [];
    for (const change of [...changes].reverse()) {
      const inverse = command.invert?.(change);
      if (!inverse) throw new Error(`${command.name} has no inverse for ${change.entity_type}`);
      const resolved = resolveUpload(inverse, {});
      const parsed: unknown = parseArgs(resolved.command, resolved.args);
      done.push({ command: resolved.command, changes: await run(resolved.command, parsed, now) });
    }
    return done;
  };
  /** Undoes an undo: each of its steps with the command that made it. */
  const redo = async (steps: Awaited<ReturnType<typeof undo>>) => {
    for (const step of [...steps].reverse()) await undo(step.command, step.changes);
  };
  const lockId = deterministicId(bench.session.tenantId, 'item_field_locks', id, 'priority');
  return { ...bench, id, run, row, undo, redo, lockId };
}

const pick = (row: Row | undefined) => ({
  status: row?.['status'] ?? null,
  completed_at: row?.['completed_at'] ?? null,
});

describe('status', () => {
  test('[F4.2-AC1] [F4.2-AC10] a done item reopens to todo without a moment, and one undo brings back the first one', async () => {
    const { id, run, row, undo } = await setUp({
      type: 'task',
      status: 'done',
      completed_at: FIRST_DONE,
    });
    const changes = await run(reopenTask, { id });
    expect(pick(await row())).toEqual({ status: 'todo', completed_at: null });
    await undo(reopenTask, changes);
    expect(pick(await row())).toEqual({ status: 'done', completed_at: FIRST_DONE });
  });

  test('[F4.2] completing sets the moment of the run once, and its undo goes back to the status before', async () => {
    const { id, run, row, undo, redo } = await setUp({ type: 'follow_up', status: 'in_progress' });
    const changes = await run(completeTask, { id });
    expect(pick(await row())).toEqual({ status: 'done', completed_at: NOW.toISOString() });
    // Again, as a second device that completed it offline: the first moment stays.
    expect(await run(completeTask, { id }, LATER)).toEqual([]);
    const steps = await undo(completeTask, changes);
    expect(pick(await row())).toEqual({ status: 'in_progress', completed_at: null });
    await redo(steps);
    expect(pick(await row())).toEqual({ status: 'done', completed_at: NOW.toISOString() });
  });

  test('[F4.2] reopening an open item changes nothing', async () => {
    const { id, run, row } = await setUp({ type: 'task', status: 'someday' });
    expect(await run(reopenTask, { id })).toEqual([]);
    expect(pick(await row())).toEqual({ status: 'someday', completed_at: null });
  });

  test('[F4.2] a cancelled task reopens to todo, but is not completed before that', async () => {
    const { id, run, row } = await setUp({ type: 'task', status: 'cancelled' });
    await expect(run(completeTask, { id })).rejects.toMatchObject({ code: 'E_STATUS_TRANSITION' });
    await run(reopenTask, { id });
    expect(pick(await row())).toEqual({ status: 'todo', completed_at: null });
  });

  test('[F4.2-AC2] a disallowed transition fails with E_STATUS_TRANSITION and writes nothing', async () => {
    const { id, run, row } = await setUp({ type: 'note' });
    const before = await row();
    for (const [command, args] of [
      [setStatus, { id, status: 'waiting' }],
      [completeTask, { id }],
      [reopenTask, { id }],
    ] as const) {
      await expect(run(command, args)).rejects.toMatchObject({
        code: 'E_STATUS_TRANSITION',
        fields: ['status'],
      });
    }
    expect(await row()).toEqual(before);
  });

  test('[F4.2] every allowed change of status is undone to the status and the moment before', async () => {
    for (const from of itemStatusSchema.options) {
      for (const to of STATUS_TRANSITIONS[from]) {
        const done = from === 'done' ? { completed_at: FIRST_DONE } : {};
        const { id, run, row, undo } = await setUp({ type: 'task', status: from, ...done });
        const changes = await run(setStatus, { id, status: to });
        expect(pick(await row())).toEqual({
          status: to,
          completed_at: to === 'done' ? NOW.toISOString() : null,
        });
        await undo(setStatus, changes);
        expect(pick(await row()), `${from} > ${to} > ${from}`).toEqual({
          status: from,
          completed_at: done.completed_at ?? null,
        });
      }
    }
  });

  test('a moment of completion only comes with done, and the same status changes nothing', async () => {
    const { id, run, row } = await setUp({ type: 'task', status: 'todo' });
    await expect(
      run(setStatus, { id, status: 'todo', completed_at: FIRST_DONE }),
    ).rejects.toMatchObject({ code: 'E_INVALID_ARGS', fields: ['completed_at'] });
    // Any offset, stored as the one text of every platform.
    await run(setStatus, { id, status: 'done', completed_at: '2026-12-20T10:30:00+02:00' });
    await run(setStatus, { id, status: 'done', completed_at: FIRST_DONE });
    expect(await run(setStatus, { id, status: 'done' })).toEqual([]);
    expect(pick(await row())).toEqual({ status: 'done', completed_at: FIRST_DONE });
  });
});

describe('priority', () => {
  test('[F4.2] the owner sets 1 to 4 as it is, and the field is locked against the pipeline and the agent', async () => {
    const { id, run, row, lockId } = await setUp({ type: 'idea' });
    const changes = await run(setPriority, { id, priority: 1 });
    expect(changes.map(({ entity_type }) => entity_type)).toEqual(['item_field_locks', 'items']);
    expect((await row())?.['priority']).toBe(1);
    expect(await row('item_field_locks', lockId)).toMatchObject({
      item_id: id,
      field: 'priority',
      locked_at: NOW.toISOString(),
      unlocked_at: null,
      locked_by: 'user',
    });
    await run(setPriority, { id, priority: null });
    expect((await row())?.['priority']).toBeNull();
    for (const priority of [0, 5, 1.5, '2']) {
      await expect(run(setPriority, { id, priority })).rejects.toMatchObject({
        code: 'E_INVALID_ARGS',
      });
    }
  });

  test('[F4.2] one undo gives back the priority and the lock state, and a redo both again', async () => {
    const { id, run, row, undo, redo, lockId } = await setUp({
      type: 'task',
      status: 'todo',
      priority: 3,
    });
    const steps = await undo(setPriority, await run(setPriority, { id, priority: 1 }));
    expect((await row())?.['priority']).toBe(3);
    expect(await row('item_field_locks', lockId)).toMatchObject({
      unlocked_at: LATER.toISOString(),
    });
    await redo(steps);
    expect((await row())?.['priority']).toBe(1);
    expect(await row('item_field_locks', lockId)).toMatchObject({ unlocked_at: null });
  });

  test('[F4.2] the undo of a change under an older lock keeps that lock', async () => {
    const { id, run, row, undo, lockId } = await setUp({ type: 'task', status: 'todo' });
    await run(setPriority, { id, priority: 2 });
    const changes = await run(setPriority, { id, priority: 4 });
    expect(changes.map(({ entity_type }) => entity_type)).toEqual(['items']);
    await undo(setPriority, changes);
    expect((await row())?.['priority']).toBe(2);
    expect(await row('item_field_locks', lockId)).toMatchObject({ unlocked_at: null });
  });

  test('a field unlocked and locked again keeps the first moment of each when nothing changes', async () => {
    const { id, run, lockId } = await setUp();
    await run(setPriority, { id, priority: 2 });
    expect(await run(lockField, { lock_id: lockId })).toEqual([]);
    expect(await run(unlockField, { lock_id: lockId })).toHaveLength(1);
    expect(await run(unlockField, { lock_id: lockId }, LATER)).toEqual([]);
    const changes = await run(setPriority, { id, priority: 2 }, LATER);
    // Locked again, by the owner's same choice.
    expect(changes).toMatchObject([
      { entity_type: 'item_field_locks', after: { unlocked_at: null } },
    ]);
  });
});

test('a deleted or unknown item, and an unknown lock, are not found', async () => {
  const { id, newId, run, transact } = await setUp();
  await transact((repo) => repo.update('items', id, { deleted_at: NOW.toISOString() }));
  for (const [command, args] of [
    [setStatus, { id, status: 'done' }],
    [completeTask, { id }],
    [reopenTask, { id: newId() }],
    [setPriority, { id, priority: 1 }],
  ] as const) {
    await expect(run(command, args)).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['items'],
    });
  }
  for (const command of [lockField, unlockField]) {
    await expect(run(command, { lock_id: newId() })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['item_field_locks'],
    });
  }
});

test('every item command runs offline and can be undone', () => {
  for (const command of ITEM_COMMANDS) {
    expect(command.clientCallable).toBe(true);
    expect(command.invert).toBeTypeOf('function');
  }
  // A change of another table has no inverse of a status command.
  const other: Change = { entity_type: 'workspaces', entity_id: 'x', before: {}, after: {} };
  expect(setStatus.invert?.(other)).toBeUndefined();
});
