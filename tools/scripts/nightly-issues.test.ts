// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import {
  type Action,
  AREAS,
  areaTitle,
  flakyTitle,
  openIssues,
  plan,
  run,
} from './nightly-issues.ts';

const runUrl = 'https://github.com/example/repo/actions/runs/1';
const base = { flaky: [], open: [], runUrl, today: '2026-12-28' };
const flaky = { test: 'sign-in.spec.ts › signs in', projects: ['firefox-en', 'webkit-ar'] };

describe('nightly.yml issues (06-quality §6.1)', () => {
  test('one new issue per failing or cancelled area, none for passing or skipped ones', () => {
    const needs = {
      'web-e2e': { result: 'failure' },
      desktop: { result: 'cancelled' },
      audit: { result: 'success' },
      'old-clients': { result: 'skipped' },
    };
    const actions = plan({ ...base, needs });
    expect(
      actions.map((action) => action.kind === 'create' && [action.title, action.label]),
    ).toEqual([
      ['Nightly: browser tests (web-e2e) fails', 'nightly'],
      ['Nightly: desktop app on three systems (desktop) fails', 'nightly'],
    ]);
    expect(actions[0]).toMatchObject({ body: expect.stringContaining(runUrl) as string });
  });

  test('an area or a flaky test with an open issue gets a comment instead', () => {
    const open = [
      { number: 7, title: areaTitle('audit') },
      { number: 9, title: flakyTitle(flaky.test) },
    ];
    const actions = plan({
      ...base,
      open,
      flaky: [flaky],
      needs: { audit: { result: 'failure' } },
    });
    expect(actions).toEqual([
      { kind: 'comment', number: 7, body: `Failed again (failure): ${runUrl}` },
      {
        kind: 'comment',
        number: 9,
        body: `Flaky again in \`firefox-en\`, \`webkit-ar\`: ${runUrl}`,
      },
    ]);
  });

  test('a new flaky test gets an issue, then a comment with its quarantine entry under that number', () => {
    const actions = plan({ ...base, flaky: [flaky], needs: {} });
    const calls: string[][] = [];
    run(actions, (args) => {
      calls.push(args);
      return args[1] === 'create' && args[0] === 'issue'
        ? 'https://github.com/example/repo/issues/42\n'
        : '';
    });
    expect(calls.map((args) => args.slice(0, 3))).toEqual([
      ['label', 'create', 'flaky'],
      ['issue', 'create', '--title'],
      ['issue', 'comment', '42'],
    ]);
    const comment = calls[2]?.at(-1) ?? '';
    expect(comment).toContain(
      '{"test":"sign-in.spec.ts › signs in","issue":42,"since":"2026-12-28","until":"2027-01-04"}',
    );
  });

  test('reads the open issues of both labels', () => {
    const seen: string[] = [];
    const issues = openIssues((args) => {
      seen.push(args[args.indexOf('--label') + 1] ?? '');
      return JSON.stringify([{ number: seen.length, title: `t${String(seen.length)}` }]);
    });
    expect(seen).toEqual(['nightly', 'flaky']);
    expect(issues).toEqual([
      { number: 1, title: 't1' },
      { number: 2, title: 't2' },
    ]);
  });

  test('refuses results that are not those of `needs`', () => {
    expect(() => plan({ ...base, needs: { audit: 'failure' } })).toThrow();
    const none: Action[] = plan({ ...base, needs: {} });
    expect(none).toEqual([]);
  });

  test('every job of nightly.yml is an area, and the job that writes issues waits for all of them', () => {
    const path = resolve(import.meta.dirname, '../../.github/workflows/nightly.yml');
    const { jobs } = parse(readFileSync(path, 'utf8')) as {
      jobs: Record<string, { needs?: string[] }>;
    };
    const areas = Object.keys(jobs).filter((job) => job !== 'report');
    expect(areas.sort()).toEqual(Object.keys(AREAS).sort());
    expect([...(jobs['report']?.needs ?? [])].sort()).toEqual(areas);
  });
});
