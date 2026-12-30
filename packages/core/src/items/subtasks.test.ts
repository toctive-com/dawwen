// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import type { AnyCommand } from '../commands/define.js';
import { executeCommand } from '../commands/execute.js';
import type { Repo, Row } from '../commands/repo.js';
import { ITEM_DEPTH_MAX } from '../items.js';
import { completeTask } from './commands.js';
import {
  createSubtask,
  openSubtasks,
  progressOf,
  projectProgress,
  promptAfterComplete,
  promptBeforeComplete,
  setParent,
  subtaskProgress,
  type TreeItem,
} from './subtasks.js';

const item = (id: string, more: Partial<TreeItem> = {}): TreeItem => ({
  id,
  parent_item_id: null,
  project_id: null,
  type: 'task',
  status: 'todo',
  deleted_at: null,
  ...more,
});

describe('progress', () => {
  test('[F4.2] is done / (total − cancelled), of live tasks and follow-ups only', () => {
    const items = [
      item('p'),
      item('a', { parent_item_id: 'p', status: 'done' }),
      item('b', { parent_item_id: 'p', type: 'follow_up', status: 'waiting' }),
      item('c', { parent_item_id: 'p', status: 'cancelled' }),
      item('d', { parent_item_id: 'p', status: 'someday' }),
      item('e', { parent_item_id: 'p', type: 'note', status: null }),
      item('f', { parent_item_id: 'p', status: 'done', deleted_at: '2026-12-20T08:00:00.000Z' }),
      // A grandchild counts through its own parent.
      item('g', { parent_item_id: 'a', status: 'todo' }),
    ];
    expect(subtaskProgress(items, 'p')).toEqual({ done: 1, total: 3, ratio: 1 / 3 });
    expect(subtaskProgress(items, 'a')).toEqual({ done: 0, total: 1, ratio: 0 });
    expect(subtaskProgress(items, 'g')).toEqual({ done: 0, total: 0, ratio: null });
    expect(progressOf([item('x', { status: 'cancelled' })])).toEqual({
      done: 0,
      total: 0,
      ratio: null,
    });
  });

  test('[F4.2] of a project counts its items that are not subtasks: a moved subtask counts by its parent', () => {
    const items = [
      item('p', { project_id: 'A', status: 'done' }),
      item('q', { project_id: 'A' }),
      // Moved to project B, it still counts under p, and neither in A nor in B.
      item('s', { project_id: 'B', parent_item_id: 'p' }),
      item('t', { project_id: 'B' }),
      item('u', { project_id: null, status: 'done' }),
    ];
    expect(projectProgress(items, 'A')).toEqual({ done: 1, total: 2, ratio: 0.5 });
    expect(projectProgress(items, 'B')).toEqual({ done: 0, total: 1, ratio: 0 });
    expect(subtaskProgress(items, 'p')).toEqual({ done: 0, total: 1, ratio: 0 });
  });
});

describe('completion prompts', () => {
  const tree = [
    item('p'),
    item('a', { parent_item_id: 'p', status: 'done' }),
    item('b', { parent_item_id: 'p' }),
    item('c', { parent_item_id: 'b', status: 'in_progress' }),
    item('d', { parent_item_id: 'b', status: 'cancelled' }),
    item('e', { parent_item_id: 'p', type: 'note', status: null }),
    item('f', { parent_item_id: 'p', deleted_at: '2026-12-20T08:00:00.000Z' }),
    // Under a deleted item: not part of the tree any more.
    item('g', { parent_item_id: 'f' }),
  ];

  test('[F4.2-AC10] completing a parent with open subtasks asks "أخلّص الباقي؟", counting every depth', () => {
    expect(openSubtasks(tree, 'p').map(({ id }) => id)).toEqual(['b', 'c']);
    expect(promptBeforeComplete(tree, 'p')).toEqual({ kind: 'complete_rest', open: 2 });
    expect(promptBeforeComplete(tree, 'c')).toBeNull();
    expect(promptBeforeComplete(tree, 'missing')).toBeNull();
    // Rows that point at each other are walked once.
    const circle = [item('x', { parent_item_id: 'y' }), item('y', { parent_item_id: 'x' })];
    expect(openSubtasks(circle, 'x').map(({ id }) => id)).toEqual(['y']);
  });

  test('[F4.2] completing the last open subtask offers to complete the open parent', () => {
    // c is the last open one under b.
    expect(promptAfterComplete(tree, 'c')).toEqual({ kind: 'complete_parent', parent_id: 'b' });
    // b is the only open task under p.
    expect(promptAfterComplete(tree, 'b')).toEqual({ kind: 'complete_parent', parent_id: 'p' });
    const second = [...tree, item('h', { parent_item_id: 'p' })];
    expect(promptAfterComplete(second, 'b')).toBeNull();
    // No prompt for a top item, a closed item, a note, a missing item, or a parent that is closed already.
    expect(promptAfterComplete(tree, 'p')).toBeNull();
    expect(promptAfterComplete(tree, 'a')).toBeNull();
    expect(promptAfterComplete(tree, 'e')).toBeNull();
    expect(promptAfterComplete(tree, 'missing')).toBeNull();
    const closedParent = [item('p', { status: 'done' }), item('k', { parent_item_id: 'p' })];
    expect(promptAfterComplete(closedParent, 'k')).toBeNull();
    expect(promptAfterComplete([item('k', { parent_item_id: 'gone' })], 'k')).toBeNull();
  });
});

/** A workspace with tasks; `rows` name their parents by index. */
async function setUp(rows: Row[], wrap?: (repo: Repo) => Repo) {
  const bench = createMemoryBench(wrap);
  const workspace = bench.newId();
  const ids = rows.map(() => bench.newId());
  await bench.transact(async (repo) => {
    await repo.insert('workspaces', {
      id: workspace,
      name: 'الشغل',
      kind: 'business',
      sort_key: 'a0',
    });
    for (const [index, row] of rows.entries()) {
      const { parent, ...more } = row;
      await repo.insert('items', {
        id: ids[index] ?? '',
        workspace_id: workspace,
        parent_item_id: typeof parent === 'number' ? (ids[parent] ?? null) : null,
        type: 'task',
        status: 'todo',
        title: `مهمة ${index}`,
        sort_key: 'a0',
        ...more,
      });
    }
  });
  const run = (command: AnyCommand, args: unknown) =>
    bench.transact((repo) =>
      executeCommand(command, args as never, { repo, session: bench.session, now: new Date() }),
    );
  return { ...bench, ids, run, workspace };
}

describe('the depth rule', () => {
  test('ITEM_DEPTH_MAX is 3 levels under the top item', () => {
    expect(ITEM_DEPTH_MAX).toBe(3);
  });

  test('[F4.2] a tree deeper than the limit already, from rows written outside the commands, takes nothing more', async () => {
    // Five levels: the walk stops after the limit and refuses.
    const { ids, run, newId } = await setUp([
      {},
      { parent: 0 },
      { parent: 1 },
      { parent: 2 },
      { parent: 3 },
    ]);
    await expect(
      run(createSubtask, { id: newId(), parent_item_id: ids[4], title: 'جزء', sort_key: 'a1' }),
    ).rejects.toMatchObject({ code: 'E_ITEM_PARENT', fields: ['parent_item_id', 'depth'] });
    // A tree that is too high to go under anything.
    const { ids: tall, run: runTall } = await setUp([
      {},
      { parent: 0 },
      { parent: 1 },
      { parent: 2 },
      { parent: 3 },
      {},
    ]);
    await expect(
      runTall(setParent, { id: tall[0], parent_item_id: tall[5] }),
    ).rejects.toMatchObject({
      code: 'E_ITEM_PARENT',
      fields: ['parent_item_id', 'depth'],
    });
  });

  test('[F4.2] rows that point at each other in a circle are refused, not walked for ever', async () => {
    const { ids, run, newId, transact } = await setUp([{}, { parent: 0 }]);
    await transact((repo) =>
      repo.update('items', ids[0] ?? '', { parent_item_id: ids[1] ?? null }),
    );
    await expect(
      run(createSubtask, { id: newId(), parent_item_id: ids[0], title: 'جزء', sort_key: 'a1' }),
    ).rejects.toMatchObject({ code: 'E_ITEM_PARENT', fields: ['parent_item_id', 'depth'] });
  });

  test('[F4.2] a deleted subtask still counts for the height: its restore brings it back where it was', async () => {
    const { ids, run } = await setUp([
      {},
      { parent: 0 },
      { parent: 1, deleted_at: '2026-12-20T08:00:00.000Z' },
      {},
      { parent: 3 },
    ]);
    // Under ids[4] (level 1), the tree of ids[0] (3 levels with the deleted one) would reach level 4.
    await expect(run(setParent, { id: ids[0], parent_item_id: ids[4] })).rejects.toMatchObject({
      code: 'E_ITEM_PARENT',
      fields: ['parent_item_id', 'depth'],
    });
    // Under the top item ids[3], it reaches level 3.
    await run(setParent, { id: ids[0], parent_item_id: ids[3] });
  });

  test('[F4.2] a move of a deleted item is refused, and so is one under a deleted parent', async () => {
    const deleted = { deleted_at: '2026-12-20T08:00:00.000Z' };
    const { ids, run } = await setUp([{}, deleted, {}]);
    await expect(run(setParent, { id: ids[1], parent_item_id: ids[0] })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['id'],
    });
    await expect(run(setParent, { id: ids[1], parent_item_id: null })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    });
    await expect(run(setParent, { id: ids[2], parent_item_id: ids[1] })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['parent_item_id'],
    });
  });
});

/** A Repo whose `lock` of `id` first lets `change` write the database, as a concurrent command that committed. */
function changingAt(id: () => string, change: (repo: Repo) => Promise<void>) {
  let done = false;
  return (repo: Repo): Repo => ({
    ...repo,
    get: async (table, rowId, options) => {
      if (!done && options?.lock === true && table === 'items' && rowId === id()) {
        done = true;
        await change(repo);
      }
      return repo.get(table, rowId, options);
    },
  });
}

describe('rows that change while a command waits for their locks', () => {
  test('[F4.2] a parent moved meanwhile is refused with E_NOT_FOUND, never locked out of order', async () => {
    let ids: string[] = [];
    const bench = await setUp(
      [{}, { parent: 0 }, {}, {}],
      changingAt(
        () => ids[1] ?? '',
        (repo) => repo.update('items', ids[1] ?? '', { parent_item_id: ids[2] ?? null }),
      ),
    );
    ids = bench.ids;
    await expect(
      bench.run(setParent, { id: ids[3], parent_item_id: ids[1] }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND', fields: ['parent_item_id'] });
  });

  test.each([
    ['another project', true],
    ['no project', false],
  ])(
    '[F4.2] a parent moved to %s meanwhile: refused only when it has a project',
    async (_, moved) => {
      let ids: string[] = [];
      let to: string | null = null;
      const bench = await setUp(
        [{}],
        changingAt(
          () => ids[0] ?? '',
          (repo) => repo.update('items', ids[0] ?? '', { project_id: to }),
        ),
      );
      ids = bench.ids;
      const [one, two] = [bench.newId(), bench.newId()];
      await bench.transact(async (repo) => {
        for (const id of [one, two]) {
          await repo.insert('projects', {
            id,
            workspace_id: bench.workspace,
            name: `مشروع ${id}`,
            sort_key: 'a0',
          });
        }
        await repo.update('items', ids[0] ?? '', { project_id: one });
      });
      to = moved ? two : null;
      const id = bench.newId();
      const created = bench.run(createSubtask, {
        id,
        parent_item_id: ids[0],
        title: 'جزء',
        sort_key: 'a1',
      });
      if (moved) {
        await expect(created).rejects.toMatchObject({
          code: 'E_NOT_FOUND',
          fields: ['parent_item_id'],
        });
      } else {
        await created;
        const row = await bench.transact((repo) => repo.get('items', id));
        expect(row?.['project_id']).toBeNull();
      }
    },
  );

  test('[F4.2] a subtask of a lower id put under the tree meanwhile refuses "complete the rest"', async () => {
    let ids: string[] = [];
    const bench = await setUp(
      [{}, {}, { parent: 1 }],
      // The tree of ids[1] is ids[1] and ids[2]; once ids[2] is locked, ids[0] (a lower id) goes under it.
      changingAt(
        () => ids[2] ?? '',
        (repo) => repo.update('items', ids[0] ?? '', { parent_item_id: ids[2] ?? null }),
      ),
    );
    ids = bench.ids;
    await expect(bench.run(completeTask, { id: ids[1], subtasks: true })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['id'],
    });
  });

  test('[F4.2] a subtask of a higher id put under the tree meanwhile is locked and completed too', async () => {
    let ids: string[] = [];
    const bench = await setUp(
      [{}, { parent: 0 }, {}],
      changingAt(
        () => ids[1] ?? '',
        (repo) => repo.update('items', ids[2] ?? '', { parent_item_id: ids[1] ?? null }),
      ),
    );
    ids = bench.ids;
    const changes = await bench.run(completeTask, { id: ids[0], subtasks: true });
    expect(changes.map(({ entity_id }) => entity_id).sort()).toEqual([...ids].sort());
  });

  test('completing the rest of an item that is gone is refused', async () => {
    const bench = await setUp([{ deleted_at: '2026-12-20T08:00:00.000Z' }]);
    await expect(
      bench.run(completeTask, { id: bench.ids[0], subtasks: true }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' });
    await expect(
      bench.run(completeTask, { id: bench.newId(), subtasks: true }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' });
  });
});
