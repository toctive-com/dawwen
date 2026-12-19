// SPDX-License-Identifier: AGPL-3.0-only

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** Moments are ISO 8601 text in UTC with milliseconds, and days are `YYYY-MM-DD`, on every platform (§3.4.2). */
export type Row = Record<string, Json>;

/**
 * Where commands read and write: PowerSync's SQLite on devices, Postgres on the server (ADR-02). One Repo belongs to
 * one transaction of one tenant. It fills `tenant_id`, `created_by` and the timestamps itself.
 */
export interface Repo {
  /** `lock` keeps other transactions from changing the row until this one ends. */
  get: (table: string, id: string, options?: { lock?: boolean }) => Promise<Row | undefined>;
  /** Rows whose columns equal all the values, without a guaranteed order. */
  find: (table: string, where: Row) => Promise<Row[]>;
  /** Throws `E_ALREADY_EXISTS` for a known id, and `E_CONFLICT_NATURAL_KEY` for another unique value. */
  insert: (table: string, row: Row & { id: string }) => Promise<void>;
  update: (table: string, id: string, patch: Row) => Promise<void>;
}
