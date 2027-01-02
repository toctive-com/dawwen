// SPDX-License-Identifier: AGPL-3.0-only
// Compares what devices receive (packages/db/src/registry.ts) with the plan (02-architecture §2.13).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncedTables, type TableEntry, TABLES } from '@dawwen/db';

const names = (cell: string) => [...cell.matchAll(/`([a-z_]+)`/g)].map(([, name = '']) => name);

/** The text of a cell outside parentheses: "`a` (`b` is mentioned)" names the table `a` only. */
function outsideParentheses(cell: string): string {
  let depth = 0;
  let kept = '';
  for (const char of cell) {
    if (char === '(') depth += 1;
    else if (char === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) kept += char;
  }
  return kept;
}

/** In a cell with server-owned columns: "all except `a`, `b`", the only columns that a command of a device sets. */
const EXCEPT = /^all except (.+)$/;

/** Never set by a device in any table, so the plan does not name them (registry.ts, `Sync.serverOwned`). */
const ALWAYS = ['id', 'tenant_id', 'user_id', 'in_window'];

/**
 * The server-owned columns of the entry as the plan words them: "all", a list, or with `except` the columns on devices
 * that a device may set, as "all except a,b".
 */
function ownedByServer(table: string, entry: TableEntry, except: boolean): string {
  const { sync } = entry;
  if (!sync || sync.serverOwned === 'all') return 'all';
  const owned = [...sync.serverOwned].sort();
  if (!except) return owned.join();
  const [synced] = syncedTables({ [table]: entry });
  const settable = Object.keys(synced?.columns ?? {}).filter(
    (column) => !ALWAYS.includes(column) && !owned.includes(column),
  );
  return `all except ${settable.sort().join()}`;
}

/** In a cell with server-owned columns: "(`a`, `b` not synced)". */
const NOT_SYNCED = /\(([^()]*) not synced\)/;

/** What the plan says about the columns and rows on devices: "columns `a, b`", and conditions such as `a='x'`. */
function checkContent(table: string, entry: TableEntry, owned: string, window: string): string[] {
  const [synced] = syncedTables({ [table]: entry });
  const sent = ['id', ...Object.keys(synced?.columns ?? {})];
  const hidden = names(NOT_SYNCED.exec(owned)?.[1] ?? '');
  // Every stream filters by `tenant_id`, so every row on a device has it, also where the plan lists the other columns.
  const only = /columns `([^`]+)`/.exec(window)?.[1]?.split(', ').concat('tenant_id');
  // With a window, its sweep also decides about the other conditions.
  const conditions = entry.sync?.window
    ? []
    : [...window.matchAll(/`([a-z_]+) ?(?:[=≠≥<>]|IN )/g)].map(([, column = '']) => column);
  return [
    ...sent
      .filter((column) => hidden.includes(column) || (only && !only.includes(column)))
      .map((column) => `${table}: ${column} goes to devices, but the plan keeps it on the server`),
    ...conditions
      .filter((column) => !(column in (synced?.rows ?? {})) && !(column in (synced?.atLeast ?? {})))
      .map((column) => `${table}: the plan sends only some rows, by ${column}`),
  ];
}

/** The rows `| tables | direction | server-owned columns | window | bucket |`, by table. */
function readPlan(markdown: string): Map<string, string[]> {
  const section = /^### 2\.13 [^]*?(?=^### )/m.exec(markdown)?.[0] ?? '';
  const rows = section
    .split('\n')
    .filter((line) => line.startsWith('| `'))
    .map((line) =>
      line
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
  return new Map(
    rows.flatMap(([tables = '', ...rest]) =>
      names(outsideParentheses(tables)).map((n) => [n, rest]),
    ),
  );
}

export function checkTables(
  markdown: string,
  tables: Readonly<Record<string, TableEntry>>,
): string[] {
  const plan = readPlan(markdown);
  if (plan.size === 0) return ['The table of §2.13 was not found'];
  return Object.entries(tables).flatMap(([table, entry]) => {
    const { sync } = entry;
    const row = plan.get(table);
    if (!sync || !row) {
      return !sync === !row ? [] : [`${table}: is ${sync ? 'not ' : ''}in the plan for devices`];
    }
    const [direction = '', owned = '', window = '', bucket = ''] = row;
    // The columns kept on the server are named apart, also after "all except".
    const except = EXCEPT.exec(owned.replace(NOT_SYNCED, '').trim())?.[1];
    const columns =
      except !== undefined
        ? `all except ${names(except).sort().join()}`
        : owned.startsWith('all')
          ? 'all'
          : names(owned.replace(NOT_SYNCED, '')).sort().join();
    const own = ownedByServer(table, entry, except !== undefined);
    const days = /within (\d+) days/.exec(window)?.[1];
    const pairs = [
      ['direction', sync.direction, /^\w+/.exec(direction)?.[0]],
      ['server-owned columns', own, columns],
      ['window', sync.window?.days.toString(), days],
      ['bucket', sync.bucket, /^\w+/.exec(bucket)?.[0]],
    ];
    const differences = pairs
      .filter(([, actual, planned]) => actual !== planned)
      .map(
        ([what, actual, planned]) =>
          `${table}: ${what} "${actual ?? 'none'}", but the plan has "${planned ?? 'none'}"`,
      );
    return [...differences, ...checkContent(table, entry, owned, window)];
  });
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = resolve(import.meta.dirname, '../../docs/plan/02-architecture.md');
  const problems = checkTables(readFileSync(file, 'utf8'), TABLES);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
}
