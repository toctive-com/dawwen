// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type AudioRequest, DEFAULT_LIMITS, isSandboxOperation, SANDBOX_CAPS } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import {
  ALLOWED_CODECS,
  ALLOWED_FORMATS,
  parseProbe,
  planAudio,
  type Probe,
  probeArgs,
  transcodeArgs,
} from './audio.js';
import { Rejection } from './outcome.js';

const request = (change: Partial<AudioRequest> = {}): AudioRequest => ({
  op: 'audio.normalize',
  limits: DEFAULT_LIMITS['audio.normalize'],
  ...change,
});
const probe = (change: Partial<Probe> = {}): Probe => ({
  format: 'ogg',
  codec: 'opus',
  duration: 42,
  ...change,
});
const reason = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (error instanceof Rejection) return error.reason;
    throw error;
  }
  return 'accepted';
};

test('accepts only the operations of the spool protocol', () => {
  expect(isSandboxOperation('audio.normalize')).toBe(true);
  expect(isSandboxOperation('shell.exec')).toBe(false);
  expect(isSandboxOperation(undefined)).toBe(false);
});

describe('ffmpeg is called with fixed arguments only', () => {
  test('ffprobe reads the input by its path, through the file protocol only', () => {
    const args = probeArgs('/spool/in/job/input');
    expect(args.slice(-1)).toEqual(['file:/spool/in/job/input']);
    expect(args.join(' ')).toContain('-protocol_whitelist file ');
  });

  test('the transcode maps the first audio stream to 16 kHz mono Opus, within the caps', () => {
    const args = transcodeArgs('/in', '/out.opus', { start: 0, span: 30, wallSeconds: 60 }, 1000);
    const text = args.join(' ');
    for (const part of [
      '-nostdin',
      '-protocol_whitelist file',
      '-i file:/in',
      '-t 30.000',
      '-map 0:a:0 -vn -sn -dn',
      '-map_metadata -1 -map_chapters -1',
      '-ac 1 -ar 16000',
      '-c:a libopus',
      '-threads 2',
      '-timelimit 120',
      '-fs 1000',
      '-f ogg',
    ]) {
      expect(text).toContain(part);
    }
    expect(args.at(-1)).toBe('file:/out.opus');
    expect(text).not.toMatch(/http|concat|subfile|pipe|tcp|data:/);
    expect(text).not.toContain('-ss');
  });

  test('a window seeks to its start', () => {
    const args = transcodeArgs('/in', '/out', { start: 600, span: 600, wallSeconds: 300 }, 1000);
    expect(args.join(' ')).toContain('-ss 600.000 -i file:/in -t 600.000');
  });

  test('the build of the image has exactly the demuxers of the allow-list', () => {
    const script = readFileSync(
      join(import.meta.dirname, '../../../infra/sandbox/build-ffmpeg.sh'),
      'utf8',
    );
    const demuxers = /^DEMUXERS=(.*)$/m.exec(script)?.[1]?.split(',');
    // ffprobe names a demuxer by all its names, the first of which is the one to enable.
    expect(demuxers?.sort()).toEqual(ALLOWED_FORMATS.map((format) => format.split(',')[0]).sort());
    const decoders = /^DECODERS=(.*)$/m.exec(script)?.[1]?.split(',') ?? [];
    // ffprobe names codecs, the build names decoders: mp3float decodes mp3, amrnb amr_nb.
    const codecOf: Record<string, string> = { mp3float: 'mp3', amrnb: 'amr_nb', amrwb: 'amr_wb' };
    expect(decoders.map((decoder) => codecOf[decoder] ?? decoder).sort()).toEqual(
      [...ALLOWED_CODECS].sort(),
    );
    expect(script).toContain('--enable-protocol=file \\');
    expect(script).toContain('--disable-network');
    expect(script).not.toMatch(/--enable-(gpl|nonfree|version3)/);
  });
});

describe('[F0.6-AC10] the allow-lists and caps refuse a file before ffmpeg converts it', () => {
  test.each([
    ['an HLS playlist', probe({ format: 'hls' }), 'format_not_allowed'],
    ['a concat list', probe({ format: 'concat' }), 'format_not_allowed'],
    ['an image sequence', probe({ format: 'image2' }), 'format_not_allowed'],
    ['a container under another name', probe({ format: 'mov' }), 'format_not_allowed'],
    ['a file without audio', probe({ codec: null }), 'no_audio'],
    ['a codec outside the list', probe({ codec: 'wmav2' }), 'codec_not_allowed'],
    ['a file that does not say how long it is', probe({ duration: null }), 'duration_unknown'],
    ['a file of no length', probe({ duration: 0 }), 'no_audio'],
  ])('%s', (_, probed, expected) => {
    expect(reason(() => planAudio(probed, request(), 'short'))).toBe(expected);
  });

  test('[F0.7-AC19] the short lane refuses a file over 600 s, which the long lane takes in windows', () => {
    const long = probe({ duration: 601 });
    expect(reason(() => planAudio(long, request(), 'short'))).toBe('duration_over_cap');
    expect(reason(() => planAudio(long, request(), 'long'))).toBe('duration_over_cap');
    const window = { start_s: 0, duration_s: 600 };
    expect(planAudio(long, request({ window }), 'long')).toEqual({
      start: 0,
      span: 600,
      wallSeconds: 300,
    });
    expect(planAudio(probe({ duration: 600 }), request(), 'short').span).toBe(600);
  });

  test('the long lane takes at most 4 hours, and the request can lower every cap', () => {
    const window = { start_s: 3 * 3600, duration_s: 600 };
    const meeting = probe({ duration: 4 * 3600 });
    expect(planAudio(meeting, request({ window }), 'long').span).toBe(600);
    expect(
      reason(() => planAudio(probe({ duration: 4 * 3600 + 1 }), request({ window }), 'long')),
    ).toBe('duration_over_cap');
    const lowered = request({ limits: { ...DEFAULT_LIMITS['audio.normalize'], duration_s: 30 } });
    expect(reason(() => planAudio(probe({ duration: 31 }), lowered, 'short'))).toBe(
      'duration_over_cap',
    );
  });

  test('a window that starts after the end is refused, and one past the end is cut', () => {
    const window = { start_s: 700, duration_s: 600 };
    expect(reason(() => planAudio(probe({ duration: 700 }), request({ window }), 'long'))).toBe(
      'invalid_request',
    );
    expect(planAudio(probe({ duration: 1000 }), request({ window }), 'long').span).toBe(300);
  });

  test('the wall time is max(60 s, half the span), at most 300 s and what the request allows', () => {
    expect(planAudio(probe({ duration: 10 }), request(), 'short').wallSeconds).toBe(60);
    expect(planAudio(probe({ duration: 500 }), request(), 'short').wallSeconds).toBe(250);
    const short = request({ limits: { ...DEFAULT_LIMITS['audio.normalize'], wall_s: 20 } });
    expect(planAudio(probe({ duration: 500 }), short, 'short').wallSeconds).toBe(20);
    expect(SANDBOX_CAPS.audio.maxWallSeconds).toBe(300);
  });
});

describe('the answer of ffprobe', () => {
  test('gives the container, the first audio codec and the duration', () => {
    const stdout = JSON.stringify({
      format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '12.500000' },
      streams: [
        { index: 0, codec_type: 'video', codec_name: 'h264' },
        { index: 1, codec_type: 'audio', codec_name: 'aac' },
      ],
    });
    expect(parseProbe(stdout)).toEqual({
      format: 'mov,mp4,m4a,3gp,3g2,mj2',
      codec: 'aac',
      duration: 12.5,
    });
  });

  test('without a duration, or not JSON at all', () => {
    const stdout = JSON.stringify({ format: { format_name: 'ogg', duration: 'N/A' }, streams: [] });
    expect(parseProbe(stdout)).toEqual({ format: 'ogg', codec: null, duration: null });
    expect(reason(() => parseProbe('not json'))).toBe('decode_failed');
    expect(reason(() => parseProbe('{"streams": []}'))).toBe('decode_failed');
  });
});
