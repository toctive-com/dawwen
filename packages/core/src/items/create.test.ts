// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import type { ContractBench } from '../commands/contract.js';
import type { AnyCommand, Change } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand } from '../commands/execute.js';
import { OFFLINE_INVENTORY } from '../commands/offline-inventory.js';
import type { Json } from '../commands/repo.js';
import { createTag } from '../tags/commands.js';
import { deleteItem } from './commands.js';
import { createItem, itemFieldLockId, itemPersonId } from './create.js';

const moment = '2026-12-31T09:00:00.000Z';

const run = (bench: ContractBench, command: AnyCommand, args: Json): Promise<Change[]> =>
  bench.transact((repo) =>
    executeCommand(command, args, { repo, session: bench.session, now: new Date(moment) }),
  );

async function codeOf(work: Promise<unknown>): Promise<string | undefined> {
  return work.then(
    () => undefined,
    (error: unknown) => (error instanceof CommandError ? error.code : String(error)),
  );
}

/** A bench with a workspace, a second one, and a person. */
async function setUp() {
  const bench = createMemoryBench();
  const [workspace, other, person] = [bench.newId(), bench.newId(), bench.newId()];
  await bench.transact(async (repo) => {
    await repo.insert('workspaces', {
      id: workspace,
      name: 'شخصي',
      kind: 'personal',
      sort_key: 'a0',
    });
    await repo.insert('workspaces', { id: other, name: 'المحل', kind: 'business', sort_key: 'a1' });
    await repo.insert('people', { id: person, display_name: 'حسن' });
  });
  return { bench, workspace, other, person };
}

describe('items.create [T1.3-04]', () => {
  test('is an offline command that writes no column of the server', () => {
    expect(OFFLINE_INVENTORY).toContainEqual(
      expect.objectContaining({ name: 'items.create', task: 'T1.3-04' }),
    );
    const columns = Object.values(createItem.touches).flat();
    for (const owned of ['provenance', 'filing_state', 'tainted_fields', 'source_capture_id']) {
      expect(columns).not.toContain(owned);
    }
  });

  test('[F1.3-AC2] makes a note at once: manual, by the user, in its workspace', async () => {
    const { bench, workspace } = await setUp();
    const id = bench.newId();
    await run(bench, createItem, { id, workspace_id: workspace, type: 'note', title: 'فكرة' });
    expect(await bench.transact((repo) => repo.get('items', id))).toMatchObject({
      workspace_id: workspace,
      type: 'note',
      title: 'فكرة',
      body: '',
      status: null,
      priority: null,
      filing_state: 'manual',
      provenance: 'user',
      deleted_at: null,
    });
    // Nothing typed, nothing locked.
    expect(await bench.transact((repo) => repo.find('item_field_locks', { item_id: id }))).toEqual(
      [],
    );
  });

  test('[F1.3-AC1] puts the typed tags, people and priority on the note and locks each field', async () => {
    const { bench, workspace, person } = await setUp();
    const [tag, id] = [bench.newId(), bench.newId()];
    await run(bench, createTag, { id: tag, name: 'مكتب', workspace_id: workspace });
    await run(bench, createItem, {
      id,
      workspace_id: workspace,
      type: 'note',
      title: 'اشتري ورق طباعة',
      priority: 2,
      tag_ids: [tag],
      person_ids: [person],
    });
    const { tenantId } = bench.session;
    const [item, tags, people, locks] = await bench.transact((repo) =>
      Promise.all([
        repo.get('items', id),
        repo.find('item_tags', { item_id: id }),
        repo.find('item_people', { item_id: id }),
        repo.find('item_field_locks', { item_id: id }),
      ]),
    );
    expect(item).toMatchObject({ priority: 2 });
    expect(tags).toMatchObject([{ tag_id: tag, deleted_at: null }]);
    expect(people).toMatchObject([
      { id: itemPersonId(tenantId, id, person, 'mentioned'), person_id: person, role: 'mentioned' },
    ]);
    expect(
      locks.map(({ id: lockId, field, unlocked_at }) => ({ lockId, field, unlocked_at })),
    ).toEqual(
      expect.arrayContaining(
        ['priority', 'tags', 'people'].map((field) => ({
          lockId: itemFieldLockId(tenantId, id, field),
          field,
          unlocked_at: null,
        })),
      ),
    );
    expect(locks).toHaveLength(3);
  });

  test('keeps the note and drops a tag or a person that is gone, or a tag of another workspace', async () => {
    const { bench, workspace, other, person } = await setUp();
    const [gone, foreign, id] = [bench.newId(), bench.newId(), bench.newId()];
    await run(bench, createTag, { id: gone, name: 'قديم', workspace_id: workspace });
    await run(bench, createTag, { id: foreign, name: 'جرد', workspace_id: other });
    await bench.transact(async (repo) => {
      await repo.update('tags', gone, { deleted_at: moment });
      await repo.update('people', person, { deleted_at: moment });
    });
    await run(bench, createItem, {
      id,
      workspace_id: workspace,
      type: 'note',
      title: 'جرد آخر الشهر',
      tag_ids: [gone, foreign],
      person_ids: [person],
    });
    const [tags, people, locks] = await bench.transact((repo) =>
      Promise.all([
        repo.find('item_tags', { item_id: id }),
        repo.find('item_people', { item_id: id }),
        repo.find('item_field_locks', { item_id: id }),
      ]),
    );
    expect([tags, people, locks]).toEqual([[], [], []]);
  });

  test('refuses a workspace that is gone, and an id that is taken', async () => {
    const { bench, workspace } = await setUp();
    const id = bench.newId();
    const note = { id, workspace_id: workspace, type: 'note', title: 'فكرة' };
    expect(await codeOf(run(bench, createItem, { ...note, workspace_id: bench.newId() }))).toBe(
      'E_NOT_FOUND',
    );
    await run(bench, createItem, note);
    expect(await codeOf(run(bench, createItem, note))).toBe('E_ALREADY_EXISTS');
  });

  test('is undone by deleting the note softly; its links and locks go with it', async () => {
    const { bench, workspace, person } = await setUp();
    const id = bench.newId();
    const changes = await run(bench, createItem, {
      id,
      workspace_id: workspace,
      type: 'note',
      title: 'فكرة',
      priority: 1,
      person_ids: [person],
    });
    const inverses = changes.map((change) => createItem.invert?.(change));
    expect(inverses).toEqual([
      { name: deleteItem.name, v: deleteItem.v, args: { id } },
      null,
      null,
      null,
    ]);
    await run(bench, deleteItem, { id });
    expect(await bench.transact((repo) => repo.get('items', id))).toMatchObject({
      deleted_at: moment,
    });
  });
});
