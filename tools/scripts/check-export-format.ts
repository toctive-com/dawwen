// SPDX-License-Identifier: AGPL-3.0-only
// Compares the table list of docs/export-format.md with the tables of packages/db/src/registry.ts (T0.10-02).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { schema, TABLES } from '@dawwen/db';

const IMPORTS = ['commands', 'history', 'none'];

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

/** Problems with one line: an unknown word, an excluded table that is imported, a left-out column that is gone. */
function checkLine({ table, exported, imported }: Line, columns: object | undefined): string[] {
  if (exported === 'excluded') {
    return imported === '—' ? [] : [`${table}: excluded, but its import is "${imported}"`];
  }
  const without = /^jsonl(?: without (.+))?$/.exec(exported);
  if (!without) return [`${table}: export "${exported}" is neither jsonl nor excluded`];
  const problems = IMPORTS.includes(imported)
    ? []
    : [`${table}: import "${imported}" is not one of ${IMPORTS.join(', ')}`];
  const gone = names(without[1] ?? '').filter((column) => columns && !(column in columns));
  return [...problems, ...gone.map((column) => `${table}: has no column ${column} to leave out`)];
}

export function checkExportFormat(
  markdown: string,
  tables: readonly string[],
  columnsOf: (table: string) => object | undefined = () => undefined,
): string[] {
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
    if (line) problems.push(...checkLine(line, columnsOf(table)));
    else problems.push(`${table}: is not in docs/export-format.md, say whether it is exported`);
  }
  const known = new Set(tables);
  for (const table of listed.keys()) {
    if (!known.has(table)) problems.push(`${table}: is listed, but there is no such table`);
  }
  return problems;
}

/** The schema exports each drizzle table under its own name, and a drizzle table has its columns as keys. */
const columnsOf = (table: string): object | undefined =>
  (schema as Readonly<Record<string, object | undefined>>)[table];

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = resolve(import.meta.dirname, '../../docs/export-format.md');
  const problems = checkExportFormat(readFileSync(file, 'utf8'), Object.keys(TABLES), columnsOf);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
}
