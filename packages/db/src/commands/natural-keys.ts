// SPDX-License-Identifier: AGPL-3.0-only
// For tables that merge with `upsert_remap` (02-architecture §3.4 rule 11): how a new row finds the row that has its
// natural key already. Each condition is the unique index of the table, so it finds at most one row.
import { CommandError, type Row } from '@dawwen/core';
import { and, isNull, type SQL, sql } from 'drizzle-orm';
import { workspaces } from '../schema/index.js';

export const NATURAL_KEYS: Readonly<Record<string, (row: Row) => SQL | undefined>> = {
  // `workspaces_tenant_id_name_key`
  workspaces: ({ name }) =>
    typeof name !== 'string'
      ? undefined
      : and(sql`lower(${workspaces.name}) = lower(${name})`, isNull(workspaces.deleted_at)),
};

/** A new row met a row with its natural key, in a table where the server keeps its own row and tells the device. */
export class NaturalKeyMatch extends CommandError {
  override name = 'NaturalKeyMatch';

  constructor(
    readonly table: string,
    /** The id that the command gave the new row. */
    readonly newId: string,
    /** The id of the row that stays. */
    readonly existingId: string,
  ) {
    super('E_CONFLICT_NATURAL_KEY', [table]);
  }
}
