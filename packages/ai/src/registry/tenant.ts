// SPDX-License-Identifier: AGPL-3.0-only
// The layer of the tenant: the table `ai_task_config` (03-ai §1.3).
import { schema, type Transaction } from '@dawwen/db';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { TaskKey } from './defaults.js';
import { type Override, overrideSchema } from './override.js';

export interface TenantOverride {
  override: Override;
  /** Fields that this version does not accept. They are left out: an old setting must not stop a capture. */
  ignored: string[];
}

/** What the tenant of the transaction changed for a task; undefined if nothing. */
export async function readTenantOverride(
  tx: Transaction,
  key: TaskKey,
): Promise<TenantOverride | undefined> {
  const [row] = await tx
    .select()
    .from(schema.ai_task_config)
    .where(eq(schema.ai_task_config.task_key, key));
  return (
    row &&
    acceptOverride({
      primary: row.primary_model,
      fallbacks: row.fallback_models,
      budgetFallback: row.budget_fallback_model,
      params: row.params,
      routing: row.provider_prefs,
      promptVersion: row.prompt_version,
      maxCostUsd: row.max_cost_usd,
      enabled: row.enabled,
    })
  );
}

export function acceptOverride(fields: Record<keyof Override, unknown>): TenantOverride {
  const override: Record<string, unknown> = {};
  const ignored: string[] = [];
  for (const [name, schema] of Object.entries<z.ZodType>(overrideSchema.shape)) {
    const value = fields[name as keyof Override] ?? undefined;
    const result = schema.safeParse(value);
    if (!result.success) ignored.push(name);
    else if (value !== undefined) override[name] = result.data;
  }
  return { override, ignored };
}
