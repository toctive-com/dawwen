// SPDX-License-Identifier: AGPL-3.0-only
// `agent.confirmations_expire` on Postgres (E3 F3.4 Behavior 2, T3.4-02): every tenant's waiting calls past their window
// expire, in batches, at the moment the run started; calls still in their window and calls that are not waiting stay.
import { confirmationExpiresAt } from '@dawwen/core';
import { createDatabase, type Database, migrate } from '@dawwen/db';
import { createLogger } from '@dawwen/observability';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import {
  CONFIRMATIONS_EXPIRE,
  ConfirmationExpiry,
  EXPIRE_SECONDS,
  SCHEDULE,
} from './confirmation-expiry.js';

const [A, B] = [testId(1), testId(2)];
const userOf = (tenant: string) => (tenant === A ? testId(11) : testId(12));
const shown = new Date('2027-01-02T09:00:00.000Z');
const end = confirmationExpiresAt(shown);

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
let next = 1000;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  app = createDatabase(urls.appUrl, { max: 2, onError: () => undefined });
  ops = createDatabase(urls.opsUrl, { max: 1, onError: () => undefined });
  await owner.query(`INSERT INTO tenants (id, name) VALUES ($1, 'a'), ($2, 'b')`, [A, B]);
  for (const tenant of [A, B]) {
    await owner.query(
      `INSERT INTO users (id, tenant_id, email, display_name, locale, timezone, role)
        VALUES ($1, $2, $3, 'x', 'ar', 'Africa/Cairo', 'owner')`,
      [userOf(tenant), tenant, `${tenant}@example.com`],
    );
  }
}, 120_000);
afterAll(async () => {
  await Promise.all([app?.close(), ops?.close(), owner?.end()]);
  await postgres?.stop();
}, CONTAINER_STOP_MS);
afterEach(async () => {
  await owner.query(`DELETE FROM agent_tool_calls`);
  output = '';
});

/** A call of the tenant in `status`, whose card closes at `expiresAt`. */
async function callOf(tenant: string, expiresAt: Date, status = 'awaiting_confirmation') {
  const id = testId(next++);
  await owner.query(
    `INSERT INTO agent_tool_calls (id, tenant_id, user_id, conversation_id, turn_id, message_id, call_index,
        tool_name, args, risk, status, idempotency_key, preview, preview_fingerprint, expires_at, result)
      VALUES ($1, $2, $3, $1, $1, $1, 0, 'items.complete', '{}', 'bulk', $5, $6,
        '{"ar": "خلّص", "en": "Complete"}', 'f', $4, '{}')`,
    [id, tenant, userOf(tenant), expiresAt, status, `key-${id}`],
  );
  return id;
}

const statuses = async () =>
  new Map(
    (
      await owner.query<{ id: string; status: string }>(`SELECT id, status FROM agent_tool_calls`)
    ).rows.map(({ id, status }) => [id, status]),
  );

test('runs every five minutes, one at a time with at most one waiting, with retries and a dead letter', async () => {
  const boss = { createQueue: vi.fn(), updateQueue: vi.fn(), work: vi.fn(), schedule: vi.fn() };
  const job = new ConfirmationExpiry(boss as unknown as PgBoss, app, ops, log, () => end);
  await job.onApplicationBootstrap();
  expect(boss.createQueue).toHaveBeenCalledWith(CONFIRMATIONS_EXPIRE, { policy: 'stately' });
  expect(boss.updateQueue).toHaveBeenCalledWith(
    CONFIRMATIONS_EXPIRE,
    expect.objectContaining({ expireInSeconds: EXPIRE_SECONDS, deadLetter: 'dead_letters' }),
  );
  expect(boss.schedule).toHaveBeenCalledWith(CONFIRMATIONS_EXPIRE, SCHEDULE, null, {
    tz: 'Africa/Cairo',
  });
});

test('[F3.4 edge] expires the waiting calls of every tenant at the end of their window, and no others', async () => {
  const dueA = await callOf(A, end);
  const overdueB = await callOf(B, new Date(end.getTime() - 3_600_000));
  const stillOpen = await callOf(A, new Date(end.getTime() + 1));
  const executed = await callOf(B, new Date(end.getTime() - 1), 'executed');
  const job = new ConfirmationExpiry({} as PgBoss, app, ops, log, () => end);

  expect(await job.run()).toEqual({ count: 2 });
  expect(await statuses()).toEqual(
    new Map([
      [dueA, 'expired'],
      [overdueB, 'expired'],
      [stillOpen, 'awaiting_confirmation'],
      [executed, 'executed'],
    ]),
  );
  expect(output).toContain('Confirmations expired');
  // Idempotent: a second run finds nothing.
  expect(await job.run()).toEqual({ count: 0 });
});

test('works through a backlog in batches', async () => {
  const ids = [];
  for (let n = 0; n < 5; n++) ids.push(await callOf(A, new Date(end.getTime() - n * 1000)));
  const job = new ConfirmationExpiry({} as PgBoss, app, ops, log, () => end, { batch: 2 });
  expect(await job.run()).toEqual({ count: 5 });
  expect(new Set((await statuses()).values())).toEqual(new Set(['expired']));
});

test('stops between tenants when aborted, and the next run goes on', async () => {
  await callOf(A, end);
  const job = new ConfirmationExpiry({} as PgBoss, app, ops, log, () => end);
  expect(await job.run(AbortSignal.abort())).toEqual({ count: 0, stopped: true });
  expect(await job.run()).toEqual({ count: 1 });
});
