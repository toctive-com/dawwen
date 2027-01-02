// SPDX-License-Identifier: AGPL-3.0-only
// The `openrouter-stt` speech adapter (03-ai §3.1): dedicated ASR models behind OpenRouter (ElevenLabs Scribe, Deepgram
// Nova, Microsoft MAI-Transcribe, …) through `POST /api/v1/audio/transcriptions`. Each model is asked only for what it
// supports, because an unsupported field is a 400 (T2.1-92): word and segment times as `verbose_json`, keyterms,
// speakers. Retries, the walk over the run, deadlines and the 60 s upstream timeout are the client's.
import type { AiClient } from '../client/client.js';
import { routableModels } from '../client/call.js';
import { AiError } from '../client/errors.js';
import type { Granularity, Transcription, TranscriptionFields } from '../client/transcription.js';
import { directProvider } from '../registry/override.js';
import type { ResolvedTask } from '../registry/resolve.js';
import type { Catalog } from '../registry/types.js';
import { audioBytes, cleanContext, cleanKeyterms, type ReadAudio } from './hints.js';
import {
  langSpansOf,
  type SttProvider,
  type SttRequest,
  type SttResult,
  type SttSegment,
  type SttWord,
} from './stt.js';

export const OPENROUTER_STT = 'openrouter-stt';

/**
 * The §3.3 cap of a chunk. The measured real-time factor is 0.03 to 0.07, so 300 s come back in 10 to 21 s, inside the
 * 60 s that OpenRouter gives the provider (T2.1-92).
 */
export const OPENROUTER_STT_MAX_SECONDS = 300;

/** Sent instead of `ar-EG`, which three of the eight checked models refuse (T2.1-92). */
export const OPENROUTER_STT_LANGUAGE = 'ar';

/** What one model takes. */
export interface SttModelAbilities {
  /** Empty: only a plain `json` answer. */
  timestamps: readonly Granularity[];
  diarize: boolean;
  keyterms: boolean;
  /** The longest audio it takes in one request. */
  maxSeconds: number;
}

const WORDS: readonly Granularity[] = ['segment', 'word'];
const FULL: SttModelAbilities = {
  timestamps: WORDS,
  diarize: true,
  keyterms: true,
  maxSeconds: OPENROUTER_STT_MAX_SECONDS,
};

/**
 * Measured with real calls in T2.1-92 (`docs/plan/research/openrouter-verification-2026-12-25.md` §7). A model that
 * is not listed gets the plain request that every model takes: no times, keyterms or speakers.
 */
export const OPENROUTER_STT_MODELS: Readonly<Record<string, SttModelAbilities>> = {
  'elevenlabs/scribe-v2': FULL,
  'deepgram/nova-3': FULL,
  'microsoft/mai-transcribe-2.5': FULL,
  'microsoft/mai-transcribe-2': FULL,
  'microsoft/azure-llm-speech': FULL,
  'cohere/transcribe-2': { ...FULL, diarize: false, keyterms: false },
  'mistralai/voxtral-small-transcribe-3-1': { ...FULL, timestamps: ['segment'], diarize: false },
  'google/chirp-3': { timestamps: [], diarize: false, keyterms: false, maxSeconds: 60 },
};
const PLAIN: SttModelAbilities = {
  timestamps: [],
  diarize: false,
  keyterms: false,
  maxSeconds: OPENROUTER_STT_MAX_SECONDS,
};
export const abilitiesOf = (model: string): SttModelAbilities =>
  OPENROUTER_STT_MODELS[model] ?? PLAIN;

/** Dedicated models also separate the speakers of a meeting (03-ai §3.5 option A). */
const TRANSCRIBE_TASKS = new Set(['stt.transcribe', 'stt.utterance', 'stt.diarize']);

export interface OpenRouterSttOptions {
  client: AiClient;
  /** To tell the transcription models of a chain from the audio chat models of `openrouter-llm`. */
  catalog: () => Catalog;
  /** Reads an `AudioRef` given by object key. Without it, only audio given as bytes can be sent. */
  readAudio?: ReadAudio | undefined;
}

export function createOpenRouterStt(options: OpenRouterSttOptions): SttProvider {
  const { client, catalog, readAudio } = options;

  return {
    id: OPENROUTER_STT,
    // What the best models of the adapter do; each request asks a model only for what it does.
    capabilities: {
      batch: true,
      streaming: false,
      diarization: true,
      wordTimestamps: true,
      keyterms: true,
      maxSecondsPerRequest: OPENROUTER_STT_MAX_SECONDS,
    },
    // Third-party audio is sent with `provider.zdr: true`, so only endpoints that keep nothing get it (D-027).
    zdr: true,

    async transcribe(request) {
      const { audio, call, signal } = request;
      const run = runOf(call.task, call.models, catalog());
      if (audio.durationMs > OPENROUTER_STT_MAX_SECONDS * 1000) {
        throw new AiError(
          'E_AI_TOO_LONG',
          `a chunk of ${String(audio.durationMs)} ms is over the ${String(OPENROUTER_STT_MAX_SECONDS)} s cap`,
        );
      }
      // Before the audio is read: other people's audio reaches only models that keep nothing (D-027, 03-ai §7.5).
      const models = modelsFor(routableModels(call.task, run, catalog(), call), request);
      const data = await audioBytes(audio, readAudio, OPENROUTER_STT, signal);
      const audioSeconds = audio.durationMs / 1000;
      const answer = await client.transcribe({
        task: call.task,
        models,
        tenantId: call.tenantId,
        userId: call.userId,
        subject: call.subject,
        audio: { data, format: audio.format, seconds: audioSeconds },
        thirdParty: call.thirdParty,
        strictPrivacy: call.strictPrivacy,
        signal,
        deadline: call.deadline,
      });
      return {
        ...resultOf(answer.output),
        provider: OPENROUTER_STT,
        model: answer.model,
        costUsd: answer.usage.costUsd,
        audioSeconds,
      };
    },
  };
}

/** The models of this adapter's run of the chain: transcription models of the task, nothing else. */
function runOf(
  task: ResolvedTask,
  models: readonly string[] | undefined,
  catalog: Catalog,
): readonly string[] {
  if (!TRANSCRIBE_TASKS.has(task.key)) {
    throw new Error(`${OPENROUTER_STT}: ${task.key} is not a transcription task`);
  }
  const ours = (model: string) =>
    directProvider(model) === undefined &&
    catalog.get(model)?.path === 'audio.transcriptions' &&
    task.models.includes(model);
  const run = models ?? task.models;
  if (run.length === 0 || !run.every(ours)) {
    throw new Error(
      models === undefined
        ? `${OPENROUTER_STT}: the chain has models of other adapters; pass this run's models`
        : `${OPENROUTER_STT}: the run [${models.join(', ')}] is not transcription models of ${task.key}`,
    );
  }
  return run;
}

/** Each model with what to ask of it; models that cannot take this request are left out. */
function modelsFor(
  run: readonly string[],
  request: Pick<SttRequest, 'audio' | 'keyterms' | 'contextText' | 'diarize'>,
): { id: string; fields: TranscriptionFields }[] {
  const keyterms = cleanKeyterms(request.keyterms);
  const prompt = cleanContext(request.contextText) || undefined;
  const diarize = request.diarize === true;
  const models = run.flatMap((id) => {
    const can = abilitiesOf(id);
    if (request.audio.durationMs > can.maxSeconds * 1000 || (diarize && !can.diarize)) return [];
    const fields: TranscriptionFields = {
      language: OPENROUTER_STT_LANGUAGE,
      prompt,
      keyterms: can.keyterms && keyterms.length > 0 ? keyterms : undefined,
      diarize: diarize || undefined,
      timestamps: can.timestamps,
    };
    return [{ id, fields }];
  });
  if (models.length === 0) {
    throw new AiError(
      diarize ? 'E_AI_NO_PROVIDER' : 'E_AI_TOO_LONG',
      diarize
        ? 'no model of the run separates speakers'
        : 'the chunk is longer than every model of the run takes',
    );
  }
  return models;
}

const ms = (seconds: number) => Math.round(seconds * 1000);

/**
 * The transcript with the provider's times in milliseconds. Words make `adapter_words` (each in the segment where it
 * starts; without segments, one per speaker turn); segments alone make `adapter_segments`; neither makes `none`.
 * Speakers become S1…Sn in the order they first speak, whatever the provider calls them (T2.1-92).
 */
export function resultOf(
  output: Transcription,
): Pick<SttResult, 'text' | 'timing' | 'segments' | 'langSpans' | 'flags'> {
  const text = output.text.trim();
  const speakers = new Map<string, string>();
  const speakerOf = (label: string | null) => {
    if (label === null) return undefined;
    let name = speakers.get(label);
    if (!name) {
      name = `S${String(speakers.size + 1)}`;
      speakers.set(label, name);
    }
    return name;
  };
  const byStart = <T extends { start: number }>(items: readonly T[]) =>
    [...items].sort((a, b) => a.start - b.start);
  const span = ({ start, end }: { start: number; end: number }) => ({
    start: ms(start),
    end: Math.max(ms(start), ms(end)),
  });

  const words = byStart(output.words)
    .filter(({ word }) => word.trim() !== '')
    .map(({ word, speaker, confidence, ...times }) => ({
      word: {
        ...span(times),
        w: word.trim(),
        ...(confidence !== null && { confidence }),
      } satisfies SttWord,
      speaker: speakerOf(speaker),
    }));
  const given = byStart(output.segments).map(
    ({ text: segmentText, speaker, ...times }): SttSegment => {
      const name = speakerOf(speaker);
      return { ...span(times), text: segmentText.trim(), ...(name && { speaker: name }) };
    },
  );

  let segments: SttSegment[];
  if (words.length > 0 && given.length > 0) {
    segments = given.map((segment) => ({ ...segment, words: [] }));
    for (const { word, speaker } of words) {
      // The segment that holds the start of the word; with none (gaps, overlaps), the last one begun before it.
      const into =
        segments.findLast(({ start, end }) => start <= word.start && word.start < end) ??
        segments.findLast(({ start }) => start <= word.start) ??
        segments[0];
      into?.words?.push(word);
      if (into && into.speaker === undefined && speaker) into.speaker = speaker;
    }
  } else if (words.length > 0) {
    segments = [];
    let turn: (SttSegment & { words: SttWord[] }) | undefined;
    for (const { word, speaker } of words) {
      if (!turn || turn.speaker !== speaker) {
        turn = {
          start: word.start,
          end: word.end,
          text: '',
          words: [],
          ...(speaker && { speaker }),
        };
        segments.push(turn);
      }
      turn.words.push(word);
      turn.end = Math.max(turn.end, word.end);
    }
    for (const segment of segments) {
      segment.text = (segment.words ?? []).map(({ w }) => w).join(' ');
    }
  } else {
    segments = given;
  }

  return {
    text,
    timing: words.length > 0 ? 'adapter_words' : given.length > 0 ? 'adapter_segments' : 'none',
    segments,
    langSpans: langSpansOf(text),
    flags: [],
  };
}
