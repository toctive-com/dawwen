// SPDX-License-Identifier: AGPL-3.0-only
// The active scope of this device (E4 F4.1 Behavior 4): what is stored in `local_kv`, checked against the workspaces that
// the device has, and the condition that views add to their queries.
import { type ActiveScope, PORTFOLIO_SCOPE } from '@dawwen/core/workspaces';
import { parseDeviceValue } from './device-values.js';
import type { SqlExecutor } from './repo.js';

/**
 * The stored scope with the workspace that it names, if that one is live and not archived. A workspace that this device
 * created and the server merged into another one (§3.4 rule 11) is found under the server's id. Bad JSON gives no row of
 * the workspace instead of an error. Read with `scopeOf()`; screens use `useActiveScope()`.
 */
export const ACTIVE_SCOPE_QUERY = `
  WITH stored AS (
    SELECT value, CASE WHEN json_valid(value) THEN json_extract(value, '$.id') END AS id
    FROM local_kv WHERE id = 'active_scope'
  )
  SELECT stored.value AS value, w.id AS workspace_id
  FROM stored LEFT JOIN workspaces w
    ON w.id = coalesce((SELECT r.server_id FROM local_id_remap r WHERE r.id = stored.id), stored.id)
    AND w.deleted_at IS NULL AND w.archived_at IS NULL`;

export interface ActiveScopeRow {
  value: string;
  workspace_id: string | null;
}

/**
 * The scope that views use. A workspace that is archived, deleted or not (yet) on this device means the portfolio
 * (F4.1 Behavior 6: an archived workspace leaves the switcher). The stored value stays, so unarchiving brings it back.
 */
export function scopeOf(row: ActiveScopeRow | undefined): ActiveScope {
  const stored = parseDeviceValue('active_scope', row?.value);
  if (stored.kind === 'portfolio' || !row?.workspace_id) return PORTFOLIO_SCOPE;
  return { kind: 'workspace', id: row.workspace_id };
}

export async function readActiveScope(tx: Pick<SqlExecutor, 'getAll'>): Promise<ActiveScope> {
  const [row] = await tx.getAll<ActiveScopeRow>(ACTIVE_SCOPE_QUERY);
  return scopeOf(row);
}

const COLUMN = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/;

/**
 * The condition of a scoped view, for its `WHERE`: `workspace_id = ?` for a workspace, always true for the portfolio.
 * `column` is the workspace column of the view's table, such as `items.workspace_id`; it is code, never input.
 * Nudges, reminders and the daily plan are portfolio by nature and do not use it (F4.1 Behavior 4).
 */
export function scopeFilter(
  scope: ActiveScope,
  column = 'workspace_id',
): { sql: string; params: string[] } {
  if (!COLUMN.test(column)) throw new TypeError(`Not a column: ${column}`);
  return scope.kind === 'portfolio'
    ? { sql: '1', params: [] }
    : { sql: `${column} = ?`, params: [scope.id] };
}
