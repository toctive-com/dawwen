// SPDX-License-Identifier: AGPL-3.0-only
// The device's Repo on rows that came from the server (T0.5-09): PowerSync writes them as the server stored them, with
// authors that a device never writes itself. Found by the conflict matrix on devices.
import { createIdGenerator } from '@dawwen/core';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { openDevice, type TestDevice } from './test/device.js';
import { createDeviceRepo } from './repo.js';

const newId = createIdGenerator({
  now: Date.now,
  randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
});
const session = { tenantId: newId(), userId: newId() };
const clock = () => new Date();

let device: TestDevice;
beforeEach(async () => {
  device = await openDevice();
});
afterEach(() => device.close());

/** A workspace as PowerSync stores the server's row: JSON as text, booleans as 0 or 1. */
async function serverWorkspace(createdBy: Record<string, unknown>): Promise<string> {
  const id = newId();
  const now = new Date().toISOString();
  await device.db.execute(
    `INSERT INTO workspaces (id, tenant_id, name, kind, vocabulary, pulse_enabled, weekend_active, sort_key,
       created_by, created_at, updated_at)
     VALUES (?, ?, ?, 'business', '[]', 1, 0, 'a0', ?, ?, ?)`,
    [id, session.tenantId, `Bakery ${id}`, JSON.stringify(createdBy), now, now],
  );
  return id;
}

test.each([
  [
    'a command of one of the user’s devices',
    { kind: 'user', user_id: session.userId, device_id: newId() },
  ],
  ['the pipeline', { kind: 'pipeline', ref: { stage: 'file' } }],
  ['the system', { kind: 'system' }],
])('a row that the server stored for %s can be edited on the device', async (_, createdBy) => {
  const id = await serverWorkspace(createdBy);
  await device.db.writeTransaction((tx) =>
    createDeviceRepo(tx, { session, clock }).update('workspaces', id, { name: 'Atelier' }),
  );
  const [row] = await device.db.getAll<{ name: string; created_by: string }>(
    'SELECT name, created_by FROM workspaces WHERE id = ?',
    [id],
  );
  expect(row?.name).toBe('Atelier');
  expect(JSON.parse(row?.created_by ?? 'null')).toEqual(createdBy);
});

test('an author of an unknown kind is still refused', async () => {
  const id = await serverWorkspace({ kind: 'stranger' });
  await expect(
    device.db.writeTransaction((tx) =>
      createDeviceRepo(tx, { session, clock }).update('workspaces', id, { name: 'Atelier' }),
    ),
  ).rejects.toThrow();
});
