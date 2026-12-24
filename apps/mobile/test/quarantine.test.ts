// SPDX-License-Identifier: AGPL-3.0-only
// The part of the flaky-test quarantine that the browser tests run (e2e/quarantine.ts, 06-quality §2.6).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { quarantined, skipReason, testName } from '../e2e/quarantine';

const NAME = 'sign-in.spec.ts › signs in';

test('names a test by its file and titles, as quarantine.json does', () => {
  expect(testName(['sign-in.spec.ts', 'a batch', 'is refused'])).toBe(
    'sign-in.spec.ts › a batch › is refused',
  );
});

test('the blocking jobs skip the quarantined tests, the other job runs only them, a developer runs all', () => {
  const list = new Set([NAME]);
  expect(skipReason('skip', NAME, list)).toMatch(/quarantined/);
  expect(skipReason('skip', 'other.spec.ts › x', list)).toBeUndefined();
  expect(skipReason('only', NAME, list)).toBeUndefined();
  expect(skipReason('only', 'other.spec.ts › x', list)).toBe('not quarantined');
  expect(skipReason(undefined, NAME, list)).toBeUndefined();
});

test('reads the names from the list', () => {
  const directory = mkdtempSync(join(tmpdir(), 'quarantine-'));
  const file = join(directory, 'quarantine.json');
  writeFileSync(file, JSON.stringify({ $comment: 'x', tests: [{ test: NAME, issue: 1 }] }));
  expect([...quarantined(file)]).toEqual([NAME]);
  expect(quarantined().size).toBeGreaterThanOrEqual(0);
  rmSync(directory, { recursive: true });
});
