// SPDX-License-Identifier: AGPL-3.0-only
// A `ViewQuery` on Postgres (E4 F4.5 Behavior 1): server reads and the agent's `items.list`. The compiler of core writes the
// text from code alone; every value of the query reaches Postgres as a Drizzle parameter.
import {
  compileViewQuery,
  type CompiledView,
  type ViewContext,
  type ViewQueryInput,
  type ViewRow,
} from '@dawwen/core';
import { type SQL, sql } from 'drizzle-orm';
import type { Transaction } from './database.js';

/** A compiled view as Drizzle SQL: the code's text raw, the values as parameters. */
export function viewQuerySql(compiled: CompiledView): SQL {
  if (compiled.dialect !== 'postgres') throw new TypeError('Not a Postgres view');
  return sql.join(
    compiled.strings.flatMap((text, index) =>
      index < compiled.params.length
        ? [sql.raw(text), sql.param(compiled.params[index])]
        : [sql.raw(text)],
    ),
  );
}

/**
 * The ids of a view, in its order, with their group. Run it inside `withTenant` of `context.tenantId`: the query names the
 * tenant itself, and row-level security holds it to the transaction's tenant besides.
 */
export async function readView(
  tx: Transaction,
  query: ViewQueryInput,
  context: ViewContext,
): Promise<ViewRow[]> {
  const result = await tx.execute<{ id: string; group_key: string | null }>(
    viewQuerySql(compileViewQuery(query, context, 'postgres')),
  );
  return result.rows.map(({ id, group_key }) => ({ id, group_key }));
}
