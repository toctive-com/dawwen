// SPDX-License-Identifier: AGPL-3.0-only
// Requests to OpenRouter's text-to-speech models, `POST /audio/speech` (03-ai §1.8, §4.1), streamed as server-sent
// events: `speech.audio.delta` carries base64 audio, `speech.audio.done` the characters read, `error` a failure after
// the start (https://openrouter.ai/docs/guides/overview/multimodal/tts,
// https://openrouter.ai/docs/api/api-reference/tts/create-speech). One model per request: the endpoint has no
// `models` fallback, so the client walks the run with the 03-ai §2.1 rules (one quick retry, then the next model) until
// a model sends audio. After the first audio no other model is asked, because it may already be playing. Every request
// writes exactly one `ai_usage` row, when its stream ends, fails or is stopped.
import { attributesOf, failSpan, measure, withProviderSpan } from '@dawwen/observability';
import { z } from 'zod';
import type { ResolvedTask } from '../registry/resolve.js';
import type { Catalog } from '../registry/types.js';
import type { CallUsage, UsageRecord, UsageSubject } from '../usage/usage.js';
import {
  cancelled,
  type Deadline,
  isPrivate,
  routableEntries,
  MAX_JITTER_MS,
  pause,
  timeoutOf,
  toAiError,
  TRANSIENT,
} from './call.js';
import { AiError, apiErrorSchema, fromApi, isFinal } from './errors.js';
import { sessionId } from './request.js';
import { tryJson } from './response.js';
import { readEvents } from './sse.js';
import { API } from './transcription.js';

/** OpenRouter's names: `pcm` is 16-bit little-endian mono. */
export type SpeechFormat = 'mp3' | 'pcm';

/** What one model is asked for. A field a model does not take is a 400, so the adapter only sends what it can. */
export interface SpeechFields {
  voice: string;
  format: SpeechFormat;
  speed?: number | undefined;
  /** How to read it; not every model takes it. */
  instructions?: string | undefined;
  /** `provider.options`, by provider slug, such as `{ elevenlabs: { language_code: 'ar' } }`. */
  options?: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined;
}

export interface SpeechRequest {
  task: ResolvedTask;
  /** In the order to try them, each with what to ask of it. */
  models: readonly { id: string; fields: SpeechFields }[];
  tenantId: string;
  userId?: string | undefined;
  subject?: UsageSubject | undefined;
  text: string;
  /** The text quotes other people: endpoints that keep nothing only (D-027). */
  thirdParty: boolean;
  strictPrivacy?: boolean | undefined;
  signal?: AbortSignal | undefined;
  /** When the first audio must have come (03-ai §2.1 rule 1). */
  deadline?: Deadline | undefined;
}

/**
 * The audio of the model that answered, as it arrives. Iterate it once. Leaving the loop early, or the request's
 * `signal`, stops the request; a failure after the start ends the loop with an `AiError`.
 */
export interface SpeechAnswer extends AsyncIterable<Uint8Array> {
  model: string;
  /** What OpenRouter says the audio is (`X-Audio-Media-Type`), such as `audio/pcm;rate=24000`; null when it does not. */
  mediaType: string | null;
  /** The deadline had passed when the first audio came. */
  slow: boolean;
  /** What the row of the request holds, once the stream has ended; null before. */
  readonly usage: SpeechUsage | null;
}

export interface SpeechUsage extends CallUsage {
  /** The characters read: as the provider counted them, else as `charsOf` does. */
  chars: number;
}

export interface SpeakerDeps {
  fetch: typeof globalThis.fetch;
  headers: Record<string, string>;
  catalog: () => Catalog;
  record: (row: Omit<UsageRecord, 'id'>) => Promise<void>;
  now: () => number;
  random: () => number;
}

const errorBodySchema = z.object({ error: apiErrorSchema.nullish() });

/** The events of the stream; other types (timestamps) are skipped. */
const eventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('speech.audio.delta'), audio: z.string() }),
  z.object({
    type: z.literal('speech.audio.done'),
    media_type: z.string().nullish(),
    usage: z
      .object({
        input_characters: z.number().int().nonnegative().nullish(),
        cost: z.number().nonnegative().nullish(),
      })
      .nullish()
      .catch(null),
  }),
  z.object({ type: z.literal('error'), error: apiErrorSchema.nullish() }),
]);

type SpeechEvent =
  | { type: 'audio'; bytes: Uint8Array }
  | { type: 'done'; chars: number | null; cost: number | null }
  | { type: 'error'; error: AiError };

/** The body of one request. */
export function speechBody(
  request: Pick<SpeechRequest, 'task' | 'tenantId' | 'text' | 'thirdParty' | 'strictPrivacy'>,
  model: string,
  fields: SpeechFields,
) {
  const { voice, format, speed, instructions, options } = fields;
  // `sort` and `max_price` are not among the routing fields of this endpoint.
  const { order, only, ignore } = request.task.routing;
  return {
    model,
    input: request.text,
    voice,
    response_format: format,
    ...(speed !== undefined && { speed }),
    ...(instructions && { instructions }),
    stream_format: 'sse',
    session_id: sessionId(request.tenantId, request.task.key),
    provider: {
      ...(order && { order }),
      ...(only && { only }),
      ...(ignore && { ignore }),
      // Never a provider that stores or trains on what we send (D-027).
      data_collection: 'deny',
      ...(isPrivate(request) && { zdr: true }),
      ...(options && Object.keys(options).length > 0 && { options }),
    },
  };
}

/** What is billed: code points, as providers count characters (not UTF-16 units). */
export const charsOf = (text: string) => [...text].length;

/**
 * An estimate from the catalog when the provider does not say: only for models priced per input character (a
 * `prompt` price and no `completion` price), the way most speech models bill (03-ai §1.5). Token- or second-priced
 * models get their cost from the generation later.
 */
export function speechCostOf(
  model: { price: Readonly<Record<string, unknown>> } | undefined,
  chars: number,
): number | null {
  const perChar = Number(model?.price['prompt']);
  const completion = Number(model?.price['completion'] ?? 0);
  return Number.isFinite(perChar) && perChar > 0 && completion === 0 ? perChar * chars : null;
}

/** The events of an answer: SSE as asked, or the raw bytes of a provider that streams audio anyway. */
async function* eventsOf(response: Response): AsyncGenerator<SpeechEvent, void> {
  const body = response.body;
  if (!body) return;
  if (!(response.headers.get('content-type') ?? '').includes('text/event-stream')) {
    for await (const bytes of body as AsyncIterable<Uint8Array>) {
      if (bytes.byteLength > 0) yield { type: 'audio', bytes };
    }
    yield { type: 'done', chars: null, cost: null };
    return;
  }
  for await (const data of readEvents(body)) {
    const event = eventSchema.safeParse(tryJson(data)).data;
    if (!event) continue;
    if (event.type === 'speech.audio.delta') {
      const bytes = new Uint8Array(Buffer.from(event.audio, 'base64'));
      if (bytes.byteLength > 0) yield { type: 'audio', bytes };
    } else if (event.type === 'speech.audio.done') {
      yield {
        type: 'done',
        chars: event.usage?.input_characters ?? null,
        cost: event.usage?.cost ?? null,
      };
      return;
    } else {
      const status = typeof event.error?.code === 'number' ? event.error.code : 502;
      yield { type: 'error', error: fromApi(event.error ?? undefined, status) };
      return;
    }
  }
  // Closed without `speech.audio.done`: the audio is cut short, and must not be kept as if it were whole.
  yield {
    type: 'error',
    error: new AiError('E_AI_NETWORK', 'the speech stream ended before its end'),
  };
}

type Opened = { answer: SpeechAnswer } | { error: AiError };

/**
 * How long a piece of audio may stay with the reader before the request is given up (status `cancelled`). Generous,
 * because the synthesis pipeline reads the next sentence ahead while one of 20 to 40 s plays (T3.3-03); it only reclaims
 * answers that nobody reads.
 */
export const SPEECH_IDLE_MS = 120_000;

const abandoned = () => new AiError('E_AI_CANCELLED', 'nobody read the audio in time');

export function createSpeaker(deps: SpeakerDeps) {
  const { fetch, headers, catalog, record, now, random } = deps;

  /**
   * One request to one model, open until its first audio. A failure before it is returned (and recorded) so the walk
   * can go on; after it the answer carries the stream, and the row is written when that ends. The span covers the
   * request until its first audio.
   */
  function open(request: SpeechRequest, model: string, fields: SpeechFields): Promise<Opened> {
    const { task, tenantId, userId } = request;
    const span = {
      provider: 'openrouter',
      task_key: task.key,
      tenant_id: tenantId,
      user_id: userId,
    };
    return withProviderSpan(span, async (trace) => {
      const began = performance.now();
      const since = () => Math.round(performance.now() - began);
      const depth = task.models.indexOf(model);
      trace.setAttributes(attributesOf({ model_id: model, fallback_depth: depth }));
      const timeoutMs = timeoutOf(task, request.deadline, now());
      /** Aborted when no audio comes for `timeoutMs`: before the first, and between two pieces. */
      const late = new AbortController();
      /** Aborted when the reader leaves early. */
      const stop = new AbortController();
      /** Aborted when a piece stays with the reader longer than `SPEECH_IDLE_MS`. */
      const idle = new AbortController();
      const signal = AbortSignal.any([
        late.signal,
        stop.signal,
        idle.signal,
        ...(request.signal ? [request.signal] : []),
      ]);
      let generationId: string | null = null;
      let ttftMs: number | null = null;
      let written = false;
      let final: SpeechUsage | null = null;

      /** The row of this request, once, whatever ends it. Nothing is billed before audio. */
      const finish = async (outcome: { chars: number | null; cost: number | null } | AiError) => {
        if (written) return;
        written = true;
        clearTimeout(timer);
        request.signal?.removeEventListener('abort', onCallerAbort);
        const failure = outcome instanceof AiError ? outcome : undefined;
        const status = !failure
          ? 'done'
          : failure.code === 'E_AI_CANCELLED'
            ? 'cancelled'
            : 'failed';
        const started = ttftMs !== null;
        const given = outcome instanceof AiError ? null : outcome;
        const chars = started ? (given?.chars ?? charsOf(request.text)) : null;
        const reported = given?.cost ?? null;
        const estimated = chars === null ? null : speechCostOf(catalog().get(model), chars);
        const usage: CallUsage = {
          inputTokens: null,
          cachedTokens: null,
          cacheWriteTokens: null,
          outputTokens: null,
          reasoningTokens: null,
          costUsd: reported ?? estimated,
          costSource:
            reported !== null ? 'provider_reported' : estimated !== null ? 'estimated' : null,
        };
        if (chars !== null) final = { ...usage, chars };
        const latencyMs = since();
        if (status !== 'cancelled') {
          measure.aiCall({
            task_key: task.key,
            model_id: model,
            outcome: status,
            seconds: latencyMs / 1000,
          });
        }
        await record({
          tenantId,
          userId: userId ?? null,
          subject: request.subject ?? null,
          task,
          ...usage,
          audioSeconds: null,
          chars,
          // One model per request, so the one asked is the one that answered.
          servedModel: started ? model : null,
          servedProvider: null,
          generationId,
          fallbackDepth: depth,
          latencyMs,
          ttftMs,
          deadlineMs: timeoutMs,
          hedged: false,
          zdr: isPrivate(request),
          thirdParty: request.thirdParty,
          escalation: null,
          status,
          errorCode: failure?.code ?? null,
        });
      };
      const failed = (error: unknown) =>
        idle.signal.aborted && !request.signal?.aborted
          ? abandoned()
          : toAiError(error, request.signal, late.signal);
      const expire = () => {
        late.abort();
        void finish(new AiError('E_AI_TIMEOUT', 'no audio in time'));
      };
      const abandon = () => {
        idle.abort();
        // Nobody reads on: the request is stopped and the row is still written.
        void finish(abandoned());
      };
      /**
       * One timer at a time: the provider's silence while we wait for audio (the task timeout), and the reader's
       * idleness while a piece is with it (`SPEECH_IDLE_MS`), so a reader that pauses is never blamed on the provider.
       */
      let timer = globalThis.setTimeout(expire, timeoutMs);
      const waitFor = (who: 'provider' | 'reader') => {
        clearTimeout(timer);
        if (written) return;
        timer =
          who === 'provider'
            ? globalThis.setTimeout(expire, timeoutMs)
            : globalThis.setTimeout(abandon, SPEECH_IDLE_MS);
      };
      // A caller that stops without reading on still gets its row.
      const onCallerAbort = () => void finish(cancelled());
      request.signal?.addEventListener('abort', onCallerAbort, { once: true });

      let events: AsyncGenerator<SpeechEvent, void> | undefined;
      let first: Uint8Array | undefined;
      let mediaType: string | null;
      try {
        const response = await fetch(`${API}/audio/speech`, {
          method: 'POST',
          headers: { ...headers, accept: 'text/event-stream' },
          body: JSON.stringify(speechBody(request, model, fields)),
          signal,
        });
        generationId = response.headers.get('x-generation-id');
        mediaType = response.headers.get('x-audio-media-type');
        if (!response.ok) {
          const error = errorBodySchema.safeParse(tryJson(await response.text())).data?.error;
          throw fromApi(error ?? undefined, response.status, response.headers.get('retry-after'));
        }
        events = eventsOf(response);
        const { done, value } = await events.next();
        if (done || value.type === 'done') {
          throw new AiError('E_AI_BAD_ANSWER', 'the speech ended without audio');
        }
        if (value.type === 'error') throw value.error;
        first = value.bytes;
      } catch (error) {
        const failure = failed(error);
        await events?.return(undefined).catch(() => undefined);
        failSpan(trace, failure);
        await finish(failure);
        return { error: failure };
      }
      ttftMs = since();
      // The first piece is the reader's until it asks for the next.
      waitFor('reader');

      const opened = first;
      const rest = events;
      let used = false;
      const answer: SpeechAnswer = {
        model,
        mediaType,
        slow: request.deadline !== undefined && now() > request.deadline.at,
        get usage() {
          return final;
        },
        async *[Symbol.asyncIterator]() {
          if (used) throw new Error('a speech answer is read once');
          used = true;
          let ended = false;
          try {
            if (written) throw failed(new Error('stopped before it was read'));
            yield opened;
            for (;;) {
              waitFor('provider');
              const next = await rest.next();
              const event = next.done
                ? ({ type: 'done', chars: null, cost: null } as const)
                : next.value;
              if (event.type === 'error') throw event.error;
              if (event.type === 'done') {
                ended = true;
                await finish(event);
                return;
              }
              waitFor('reader');
              yield event.bytes;
            }
          } catch (error) {
            ended = true;
            const failure = failed(error);
            await rest.return(undefined).catch(() => undefined);
            await finish(failure);
            throw failure;
          } finally {
            if (!ended) {
              // The reader left early: the request is stopped and the row says so.
              stop.abort();
              await rest.return(undefined).catch(() => undefined);
              await finish(cancelled());
            }
          }
        },
      };
      return { answer };
    });
  }

  return async function speak(request: SpeechRequest): Promise<SpeechAnswer> {
    const { task, signal } = request;
    if (request.models.length === 0) throw new Error(`${task.key}: no model to speak with`);
    // Other people's words only to models with an endpoint that keeps nothing, or nothing is sent (D-027).
    const models = routableEntries(task, request.models, catalog(), request);
    let retried = false;
    for (let index = 0; ;) {
      if (signal?.aborted) throw cancelled();
      const model = models[index];
      if (!model) throw new Error(`${task.key}: the run ended without audio`);
      const opened = await open(request, model.id, model.fields);
      if ('answer' in opened) return opened.answer;
      const { error } = opened;
      // Once, at once, and then the next model (03-ai §2.1 rule 2).
      if (!retried && TRANSIENT.has(error.code)) {
        retried = true;
        const jitter = Math.floor(random() * MAX_JITTER_MS);
        if (jitter > 0) await pause(jitter, signal);
        continue;
      }
      index += 1;
      if (isFinal(error) || index === models.length) throw error;
    }
  };
}
