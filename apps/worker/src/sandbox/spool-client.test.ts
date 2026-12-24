// SPDX-License-Identifier: AGPL-3.0-only
// The worker side of the spool, against a stand-in sandbox that answers as told. The sandbox is untrusted here: the
// tests are mostly answers that a compromised sandbox could write.
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { claimMarkerName, DEFAULT_LIMITS, type SandboxRequest, SPOOL_MODES } from '@dawwen/core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  captureFailure,
  hasSignature,
  MediaRejectedError,
  type SandboxOutcome,
  SpoolClient,
  STALE_AFTER_MS,
  typeOf,
} from './spool-client.js';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dawwen-spool-client-'));
  for (const lane of ['short', 'long']) {
    for (const side of ['in', 'out']) mkdirSync(join(root, lane, side), { recursive: true });
  }
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const OPUS = Buffer.concat([
  Buffer.from('OggS'),
  Buffer.alloc(24),
  Buffer.from('OpusHead'),
  Buffer.alloc(20),
]);
const audio: SandboxRequest = { op: 'audio.normalize', limits: DEFAULT_LIMITS['audio.normalize'] };
const mail: SandboxRequest = { op: 'mime.parse', limits: DEFAULT_LIMITS['mime.parse'] };

/** Writes what the sandbox would, once the job appears in `in/`. `'hang'` leaves the job claimed and unanswered. */
type Answer = (job: string, outDir: string, jobIn: string) => void | 'hang';

function writeResult(outDir: string, result: unknown) {
  writeFileSync(join(outDir, 'result.json'), JSON.stringify(result));
}

function audioAnswer(change: (job: string, outDir: string) => void = () => undefined): Answer {
  return (job, outDir) => {
    writeFileSync(join(outDir, 'normalized.opus'), OPUS);
    change(job, outDir);
    writeResult(outDir, {
      v: 1,
      job,
      status: 'ok',
      op: 'audio.normalize',
      outputs: [{ name: 'normalized.opus', type: 'audio/ogg', bytes: OPUS.byteLength }],
      meta: { source_format: 'ogg', source_codec: 'opus', source_duration_s: 1, duration_s: 1 },
    });
  };
}

/** The modes of the last job the stand-in sandbox found, as it found them. */
let seenModes: Record<string, number> = {};

/**
 * A stand-in sandbox for the short lane, as docs/sandbox.md describes it: claims the job with a marker in `out/`,
 * answers, and removes its marker. It never touches `in/`.
 */
async function runWith(
  answer: Answer | null,
  request: SandboxRequest = audio,
  input: Buffer = Buffer.from('input bytes'),
  client = new SpoolClient({
    spoolDir: root,
    pollMs: 10,
    claimTimeoutMs: 2000,
    deadlineMs: () => 2000,
  }),
): Promise<SandboxOutcome> {
  const lane = join(root, 'short');
  let stop = false;
  const sandbox = (async () => {
    while (!stop) {
      const jobs = existsSync(join(lane, 'in'))
        ? readdirSync(join(lane, 'in')).filter((name) => !name.endsWith('.tmp'))
        : [];
      for (const job of jobs) {
        const jobIn = join(lane, 'in', job);
        expect(readFileSync(join(jobIn, 'input'))).toEqual(input);
        expect(JSON.parse(readFileSync(join(jobIn, 'request.json'), 'utf8'))).toEqual(request);
        seenModes = Object.fromEntries(
          ['', 'input', 'request.json'].map((name) => [
            name || job,
            statSync(join(jobIn, name)).mode & 0o7777,
          ]),
        );
        if (answer === null) return;
        const marker = join(lane, 'out', claimMarkerName(job));
        writeFileSync(marker, '1');
        const outDir = join(lane, 'out', job);
        mkdirSync(outDir, { recursive: true });
        if (answer(job, outDir, jobIn) !== 'hang') rmSync(marker);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  })();
  try {
    return await client.run({ lane: 'short', request, input: Readable.from([input]) });
  } finally {
    stop = true;
    await sandbox;
  }
}

const rejection = (outcome: SandboxOutcome) => (outcome.ok ? 'accepted' : outcome.error.reason);

test('hands the file over and returns the checked output, to upload from out/ only', async () => {
  const outcome = await runWith(audioAnswer());
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) return;
  expect(outcome.meta).toEqual({
    source_format: 'ogg',
    source_codec: 'opus',
    source_duration_s: 1,
    duration_s: 1,
  });
  const [output] = outcome.outputs;
  expect(output).toMatchObject({
    name: 'normalized.opus',
    type: 'audio/ogg',
    bytes: OPUS.byteLength,
  });
  const handle = await output?.open();
  expect(await handle?.readFile()).toEqual(OPUS);
  await handle?.close();
  // The worker deleted the input as soon as it had the answer; the outputs stay until they are released.
  expect(readdirSync(join(root, 'short/in'))).toEqual([]);
  expect(readdirSync(join(root, 'short/out'))).toEqual([outcome.job]);
  await outcome.release();
  expect(readdirSync(join(root, 'short/out'))).toEqual([]);
  expect(readdirSync(join(root, 'short/in'))).toEqual([]);
});

test('a mail comes back as message.json, checked against its schema, and opaque attachments', async () => {
  const message = {
    subject: 'Hi',
    from: 'sender@example.com',
    to: [],
    date: null,
    message_id: null,
    text: 'body',
    attachments: [
      { file: 'attachment-1', filename: 'a.pdf', declared_type: 'application/pdf', bytes: 3 },
    ],
  };
  const json = Buffer.from(JSON.stringify(message));
  const answer: Answer = (job, outDir) => {
    writeFileSync(join(outDir, 'message.json'), json);
    writeFileSync(join(outDir, 'attachment-1'), 'pdf');
    writeResult(outDir, {
      v: 1,
      job,
      status: 'ok',
      op: 'mime.parse',
      outputs: [
        { name: 'message.json', type: 'application/json', bytes: json.byteLength },
        { name: 'attachment-1', type: 'application/octet-stream', bytes: 3 },
      ],
      meta: { attachments: 1 },
    });
  };
  const outcome = await runWith(answer, mail);
  expect(outcome.ok && outcome.outputs.map(({ name }) => name)).toEqual([
    'message.json',
    'attachment-1',
  ]);
  const bad: Answer = (job, outDir) => {
    const text = Buffer.from(JSON.stringify({ ...message, html: '<script>' }));
    writeFileSync(join(outDir, 'message.json'), text);
    writeResult(outDir, {
      v: 1,
      job,
      status: 'ok',
      op: 'mime.parse',
      outputs: [{ name: 'message.json', type: 'application/json', bytes: text.byteLength }],
      meta: { attachments: 0 },
    });
  };
  expect(rejection(await runWith(bad, mail))).toBe('invalid_result');
});

describe('[F0.6-AC10] a refusal ends the capture failed with E_MEDIA_REJECTED, original kept, Retry offered', () => {
  test('the reason of the sandbox comes back as a typed error', async () => {
    const outcome = await runWith((job, outDir) =>
      writeResult(outDir, {
        v: 1,
        job,
        status: 'rejected',
        code: 'E_MEDIA_REJECTED',
        reason: 'format_not_allowed',
      }),
    );
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error).toBeInstanceOf(MediaRejectedError);
    expect(outcome.error).toMatchObject({ code: 'E_MEDIA_REJECTED', reason: 'format_not_allowed' });
    expect(captureFailure(outcome.error)).toEqual({
      processing_state: 'failed',
      failure_code: 'E_MEDIA_REJECTED',
      keepOriginal: true,
      retryable: true,
    });
    // Nothing of the job stays behind.
    expect(readdirSync(join(root, 'short/out'))).toEqual([]);
  });

  test('a file larger than the request allows never reaches the sandbox', async () => {
    const small: SandboxRequest = { ...audio, limits: { ...audio.limits, input_bytes: 4 } };
    expect(rejection(await runWith(null, small, Buffer.alloc(5)))).toBe('input_too_large');
    expect(readdirSync(join(root, 'short/in'))).toEqual([]);
  });

  test('no answer in time: the job is withdrawn', async () => {
    const client = new SpoolClient({ spoolDir: root, pollMs: 10, claimTimeoutMs: 100 });
    expect(rejection(await runWith(null, audio, Buffer.from('input bytes'), client))).toBe(
      'timeout',
    );
    expect(readdirSync(join(root, 'short/in'))).toEqual([]);
    // Started, then stuck: the deadline counts from the claim.
    const slow = new SpoolClient({ spoolDir: root, pollMs: 10, deadlineMs: () => 100 });
    const outcome = await runWith(() => 'hang', audio, Buffer.from('input bytes'), slow);
    expect(rejection(outcome)).toBe('timeout');
    expect(readdirSync(join(root, 'short/in'))).toEqual([]);
  });

  test('a sandbox that stopped after its claim and never answers', async () => {
    const slow = new SpoolClient({ spoolDir: root, pollMs: 10, deadlineMs: () => 100 });
    const outcome = await runWith(
      (job) => {
        // Its marker stays: the next start of the sandbox refuses the job as crashed.
        writeFileSync(join(root, 'short/out', claimMarkerName(job)), '1');
        return 'hang';
      },
      audio,
      Buffer.from('input bytes'),
      slow,
    );
    expect(rejection(outcome)).toBe('timeout');
    expect(readdirSync(join(root, 'short/in'))).toEqual([]);
  });
});

test('the job is readable by the group and writable by nobody but the worker', async () => {
  const outcome = await runWith(audioAnswer());
  expect(seenModes).toEqual({
    [outcome.job]: SPOOL_MODES.inDir,
    input: SPOOL_MODES.inFile,
    'request.json': SPOOL_MODES.inFile,
  });
  if (outcome.ok) await outcome.release();
  // The release clears out/ of the job, a marker left behind included.
  expect(readdirSync(join(root, 'short/out'))).toEqual([]);
});

test('a marker the sandbox left after its result is cleared with the outputs', async () => {
  const outcome = await runWith(audioAnswer());
  // The stand-in removes its marker; put it back as if the sandbox had stopped before it could.
  writeFileSync(join(root, 'short/out', claimMarkerName(outcome.job)), '1');
  if (outcome.ok) await outcome.release();
  expect(readdirSync(join(root, 'short/out'))).toEqual([]);
});

describe('an answer that fails a check is refused as invalid_result, and nothing is uploaded', () => {
  test.each<[string, Answer]>([
    [
      'an output that is a link to a secret',
      audioAnswer((_, outDir) => {
        rmSync(join(outDir, 'normalized.opus'));
        symlinkSync('/proc/self/environ', join(outDir, 'normalized.opus'));
      }),
    ],
    [
      'an output that is a FIFO, which would block a read',
      audioAnswer((_, outDir) => {
        rmSync(join(outDir, 'normalized.opus'));
        execFileSync('mkfifo', [join(outDir, 'normalized.opus')]);
      }),
    ],
    [
      'an output of another size than the result states',
      audioAnswer((_, outDir) => {
        writeFileSync(join(outDir, 'normalized.opus'), Buffer.concat([OPUS, OPUS]));
      }),
    ],
    [
      'an output that does not start like Ogg Opus',
      audioAnswer((_, outDir) => {
        writeFileSync(join(outDir, 'normalized.opus'), Buffer.alloc(OPUS.byteLength, 0x41));
      }),
    ],
    [
      'a result that is a link',
      (job, outDir) => {
        writeFileSync(
          join(root, 'elsewhere.json'),
          JSON.stringify({
            v: 1,
            job,
            status: 'rejected',
            code: 'E_MEDIA_REJECTED',
            reason: 'timeout',
          }),
        );
        symlinkSync(join(root, 'elsewhere.json'), join(outDir, 'result.json'));
      },
    ],
    ['a result that is not JSON', (_, outDir) => writeFileSync(join(outDir, 'result.json'), '{')],
    [
      'a result for another job',
      (_, outDir) =>
        writeResult(outDir, {
          v: 1,
          job: 'other',
          status: 'rejected',
          code: 'E_MEDIA_REJECTED',
          reason: 'timeout',
        }),
    ],
    [
      'a result of another operation',
      (job, outDir) =>
        writeResult(outDir, {
          v: 1,
          job,
          status: 'ok',
          op: 'mime.parse',
          outputs: [],
          meta: { attachments: 0 },
        }),
    ],
    [
      'an output name the operation does not write',
      (job, outDir) => {
        writeFileSync(join(outDir, 'normalized.opus'), OPUS);
        writeFileSync(join(outDir, 'image.jpg'), Buffer.from([0xff, 0xd8, 0xff]));
        writeResult(outDir, {
          v: 1,
          job,
          status: 'ok',
          op: 'audio.normalize',
          outputs: [
            { name: 'normalized.opus', type: 'audio/ogg', bytes: OPUS.byteLength },
            { name: 'image.jpg', type: 'image/jpeg', bytes: 3 },
          ],
          meta: { source_format: 'ogg', source_codec: 'opus', source_duration_s: 1, duration_s: 1 },
        });
      },
    ],
    ['outputs over the cap of the request', audioAnswer()],
  ])('%s', async (name, answer) => {
    const request =
      name === 'outputs over the cap of the request'
        ? { ...audio, limits: { ...audio.limits, output_bytes: 10 } }
        : audio;
    const outcome = await runWith(answer, request);
    expect(rejection(outcome)).toBe('invalid_result');
    expect(readdirSync(join(root, 'short/out'))).toEqual([]);
  });

  test('an out/ directory that is a link to another', async () => {
    const outcome = await runWith((job, outDir) => {
      const other = join(root, 'other');
      mkdirSync(other);
      audioAnswer()(job, other, '');
      rmSync(outDir, { recursive: true });
      symlinkSync(other, outDir);
    });
    expect(rejection(outcome)).toBe('invalid_result');
  });

  test('an output swapped for a link after the check is refused when opened for the upload', async () => {
    const outcome = await runWith(audioAnswer());
    if (!outcome.ok) throw new Error('expected an output');
    const path = join(root, 'short/out', outcome.job, 'normalized.opus');
    rmSync(path);
    symlinkSync('/etc/hostname', path);
    await expect(outcome.outputs[0]?.open()).rejects.toThrow();
  });
});

test('old jobs and answers are swept, current ones stay', async () => {
  for (const path of ['short/in/old', 'short/out/old', 'long/out/new']) {
    mkdirSync(join(root, path), { recursive: true });
  }
  writeFileSync(join(root, 'short/out/old.claimed'), '1');
  const past = (Date.now() - STALE_AFTER_MS - 60_000) / 1000;
  for (const path of ['short/in/old', 'short/out/old', 'short/out/old.claimed']) {
    utimesSync(join(root, path), past, past);
  }
  const client = new SpoolClient({ spoolDir: root });
  expect(await client.sweep()).toBe(3);
  expect(existsSync(join(root, 'long/out/new'))).toBe(true);
  expect(await new SpoolClient({ spoolDir: join(root, 'none') }).sweep()).toBe(0);
});

test('the types and first bytes the worker expects', () => {
  expect(typeOf('audio.normalize', 'normalized.opus')).toBe('audio/ogg');
  expect(typeOf('image.reencode', 'image.jpg')).toBe('image/jpeg');
  expect(typeOf('mime.parse', 'message.json')).toBe('application/json');
  expect(typeOf('mime.parse', 'attachment-3')).toBe('application/octet-stream');
  expect(typeOf('mime.parse', '../result.json')).toBeNull();
  expect(hasSignature('audio/ogg', OPUS)).toBe(true);
  expect(hasSignature('image/jpeg', Buffer.from([0xff, 0xd8, 0xff]))).toBe(true);
  expect(hasSignature('image/jpeg', Buffer.from('<svg'))).toBe(false);
  expect(hasSignature('application/json', Buffer.from('{}'))).toBe(true);
  expect(hasSignature('application/octet-stream', Buffer.alloc(0))).toBe(true);
});

describe('one job per lane at a time, so a taken-over decoder finds no other file', () => {
  const client = () =>
    new SpoolClient({ spoolDir: root, pollMs: 10, claimTimeoutMs: 2000, deadlineMs: () => 2000 });
  const jobsIn = (lane: string) =>
    readdirSync(join(root, lane, 'in')).filter((name) => !name.endsWith('.tmp'));
  /** Answers a job by hand, as a sandbox that ran out of time. */
  const refuse = (lane: string, job: string) => {
    mkdirSync(join(root, lane, 'out', job));
    writeResult(join(root, lane, 'out', job), {
      v: 1,
      job,
      status: 'rejected',
      code: 'E_MEDIA_REJECTED',
      reason: 'timeout',
    });
  };

  test('the next job is written only after the outputs of the last one are released', async () => {
    const shared = client();
    const first = await runWith(audioAnswer(), audio, Buffer.from('input bytes'), shared);
    expect(first.ok).toBe(true);
    const second = shared.run({
      lane: 'short',
      request: audio,
      input: Readable.from([Buffer.from('next')]),
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(jobsIn('short')).toEqual([]);
    if (first.ok) await first.release();
    await vi.waitFor(() => expect(jobsIn('short')).toHaveLength(1));
    refuse('short', jobsIn('short')[0] ?? '');
    expect(rejection(await second)).toBe('timeout');
  });

  test('a refused job frees its lane at once, and the other lane never waits', async () => {
    const shared = client();
    const refused = await runWith(
      (job, outDir) => {
        writeResult(outDir, {
          v: 1,
          job,
          status: 'rejected',
          code: 'E_MEDIA_REJECTED',
          reason: 'timeout',
        });
      },
      audio,
      Buffer.from('input bytes'),
      shared,
    );
    expect(rejection(refused)).toBe('timeout');
    const accepted = await runWith(audioAnswer(), audio, Buffer.from('input bytes'), shared);
    expect(accepted.ok).toBe(true);
    // The short lane is held, the long one is not.
    const long = shared.run({
      lane: 'long',
      request: audio,
      input: Readable.from([Buffer.from('x')]),
    });
    await vi.waitFor(() => expect(jobsIn('long')).toHaveLength(1));
    refuse('long', jobsIn('long')[0] ?? '');
    expect(rejection(await long)).toBe('timeout');
    if (accepted.ok) await accepted.release();
  });

  test('a lane whose outputs are never released frees itself after holdMs', async () => {
    const shared = new SpoolClient({
      spoolDir: root,
      pollMs: 10,
      claimTimeoutMs: 2000,
      deadlineMs: () => 2000,
      holdMs: 30,
    });
    expect((await runWith(audioAnswer(), audio, Buffer.from('input bytes'), shared)).ok).toBe(true);
    expect((await runWith(audioAnswer(), audio, Buffer.from('input bytes'), shared)).ok).toBe(true);
  });

  test('an aborted run frees its lane', async () => {
    const shared = client();
    const stop = new AbortController();
    stop.abort(new Error('stopped'));
    await expect(
      shared.run({
        lane: 'short',
        request: audio,
        input: Readable.from([Buffer.from('x')]),
        signal: stop.signal,
      }),
    ).rejects.toThrow('stopped');
    expect((await runWith(audioAnswer(), audio, Buffer.from('input bytes'), shared)).ok).toBe(true);
  });
});

test('a spool directory that is a link is refused before anything is written', async () => {
  rmSync(join(root, 'short/in'), { recursive: true });
  mkdirSync(join(root, 'elsewhere'));
  symlinkSync(join(root, 'elsewhere'), join(root, 'short/in'));
  await expect(runWith(audioAnswer())).rejects.toThrow('is not a directory');
  expect(readdirSync(join(root, 'elsewhere'))).toEqual([]);
});
