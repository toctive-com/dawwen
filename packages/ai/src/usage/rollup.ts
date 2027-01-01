// SPDX-License-Identifier: AGPL-3.0-only
// The daily sums of `ai_usage` per Cairo day, task, model and workspace (F0.8, T0.8-08). A day is recomputed whole: its
// rows are deleted and written again from the calls, so running it twice changes nothing and a call whose cost arrives
// late is counted at the next run.
import { randomBytes } from 'node:crypto';
import {
  addDays,
  createIdGenerator,
  dayBounds,
  DEFAULT_ZONE,
  isoDate,
  localDateOf,
  parseIsoDate,
} from '@dawwen/core';
import { type Database, schema } from '@dawwen/db';
import { and, eq, gte, lt, type SQL, sql } from 'drizzle-orm';

const { ai_usage, ai_usage_rollups } = schema;

/** F0.8: days are calendar days of Cairo, not of UTC. */
export const ROLLUP_ZONE = DEFAULT_ZONE;

const newRollupId = createIdGenerator({ now: Date.now, randomBytes });

/** The Cairo day of `now` and the `count - 1` days before it, oldest first, as `YYYY-MM-DD`. */
export function recentCairoDays(now: Date, count: number): string[] {
  const today = localDateOf(now, ROLLUP_ZONE);
  return Array.from({ length: count }, (_, index) => isoDate(addDays(today, index - count + 1)));
}

/** The instants of a Cairo day given as `YYYY-MM-DD`. */
export function cairoDayBounds(day: string): { start: Date; end: Date } {
  const date = parseIsoDate(day);
  if (!date) throw new RangeError(`Not a day: ${day}`);
  return dayBounds(date, ROLLUP_ZONE);
}

export interface RollupResult {
  day: string;
  /** Rows written: one per task, model and workspace that had calls. */
  rows: number;
  calls: number;
  costUsd: number;
}

const count = (condition: SQL) => sql<number>`(count(*) FILTER (WHERE ${condition}))::integer`;
/** bigint, float and numeric sums come from the driver as text; the caller turns them into numbers. */
const total = (column: unknown, type: string) =>
  sql<string>`coalesce(sum(${column}), 0)::${sql.raw(type)}`;
const percentile = (share: number) =>
  sql<
    number | null
  >`(percentile_cont(${sql.raw(String(share))}) WITHIN GROUP (ORDER BY ${ai_usage.latency_ms}))::integer`;

/**
 * Writes the rollups of one Cairo day of a tenant again, in one transaction. Connect as `dawwen_app`.
 *
 * `workspace_id` stays NULL for now: `ai_usage` names a subject (a capture, a conversation, a job) and no workspace, and
 * the captures that would give one have no table yet (T1.2-03). The key already has the column, so attributing calls
 * changes this query and not the table.
 */
export async function rollupDay(
  db: Database,
  tenantId: string,
  day: string,
  { now = new Date() }: { now?: Date } = {},
): Promise<RollupResult> {
  const { start, end } = cairoDayBounds(day);
  return db.withTenant({ tenantId }, async (tx) => {
    const groups = await tx
      .select({
        task_key: ai_usage.task_key,
        model: ai_usage.served_model,
        calls: sql<number>`count(*)::integer`,
        failed: count(sql`${ai_usage.status} = 'failed'`),
        cancelled: count(sql`${ai_usage.status} = 'cancelled'`),
        fallbacks: count(sql`${ai_usage.fallback_depth} > 0 AND NOT ${ai_usage.hedged}`),
        hedged: count(sql`${ai_usage.hedged}`),
        input_tokens: total(ai_usage.input_tokens, 'bigint'),
        cached_tokens: total(ai_usage.cached_tokens, 'bigint'),
        output_tokens: total(ai_usage.output_tokens, 'bigint'),
        reasoning_tokens: total(ai_usage.reasoning_tokens, 'bigint'),
        audio_seconds: total(ai_usage.audio_seconds, 'float8'),
        cost_usd: total(ai_usage.cost_usd, 'numeric(14, 6)'),
        estimated: count(sql`${ai_usage.cost_source} = 'estimated'`),
        cost_unknown: count(sql`${ai_usage.cost_usd} IS NULL`),
        latency_p50_ms: percentile(0.5),
        latency_p95_ms: percentile(0.95),
      })
      .from(ai_usage)
      // The index (tenant_id, created_at) finds the day; the bounds are those of Cairo, 23 to 25 hours long.
      .where(and(gte(ai_usage.created_at, start), lt(ai_usage.created_at, end)))
      .groupBy(ai_usage.task_key, ai_usage.served_model)
      .orderBy(ai_usage.task_key, ai_usage.served_model);

    await tx.delete(ai_usage_rollups).where(eq(ai_usage_rollups.day, day));
    const rows = groups.map((group) => ({
      ...group,
      input_tokens: Number(group.input_tokens),
      cached_tokens: Number(group.cached_tokens),
      output_tokens: Number(group.output_tokens),
      reasoning_tokens: Number(group.reasoning_tokens),
      audio_seconds: Number(group.audio_seconds),
      cost_usd: Number(group.cost_usd),
      id: newRollupId(),
      tenant_id: tenantId,
      day,
      workspace_id: null,
      computed_at: now,
    }));
    if (rows.length > 0) await tx.insert(ai_usage_rollups).values(rows);
    return {
      day,
      rows: rows.length,
      calls: rows.reduce((sum, row) => sum + row.calls, 0),
      costUsd: Number(rows.reduce((sum, row) => sum + row.cost_usd, 0).toFixed(6)),
    };
  });
}
