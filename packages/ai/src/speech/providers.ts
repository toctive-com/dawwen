// SPDX-License-Identifier: AGPL-3.0-only
// The speech providers that Dawwen calls directly, not through OpenRouter (03-ai §3.1, §4; F0.9 "Speech providers").
// Their keys are in `tenant_secrets` (kind `speech_key:<id>`), their switches in the owner's `ai_prefs`, and a chain names
// them with a provider-qualified id such as `elevenlabs:scribe_v2`. The connection test (T0.9-09) reads a 3-second
// Arabic sentence aloud with the provider's own voice and transcribes it back, so it proves both halves with one key and
// needs no recording in the repository. Never a word of the key in a result, an error or a log.

/** Every provider offers both halves, so the round trip of the test works with its key alone. */
export const SPEECH_PROVIDER_IDS = ['elevenlabs', 'azure', 'google'] as const;
export type SpeechProviderId = (typeof SPEECH_PROVIDER_IDS)[number];

export const isSpeechProvider = (id: string): id is SpeechProviderId =>
  SPEECH_PROVIDER_IDS.some((known) => known === id);

/** The `tenant_secrets.kind` of a provider's key. */
export const speechKeyKind = (provider: SpeechProviderId) => `speech_key:${provider}`;

export interface SpeechProviderInfo {
  id: SpeechProviderId;
  /** Azure keys belong to one region of its cloud. */
  needsRegion: boolean;
  /** Longest key the provider issues, with room to spare; anything longer is pasted text, not a key. */
  maxKeyLength: number;
}

export const SPEECH_PROVIDERS: Readonly<Record<SpeechProviderId, SpeechProviderInfo>> = {
  elevenlabs: { id: 'elevenlabs', needsRegion: false, maxKeyLength: 200 },
  azure: { id: 'azure', needsRegion: true, maxKeyLength: 200 },
  google: { id: 'google', needsRegion: false, maxKeyLength: 200 },
};

/** An Azure region name such as `westeurope`: it becomes part of a host name, so nothing else may pass. */
export const AZURE_REGION = /^[a-z][a-z0-9]{2,30}$/;

/** About 3 seconds read aloud (F0.9). Egyptian, like what the owner says. */
export const SPEECH_TEST_SENTENCE = 'ده اختبار صغير من دوّن علشان نتأكد إن المفتاح شغّال';

/** For the whole round trip. */
export const SPEECH_TEST_TIMEOUT_MS = 20_000;

export type SpeechTestFailure =
  /** 401 or 403: the key is wrong, revoked, or lacks speech. */
  | 'key_rejected'
  | 'rate_limited'
  /** Another 4xx: such as a region that does not match the key. */
  | 'request_rejected'
  | 'provider_error'
  | 'timeout'
  | 'unreachable'
  /** Both calls answered, but nothing was heard. */
  | 'empty_transcript';

export type SpeechTestResult =
  | {
      ok: true;
      /** What the provider heard: the owner compares it with the sentence. */
      heard: string;
      latencyMs: number;
    }
  | { ok: false; reason: SpeechTestFailure; step: 'speak' | 'transcribe'; latencyMs: number };

export interface SpeechTestRequest {
  provider: SpeechProviderId;
  key: string;
  /** Azure only. */
  region?: string | null | undefined;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  now?: () => number;
}

/** Thrown inside the probe only; the result carries the reason, never a message from the network. */
class StepFailure extends Error {
  constructor(readonly reason: SpeechTestFailure) {
    super(reason);
  }
}

interface Step {
  url: string;
  init: RequestInit;
}

/** Bytes that a request body and a `Blob` take. */
type Audio = Uint8Array<ArrayBuffer>;

interface Adapter {
  speak(key: string, region: string): Step;
  /** The audio from the answer of `speak`. */
  audio(response: Response): Promise<Audio>;
  transcribe(key: string, region: string, audio: Audio): Step;
  heard(response: Response): Promise<string>;
}

const json = (body: unknown): RequestInit => ({
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const withHeaders = (init: RequestInit, headers: Record<string, string>): RequestInit => ({
  ...init,
  method: 'POST',
  headers: { ...(init.headers as Record<string, string> | undefined), ...headers },
});

const bytesOf = async (response: Response): Promise<Audio> =>
  new Uint8Array(await response.arrayBuffer());

/** Every answer is read through this: a field of the wrong type is an answer the probe does not understand. */
const field = (value: unknown, ...path: (string | number)[]): unknown =>
  path.reduce<unknown>(
    (at, key) =>
      typeof at === 'object' && at !== null ? (at as Record<string, unknown>)[key] : undefined,
    value,
  );
const textAt = (value: unknown, ...path: (string | number)[]) => {
  const found = field(value, ...path);
  return typeof found === 'string' ? found : '';
};

/** A premade voice of the ElevenLabs library; the multilingual model reads Arabic with any voice (verify on first use). */
const ELEVENLABS_VOICE = 'JBFqnCBsd6RMkjVDRZzb';

const ADAPTERS: Record<SpeechProviderId, Adapter> = {
  elevenlabs: {
    speak: (key) => ({
      url: `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICE}?output_format=mp3_22050_32`,
      init: withHeaders(
        json({
          text: SPEECH_TEST_SENTENCE,
          model_id: 'eleven_multilingual_v2',
          language_code: 'ar',
        }),
        { 'xi-api-key': key },
      ),
    }),
    audio: bytesOf,
    transcribe: (key, _region, audio) => {
      const form = new FormData();
      form.append('model_id', 'scribe_v1');
      form.append('language_code', 'ara');
      form.append('file', new Blob([audio], { type: 'audio/mpeg' }), 'sample.mp3');
      return {
        url: 'https://api.elevenlabs.io/v1/speech-to-text',
        init: { method: 'POST', headers: { 'xi-api-key': key }, body: form },
      };
    },
    heard: async (response) => textAt(await response.json(), 'text'),
  },
  azure: {
    speak: (key, region) => ({
      url: `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`,
      init: {
        method: 'POST',
        headers: {
          'ocp-apim-subscription-key': key,
          'content-type': 'application/ssml+xml',
          'x-microsoft-outputformat': 'riff-16khz-16bit-mono-pcm',
          'user-agent': 'dawwen',
        },
        body:
          `<speak version="1.0" xml:lang="ar-EG"><voice name="ar-EG-SalmaNeural">` +
          `${SPEECH_TEST_SENTENCE}</voice></speak>`,
      },
    }),
    audio: bytesOf,
    transcribe: (key, region, audio) => ({
      url:
        `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1` +
        '?language=ar-EG&format=simple',
      init: {
        method: 'POST',
        headers: {
          'ocp-apim-subscription-key': key,
          'content-type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
        },
        body: audio,
      },
    }),
    heard: async (response) => textAt(await response.json(), 'DisplayText'),
  },
  google: {
    // The key goes in a header, never in the address: addresses end up in logs and traces.
    speak: (key) => ({
      url: 'https://texttospeech.googleapis.com/v1/text:synthesize',
      init: withHeaders(
        json({
          input: { text: SPEECH_TEST_SENTENCE },
          voice: { languageCode: 'ar-XA' },
          audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: 16_000 },
        }),
        { 'x-goog-api-key': key },
      ),
    }),
    audio: async (response) =>
      new Uint8Array(Buffer.from(textAt(await response.json(), 'audioContent'), 'base64')),
    transcribe: (key, _region, audio) => ({
      url: 'https://speech.googleapis.com/v1/speech:recognize',
      init: withHeaders(
        json({
          config: { encoding: 'LINEAR16', sampleRateHertz: 16_000, languageCode: 'ar-EG' },
          audio: { content: Buffer.from(audio).toString('base64') },
        }),
        { 'x-goog-api-key': key },
      ),
    }),
    heard: async (response) => {
      const results = field(await response.json(), 'results');
      return Array.isArray(results)
        ? results
            .map((result) => textAt(result, 'alternatives', 0, 'transcript'))
            .join(' ')
            .trim()
        : '';
    },
  },
};

const failureOf = (status: number): SpeechTestFailure => {
  if (status === 401 || status === 403) return 'key_rejected';
  if (status === 429) return 'rate_limited';
  return status < 500 ? 'request_rejected' : 'provider_error';
};

/**
 * Reads the test sentence aloud with the provider and transcribes it back. Never throws: a failure is a reason, and
 * nothing the network said (whose text could hold the key or the request) leaves this function.
 */
export async function testSpeechProvider({
  provider,
  key,
  region,
  fetch: send = fetch,
  signal,
  now = Date.now,
}: SpeechTestRequest): Promise<SpeechTestResult> {
  const adapter = ADAPTERS[provider];
  const started = now();
  const deadline = AbortSignal.timeout(SPEECH_TEST_TIMEOUT_MS);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const call = async ({ url, init }: Step) => {
    let response: Response;
    try {
      response = await send(url, { ...init, signal: stop });
    } catch {
      throw new StepFailure(stop.aborted ? 'timeout' : 'unreachable');
    }
    if (!response.ok) {
      // Unread, so a body that repeats the request goes nowhere.
      await response.body?.cancel().catch(() => undefined);
      throw new StepFailure(failureOf(response.status));
    }
    return response;
  };
  const read = async <T>(work: () => Promise<T>) => {
    try {
      return await work();
    } catch {
      throw new StepFailure(stop.aborted ? 'timeout' : 'provider_error');
    }
  };

  if (SPEECH_PROVIDERS[provider].needsRegion && !AZURE_REGION.test(region ?? '')) {
    return { ok: false, reason: 'request_rejected', step: 'speak', latencyMs: 0 };
  }
  const where = region ?? '';
  let step: 'speak' | 'transcribe' = 'speak';
  try {
    const spoken = await call(adapter.speak(key, where));
    const audio = await read(() => adapter.audio(spoken));
    if (audio.length === 0) throw new StepFailure('provider_error');
    step = 'transcribe';
    const answer = await call(adapter.transcribe(key, where, audio));
    const heard = (await read(() => adapter.heard(answer))).trim();
    if (!heard) throw new StepFailure('empty_transcript');
    return { ok: true, heard, latencyMs: now() - started };
  } catch (error) {
    const reason = error instanceof StepFailure ? error.reason : 'provider_error';
    return { ok: false, reason, step, latencyMs: now() - started };
  }
}
