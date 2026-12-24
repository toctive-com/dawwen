// SPDX-License-Identifier: AGPL-3.0-only
// The sandbox with the real ffmpeg of its image (02-architecture §8.1.2 item 8, T0.7-32): the `ffmpeg` stage of
// infra/docker/Dockerfile is built, its static programs are taken out, and the spool runs them on crafted files while a
// listener on this computer waits for any connection. Needs Docker; the first build takes a few minutes.
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DEFAULT_LIMITS, type SandboxLane, type SandboxRequest } from '@dawwen/core';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { childProcessRunner, Spool } from './spool.js';
import { au, nestedMail, wav } from './testing/media.js';

const ROOT = resolve(import.meta.dirname, '../../..');
// Real decoding, and a 48 MP image to make: slower than a unit test.
vi.setConfig({ testTimeout: 60_000 });
const IMAGE = 'dawwen-ffmpeg:test';

let scratch: string;
let tools: { ffmpeg: string; ffprobe: string };
let listener: Server;
let port = 0;
const connections: string[] = [];

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), 'dawwen-sandbox-it-'));
  execFileSync(
    'docker',
    ['build', '--file=infra/docker/Dockerfile', '--target=ffmpeg', `--tag=${IMAGE}`, '.'],
    { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] },
  );
  const container = execFileSync('docker', ['create', IMAGE], { encoding: 'utf8' }).trim();
  try {
    for (const name of ['ffmpeg', 'ffprobe']) {
      execFileSync('docker', ['cp', `${container}:/opt/ffmpeg/bin/${name}`, join(scratch, name)]);
    }
  } finally {
    execFileSync('docker', ['rm', container]);
  }
  tools = { ffmpeg: join(scratch, 'ffmpeg'), ffprobe: join(scratch, 'ffprobe') };
  // The child process of images and mail runs from dist.
  execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json'], {
    cwd: join(ROOT, 'apps/sandbox'),
  });
  listener = createServer((socket) => {
    connections.push(`${socket.remoteAddress}:${socket.remotePort}`);
    socket.destroy();
  });
  await new Promise<void>((done) => listener.listen(0, '127.0.0.1', done));
  port = (listener.address() as { port: number }).port;
}, 900_000);

afterAll(async () => {
  await new Promise((done) => listener?.close(done));
  // The jobs were read-only, as in/ is for the sandbox.
  for (const spool of readdirSync(scratch).filter((name) => name.startsWith('spool-'))) {
    const inDir = join(scratch, spool, 'in');
    chmodSync(inDir, 0o755);
    for (const job of readdirSync(inDir)) chmodSync(join(inDir, job), 0o755);
  }
  rmSync(scratch, { recursive: true, force: true });
});

let count = 0;
/** Puts one job into a fresh spool of the lane, runs it, and returns the result and the spool. */
async function run(lane: SandboxLane, request: SandboxRequest, input: Buffer | string) {
  count += 1;
  const job = `job-${count}`;
  const spoolDir = join(scratch, `spool-${count}`);
  mkdirSync(join(spoolDir, 'in', job), { recursive: true });
  mkdirSync(join(spoolDir, 'work'));
  writeFileSync(join(spoolDir, 'in', job, 'input'), input);
  writeFileSync(join(spoolDir, 'in', job, 'request.json'), JSON.stringify(request));
  // in/ belongs to the worker: the sandbox, ffmpeg and the child process can read it and change nothing in it.
  for (const name of ['input', 'request.json']) chmodSync(join(spoolDir, 'in', job, name), 0o444);
  for (const path of [join(spoolDir, 'in', job), join(spoolDir, 'in')]) chmodSync(path, 0o555);
  const spool = new Spool({
    lane,
    spoolDir,
    workDir: join(spoolDir, 'work'),
    tools,
    runChild: childProcessRunner(join(ROOT, 'apps/sandbox/dist/child.js')),
  });
  const result = await spool.process(job, new AbortController().signal);
  // The input stays for the worker to delete.
  expect(readdirSync(join(spoolDir, 'in', job)).sort()).toEqual(['input', 'request.json']);
  return { result, outDir: join(spoolDir, 'out', job) };
}

const audio = (window?: { start_s: number; duration_s: number }): SandboxRequest => ({
  op: 'audio.normalize',
  limits: DEFAULT_LIMITS['audio.normalize'],
  ...(window ? { window } : {}),
});

test('the build has the file protocol only, the allowed containers only, and is LGPL', () => {
  const protocols = execFileSync(tools.ffmpeg, ['-hide_banner', '-protocols'], {
    encoding: 'utf8',
  });
  expect(
    protocols
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  ).toEqual(['Supported file protocols:', 'Input:', 'file', 'Output:', 'file']);
  const demuxers = execFileSync(tools.ffmpeg, ['-hide_banner', '-demuxers'], { encoding: 'utf8' });
  for (const absent of ['hls', 'concat', 'image2', 'avi', 'sdp', 'rtsp', 'dash']) {
    expect(demuxers).not.toMatch(new RegExp(`^ D\\s+${absent}\\b`, 'm'));
  }
  const licence = execFileSync(tools.ffmpeg, ['-hide_banner', '-L'], { encoding: 'utf8' });
  expect(licence).toContain('GNU Lesser General Public');
  const build = execFileSync(tools.ffmpeg, ['-hide_banner', '-buildconf'], { encoding: 'utf8' });
  expect(build).toContain('--disable-network');
  expect(build).not.toMatch(/--enable-(gpl|nonfree)/);
});

test('a recording becomes 16 kHz mono Opus in Ogg, and its input stays for the worker', async () => {
  const { result, outDir } = await run('short', audio(), wav(3));
  expect(result).toMatchObject({
    status: 'ok',
    outputs: [{ name: 'normalized.opus', type: 'audio/ogg' }],
    meta: { source_format: 'wav', source_codec: 'pcm_u8', source_duration_s: 3 },
  });
  const output = `file:${join(outDir, 'normalized.opus')}`;
  const probe = JSON.parse(
    execFileSync(
      tools.ffprobe,
      ['-v', 'error', '-show_entries', 'stream=codec_name,channels', '-of', 'json', output],
      { encoding: 'utf8' },
    ),
  ) as { streams: { codec_name: string; channels: number }[] };
  // Opus always decodes at 48 kHz; the encoder was given 16 kHz mono.
  expect(probe.streams[0]).toMatchObject({ codec_name: 'opus', channels: 1 });
  expect(readFileSync(join(outDir, 'normalized.opus')).subarray(28, 36).toString()).toBe(
    'OpusHead',
  );
});

describe('[F0.7-AC19] crafted inputs make no network attempt and end E_MEDIA_REJECTED', () => {
  const target = () => `http://127.0.0.1:${port}/x`;
  const crafted = () => ({
    'an HLS playlist with http': `#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\n${target()}\n#EXT-X-ENDLIST\n`,
    'an HLS playlist with concat:': `#EXTM3U\n#EXTINF:10,\nconcat:${target()}|file:///etc/passwd\n#EXT-X-ENDLIST\n`,
    'an HLS playlist with subfile:': `#EXTM3U\n#EXTINF:10,\nsubfile,,start,0,end,0,,:${target()}\n#EXT-X-ENDLIST\n`,
    'a concat list with http and a local file': `ffconcat version 1.0\nfile '${target()}'\nfile '/etc/passwd'\n`,
    'an SDP file that opens a socket': `v=0\no=- 0 0 IN IP4 127.0.0.1\ns=x\nc=IN IP4 127.0.0.1\nt=0 0\nm=audio ${port} RTP/AVP 0\n`,
  });

  test.each(Object.keys(crafted()))('%s', async (name) => {
    const input = crafted()[name as keyof ReturnType<typeof crafted>];
    const { result } = await run('short', audio(), input);
    expect(result).toMatchObject({
      status: 'rejected',
      code: 'E_MEDIA_REJECTED',
      reason: 'format_not_allowed',
    });
    expect(connections).toEqual([]);
  });

  test('a container outside the allow-list', async () => {
    const { result } = await run('short', audio(), au(2));
    expect(result).toMatchObject({ status: 'rejected', reason: 'format_not_allowed' });
  });

  test('the short lane refuses a recording over 600 s, which the long lane takes one window at a time', async () => {
    const recording = wav(601);
    expect((await run('short', audio(), recording)).result).toMatchObject({
      status: 'rejected',
      reason: 'duration_over_cap',
    });
    const { result } = await run('long', audio({ start_s: 590, duration_s: 600 }), recording);
    expect(result).toMatchObject({ status: 'ok' });
    expect(result?.status === 'ok' && result.meta).toMatchObject({ source_duration_s: 601 });
    expect(
      (result?.status === 'ok' && 'duration_s' in result.meta && result.meta.duration_s) || 0,
    ).toBeCloseTo(11, 0);
  });

  test('an image over 40 MP, in the child process that the wall clock can kill', async () => {
    const bomb = await sharp({
      create: { width: 8000, height: 6000, channels: 3, background: '#000' },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    const request: SandboxRequest = {
      op: 'image.reencode',
      limits: DEFAULT_LIMITS['image.reencode'],
    };
    expect((await run('short', request, bomb)).result).toMatchObject({ reason: 'too_many_pixels' });
    const photo = await sharp({
      create: { width: 64, height: 48, channels: 3, background: '#123456' },
    })
      .jpeg()
      .toBuffer();
    expect((await run('short', request, photo)).result).toMatchObject({ status: 'ok' });
  });

  test('a mail nested too deep', async () => {
    const request: SandboxRequest = { op: 'mime.parse', limits: DEFAULT_LIMITS['mime.parse'] };
    expect((await run('short', request, nestedMail(12))).result).toMatchObject({
      reason: 'too_deep',
    });
    expect(connections).toEqual([]);
  });
});
