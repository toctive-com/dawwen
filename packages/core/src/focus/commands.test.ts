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

  test('a timer command runs for a device: a caller that passes none is refused, with the field named', async () => {
    const work = run(startTimer, startArgs(bench.newId()), T0, { device: null });
    await expect(work).rejects.toMatchObject({ code: 'E_INVALID_ARGS', fields: ['device_id'] });
  });

  test('a pause, resume or move more than 2 minutes older than the last transition is stale: nothing changes, reconciled', async () => {
    const id = bench.newId();
    await run(startTimer, startArgs(id), T0);
    await run(pauseTimer, { id }, plus(T0, 20));
    expect(await run(resumeTimer, { id }, plus(T0, 30))).toBe(false);
    // Issued offline on another device before the resume, synced after it.
    expect(await run(pauseTimer, { id }, plus(T0, 25))).toBe(true);
    expect(await rowOf('focus_sessions', id)).toMatchObject({
      state: 'active',
      paused_ms: 10 * MINUTE,
      paused_at: null,
    });
    await run(pauseTimer, { id }, plus(T0, 40));
    expect(await run(resumeTimer, { id }, plus(T0, 35))).toBe(true);
    const moved = bench.newId();
    expect(await run(continueTimer, { id, new_id: moved }, plus(T0, 37))).toBe(true);
    expect(await rowOf('focus_sessions', id)).toMatchObject({
      state: 'paused',
      paused_at: plus(T0, 40),
    });
    expect(await rowOf('focus_sessions', moved)).toEqual({});
    expect((await entriesOf(id)).map((row) => row['ended_at'])).toEqual([
      plus(T0, 20),
      plus(T0, 40),
    ]);
  });

  test('within 2 minutes (two device clocks) a step happens at the last transition', async () => {
    const id = bench.newId();
    await run(startTimer, startArgs(id), T0);
    await run(pauseTimer, { id }, plus(T0, 20));
    await run(resumeTimer, { id }, plus(T0, 30));
    // The other device's clock is a minute behind: its pause lands on the resume, with no time to log.
    expect(await run(pauseTimer, { id }, plus(T0, 29))).toBe(false);
    expect(await rowOf('focus_sessions', id)).toMatchObject({
      state: 'paused',
      paused_at: plus(T0, 30),
      paused_ms: 10 * MINUTE,
    });
    expect((await entriesOf(id)).map((row) => row['ended_at'])).toEqual([plus(T0, 20)]);
  });

  test('an edit dated before the session’s clock happens at the clock, never before it', async () => {
    const id = bench.newId();
    await run(startTimer, startArgs(id), T0);
    await run(pauseTimer, { id }, plus(T0, 40));
    // «كمّل» from a clock behind the pause: the planned end moves past the pause, not past the stale moment.
    expect(await run(extendTimer, { id, minutes: 15 }, plus(T0, 10))).toBe(false);
    expect((await rowOf('focus_sessions', id))['planned_end_at']).toBe(plus(T0, 65));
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
    const steps: [AnyCommand, Record<string, Json>][] = [
      [resumeTimer, {}],
      [pauseTimer, {}],
      [extendTimer, { minutes: 15 }],
      [setTimerNextStep, { next_step: 'x' }],
      [continueTimer, { new_id: '00000000-0000-7000-8000-0000000000ff' }],
    ];
    for (const [index, [command, args]] of steps.entries()) {
      // A day apart, so that no session starts before the end of the one before.
      const day = plus(T0, index * 24 * 60);
      const id = bench.newId();
      await run(startTimer, startArgs(id, 25), day);
      expect(await run(command, { id, ...args }, plus(day, 25 + 125))).toBe(true);
      expect(await rowOf('focus_sessions', id)).toMatchObject({
        state: 'ended',
        outcome: 'abandoned',
        ended_at: plus(day, 25),
        next_step: null,
      });
      expect((await entriesOf(id)).map((row) => row['confidence'])).toEqual([0.5]);
    }
    expect(await rowOf('focus_sessions', '00000000-0000-7000-8000-0000000000ff')).toEqual({});
  });

  test('a stop after the grace is still the owner’s: it keeps the outcome and the note, at half confidence', async () => {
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
    await run(startTimer, { id, mode: 'focus', item_id: item, minutes: 50 }, T0);
    // Stopped almost eleven hours later: the time is logged up to the planned end, not the stop.
    const note = 'وقفت عند الخاتمة';
    expect(await run(stopTimer, { id, outcome: 'partial', note }, plus(T0, 650))).toBe(false);
    expect(await rowOf('focus_sessions', id)).toMatchObject({
      state: 'ended',
      outcome: 'partial',
      ended_at: plus(T0, 50),
    });
    expect(await entriesOf(id)).toMatchObject([
      { started_at: T0, ended_at: plus(T0, 50), confidence: 0.5 },
    ]);
    expect((await rowOf('items', item))['body']).toBe(note);
  });

  test('an overdue stop ends at the later of the planned end and the last interaction', async () => {
    const id = bench.newId();
    await run(startTimer, startArgs(id, 25), T0);
    await run(pauseTimer, { id }, plus(T0, 40));
    expect(await run(stopTimer, { id, outcome: 'done' }, plus(T0, 300))).toBe(false);
    expect(await rowOf('focus_sessions', id)).toMatchObject({
      state: 'ended',
      outcome: 'done',
      ended_at: plus(T0, 40),
      paused_ms: 0,
    });
    expect(await entriesOf(id)).toMatchObject([{ ended_at: plus(T0, 40), confidence: 1 }]);
  });
});

describe('[F5.7] a stop is never dropped', () => {
  const task = async () => {
    const item = bench.newId();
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
    return item;
  };

  test('a stop issued offline before another device resumed ends the session at the resume, with its note', async () => {
    const [item, id] = [await task(), bench.newId()];
    await run(startTimer, { id, mode: 'focus', item_id: item, minutes: 90 }, T0);
    await run(pauseTimer, { id }, plus(T0, 50));
    // B resumes online at +70; A's stop, issued offline at +60, syncs after it.
    await run(resumeTimer, { id }, plus(T0, 70), { device: bench.newId() });
    const note = 'وقفت عند الأسعار';
    expect(await run(stopTimer, { id, outcome: 'partial', note }, plus(T0, 60), { late: 15 })).toBe(
      true,
    );
    expect(await rowOf('focus_sessions', id)).toMatchObject({
      state: 'ended',
      outcome: 'partial',
      ended_at: plus(T0, 70),
      paused_ms: 20 * MINUTE,
    });
    expect((await entriesOf(id)).map((row) => row['ended_at'])).toEqual([plus(T0, 50)]);
    expect((await rowOf('items', item))['body']).toBe(note);
  });

  test('a stop from a clock a minute behind the last resume ends the session at the resume', async () => {
    const id = bench.newId();
    await run(startTimer, startArgs(id), T0);
    await run(pauseTimer, { id }, plus(T0, 10));
    await run(resumeTimer, { id }, plus(T0, 20));
    expect(await run(stopTimer, { id, outcome: 'done' }, plus(T0, 19))).toBe(true);
    expect(await rowOf('focus_sessions', id)).toMatchObject({
      state: 'ended',
      outcome: 'done',
      ended_at: plus(T0, 20),
    });
    expect((await entriesOf(id)).map((row) => row['ended_at'])).toEqual([plus(T0, 10)]);
  });

  test('a stale stop that syncs hours later is judged when the owner acted: it ends at the pause, not as overdue', async () => {
    const id = bench.newId();
    await run(startTimer, startArgs(id, 25), T0);
    await run(pauseTimer, { id }, plus(T0, 20));
    // Issued before the pause, synced hours later: still a stop inside the grace.
    expect(await run(stopTimer, { id, outcome: 'done' }, plus(T0, 10), { late: 300 })).toBe(true);
    expect(await rowOf('focus_sessions', id)).toMatchObject({
      state: 'ended',
      outcome: 'done',
      ended_at: plus(T0, 20),
    });
    expect(await entriesOf(id)).toMatchObject([{ ended_at: plus(T0, 20), confidence: 1 }]);
  });
});

describe('[F6.5] logged time never overlaps', () => {
  test('a start older than a later start that synced first ends at once, with nothing logged twice', async () => {
    // O runs from 07:00; B starts at 08:05 and syncs first; A's start, issued offline at 08:00, comes last.
    const [o, a, b] = [bench.newId(), bench.newId(), bench.newId()];
    await run(startTimer, startArgs(o, null), T0, { device: bench.newId() });
    expect(await run(startTimer, startArgs(b, null), plus(T0, 65), { device: bench.newId() })).toBe(
      true,
    );
    expect(await run(startTimer, startArgs(a, null), plus(T0, 60))).toBe(true);
    expect((await entriesOf(o)).map((row) => [row['started_at'], row['ended_at']])).toEqual([
      [T0, plus(T0, 65)],
    ]);
    expect(await rowOf('focus_sessions', a)).toMatchObject({
      state: 'ended',
      started_at: plus(T0, 65),
      ended_at: plus(T0, 65),
    });
    expect(await entriesOf(a)).toEqual([]);
    expect(await rowOf('focus_sessions', b)).toMatchObject({ state: 'active' });
  });

  test('a start issued before a stop that synced first starts at the stop, reconciled', async () => {
    const [first, late] = [bench.newId(), bench.newId()];
    await run(startTimer, startArgs(first, null), T0);
    await run(stopTimer, { id: first, outcome: 'done' }, plus(T0, 90));
    expect(await run(startTimer, startArgs(late), plus(T0, 60))).toBe(true);
    expect(await rowOf('focus_sessions', late)).toMatchObject({
      state: 'active',
      started_at: plus(T0, 90),
      planned_end_at: plus(T0, 140),
    });
    // A start after the latest end is not moved.
    await run(stopTimer, { id: late, outcome: 'done' }, plus(T0, 100));
    expect(await run(startTimer, startArgs(bench.newId()), plus(T0, 110))).toBe(false);
  });
});
