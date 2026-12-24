// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_LIMITS } from '@dawwen/core';
import { expect, test, vi } from 'vitest';
import { envSchema } from './env.js';
import { inContainer, LANE_NICENESS, reapStrays, serve } from './index.js';

test('serves the spool until it is stopped, and writes a heartbeat', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawwen-serve-'));
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  try {
    mkdirSync(join(root, 'spool/in/job'), { recursive: true });
    mkdirSync(join(root, 'work'));
    writeFileSync(join(root, 'spool/in/job/input'), 'Subject: hi\r\n\r\nbody');
    const request = { op: 'mime.parse', limits: DEFAULT_LIMITS['mime.parse'] };
    writeFileSync(join(root, 'spool/in/job/request.json'), JSON.stringify(request));
    const env = envSchema.parse({
      SPOOL_DIR: join(root, 'spool'),
      WORK_DIR: join(root, 'work'),
      POLL_MS: '50',
    });
    const stop = new AbortController();
    const serving = serve(env, stop.signal);
    // dist/child.js does not exist in a unit test, so the job ends rejected; it ends all the same.
    await vi.waitFor(() => expect(existsSync(join(root, 'spool/out/job/result.json'))).toBe(true), {
      timeout: 5000,
    });
    stop.abort();
    await serving;
    expect(JSON.parse(readFileSync(join(root, 'spool/out/job/result.json'), 'utf8'))).toMatchObject(
      {
        job: 'job',
      },
    );
    expect(existsSync(join(root, 'work/heartbeat'))).toBe(true);
    expect(write).toHaveBeenCalledWith(expect.stringContaining('"msg":"Sandbox ready"'));
  } finally {
    write.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
});

test('the long lane runs at nice 15', () => {
  expect(LANE_NICENESS).toEqual({ short: 0, long: 15 });
  expect(envSchema.parse({}).SANDBOX_LANE).toBe('short');
});

test('strays are killed with kill(-1) only in the container, where init is the parent', () => {
  const kill = vi.fn<typeof process.kill>(() => true);
  reapStrays(kill);
  expect(kill).toHaveBeenCalledWith(-1, 'SIGKILL');
  // ESRCH when nothing else runs.
  expect(() =>
    reapStrays(() => {
      throw Object.assign(new Error('no such process'), { code: 'ESRCH' });
    }),
  ).not.toThrow();
  expect(inContainer(1)).toBe(true);
  expect(inContainer(4242)).toBe(false);
  expect(inContainer()).toBe(process.ppid === 1);
});
