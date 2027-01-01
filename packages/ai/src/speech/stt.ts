// SPDX-License-Identifier: AGPL-3.0-only
// Speech-to-text behind one interface (03-ai §3.1): every adapter (`openrouter-llm`, `openrouter-stt`, direct providers)
// takes the same request and gives the same `SttResult`. The `stt` stage (T2.1-06) walks the cross-provider chain.
import type { ResolvedTask } from '../registry/resolve.js';
import type { UsageSubject } from '../usage/usage.js';

/** The containers every seed audio model accepts (T2.1-91, verification note §6). The server sends Opus. */
export const AUDIO_FORMATS = ['wav', 'mp3', 'flac', 'ogg', 'opus', 'webm', 'm4a', 'aac'] as const;
export type AudioFormat = (typeof AUDIO_FORMATS)[number];

/** The audio of one request: a chunk of at most `maxSecondsPerRequest`, already in a format the adapter takes. */
export type AudioRef =
  | { data: Uint8Array; format: AudioFormat; durationMs: number }
  /** An object-storage key; the adapter reads it with the reader it was given. */
  | { key: string; format: AudioFormat; durationMs: number };

/** The call around a transcription: who pays, whose audio it is, and how long it may take. */
export interface SttCall {
  /** `stt.transcribe` or `stt.utterance`, resolved by the registry. */
  task: ResolvedTask;
  /**
   * The models of the chain this adapter serves, in order (the stage splits the provider-qualified chain into runs per
   * adapter, 03-ai §3.1). Default: every model of the task.
   */
  models?: readonly string[] | undefined;
  tenantId: string;
  userId?: string | undefined;
  /** The capture, for `ai_usage`. */
  subject?: UsageSubject | undefined;
  /** Audio of other people (`provenance ∈ {external, mixed}`, meetings): ZDR endpoints only (D-027, F2.1 Behavior 4a). */
  thirdParty: boolean;
  strictPrivacy?: boolean | undefined;
  /** The stage deadline (03-ai §2.1 rule 1). */
  deadline?: { at: number; reserveMs?: number | undefined } | undefined;
}

export interface SttRequest {
  audio: AudioRef;
  languageHint: 'ar-EG';
  /** Workspace vocabulary, people and project names (≤ 100, PII-free, provenance-gated by T2.1-03). */
  keyterms: readonly string[];
  /** The tail of the previous chunk, for continuity (03-ai §3.3 item 3). */
  contextText?: string | undefined;
  diarize?: boolean | undefined;
  maxSpeakers?: number | undefined;
  signal: AbortSignal;
  call: SttCall;
}

export interface SttWord {
  start: number;
  end: number;
  w: string;
  confidence?: number;
}

/** Milliseconds from the start of the audio. */
export interface SttSegment {
  start: number;
  end: number;
  text: string;
  speaker?: string;
  /** Only when the adapter gives one; most audio LLMs do not (03-ai §3.7 item 3). */
  confidence?: number;
  words?: SttWord[];
}

export type SttLang = 'ar' | 'en';

/** UTF-16 offsets into `SttResult.text`, end exclusive. */
export interface LangSpan {
  start: number;
  end: number;
  lang: SttLang;
}

/** Set by the §3.4 plausibility checks (T2.1-98) and the hallucination guard (T2.1-07). */
export const STT_FLAGS = ['low_quality', 'plausibility_fail', 'non_verbatim', 'msa_drift'] as const;
export type SttFlag = (typeof STT_FLAGS)[number];

/** Where the timestamps came from. LLM-emitted timestamps are never trusted for seeking (03-ai §3.7). */
export type SttTiming = 'adapter_words' | 'adapter_segments' | 'aligned' | 'none';

export interface SttResult {
  text: string;
  timing: SttTiming;
  segments: SttSegment[];
  /** Computed in code from script runs (`langSpansOf`), never emitted by a model. */
  langSpans: LangSpan[];
  flags: SttFlag[];
  /** The adapter, such as `openrouter-llm`. */
  provider: string;
  /** The model that answered. */
  model: string;
  /** Null: not known yet; `ai_usage` gets it when the provider reports it. */
  costUsd: number | null;
  audioSeconds: number;
}

export interface SttCapabilities {
  batch: boolean;
  streaming: boolean;
  diarization: boolean;
  wordTimestamps: boolean;
  keyterms: boolean;
  maxSecondsPerRequest: number;
}

/** How live audio is encoded (03-ai §3.2): raw 16-bit little-endian PCM, or a container the provider detects. */
export type SttStreamFormat =
  { encoding: 'pcm_s16le'; sampleRate: number; channels: 1 | 2 } | { encoding: 'auto' };

/** Live audio for a streaming adapter: agent turns and car-mode commands (`stt.utterance`, 03-ai §3.2). */
export interface SttStreamRequest extends Omit<SttRequest, 'audio'> {
  /** The audio as it is recorded. The stream ends when this iterable ends; `signal` cancels it. */
  audio: AsyncIterable<Uint8Array>;
  format: SttStreamFormat;
}

/** What was heard so far. `final` no longer changes; `pending` may still be revised by the provider. */
export interface SttPartial {
  kind: 'partial';
  final: string;
  pending: string;
}

/** The last event of a stream: the whole transcript, as `transcribe` would give it. */
export interface SttFinal {
  kind: 'final';
  result: SttResult;
}

export type SttStreamEvent = SttPartial | SttFinal;

export interface SttProvider {
  /** `openrouter-llm`, `openrouter-stt`, `elevenlabs`, `azure`, … */
  id: string;
  capabilities: SttCapabilities;
  /**
   * May receive third-party audio (D-027, 03-ai §3.1 provider eligibility). OpenRouter adapters are: they send
   * `provider.zdr: true` on such calls. A direct adapter is only when the provider keeps nothing on the route it uses;
   * it refuses third-party audio itself when it is not, whatever the chain walker does.
   */
  zdr: boolean;
  transcribe: (request: SttRequest) => Promise<SttResult>;
  /** Only when `capabilities.streaming`: partial results while the audio arrives, then one `final`. */
  stream?: (request: SttStreamRequest) => AsyncIterable<SttStreamEvent>;
}

const ARABIC = /\p{Script=Arabic}/u;
const LATIN = /\p{Script=Latin}/u;

/**
 * The language runs of a transcript (03-ai §3.1): Latin letters are `en`, Arabic-script letters `ar`, so Arabized
 * English such as «ميتنج» stays `ar`. Everything else (digits, punctuation, spaces, other scripts) belongs to the run
 * before it; what comes before the first letter belongs to the first run. The spans cover the whole text; a text
 * without letters (only digits, say) is one `ar` span, the language of the recordings.
 */
export function langSpansOf(text: string): LangSpan[] {
  const spans: LangSpan[] = [];
  for (let index = 0; index < text.length;) {
    const char = String.fromCodePoint(text.codePointAt(index) ?? 0);
    const lang: SttLang | undefined = ARABIC.test(char)
      ? 'ar'
      : LATIN.test(char)
        ? 'en'
        : undefined;
    const last = spans.at(-1);
    if (lang === undefined) {
      if (last) last.end = index + char.length;
    } else if (last?.lang === lang) {
      last.end = index + char.length;
    } else {
      spans.push({ start: last ? index : 0, end: index + char.length, lang });
    }
    index += char.length;
  }
  return spans.length === 0 && text.length > 0
    ? [{ start: 0, end: text.length, lang: 'ar' }]
    : spans;
}
