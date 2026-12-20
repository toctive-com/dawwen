// SPDX-License-Identifier: AGPL-3.0-only
// What a layer above the defaults may change (03-ai §1.3). Privacy is not among it: only code decides that (§7.5).
import { z } from 'zod';
import { REASONING, WITHOUT_MODEL } from './types.js';

/** Providers of speech that are used directly. Their models are written as `azure:ar-EG`. */
const MODEL = /^(?:[a-z][a-z0-9-]*:)?[A-Za-z0-9][\w.-]*(?:\/[\w.:-]+)?$/;

export const modelSchema = z
  .string()
  .regex(MODEL, 'must be a model, such as "google/gemini-3.8-flash"')
  // The same model in both ways of writing it.
  .transform((model) => model.replace(/^openrouter:/, ''));

/** The provider of a model that does not go through OpenRouter. */
export const directProvider = (model: string) => /^([a-z0-9-]+):/.exec(model)?.[1];

export const fallbacksSchema = z.array(modelSchema).max(3);
export const budgetFallbackSchema = z.union([z.enum(WITHOUT_MODEL), modelSchema]);

export const paramsSchema = z.strictObject({
  reasoning: z.enum(REASONING).optional(),
  temperature: z.number().min(0).max(2).optional(),
  // The cost limit of the call still holds.
  max_tokens: z.int().positive().max(128_000).optional(),
});

/** Which providers of OpenRouter may serve the calls, and in which order. */
export const routingSchema = z.strictObject({
  order: z.array(z.string()).optional(),
  only: z.array(z.string()).optional(),
  ignore: z.array(z.string()).optional(),
  sort: z.enum(['price', 'latency', 'throughput']).optional(),
});
export type Routing = z.infer<typeof routingSchema>;

/** A missing field keeps the value of the layer below. */
export const overrideSchema = z.strictObject({
  primary: modelSchema.optional(),
  fallbacks: fallbacksSchema.optional(),
  budgetFallback: budgetFallbackSchema.optional(),
  params: paramsSchema.optional(),
  routing: routingSchema.optional(),
  promptVersion: z.string().min(1).optional(),
  maxCostUsd: z.number().positive().optional(),
  enabled: z.boolean().optional(),
});
export type Override = z.infer<typeof overrideSchema>;
