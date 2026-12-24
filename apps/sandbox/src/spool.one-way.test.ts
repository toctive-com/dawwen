// SPDX-License-Identifier: AGPL-3.0-only
// The spool is one-way: `in/` is the worker's, and the sandbox only reads it (docs/sandbox.md). spool.test.ts runs the
// spool against an `in/` it cannot write; this test watches every call that changes the file system instead, so it
// holds when the tests run as root too.
import { chmodSync, constants, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type * as FsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { claimMarkerName, DEFAULT_LIMITS } from '@dawwen/core';
import { afterAll, expect, test, vi } from 'vitest';

/** Every path given to a call of node:fs/promises that creates, changes, moves or deletes something. */
const changed = vi.hoisted(() => [] as string[]);

/** The calls that change the file system, and how many of their first arguments are paths. */
const WRITES = {
  writeFile: 1,
  appendFile: 1,
  mkdir: 1,
  mkdtemp: 1,
  rm: 1,
  rmdir: 1,
  unlink: 1,
  chmod: 1,
  chown: 1,
  truncate: 1,
  utimes: 1,
  rename: 2,
  copyFile: 2,
  cp: 2,
  symlink: 2,
  link: 2,
} as const;

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof FsPromises>();
  const watched = Object.fromEntries(
    Object.entries(WRITES).map(([name, paths]) => [
      name,
      (...args: unknown[]) => {
        for (const arg of args.slice(0, paths)) changed.push(String(arg));
        return (fs[name as keyof typeof WRITES] as (...a: unknown[]) => unknown)(...args);
      },
    ]),
  );
  // Opening for anything but reading counts too.
  const open = (path: string, flags?: string | number, mode?: number) => {
    const writing =
      typeof flags === 'number'
        ? (flags & (constants.O_WRONLY | constants.O_RDWR | constants.O_CREAT)) !== 0
        : flags !== undefined && flags !== 'r';
    if (writing) changed.push(path);
    return fs.open(path, flags, mode);
  };
  return { ...fs, ...watched, open, default: { ...fs, ...watched, open } };
});

const { Spool } = await import('./spool.js');

const root = mkdtempSync(join(tmpdir(), 'dawwen-one-way-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

test('[F0.6-AC10] no call of the sandbox creates, changes, moves or deletes anything under in/', async () => {
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const probe = JSON.stringify({
    format: { format_name: 'wav', duration: '1' },
    streams: [{ codec_type: 'audio', codec_name: 'pcm_u8' }],
  });
  writeFileSync(join(bin, 'ffprobe'), `#!/bin/sh\necho '${probe}'\n`);
  writeFileSync(
    join(bin, 'ffmpeg'),
    '#!/bin/sh\nfor last; do :; done\nprintf "OggS%024dOpusHead" 0 > "${last#file:}"\n',
  );
  chmodSync(join(bin, 'ffprobe'), 0o755);
  chmodSync(join(bin, 'ffmpeg'), 0o755);

  const spoolDir = join(root, 'spool');
  const request = { op: 'audio.normalize', limits: DEFAULT_LIMITS['audio.normalize'] };
  for (const [job, body] of [
    ['ok', JSON.stringify(request)],
    ['refused', '{'],
    ['crash', JSON.stringify(request)],
  ] as const) {
    mkdirSync(join(spoolDir, 'in', job), { recursive: true });
    writeFileSync(join(spoolDir, 'in', job, 'input'), 'RIFF....WAVE');
    writeFileSync(join(spoolDir, 'in', job, 'request.json'), body);
  }
  mkdirSync(join(spoolDir, 'out'));
  writeFileSync(join(spoolDir, 'out', claimMarkerName('crash')), '1');
  mkdirSync(join(root, 'work'));

  const sandbox = new Spool({
    lane: 'short',
    spoolDir,
    workDir: join(root, 'work'),
    tools: { ffmpeg: join(bin, 'ffmpeg'), ffprobe: join(bin, 'ffprobe') },
  });
  const never = new AbortController().signal;
  expect(await sandbox.pending()).toHaveLength(3);
  expect((await sandbox.process('ok', never))?.status).toBe('ok');
  expect(await sandbox.process('refused', never)).toMatchObject({ reason: 'invalid_request' });
  expect(await sandbox.process('crash', never)).toMatchObject({ reason: 'crashed' });
  expect(await sandbox.pending()).toEqual([]);

  // The spy saw the sandbox's own writes, all of them outside in/.
  expect(changed.some((path) => path.startsWith(join(spoolDir, 'out')))).toBe(true);
  const inside = resolve(spoolDir, 'in');
  expect(
    changed.filter((path) => resolve(path) === inside || resolve(path).startsWith(`${inside}/`)),
  ).toEqual([]);
});
