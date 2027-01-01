// SPDX-License-Identifier: AGPL-3.0-only
// What is recorded of every request to a model (02-architecture §2.11). Never what was asked or answered.
import { randomBytes } from 'node:crypto';
import {
  type AiCallStatus,
  type AiCostSource,
  type AiSubject,
  createIdGenerator,
} from '@dawwen/core';
import type { ResolvedTask } from '../registry/resolve.js';
import type { CatalogModel } from '../registry/types.js';

/** Null: not known. */
export interface CallUsage {
  inputTokens: number | null;
  /** Part of the input: read from the cache, and written to it. */
  cachedTokens: number | null;
  cacheWriteTokens: number | null;
  outputTokens: number | null;
  /** Part of the output. */
  reasoningTokens: number | null;
  costUsd: number | null;
  costSource: AiCostSource | null;
}

export interface UsageSubject {
  type: AiSubject;
  id: string;
}

export interface UsageRecord extends CallUsage {
  id: string;
  tenantId: string;
  userId: string | null;
  subject: UsageSubject | null;
  task: ResolvedTask;
  /** The audio that the request carried; null without audio. */
  audioSeconds: number | null;
  /** The characters read aloud (`tts.speak`); null for every other task. */
  chars: number | null;
  servedModel: string | null;
  servedProvider: string | null;
  generationId: string | null;
  fallbackDepth: number;
  latencyMs: number;
  ttftMs: number | null;
  /** The time the request was given: the timeout of the task, or less when the stage must end sooner. */
  deadlineMs: number;
  /** The second request, sent because the first was slow (03-ai §2.1 rule 3). */
  hedged: boolean;
  zdr: boolean;
  thirdParty: boolean;
  escalation: { from: string; rule: number } | null;
  status: AiCallStatus;
  errorCode: string | null;
}

/** What the provider says later about a call that broke off. */
export interface LateUsage extends Omit<CallUsage, 'cacheWriteTokens' | 'costUsd' | 'costSource'> {
  servedModel: string | null;
  servedProvider: string | null;
  costUsd: number;
}

export interface UsageLog {
  record: (call: UsageRecord) => Promise<void>;
  complete: (tenantId: string, id: string, usage: LateUsage) => Promise<void>;
}

export const newUsageId = createIdGenerator({ now: Date.now, randomBytes });

/** From the prices of the catalog, when the provider does not say what a call cost. */
export function priceOf(
  model: Pick<CatalogModel, 'price'> | undefined,
  inputTokens: number,
  outputTokens: number,
): number | null {
  const [input, output] = [Number(model?.price['prompt']), Number(model?.price['completion'])];
  const cost = input * inputTokens + output * outputTokens;
  return Number.isFinite(cost) ? cost : null;
}
