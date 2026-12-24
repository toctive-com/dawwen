// SPDX-License-Identifier: AGPL-3.0-only
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createDatabase, type Database } from './database.js';
import { migrate } from './migrate.js';
import { action_groups, action_log, tenants, users } from './schema/index.js';
import { sweepWindows } from './sweep.js';

const now = new Date('2026-12-20T01:30:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

let postgres: TestPostgres;
let owner: pg.Client;
let ops: Database;
let app: Database;
beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  const options = { max: 1, onError: () => undefined };
  ops = createDatabase(urls.opsUrl, options);
  app = createDatabase(urls.appUrl, options);
  const db = drizzle(owner);
  for (const tenant of [1, 2]) {
    const tenant_id = testId(tenant);
    const user_id = testId(10 + tenant);
    await db.insert(tenants).values({ id: tenant_id, name: `${tenant}` });
    await db.insert(users).values({
      id: user_id,
      tenant_id,
      email: 'mona@example.com',
      display_name: 'منى',
      locale: 'ar',
      timezone: 'Africa/Cairo',
      role: 'owner',
    });
    // Ages in days, and the flag before the sweep.
    const rows = [
      [0, true],
      [6.9, true],
      [7.1, true],
      [8, true],
      [400, true],
      [3, false],
    ] as const;
    for (const [n, [age, in_window]] of rows.entries()) {
      const id = testId(tenant * 100 + n);
      const common = { id, tenant_id, user_id, in_window };
      await db.insert(action_groups).values({
        ...common,
        actor: { kind: 'system' },
        source: 'ui',
        created_at: daysAgo(age),
      });
      await db.insert(action_log).values({
        ...common,
        group_id: id,
        seq: 0,
        command: 'workspace.update',
        entity_type: 'workspace',
        entity_id: id,
        after: {},
        at: daysAgo(age),
      });
    }
  }
}, 120_000);
afterAll(async () => {
  await Promise.all([ops.close(), app.close(), owner.end()]);
  await postgres.stop();
}, CONTAINER_STOP_MS);

const flags = async (table: string) =>
  (
    await owner.query<{ in_window: boolean }>(`SELECT in_window FROM ${table} ORDER BY id`)
  ).rows.map((row) => row.in_window);
const SWEPT = [true, true, false, false, false, true];

test('rows leave and enter their window in every tenant, in batches, also after a stop', async () => {
  // The second batch fails. What was committed before stays.
  let batches = 0;
  await expect(
    sweepWindows(ops, {
      now,
      batch: 2,
      onBatch: () => {
        batches += 1;
        if (batches === 2) throw new Error('stopped');
      },
    }),
  ).rejects.toThrow('stopped');

  const flips: [string, number][] = [];
  const onBatch = (table: string, rows: number) => flips.push([table, rows]);
  await sweepWindows(ops, { now, batch: 2, onBatch });
  for (const table of ['action_groups', 'action_log']) {
    expect(await flags(table)).toEqual([...SWEPT, ...SWEPT]);
  }
  // Four rows change in each table of each tenant; the first run did four of them.
  expect(flips.reduce((sum, [, rows]) => sum + rows, 0)).toBe(12);
  expect(Math.max(...flips.map(([, rows]) => rows))).toBe(2);

  flips.length = 0;
  await sweepWindows(ops, { now, onBatch });
  expect(flips).toEqual([]);
});

test('the application role cannot sweep', async () => {
  await expect(sweepWindows(app, { now: daysAgo(-30) })).rejects.toMatchObject({ code: '42501' });
  expect(await flags('action_log')).toEqual([...SWEPT, ...SWEPT]);
});
