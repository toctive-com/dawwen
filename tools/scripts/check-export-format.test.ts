// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type ColumnTypes, databaseColumns, type ExportEntries, TABLES } from '@dawwen/db';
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

const tables = (...names: string[]) =>
  new Map<string, ColumnTypes>(names.map((name) => [name, { id: 'uuid', name: 'text' }]));

test('the registry and docs/export-format.md cover every table of the database', () => {
  const markdown = readFileSync(
    resolve(import.meta.dirname, '../../docs/export-format.md'),
    'utf8',
  );
  expect(checkExportFormat(markdown, databaseColumns(), TABLES)).toEqual([]);
});

test('accepts a doc that says what the mappings say', () => {
  const rows = [
    '| `workspaces` | jsonl without `name` | commands | |',
    '| `action_log` | jsonl | history | |',
    '| `devices` | excluded | — | Push tokens. |',
  ].join('\n');
  const entries: ExportEntries = {
    workspaces: { export: { import: 'commands', omit: ['name'] } },
    action_log: { export: { import: 'history' } },
    devices: { export: 'excluded' },
  };
  expect(
    checkExportFormat(doc(rows), tables('workspaces', 'action_log', 'devices'), entries),
  ).toEqual([]);
});

test('fails for a new table without an export mapping, also when the doc lists it', () => {
  const rows = ['| `people` | jsonl | commands | |', '| `captures` | jsonl | commands | |'].join(
    '\n',
  );
  const entries: ExportEntries = { people: { export: { import: 'commands' } }, captures: {} };
  expect(checkExportFormat(doc(rows), tables('people', 'captures'), entries)).toEqual([
    'captures: has no export mapping, add "export" to its entry in packages/db/src/registry.ts',
  ]);
});

test('finds every difference between the doc and the registry', () => {
  const rows = [
    '| `workspaces` | jsonl | commands | |',
    '| `devices` | excluded | commands | |',
    '| `people` | csv | none | |',
    '| `people` | jsonl | none | |',
    '| `items` | jsonl | commands | |',
  ].join('\n');
  const entries: ExportEntries = {
    workspaces: { export: { import: 'commands', omit: ['name'] } },
    devices: { export: 'excluded' },
    people: { export: { import: 'commands' } },
    users: { export: { import: 'commands' } },
  };
  expect(
    checkExportFormat(doc(rows), tables('workspaces', 'devices', 'people', 'users'), entries),
  ).toEqual([
    'people: is listed twice',
    'workspaces: docs/export-format.md says "jsonl | commands", the registry "jsonl without `name` | commands"',
    'devices: docs/export-format.md says "excluded | commands", the registry "excluded | —"',
    'people: docs/export-format.md says "jsonl | none", the registry "jsonl | commands"',
    'users: is not in docs/export-format.md, say whether it is exported',
    'items: is listed, but there is no such table',
  ]);
});

test('does not pass when the page has another form', () => {
  const entries: ExportEntries = { people: { export: { import: 'commands' } } };
  expect(checkExportFormat('# Export format', tables('people'), entries)).toEqual([
    'The table list of "## Tables" was not found',
  ]);
});
