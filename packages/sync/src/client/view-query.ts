// SPDX-License-Identifier: AGPL-3.0-only
// A `ViewQuery` on the device's own SQLite (E4 F4.5 Behavior 1): one statement, its values as parameters.
import {
  compileViewQuery,
  type ViewContext,
  type ViewQueryInput,
  type ViewRow,
  viewSql,
} from '@dawwen/core';
import type { SqlExecutor } from './repo.js';

/** The SQL of a view for `useQuery` or `watch`, which re-run it when the rows change. */
export function deviceViewSql(
  query: ViewQueryInput,
  context: ViewContext,
): { sql: string; params: (string | number)[] } {
  return viewSql(compileViewQuery(query, context, 'sqlite'));
}

/** The ids of a view, in its order, with their group. */
export function readView(
  tx: Pick<SqlExecutor, 'getAll'>,
  query: ViewQueryInput,
  context: ViewContext,
): Promise<ViewRow[]> {
  const { sql, params } = deviceViewSql(query, context);
  return tx.getAll<ViewRow>(sql, params);
}
