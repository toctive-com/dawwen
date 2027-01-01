// SPDX-License-Identifier: AGPL-3.0-only
// The recurrence commands (E4 F4.3 Behavior 3, T4.3-04) on the memory Repo; `recurrence-contract.ts` replays their
// runs on every Repo. The owner is in Africa/Cairo (the bench's settings).
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import type { AnyCommand, Change } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand } from '../commands/execute.js';
import { OFFLINE_INVENTORY } from '../commands/offline-inventory.js';
import { COMMANDS, resolveUpload } from '../commands/registry.js';
import type { Row, Where } from '../commands/repo.js';
import { moveProject } from '../project-commands.js';
import { expand, seriesOfItem } from '../time/recurrence.js';
import { completeTask, deleteItem, restoreItem, setStatus, updateItem } from './commands.js';
import { lineageOf, lockSeriesOf, occurrenceItemId, occurrenceOverrideId } from './occurrences.js';
import {
  joinSeries,
  materialize,
  overrideOccurrence,
  reassignOccurrence,
  RECURRENCE_COMMANDS,
  setRecurrence,
  splitSeries,
} from './recurrence.js';
import { recurrenceRuns } from './recurrence-contract.js';

const NOW = '2026-12-19T10:00:00.000Z';
const CAIRO = 'Africa/Cairo';

async function setUp(item: Row = {}) {
  const bench = createMemoryBench();
  const [workspace, id] = [bench.newId(), bench.newId()];
  await bench.transact(async (repo) => {
    await repo.insert('workspaces', {
      id: workspace,
      name: 'Shop',
      kind: 'business',
      sort_key: 'a0',
    });
    await repo.insert('items', {
      id,
      workspace_id: workspace,
      type: 'task',
      status: 'todo',
      title: 'راجع الطلبات',
      sort_key: 'a0',
      due_at: '2026-12-21T07:00:00.000Z',
      due_precision: 'exact',
      ...item,
    });
  });
  const run = (command: AnyCommand, args: unknown, now = NOW) =>
    bench.transact((repo) =>
      executeCommand(command, args as never, { repo, session: bench.session, now: new Date(now) }),
    );
  /** The undo engine's work (§5.4): the inverses of a group, backwards, each checked as an upload. */
  const undo = async (changes: Change[], command: AnyCommand, now = NOW) => {
    const all: Change[] = [];
    for (const change of [...changes].reverse()) {
      const inverse = command.invert?.(change);
      if (!inverse) continue;
      const { command: step, args } = resolveUpload(inverse, {});
      all.push(...(await run(step, args, now)));
    }
    return all;
  };
  const rows = (where: Row = {}) =>
    bench.transact((repo) => repo.find('items', { series_id: id, ...where }));
  const open = async () =>
    (await rows({ deleted_at: null })).filter(
      (row) => row['status'] !== 'done' && row['status'] !== 'cancelled',
    );
  const refusal = (work: Promise<unknown>) =>
    work.then(
      () => 'no refusal',
      (error: unknown) =>
        error instanceof CommandError ? [error.code, ...error.fields].join(' ') : String(error),
    );
  return { bench, id, workspace, run, undo, rows, open, refusal };
}

describe('the recurrence commands (F4.3 Behavior 3, T4.3-04)', () => {
  test('all run offline, are in the inventory with their task, and have contract runs', () => {
    expect(
      OFFLINE_INVENTORY.filter(({ task }) => task === 'T4.3-04').map(({ name }) => name),
    ).toEqual(RECURRENCE_COMMANDS.map(({ name }) => name));
    for (const command of RECURRENCE_COMMANDS) {
      expect(command.clientCallable).toBe(true);
      expect(COMMANDS).toContain(command);
      expect(recurrenceRuns(NOW)[command.name]?.length).toBeGreaterThan(0);
    }
  });

  test('[F4.3-AC8] a daily task series has exactly one open occurrence at any time', async () => {
    const { bench, id, run, open, rows } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const [first] = await open();
    expect(await open()).toHaveLength(1);
    expect(first).toMatchObject({
      id: occurrenceItemId(bench.session.tenantId, id, '2026-12-21T07:00:00.000Z'),
      due_at: '2026-12-21T07:00:00.000Z',
      original_start: '2026-12-21T07:00:00.000Z',
      postponed_count: 0,
    });
    // Completed on its day, then the next day: each time the next one, and never two.
    await run(completeTask, { id: first!['id'] }, '2026-12-21T09:00:00.000Z');
    expect((await open()).map((row) => row['due_at'])).toEqual(['2026-12-22T07:00:00.000Z']);
    const [second] = await open();
    await run(setStatus, { id: second!['id'], status: 'cancelled' }, '2026-12-22T09:00:00.000Z');
    expect((await open()).map((row) => row['due_at'])).toEqual(['2026-12-23T07:00:00.000Z']);
    expect(await rows()).toHaveLength(3);
  });

  test('[F4.3] completed late, the next occurrence is today by the rule, not the days missed', async () => {
    const { id, run, open } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const [first] = await open();
    await run(completeTask, { id: first!['id'] }, '2026-12-25T12:00:00.000Z');
    expect((await open()).map((row) => row['due_at'])).toEqual(['2026-12-25T07:00:00.000Z']);
  });

  test('[F4.3] «كل 3 أيام من آخر مرة» counts from the completion day', async () => {
    const { id, run, open } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY;INTERVAL=3;X-DAWWEN-FROM=COMPLETION' });
    const [first] = await open();
    await run(completeTask, { id: first!['id'] }, '2026-12-22T12:00:00.000Z');
    expect((await open()).map((row) => row['due_at'])).toEqual(['2026-12-25T07:00:00.000Z']);
  });

  test('[F4.3] «من آخر مرة» counts from the day the owner completed it offline, not the day it synced', async () => {
    const { bench, id, run, open } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY;INTERVAL=3;X-DAWWEN-FROM=COMPLETION' });
    const [first] = await open();
    const monday = new Date('2026-12-21T12:00:00.000Z');
    const wednesday = new Date('2026-12-23T12:00:00.000Z');
    // The server applies Monday's command on Wednesday, with the envelope's `issued_at`.
    await bench.transact((repo) =>
      executeCommand(
        completeTask,
        { id: first!['id'] as string },
        { repo, session: bench.session, now: wednesday, issuedAt: monday },
      ),
    );
    // Thursday, as the device made it on Monday: the same key, so the same row.
    expect((await open()).map((row) => row['id'])).toEqual([
      occurrenceItemId(bench.session.tenantId, id, '2026-12-24T07:00:00.000Z'),
    ]);
  });

  test('a device clock ahead of the server never dates a completion in the future', async () => {
    const { bench, id, run, open } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY;INTERVAL=3;X-DAWWEN-FROM=COMPLETION' });
    const [first] = await open();
    await bench.transact((repo) =>
      executeCommand(
        completeTask,
        { id: first!['id'] as string },
        {
          repo,
          session: bench.session,
          now: new Date('2026-12-21T12:00:00.000Z'),
          issuedAt: new Date('2026-12-30T12:00:00.000Z'),
        },
      ),
    );
    expect((await open()).map((row) => row['due_at'])).toEqual(['2026-12-24T07:00:00.000Z']);
  });

  test('[F4.3] the undo of a completion deletes the next occurrence, and completing again brings it back', async () => {
    const { id, run, undo, open, rows } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const [first] = await open();
    const changes = await run(completeTask, { id: first!['id'] });
    expect(changes.map(({ entity_type }) => entity_type)).toEqual(['items', 'items']);
    await undo(changes, completeTask);
    expect((await open()).map((row) => row['id'])).toEqual([first!['id']]);
    await run(completeTask, { id: first!['id'] });
    expect(await open()).toHaveLength(1);
    // The same row came back: the occurrence's id is its key's.
    expect(
      (await rows()).filter((row) => row['due_at'] === '2026-12-22T07:00:00.000Z'),
    ).toHaveLength(1);
  });

  test('[F4.3] the undo of a new series removes its rule and its first occurrence', async () => {
    const { id, bench, run, undo, open } = await setUp();
    const changes = await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    await undo(changes, setRecurrence);
    expect(await open()).toEqual([]);
    expect(await bench.transact((repo) => repo.get('items', id))).toMatchObject({ rrule: null });
  });

  test('[F4.3] only tasks, follow-ups and events repeat, from a due or a start, and an occurrence has no rule', async () => {
    const note = await setUp({ type: 'note', status: null });
    expect(await note.refusal(note.run(setRecurrence, { id: note.id, rrule: 'FREQ=DAILY' }))).toBe(
      'E_RECURRENCE type',
    );
    const undated = await setUp({ due_at: null, due_precision: null });
    expect(
      await undated.refusal(undated.run(setRecurrence, { id: undated.id, rrule: 'FREQ=DAILY' })),
    ).toBe('E_RECURRENCE start');
    const { id, run, open, refusal } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const [first] = await open();
    expect(await refusal(run(setRecurrence, { id: first!['id'], rrule: 'FREQ=DAILY' }))).toBe(
      'E_RECURRENCE occurrence',
    );
    expect(await refusal(run(setRecurrence, { id, rrule: null }))).toBe(
      'E_RECURRENCE has_occurrences',
    );
    expect(
      await refusal(
        run(materialize, { series_id: id, original_start: '2026-12-24T07:00:00.000Z' }),
      ),
    ).toBe('E_RECURRENCE open_occurrence');
  });

  test('a day series is keyed by its day at 00:00 UTC', async () => {
    const { id, run, open } = await setUp({
      due_at: null,
      due_date: '2026-12-21',
      due_precision: 'day',
    });
    await run(setRecurrence, { id, rrule: 'FREQ=WEEKLY;BYDAY=MO' });
    expect(await open()).toEqual([
      expect.objectContaining({
        due_date: '2026-12-21',
        due_precision: 'day',
        original_start: '2026-12-21T00:00:00.000Z',
        original_date: '2026-12-21',
      }),
    ]);
  });
});

describe('overrides and «دي والجاية»', () => {
  const EVENT: Row = {
    type: 'event',
    status: null,
    due_at: null,
    due_precision: null,
    start_at: '2026-12-22T14:00:00.000Z',
    end_at: '2026-12-22T15:30:00.000Z',
    rrule: 'FREQ=WEEKLY;BYDAY=TU',
  };
  const range = { from: new Date('2026-12-20T00:00:00Z'), to: new Date('2027-01-20T00:00:00Z') };

  const shown = async (bench: ReturnType<typeof createMemoryBench>, id: string) => {
    const series = await bench.transact((repo) => repo.get('items', id));
    const overrides = await bench.transact((repo) =>
      repo.find('item_occurrence_overrides', { item_id: id }),
    );
    return expand(
      seriesOfItem(series as never, CAIRO)!,
      overrides as never,
      range,
      CAIRO,
    ).occurrences.map(({ key }) => key);
  };

  test('[F4.3-AC9] skipping Tuesday hides it, leaves the others, and one undo brings it back', async () => {
    const { bench, id, run, undo, refusal } = await setUp(EVENT);
    const before = await shown(bench, id);
    expect(before).toHaveLength(5);
    const tuesday = '2026-12-29T14:00:00.000Z';
    const changes = await run(overrideOccurrence, {
      series_id: id,
      original_start: tuesday,
      patch: { cancelled: true },
    });
    expect(await shown(bench, id)).toEqual(before.filter((key) => key !== tuesday));
    await undo(changes, overrideOccurrence);
    expect(await shown(bench, id)).toEqual(before);
    // Skipped again: the same row, by its key.
    await run(overrideOccurrence, {
      series_id: id,
      original_start: tuesday,
      patch: { cancelled: true },
    });
    const overrideId = occurrenceOverrideId(bench.session.tenantId, id, tuesday);
    expect(
      await bench.transact((repo) => repo.get('item_occurrence_overrides', overrideId)),
    ).toMatchObject({
      cancelled: true,
      deleted_at: null,
    });
    expect(await refusal(run(materialize, { series_id: id, original_start: tuesday }))).toBe(
      'E_RECURRENCE cancelled',
    );
    expect(
      await refusal(
        run(overrideOccurrence, {
          series_id: id,
          original_start: '2026-12-30T14:00:00.000Z',
          patch: { cancelled: true },
        }),
      ),
    ).toBe('E_RECURRENCE not_occurrence');
  });

  test('[F4.3] an event occurrence made for Dawwen data takes its move and its edit; then it is edited as an item', async () => {
    const { bench, id, run, refusal } = await setUp(EVENT);
    const key = '2027-01-05T14:00:00.000Z';
    await run(overrideOccurrence, {
      series_id: id,
      original_start: key,
      patch: {
        new_start_at: '2027-01-06T14:00:00.000Z',
        new_end_at: '2027-01-06T15:00:00.000Z',
        fields: { title: 'اجتماع في المخزن', notes: 'هات الفواتير' },
      },
    });
    await run(materialize, { series_id: id, original_start: key });
    const occurrenceId = occurrenceItemId(bench.session.tenantId, id, key);
    expect(await bench.transact((repo) => repo.get('items', occurrenceId))).toMatchObject({
      type: 'event',
      title: 'اجتماع في المخزن',
      body: 'هات الفواتير',
      start_at: '2027-01-06T14:00:00.000Z',
      end_at: '2027-01-06T15:00:00.000Z',
      series_id: id,
      original_start: key,
    });
    const overrideId = occurrenceOverrideId(bench.session.tenantId, id, key);
    expect(
      await bench.transact((repo) => repo.get('item_occurrence_overrides', overrideId)),
    ).toMatchObject({ materialized_item_id: occurrenceId });
    expect(
      await refusal(
        run(overrideOccurrence, { series_id: id, original_start: key, patch: { cancelled: true } }),
      ),
    ).toBe('E_RECURRENCE materialized');
  });

  test('[F4.3] «دي والجاية» splits the series, and one undo joins it again', async () => {
    const { bench, id, run, undo, rows, refusal } = await setUp(EVENT);
    const before = await shown(bench, id);
    const later = '2027-01-12T14:00:00.000Z';
    await run(overrideOccurrence, {
      series_id: id,
      original_start: later,
      patch: { cancelled: true },
    });
    await run(materialize, { series_id: id, original_start: '2027-01-05T14:00:00.000Z' });
    const split = bench.newId();
    const changes = await run(splitSeries, {
      series_id: id,
      from: '2027-01-05T14:00:00.000Z',
      new_series_id: split,
      patch: { title: 'اجتماع الموردين الجديد' },
    });
    expect(await shown(bench, id)).toEqual(before.slice(0, 2));
    expect(await shown(bench, split)).toEqual([
      '2027-01-05T14:00:00.000Z',
      '2027-01-19T14:00:00.000Z',
    ]);
    expect(await bench.transact((repo) => repo.get('items', split))).toMatchObject({
      title: 'اجتماع الموردين الجديد',
      start_at: '2027-01-05T14:00:00.000Z',
      end_at: '2027-01-05T15:30:00.000Z',
    });
    // The occurrence with its own row follows the new series.
    expect(await rows()).toEqual([]);
    await undo(changes, splitSeries);
    expect(await shown(bench, id)).toEqual(before.filter((key) => key !== later));
    expect(await rows({ deleted_at: null })).toHaveLength(1);
    expect(await bench.transact((repo) => repo.get('items', split))).toMatchObject({
      deleted_at: NOW,
    });
    expect(
      await refusal(
        run(splitSeries, {
          series_id: id,
          from: '2026-12-22T14:00:00.000Z',
          new_series_id: bench.newId(),
          patch: {},
        }),
      ),
    ).toBe('E_RECURRENCE first_occurrence');
  });

  test('two devices that make the same occurrence make one row', async () => {
    const { bench, id, run } = await setUp(EVENT);
    const key = '2026-12-29T14:00:00.000Z';
    await run(materialize, { series_id: id, original_start: key });
    expect(await run(materialize, { series_id: id, original_start: key })).toEqual([]);
    expect(
      await bench.transact((repo) =>
        repo.get('items', occurrenceItemId(bench.session.tenantId, id, key)),
      ),
    ).toBeDefined();
  });

  test('[F4.3-AC8] a task split at a later occurrence keeps one open occurrence through the split', async () => {
    const { bench, id, run, refusal } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const split = bench.newId();
    await run(splitSeries, {
      series_id: id,
      from: '2026-12-25T07:00:00.000Z',
      new_series_id: split,
      patch: { title: 'راجع الطلبات والمرتجعات' },
    });
    const open = async () =>
      (await bench.transact((repo) => repo.find('items', { deleted_at: null })))
        .filter((row) => row['series_id'] !== null && row['status'] === 'todo')
        .map((row) => [row['series_id'], row['due_at'], row['title']]);
    // The earlier series still has its open occurrence, so the new one waits.
    expect(await open()).toEqual([[id, '2026-12-21T07:00:00.000Z', 'راجع الطلبات']]);
    expect(
      await refusal(
        run(materialize, { series_id: split, original_start: '2026-12-25T07:00:00.000Z' }),
      ),
    ).toBe('E_RECURRENCE open_occurrence');
    for (const day of ['21', '22', '23', '24']) {
      const [[, due]] = (await open()) as [[string, string, string]];
      expect(due).toBe(`2026-12-${day}T07:00:00.000Z`);
      const occurrence = occurrenceItemId(bench.session.tenantId, id, due);
      await run(completeTask, { id: occurrence }, `2026-12-${day}T09:00:00.000Z`);
      expect(await open()).toHaveLength(1);
    }
    // The last occurrence of the earlier series made the first of the new one.
    expect(await open()).toEqual([[split, '2026-12-25T07:00:00.000Z', 'راجع الطلبات والمرتجعات']]);
  });

  test('a task split with no open occurrence makes the first of the new series at once', async () => {
    const { bench, id, run, open } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const [first] = await open();
    await bench.transact((repo) =>
      repo.update('items', first!['id'] as string, { deleted_at: NOW }),
    );
    const split = bench.newId();
    await run(splitSeries, {
      series_id: id,
      from: '2026-12-25T07:00:00.000Z',
      new_series_id: split,
      patch: {},
    });
    expect(
      (await bench.transact((repo) => repo.find('items', { series_id: split }))).map(
        (row) => row['due_at'],
      ),
    ).toEqual(['2026-12-25T07:00:00.000Z']);
  });

  test('occurrences.reassign keeps one open occurrence and one row per key, within a type', async () => {
    const { bench, id, workspace, run, open, refusal } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const [occurrence] = await open();
    const series = async (item: Row) => {
      const other = bench.newId();
      await bench.transact((repo) =>
        repo.insert('items', {
          id: other,
          workspace_id: workspace,
          type: 'task',
          status: 'todo',
          title: 'series',
          sort_key: 'a1',
          due_precision: 'exact',
          rrule: 'FREQ=DAILY',
          ...item,
        }),
      );
      return other;
    };
    const reassign = (series_id: string) =>
      refusal(run(reassignOccurrence, { id: occurrence!['id'], series_id }));
    // A task series with its own open occurrence at 08:00.
    const busy = await series({ rrule: null, due_at: '2026-12-21T08:00:00.000Z' });
    await run(setRecurrence, { id: busy, rrule: 'FREQ=DAILY' });
    expect(await reassign(busy)).toBe('E_RECURRENCE open_occurrence');
    // A series whose occurrence at the same key has its row already.
    const same = await series({ rrule: null, due_at: '2026-12-21T07:00:00.000Z' });
    await run(setRecurrence, { id: same, rrule: 'FREQ=DAILY' });
    expect(await reassign(same)).toBe('E_RECURRENCE materialized');
    const event = await series({
      type: 'event',
      status: null,
      due_precision: null,
      start_at: '2026-12-21T07:00:00.000Z',
    });
    expect(await reassign(event)).toBe('E_RECURRENCE type');
    const plain = await series({ rrule: null, due_at: '2026-12-21T07:00:00.000Z' });
    expect(await reassign(plain)).toBe('E_NOT_FOUND series_id');
    // A task series with no open occurrence takes it.
    const free = await series({ due_at: '2026-12-21T09:00:00.000Z' });
    expect(await reassign(free)).toBe('no refusal');
  });

  test('[F4.3-AC9] undoing a split after the new series made an occurrence gives it back to the earlier series', async () => {
    const { bench, id, run, undo } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const split = bench.newId();
    const changes = await run(splitSeries, {
      series_id: id,
      from: '2026-12-23T07:00:00.000Z',
      new_series_id: split,
      patch: { title: 'راجع الطلبات والمرتجعات' },
    });
    const key = (day: string) => `2026-12-${day}T07:00:00.000Z`;
    const occurrence = (series: string, day: string) =>
      occurrenceItemId(bench.session.tenantId, series, key(day));
    await run(completeTask, { id: occurrence(id, '21') }, '2026-12-21T09:00:00.000Z');
    await run(completeTask, { id: occurrence(id, '22') }, '2026-12-22T09:00:00.000Z');
    const made = occurrence(split, '23');
    const get = (rowId: string) => bench.transact((repo) => repo.get('items', rowId));
    expect(await get(made)).toMatchObject({ series_id: split, status: 'todo' });

    await undo(changes, splitSeries, '2026-12-23T08:00:00.000Z');
    expect(await get(id)).toMatchObject({ rrule: 'FREQ=DAILY', deleted_at: null });
    expect(await get(split)).toMatchObject({ deleted_at: '2026-12-23T08:00:00.000Z' });
    expect(await get(made)).toMatchObject({
      series_id: id,
      title: 'راجع الطلبات',
      status: 'todo',
      deleted_at: null,
    });
    // The joined series goes on.
    await run(completeTask, { id: made }, '2026-12-23T09:00:00.000Z');
    expect(await get(occurrence(id, '24'))).toMatchObject({ series_id: id, status: 'todo' });
  });

  test('a lineage is locked from its root down, whichever series a command starts from', async () => {
    const { bench, id, run } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const [b, c] = [bench.newId(), bench.newId()];
    await run(splitSeries, {
      series_id: id,
      from: '2026-12-23T07:00:00.000Z',
      new_series_id: b,
      patch: {},
    });
    await run(splitSeries, {
      series_id: b,
      from: '2026-12-25T07:00:00.000Z',
      new_series_id: c,
      patch: {},
    });
    const locked: string[] = [];
    const lineage = (from: string) =>
      bench.transact((repo) => {
        const context = {
          get: (table: string, rowId: string) => repo.get(table, rowId),
          lock: (table: string, rowId: string) => {
            locked.push(rowId);
            return repo.get(table, rowId, { lock: true });
          },
          find: (table: string, where: Where) => repo.find(table, where),
        };
        return lineageOf(context as never, from);
      });
    for (const from of [c, b, id]) {
      locked.length = 0;
      expect((await lineage(from)).map((row) => row['id'])).toEqual([id, b, c]);
      expect(locked).toEqual([id, b, c]);
    }
  });

  test('[F4.3-AC9] a split is undone only after the splits made later of its new series', async () => {
    const { bench, id, run, undo, refusal } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const [b, c] = [bench.newId(), bench.newId()];
    const first = await run(splitSeries, {
      series_id: id,
      from: '2026-12-23T07:00:00.000Z',
      new_series_id: b,
      patch: { title: 'B' },
    });
    const second = await run(splitSeries, {
      series_id: b,
      from: '2026-12-25T07:00:00.000Z',
      new_series_id: c,
      patch: { title: 'C' },
    });
    const get = (rowId: string) => bench.transact((repo) => repo.get('items', rowId));
    // Joined now, A would take back the days from the 25th that C has, and both would repeat them.
    expect(await refusal(undo(first, splitSeries))).toBe('E_RECURRENCE split_later');
    expect(await get(b)).toMatchObject({ deleted_at: null, rrule: 'FREQ=DAILY;UNTIL=20261224' });
    expect(await get(id)).toMatchObject({ rrule: 'FREQ=DAILY;UNTIL=20261222' });
    // In the order of the undo stack: C's split, then B's.
    await undo(second, splitSeries);
    await undo(first, splitSeries);
    expect(await get(id)).toMatchObject({ rrule: 'FREQ=DAILY', deleted_at: null });
    expect(await get(b)).toMatchObject({ deleted_at: NOW });
    expect(await get(c)).toMatchObject({ deleted_at: NOW });
  });

  describe('series are locked before occurrences', () => {
    /** Runs a command and returns the ids it locked, in order: items by id, projects as `project:<id>`. */
    const locksOf = (
      bench: ReturnType<typeof createMemoryBench>,
      command: AnyCommand,
      args: unknown,
    ) =>
      bench.transact(async (repo) => {
        const locked: string[] = [];
        const recording = {
          ...repo,
          get: (table: string, rowId: string, options?: { lock?: boolean }) => {
            if (options?.lock && table === 'items') locked.push(rowId);
            if (options?.lock && table === 'projects') locked.push(`project:${rowId}`);
            return repo.get(table, rowId, options);
          },
        };
        await executeCommand(command, args as never, {
          repo: recording,
          session: bench.session,
          now: new Date(NOW),
        });
        return locked;
      });

    test('completing an occurrence with its subtasks', async () => {
      const { bench, id, workspace, run, open } = await setUp();
      await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
      const [occurrence] = await open();
      const occurrenceId = occurrence!['id'] as string;
      await bench.transact((repo) =>
        repo.insert('items', {
          id: bench.newId(),
          workspace_id: workspace,
          parent_item_id: occurrenceId,
          type: 'task',
          status: 'todo',
          title: 'هات الفواتير',
          sort_key: 'a0',
        }),
      );
      const locked = await locksOf(bench, completeTask, { id: occurrenceId, subtasks: true });
      expect(locked.indexOf(id)).toBeGreaterThanOrEqual(0);
      expect(locked.indexOf(id)).toBeLessThan(locked.indexOf(occurrenceId));
    });

    test('moving a project with a series and its occurrence, whose id sorts first', async () => {
      const bench = createMemoryBench();
      const [from, to, project] = [bench.newId(), bench.newId(), bench.newId()];
      const key = '2026-12-21T07:00:00.000Z';
      // A series id after its occurrence's, so the order of the ids alone would lock the occurrence first.
      const series = 'ffffffff-0000-7000-8000-000000000001';
      expect(occurrenceItemId(bench.session.tenantId, series, key) < series).toBe(true);
      await bench.transact(async (repo) => {
        for (const workspace of [from, to]) {
          await repo.insert('workspaces', {
            id: workspace,
            name: workspace,
            kind: 'business',
            sort_key: 'a0',
          });
        }
        await repo.insert('projects', {
          id: project,
          workspace_id: from,
          name: 'المحل',
          sort_key: 'a0',
          created_by: { kind: 'system' },
        });
        await repo.insert('items', {
          id: series,
          workspace_id: from,
          project_id: project,
          type: 'task',
          status: 'todo',
          title: 'راجع الطلبات',
          sort_key: 'a0',
          due_at: key,
          due_precision: 'exact',
        });
      });
      await bench.transact((repo) =>
        executeCommand(
          setRecurrence,
          { id: series, rrule: 'FREQ=DAILY' },
          { repo, session: bench.session, now: new Date(NOW) },
        ),
      );
      const occurrence = occurrenceItemId(bench.session.tenantId, series, key);
      const locked = await locksOf(bench, moveProject, { id: project, workspace_id: to });
      expect(locked.indexOf(occurrence)).toBeGreaterThanOrEqual(0);
      expect(locked.indexOf(series)).toBeLessThan(locked.indexOf(occurrence));
    });

    test('lineages in the order of their roots, whichever series the command found first', async () => {
      const bench = createMemoryBench();
      const workspace = bench.newId();
      // L1's root sorts last and its split-off series first; L2's root sorts between them.
      const [root1, child1, root2] = [
        'ffffffff-0000-7000-8000-000000000001',
        '00000000-0000-7000-8000-00000000aaaa',
        '88888888-0000-7000-8000-000000000001',
      ];
      await bench.transact(async (repo) => {
        await repo.insert('workspaces', {
          id: workspace,
          name: 'w',
          kind: 'business',
          sort_key: 'a0',
        });
        const series = (id: string, more: Row = {}) =>
          repo.insert('items', {
            id,
            workspace_id: workspace,
            type: 'task',
            status: 'todo',
            title: 'x',
            sort_key: 'a0',
            due_at: '2026-12-21T07:00:00.000Z',
            due_precision: 'exact',
            rrule: 'FREQ=DAILY',
            ...more,
          });
        await series(root1);
        await series(child1, { split_from_id: root1 });
        await series(root2);
      });
      const locked: string[] = [];
      await bench.transact((repo) =>
        lockSeriesOf(
          {
            get: (table: string, rowId: string) => repo.get(table, rowId),
            lock: (table: string, rowId: string) => {
              locked.push(rowId);
              return repo.get(table, rowId, { lock: true });
            },
            find: (table: string, where: Where) => repo.find(table, where),
          } as never,
          [child1, root2],
        ),
      );
      expect(locked).toEqual([root2, root1, child1]);
    });

    test('a split and a made occurrence lock their project before the series', async () => {
      const bench = createMemoryBench();
      const [workspace, project, series] = [bench.newId(), bench.newId(), bench.newId()];
      await bench.transact(async (repo) => {
        await repo.insert('workspaces', {
          id: workspace,
          name: 'w',
          kind: 'business',
          sort_key: 'a0',
        });
        await repo.insert('projects', {
          id: project,
          workspace_id: workspace,
          name: 'المحل',
          sort_key: 'a0',
          created_by: { kind: 'system' },
        });
        await repo.insert('items', {
          id: series,
          workspace_id: workspace,
          project_id: project,
          type: 'event',
          title: 'اجتماع الموردين',
          sort_key: 'a0',
          start_at: '2026-12-22T14:00:00.000Z',
          end_at: '2026-12-22T15:30:00.000Z',
          rrule: 'FREQ=WEEKLY;BYDAY=TU',
        });
      });
      const first = (locked: string[]) => [
        locked.indexOf(`project:${project}`),
        locked.indexOf(series),
      ];
      const made = await locksOf(bench, materialize, {
        series_id: series,
        original_start: '2026-12-29T14:00:00.000Z',
      });
      const [projectAt, seriesAt] = first(made);
      expect(projectAt).toBeGreaterThanOrEqual(0);
      expect(projectAt).toBeLessThan(seriesAt!);
      const split = await locksOf(bench, splitSeries, {
        series_id: series,
        from: '2027-01-05T14:00:00.000Z',
        new_series_id: bench.newId(),
        patch: {},
      });
      const [splitProjectAt, splitSeriesAt] = first(split);
      expect(splitProjectAt).toBeGreaterThanOrEqual(0);
      expect(splitProjectAt).toBeLessThan(splitSeriesAt!);
    });
  });

  test('[F4.3] a series split off one whose split was undone stays deleted', async () => {
    const { bench, id, run, undo, refusal } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const [b, c] = [bench.newId(), bench.newId()];
    const first = await run(splitSeries, {
      series_id: id,
      from: '2026-12-23T07:00:00.000Z',
      new_series_id: b,
      patch: {},
    });
    await run(splitSeries, {
      series_id: b,
      from: '2026-12-25T07:00:00.000Z',
      new_series_id: c,
      patch: {},
    });
    await run(deleteItem, { id: c });
    await undo(first, splitSeries);
    expect(await refusal(run(restoreItem, { id: c }))).toBe('E_RECURRENCE split_overlap');
  });

  test('[F4.3-AC9] a refused undo of a split changes nothing', async () => {
    const { bench, id, run, undo, refusal } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const occurrence = (day: string) =>
      occurrenceItemId(bench.session.tenantId, id, `2026-12-${day}T07:00:00.000Z`);
    await run(completeTask, { id: occurrence('21') }, '2026-12-21T09:00:00.000Z');
    await run(completeTask, { id: occurrence('22') }, '2026-12-22T09:00:00.000Z');
    await run(overrideOccurrence, {
      series_id: id,
      original_start: '2026-12-24T07:00:00.000Z',
      patch: { cancelled: true },
    });
    const b = bench.newId();
    // The split moves the open occurrence of the 23rd and the skip of the 24th into B.
    const first = await run(splitSeries, {
      series_id: id,
      from: '2026-12-23T07:00:00.000Z',
      new_series_id: b,
      patch: { title: 'B' },
    });
    expect(await bench.transact((repo) => repo.get('items', occurrence('23')))).toMatchObject({
      series_id: b,
      title: 'B',
    });
    await run(splitSeries, {
      series_id: b,
      from: '2026-12-26T07:00:00.000Z',
      new_series_id: bench.newId(),
      patch: { title: 'C' },
    });
    const state = () =>
      bench.transact(async (repo) => ({
        items: await repo.find('items', {}),
        overrides: await repo.find('item_occurrence_overrides', {}),
      }));
    const before = await state();
    expect(await refusal(undo(first, splitSeries))).toBe('E_RECURRENCE split_later');
    expect(await state()).toEqual(before);
  });

  describe('restoring a split-off series', () => {
    const splitAt23 = async () => {
      const setup = await setUp();
      await setup.run(setRecurrence, { id: setup.id, rrule: 'FREQ=DAILY' });
      const b = setup.bench.newId();
      const changes = await setup.run(splitSeries, {
        series_id: setup.id,
        from: '2026-12-23T07:00:00.000Z',
        new_series_id: b,
        patch: {},
      });
      return { ...setup, b, changes };
    };

    test('comes back after a delete when no live series repeats on its days', async () => {
      const { id, b, run, refusal } = await splitAt23();
      await run(deleteItem, { id });
      await run(deleteItem, { id: b });
      // The undo of the delete, and the restore from the trash while A is still there.
      expect(await refusal(run(restoreItem, { id: b }))).toBe('no refusal');
      expect(await refusal(run(restoreItem, { id }))).toBe('no refusal');
    });

    test('the earlier series is refused once the series that continues it is back, in either order', async () => {
      const { id, b, run, undo, changes, refusal } = await splitAt23();
      await run(deleteItem, { id: b });
      await undo(changes, splitSeries);
      await run(deleteItem, { id });
      // B first: nothing before it is live. Then A, daily again, would repeat B's days.
      expect(await refusal(run(restoreItem, { id: b }))).toBe('no refusal');
      expect(await refusal(run(restoreItem, { id }))).toBe('E_RECURRENCE split_overlap');
    });

    test('a middle series is refused once the series that continues it is back', async () => {
      const { bench, b, run, undo, refusal } = await splitAt23();
      const c = bench.newId();
      const second = await run(splitSeries, {
        series_id: b,
        from: '2026-12-25T07:00:00.000Z',
        new_series_id: c,
        patch: {},
      });
      // C is deleted; B's split is undone (B daily again), and B deleted. C comes back: A ends before it.
      await run(deleteItem, { id: c });
      await undo(second, splitSeries);
      await run(deleteItem, { id: b });
      expect(await refusal(run(restoreItem, { id: c }))).toBe('no refusal');
      expect(await refusal(run(restoreItem, { id: b }))).toBe('E_RECURRENCE split_overlap');
    });

    test('is refused when the series it continues has its days again after an undone split', async () => {
      const { bench, id, b, run, undo, changes, refusal } = await splitAt23();
      // Another device deleted B; this one undoes the split, which gives A every day again.
      await run(deleteItem, { id: b });
      await undo(changes, splitSeries);
      expect(await bench.transact((repo) => repo.get('items', id))).toMatchObject({
        rrule: 'FREQ=DAILY',
      });
      expect(await refusal(run(restoreItem, { id: b }))).toBe('E_RECURRENCE split_overlap');
    });
  });

  test('[F4.3-AC9] undoing a split deletes the occurrence the split made, or deletes again the one it brought back', async () => {
    // Nothing open: the owner deleted the open occurrence of the 21st.
    const made = await setUp();
    await made.run(setRecurrence, { id: made.id, rrule: 'FREQ=DAILY' });
    const tenant = made.bench.session.tenantId;
    await made.run(deleteItem, {
      id: occurrenceItemId(tenant, made.id, '2026-12-21T07:00:00.000Z'),
    });
    const b = made.bench.newId();
    const changes = await made.run(splitSeries, {
      series_id: made.id,
      from: '2026-12-23T07:00:00.000Z',
      new_series_id: b,
      patch: {},
    });
    const madeId = occurrenceItemId(tenant, b, '2026-12-23T07:00:00.000Z');
    const get = (bench: typeof made.bench, rowId: string) =>
      bench.transact((repo) => repo.get('items', rowId));
    expect(await get(made.bench, madeId)).toMatchObject({ deleted_at: null, status: 'todo' });
    await made.undo(changes, splitSeries, '2026-12-19T11:00:00.000Z');
    expect(await get(made.bench, madeId)).toMatchObject({ deleted_at: '2026-12-19T11:00:00.000Z' });
    expect(await made.open()).toEqual([]);

    // The open occurrence of the 23rd was deleted: the split moves it and brings it back.
    const back = await setUp();
    await back.run(setRecurrence, { id: back.id, rrule: 'FREQ=DAILY' });
    const key = (day: string) => `2026-12-${day}T07:00:00.000Z`;
    const occurrence = (day: string) => occurrenceItemId(tenant, back.id, key(day));
    await back.run(completeTask, { id: occurrence('21') }, '2026-12-21T09:00:00.000Z');
    await back.run(completeTask, { id: occurrence('22') }, '2026-12-22T09:00:00.000Z');
    await back.run(deleteItem, { id: occurrence('23') }, '2026-12-22T10:00:00.000Z');
    const c = back.bench.newId();
    const split = await back.run(splitSeries, {
      series_id: back.id,
      from: key('23'),
      new_series_id: c,
      patch: {},
    });
    expect(await get(back.bench, occurrence('23'))).toMatchObject({
      series_id: c,
      deleted_at: null,
    });
    await back.undo(split, splitSeries, '2026-12-22T12:00:00.000Z');
    expect(await get(back.bench, occurrence('23'))).toMatchObject({
      series_id: back.id,
      deleted_at: '2026-12-22T10:00:00.000Z',
    });
  });

  test('[F4.3-AC9] undoing a split restores the fields of the split, though the new series was renamed since', async () => {
    const { bench, id, run, undo } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const key = (day: string) => `2026-12-${day}T07:00:00.000Z`;
    const occurrence = occurrenceItemId(bench.session.tenantId, id, key('21'));
    await run(completeTask, { id: occurrence }, '2026-12-21T09:00:00.000Z');
    const open = occurrenceItemId(bench.session.tenantId, id, key('22'));
    const b = bench.newId();
    const changes = await run(splitSeries, {
      series_id: id,
      from: key('22'),
      new_series_id: b,
      patch: { title: 'B' },
    });
    const get = (rowId: string) => bench.transact((repo) => repo.get('items', rowId));
    expect(await get(open)).toMatchObject({ series_id: b, title: 'B' });
    // Another device renames the new series; the moved occurrence keeps the split's title.
    await run(updateItem, { id: b, patch: { title: 'B2' } });
    await undo(changes, splitSeries);
    expect(await get(open)).toMatchObject({ series_id: id, title: 'راجع الطلبات' });
  });

  test('a made occurrence is deleted again no earlier than it existed and no later than now', async () => {
    const { bench, id, run } = await setUp();
    await run(setRecurrence, { id, rrule: 'FREQ=DAILY' });
    const tenant = bench.session.tenantId;
    await run(deleteItem, { id: occurrenceItemId(tenant, id, '2026-12-21T07:00:00.000Z') });
    const b = bench.newId();
    await run(splitSeries, {
      series_id: id,
      from: '2026-12-23T07:00:00.000Z',
      new_series_id: b,
      patch: {},
    });
    const made = occurrenceItemId(tenant, b, '2026-12-23T07:00:00.000Z');
    const deletedAt = async () =>
      (await bench.transact((repo) => repo.get('items', made)))?.['deleted_at'] as string;
    await run(joinSeries, { made: { id: made, deleted_at: '0001-01-01T00:00:00.000Z' } });
    const at = await deletedAt();
    expect(at > '2026-01-01').toBe(true);
    expect(at <= NOW).toBe(true);
    await run(restoreItem, { id: made });
    await run(joinSeries, { made: { id: made, deleted_at: '2030-01-01T00:00:00.000Z' } });
    expect(await deletedAt()).toBe(NOW);
  });
});
