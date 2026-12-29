// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  BUDGET_BYTES,
  check,
  fileFor,
  kilobytes,
  measureFiles,
  type Report,
  readReport,
  serve,
  summary,
  WAIVER_LABEL,
} from './web-budget.ts';

let dist: string;

beforeAll(() => {
  dist = mkdtempSync(join(tmpdir(), 'web-budget-'));
  mkdirSync(join(dist, '_expo/static/js/web'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(join(dist, '_expo/static/js/web/index-1.js'), 'console.log("entry");'.repeat(50));
  writeFileSync(join(dist, '_expo/static/js/web/sign-in-2.js'), 'export default 1;');
});

afterAll(() => {
  rmSync(dist, { recursive: true, force: true });
});

const report = (total: number): Report => ({
  scripts: [{ path: '/_expo/static/js/web/index-1.js', bytes: total * 4, gzip: total }],
  total,
});

describe('fileFor', () => {
  test('maps a path into the export', () => {
    expect(fileFor(dist, '/_expo/static/js/web/index-1.js')).toBe(
      join(dist, '_expo/static/js/web/index-1.js'),
    );
    expect(fileFor(dist, '/fonts/a%20b.woff2')).toBe(join(dist, 'fonts/a b.woff2'));
  });

  test('refuses a path that leaves the export', () => {
    expect(fileFor(dist, '/../secret')).toBeUndefined();
    expect(fileFor(dist, '/%2e%2e/secret')).toBeUndefined();
    expect(fileFor(dist, '/%E0%A4%A')).toBeUndefined();
  });
});

describe('serve', () => {
  test('serves files, and index.html for a route of the router', async () => {
    const { origin, server } = await serve(dist);
    try {
      const script = await fetch(`${origin}/_expo/static/js/web/sign-in-2.js`);
      expect(script.headers.get('content-type')).toMatch(/^text\/javascript/);
      expect(await script.text()).toBe('export default 1;');

      const route = await fetch(`${origin}/sign-in`);
      expect(route.headers.get('content-type')).toMatch(/^text\/html/);
      expect(await route.text()).toContain('<div id="root">');
    } finally {
      server.close();
    }
  });
});

describe('measureFiles', () => {
  test('sizes each fetched script once, gzipped, and adds them up', () => {
    const entry = '/_expo/static/js/web/index-1.js';
    const chunk = '/_expo/static/js/web/sign-in-2.js';
    const measured = measureFiles(dist, [entry, chunk, entry]);
    const gzip = (text: string) => gzipSync(text).length;
    expect(measured.scripts).toEqual([
      { path: entry, bytes: 1050, gzip: gzip('console.log("entry");'.repeat(50)) },
      { path: chunk, bytes: 17, gzip: gzip('export default 1;') },
    ]);
    expect(measured.total).toBe(measured.scripts[0]!.gzip + measured.scripts[1]!.gzip);
  });

  test('fails on a script outside the export', () => {
    expect(() => measureFiles(dist, ['/../index.js'])).toThrow(/outside/);
  });
});

describe('check', () => {
  test('passes within the budget', () => {
    expect(check(report(BUDGET_BYTES), undefined, false)).toEqual([]);
  });

  test('fails over the budget, also with the waiver', () => {
    expect(check(report(BUDGET_BYTES + 1_000), undefined, true)).toEqual([
      'The first route loads 701.0 kB of gzipped JavaScript; the budget is 700.0 kB.',
    ]);
  });

  test('fails when nothing was measured', () => {
    expect(check({ scripts: [], total: 0 }, undefined, false)).toEqual([
      'The first route loaded no script: the export or the measurement is broken.',
    ]);
  });

  test('allows 5 % growth over the base branch', () => {
    expect(check(report(105_000), report(100_000), false)).toEqual([]);
  });

  test('needs the waiver label for more than 5 % growth', () => {
    const problems = check(report(105_001), report(100_000), false);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('grew by 5.0 % (100.0 kB → 105.0 kB)');
    expect(problems[0]).toContain(`\`${WAIVER_LABEL}\``);
    expect(check(report(105_001), report(100_000), true)).toEqual([]);
  });

  test('a smaller first route always passes', () => {
    expect(check(report(50_000), report(100_000), false)).toEqual([]);
  });
});

test('summary lists the scripts, the total, the budget and the change', () => {
  const text = summary(report(110_000), report(100_000));
  expect(text).toContain('| `/_expo/static/js/web/index-1.js` | 440000 | 110.0 kB |');
  expect(text).toContain('**110.0 kB** of 700.0 kB');
  expect(text).toContain('Base branch: 100.0 kB (10.0 %)');
});

test('kilobytes are 1,000 bytes', () => {
  expect(kilobytes(700_000)).toBe('700.0 kB');
});

test('readReport refuses another JSON file', () => {
  const file = join(dist, 'other.json');
  writeFileSync(file, '{"size": 1}');
  expect(() => readReport(file)).toThrow(/not a report/);
  writeFileSync(file, JSON.stringify(report(1)));
  expect(readReport(file)).toEqual(report(1));
});
