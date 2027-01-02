// SPDX-License-Identifier: AGPL-3.0-only
// `client.transcribe`: requests to `/audio/transcriptions` with no network (03-ai §1.5, §2.1, §3.1).
import { startTelemetry } from '@dawwen/observability';
import { testId } from '@dawwen/testing';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { readSnapshot } from '../catalog/store.js';
import type { Override } from '../registry/override.js';
import { resolveTask } from '../registry/resolve.js';
import type { LateUsage, UsageRecord } from '../usage/usage.js';
import { createAiClient } from './client.js';
import {
  type TranscriptionFields,
  type TranscriptionRequest,
  UPSTREAM_GRACE_MS,
  UPSTREAM_TIMEOUT_MS,
} from './transcription.js';

const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const SCRIBE = 'elevenlabs/scribe-v2';
const NOVA = 'deepgram/nova-3';
const MAI = 'microsoft/mai-transcribe-2.5';
const speech = (key: 'stt.transcribe' | 'stt.diarize', override: Override = {}) =>
  resolveTask(
    key,
    { env: { primary: SCRIBE, fallbacks: [NOVA, MAI], ...override } },
    { catalog, now: new Date('2026-12-29') },
  ).task;
const TASK = speech('stt.transcribe');
const START = Date.parse('2026-12-29T10:00:00Z');
const SECRET = 'a private sentence';
/** Not speech: an Ogg page header. */
const AUDIO = Uint8Array.from([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02]);
const WORDS: TranscriptionFields = { language: 'ar', timestamps: ['segment', 'word'] };

type Reply = (init: RequestInit) => Response | Promise<Response>;
const json =
  (body: object, status = 200, headers: Record<string, string> = {}): Reply =>
  () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'x-generation-id': 'gen-1', ...headers },
    });
const transcript = {
  text: 'عندي meeting بكرة',
  language: 'ar',
  duration: 2.4,
  segments: [{ id: 0, start: 0, end: 2.4, text: 'عندي meeting بكرة', speaker: 0 }],
  words: [
    { word: 'عندي', start: 0, end: 0.5, speaker: 'speaker_0', confidence: 0.92 },
    { word: 'meeting', start: 0.6, end: 1.3 },
    { word: 'بكرة', start: 1.5, end: 2.4, confidence: 0.4 },
  ],
  usage: { seconds: 2.4, cost: 0.000147 },
};
const answers = (body: object = transcript) => json(body);
const fails = (status: number, error: object = {}, headers = {}) =>
  json({ error: { code: status, message: SECRET, ...error } }, status, headers);
const hangs: Reply = ({ signal }) =>
  new Promise((_, reject) => {
    signal?.addEventListener('abort', () => {
      reject(signal.reason as Error);
    });
  });

function setUp(...replies: Reply[]) {
  const bodies: Record<string, unknown>[] = [];
  const rows: UsageRecord[] = [];
  const completed: [tenantId: string, id: string, usage: LateUsage][] = [];
  const urls: string[] = [];
  const headers: Headers[] = [];
  const client = createAiClient({
    apiKey: 'test-key',
    catalog: () => catalog,
    log: {
      record: (row) => {
        rows.push(row);
        return Promise.resolve();
      },
      complete: (...args) => {
        completed.push(args);
        return Promise.resolve();
      },
    },
    onError: vi.fn(),
    costDelaysMs: [0],
    random: () => 0,
    fetch: async (url, init = {}) => {
      urls.push(url as string);
      headers.push(new Headers(init.headers));
      if (typeof init.body === 'string') {
        bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      }
      const reply = replies.shift();
      if (!reply) throw new Error('One request too many');
      return reply(init);
    },
  });
  const transcribe = (more: Partial<TranscriptionRequest> = {}) =>
    client.transcribe({
      task: TASK,
      models: TASK.models.map((id) => ({ id, fields: WORDS })),
      tenantId: testId(1),
      subject: { type: 'capture', id: testId(2) },
      audio: { data: AUDIO, format: 'opus', seconds: 2.4 },
      thirdParty: false,
      ...more,
    });
  return { transcribe, bodies, rows, completed, urls, headers };
}

describe('the request', () => {
  test('posts the audio as base64 JSON to /audio/transcriptions, with what this model can do', async () => {
    const { transcribe, bodies, urls, headers } = setUp(answers());
    await transcribe({
      models: [
        {
          id: SCRIBE,
          fields: { ...WORDS, keyterms: ['التغليف', 'supplier'], prompt: 'قبلها', diarize: true },
        },
      ],
    });
    expect(urls).toEqual(['https://openrouter.ai/api/v1/audio/transcriptions']);
    expect(headers[0]?.get('authorization')).toBe('Bearer test-key');
    expect(bodies[0]).toEqual({
      model: SCRIBE,
      input_audio: { data: Buffer.from(AUDIO).toString('base64'), format: 'opus' },
      language: 'ar',
      prompt: 'قبلها',
      keyterms: ['التغليف', 'supplier'],
      diarize: true,
      response_format: 'verbose_json',
      timestamp_granularities: ['segment', 'word'],
      session_id: expect.stringMatching(/^[0-9a-f]{32}$/) as unknown,
      provider: { data_collection: 'deny' },
    });
  });

  test('without times or speakers asks for plain json and sends no empty fields', async () => {
    const { transcribe, bodies } = setUp(answers({ text: 'أيوه' }));
    await transcribe({ models: [{ id: SCRIBE, fields: { timestamps: [], keyterms: [] } }] });
    expect(Object.keys(bodies[0] ?? {}).sort()).toEqual([
      'input_audio',
      'model',
      'provider',
      'session_id',
    ]);
  });

  test.each([
    { thirdParty: true, strictPrivacy: false },
    { thirdParty: false, strictPrivacy: true },
  ])(
    'of other people, or under strict privacy, goes to zero-retention endpoints only (%o)',
    async (privacy) => {
      const { transcribe, bodies, rows } = setUp(answers());
      await transcribe(privacy);
      expect(bodies[0]?.['provider']).toEqual({ data_collection: 'deny', zdr: true });
      expect(rows[0]).toMatchObject({ zdr: true, thirdParty: privacy.thirdParty });
    },
  );

  test.each([{ thirdParty: true }, { strictPrivacy: true }])(
    '%o with only retaining models: nothing is sent and no row is written (D-027)',
    async (privacy) => {
      const { transcribe, bodies, rows } = setUp(answers());
      const call = transcribe({
        ...privacy,
        models: [{ id: 'openai/whisper-1', fields: WORDS }],
      });
      await expect(call).rejects.toMatchObject({ code: 'E_AI_NO_ZDR' });
      expect(bodies).toEqual([]);
      expect(rows).toEqual([]);
    },
  );

  test('third-party audio skips the retaining models of the run', async () => {
    const { transcribe, bodies } = setUp(answers());
    await transcribe({
      thirdParty: true,
      models: [
        { id: 'openai/whisper-1', fields: WORDS },
        { id: SCRIBE, fields: WORDS },
      ],
    });
    expect(bodies.map((body) => body['model'])).toEqual([SCRIBE]);
  });

  test('keeps the routing of the task that this endpoint knows', async () => {
    const task = speech('stt.transcribe', {
      routing: { order: ['azure'], ignore: ['groq'], sort: 'price' },
    });
    const { transcribe, bodies } = setUp(answers());
    await transcribe({ task, models: [{ id: SCRIBE, fields: WORDS }] });
    expect(bodies[0]?.['provider']).toEqual({
      order: ['azure'],
      ignore: ['groq'],
      data_collection: 'deny',
    });
  });
});

describe('the answer', () => {
  test('gives the times in seconds and speakers as text, and writes a row with the audio and the cost', async () => {
    const { transcribe, rows } = setUp(answers());
    const answer = await transcribe();
    expect(answer).toEqual({
      model: SCRIBE,
      slow: false,
      usage: expect.objectContaining({
        costUsd: 0.000147,
        costSource: 'provider_reported',
      }) as unknown,
      output: {
        text: 'عندي meeting بكرة',
        language: 'ar',
        duration: 2.4,
        segments: [{ start: 0, end: 2.4, text: 'عندي meeting بكرة', speaker: '0' }],
        words: [
          { word: 'عندي', start: 0, end: 0.5, speaker: 'speaker_0', confidence: 0.92 },
          { word: 'meeting', start: 0.6, end: 1.3, speaker: null, confidence: null },
          { word: 'بكرة', start: 1.5, end: 2.4, speaker: null, confidence: 0.4 },
        ],
      },
    });
    expect(rows).toEqual([
      expect.objectContaining({
        tenantId: testId(1),
        subject: { type: 'capture', id: testId(2) },
        task: TASK,
        audioSeconds: 2.4,
        costUsd: 0.000147,
        costSource: 'provider_reported',
        inputTokens: null,
        servedModel: SCRIBE,
        servedProvider: null,
        generationId: 'gen-1',
        fallbackDepth: 0,
        ttftMs: null,
        deadlineMs: TASK.timeoutMs,
        hedged: false,
        zdr: false,
        status: 'done',
        errorCode: null,
      }),
    ]);
  });

  test('takes the tokens of a model priced by tokens', async () => {
    const { transcribe, rows } = setUp(
      answers({ text: 'x', usage: { input_tokens: 83, output_tokens: 30, cost: 0.0005 } }),
    );
    await transcribe();
    expect(rows[0]).toMatchObject({ inputTokens: 83, outputTokens: 30, costUsd: 0.0005 });
  });

  test('without a cost has none, never one from the catalog, and asks OpenRouter for it later', async () => {
    const generation = json({
      data: { total_cost: 0.0002, model: SCRIBE, provider_name: 'ElevenLabs' },
    });
    const { transcribe, rows, completed, urls } = setUp(answers({ text: 'x' }), generation);
    const answer = await transcribe();
    expect(answer.usage).toMatchObject({ costUsd: null, costSource: null });
    expect(rows[0]).toMatchObject({ costUsd: null, generationId: 'gen-1' });
    await vi.waitFor(() => {
      expect(completed).toHaveLength(1);
    });
    expect(urls[1]).toBe('https://openrouter.ai/api/v1/generation?id=gen-1');
    expect(completed[0]?.[2]).toMatchObject({ costUsd: 0.0002, servedProvider: 'ElevenLabs' });
  });

  test('without a text is a bad answer, and the next model is asked', async () => {
    const { transcribe, rows } = setUp(answers({ segments: [] }), answers({ text: 7 }), answers());
    await expect(transcribe()).resolves.toMatchObject({ model: MAI });
    expect(rows.map(({ errorCode, servedModel }) => [errorCode, servedModel])).toEqual([
      ['E_AI_BAD_ANSWER', null],
      ['E_AI_BAD_ANSWER', null],
      [null, MAI],
    ]);
  });

  test('keeps the transcript when one word or segment is odd: no second model is paid for', async () => {
    const { transcribe, rows } = setUp(
      answers({
        text: 'a b c d',
        segments: [{ start: -0.2, end: 1, text: 'a b' }, { text: 'no times' }, 'junk'],
        words: [
          { word: 'a', start: -0.5, end: 0.4, confidence: 1.2 },
          { word: 'b', start: 0.5, end: 1, confidence: -0.1 },
          { word: 'c', start: 'soon', end: 1.5 },
          { word: 'd', start: 1.6, end: 2, confidence: 0.7 },
          null,
        ],
      }),
    );
    const answer = await transcribe();
    expect(rows).toHaveLength(1);
    expect(answer.output.segments).toEqual([{ start: 0, end: 1, text: 'a b', speaker: null }]);
    expect(answer.output.words).toEqual([
      { word: 'a', start: 0, end: 0.4, speaker: null, confidence: null },
      { word: 'b', start: 0.5, end: 1, speaker: null, confidence: null },
      { word: 'd', start: 1.6, end: 2, speaker: null, confidence: 0.7 },
    ]);
  });

  test('with lists of another form has no times, not a failure', async () => {
    const { transcribe } = setUp(answers({ text: 'x', segments: 'none', words: { a: 1 } }));
    await expect(transcribe()).resolves.toMatchObject({
      output: { text: 'x', segments: [], words: [] },
    });
  });

  test('with an error in a 200 is that error', async () => {
    const { transcribe, rows } = setUp(
      json({ error: { code: 502, message: SECRET, metadata: { error_type: 'timeout' } } }),
      answers(),
    );
    await transcribe();
    expect(rows[0]).toMatchObject({ errorCode: 'E_AI_TIMEOUT', status: 'failed' });
  });
});

describe('a failure', () => {
  test('that is transient is retried once at once on the same model, then the next model', async () => {
    const { transcribe, bodies, rows } = setUp(fails(503), fails(503), answers());
    await expect(transcribe()).resolves.toMatchObject({ model: NOVA });
    expect(bodies.map(({ model }) => model)).toEqual([SCRIBE, SCRIBE, NOVA]);
    expect(rows.map(({ fallbackDepth }) => fallbackDepth)).toEqual([0, 0, 1]);
  });

  test('of a field the model does not take (400) goes to the next model without a retry', async () => {
    const { transcribe, bodies } = setUp(fails(400), answers());
    await transcribe();
    expect(bodies.map(({ model }) => model)).toEqual([SCRIBE, NOVA]);
  });

  test('without a zero-retention endpoint (404) goes to the next model', async () => {
    const { transcribe, rows } = setUp(fails(404), answers());
    await transcribe({ thirdParty: true });
    expect(rows[0]).toMatchObject({ errorCode: 'E_AI_NO_PROVIDER' });
  });

  test.each([
    [401, 'E_AI_AUTH'],
    [402, 'E_AI_NO_CREDIT'],
  ])('of our account (%i) stops the run', async (status, code) => {
    const { transcribe, bodies } = setUp(fails(status), answers());
    await expect(transcribe()).rejects.toMatchObject({ code });
    expect(bodies).toHaveLength(1);
  });

  test('of every model is the last error, which says nothing of what was sent or answered', async () => {
    const { transcribe, rows } = setUp(fails(400), fails(400), fails(413));
    const error = await transcribe().catch((thrown: unknown) => thrown);
    expect(error).toMatchObject({ code: 'E_AI_TOO_LONG' });
    expect(String(error)).not.toContain(SECRET);
    expect(rows).toHaveLength(3);
  });

  test('when the caller stops is a cancelled row and no further model', async () => {
    const stop = new AbortController();
    const { transcribe, rows, bodies } = setUp(hangs, answers());
    const answer = transcribe({ signal: stop.signal });
    await vi.waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    stop.abort();
    await expect(answer).rejects.toMatchObject({
      code: 'E_AI_CANCELLED',
    });
    expect(rows).toMatchObject([{ status: 'cancelled', errorCode: 'E_AI_CANCELLED' }]);
  });

  test('marks the trace, which has no content', async () => {
    const exporter = new InMemorySpanExporter();
    const stop = startTelemetry({ service: 'test', environment: 'test', exporter });
    const { transcribe } = setUp(fails(400), answers());
    await transcribe();
    const spans = exporter.getFinishedSpans();
    await stop();
    expect(spans.map(({ status, attributes }) => [status.code, attributes['code']])).toEqual([
      [2, 'E_AI_BAD_REQUEST'],
      [0, undefined],
    ]);
    expect(spans[1]?.attributes).toMatchObject({ model_id: NOVA, fallback_depth: 1 });
    expect(JSON.stringify(spans.map(({ attributes }) => attributes))).not.toContain(SECRET);
  });

  test('needs a model', async () => {
    const { transcribe } = setUp();
    await expect(transcribe({ models: [] })).rejects.toThrow('no model to transcribe with');
  });
});

describe('the time of a request', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test('is at most the 60 s that OpenRouter gives the provider, plus the time for its error', async () => {
    const task = speech('stt.diarize');
    expect(task.timeoutMs).toBeGreaterThan(UPSTREAM_TIMEOUT_MS);
    const { transcribe, rows } = setUp(hangs, hangs, answers());
    const answer = transcribe({ task, models: task.models.map((id) => ({ id, fields: WORDS })) });
    const limit = UPSTREAM_TIMEOUT_MS + UPSTREAM_GRACE_MS;
    await vi.advanceTimersByTimeAsync(limit - 1);
    expect(rows).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(rows[0]).toMatchObject({ errorCode: 'E_AI_TIMEOUT', deadlineMs: limit });
    // A timeout is transient: once more on the same model, then the next.
    await vi.advanceTimersByTimeAsync(limit);
    await expect(answer).resolves.toMatchObject({ model: NOVA });
    expect(rows.map(({ servedModel, errorCode }) => [servedModel, errorCode])).toEqual([
      [null, 'E_AI_TIMEOUT'],
      [null, 'E_AI_TIMEOUT'],
      [NOVA, null],
    ]);
  });

  test('is shortened by the stage deadline, and an answer after it is slow', async () => {
    const late: Reply = (init) =>
      new Promise((resolve) => {
        globalThis.setTimeout(() => {
          resolve(answers()(init));
        }, 2000);
      });
    const { transcribe, rows } = setUp(hangs, late);
    const answer = transcribe({ deadline: { at: START + 5000, reserveMs: 1000 } });
    await vi.advanceTimersByTimeAsync(3999);
    expect(rows).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    // The retry has less than a second left before the deadline, so it gets the full timeout of the task.
    await vi.advanceTimersByTimeAsync(2000);
    await expect(answer).resolves.toMatchObject({ slow: true });
    expect(rows.map(({ deadlineMs }) => deadlineMs)).toEqual([4000, TASK.timeoutMs]);
  });
});
