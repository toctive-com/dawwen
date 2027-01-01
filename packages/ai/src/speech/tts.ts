// SPDX-License-Identifier: AGPL-3.0-only
// Text-to-speech behind one interface (03-ai §4.1, F3.3): every adapter (`openrouter-tts`, later the T3.3-90 winner)
// takes the same request and gives the same audio. The synthesis pipeline (T3.3-03) walks the cross-provider chain,
// caches the mp3 by `(text_hash, voice)` and serves the stream; this file only says what an adapter is.
import type { Deadline } from '../client/call.js';
import type { ResolvedTask } from '../registry/resolve.js';
import type { UsageSubject } from '../usage/usage.js';

/** `mp3` for what is cached and replayed; `pcm16` (16-bit little-endian mono) for live replies. */
export const TTS_FORMATS = ['mp3', 'pcm16'] as const;
export type TtsFormat = (typeof TTS_FORMATS)[number];

export const TTS_STYLES = ['warm', 'neutral', 'energetic'] as const;
export type TtsStyle = (typeof TTS_STYLES)[number];

/** F3.3 Behavior 6: the player offers 0.8× to 1.5×; a provider gets the same range. */
export const TTS_SPEED = { min: 0.8, max: 1.5 } as const;

/** The call around a synthesis: who pays, whose text it is, and how long it may take. */
export interface TtsCall {
  /** `tts.speak`, resolved by the registry. */
  task: ResolvedTask;
  /** The models of the chain this adapter serves, in order. Default: every model of the task. */
  models?: readonly string[] | undefined;
  tenantId: string;
  userId?: string | undefined;
  /** The conversation or the brief, for `ai_usage`. */
  subject?: UsageSubject | undefined;
  /**
   * The text quotes other people (a tainted turn, an `<external_content>` span): ZDR endpoints only (D-027, F3.3
   * Behavior 7a). Without one, nothing is sent and the call fails with `E_AI_NO_PROVIDER`.
   */
  thirdParty: boolean;
  strictPrivacy?: boolean | undefined;
  /** When the first audio must have started (03-ai §2.1 rule 1). */
  deadline?: Deadline | undefined;
}

export interface TtsRequest {
  /** Already in spoken form (F3.3 Behavior 3, `core/speech/spokenForm`): the adapter reads it as it is. */
  text: string;
  /** A voice of the adapter, as `voices()` lists them; the first model of the run that has it reads it. */
  voice: string;
  style?: TtsStyle | undefined;
  /** 0.8 to 1.5; 1 when absent. */
  speed?: number | undefined;
  format: TtsFormat;
  signal: AbortSignal;
  call: TtsCall;
}

export interface TtsVoice {
  id: string;
  /** BCP 47, such as `ar-EG`; `mul` for a voice that reads any language its model reads. */
  locale: string;
  gender?: 'female' | 'male' | undefined;
  styles?: readonly TtsStyle[] | undefined;
}

/** Audio of one whole text. The pipeline stores it (`t/{tenant_id}/tts/{id}.mp3`, T3.3-03). */
export interface TtsAudio {
  data: Uint8Array;
  format: TtsFormat;
  /** `pcm16` only: samples per second. */
  sampleRate: number | null;
  /** The adapter, such as `openrouter-tts`. */
  provider: string;
  /** The model that read it. */
  model: string;
  /** What `ai_usage.chars` holds: the characters that were sent. */
  characters: number;
  /** Null: not known yet; `ai_usage` gets it when the provider reports it. */
  costUsd: number | null;
}

/** Audio that arrives while it is made (spoken replies, time-to-first-audio < 800 ms, F3.3 Behavior 4). */
export interface TtsStream extends AsyncIterable<Uint8Array> {
  format: TtsFormat;
  sampleRate: number | null;
  provider: string;
  /** The model that is reading: the stream begins only once one has sent audio. */
  model: string;
}

export interface TtsCapabilities {
  streaming: boolean;
  formats: readonly TtsFormat[];
  /** The longest text one request takes. */
  maxCharsPerRequest: number;
  /** Samples per second of `pcm16`. */
  pcmSampleRate: number;
}

export interface TtsProvider {
  /** `openrouter-tts`, `azure`, `elevenlabs`, … */
  id: string;
  capabilities: TtsCapabilities;
  /**
   * May read text that quotes other people (D-027, F3.3 Behavior 7a). An adapter that can route to endpoints that keep
   * nothing says so, and then sends such text only there.
   */
  zdr: boolean;
  voices: (call: Pick<TtsCall, 'task' | 'models'>) => Promise<TtsVoice[]>;
  synthesize: (request: TtsRequest) => Promise<TtsAudio>;
  /**
   * Fails like `synthesize` until the first audio; after it, a failure ends the iteration with an `AiError` and no
   * other model is asked (audio has been played). Stopping the iteration or `signal` cancels the request.
   */
  stream?: ((request: TtsRequest) => Promise<TtsStream>) | undefined;
}
