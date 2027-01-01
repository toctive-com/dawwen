// SPDX-License-Identifier: AGPL-3.0-only
// How `scheduler.tick` and `nudge.evaluate` are queued (02-architecture §6.1, §7.2). What they do is in
// nudges.integration.test.ts.
import type { Database } from '@dawwen/db';
import { createLogger } from '@dawwen/observability';
import type { PgBoss } from 'pg-boss';
import { describe, expect, test, vi } from 'vitest';
import { noDelivery, NUDGE_EVALUATE, NudgeEvaluation } from './nudges/evaluate.js';
import { TriggerRegistry } from './nudges/registry.js';
import { type RunHandler, SCHEDULER_TICK, SchedulerTick } from './scheduler.js';

let output = '';
const log = createLogger({
  service: 'worker',
  level: 'info',
  destination: { write: (line) => void (output += line) },
});
const db = {} as Database;
const boss = () => ({
  createQueue: vi.fn(),
  updateQueue: vi.fn(),
  work: vi.fn(),
  schedule: vi.fn(),
});
const handler = (): RunHandler => ({ kind: 'nudge', plan: vi.fn() });

describe('scheduler.tick', () => {
  test('runs every minute, one at a time, failed before the next is due and never retried', async () => {
    const queue = boss();
    const tick = new SchedulerTick(queue as unknown as PgBoss, db, db, log, () => new Date(), []);
    await tick.onApplicationBootstrap();
    expect(queue.createQueue).toHaveBeenCalledWith(SCHEDULER_TICK, { policy: 'singleton' });
    expect(queue.updateQueue).toHaveBeenCalledWith(SCHEDULER_TICK, {
      retryLimit: 0,
      expireInSeconds: 50,
    });
    expect(queue.work).toHaveBeenCalledWith(SCHEDULER_TICK, expect.any(Function));
    expect(queue.schedule).toHaveBeenCalledWith(SCHEDULER_TICK, '* * * * *', null, {
      tz: 'Africa/Cairo',
    });
  });

  test('takes one handler per kind of run', () => {
    expect(
      () => new SchedulerTick({} as PgBoss, db, db, log, () => new Date(), [handler(), handler()]),
    ).toThrow('Two handlers for runs of nudge');
  });
});

describe('nudge.evaluate', () => {
  test('is exclusive per key, with three tries and the dead letters', async () => {
    const queue = boss();
    const evaluation = new NudgeEvaluation(
      queue as unknown as PgBoss,
      db,
      log,
      () => new Date(),
      new TriggerRegistry([]),
      noDelivery(log),
    );
    await evaluation.onApplicationBootstrap();
    expect(queue.createQueue).toHaveBeenCalledWith(NUDGE_EVALUATE, { policy: 'exclusive' });
    expect(queue.updateQueue).toHaveBeenCalledWith(
      NUDGE_EVALUATE,
      expect.objectContaining({ retryLimit: 2, expireInSeconds: 120, deadLetter: 'dead_letters' }),
    );
    expect(queue.work).toHaveBeenCalledWith(NUDGE_EVALUATE, expect.any(Function));
    expect(evaluation.runs().kind).toBe('nudge');
  });

  test('rejects a job that is not an evaluation', async () => {
    const evaluation = new NudgeEvaluation(
      {} as PgBoss,
      db,
      log,
      () => new Date(),
      new TriggerRegistry([]),
      noDelivery(log),
    );
    await expect(evaluation.evaluate({ tenant_id: 'x', kind: 'deadline_risk' })).rejects.toThrow();
    await expect(
      evaluation.evaluate({
        tenant_id: '00000000-0000-4000-8000-000000000001',
        user_id: '00000000-0000-4000-8000-000000000002',
        run_id: '00000000-0000-4000-8000-000000000003',
        kind: 'lunch',
        due_at: '2027-01-05T08:00:00.000Z',
      }),
    ).rejects.toThrow();
  });

  test('a kind without a trigger evaluates nothing', async () => {
    output = '';
    const evaluation = new NudgeEvaluation(
      {} as PgBoss,
      db,
      log,
      () => new Date(),
      new TriggerRegistry([]),
      noDelivery(log),
    );
    const result = await evaluation.evaluate({
      tenant_id: '00000000-0000-4000-8000-000000000001',
      user_id: '00000000-0000-4000-8000-000000000002',
      run_id: '00000000-0000-4000-8000-000000000003',
      kind: 'deadline_risk',
      due_at: '2027-01-05T08:00:00.000Z',
    });
    expect(result).toEqual({ proposed: 0, duplicates: 0 });
    expect(output).toContain('A nudge run has no trigger');
  });
});
