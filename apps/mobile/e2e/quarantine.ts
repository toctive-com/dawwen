// SPDX-License-Identifier: AGPL-3.0-only
// The quarantine of flaky tests (06-quality §2.6): quarantine.json names them, and QUARANTINE says what a run does with
// them. tools/scripts/quarantine.ts checks the file and proposes new entries.
//   QUARANTINE=skip  the jobs that block a merge: every test but the quarantined ones
//   QUARANTINE=only  the job that does not block: only the quarantined ones
//   (unset)          every test, as on a developer's computer
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The name of a test in quarantine.json: its file and its titles, as Playwright's `titlePath`. */
export const testName = (titlePath: readonly string[]): string => titlePath.join(' › ');

/** The names of the quarantined tests. */
export function quarantined(file = join(__dirname, 'quarantine.json')): Set<string> {
  const { tests } = JSON.parse(readFileSync(file, 'utf8')) as { tests: { test: string }[] };
  return new Set(tests.map(({ test }) => test));
}

/** Why the test does not run in this mode, or undefined when it runs. */
export function skipReason(
  mode: string | undefined,
  name: string,
  list: ReadonlySet<string>,
): string | undefined {
  if (mode === 'skip' && list.has(name)) return 'quarantined: runs in the job that does not block';
  if (mode === 'only' && !list.has(name)) return 'not quarantined';
  return undefined;
}
