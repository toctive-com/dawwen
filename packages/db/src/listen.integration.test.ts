// SPDX-License-Identifier: AGPL-3.0-only
import { CONTAINER_STOP_MS } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { listen } from './listen.js';

let postgres: TestPostgres;
let owner: pg.Client;
let appUrl: string;
beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  appUrl = urls.appUrl;
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
}, 120_000);
afterAll(async () => {
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

test('hears a message, also after the connection was lost, and not after it stopped', async () => {
  const onNotify = vi.fn();
  const onError = vi.fn();
  const stop = listen(appUrl, { channel: 'news', onNotify, onError, retryMs: 10 });
  await vi.waitFor(() => expect(onNotify).toHaveBeenCalledTimes(1));
  await owner.query('NOTIFY news');
  await vi.waitFor(() => expect(onNotify).toHaveBeenCalledTimes(2));

  // Only a superuser or the same role may end a connection.
  const app = new pg.Client({ connectionString: appUrl });
  await app.connect();
  await app.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE query LIKE 'LISTEN%'`,
  );
  await vi.waitFor(() => expect(onNotify).toHaveBeenCalledTimes(3));
  expect(onError).toHaveBeenCalledTimes(1);

  await stop();
  await app.query('NOTIFY news');
  const { rows } = await app.query(`SELECT FROM pg_stat_activity WHERE query LIKE 'LISTEN%'`);
  expect(rows).toEqual([]);
  expect(onNotify).toHaveBeenCalledTimes(3);
  expect(onError).toHaveBeenCalledTimes(1);
  await app.end();
});

test('can be stopped while it connects', async () => {
  const onNotify = vi.fn();
  const onError = vi.fn();
  await listen(appUrl, { channel: 'news', onNotify, onError })();
  expect(onNotify).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});

test('keeps trying when the database cannot be reached', async () => {
  const onError = vi.fn();
  const stop = listen('postgres://nobody@127.0.0.1:1/none', {
    channel: 'news',
    onNotify: () => undefined,
    onError,
    retryMs: 1,
  });
  await vi.waitFor(() => expect(onError.mock.calls.length).toBeGreaterThan(2));
  await stop();
});
