// SPDX-License-Identifier: AGPL-3.0-only
// The job sender connects on the first job, so the API starts without a database (`pnpm images` checks `/healthz` so).
import { createServer, type Server } from 'node:net';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Transaction } from './database.js';
import { CAPTURE_PROCESS, createJobSender } from './jobs.js';

/** A port that counts the connections it is offered and closes each at once. */
let server: Server;
let port = 0;
let connections = 0;

beforeAll(async () => {
  server = createServer((socket) => {
    connections += 1;
    socket.destroy();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('No port');
  port = address.port;
});
afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
});

const job = { name: CAPTURE_PROCESS, data: {}, singletonKey: 'k' };
// Never reached: the start fails before pg-boss uses the transaction.
const tx = {} as Transaction;

test('connects on the first job, not when it is made', async () => {
  const errors: Error[] = [];
  const sender = createJobSender({
    connectionString: `postgres://none@127.0.0.1:${port}/none`,
    onError: (error) => errors.push(error),
  });
  await new Promise((done) => setTimeout(done, 50));
  expect(connections).toBe(0);

  await expect(sender.send(tx, job)).rejects.toThrow();
  const afterFirst = connections;
  expect(afterFirst).toBeGreaterThan(0);
  // The failed start is not kept: the next job tries again.
  await expect(sender.send(tx, job)).rejects.toThrow();
  expect(connections).toBeGreaterThan(afterFirst);
  await sender.stop();
});

test('stops at once when it never started', async () => {
  const before = connections;
  const sender = createJobSender({
    connectionString: `postgres://none@127.0.0.1:${port}/none`,
    onError: () => undefined,
  });
  await expect(sender.stop()).resolves.toBeUndefined();
  expect(connections).toBe(before);
});
