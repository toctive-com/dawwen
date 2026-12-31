// SPDX-License-Identifier: AGPL-3.0-only
// `items.postpone` and its undo (T5.3-01) on the memory Repo. The cases that every Repo runs are in postpone-contract.ts.
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import type { AnyCommand, Change } from '../commands/define.js';
import { executeCommand, parseArgs } from '../commands/execute.js';
import { OFFLINE_INVENTORY } from '../commands/offline-inventory.js';
import { COMMANDS, resolveUpload } from '../commands/registry.js';
import type { Row } from '../commands/repo.js';
import { deterministicId } from '../ids.js';
import { createReminder } from '../reminders/commands.js';
import { POSTPONE_COMMANDS, postponeItem, removePostponement, setItemDates } from './postpone.js';

const NOW = new Date('2027-01-14T12:00:00.000Z');
const ZONE = 'Africa/Cairo';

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
      title: 'ابعت عرض السعر',
      sort_key: 'a0',
      ...item,
    });
  });
  const run = (command: AnyCommand, args: unknown) =>
    bench.transact((repo) =>
      executeCommand(command, args as never, { repo, session: bench.session, now: NOW }),
    );
  const row = (table = 'items', rowId = id) => bench.transact((repo) => repo.get(table, rowId));
  const rows = () => bench.transact((repo) => repo.find('item_postponements', { item_id: id }));
  const postpone = (to_date: string, more: Row = {}) =>
    run(postponeItem, {
      id,
      to_date,
      source: 'ui',
      postponement_id: bench.newId(),
      zone: ZONE,
      ...more,
    });
  const lock = () =>
    bench.transact((repo) =>
      repo.insert('item_field_locks', {
        id: deterministicId(bench.session.tenantId, 'item_field_locks', id, 'scheduled_for'),
        item_id: id,
        field: 'scheduled_for',
        locked_at: NOW.toISOString(),
      }),
    );
  const undo = async (command: AnyCommand, changes: Change[]) => {
    for (const change of [...changes].reverse()) {
      const inverse = command.invert?.(change);
      // Another change of the group undoes this one too, as the undo engine skips it (02 §5.4).
      if (inverse === null) continue;
      if (!inverse) throw new Error(`${command.name} has no inverse for ${change.entity_type}`);
      const resolved = resolveUpload(inverse, {});
      await run(resolved.command, parseArgs(resolved.command, resolved.args));
    }
  };
  return { ...bench, id, run, row, rows, postpone, lock, undo };
}

describe('items.postpone', () => {
  test('is an offline command of T5.3-01 with its undo, in the registry', () => {
    for (const command of POSTPONE_COMMANDS) {
      expect(COMMANDS).toContain(command);
      expect(OFFLINE_INVENTORY).toContainEqual({
        name: command.name,
        v: 1,
        milestone: 'M1',
        task: 'T5.3-01',
      });
    }
  });

  test('[F4.5-AC10] never writes the cached count, which devices may not upload', () => {
    for (const command of POSTPONE_COMMANDS) {
      const columns = Object.values(command.touches).flat();
      expect(columns).not.toContain('postponed_count');
      expect(columns).not.toContain('last_postponed_at');
    }
  });

  test('takes ids in any case and keeps them in lower case', async () => {
    const { id, run, rows, lock, newId } = await setUp({
      type: 'task',
      status: 'todo',
      scheduled_for: '2027-01-14',
    });
    await lock();
    const postponement_id = newId();
    await run(postponeItem, {
      id: id.toUpperCase(),
      to_date: '2027-01-17',
      source: 'agent',
      postponement_id: postponement_id.toUpperCase(),
      zone: ZONE,
    });
    expect(await rows()).toMatchObject([{ id: postponement_id, item_id: id, source: 'agent' }]);
  });

  test('a locked day moved later is one row with the moment of the run', async () => {
    const { postpone, rows, row, lock } = await setUp({
      type: 'follow_up',
      status: 'waiting',
      scheduled_for: '2027-01-14',
    });
    await lock();
    await postpone('2027-01-17', { source: 'close_day' });
    expect(await rows()).toMatchObject([
      {
        from_date: '2027-01-14',
        to_date: '2027-01-17',
        source: 'close_day',
        at: NOW.toISOString(),
        deleted_at: null,
      },
    ]);
    expect(await row()).toMatchObject({ scheduled_for: '2027-01-17', postponed_count: 0 });
  });

  test('a day of the device before the one of the item does not count when the item is not locked', async () => {
    const { postpone, rows } = await setUp({
      type: 'task',
      status: 'todo',
      scheduled_for: '2027-01-15',
    });
    await postpone('2027-01-17', { from_date: '2027-01-14' });
    expect(await rows()).toEqual([]);
  });

  test('a device that saw no day makes no row, also for a due date', async () => {
    const { postpone, rows, row } = await setUp({
      type: 'task',
      status: 'todo',
      due_date: '2027-01-15',
      due_precision: 'day',
    });
    await postpone('2027-01-17', { from_date: null });
    expect(await rows()).toEqual([]);
    expect(await row()).toMatchObject({ due_date: '2027-01-17' });
  });

  test('a note without a status gets a day', async () => {
    const { postpone, row } = await setUp({ type: 'note' });
    await postpone('2027-01-17');
    expect(await row()).toMatchObject({ scheduled_for: '2027-01-17', status: null });
  });

  test('a cancelled task stays where it is', async () => {
    const { postpone, row } = await setUp({
      type: 'task',
      status: 'cancelled',
      scheduled_for: '2027-01-14',
    });
    expect(await postpone('2027-01-17')).toEqual([]);
    expect(await row()).toMatchObject({ scheduled_for: '2027-01-14' });
  });

  test('an event on its day already changes nothing; one without an end moves its start', async () => {
    const same = await setUp({ type: 'event', start_at: '2027-01-17T08:00:00.000Z' });
    expect(await same.postpone('2027-01-17')).toEqual([]);
    const open = await setUp({ type: 'event', start_at: '2027-01-14T08:00:00.123Z' });
    await open.postpone('2027-01-15');
    expect(await open.row()).toMatchObject({
      start_at: '2027-01-15T08:00:00.123Z',
      end_at: null,
    });
  });

  test('an event without a start is postponed like a task', async () => {
    const { postpone, row } = await setUp({ type: 'event' });
    await postpone('2027-01-17');
    expect(await row()).toMatchObject({ scheduled_for: '2027-01-17', start_at: null });
  });

  test('an exact due time keeps its clock across the change to summer time (Cairo, last Friday of April)', async () => {
    // 10:00 in Cairo on Thursday 2027-04-29 (UTC+2) is 10:00 on Saturday 05-01 (UTC+3).
    const { postpone, row } = await setUp({
      type: 'task',
      status: 'todo',
      due_at: '2027-04-29T08:00:00.000Z',
      due_precision: 'exact',
    });
    await postpone('2027-05-01');
    expect(await row()).toMatchObject({
      due_at: '2027-05-01T07:00:00.000Z',
      due_precision: 'exact',
    });
  });

  test.each([
    // Thu 29 April 10:00 (UTC+2) to Sat 1 May 12:00 (UTC+3), across the start of summer time on Fri 30 April.
    [
      'the start of summer time',
      ['2027-04-29T08:00:00.000Z', '2027-05-01T09:00:00.000Z'],
      '2027-05-01',
      ['2027-05-01T07:00:00.000Z', '2027-05-03T09:00:00.000Z'],
    ],
    // Wed 27 October 10:00 (UTC+3) to Fri 29 October 12:00 (UTC+2), across its end in the night of Thu 28 October.
    [
      'the end of summer time',
      ['2027-10-27T07:00:00.000Z', '2027-10-29T10:00:00.000Z'],
      '2027-10-29',
      ['2027-10-29T08:00:00.000Z', '2027-10-31T10:00:00.000Z'],
    ],
  ] as const)(
    'a multi-day event across %s keeps the clock times of its start and its end',
    async (_, [start_at, end_at], to, [start, end]) => {
      const { postpone, row, rows } = await setUp({ type: 'event', start_at, end_at });
      await postpone(to);
      expect(await row()).toMatchObject({ start_at: start, end_at: end });
      expect(await rows()).toEqual([]);
    },
  );

  test.each([
    // 23:30 on Thursday 28 October 2027 happens twice in Cairo: at 20:30Z (UTC+3) and at 21:30Z (UTC+2).
    ['the first 23:30 of the repeated hour', '2027-10-28T20:30:00.000Z'],
    ['the second 23:30 of the repeated hour', '2027-10-28T21:30:00.000Z'],
  ])('an exact due time at %s moves to 23:30 of the new day', async (_, due_at) => {
    const { postpone, row, rows } = await setUp({
      type: 'task',
      status: 'todo',
      due_at,
      due_precision: 'exact',
    });
    await postpone('2027-10-30');
    expect(await row()).toMatchObject({ due_at: '2027-10-30T21:30:00.000Z' });
    expect(await rows()).toMatchObject([{ from_date: '2027-10-28', to_date: '2027-10-30' }]);
  });

  test('an exact due time moved into the repeated hour takes its first 23:30', async () => {
    const { postpone, row } = await setUp({
      type: 'task',
      status: 'todo',
      due_at: '2027-10-26T20:30:00.000Z',
      due_precision: 'exact',
    });
    await postpone('2027-10-28');
    expect(await row()).toMatchObject({ due_at: '2027-10-28T20:30:00.000Z' });
  });

  test('[F4.3] the reminders of the item move with its due, and the undo moves them back', async () => {
    const { postpone, run, id, newId, row, undo } = await setUp({
      type: 'task',
      status: 'todo',
      due_at: '2027-01-14T13:00:00.000Z',
      due_precision: 'exact',
    });
    const reminder = newId();
    await run(createReminder, {
      id: reminder,
      item_id: id,
      rule: 'relative_to_due',
      offset_min: 15,
    });
    expect(await row('reminders', reminder)).toMatchObject({ fire_at: '2027-01-14T12:45:00.000Z' });
    const changes = await postpone('2027-01-17');
    expect(changes.map(({ entity_type }) => entity_type)).toEqual([
      'items',
      'reminders',
      'item_postponements',
    ]);
    expect(await row('reminders', reminder)).toMatchObject({
      fire_at: '2027-01-17T12:45:00.000Z',
      status: 'scheduled',
    });
    // The change of the reminder has no inverse of its own: the undo of the days moves it back.
    expect(postponeItem.invert?.(changes[1] as Change)).toBeNull();
    await undo(postponeItem, changes);
    expect(await row('reminders', reminder)).toMatchObject({ fire_at: '2027-01-14T12:45:00.000Z' });
  });

  test('a day that is no due leaves the reminders as they are', async () => {
    const { postpone, run, id, newId, row } = await setUp({
      type: 'task',
      status: 'todo',
      due_at: '2027-01-20T13:00:00.000Z',
      due_precision: 'exact',
      scheduled_for: '2027-01-14',
    });
    const reminder = newId();
    await run(createReminder, {
      id: reminder,
      item_id: id,
      rule: 'relative_to_due',
      offset_min: 15,
    });
    const changes = await postpone('2027-01-17');
    expect(changes.map(({ entity_type }) => entity_type)).toEqual(['items']);
    expect(await row('reminders', reminder)).toMatchObject({ fire_at: '2027-01-20T12:45:00.000Z' });
  });

  test('a due time near midnight is read on the day of its zone', async () => {
    // 01:30 Friday in Cairo is still Thursday in UTC: the due day is Friday.
    const { postpone, rows } = await setUp({
      type: 'task',
      status: 'todo',
      due_at: '2027-01-14T23:30:00.000Z',
      due_precision: 'exact',
    });
    await postpone('2027-01-17');
    expect(await rows()).toMatchObject([{ from_date: '2027-01-15', to_date: '2027-01-17' }]);
  });

  test('a fuzzy due date on its day already counts only with the day the device saw', async () => {
    const { postpone, rows, row } = await setUp({
      type: 'task',
      status: 'todo',
      due_date: '2027-01-17',
      due_precision: 'fuzzy',
    });
    expect(await postpone('2027-01-17')).toEqual([]);
    expect(await row()).toMatchObject({ due_precision: 'fuzzy' });
    await postpone('2027-01-17', { from_date: '2027-01-14' });
    expect(await rows()).toHaveLength(1);
  });

  test('refuses an unknown item, and a day of the device that does not exist', async () => {
    const { run, newId, postpone } = await setUp();
    await expect(
      run(postponeItem, {
        id: newId(),
        to_date: '2027-01-17',
        source: 'ui',
        postponement_id: newId(),
        zone: ZONE,
      }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' });
    await expect(postpone('2027-01-17', { from_date: '2027-02-29' })).rejects.toMatchObject({
      code: 'E_INVALID_ARGS',
    });
  });

  test('a change of another table, or of no day, has no undo', () => {
    expect(
      postponeItem.invert?.({
        entity_type: 'items',
        entity_id: 'x',
        before: { title: 'x' },
        after: { title: 'y' },
      }),
    ).toBeUndefined();
    expect(
      setItemDates.invert?.({ entity_type: 'items', entity_id: 'x', before: null, after: {} }),
    ).toBeUndefined();
  });
});

describe('items.setDates and items.removePostponement', () => {
  test('setDates refuses a deleted item, and its undo sets the days back', async () => {
    const { run, id, row, undo } = await setUp({
      type: 'task',
      status: 'todo',
      scheduled_for: '2027-01-14',
    });
    const changes = await run(setItemDates, { id, patch: { scheduled_for: null } });
    expect(await row()).toMatchObject({ scheduled_for: null });
    await undo(setItemDates, changes);
    expect(await row()).toMatchObject({ scheduled_for: '2027-01-14' });
    const gone = await setUp({ type: 'task', status: 'todo', deleted_at: NOW.toISOString() });
    await expect(
      gone.run(setItemDates, { id: gone.id, patch: { scheduled_for: null } }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' });
  });

  test('removePostponement refuses an unknown row and has no undo of its own', async () => {
    const { run, newId } = await setUp();
    await expect(run(removePostponement, { id: newId() })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    });
    expect(removePostponement.invert).toBeUndefined();
  });
});
