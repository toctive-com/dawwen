// SPDX-License-Identifier: AGPL-3.0-only
// Writes the table `ai_usage`.
import { type Database, schema } from '@dawwen/db';
import { and, eq, isNull } from 'drizzle-orm';
import type { UsageLog } from './usage.js';

const { ai_usage } = schema;

/** In its own transaction, so the cost stays when the work that needed the call is undone. */
export const createUsageLog = (db: Database): UsageLog => ({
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
        cost_usd: call.costUsd,
        cost_source: call.costSource,
        latency_ms: call.latencyMs,
        ttft_ms: call.ttftMs,
        deadline_ms: call.deadlineMs,
        zdr: call.zdr,
        third_party: call.thirdParty,
        escalated_from: call.escalation?.from ?? null,
        escalation_rule: call.escalation?.rule ?? null,
        status: call.status,
        error_code: call.errorCode,
      });
    }),
  complete: (tenantId, id, usage) =>
    db.withTenant({ tenantId }, async (tx) => {
      await tx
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
        .where(and(eq(ai_usage.id, id), isNull(ai_usage.cost_usd)));
    }),
});
