// SPDX-License-Identifier: AGPL-3.0-only
// The background sweep of `search_dirty` (02-architecture §2.1 *Text search*). A commit rewrites the index of a bounded
// number of the items it marked, and of a few older marks; the rest wait. Without this sweep they would wait for the
// next commit in their tenant, which an idle tenant never makes, and an erased name (D-053) would stay findable.
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import { asc, eq, sql } from 'drizzle-orm';
import { type Database, DatabaseError } from './database.js';
import { search_dirty, search_sweeps } from './schema/search.js';
import { markedInTenant, refreshItemSearch } from './search.js';

/** The marks of one tenant. */
export interface SearchBacklog {
  tenantId: string;
  /** Rows of `search_dirty`: an item may have several. */
  marks: number;
  /** Age of the oldest, by the clock of the database. */
  oldestSeconds: number;
}

/**
 * The tenants with marks in the order a sweep serves them: those it never served or served longest ago first
 * (`search_sweeps`), then the oldest mark. One commit gives all its marks the same time, so by the oldest mark alone a
 * tenant with a large rename would stay first until its whole backlog is done, and with more tenants than a run has
 * room for, the newest would wait for all of them. Connect as `dawwen_ops`, whose `jobs` policies read the ids and
 * times of every tenant; it never reads an item.
 */
export async function searchBacklog(ops: Database): Promise<SearchBacklog[]> {
  const oldest = sql`min(${search_dirty.created_at})`;
  return ops.withTenant({ tenantId: SYSTEM_TENANT_ID }, (tx) =>
    tx
      .select({
        tenantId: search_dirty.tenant_id,
        marks: sql<number>`count(*)::int`,
        oldestSeconds: sql<number>`greatest(extract(epoch FROM now() - ${oldest}), 0)::float8`,
      })
      .from(search_dirty)
      .leftJoin(search_sweeps, eq(search_sweeps.tenant_id, search_dirty.tenant_id))
      .groupBy(search_dirty.tenant_id, search_sweeps.swept_at)
      .orderBy(sql`${search_sweeps.swept_at} ASC NULLS FIRST`, oldest, asc(search_dirty.tenant_id)),
  );
}

/** Notes that a sweep served the tenant now, so the next runs serve the others first. Connect as `dawwen_app`. */
export async function noteSearchSwept(app: Database, tenantId: string): Promise<void> {
  await app.withTenant({ tenantId }, (tx) =>
    tx
      .insert(search_sweeps)
      .values({ tenant_id: tenantId, swept_at: sql`now()` })
      .onConflictDoUpdate({ target: search_sweeps.tenant_id, set: { swept_at: sql`now()` } }),
  );
}

export interface SearchSweepOptions {
  /** Items to rewrite at most, failures included: so one run of the job takes bounded time. */
  limit: number;
  /** Marks read per query. */
  batch?: number;
  /**
   * How long the rewrite of an item waits for the lock of a command that holds the item. It then fails, keeps its mark
   * and the sweep goes on: a long command never holds up the rewrite of other items.
   */
  lockTimeoutMs?: number;
  /**
   * Lock timeouts in a row after which the sweep leaves the tenant for this run: its items are held by commands, so
   * the time goes to other tenants.
   */
  maxLockTimeouts?: number;
  /** Checked between items: once aborted, the sweep stops and leaves the other marks for the next one. */
  signal?: AbortSignal;
  /** An item whose rewrite failed; it keeps its mark for the next sweep or commit. */
  onError?: (error: Error) => void;
}

export interface SearchSweepResult {
  /** Items whose index was rewritten and whose marks were dropped. */
  refreshed: number;
  /** Items whose rewrite failed this time. */
  failed: number;
  /** Why the sweep ended before `limit` with marks left: `signal` aborted, or `maxLockTimeouts` in a row. */
  stopped?: 'aborted' | 'locked';
}

/** Postgres `lock_not_available`: `lock_timeout` passed. */
const LOCK_TIMEOUT = '55P03';

/**
 * Rewrites the index of up to `limit` marked items of one tenant, oldest mark first, each in a transaction of its own
 * like the rewrite after a commit, so the sweep holds one item's lock at a time and never waits in a cycle with a
 * command. It can run any number of times, also beside the rewrites after commits: a rewrite reads the committed texts
 * and drops only the marks it read. Connect as `dawwen_app`.
 */
export async function sweepSearchDirty(
  app: Database,
  tenantId: string,
  {
    limit,
    batch = 50,
    lockTimeoutMs = 2000,
    maxLockTimeouts = 5,
    signal,
    onError,
  }: SearchSweepOptions,
): Promise<SearchSweepResult> {
  const failed = new Set<string>();
  let refreshed = 0;
  let locked = 0;
  const timeout = `${Math.max(1, Math.round(lockTimeoutMs))}ms`;
  const result = (stopped?: SearchSweepResult['stopped']): SearchSweepResult => ({
    refreshed,
    failed: failed.size,
    ...(stopped && { stopped }),
  });
  while (refreshed + failed.size < limit) {
    if (signal?.aborted) return result('aborted');
    const room = Math.min(batch, limit - refreshed - failed.size);
    // An item that failed is still marked and among the oldest: read past it, never again in this sweep.
    const marked = await app.withTenant({ tenantId }, (tx) =>
      markedInTenant(tx, room + failed.size),
    );
    const ids = marked.filter((id) => !failed.has(id)).slice(0, room);
    if (ids.length === 0) break;
    for (const id of ids) {
      if (signal?.aborted) return result('aborted');
      try {
        await app.withTenant({ tenantId }, async (tx) => {
          await tx.execute(sql`SELECT set_config('lock_timeout', ${timeout}, true)`);
          await refreshItemSearch(tx, [id]);
        });
        refreshed += 1;
        locked = 0;
      } catch (error) {
        failed.add(id);
        onError?.(error instanceof Error ? error : new Error(String(error)));
        locked = error instanceof DatabaseError && error.code === LOCK_TIMEOUT ? locked + 1 : 0;
        if (locked >= maxLockTimeouts) return result('locked');
      }
    }
  }
  return result();
}
