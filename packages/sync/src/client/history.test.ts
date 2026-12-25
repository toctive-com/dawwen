// SPDX-License-Identifier: AGPL-3.0-only
// Only the server writes the history (02-architecture §3.4 rule 13, F0.5 AC 9): a device receives `action_groups` and
// `action_log` read-only and keeps its own undo in the local-only `local_action_log`. The server half is in
// apps/api/src/sync/conflict-matrix.integration.test.ts and packages/core's commands test.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { createIdGenerator } from '@dawwen/core';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { openDevice, type TestDevice } from './test/device.js';
import { createDeviceRepo } from './repo.js';

const HISTORY = ['action_groups', 'action_log'] as const;
const ROOT = resolve(import.meta.dirname, '../../../..');
/** Code that runs on devices and can reach their database. The desktop app is the web build in Tauri. */
const DEVICE_CODE = ['packages/sync/src/client', 'apps/mobile/app', 'apps/mobile/src'];

function sourcesIn(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourcesIn(path);
    return /\.(ts|tsx|js|mjs)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** A write to a history table: SQL, or a call of the Repo. `local_action_log` is the device's own. */
const WRITE = new RegExp(
  [
    String.raw`\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+["'\x60]?(?:${HISTORY.join('|')})\b`,
    String.raw`\b(?:insert|update)\(\s*["'\x60](?:${HISTORY.join('|')})["'\x60]`,
  ].join('|'),
  'i',
);

describe('[F0.5-AC9] [§3.4-13] a device never writes the history', () => {
  test('no code that runs on a device writes action_groups or action_log', () => {
    const files = DEVICE_CODE.flatMap((directory) => sourcesIn(join(ROOT, directory)));
    expect(files.length).toBeGreaterThan(10);
    const writes = files
      .filter((file) => WRITE.test(readFileSync(file, 'utf8')))
      .map((file) => relative(ROOT, file));
    expect(writes).toEqual([]);
  });

  test('the pattern finds such a write', () => {
    expect(WRITE.test('await tx.execute(`INSERT INTO action_groups (id) VALUES (?)`)')).toBe(true);
    expect(WRITE.test("repo.update('action_log', id, {})")).toBe(true);
    expect(WRITE.test('INSERT INTO local_action_log (id) VALUES (?)')).toBe(false);
  });

  describe('the Repo of a device', () => {
    let device: TestDevice;
    beforeEach(async () => {
      device = await openDevice();
    });
    afterEach(() => device.close());

    const newId = createIdGenerator({
      now: Date.now,
      randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
    });
    const session = { tenantId: newId(), userId: newId() };

    test.each(HISTORY)('refuses to write %s', async (table) => {
      const work = device.db.writeTransaction((tx) =>
        createDeviceRepo(tx, { session, clock: () => new Date() }).insert(table, { id: newId() }),
      );
      await expect(work).rejects.toThrow(`Devices do not write ${table}`);
      const [row] = await device.db.getAll<{ n: number }>(`SELECT count(*) AS n FROM ${table}`);
      expect(row?.n).toBe(0);
    });
  });
});
