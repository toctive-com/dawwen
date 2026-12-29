// SPDX-License-Identifier: AGPL-3.0-only
// The only way for application code to query: every transaction belongs to one tenant (02-architecture §9.2).
import { DrizzleQueryError, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { markedInTenant, markedItems, refreshItemSearch } from './search.js';

export interface DatabaseOptions {
  /** Connections of the pool; the budget is in 02-architecture §8.1.1. */
  max: number;
  /**
   * Called when an idle connection fails, which the pool replaces by itself, and when the search index of an item could
   * not be rewritten after a commit, which the next rewrite in the tenant retries.
   */
  onError: (error: Error) => void;
}

export interface Scope {
  tenantId: string;
  /** Absent in jobs that no user started. */
  userId?: string;
}

export type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

export interface Database {
  /** Runs `work` in one transaction that sees and writes only the rows of one tenant. Do not nest calls. */
  withTenant: <T>(scope: Scope, work: (tx: Transaction) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
}

export interface AuthDatabase extends Database {
  /**
   * Finds sign-in rows before the tenant is known: `work` can read only rows whose key equals `key` (an email, the id
   * of an external account, or a credential id or token hash as hex).
   */
  withLookup: <T>(key: string, work: (tx: Transaction) => Promise<T>) => Promise<T>;
}

/** A failed query. It names the constraint but not the values, which can be the user's words. */
export class DatabaseError extends Error {
  override name = 'DatabaseError';
  readonly code: string | undefined;
  readonly constraint: string | undefined;

  constructor(cause: unknown) {
    const { code, constraint } = (cause ?? {}) as { code?: string; constraint?: string };
    super(`Query failed: ${[code ?? 'connection error', constraint].filter(Boolean).join(', ')}`);
    this.code = code;
    this.constraint = constraint;
  }
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function assertUuid(name: string, value: string): void {
  if (!UUID.test(value)) throw new TypeError(`${name} is not a UUID`);
}

/** For the API and the worker. Connect as `dawwen_app`, or as `dawwen_ops` for retention jobs. */
export function createDatabase(connectionString: string, options: DatabaseOptions): Database {
  const { withTenant, close } = connect(connectionString, options);
  return { withTenant, close };
}

/** For the sign-in module only. Connect as `dawwen_auth`. */
export function createAuthDatabase(
  connectionString: string,
  options: DatabaseOptions,
): AuthDatabase {
  return connect(connectionString, options);
}

/** Items a crash left marked that a rewrite after a commit also takes on. */
const SWEEP = 100;

function connect(connectionString: string, { max, onError }: DatabaseOptions): AuthDatabase {
  const pool = new pg.Pool({ connectionString, max });
  pool.on('error', onError);
  // A connection that fails while it is in use also rejects its query. Without a listener it would end the process.
  pool.on('connect', (client) => client.on('error', () => undefined));
  const db = drizzle(pool);

  const run = async <T>(work: (tx: Transaction) => Promise<T>, readOnly = false): Promise<T> => {
    let workError: unknown;
    try {
      return await db.transaction(
        (tx) =>
          work(tx).catch((error: unknown) => {
            workError = error;
            throw error;
          }),
        readOnly ? { accessMode: 'read only' } : undefined,
      );
    } catch (error) {
      if (error instanceof DrizzleQueryError) throw new DatabaseError(error.cause);
      // Errors that the caller threw pass through; the others come from connecting or from the transaction.
      throw error === workError ? error : new DatabaseError(error);
    }
  };

  /**
   * Rewrites the search index of the items that the committed transaction marked, and of up to `SWEEP` items a crash
   * left marked, each in a transaction of its own (02-architecture §2.1 *Text search*). A failure leaves the mark.
   */
  const rewriteMarked = async (
    scoped: <T>(work: (tx: Transaction) => Promise<T>) => Promise<T>,
    marked: ReadonlySet<string>,
  ) => {
    const ids = new Set(marked);
    try {
      for (const id of await scoped((tx) => markedInTenant(tx, SWEEP))) ids.add(id);
    } catch (error) {
      onError(error instanceof Error ? error : new Error(String(error)));
    }
    for (const id of ids) {
      try {
        await scoped((tx) => refreshItemSearch(tx, [id]));
      } catch (error) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
  };

  return {
    withTenant: async ({ tenantId, userId }, work) => {
      assertUuid('tenantId', tenantId);
      if (userId !== undefined) assertUuid('userId', userId);
      const scoped = <T>(scopedWork: (tx: Transaction) => Promise<T>) =>
        run(async (tx) => {
          // Local to the transaction, so the next user of the connection starts without a scope.
          await tx.execute(
            sql`SELECT set_config('app.tenant_id', ${tenantId}, true), set_config('app.user_id', ${userId ?? ''}, true)`,
          );
          return scopedWork(tx);
        });
      const marked = new Set<string>();
      const result = await markedItems.run(marked, () => scoped(work));
      if (marked.size > 0) await rewriteMarked(scoped, marked);
      return result;
    },
    withLookup: (key, work) =>
      run(async (tx) => {
        await tx.execute(
          sql`SELECT set_config('app.lookup_key', ${key}, true), set_config('app.tenant_id', '', true)`,
        );
        return work(tx);
      }, true),
    close: () => pool.end(),
  };
}
