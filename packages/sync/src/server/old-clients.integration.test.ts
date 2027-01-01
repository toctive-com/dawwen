// SPDX-License-Identifier: AGPL-3.0-only
// The old-client test (02-architecture §3.4 rule 15, T0.7-23): the commands that the apps of each recorded release upload
// still run on this server. CI runs it on every pull request that touches the server and on `main`, nightly.yml every
// night. A failure means a change would refuse what installed apps have queued offline: add a version with an `upcast`
// instead (docs/commands.md).
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  type AnyCommand,
  COMMANDS,
  type CommandOutcome,
  type DeviceSession,
  UPLOAD_BATCH_MAX,
  uploadRequestSchema,
} from '@dawwen/core';
import { givenRow } from '@dawwen/core/contract';
import { type OldClientSet, oldClientSetSchema, recordOldClients } from '@dawwen/core/old-clients';
import {
  createDatabase,
  createRepo,
  type Database,
  type JobQueue,
  migrate,
  schema,
} from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { applyUpload } from './apply.js';

/** The recorded sets check what the commands change; where their jobs go is `apply.integration.test.ts`. */
const jobs: JobQueue = { send: () => Promise.resolve() };

const { devices, tenants, user_settings, users } = schema;

const FIXTURES = join(import.meta.dirname, '../../fixtures/old-clients');
const SETS: OldClientSet[] = readdirSync(FIXTURES)
  .filter((file) => file.endsWith('.json'))
  .sort()
  .map((file) => {
    const set = oldClientSetSchema.parse(JSON.parse(readFileSync(join(FIXTURES, file), 'utf8')));
    if (set.release !== basename(file, '.json')) throw new Error(`${file} is of ${set.release}`);
    return set;
  });

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let ids = 10_000;
let devicesMade = 0;
const newId = () => testId(ids++);
const now = () => new Date('2026-12-24T10:00:00.000Z');

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  db = createDatabase(appUrl, { max: 4, onError: () => undefined });
}, 120_000);

afterAll(async () => {
  await db?.close();
  await owner?.end();
  await postgres?.stop();
}, CONTAINER_STOP_MS);

/** A new tenant with its owner, the owner's default settings and one phone: what a fresh install syncs from. */
async function newDevice(): Promise<DeviceSession> {
  devicesMade += 1;
  const base = devicesMade * 100;
  const session = {
    tenantId: testId(base + 1),
    userId: testId(base + 2),
    deviceId: testId(base + 3),
  };
  await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [session.tenantId]);
  const all = drizzle(owner);
  const common = { tenant_id: session.tenantId, locale: 'ar', timezone: 'Africa/Cairo' } as const;
  await all.insert(tenants).values({ id: session.tenantId, name: 'x' });
  await all.insert(users).values({
    ...common,
    id: session.userId,
    email: `owner-${String(devicesMade)}@example.com`,
    display_name: 'x',
    role: 'owner',
  });
  await all
    .insert(user_settings)
    .values({ ...common, id: testId(base + 4), user_id: session.userId });
  await all.insert(devices).values({
    id: session.deviceId,
    tenant_id: session.tenantId,
    user_id: session.userId,
    platform: 'web',
    form_factor: 'web',
    locale: 'ar',
  });
  return session;
}

/** Uploads the set in order, as full batches, like the device's queue drains, and pairs each outcome with its command. */
async function replay(set: OldClientSet, commands: readonly AnyCommand[] = COMMANDS) {
  const session = await newDevice();
  // What the devices held before they uploaded, as the server synced it down.
  await db.withTenant(session, async (tx) => {
    const repo = createRepo(tx, session.tenantId, { kind: 'user', user_id: session.userId });
    for (const { table, row } of set.given ?? []) {
      await repo.insert(table, givenRow(row, session));
    }
  });
  const results: { source: string; name: string; outcome: CommandOutcome | undefined }[] = [];
  for (let start = 0; start < set.commands.length; start += UPLOAD_BATCH_MAX) {
    const batch = set.commands.slice(start, start + UPLOAD_BATCH_MAX);
    const envelopes = batch.map(({ name, v, args }, index) => ({
      id: newId(),
      name,
      v,
      args,
      client_seq: start + index,
      issued_at: '2026-12-24T09:00:00.000Z',
      device_id: session.deviceId,
      build_id: set.build_id,
    }));
    const request = uploadRequestSchema.parse({
      sent_at: '2026-12-24T09:30:00.000Z',
      commands: envelopes,
    });
    const outcomes = await applyUpload({ db, session, now, newId, jobs, commands }, request);
    batch.forEach(({ source, name }, index) =>
      results.push({ source, name, outcome: outcomes[index] }),
    );
  }
  return results;
}

/** `name (source): status error` for every command that the server did not run. */
const refusedIn = (results: Awaited<ReturnType<typeof replay>>) =>
  results
    .filter(({ outcome }) => outcome?.status !== 'applied' && outcome?.status !== 'reconciled')
    .map(
      ({ name, source, outcome }) =>
        `${name} (${source}): ${outcome?.status ?? 'no outcome'} ${outcome?.error_code ?? ''}`,
    );

// A replay applies every recorded command through a database, and the list grows with each command; on a CI
// runner shared with the other integration suites it went past the default 30 s.
const REPLAY_MS = 120_000;

test('there is a recorded set to replay', () => {
  expect(SETS.map(({ release }) => release)).toContain('baseline');
});

describe.each(SETS.map((set) => [set.release, set] as const))('the apps of %s', (_, set) => {
  test(
    '[F0.7-AC18] every command they upload is still applied, or upcast and applied',
    async () => {
      expect(refusedIn(await replay(set))).toEqual([]);
    },
    REPLAY_MS,
  );
});

test(
  '[F0.7-AC18] the set that this commit would record is applied, given rows included',
  async () => {
    const set = recordOldClients({ release: 'v0.0.0', commit: 'a'.repeat(40), buildId: 'web-0' });
    expect(set.given?.length).toBeGreaterThan(0);
    expect(refusedIn(await replay(set))).toEqual([]);
  },
  REPLAY_MS,
);

test(
  '[F0.7-AC18] a server that no longer knows a recorded command fails the replay',
  async () => {
    const [set] = SETS;
    if (!set) throw new Error('No set');
    const removed = set.commands[0]?.name;
    const refused = refusedIn(
      await replay(
        set,
        COMMANDS.filter(({ name }) => name !== removed),
      ),
    );
    expect(refused.length).toBe(set.commands.filter(({ name }) => name === removed).length);
    expect(refused[0]).toMatch(/rejected E_UNKNOWN_COMMAND$/);
  },
  REPLAY_MS,
);
