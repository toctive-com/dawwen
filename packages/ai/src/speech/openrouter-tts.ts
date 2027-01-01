// SPDX-License-Identifier: AGPL-3.0-only
// The `openrouter-tts` speech adapter (03-ai §4.1, F3.3 Behavior 5): the seed `tts.speak` chain
// (`google/gemini-3.8-flash-lite-tts`, then `elevenlabs/eleven-v4-turbo`) through `POST /api/v1/audio/speech`,
// streamed. Each model is asked only for what it takes (formats, voice, speed, instructions), because an unsupported
// field is a 400. Retries, the walk over the run, deadlines and the one `ai_usage` row per request are the client's.
// What each model takes is from OpenRouter's documentation and the T0.9-90 note, not from real calls: the first real
// call (T3.3-90) confirms it.
import type { AiClient } from '../client/client.js';
import { AiError } from '../client/errors.js';
import { isPrivate } from '../client/call.js';
import {
  charsOf,
  type SpeechAnswer,
  type SpeechFields,
  type SpeechFormat,
} from '../client/speech.js';
import { directProvider } from '../registry/override.js';
import type { ResolvedTask } from '../registry/resolve.js';
import type { Catalog } from '../registry/types.js';
import {
  TTS_SPEED,
  type TtsAudio,
  type TtsFormat,
  type TtsProvider,
  type TtsRequest,
  type TtsStream,
  type TtsStyle,
  type TtsVoice,
} from './tts.js';

export const OPENROUTER_TTS = 'openrouter-tts';

/**
 * The longest text of one request. A spoken reply is capped near 330 characters (F3.3 Behavior 2) and a brief
 * section near 1,900 (03-ai §1.2), so this is room, not a target; ElevenLabs v3 takes 5,000.
 */
export const OPENROUTER_TTS_MAX_CHARS = 5000;

/** The rate of `pcm` when OpenRouter does not name one: Gemini and Azure send 24 kHz mono. */
export const OPENROUTER_TTS_PCM_RATE = 24_000;

/** What one model takes. */
export interface TtsModelAbilities {
  formats: readonly TtsFormat[];
  /** Its own voices, when known; null: the voice is sent as given. */
  voices: readonly string[] | null;
  /** The voice it reads with when asked for a voice of another model (a fallback of the chain). */
  defaultVoice: string | null;
  /** The speeds it takes; null: it takes none, and the player changes the speed (F3.3 Behavior 6). */
  speed: { min: number; max: number } | null;
  /** It takes `instructions` (how to read). */
  instructions: boolean;
  /** `provider.options` of its requests. */
  options?: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined;
  /** Samples per second of its `pcm`. */
  pcmRate: number;
}

/** Google's prebuilt voices, every one multilingual (https://ai.google.dev/gemini-api/docs/speech-generation). */
export const GEMINI_TTS_VOICES = [
  'Zephyr',
  'Puck',
  'Charon',
  'Kore',
  'Fenrir',
  'Leda',
  'Orus',
  'Aoede',
  'Callirrhoe',
  'Autonoe',
  'Enceladus',
  'Iapetus',
  'Umbriel',
  'Algieba',
  'Despina',
  'Erinome',
  'Algenib',
  'Rasalgethi',
  'Laomedeia',
  'Achernar',
  'Alnilam',
  'Schedar',
  'Gacrux',
  'Pulcherrima',
  'Achird',
  'Zubenelgenubi',
  'Vindemiatrix',
  'Sadachbia',
  'Sadaltager',
  'Sulafat',
] as const;

/** Gemini speaks `pcm` and `wav` only (T0.9-90 note §3), so it cannot give an mp3. */
const GEMINI: TtsModelAbilities = {
  formats: ['pcm16'],
  voices: GEMINI_TTS_VOICES,
  defaultVoice: 'Kore',
  speed: null,
  instructions: true,
  pcmRate: 24_000,
};

/** ElevenLabs through OpenRouter: speed 0.7 to 1.2, Arabic by `language_code` (OpenRouter's TTS guide). */
const ELEVENLABS: TtsModelAbilities = {
  formats: ['mp3', 'pcm16'],
  voices: null,
  defaultVoice: null,
  speed: { min: 0.7, max: 1.2 },
  instructions: false,
  options: { elevenlabs: { language_code: 'ar' } },
  pcmRate: OPENROUTER_TTS_PCM_RATE,
};

/** The models of the seed chain and of the T3.3-90 bake-off on this path (03-ai §1.8, §4.2). */
export const OPENROUTER_TTS_MODELS: Readonly<Record<string, TtsModelAbilities>> = {
  'google/gemini-3.8-flash-lite-tts': GEMINI,
  'google/gemini-3.8-flash-tts': GEMINI,
  'elevenlabs/eleven-v4': ELEVENLABS,
  'elevenlabs/eleven-v4-turbo': ELEVENLABS,
  'elevenlabs/eleven-v3': ELEVENLABS,
  'elevenlabs/eleven-flash-v2.5': ELEVENLABS,
};
/** Any other model: the request every model takes. */
const PLAIN: TtsModelAbilities = {
  formats: ['mp3', 'pcm16'],
  voices: null,
  defaultVoice: null,
  speed: null,
  instructions: false,
  pcmRate: OPENROUTER_TTS_PCM_RATE,
};
export const ttsAbilitiesOf = (model: string): TtsModelAbilities =>
  OPENROUTER_TTS_MODELS[model] ?? PLAIN;

/**
 * How to read, for models that take instructions. Gemini TTS reads, it does not converse, but the verbatim rule of
 * 03-ai §4.1 is stated anyway: the round-trip check (T3.3-12) catches what it misses.
 */
export const TTS_INSTRUCTIONS: Readonly<Record<TtsStyle, string>> = {
  warm:
    'Read the text aloud exactly as written, word for word, in a warm, friendly Egyptian Arabic (Cairene) voice. ' +
    'Do not add, leave out, translate or answer anything. Keep English words in English.',
  neutral:
    'Read the text aloud exactly as written, word for word, in a calm, clear Egyptian Arabic (Cairene) voice. ' +
    'Do not add, leave out, translate or answer anything. Keep English words in English.',
  energetic:
    'Read the text aloud exactly as written, word for word, in a lively, upbeat Egyptian Arabic (Cairene) voice. ' +
    'Do not add, leave out, translate or answer anything. Keep English words in English.',
};

export interface OpenRouterTtsOptions {
  client: AiClient;
  /** To tell the speech models of a chain from those of other adapters, and which endpoints keep nothing. */
  catalog: () => Catalog;
  /** The voice each model reads with when the asked voice is another model's (a fallback of the chain). */
  voices?: Readonly<Record<string, string>> | undefined;
}

const FORMAT: Record<TtsFormat, SpeechFormat> = { mp3: 'mp3', pcm16: 'pcm' };

/** The sample rate OpenRouter names in the media type (`audio/pcm;rate=24000`), else the model's. */
export function pcmRateOf(mediaType: string | null, model: string): number {
  const rate = Number(/(?:^|;)\s*rate=(\d+)/i.exec(mediaType ?? '')?.[1]);
  return Number.isInteger(rate) && rate > 0 ? rate : ttsAbilitiesOf(model).pcmRate;
}

export function createOpenRouterTts(options: OpenRouterTtsOptions): TtsProvider {
  const { client, catalog } = options;

  /** The voice of a model, or undefined when it has none to offer for this request. */
  const voiceFor = (model: string, voice: string): string | undefined => {
    const own = ttsAbilitiesOf(model);
    if (own.voices ? own.voices.includes(voice) : !isVoiceOfAnother(model, voice)) return voice;
    return options.voices?.[model] ?? own.defaultVoice ?? undefined;
  };

  async function open(request: TtsRequest): Promise<{ stream: TtsStream; answer: SpeechAnswer }> {
    const { call, text, format, signal } = request;
    const speed = request.speed ?? 1;
    if (!(speed >= TTS_SPEED.min && speed <= TTS_SPEED.max)) {
      throw new AiError('E_AI_BAD_REQUEST', `a speed of ${String(speed)} is outside 0.8 to 1.5`);
    }
    if (text.trim() === '') throw new AiError('E_AI_BAD_REQUEST', 'there is no text to read');
    if (charsOf(text) > OPENROUTER_TTS_MAX_CHARS) {
      throw new AiError(
        'E_AI_TOO_LONG',
        `a text over ${String(OPENROUTER_TTS_MAX_CHARS)} characters is split before it is read`,
      );
    }
    const run = runOf(call.task, call.models, catalog());
    // Other people's words go only to endpoints that keep nothing: without one, nothing is sent (F3.3 Behavior 7a).
    const allowed = isPrivate(call) ? run.filter((model) => catalog().get(model)?.hasZdr) : run;
    const models = allowed.flatMap((id) => {
      const can = ttsAbilitiesOf(id);
      const voice = voiceFor(id, request.voice);
      if (!can.formats.includes(format) || voice === undefined) return [];
      const fields: SpeechFields = {
        voice,
        format: FORMAT[format],
        speed:
          can.speed && speed !== 1
            ? Math.min(can.speed.max, Math.max(can.speed.min, speed))
            : undefined,
        instructions: can.instructions ? TTS_INSTRUCTIONS[request.style ?? 'neutral'] : undefined,
        options: can.options,
      };
      return [{ id, fields }];
    });
    if (models.length === 0) {
      throw new AiError(
        'E_AI_NO_PROVIDER',
        allowed.length === 0
          ? 'no model of the run keeps nothing, and the text quotes other people'
          : `no model of the run reads ${format} with this voice`,
      );
    }
    const answer = await client.speak({
      task: call.task,
      models,
      tenantId: call.tenantId,
      userId: call.userId,
      subject: call.subject,
      text,
      thirdParty: call.thirdParty,
      strictPrivacy: call.strictPrivacy,
      signal,
      deadline: call.deadline,
    });
    const stream: TtsStream = {
      format,
      sampleRate: format === 'pcm16' ? pcmRateOf(answer.mediaType, answer.model) : null,
      provider: OPENROUTER_TTS,
      model: answer.model,
      [Symbol.asyncIterator]: () => answer[Symbol.asyncIterator](),
    };
    return { stream, answer };
  }

  return {
    id: OPENROUTER_TTS,
    capabilities: {
      streaming: true,
      formats: ['mp3', 'pcm16'],
      maxCharsPerRequest: OPENROUTER_TTS_MAX_CHARS,
      pcmSampleRate: OPENROUTER_TTS_PCM_RATE,
    },
    // Third-party text is sent with `provider.zdr: true`, and only to models with such an endpoint (D-027).
    zdr: true,

    voices({ task, models }) {
      const seen = new Set<string>();
      const voices: TtsVoice[] = [];
      for (const model of runOf(task, models, catalog())) {
        for (const id of ttsAbilitiesOf(model).voices ?? []) {
          if (seen.has(id)) continue;
          seen.add(id);
          voices.push({ id, locale: 'mul' });
        }
      }
      return Promise.resolve(voices);
    },

    stream: async (request) => (await open(request)).stream,

    async synthesize(request) {
      const { stream, answer } = await open(request);
      const parts: Uint8Array[] = [];
      for await (const part of stream) parts.push(part);
      const data = new Uint8Array(parts.reduce((size, part) => size + part.byteLength, 0));
      let at = 0;
      for (const part of parts) {
        data.set(part, at);
        at += part.byteLength;
      }
      return {
        data,
        format: stream.format,
        sampleRate: stream.sampleRate,
        provider: OPENROUTER_TTS,
        model: stream.model,
        characters: answer.usage?.chars ?? charsOf(request.text),
        costUsd: answer.usage?.costUsd ?? null,
      } satisfies TtsAudio;
    },
  };
}

/** A voice that another known model lists, such as a Gemini voice asked of ElevenLabs. */
const isVoiceOfAnother = (model: string, voice: string) =>
  Object.entries(OPENROUTER_TTS_MODELS).some(
    ([other, can]) => other !== model && (can.voices?.includes(voice) ?? false),
  );

/** The models of this adapter's run of the chain: speech models of the task, nothing else. */
function runOf(
  task: ResolvedTask,
  models: readonly string[] | undefined,
  catalog: Catalog,
): readonly string[] {
  if (task.key !== 'tts.speak') {
    throw new Error(`${OPENROUTER_TTS}: ${task.key} is not a speech task`);
  }
  const ours = (model: string) =>
    directProvider(model) === undefined &&
    catalog.get(model)?.path === 'audio.speech' &&
    task.models.includes(model);
  const run = models ?? task.models;
  if (run.length === 0 || !run.every(ours)) {
    throw new Error(
      models === undefined
        ? `${OPENROUTER_TTS}: the chain has models of other adapters; pass this run's models`
        : `${OPENROUTER_TTS}: the run [${models.join(', ')}] is not speech models of ${task.key}`,
    );
  }
  return run;
}
