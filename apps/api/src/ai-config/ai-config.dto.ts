// SPDX-License-Identifier: AGPL-3.0-only
import {
  budgetFallbackSchema,
  CAPABILITIES,
  fallbacksSchema,
  modelSchema,
  paramsSchema,
  REASONING,
  TASK_KEYS,
  WITHOUT_MODEL,
} from '@dawwen/ai';
import { aiModelKindSchema } from '@dawwen/core';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const taskKeySchema = z
  .enum(TASK_KEYS)
  .meta({ description: 'Such as `extract.items` (03-ai §1.2)' });
const capabilitySchema = z.enum(CAPABILITIES);
const layerSchema = z.enum(['default', 'env', 'tenant']).meta({
  description: 'The layer that set this part: code default, server environment or this tenant',
});

const evalScoreSchema = z
  .object({
    score: z.number().meta({ description: 'Composite score, 0 to 100 (03-ai §6.4)' }),
    floors_met: z.boolean(),
    evaluated_at: z.iso.date(),
  })
  .meta({ id: 'AiEvalScore' });

const paramsOutSchema = z
  .object({
    reasoning: z.enum(REASONING),
    temperature: z.number().optional(),
    max_tokens: z.int().optional(),
  })
  .meta({ id: 'AiParams' });

export const aiModelsQuerySchema = z
  .strictObject({
    task: taskKeySchema.optional().meta({
      description:
        'Only the models this task can use, each with its last eval score for the task. Implies the capabilities of the task.',
    }),
    requires: z
      .string()
      .regex(/^[a-z_]+(?:,[a-z_]+)*$/)
      .optional()
      .meta({
        description: 'Comma list of capabilities that every model must have',
        example: 'structured,tools',
      }),
  })
  .meta({ id: 'AiModelsQuery' });

export class AiModelsQueryDto extends createZodDto(aiModelsQuerySchema) {}

export const capabilityListSchema = z.array(capabilitySchema);

const aiModelSchema = z
  .object({
    model_id: z.string(),
    kind: aiModelKindSchema,
    capabilities: z.array(capabilitySchema),
    price: z.record(z.string(), z.unknown()).meta({
      description:
        "As OpenRouter gives it: USD per token as text. A speech model's unit differs per model.",
    }),
    context_length: z.int().nullable(),
    has_batch: z.boolean(),
    has_zdr: z
      .boolean()
      .meta({ description: 'At least one provider keeps nothing at all (03-ai §7.5)' }),
    reasoning: z
      .object({ mandatory: z.boolean(), efforts: z.array(z.string()).nullable() })
      .nullable(),
    expires_on: z.iso.date().nullable(),
    eval_score: evalScoreSchema.nullable().meta({
      description:
        'Only with `task`: the last eval result for that task; null when never evaluated',
    }),
  })
  .meta({ id: 'AiModel' });

export class AiModelListDto extends createZodDto(
  z.object({ models: z.array(aiModelSchema) }).meta({ id: 'AiModelList' }),
) {}

const modelStateSchema = z
  .object({
    model_id: z.string(),
    problem: z
      .enum([
        'unknown_model',
        'model_gone',
        'missing_capability',
        'provider_not_set_up',
        'only_for_speech',
      ])
      .nullable()
      .meta({
        description:
          'Why the task cannot use it now, so it is skipped at run time; null when it can',
      }),
    eval_score: evalScoreSchema
      .nullable()
      .meta({ description: 'Null: not evaluated for this task' }),
  })
  .meta({ id: 'AiModelState' });

export const aiTaskConfigSchema = z
  .object({
    task_key: taskKeySchema,
    requires: z.array(capabilitySchema),
    latency: z.enum(['L0', 'L1', 'L2', 'L3']),
    prompt_version: z.string().meta({ description: 'Read-only' }),
    max_output_tokens: z.int().meta({ description: 'Upper limit of `params.max_tokens`' }),
    defaults: z.object({
      primary: z.string(),
      fallbacks: z.array(z.string()),
      budget_fallback: z.string(),
      params: paramsOutSchema,
    }),
    overridden: z
      .boolean()
      .meta({ description: 'The tenant changed something; "Reset to default" clears it' }),
    primary: z.object({ layer: layerSchema, model: modelStateSchema }),
    fallbacks: z.object({ layer: layerSchema, models: z.array(modelStateSchema) }),
    budget_fallback: z.object({
      layer: layerSchema,
      model: modelStateSchema.nullable().meta({ description: 'Null when it is no model' }),
      without_model: z.enum(WITHOUT_MODEL).nullable(),
    }),
    params: z.object({ layer: layerSchema, value: paramsOutSchema }),
    resolved: z
      .object({
        models: z.array(z.string()),
        budget_fallback: z.string(),
        params: paramsOutSchema,
        enabled: z.boolean(),
        max_cost_usd: z.number(),
        config_hash: z.string(),
      })
      .meta({ description: 'What a call of this task runs with now' }),
    problems: z.array(
      z.object({
        kind: z.enum(['model_skipped', 'default_chain_used', 'default_chain_unchecked']),
        model: z.string().optional(),
        reason: z.string().optional(),
      }),
    ),
  })
  .meta({ id: 'AiTaskConfig' });

export class AiTaskConfigDto extends createZodDto(aiTaskConfigSchema) {}

export class AiConfigDto extends createZodDto(
  z.object({ tasks: z.array(aiTaskConfigSchema) }).meta({ id: 'AiConfig' }),
) {}

export const aiTaskConfigChangeSchema = z
  .strictObject({
    task_key: taskKeySchema,
    primary: modelSchema.nullable().optional(),
    fallbacks: fallbacksSchema
      .nullable()
      .optional()
      .meta({ description: 'At most three, in order' }),
    budget_fallback: budgetFallbackSchema.nullable().optional().meta({
      description: 'A model, or `greedy`, `template` or `pause` (03-ai §1.2)',
    }),
    params: paramsSchema.nullable().optional(),
    confirm_unevaluated: z.boolean().default(false).meta({
      description: 'The owner confirmed a model that has no eval result for this task (F0.9 AC 3)',
    }),
  })
  .meta({
    id: 'AiTaskConfigChange',
    description:
      'Replaces the tenant\'s layer for one task: a missing or null field takes the default again. With only `task_key`, it is "Reset to default".',
  });

export class AiTaskConfigChangeDto extends createZodDto(aiTaskConfigChangeSchema) {}

export const aiSamplesQuerySchema = z
  .strictObject({ task: taskKeySchema })
  .meta({ id: 'AiSamplesQuery' });

export class AiSamplesQueryDto extends createZodDto(aiSamplesQuerySchema) {}

const aiSampleSchema = z
  .object({
    id: z.string(),
    text: z.string().meta({ description: 'The made-up note, as the owner sees it' }),
    source: z.enum(['voice', 'typed']),
  })
  .meta({ id: 'AiSample' });

export class AiSampleListDto extends createZodDto(
  z
    .object({
      samples: z.array(aiSampleSchema).meta({
        description: 'Empty for a task that cannot be tried yet (its prompt does not exist)',
      }),
    })
    .meta({ id: 'AiSampleList' }),
) {}

export const aiTryRequestSchema = z
  .strictObject({
    task_key: taskKeySchema,
    model: modelSchema.meta({ description: 'The model to try; it need not be evaluated' }),
    sample_id: z.string().min(1).max(64),
  })
  .meta({ id: 'AiTryRequest' });

export class AiTryRequestDto extends createZodDto(aiTryRequestSchema) {}

const aiTryRunSchema = z
  .object({
    model: z.string(),
    served_model: z.string().nullable(),
    status: z.enum(['done', 'failed']),
    text: z.string().nullable().meta({
      description: 'One line for the owner: the clean text, or the workspace and the reason',
    }),
    output: z.unknown().meta({ description: "The task's structured answer; null when it failed" }),
    error_code: z
      .string()
      .nullable()
      .meta({ description: 'Such as `E_AI_TIMEOUT` or `E_AI_BAD_ANSWER` when it failed' }),
    cost_usd: z.number().nullable().meta({
      description:
        'What every request of the run cost, repairs and retries included, whether it answered or not',
    }),
    cost_source: z.enum(['provider_reported', 'estimated']).nullable(),
    list_cost_usd: z.number().nullable().meta({
      description:
        "The same requests at the catalog's list price without the cached-input discount, to compare two models fairly",
    }),
    requests: z.int().min(0).meta({ description: 'More than one after a repair or a retry' }),
    latency_ms: z.int().min(0),
    input_tokens: z.int().nullable(),
    output_tokens: z.int().nullable(),
  })
  .meta({ id: 'AiTryRun' });

export class AiTryResultDto extends createZodDto(
  z
    .object({
      task_key: taskKeySchema,
      sample_id: z.string(),
      current: aiTryRunSchema.meta({
        description: "The tenant's current main model, with the tenant's parameters",
      }),
      tried: aiTryRunSchema.meta({ description: 'The model to try, with the same parameters' }),
    })
    .meta({ id: 'AiTryResult' }),
) {}
