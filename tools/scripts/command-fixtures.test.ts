// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { oldClientSetSchema } from '@dawwen/core/old-clients';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { FIXTURE_DIR, record } from './command-fixtures.ts';

let root: string;
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'command-fixtures-'));
  git('init', '--quiet');
  writeFileSync(join(root, 'README.md'), 'x\n');
  git('add', '.');
  git('-c', 'user.name=x', '-c', 'user.email=x@example.com', 'commit', '--quiet', '-m', 'x');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test('[F0.7-AC18] records the set of a clean checkout once, under the name of its release', () => {
  const options = { release: 'v1.2.0', build: 'ios-42', force: false };
  const target = record(root, options);
  expect(target).toBe(join(root, FIXTURE_DIR, 'v1.2.0.json'));
  const set = oldClientSetSchema.parse(JSON.parse(readFileSync(target, 'utf8')));
  expect(set).toMatchObject({
    release: 'v1.2.0',
    build_id: 'ios-42',
    commit: git('rev-parse', 'HEAD'),
  });
  // Now the checkout has a new file, and the set exists: both refuse.
  expect(() => record(root, options)).toThrow(/clean checkout/);
  git('add', '.');
  git('-c', 'user.name=x', '-c', 'user.email=x@example.com', 'commit', '--quiet', '-m', 'set');
  expect(() => record(root, options)).toThrow(/never changed/);
});
