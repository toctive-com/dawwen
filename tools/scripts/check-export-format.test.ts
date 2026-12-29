// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { schema, TABLES } from '@dawwen/db';
import { expect, test } from 'vitest';
import { checkExportFormat } from './check-export-format.ts';

const doc = (rows: string) => `# Export format

## Tables

| Table | Export | Import | Notes |
|---|---|---|---|
${rows}

### Tables that come later

| \`items\` | jsonl | commands | Not checked: it is in a sub-section. |

## Values
`;

const columns = (table: string) => (schema as Record<string, object | undefined>)[table];

test('the export format lists every table of the registry, and no other', () => {
  const markdown = readFileSync(
    resolve(import.meta.dirname, '../../docs/export-format.md'),
    'utf8',
  );
  expect(checkExportFormat(markdown, Object.keys(TABLES), columns)).toEqual([]);
});

test('accepts exported and excluded tables', () => {
  const rows = [
    '| `workspaces` | jsonl without `name_norm` | commands | |',
    '| `action_log` | jsonl | history | |',
    '| `devices` | excluded | — | Push tokens. |',
  ].join('\n');
  expect(checkExportFormat(doc(rows), ['workspaces', 'action_log', 'devices'], columns)).toEqual(
    [],
  );
});

test('finds every difference', () => {
  const rows = [
    '| `workspaces` | jsonl without `name_folded` | replay | |',
    '| `devices` | excluded | commands | |',
    '| `people` | csv | none | |',
    '| `people` | jsonl | none | |',
    '| `items` | jsonl | commands | |',
  ].join('\n');
  expect(
    checkExportFormat(doc(rows), ['workspaces', 'devices', 'people', 'users'], columns),
  ).toEqual([
    'people: is listed twice',
    'workspaces: import "replay" is not one of commands, history, none',
    'workspaces: has no column name_folded to leave out',
    'devices: excluded, but its import is "commands"',
    'users: is not in docs/export-format.md, say whether it is exported',
    'items: is listed, but there is no such table',
  ]);
});

test('reports an unknown export word', () => {
  expect(checkExportFormat(doc('| `people` | csv | none | |'), ['people'])).toEqual([
    'people: export "csv" is neither jsonl nor excluded',
  ]);
});

test('does not pass when the page has another form', () => {
  expect(checkExportFormat('# Export format', ['people'])).toEqual([
    'The table list of "## Tables" was not found',
  ]);
});
