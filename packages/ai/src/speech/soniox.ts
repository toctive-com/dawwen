// SPDX-License-Identifier: AGPL-3.0-only
// The `soniox` speech adapter (03-ai §3.1, §3.2, T2.1-93): Arabic and English in one stream, batch through the async
// REST API and live through the real-time WebSocket, the streaming entry of `stt.utterance` (car mode, agent turns).
// A chain names it `soniox:stt-async-v6` (batch) or `soniox:stt-rt-v6` (live). soniox.com did not answer when this was
// written, so the shapes come from Soniox's official SDKs and examples on GitHub (read 2027-01-01), not from a live call
// (none is allowed; T2.1-93 leaves the first real call to the owner):
// - https://github.com/soniox/soniox-js/blob/main/packages/node/src/constants.ts (hosts)
// - https://github.com/soniox/soniox-js/blob/main/packages/node/src/async/stt.ts and async/files.ts (REST paths)
// - https://github.com/soniox/soniox-js/blob/main/packages/node/src/types/public/transcriptions.ts (bodies, tokens)
// - https://github.com/soniox/soniox-js/blob/main/packages/core/src/realtime/stt.ts and realtime/auth.ts (WebSocket)
// - https://github.com/soniox/soniox-js/blob/main/examples/node/soniox_async.js (model names, context, clean-up)
import { z } from 'zod';
import { AiError, type AiErrorCode } from '../client/errors.js';
import { cancelled, timeoutOf } from '../client/call.js';
import type { Transcription } from '../client/transcription.js';
import {
  assertPrivacy,
  type DirectSttOptions,
  directRun,
  httpFailure,
  inSpan,
  jsonOf,
  keyOf,
  modelName,
  sleepFor,
  walkRun,
} from './direct.js';
import { audioBytes, cleanContext, cleanKeyterms } from './hints.js';
import { resultOf } from './openrouter-stt.js';
import type {
  SttProvider,
  SttRequest,
  SttResult,
  SttStreamEvent,
  SttStreamRequest,
} from './stt.js';

export const SONIOX = 'soniox';

export const SONIOX_API = 'https://api.soniox.com';
export const SONIOX_WS = 'wss://stt-rt.soniox.com/transcribe-websocket';

/**
 * About USD 0.12 per audio hour. Soniox bills tokens (audio in, text out), not hours; this is its own estimate per hour
 * (https://github.com/soniox/soniox-compare/blob/main/stt/frontend/src/lib/provider-pricing.ts, "September 2026").
 * Verify against the account's invoice before the spend is trusted (T2.1-93 note).
 */
export const SONIOX_USD_PER_HOUR = 0.12;

/** The §3.3 cap of a chunk, like the other adapters. */
export const SONIOX_MAX_SECONDS = 300;

/**
 * The async API keeps the uploaded file and the transcript until they are deleted (up to 30 days, T0.9-90 §5). The
 * adapter deletes both as soon as it has the transcript, but a delete that fails would leave them: not zero retention.
 */
export const SONIOX_ZDR = false;
/** The real-time API keeps nothing (T0.9-90 §5), so a live stream may carry third-party audio. */
export const SONIOX_LIVE_ZDR = true;

/** Arabic first: the recordings are Egyptian Arabic with English words in them (03-ai §3.4). */
const LANGUAGE_HINTS = ['ar', 'en'];
/** Between two looks at an async job. The SDK waits 1 s; a voice note is short. */
const POLL_MS = 500;
/** For the deletes after the transcript: they must not wait on the caller. */
const CLEANUP_MS = 5000;

const isLive = (model: string) => modelName(model).startsWith('stt-rt-');

/** The `context` of both APIs: spelling hints and the text before (03-ai §3.3 item 3, §3.4 keyterms). */
export function sonioxContext(request: Pick<SttRequest, 'keyterms' | 'contextText'>) {
  const terms = cleanKeyterms(request.keyterms);
  const text = cleanContext(request.contextText);
  return terms.length > 0 || text
    ? { ...(terms.length > 0 && { terms }), ...(text && { text }) }
    : undefined;
}

const tokenSchema = z.object({
  text: z.string(),
  start_ms: z.number().nonnegative().optional(),
  end_ms: z.number().nonnegative().optional(),
  confidence: z.number().min(0).max(1).nullish().catch(null),
  speaker: z.union([z.string(), z.number()]).nullish(),
  translation_status: z.string().nullish(),
  is_final: z.boolean().optional(),
});
type Token = z.infer<typeof tokenSchema>;
const tokensSchema = z
  .array(z.unknown())
  .nullish()
  .transform((items) =>
    (items ?? []).flatMap((item): Token[] => {
      const parsed = tokenSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    }),
  );

/** `<end>` and `<fin>` mark an endpoint and a finalize; they are not speech. */
const spoken = (token: Token) =>
  token.text !== '<end>' && token.text !== '<fin>' && token.translation_status !== 'translation';

/**
 * Tokens are pieces of words; a piece that begins with a space begins a word. Each word takes the times of its pieces,
 * the lowest confidence among them, and the speaker of its first piece.
 */
export function sonioxTranscription(text: string, tokens: readonly Token[]): Transcription {
  const words: Transcription['words'] = [];
  let last: (Transcription['words'][number] & { speakerOf: string | null }) | undefined;
  for (const token of tokens.filter(spoken)) {
    if (token.start_ms === undefined || token.end_ms === undefined) continue;
    const speaker =
      token.speaker === null || token.speaker === undefined ? null : String(token.speaker);
    const starts = !last || /^\s/.test(token.text) || last.speakerOf !== speaker;
    if (starts) {
      last = {
        word: token.text.trim(),
        start: token.start_ms / 1000,
        end: token.end_ms / 1000,
        speaker,
        speakerOf: speaker,
        confidence: token.confidence ?? null,
      };
      words.push(last);
    } else if (last) {
      last.word += token.text;
      last.end = Math.max(last.end, token.end_ms / 1000);
      if (token.confidence !== null && token.confidence !== undefined) {
        last.confidence =
          last.confidence === null ? token.confidence : Math.min(last.confidence, token.confidence);
      }
    }
  }
  return {
    text,
    language: null,
    duration: null,
    segments: [],
    words: words.map(({ word, start, end, speaker, confidence }) => ({
      word: word.trim(),
      start,
      end,
      speaker,
      confidence,
    })),
  };
}

const errorBodySchema = z.object({ error_type: z.string().nullish() });
const fileSchema = z.object({ id: z.string().min(1) });
const jobSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['queued', 'processing', 'completed', 'error']),
  audio_duration_ms: z.number().nonnegative().nullish(),
  error_type: z.string().nullish(),
});
const transcriptSchema = z.object({ text: z.string(), tokens: tokensSchema });

/** The WebSocket's `error_code` is an HTTP status (the SDK's `RealtimeResult`). */
const LIVE_CODES: Record<number, AiErrorCode> = {
  400: 'E_AI_BAD_REQUEST',
  401: 'E_AI_AUTH',
  402: 'E_AI_NO_CREDIT',
  403: 'E_AI_AUTH',
  408: 'E_AI_TIMEOUT',
  429: 'E_AI_RATE_LIMITED',
};
const liveFailure = (code: number | undefined) =>
  new AiError(
    (code !== undefined && LIVE_CODES[code]) ||
      (code !== undefined && code < 500 ? 'E_AI_BAD_REQUEST' : 'E_AI_UNAVAILABLE'),
    `soniox ended the stream${code === undefined ? '' : ` with ${String(code)}`}`,
  );

const messageSchema = z.object({
  tokens: tokensSchema,
  total_audio_proc_ms: z.number().nonnegative().nullish(),
  finished: z.boolean().nullish(),
  error_code: z.number().int().nullish(),
  error_message: z.string().nullish(),
});

/** What the adapter needs of a WebSocket: the WHATWG one of Node and browsers has it. Tests give a fake. */
export interface SocketLike {
  binaryType: string;
  send: (data: string | Uint8Array) => void;
  close: (code?: number) => void;
  addEventListener: (
    type: 'open' | 'message' | 'error' | 'close',
    listener: (event: { data?: unknown; code?: number }) => void,
  ) => void;
}
export type Connect = (url: string, protocols: string[]) => SocketLike;

export interface SonioxOptions extends DirectSttOptions {
  /** Default: the global WebSocket. */
  connect?: Connect | undefined;
}

const defaultConnect: Connect = (url, protocols) => new WebSocket(url, protocols);

export function createSonioxStt(options: SonioxOptions): SttProvider {
  const send = options.fetch ?? globalThis.fetch;
  const sleep = options.sleep ?? sleepFor;
  const now = options.now ?? Date.now;
  const connect = options.connect ?? defaultConnect;

  /** One REST request with the key; a failure is an `AiError` from the status and the body's `error_type`. */
  async function rest(key: string, path: string, init: RequestInit, signal: AbortSignal) {
    const response = await send(`${SONIOX_API}${path}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${key}` },
      redirect: 'error',
      signal,
    });
    const body = await jsonOf(response);
    if (!response.ok) {
      const type = errorBodySchema.safeParse(body).data?.error_type;
      throw httpFailure(
        SONIOX,
        response.status,
        response.headers.get('retry-after'),
        type === 'unauthenticated' ? 'E_AI_AUTH' : undefined,
      );
    }
    return body;
  }

  const parsed = <T extends z.ZodType>(schema: T, body: unknown): z.output<T> => {
    const result = schema.safeParse(body);
    if (!result.success) throw new AiError('E_AI_BAD_ANSWER', 'soniox answered in another form');
    return result.data;
  };

  /**
   * Deletes what the job left, without the caller's signal (it may have stopped). Only what the adapter knows of: an
   * upload or a job whose answer was cut off by a cancel or a timeout has no id here, and Soniox keeps it until its
   * own expiry. That is one reason the batch route is not `zdr`.
   */
  async function cleanUp(key: string, fileId: string | undefined, jobId: string | undefined) {
    const stop = AbortSignal.timeout(CLEANUP_MS);
    for (const path of [jobId && `/v1/transcriptions/${jobId}`, fileId && `/v1/files/${fileId}`]) {
      if (!path) continue;
      await rest(key, path, { method: 'DELETE' }, stop).catch(() => undefined);
    }
  }

  /** The async job of one model: upload, create, wait, read, delete. */
  async function batch(
    key: string,
    model: string,
    request: SttRequest,
    data: Uint8Array,
    signal: AbortSignal,
  ) {
    let fileId: string | undefined;
    let jobId: string | undefined;
    try {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(data)]), `audio.${request.audio.format}`);
      fileId = parsed(
        fileSchema,
        await rest(key, '/v1/files', { method: 'POST', body: form }, signal),
      ).id;
      const context = sonioxContext(request);
      const created = parsed(
        jobSchema,
        await rest(
          key,
          '/v1/transcriptions',
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              model: modelName(model),
              file_id: fileId,
              language_hints: LANGUAGE_HINTS,
              ...(request.diarize === true && { enable_speaker_diarization: true }),
              ...(context && { context }),
            }),
          },
          signal,
        ),
      );
      jobId = created.id;
      let job = created;
      while (job.status === 'queued' || job.status === 'processing') {
        await sleep(POLL_MS, signal);
        job = parsed(
          jobSchema,
          await rest(key, `/v1/transcriptions/${jobId}`, { method: 'GET' }, signal),
        );
      }
      if (job.status === 'error') {
        throw new AiError(
          job.error_type === 'invalid_audio' ? 'E_AI_BAD_REQUEST' : 'E_AI_UNAVAILABLE',
          'soniox could not transcribe the audio',
        );
      }
      const transcript = parsed(
        transcriptSchema,
        await rest(key, `/v1/transcriptions/${jobId}/transcript`, { method: 'GET' }, signal),
      );
      return {
        value: sonioxTranscription(transcript.text, transcript.tokens),
        audioSeconds: job.audio_duration_ms ? job.audio_duration_ms / 1000 : undefined,
      };
    } finally {
      await cleanUp(key, fileId, jobId);
    }
  }

  /** The live session of one model; `emit` gets the partial results, the returned promise the whole transcript. */
  async function live(
    key: string,
    model: string,
    request: SttStreamRequest,
    signal: AbortSignal,
    timeoutMs: number,
    emit: (event: SttStreamEvent) => void,
  ): Promise<{ transcription: Transcription; audioSeconds: number }> {
    if (signal.aborted) throw cancelled();
    // The key goes in the subprotocol list, as the SDK does by default; never in the address, which ends up in logs.
    const socket = connect(SONIOX_WS, ['soniox-api-key', key]);
    socket.binaryType = 'arraybuffer';
    const final: Token[] = [];
    let pending: Token[] = [];
    let audioMs = 0;
    let shown = '';
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise((resolve, reject) => {
        let settled = false;
        const fail = (error: AiError) => {
          if (settled) return;
          settled = true;
          reject(error);
        };
        signal.addEventListener('abort', () => fail(cancelled()), { once: true });
        // A socket that never opens (a silent network) fails in the time of the task too, so the turn can fall back
        // to the utterance batch (03-ai §3.2) instead of hanging until the system gives up on the connection.
        timer = globalThis.setTimeout(() => {
          fail(new AiError('E_AI_TIMEOUT', 'soniox did not open the stream in time'));
        }, timeoutMs);
        socket.addEventListener('error', () =>
          fail(new AiError('E_AI_NETWORK', 'the soniox stream broke')),
        );
        socket.addEventListener('close', () =>
          fail(new AiError('E_AI_NETWORK', 'soniox closed the stream early')),
        );
        socket.addEventListener('open', () => {
          clearTimeout(timer);
          const { format } = request;
          const context = sonioxContext(request);
          socket.send(
            JSON.stringify({
              model: modelName(model),
              ...(format.encoding === 'auto'
                ? { audio_format: 'auto' }
                : {
                    audio_format: format.encoding,
                    sample_rate: format.sampleRate,
                    num_channels: format.channels,
                  }),
              language_hints: LANGUAGE_HINTS,
              ...(request.diarize === true && { enable_speaker_diarization: true }),
              ...(context && { context }),
            }),
          );
          void (async () => {
            try {
              for await (const chunk of request.audio) {
                if (settled) return;
                socket.send(chunk);
              }
              // An empty frame ends the audio; the answer ends with `finished`, in the time of the task.
              if (settled) return;
              socket.send('');
              timer = globalThis.setTimeout(() => {
                fail(new AiError('E_AI_TIMEOUT', 'no answer in time'));
              }, timeoutMs);
            } catch {
              fail(new AiError('E_AI_BAD_REQUEST', 'the audio of the stream failed'));
            }
          })();
        });
        socket.addEventListener('message', ({ data }) => {
          if (settled) return;
          let message: z.infer<typeof messageSchema> | undefined;
          try {
            message = messageSchema.safeParse(
              JSON.parse(
                typeof data === 'string' ? data : new TextDecoder().decode(data as ArrayBuffer),
              ),
            ).data;
          } catch {
            message = undefined;
          }
          if (!message) {
            fail(new AiError('E_AI_BAD_ANSWER', 'soniox answered in another form'));
            return;
          }
          if (message.error_code !== null && message.error_code !== undefined) {
            fail(liveFailure(message.error_code));
            return;
          }
          if (message.error_message) {
            fail(liveFailure(undefined));
            return;
          }
          const tokens = message.tokens.filter(spoken);
          final.push(...tokens.filter(({ is_final }) => is_final === true));
          // Each message repeats every token that is not final yet.
          pending = tokens.filter(({ is_final }) => is_final !== true);
          audioMs = Math.max(audioMs, message.total_audio_proc_ms ?? 0);
          const partial = {
            kind: 'partial' as const,
            final: final
              .map(({ text }) => text)
              .join('')
              .trim(),
            pending: pending
              .map(({ text }) => text)
              .join('')
              .trim(),
          };
          if (`${partial.final}\u0000${partial.pending}` !== shown) {
            shown = `${partial.final}\u0000${partial.pending}`;
            emit(partial);
          }
          if (message.finished === true) {
            settled = true;
            const text = final
              .map(({ text: piece }) => piece)
              .join('')
              .trim();
            const lastEnd = Math.max(0, ...final.map(({ end_ms }) => end_ms ?? 0));
            resolve({
              transcription: sonioxTranscription(text, final),
              audioSeconds: Math.max(audioMs, lastEnd) / 1000,
            });
          }
        });
      });
    } finally {
      clearTimeout(timer);
      socket.close(1000);
    }
  }

  return {
    id: SONIOX,
    capabilities: {
      batch: true,
      streaming: true,
      diarization: true,
      wordTimestamps: true,
      keyterms: true,
      maxSecondsPerRequest: SONIOX_MAX_SECONDS,
    },
    zdr: SONIOX_ZDR,

    async transcribe(request) {
      const { audio, call, signal } = request;
      const run = directRun(SONIOX, call);
      assertPrivacy(SONIOX, SONIOX_ZDR, call);
      if (run.some(isLive)) {
        throw new AiError('E_AI_NO_PROVIDER', 'a live soniox model does not transcribe files');
      }
      if (audio.durationMs > SONIOX_MAX_SECONDS * 1000) {
        throw new AiError(
          'E_AI_TOO_LONG',
          `a chunk of ${String(audio.durationMs)} ms is over the cap`,
        );
      }
      const { key } = await keyOf(options.keys, SONIOX, call.tenantId);
      const data = await audioBytes(audio, options.readAudio, SONIOX, signal);
      const answer = await walkRun(
        {
          provider: SONIOX,
          call,
          run,
          audioSeconds: audio.durationMs / 1000,
          zdr: SONIOX_ZDR,
          usdPerHour: SONIOX_USD_PER_HOUR,
          signal,
          options,
        },
        (model, stop) => batch(key, model, request, data, stop),
      );
      return {
        ...resultOf(answer.value),
        provider: SONIOX,
        model: answer.model,
        costUsd: answer.costUsd,
        audioSeconds: answer.audioSeconds,
      };
    },

    stream(request) {
      return streamOf(request);
    },
  };

  /**
   * One live session with the first model of the run: a stream cannot move to another model half-way, so a failure
   * ends it and the caller falls back to the utterance batch (03-ai §3.2). One `ai_usage` row for the session.
   */
  async function* streamOf(request: SttStreamRequest): AsyncGenerator<SttStreamEvent> {
    const { call } = request;
    const run = directRun(SONIOX, call);
    assertPrivacy(SONIOX, SONIOX_LIVE_ZDR, call);
    const model = run[0];
    if (!model || !isLive(model)) {
      throw new AiError(
        'E_AI_NO_PROVIDER',
        'only a live soniox model such as soniox:stt-rt-v6 streams',
      );
    }
    const { key } = await keyOf(options.keys, SONIOX, call.tenantId);
    const stop = new AbortController();
    const signal = AbortSignal.any([request.signal, stop.signal]);
    const queue: SttStreamEvent[] = [];
    let wake: (() => void) | undefined;
    let ended = false;
    let failure: Error | undefined;
    const push = (event: SttStreamEvent) => {
      queue.push(event);
      wake?.();
    };

    const walk = {
      provider: SONIOX,
      call,
      zdr: SONIOX_LIVE_ZDR,
      usdPerHour: SONIOX_USD_PER_HOUR,
      options,
    } as const;
    const session = inSpan(walk, model, async (done) => {
      const timeoutMs = timeoutOf(call.task, call.deadline, now());
      let heard: Awaited<ReturnType<typeof live>>;
      try {
        heard = await live(key, model, request, signal, timeoutMs, push);
      } catch (error) {
        const reason =
          error instanceof AiError
            ? error
            : new AiError('E_AI_NETWORK', 'the soniox stream broke', { cause: error });
        await done({ timeoutMs, audioSeconds: 0, failure: reason });
        throw reason;
      }
      // Outside the try: a failed usage write is not a failed stream, and writes no second row.
      {
        const { transcription, audioSeconds } = heard;
        const costUsd = await done({ timeoutMs, audioSeconds });
        const result: SttResult = {
          ...resultOf(transcription),
          provider: SONIOX,
          model,
          costUsd,
          audioSeconds,
        };
        push({ kind: 'final', result });
      }
    }).then(
      () => {
        ended = true;
        wake?.();
      },
      (error: unknown) => {
        failure =
          error instanceof Error
            ? error
            : new AiError('E_AI_NETWORK', 'the soniox stream broke', { cause: error });
        ended = true;
        wake?.();
      },
    );

    try {
      for (;;) {
        const event = queue.shift();
        if (event) {
          yield event;
          continue;
        }
        if (ended) break;
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        wake = undefined;
      }
      if (failure !== undefined) throw failure;
    } finally {
      // The caller stopped early (a `break`): the socket closes, and the row says `cancelled`.
      stop.abort();
      await session;
    }
  }
}
