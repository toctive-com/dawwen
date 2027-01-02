// SPDX-License-Identifier: AGPL-3.0-only
// Requests to OpenRouter's dedicated speech models, `POST /audio/transcriptions` (03-ai §1.5, §3.1). One model per
// request: the endpoint has no `models` fallback, so the client walks the run itself with the 03-ai §2.1 rules (one
// quick retry, then the next model) and writes one `ai_usage` row per request, as for chat.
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

export const API = 'https://openrouter.ai/api/v1';

/** OpenRouter gives the provider 60 s to transcribe one request, and then answers with an error (03-ai §1.5). */
export const UPSTREAM_TIMEOUT_MS = 60_000;
/** After the upstream timeout: the time for OpenRouter's error to reach us, so it is not mistaken for a lost line. */
export const UPSTREAM_GRACE_MS = 5000;

export type Granularity = 'segment' | 'word';

/** What one model is asked for. Every field a model does not support is a 400, so the adapter only sends what it can. */
export interface TranscriptionFields {
  /** ISO 639-1. `ar-EG` is refused by three of the eight checked models (T2.1-92). */
  language?: string | undefined;
  /** Text that came before; most providers ignore it. */
  prompt?: string | undefined;
  keyterms?: readonly string[] | undefined;
  diarize?: boolean | undefined;
  /** Empty: a plain `json` answer without times. Otherwise `verbose_json` with these granularities. */
  timestamps: readonly Granularity[];
}

export interface TranscriptionRequest {
  task: ResolvedTask;
  /** In the order to try them, each with what to ask of it. */
  models: readonly { id: string; fields: TranscriptionFields }[];
  tenantId: string;
  userId?: string | undefined;
  subject?: UsageSubject | undefined;
  audio: { data: Uint8Array; format: string; seconds: number };
  /** Other people's audio: endpoints that keep nothing only (D-027). */
  thirdParty: boolean;
  strictPrivacy?: boolean | undefined;
  signal?: AbortSignal | undefined;
  deadline?: Deadline | undefined;
}

/** Times in seconds from the start of the audio, as OpenRouter gives them. Speakers are the provider's labels. */
export interface Transcription {
  text: string;
  language: string | null;
  duration: number | null;
  segments: { start: number; end: number; text: string; speaker: string | null }[];
  words: {
    start: number;
    end: number;
    word: string;
    speaker: string | null;
    confidence: number | null;
  }[];
}

export interface TranscriptionAnswer {
  output: Transcription;
  /** The model that answered. */
  model: string;
  usage: CallUsage;
  /** The deadline had passed when the answer came. */
  slow: boolean;
}

export interface TranscriberDeps {
  fetch: typeof globalThis.fetch;
  catalog: () => Catalog;
  headers: Record<string, string>;
  record: (row: Omit<UsageRecord, 'id'>) => Promise<void>;
  now: () => number;
  random: () => number;
}

/** Labels are `speaker_0`, `0` or `1` depending on the provider (T2.1-92); kept as text. */
const speakerSchema = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((speaker) => (speaker === null || speaker === undefined ? null : String(speaker)));
/** A time before the start of the audio is read as its start. */
const timeSchema = z.number().transform((seconds) => Math.max(0, seconds));

/**
 * A list of which a bad item is left out instead of failing the whole answer: a transcript with one odd word is still a
 * transcript, and asking the next model would pay for the audio twice.
 */
const lenientList = <T extends z.ZodType>(item: T) =>
  z
    .array(z.unknown())
    .nullish()
    .catch(null)
    .transform((items) =>
      (items ?? []).flatMap((value): z.output<T>[] => {
        const parsed = item.safeParse(value);
        return parsed.success ? [parsed.data] : [];
      }),
    );

const transcriptionSchema = z.object({
  text: z.string(),
  language: z.string().nullish(),
  duration: z.number().nullish(),
  segments: lenientList(
    z.object({
      start: timeSchema,
      end: timeSchema,
      text: z.string(),
      speaker: speakerSchema,
    }),
  ),
  words: lenientList(
    z.object({
      word: z.string(),
      start: timeSchema,
      end: timeSchema,
      speaker: speakerSchema,
      // A score outside 0 to 1 is no score.
      confidence: z.number().min(0).max(1).nullish().catch(null),
    }),
  ),
  usage: z
    .object({
      seconds: z.number().nullish(),
      input_tokens: z.number().nullish(),
      output_tokens: z.number().nullish(),
      cost: z.number().nullish(),
    })
    .nullish()
    .catch(null),
});
type Body = z.infer<typeof transcriptionSchema>;

const errorBodySchema = z.object({ error: apiErrorSchema.nullish() });

/** The body of one request. */
export function transcriptionBody(
  request: Pick<TranscriptionRequest, 'task' | 'tenantId' | 'thirdParty' | 'strictPrivacy'>,
  model: string,
  fields: TranscriptionFields,
  audio: { data: string; format: string },
) {
  const { language, prompt, keyterms, diarize, timestamps } = fields;
  // `sort` and `max_price` are not among the routing fields of this endpoint.
  const { order, only, ignore } = request.task.routing;
  const verbose = timestamps.length > 0 || diarize === true;
  return {
    model,
    input_audio: audio,
    ...(language && { language }),
    ...(prompt && { prompt }),
    ...(keyterms?.length && { keyterms }),
    ...(diarize && { diarize }),
    ...(verbose && { response_format: 'verbose_json' }),
    ...(timestamps.length > 0 && { timestamp_granularities: timestamps }),
    session_id: sessionId(request.tenantId, request.task.key),
    provider: {
      ...(order && { order }),
      ...(only && { only }),
      ...(ignore && { ignore }),
      // Never a provider that stores or trains on what we send (D-027).
      data_collection: 'deny',
      ...(isPrivate(request) && { zdr: true }),
    },
  };
}

export function createTranscriber(deps: TranscriberDeps) {
  const { fetch, headers, catalog, record, now, random } = deps;

  /** One request to one model. Writes one row, whatever happens. */
  function send(
    request: TranscriptionRequest,
    model: string,
    fields: TranscriptionFields,
    data: string,
  ): Promise<{ value: Transcription; usage: CallUsage } | { error: AiError }> {
    const { task, tenantId, userId } = request;
    const span = {
      provider: 'openrouter',
      task_key: task.key,
      tenant_id: tenantId,
      user_id: userId,
    };
    return withProviderSpan(span, async (trace) => {
      const began = performance.now();
      // The provider's own limit, so a line that hangs is not waited on for the 180 s of a background task.
      const timeoutMs = Math.min(
        timeoutOf(task, request.deadline, now()),
        UPSTREAM_TIMEOUT_MS + UPSTREAM_GRACE_MS,
      );
      const late = new AbortController();
      const timer = globalThis.setTimeout(() => {
        late.abort();
      }, timeoutMs);
      let generationId: string | null = null;
      let body: Body | undefined;
      let failure: AiError | undefined;
      try {
        const response = await fetch(`${API}/audio/transcriptions`, {
          method: 'POST',
          headers,
          body: JSON.stringify(
            transcriptionBody(request, model, fields, { data, format: request.audio.format }),
          ),
          signal: AbortSignal.any([late.signal, ...(request.signal ? [request.signal] : [])]),
        });
        generationId = response.headers.get('x-generation-id');
        const json = tryJson(await response.text());
        const error = errorBodySchema.safeParse(json).data?.error;
        if (!response.ok || error) {
          failure = fromApi(
            error ?? undefined,
            response.status,
            response.headers.get('retry-after'),
          );
        } else {
          body = transcriptionSchema.safeParse(json).data;
          if (!body) failure = new AiError('E_AI_BAD_ANSWER', 'the transcription has another form');
        }
      } catch (error) {
        failure = toAiError(error, request.signal, late.signal);
      } finally {
        clearTimeout(timer);
      }

      const usage = usageOf(body);
      if (failure) failSpan(trace, failure);
      const depth = task.models.indexOf(model);
      trace.setAttributes(
        attributesOf({
          model_id: model,
          fallback_depth: depth,
          input_tokens: usage.inputTokens ?? undefined,
          output_tokens: usage.outputTokens ?? undefined,
          cost_usd: usage.costUsd ?? undefined,
        }),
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
      await record({
        tenantId,
        userId: userId ?? null,
        subject: request.subject ?? null,
        task,
        ...usage,
        audioSeconds: request.audio.seconds,
        chars: null,
        // One model per request, so the one asked is the one that answered.
        servedModel: body ? model : null,
        servedProvider: null,
        generationId,
        fallbackDepth: depth,
        latencyMs,
        ttftMs: null,
        deadlineMs: timeoutMs,
        hedged: false,
        zdr: isPrivate(request),
        thirdParty: request.thirdParty,
        escalation: null,
        status,
        errorCode: failure?.code ?? null,
      });
      return body && !failure
        ? { value: outputOf(body), usage }
        : { error: failure ?? badAnswer() };
    });
  }

  return async function transcribe(request: TranscriptionRequest): Promise<TranscriptionAnswer> {
    const { task, signal, deadline } = request;
    if (request.models.length === 0) throw new Error(`${task.key}: no model to transcribe with`);
    // Other people's audio only to models with an endpoint that keeps nothing, or nothing is sent (D-027).
    const models = routableEntries(task, request.models, catalog(), request);
    const data = Buffer.from(request.audio.data).toString('base64');
    let retried = false;
    for (let index = 0; ;) {
      if (signal?.aborted) throw cancelled();
      const model = models[index];
      if (!model) throw new Error(`${task.key}: the run ended without an answer`);
      const sent = await send(request, model.id, model.fields, data);
      if ('value' in sent) {
        return {
          output: sent.value,
          model: model.id,
          usage: sent.usage,
          slow: deadline !== undefined && now() > deadline.at,
        };
      }
      const { error } = sent;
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

const badAnswer = () => new AiError('E_AI_BAD_ANSWER', 'the transcription has another form');

/** The cost comes only from `usage.cost`: the catalog price of a speech model has no unit (03-ai §1.5). */
function usageOf(body: Body | undefined): CallUsage {
  const cost = body?.usage?.cost;
  return {
    inputTokens: body?.usage?.input_tokens ?? null,
    cachedTokens: null,
    cacheWriteTokens: null,
    outputTokens: body?.usage?.output_tokens ?? null,
    reasoningTokens: null,
    costUsd: cost ?? null,
    costSource: typeof cost === 'number' ? 'provider_reported' : null,
  };
}

function outputOf(body: Body): Transcription {
  return {
    text: body.text,
    language: body.language ?? null,
    duration: body.duration ?? null,
    segments: body.segments,
    words: body.words.map(({ confidence, ...word }) => ({
      ...word,
      confidence: confidence ?? null,
    })),
  };
}
