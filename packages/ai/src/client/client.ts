// SPDX-License-Identifier: AGPL-3.0-only
// Asks the models of a task until one gives a usable answer, and records every request (03-ai §1.5, §5.3).
import { setTimeout } from 'node:timers/promises';
import { attributesOf, failSpan, measure, withProviderSpan } from '@dawwen/observability';
import { z } from 'zod';
import { TASKS } from '../registry/defaults.js';
import type { ResolvedTask } from '../registry/resolve.js';
import type { Catalog } from '../registry/types.js';
import {
  type CallUsage,
  newUsageId,
  priceOf,
  type UsageLog,
  type UsageSubject,
} from '../usage/usage.js';
import { AiError, type AiErrorCode, isFinal } from './errors.js';
import type { Hedging } from './hedging.js';
import {
  type AssistantMessage,
  type Leg,
  legsOf,
  type Message,
  requestBody,
  sessionId,
  type Tool,
} from './request.js';
import { type Answer, emptyAnswer, readAnswer, tryJson } from './response.js';
import { acceptsUnions, countUnions, strictSchema } from './schema.js';

const API = 'https://openrouter.ai/api/v1';

export interface ClientOptions {
  apiKey: string;
  catalog: () => Catalog;
  log: UsageLog;
  /** A cost that could not be recorded. The call itself goes on. */
  onError: (error: unknown) => void;
  fetch?: typeof globalThis.fetch;
  /** How long to wait before each try to read the cost of a call that broke off. */
  costDelaysMs?: readonly number[];
  /** Second requests when the first is slow, for the tasks that allow them (03-ai §2.1 rule 3). None without it. */
  hedging?: Hedging | undefined;
  /** Milliseconds since 1970, for deadlines. */
  now?: () => number;
  /** From 0 to below 1: the wait before a retry. */
  random?: () => number;
}

export interface ChatRequest<T = undefined> {
  task: ResolvedTask;
  tenantId: string;
  /** Who started it; nobody for a job. */
  userId?: string | undefined;
  subject?: UsageSubject | undefined;
  messages: readonly Message[];
  /**
   * Whether the messages have content of other people, or sensitive facts. Then only providers that keep nothing get
   * them (03-ai §7.5).
   */
  thirdParty: boolean;
  /** The tenant wants that for everything. */
  strictPrivacy?: boolean | undefined;
  /** The form of the answer. */
  output?: { name: string; schema: z.ZodType<T> };
  tools?: readonly Tool[];
  /** The turn that ends a review with its result. */
  commit?: boolean;
  /** Calls that begin the same, such as a conversation. The default is the task. */
  session?: string;
  signal?: AbortSignal | undefined;
  /** Makes it a stream. Once text has arrived, no other model is asked. */
  onText?: ((text: string) => void) | undefined;
  /** The task that this one took over from, and the rule (03-ai §5.8). */
  escalation?: { from: string; rule: number } | undefined;
  /**
   * When the stage must be done (ms since 1970), and the time the stages after it need (03-ai §2.1 rule 1). Each request
   * gets what is left, at most the timeout of the task. With less than a second left, it gets the full timeout: the
   * work goes on, only late.
   */
  deadline?: { at: number; reserveMs?: number | undefined } | undefined;
  /** The length of the audio that the messages carry, for `ai_usage.audio_seconds` (F2.1). */
  audioSeconds?: number | undefined;
}

export interface ChatAnswer<T = undefined> {
  /** To continue the conversation. */
  message: AssistantMessage;
  output: T;
  toolCalls: { id: string; name: string; input: unknown }[];
  /** `cut_off`: the limit of tokens was reached. An answer with a schema fails instead. */
  end: 'stop' | 'tool_calls' | 'cut_off';
  model: string;
  usage: CallUsage;
  /** The deadline had passed when the answer came. */
  slow: boolean;
}

export interface AiClient {
  chat: <T = undefined>(request: ChatRequest<T>) => Promise<ChatAnswer<T>>;
}

export function createAiClient(options: ClientOptions): AiClient {
  const {
    apiKey,
    catalog,
    log,
    onError,
    costDelaysMs = [2000, 10_000, 60_000],
    now = Date.now,
    random = Math.random,
  } = options;
  const fetch = options.fetch ?? globalThis.fetch;
  const headers = { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' };

  async function chat<T>(request: ChatRequest<T>): Promise<ChatAnswer<T>> {
    const { task, output } = request;
    const params = (request.commit ? task.commitParams : undefined) ?? task.params;
    const schema = output && { name: output.name, schema: strictSchema(output.schema) };
    let emitted = false;
    const onText =
      request.onText &&
      ((text: string) => {
        emitted = true;
        request.onText?.(text);
      });
    const ask = (
      leg: Leg,
      messages: readonly Message[],
      signal: AbortSignal | undefined,
      hedged: boolean,
    ) =>
      send({ ...request, messages, onText, signal }, leg, hedged, (stream) =>
        requestBody({
          task,
          params,
          leg,
          messages,
          tools: request.tools,
          output: schema,
          stream,
          zdr: isPrivate(request),
          sessionId: sessionId(request.tenantId, request.session ?? task.key),
        }),
      );

    /** The first leg of `models`; once more with the advice, when the answer does not fit the schema. */
    const attempt = async (
      models: readonly string[],
      signal: AbortSignal | undefined,
      hedged: boolean,
    ): Promise<Outcome<T>> => {
      const [leg] = legsOf(models, params, catalog());
      if (!leg) throw new Error(`${task.key} has no models`);
      const sent = await ask(leg, request.messages, signal, hedged);
      if ('value' in sent.result) return sent.result;
      let { error } = sent.result;
      const { repair } = sent.result;
      if (repair !== undefined && !emitted && !signal?.aborted) {
        const again = await ask(
          { ...leg, models: [sent.model] },
          [
            ...request.messages,
            { role: 'assistant', content: sent.answer.text },
            { role: 'user', content: repair },
          ],
          signal,
          hedged,
        );
        if ('value' in again.result) return again.result;
        ({ error } = again.result);
      }
      // After the model that failed. When it was too slow, OpenRouter has not tried the ones after it.
      const next = sent.answer.rejected ? leg.models.length : leg.models.indexOf(sent.model) + 1;
      return { error, next };
    };

    /**
     * The first leg, and when it has not answered by the p90 of its model, a second request that begins at the next
     * model (03-ai §2.1 rule 3). The first answer that fits wins; the other request is stopped, and its row gets the
     * cost that OpenRouter reports later.
     */
    const race = async (models: readonly string[], hedging: Hedging): Promise<Outcome<T>> => {
      const delay = hedging.delayMs(task.key, models[0] ?? '');
      if (delay === undefined) return attempt(models, request.signal, false);
      const stops = [new AbortController(), new AbortController()];
      const signalOf = (index: number) => {
        const own = stops[index]?.signal;
        return own && request.signal ? AbortSignal.any([own, request.signal]) : own;
      };
      const first = attempt(models, signalOf(0), false);
      let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
      const due = new Promise<'due'>((resolve) => {
        timer = globalThis.setTimeout(() => {
          resolve('due');
        }, delay);
      });
      try {
        const early = await Promise.race([first, due]);
        if (early !== 'due') return early;
      } finally {
        clearTimeout(timer);
      }
      if (request.signal?.aborted) return first;
      if (!hedging.claim(task.key)) {
        measure.aiHedge({ task_key: task.key, code: 'capped' });
        return first;
      }
      measure.aiHedge({ task_key: task.key, code: 'sent' });
      const runs = [first, attempt(models.slice(1), signalOf(1), true)].map((run, index) =>
        run.then((outcome) => ({ outcome, index })),
      );
      // The one that loses may still fail after the race is decided.
      for (const run of runs) run.catch(() => undefined);
      const failures: { error: AiError; next: number }[] = [];
      let pending = runs;
      while (pending.length > 0) {
        const { outcome, index } = await Promise.race(pending);
        pending = pending.filter((run) => run !== runs[index]);
        if ('value' in outcome) {
          stops[1 - index]?.abort();
          if (index === 1) measure.aiHedge({ task_key: task.key, code: 'won' });
          return outcome;
        }
        failures[index] = outcome;
      }
      const second = failures[1] ?? { error: cancelled(), next: 0 };
      return { error: second.error, next: second.next + 1, hedged: true };
    };

    const strict = request.tools?.filter((tool) => tool.function.strict);
    const unions = countUnions([schema?.schema, strict?.map((tool) => tool.function.parameters)]);
    let models = task.models.filter((model) => acceptsUnions(model, unions));
    if (models.length === 0 && task.models.length > 0) {
      throw new Error(
        `${task.key}: ${String(unions)} fields have more than one type, over the limit`,
      );
    }
    const hedging = TASKS[task.key].hedge && !request.onText ? options.hedging : undefined;
    hedging?.call(task.key);
    let retried = false;
    let hedged = false;
    for (;;) {
      if (request.signal?.aborted) throw cancelled();
      const outcome: Outcome<T> =
        hedging && !hedged && models.length > 1
          ? await race(models, hedging)
          : await attempt(models, request.signal, false);
      if ('value' in outcome) {
        const { deadline } = request;
        return { ...outcome.value, slow: deadline !== undefined && now() > deadline.at };
      }
      const { error } = outcome;
      hedged ||= outcome.hedged === true;
      // Once, at once, and then the next model (03-ai §2.1 rule 2). After a second request, the next model.
      if (!retried && !outcome.hedged && !emitted && TRANSIENT.has(error.code)) {
        retried = true;
        const jitter = Math.floor(random() * MAX_JITTER_MS);
        if (jitter > 0) await pause(jitter, request.signal);
        continue;
      }
      models = models.slice(outcome.next);
      if (isFinal(error) || emitted || models.length === 0) throw error;
    }
  }

  /** One request. Writes one row, whatever happens. */
  function send<T>(
    request: ChatRequest<T>,
    leg: Leg,
    hedged: boolean,
    body: (stream: boolean) => object,
  ): Promise<Sent<T>> {
    const { task, tenantId, userId, onText } = request;
    const span = {
      provider: 'openrouter',
      task_key: task.key,
      tenant_id: tenantId,
      user_id: userId,
    };
    return withProviderSpan(span, async (trace) => {
      const answer = emptyAnswer();
      const began = performance.now();
      const since = () => Math.round(performance.now() - began);
      let ttftMs: number | null = null;
      let failure: AiError | undefined;

      // For a stream: the time until the first piece, and then between two pieces.
      const late = new AbortController();
      const timeoutMs = timeoutOf(task, request.deadline);
      const timer = globalThis.setTimeout(() => {
        late.abort();
      }, timeoutMs);
      try {
        const response = await fetch(`${API}/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body(onText !== undefined)),
          signal: AbortSignal.any([late.signal, ...(request.signal ? [request.signal] : [])]),
        });
        await readAnswer(response, answer, {
          onProgress: () => timer.refresh(),
          onText:
            onText &&
            ((text) => {
              ttftMs ??= since();
              onText(text);
            }),
        });
      } catch (error) {
        failure = toAiError(error, request.signal, late.signal);
      } finally {
        clearTimeout(timer);
      }

      const served = servedModel(answer.model, leg.models);
      const usage = usageOf(answer, catalog().get(served));
      const result: Accepted<T> = failure
        ? { error: failure }
        : accept({ answer, model: served, usage }, request.output);
      const error = 'error' in result ? result.error : undefined;
      if (error) failSpan(trace, error);
      const depth = task.models.indexOf(answer.model === null ? (leg.models[0] ?? '') : served);
      trace.setAttributes(
        attributesOf({
          model_id: served,
          fallback_depth: depth,
          input_tokens: usage.inputTokens ?? undefined,
          output_tokens: usage.outputTokens ?? undefined,
          cost_usd: usage.costUsd ?? undefined,
        }),
      );
      const status = !error ? 'done' : error.code === 'E_AI_CANCELLED' ? 'cancelled' : 'failed';
      const latencyMs = since();
      if (status !== 'cancelled') {
        measure.aiCall({
          task_key: task.key,
          model_id: served,
          outcome: status,
          seconds: latencyMs / 1000,
        });
      }
      if (status === 'done' && TASKS[task.key].hedge) {
        options.hedging?.observe(task.key, served, latencyMs);
      }
      const id = newUsageId();
      const stored = log
        .record({
          id,
          tenantId,
          userId: userId ?? null,
          subject: request.subject ?? null,
          task,
          ...usage,
          audioSeconds: request.audioSeconds ?? null,
          servedModel: answer.model,
          servedProvider: answer.provider,
          generationId: answer.generationId,
          fallbackDepth: depth,
          latencyMs,
          ttftMs,
          deadlineMs: timeoutMs,
          hedged,
          zdr: isPrivate(request),
          thirdParty: request.thirdParty,
          escalation: request.escalation ?? null,
          status,
          errorCode: error?.code ?? null,
        })
        .then(
          () => true,
          (error: unknown) => {
            onError(error);
            return false;
          },
        );
      if (usage.costUsd === null && answer.generationId !== null) {
        void completeLater(stored, tenantId, id, answer.generationId);
      }
      await stored;
      return { answer, model: served, result };
    });
  }

  /** A call that broke off has no usage in its answer. OpenRouter knows the cost a little later. */
  async function completeLater(
    stored: Promise<boolean>,
    tenantId: string,
    id: string,
    generationId: string,
  ): Promise<void> {
    try {
      if (!(await stored)) return;
      for (const delay of costDelaysMs) {
        // Without keeping the process alive: the daily comparison finds what is still missing (T0.8-08).
        await setTimeout(delay, undefined, { ref: false });
        const usage = await readGeneration(generationId);
        if (usage) {
          await log.complete(tenantId, id, usage);
          return;
        }
      }
    } catch (error) {
      onError(error);
    }
  }

  async function readGeneration(id: string) {
    try {
      const response = await fetch(`${API}/generation?id=${encodeURIComponent(id)}`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return undefined;
      return generationSchema.safeParse(tryJson(await response.text())).data;
    } catch {
      return undefined;
    }
  }

  /** The time a request gets: the timeout of its task, or what is left before the deadline (03-ai §2.1 rule 1). */
  function timeoutOf(task: ResolvedTask, deadline: ChatRequest['deadline']): number {
    if (!deadline) return task.timeoutMs;
    const left = deadline.at - now() - (deadline.reserveMs ?? 0);
    return left >= MIN_CALL_MS ? Math.min(task.timeoutMs, left) : task.timeoutMs;
  }

  return { chat };
}

/** Errors that may not happen again a moment later (03-ai §2.1 rule 2, §8.6). */
const TRANSIENT = new Set<AiErrorCode>(['E_AI_TIMEOUT', 'E_AI_NETWORK', 'E_AI_UNAVAILABLE']);
const MAX_JITTER_MS = 300;
/** Less than this before the deadline: no model answers in time, so the request gets the full timeout. */
const MIN_CALL_MS = 1000;

/** Waits, or less when the caller stops. */
const pause = (ms: number, signal: AbortSignal | undefined) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = globalThis.setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });

const isPrivate = ({
  thirdParty,
  strictPrivacy = false,
}: Pick<ChatRequest, 'thirdParty' | 'strictPrivacy'>) => thirdParty || strictPrivacy;

interface Sent<T> {
  answer: Answer;
  /** One of the models of the task: the one that answered, or else the first that was asked. */
  model: string;
  result: Accepted<T>;
}

/** What one model or two that raced gave. `next`: where the chain goes on after a failure. */
type Outcome<T> = { value: ChatAnswer<T> } | { error: AiError; next: number; hedged?: boolean };

type Accepted<T> =
  | { value: ChatAnswer<T> }
  /** `repair`: what to tell the model, so it can correct its answer. */
  | { error: AiError; repair?: string };

function accept<T>(
  { answer, model, usage }: { answer: Answer; model: string; usage: CallUsage },
  output: ChatRequest<T>['output'],
): Accepted<T> {
  const { text, finishReason } = answer;
  const reject = (code: AiError['code'], detail: string) => ({ error: new AiError(code, detail) });
  const toolCalls = answer.toolCalls.map(({ id, function: { name, arguments: input } }) => ({
    id,
    name,
    // A tool without fields may come without arguments.
    input: input === '' ? {} : tryJson(input),
  }));
  const cutOff = finishReason === 'length';
  if (finishReason === 'content_filter' || (answer.refused && !text)) {
    return reject('E_AI_REFUSED', 'the model declined');
  }
  if (cutOff && (output || toolCalls.length > 0 || !text)) {
    return reject('E_AI_CUT_OFF', 'the answer reached the limit of tokens');
  }
  if (toolCalls.some(({ input }) => input === undefined)) {
    return reject('E_AI_BAD_ANSWER', 'the input of a tool is not JSON');
  }
  if (!text && toolCalls.length === 0) return reject('E_AI_BAD_ANSWER', 'the answer is empty');

  let value = undefined as T;
  // With a call of a tool, the result comes in a later turn.
  if (output && toolCalls.length === 0) {
    const parsed = output.schema.safeParse(tryJson(text));
    if (!parsed.success) {
      return {
        ...reject('E_AI_BAD_ANSWER', 'the answer does not fit the schema'),
        repair: `Your answer does not fit the schema:\n${z.prettifyError(parsed.error)}\nAnswer again with the corrected JSON only.`,
      };
    }
    value = parsed.data;
  }
  return {
    value: {
      message: {
        role: 'assistant',
        content: text || null,
        ...(toolCalls.length > 0 && { tool_calls: answer.toolCalls }),
        ...(answer.reasoningDetails.length > 0 && { reasoning_details: answer.reasoningDetails }),
      },
      output: value,
      toolCalls,
      end: cutOff ? 'cut_off' : toolCalls.length > 0 ? 'tool_calls' : 'stop',
      model,
      usage,
      slow: false,
    },
  };
}

/** The answer may name a dated version, such as `openai/gpt-6-luna-2026-11-02`. */
function servedModel(served: string | null, models: readonly string[]): string {
  const known =
    served === null
      ? undefined
      : models
          .filter(
            (model) =>
              served === model || served.startsWith(`${model}-`) || served.startsWith(`${model}:`),
          )
          .sort((a, b) => b.length - a.length)[0];
  return known ?? models[0] ?? '';
}

function usageOf({ usage }: Answer, model: Parameters<typeof priceOf>[0]): CallUsage {
  const inputTokens = usage?.prompt_tokens ?? null;
  const outputTokens = usage?.completion_tokens ?? null;
  const estimate = usage ? priceOf(model, usage.prompt_tokens, usage.completion_tokens) : null;
  return {
    inputTokens,
    cachedTokens: usage?.prompt_tokens_details?.cached_tokens ?? null,
    cacheWriteTokens: usage?.prompt_tokens_details?.cache_write_tokens ?? null,
    outputTokens,
    reasoningTokens: usage?.completion_tokens_details?.reasoning_tokens ?? null,
    costUsd: usage?.cost ?? estimate,
    costSource:
      typeof usage?.cost === 'number'
        ? 'provider_reported'
        : estimate === null
          ? null
          : 'estimated',
  };
}

const cancelled = () => new AiError('E_AI_CANCELLED', 'the caller stopped it');

function toAiError(error: unknown, caller: AbortSignal | undefined, late: AbortSignal): AiError {
  if (error instanceof AiError) return error;
  if (caller?.aborted) return cancelled();
  if (late.aborted) return new AiError('E_AI_TIMEOUT', 'no answer in time');
  return new AiError('E_AI_NETWORK', 'the connection failed', { cause: error });
}

const generationSchema = z
  .object({
    data: z.object({
      total_cost: z.number(),
      provider_name: z.string().nullish(),
      model: z.string().nullish(),
      native_tokens_prompt: z.number().nullish(),
      native_tokens_cached: z.number().nullish(),
      native_tokens_completion: z.number().nullish(),
      native_tokens_reasoning: z.number().nullish(),
    }),
  })
  .transform(({ data }) => ({
    servedModel: data.model ?? null,
    servedProvider: data.provider_name ?? null,
    inputTokens: data.native_tokens_prompt ?? null,
    cachedTokens: data.native_tokens_cached ?? null,
    outputTokens: data.native_tokens_completion ?? null,
    reasoningTokens: data.native_tokens_reasoning ?? null,
    costUsd: data.total_cost,
  }));
