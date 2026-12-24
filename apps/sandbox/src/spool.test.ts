// SPDX-License-Identifier: AGPL-3.0-only
// The spool loop with stand-ins for ffmpeg and for the child process. The real ffmpeg is in the integration test.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_LIMITS, type SandboxLane, type SandboxRequest } from '@dawwen/core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ChildAnswer } from './child.js';
import { type ChildRunner, CLAIM_MARKER, Spool } from './spool.js';

let root: string;
let tools: { ffmpeg: string; ffprobe: string };
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dawwen-spool-'));
  mkdirSync(join(root, 'spool/in'), { recursive: true });
  mkdirSync(join(root, 'work'));
  tools = fakeTools({ duration: 3 });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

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
  const directory = join(root, 'spool/in', job);
  mkdirSync(directory);
  writeFileSync(join(directory, 'input'), input);
  writeFileSync(
    join(directory, 'request.json'),
    typeof request === 'string' ? request : JSON.stringify(request),
  );
  return directory;
}

const spool = (lane: SandboxLane = 'short', runChild?: ChildRunner) =>
  new Spool({ lane, spoolDir: join(root, 'spool'), workDir: join(root, 'work'), tools, runChild });
const never = new AbortController().signal;
const resultOf = (job: string) =>
  JSON.parse(readFileSync(join(root, 'spool/out', job, 'result.json'), 'utf8')) as unknown;

test('a job runs, writes its output and then result.json, and its input is deleted', async () => {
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
  expect(existsSync(directory)).toBe(false);
  expect(readdirSync(join(root, 'spool/out/job-1')).sort()).toEqual([
    'normalized.opus',
    'result.json',
  ]);
  // The work directory of the job is gone too.
  expect(readdirSync(join(root, 'work'))).toEqual([]);
});

test('other processes of the user are ended after each job, before its result exists', async () => {
  submit('job-1', audio());
  const seen: boolean[] = [];
  const reap = vi.fn(() => {
    seen.push(existsSync(join(root, 'spool/out/job-1/result.json')));
  });
  await new Spool({
    lane: 'short',
    spoolDir: join(root, 'spool'),
    workDir: join(root, 'work'),
    tools,
    reap,
  }).process('job-1', never);
  expect(seen).toEqual([false]);
});

test('jobs wait oldest first; drafts, links and other names are not jobs', async () => {
  submit('b', audio());
  submit('a', audio());
  mkdirSync(join(root, 'spool/in/c.tmp'));
  writeFileSync(join(root, 'spool/in/file'), '');
  symlinkSync('/etc', join(root, 'spool/in/link'));
  const pending = await spool().pending();
  expect([...pending].sort()).toEqual(['a', 'b']);
  // The link was removed, not followed.
  expect(existsSync(join(root, 'spool/in/link'))).toBe(false);
  expect(
    await new Spool({
      ...{ lane: 'short' },
      spoolDir: join(root, 'none'),
      workDir: root,
      tools,
    }).pending(),
  ).toEqual([]);
});

describe('[F0.6-AC10] a refused job ends rejected with E_MEDIA_REJECTED, no outputs and no input', () => {
  const expectRejected = async (job: string, reason: string, lane: SandboxLane = 'short') => {
    const result = await spool(lane).process(job, never);
    expect(result).toEqual({ v: 1, job, status: 'rejected', code: 'E_MEDIA_REJECTED', reason });
    expect(resultOf(job)).toEqual(result);
    expect(readdirSync(join(root, 'spool/out', job))).toEqual(['result.json']);
    expect(existsSync(join(root, 'spool/in', job))).toBe(false);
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

  test('a job that stopped the sandbox before is not opened again', async () => {
    const directory = submit('crash', audio());
    writeFileSync(join(directory, CLAIM_MARKER), '1');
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
  const running = new Spool({
    lane: 'short',
    spoolDir: join(root, 'spool'),
    workDir: join(root, 'work'),
    tools,
    log,
  }).process('later', stop.signal);
  setTimeout(() => stop.abort(), 200);
  expect(await running).toBeNull();
  expect(readdirSync(directory).sort()).toEqual(['input', 'request.json']);
  expect(existsSync(join(root, 'spool/out/later'))).toBe(false);
  expect(log).not.toHaveBeenCalled();
});
