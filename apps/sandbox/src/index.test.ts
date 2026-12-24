// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_LIMITS, SANDBOX_UID, SPOOL_UID } from '@dawwen/core';
import { describe, expect, test, vi } from 'vitest';
import { envSchema } from './env.js';
import { LANE_NICENESS, reapDecision, reapStrays, serve } from './index.js';

/** One mail job in a fresh spool under `root`, with a work directory. */
function submitMail(root: string) {
  mkdirSync(join(root, 'spool/in/job'), { recursive: true });
  mkdirSync(join(root, 'work'));
  writeFileSync(join(root, 'spool/in/job/input'), 'Subject: hi\r\n\r\nbody');
  const request = { op: 'mime.parse', limits: DEFAULT_LIMITS['mime.parse'] };
  writeFileSync(join(root, 'spool/in/job/request.json'), JSON.stringify(request));
}

test('serves the spool until it is stopped, and writes a heartbeat', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawwen-serve-'));
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  try {
    submitMail(root);
    const env = envSchema.parse({
      SPOOL_DIR: join(root, 'spool'),
      WORK_DIR: join(root, 'work'),
      POLL_MS: '50',
    });
    const stop = new AbortController();
    const serving = serve(env, stop.signal, { uid: SPOOL_UID, ppid: 4242 });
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

test('kill(-1) sends SIGKILL to the strays, and nothing left to kill is fine', () => {
  const kill = vi.fn<typeof process.kill>(() => true);
  reapStrays(kill);
  expect(kill).toHaveBeenCalledWith(-1, 'SIGKILL');
  // ESRCH when nothing else runs.
  expect(() =>
    reapStrays(() => {
      throw Object.assign(new Error('no such process'), { code: 'ESRCH' });
    }),
  ).not.toThrow();
});

describe('strays are reaped only as the sandbox user, not root, in a container', () => {
  test('the sandbox user whose parent is init reaps', () => {
    expect(reapDecision({ uid: SANDBOX_UID, ppid: 1 })).toEqual({ reap: true });
  });

  test('root never reaps, wherever it runs', () => {
    expect(reapDecision({ uid: 0, ppid: 1 })).toEqual({ reap: false, why: 'runs as root' });
  });

  test("another user, such as the worker's, never reaps", () => {
    expect(reapDecision({ uid: SPOOL_UID, ppid: 1 })).toEqual({
      reap: false,
      why: `runs as user ${SPOOL_UID}, not ${SANDBOX_UID}`,
    });
  });

  test('outside a container (a parent other than init) it does not reap', () => {
    expect(reapDecision({ uid: SANDBOX_UID, ppid: 4242 })).toEqual({
      reap: false,
      why: 'its parent is process 4242, not the init of a container',
    });
  });

  test('serve says once, at the start, why it does not reap', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dawwen-serve-'));
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      const env = envSchema.parse({
        SPOOL_DIR: join(root, 'spool'),
        WORK_DIR: root,
        POLL_MS: '50',
      });
      const stop = new AbortController();
      const serving = serve(env, stop.signal, { uid: SPOOL_UID, ppid: 1 });
      await vi.waitFor(() =>
        expect(write).toHaveBeenCalledWith(expect.stringContaining('"msg":"Sandbox ready"')),
      );
      await new Promise((done) => setTimeout(done, 50));
      stop.abort();
      await serving;
      const warnings = write.mock.calls.filter(([line]) =>
        String(line).includes('Sandbox will not reap stray processes'),
      );
      expect(warnings).toHaveLength(1);
      expect(String(warnings[0]?.[0])).toContain(`"reason":"runs as user ${SPOOL_UID}`);
    } finally {
      write.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('serve reaps after each job when it may', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dawwen-serve-'));
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    try {
      submitMail(root);
      const env = envSchema.parse({
        SPOOL_DIR: join(root, 'spool'),
        WORK_DIR: join(root, 'work'),
        POLL_MS: '50',
      });
      const stop = new AbortController();
      const serving = serve(env, stop.signal, { uid: SANDBOX_UID, ppid: 1 });
      await vi.waitFor(
        () => expect(existsSync(join(root, 'spool/out/job/result.json'))).toBe(true),
        {
          timeout: 5000,
        },
      );
      stop.abort();
      await serving;
      expect(kill).toHaveBeenCalledWith(-1, 'SIGKILL');
      expect(write).not.toHaveBeenCalledWith(expect.stringContaining('will not reap'));
    } finally {
      kill.mockRestore();
      write.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
