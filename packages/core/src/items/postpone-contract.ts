// SPDX-License-Identifier: AGPL-3.0-only
// The contract of postponing (T5.3-01): the runs of `items.postpone` and of the two commands of its undo, for
// COMMAND_RUNS, and the cases of a counted postpone, its undo and two devices. `commands/contract.ts` takes both, so
// that every Repo runs them: the memory one, SQLite on devices and Postgres.
import type { AnyCommand, Change, Session } from '../commands/define.js';
import { executeCommand, isSame } from '../commands/execute.js';
import { resolveUpload } from '../commands/registry.js';
import type { Json, Repo, Row } from '../commands/repo.js';
import { deterministicId } from '../ids.js';
import { postponeItem } from './postpone.js';

// The shapes of `commands/contract.ts` that this file needs, written out: that file imports this one.
interface ContractBench {
  session: Session;
  newId: () => string;
  transact: <T>(work: (repo: Repo) => Promise<T>) => Promise<T>;
}
interface ContractCase {
  name: string;
  run: (bench: ContractBench) => Promise<void>;
}
interface GivenRun {
  name: string;
  given: string;
  row: Row & { id: string };
}
type Run = GivenRun | { name: string; command?: string; args: Json; after?: Row[] };

/** Fixed ids, because the runs are recorded for old clients. One workspace per command, so the runs do not meet. */
const IDS = {
  postponeWorkspace: '01900000-0000-7000-8000-00000000ca01',
  due: '01900000-0000-7000-8000-00000000ca02',
  dayless: '01900000-0000-7000-8000-00000000ca03',
  counted: '01900000-0000-7000-8000-00000000ca04',
  secondDevice: '01900000-0000-7000-8000-00000000ca05',
  notCounted: '01900000-0000-7000-8000-00000000ca06',
  datesWorkspace: '01900000-0000-7000-8000-00000000ca07',
  dated: '01900000-0000-7000-8000-00000000ca08',
  removeWorkspace: '01900000-0000-7000-8000-00000000ca09',
  removed: '01900000-0000-7000-8000-00000000ca0a',
  postponement: '01900000-0000-7000-8000-00000000ca0b',
};
const earlier = '2026-12-18T08:00:00.000Z';
const ZONE = 'Africa/Cairo';

const givenWorkspace = (id: string): GivenRun => ({
  name: 'holds a workspace',
  given: 'workspaces',
  row: { id, name: `Postpone ${id}`, kind: 'business', sort_key: 'e0' },
});
const givenTask = (workspaceId: string, id: string, item: Row = {}): GivenRun => ({
  name: 'holds a task',
  given: 'items',
  row: {
    id,
    workspace_id: workspaceId,
    type: 'task',
    status: 'todo',
    title: 'ابعت عرض السعر',
    sort_key: 'a0',
    ...item,
  },
});

const postpone = (id: string, to_date: string, postponement_id: string, more: Row = {}) => ({
  id,
  to_date,
  source: 'ui',
  postponement_id,
  zone: ZONE,
  ...more,
});

export const postponeRuns = (moment: string): Readonly<Record<string, readonly Run[]>> => ({
  'items.postpone': [
    givenWorkspace(IDS.postponeWorkspace),
    givenTask(IDS.postponeWorkspace, IDS.due, { due_date: '2026-12-20', due_precision: 'day' }),
    givenTask(IDS.postponeWorkspace, IDS.dayless),
    {
      name: 'pushes a due date later, which counts',
      args: postpone(IDS.due, '2026-12-22', IDS.counted),
      after: [
        { due_date: '2026-12-22' },
        {
          item_id: IDS.due,
          from_date: '2026-12-20',
          to_date: '2026-12-22',
          source: 'ui',
          at: moment,
        },
      ],
    },
    {
      name: 'counts the postpone of a second device from the same day, which finds it moved already',
      args: postpone(IDS.due, '2026-12-22', IDS.secondDevice, { from_date: '2026-12-20' }),
      after: [
        {
          item_id: IDS.due,
          from_date: '2026-12-20',
          to_date: '2026-12-22',
          source: 'ui',
          at: moment,
        },
      ],
    },
    {
      name: 'moves it earlier without a postponement',
      args: postpone(IDS.due, '2026-12-21', IDS.notCounted),
      after: [{ due_date: '2026-12-21' }],
    },
    {
      name: 'changes nothing on the day it is on',
      args: postpone(IDS.due, '2026-12-21', IDS.notCounted),
      after: [],
    },
    {
      name: 'gives an item without a day one, which does not count',
      args: postpone(IDS.dayless, '2026-12-22', IDS.notCounted),
      after: [{ scheduled_for: '2026-12-22' }],
    },
    {
      name: 'refuses a day that does not exist',
      args: postpone(IDS.due, '2026-02-30', IDS.notCounted),
    },
    {
      name: 'refuses an unknown zone',
      args: postpone(IDS.due, '2026-12-23', IDS.notCounted, { zone: 'Mars/Olympus' }),
    },
    {
      name: 'refuses the source of a plan, which comes with F5.1',
      args: postpone(IDS.due, '2026-12-23', IDS.notCounted, { source: 'plan' }),
    },
    {
      name: 'refuses a source the command does not know',
      args: postpone(IDS.due, '2026-12-23', IDS.notCounted, { source: 'calendar' }),
    },
  ],
  'items.setDates': [
    givenWorkspace(IDS.datesWorkspace),
    givenTask(IDS.datesWorkspace, IDS.dated, { scheduled_for: '2026-12-22' }),
    {
      name: 'sets the days back',
      args: {
        id: IDS.dated,
        patch: {
          scheduled_for: '2026-12-20',
          due_at: '2026-12-20T13:00:00+02:00',
          due_precision: 'exact',
        },
      },
      after: [
        { scheduled_for: '2026-12-20', due_at: '2026-12-20T11:00:00.000Z', due_precision: 'exact' },
      ],
    },
    {
      name: 'changes nothing the second time',
      args: { id: IDS.dated, patch: { scheduled_for: '2026-12-20' } },
      after: [],
    },
    {
      name: 'refuses a due date without its precision',
      args: { id: IDS.dated, patch: { due_precision: null } },
    },
    {
      name: 'refuses an end before the start',
      args: {
        id: IDS.dated,
        patch: { start_at: '2026-12-20T12:00:00.000Z', end_at: '2026-12-20T11:00:00.000Z' },
      },
    },
    { name: 'refuses an empty patch', args: { id: IDS.dated, patch: {} } },
    {
      name: 'refuses a server column',
      args: { id: IDS.dated, patch: { postponed_count: 0 } },
    },
  ],
  'items.removePostponement': [
    givenWorkspace(IDS.removeWorkspace),
    givenTask(IDS.removeWorkspace, IDS.removed, { due_date: '2026-12-22', due_precision: 'day' }),
    {
      name: 'holds a postponement',
      given: 'item_postponements',
      row: {
        id: IDS.postponement,
        item_id: IDS.removed,
        from_date: '2026-12-20',
        to_date: '2026-12-22',
        source: 'ui',
        at: earlier,
      },
    },
    { name: 'tombstones it', args: { id: IDS.postponement }, after: [{ deleted_at: moment }] },
    { name: 'keeps the first moment', args: { id: IDS.postponement }, after: [] },
  ],
});

function check(actual: Json | undefined, expected: Json, what: string) {
  if (actual === undefined || !isSame(actual, expected)) {
    throw new Error(`${what}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`);
  }
}

const runAs = (bench: ContractBench, command: AnyCommand, args: Json) =>
  bench.transact((repo) =>
    executeCommand(command, args, { repo, session: bench.session, now: new Date() }),
  );

/** Undoes a group as the undo engine does (02 §5.4): backwards, each inverse checked like an upload. */
async function undo(bench: ContractBench, command: AnyCommand, changes: readonly Change[]) {
  for (const change of [...changes].reverse()) {
    const inverse = command.invert?.(change);
    if (!inverse) throw new Error(`${command.name} cannot undo a change of ${change.entity_type}`);
    const resolved = resolveUpload(inverse, {});
    await runAs(bench, resolved.command, resolved.args);
  }
}

/** A workspace and a task in it, and a lock of its `scheduled_for` when `locked`. */
async function task(bench: ContractBench, item: Row, locked = false): Promise<string> {
  const [workspace, id] = [bench.newId(), bench.newId()];
  await bench.transact(async (repo) => {
    await repo.insert('workspaces', {
      id: workspace,
      name: `Postpone ${workspace}`,
      kind: 'business',
      sort_key: 'e0',
    });
    await repo.insert('items', {
      id,
      workspace_id: workspace,
      type: 'task',
      status: 'todo',
      title: 'ابعت عرض السعر',
      sort_key: 'a0',
      ...item,
    });
    if (locked) {
      await repo.insert('item_field_locks', {
        id: deterministicId(bench.session.tenantId, 'item_field_locks', id, 'scheduled_for'),
        item_id: id,
        field: 'scheduled_for',
        locked_at: earlier,
      });
    }
  });
  return id;
}

/** The days of an item, its cached count and its live postponements. */
const stateOf = (bench: ContractBench, item_id: string) =>
  bench.transact(async (repo) => {
    const row = await repo.get('items', item_id);
    const rows = await repo.find('item_postponements', { item_id, deleted_at: null });
    const state: Row = {
      scheduled_for: row?.['scheduled_for'] ?? null,
      due_at: row?.['due_at'] ?? null,
      due_date: row?.['due_date'] ?? null,
      due_precision: row?.['due_precision'] ?? null,
      start_at: row?.['start_at'] ?? null,
      end_at: row?.['end_at'] ?? null,
      postponed_count: row?.['postponed_count'] ?? null,
      rows: rows.map(({ from_date, to_date, source }) => ({
        from_date: from_date ?? null,
        to_date: to_date ?? null,
        source: source ?? null,
      })),
    };
    return state;
  });

const args = (id: string, to_date: string, bench: ContractBench, more: Row = {}) =>
  postpone(id, to_date, bench.newId(), more);

export const postponeCases = (): ContractCase[] => [
  {
    name: '[F4.5-AC8] a locked scheduled_for moved later counts once, and one undo restores the day and tombstones the row',
    run: async (bench) => {
      // Thursday 2027-01-14, postponed to Sunday 01-17 (Fri+Sat off), as the owner chose it.
      const id = await task(bench, { scheduled_for: '2027-01-14' }, true);
      const before = await stateOf(bench, id);
      const changes = await runAs(bench, postponeItem, args(id, '2027-01-17', bench));
      check(
        await stateOf(bench, id),
        {
          ...before,
          scheduled_for: '2027-01-17',
          rows: [{ from_date: '2027-01-14', to_date: '2027-01-17', source: 'ui' }],
        },
        'after the postpone',
      );
      // [F4.5-AC10] no command writes the cache: the server recounts it from the rows.
      check(
        changes
          .flatMap(({ after }) => Object.keys(after))
          .filter((key) => key.startsWith('postponed') || key === 'last_postponed_at'),
        [],
        'cache columns written',
      );
      await undo(bench, postponeItem, changes);
      check(await stateOf(bench, id), before, 'after the undo');
      const [row] = await bench.transact((repo) =>
        repo.find('item_postponements', { item_id: id }),
      );
      check(typeof row?.['deleted_at'], 'string', 'the tombstone');
    },
  },
  {
    name: '[F4.5-AC10] an unlocked scheduled_for, or one unlocked again, moves without a row',
    run: async (bench) => {
      const id = await task(bench, { scheduled_for: '2027-01-14' });
      await runAs(bench, postponeItem, args(id, '2027-01-17', bench));
      check((await stateOf(bench, id))['rows'], [], 'rows of a free day');
      const unlocked = await task(bench, { scheduled_for: '2027-01-14' }, true);
      await bench.transact((repo) =>
        repo.update(
          'item_field_locks',
          deterministicId(bench.session.tenantId, 'item_field_locks', unlocked, 'scheduled_for'),
          { unlocked_at: earlier },
        ),
      );
      await runAs(bench, postponeItem, args(unlocked, '2027-01-17', bench));
      check((await stateOf(bench, unlocked))['rows'], [], 'rows of an unlocked day');
    },
  },
  {
    name: '[F5.4-AC5] a due date moved earlier inserts no row; an exact due time keeps its clock on the new day',
    run: async (bench) => {
      const id = await task(bench, { due_at: '2027-01-14T11:30:00.000Z', due_precision: 'exact' });
      await runAs(bench, postponeItem, args(id, '2027-01-12', bench));
      check(
        await stateOf(bench, id),
        {
          scheduled_for: null,
          due_at: '2027-01-12T11:30:00.000Z',
          due_date: null,
          due_precision: 'exact',
          start_at: null,
          end_at: null,
          postponed_count: 0,
          rows: [],
        },
        'moved earlier',
      );
      await runAs(bench, postponeItem, args(id, '2027-01-17', bench));
      check(
        (await stateOf(bench, id))['rows'],
        [{ from_date: '2027-01-12', to_date: '2027-01-17', source: 'ui' }],
        'moved later',
      );
      // A due time that is not exact becomes the day.
      const week = await task(bench, { due_at: '2027-01-15T21:59:00.000Z', due_precision: 'week' });
      await runAs(bench, postponeItem, args(week, '2027-01-17', bench, { source: 'close_day' }));
      check(
        await stateOf(bench, week),
        {
          scheduled_for: null,
          due_at: null,
          due_date: '2027-01-17',
          due_precision: 'day',
          start_at: null,
          end_at: null,
          postponed_count: 0,
          rows: [{ from_date: '2027-01-15', to_date: '2027-01-17', source: 'close_day' }],
        },
        'a week becomes the day',
      );
    },
  },
  {
    name: '[F4.5-AC10] two devices that postpone the same item offline from the same day make two rows',
    run: async (bench) => {
      const id = await task(bench, { due_date: '2027-01-14', due_precision: 'day' });
      for (let device = 0; device < 2; device += 1) {
        await runAs(
          bench,
          postponeItem,
          args(id, '2027-01-17', bench, { from_date: '2027-01-14', source: 'agent' }),
        );
      }
      const { rows, due_date } = await stateOf(bench, id);
      check(due_date ?? null, '2027-01-17', 'due date');
      check(
        rows ?? null,
        [0, 1].map(() => ({ from_date: '2027-01-14', to_date: '2027-01-17', source: 'agent' })),
        'rows',
      );
    },
  },
  {
    name: '[F4.5] an event moves its start and end by whole days on its clock, without a row; done and deleted items stay',
    run: async (bench) => {
      const event = await task(bench, {
        type: 'event',
        status: null,
        start_at: '2027-01-14T08:00:00.000Z',
        end_at: '2027-01-14T09:30:00.000Z',
      });
      const changes = await runAs(bench, postponeItem, args(event, '2027-01-17', bench));
      check(
        await stateOf(bench, event),
        {
          scheduled_for: null,
          due_at: null,
          due_date: null,
          due_precision: null,
          start_at: '2027-01-17T08:00:00.000Z',
          end_at: '2027-01-17T09:30:00.000Z',
          postponed_count: 0,
          rows: [],
        },
        'the event',
      );
      await undo(bench, postponeItem, changes);
      check(
        (await stateOf(bench, event))['start_at'],
        '2027-01-14T08:00:00.000Z',
        'the undo of the event',
      );
      const done = await task(bench, {
        status: 'done',
        completed_at: earlier,
        scheduled_for: '2027-01-14',
      });
      const unchanged = await runAs(bench, postponeItem, args(done, '2027-01-17', bench));
      check(unchanged.length, 0, 'a done item');
      const deleted = await task(bench, { deleted_at: earlier });
      const refused = await runAs(bench, postponeItem, args(deleted, '2027-01-17', bench)).then(
        () => 'applied',
        (error: unknown) => (error as { code?: string }).code ?? 'error',
      );
      check(refused, 'E_NOT_FOUND', 'a deleted item');
    },
  },
];
