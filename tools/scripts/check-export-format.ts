// SPDX-License-Identifier: AGPL-3.0-only
// Export coverage (T0.10-14, F0.10 AC 10): every table of the database has an export mapping in its entry of
// packages/db/src/registry.ts, and docs/export-format.md says the same in words.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkExportCoverage,
  type ColumnTypes,
  databaseColumns,
  type ExportEntries,
  exportCells,
  TABLES,
} from '@dawwen/db';

interface Line {
  table: string;
  exported: string;
  imported: string;
}

const names = (cell: string) => [...cell.matchAll(/`([a-z_0-9]+)`/g)].map(([, name = '']) => name);

/** The rows `| table | export | import | notes |` of the section "## Tables", up to its first sub-section. */
function readTables(markdown: string): Line[] {
  const section = /^## Tables\n[^]*?(?=^##)/m.exec(markdown)?.[0] ?? '';
  return section
    .split('\n')
    .filter((line) => line.startsWith('| `'))
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .map(([, table = '', exported = '', imported = '']) => ({
      table: names(table)[0] ?? table,
      exported,
      imported,
    }));
}

/** The doc has one line per table of the database, and each line says what the table's export mapping says. */
function checkDoc(markdown: string, tables: readonly string[], entries: ExportEntries): string[] {
  const lines = readTables(markdown);
  if (lines.length === 0) return ['The table list of "## Tables" was not found'];
  const listed = new Map<string, Line>();
  const problems: string[] = [];
  for (const line of lines) {
    if (listed.has(line.table)) problems.push(`${line.table}: is listed twice`);
    listed.set(line.table, line);
  }
  for (const table of tables) {
    const line = listed.get(table);
    const mapping = entries[table]?.export;
    if (!line)
      problems.push(`${table}: is not in docs/export-format.md, say whether it is exported`);
    if (!line || !mapping) continue;
    const cells = exportCells(mapping);
    if (line.exported !== cells.exported || line.imported !== cells.imported) {
      problems.push(
        `${table}: docs/export-format.md says "${line.exported} | ${line.imported}", ` +
          `the registry "${cells.exported} | ${cells.imported}"`,
      );
    }
  }
  const known = new Set(tables);
  for (const table of listed.keys()) {
    if (!known.has(table)) problems.push(`${table}: is listed, but there is no such table`);
  }
  return problems;
}

/** Every problem of the export coverage: the registry against the database, then the doc against both. */
export function checkExportFormat(
  markdown: string,
  tables: ReadonlyMap<string, ColumnTypes>,
  entries: ExportEntries,
): string[] {
  return [
    ...checkExportCoverage(tables, entries),
    ...checkDoc(markdown, [...tables.keys()], entries),
  ];
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = resolve(import.meta.dirname, '../../docs/export-format.md');
  const problems = checkExportFormat(readFileSync(file, 'utf8'), databaseColumns(), TABLES);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
}
