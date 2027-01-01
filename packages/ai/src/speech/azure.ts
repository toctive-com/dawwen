// SPDX-License-Identifier: AGPL-3.0-only
// The `azure` speech adapter (03-ai §3.1, T2.1-93): Azure AI Speech used directly, with the Egyptian locale by name.
// Batch through "fast transcription", which answers in the same request and keeps neither the audio nor the transcript
// after it answers. A chain names it `azure:ar-EG` (the model is the locale). Shapes from Microsoft's documentation,
// read on 2027-01-01, not from a live call (none is allowed; T2.1-93 leaves the first real call to the owner):
// - https://learn.microsoft.com/en-us/azure/ai-services/speech-service/fast-transcription-create
// - https://learn.microsoft.com/en-us/rest/api/speechtotext/transcriptions/transcribe (api-version 2025-10-15)
// - https://learn.microsoft.com/en-us/azure/ai-services/speech-service/improve-accuracy-phrase-list
// - https://learn.microsoft.com/en-us/legal/cognitive-services/speech-service/speech-to-text/data-privacy-security
import { z } from 'zod';
import { AiError, type AiErrorCode } from '../client/errors.js';
import type { Transcription } from '../client/transcription.js';
import {
  assertPrivacy,
  type DirectSttOptions,
  directRun,
  httpFailure,
  jsonOf,
  keyOf,
  modelName,
  walkRun,
} from './direct.js';
import { audioBytes, cleanKeyterms } from './hints.js';
import { resultOf } from './openrouter-stt.js';
import type { AudioFormat, SttProvider } from './stt.js';

export const AZURE = 'azure';

/** The first version with phrase lists in fast transcription (the phrase-list page). */
export const AZURE_API_VERSION = '2025-10-15';

/**
 * Pay-as-you-go "Fast Transcription Speech To Text", USD per audio hour, from the Azure Retail Prices API
 * (`prices.azure.com`, westeurope and the other public regions, read 2027-01-01). Billed by the second of audio sent.
 */
export const AZURE_USD_PER_HOUR = 0.36;

/**
 * The §3.3 cap of a chunk, like the other adapters, so the stage budget holds. The service itself takes hours of
 * audio (the documentation says 2 h / 250 MB in the REST reference and 5 h / 500 MB on the guide).
 */
export const AZURE_MAX_SECONDS = 300;

/**
 * Fast transcription keeps neither the audio nor the transcript once it has answered ("no data trace"). The pages read
 * do not say that Microsoft does not train on it, which D-027 needs before third-party audio may go there; so the
 * adapter refuses third-party audio until the owner confirms the no-training term of the Azure contract (T2.1-93 note).
 */
export const AZURE_ZDR = false;

/** The containers the guide lists; Dawwen sends Opus. */
const FORMATS: ReadonlySet<AudioFormat> = new Set([
  'wav',
  'mp3',
  'ogg',
  'opus',
  'flac',
  'webm',
  'aac',
]);
const MIME: Record<AudioFormat, string> = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  webm: 'audio/webm',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
};

const LOCALE = /^[a-z]{2,3}-[A-Z]{2}$/;

/** The guide's 2 to 35 speakers (the Python and Java samples). */
const MAX_SPEAKERS = 35;

const int = z.number().int().nonnegative();
/** An item of the wrong form is left out, as in `openrouter-stt`: one odd phrase does not cost the whole answer. */
const lenient = <T extends z.ZodType>(item: T) =>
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

/** `TranscribeResult` of the REST reference. A body with neither list is not one (silence gives empty lists). */
const resultSchema = z
  .looseObject({})
  .refine((body) => Array.isArray(body['combinedPhrases']) || Array.isArray(body['phrases']))
  .pipe(
    z.object({
      durationMilliseconds: int.nullish(),
      combinedPhrases: lenient(z.object({ text: z.string() })),
      phrases: lenient(
        z.object({
          offsetMilliseconds: int,
          durationMilliseconds: int,
          text: z.string(),
          speaker: z.number().int().nullish(),
          confidence: z.number().min(0).max(1).nullish().catch(null),
          // "Only present if word-level timestamps are enabled" (verify: the guide does not say how, so they may not come).
          words: lenient(
            z.object({ text: z.string(), offsetMilliseconds: int, durationMilliseconds: int }),
          ),
        }),
      ),
    }),
  );
type AzureResult = z.infer<typeof resultSchema>;

/** `Error` of the REST reference, with its `DetailedErrorCode` in `innerError.code`. The top-level wrapping is not shown. */
const errorSchema = z.object({
  code: z.string().nullish(),
  innerError: z.object({ code: z.string().nullish() }).nullish(),
});
const DETAILED: Record<string, AiErrorCode> = {
  AudioLengthLimitExceeded: 'E_AI_TOO_LONG',
  InvalidAudioFormat: 'E_AI_BAD_REQUEST',
  EmptyAudioFile: 'E_AI_BAD_REQUEST',
  InvalidLocale: 'E_AI_NO_PROVIDER',
};
const CODES: Record<string, AiErrorCode> = {
  Unauthorized: 'E_AI_AUTH',
  TooManyRequests: 'E_AI_RATE_LIMITED',
  ServiceUnavailable: 'E_AI_UNAVAILABLE',
  InternalServerError: 'E_AI_UNAVAILABLE',
};

/** What the body of a failure says, where the adapter knows the code. */
export function azureErrorCode(body: unknown): AiErrorCode | undefined {
  const wrapped = z.object({ error: errorSchema }).safeParse(body);
  const error = wrapped.success ? wrapped.data.error : errorSchema.safeParse(body).data;
  const detailed = error?.innerError?.code;
  return (detailed && DETAILED[detailed]) || (error?.code ? CODES[error.code] : undefined);
}

/** The `definition` field of the request. */
export function azureDefinition(
  locale: string,
  request: {
    keyterms: readonly string[];
    diarize?: boolean | undefined;
    maxSpeakers?: number | undefined;
  },
) {
  const phrases = cleanKeyterms(request.keyterms);
  const speakers = Math.min(Math.max(request.maxSpeakers ?? MAX_SPEAKERS, 2), MAX_SPEAKERS);
  return {
    locales: [locale],
    ...(request.diarize === true && { diarization: { enabled: true, maxSpeakers: speakers } }),
    ...(phrases.length > 0 && { phraseList: { phrases } }),
  };
}

/** Milliseconds as the seconds of `Transcription`, so the one mapping of `openrouter-stt` (S1…Sn, words) serves both. */
export function azureTranscription(body: AzureResult): Transcription {
  const seconds = (ms: number) => ms / 1000;
  const segments = body.phrases.map((phrase) => ({
    start: seconds(phrase.offsetMilliseconds),
    end: seconds(phrase.offsetMilliseconds + phrase.durationMilliseconds),
    text: phrase.text,
    speaker:
      phrase.speaker === null || phrase.speaker === undefined ? null : String(phrase.speaker),
  }));
  const words = body.phrases.flatMap((phrase) =>
    phrase.words.map((word) => ({
      word: word.text,
      start: seconds(word.offsetMilliseconds),
      end: seconds(word.offsetMilliseconds + word.durationMilliseconds),
      speaker:
        phrase.speaker === null || phrase.speaker === undefined ? null : String(phrase.speaker),
      confidence: null,
    })),
  );
  const combined = body.combinedPhrases.map(({ text }) => text.trim()).filter(Boolean);
  return {
    text: combined.length > 0 ? combined.join(' ') : segments.map(({ text }) => text).join(' '),
    language: null,
    duration:
      body.durationMilliseconds === null || body.durationMilliseconds === undefined
        ? null
        : seconds(body.durationMilliseconds),
    segments,
    words,
  };
}

export function createAzureStt(options: DirectSttOptions): SttProvider {
  const send = options.fetch ?? globalThis.fetch;
  return {
    id: AZURE,
    capabilities: {
      batch: true,
      // The real-time service speaks the Speech SDK's own WebSocket protocol, which has no public reference for a raw
      // client; Soniox is the streaming adapter (T2.1-93).
      streaming: false,
      diarization: true,
      wordTimestamps: false,
      keyterms: true,
      maxSecondsPerRequest: AZURE_MAX_SECONDS,
    },
    zdr: AZURE_ZDR,

    async transcribe(request) {
      const { audio, call, signal } = request;
      const run = directRun(AZURE, call);
      assertPrivacy(AZURE, AZURE_ZDR, call);
      if (audio.durationMs > AZURE_MAX_SECONDS * 1000) {
        throw new AiError(
          'E_AI_TOO_LONG',
          `a chunk of ${String(audio.durationMs)} ms is over the cap`,
        );
      }
      if (!FORMATS.has(audio.format)) {
        throw new AiError('E_AI_BAD_REQUEST', `azure does not take ${audio.format}`);
      }
      const { key, region } = await keyOf(options.keys, AZURE, call.tenantId);
      if (region === null) throw new AiError('E_AI_NO_PROVIDER', 'azure has no region');
      const data = await audioBytes(audio, options.readAudio, AZURE, signal);
      const audioSeconds = audio.durationMs / 1000;

      const answer = await walkRun(
        {
          provider: AZURE,
          call,
          run,
          audioSeconds,
          zdr: AZURE_ZDR,
          usdPerHour: AZURE_USD_PER_HOUR,
          signal,
          options,
        },
        async (model, stop) => {
          const locale = modelName(model);
          if (!LOCALE.test(locale)) {
            throw new AiError(
              'E_AI_NO_PROVIDER',
              `${model} is not an Azure locale such as azure:ar-EG`,
            );
          }
          const form = new FormData();
          form.append(
            'audio',
            new Blob([new Uint8Array(data)], { type: MIME[audio.format] }),
            `audio.${audio.format}`,
          );
          form.append('definition', JSON.stringify(azureDefinition(locale, request)));
          const response = await send(
            // The region is checked when it is saved (`azureRegionSchema`): only letters and digits reach the host name.
            `https://${region}.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=${AZURE_API_VERSION}`,
            {
              method: 'POST',
              headers: { 'ocp-apim-subscription-key': key },
              body: form,
              // A redirect could carry the key header to another host.
              redirect: 'error',
              signal: stop,
            },
          );
          const body = await jsonOf(response);
          if (!response.ok) {
            throw httpFailure(
              AZURE,
              response.status,
              response.headers.get('retry-after'),
              azureErrorCode(body),
            );
          }
          const parsed = resultSchema.safeParse(body);
          if (!parsed.success)
            throw new AiError('E_AI_BAD_ANSWER', 'the transcription has another form');
          const duration = parsed.data.durationMilliseconds;
          return {
            value: azureTranscription(parsed.data),
            audioSeconds: duration ? duration / 1000 : undefined,
          };
        },
      );

      return {
        ...resultOf(answer.value),
        provider: AZURE,
        model: answer.model,
        costUsd: answer.costUsd,
        audioSeconds: answer.audioSeconds,
      };
    },
  };
}
