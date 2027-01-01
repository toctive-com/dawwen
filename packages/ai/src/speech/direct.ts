// SPDX-License-Identifier: AGPL-3.0-only
// What the direct speech adapters share (03-ai §3.1, T2.1-93): the run of the chain they serve, the key of the tenant,
// the 03-ai §2.1 rules for one request (its time, one quick retry, then the next model of the run), one `ai_usage` row
// per request with the cost the adapter estimates (D-026, §8.2), and the reading of an HTTP failure as an `AiError`,
// which the stage turns into the capture's failure (02-architecture §6.4). Never a word of the key in an error or a row.
import { attributesOf, failSpan, measure, withProviderSpan } from '@dawwen/observability';
import {
  cancelled,
  type Deadline,
  isPrivate,
  MAX_JITTER_MS,
  pause,
  timeoutOf,
  toAiError,
  TRANSIENT,
} from '../client/call.js';
import { AiError, type AiErrorCode, isFinal } from '../client/errors.js';
import { directProvider } from '../registry/override.js';
import { newUsageId, type UsageLog } from '../usage/usage.js';
import type { ReadAudio } from './hints.js';
import type { SpeechProviderId } from './providers.js';
import type { SpeechKey, SpeechKeys } from './setup.js';
import type { SttCall } from './stt.js';

/** What every direct adapter is built with. Tests give fakes for all of it: never a real provider. */
export interface DirectSttOptions {
  /** The key of the tenant, from `tenant_secrets` (`createSpeechKeys`). */
  keys: SpeechKeys;
  /** Where each request is recorded (`ai_usage`, and the month's spend). */
  log: Pick<UsageLog, 'record'>;
  /** Default: the global fetch, through the egress proxy in production. */
  fetch?: typeof globalThis.fetch | undefined;
  /** Reads an `AudioRef` given by object key. Without it, only audio given as bytes can be sent. */
  readAudio?: ReadAudio | undefined;
  now?: (() => number) | undefined;
  random?: (() => number) | undefined;
  /** Waits between polls of an asynchronous job; tests make it instant. */
  sleep?: ((ms: number, signal: AbortSignal) => Promise<void>) | undefined;
}

/** The models of the chain that this adapter serves, as `provider:model` ids, in order. */
export function directRun(
  provider: SpeechProviderId,
  call: Pick<SttCall, 'task' | 'models'>,
): readonly string[] {
  const ours = (model: string) => directProvider(model) === provider;
  const run = call.models ?? call.task.models;
  if (run.length === 0 || !run.every(ours) || !run.every((m) => call.task.models.includes(m))) {
    throw new Error(
      call.models === undefined
        ? `${provider}: the chain has models of other adapters; pass this run's models`
        : `${provider}: the run [${call.models.join(', ')}] is not ${provider} models of ${call.task.key}`,
    );
  }
  return run;
}

/** `azure:ar-EG` → `ar-EG`. */
export const modelName = (id: string) => id.slice(id.indexOf(':') + 1);

/** List price × audio length. Providers bill the audio sent, by the second (D-026 counts it, §8.2). */
export const estimatedCost = (audioSeconds: number, usdPerHour: number) =>
  Math.round((audioSeconds / 3600) * usdPerHour * 1e8) / 1e8;

const BY_STATUS: Record<number, AiErrorCode> = {
  400: 'E_AI_BAD_REQUEST',
  401: 'E_AI_AUTH',
  402: 'E_AI_NO_CREDIT',
  403: 'E_AI_AUTH',
  404: 'E_AI_NO_PROVIDER',
  408: 'E_AI_TIMEOUT',
  413: 'E_AI_TOO_LONG',
  415: 'E_AI_BAD_REQUEST',
  422: 'E_AI_BAD_REQUEST',
  429: 'E_AI_RATE_LIMITED',
  504: 'E_AI_TIMEOUT',
};

/**
 * A failed HTTP answer of a direct provider. `code` is what the provider's body said, when the adapter recognised it;
 * the message names only the provider and the status, never what the body said (it may repeat the request).
 */
export function httpFailure(
  provider: SpeechProviderId,
  status: number,
  retryAfter: string | null,
  code?: AiErrorCode,
): AiError {
  const seconds = Number(retryAfter ?? Number.NaN);
  return new AiError(
    code ?? BY_STATUS[status] ?? (status < 500 ? 'E_AI_BAD_REQUEST' : 'E_AI_UNAVAILABLE'),
    `${provider} answered ${String(status)}`,
    { retryAfterMs: seconds >= 0 ? seconds * 1000 : undefined },
  );
}

/** The key of the tenant, or `E_AI_NO_PROVIDER` so the stage moves on to the next adapter of the chain. */
export async function keyOf(
  keys: SpeechKeys,
  provider: SpeechProviderId,
  tenantId: string,
): Promise<SpeechKey> {
  const key = await keys(tenantId, provider);
  if (!key) throw new AiError('E_AI_NO_PROVIDER', `${provider} is not set up in this tenant`);
  return key;
}

/**
 * Third-party audio only to a route that keeps nothing (D-027, 03-ai §7.5): the chain walker skips such adapters, and
 * the adapter refuses as well, so a wrong chain can never send it.
 */
export function assertPrivacy(provider: SpeechProviderId, zdr: boolean, call: SttCall): void {
  if (isPrivate(call) && !zdr) {
    throw new AiError(
      'E_AI_NO_PROVIDER',
      `${provider} keeps audio on this route, so it may not receive it`,
    );
  }
}

export interface Attempt<T> {
  value: T;
  /** The audio the provider transcribed: from its answer when it says, else the length of the request. */
  audioSeconds?: number | undefined;
}

export interface Walk {
  provider: SpeechProviderId;
  call: SttCall;
  run: readonly string[];
  audioSeconds: number;
  zdr: boolean;
  /** USD per hour of audio, for the estimate of a request that succeeded. */
  usdPerHour: number;
  signal: AbortSignal;
  options: DirectSttOptions;
}

/**
 * Sends the request to each model of the run in turn (03-ai §2.1 rule 2): a transient failure is tried once more at
 * once, after ≤ 300 ms jitter, and then the next model; a key, credit or cancel failure ends the walk, because every
 * model of the run shares the key. Writes one `ai_usage` row per request, whatever happens.
 */
export async function walkRun<T>(
  walk: Walk,
  send: (model: string, signal: AbortSignal, timeoutMs: number) => Promise<Attempt<T>>,
): Promise<{ value: T; model: string; costUsd: number; audioSeconds: number }> {
  const { call, run, signal, options } = walk;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  let retried = false;
  for (let index = 0; ;) {
    if (signal.aborted) throw cancelled();
    const model = run[index];
    if (!model) throw new Error(`${call.task.key}: the run ended without an answer`);
    const sent = await attempt(walk, model, now, send);
    if ('value' in sent) return { ...sent, model };
    const { error } = sent;
    if (!retried && TRANSIENT.has(error.code)) {
      retried = true;
      const jitter = Math.floor(random() * MAX_JITTER_MS);
      if (jitter > 0) await pause(jitter, signal);
      continue;
    }
    index += 1;
    if (isFinal(error) || index === run.length) throw error;
  }
}

/** One request to one model, with its own time, span, metric and usage row. */
function attempt<T>(
  walk: Walk,
  model: string,
  now: () => number,
  send: (model: string, signal: AbortSignal, timeoutMs: number) => Promise<Attempt<T>>,
): Promise<{ value: T; costUsd: number; audioSeconds: number } | { error: AiError }> {
  const { call, signal } = walk;
  return inSpan(walk, model, async (done) => {
    const timeoutMs = timeoutOf(call.task, call.deadline satisfies Deadline | undefined, now());
    const late = AbortSignal.timeout(timeoutMs);
    let result: Attempt<T> | undefined;
    let failure: AiError | undefined;
    try {
      result = await send(model, AbortSignal.any([signal, late]), timeoutMs);
    } catch (error) {
      failure = toAiError(error, signal, late);
    }
    // The row is written after the request, outside its try: a failed write must neither look like a failed request
    // (a second row, and the audio paid for again) nor be retried (as in `client/transcription.ts`).
    if (!result || failure) {
      const error = failure ?? new AiError('E_AI_BAD_ANSWER', `${walk.provider} gave no answer`);
      await done({ timeoutMs, audioSeconds: walk.audioSeconds, failure: error });
      return { error };
    }
    const audioSeconds = result.audioSeconds ?? walk.audioSeconds;
    const costUsd = await done({ timeoutMs, audioSeconds });
    return { value: result.value, costUsd, audioSeconds };
  });
}

export interface Outcome {
  /** The time the request was given. */
  timeoutMs: number;
  audioSeconds: number;
  failure?: AiError | undefined;
}

/**
 * Runs one request to `model` in a provider span. `done` ends it: it writes the metric and the one `ai_usage` row of the
 * request, and gives the estimated cost (0 for a failure, which providers do not bill).
 */
export function inSpan<T>(
  walk: Pick<Walk, 'provider' | 'call' | 'zdr' | 'usdPerHour' | 'options'>,
  model: string,
  work: (done: (outcome: Outcome) => Promise<number>) => Promise<T>,
): Promise<T> {
  const { provider, call, zdr, usdPerHour, options } = walk;
  const { task, tenantId, userId } = call;
  const span = { provider, task_key: task.key, tenant_id: tenantId, user_id: userId };
  return withProviderSpan(span, (trace) => {
    const began = performance.now();
    const done = async ({ timeoutMs, audioSeconds, failure }: Outcome) => {
      const costUsd = failure ? null : estimatedCost(audioSeconds, usdPerHour);
      if (failure) failSpan(trace, failure);
      const depth = task.models.indexOf(model);
      trace.setAttributes(
        attributesOf({ model_id: model, fallback_depth: depth, cost_usd: costUsd ?? undefined }),
      );
      const status = !failure ? 'done' : failure.code === 'E_AI_CANCELLED' ? 'cancelled' : 'failed';
      const latencyMs = Math.round(performance.now() - began);
      if (status !== 'cancelled') {
        measure.aiCall({
          task_key: task.key,
          model_id: model,
          outcome: status,
          seconds: latencyMs / 1000,
        });
      }
      await options.log.record({
        id: newUsageId(),
        tenantId,
        userId: userId ?? null,
        subject: call.subject ?? null,
        task,
        inputTokens: null,
        cachedTokens: null,
        cacheWriteTokens: null,
        outputTokens: null,
        reasoningTokens: null,
        // No direct provider reports the price in its answer: list price × audio (T2.1-93).
        costUsd,
        costSource: costUsd === null ? null : 'estimated',
        audioSeconds,
        chars: null,
        servedModel: failure ? null : model,
        servedProvider: failure ? null : provider,
        generationId: null,
        fallbackDepth: depth,
        latencyMs,
        ttftMs: null,
        deadlineMs: timeoutMs,
        hedged: false,
        zdr,
        thirdParty: call.thirdParty,
        escalation: null,
        status,
        errorCode: failure?.code ?? null,
      });
      return costUsd ?? 0;
    };
    return work(done);
  });
}

/** Reads a JSON body; `undefined` when it is not JSON. */
export async function jsonOf(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Waits, and fails with the reason of the signal when it ends first. */
export const sleepFor = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason as Error);
      return;
    }
    const done = () => {
      signal.removeEventListener('abort', stop);
      resolve();
    };
    const timer = globalThis.setTimeout(done, ms);
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason as Error);
    };
    signal.addEventListener('abort', stop, { once: true });
  });
