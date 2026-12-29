// SPDX-License-Identifier: AGPL-3.0-only
// What `items.search_norm` still has to follow (02-architecture §2.1 *Text search*, T3.5-01).
import { index, pgTable, uuid } from 'drizzle-orm/pg-core';
import { instant } from './columns.js';
import { tenants } from './identity.js';
import { jobsPolicy, tenantPolicy } from './policies.js';

/**
 * An item whose search index is behind a committed write. The Repo adds a row in the transaction of the write and
 * locks nothing else; once the transaction commits, the item's index is rewritten in a short transaction of its own,
 * which deletes the row. A row left by a crash in between is picked up by the next rewrite in the tenant.
 *
 * No foreign key to `items` and no unique key, on purpose: either would make the write wait for another transaction
 * that holds the item or the same row, and lock waits between commands are where deadlocks come from. Several rows for
 * one item are fine; the item may be gone by the time its row is read.
 *
 * `dawwen_ops` may read the rows of every tenant (`jobs`): the worker's sweep finds the tenants with marks, and the
 * age of the oldest, without opening every tenant. The rows hold ids and times only, never text.
 */
export const search_dirty = pgTable(
  'search_dirty',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    item_id: uuid().notNull(),
    created_at: instant().notNull().defaultNow(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    jobsPolicy(),
    index('search_dirty_tenant_id_item_id_idx').on(table.tenant_id, table.item_id),
  ],
);

/**
 * When the worker's sweep last took on the marks of a tenant (`search.dirty_sweep`). A run serves the tenants it served
 * longest ago first, then those with the oldest mark, so with more tenants than a run has room for every tenant still
 * moves on in turn, whichever worker runs the sweep and across restarts. The sweep writes it per tenant as
 * `dawwen_app`; `dawwen_ops` reads it with the backlog (`jobs`). Ids and a time only.
 */
export const search_sweeps = pgTable(
  'search_sweeps',
  {
    tenant_id: uuid()
      .primaryKey()
      .references(() => tenants.id),
    swept_at: instant().notNull(),
  },
  (table) => [tenantPolicy(table.tenant_id), jobsPolicy()],
);
