// SPDX-License-Identifier: AGPL-3.0-only
// The table `ai_model_catalog` (03-ai §1.4). Its rows belong to the system tenant and are the same for everybody.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deterministicId, SYSTEM_TENANT_ID } from '@dawwen/core';
import { type Database, schema, type Transaction } from '@dawwen/db';
import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { Catalog, CatalogModel } from '../registry/types.js';
import { fetchCatalog } from './openrouter.js';

/** Tells every process to read the catalog again. */
export const CATALOG_CHANGED = 'catalog_changed';

const table = schema.ai_model_catalog;
const system = { tenantId: SYSTEM_TENANT_ID };

export interface Snapshot {
  takenAt: string;
  models: CatalogModel[];
}

/** The catalog at the time of the release, for a server that has not synced yet, and for tests. */
export function readSnapshot(): Snapshot {
  const file = resolve(import.meta.dirname, '../../catalog.snapshot.json');
  return JSON.parse(readFileSync(file, 'utf8')) as Snapshot;
}

export async function readCatalog(db: Database): Promise<Catalog> {
  const rows = await db.withTenant(system, (tx) =>
    tx.select().from(table).where(eq(table.tenant_id, SYSTEM_TENANT_ID)),
  );
  return new Map(
    rows.map((row) => [
      row.model_id,
      {
        id: row.model_id,
        kind: row.kind,
        path: row.path,
        capabilities: row.capabilities as CatalogModel['capabilities'],
        price: row.price,
        reasoning: row.reasoning,
        contextLength: row.context_length,
        dims: row.dims,
        hasBatch: row.has_batch,
        hasZdr: row.has_zdr,
        expiresOn: row.expires_on,
        deprecated: row.deprecated_at !== null,
      },
    ]),
  );
}

/** Adds and updates models, except those that were seen later than this list. */
async function writeModels(
  tx: Transaction,
  models: readonly CatalogModel[],
  seenAt: Date,
): Promise<void> {
  const rows = models.map((model) => ({
    id: deterministicId(SYSTEM_TENANT_ID, 'ai_model_catalog', model.id),
    tenant_id: SYSTEM_TENANT_ID,
    model_id: model.id,
    kind: model.kind,
    path: model.path,
    dims: model.dims && [...model.dims],
    capabilities: [...model.capabilities],
    price: model.price,
    reasoning: model.reasoning,
    context_length: model.contextLength,
    has_batch: model.hasBatch,
    has_zdr: model.hasZdr,
    expires_on: model.expiresOn,
    first_seen: seenAt,
    last_seen: seenAt,
    deprecated_at: null,
  }));
  const updated = Object.keys(rows[0] ?? {}).filter(
    (column) => !['id', 'tenant_id', 'model_id', 'first_seen'].includes(column),
  );
  await tx
    .insert(table)
    .values(rows)
    .onConflictDoUpdate({
      target: table.id,
      set: Object.fromEntries(updated.map((c) => [c, sql`excluded.${sql.identifier(c)}`])),
      setWhere: lt(table.last_seen, seenAt),
    });
  // Sent when the transaction commits.
  await tx.execute(sql`SELECT pg_notify(${CATALOG_CHANGED}, '')`);
}

/** Loads the catalog of the release; safe to repeat. Connect as `dawwen_owner`, after the migrations. */
export async function seedCatalog(connectionString: string): Promise<void> {
  const { takenAt, models } = readSnapshot();
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await drizzle(client).transaction((tx) => writeModels(tx, models, new Date(takenAt)));
  } finally {
    await client.end();
  }
}

/**
 * Brings the catalog to OpenRouter's current list. A model that is missing there stays in the table, marked as
 * deprecated. Connect as `dawwen_ops`.
 */
export async function syncCatalog(
  db: Database,
  { now, fetchModels = fetchCatalog }: { now: Date; fetchModels?: () => Promise<CatalogModel[]> },
): Promise<void> {
  const models = await fetchModels();
  await db.withTenant(system, async (tx) => {
    const missing = and(isNull(table.deprecated_at), lt(table.last_seen, now));
    const current = await tx.$count(table, isNull(table.deprecated_at));
    // Rather a failure on OpenRouter's side than the end of half of all models.
    if (models.length === 0 || models.length < current / 2) {
      throw new Error(`OpenRouter lists ${models.length} models, but ${current} are known`);
    }
    await writeModels(tx, models, now);
    await tx.update(table).set({ deprecated_at: now }).where(missing);
  });
}
