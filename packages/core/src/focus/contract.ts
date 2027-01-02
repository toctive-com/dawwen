// SPDX-License-Identifier: AGPL-3.0-only
// The contract of the timer commands (T5.7-02): their runs for COMMAND_RUNS, and the cases of a session's clock that
// every Repo must agree on (the memory one, SQLite on devices and Postgres). Each block of runs makes its own workspace
// and starts and stops its own session, because a Repo may run the blocks alone or one after the other: a block never
// leaves a session open for the next one's `timer.start` to end. Runs share one moment, so they log no time; the cases
// move `issuedAt` to log real stretches.
import type { AnyCommand, Session } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand, isSame } from '../commands/execute.js';
import type { Json, Repo, Row } from '../commands/repo.js';
import {
  continueTimer,
  expireTimer,
  pauseTimer,
  resumeTimer,
  startTimer,
  stopTimer,
} from './commands.js';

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

/** The device that runs the contract (`CommandContext.deviceId`). A Postgres bench holds a `devices` row of each. */
export const CONTRACT_DEVICE_ID = '01900000-0000-7000-8000-00000000de01';
/** A second device of the same user, for the cases of two devices. */
export const CONTRACT_OTHER_DEVICE_ID = '01900000-0000-7000-8000-00000000de02';

/** Fixed ids, because the runs are recorded for old clients. */
const ID = (n: number) => `01900000-0000-7000-8000-00000000f0${n.toString(16).padStart(2, '0')}`;

const MINUTE = 60_000;
const plus = (moment: string, minutes: number) =>
  new Date(Date.parse(moment) + minutes * MINUTE).toISOString();

const givenWorkspace = (id: string): GivenRun => ({
  name: 'holds a workspace',
  given: 'workspaces',
  row: { id, name: `Focus ${id}`, kind: 'business', sort_key: 'f0' },
});

const givenItem = (workspaceId: string, id: string): GivenRun => ({
  name: 'holds a task',
  given: 'items',
  row: {
    id,
    workspace_id: workspaceId,
    title: 'جهّز عرض الأسعار',
    type: 'task',
    status: 'todo',
    sort_key: 'f0',
  },
});

/** What `timer.start` inserts for a timer on `workspace` at `moment`. */
const started = (moment: string, workspace: string, fields: Row = {}): Row => ({
  item_id: null,
  workspace_id: workspace,
  device_id: CONTRACT_DEVICE_ID,
  mode: 'timer',
  started_at: moment,
  planned_end_at: null,
  next_step: null,
  state: 'active',
  ...fields,
});

const startRun = (id: string, workspace: string, moment: string, minutes: number | null) => ({
  name: 'starts a timer on the workspace',
  command: 'timer.start',
  args: { id, mode: 'timer', workspace_id: workspace, minutes },
  after: [
    started(moment, workspace, { planned_end_at: minutes === null ? null : plus(moment, minutes) }),
  ],
});

const stopRun = (id: string, moment: string, fields: Row = {}) => ({
  name: 'stops it, so that no session stays open',
  command: 'timer.stop',
  args: { id, outcome: 'done' },
  after: [{ state: 'ended', ended_at: moment, outcome: 'done', ...fields }],
});

/** For the timer commands: what they must change, given the `now` of the runs. */
export const focusRuns = (moment: string): Readonly<Record<string, readonly Run[]>> => ({
  'timer.start': [
    givenWorkspace(ID(1)),
    givenItem(ID(1), ID(2)),
    {
      name: 'starts a 50-minute focus session on a task, in its workspace',
      args: { id: ID(3), mode: 'focus', item_id: ID(2), minutes: 50 },
      after: [
        started(moment, ID(1), {
          item_id: ID(2),
          mode: 'focus',
          planned_end_at: plus(moment, 50),
        }),
      ],
    },
    {
      name: 'ends the open session at the new start: one open session per user',
      args: { id: ID(4), mode: 'timer', workspace_id: ID(1), minutes: null, next_step: 'الفواتير' },
      after: [
        { state: 'ended', ended_at: moment },
        started(moment, ID(1), { next_step: 'الفواتير' }),
      ],
    },
    {
      name: 'refuses an item and a workspace',
      args: { id: ID(5), mode: 'focus', item_id: ID(2), workspace_id: ID(1), minutes: 25 },
    },
    { name: 'refuses neither', args: { id: ID(5), mode: 'timer', minutes: 25 } },
    { name: 'refuses no minutes', args: { id: ID(5), mode: 'timer', workspace_id: ID(1) } },
    {
      name: 'refuses zero minutes',
      args: { id: ID(5), mode: 'timer', workspace_id: ID(1), minutes: 0 },
    },
    {
      name: 'refuses a day',
      args: { id: ID(5), mode: 'timer', workspace_id: ID(1), minutes: 24 * 60 },
    },
    {
      name: 'refuses another mode',
      args: { id: ID(5), mode: 'pomodoro', workspace_id: ID(1), minutes: 25 },
    },
    {
      name: 'refuses an empty next step',
      args: { id: ID(5), mode: 'timer', workspace_id: ID(1), minutes: 25, next_step: ' ' },
    },
    {
      name: 'refuses a start time',
      args: { id: ID(5), mode: 'timer', workspace_id: ID(1), minutes: 25, started_at: moment },
    },
    stopRun(ID(4), moment),
  ],
  'timer.pause': [
    givenWorkspace(ID(10)),
    startRun(ID(11), ID(10), moment, 25),
    {
      name: 'pauses it at the moment',
      args: { id: ID(11) },
      after: [{ state: 'paused', paused_at: moment }],
    },
    { name: 'changes nothing the second time', args: { id: ID(11) }, after: [] },
    { name: 'refuses no id', args: {} },
    { name: 'refuses a moment', args: { id: ID(11), paused_at: moment } },
    stopRun(ID(11), moment, { paused_at: null }),
  ],
  'timer.resume': [
    givenWorkspace(ID(20)),
    startRun(ID(21), ID(20), moment, null),
    {
      name: 'pauses it',
      command: 'timer.pause',
      args: { id: ID(21) },
      after: [{ state: 'paused', paused_at: moment }],
    },
    {
      name: 'resumes it, the pause left out of the logged time',
      args: { id: ID(21) },
      after: [{ state: 'active', paused_at: null }],
    },
    { name: 'changes nothing the second time', args: { id: ID(21) }, after: [] },
    { name: 'refuses an id that is no uuid', args: { id: 'x' } },
    stopRun(ID(21), moment),
  ],
  'timer.stop': [
    givenWorkspace(ID(30)),
    givenItem(ID(30), ID(31)),
    {
      name: 'starts a focus session on the task',
      command: 'timer.start',
      args: { id: ID(32), mode: 'focus', item_id: ID(31), minutes: 90 },
      after: [
        started(moment, ID(30), {
          item_id: ID(31),
          mode: 'focus',
          planned_end_at: plus(moment, 90),
        }),
      ],
    },
    {
      name: 'stops it partly done, and appends «وقفت عند…» to the task',
      args: { id: ID(32), outcome: 'partial', note: 'وقفت عند جدول الأسعار' },
      after: [
        { state: 'ended', ended_at: moment, outcome: 'partial' },
        { body: 'وقفت عند جدول الأسعار' },
      ],
    },
    {
      name: 'refuses abandoned: only the auto-end abandons',
      args: { id: ID(32), outcome: 'abandoned' },
    },
    { name: 'refuses no outcome', args: { id: ID(32) } },
    { name: 'refuses an empty note', args: { id: ID(32), outcome: 'done', note: '' } },
    {
      name: 'refuses a note past its limit',
      args: { id: ID(32), outcome: 'done', note: 'ن'.repeat(2001) },
    },
  ],
  'timer.continue': [
    givenWorkspace(ID(40)),
    startRun(ID(41), ID(40), moment, 90),
    {
      name: 'ends it and continues it on this device, linked to it',
      args: { id: ID(41), new_id: ID(42) },
      after: [
        { state: 'ended', ended_at: moment },
        started(moment, ID(40), { planned_end_at: plus(moment, 90), continued_from_id: ID(41) }),
      ],
    },
    { name: 'refuses to continue a session as itself', args: { id: ID(42), new_id: ID(42) } },
    { name: 'refuses no new id', args: { id: ID(42) } },
    stopRun(ID(42), moment),
  ],
  'timer.extend': [
    givenWorkspace(ID(50)),
    startRun(ID(51), ID(50), moment, 25),
    {
      name: 'moves the planned end 15 minutes further',
      args: { id: ID(51), minutes: 15 },
      after: [{ planned_end_at: plus(moment, 40) }],
    },
    { name: 'refuses no minutes', args: { id: ID(51), minutes: 0 } },
    { name: 'refuses a fraction', args: { id: ID(51), minutes: 1.5 } },
    stopRun(ID(51), moment),
  ],
  'timer.setNextStep': [
    givenWorkspace(ID(60)),
    startRun(ID(61), ID(60), moment, 50),
    {
      name: 'sets the next step',
      args: { id: ID(61), next_step: 'ابعت العرض لمحمد' },
      after: [{ next_step: 'ابعت العرض لمحمد' }],
    },
    { name: 'clears it', args: { id: ID(61), next_step: null }, after: [{ next_step: null }] },
    { name: 'refuses an empty line', args: { id: ID(61), next_step: '' } },
    stopRun(ID(61), moment),
  ],
  'timer.expire': [
    givenWorkspace(ID(70)),
    startRun(ID(71), ID(70), moment, 25),
    { name: 'leaves a session that is not forgotten', args: { id: ID(71) }, after: [] },
    stopRun(ID(71), moment),
    { name: 'leaves a session that ended', args: { id: ID(71) }, after: [] },
    { name: 'refuses no id', args: {} },
  ],
});

const T0 = '2026-12-20T07:00:00.000Z';

function check(actual: unknown, expected: unknown, what: string) {
  if (isSame(actual as Json, expected as Json)) return;
  throw new Error(`${what}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`);
}

/** Runs a command issued at `issued` on `device`; the server has it a little later. Returns whether it reconciled. */
async function run(
  bench: ContractBench,
  command: AnyCommand,
  args: Json,
  issued: string,
  device = CONTRACT_DEVICE_ID,
): Promise<boolean> {
  let reconciled = false;
  await bench.transact((repo) =>
    executeCommand(command, args, {
      repo,
      session: bench.session,
      now: new Date(plus(issued, 1)),
      issuedAt: new Date(issued),
      deviceId: device,
      onReconcile: () => {
        reconciled = true;
      },
    }),
  );
  return reconciled;
}

async function workspaceOf(bench: ContractBench): Promise<string> {
  const id = bench.newId();
  await bench.transact((repo) =>
    repo.insert('workspaces', { id, name: `Focus ${id}`, kind: 'business', sort_key: 'f1' }),
  );
  return id;
}

const sessionOf = (bench: ContractBench, id: string) =>
  bench.transact(async (repo) => {
    const row: Row = (await repo.get('focus_sessions', id)) ?? {};
    const pick = ['state', 'started_at', 'ended_at', 'outcome', 'paused_ms', 'paused_at'];
    return Object.fromEntries(pick.map((column) => [column, row[column] ?? null]));
  });

/** The entries a session logged, by start: their span and confidence. */
const entriesOf = (bench: ContractBench, id: string) =>
  bench.transact(async (repo) =>
    (await repo.find('time_entries', { focus_session_id: id }))
      .map((row) => ({
        started_at: typeof row['started_at'] === 'string' ? row['started_at'] : '',
        ended_at: row['ended_at'] ?? null,
        source: row['source'] ?? null,
        confidence: row['confidence'] ?? null,
      }))
      .sort((a, b) => a.started_at.localeCompare(b.started_at)),
  );

const start = (id: string, workspace: string, minutes: number | null, mode = 'focus') => ({
  id,
  mode,
  workspace_id: workspace,
  minutes,
});

export const focusCases = (): ContractCase[] => [
  {
    name: '[F5.7-AC2] a 50-minute session with a 10-minute prayer pause logs 50 minutes, the pause left out',
    run: async (bench) => {
      const [workspace, id] = [await workspaceOf(bench), bench.newId()];
      await run(bench, startTimer, start(id, workspace, 60), T0);
      await run(bench, pauseTimer, { id }, plus(T0, 20));
      check(
        await sessionOf(bench, id),
        {
          state: 'paused',
          started_at: T0,
          ended_at: null,
          outcome: null,
          paused_ms: 0,
          paused_at: plus(T0, 20),
        },
        'paused',
      );
      await run(bench, resumeTimer, { id }, plus(T0, 30));
      await run(bench, stopTimer, { id, outcome: 'done' }, plus(T0, 60));
      check(
        await sessionOf(bench, id),
        {
          state: 'ended',
          started_at: T0,
          ended_at: plus(T0, 60),
          outcome: 'done',
          paused_ms: 10 * MINUTE,
          paused_at: null,
        },
        'ended',
      );
      check(
        await entriesOf(bench, id),
        [
          { started_at: T0, ended_at: plus(T0, 20), source: 'focus', confidence: 1 },
          { started_at: plus(T0, 30), ended_at: plus(T0, 60), source: 'focus', confidence: 1 },
        ],
        'two stretches of 20 and 30 minutes',
      );
    },
  },
  {
    name: '[F5.7] a session stopped while paused ends at the stop and counts the pause up to it',
    run: async (bench) => {
      const [workspace, id] = [await workspaceOf(bench), bench.newId()];
      await run(bench, startTimer, start(id, workspace, 25, 'timer'), T0);
      await run(bench, pauseTimer, { id }, plus(T0, 15));
      await run(bench, stopTimer, { id, outcome: 'partial' }, plus(T0, 22));
      check(
        await sessionOf(bench, id),
        {
          state: 'ended',
          started_at: T0,
          ended_at: plus(T0, 22),
          outcome: 'partial',
          paused_ms: 7 * MINUTE,
          paused_at: null,
        },
        'ended',
      );
      check(
        await entriesOf(bench, id),
        [{ started_at: T0, ended_at: plus(T0, 15), source: 'manual', confidence: 1 }],
        'a timer logs by hand',
      );
    },
  },
  {
    name: '[§2.7] a start ends the open session of the same device at the new start and logs it, applied',
    run: async (bench) => {
      const workspace = await workspaceOf(bench);
      const [first, second] = [bench.newId(), bench.newId()];
      await run(bench, startTimer, start(first, workspace, 50), T0);
      const reconciled = await run(bench, startTimer, start(second, workspace, null), plus(T0, 35));
      check(reconciled, false, 'its own session');
      check(
        (await sessionOf(bench, first))['ended_at'],
        plus(T0, 35),
        'the first ends at the start',
      );
      check(
        await entriesOf(bench, first),
        [{ started_at: T0, ended_at: plus(T0, 35), source: 'focus', confidence: 1 }],
        'its time',
      );
      check((await sessionOf(bench, second))['state'], 'active', 'the second runs');
      await run(bench, stopTimer, { id: second, outcome: 'done' }, plus(T0, 40));
    },
  },
  {
    name: '[F6.5-AC2] two devices that start offline: the later start runs, the other is logged up to it, reconciled',
    run: async (bench) => {
      const workspace = await workspaceOf(bench);
      const [phone, laptop] = [bench.newId(), bench.newId()];
      // The laptop started at 07:10 and synced first; the phone had started at 07:00 and syncs after.
      await run(
        bench,
        startTimer,
        start(laptop, workspace, 50),
        plus(T0, 10),
        CONTRACT_OTHER_DEVICE_ID,
      );
      const reconciled = await run(bench, startTimer, start(phone, workspace, 50), T0);
      check(reconciled, true, 'the phone learns that its session ended');
      check(
        await sessionOf(bench, phone),
        {
          state: 'ended',
          started_at: T0,
          ended_at: plus(T0, 10),
          outcome: null,
          paused_ms: 0,
          paused_at: null,
        },
        'the earlier start',
      );
      check(
        await entriesOf(bench, phone),
        [{ started_at: T0, ended_at: plus(T0, 10), source: 'focus', confidence: 1 }],
        'logged up to the later start',
      );
      check((await sessionOf(bench, laptop))['state'], 'active', 'the later start runs');
      // A start on the phone now ends the laptop's session: the server adapts it, so it is reconciled.
      const third = bench.newId();
      check(
        await run(bench, startTimer, start(third, workspace, 25), plus(T0, 30)),
        true,
        'ends the laptop',
      );
      check(
        await entriesOf(bench, laptop),
        [{ started_at: plus(T0, 10), ended_at: plus(T0, 30), source: 'focus', confidence: 1 }],
        "the laptop's time",
      );
      await run(bench, stopTimer, { id: third, outcome: 'done' }, plus(T0, 31));
    },
  },
  {
    name: '[F5.7] a session more than 2 h past its planned end is abandoned at the planned end, time at half confidence',
    run: async (bench) => {
      const [workspace, id] = [await workspaceOf(bench), bench.newId()];
      await run(bench, startTimer, start(id, workspace, 25), T0);
      // The app was killed; the owner comes back 2 h 26 min later and taps pause.
      const reconciled = await run(bench, pauseTimer, { id }, plus(T0, 25 + 121));
      check(reconciled, true, 'the pause became an auto-end');
      check(
        await sessionOf(bench, id),
        {
          state: 'ended',
          started_at: T0,
          ended_at: plus(T0, 25),
          outcome: 'abandoned',
          paused_ms: 0,
          paused_at: null,
        },
        'abandoned at the planned end',
      );
      check(
        await entriesOf(bench, id),
        [{ started_at: T0, ended_at: plus(T0, 25), source: 'focus', confidence: 0.5 }],
        'logged up to the planned end',
      );
    },
  },
  {
    name: '[F5.7] a step on an ended session is refused, and a session of nobody is not found',
    run: async (bench) => {
      const [workspace, id] = [await workspaceOf(bench), bench.newId()];
      await run(bench, startTimer, start(id, workspace, 25), T0);
      await run(bench, stopTimer, { id, outcome: 'done' }, plus(T0, 5));
      for (const command of [pauseTimer, resumeTimer, stopTimer, continueTimer]) {
        const args =
          command === stopTimer
            ? { id, outcome: 'done' }
            : command === continueTimer
              ? { id, new_id: bench.newId() }
              : { id };
        const error = await run(bench, command, args, plus(T0, 6)).then(
          () => undefined,
          (reason: unknown) => reason,
        );
        check(
          error instanceof CommandError ? error.code : 'no CommandError',
          'E_STATUS_TRANSITION',
          command.name,
        );
      }
      const missing = await run(bench, expireTimer, { id: bench.newId() }, T0).then(
        () => undefined,
        (reason: unknown) => reason,
      );
      check(
        missing instanceof CommandError ? missing.code : 'no CommandError',
        'E_NOT_FOUND',
        'missing',
      );
    },
  },
];
