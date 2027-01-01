// SPDX-License-Identifier: AGPL-3.0-only
// The daily comparison of what Dawwen recorded with what OpenRouter charged a key (F0.8-AC3, 03-ai §8.2, T0.8-08).
// OpenRouter's activity (`GET /api/v1/activity`, a management key) gives cost and requests per completed UTC day, model
// and endpoint; it can be filtered to one key by the SHA-256 of the key. Our side is the sum of `ai_usage` over the same
// UTC day. The rows go to `ai_cost_reconciliations` of the system tenant.
import { randomBytes } from 'node:crypto';
import { createIdGenerator, type SpendScope, SYSTEM_TENANT_ID } from '@dawwen/core';
import { type Database, schema } from '@dawwen/db';
import { and, eq, gte, isNotNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { API } from '../client/transcription.js';

const { ai_usage, ai_cost_reconciliations } = schema;

/** F0.8-AC3: the reconciliation reports < 1 % drift. */
export const DRIFT_RATIO = 0.01;
/**
 * A drift this small is rounding, never a mismatch: every call's cost is stored to 6 decimals while OpenRouter sums the
 * exact amounts, and a day of few cheap calls would otherwise cross 1 % on fractions of a cent.
 */
export const DRIFT_FLOOR_USD = 0.001;

/** One line of OpenRouter's activity: a UTC day, a model and one of its endpoints. Fields as documented. */
export const activityRowSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  model: z.string(),
  model_permaslug: z.string(),
  endpoint_id: z.string(),
  provider_name: z.string(),
  /** USD of OpenRouter credits spent. */
  usage: z.number(),
  /** USD spent on the account's own provider keys. Dawwen uses none, so it is not compared. */
  byok_usage_inference: z.number(),
  requests: z.number().int(),
  prompt_tokens: z.number().int(),
  completion_tokens: z.number().int(),
  reasoning_tokens: z.number().int(),
  cached_tokens: z.number().int().optional(),
});
export type ActivityRow = z.infer<typeof activityRowSchema>;

const activitySchema = z.object({ data: z.array(activityRowSchema) });

/** Where the activity comes from: OpenRouter, or recorded answers in tests. */
export interface ActivitySource {
  /** The activity of one completed UTC day (`YYYY-MM-DD`) of the key whose SHA-256 is `keyHash`. */
  read: (day: string, keyHash: string) => Promise<ActivityRow[]>;
}

export interface OpenRouterActivityOptions {
  /** A management key: inference keys are refused (403). */
  managementKey: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}

export class ActivityError extends Error {
  constructor(readonly status: number) {
    // The status only: the body could echo what was sent.
    super(`OpenRouter activity answered ${String(status)}`);
    this.name = 'ActivityError';
  }
}

/** OpenRouter's activity endpoint. One request per day and key. */
export function createOpenRouterActivity({
  managementKey,
  fetch = globalThis.fetch,
  timeoutMs = 30_000,
}: OpenRouterActivityOptions): ActivitySource {
  return {
    read: async (day, keyHash) => {
      const query = new URLSearchParams({ date: day, api_key_hash: keyHash });
      const response = await fetch(`${API}/activity?${query.toString()}`, {
        headers: { Authorization: `Bearer ${managementKey}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new ActivityError(response.status);
      // Another day's lines are not this day's activity, whatever the filter did.
      return activitySchema.parse(await response.json()).data.filter((row) => row.date === day);
    },
  };
}

/** Our calls of one model on the day. `model` null: none answered. */
export interface OurModelCost {
  model: string | null;
  calls: number;
  costUsd: number;
  /** Calls without a cost: a stream that broke off and was never completed. */
  costUnknown: number;
}

export interface DayComparison {
  day: string;
  scope: SpendScope;
  /** As OpenRouter names it; ours when OpenRouter does not know it. Null: the total of the day. */
  model: string | null;
  ourCalls: number;
  ourCostUsd: number;
  ourCostUnknown: number;
  theirRequests: number;
  theirCostUsd: number;
  /** Ours minus theirs. */
  driftUsd: number;
  driftRatio: number;
  mismatch: boolean;
}

const usd = (value: number) => Number(value.toFixed(6));

/**
 * Compares the two sides of a day, per model and in total (first). OpenRouter names a model by its slug and by its dated
 * permaslug; a call records the name the answer gave, which can be either, so both match.
 */
export function compareDay(
  day: string,
  scope: SpendScope,
  ours: readonly OurModelCost[],
  theirs: readonly ActivityRow[],
): DayComparison[] {
  const names = new Map<string, string>();
  const sides = new Map<
    string,
    { ours: OurModelCost; theirs: { requests: number; usd: number } }
  >();
  const side = (model: string) => {
    let entry = sides.get(model);
    if (!entry) {
      entry = {
        ours: { model, calls: 0, costUsd: 0, costUnknown: 0 },
        theirs: { requests: 0, usd: 0 },
      };
      sides.set(model, entry);
    }
    return entry;
  };
  for (const row of theirs) {
    names.set(row.model, row.model);
    names.set(row.model_permaslug, row.model);
    const entry = side(row.model).theirs;
    entry.requests += row.requests;
    entry.usd += row.usage;
  }
  const total = {
    ours: { model: null, calls: 0, costUsd: 0, costUnknown: 0 } as OurModelCost,
    theirs: { requests: 0, usd: 0 },
  };
  for (const cost of ours) {
    total.ours.calls += cost.calls;
    total.ours.costUsd += cost.costUsd;
    total.ours.costUnknown += cost.costUnknown;
    // Calls that no model answered are only in the total.
    if (cost.model === null) continue;
    const entry = side(names.get(cost.model) ?? cost.model).ours;
    entry.calls += cost.calls;
    entry.costUsd += cost.costUsd;
    entry.costUnknown += cost.costUnknown;
  }
  for (const { theirs: entry } of sides.values()) {
    total.theirs.requests += entry.requests;
    total.theirs.usd += entry.usd;
  }
  const compare = (
    model: string | null,
    our: OurModelCost,
    their: { requests: number; usd: number },
  ): DayComparison => {
    const [ourCost, theirCost] = [usd(our.costUsd), usd(their.usd)];
    const drift = usd(ourCost - theirCost);
    const larger = Math.max(ourCost, theirCost);
    const ratio = larger > 0 ? Math.abs(drift) / larger : 0;
    return {
      day,
      scope,
      model,
      ourCalls: our.calls,
      ourCostUsd: ourCost,
      ourCostUnknown: our.costUnknown,
      theirRequests: their.requests,
      theirCostUsd: theirCost,
      driftUsd: drift,
      driftRatio: ratio,
      mismatch: Math.abs(drift) > DRIFT_FLOOR_USD && ratio > DRIFT_RATIO,
    };
  };
  return [
    compare(null, total.ours, total.theirs),
    ...[...sides]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([model, entry]) => compare(model, entry.ours, entry.theirs)),
  ];
}

/** The instants of a UTC day. */
export function utcDayBounds(day: string): { start: Date; end: Date } {
  const start = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== day) {
    throw new RangeError(`Not a day: ${day}`);
  }
  return { start, end: new Date(start.getTime() + 86_400_000) };
}

/** The completed UTC days before `now`, the latest `count` of them, oldest first. OpenRouter has no partial day. */
export function completedUtcDays(now: Date, count: number): string[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: count }, (_, index) =>
    new Date(today - (count - index) * 86_400_000).toISOString().slice(0, 10),
  );
}

/**
 * Our calls of a UTC day over the tenants, per served model. Only calls with an OpenRouter generation id: those are the
 * requests OpenRouter saw, and the only ones it can charge. Connect as `dawwen_app`; each tenant is read in its own scope.
 */
export async function sumOurDay(
  db: Database,
  tenantIds: readonly string[],
  day: string,
): Promise<OurModelCost[]> {
  const { start, end } = utcDayBounds(day);
  const byModel = new Map<string | null, OurModelCost>();
  for (const tenantId of tenantIds) {
    const rows = await db.withTenant({ tenantId }, (tx) =>
      tx
        .select({
          model: ai_usage.served_model,
          calls: sql<number>`count(*)::integer`,
          costUsd: sql<string>`coalesce(sum(${ai_usage.cost_usd}), 0)::numeric(14, 6)`,
          costUnknown: sql<number>`(count(*) FILTER (WHERE ${ai_usage.cost_usd} IS NULL))::integer`,
        })
        .from(ai_usage)
        .where(
          and(
            gte(ai_usage.created_at, start),
            lt(ai_usage.created_at, end),
            isNotNull(ai_usage.generation_id),
          ),
        )
        .groupBy(ai_usage.served_model),
    );
    for (const row of rows) {
      const entry = byModel.get(row.model) ?? {
        model: row.model,
        calls: 0,
        costUsd: 0,
        costUnknown: 0,
      };
      entry.calls += row.calls;
      entry.costUsd = usd(entry.costUsd + Number(row.costUsd));
      entry.costUnknown += row.costUnknown;
      byModel.set(row.model, entry);
    }
  }
  return [...byModel.values()];
}

const newReconciliationId = createIdGenerator({ now: Date.now, randomBytes });

/** Replaces the rows of a day and scope, in the system tenant. Connect as `dawwen_app`. */
export async function storeComparisons(
  db: Database,
  day: string,
  scope: SpendScope,
  comparisons: readonly DayComparison[],
  now: Date,
): Promise<void> {
  await db.withTenant({ tenantId: SYSTEM_TENANT_ID }, async (tx) => {
    await tx
      .delete(ai_cost_reconciliations)
      .where(and(eq(ai_cost_reconciliations.day, day), eq(ai_cost_reconciliations.scope, scope)));
    if (comparisons.length === 0) return;
    await tx.insert(ai_cost_reconciliations).values(
      comparisons.map((comparison) => ({
        id: newReconciliationId(),
        tenant_id: SYSTEM_TENANT_ID,
        day,
        scope,
        model: comparison.model,
        our_calls: comparison.ourCalls,
        our_cost_usd: comparison.ourCostUsd,
        our_cost_unknown: comparison.ourCostUnknown,
        their_requests: comparison.theirRequests,
        their_cost_usd: comparison.theirCostUsd,
        drift_usd: comparison.driftUsd,
        drift_ratio: comparison.driftRatio,
        mismatch: comparison.mismatch,
        checked_at: now,
      })),
    );
  });
}

export interface ReconcileDayOptions {
  /** Writes our sums and the comparison: `dawwen_app`. */
  db: Database;
  /** The tenants whose calls the key paid for. */
  tenantIds: readonly string[];
  activity: ActivitySource;
  keyHash: string;
  scope: SpendScope;
  day: string;
  now: Date;
}

/** Compares one UTC day of one key and stores the result. Returns the rows, the day's total first. */
export async function reconcileDay({
  db,
  tenantIds,
  activity,
  keyHash,
  scope,
  day,
  now,
}: ReconcileDayOptions): Promise<DayComparison[]> {
  const [ours, theirs] = await Promise.all([
    sumOurDay(db, tenantIds, day),
    activity.read(day, keyHash),
  ]);
  const comparisons = compareDay(day, scope, ours, theirs);
  await storeComparisons(db, day, scope, comparisons, now);
  return comparisons;
}
