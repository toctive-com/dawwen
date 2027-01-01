// SPDX-License-Identifier: AGPL-3.0-only
// `people.interaction` end to end (T3.6-04, F3.6 AC4): a command puts a person on a note and sends the job in its
// transaction through the API's sender; the worker's pg-boss picks it up and moves `last_interaction_at`.
import { createItem } from '@dawwen/core';
import {
  createDatabase,
  createJobSender,
  type Database,
  migrate,
  PERSON_INTERACTION,
  runCommand,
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
  app = createDatabase(database.appUrl, { max: 2, onError: () => undefined });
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
    policy: 'stately',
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
