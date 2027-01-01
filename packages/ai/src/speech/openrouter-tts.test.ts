// SPDX-License-Identifier: AGPL-3.0-only
// The `openrouter-tts` adapter against fake `/audio/speech` streams (03-ai §4.1, F3.3 Behavior 5 and 7a).
import { testId } from '@dawwen/testing';
import { describe, expect, test, vi } from 'vitest';
import { readSnapshot } from '../catalog/store.js';
import { createAiClient } from '../client/client.js';
import { speechCostOf } from '../client/speech.js';
import type { Override } from '../registry/override.js';
import { resolveTask } from '../registry/resolve.js';
import type { UsageRecord } from '../usage/usage.js';
import {
  createOpenRouterTts,
  GEMINI_TTS_VOICES,
  OPENROUTER_TTS,
  OPENROUTER_TTS_MAX_CHARS,
  pcmRateOf,
  TTS_INSTRUCTIONS,
  ttsAbilitiesOf,
} from './openrouter-tts.js';
import type { TtsCall, TtsRequest } from './tts.js';

const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const GEMINI = 'google/gemini-3.8-flash-lite-tts';
const GEMINI_FULL = 'google/gemini-3.8-flash-tts';
const ELEVEN = 'elevenlabs/eleven-v4-turbo';
const speak = (override: Override = {}) =>
  resolveTask('tts.speak', { env: override }, { catalog, now: new Date('2027-01-01') }).task;
const TASK = speak();
const TEXT = 'عندك ميتنج المورد الساعة تلاتة ونص';

const frame = (event: object) => `data: ${JSON.stringify(event)}\n\n`;
const audio = (...pieces: number[][]) =>
  pieces.map((piece) => ({
    type: 'speech.audio.delta',
    audio: Buffer.from(Uint8Array.from(piece)).toString('base64'),
  }));
const sse =
  (events: object[], headers: Record<string, string> = {}) =>
  () =>
    new Response(events.map(frame).join(''), {
      headers: { 'content-type': 'text/event-stream', 'x-generation-id': 'gen-1', ...headers },
    });
const fails = (status: number) => () =>
  new Response(JSON.stringify({ error: { code: status, message: 'nope' } }), { status });

function setUp(...replies: (() => Response)[]) {
  const bodies: Record<string, unknown>[] = [];
  const rows: UsageRecord[] = [];
  const client = createAiClient({
    apiKey: 'test-key',
    catalog: () => catalog,
    log: {
      record: (row) => {
        rows.push(row);
        return Promise.resolve();
      },
      complete: () => Promise.resolve(),
    },
    onError: vi.fn(),
    costDelaysMs: [0],
    random: () => 0,
    fetch: (_url, init = {}) => {
      if (typeof init.body === 'string') {
        bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      }
      const reply = replies.shift();
      if (!reply) return Promise.reject(new Error('One request too many'));
      return Promise.resolve(reply());
    },
  });
  const tts = createOpenRouterTts({ client, catalog: () => catalog });
  const request = (more: Partial<TtsRequest> = {}, call: Partial<TtsCall> = {}): TtsRequest => ({
    text: TEXT,
    voice: 'Kore',
    format: 'pcm16',
    signal: new AbortController().signal,
    ...more,
    call: {
      task: TASK,
      tenantId: testId(1),
      subject: { type: 'conversation', id: testId(2) },
      thirdParty: false,
      ...call,
    },
  });
  return { tts, request, bodies, rows };
}

describe('the adapter', () => {
  test('says what it is', () => {
    const { tts } = setUp();
    expect(tts).toMatchObject({
      id: OPENROUTER_TTS,
      zdr: true,
      capabilities: {
        streaming: true,
        formats: ['mp3', 'pcm16'],
        maxCharsPerRequest: OPENROUTER_TTS_MAX_CHARS,
        pcmSampleRate: 24_000,
      },
    });
  });

  test('the seed chain is two speech models of the catalog that it knows', () => {
    expect(TASK.models).toEqual([GEMINI, ELEVEN]);
    for (const model of TASK.models) {
      expect(catalog.get(model)?.path).toBe('audio.speech');
      expect(ttsAbilitiesOf(model).formats.length).toBeGreaterThan(0);
    }
  });

  test('lists the voices of its run once each', async () => {
    const { tts } = setUp();
    const voices = await tts.voices({
      task: speak({ primary: GEMINI, fallbacks: [GEMINI_FULL, ELEVEN] }),
    });
    expect(voices.map(({ id }) => id)).toEqual([...GEMINI_TTS_VOICES]);
    expect(voices[0]).toEqual({ id: 'Zephyr', locale: 'mul' });
  });
});

describe('stream', () => {
  test('pcm16 from the primary, with instructions, its sample rate and the model that read it', async () => {
    const { tts, request, bodies, rows } = setUp(
      sse(
        [...audio([1, 0], [2, 0]), { type: 'speech.audio.done', usage: { input_characters: 33 } }],
        {
          'x-audio-media-type': 'audio/pcm;rate=24000',
        },
      ),
    );
    const stream = await tts.stream?.(request({ style: 'warm' }));
    expect(stream).toMatchObject({
      format: 'pcm16',
      sampleRate: 24_000,
      provider: OPENROUTER_TTS,
      model: GEMINI,
    });
    const pieces: number[][] = [];
    for await (const piece of stream ?? []) pieces.push([...piece]);
    expect(pieces).toEqual([
      [1, 0],
      [2, 0],
    ]);
    expect(bodies).toEqual([
      expect.objectContaining({
        model: GEMINI,
        input: TEXT,
        voice: 'Kore',
        response_format: 'pcm',
        instructions: TTS_INSTRUCTIONS.warm,
        stream_format: 'sse',
        provider: { data_collection: 'deny' },
      }),
    ]);
    // Gemini takes no speed: the player changes it.
    expect(bodies[0]).not.toHaveProperty('speed');
    expect(rows).toEqual([
      expect.objectContaining({ chars: 33, status: 'done', servedModel: GEMINI }),
    ]);
  });

  test('mp3 skips Gemini, which has none, and ElevenLabs reads with its own voice, in Arabic, at its speed', async () => {
    const { tts, request, bodies } = setUp(
      sse([...audio([0xff, 0xfb]), { type: 'speech.audio.done' }]),
    );
    const stream = await tts.stream?.(request({ format: 'mp3', voice: 'Rachel', speed: 1.5 }));
    expect(stream).toMatchObject({ format: 'mp3', sampleRate: null, model: ELEVEN });
    for await (const piece of stream ?? []) expect([...piece]).toEqual([0xff, 0xfb]);
    expect(bodies).toEqual([
      expect.objectContaining({
        model: ELEVEN,
        voice: 'Rachel',
        response_format: 'mp3',
        // Clamped to what ElevenLabs takes.
        speed: 1.2,
        provider: { data_collection: 'deny', options: { elevenlabs: { language_code: 'ar' } } },
      }),
    ]);
    expect(bodies[0]).not.toHaveProperty('instructions');
  });

  test('a fallback reads with its configured voice when the asked voice is another model’s', async () => {
    const bodies: Record<string, unknown>[] = [];
    const client = createAiClient({
      apiKey: 'k',
      catalog: () => catalog,
      log: { record: () => Promise.resolve(), complete: () => Promise.resolve() },
      onError: vi.fn(),
      random: () => 0,
      fetch: (_url, init = {}) => {
        bodies.push(JSON.parse(init.body as string) as Record<string, unknown>);
        return Promise.resolve(
          bodies.length === 1
            ? fails(400)()
            : sse([...audio([1]), { type: 'speech.audio.done' }])(),
        );
      },
    });
    const tts = createOpenRouterTts({
      client,
      catalog: () => catalog,
      voices: { [ELEVEN]: 'Adam' },
    });
    const stream = await tts.stream?.({
      text: TEXT,
      voice: 'Kore',
      format: 'pcm16',
      signal: new AbortController().signal,
      call: { task: TASK, tenantId: testId(1), thirdParty: false },
    });
    for await (const _ of stream ?? []) void _;
    expect(bodies.map(({ model, voice }) => ({ model, voice }))).toEqual([
      { model: GEMINI, voice: 'Kore' },
      { model: ELEVEN, voice: 'Adam' },
    ]);
    expect(stream?.model).toBe(ELEVEN);
  });

  test('without a voice for the fallback, the fallback is not asked', async () => {
    const { tts, request, bodies } = setUp(fails(400));
    await expect(tts.stream?.(request())).rejects.toMatchObject({ code: 'E_AI_BAD_REQUEST' });
    expect(bodies.map(({ model }) => model)).toEqual([GEMINI]);
  });

  test('a Gemini voice that is not Google’s gets Gemini’s default voice', async () => {
    const { tts, request, bodies } = setUp(sse([...audio([1]), { type: 'speech.audio.done' }]));
    for await (const _ of (await tts.stream?.(request({ voice: 'NoSuchVoice' }))) ?? []) void _;
    expect(bodies[0]).toMatchObject({ model: GEMINI, voice: 'Kore' });
  });
});

describe('third-party text (D-027, F3.3 Behavior 7a)', () => {
  test('goes only to models with an endpoint that keeps nothing, with provider.zdr', async () => {
    const { tts, request, bodies, rows } = setUp(
      sse([...audio([1]), { type: 'speech.audio.done' }]),
    );
    const stream = await tts.stream?.(
      request({ format: 'mp3', voice: 'Rachel' }, { thirdParty: true }),
    );
    for await (const _ of stream ?? []) void _;
    expect(catalog.get(GEMINI)?.hasZdr).toBe(false);
    expect(bodies).toEqual([
      expect.objectContaining({
        model: ELEVEN,
        provider: expect.objectContaining({ zdr: true }) as object,
      }),
    ]);
    expect(rows).toEqual([expect.objectContaining({ zdr: true, thirdParty: true })]);
  });

  test('with no such model in the run, nothing is sent at all', async () => {
    const { tts, request, bodies, rows } = setUp();
    await expect(
      tts.synthesize(request({}, { models: [GEMINI], thirdParty: true })),
    ).rejects.toMatchObject({ code: 'E_AI_NO_PROVIDER' });
    await expect(
      tts.synthesize(request({}, { models: [GEMINI], strictPrivacy: true })),
    ).rejects.toMatchObject({ code: 'E_AI_NO_PROVIDER' });
    expect(bodies).toEqual([]);
    expect(rows).toEqual([]);
  });
});

describe('synthesize', () => {
  test('gives the whole audio with what it cost', async () => {
    const { tts, request, rows } = setUp(
      sse([
        ...audio([0xff, 0xfb], [0x90], [0x64]),
        { type: 'speech.audio.done', usage: { input_characters: 33 } },
      ]),
    );
    const result = await tts.synthesize(request({ format: 'mp3', voice: 'Rachel' }));
    expect(result).toEqual({
      data: Uint8Array.from([0xff, 0xfb, 0x90, 0x64]),
      format: 'mp3',
      sampleRate: null,
      provider: OPENROUTER_TTS,
      model: ELEVEN,
      characters: 33,
      costUsd: speechCostOf(catalog.get(ELEVEN), 33),
    });
    expect(rows).toHaveLength(1);
  });

  test('a failure in the middle fails the synthesis, with one row', async () => {
    const { tts, request, rows } = setUp(
      sse([...audio([1]), { type: 'error', error: { code: 502, message: 'nope' } }]),
    );
    await expect(tts.synthesize(request())).rejects.toMatchObject({ code: 'E_AI_UNAVAILABLE' });
    expect(rows).toEqual([expect.objectContaining({ status: 'failed', servedModel: GEMINI })]);
  });

  test('the caller’s signal cancels it', async () => {
    const stop = new AbortController();
    stop.abort();
    const { tts, request, bodies } = setUp();
    await expect(tts.synthesize(request({ signal: stop.signal }))).rejects.toMatchObject({
      code: 'E_AI_CANCELLED',
    });
    expect(bodies).toEqual([]);
  });
});

describe('refused before any request', () => {
  test.each([
    ['an empty text', { text: '  ' }, 'E_AI_BAD_REQUEST'],
    ['a speed outside 0.8 to 1.5', { speed: 2 }, 'E_AI_BAD_REQUEST'],
    ['a speed that is not a number', { speed: Number.NaN }, 'E_AI_BAD_REQUEST'],
    ['a text over the cap', { text: 'ا'.repeat(OPENROUTER_TTS_MAX_CHARS + 1) }, 'E_AI_TOO_LONG'],
  ] as const)('%s', async (_name, more, code) => {
    const { tts, request, bodies } = setUp();
    await expect(tts.synthesize(request(more))).rejects.toMatchObject({ code });
    expect(bodies).toEqual([]);
  });

  test('a task that is not tts.speak, or a run with models of other adapters', async () => {
    const { tts, request } = setUp();
    const other = resolveTask('stt.transcribe', {}, { catalog, now: new Date('2027-01-01') }).task;
    await expect(tts.synthesize(request({}, { task: other }))).rejects.toThrow('not a speech task');
    await expect(
      tts.synthesize(request({}, { models: ['google/gemini-3.8-flash'] })),
    ).rejects.toThrow('not speech models');
    const mixed = resolveTask(
      'tts.speak',
      { env: { primary: GEMINI, fallbacks: ['azure:ar-EG-SalmaNeural'] } },
      { catalog, now: new Date('2027-01-01'), hasDirect: () => true },
    ).task;
    expect(mixed.models).toEqual([GEMINI, 'azure:ar-EG-SalmaNeural']);
    await expect(tts.synthesize(request({}, { task: mixed }))).rejects.toThrow(
      'models of other adapters',
    );
    // A run of another adapter's models is refused too.
    await expect(
      tts.synthesize(request({}, { task: mixed, models: ['azure:ar-EG-SalmaNeural'] })),
    ).rejects.toThrow('not speech models');
  });
});

describe('pcmRateOf', () => {
  test('reads the rate OpenRouter names, else the model’s', () => {
    expect(pcmRateOf('audio/pcm;rate=16000', ELEVEN)).toBe(16_000);
    expect(pcmRateOf('audio/pcm; rate=44100', ELEVEN)).toBe(44_100);
    expect(pcmRateOf('audio/pcm', GEMINI)).toBe(24_000);
    expect(pcmRateOf(null, 'some/other-tts')).toBe(24_000);
  });
});
