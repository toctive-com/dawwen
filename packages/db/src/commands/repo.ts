// SPDX-License-Identifier: AGPL-3.0-only
import { CommandError, type Json, type Repo, type Row } from '@dawwen/core';
import { and, eq, getTableColumns, is, isNull, type SQL } from 'drizzle-orm';
import { getTableConfig, type PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { Transaction } from '../database.js';
import * as schema from '../schema/index.js';
import type { Actor } from '../schema/organization.js';

const TABLES = new Map(
  Object.values(schema)
    .filter((value) => is(value, PgTable))
    .map((table) => [getTableConfig(table).name, table]),
);

interface Table {
  table: PgTable;
  columns: Record<string, PgColumn>;
  id: PgColumn;
}

function tableOf(name: string): Table {
  const table = TABLES.get(name);
  const columns = table ? (getTableColumns(table) as Record<string, PgColumn>) : {};
  const { id } = columns;
  if (!table || !id) throw new TypeError(`No table ${name} with an id`);
  return { table, columns, id };
}

function columnOf({ columns }: Table, name: string): PgColumn {
  const column = Object.hasOwn(columns, name) ? columns[name] : undefined;
  if (!column) throw new TypeError(`No column ${name}`);
  return column;
}

/** Postgres gives moments as `Date`; commands use text on every platform. */
const toRow = (row: Record<string, unknown>): Row =>
  Object.fromEntries(
    Object.entries(row).map(([name, value]) => [
      name,
      (value instanceof Date ? value.toISOString() : value) as Json,
    ]),
  );

function fromJson(column: PgColumn, value: Json) {
  if (column.dataType !== 'date' || value === null) return value;
  const moment = new Date(typeof value === 'string' ? value : Number.NaN);
  // Another text for the same moment would look like a change, and differ from the device.
  if (Number.isNaN(moment.getTime()) || moment.toISOString() !== value) {
    throw new TypeError(`${column.name} is not a moment in UTC: use instantSchema`);
  }
  return moment;
}

const fromRow = (table: Table, row: Row) =>
  Object.fromEntries(
    Object.entries(row).map(([name, value]) => [name, fromJson(columnOf(table, name), value)]),
  );

/**
 * The Repo of the server. The transaction comes from `withTenant()`: its policies limit every query to the tenant, so a
 * row of another tenant does not exist here.
 */
export function createRepo(tx: Transaction, tenantId: string, actor: Actor): Repo {
  const select = async (name: string, where: Row, lock: boolean): Promise<Row[]> => {
    const table = tableOf(name);
    const conditions = Object.entries(where).map(([key, value]): SQL => {
      const column = columnOf(table, key);
      return value === null ? isNull(column) : eq(column, fromJson(column, value));
    });
    const query = tx
      .select()
      .from(table.table)
      .where(and(...conditions));
    return (await (lock ? query.for('update') : query)).map(toRow);
  };

  return {
    get: async (table, id, { lock = false } = {}) => (await select(table, { id }, lock))[0],
    find: (table, where) => select(table, where, false),
    insert: async (name, row) => {
      const table = tableOf(name);
      const inserted = await tx
        .insert(table.table)
        .values({
          ...fromRow(table, row),
          tenant_id: tenantId,
          ...(table.columns['created_by'] && { created_by: actor }),
        })
        // An error would end the transaction, also for the other commands of an upload.
        .onConflictDoNothing()
        .returning({ id: table.id });
      if (inserted.length > 0) return;
      const [known] = await select(name, { id: row.id }, false);
      throw new CommandError(known ? 'E_ALREADY_EXISTS' : 'E_CONFLICT_NATURAL_KEY', [name]);
    },
    update: async (name, id, patch) => {
      const table = tableOf(name);
      await tx.update(table.table).set(fromRow(table, patch)).where(eq(table.id, id));
    },
  };
}
