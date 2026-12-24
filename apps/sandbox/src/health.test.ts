// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { HEARTBEAT_MAX_AGE_MS, isAlive, writeHeartbeat } from './health.js';

test('a fresh heartbeat is healthy, an old or missing one is not', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'dawwen-health-'));
  const file = join(directory, 'heartbeat');
  try {
    expect(await isAlive(file)).toBe(false);
    await writeHeartbeat(file);
    expect(await isAlive(file)).toBe(true);
    expect(await isAlive(file, Date.now() + HEARTBEAT_MAX_AGE_MS + 1000)).toBe(false);
  } finally {
    rmSync(directory, { recursive: true });
  }
});
