// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  audioWallSeconds,
  DEFAULT_LIMITS,
  isSandboxOperation,
  jobIdSchema,
  resultDeadlineSeconds,
  SANDBOX_CAPS,
  SANDBOX_OPERATIONS,
  SANDBOX_OUTPUTS,
  sandboxRequestSchema,
  sandboxResultSchema,
} from './spool.js';

describe('a request', () => {
  test('at the caps of each operation is valid', () => {
    for (const op of SANDBOX_OPERATIONS) {
      expect(sandboxRequestSchema.parse({ op, limits: DEFAULT_LIMITS[op] })).toEqual({
        op,
        limits: DEFAULT_LIMITS[op],
      });
    }
  });

  test('can never ask for more than the caps of 02-architecture §8.1.2', () => {
    const over = (op: (typeof SANDBOX_OPERATIONS)[number], key: string, value: number) =>
      sandboxRequestSchema.safeParse({ op, limits: { ...DEFAULT_LIMITS[op], [key]: value } })
        .success;
    expect(over('audio.normalize', 'input_bytes', SANDBOX_CAPS.audio.inputBytes + 1)).toBe(false);
    expect(over('audio.normalize', 'duration_s', 4 * 3600 + 1)).toBe(false);
    expect(over('audio.normalize', 'wall_s', 301)).toBe(false);
    expect(over('image.reencode', 'pixels', 40_000_001)).toBe(false);
    expect(over('image.reencode', 'input_bytes', 25 * 1024 * 1024 + 1)).toBe(false);
    expect(over('mime.parse', 'parts', 51)).toBe(false);
    expect(over('mime.parse', 'nesting', 11)).toBe(false);
    expect(over('mime.parse', 'input_bytes', 0)).toBe(false);
  });

  test('has no field for a path, a URL or an option of ffmpeg', () => {
    const request = { op: 'audio.normalize', limits: DEFAULT_LIMITS['audio.normalize'] };
    for (const extra of [{ input: 'http://example.invalid/a' }, { args: ['-i', 'concat:a|b'] }]) {
      expect(sandboxRequestSchema.safeParse({ ...request, ...extra }).success).toBe(false);
    }
    const window = { start_s: 0, duration_s: 601 };
    expect(sandboxRequestSchema.safeParse({ ...request, window }).success).toBe(false);
    expect(sandboxRequestSchema.safeParse({ op: 'shell.exec', limits: {} }).success).toBe(false);
  });
});

test('a job id is one plain word, never a path or a draft', () => {
  expect(jobIdSchema.safeParse('0b9f1c8e-6d2a-4a57-9d55-3c7d1e4f2a10').success).toBe(true);
  for (const id of ['', '../x', 'a/b', 'x.tmp', '.', 'a'.repeat(65)]) {
    expect(jobIdSchema.safeParse(id).success, id).toBe(false);
  }
});

test('a result is either outputs or a refusal with E_MEDIA_REJECTED', () => {
  const rejected = {
    v: 1,
    job: 'j',
    status: 'rejected',
    code: 'E_MEDIA_REJECTED',
    reason: 'timeout',
  };
  expect(sandboxResultSchema.parse(rejected)).toEqual(rejected);
  expect(sandboxResultSchema.safeParse({ ...rejected, code: 'E_OTHER' }).success).toBe(false);
  const ok = {
    v: 1,
    job: 'j',
    status: 'ok',
    op: 'image.reencode',
    outputs: [{ name: 'image.jpg', type: 'image/jpeg', bytes: 10 }],
    meta: { source_format: 'png', width: 1, height: 1 },
  };
  expect(sandboxResultSchema.parse(ok)).toEqual(ok);
  const named = { ...ok, outputs: [{ name: '../x', type: 'image/jpeg', bytes: 1 }] };
  expect(sandboxResultSchema.safeParse(named).success).toBe(false);
});

test('each operation writes its own fixed names', () => {
  expect(SANDBOX_OUTPUTS['audio.normalize'].name.test('normalized.opus')).toBe(true);
  expect(SANDBOX_OUTPUTS['image.reencode'].name.test('image.png')).toBe(false);
  expect(SANDBOX_OUTPUTS['mime.parse'].name.test('attachment-50')).toBe(true);
  expect(SANDBOX_OUTPUTS['mime.parse'].name.test('attachment-51')).toBe(false);
  expect(SANDBOX_OUTPUTS['mime.parse'].name.test('attachment-0')).toBe(false);
});

test('the wall time of audio is max(60 s, half the span), at most 300 s', () => {
  expect(audioWallSeconds(10, 300)).toBe(60);
  expect(audioWallSeconds(300, 300)).toBe(150);
  expect(audioWallSeconds(600, 300)).toBe(300);
  expect(audioWallSeconds(3600, 1000)).toBe(300);
  expect(audioWallSeconds(600, 30)).toBe(30);
});

test('the worker waits for the probes, the wall time, the kill and a margin', () => {
  expect(
    resultDeadlineSeconds({ op: 'audio.normalize', limits: DEFAULT_LIMITS['audio.normalize'] }),
  ).toBe(60 + 300 + 5 + 30);
  expect(resultDeadlineSeconds({ op: 'mime.parse', limits: DEFAULT_LIMITS['mime.parse'] })).toBe(
    95,
  );
});

test('only the three operations exist', () => {
  expect(isSandboxOperation('image.reencode')).toBe(true);
  expect(isSandboxOperation('shell.exec')).toBe(false);
});
