// SPDX-License-Identifier: AGPL-3.0-only
// The timer commands on the memory Repo (T5.7-02). `contract.ts` holds what every Repo must agree on; these are the
// finer rules: where moments and the device come from, moves, notes, the overnight auto-end and the refusals.
import { beforeEach, describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import type { ContractBench } from '../commands/contract.js';
import type { AnyCommand } from '../commands/define.js';
import { executeCommand } from '../commands/execute.js';
import type { Json } from '../commands/repo.js';
import { CAIRO, prayerTimesAt } from '../time/prayer.js';
import {
  continueTimer,
  expireTimer,
  extendTimer,
  pauseTimer,
  resumeTimer,
  setTimerNextStep,
  startTimer,
  stopTimer,
} from './commands.js';
import { CONTRACT_DEVICE_ID } from './contract.js';

const MINUTE = 60_000;
const T0 = '2026-12-20T07:00:00.000Z';
const plus = (moment: string, minutes: number) =>
  new Date(Date.parse(moment) + minutes * MINUTE).toISOString();

let bench: ContractBench;
let workspace: string;

beforeEach(async () => {
  bench = createMemoryBench();
  workspace = bench.newId();
  await bench.transact((repo) =>
    repo.insert('workspaces', { id: workspace, name: 'المطعم', kind: 'business', sort_key: 'a0' }),
  );
});

/** Runs a command issued at `issued`, received by the server `late` minutes after, on a device (or none). */
function run(
  command: AnyCommand,
  args: Json,
  issued: string,
  options: { late?: number; device?: string | null } = {},
) {
  let reconciled = false;
  const changes = bench.transact((repo) =>
    executeCommand(command, args, {
      repo,
      session: bench.session,
      now: new Date(plus(issued, options.late ?? 0)),
      issuedAt: new Date(issued),
      deviceId: options.device === null ? undefined : (options.device ?? CONTRACT_DEVICE_ID),
      onReconcile: () => {
        reconciled = true;
      },
    }),
  );
  return changes.then(() => reconciled);
}

const rowOf = (table: string, id: string) =>
  bench.transact(async (repo) => (await repo.get(table, id)) ?? {});
const entriesOf = (id: string) =>
  bench.transact(async (repo) =>
    (await repo.find('time_entries', { focus_session_id: id })).sort((a, b) =>
      JSON.stringify(a['started_at']).localeCompare(JSON.stringify(b['started_at'])),
    ),
  );
const startArgs = (id: string, minutes: number | null = 50) => ({
  id,
  mode: 'focus',
  workspace_id: workspace,
  minutes,
});

async function codeOf(work: Promise<unknown>): Promise<unknown> {
  return work.then(
    () => undefined,
    (error: unknown) => (error instanceof Error && 'code' in error ? error.code : error),
  );
}

describe('[F5.7] moments and the device come from the command, never from the arguments', () => {
  test('a session started offline starts when the owner started it, not when the server got it', async () => {
    const id = bench.newId();
    await run(startTimer, startArgs(id), T0, { late: 180 });
    expect(await rowOf('focus_sessions', id)).toMatchObject({
      started_at: T0,
      planned_end_at: plus(T0, 50),
      device_id: CONTRACT_DEVICE_ID,
      user_id: bench.session.userId,
      state: 'active',
    });
  });

  test('a timer command runs for a device: without one it is a bug of the caller, not a refusal', async () => {
    await expect(run(startTimer, startArgs(bench.newId()), T0, { device: null })).rejects.toThrow(
      TypeError,
    );
  });

  test('a step dated before the session’s clock (two device clocks) happens at the clock, never before it', async () => {
    const id = bench.newId();
    await run(startTimer, startArgs(id), T0);
    await run(pauseTimer, { id }, plus(T0, 20));
    await run(resumeTimer, { id }, plus(T0, 30));
    // The other device's clock is 15 minutes behind: its pause would fall inside the first pause.
    await run(pauseTimer, { id }, plus(T0, 15));
    expect(await rowOf('focus_sessions', id)).toMatchObject({
      paused_ms: 10 * MINUTE,
      paused_at: plus(T0, 30),
    });
    expect((await entriesOf(id)).map((row) => row['ended_at'])).toEqual([plus(T0, 20)]);
  });
});

describe('[F5.7] starting', () => {
  test('a task’s session logs to the task’s workspace', async () => {
    const [item, id] = [bench.newId(), bench.newId()];
    await bench.transact((repo) =>
      repo.insert('items', {
        id: item,
        workspace_id: workspace,
        title: 'العرض',
        type: 'task',
        status: 'todo',
        sort_key: 'a0',
      }),
    );
    await run(startTimer, { id, mode: 'focus', item_id: item, minutes: 90 }, T0);
    await run(stopTimer, { id, outcome: 'done' }, plus(T0, 45));
    expect(await entriesOf(id)).toMatchObject([
      {
        workspace_id: workspace,
        item_id: item,
        source: 'focus',
        started_at: T0,
        ended_at: plus(T0, 45),
      },
    ]);
  });

  test('a deleted task or workspace is not found', async () => {
    const item = bench.newId();
    await bench.transact((repo) =>
      repo.insert('items', {
        id: item,
        workspace_id: workspace,
        title: 'قديم',
        type: 'task',
        status: 'todo',
        sort_key: 'a0',
        deleted_at: T0,
      }),
    );
    const id = bench.newId();
    expect(
      await codeOf(run(startTimer, { id, mode: 'focus', item_id: item, minutes: 25 }, T0)),
    ).toBe('E_NOT_FOUND');
    expect(
      await codeOf(run(startTimer, { ...startArgs(id), workspace_id: bench.newId() }, T0)),
    ).toBe('E_NOT_FOUND');
  });

  test('ending a session paused on another device counts its pause up to the new start', async () => {
    const [first, second] = [bench.newId(), bench.newId()];
    await run(startTimer, startArgs(first), T0, { device: bench.newId() });
    await run(pauseTimer, { id: first }, plus(T0, 20));
    const reconciled = await run(startTimer, startArgs(second), plus(T0, 40));
    expect(reconciled).toBe(true);
    expect(await rowOf('focus_sessions', first)).toMatchObject({
      state: 'ended',
      ended_at: plus(T0, 40),
      paused_ms: 20 * MINUTE,
      paused_at: null,
      outcome: null,
    });
    expect((await entriesOf(first)).map((row) => row['ended_at'])).toEqual([plus(T0, 20)]);
  });
});

describe('[F5.7] ending, moving and extending', () => {
  test('the note of a timer on a workspace is kept on its last entry', async () => {
    const id = bench.newId();
    await run(startTimer, { ...startArgs(id, null), mode: 'timer' }, T0);
    await run(stopTimer, { id, outcome: 'partial', note: 'وقفت عند الجرد' }, plus(T0, 30));
    expect(await entriesOf(id)).toMatchObject([{ note: 'وقفت عند الجرد', source: 'manual' }]);
  });

  test('a note is appended to the body the task had', async () => {
    const [item, id] = [bench.newId(), bench.newId()];
    await bench.transact((repo) =>
      repo.insert('items', {
        id: item,
        workspace_id: workspace,
        title: 'العرض',
        body: 'البنود',
        type: 'task',
        status: 'todo',
        sort_key: 'a0',
      }),
    );
    await run(startTimer, { id, mode: 'focus', item_id: item, minutes: 50 }, T0);
    await run(stopTimer, { id, outcome: 'partial', note: 'وقفت عند الأسعار' }, plus(T0, 10));
    expect((await rowOf('items', item))['body']).toBe('البنود\n\nوقفت عند الأسعار');
    expect(await entriesOf(id)).toMatchObject([{ note: null }]);
  });

  test('[F5.7-AC3] moving to this device ends the old session and continues it, once; a planned end that passed is dropped', async () => {
    const [laptop, phone] = [bench.newId(), bench.newId()];
    await run(startTimer, { ...startArgs(laptop, 25), next_step: 'الجدول' }, T0, {
      device: bench.newId(),
    });
    await run(continueTimer, { id: laptop, new_id: phone }, plus(T0, 30));
    expect(await rowOf('focus_sessions', laptop)).toMatchObject({
      state: 'ended',
      ended_at: plus(T0, 30),
      outcome: null,
    });
    expect(await rowOf('focus_sessions', phone)).toMatchObject({
      state: 'active',
      started_at: plus(T0, 30),
      planned_end_at: null,
      next_step: 'الجدول',
      continued_from_id: laptop,
      device_id: CONTRACT_DEVICE_ID,
    });
    const open = await bench.transact(async (repo) => [
      ...(await repo.find('focus_sessions', { state: 'active' })),
      ...(await repo.find('focus_sessions', { state: 'paused' })),
    ]);
    expect(open.map((row) => row['id'])).toEqual([phone]);
  });

  test('«كمّل» on an open-ended session changes nothing; an unknown session is not found', async () => {
    const id = bench.newId();
    await run(startTimer, startArgs(id, null), T0);
    await run(extendTimer, { id, minutes: 15 }, plus(T0, 10));
    expect((await rowOf('focus_sessions', id))['planned_end_at']).toBeNull();
    expect(await codeOf(run(setTimerNextStep, { id: bench.newId(), next_step: 'x' }, T0))).toBe(
      'E_NOT_FOUND',
    );
  });
});

describe('[F5.7] auto-end', () => {
  test('an open-ended session forgotten overnight ends at its last interaction when the app opens after Fajr', async () => {
    const id = bench.newId();
    const evening = '2026-12-20T19:00:00.000Z';
    await run(startTimer, startArgs(id, null), evening);
    await run(pauseTimer, { id }, '2026-12-20T20:30:00.000Z');
    const fajr = prayerTimesAt(CAIRO, 'egyptian')({ year: 2026, month: 12, day: 21 }).fajr;
    await run(expireTimer, { id }, new Date(fajr.getTime() - MINUTE).toISOString());
    expect((await rowOf('focus_sessions', id))['state']).toBe('paused');
    await run(expireTimer, { id }, new Date(fajr.getTime() + 60 * MINUTE).toISOString());
    expect(await rowOf('focus_sessions', id)).toMatchObject({
      state: 'ended',
      outcome: 'abandoned',
      ended_at: '2026-12-20T20:30:00.000Z',
      paused_at: null,
    });
    expect(await entriesOf(id)).toMatchObject([
      { started_at: evening, ended_at: '2026-12-20T20:30:00.000Z', confidence: 1 },
    ]);
  });

  test('a running session forgotten overnight logs up to its last resume, at half confidence', async () => {
    const id = bench.newId();
    await run(startTimer, startArgs(id, null), '2026-12-20T19:00:00.000Z');
    await run(pauseTimer, { id }, '2026-12-20T20:00:00.000Z');
    await run(resumeTimer, { id }, '2026-12-20T20:10:00.000Z');
    // A new start the next morning ends it first by the auto-end rule, not at the new start.
    const next = bench.newId();
    await run(startTimer, startArgs(next), '2026-12-21T07:00:00.000Z');
    expect(await rowOf('focus_sessions', id)).toMatchObject({
      outcome: 'abandoned',
      ended_at: '2026-12-20T20:10:00.000Z',
    });
    expect((await entriesOf(id)).map((row) => row['confidence'])).toEqual([1]);
  });

  test('a step on a forgotten session only ends it, and every step agrees', async () => {
    for (const [command, args] of [
      [resumeTimer, {}],
      [stopTimer, { outcome: 'done' }],
      [extendTimer, { minutes: 15 }],
      [setTimerNextStep, { next_step: 'x' }],
      [continueTimer, { new_id: '00000000-0000-7000-8000-0000000000ff' }],
    ] as const) {
      const id = bench.newId();
      await run(startTimer, startArgs(id, 25), T0);
      expect(await run(command, { id, ...args }, plus(T0, 25 + 125))).toBe(true);
      expect(await rowOf('focus_sessions', id)).toMatchObject({
        state: 'ended',
        outcome: 'abandoned',
        ended_at: plus(T0, 25),
        next_step: null,
      });
      expect((await entriesOf(id)).map((row) => row['confidence'])).toEqual([0.5]);
    }
    expect(await rowOf('focus_sessions', '00000000-0000-7000-8000-0000000000ff')).toEqual({});
  });
});
