// SPDX-License-Identifier: AGPL-3.0-only
// The speech providers that Dawwen calls directly, not through OpenRouter (03-ai §3.1, §4; F0.9 "Speech providers").
// Their keys are in `tenant_secrets` (kind `speech_key:<id>`), their switches in the owner's `ai_prefs`, and a chain names
// them with a provider-qualified id such as `elevenlabs:scribe_v2`. The connection test (T0.9-09) reads a 3-second
// Arabic sentence aloud with the provider's own voice and transcribes it back, so it proves both halves with one key and
// needs no recording in the repository. Never a word of the key in a result, an error or a log. Soniox (T2.1-93) hears
// through its async API: upload, create, wait, read, then delete what it left.
import { azureRegionSchema, SPEECH_PROVIDERS, type SpeechProvider } from '@dawwen/core';

/** Every provider offers both halves, so the round trip of the test works with its key alone. */
export const SPEECH_PROVIDER_IDS = SPEECH_PROVIDERS;
export type SpeechProviderId = SpeechProvider;

export const isSpeechProvider = (id: string): id is SpeechProviderId =>
  SPEECH_PROVIDER_IDS.some((known) => known === id);

/** The `tenant_secrets.kind` of a provider's key. */
export const speechKeyKind = (provider: SpeechProviderId) => `speech_key:${provider}`;

/** Longest key any of them issues, with room to spare: anything longer is pasted text, not a key. */
export const MAX_SPEECH_KEY_LENGTH = 512;

/** Azure keys belong to one region of its cloud. */
export const needsRegion = (provider: SpeechProviderId) => provider === 'azure';

/** About 3 seconds read aloud (F0.9). Egyptian, like what the owner says. */
export const SPEECH_TEST_SENTENCE = 'ده اختبار صغير من دوّن علشان نتأكد إن المفتاح شغّال';

/** For the whole round trip. */
export const SPEECH_TEST_TIMEOUT_MS = 20_000;
/** For the deletes after a probe (Soniox), which must run even when the probe was stopped. */
const SPEECH_TEST_TIDY_MS = 5000;

/**
 * The most that the probe reads of an answer: the audio of a 3-second sentence (base64 in JSON for Google) is well under
 * 2 MB, and a transcript well under 64 KB. Past it the read stops and the step fails with `provider_error`.
 */
export const SPEECH_TEST_MAX_BYTES = { speak: 2 * 1024 * 1024, transcribe: 64 * 1024 } as const;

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

/** The body of an answer, read up to its cap. */
type Body = Uint8Array<ArrayBuffer>;

/** Sends one request of the probe and reads its answer up to `max` bytes. */
type Call = (step: Step, max: number) => Promise<Body>;

interface Adapter {
  speak(key: string, region: string): Step;
  /** The audio from the answer of `speak`. */
  audio(body: Body): Audio;
  /** What the provider heard in `audio`. */
  hear(
    key: string,
    region: string,
    audio: Audio,
    call: Call,
    stop: AbortSignal,
    /** Like `call`, with its own short time: for the deletes after a probe that was stopped or ran out of time. */
    tidy: Call,
  ): Promise<string>;
}

/** The usual second half: one request, one answer. */
const oneRequest =
  (
    transcribe: (key: string, region: string, audio: Audio) => Step,
    heard: (body: Body) => string,
  ) =>
  async (key: string, region: string, audio: Audio, call: Call) =>
    heard(await call(transcribe(key, region, audio), SPEECH_TEST_MAX_BYTES.transcribe));

const json = (body: unknown): RequestInit => ({
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const withHeaders = (init: RequestInit, headers: Record<string, string>): RequestInit => ({
  ...init,
  method: 'POST',
  headers: { ...(init.headers as Record<string, string> | undefined), ...headers },
});

const bytesOf = (body: Body): Audio => body;
const jsonOf = (body: Body): unknown => JSON.parse(new TextDecoder().decode(body));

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

/** A premade voice of the Soniox SDK's examples; whether it reads Arabic is not documented (verify on first use). */
const SONIOX_VOICE = 'Adrian';
/** The async model of Soniox's examples (soniox-js examples/node/soniox_async.js). */
const SONIOX_ASYNC_MODEL = 'stt-async-v6';
const SONIOX_POLL_MS = 500;

/** Waits, or less when the probe is stopped (its time is up, or the caller left). */
const pause = (ms: number, stop: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    stop.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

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
    hear: oneRequest(
      (key, _region, audio) => {
        const form = new FormData();
        form.append('model_id', 'scribe_v1');
        form.append('language_code', 'ara');
        form.append('file', new Blob([audio], { type: 'audio/mpeg' }), 'sample.mp3');
        return {
          url: 'https://api.elevenlabs.io/v1/speech-to-text',
          init: { method: 'POST', headers: { 'xi-api-key': key }, body: form },
        };
      },
      (body) => textAt(jsonOf(body), 'text'),
    ),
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
    hear: oneRequest(
      (key, region, audio) => ({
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
      (body) => textAt(jsonOf(body), 'DisplayText'),
    ),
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
    audio: (body) => new Uint8Array(Buffer.from(textAt(jsonOf(body), 'audioContent'), 'base64')),
    hear: oneRequest(
      (key, _region, audio) => ({
        url: 'https://speech.googleapis.com/v1/speech:recognize',
        init: withHeaders(
          json({
            config: { encoding: 'LINEAR16', sampleRateHertz: 16_000, languageCode: 'ar-EG' },
            audio: { content: Buffer.from(audio).toString('base64') },
          }),
          { 'x-goog-api-key': key },
        ),
      }),
      (body) => {
        const results = field(jsonOf(body), 'results');
        return Array.isArray(results)
          ? results
              .map((result) => textAt(result, 'alternatives', 0, 'transcript'))
              .join(' ')
              .trim()
          : '';
      },
    ),
  },
  soniox: {
    // POST https://tts-rt.soniox.com/tts (soniox-js packages/core/src/tts-rest.ts). Arabic and the voice: verify on first use.
    speak: (key) => ({
      url: 'https://tts-rt.soniox.com/tts',
      init: withHeaders(
        json({
          model: 'tts-rt-v2',
          language: 'ar',
          voice: SONIOX_VOICE,
          audio_format: 'wav',
          text: SPEECH_TEST_SENTENCE,
        }),
        { authorization: `Bearer ${key}` },
      ),
    }),
    audio: bytesOf,
    hear: async (key, _region, audio, call, stop, tidy) => {
      const auth = { authorization: `Bearer ${key}` };
      const max = SPEECH_TEST_MAX_BYTES.transcribe;
      const api = 'https://api.soniox.com/v1';
      const form = new FormData();
      form.append('file', new Blob([audio], { type: 'audio/wav' }), 'sample.wav');
      const fileId = textAt(
        jsonOf(
          await call(
            { url: `${api}/files`, init: { method: 'POST', headers: auth, body: form } },
            max,
          ),
        ),
        'id',
      );
      if (!fileId) throw new StepFailure('provider_error');
      let jobId = '';
      try {
        const created = jsonOf(
          await call(
            {
              url: `${api}/transcriptions`,
              init: withHeaders(
                json({ model: SONIOX_ASYNC_MODEL, file_id: fileId, language_hints: ['ar'] }),
                auth,
              ),
            },
            max,
          ),
        );
        jobId = textAt(created, 'id');
        if (!jobId) throw new StepFailure('provider_error');
        let status = textAt(created, 'status');
        while (status === 'queued' || status === 'processing') {
          await pause(SONIOX_POLL_MS, stop);
          status = textAt(
            jsonOf(
              await call({ url: `${api}/transcriptions/${jobId}`, init: { headers: auth } }, max),
            ),
            'status',
          );
        }
        if (status !== 'completed') throw new StepFailure('provider_error');
        return textAt(
          jsonOf(
            await call(
              { url: `${api}/transcriptions/${jobId}/transcript`, init: { headers: auth } },
              max,
            ),
          ),
          'text',
        );
      } finally {
        // What the async API keeps until it is deleted (up to 30 days): deleted at once, also after a timeout or a
        // cancel, on a signal of its own (the probe's is aborted by then).
        for (const url of [jobId && `${api}/transcriptions/${jobId}`, `${api}/files/${fileId}`]) {
          if (url)
            await tidy({ url, init: { method: 'DELETE', headers: auth } }, max).catch(
              () => undefined,
            );
        }
      }
    },
  },
};

/** Reads a body up to `max` bytes; past it the stream is cancelled and the step fails. */
async function readCapped(response: Response, max: number): Promise<Body> {
  const declared = Number(response.headers.get('content-length'));
  if (declared > max || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    if (declared > max) throw new StepFailure('provider_error');
    return new Uint8Array(0);
  }
  const reader: ReadableStreamDefaultReader<Uint8Array> = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      throw new StepFailure('provider_error');
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return body;
}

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
  /** One request on `on`, and its body read up to the cap of the step. */
  const callOn =
    (on: () => AbortSignal) =>
    async ({ url, init }: Step, max: number): Promise<Body> => {
      const stop = on();
      let response: Response;
      try {
        // A redirect could carry the key header to another host: refused, not followed.
        response = await send(url, { ...init, redirect: 'error', signal: stop });
      } catch {
        throw new StepFailure(stop.aborted ? 'timeout' : 'unreachable');
      }
      if (!response.ok) {
        // Unread, so a body that repeats the request goes nowhere.
        await response.body?.cancel().catch(() => undefined);
        throw new StepFailure(failureOf(response.status));
      }
      try {
        return await readCapped(response, max);
      } catch (error) {
        if (error instanceof StepFailure) throw error;
        throw new StepFailure(stop.aborted ? 'timeout' : 'provider_error');
      }
    };
  const call = callOn(() => stop);
  /** Deletes after the probe get a few seconds of their own, even when the probe was stopped. */
  const tidy = callOn(() => AbortSignal.timeout(SPEECH_TEST_TIDY_MS));
  const parse = <T>(work: () => T) => {
    try {
      return work();
    } catch {
      throw new StepFailure('provider_error');
    }
  };

  if (needsRegion(provider) && !azureRegionSchema.safeParse(region).success) {
    return { ok: false, reason: 'request_rejected', step: 'speak', latencyMs: 0 };
  }
  const where = region ?? '';
  let step: 'speak' | 'transcribe' = 'speak';
  try {
    const spoken = await call(adapter.speak(key, where), SPEECH_TEST_MAX_BYTES.speak);
    const audio = parse(() => adapter.audio(spoken));
    if (audio.length === 0) throw new StepFailure('provider_error');
    step = 'transcribe';
    const heard = (await adapter.hear(key, where, audio, call, stop, tidy)).trim();
    if (!heard) throw new StepFailure('empty_transcript');
    return { ok: true, heard, latencyMs: now() - started };
  } catch (error) {
    const reason = error instanceof StepFailure ? error.reason : 'provider_error';
    return { ok: false, reason, step, latencyMs: now() - started };
  }
}
