// SPDX-License-Identifier: AGPL-3.0-only
import {
  CommandError,
  type Json,
  NORMALIZED_COLUMNS,
  normalizeArabic,
  type Repo,
  type Row,
  type Where,
} from '@dawwen/core';
import { and, eq, getTableColumns, is, isNull, ne, type SQL } from 'drizzle-orm';
import { getTableConfig, PgArray, type PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { Transaction } from '../database.js';
import * as schema from '../schema/index.js';
import type { Actor } from '../schema/organization.js';
import { NATURAL_KEYS, NaturalKeyMatch } from './natural-keys.js';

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

/** What a value must be in a command, or undefined for JSON, whose content the command checks. */
function typeOf(column: PgColumn): string | undefined {
  if (column.dataType === 'custom') return column.getSQLType() === 'bytea' ? 'binary' : 'string';
  return ['string', 'number', 'boolean'].includes(column.dataType) ? column.dataType : undefined;
}

function fromJson(column: PgColumn, value: Json) {
  if (value === null) return value;
  if (column.dataType === 'date') {
    const moment = new Date(typeof value === 'string' ? value : Number.NaN);
    // Another text for the same moment would look like a change, and differ from the device.
    if (Number.isNaN(moment.getTime()) || moment.toISOString() !== value) {
      throw new TypeError(`${column.name} is not a moment in UTC: use instantSchema`);
    }
    return moment;
  }
  // Postgres would turn 1 into true and '40' into 40, and the device would keep another value.
  const [type, values] = is(column, PgArray)
    ? [typeOf(column.baseColumn), value]
    : [typeOf(column), [value]];
  if (type && !(Array.isArray(values) && values.every((one) => typeof one === type))) {
    throw new TypeError(`${column.name} does not accept this type of value`);
  }
  return value;
}

/** The row or patch with its `*_norm` columns, written whenever their source is (§3.4.2). */
const normalizedOf = (name: string) =>
  (Object.hasOwn(NORMALIZED_COLUMNS, name) ? NORMALIZED_COLUMNS[name] : undefined) ?? {};

function withNormalized(name: string, row: Row): Row {
  const filled: Row = { ...row };
  for (const [column, source] of Object.entries(normalizedOf(name))) {
    if (Object.hasOwn(row, column)) throw new TypeError(`The Repo fills ${name}.${column}`);
    const value = row[source];
    if (typeof value === 'string') filled[column] = normalizeArabic(value);
  }
  return filled;
}

/** A workspace for an insert that does not go through the Repo, such as sign-up and the seed: with the key it writes. */
export const withNameNorm = (
  row: Omit<typeof schema.workspaces.$inferInsert, 'name_norm'>,
): typeof schema.workspaces.$inferInsert => ({ ...row, name_norm: normalizeArabic(row.name) });

const fromRow = (table: Table, row: Row) =>
  Object.fromEntries(
    Object.entries(row).map(([name, value]) => [name, fromJson(columnOf(table, name), value)]),
  );

/**
 * The Repo of the server. The transaction comes from `withTenant()`: its policies limit every query to the tenant, so a
 * row of another tenant does not exist here.
 */
export function createRepo(tx: Transaction, tenantId: string, actor: Actor): Repo {
  const select = async (name: string, where: Where, lock: boolean): Promise<Row[]> => {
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
    insert: async (name, given) => {
      const table = tableOf(name);
      const row = withNormalized(name, given) as typeof given;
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
      if (known) throw new CommandError('E_ALREADY_EXISTS', [name]);
      // Without a condition, the query would find any row.
      const key = Object.hasOwn(NATURAL_KEYS, name) ? NATURAL_KEYS[name]?.(row) : undefined;
      if (key) {
        const [existing] = await tx.select({ id: table.id }).from(table.table).where(key);
        if (existing) throw new NaturalKeyMatch(name, row.id, String(existing.id));
      }
      throw new CommandError('E_CONFLICT_NATURAL_KEY', [name]);
    },
    update: async (name, id, given) => {
      const table = tableOf(name);
      const patch = withNormalized(name, given);
      const key = Object.hasOwn(NATURAL_KEYS, name) ? NATURAL_KEYS[name] : undefined;
      // `workspace_id`: the scope of a tag's name.
      const keyColumns = ['deleted_at', 'workspace_id', ...Object.keys(normalizedOf(name))];
      if (key && Object.keys(patch).some((column) => keyColumns.includes(column))) {
        // A violated unique index would end the transaction, also for the other commands of an upload.
        const [current] = await select(name, { id }, false);
        const merged = { ...current, ...patch };
        const condition = current && merged['deleted_at'] === null ? key(merged) : undefined;
        if (condition) {
          const [other] = await tx
            .select({ id: table.id })
            .from(table.table)
            .where(and(condition, ne(table.id, id)));
          if (other) throw new CommandError('E_CONFLICT_NATURAL_KEY', [name]);
        }
      }
      await tx.update(table.table).set(fromRow(table, patch)).where(eq(table.id, id));
    },
  };
}
