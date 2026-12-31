// SPDX-License-Identifier: AGPL-3.0-only
// The Repo of a device: commands read and write PowerSync's SQLite through it (ADR-02, 02-architecture §3.4.2). PowerSync's
// tables are views without constraints, so this Repo checks every row with the schemas of `core` and the natural keys
// itself, inside the write transaction. It passes `@dawwen/core/contract` on the real PowerSync schema.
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
  type Session,
  type Where,
} from '@dawwen/core';
import { columnsOf, decodeRow, encodeValue, quote, type SqlValue } from './codec.js';

/** What the Repo needs of a PowerSync transaction (`writeTransaction`, `readTransaction`). */
export interface SqlExecutor {
  execute: (sql: string, parameters?: SqlValue[]) => Promise<unknown>;
  getAll: <T>(sql: string, parameters?: SqlValue[]) => Promise<T[]>;
}

export interface DeviceRepoOptions {
  session: Session;
  /** The clock of `created_at` and `updated_at`. The server stamps its own when the command arrives (§3.4 rule 2). */
  clock: () => Date;
}

function schemaOf(table: string) {
  if (!Object.hasOwn(DEVICE_ROWS, table)) throw new TypeError(`Devices do not write ${table}`);
  return DEVICE_ROWS[table as DeviceTable];
}

/** `column = ?`, or `column IS NULL`, for every condition. Unknown columns are refused. */
function conditionsOf(table: string, where: Where): { sql: string; values: SqlValue[] } {
  const known = columnsOf(table);
  const parts: string[] = [];
  const values: SqlValue[] = [];
  for (const [column, value] of Object.entries(where)) {
    if (!known.includes(column)) throw new TypeError(`No column ${column} in ${table}`);
    if (value === null) {
      parts.push(`${quote(column)} IS NULL`);
    } else {
      parts.push(`${quote(column)} = ?`);
      values.push(encodeValue(table, column, value));
    }
  }
  return { sql: parts.length > 0 ? ` WHERE ${parts.join(' AND ')}` : '', values };
}

/** One Repo for one transaction. */
export function createDeviceRepo(tx: SqlExecutor, { session, clock }: DeviceRepoOptions): Repo {
  const select = async (table: string, where: Where): Promise<Row[]> => {
    const { sql, values } = conditionsOf(table, where);
    const rows = await tx.getAll<Record<string, unknown>>(
      `SELECT * FROM ${quote(table)}${sql}`,
      values,
    );
    return rows.map((row) => decodeRow(table, row));
  };

  /** Refuses a live row whose natural key another live row has. SQLite cannot fold Arabic, so JavaScript compares. */
  const checkNaturalKey = async (table: string, row: Row) => {
    const key = DEVICE_NATURAL_KEYS[table as DeviceTable];
    const value = key && row[key.column];
    if (!key || typeof value !== 'string' || row[key.live] !== null) return;
    // `IS`: in SQLite it also finds NULL, as one scope among the others.
    const scope = key.scope === undefined ? '' : ` AND ${quote(key.scope)} IS ?`;
    const live = await tx.getAll<{ id: string; value: string }>(
      `SELECT id, ${quote(key.column)} AS value FROM ${quote(table)} WHERE ${quote(key.live)} IS NULL AND id <> ?${scope}`,
      [
        row.id as string,
        ...(key.scope === undefined ? [] : [encodeValue(table, key.scope, row[key.scope] ?? null)]),
      ],
    );
    const folded = normalizeArabic(value);
    if (live.some((other) => normalizeArabic(other.value) === folded)) {
      throw new CommandError('E_CONFLICT_NATURAL_KEY');
    }
  };

  const write = (table: string, row: Row, columns: string[]): SqlValue[] =>
    columns.map((column) => encodeValue(table, column, row[column] ?? null));

  return {
    get: async (table, id) => (await select(table, { id }))[0],
    find: (table, where) => select(table, where),

    async insert(table, row) {
      const now = clock().toISOString();
      const full = schemaOf(table).parse({
        ...row,
        tenant_id: session.tenantId,
        created_at: now,
        updated_at: now,
        ...(OWNED_TABLES.includes(table as DeviceTable) && { user_id: session.userId }),
        ...(AUTHORED_TABLES.includes(table as DeviceTable) && {
          created_by: { kind: 'user', user_id: session.userId },
        }),
      }) as Row;
      if ((await select(table, { id: row.id })).length > 0) {
        throw new CommandError('E_ALREADY_EXISTS');
      }
      await checkNaturalKey(table, full);
      const columns = Object.keys(full);
      await tx.execute(
        `INSERT INTO ${quote(table)} (${columns.map(quote).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
        write(table, full, columns),
      );
    },

    async update(table, id, patch) {
      const [current] = await select(table, { id });
      if (!current) return;
      const changed: Row = { ...patch, updated_at: clock().toISOString() };
      // The whole row is checked, so a patch cannot leave it invalid.
      const full = schemaOf(table).parse({ ...current, ...changed }) as Row;
      const key = DEVICE_NATURAL_KEYS[table as DeviceTable];
      const keyColumns = key ? [key.column, key.live, ...(key.scope ? [key.scope] : [])] : [];
      if (keyColumns.some((column) => Object.hasOwn(patch, column))) {
        await checkNaturalKey(table, full);
      }
      const columns = Object.keys(changed);
      await tx.execute(
        `UPDATE ${quote(table)} SET ${columns.map((column) => `${quote(column)} = ?`).join(', ')} WHERE id = ?`,
        [...write(table, full, columns), id],
      );
    },
  };
}

/** For screens: a row as commands see it, from what `useQuery` or `getAll` gave. */
export { decodeRow };
export type { Json };
