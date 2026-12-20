// SPDX-License-Identifier: AGPL-3.0-only
// Keeps `in_window` true to the clock (02-architecture §3.3). PowerSync decides about a row only when the row changes, so
// without this job old rows would stay on devices for ever.
import { SYSTEM_TENANT_ID, windowEdges } from '@dawwen/core';
import { asc, sql } from 'drizzle-orm';
import type { Database } from './database.js';
import { type TableEntry, TABLES } from './registry.js';
import { tenants } from './schema/index.js';

export interface SweepOptions {
  now: Date;
  /** Called after each committed batch, with the number of rows that entered or left their window. */
  onBatch?: (table: string, rows: number) => void;
  /** Rows in one transaction. Small ones keep the bursts of WAL small. */
  batch?: number;
}

/** Connect as `dawwen_ops`. Every batch commits by itself, so a second run continues where the first one stopped. */
export async function sweepWindows(
  db: Database,
  { now, onBatch, batch = 5000 }: SweepOptions,
): Promise<void> {
  const ids = await db.withTenant({ tenantId: SYSTEM_TENANT_ID }, (tx) =>
    tx.select({ id: tenants.id }).from(tenants).orderBy(asc(tenants.id)),
  );
  for (const { id: tenantId } of ids) {
    for (const [name, { sync }] of Object.entries<TableEntry>(TABLES)) {
      if (!sync?.window) continue;
      const { from, until } = windowEdges(sync.window, now);
      const table = sql.identifier(name);
      const column = sql.identifier(sync.window.column);
      const latest = until ? sql`AND ${column} <= ${until.toISOString()}` : sql``;
      // A row without a moment stays on devices.
      const inside = sql`coalesce(${column} >= ${from.toISOString()} ${latest}, true)`;
      for (let changed = batch; changed === batch;) {
        changed = await db.withTenant({ tenantId }, async (tx) => {
          const { rowCount } = await tx.execute(sql`
            UPDATE ${table} SET in_window = ${inside}
              WHERE tenant_id = ${tenantId} AND id IN (
                SELECT id FROM ${table}
                  WHERE tenant_id = ${tenantId} AND in_window <> ${inside} LIMIT ${batch})`);
          return rowCount ?? 0;
        });
        if (changed > 0) onBatch?.(name, changed);
      }
    }
  }
}
