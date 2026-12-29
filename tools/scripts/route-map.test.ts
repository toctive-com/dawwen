// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { appLinkPaths, destinations } from '@dawwen/core';
import { expect, test } from 'vitest';
import { AASA, DOC, renderTable, withComponents, withTable } from './route-map.ts';

const ROOT = resolve(import.meta.dirname, '../..');

test('[T4.7-01] the deep-link table has one row per registered destination, in route-map order', () => {
  const lines = renderTable(destinations()).split('\n').slice(2);
  expect(lines.map((line) => /^\| `([a-z.-]+)`/.exec(line)?.[1])).toEqual(
    destinations().map((d) => d.id),
  );
  // A | inside a cell would start another column.
  expect(lines.find((line) => line.startsWith('| `inbox`'))).toContain('review\\|unfiled');
});

test('the table replaces only what is between the markers', () => {
  const doc =
    'Before\n<!-- route-map:start (pnpm route-map) -->\nold\n<!-- route-map:end -->\nAfter\n';
  expect(withTable(doc, '| t |')).toBe(
    'Before\n<!-- route-map:start (pnpm route-map) -->\n\n| t |\n\n<!-- route-map:end -->\nAfter\n',
  );
  expect(() => withTable('no markers', '')).toThrow(/markers/);
});

test('the iOS app links list the sign-in link and every destination, and stay a Caddy template', () => {
  const template = readFileSync(join(ROOT, AASA), 'utf8');
  expect(withComponents(template, appLinkPaths(destinations()))).toBe(template);
  expect(template).toContain('"components": [{ "/": "/auth/*" }, { "/": "/today" }');
  expect(template).toContain('{{ toJson $apps }}');
  expect(() => withComponents('{}', ['/a'])).toThrow(/components/);
});

test('the committed table is the generated one', () => {
  const doc = readFileSync(join(ROOT, DOC), 'utf8');
  expect(withTable(doc, renderTable(destinations()))).toBe(doc);
});
