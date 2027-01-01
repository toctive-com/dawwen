// SPDX-License-Identifier: AGPL-3.0-only
// The connection test of the direct speech providers (T0.9-09) with no network: each provider is a fetch that answers
// with the hand-authored answers of fixtures/speech-providers.json. Nothing here calls a provider.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  isSpeechProvider,
  SPEECH_PROVIDER_IDS,
  SPEECH_TEST_MAX_BYTES,
  SPEECH_TEST_SENTENCE,
  type SpeechProviderId,
  speechKeyKind,
  testSpeechProvider,
} from './providers.js';

interface Recorded {
  speak: { contentType: string; audioBase64?: string; json?: unknown };
  /** One answer; a list for a provider that hears in several requests (Soniox), `null` for an empty 204. */
  transcribe: unknown;
}
const fixtures = JSON.parse(
  readFileSync(join(import.meta.dirname, 'fixtures', 'speech-providers.json'), 'utf8'),
) as { synthetic: boolean; providers: Record<SpeechProviderId, Recorded> };

/** Made up, and long enough that any piece of it in a result would be noticed. */
const KEY = ['fake', 'speech', 'key', 'for', 'tests', 'only'].join('-');

interface Sent {
  url: string;
  headers: Headers;
  body: RequestInit['body'];
  redirect: RequestInit['redirect'];
  /** The request was sent already stopped. */
  aborted: boolean;
}

type Answer = (sent: Sent, index: number) => Response | Promise<Response>;

function fakeFetch(...answers: Answer[]) {
  const sent: Sent[] = [];
  const send: typeof fetch = async (input, init) => {
    const request = {
      url: input instanceof Request ? input.url : input.toString(),
      headers: new Headers(init?.headers),
      body: init?.body,
      redirect: init?.redirect,
      aborted: init?.signal?.aborted ?? false,
    };
    sent.push(request);
    const answer = answers[sent.length - 1];
    if (!answer) throw new Error('no more answers');
    return answer(request, sent.length - 1);
  };
  return { send, sent };
}

const recorded = (provider: SpeechProviderId): Answer[] => {
  const { speak, transcribe } = fixtures.providers[provider];
  const hearing = provider === 'soniox' ? (transcribe as unknown[]) : [transcribe];
  return [
    () =>
      speak.json === undefined
        ? new Response(Buffer.from(speak.audioBase64 ?? '', 'base64'), {
            headers: { 'content-type': speak.contentType },
          })
        : Response.json(speak.json),
    ...hearing.map(
      (answer): Answer =>
        () =>
          answer === null ? new Response(null, { status: 204 }) : Response.json(answer),
    ),
  ];
};

const run = (provider: SpeechProviderId, send: typeof fetch, region: string | null = null) => {
  let clock = 1_000;
  return testSpeechProvider({
    provider,
    key: KEY,
    region: provider === 'azure' ? (region ?? 'westeurope') : null,
    fetch: send,
    now: () => (clock += 400),
  });
};

/** The key may be in a request header (alone, or after `Bearer`), and nowhere else. */
function expectKeyOnlyInHeaders(sent: Sent[]) {
  for (const { url, headers, body } of sent) {
    expect(url).not.toContain(KEY);
    expect([...headers.values()].some((value) => value === KEY || value === `Bearer ${KEY}`)).toBe(
      true,
    );
    if (typeof body === 'string') expect(body).not.toContain(KEY);
  }
}

describe('the provider list', () => {
  test('names the kind of each key', () => {
    expect(SPEECH_PROVIDER_IDS.map(speechKeyKind)).toEqual([
      'speech_key:elevenlabs',
      'speech_key:azure',
      'speech_key:google',
      'speech_key:soniox',
    ]);
    expect(isSpeechProvider('azure')).toBe(true);
    expect(isSpeechProvider('openrouter')).toBe(false);
  });

  test('the fixtures are synthetic and cover every provider', () => {
    expect(fixtures.synthetic).toBe(true);
    expect(Object.keys(fixtures.providers).sort()).toEqual([...SPEECH_PROVIDER_IDS].sort());
  });
});

describe('a round trip that works', () => {
  test.each(SPEECH_PROVIDER_IDS)('%s: speaks the Arabic sentence, then hears it', async (id) => {
    const { send, sent } = fakeFetch(...recorded(id));
    const result = await run(id, send);
    expect(result).toMatchObject({ ok: true, latencyMs: 400 });
    expect(result.ok && result.heard).toContain('اختبار');
    expect(sent).toHaveLength(recorded(id).length);
    expectKeyOnlyInHeaders(sent);
    expect(JSON.stringify(result)).not.toContain(KEY);
  });

  test('ElevenLabs gets the sentence to read and the audio it made as a file', async () => {
    const { send, sent } = fakeFetch(...recorded('elevenlabs'));
    await run('elevenlabs', send);
    const [speak, hear] = sent as [Sent, Sent];
    expect(speak.url).toMatch(/^https:\/\/api\.elevenlabs\.io\/v1\/text-to-speech\//);
    expect(JSON.parse(speak.body as string)).toMatchObject({ text: SPEECH_TEST_SENTENCE });
    expect(hear.url).toBe('https://api.elevenlabs.io/v1/speech-to-text');
    const form = hear.body as FormData;
    expect(form.get('language_code')).toBe('ara');
    expect((form.get('file') as Blob).size).toBeGreaterThan(0);
  });

  test('Azure uses the region of the key and the Egyptian locale', async () => {
    const { send, sent } = fakeFetch(...recorded('azure'));
    await run('azure', send, 'uaenorth');
    const [speak, hear] = sent as [Sent, Sent];
    expect(speak.url).toBe('https://uaenorth.tts.speech.microsoft.com/cognitiveservices/v1');
    expect(speak.body).toContain(SPEECH_TEST_SENTENCE);
    expect(speak.body).toContain('ar-EG');
    expect(hear.url).toMatch(/^https:\/\/uaenorth\.stt\.speech\.microsoft\.com\/.*language=ar-EG/);
    expect(hear.headers.get('ocp-apim-subscription-key')).toBe(KEY);
  });

  test('Google gets the key in a header and joins the parts it heard', async () => {
    const { send, sent } = fakeFetch(...recorded('google'));
    const result = await run('google', send);
    expect(result).toMatchObject({
      ok: true,
      heard: 'ده اختبار صغير من دون علشان نتأكد إن المفتاح شغال',
    });
    const [speak, hear] = sent as [Sent, Sent];
    expect(speak.headers.get('x-goog-api-key')).toBe(KEY);
    expect(JSON.parse(hear.body as string)).toMatchObject({
      config: { languageCode: 'ar-EG', encoding: 'LINEAR16' },
    });
    expect(JSON.parse(hear.body as string)).toHaveProperty('audio.content');
  });
});

describe('Soniox (T2.1-93)', () => {
  test('reads aloud with its voice, then hears through the async API and deletes what it left', async () => {
    const { send, sent } = fakeFetch(...recorded('soniox'));
    const result = await run('soniox', send);
    expect(result).toMatchObject({ ok: true });
    expect(sent.map(({ url }) => url)).toEqual([
      'https://tts-rt.soniox.com/tts',
      'https://api.soniox.com/v1/files',
      'https://api.soniox.com/v1/transcriptions',
      'https://api.soniox.com/v1/transcriptions/0d9c6f7e-5a1b-4c3d-9e8f-000000000002',
      'https://api.soniox.com/v1/transcriptions/0d9c6f7e-5a1b-4c3d-9e8f-000000000002/transcript',
      'https://api.soniox.com/v1/transcriptions/0d9c6f7e-5a1b-4c3d-9e8f-000000000002',
      'https://api.soniox.com/v1/files/0d9c6f7e-5a1b-4c3d-9e8f-000000000001',
    ]);
    const [speak, , create] = sent as [Sent, Sent, Sent];
    expect(JSON.parse(speak.body as string)).toMatchObject({
      language: 'ar',
      text: SPEECH_TEST_SENTENCE,
    });
    expect(JSON.parse(create.body as string)).toEqual({
      model: 'stt-async-v6',
      file_id: '0d9c6f7e-5a1b-4c3d-9e8f-000000000001',
      language_hints: ['ar'],
    });
    for (const { headers } of sent) expect(headers.get('authorization')).toBe(`Bearer ${KEY}`);
  });

  test('a job that fails is a provider error, and its file and job are still deleted', async () => {
    const [speak, file, created] = recorded('soniox');
    const gone = () => new Response(null, { status: 204 });
    const { send, sent } = fakeFetch(
      speak!,
      file!,
      created!,
      () => Response.json({ id: 'job', status: 'error', error_type: 'invalid_audio' }),
      gone,
      gone,
    );
    expect(await run('soniox', send)).toMatchObject({
      ok: false,
      reason: 'provider_error',
      step: 'transcribe',
    });
    expect(sent.slice(-2).map(({ url }) => url)).toEqual([
      'https://api.soniox.com/v1/transcriptions/0d9c6f7e-5a1b-4c3d-9e8f-000000000002',
      'https://api.soniox.com/v1/files/0d9c6f7e-5a1b-4c3d-9e8f-000000000001',
    ]);
  });
});

describe('Soniox after a stopped probe (T2.1-93 review)', () => {
  test('the job and the file are still deleted, on a signal that is not the stopped one', async () => {
    const stop = new AbortController();
    const [speak, file, created] = recorded('soniox');
    const gone = () => new Response(null, { status: 204 });
    const { send, sent } = fakeFetch(
      speak!,
      file!,
      created!,
      () => {
        stop.abort();
        return Promise.reject(new DOMException('aborted', 'AbortError'));
      },
      gone,
      gone,
    );
    const result = await testSpeechProvider({
      provider: 'soniox',
      key: KEY,
      fetch: send,
      signal: stop.signal,
    });
    expect(result).toMatchObject({ ok: false, reason: 'timeout', step: 'transcribe' });
    const deletes = sent.slice(-2);
    expect(deletes.map(({ url }) => url)).toEqual([
      'https://api.soniox.com/v1/transcriptions/0d9c6f7e-5a1b-4c3d-9e8f-000000000002',
      'https://api.soniox.com/v1/files/0d9c6f7e-5a1b-4c3d-9e8f-000000000001',
    ]);
    expect(deletes.map(({ aborted }) => aborted)).toEqual([false, false]);
  });
});

describe('a round trip that fails', () => {
  const status =
    (code: number, body = ''): Answer =>
    () =>
      new Response(body, { status: code });

  test.each([
    [401, 'key_rejected'],
    [403, 'key_rejected'],
    [429, 'rate_limited'],
    [400, 'request_rejected'],
    [503, 'provider_error'],
  ] as const)('%i when speaking is %s', async (code, reason) => {
    const { send, sent } = fakeFetch(status(code));
    expect(await run('elevenlabs', send)).toMatchObject({ ok: false, reason, step: 'speak' });
    expect(sent).toHaveLength(1);
  });

  test('a key that may speak but not listen fails at the second step', async () => {
    const [speak] = recorded('google');
    const { send } = fakeFetch(speak!, status(403));
    expect(await run('google', send)).toMatchObject({
      ok: false,
      reason: 'key_rejected',
      step: 'transcribe',
    });
  });

  test('an answer that repeats the key is not passed on', async () => {
    const { send } = fakeFetch(status(401, `{"detail":"invalid api key ${KEY}"}`));
    const result = await run('elevenlabs', send);
    expect(JSON.stringify(result)).not.toContain(KEY);
  });

  test('a network error is unreachable, and its message is dropped', async () => {
    const { send } = fakeFetch(() => {
      throw new TypeError(`fetch failed for ${KEY}`);
    });
    const result = await run('azure', send);
    expect(result).toMatchObject({ ok: false, reason: 'unreachable', step: 'speak' });
    expect(JSON.stringify(result)).not.toContain(KEY);
  });

  test('silence is an empty transcript', async () => {
    const [speak] = recorded('azure');
    const { send } = fakeFetch(speak!, () =>
      Response.json({ RecognitionStatus: 'NoMatch', Offset: 0, Duration: 0 }),
    );
    expect(await run('azure', send)).toMatchObject({
      ok: false,
      reason: 'empty_transcript',
      step: 'transcribe',
    });
  });

  test('an answer it does not understand is a provider error', async () => {
    const { send } = fakeFetch(() => new Response('not json'));
    expect(await run('google', send)).toMatchObject({ ok: false, reason: 'provider_error' });
  });

  test('a call stopped by the caller is a timeout', async () => {
    const stop = new AbortController();
    const { send } = fakeFetch(
      (_, __) =>
        new Promise<Response>((_resolve, reject) => {
          stop.signal.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
          stop.abort();
        }),
    );
    const result = await testSpeechProvider({
      provider: 'elevenlabs',
      key: KEY,
      fetch: send,
      signal: stop.signal,
    });
    expect(result).toMatchObject({ ok: false, reason: 'timeout', step: 'speak' });
  });

  test.each([null, 'West Europe', 'evil.example.com/', 'a'])(
    'Azure with the region %j calls nobody',
    async (region) => {
      const { send, sent } = fakeFetch();
      const result = await testSpeechProvider({ provider: 'azure', key: KEY, region, fetch: send });
      expect(result).toMatchObject({ ok: false, reason: 'request_rejected' });
      expect(sent).toHaveLength(0);
    },
  );
});

describe('what the probe takes from the network', () => {
  test.each(SPEECH_PROVIDER_IDS)(
    '%s: a redirect is refused, so the key goes to no other host',
    async (id) => {
      const { send, sent } = fakeFetch(...recorded(id));
      await run(id, send);
      expect(sent.map(({ redirect }) => redirect)).toEqual(recorded(id).map(() => 'error'));
    },
  );

  test('a redirect that fetch refuses is a failure, not a call to the other host', async () => {
    const { send, sent } = fakeFetch(() => Promise.reject(new TypeError('fetch failed: redirect')));
    expect(await run('google', send)).toMatchObject({
      ok: false,
      reason: 'unreachable',
      step: 'speak',
    });
    expect(sent).toHaveLength(1);
  });

  /** A body that streams `size` bytes and records how much of it was read. */
  const endless = (size: number, chunk = 64 * 1024) => {
    const state = { pulled: 0, cancelled: false };
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (state.pulled >= size) return controller.close();
        state.pulled += chunk;
        controller.enqueue(new Uint8Array(chunk));
      },
      cancel() {
        state.cancelled = true;
      },
    });
    return { body, state };
  };

  test('audio past its cap stops the read and fails the step', async () => {
    const { body, state } = endless(64 * 1024 * 1024);
    const { send, sent } = fakeFetch(
      () => new Response(body, { headers: { 'content-type': 'audio/mpeg' } }),
    );
    expect(await run('elevenlabs', send)).toMatchObject({
      ok: false,
      reason: 'provider_error',
      step: 'speak',
    });
    expect(state.cancelled).toBe(true);
    expect(state.pulled).toBeLessThanOrEqual(SPEECH_TEST_MAX_BYTES.speak + 2 * 64 * 1024);
    expect(sent).toHaveLength(1);
  });

  test('a transcript past its cap fails the second step', async () => {
    const { body, state } = endless(1024 * 1024, 1024);
    const [speak] = recorded('elevenlabs');
    const { send } = fakeFetch(speak!, () => new Response(body));
    expect(await run('elevenlabs', send)).toMatchObject({
      ok: false,
      reason: 'provider_error',
      step: 'transcribe',
    });
    expect(state.cancelled).toBe(true);
    expect(state.pulled).toBeLessThanOrEqual(SPEECH_TEST_MAX_BYTES.transcribe + 2 * 1024);
  });

  test('a declared length past the cap is refused before reading', async () => {
    const { body, state } = endless(1024);
    const { send } = fakeFetch(
      () =>
        new Response(body, {
          headers: { 'content-length': String(SPEECH_TEST_MAX_BYTES.speak + 1) },
        }),
    );
    expect(await run('azure', send)).toMatchObject({ ok: false, reason: 'provider_error' });
    expect(state.pulled).toBeLessThanOrEqual(64 * 1024);
  });

  test('answers up to the cap are read whole', async () => {
    const [, transcribe] = recorded('elevenlabs');
    const audio = new Uint8Array(SPEECH_TEST_MAX_BYTES.speak).fill(1);
    const { send, sent } = fakeFetch(() => new Response(audio), transcribe!);
    expect(await run('elevenlabs', send)).toMatchObject({ ok: true });
    const form = sent[1]?.body as FormData;
    expect((form.get('file') as Blob).size).toBe(SPEECH_TEST_MAX_BYTES.speak);
  });
});
