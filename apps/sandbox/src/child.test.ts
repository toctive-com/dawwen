// SPDX-License-Identifier: AGPL-3.0-only
import { writeFileSync } from 'node:fs';
import { DEFAULT_LIMITS } from '@dawwen/core';
import { afterEach, expect, test } from 'vitest';
import { childInputSchema, runChild } from './child.js';
import { jobDirectories } from './testing/media.js';

const directories: { remove(): void }[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) directory.remove();
});
const paths = (input: string) => {
  const directory = jobDirectories();
  directories.push(directory);
  writeFileSync(directory.input, input);
  return { input: directory.input, outDir: directory.outDir, workDir: directory.workDir };
};

test('runs images and mail, and refuses audio, which runs in ffmpeg', async () => {
  const mail = { op: 'mime.parse', limits: DEFAULT_LIMITS['mime.parse'] } as const;
  expect(await runChild({ request: mail, paths: paths('Subject: hi\r\n\r\nbody') })).toMatchObject({
    done: { meta: { attachments: 0 } },
  });
  const image = { op: 'image.reencode', limits: DEFAULT_LIMITS['image.reencode'] } as const;
  expect(await runChild({ request: image, paths: paths('<svg/>') })).toEqual({
    rejected: 'format_not_allowed',
  });
  const audio = { op: 'audio.normalize', limits: DEFAULT_LIMITS['audio.normalize'] } as const;
  expect(await runChild({ request: audio, paths: paths('') })).toEqual({
    rejected: 'invalid_request',
  });
});

test('an unexpected error is a refusal too', async () => {
  const mail = { op: 'mime.parse', limits: DEFAULT_LIMITS['mime.parse'] } as const;
  const missing = { input: '/nonexistent', outDir: '/nonexistent', workDir: '/nonexistent' };
  expect(await runChild({ request: mail, paths: missing })).toEqual({ rejected: 'decode_failed' });
});

test('its input is checked like a request', () => {
  expect(childInputSchema.safeParse({ request: { op: 'shell.exec' }, paths: {} }).success).toBe(
    false,
  );
});
