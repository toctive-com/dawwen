// SPDX-License-Identifier: AGPL-3.0-only
// Writes the table `ai_usage`.
import { type Database, schema } from '@dawwen/db';
import { and, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { addSpend } from '../budget/store.js';
import type { HedgeHistory } from '../client/hedging.js';
import type { UsageLog } from './usage.js';

const { ai_usage } = schema;

/**
 * In its own transaction, so the cost stays when the work that needed the call is undone. The same transaction adds the
 * cost to the budget of the month (T0.8-92), so the two never disagree until the daily reconciliation.
 */
export const createUsageLog = (db: Database, { clock = () => new Date() } = {}): UsageLog => ({
  record: (call) =>
    db.withTenant({ tenantId: call.tenantId }, async (tx) => {
      await tx.insert(ai_usage).values({
        id: call.id,
        tenant_id: call.tenantId,
        user_id: call.userId,
        task_key: call.task.key,
        config_hash: call.task.configHash,
        prompt_version: call.task.promptVersion,
        requested_chain: [...call.task.models],
        override_source: call.task.overrideSource,
        served_model: call.servedModel,
        served_provider: call.servedProvider,
        generation_id: call.generationId,
        fallback_depth: call.fallbackDepth,
        subject_type: call.subject?.type ?? null,
        subject_id: call.subject?.id ?? null,
        input_tokens: call.inputTokens,
        cached_tokens: call.cachedTokens,
        cache_write_tokens: call.cacheWriteTokens,
        output_tokens: call.outputTokens,
        reasoning_tokens: call.reasoningTokens,
        audio_seconds: call.audioSeconds,
        chars: call.chars,
        cost_usd: call.costUsd,
        cost_source: call.costSource,
        latency_ms: call.latencyMs,
        ttft_ms: call.ttftMs,
        deadline_ms: call.deadlineMs,
        hedged: call.hedged,
        zdr: call.zdr,
        third_party: call.thirdParty,
        escalated_from: call.escalation?.from ?? null,
        escalation_rule: call.escalation?.rule ?? null,
        status: call.status,
        error_code: call.errorCode,
      });
      if (call.costUsd !== null) await addSpend(tx, call.tenantId, call.costUsd, clock());
    }),
  complete: (tenantId, id, usage) =>
    db.withTenant({ tenantId }, async (tx) => {
      const updated = await tx
        .update(ai_usage)
        .set({
          // Drizzle leaves out what is undefined, so a value that is known stays.
          served_model: usage.servedModel ?? undefined,
          served_provider: usage.servedProvider ?? undefined,
          input_tokens: usage.inputTokens,
          cached_tokens: usage.cachedTokens,
          output_tokens: usage.outputTokens,
          reasoning_tokens: usage.reasoningTokens,
          cost_usd: usage.costUsd,
          cost_source: 'provider_reported',
        })
        .where(and(eq(ai_usage.id, id), isNull(ai_usage.cost_usd)))
        .returning({ id: ai_usage.id });
      // Only a cost that was not known before is new spend.
      if (updated.length > 0) await addSpend(tx, tenantId, usage.costUsd, clock());
    }),
});

export interface HistoryOptions {
  /** The tasks that hedge. */
  tasks: readonly string[];
  now?: Date;
  /** How far back latencies are read. */
  days?: number;
  /** The most latencies read. */
  limit?: number;
}

/**
 * What a process that starts needs to hedge at once (03-ai §2.1 rule 3): the latencies of recent calls that answered,
 * by the model of the task that answered, and today's calls and second requests, so a restart does not reset the share.
 */
export const readHedgeHistory = (
  db: Database,
  tenantId: string,
  { tasks, now = new Date(), days = 7, limit = 5000 }: HistoryOptions,
): Promise<HedgeHistory> =>
  db.withTenant({ tenantId }, async (tx) => {
    if (tasks.length === 0) return { latencies: [], today: [] };
    // The served model may be a dated version; the place in the chain gives the name the task knows.
    const model = sql<string>`${ai_usage.requested_chain}[${ai_usage.fallback_depth} + 1]`;
    const latencies = await tx
      .select({ task: ai_usage.task_key, model, latencyMs: ai_usage.latency_ms })
      .from(ai_usage)
      .where(
        and(
          inArray(ai_usage.task_key, [...tasks]),
          eq(ai_usage.status, 'done'),
          gte(ai_usage.fallback_depth, 0),
          gte(ai_usage.created_at, new Date(now.getTime() - days * 86_400_000)),
        ),
      )
      .orderBy(desc(ai_usage.created_at))
      .limit(limit);
    const cairo = (value: unknown) => sql`(${value} AT TIME ZONE 'Africa/Cairo')::date`;
    const today = await tx
      .select({
        task: ai_usage.task_key,
        // Every request that is not a second one: a little more than the calls, as a retry is a row of its own.
        calls: sql<number>`(count(*) FILTER (WHERE NOT ${ai_usage.hedged}))::integer`,
        hedged: sql<number>`(count(*) FILTER (WHERE ${ai_usage.hedged}))::integer`,
      })
      .from(ai_usage)
      .where(
        and(
          inArray(ai_usage.task_key, [...tasks]),
          // The index on (tenant_id, created_at) finds the rows; the day of Cairo is never more than a day back.
          gte(ai_usage.created_at, new Date(now.getTime() - 86_400_000)),
          sql`${cairo(ai_usage.created_at)} = ${cairo(sql`${now.toISOString()}::timestamptz`)}`,
        ),
      )
      .groupBy(ai_usage.task_key);
    // Oldest first, so the window of the process keeps the newest.
    return { latencies: latencies.filter((row) => row.model !== null).reverse(), today };
  });
