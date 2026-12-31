// SPDX-License-Identifier: AGPL-3.0-only
// Export coverage (T0.10-14, F0.10 AC 10): every table of the database has an export mapping in its registry entry,
// and the mapping names columns that exist. `pnpm check:export` runs it in CI, with the doc comparison.

import { getTableColumns, is } from 'drizzle-orm';
import { getTableConfig, type PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { ExportMapping, TableEntry } from '../registry.js';
import * as schema from '../schema/index.js';

const REGISTRY = 'packages/db/src/registry.ts';

/** The SQL type of each column of a table. */
export type ColumnTypes = Readonly<Record<string, string>>;

/** Registry entries, partial here so that a missing export mapping is reported, not only refused by the compiler. */
export type ExportEntries = Readonly<Record<string, Partial<TableEntry> | undefined>>;

/** The tables of the drizzle schema by their SQL name, with the SQL type of each column. */
export function databaseColumns(): Map<string, ColumnTypes> {
  return new Map(
    Object.values(schema)
      .filter((value) => is(value, PgTable))
      .map((table) => {
        const columns: Record<string, PgColumn> = getTableColumns(table);
        const types = Object.fromEntries(
          Object.values(columns).map((column) => [column.name, column.getSQLType()]),
        );
        return [getTableConfig(table).name, types] as const;
      }),
  );
}

/** The Export and Import cells of docs/export-format.md that say the same as a mapping. */
export function exportCells(mapping: ExportMapping): { exported: string; imported: string } {
  if (mapping === 'excluded') return { exported: 'excluded', imported: '—' };
  const omit = (mapping.omit ?? []).map((column) => `\`${column}\``).join(', ');
  return { exported: omit ? `jsonl without ${omit}` : 'jsonl', imported: mapping.import };
}

function checkMapping(table: string, mapping: ExportMapping, columns: ColumnTypes): string[] {
  if (mapping === 'excluded') return [];
  const problems: string[] = [];
  const omit = new Set(mapping.omit);
  const idPaths = mapping.idPaths ?? [];
  for (const column of [...omit, ...(mapping.objectKeys ?? [])]) {
    if (!(column in columns)) {
      problems.push(`${table}: its export mapping names ${column}, a column it does not have`);
    }
  }
  for (const path of idPaths) {
    const [column = '', key] = path.split('.');
    if (columns[column] !== 'jsonb' || !key) {
      problems.push(`${table}: id path ${path} is not "column.key" of a jsonb column`);
    }
  }
  for (const [column, type] of Object.entries(columns)) {
    // Server-only folds are computed again on import, so an archive never carries them.
    if (column.endsWith('_norm') && !omit.has(column)) {
      problems.push(`${table}: exports the server-only fold ${column}, add it to "omit"`);
    }
    // The ids of an actor are remapped on import, so the mapping says where they are.
    const actor = type === 'jsonb' && (column === 'created_by' || column === 'actor');
    if (actor && !idPaths.some((path) => path.startsWith(`${column}.`))) {
      problems.push(`${table}: ${column} holds ids, list them in "idPaths"`);
    }
  }
  return problems;
}

/** Problems between the tables of the database and their export mappings in the registry. */
export function checkExportCoverage(
  tables: ReadonlyMap<string, ColumnTypes>,
  entries: ExportEntries,
): string[] {
  const problems: string[] = [];
  for (const [table, columns] of tables) {
    const entry = entries[table];
    if (!entry) problems.push(`${table}: has no entry in ${REGISTRY}`);
    else if (!entry.export) {
      problems.push(`${table}: has no export mapping, add "export" to its entry in ${REGISTRY}`);
    } else problems.push(...checkMapping(table, entry.export, columns));
  }
  for (const table of Object.keys(entries)) {
    if (!tables.has(table))
      problems.push(`${table}: has a registry entry, but there is no such table`);
  }
  return problems;
}
