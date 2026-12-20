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

export interface SyncedTable {
  name: string;
  bucket: 'user' | 'tenant';
  windowed: boolean;
  /** Without `id`, which every table has. Binary columns stay on the server. */
  columns: Record<string, SqliteType>;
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

/** The tables on devices, by name. */
export function syncedTables(): SyncedTable[] {
  const tables = Object.values(schema).filter((value) => is(value, PgTable));
  return Object.entries<TableEntry>(TABLES)
    .flatMap(([name, { sync }]): SyncedTable[] => {
      if (!sync) return [];
      const table = tables.find((one) => getTableConfig(one).name === name);
      const columns: Record<string, PgColumn> = table ? getTableColumns(table) : {};
      const { id, ...others } = columns;
      if (!id) throw new TypeError(`${name}: devices need a column id`);
      return [
        {
          name,
          bucket: sync.bucket,
          windowed: sync.window !== undefined,
          columns: Object.fromEntries(
            Object.entries(others).flatMap(([column, definition]) => {
              const type = sqliteType(definition);
              return type ? [[column, type]] : [];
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
  const readable = await names(
    client,
    `SELECT c.relname AS name FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
      WHERE p.polname = '${REPLICATION_POLICY}' AND c.relnamespace = 'public'::regnamespace`,
  );
  // Only what differs: a policy that changes locks its table.
  for (const table of readable.filter((name) => !synced.includes(name))) {
    await client.query(`DROP POLICY ${REPLICATION_POLICY} ON public.${table}`);
  }
  for (const table of synced.filter((name) => !readable.includes(name))) {
    await client.query(
      `CREATE POLICY ${REPLICATION_POLICY} ON public.${table} FOR SELECT TO ${REPLICATION_ROLE} USING (true)`,
    );
  }
  const tables = synced.map((name) => `public.${name}`).join(', ');
  const [known] = await names(
    client,
    `SELECT pubname AS name FROM pg_publication WHERE pubname = '${PUBLICATION}'`,
  );
  await client.query(
    known
      ? `ALTER PUBLICATION ${PUBLICATION} SET TABLE ${tables}`
      : `CREATE PUBLICATION ${PUBLICATION} FOR TABLE ${tables}`,
  );
}
