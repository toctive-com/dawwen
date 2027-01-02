// SPDX-License-Identifier: AGPL-3.0-only
// The materialization of nudge runs on a real Postgres (E3 F3.7 Behavior 2, 02-architecture §7.2, T3.7-02): one
// `scheduled_runs` row per trigger in the user's zone, work days and prayer holds; recomputed when `settings.update`
// moves the clock (the command sends `nudge.materialize`); idempotent, tenant-scoped, safe beside the tick and other
// materializers.
import { deterministicId, nudgeRuleId, updateSettings } from '@dawwen/core';
import {
  createDatabase,
  type Database,
  type Job,
  type JobQueue,
  migrate,
  NUDGE_MATERIALIZE,
  runCommand,
} from '@dawwen/db';
import { createLogger } from '@dawwen/observability';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { SchedulerTick } from '../scheduler.js';
import { NUDGE_EVALUATE, nudgeRunHandler } from './evaluate.js';
import { materializeNudgeRuns, NudgeMaterializer } from './materialize.js';
import { TriggerRegistry } from './registry.js';
import type { NudgeTrigger } from './trigger.js';

/** Tuesday 5 January 2027, 10:00 in Cairo (UTC+2). Cairo's Dhuhr: 10:00 UTC that day, 10:01 UTC the next. */
const NOW = new Date('2027-01-05T08:00:00Z');
const at = (iso: string) => new Date(iso);
const [A, B] = [testId(1), testId(2)];
const [USER_A, USER_B, USER_C] = [testId(3), testId(4), testId(5)];
let next = 1000;
const newId = () => testId(next++);

const hourly: NudgeTrigger = {
  kind: 'deadline_risk',
  schedule: { kind: 'interval', minutes: 60 },
  evaluate: () => Promise.resolve([]),
};
/** Daily at 12:05 on work days: five minutes after Dhuhr in Cairo in January. */
const afterDhuhr: NudgeTrigger = {
  kind: 'review_inbox',
  schedule: { kind: 'daily', at: '12:05', days: 'work_days' },
  evaluate: () => Promise.resolve([]),
};
const registry = new TriggerRegistry([hourly, afterDhuhr]);

const log = createLogger({ service: 'worker', level: 'silent' });
let postgres: TestPostgres;
let owner: pg.Client;
let ownerUrl: string;
let app: Database;
let ops: Database;
let boss: PgBoss;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  ownerUrl = urls.ownerUrl;
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  app = createDatabase(urls.appUrl, { max: 8, onError: () => undefined });
  ops = createDatabase(urls.opsUrl, { max: 2, onError: () => undefined });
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
  for (const [user, tenant, email] of [
    [USER_A, A, 'a@example.com'],
    [USER_C, A, 'c@example.com'],
    [USER_B, B, 'b@example.com'],
  ] as const) {
    await owner.query(
      `INSERT INTO users (id, tenant_id, email, display_name, locale, timezone, role)
        VALUES ($1, $2, $3, 'x', 'ar', 'Africa/Cairo', $4)`,
      [user, tenant, email, user === USER_C ? 'member' : 'owner'],
    );
  }
}, 120_000);
afterAll(async () => {
  await boss?.stop({ graceful: false });
  await Promise.all([app?.close(), ops?.close(), owner?.end()]);
  await postgres?.stop();
}, CONTAINER_STOP_MS);
beforeEach(async () => {
  await owner.query('TRUNCATE scheduled_runs, user_settings CASCADE');
  await owner.query('DELETE FROM pgboss.job WHERE name = $1', [NUDGE_EVALUATE]);
  for (const [user, tenant] of [
    [USER_A, A],
    [USER_C, A],
    [USER_B, B],
  ] as const) {
    await owner.query(
      `INSERT INTO user_settings (id, tenant_id, user_id, locale, timezone)
        VALUES ($1, $2, $3, 'ar', 'Africa/Cairo')`,
      [deterministicId(tenant, 'user_settings', user), tenant, user],
    );
  }
});

const materialize = (tenantId: string, userId: string, clock: Date | (() => Date) = NOW) =>
  app.withTenant({ tenantId, userId }, (tx) =>
    materializeNudgeRuns(tx, {
      tenantId,
      userId,
      clock: typeof clock === 'function' ? clock : () => clock,
      registry,
    }),
  );

interface RunRow {
  kind: string;
  next_run_at: Date | null;
  lock_version: number;
}
/** The nudge runs of a user, by kind. */
async function runsOf(userId: string): Promise<Record<string, RunRow>> {
  const { rows } = await owner.query<RunRow & { rule_id: string; tenant_id: string }>(
    `SELECT payload->>'kind' AS kind, next_run_at, lock_version, rule_id, tenant_id
      FROM scheduled_runs WHERE user_id = $1 AND kind = 'nudge' ORDER BY 1`,
    [userId],
  );
  for (const row of rows) {
    // Each row names the rule of its kind (02 §2.8, §7.2).
    expect(row.rule_id).toBe(nudgeRuleId(row.tenant_id, userId, row.kind as 'deadline_risk'));
  }
  return Object.fromEntries(rows.map((row) => [row.kind, row]));
}
const timesOf = async (userId: string) =>
  Object.fromEntries(
    Object.entries(await runsOf(userId)).map(([kind, row]) => [kind, row.next_run_at]),
  );

/** `settings.update` as the API runs it, recording the jobs it sends. */
async function updateAs(
  tenantId: string,
  userId: string,
  args: Parameters<typeof runCommand<typeof updateSettings.args, typeof updateSettings.touches>>[2],
): Promise<Job[]> {
  const sent: Job[] = [];
  const jobs: JobQueue = {
    send: (_tx, job) => {
      sent.push(job);
      return Promise.resolve();
    },
  };
  await app.withTenant({ tenantId, userId }, (tx) =>
    runCommand(tx, updateSettings, args, {
      session: { tenantId, userId },
      origin: {
        source: 'ui',
        actor: { kind: 'user', user_id: userId },
        ref: { command_id: newId() },
      },
      now: NOW,
      newId,
      jobs,
    }),
  );
  return sent;
}

describe('materializeNudgeRuns', () => {
  test('one run per trigger, at its next time in the user’s zone', async () => {
    expect(await materialize(A, USER_A)).toEqual({ created: 2, moved: 0, stopped: 0 });
    expect(await timesOf(USER_A)).toEqual({
      deadline_risk: at('2027-01-05T09:00:00Z'),
      review_inbox: at('2027-01-05T10:05:00Z'),
    });
  });

  test('idempotent: a second call writes nothing, not even the version', async () => {
    await materialize(A, USER_A);
    const before = await runsOf(USER_A);
    expect(await materialize(A, USER_A)).toEqual({ created: 0, moved: 0, stopped: 0 });
    expect(await runsOf(USER_A)).toEqual(before);
  });

  test('tenant-scoped: the runs of one user leave the other users and tenants alone', async () => {
    await materialize(A, USER_A);
    expect(await runsOf(USER_C)).toEqual({});
    expect(await runsOf(USER_B)).toEqual({});
    // In tenant B's scope, the rows of tenant A are not there to change.
    await materialize(B, USER_B);
    expect(Object.keys(await runsOf(USER_B))).toEqual(['deadline_risk', 'review_inbox']);
    const { rows } = await owner.query<{ tenant_id: string }>(
      'SELECT DISTINCT tenant_id FROM scheduled_runs WHERE user_id = $1',
      [USER_B],
    );
    expect(rows).toEqual([{ tenant_id: B }]);
  });

  test('concurrent materializers write each run once, with one time', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => materialize(A, USER_A)));
    expect(results.reduce((sum, { created }) => sum + created, 0)).toBe(2);
    expect(results.reduce((sum, { moved }) => sum + moved, 0)).toBe(0);
    const { rows } = await owner.query<{ count: string }>(
      'SELECT count(*) FROM scheduled_runs WHERE user_id = $1',
      [USER_A],
    );
    expect(rows[0]?.count).toBe('2');
    expect(await timesOf(USER_A)).toEqual({
      deadline_risk: at('2027-01-05T09:00:00Z'),
      review_inbox: at('2027-01-05T10:05:00Z'),
    });
  });

  test('a run that is due is left to the tick, which moves it with the new clock', async () => {
    await materialize(A, USER_A);
    await owner.query(
      `UPDATE scheduled_runs SET next_run_at = $2 WHERE user_id = $1 AND payload->>'kind' = 'review_inbox'`,
      [USER_A, at('2027-01-05T07:59:00Z')],
    );
    await owner.query(`UPDATE user_settings SET timezone = 'Asia/Dubai' WHERE user_id = $1`, [
      USER_A,
    ]);
    await materialize(A, USER_A);
    expect((await timesOf(USER_A))['review_inbox']).toEqual(at('2027-01-05T07:59:00Z'));

    const tick = new SchedulerTick(boss, app, ops, log, () => NOW, [nudgeRunHandler(registry)]);
    expect(await tick.run()).toMatchObject({ started: 1 });
    // 12:00 in Dubai now: 12:05 Dubai today (08:05 UTC).
    expect((await timesOf(USER_A))['review_inbox']).toEqual(at('2027-01-05T08:05:00Z'));
  });

  describe('a tick that holds a run while it fires it', () => {
    /** 09:00 UTC, the hourly run's time. */
    const X = at('2027-01-05T09:00:00Z');
    const ms = (count: number) => new Date(X.getTime() + count);

    /**
     * The tick's transaction on its own connection: locks the hourly run, lets the materializer start and wait for
     * it, fires the run (moves it to the next hour with `last_run_at` = X) and commits. `moveClock` runs while the
     * materializer waits.
     */
    async function fireWhileMaterializing(clock: () => Date, moveClock: () => void) {
      const tick = new pg.Client({ connectionString: ownerUrl });
      await tick.connect();
      try {
        await tick.query('BEGIN');
        await tick.query(
          `SELECT id FROM scheduled_runs WHERE user_id = $1 AND payload->>'kind' = 'deadline_risk' FOR UPDATE`,
          [USER_A],
        );
        const materializing = materialize(A, USER_A, clock);
        // Until the materializer waits for the row.
        let waited = false;
        for (let tries = 0; tries < 100 && !waited; tries++) {
          const { rows } = await owner.query<{ waiting: string }>(
            // pg_locks shows every session's waits, whatever role reads it.
            `SELECT count(*) AS waiting FROM pg_locks WHERE NOT granted`,
          );
          waited = rows[0]?.waiting !== '0';
          if (!waited) await new Promise((resolve) => setTimeout(resolve, 20));
        }
        expect(waited).toBe(true);
        moveClock();
        await tick.query(
          `UPDATE scheduled_runs SET next_run_at = $2, last_run_at = $3, lock_version = lock_version + 1
            WHERE user_id = $1 AND payload->>'kind' = 'deadline_risk'`,
          [USER_A, at('2027-01-05T10:00:00Z'), X],
        );
        await tick.query('COMMIT');
        return await materializing;
      } finally {
        await tick.end();
      }
    }

    beforeEach(async () => {
      await materialize(A, USER_A, ms(-60_000));
      expect((await timesOf(USER_A))['deadline_risk']).toEqual(X);
    });

    test('the materializer reads the time after the wait, so the fired run is not put back', async () => {
      let now = ms(-500);
      const result = await fireWhileMaterializing(
        () => now,
        () => (now = ms(500)),
      );
      expect(result.moved).toBe(0);
      expect((await timesOf(USER_A))['deadline_risk']).toEqual(at('2027-01-05T10:00:00Z'));
    });

    test('a clock behind the tick’s still writes no time at or before the last run', async () => {
      // Another worker's clock, half a second behind the one that fired the run.
      const result = await fireWhileMaterializing(
        () => ms(-500),
        () => undefined,
      );
      expect(result.moved).toBe(0);
      expect((await timesOf(USER_A))['deadline_risk']).toEqual(at('2027-01-05T10:00:00Z'));
    });
  });

  test('a settings change still in its transaction is waited for and read', async () => {
    // What makes a dropped `nudge.materialize` (queue `stately`, one already waiting) safe: the waiting job runs
    // after the command that changed the settings, or waits for it.
    await materialize(A, USER_A);
    const command = new pg.Client({ connectionString: ownerUrl });
    await command.connect();
    try {
      await command.query('BEGIN');
      await command.query(`UPDATE user_settings SET timezone = 'Asia/Dubai' WHERE user_id = $1`, [
        USER_A,
      ]);
      const materializing = materialize(A, USER_A);
      let waited = false;
      for (let tries = 0; tries < 100 && !waited; tries++) {
        const { rows } = await owner.query<{ waiting: string }>(
          'SELECT count(*) AS waiting FROM pg_locks WHERE NOT granted',
        );
        waited = rows[0]?.waiting !== '0';
        if (!waited) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(waited).toBe(true);
      await command.query('COMMIT');
      expect(await materializing).toEqual({ created: 0, moved: 1, stopped: 0 });
      // 12:05 in Dubai today.
      expect((await timesOf(USER_A))['review_inbox']).toEqual(at('2027-01-05T08:05:00Z'));
    } finally {
      await command.end();
    }
  });

  test('a run whose kind no trigger serves any more stops', async () => {
    await materialize(A, USER_A);
    const fewer = new TriggerRegistry([hourly]);
    const result = await app.withTenant({ tenantId: A, userId: USER_A }, (tx) =>
      materializeNudgeRuns(tx, { tenantId: A, userId: USER_A, clock: () => NOW, registry: fewer }),
    );
    expect(result).toEqual({ created: 0, moved: 0, stopped: 1 });
    expect((await timesOf(USER_A))['review_inbox']).toBeNull();
    // Served again: it starts again.
    expect(await materialize(A, USER_A)).toEqual({ created: 0, moved: 1, stopped: 0 });
  });

  test('summer time: a run materialized before the clocks move is at the new offset', async () => {
    // Thursday 29 April 2027 12:00 in Cairo (UTC+2); Friday 30 April is summer time (UTC+3).
    await materialize(A, USER_A, at('2027-04-29T10:30:00Z'));
    expect((await timesOf(USER_A))['review_inbox']).toEqual(at('2027-04-30T09:05:00Z'));
  });
});

describe('recompute on a settings change (settings.update → nudge.materialize)', () => {
  const materializer = () => new NudgeMaterializer(boss, app, ops, log, () => NOW, registry);

  test('each change of the clock sends the job, and the job moves the runs', async () => {
    const worker = materializer();
    await materialize(A, USER_A);
    const expectJob = (sent: Job[]) => {
      expect(sent).toEqual([
        {
          name: NUDGE_MATERIALIZE,
          data: { tenant_id: A, user_id: USER_A },
          singletonKey: USER_A,
        },
      ]);
      return worker.user(sent[0]?.data);
    };

    // Religious features on: Dhuhr's quiet minutes hold the 12:05 run until 12:15 (10:15 UTC).
    await expectJob(
      await updateAs(A, USER_A, { group: 'general', patch: { religious_features_enabled: true } }),
    );
    expect((await timesOf(USER_A))['review_inbox']).toEqual(at('2027-01-05T10:15:00Z'));

    // Tuesday off: Wednesday 12:05, held until Dhuhr (10:01 UTC) + 15.
    await expectJob(
      await updateAs(A, USER_A, { group: 'time_prefs', patch: { work_days: [0, 1, 3, 4, 5, 6] } }),
    );
    expect((await timesOf(USER_A))['review_inbox']).toEqual(at('2027-01-06T10:16:00Z'));

    // A longer quiet after the adhan, while the master switch (not part of this change) is on.
    await expectJob(
      await updateAs(A, USER_A, { group: 'religious_prefs', patch: { prayer_quiet_min: 30 } }),
    );
    expect((await timesOf(USER_A))['review_inbox']).toEqual(at('2027-01-06T10:31:00Z'));

    // Travel to Dubai: Tuesday is over there too; Wednesday 12:05 Dubai is 08:05 UTC, before Cairo's Dhuhr.
    await expectJob(
      await updateAs(A, USER_A, { group: 'general', patch: { timezone: 'Asia/Dubai' } }),
    );
    expect(await timesOf(USER_A)).toEqual({
      deadline_risk: at('2027-01-05T09:00:00Z'),
      review_inbox: at('2027-01-06T08:05:00Z'),
    });

    // The city's own prayer times: Dubai's Dhuhr (about 08:30 UTC) does not hold 08:05 either, so nothing moves.
    const moved = await expectJob(
      await updateAs(A, USER_A, {
        group: 'general',
        patch: { location_city: 'Dubai', location_lat: 25.2, location_lng: 55.27 },
      }),
    );
    expect(moved).toEqual({ created: 0, moved: 0, stopped: 0 });
  });

  test('a change that moves no time sends no job', async () => {
    expect(await updateAs(A, USER_A, { group: 'general', patch: { locale: 'en' } })).toEqual([]);
    expect(
      await updateAs(A, USER_A, { group: 'notify_prefs', patch: { push_max_per_day: 10 } }),
    ).toEqual([]);
    expect(await updateAs(A, USER_A, { group: 'time_prefs', patch: { week_start: 0 } })).toEqual(
      [],
    );
  });

  test('the sweep materializes every user of every tenant, then changes nothing', async () => {
    const worker = materializer();
    expect(await worker.sweep()).toEqual({ users: 3, failed: 0 });
    for (const user of [USER_A, USER_B, USER_C]) {
      expect(Object.keys(await runsOf(user))).toEqual(['deadline_risk', 'review_inbox']);
    }
    const everyone = async () => {
      // One after the other: one client runs one query at a time.
      const all = [];
      for (const user of [USER_A, USER_B, USER_C]) all.push(await runsOf(user));
      return all;
    };
    const before = await everyone();
    await worker.sweep();
    expect(await everyone()).toEqual(before);
  });
});
