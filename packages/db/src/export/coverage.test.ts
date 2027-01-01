// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { type TableEntry, TABLES } from '../registry.js';
import {
  checkExportCoverage,
  type ColumnTypes,
  databaseColumns,
  type ExportEntries,
  exportCells,
} from './coverage.js';

const tables = databaseColumns();

test('every table of the database has an export mapping that fits its columns', () => {
  expect(checkExportCoverage(tables, TABLES)).toEqual([]);
});

test('reads the tables and column types of the schema', () => {
  expect(tables.get('items')).toMatchObject({
    id: 'uuid',
    created_by: 'jsonb',
    search_norm: 'tsvector',
  });
});

describe('a table that a later migration adds', () => {
  // As a pull request that adds a migration and a registry entry, but no export mapping, would have it.
  const added = new Map<string, ColumnTypes>([
    ...tables,
    ['transcripts', { id: 'uuid', tenant_id: 'uuid' }],
  ]);
  const { export: _, ...withoutMapping }: Partial<TableEntry> = TABLES.items;

  test('fails without a registry entry', () => {
    expect(checkExportCoverage(added, TABLES)).toEqual([
      'transcripts: has no entry in packages/db/src/registry.ts',
    ]);
  });

  test('fails with an entry that has no export mapping', () => {
    const entries: ExportEntries = { ...TABLES, transcripts: withoutMapping };
    expect(checkExportCoverage(added, entries)).toEqual([
      'transcripts: has no export mapping, add "export" to its entry in packages/db/src/registry.ts',
    ]);
  });

  test('passes once the entry has one', () => {
    const entries: ExportEntries = { ...TABLES, transcripts: { export: { import: 'commands' } } };
    expect(checkExportCoverage(added, entries)).toEqual([]);
  });
});

test('finds every problem of a mapping', () => {
  const columns = new Map<string, ColumnTypes>([
    ['notes', { id: 'uuid', title: 'text', title_norm: 'text', created_by: 'jsonb', meta: 'text' }],
  ]);
  const entries: ExportEntries = {
    notes: {
      export: {
        import: 'commands',
        omit: ['body_norm'],
        idPaths: ['meta.id', 'created_by'],
        objectKeys: ['photo_key'],
      },
    },
    gone: { export: 'excluded' },
  };
  expect(checkExportCoverage(columns, entries)).toEqual([
    'notes: its export mapping names body_norm, a column it does not have',
    'notes: its export mapping names photo_key, a column it does not have',
    'notes: id path meta.id is not "column.key" of a jsonb column',
    'notes: id path created_by is not "column.key" of a jsonb column',
    'notes: exports the server-only fold title_norm, add it to "omit"',
    'notes: created_by holds ids, list them in "idPaths"',
    'gone: has a registry entry, but there is no such table',
  ]);
});

test('an excluded table needs nothing more', () => {
  const columns = new Map<string, ColumnTypes>([['tokens', { id: 'uuid', name_norm: 'text' }]]);
  expect(checkExportCoverage(columns, { tokens: { export: 'excluded' } })).toEqual([]);
});

test('says a mapping in the words of docs/export-format.md', () => {
  expect(exportCells('excluded')).toEqual({ exported: 'excluded', imported: '—' });
  expect(exportCells({ import: 'history' })).toEqual({ exported: 'jsonl', imported: 'history' });
  expect(exportCells({ import: 'commands', omit: ['title_norm', 'search_norm'] })).toEqual({
    exported: 'jsonl without `title_norm`, `search_norm`',
    imported: 'commands',
  });
});
