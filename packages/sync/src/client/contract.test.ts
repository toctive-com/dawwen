// SPDX-License-Identifier: AGPL-3.0-only
// The device's Repo passes the contract of `core` on the real PowerSync schema (02-architecture §3.4.2, T0.5-07):
// PowerSync's views, which have no constraints, so the Repo itself must refuse what Postgres refuses.
import { setTimeout as sleep } from 'node:timers/promises';
import { createIdGenerator, deterministicId } from '@dawwen/core';
import { COMMAND_CONTRACT, type ContractBench, REPO_CONTRACT } from '@dawwen/core/contract';
import { afterEach, beforeEach, test } from 'vitest';
import { openDevice, type TestDevice } from './test/device.js';
import { createDeviceRepo } from './repo.js';

let device: TestDevice;
let bench: ContractBench;

beforeEach(async () => {
  device = await openDevice();
  const newId = createIdGenerator({
    now: Date.now,
    randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
  });
  const session = { tenantId: newId(), userId: newId() };
  const clock = () => new Date();
  // The settings of the user, as the server sends them: Arabic, Africa/Cairo, theme `system`.
  await device.db.writeTransaction((tx) =>
    createDeviceRepo(tx, { session, clock }).insert('user_settings', {
      id: deterministicId(session.tenantId, 'user_settings', session.userId),
      user_id: session.userId,
      locale: 'ar',
      timezone: 'Africa/Cairo',
    }),
  );
  bench = {
    session,
    newId,
    tick: () => sleep(2),
    transact: (work) =>
      device.db.writeTransaction((tx) => work(createDeviceRepo(tx, { session, clock }))),
  };
});

afterEach(() => device.close());

test.each([...REPO_CONTRACT, ...COMMAND_CONTRACT])('$name', ({ run }) => run(bench));
