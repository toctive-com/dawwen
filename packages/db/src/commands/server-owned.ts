// SPDX-License-Identifier: AGPL-3.0-only
import type { Touches } from '@dawwen/core';
import { getTableColumns, is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { type TableEntry, TABLES } from '../registry.js';
import * as schema from '../schema/index.js';

/** No device sets these, in any table (registry.ts, `Sync.serverOwned`). */
const ALWAYS = ['tenant_id', 'user_id', 'in_window'];

/**
 * The columns that the arguments of an uploaded command may not name, by table (02-architecture §2.13, §3.4 rule 3).
 * For `resolveUpload()` of @dawwen/core. A command can still write them from its own logic: that is how an intent
 * changes state of the server (rule 12).
 */
export function serverOwnedColumns(tables: Readonly<Record<string, TableEntry>> = TABLES): Touches {
  const pgTables = new Map(
    Object.values(schema)
      .filter((value) => is(value, PgTable))
      .map((table) => [getTableConfig(table).name, table]),
  );
  return Object.fromEntries(
    Object.entries(tables).map(([name, { sync }]) => {
      const table = pgTables.get(name);
      const columns = table ? Object.keys(getTableColumns(table)).filter((c) => c !== 'id') : [];
      const owned =
        sync?.serverOwned === 'all'
          ? columns
          : [...ALWAYS.filter((column) => columns.includes(column)), ...(sync?.serverOwned ?? [])];
      return [name, owned];
    }),
  );
}
