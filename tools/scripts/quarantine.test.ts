// SPDX-License-Identifier: AGPL-3.0-only
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  checkQuarantine,
  entryFor,
  expiredEntries,
  flakyTests,
  loadQuarantine,
  type Quarantine,
  quarantineSchema,
} from './quarantine.ts';

const NAME = 'sign-in.spec.ts › [F0.4-AC7] the code signs in';

/** A Playwright JSON report: one file, a test at the top, one in a `describe`. */
const report = (top: string, nested: string, project = 'webkit-ar') => ({
  suites: [
    {
      title: 'sign-in.spec.ts',
      specs: [
        { title: '[F0.4-AC7] the code signs in', tests: [{ projectName: project, status: top }] },
      ],
      suites: [
        {
          title: 'a batch',
          specs: [{ title: 'is refused', tests: [{ projectName: project, status: nested }] }],
        },
      ],
    },
  ],
});

const list = (tests: Quarantine['tests']): Quarantine => ({ $comment: 'x', tests });

describe('flaky-test quarantine (06-quality §2.6)', () => {
  test('finds the tests that passed only on the retry, with their projects, minus the quarantined ones', () => {
    const reports = [
      report('flaky', 'expected'),
      report('flaky', 'flaky', 'chromium-en'),
      report('unexpected', 'skipped'),
    ];
    expect(flakyTests(reports, new Set())).toEqual([
      { test: NAME, projects: ['chromium-en', 'webkit-ar'] },
      { test: 'sign-in.spec.ts › a batch › is refused', projects: ['chromium-en'] },
    ]);
    expect(flakyTests(reports, new Set([NAME])).map(({ test: name }) => name)).toEqual([
      'sign-in.spec.ts › a batch › is refused',
    ]);
    expect(flakyTests([{}], new Set())).toEqual([]);
  });

  test('proposes seven days, and checks the dates and duplicates of the list', () => {
    const entry = entryFor(NAME, 12, '2026-12-28');
    expect(entry).toEqual({ test: NAME, issue: 12, since: '2026-12-28', until: '2027-01-04' });
    expect(checkQuarantine(list([entry]))).toEqual([]);
    expect(checkQuarantine(list([entry, entry]))).toEqual([`${NAME}: is in the list twice`]);
    expect(checkQuarantine(list([{ ...entry, until: '2027-01-05' }]))).toHaveLength(1);
    expect(checkQuarantine(list([{ ...entry, until: '2026-12-27' }]))).toHaveLength(1);
    expect(() => quarantineSchema.parse(list([{ ...entry, test: 'no file' }]))).toThrow();
  });

  test('an entry expires the day after its date', () => {
    const entry = entryFor(NAME, 12, '2026-12-28');
    expect(expiredEntries(list([entry]), '2027-01-04')).toEqual([]);
    expect(expiredEntries(list([entry]), '2027-01-05')).toEqual([entry]);
  });

  test('the list of the repository is valid', () => {
    const quarantine = loadQuarantine(resolve(import.meta.dirname, '../..'));
    expect(checkQuarantine(quarantine)).toEqual([]);
  });
});
