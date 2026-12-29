// SPDX-License-Identifier: AGPL-3.0-only
// What the registry knows about a task and a model (03-ai §1).
import type { AiModelKind, AiModelPath } from '@dawwen/core';

/** What a model can do beyond answering with text. `long_ctx`: at least 500,000 tokens. `temperature`: accepts one. */
export const CAPABILITIES = [
  'tools',
  'structured',
  'audio_in',
  'image_in',
  'audio_out',
  'embeddings',
  'long_ctx',
  'temperature',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export interface CatalogModel {
  id: string;
  kind: AiModelKind;
  path: AiModelPath;
  capabilities: readonly Capability[];
  /** As OpenRouter gives it: USD per token as text. For speech the unit differs per model. */
  price: Readonly<Record<string, unknown>>;
  /** Null: the model does not reason. `efforts`: the levels it accepts; null for all, empty when it has no levels. */
  reasoning: { mandatory: boolean; efforts: string[] | null } | null;
  contextLength: number | null;
  /** The sizes of vector that an embedding model is known to give. */
  dims: readonly number[] | null;
  hasBatch: boolean;
  /** At least one provider keeps nothing at all, also not for safety checks (§7.5). */
  hasZdr: boolean;
  /** The last day (`YYYY-MM-DD`), when its end is announced. */
  expiresOn: string | null;
  /** The model is missing from OpenRouter's list. */
  deprecated: boolean;
}

/** By id. */
export type Catalog = ReadonlyMap<string, CatalogModel>;

/** Instead of a model: plain code, a fixed text, or wait for the next month (§1.2). */
export const WITHOUT_MODEL = ['greedy', 'template', 'pause'] as const;
export type WithoutModel = (typeof WITHOUT_MODEL)[number];

export const REASONING = ['off', 'minimal', 'low', 'medium', 'high'] as const;
export type Reasoning = (typeof REASONING)[number];

export interface Params {
  reasoning: Reasoning;
  temperature?: number | undefined;
  /** Instead of the limit of the task. */
  max_tokens?: number | undefined;
}

export interface TaskDef {
  /** What every model of the chain must be able to do. */
  requires: readonly Capability[];
  /** L0: somebody waits for the first word. L1: a step of the pipeline. L2: in the background. L3: within a day. */
  latency: 'L0' | 'L1' | 'L2' | 'L3';
  promptVersion: string;
  /** Per call. */
  budget: { maxInputTokens: number; maxOutputTokens: number; maxCostUsd: number };
  chain: {
    primary: string;
    /** At most three. */
    fallbacks: readonly string[];
    /** When the budget of the month is used up, or a call would cost more than its limit. */
    budgetFallback: string;
  };
  params: Params;
  /** For the turn that ends a review with its result (§8.6). */
  commitParams?: Params;
  timeoutMs: number;
  /** A step of the pipeline that sends a second request when the first is slow (§2.1 rule 3). */
  hedge?: true;
  /** May wait for the Batch API, which costs half. */
  batchable: boolean;
  /** Reads what other people wrote or said, so it never gets tools (§7.3). */
  untrustedInput: boolean;
}
