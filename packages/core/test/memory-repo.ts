// SPDX-License-Identifier: AGPL-3.0-only
// A Repo in memory for the tests of `core`. It passes the contract, like the Repo of the devices in `@dawwen/sync`.
import type { ContractBench } from '../src/commands/contract.js';
import {
  AUTHORED_TABLES,
  OWNED_TABLES,
  CommandError,
  DEVICE_NATURAL_KEYS,
  DEVICE_ROWS,
  type DeviceTable,
  type Json,
  normalizeArabic,
  type Repo,
  type Row,
  type Where,
} from '../src/index.js';

const TABLES = DEVICE_ROWS;
type Tables = Record<string, Row[]>;

function schemaOf(table: string) {
  if (!Object.hasOwn(TABLES, table)) throw new TypeError(`No table ${table}`);
  return TABLES[table as keyof typeof TABLES];
}

function createRepo(tables: Tables, tenantId: string, userId: string, now: () => string): Repo {
  const rowsOf = (table: string) => {
    schemaOf(table);
    return (tables[table] ??= []);
  };
  const find = (table: string, where: Where) => {
    const columns = schemaOf(table).shape;
    const unknown = Object.keys(where).find((column) => !Object.hasOwn(columns, column));
    if (unknown) throw new TypeError(`No column ${unknown}`);
    return rowsOf(table).filter((row) =>
      Object.entries(where).every(([column, value]) => row[column] === value),
    );
  };
  const checkNaturalKey = (table: string, row: Row) => {
    const key = DEVICE_NATURAL_KEYS[table as DeviceTable];
    if (!key || row[key.live] !== null) return;
    const fold = (one: Row) => {
      const value = one[key.column];
      return typeof value === 'string' ? normalizeArabic(value) : value;
    };
    const sameScope = (other: Row) =>
      key.scope === undefined || (other[key.scope] ?? null) === (row[key.scope] ?? null);
    const taken = rowsOf(table).some(
      (other) =>
        other.id !== row.id &&
        other[key.live] === null &&
        sameScope(other) &&
        fold(other) === fold(row),
    );
    if (taken) throw new CommandError('E_CONFLICT_NATURAL_KEY');
  };
  // `async`, so that a mistake rejects and does not throw at once.
  /* eslint-disable @typescript-eslint/require-await */
  return {
    get: async (table, id) => cloneOf(find(table, { id })[0]),
    find: async (table, where) => cloneOf(find(table, where)),
    insert: async (table, row) => {
      const full = schemaOf(table).parse({
        ...row,
        tenant_id: tenantId,
        created_at: now(),
        updated_at: now(),
        ...(OWNED_TABLES.includes(table as DeviceTable) && { user_id: userId }),
        ...(AUTHORED_TABLES.includes(table as DeviceTable) && {
          created_by: { kind: 'user', user_id: userId },
        }),
      }) as Row;
      if (find(table, { id: row.id }).length > 0) throw new CommandError('E_ALREADY_EXISTS');
      checkNaturalKey(table, full);
      rowsOf(table).push(cloneOf(full));
    },
    update: async (table, id, patch) => {
      const [row] = find(table, { id });
      if (!row) return;
      const full = schemaOf(table).parse({ ...row, ...patch, updated_at: now() }) as Row;
      checkNaturalKey(table, full);
      Object.assign(row, full);
    },
  };
  /* eslint-enable @typescript-eslint/require-await */
}

const cloneOf = <T extends Json | Tables | undefined>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

/** One tenant with one user. `wrap` can break the Repo, to see that the contract notices. */
export function createMemoryBench(wrap: (repo: Repo) => Repo = (repo) => repo): ContractBench {
  let count = 0;
  const newId = () => `00000000-0000-7000-8000-${String(++count).padStart(12, '0')}`;
  const session = { tenantId: newId(), userId: newId() };
  let tables: Tables = {};
  const settings = schemaOf('user_settings').parse({
    id: newId(),
    tenant_id: session.tenantId,
    user_id: session.userId,
    locale: 'ar',
    timezone: 'Africa/Cairo',
    created_at: '2026-12-19T10:00:00.000Z',
    updated_at: '2026-12-19T10:00:00.000Z',
  }) as Row;
  tables['user_settings'] = [settings];
  let seconds = 0;
  const now = () => new Date(Date.UTC(2026, 11, 19, 10, 0, seconds)).toISOString();
  return {
    session,
    newId,
    tick: () => Promise.resolve(void seconds++),
    transact: async (work) => {
      const copy = cloneOf(tables);
      const result = await work(wrap(createRepo(copy, session.tenantId, session.userId, now)));
      tables = copy;
      return result;
    },
  };
}
