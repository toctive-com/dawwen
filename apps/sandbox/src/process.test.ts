// SPDX-License-Identifier: AGPL-3.0-only
import { tmpdir } from 'node:os';
import { expect, test } from 'vitest';
import { runBounded } from './process.js';

const options = { wallMs: 5000, killGraceMs: 500, cwd: tmpdir() };

test('runs without a shell and with an empty environment', async () => {
  const run = await runBounded('/usr/bin/env', [], options);
  expect(run).toMatchObject({ code: 0, killed: null, stdout: '' });
  const quoted = await runBounded('/bin/echo', ['$HOME;', '`id`'], options);
  expect(quoted.stdout).toBe('$HOME; `id`\n');
});

test('kills at the wall clock, then with SIGKILL when SIGTERM is ignored', async () => {
  const started = Date.now();
  const run = await runBounded('/bin/sh', ['-c', "trap '' TERM; while :; do sleep 0.05; done"], {
    ...options,
    wallMs: 200,
  });
  expect(run.killed).toBe('wall');
  expect(run.signal).toBe('SIGKILL');
  expect(Date.now() - started).toBeLessThan(3000);
});

test('kills a program that floods stdout, and keeps only the end of stderr', async () => {
  const run = await runBounded('/bin/sh', ['-c', 'yes; exit 0'], {
    ...options,
    maxStdoutBytes: 1000,
  });
  expect(run.killed).toBe('output');
  const noisy = await runBounded(
    '/bin/sh',
    ['-c', 'head -c 10000 /dev/zero | tr "\\0" x >&2; echo end >&2'],
    options,
  );
  expect(noisy.stderr.length).toBeLessThanOrEqual(4096);
  expect(noisy.stderr.endsWith('end\n')).toBe(true);
});

test('stops for a shutdown, also when the signal came before the start', async () => {
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 100);
  expect((await runBounded('/bin/sleep', ['30'], { ...options, signal: stop.signal })).killed).toBe(
    'aborted',
  );
  expect(
    (await runBounded('/bin/sleep', ['30'], { ...options, signal: AbortSignal.abort() })).killed,
  ).toBe('aborted');
});

test('a program that does not exist is an error', async () => {
  await expect(runBounded('/nonexistent/ffmpeg', [], options)).rejects.toThrow(/ENOENT/);
});
