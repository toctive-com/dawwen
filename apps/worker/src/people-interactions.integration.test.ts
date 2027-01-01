// SPDX-License-Identifier: AGPL-3.0-only
// `people.interaction` end to end (T3.6-04, F3.6 AC4): a command puts a person on a note and sends the job in its
// transaction through the API's sender; the worker's pg-boss picks it up and moves `last_interaction_at`.
import { createItem } from '@dawwen/core';
import {
  createDatabase,
  createJobSender,
  type Database,
  migrate,
  type JobQueue,
  PERSON_INTERACTION,
  type PersonInteractionJob,
  runCommand,
  SENT_QUEUES,
  type Transaction,
} from '@dawwen/db';
import { createLogger } from '@dawwen/observability';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestDatabase, type TestPostgres } from '@dawwen/testing/postgres';
import { NestFactory } from '@nestjs/core';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { PeopleInteractions } from './people-interactions.js';
import { WorkerModule } from './worker.module.js';

const A = testId(1);
const USER = testId(11);
const WORKSPACE = testId(21);
const actor = { kind: 'user' as const, user_id: USER };

const log = createLogger({ service: 'worker', level: 'silent' });
let postgres: TestPostgres;
let database: TestDatabase;
let owner: pg.Client;
let app: Database;
let next = 1000;
const newId = () => testId(next++);

beforeAll(async () => {
  postgres = await startPostgres();
  database = await postgres.createDatabase();
  await migrate(database.ownerUrl);
  owner = new pg.Client({ connectionString: database.ownerUrl });
  await owner.connect();
  app = createDatabase(database.appUrl, { max: 4, onError: () => undefined });
  await owner.query(`INSERT INTO tenants (id, name) VALUES ($1, 'a')`, [A]);
  await owner.query(
    `INSERT INTO users (id, tenant_id, email, display_name, locale, timezone, role)
      VALUES ($1, $2, 'a@example.com', 'x', 'ar', 'Africa/Cairo', 'owner')`,
    [USER, A],
  );
  await owner.query(
    `INSERT INTO workspaces (id, tenant_id, name, name_norm, kind, color, icon, sort_key, created_by)
      VALUES ($1, $2, 'المحل', 'المحل', 'business', 'blue', 'store', 'a0', $3)`,
    [WORKSPACE, A, actor],
  );
}, 120_000);
afterAll(async () => {
  await Promise.all([app?.close(), owner?.end()]);
  await postgres?.stop();
}, CONTAINER_STOP_MS);

const createWorker = () =>
  NestFactory.createApplicationContext(
    WorkerModule.forRoot({ DATABASE_URL: database.appUrl, OPS_DATABASE_URL: database.opsUrl }, log),
    { logger: false, abortOnError: false },
  );

async function person(): Promise<string> {
  const id = newId();
  await owner.query(
    `INSERT INTO people (id, tenant_id, display_name, created_by) VALUES ($1, $2, 'حسن', $3)`,
    [id, A, actor],
  );
  return id;
}

const session = { tenantId: A, userId: USER };

/** `items.create` of a note with the person, in `tx`, sending its jobs to `jobs`. */
const noteWith = (tx: Transaction, personId: string, jobs: JobQueue) =>
  runCommand(
    tx,
    createItem,
    {
      id: newId(),
      workspace_id: WORKSPACE,
      type: 'note',
      title: 'كلم حسن',
      person_ids: [personId],
    },
    {
      session,
      origin: { source: 'ui', actor, ref: { command_id: newId() } },
      now: new Date(),
      newId,
      jobs,
    },
  );

/** When the person was put on their latest note. */
const linkedAt = async (personId: string): Promise<Date | undefined> =>
  (
    await owner.query<{ at: Date }>(
      'SELECT max(created_at) AS at FROM item_people WHERE person_id = $1',
      [personId],
    )
  ).rows[0]?.at;

const lastOf = async (id: string): Promise<Date | null> =>
  (
    await owner.query<{ at: Date | null }>(
      'SELECT last_interaction_at AS at FROM people WHERE id = $1',
      [id],
    )
  ).rows[0]?.at ?? null;

test('[F3.6-AC4] last_interaction_at follows a new note with the person well within a minute', async () => {
  const worker = await createWorker();
  const boss = worker.get(PgBoss);
  expect(await boss.getQueue(PERSON_INTERACTION)).toMatchObject({
    policy: 'standard',
    retryLimit: 4,
    expireInSeconds: 60,
    deadLetter: 'dead_letters',
  });
  const jobs = createJobSender({ connectionString: database.appUrl, onError: () => undefined });
  try {
    const hassan = await person();
    const session = { tenantId: A, userId: USER };
    const started = Date.now();
    await app.withTenant(session, (tx) =>
      runCommand(
        tx,
        createItem,
        {
          id: newId(),
          workspace_id: WORKSPACE,
          type: 'note',
          title: 'كلم حسن',
          person_ids: [hassan],
        },
        {
          session,
          origin: { source: 'ui', actor, ref: { command_id: newId() } },
          now: new Date(),
          newId,
          jobs,
        },
      ),
    );
    await expect.poll(() => lastOf(hassan), { timeout: 20_000, interval: 250 }).not.toBeNull();
    expect(Date.now() - started).toBeLessThan(60_000);
    const at = await lastOf(hassan);
    // A job sent again, as a replay, writes nothing new.
    await boss.send(PERSON_INTERACTION, { tenant_id: A, person_id: hassan });
    await expect
      .poll(
        async () =>
          (await boss.findJobs(PERSON_INTERACTION)).every(({ state }) => state === 'completed'),
        { timeout: 20_000, interval: 250 },
      )
      .toBe(true);
    expect(await lastOf(hassan)).toEqual(at);
  } finally {
    await jobs.stop();
    await worker.close();
  }
}, 60_000);

test('a job that is not a tenant and a person fails without writing', async () => {
  const worker = await createWorker();
  try {
    const job = worker.get(PeopleInteractions);
    await expect(job.run({ tenant_id: A })).rejects.toThrow(PERSON_INTERACTION);
    await expect(job.run({ tenant_id: 'x', person_id: 'y' })).rejects.toThrow();
    const hassan = await person();
    // A person without interactions keeps NULL.
    await expect(job.run({ tenant_id: A, person_id: hassan })).resolves.toEqual({
      lastInteractionAt: null,
      moved: false,
    });
  } finally {
    await worker.close();
  }
}, 30_000);

test('a job claimed while another command that links the person is still open does not absorb its job', async () => {
  // A queue that only this test takes from, so the moments of the claims are the test's.
  const boss = new PgBoss({
    connectionString: database.appUrl,
    migrate: false,
    createSchema: false,
    supervise: false,
    schedule: false,
  });
  await boss.start();
  await boss.createQueue(PERSON_INTERACTION, SENT_QUEUES[PERSON_INTERACTION]);
  const jobs = createJobSender({ connectionString: database.appUrl, onError: () => undefined });
  const worker = new PeopleInteractions(boss, app, log, () => new Date());
  const claim = async () => {
    const [job] = await boss.fetch<PersonInteractionJob>(PERSON_INTERACTION);
    if (!job) throw new Error('No job waits');
    return job;
  };
  try {
    const hassan = await person();
    // C0 commits: its job waits, not yet claimed.
    await app.withTenant(session, (tx) => noteWith(tx, hassan, jobs));
    const first = await linkedAt(hassan);
    let stale: Promise<unknown> | undefined;
    // C1 links Hassan again and sends its job; before it commits, the worker claims C0's job and reads the rows.
    await app.withTenant(session, async (tx) => {
      await noteWith(tx, hassan, jobs);
      const j0 = await claim();
      const running = worker.run(j0.data).then(() => boss.complete(PERSON_INTERACTION, j0.id));
      stale = running;
      // The run either ends at once or waits for C1's lock on the person; either way it read before C1 commits.
      // pg_locks, not pg_stat_activity, whose query text another role cannot read. This container is this file's own.
      const waiting = async () => {
        const until = Date.now() + 10_000;
        while (Date.now() < until) {
          const { rows } = await owner.query('SELECT 1 FROM pg_locks WHERE NOT granted');
          if (rows.length > 0) return;
          await new Promise((done) => setTimeout(done, 20));
        }
        throw new Error('The run neither ended nor waited for the lock');
      };
      await Promise.race([running, waiting()]);
    });
    await stale;
    // C0's job saw C0's link only.
    expect(await lastOf(hassan)).toEqual(first);
    // C1's own job is still there, and it reads C1's link.
    const j1 = await claim();
    await worker.run(j1.data);
    await boss.complete(PERSON_INTERACTION, j1.id);
    const second = await linkedAt(hassan);
    expect(second?.getTime()).toBeGreaterThan(first?.getTime() ?? Infinity);
    expect(await lastOf(hassan)).toEqual(second);
  } finally {
    await jobs.stop();
    await boss.stop({ graceful: false });
  }
}, 60_000);
