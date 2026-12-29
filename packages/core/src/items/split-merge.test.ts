// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import type { AnyCommand, Change, CommandContext } from '../commands/define.js';
import { executeCommand } from '../commands/execute.js';
import { resolveUpload } from '../commands/registry.js';
import type { Row } from '../commands/repo.js';
import { applyTag, removeTag } from '../tags/commands.js';
import { deleteItem, restoreItem, updateItem } from './commands.js';
import { ITEM_MERGE_MAX, mergeItems, mergedBody, splitItem } from './split-merge.js';

const NOW = new Date('2026-12-29T10:00:00.000Z');
const DONE = '2026-12-20T08:30:00.000Z';

/** A workspace with items in it. */
async function setUp(items: Row[]) {
  const bench = createMemoryBench();
  const workspace = bench.newId();
  const ids = items.map(() => bench.newId());
  await bench.transact(async (repo) => {
    await repo.insert('workspaces', {
      id: workspace,
      name: 'الشغل',
      kind: 'business',
      sort_key: 'a0',
    });
    for (const [index, item] of items.entries()) {
      await repo.insert('items', {
        id: ids[index] ?? '',
        workspace_id: workspace,
        type: 'note',
        title: `حاجة ${index + 1}`,
        sort_key: 'a0',
        ...item,
      });
    }
  });
  const run = (command: AnyCommand, args: unknown) =>
    bench.transact((repo) =>
      executeCommand(command, args as never, { repo, session: bench.session, now: NOW }),
    );
  const row = (id: string) => bench.transact((repo) => repo.get('items', id));
  /** The undo engine (§5.4): each inverse checked like an upload, backwards. */
  const undo = async (command: AnyCommand, changes: Change[]) => {
    const steps: { command: AnyCommand; changes: Change[] }[] = [];
    for (const change of [...changes].reverse()) {
      const inverse = command.invert?.(change);
      if (!inverse) throw new Error(`${command.name} has no inverse for ${change.entity_type}`);
      const resolved = resolveUpload(inverse, {});
      steps.push({
        command: resolved.command,
        changes: await run(resolved.command, resolved.args),
      });
    }
    return steps;
  };
  return { ...bench, workspace, ids, run, row, undo };
}

describe('mergedBody', () => {
  test('appends the title and the body of each merged item after an empty line', () => {
    expect(
      mergedBody('- [ ] لبن\n', [
        { title: 'عيش', body: '' },
        { title: 'جبنة', body: '\n- [ ] رومي\n' },
      ]),
    ).toBe('- [ ] لبن\n\nعيش\n\nجبنة\n- [ ] رومي');
  });

  test('starts with the first merged item when the body is empty', () => {
    expect(mergedBody('  ', [{ title: 'عيش', body: 'بلدي' }])).toBe('عيش\nبلدي');
  });
});

describe('items.split', () => {
  test('a done task gives its state to the new part, and the text stays without a rest', async () => {
    const { ids, run, row, newId } = await setUp([
      { type: 'task', status: 'done', completed_at: DONE, sort_key: 'b5', body: 'كله' },
    ]);
    const [id = ''] = ids;
    const new_id = newId();
    const changes = await run(splitItem, { id, new_id, title: 'جزء' });
    expect(changes.map((change) => change.entity_type)).toEqual(['items']);
    expect(await row(id)).toMatchObject({ title: 'حاجة 1', body: 'كله' });
    expect(await row(new_id)).toMatchObject({
      title: 'جزء',
      body: '',
      status: 'done',
      completed_at: DONE,
      sort_key: 'b5',
      tainted_fields: [],
      deleted_at: null,
    });
  });

  test('a tag that was deleted does not go to the new part', async () => {
    const { ids, run, row, workspace, transact, newId } = await setUp([{}]);
    const [id = ''] = ids;
    const tag = newId();
    await transact((repo) =>
      repo.insert('tags', { id: tag, workspace_id: workspace, name: 'شحن' }),
    );
    await run(applyTag, { item_id: id, tag_id: tag });
    await transact((repo) => repo.update('tags', tag, { deleted_at: DONE }));
    const new_id = newId();
    const changes = await run(splitItem, { id, new_id, title: 'جزء', body: 'تفاصيل' });
    expect(changes).toHaveLength(1);
    expect(await row(new_id)).toMatchObject({ body: 'تفاصيل' });
  });

  test('refuses a split of a deleted item', async () => {
    const { ids, run, newId } = await setUp([{ deleted_at: DONE }]);
    await expect(
      run(splitItem, { id: ids[0], new_id: newId(), title: 'جزء' }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND', fields: ['id'] });
  });
});

describe('items.merge', () => {
  test(`merges at most ${ITEM_MERGE_MAX} items`, async () => {
    const { ids, run, newId } = await setUp([{}]);
    const from = Array.from({ length: ITEM_MERGE_MAX + 1 }, () => newId());
    await expect(run(mergeItems, { id: ids[0], from })).rejects.toMatchObject({
      code: 'E_INVALID_ARGS',
    });
  });

  test('the undo of the undo merges again', async () => {
    const { ids, run, row, undo } = await setUp([{}, { title: 'نفس الحاجة' }]);
    const [kept = '', merged = ''] = ids;
    const changes = await run(mergeItems, { id: kept, from: [merged] });
    const steps = await undo(mergeItems, changes);
    expect(await row(merged)).toMatchObject({ deleted_at: null });
    for (const step of [...steps].reverse()) await undo(step.command, step.changes);
    expect(await row(kept)).toMatchObject({ body: 'نفس الحاجة' });
    expect(await row(merged)).toMatchObject({ deleted_at: NOW.toISOString() });
  });

  test('text from outside taints the body that holds it', async () => {
    const { ids, run, row } = await setUp([
      { tainted_fields: ['title'] },
      { tainted_fields: ['title'] },
    ]);
    await run(mergeItems, { id: ids[0], from: [ids[1]] });
    expect(await row(ids[0] ?? '')).toMatchObject({ tainted_fields: ['title', 'body'] });
  });

  test('a change of another table cannot be undone', () => {
    const change: Change = {
      entity_type: 'tags',
      entity_id: NOW.toISOString(),
      before: {},
      after: {},
    };
    expect(mergeItems.invert?.(change)).toBeUndefined();
    expect(splitItem.invert?.(change)).toBeUndefined();
  });
});

describe('the commands that undo a split or a merge', () => {
  test('items.update sets the text back, and its undo sets it again', async () => {
    const { ids, run, row, undo } = await setUp([{ body: 'قديم' }]);
    const [id = ''] = ids;
    const changes = await run(updateItem, { id, patch: { title: 'جديد', body: 'جديد' } });
    const steps = await undo(updateItem, changes);
    expect(await row(id)).toMatchObject({ title: 'حاجة 1', body: 'قديم' });
    for (const step of [...steps].reverse()) await undo(step.command, step.changes);
    expect(await row(id)).toMatchObject({ title: 'جديد', body: 'جديد' });
  });

  test('items.update refuses a deleted item, and has no undo for a change without text', async () => {
    const { ids, run } = await setUp([{ deleted_at: DONE }]);
    await expect(run(updateItem, { id: ids[0], patch: { body: 'x' } })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    });
    const change = (before: Row | null): Change => ({
      entity_type: 'items',
      entity_id: ids[0] ?? '',
      before,
      after: {},
    });
    expect(updateItem.invert?.(change({ tainted_fields: [] }))).toBeUndefined();
    expect(updateItem.invert?.(change(null))).toBeUndefined();
  });

  test('items.delete and items.restore undo each other', async () => {
    const { ids, run, row, undo } = await setUp([{}]);
    const [id = ''] = ids;
    await undo(deleteItem, await run(deleteItem, { id }));
    expect(await row(id)).toMatchObject({ deleted_at: null });
    await run(deleteItem, { id });
    await undo(restoreItem, await run(restoreItem, { id }));
    expect(await row(id)).toMatchObject({ deleted_at: NOW.toISOString() });
  });

  test('the undo of a split takes off a tag that the new part got back on its own', async () => {
    const { ids, run, workspace, transact, newId, undo } = await setUp([{}]);
    const [id = ''] = ids;
    const tag = newId();
    await transact((repo) =>
      repo.insert('tags', { id: tag, workspace_id: workspace, name: 'شحن' }),
    );
    await run(applyTag, { item_id: id, tag_id: tag });
    const new_id = newId();
    const changes = await run(splitItem, { id, new_id, title: 'جزء' });
    await run(removeTag, { item_id: new_id, tag_id: tag });
    await run(applyTag, { item_id: new_id, tag_id: tag });
    await undo(splitItem, changes);
    const links = await transact((repo) =>
      repo.find('item_tags', { item_id: new_id, deleted_at: null }),
    );
    expect(links).toEqual([]);
  });
});

describe('a row without the text columns', () => {
  /** A Repo that synced an older projection: no body, no sort key and no tainted fields. */
  const bare = (rows: Record<string, Row>) => {
    const writes: [string, string, Row][] = [];
    const context = {
      session: { tenantId: 'tenant', userId: 'user' },
      now: NOW.toISOString(),
      get: (_table: string, id: string) => Promise.resolve(rows[id]),
      lock: (_table: string, id: string) => Promise.resolve(rows[id]),
      find: () => Promise.resolve([]),
      insert: (table: string, { id, ...row }: Row & { id: string }) => {
        writes.push([table, id, row]);
        return Promise.resolve();
      },
      update: (table: string, id: string, row: Row) => {
        writes.push([table, id, row]);
        return Promise.resolve();
      },
    } as unknown as CommandContext;
    return { context, writes };
  };
  const item = (id: string): Row => ({ id, workspace_id: 'w', title: id, deleted_at: null });

  test('reads as empty text and no taint', async () => {
    const { context, writes } = bare({ a: item('a'), b: item('b') });
    await mergeItems.run(context, { id: 'a', from: ['b'] });
    await splitItem.run(context, { id: 'a', new_id: 'c', title: 'جزء' });
    expect(writes).toEqual([
      ['items', 'b', { deleted_at: NOW.toISOString() }],
      ['items', 'a', { body: 'b', tainted_fields: [] }],
      ['items', 'c', expect.objectContaining({ body: '', sort_key: '', tainted_fields: [] })],
    ]);
  });
});

describe('a split while its item moves', () => {
  /** A context whose unlocked read gives `seen`, one after the other, and whose lock gives `locked`. */
  const moving = (seen: Row[], locked: Row) => {
    const locks: [string, string][] = [];
    let reads = 0;
    const context = {
      session: { tenantId: 'tenant', userId: 'user' },
      now: NOW.toISOString(),
      get: () => Promise.resolve(seen[Math.min((reads += 1), seen.length) - 1]),
      lock: (table: string, id: string) => {
        locks.push([table, id]);
        return Promise.resolve(table === 'items' && id === 'b' ? locked : undefined);
      },
      find: () => Promise.resolve([]),
      insert: () => Promise.resolve(),
      update: () => Promise.resolve(),
    } as unknown as CommandContext;
    return { context, locks };
  };
  const item = (
    project: string | null,
    parent: string | null,
    deleted: string | null = null,
  ): Row => ({
    id: 'b',
    workspace_id: 'w',
    title: 'b',
    project_id: project,
    parent_item_id: parent,
    deleted_at: deleted,
  });
  const split = (context: CommandContext) =>
    splitItem.run(context, { id: 'b', new_id: 'c', title: 'جزء' });

  test('locks the project first, then the item and its parent in the order of their ids', async () => {
    const { context, locks } = moving([item('p', 'a')], item('p', 'a'));
    await split(context);
    expect(locks).toEqual([
      ['projects', 'p'],
      ['items', 'a'],
      ['items', 'b'],
    ]);
  });

  test('refuses when it went into another project or under another parent before its lock', async () => {
    // It holds the item by then: locking the new project after it could deadlock with a project command.
    for (const [before, after] of [
      [item(null, null), item('q', null)],
      [item('p', null), item('q', null)],
      [item(null, 'a'), item(null, 'z')],
    ]) {
      const { context, locks } = moving([before as Row], after as Row);
      await expect(split(context)).rejects.toMatchObject({ code: 'E_NOT_FOUND', fields: ['id'] });
      expect(locks.filter(([table]) => table === 'projects').length).toBeLessThanOrEqual(1);
      expect(locks.at(-1)?.[0]).not.toBe('projects');
    }
  });

  test('goes on when it left its project and its parent: nothing new to lock', async () => {
    const { context, locks } = moving([item('p', 'a')], item(null, null));
    await split(context);
    expect(locks).toEqual([
      ['projects', 'p'],
      ['items', 'a'],
      ['items', 'b'],
    ]);
  });

  test('refuses an item that was deleted before its lock, or is not there', async () => {
    await expect(
      split(moving([item(null, null)], item(null, null, DONE)).context),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND', fields: ['id'] });
    await expect(split(moving([], item(null, null)).context)).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['id'],
    });
  });
});
