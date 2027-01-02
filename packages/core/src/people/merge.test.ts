// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import type { AnyCommand, Change } from '../commands/define.js';
import { executeCommand, parseArgs } from '../commands/execute.js';
import { OFFLINE_INVENTORY } from '../commands/offline-inventory.js';
import { COMMANDS, resolveUpload } from '../commands/registry.js';
import type { Repo, Row } from '../commands/repo.js';
import { itemPersonId } from '../items/create.js';
import {
  deletePerson,
  linkPersonWorkspace,
  PEOPLE_MERGE_MAX,
  personWorkspaceId,
  updatePerson,
} from './commands.js';
import {
  mergePeople,
  mergeUndo,
  PERSON_MERGE_COMMANDS,
  remergePerson,
  unmergePerson,
} from './merge.js';

/**
 * A tenant with a business, three people and two tasks, and a Repo that records which rows it locks. A person in
 * `erased` is not found, as after `person.erase`.
 */
async function setUp() {
  const locks: string[] = [];
  const erased = new Set<string>();
  const bench = createMemoryBench((repo): Repo => ({
    ...repo,
    get: (table, id, options) => {
      if (options?.lock) locks.push(`${table} ${id}`);
      if (table === 'people' && erased.has(id)) return Promise.resolve(undefined);
      return repo.get(table, id, options);
    },
  }));
  const { newId, session } = bench;
  const [shop, into, other, third, task, note] = [
    newId(),
    newId(),
    newId(),
    newId(),
    newId(),
    newId(),
  ];
  await bench.transact(async (repo) => {
    await repo.insert('workspaces', { id: shop, name: 'المحل', kind: 'business', sort_key: 'a0' });
    for (const [id, display_name] of [
      [into, 'حسن'],
      [other, 'حسن المخزن'],
      [third, 'أبو علي'],
    ] as const) {
      await repo.insert('people', { id, display_name, relationship: 'staff' });
    }
    for (const id of [task, note]) {
      await repo.insert('items', {
        id,
        workspace_id: shop,
        type: 'task',
        status: 'todo',
        title: 'استنى حسن',
        sort_key: 'a0',
      });
    }
  });
  let clock = Date.UTC(2027, 0, 1, 10);
  const run = (command: AnyCommand, args: unknown) =>
    bench.transact((repo) =>
      executeCommand(command, args as never, {
        repo,
        session,
        now: new Date((clock += 1000)),
      }),
    );
  const row = (table: string, id: string) => bench.transact((repo) => repo.get(table, id));
  const link = async (item: string, person: string, role: string, deleted_at: string | null) => {
    const id = itemPersonId(session.tenantId, item, person, role);
    await bench.transact((repo) =>
      repo.insert('item_people', { id, item_id: item, person_id: person, role, deleted_at }),
    );
    return id;
  };
  /** As the undo engine does it (02 §5.4): backwards, each inverse checked like an upload. */
  const undo = async (command: AnyCommand, changes: Change[]) => {
    const done: { command: AnyCommand; changes: Change[] }[] = [];
    for (const change of [...changes].reverse()) {
      const inverse = command.invert?.(change);
      if (inverse === null) continue;
      if (!inverse) throw new Error(`${command.name} has no inverse for ${change.entity_type}`);
      const resolved = resolveUpload(inverse, {});
      done.push({
        command: resolved.command,
        changes: await run(resolved.command, parseArgs(resolved.command, resolved.args)),
      });
    }
    return done;
  };
  return { ...bench, locks, erased, shop, into, other, third, task, note, run, row, link, undo };
}

describe('people.merge (F4.4 Behavior 6, T4.4-07)', () => {
  test('the three commands run offline, and are in the inventory of their task', () => {
    expect(
      OFFLINE_INVENTORY.filter(({ task }) => task === 'T4.4-07').map(({ name }) => name),
    ).toEqual(PERSON_MERGE_COMMANDS.map(({ name }) => name));
    expect(PERSON_MERGE_COMMANDS.every((command) => command.clientCallable)).toBe(true);
    for (const command of PERSON_MERGE_COMMANDS) expect(COMMANDS).toContain(command);
  });

  test('refuses a person twice, a person into themselves, nobody, and more than the limit', async () => {
    const { into, other, run } = await setUp();
    const refusal = (args: unknown) => run(mergePeople, args);
    await expect(refusal({ into, ids: [other, other] })).rejects.toMatchObject({
      code: 'E_INVALID_ARGS',
      fields: ['ids'],
    });
    await expect(refusal({ into, ids: [into] })).rejects.toMatchObject({
      code: 'E_INVALID_ARGS',
      fields: ['into'],
    });
    await expect(refusal({ into, ids: [] })).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });
    const many = Array.from(
      { length: PEOPLE_MERGE_MAX + 1 },
      (_, n) => `01900000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`,
    );
    await expect(refusal({ into, ids: many })).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });
    await expect(
      refusal({ into, ids: [other], patch: { last_interaction_at: null } }),
    ).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });
  });

  test('a person that is gone or deleted is not found, on either side', async () => {
    const { newId, into, other, third, run } = await setUp();
    await expect(run(mergePeople, { into, ids: [newId()] })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['ids'],
    });
    await expect(run(mergePeople, { into: newId(), ids: [other] })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['into'],
    });
    await run(mergePeople, { into, ids: [other] });
    // Merged already: gone for a second merge, as the person that goes and as the one that stays.
    await expect(run(mergePeople, { into, ids: [other] })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['ids'],
    });
    await expect(run(mergePeople, { into: other, ids: [third] })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['into'],
    });
  });

  test('locks the people in the order of their ids, then the items, then the businesses', async () => {
    const { session, locks, shop, into, other, third, task, note, run, link } = await setUp();
    await link(note, third, 'mentioned', null);
    await link(task, other, 'waiting_on', null);
    await run(linkPersonWorkspace, {
      person_id: other,
      workspace_id: shop,
    });
    locks.length = 0;
    await run(mergePeople, { into, ids: [third, other] });
    const kinds = locks.map((lock) => lock.split(' ')[0]);
    const people = locks.filter((lock) => lock.startsWith('people ')).slice(0, 3);
    expect(people).toEqual([into, other, third].sort().map((id) => `people ${id}`));
    const items = locks.filter((lock) => lock.startsWith('items '));
    expect(items).toEqual([note, task].sort().map((id) => `items ${id}`));
    expect(kinds.indexOf('items')).toBeGreaterThan(kinds.lastIndexOf('people', 2));
    expect(kinds.indexOf('workspaces')).toBeGreaterThan(kinds.lastIndexOf('item_people'));
    expect(locks).toContain(`person_workspaces ${personWorkspaceId(session.tenantId, into, shop)}`);
  });

  test('a link of the person that goes that was removed stays with them, and one the one that stays had is live again', async () => {
    const { session, into, other, task, run, row, link, undo } = await setUp();
    const removed = await link(task, other, 'assignee', '2026-12-30T08:00:00.000Z');
    const live = await link(task, other, 'waiting_on', null);
    const old = await link(task, into, 'waiting_on', '2026-12-30T08:00:00.000Z');
    const changes = await run(mergePeople, { into, ids: [other] });
    expect(await row('item_people', removed)).toMatchObject({
      deleted_at: '2026-12-30T08:00:00.000Z',
    });
    expect((await row('item_people', live))?.['deleted_at']).toEqual(expect.any(String));
    expect(await row('item_people', old)).toMatchObject({ deleted_at: null });
    expect(
      await row('item_people', itemPersonId(session.tenantId, task, into, 'assignee')),
    ).toBeUndefined();
    await undo(mergePeople, changes);
    expect((await row('item_people', old))?.['deleted_at']).toEqual(expect.any(String));
    expect(await row('item_people', live)).toMatchObject({ deleted_at: null });
  });

  test('without a patch the person that stays keeps their fields, and the undo brings the other back by unmerge', async () => {
    const { into, other, run, row } = await setUp();
    const changes = await run(mergePeople, { into, ids: [other] });
    expect(changes.map(({ entity_type, entity_id }) => [entity_type, entity_id])).toEqual([
      ['people', other],
    ]);
    expect(await row('people', into)).toMatchObject({ display_name: 'حسن', deleted_at: null });
    expect(mergePeople.invert?.(changes[0] as Change)).toEqual({
      name: 'people.unmerge',
      v: 1,
      args: { id: other },
    });
  });

  test('a patch that changes nothing is no change, and the chosen fields go back with the undo', async () => {
    const { into, other, run, row, undo } = await setUp();
    const same = await run(mergePeople, {
      into,
      ids: [other],
      patch: { display_name: 'حسن', notes: 'رقم تاني: 0225551234' },
    });
    expect(same.at(-1)).toMatchObject({
      entity_id: into,
      before: { notes: null },
      after: { notes: 'رقم تاني: 0225551234' },
    });
    await undo(mergePeople, same);
    expect(await row('people', into)).toMatchObject({ notes: null });
    expect(await row('people', other)).toMatchObject({ deleted_at: null });
  });

  test('unmerge and remerge are each other’s undo, and a person that is gone is not found', async () => {
    const { newId, other, run, row } = await setUp();
    const gone = await run(remergePerson, { id: other });
    expect((await row('people', other))?.['deleted_at']).toEqual(expect.any(String));
    expect(await run(remergePerson, { id: other })).toEqual([]);
    expect(remergePerson.invert?.(gone[0] as Change)).toMatchObject({ name: 'people.unmerge' });
    const back = await run(unmergePerson, { id: other.toUpperCase() });
    expect(await row('people', other)).toMatchObject({ deleted_at: null });
    expect(unmergePerson.invert?.(back[0] as Change)).toMatchObject({ name: 'people.remerge' });
    await expect(run(unmergePerson, { id: newId() })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    });
    await expect(run(remergePerson, { id: newId() })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    });
  });

  test('a merge keeps no row of its own for a link the two had in the same role', async () => {
    const { into, other, task, run, link } = await setUp();
    const kept: Row[] = [];
    await link(task, into, 'waiting_on', null);
    const moved = await link(task, other, 'waiting_on', null);
    const changes = await run(mergePeople, { into, ids: [other] });
    for (const change of changes) kept.push({ type: change.entity_type, id: change.entity_id });
    // Only the link that went off and the person: the link of the one that stays was live already.
    expect(kept).toEqual([
      { type: 'item_people', id: moved },
      { type: 'people', id: other },
    ]);
  });

  test('the undo of a merge whose person that stayed was deleted since keeps their fields and brings the other back', async () => {
    const { into, other, task, run, row, link, undo } = await setUp();
    await link(task, other, 'waiting_on', null);
    const changes = await run(mergePeople, { into, ids: [other], patch: { notes: 'من التكرار' } });
    await run(deletePerson, { id: into });
    await undo(mergePeople, changes);
    expect(await row('people', into)).toMatchObject({ notes: 'من التكرار' });
    expect((await row('people', into))?.['deleted_at']).toEqual(expect.any(String));
    expect(await row('people', other)).toMatchObject({ deleted_at: null });
  });

  test('people.update with if_live changes nothing on a deleted person, and without it is not found', async () => {
    const { other, run, row } = await setUp();
    await run(deletePerson, { id: other });
    expect(await run(updatePerson, { id: other, patch: { notes: 'x' }, if_live: true })).toEqual(
      [],
    );
    expect(await row('people', other)).toMatchObject({ notes: null });
    await expect(run(updatePerson, { id: other, patch: { notes: 'x' } })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    });
  });
});

describe('the undo of a merge that a device sends step by step (mergeUndo, T4.4-08)', () => {
  /**
   * A merge of «حسن المخزن» into «حسن» with a link each on the task, a business of his own and a chosen field; with
   * `withThird`, «أبو علي» goes too, with a link of his own on the note.
   */
  async function merged({ withThird = false } = {}) {
    const bench = await setUp();
    const { shop, into, other, third, task, note, run, link } = bench;
    await link(task, into, 'waiting_on', null);
    await link(task, other, 'waiting_on', null);
    await link(note, other, 'requester', null);
    if (withThird) await link(note, third, 'waiting_on', null);
    await run(linkPersonWorkspace, {
      person_id: other,
      workspace_id: shop,
      role_title: 'أمين المخزن',
    });
    const state = () =>
      Promise.all(
        [
          ['people', into],
          ['people', other],
          ['people', third],
          ['item_people', itemPersonId(bench.session.tenantId, note, third, 'waiting_on')],
          ['item_people', itemPersonId(bench.session.tenantId, note, into, 'waiting_on')],
          ['item_people', itemPersonId(bench.session.tenantId, task, into, 'waiting_on')],
          ['item_people', itemPersonId(bench.session.tenantId, task, other, 'waiting_on')],
          ['item_people', itemPersonId(bench.session.tenantId, note, other, 'requester')],
          ['item_people', itemPersonId(bench.session.tenantId, note, into, 'requester')],
          ['person_workspaces', personWorkspaceId(bench.session.tenantId, other, shop)],
          ['person_workspaces', personWorkspaceId(bench.session.tenantId, into, shop)],
        ].map(async ([table, id]) => {
          const found = await bench.row(table as string, id as string);
          // A row the undo soft-deletes again keeps its row: compare what is live.
          const isLive = found !== undefined && found['deleted_at'] === null;
          return [
            table,
            id,
            isLive,
            found?.['display_name'] ?? null,
            found?.['phone_e164'] ?? null,
          ];
        }),
      );
    const before = await state();
    const changes = await run(mergePeople, {
      into,
      ids: withThird ? [other, third] : [other],
      patch: { display_name: 'حسن المخزن', phone_e164: '+201012345678' },
    });
    /** Each step its own command, checked like an upload, as the server settles what a device sends. */
    const send = async (steps: ReturnType<typeof mergeUndo>) => {
      const outcomes: string[] = [];
      for (const step of steps) {
        const resolved = resolveUpload(step, {});
        try {
          await run(resolved.command, parseArgs(resolved.command, resolved.args));
          outcomes.push('ok');
        } catch (error) {
          outcomes.push((error as { code?: string }).code ?? 'error');
        }
      }
      return outcomes;
    };
    return { ...bench, changes, before, state, send };
  }

  test('[F4.4-AC3] the unmerge goes first with the fields of the person that stayed, and every link step waits for it', async () => {
    const { into, other, changes } = await merged();
    const steps = mergeUndo(changes);
    expect(steps[0]).toEqual({
      name: 'people.unmerge',
      v: 1,
      args: {
        id: other,
        restore_into: { id: into, patch: { display_name: 'حسن', phone_e164: null } },
      },
    });
    expect(steps.slice(1).map(({ name }) => name)).not.toContain('people.unmerge');
    expect(steps.slice(1).map(({ name }) => name)).not.toContain('people.update');
    for (const step of steps.slice(1)) {
      expect(step.args).toMatchObject({ if_people_live: [other] });
    }
  });

  test('[F4.4-AC3] sent one by one, the steps give back both people, their fields and every link', async () => {
    const { changes, before, state, send } = await merged();
    await send(mergeUndo(changes));
    expect(await state()).toEqual(before);
  });

  test('when the unmerge is refused, the rest of the undo changes nothing: the merge stays whole', async () => {
    const { changes, state, send } = await merged();
    const after = await state();
    // The server refused the first step (E_PERSON_MERGED: a later merge took a person of it in): it wrote nothing.
    await send(mergeUndo(changes).slice(1));
    expect(await state()).toEqual(after);
  });

  test('an unmerge whose person that stayed is deleted since brings the other back and leaves the fields', async () => {
    const { into, other, run, row } = await merged();
    await run(deletePerson, { id: into });
    await run(unmergePerson, {
      id: other,
      restore_into: { id: into, patch: { display_name: 'حسن' } },
    });
    expect(await row('people', other)).toMatchObject({ deleted_at: null });
    expect(await row('people', into)).toMatchObject({ display_name: 'حسن المخزن' });
    await expect(
      run(unmergePerson, { id: other, restore_into: { id: other, patch: { notes: 'x' } } }),
    ).rejects.toMatchObject({ code: 'E_INVALID_ARGS', fields: ['restore_into'] });
  });

  test('the undo of an unmerge with fields takes the person away again and gives the fields of the merge back', async () => {
    const { into, other, run } = await merged();
    const changes = await run(unmergePerson, {
      id: other,
      restore_into: { id: into, patch: { display_name: 'حسن' } },
    });
    expect(changes.map((change) => unmergePerson.invert?.(change))).toEqual([
      { name: 'people.remerge', v: 1, args: { id: other } },
      {
        name: 'people.update',
        v: 1,
        args: { id: into, patch: { display_name: 'حسن المخزن' }, if_live: true },
      },
    ]);
  });

  test('[F4.4-AC3] a merge of two people undoes in one unmerge that brings both back, and every link step waits for both', async () => {
    const { into, other, third, changes, before, state, send } = await merged({ withThird: true });
    const steps = mergeUndo(changes);
    const [first, second] = [other, third].sort();
    expect(steps[0]).toEqual({
      name: 'people.unmerge',
      v: 1,
      args: {
        id: first,
        others: [second],
        restore_into: { id: into, patch: { display_name: 'حسن', phone_e164: null } },
      },
    });
    expect(steps.slice(1).map(({ name }) => name)).not.toContain('people.unmerge');
    for (const step of steps.slice(1)) {
      expect(step.args).toMatchObject({ if_people_live: [first, second] });
    }
    expect(await send(steps)).toEqual(steps.map(() => 'ok'));
    expect(await state()).toEqual(before);
  });

  test('a merge of two people, one of them erased since: every step is refused or no change, and the fields stay', async () => {
    const { third, changes, state, send, erased } = await merged({ withThird: true });
    erased.add(third);
    const after = await state();
    const steps = mergeUndo(changes);
    const outcomes = await send(steps);
    expect(outcomes[0]).toBe('E_NOT_FOUND');
    expect(outcomes.slice(1)).toEqual(steps.slice(1).map(() => 'ok'));
    // The person that is left is not live again, and «حسن» keeps the name and the phone that the merge chose.
    expect(await state()).toEqual(after);
  });

  test('people.unmerge with others: all or nothing, and no person twice', async () => {
    const { into, other, third, run, row, erased } = await merged({ withThird: true });
    erased.add(third);
    await expect(
      run(unmergePerson, {
        id: other,
        others: [third],
        restore_into: { id: into, patch: { display_name: 'حسن' } },
      }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' });
    expect(typeof (await row('people', other))?.['deleted_at']).toBe('string');
    expect(await row('people', into)).toMatchObject({ display_name: 'حسن المخزن' });
    erased.delete(third);
    await expect(run(unmergePerson, { id: other, others: [other] })).rejects.toMatchObject({
      code: 'E_INVALID_ARGS',
      fields: ['others'],
    });
    await expect(
      run(unmergePerson, {
        id: other,
        others: [third],
        restore_into: { id: third, patch: { notes: 'x' } },
      }),
    ).rejects.toMatchObject({ code: 'E_INVALID_ARGS', fields: ['restore_into'] });
    await run(unmergePerson, { id: other, others: [third] });
    expect(await row('people', other)).toMatchObject({ deleted_at: null });
    expect(await row('people', third)).toMatchObject({ deleted_at: null });
  });
});
