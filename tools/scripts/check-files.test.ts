// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { problemWith } from './check-files.ts';

test.each([
  ['apps/desktop/src-tauri/target/debug/app', 10, 'build output'],
  ['apps/desktop/src-tauri/gen/schemas/linux-schema.json', 10, 'build output'],
  ['packages/core/dist/index.js', 10, 'build output'],
  ['apps/mobile/node_modules/a/index.js', 10, 'build output'],
  ['apps/api/.env', 10, 'private settings'],
  ['.env.production', 10, 'private settings'],
  ['docs/video.mp4', 3 * 1024 * 1024, '3.0 MB'],
])('rejects %s', (path, bytes, problem) => {
  expect(problemWith(path, bytes)).toContain(problem);
});

test.each(['apps/api/.env.example', 'apps/api/src/env.ts', 'apps/mobile/app/dist/a.ts'])(
  'accepts %s',
  (path) => {
    expect(problemWith(path, 10)).toBeUndefined();
  },
);
