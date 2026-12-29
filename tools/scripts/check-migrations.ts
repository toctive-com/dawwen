// SPDX-License-Identifier: AGPL-3.0-only
// Finds changes that would break what still runs with the old schema: the previous release of the server during a
// deployment or after a rollback, and the apps on devices (F0.7 in docs/plan/features/E0-foundations.md). A release only
// adds; what nobody uses any more goes later, in a pull request with the label `contract`.
//
// Usage: check-migrations <base>, with CONTRACT=true when the pull request has the label.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS = 'packages/db/migrations';
const SYNCED = 'packages/sync/src/client/synced-tables.gen.ts';

const STREAMS = 'infra/powersync/sync.yaml';

const TOKENS = new RegExp(
  [
    /(?<comment>--[^\n]*|\/\*[^]*?\*\/)/,
    // In E'' a backslash hides a quote. A name can contain $$.
    /(?<value>\b[eE]'(?:[^'\\]|\\[^]|'')*'|'(?:[^']|'')*'|(?<![\w$])(?<tag>\$\w*\$)[^]*?\k<tag>)/,
    /"(?<name>(?:[^"]|"")*)"/,
    /(?<end>;)/,
    /(?<space>\s+)/,
    /(?<text>[^])/,
  ]
    .map(({ source }) => source)
    .join('|'),
  'g',
);

/**
 * The statements of a file without comments, in one line each. Texts become `''`, and names keep only letters, because both
 * can say anything.
 */
export function splitSql(sql: string): string[] {
  let statement = '';
  const statements: string[] = [];
  for (const { groups = {} } of sql.matchAll(TOKENS)) {
    const { value, name, end, text } = groups;
    if (end) {
      statements.push(statement);
      statement = '';
    } else if (value !== undefined) statement += `''`;
    else if (name !== undefined) statement += `"${name.replace(/\W/g, '_')}"`;
    else statement += text ?? ' ';
  }
  return [...statements, statement].map((one) => one.replace(/ +/g, ' ').trim()).filter(Boolean);
}

const NAME = String.raw`(?:"?(\w+)"?\.)?"?(\w+)"?`;
const nameOf = (match: RegExpExecArray) =>
  `${match[1] ?? 'public'}.${match[2] ?? ''}`.toLowerCase();
const startsWith = (pattern: string) => new RegExp(`^${pattern}`, 'i');

const CREATE_TABLE = startsWith(String.raw`CREATE TABLE (?!IF NOT EXISTS)${NAME}`);
const CREATE_FUNCTION = startsWith(String.raw`CREATE FUNCTION ${NAME}`);
const REVOKE_ON_FUNCTION = startsWith(String.raw`REVOKE .*? ON FUNCTION ${NAME}`);
/** A statement that can break old code on a table with data, but not on a table that is new itself. */
const ON_TABLE = [
  startsWith(String.raw`ALTER TABLE (?:ONLY )?${NAME}`),
  startsWith(String.raw`CREATE (?:UNIQUE )?INDEX (?:[^(]*? )?ON (?:ONLY )?${NAME}`),
  startsWith(String.raw`CREATE (?:CONSTRAINT )?TRIGGER .*? ON ${NAME}`),
];

/** What old code does not notice. Everything else needs a person, also what this list does not know. */
const ADDS = [
  'CREATE TABLE ',
  'CREATE TYPE ',
  'CREATE INDEX ',
  'CREATE SEQUENCE ',
  'CREATE EXTENSION ',
  'CREATE FUNCTION ',
  'CREATE POLICY (?!.* AS RESTRICTIVE )',
  'COMMENT ON ',
  // A right more takes nothing away.
  'GRANT (?!.* FROM )',
  'INSERT INTO ',
  'UPDATE ',
  `ALTER TYPE \\S+ ADD VALUE `,
].map(startsWith);

const ADD_COLUMN = /^ADD (?:COLUMN )?(?!CONSTRAINT |CHECK|UNIQUE|PRIMARY |FOREIGN |EXCLUDE )/i;
const RELAXES = [
  /^ALTER (?:COLUMN )?"?\w+"? (?:SET DEFAULT |DROP NOT NULL$)/i,
  // Not a unique constraint: ON CONFLICT of the old code needs it.
  /^DROP CONSTRAINT (?:IF EXISTS )?"?\w+_(?:check|fk|fkey)"?$/i,
];

/** One action of ALTER TABLE. The old code does not fill a new column. */
const isHarmless = (action: string) =>
  ADD_COLUMN.test(action)
    ? !/ NOT NULL/i.test(action) || / (?:DEFAULT|GENERATED)\b/i.test(action)
    : RELAXES.some((pattern) => pattern.test(action));

/** The parts between the commas that are not inside parentheses. */
function actionsOf(list: string): string[] {
  const actions = [''];
  let depth = 0;
  for (const letter of list) {
    if (letter === '(') depth += 1;
    if (letter === ')') depth -= 1;
    if (letter === ',' && depth === 0) actions.push('');
    else actions[actions.length - 1] += letter;
  }
  return actions.map((action) => action.trim());
}

/** The statements of new migrations that take something away from old code. */
export function findContracts(sql: string): string[] {
  const statements = splitSql(sql);
  const created = new Set(
    statements.flatMap((statement) => {
      const match = CREATE_TABLE.exec(statement);
      return match ? [nameOf(match)] : [];
    }),
  );
  const functions = new Set(
    statements.flatMap((statement) => {
      const match = CREATE_FUNCTION.exec(statement);
      return match ? [nameOf(match)] : [];
    }),
  );
  return statements.filter((statement) => {
    // Old code cannot have used a function that did not exist before.
    const revoked = REVOKE_ON_FUNCTION.exec(statement);
    if (revoked && functions.has(nameOf(revoked))) return false;
    const target = ON_TABLE.map((pattern) => pattern.exec(statement)).find(Boolean);
    if (target && created.has(nameOf(target))) return false;
    if (target && /^ALTER TABLE/i.test(statement)) {
      const actions = actionsOf(statement.slice(target[0].length));
      return !actions.every(isHarmless);
    }
    return !ADDS.some((pattern) => pattern.test(statement));
  });
}

type Tables = Map<string, Map<string, string>>;

/** Reads the generated file, also as it was in another commit. */
export function readSynced(source: string): Tables {
  const tables: Tables = new Map();
  let columns = new Map<string, string>();
  // Only `SYNCED_TABLES`: the file goes on with other maps of the same tables, such as `SYNCED_DECODING`.
  const start = source.indexOf('export const SYNCED_TABLES = {');
  const end = source.indexOf('\n}', start);
  const block = start === -1 || end === -1 ? '' : source.slice(start, end);
  for (const line of block.split('\n')) {
    const [, table] = /^ {2}(\w+): \{$/.exec(line) ?? [];
    const [, column, type] = /^ {4}(\w+): '(\w+)',$/.exec(line) ?? [];
    if (table) tables.set(table, (columns = new Map<string, string>()));
    if (column && type) columns.set(column, type);
  }
  if (tables.size === 0)
    throw new Error('The synced tables have another form than this check knows');
  return tables;
}

/** What an installed app would miss. It has the old tables until its next update. */
export function compareSynced(before: Tables, after: Tables): string[] {
  return [...before].flatMap(([table, columns]) => {
    const now = after.get(table);
    if (!now) return [`${table}: devices do not receive this table any more`];
    return [...columns].flatMap(([column, type]) => {
      const current = now.get(column);
      if (current === undefined) return [`${table}.${column}: devices do not receive it any more`];
      return current === type ? [] : [`${table}.${column}: was ${type}, is ${current}`];
    });
  });
}

/** The filter of every table in the streams of PowerSync. */
export function readFilters(source: string): Map<string, string> {
  const queries = [...source.matchAll(/FROM "(\w+)"\s+WHERE (.+)/g)];
  if (queries.length === 0) throw new Error('The streams have another form than this check knows');
  // A table of reference data has two queries: its tenant's rows and the system tenant's.
  const filters = new Map<string, string>();
  for (const [, table = '', filter = ''] of queries) {
    const known = filters.get(table);
    filters.set(table, known === undefined ? filter : `${known} | ${filter}`);
  }
  return filters;
}

/** Another filter can take rows away from devices. A person decides whether it does. */
export const compareFilters = (before: Map<string, string>, after: Map<string, string>) =>
  [...before].flatMap(([table, filter]) => {
    const now = after.get(table);
    return now === undefined || now === filter
      ? []
      : [`${table}: devices receive other rows: ${now}`];
  });

function main(base: string, isContract: boolean): number {
  const root = resolve(import.meta.dirname, '../..');
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

  const changes = git('diff', '--no-renames', '--name-status', base, '--', `${MIGRATIONS}/*.sql`)
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\t') as [string, string]);
  const edited = changes.filter(([status]) => status !== 'A').map(([, path]) => path);
  for (const path of edited) {
    console.error(`${path}: is already on main. Add a new migration instead.`);
  }

  const added = changes.filter(([status]) => status === 'A').map(([, path]) => path);
  const problems = [
    ...findContracts(added.map(read).join('\n;\n')).map((one) => `migration: ${one.slice(0, 200)}`),
    ...compareSynced(readSynced(git('show', `${base}:${SYNCED}`)), readSynced(read(SYNCED))),
    ...compareFilters(readFilters(git('show', `${base}:${STREAMS}`)), readFilters(read(STREAMS))),
  ];
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) {
    console.error(
      isContract
        ? 'Accepted: the pull request has the label `contract`.'
        : 'Old servers and apps may still need this. See "Remove something from the schema" in docs/dev-setup.md.',
    );
  }
  return edited.length > 0 || (problems.length > 0 && !isContract) ? 1 : 0;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv[2] ?? 'origin/main', process.env['CONTRACT'] === 'true');
}
