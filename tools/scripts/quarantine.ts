// SPDX-License-Identifier: AGPL-3.0-only
// The quarantine of flaky browser tests (06-quality §2.6, docs/dev-setup.md "Flaky tests"). A test that failed and then
// passed on the retry is flaky: nightly.yml proposes it for apps/mobile/e2e/quarantine.json in an issue, and a
// quarantined test must be fixed or deleted by its `until` date.
//
//   pnpm quarantine check               the file is valid (part of `pnpm check`)
//   pnpm quarantine expired             lists entries past their date; fails when there is one
//   pnpm quarantine flaky <results...>  the flaky tests of Playwright JSON results that are not quarantined yet, as JSON
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const QUARANTINE_FILE = 'apps/mobile/e2e/quarantine.json';

/** How long a test may stay quarantined. */
export const QUARANTINE_DAYS = 7;

const day = z.iso.date();

export const quarantineSchema = z.strictObject({
  $comment: z.string(),
  tests: z.array(
    z.strictObject({
      /** File and titles, as `testName()` of apps/mobile/e2e/quarantine.ts writes them. */
      test: z.string().regex(/^[\w./-]+\.spec\.ts › /),
      /** The issue that tracks the fix. */
      issue: z.int().positive(),
      since: day,
      until: day,
    }),
  ),
});

export type Quarantine = z.infer<typeof quarantineSchema>;

/** The problems of a quarantine list: duplicates, and a date range that is reversed or too long. */
export function checkQuarantine(list: Quarantine): string[] {
  const names = list.tests.map(({ test }) => test);
  const problems = names
    .filter((name, index) => names.indexOf(name) !== index)
    .map((name) => `${name}: is in the list twice`);
  for (const { test, since, until } of list.tests) {
    const days = (Date.parse(until) - Date.parse(since)) / 86_400_000;
    if (days < 0 || days > QUARANTINE_DAYS) {
      problems.push(`${test}: may stay ${String(QUARANTINE_DAYS)} days, not ${since} to ${until}`);
    }
  }
  return problems;
}

/** The entries whose date has passed on `today` (YYYY-MM-DD). */
export const expiredEntries = (list: Quarantine, today: string) =>
  list.tests.filter(({ until }) => until < today);

interface Spec {
  title: string;
  tests: { projectName: string; status: 'expected' | 'unexpected' | 'flaky' | 'skipped' }[];
}

interface Suite {
  title: string;
  specs?: Spec[];
  suites?: Suite[];
}

export interface Flaky {
  /** As in quarantine.json. */
  test: string;
  /** Where it was flaky, such as `webkit-ar`. */
  projects: string[];
}

/**
 * The tests of Playwright JSON reports (reporter `json`) that failed and then passed on the retry, with the projects where
 * they did, minus the ones in `quarantined`. The name is the file and the titles, like `testName()` of the e2e fixtures.
 */
export function flakyTests(reports: readonly unknown[], quarantined: ReadonlySet<string>): Flaky[] {
  const found = new Map<string, Set<string>>();
  const visit = (suite: Suite, path: readonly string[]) => {
    const here = [...path, suite.title];
    for (const spec of suite.specs ?? []) {
      const name = [...here, spec.title].join(' › ');
      for (const { projectName, status } of spec.tests) {
        if (status !== 'flaky' || quarantined.has(name)) continue;
        found.set(name, (found.get(name) ?? new Set()).add(projectName));
      }
    }
    for (const child of suite.suites ?? []) visit(child, here);
  };
  for (const report of reports) {
    for (const suite of (report as { suites?: Suite[] }).suites ?? []) visit(suite, []);
  }
  return [...found]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([test, projects]) => ({ test, projects: [...projects].sort() }));
}

/** The line to add to quarantine.json for a flaky test, once its issue exists. */
export const entryFor = (test: string, issue: number, today: string) => ({
  test,
  issue,
  since: today,
  until: new Date(Date.parse(today) + QUARANTINE_DAYS * 86_400_000).toISOString().slice(0, 10),
});

export const loadQuarantine = (root: string): Quarantine =>
  quarantineSchema.parse(JSON.parse(readFileSync(join(root, QUARANTINE_FILE), 'utf8')));

function main(command: string | undefined, files: string[]): void {
  const root = resolve(import.meta.dirname, '../..');
  const list = loadQuarantine(root);
  const today = new Date().toISOString().slice(0, 10);
  const fail = (lines: string[]) => {
    for (const line of lines) console.error(line);
    if (lines.length > 0) process.exitCode = 1;
  };
  if (command === 'check') {
    fail(checkQuarantine(list).map((problem) => `${QUARANTINE_FILE}: ${problem}`));
  } else if (command === 'expired') {
    fail(
      expiredEntries(list, today).map(
        ({ test, issue, until }) =>
          `${test}: quarantined until ${until} (#${String(issue)}); fix or delete it`,
      ),
    );
  } else if (command === 'flaky') {
    const reports = files.map((file) => JSON.parse(readFileSync(file, 'utf8')) as unknown);
    const quarantined = new Set(list.tests.map(({ test }) => test));
    console.log(JSON.stringify(flakyTests(reports, quarantined)));
  } else {
    console.error('Usage: pnpm quarantine check | expired | flaky <results.json...>');
    process.exitCode = 2;
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2], process.argv.slice(3));
}
