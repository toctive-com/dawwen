// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import type { AnyCommand, Change } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand } from '../commands/execute.js';
import { resolveUpload } from '../commands/registry.js';
import type { Json, Row } from '../commands/repo.js';
import {
  applyTag,
  createTag,
  deleteTag,
  isBulkTagMerge,
  itemTagId,
  mergeTag,
  removeTag,
  restoreTag,
  TAG_COMMANDS,
  updateTag,
} from './commands.js';

const NOW = new Date('2026-12-29T10:00:00.000Z');

/** A tenant with two workspaces and an item in the first. */
async function setUp() {
  const bench = createMemoryBench();
  const [shop, kitchen, item] = [bench.newId(), bench.newId(), bench.newId()];
  await bench.transact(async (repo) => {
    for (const [id, name] of [
      [shop, 'المحل'],
      [kitchen, 'المطبخ'],
    ] as const) {
      await repo.insert('workspaces', { id, name, kind: 'business', sort_key: 'a0' });
    }
    await repo.insert('items', {
      id: item,
      workspace_id: shop,
      type: 'task',
      status: 'todo',
      title: 'كلم المحاسب',
      sort_key: 'a0',
    });
  });
  const run = (command: AnyCommand, args: Json) =>
    bench.transact((repo) =>
      executeCommand(command, args, { repo, session: bench.session, now: NOW }),
    );
  const row = (table: string, id: string) =>
    bench.transact(async (repo): Promise<Row | undefined> => repo.get(table, id));
  const tag = async (name: string, workspace_id: string | null = null) => {
    const id = bench.newId();
    await run(createTag, { id, name, workspace_id });
    return id;
  };
  const linkId = (tagId: string, itemId = item) => itemTagId(bench.session.tenantId, itemId, tagId);
  /** Undoes one action group as the undo engine will (§5.4): backwards, each inverse checked like an upload. */
  const undo = async (command: AnyCommand, changes: readonly Change[]) => {
    for (const change of [...changes].reverse()) {
      const inverse = command.invert?.(change);
      if (!inverse) throw new Error(`${command.name} has no inverse for ${change.entity_type}`);
      const resolved = resolveUpload(inverse, {});
      await run(resolved.command, resolved.args);
    }
  };
  return { bench, shop, kitchen, item, run, row, tag, linkId, undo };
}

const refusal = (work: Promise<unknown>) =>
  work.then(
    () => 'applied',
    (error: unknown) =>
      error instanceof CommandError ? [error.code, ...error.fields].join(' ') : error,
  );

describe('tags.create', () => {
  test('[F4.2] makes a tenant-wide tag, or one of a live workspace, with the trimmed name', async () => {
    const { shop, run, row, tag } = await setUp();
    const wide = await tag('  ضرايب ');
    expect(await row('tags', wide)).toMatchObject({ name: 'ضرايب', workspace_id: null });
    const own = await tag('ضرايب', shop);
    expect(await row('tags', own)).toMatchObject({ name: 'ضرايب', workspace_id: shop });
    expect(await refusal(run(createTag, { id: wide, name: 'x' }))).toMatch(/^E_ALREADY_EXISTS/);
    expect(await refusal(run(createTag, { id: own, name: '' }))).toBe('E_INVALID_ARGS name');
    expect(await refusal(run(createTag, { id: own, workspace_id: own, name: 'جديد' }))).toBe(
      'E_NOT_FOUND workspace_id',
    );
  });

  test('[F4.2] a name is unique after the Arabic fold in its scope: per workspace, and among the tenant-wide tags', async () => {
    const { bench, shop, kitchen, run, tag } = await setUp();
    await tag('موردين');
    await tag('موردين', shop);
    await tag('موردين', kitchen);
    for (const workspace_id of [null, shop]) {
      expect(
        await refusal(run(createTag, { id: bench.newId(), name: ' مورّدين ', workspace_id })),
      ).toBe('E_CONFLICT_NATURAL_KEY');
    }
  });

  test('its undo deletes the tag', async () => {
    const { bench, run, row, undo } = await setUp();
    const id = bench.newId();
    await undo(createTag, await run(createTag, { id, name: 'جديد' }));
    expect(await row('tags', id)).toMatchObject({ deleted_at: NOW.toISOString() });
  });
});

describe('tags.update', () => {
  test('[F4.2] renames and recolours, refuses a name of another tag of the scope, and its undo gives the old values', async () => {
    const { shop, run, row, tag, undo } = await setUp();
    const id = await tag('موردين', shop);
    await tag('الموردين', shop);
    // The same name in another scope is no conflict.
    await tag('فواتير');
    const changes = await run(updateTag, { id, patch: { name: 'فواتير', color: 'teal' } });
    expect(changes.map(({ after }) => after)).toEqual([{ name: 'فواتير', color: 'teal' }]);
    expect(await refusal(run(updateTag, { id, patch: { name: 'الـموردين' } }))).toBe(
      'E_CONFLICT_NATURAL_KEY',
    );
    await undo(updateTag, changes);
    expect(await row('tags', id)).toMatchObject({ name: 'موردين', color: null });
    expect(await refusal(run(updateTag, { id, patch: {} }))).toBe('E_INVALID_ARGS patch');
  });

  test('refuses a deleted tag', async () => {
    const { run, tag } = await setUp();
    const id = await tag('قديم');
    await run(deleteTag, { id });
    expect(await refusal(run(updateTag, { id, patch: { color: 'red' } }))).toBe('E_NOT_FOUND tags');
  });
});

describe('tags.apply and tags.remove', () => {
  test('[F4.2] link an item and a tag once, by the id of both, and their undo reverts them', async () => {
    const { item, run, row, tag, linkId, undo } = await setUp();
    const id = await tag('ضرايب');
    const applied = await run(applyTag, { item_id: item, tag_id: id });
    expect(applied).toEqual([
      {
        entity_type: 'item_tags',
        entity_id: linkId(id),
        before: null,
        after: { item_id: item, tag_id: id },
      },
    ]);
    expect(await run(applyTag, { item_id: item, tag_id: id })).toEqual([]);
    const removed = await run(removeTag, { item_id: item, tag_id: id });
    expect(await row('item_tags', linkId(id))).toMatchObject({ deleted_at: NOW.toISOString() });
    expect(await run(removeTag, { link_id: linkId(id) })).toEqual([]);
    await undo(removeTag, removed);
    expect(await row('item_tags', linkId(id))).toMatchObject({ deleted_at: null });
    await undo(applyTag, applied);
    expect(await row('item_tags', linkId(id))).toMatchObject({ deleted_at: NOW.toISOString() });
    // Applied again, the same row comes back.
    expect(await run(applyTag, { item_id: item, tag_id: id })).toEqual([
      expect.objectContaining({ entity_id: linkId(id), after: { deleted_at: null } }),
    ]);
  });

  test('refuse a tag of another workspace, a deleted tag or item, and a link that does not exist', async () => {
    const { kitchen, item, run, tag, linkId } = await setUp();
    const other = await tag('مطبخ', kitchen);
    expect(await refusal(run(applyTag, { item_id: item, tag_id: other }))).toBe(
      'E_NOT_FOUND tag_id',
    );
    const gone = await tag('قديم');
    await run(deleteTag, { id: gone });
    expect(await refusal(run(applyTag, { item_id: item, tag_id: gone }))).toBe(
      'E_NOT_FOUND tag_id',
    );
    expect(await refusal(run(applyTag, { item_id: gone, tag_id: other }))).toBe(
      'E_NOT_FOUND item_id',
    );
    expect(await refusal(run(applyTag, { link_id: linkId(other) }))).toBe('E_NOT_FOUND link_id');
    expect(
      await refusal(run(applyTag, { item_id: item, tag_id: other, link_id: linkId(other) })),
    ).toMatch(/^E_INVALID_ARGS/);
  });
});

describe('tags.merge', () => {
  test('[F4.2] re-points the links in one action group, keeps one link of an item that had both, and one undo reverts all', async () => {
    const { shop, item, run, row, tag, linkId, undo } = await setUp();
    const [merged, kept] = [await tag('موردين', shop), await tag('الموردين', shop)];
    await run(applyTag, { item_id: item, tag_id: merged });
    const changes = await run(mergeTag, { id: merged, into: kept });
    expect(changes.map(({ entity_type, after }) => [entity_type, after])).toEqual([
      ['item_tags', { deleted_at: NOW.toISOString() }],
      ['item_tags', { item_id: item, tag_id: kept }],
      ['tags', { deleted_at: NOW.toISOString() }],
    ]);
    // Its name is free for the tag that stays.
    await run(updateTag, { id: kept, patch: { name: 'موردين' } });
    await run(updateTag, { id: kept, patch: { name: 'الموردين' } });
    await undo(mergeTag, changes);
    expect(await row('tags', merged)).toMatchObject({ deleted_at: null });
    expect(await row('item_tags', linkId(merged))).toMatchObject({ deleted_at: null });
    expect(await row('item_tags', linkId(kept))).toMatchObject({ deleted_at: NOW.toISOString() });

    // An item with both tags ends with one link.
    await run(applyTag, { item_id: item, tag_id: kept });
    const again = await run(mergeTag, { id: merged, into: kept });
    expect(again.map(({ entity_type }) => entity_type)).toEqual(['item_tags', 'tags']);
    await undo(mergeTag, again);
    expect(await row('item_tags', linkId(kept))).toMatchObject({ deleted_at: null });
    expect(await row('item_tags', linkId(merged))).toMatchObject({ deleted_at: null });
  });

  test('refuses itself, a deleted tag, and a tag that its items may not have', async () => {
    const { shop, kitchen, run, tag } = await setUp();
    const [mine, wide, other] = [await tag('أ', shop), await tag('ب'), await tag('ج', kitchen)];
    expect(await refusal(run(mergeTag, { id: mine, into: mine }))).toBe('E_INVALID_ARGS into');
    expect(await refusal(run(mergeTag, { id: mine, into: other }))).toBe('E_NOT_FOUND into');
    expect(await refusal(run(mergeTag, { id: wide, into: mine }))).toBe('E_NOT_FOUND into');
    await run(mergeTag, { id: mine, into: wide });
    expect(await refusal(run(mergeTag, { id: mine, into: wide }))).toBe('E_NOT_FOUND tags');
    expect(await refusal(run(mergeTag, { id: other, into: mine }))).toBe('E_NOT_FOUND into');
  });

  test('[F4.2] is bulk above 5 items', () => {
    expect([5, 6].map(isBulkTagMerge)).toEqual([false, true]);
  });
});

describe('tags.delete and tags.restore', () => {
  test('[F4.2] a delete takes the tag off its items, and one undo puts all back', async () => {
    const { item, run, row, tag, linkId, undo } = await setUp();
    const id = await tag('ضرايب');
    await run(applyTag, { item_id: item, tag_id: id });
    const changes = await run(deleteTag, { id });
    expect(changes.map(({ entity_type }) => entity_type)).toEqual(['item_tags', 'tags']);
    expect(await row('item_tags', linkId(id))).toMatchObject({ deleted_at: NOW.toISOString() });
    await undo(deleteTag, changes);
    expect(await row('tags', id)).toMatchObject({ deleted_at: null });
    expect(await row('item_tags', linkId(id))).toMatchObject({ deleted_at: null });
  });

  test('a restore refuses a name that another tag took meanwhile, and its undo deletes again', async () => {
    const { bench, run, row, tag, undo } = await setUp();
    const id = await tag('ضرايب');
    await run(deleteTag, { id });
    const other = await tag('ضرايب');
    expect(await refusal(run(restoreTag, { id }))).toBe('E_CONFLICT_NATURAL_KEY');
    await run(deleteTag, { id: other });
    const changes = await run(restoreTag, { id });
    await undo(restoreTag, changes);
    expect(await row('tags', id)).toMatchObject({ deleted_at: NOW.toISOString() });
    expect(await refusal(run(restoreTag, { id: bench.newId() }))).toBe('E_NOT_FOUND tags');
  });
});

test('every tag command runs offline and has an inverse', () => {
  for (const command of TAG_COMMANDS) {
    expect(command.clientCallable, command.name).toBe(true);
    expect(command.invert, command.name).toBeTypeOf('function');
  }
});
