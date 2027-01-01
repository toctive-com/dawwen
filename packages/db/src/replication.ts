// SPDX-License-Identifier: AGPL-3.0-only
// What PowerSync may read: the tables that the registry sends to devices, and nothing else (02-architecture §3.3).
// Everything here follows from registry.ts, so a table cannot be synced without its policy. PowerSync would copy such a
// table as empty, with only a warning, and devices would then delete their rows (docs/spikes/SPIKE-02.md).
import { getTableColumns, is } from 'drizzle-orm';
import { getTableConfig, PgArray, type PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { ClientBase } from 'pg';
import { type TableEntry, TABLES } from './registry.js';
import * as schema from './schema/index.js';

/** PowerSync expects this name. */
export const PUBLICATION = 'powersync';
export const REPLICATION_ROLE = 'powersync_repl';
/** The name of the policy that lets PowerSync read the rows of all tenants. Its streams then separate them. */
export const REPLICATION_POLICY = 'replication';

/** A column of the database on a device (§3.4.2). */
export type SqliteType = 'text' | 'integer' | 'real';

/** What a device makes of a column's text or number when it reads it (§3.4.2). Other columns keep their value. */
export type DeviceDecoding = 'boolean' | 'json';

export interface SyncedTable {
  name: string;
  bucket: 'user' | 'tenant';
  /** The rows of the system tenant also go to every device, in a bucket that all share (`system_readable`, §2.1). */
  reference: boolean;
  windowed: boolean;
  /** Only rows with one of these values in the column. */
  rows: Readonly<Record<string, readonly string[]>>;
  /** Only rows whose number in the column is at least this. */
  atLeast: Readonly<Record<string, number>>;
  /** Only rows without `deleted_at`. */
  live: boolean;
  /** Without `id`, which every table has, and without what stays on the server. */
  columns: Record<string, SqliteType>;
  /** The columns whose stored value is not the value: booleans as 0 or 1, JSON and lists as text. */
  decoding: Record<string, DeviceDecoding>;
}

const SQLITE_TYPES: [RegExp, SqliteType | undefined][] = [
  [/^(uuid|text|citext|date|jsonb|timestamp.* with time zone)\b/, 'text'],
  [/^(smallint|integer|bigint|boolean)$/, 'integer'],
  [/^(real|double precision|numeric)\b/, 'real'],
  [/^bytea$/, undefined],
];

export function sqliteType(column: PgColumn): SqliteType | undefined {
  if (is(column, PgArray) || column.enumValues !== undefined) return 'text';
  const type = column.getSQLType();
  const known = SQLITE_TYPES.find(([pattern]) => pattern.test(type));
  if (!known) throw new TypeError(`${column.name}: no type on devices for ${type}`);
  return known[1];
}

/** Booleans arrive as 0 or 1, and `jsonb` and arrays as JSON text (SPIKE-02). */
export function deviceDecoding(column: PgColumn): DeviceDecoding | undefined {
  if (is(column, PgArray)) return 'json';
  const type = column.getSQLType();
  if (type === 'boolean') return 'boolean';
  return type === 'jsonb' ? 'json' : undefined;
}

/** The tables on devices, by name. */
export function syncedTables(
  registry: Readonly<Record<string, TableEntry>> = TABLES,
): SyncedTable[] {
  const tables = Object.values(schema).filter((value) => is(value, PgTable));
  return Object.entries(registry)
    .flatMap(([name, { sync, rls }]): SyncedTable[] => {
      if (!sync) return [];
      const table = tables.find((one) => getTableConfig(one).name === name);
      const columns: Record<string, PgColumn> = table ? getTableColumns(table) : {};
      const { onlyOnServer = [], rows = {}, atLeast = {}, live = false } = sync;
      const filtered = [
        ...Object.keys(rows),
        ...Object.keys(atLeast),
        ...(live ? ['deleted_at'] : []),
      ];
      for (const column of ['id', ...onlyOnServer, ...filtered]) {
        if (!(column in columns)) throw new TypeError(`${name}: no column ${column}`);
      }
      return [
        {
          name,
          bucket: sync.bucket,
          reference: rls === 'system_readable',
          windowed: sync.window !== undefined,
          rows,
          atLeast,
          live,
          columns: Object.fromEntries(
            Object.entries(columns).flatMap(([column, definition]) => {
              if (column === 'id' || onlyOnServer.includes(column)) return [];
              const type = sqliteType(definition);
              return type ? [[column, type]] : [];
            }),
          ),
          decoding: Object.fromEntries(
            Object.entries(columns).flatMap(([column, definition]) => {
              if (onlyOnServer.includes(column)) return [];
              const decoding = deviceDecoding(definition);
              return decoding ? [[column, decoding]] : [];
            }),
          ),
        },
      ];
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

const names = async (client: ClientBase, query: string): Promise<string[]> =>
  (await client.query<{ name: string }>(query)).rows.map(({ name }) => name);

/** Makes the publication and its policies equal to the registry. Connect as `dawwen_owner`, inside a transaction. */
export async function publishSynced(client: ClientBase): Promise<void> {
  const synced = syncedTables().map(({ name }) => name);
  const { rows: policies } = await client.query<{ name: string; right: boolean }>(`
    SELECT c.relname AS name, p.polpermissive AND p.polcmd = 'r' AND p.polroles = ARRAY[r.oid]
        AND pg_get_expr(p.polqual, p.polrelid) = 'true' AS right
      FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid, pg_roles r
      WHERE p.polname = '${REPLICATION_POLICY}' AND c.relnamespace = 'public'::regnamespace
        AND r.rolname = '${REPLICATION_ROLE}'`);
  // Only what differs: a policy that changes locks its table.
  const kept = policies.filter(({ name, right }) => right && synced.includes(name));
  for (const policy of policies.filter((one) => !kept.includes(one))) {
    await client.query(`DROP POLICY ${REPLICATION_POLICY} ON public.${policy.name}`);
  }
  for (const table of synced.filter((name) => !kept.some((one) => one.name === name))) {
    await client.query(
      `CREATE POLICY ${REPLICATION_POLICY} ON public.${table} FOR SELECT TO ${REPLICATION_ROLE} USING (true)`,
    );
  }

  // FOR ALL TABLES cannot become a list.
  const [everything] = await names(
    client,
    `SELECT pubname AS name FROM pg_publication WHERE pubname = '${PUBLICATION}' AND puballtables`,
  );
  if (everything) await client.query(`DROP PUBLICATION ${PUBLICATION}`);
  const [known] = await names(
    client,
    `SELECT pubname AS name FROM pg_publication WHERE pubname = '${PUBLICATION}'`,
  );
  if (!known) await client.query(`CREATE PUBLICATION ${PUBLICATION}`);
  const tables = synced.map((name) => `public.${name}`).join(', ');
  await client.query(`ALTER PUBLICATION ${PUBLICATION} SET TABLE ${tables}`);
  await client.query(
    `ALTER PUBLICATION ${PUBLICATION} SET (publish = 'insert, update, delete, truncate')`,
  );
}
