// SPDX-License-Identifier: AGPL-3.0-only
// The Repo of the server keeps the same contract as the one of the devices (ADR-02).
import {
  COMMAND_CONTRACT,
  CONTRACT_DEVICE_ID,
  CONTRACT_OTHER_DEVICE_ID,
  type ContractBench,
  REPO_CONTRACT,
} from '@dawwen/core/contract';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { setTimeout } from 'node:timers/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, test } from 'vitest';
import { createDatabase, type Database } from '../database.js';
import { migrate } from '../migrate.js';
import { devices, tenants, user_settings, users } from '../schema/index.js';
import { createRepo } from './repo.js';

let postgres: TestPostgres;
let db: Database;
let bench: ContractBench;
let owner: pg.Client;

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  const session = { tenantId: testId(1), userId: testId(2) };
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [session.tenantId]);
  const all = drizzle(owner);
  const common = { tenant_id: session.tenantId, locale: 'ar', timezone: 'Africa/Cairo' } as const;
  await all.insert(tenants).values({ id: session.tenantId, name: 'x' });
  await all.insert(users).values({
    ...common,
    id: session.userId,
    email: 'a@example.com',
    display_name: 'x',
    role: 'owner',
  });
  await all.insert(user_settings).values({ ...common, id: testId(3), user_id: session.userId });
  // The devices that the timer commands name on their sessions (`CommandContext.deviceId`).
  await all.insert(devices).values(
    [CONTRACT_DEVICE_ID, CONTRACT_OTHER_DEVICE_ID].map((id) => ({
      id,
      tenant_id: session.tenantId,
      user_id: session.userId,
      platform: 'web' as const,
      form_factor: 'web' as const,
      locale: 'ar' as const,
    })),
  );

  db = createDatabase(appUrl, { max: 2, onError: () => undefined });
  let count = 100;
  const actor = { kind: 'user', user_id: session.userId } as const;
  bench = {
    session,
    newId: () => testId(count++),
    // The time of a row is the one of its transaction, in milliseconds.
    tick: () => setTimeout(5),
    transact: (work) =>
      db.withTenant(session, (tx) => work(createRepo(tx, session.tenantId, actor))),
  };
}, 120_000);
// The benches of the devices are new for every case; this one is shared. A user's focus sessions are one timeline
// (one open session, and no session starts before the latest end), so every case starts with none.
beforeEach(async () => {
  await owner.query('DELETE FROM time_entries; DELETE FROM focus_sessions');
});
afterAll(async () => {
  await owner.end();
  await db.close();
  await postgres.stop();
}, CONTAINER_STOP_MS);

test.each([...REPO_CONTRACT, ...COMMAND_CONTRACT])('$name', ({ run }) => run(bench));
