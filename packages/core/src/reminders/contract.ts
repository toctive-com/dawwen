// SPDX-License-Identifier: AGPL-3.0-only
// The contract of the reminder commands (T4.3-03): their runs for COMMAND_RUNS, and the cases of an undo and of a
// recompute. `commands/contract.ts` takes both, so that every Repo runs them: the memory one, SQLite on devices and
// Postgres. The bench's owner is in Africa/Cairo with the default `brief_time` 08:00.
import type { AnyCommand, Change, Session } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand, isSame } from '../commands/execute.js';
import { resolveUpload } from '../commands/registry.js';
import type { Json, Repo, Row } from '../commands/repo.js';
import { updateSettings } from '../settings/update.js';
import { cancelReminder, createReminder, snoozeReminder, updateReminder } from './commands.js';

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

/** Fixed ids, because the runs are recorded for old clients. */
const ID = (n: number) => `01900000-0000-7000-8000-00000000d0${n.toString(16).padStart(2, '0')}`;
/** Due Monday 21 December 2026, 17:00 in Cairo. */
const DUE_AT = '2026-12-21T15:00:00.000Z';

/** The item of the runs of one command: its own workspace and item, as one database may hold all the runs. */
const ITEM = (k: number) => ID(0x90 + k);

const givenPlace = (k: number): GivenRun[] => [
  {
    name: 'holds a workspace',
    given: 'workspaces',
    row: { id: ID(0x80 + k), name: `Reminders ${ID(0x80 + k)}`, kind: 'business', sort_key: 'r0' },
  },
  {
    name: 'holds an item due at 17:00',
    given: 'items',
    row: {
      id: ITEM(k),
      workspace_id: ID(0x80 + k),
      type: 'task',
      status: 'todo',
      title: 'ابعت عرض السعر',
      sort_key: 'a0',
      due_at: DUE_AT,
      due_precision: 'exact',
    },
  },
];

/** A reminder at 16:00 Cairo on the due day of the item of `k`, as the server synced it down. */
const givenReminder = (k: number, n: number): GivenRun => ({
  name: 'holds a reminder',
  given: 'reminders',
  row: {
    id: ID(n),
    item_id: ITEM(k),
    rule: 'absolute',
    fire_at: '2026-12-21T14:00:00.000Z',
    status: 'scheduled',
  },
});

const created = (row: Row): Row => ({
  item_id: ITEM(1),
  offset_min: null,
  anchor: null,
  channel_pref: [],
  status: 'scheduled',
  snoozed_until: null,
  ...row,
});

/** For every reminder command: what it must change, given the `now` of the runs (19 December 2026). */
export const reminderRuns = (): Readonly<Record<string, readonly Run[]>> => ({
  'reminder.create': [
    ...givenPlace(1),
    {
      name: '15 minutes before the due time',
      args: { id: ID(0x10), item_id: ITEM(1), rule: 'relative_to_due', offset_min: 15 },
      after: [
        created({ rule: 'relative_to_due', offset_min: 15, fire_at: '2026-12-21T14:45:00.000Z' }),
      ],
    },
    {
      name: 'after Maghrib on the due day, by push only',
      args: {
        id: ID(0x11),
        item_id: ITEM(1),
        rule: 'prayer_anchor',
        anchor: 'maghrib',
        offset_min: 15,
        channel_pref: ['push'],
      },
      // Maghrib in Cairo on 21 December 2026 is 16:59.
      after: [
        created({
          rule: 'prayer_anchor',
          anchor: 'maghrib',
          offset_min: 15,
          channel_pref: ['push'],
          fire_at: '2026-12-21T15:14:00.000Z',
        }),
      ],
    },
    {
      name: 'at a moment',
      args: {
        id: ID(0x12),
        item_id: ITEM(1),
        rule: 'absolute',
        fire_at: '2026-12-20T09:30:00+02:00',
      },
      after: [created({ rule: 'absolute', fire_at: '2026-12-20T07:30:00.000Z' })],
    },
    {
      name: 'refuses an absolute one without a time',
      args: { id: ID(0x13), item_id: ITEM(1), rule: 'absolute' },
    },
    {
      name: 'refuses a prayer on a relative one',
      args: { id: ID(0x13), item_id: ITEM(1), rule: 'relative_to_due', anchor: 'asr' },
    },
    {
      name: 'refuses an anchor half a day and more away',
      args: {
        id: ID(0x13),
        item_id: ITEM(1),
        rule: 'prayer_anchor',
        anchor: 'asr',
        offset_min: 721,
      },
    },
    {
      name: 'refuses a channel twice',
      args: {
        id: ID(0x13),
        item_id: ITEM(1),
        rule: 'relative_to_due',
        channel_pref: ['push', 'push'],
      },
    },
  ],
  'reminder.update': [
    ...givenPlace(2),
    givenReminder(2, 0x20),
    {
      name: 'from 16:00 to half an hour before the due time',
      args: { id: ID(0x20), patch: { rule: 'relative_to_due', offset_min: 30 } },
      after: [{ rule: 'relative_to_due', offset_min: 30, fire_at: '2026-12-21T14:30:00.000Z' }],
    },
    {
      name: 'changes nothing the second time',
      args: { id: ID(0x20), patch: { offset_min: 30 } },
      after: [],
    },
    { name: 'refuses an empty patch', args: { id: ID(0x20), patch: {} } },
    { name: 'refuses a status', args: { id: ID(0x20), patch: { status: 'fired' } } },
  ],
  'reminder.snooze': [
    ...givenPlace(3),
    givenReminder(3, 0x30),
    {
      name: 'until a moment',
      args: { id: ID(0x30), until: '2026-12-21T14:10:00.000Z' },
      after: [{ status: 'snoozed', snoozed_until: '2026-12-21T14:10:00.000Z' }],
    },
    {
      name: 'changes nothing the second time',
      args: { id: ID(0x30), until: '2026-12-21T16:10:00+02:00' },
      after: [],
    },
    { name: 'refuses no moment', args: { id: ID(0x30) } },
  ],
  'reminder.unsnooze': [
    ...givenPlace(4),
    givenReminder(4, 0x40),
    {
      name: 'snoozed first',
      command: 'reminder.snooze',
      args: { id: ID(0x40), until: '2026-12-21T14:10:00.000Z' },
      after: [{ status: 'snoozed', snoozed_until: '2026-12-21T14:10:00.000Z' }],
    },
    {
      name: 'waits for its own time again',
      args: { id: ID(0x40) },
      after: [{ status: 'scheduled', snoozed_until: null }],
    },
    { name: 'changes nothing the second time', args: { id: ID(0x40) }, after: [] },
    { name: 'refuses an id that is no uuid', args: { id: 'nope' } },
  ],
  'reminder.cancel': [
    ...givenPlace(5),
    givenReminder(5, 0x50),
    { name: 'cancels it', args: { id: ID(0x50) }, after: [{ status: 'cancelled' }] },
    { name: 'changes nothing the second time', args: { id: ID(0x50) }, after: [] },
    { name: 'refuses no id', args: {} },
  ],
  'reminder.restore': [
    ...givenPlace(6),
    givenReminder(6, 0x60),
    {
      name: 'cancelled first',
      command: 'reminder.cancel',
      args: { id: ID(0x60) },
      after: [{ status: 'cancelled' }],
    },
    { name: 'waits again', args: { id: ID(0x60) }, after: [{ status: 'scheduled' }] },
    { name: 'changes nothing the second time', args: { id: ID(0x60) }, after: [] },
    { name: 'refuses a list', args: { id: [ID(0x60)] } },
  ],
});

const moment = '2026-12-19T10:00:00.000Z';

function check(actual: unknown, expected: unknown, what: string) {
  if (isSame(actual as Json, expected as Json)) return;
  throw new Error(`${what}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`);
}

const run = (bench: ContractBench, command: AnyCommand, args: Json) =>
  bench.transact((repo) =>
    executeCommand(command, args, { repo, session: bench.session, now: new Date(moment) }),
  );

/** Undoes as the undo engine does (02 §5.4): backwards, each inverse checked like an upload. */
async function undo(bench: ContractBench, command: AnyCommand, changes: readonly Change[]) {
  for (const change of [...changes].reverse()) {
    const inverse = command.invert?.(change);
    if (inverse === null) continue;
    if (!inverse) throw new Error(`${command.name} cannot undo a change of ${change.entity_type}`);
    const resolved = resolveUpload(inverse, {});
    await run(bench, resolved.command, resolved.args);
  }
}

const stateOf = (bench: ContractBench, id: string) =>
  bench.transact(async (repo) => {
    const row: Row = (await repo.get('reminders', id)) ?? {};
    return {
      fire_at: row['fire_at'] ?? null,
      status: row['status'] ?? null,
      snoozed_until: row['snoozed_until'] ?? null,
    };
  });

/** A workspace and an item with the given due, as the server synced them down. */
async function itemDue(bench: ContractBench, due: Row) {
  const [workspace, item] = [bench.newId(), bench.newId()];
  await bench.transact(async (repo) => {
    await repo.insert('workspaces', {
      id: workspace,
      name: `Reminders ${workspace}`,
      kind: 'business',
      sort_key: 'r1',
    });
    await repo.insert('items', {
      id: item,
      workspace_id: workspace,
      type: 'task',
      status: 'todo',
      title: 'كلم المورد',
      sort_key: 'a0',
      ...due,
    });
  });
  return item;
}

async function refusedWith(work: () => Promise<unknown>, code: string) {
  const error = await work().then(
    () => undefined,
    (reason: unknown) => reason,
  );
  check(error instanceof CommandError ? error.code : 'no CommandError', code, 'error');
}

export const reminderCases = (): ContractCase[] => [
  {
    name: '[F4.3] create, update, snooze and cancel undo back to the reminder before them',
    run: async (bench) => {
      const item = await itemDue(bench, { due_at: DUE_AT, due_precision: 'exact' });
      const id = bench.newId();
      const create = await run(bench, createReminder, {
        id,
        item_id: item,
        rule: 'relative_to_due',
        offset_min: 15,
      });
      const first = await stateOf(bench, id);
      check(
        first,
        { fire_at: '2026-12-21T14:45:00.000Z', status: 'scheduled', snoozed_until: null },
        'created',
      );
      for (const [command, args] of [
        [
          updateReminder,
          {
            id,
            patch: { rule: 'absolute', offset_min: null, fire_at: '2026-12-21T06:00:00.000Z' },
          },
        ],
        [snoozeReminder, { id, until: '2026-12-21T07:00:00.000Z' }],
        [snoozeReminder, { id, until: '2026-12-21T08:00:00.000Z' }],
        [cancelReminder, { id }],
      ] as const) {
        const before = await stateOf(bench, id);
        const changes = await run(bench, command, args);
        check(changes.length, 1, `${command.name} changes the reminder`);
        await undo(bench, command, changes);
        check(await stateOf(bench, id), before, `the undo of ${command.name}`);
        // Redo, so that the next step starts from it.
        await run(bench, command, args);
      }
      await undo(bench, createReminder, create);
      check((await stateOf(bench, id)).status, 'cancelled', 'the undo of the create');
    },
  },
  {
    name: '[F4.3] the undo of a snooze or an edit of a fired reminder leaves it fired, never waiting with a passed time',
    run: async (bench) => {
      const item = await itemDue(bench, { due_at: DUE_AT, due_precision: 'exact' });
      for (const [command, args] of [
        [snoozeReminder, { until: '2026-12-19T10:10:00.000Z' }],
        [updateReminder, { patch: { fire_at: '2026-12-21T06:00:00.000Z' } }],
      ] as const) {
        const id = bench.newId();
        await run(bench, createReminder, {
          id,
          item_id: item,
          rule: 'absolute',
          fire_at: '2026-12-19T09:00:00.000Z',
        });
        // The server fired it at 09:00 (T4.3-05).
        await bench.transact((repo) => repo.update('reminders', id, { status: 'fired' }));
        const changes = await run(bench, command, { id, ...args });
        check((await stateOf(bench, id)).status === 'fired', false, `${command.name} wakes it`);
        await undo(bench, command, changes);
        check(
          await stateOf(bench, id),
          { fire_at: '2026-12-19T09:00:00.000Z', status: 'fired', snoozed_until: null },
          `the undo of ${command.name}`,
        );
      }
    },
  },
  {
    name: '[F4.3] a reminder relative to the due needs a due, and a second create of one id makes no second reminder',
    run: async (bench) => {
      const item = await itemDue(bench, {});
      await refusedWith(
        () =>
          run(bench, createReminder, { id: bench.newId(), item_id: item, rule: 'relative_to_due' }),
        'E_REMINDER_NO_DUE',
      );
      const id = bench.newId();
      const args = { id, item_id: item, rule: 'absolute', fire_at: '2026-12-22T06:00:00.000Z' };
      await run(bench, createReminder, args);
      await refusedWith(() => run(bench, createReminder, args), 'E_ALREADY_EXISTS');
      await refusedWith(
        () => run(bench, createReminder, { ...args, id: bench.newId(), item_id: bench.newId() }),
        'E_NOT_FOUND',
      );
    },
  },
  {
    name: '[F4.3] a day-precision deadline reminds at brief_time, and a zone change keeps wall clocks',
    run: async (bench) => {
      const item = await itemDue(bench, { due_date: '2026-12-21', due_precision: 'day' });
      const [morning, clock] = [bench.newId(), bench.newId()];
      await run(bench, createReminder, { id: morning, item_id: item, rule: 'relative_to_due' });
      // 08:00 in Cairo (UTC+2).
      check((await stateOf(bench, morning)).fire_at, '2026-12-21T06:00:00.000Z', 'brief_time');
      await run(bench, createReminder, {
        id: clock,
        item_id: item,
        rule: 'absolute',
        fire_at: '2026-12-21T16:00:00.000Z',
      });
      // The owner travels to Dubai (UTC+4) and keeps the times of the new place (Behavior 10).
      await run(bench, updateSettings, { group: 'general', patch: { timezone: 'Asia/Dubai' } });
      check(
        (await stateOf(bench, morning)).fire_at,
        '2026-12-21T04:00:00.000Z',
        'brief_time in Dubai',
      );
      check((await stateOf(bench, clock)).fire_at, '2026-12-21T14:00:00.000Z', '18:00 in Dubai');
      // Back in Cairo.
      await run(bench, updateSettings, { group: 'general', patch: { timezone: 'Africa/Cairo' } });
      check((await stateOf(bench, clock)).fire_at, '2026-12-21T16:00:00.000Z', '18:00 in Cairo');
      // A new brief_time moves the morning reminder, not the other one.
      await run(bench, updateSettings, { group: 'planning_prefs', patch: { brief_time: '09:30' } });
      check(
        (await stateOf(bench, morning)).fire_at,
        '2026-12-21T07:30:00.000Z',
        'the new brief_time',
      );
      check((await stateOf(bench, clock)).fire_at, '2026-12-21T16:00:00.000Z', 'the clock one');
      await run(bench, updateSettings, { group: 'planning_prefs', patch: { brief_time: '08:00' } });
    },
  },
];
