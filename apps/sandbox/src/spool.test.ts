// SPDX-License-Identifier: AGPL-3.0-only
// The spool loop with stand-ins for ffmpeg and for the child process. The real ffmpeg is in the integration test.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  lstatSync,
  readdirSync as list,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  claimMarkerName,
  DEFAULT_LIMITS,
  type SandboxLane,
  type SandboxRequest,
  SPOOL_MODES,
} from '@dawwen/core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ChildAnswer } from './child.js';
import { type ChildRunner, Spool } from './spool.js';

let root: string;
let tools: { ffmpeg: string; ffprobe: string };
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dawwen-spool-'));
  mkdirSync(join(root, 'spool/in'), { recursive: true });
  mkdirSync(join(root, 'spool/out'), { recursive: true });
  mkdirSync(join(root, 'work'));
  tools = fakeTools({ duration: 3 });
});
afterEach(() => {
  setInMode('writable');
  rmSync(root, { recursive: true, force: true });
});

/**
 * `in/` belongs to the worker: the sandbox reads it through the group and may change nothing in it. Every test runs the
 * spool against an `in/` it cannot write, so a write, rename or delete there fails the test (unless it runs as root).
 */
function setInMode(mode: 'read-only' | 'writable', path = join(root, 'spool/in')) {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (entry === undefined || entry.isSymbolicLink()) return;
  if (entry.isDirectory()) {
    if (mode === 'writable') chmodSync(path, 0o755);
    for (const name of list(path)) setInMode(mode, join(path, name));
    if (mode === 'read-only') chmodSync(path, 0o555);
  } else if (entry.isFile()) chmodSync(path, mode === 'read-only' ? 0o444 : 0o644);
}

/** Every name, kind, mode, size and time under `in/`, without following links. */
function snapshotIn(path = join(root, 'spool/in')): string[] {
  const entry = lstatSync(path);
  const line = `${path} ${entry.mode.toString(8)} ${entry.size} ${entry.mtimeMs}`;
  if (!entry.isDirectory()) return [line];
  return [line, ...list(path).flatMap((name) => snapshotIn(join(path, name)))].sort();
}

/** Shell scripts in place of ffprobe and ffmpeg: a fixed probe, and an output that starts like Ogg Opus. */
function fakeTools({ duration, ffmpeg = '' }: { duration: number; ffmpeg?: string }) {
  const bin = join(root, 'bin');
  mkdirSync(bin, { recursive: true });
  const probe = JSON.stringify({
    format: { format_name: 'wav', duration: String(duration) },
    streams: [{ codec_type: 'audio', codec_name: 'pcm_u8' }],
  });
  writeFileSync(join(bin, 'ffprobe'), `#!/bin/sh\necho '${probe}'\n`);
  writeFileSync(
    join(bin, 'ffmpeg'),
    ffmpeg || '#!/bin/sh\nfor last; do :; done\nprintf "OggS%024dOpusHead" 0 > "${last#file:}"\n',
  );
  chmodSync(join(bin, 'ffprobe'), 0o755);
  chmodSync(join(bin, 'ffmpeg'), 0o755);
  return { ffprobe: join(bin, 'ffprobe'), ffmpeg: join(bin, 'ffmpeg') };
}

const audio = (change: Partial<SandboxRequest['limits']> = {}): SandboxRequest => ({
  op: 'audio.normalize',
  limits: { ...DEFAULT_LIMITS['audio.normalize'], ...change },
});
const image: SandboxRequest = { op: 'image.reencode', limits: DEFAULT_LIMITS['image.reencode'] };

function submit(job: string, request: unknown, input: string | Buffer = 'RIFF....WAVE') {
  setInMode('writable');
  const directory = join(root, 'spool/in', job);
  mkdirSync(directory);
  writeFileSync(join(directory, 'input'), input);
  writeFileSync(
    join(directory, 'request.json'),
    typeof request === 'string' ? request : JSON.stringify(request),
  );
  return directory;
}

function spool(lane: SandboxLane = 'short', runChild?: ChildRunner, log?: (line: unknown) => void) {
  setInMode('read-only');
  return new Spool({
    lane,
    spoolDir: join(root, 'spool'),
    workDir: join(root, 'work'),
    tools,
    runChild,
    log,
  });
}
const never = new AbortController().signal;
const resultOf = (job: string) =>
  JSON.parse(readFileSync(join(root, 'spool/out', job, 'result.json'), 'utf8')) as unknown;

const marker = (job: string) => join(root, 'spool/out', claimMarkerName(job));

test('a job runs, writes its output and then result.json, and leaves its input to the worker', async () => {
  const directory = submit('job-1', audio());
  const result = await spool().process('job-1', never);
  expect(result).toEqual({
    v: 1,
    job: 'job-1',
    status: 'ok',
    op: 'audio.normalize',
    outputs: [{ name: 'normalized.opus', type: 'audio/ogg', bytes: 36 }],
    meta: { source_format: 'wav', source_codec: 'pcm_u8', source_duration_s: 3, duration_s: 3 },
  });
  expect(resultOf('job-1')).toEqual(result);
  expect(readdirSync(directory).sort()).toEqual(['input', 'request.json']);
  expect(readdirSync(join(root, 'spool/out/job-1')).sort()).toEqual([
    'normalized.opus',
    'result.json',
  ]);
  // The job is over, so its marker is gone; the worker reads and deletes out/<job>/ through the group.
  expect(existsSync(marker('job-1'))).toBe(false);
  expect(statSync(join(root, 'spool/out/job-1')).mode & 0o7777).toBe(SPOOL_MODES.outDir);
  expect(statSync(join(root, 'spool/out/job-1/result.json')).mode & 0o777).toBe(
    SPOOL_MODES.outFile,
  );
  // The work directory of the job is gone too.
  expect(readdirSync(join(root, 'work'))).toEqual([]);
});

test('other processes of the user are ended after each job, before its result exists', async () => {
  submit('job-1', audio());
  const seen: boolean[] = [];
  const reap = vi.fn(() => {
    seen.push(existsSync(join(root, 'spool/out/job-1/result.json')));
  });
  setInMode('read-only');
  await new Spool({
    lane: 'short',
    spoolDir: join(root, 'spool'),
    workDir: join(root, 'work'),
    tools,
    reap,
  }).process('job-1', never);
  expect(seen).toEqual([false]);
});

test('jobs wait oldest first; drafts, links, other names and finished jobs are not jobs', async () => {
  submit('b', audio());
  submit('a', audio());
  mkdirSync(join(root, 'spool/in/c.tmp'));
  writeFileSync(join(root, 'spool/in/file'), '');
  symlinkSync('/etc', join(root, 'spool/in/link'));
  const pending = await spool().pending();
  expect([...pending].sort()).toEqual(['a', 'b']);
  // The link is neither followed nor removed: in/ is the worker's.
  expect(existsSync(join(root, 'spool/in/link'))).toBe(true);
  expect(
    await new Spool({
      ...{ lane: 'short' },
      spoolDir: join(root, 'none'),
      workDir: root,
      tools,
    }).pending(),
  ).toEqual([]);
});

test('a finished job is not run again while its input waits for the worker', async () => {
  submit('done', audio());
  submit('next', audio());
  const sandbox = spool();
  await sandbox.process('done', never);
  expect(await sandbox.pending()).toEqual(['next']);
  // The worker has read the result and deleted out/<job>/: the input alone is a job again only if the worker says so.
  expect(existsSync(join(root, 'spool/in/done'))).toBe(true);
});

test('[F0.6-AC10] the sandbox never writes, renames or deletes anything under in/', async () => {
  tools = fakeTools({ duration: 1 });
  submit('ok', audio());
  submit('refused', '{');
  submit('crash', audio());
  writeFileSync(marker('crash'), '1');
  submit('later', audio());
  symlinkSync('/etc', join(root, 'spool/in/link'));
  const sandbox = spool();
  const before = snapshotIn();
  await sandbox.pending();
  expect((await sandbox.process('ok', never))?.status).toBe('ok');
  expect(await sandbox.process('refused', never)).toMatchObject({ reason: 'invalid_request' });
  expect(await sandbox.process('crash', never)).toMatchObject({ reason: 'crashed' });
  const stop = new AbortController();
  stop.abort();
  expect(await sandbox.process('later', stop.signal)).toBeNull();
  expect(snapshotIn()).toEqual(before);
});

describe('[F0.6-AC10] a refused job ends rejected with E_MEDIA_REJECTED and no outputs', () => {
  const expectRejected = async (job: string, reason: string, lane: SandboxLane = 'short') => {
    const result = await spool(lane).process(job, never);
    expect(result).toEqual({ v: 1, job, status: 'rejected', code: 'E_MEDIA_REJECTED', reason });
    expect(resultOf(job)).toEqual(result);
    expect(readdirSync(join(root, 'spool/out', job))).toEqual(['result.json']);
    expect(existsSync(marker(job))).toBe(false);
    // The worker deletes the input once it has read the result.
    expect(existsSync(join(root, 'spool/in', job))).toBe(true);
  };

  test('a request that is not JSON, or asks for more than the caps', async () => {
    submit('bad-json', '{');
    await expectRejected('bad-json', 'invalid_request');
    submit('too-much', { ...audio(), limits: { ...audio().limits, duration_s: 5 * 3600 } });
    await expectRejected('too-much', 'invalid_request');
    submit('unknown-op', { op: 'shell.exec', limits: {} });
    await expectRejected('unknown-op', 'invalid_request');
  });

  test('an input that is missing, a link, empty, or larger than the request allows', async () => {
    const missing = submit('missing', audio());
    rmSync(join(missing, 'input'));
    await expectRejected('missing', 'input_missing');
    const linked = submit('linked', audio());
    rmSync(join(linked, 'input'));
    symlinkSync('/etc/passwd', join(linked, 'input'));
    await expectRejected('linked', 'input_missing');
    submit('empty', audio(), '');
    await expectRejected('empty', 'decode_failed');
    submit('large', audio({ input_bytes: 4 }));
    await expectRejected('large', 'input_too_large');
  });

  test('[F0.7-AC19] a recording over 600 s on the short lane', async () => {
    tools = fakeTools({ duration: 601 });
    submit('long', audio());
    await expectRejected('long', 'duration_over_cap');
  });

  test('a job that stopped the sandbox before (its marker, no result) is not opened again', async () => {
    submit('crash', audio());
    writeFileSync(marker('crash'), '1');
    mkdirSync(join(root, 'spool/out/crash'));
    writeFileSync(join(root, 'spool/out/crash/normalized.opus'), 'half');
    await expectRejected('crash', 'crashed');
  });

  test('a stuck ffmpeg is killed at the wall clock', async () => {
    tools = fakeTools({ duration: 1, ffmpeg: '#!/bin/sh\nexec sleep 30\n' });
    submit('stuck', audio({ wall_s: 1 }));
    const started = Date.now();
    await expectRejected('stuck', 'timeout');
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  test('an ffmpeg that fails, or writes too much', async () => {
    tools = fakeTools({ duration: 1, ffmpeg: '#!/bin/sh\nexit 1\n' });
    submit('fails', audio());
    await expectRejected('fails', 'decode_failed');
    tools = fakeTools({
      duration: 1,
      ffmpeg: '#!/bin/sh\nfor last; do :; done\nhead -c 100 /dev/zero > "${last#file:}"\n',
    });
    submit('big', audio({ output_bytes: 100 }));
    await expectRejected('big', 'output_too_large');
  });

  test('images and mail only on the short lane', async () => {
    submit('image', image);
    await expectRejected('image', 'invalid_request', 'long');
  });

  test('a child that claims an output it did not write, or one it may not write', async () => {
    const answer =
      (done: ChildAnswer): ChildRunner =>
      () =>
        Promise.resolve(done);
    submit('ghost', image);
    const ghost = answer({
      done: {
        outputs: [{ name: 'image.jpg', type: 'image/jpeg', bytes: 10 }],
        meta: { source_format: 'png', width: 1, height: 1 },
      },
    });
    expect((await spool('short', ghost).process('ghost', never))?.status).toBe('rejected');
    submit('other', image);
    const other = answer({
      done: {
        outputs: [{ name: 'result.json', type: 'application/json', bytes: 0 }],
        meta: { source_format: 'png', width: 1, height: 1 },
      },
    });
    expect(await spool('short', other).process('other', never)).toMatchObject({
      reason: 'decode_failed',
    });
    submit('refused', image);
    const refused = answer({ rejected: 'too_many_pixels' });
    await expect(spool('short', refused).process('refused', never)).resolves.toMatchObject({
      reason: 'too_many_pixels',
    });
  });
});

test('files the operation did not name are removed from out/', async () => {
  submit('extra', image);
  const runChild: ChildRunner = ({ paths }) => {
    writeFileSync(join(paths.outDir, 'image.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0]));
    writeFileSync(join(paths.outDir, 'stray'), 'x');
    return Promise.resolve({
      done: {
        outputs: [{ name: 'image.jpg', type: 'image/jpeg', bytes: 4 }],
        meta: { source_format: 'png', width: 1, height: 1 },
      },
    });
  };
  expect((await spool('short', runChild).process('extra', never))?.status).toBe('ok');
  expect(readdirSync(join(root, 'spool/out/extra')).sort()).toEqual(['image.jpg', 'result.json']);
});

test('a shutdown leaves the job to run again after the restart', async () => {
  tools = fakeTools({ duration: 1, ffmpeg: '#!/bin/sh\nexec sleep 30\n' });
  const directory = submit('later', audio());
  const stop = new AbortController();
  const log = vi.fn();
  const sandbox = spool('short', undefined, log);
  const running = sandbox.process('later', stop.signal);
  await vi.waitFor(() => expect(existsSync(marker('later'))).toBe(true));
  setTimeout(() => stop.abort(), 200);
  expect(await running).toBeNull();
  expect(readdirSync(directory).sort()).toEqual(['input', 'request.json']);
  expect(existsSync(join(root, 'spool/out/later'))).toBe(false);
  expect(existsSync(marker('later'))).toBe(false);
  expect(await sandbox.pending()).toEqual(['later']);
  expect(log).not.toHaveBeenCalled();
});
