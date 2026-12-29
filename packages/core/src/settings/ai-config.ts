// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';
import { defineCommand } from '../commands/define.js';

/** A model id as the registry writes it, or `greedy`/`template`/`pause`. The API checks it against the catalog first. */
const modelSchema = z.string().min(1).max(200);

const FIELDS = ['primary_model', 'fallback_models', 'budget_fallback_model', 'params'] as const;

const argsSchema = z.strictObject({
  /** `deterministicId(tenant, 'ai_task_config', task_key)`, for a task that has no row yet. */
  id: z.uuid(),
  task_key: z.string().regex(/^[a-z]+(?:\.[a-z_]+)+$/),
  /** Null: the default of the layer below (03-ai §1.3). */
  primary_model: modelSchema.nullable(),
  fallback_models: z.array(modelSchema).max(3).nullable(),
  budget_fallback_model: modelSchema.nullable(),
  params: z.record(z.string(), z.json()).nullable(),
});

/**
 * The tenant's models for one task (F0.9, 03-ai §1.3 layer 3). Only the API runs it, for the owner, after it checked
 * every model against the catalog and the task (T0.9-06). It replaces the whole layer of the tenant for the task;
 * `null` everywhere is "Reset to default". Server-only, so it is never queued offline: the setting needs a connection.
 */
export const setAiTaskConfig = defineCommand({
  name: 'ai.setTaskConfig',
  v: 1,
  clientCallable: false,
  args: argsSchema,
  touches: { ai_task_config: ['task_key', ...FIELDS, 'updated_by'] },
  run: async ({ session, find, lock, insert, update }, { id, task_key, ...fields }) => {
    // The task key is unique per tenant, whatever id an older row got.
    const [found] = await find('ai_task_config', { task_key });
    const rowId = found?.['id'];
    if (typeof rowId !== 'string' || !(await lock('ai_task_config', rowId))) {
      await insert('ai_task_config', { id, task_key, ...fields, updated_by: session.userId });
      return;
    }
    await update('ai_task_config', rowId, { ...fields, updated_by: session.userId });
  },
});
