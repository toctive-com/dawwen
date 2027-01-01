// SPDX-License-Identifier: AGPL-3.0-only
// The reads and writes of `scheduler.tick` on `scheduled_runs` (02-architecture §7.2): find the tenants with runs due
// as `dawwen_ops`, then take and move the runs of one tenant at a time as `dawwen_app`, under its row-level security.
import { SYSTEM_TENANT_ID, type ScheduledRunKind } from '@dawwen/core';
import { and, asc, eq, inArray, isNotNull, lte, min, sql } from 'drizzle-orm';
import type { Database, Transaction } from './database.js';
import { scheduled_runs } from './schema/notify.js';

/** A run whose `next_run_at` has come. */
export interface DueRun {
  id: string;
  tenantId: string;
  userId: string;
  ruleId: string | null;
  kind: ScheduledRunKind;
  /** The time it was due: with the id, the key of the job it starts. */
  nextRunAt: Date;
  lastRunAt: Date | null;
  payload: Record<string, unknown>;
  lockVersion: number;
}

/**
 * The tenants with runs of `kinds` due at `now`, the one waiting longest first, so a tick that runs out of time served
 * those that waited most. Connect as `dawwen_ops`, whose `jobs` policy reads the ids and times of every tenant.
 */
export async function dueRunTenants(
  ops: Database,
  now: Date,
  kinds: readonly ScheduledRunKind[],
): Promise<string[]> {
  if (kinds.length === 0) return [];
  const oldest = min(scheduled_runs.next_run_at);
  const rows = await ops.withTenant({ tenantId: SYSTEM_TENANT_ID }, (tx) =>
    tx
      .select({ tenantId: scheduled_runs.tenant_id })
      .from(scheduled_runs)
      .where(
        and(
          isNotNull(scheduled_runs.next_run_at),
          lte(scheduled_runs.next_run_at, now),
          inArray(scheduled_runs.kind, [...kinds]),
        ),
      )
      .groupBy(scheduled_runs.tenant_id)
      .orderBy(oldest, asc(scheduled_runs.tenant_id)),
  );
  return rows.map(({ tenantId }) => tenantId);
}

/**
 * Locks up to `limit` runs of `kinds` that are due at `now` in the tenant of `tx`, the oldest first. Rows that another
 * tick holds are skipped (`SKIP LOCKED`), so two ticks never start the same run.
 */
export async function takeDueRuns(
  tx: Transaction,
  { now, kinds, limit }: { now: Date; kinds: readonly ScheduledRunKind[]; limit: number },
): Promise<DueRun[]> {
  if (kinds.length === 0) return [];
  const rows = await tx
    .select()
    .from(scheduled_runs)
    .where(
      and(
        isNotNull(scheduled_runs.next_run_at),
        lte(scheduled_runs.next_run_at, now),
        inArray(scheduled_runs.kind, [...kinds]),
      ),
    )
    .orderBy(asc(scheduled_runs.next_run_at), asc(scheduled_runs.id))
    .limit(limit)
    .for('update', { skipLocked: true });
  return rows.map((row) => ({
    id: row.id,
    tenantId: row.tenant_id,
    userId: row.user_id,
    ruleId: row.rule_id,
    kind: row.kind,
    nextRunAt: row.next_run_at ?? now,
    lastRunAt: row.last_run_at,
    payload: row.payload,
    lockVersion: row.lock_version,
  }));
}

/**
 * Moves a run taken by `takeDueRuns` to `next` (NULL: nothing more to run). `ranAt` is the due time of the job that
 * started, or NULL when the run was skipped. Only the version that was taken is moved: a run that settings changed in
 * the meantime keeps its new time. Returns whether it moved.
 */
export async function advanceRun(
  tx: Transaction,
  run: Pick<DueRun, 'id' | 'lockVersion'>,
  { next, ranAt }: { next: Date | null; ranAt: Date | null },
): Promise<boolean> {
  const moved = await tx
    .update(scheduled_runs)
    .set({
      next_run_at: next,
      ...(ranAt && { last_run_at: ranAt }),
      lock_version: sql`${scheduled_runs.lock_version} + 1`,
    })
    .where(and(eq(scheduled_runs.id, run.id), eq(scheduled_runs.lock_version, run.lockVersion)))
    .returning({ id: scheduled_runs.id });
  return moved.length > 0;
}
