// SPDX-License-Identifier: AGPL-3.0-only
// The nudge framework on a real Postgres and pg-boss (E3 F3.7 Behavior 1–2, 02-architecture §7.2, T3.7-01):
// `scheduler.tick` starts `nudge.evaluate` from due `scheduled_runs` exactly once, skips late runs, keeps tenants
// apart; the evaluation runs one test trigger in the user's tenant and hands new candidates to the sink once.
import { nudgeRuleId } from '@dawwen/core';
import { createDatabase, type Database, migrate, schema } from '@dawwen/db';
import { createLogger } from '@dawwen/observability';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { type RunHandler, SchedulerTick } from '../scheduler.js';
import {
  type EvaluationJob,
  NUDGE_EVALUATE,
  type NudgeBatch,
  NudgeEvaluation,
  nudgeRunHandler,
  type NudgeSink,
} from './evaluate.js';
import { TriggerRegistry } from './registry.js';
import type { Candidate, EvaluationContext, NudgeTrigger } from './trigger.js';

/** 10:00 in Cairo (UTC+2) on a Tuesday. */
const NOW = new Date('2027-01-05T08:00:00Z');
const minutes = (count: number) => new Date(NOW.getTime() + count * 60_000);
const [A, B] = [testId(1), testId(2)];
const [USER_A, USER_B] = [testId(3), testId(4)];
const [WS_A1, WS_A2, WS_B] = [testId(5), testId(6), testId(7)];

let output = '';
const log = createLogger({
  service: 'worker',
  level: 'info',
  destination: { write: (line) => void (output += line) },
});

let postgres: TestPostgres;
let owner: pg.Client;
let app: Database;
let ops: Database;
let boss: PgBoss;

/**
 * The one trigger of these tests: a `deadline_risk` that proposes every workspace it can see, the first best. What it
 * proposes can be replaced per test.
 */
let propose: (context: EvaluationContext) => Promise<Candidate[]>;
const seen: EvaluationContext[] = [];
const workspacesTrigger: NudgeTrigger = {
  kind: 'deadline_risk',
  schedule: { kind: 'interval', minutes: 60 },
  evaluate: (context) => {
    seen.push(context);
    return propose(context);
  },
};
const everyWorkspace = async ({ tx }: EvaluationContext): Promise<Candidate[]> => {
  const rows = await tx
    .select({ id: schema.workspaces.id })
    .from(schema.workspaces)
    .orderBy(schema.workspaces.id);
  return rows.map(({ id }, index) => ({
    subject: { type: 'workspace', id },
    score: index === 0 ? 0.9 : 0.4,
    dedupe_key: `workspace:${id}`,
  }));
};

const batches: Omit<NudgeBatch, 'tx'>[] = [];
const recording: NudgeSink = {
  offer: ({ tx: _tx, ...batch }) => {
    batches.push(batch);
    return Promise.resolve();
  },
};
/** Stores each nudge as a queued notification, as the delivery policy will. */
const storing: NudgeSink = {
  offer: async ({ tx, tenantId, userId, nudges }) => {
    for (const nudge of nudges) {
      await tx.insert(schema.notifications).values({
        id: crypto.randomUUID(),
        tenant_id: tenantId,
        user_id: userId,
        kind: nudge.kind,
        dedupe_key: nudge.dedupe_key,
        related_entity: nudge.subject,
      });
    }
    await recording.offer({ tx, tenantId, userId, nudges } as NudgeBatch);
  },
};

const registry = new TriggerRegistry([workspacesTrigger]);
const evaluation = (sink: NudgeSink = recording, clock = () => NOW) =>
  new NudgeEvaluation(boss, app, log, clock, registry, sink);
const tick = (handlers: RunHandler[] = [evaluation().runs()], clock = () => NOW) =>
  new SchedulerTick(boss, app, ops, log, clock, handlers);

/** A nudge run of `deadline_risk` for the user of `tenant`, due at `due`. */
async function nudgeRun(
  tenant: string,
  user: string,
  due: Date | null,
  { kind = 'deadline_risk', ruleId }: { kind?: string; ruleId?: string } = {},
): Promise<string> {
  const id = crypto.randomUUID();
  await owner.query(
    `INSERT INTO scheduled_runs (id, tenant_id, user_id, rule_id, kind, next_run_at, payload)
      VALUES ($1, $2, $3, $4, 'nudge', $5, $6)`,
    [
      id,
      tenant,
      user,
      ruleId ?? nudgeRuleId(tenant, user, 'deadline_risk'),
      due,
      JSON.stringify({ kind }),
    ],
  );
  return id;
}

const runOf = async (id: string) =>
  (
    await owner.query<{ next_run_at: Date | null; last_run_at: Date | null }>(
      'SELECT next_run_at, last_run_at FROM scheduled_runs WHERE id = $1',
      [id],
    )
  ).rows[0];

const jobs = async () =>
  (
    await owner.query<{ singleton_key: string; data: EvaluationJob }>(
      `SELECT singleton_key, data FROM pgboss.job WHERE name = $1 ORDER BY created_on`,
      [NUDGE_EVALUATE],
    )
  ).rows;

const job = (tenant: string, user: string, run: string, due: Date): EvaluationJob => ({
  tenant_id: tenant,
  user_id: user,
  run_id: run,
  kind: 'deadline_risk',
  due_at: due.toISOString(),
});

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  app = createDatabase(urls.appUrl, { max: 4, onError: () => undefined });
  ops = createDatabase(urls.opsUrl, { max: 2, onError: () => undefined });
  // The worker's pg-boss, without polling: the tests fetch the jobs themselves.
  boss = new PgBoss({
    connectionString: urls.appUrl,
    migrate: false,
    createSchema: false,
    supervise: false,
    schedule: false,
  });
  boss.on('error', () => undefined);
  await boss.start();
  await boss.createQueue(NUDGE_EVALUATE, { policy: 'exclusive' });

  await owner.query(`INSERT INTO tenants (id, name) VALUES ($1, 'a'), ($2, 'b')`, [A, B]);
  await owner.query(
    `INSERT INTO users (id, tenant_id, email, display_name, locale, timezone, role)
      VALUES ($1, $2, 'a@example.com', 'a', 'ar', 'Africa/Cairo', 'owner'),
        ($3, $4, 'b@example.com', 'b', 'ar', 'Africa/Cairo', 'owner')`,
    [USER_A, A, USER_B, B],
  );
  await owner.query(
    `INSERT INTO user_settings (id, tenant_id, user_id, locale, timezone)
      VALUES (gen_random_uuid(), $1, $2, 'ar', 'Asia/Dubai')`,
    [A, USER_A],
  );
  for (const [id, tenant, name, sortKey] of [
    [WS_A1, A, 'home', 'a0'],
    [WS_A2, A, 'shop', 'a1'],
    [WS_B, B, 'home', 'a0'],
  ]) {
    await owner.query(
      `INSERT INTO workspaces (id, tenant_id, name, name_norm, kind, sort_key, created_by)
        VALUES ($1, $2, $3, $3, 'business', $4, '{"kind":"system"}')`,
      [id, tenant, name, sortKey],
    );
  }
}, 120_000);
afterAll(async () => {
  await boss?.stop({ graceful: false });
  await Promise.all([app?.close(), ops?.close(), owner?.end()]);
  await postgres?.stop();
}, CONTAINER_STOP_MS);
beforeEach(async () => {
  output = '';
  batches.length = 0;
  seen.length = 0;
  propose = everyWorkspace;
  await owner.query('TRUNCATE scheduled_runs, notifications CASCADE');
  await owner.query('DELETE FROM pgboss.job WHERE name = $1', [NUDGE_EVALUATE]);
});

describe('scheduler.tick', () => {
  test('starts the evaluation of a due run, keyed by run and due time, and moves the run on', async () => {
    const due = NOW;
    const run = await nudgeRun(A, USER_A, due);
    expect(await tick().run()).toEqual({ started: 1, skipped: 0, failed: 0 });
    expect(await jobs()).toEqual([
      { singleton_key: `${run}:${due.toISOString()}`, data: job(A, USER_A, run, due) },
    ]);
    // Hourly, on the hour.
    expect(await runOf(run)).toEqual({ next_run_at: minutes(60), last_run_at: due });
  });

  test('starts a run once: again in the same minute, and by two ticks at the same time', async () => {
    const run = await nudgeRun(A, USER_A, minutes(-1));
    await tick().run();
    expect(await tick().run()).toEqual({ started: 0, skipped: 0, failed: 0 });
    expect(await jobs()).toHaveLength(1);

    await owner.query('UPDATE scheduled_runs SET next_run_at = $2 WHERE id = $1', [
      run,
      minutes(-2),
    ]);
    await owner.query('DELETE FROM pgboss.job WHERE name = $1', [NUDGE_EVALUATE]);
    const results = await Promise.all([tick().run(), tick().run(), tick().run()]);
    expect(results.reduce((sum, { started }) => sum + started, 0)).toBe(1);
    expect(await jobs()).toHaveLength(1);
  });

  test('after an outage, an hourly run fires once, for the latest hour, and moves on', async () => {
    const run = await nudgeRun(A, USER_A, minutes(-300));
    expect(await tick().run()).toEqual({ started: 1, skipped: 0, failed: 0 });
    expect(await jobs()).toEqual([
      { singleton_key: `${run}:${NOW.toISOString()}`, data: job(A, USER_A, run, NOW) },
    ]);
    expect(await runOf(run)).toEqual({ next_run_at: minutes(60), last_run_at: NOW });
  });

  describe('a daily run at 08:00 in Cairo (user B has no settings)', () => {
    const daily = nudgeRunHandler(
      new TriggerRegistry([{ ...workspacesTrigger, schedule: { kind: 'daily', at: '08:00' } }]),
    );
    const dailyTick = (now: string) => tick([daily], () => new Date(now));

    test('down from 1 January until an hour after 08:00 on the 2nd: runs for the 2nd', async () => {
      const run = await nudgeRun(B, USER_B, new Date('2027-01-01T06:00:00Z'));
      expect(await dailyTick('2027-01-02T07:00:00Z').run()).toMatchObject({ started: 1 });
      const second = new Date('2027-01-02T06:00:00Z');
      expect(await jobs()).toEqual([
        { singleton_key: `${run}:${second.toISOString()}`, data: job(B, USER_B, run, second) },
      ]);
      expect(await runOf(run)).toEqual({
        next_run_at: new Date('2027-01-03T06:00:00Z'),
        last_run_at: second,
      });
    });

    test('back more than two hours after the latest 08:00: skipped to the next day', async () => {
      const run = await nudgeRun(B, USER_B, new Date('2027-01-01T06:00:00Z'));
      expect(await dailyTick('2027-01-02T08:01:00Z').run()).toEqual({
        started: 0,
        skipped: 1,
        failed: 0,
      });
      expect(await runOf(run)).toEqual({
        next_run_at: new Date('2027-01-03T06:00:00Z'),
        last_run_at: null,
      });
      expect(await jobs()).toEqual([]);
      expect(output).toContain('A scheduled run was skipped');
      expect(output).toContain('"code":"late"');
    });

    test('across the clock change, the latest 08:00 is an hour earlier in UTC', async () => {
      // Due on 28 April (UTC+2); back at 09:00 on 30 April, the first day of summer time (UTC+3).
      const run = await nudgeRun(B, USER_B, new Date('2027-04-28T06:00:00Z'));
      expect(await dailyTick('2027-04-30T06:00:00Z').run()).toMatchObject({ started: 1 });
      const latest = new Date('2027-04-30T05:00:00Z');
      expect((await jobs()).map(({ singleton_key }) => singleton_key)).toEqual([
        `${run}:${latest.toISOString()}`,
      ]);
      expect(await runOf(run)).toEqual({
        next_run_at: new Date('2027-05-01T05:00:00Z'),
        last_run_at: latest,
      });
    });
  });

  test('stops a run whose kind has no trigger or whose rule is not its kind', async () => {
    const noTrigger = await nudgeRun(A, USER_A, minutes(-1), { kind: 'review_inbox' });
    const wrongRule = await nudgeRun(B, USER_B, minutes(-1), {
      ruleId: nudgeRuleId(B, USER_B, 'review_inbox'),
    });
    expect(await tick().run()).toEqual({ started: 0, skipped: 2, failed: 0 });
    expect(await runOf(noTrigger)).toEqual({ next_run_at: null, last_run_at: null });
    expect(await runOf(wrongRule)).toEqual({ next_run_at: null, last_run_at: null });
    expect(await jobs()).toEqual([]);
  });

  test('leaves runs not due yet and runs of kinds it has no handler for', async () => {
    const later = await nudgeRun(A, USER_A, minutes(1));
    await owner.query(
      `INSERT INTO scheduled_runs (id, tenant_id, user_id, rule_id, kind, next_run_at)
        VALUES (gen_random_uuid(), $1, $2, gen_random_uuid(), 'reminder', $3)`,
      [A, USER_A, minutes(-5)],
    );
    expect(await tick().run()).toEqual({ started: 0, skipped: 0, failed: 0 });
    expect(await runOf(later)).toEqual({ next_run_at: minutes(1), last_run_at: null });
  });

  test('a run that fails stays due and does not stop the runs of other tenants', async () => {
    const nudges = evaluation().runs();
    const failingInB: RunHandler = {
      kind: 'nudge',
      plan: (run, tx, now) =>
        run.tenantId === B ? Promise.reject(new Error('boom')) : nudges.plan(run, tx, now),
    };
    // B waits longest, so it goes first.
    const inB = await nudgeRun(B, USER_B, minutes(-10));
    const inA = await nudgeRun(A, USER_A, minutes(-1));
    expect(await tick([failingInB]).run()).toEqual({ started: 1, skipped: 0, failed: 1 });
    expect(await runOf(inB)).toEqual({ next_run_at: minutes(-10), last_run_at: null });
    expect((await jobs()).map(({ data }) => data.run_id)).toEqual([inA]);
    expect(output).toContain('A scheduled run could not be started');
  });

  test('a job that cannot be sent leaves its run due', async () => {
    const run = await nudgeRun(A, USER_A, minutes(-1));
    const unsendable: RunHandler = {
      kind: 'nudge',
      plan: () => Promise.resolve({ job: { name: 'no.such.queue', data: {} }, next: minutes(60) }),
    };
    expect(await tick([unsendable]).run()).toMatchObject({ started: 0, failed: 1 });
    expect(await runOf(run)).toEqual({ next_run_at: minutes(-1), last_run_at: null });
  });

  test('stops between tenants when pg-boss aborts it', async () => {
    await nudgeRun(A, USER_A, minutes(-1));
    const aborted = AbortSignal.abort();
    expect(await tick().run(aborted)).toEqual({ started: 0, skipped: 0, failed: 0, stopped: true });
  });
});

describe('nudge.evaluate', () => {
  test('runs the trigger in the user’s tenant and zone and hands over the candidates, best first', async () => {
    const due = minutes(-1);
    const result = await evaluation().evaluate(job(A, USER_A, testId(9), due));
    expect(result).toEqual({ proposed: 2, duplicates: 0 });
    expect(seen).toEqual([
      expect.objectContaining({
        tenantId: A,
        userId: USER_A,
        dueAt: due,
        now: NOW,
        zone: 'Asia/Dubai',
      }),
    ]);
    expect(batches).toEqual([
      {
        tenantId: A,
        userId: USER_A,
        kind: 'deadline_risk',
        dueAt: due,
        now: NOW,
        zone: 'Asia/Dubai',
        nudges: [
          {
            kind: 'deadline_risk',
            subject: { type: 'workspace', id: WS_A1 },
            score: 0.9,
            dedupe_key: `nudge:deadline_risk:workspace:${WS_A1}`,
            cooldown_h: 72,
            data: {},
          },
          expect.objectContaining({ subject: { type: 'workspace', id: WS_A2 }, score: 0.4 }),
        ],
      },
    ]);
  });

  test('a trigger sees only the rows of its tenant; a user without settings is in Cairo', async () => {
    await evaluation().evaluate(job(B, USER_B, testId(9), minutes(-1)));
    expect(seen[0]?.zone).toBe('Africa/Cairo');
    expect(batches[0]?.nudges.map(({ subject }) => subject.id)).toEqual([WS_B]);
  });

  test('leaves out candidates stored as a notification already, and repeats of a key', async () => {
    await owner.query(
      `INSERT INTO notifications (id, tenant_id, user_id, kind, dedupe_key)
        VALUES (gen_random_uuid(), $1, $2, 'deadline_risk', $3)`,
      [A, USER_A, `nudge:deadline_risk:workspace:${WS_A1}`],
    );
    propose = async (context) => [
      ...(await everyWorkspace(context)),
      { subject: { type: 'workspace', id: WS_A2 }, score: 0.7, dedupe_key: `workspace:${WS_A2}` },
    ];
    expect(await evaluation().evaluate(job(A, USER_A, testId(9), minutes(-1)))).toEqual({
      proposed: 1,
      duplicates: 2,
    });
    // Of two with the same key, the better.
    expect(batches[0]?.nudges).toEqual([
      expect.objectContaining({ subject: { type: 'workspace', id: WS_A2 }, score: 0.7 }),
    ]);
  });

  test('the key of another tenant’s notification is not this tenant’s', async () => {
    await owner.query(
      `INSERT INTO notifications (id, tenant_id, user_id, kind, dedupe_key)
        VALUES (gen_random_uuid(), $1, $2, 'deadline_risk', $3)`,
      [B, USER_B, `nudge:deadline_risk:workspace:${WS_A1}`],
    );
    expect(await evaluation().evaluate(job(A, USER_A, testId(9), minutes(-1)))).toEqual({
      proposed: 2,
      duplicates: 0,
    });
  });

  test('a retry proposes nothing that the first try stored', async () => {
    const retried = job(A, USER_A, testId(9), minutes(-1));
    expect(await evaluation(storing).evaluate(retried)).toEqual({ proposed: 2, duplicates: 0 });
    expect(await evaluation(storing).evaluate(retried)).toEqual({ proposed: 0, duplicates: 2 });
    const { rows } = await owner.query('SELECT count(*)::int AS count FROM notifications');
    expect(rows).toEqual([{ count: 2 }]);
  });

  test('proposes nothing when the trigger finds nothing', async () => {
    propose = () => Promise.resolve([]);
    expect(await evaluation().evaluate(job(A, USER_A, testId(9), minutes(-1)))).toEqual({
      proposed: 0,
      duplicates: 0,
    });
    expect(batches).toEqual([]);
  });

  test('fails on a candidate that is not valid, and stores nothing', async () => {
    propose = async (context) => [
      ...(await everyWorkspace(context)),
      { subject: { type: 'workspace', id: WS_A2 }, score: 2, dedupe_key: 'x' },
    ];
    await expect(
      evaluation(storing).evaluate(job(A, USER_A, testId(9), minutes(-1))),
    ).rejects.toThrow();
    expect(batches).toEqual([]);
  });

  test('a sink that fails undoes what it wrote, so the retry starts clean', async () => {
    const failing: NudgeSink = {
      offer: async (batch) => {
        await storing.offer(batch);
        throw new Error('boom');
      },
    };
    await expect(
      evaluation(failing).evaluate(job(A, USER_A, testId(9), minutes(-1))),
    ).rejects.toThrow('boom');
    const { rows } = await owner.query('SELECT count(*)::int AS count FROM notifications');
    expect(rows).toEqual([{ count: 0 }]);
  });
});

test('from a due run to the candidates: the tick’s job is the evaluation', async () => {
  const due = NOW;
  await nudgeRun(A, USER_A, due);
  await tick().run();
  const [fetched] = await boss.fetch<EvaluationJob>(NUDGE_EVALUATE);
  expect(fetched).toBeDefined();
  const sink = { offer: vi.fn<NudgeSink['offer']>(() => Promise.resolve()) };
  await evaluation(sink).evaluate(fetched?.data);
  expect(sink.offer).toHaveBeenCalledOnce();
  expect(sink.offer.mock.calls[0]?.[0]).toMatchObject({ tenantId: A, userId: USER_A, dueAt: due });
});
