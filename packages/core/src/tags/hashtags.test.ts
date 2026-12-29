// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import type { AnyCommand } from '../commands/define.js';
import { executeCommand } from '../commands/execute.js';
import type { Json } from '../commands/repo.js';
import { applyTag, createTag, itemTagId } from './commands.js';
import { type KnownTag, tagsOfHashtags, tagsOfText } from './hashtags.js';

const SHOP = '01900000-0000-7000-8000-0000000000a1';
const KITCHEN = '01900000-0000-7000-8000-0000000000a2';

/** Ids in order, so the expected ones are readable. */
function ids() {
  let next = 0;
  return () => `01900000-0000-7000-8000-0000000001${String(++next).padStart(2, '0')}`;
}

const known = (id: string, name: string, workspace_id: string | null, more = {}): KnownTag => ({
  id,
  name,
  workspace_id,
  ...more,
});

describe('tagsOfHashtags', () => {
  test('[F4.2] a name finds the tag of the workspace first, then a tenant-wide one, after the Arabic fold', () => {
    const tags = [
      known('wide-taxes', 'ضرايب', null),
      known('shop-suppliers', 'موردين', SHOP),
      known('wide-suppliers', 'موردين', null),
      known('kitchen-taxes', 'ضرايب', KITCHEN),
    ];
    const scope = { workspaceId: SHOP, tags, newId: ids() };
    expect(tagsOfHashtags(['مورّدين', 'ضرائب', 'ضرايب'], scope)).toEqual({
      tagIds: ['shop-suppliers', 'wide-taxes'],
      create: [],
    });
    // Without a workspace, only the tenant-wide ones.
    expect(tagsOfHashtags(['موردين'], { ...scope, workspaceId: null }).tagIds).toEqual([
      'wide-suppliers',
    ]);
  });

  test('[F4.2] a name that no tag has becomes a tag of the workspace, or a tenant-wide one without a workspace', () => {
    const tags = [known('gone', 'شحن', SHOP, { deleted_at: '2026-12-01T00:00:00.000Z' })];
    const newId = ids();
    expect(
      tagsOfHashtags(['شحن', 'supplier', 'SUPPLIER'], { workspaceId: SHOP, tags, newId }),
    ).toEqual({
      tagIds: ['01900000-0000-7000-8000-000000000101', '01900000-0000-7000-8000-000000000102'],
      create: [
        { id: '01900000-0000-7000-8000-000000000101', workspace_id: SHOP, name: 'شحن' },
        { id: '01900000-0000-7000-8000-000000000102', workspace_id: SHOP, name: 'supplier' },
      ],
    });
    expect(tagsOfHashtags(['ضرايب'], { workspaceId: null, tags: [], newId }).create).toEqual([
      { id: '01900000-0000-7000-8000-000000000103', workspace_id: null, name: 'ضرايب' },
    ]);
  });

  test('a name longer than a tag name may be is no tag', () => {
    expect(
      tagsOfHashtags(['ض'.repeat(61), 'ض'.repeat(60)], {
        workspaceId: null,
        tags: [],
        newId: ids(),
      }).create.map(({ name }) => [...name].length),
    ).toEqual([60]);
  });
});

describe('tagsOfText', () => {
  test('[F4.2] "كلم المحاسب #ضرايب" gives the tag «ضرايب», which the commands make and put on the filed item', async () => {
    const bench = createMemoryBench();
    const [workspace, item] = [bench.newId(), bench.newId()];
    await bench.transact(async (repo) => {
      await repo.insert('workspaces', {
        id: workspace,
        name: 'المكتب',
        kind: 'business',
        sort_key: 'a0',
      });
      await repo.insert('items', {
        id: item,
        workspace_id: workspace,
        type: 'task',
        status: 'todo',
        title: 'كلم المحاسب',
        sort_key: 'a0',
      });
    });
    const run = (command: AnyCommand, args: Json) =>
      bench.transact((repo) =>
        executeCommand(command, args, { repo, session: bench.session, now: new Date() }),
      );
    const { tagIds, create } = tagsOfText('كلم المحاسب #ضرايب', {
      workspaceId: workspace,
      tags: [],
      newId: bench.newId,
    });
    for (const tag of create) await run(createTag, { ...tag });
    for (const tag_id of tagIds) await run(applyTag, { item_id: item, tag_id });
    const [tagId = ''] = tagIds;
    const saved = await bench.transact(async (repo) => ({
      tag: await repo.get('tags', tagId),
      link: await repo.get('item_tags', itemTagId(bench.session.tenantId, item, tagId)),
    }));
    expect(saved.tag).toMatchObject({ name: 'ضرايب', workspace_id: workspace });
    expect(saved.link).toMatchObject({ item_id: item, tag_id: tagId, deleted_at: null });
  });

  test('reads only real hashtags: not a number, a link or an address', () => {
    const scope = { workspaceId: null, tags: [], newId: ids() };
    expect(
      tagsOfText(
        'فاتورة #1500 من a#b.com و https://x.com/#top و #موردين، #Supplier',
        scope,
      ).create.map(({ name }) => name),
    ).toEqual(['موردين', 'Supplier']);
  });
});
