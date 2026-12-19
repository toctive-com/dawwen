// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createEnvFiles } from './dev-env.ts';

let apps: string;
beforeEach(() => {
  apps = mkdtempSync(join(tmpdir(), 'dawwen-env-'));
  for (const app of ['api', 'worker', 'desktop']) mkdirSync(join(apps, app));
  writeFileSync(join(apps, 'api/.env.example'), 'PORT=8080');
  writeFileSync(join(apps, 'worker/.env.example'), 'AI_FAKE=1');
});
afterEach(() => rmSync(apps, { recursive: true }));

test('creates missing settings and keeps existing ones', () => {
  writeFileSync(join(apps, 'worker/.env'), 'AI_FAKE=0');
  expect(createEnvFiles(apps)).toEqual(['api']);
  expect(readFileSync(join(apps, 'api/.env'), 'utf8')).toBe('PORT=8080');
  expect(readFileSync(join(apps, 'worker/.env'), 'utf8')).toBe('AI_FAKE=0');
  expect(createEnvFiles(apps)).toEqual([]);
});
