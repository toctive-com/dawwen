// SPDX-License-Identifier: AGPL-3.0-only
// `client.speak`: streamed requests to `/audio/speech` with no network (03-ai §2.1, §4.1).
import { testId } from '@dawwen/testing';
import { describe, expect, test, vi } from 'vitest';
import { readSnapshot } from '../catalog/store.js';
import { resolveTask } from '../registry/resolve.js';
import type { LateUsage, UsageRecord } from '../usage/usage.js';
import { createAiClient } from './client.js';
import { AiError } from './errors.js';
import {
  charsOf,
  SPEECH_IDLE_MS,
  type SpeechFields,
  type SpeechRequest,
  speechCostOf,
} from './speech.js';

const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const GEMINI = 'google/gemini-3.8-flash-lite-tts';
const ELEVEN = 'elevenlabs/eleven-v4-turbo';
const TASK = resolveTask('tts.speak', {}, { catalog, now: new Date('2027-01-01') }).task;
const TEXT = 'عندك تلات حاجات النهارده';
const SECRET = 'a private sentence';
const PCM: SpeechFields = { voice: 'Kore', format: 'pcm', instructions: 'Read it.' };
const MP3: SpeechFields = { voice: 'Rachel', format: 'mp3', speed: 1.1 };
/** Little-endian samples and the start of an MP3 frame: not real speech, only bytes to pass through. */
const PCM_CHUNKS = [Uint8Array.from([0x00, 0x01, 0xff, 0x7f]), Uint8Array.from([0x10, 0x20])];
const MP3_CHUNKS = [Uint8Array.from([0xff, 0xfb, 0x90, 0x64]), Uint8Array.from([0x00, 0x0f])];

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const delta = (bytes: Uint8Array) => ({ type: 'speech.audio.delta', audio: b64(bytes) });
const done = (chars?: number, more: object = {}) => ({
  type: 'speech.audio.done',
  media_type: 'audio/pcm',
  ...(chars !== undefined && { usage: { input_characters: chars } }),
  ...more,
});
const frame = (event: object) => `data: ${JSON.stringify(event)}\n\n`;

type Reply = (init: RequestInit) => Response | Promise<Response>;

/** A stream of events that the test feeds by hand; it ends, fails or hangs when told. */
function feed(headers: Record<string, string> = {}) {
  let control!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      control = c;
    },
  });
  const encoder = new TextEncoder();
  let signal: AbortSignal | undefined;
  const reply: Reply = (init) => {
    signal = init.signal ?? undefined;
    signal?.addEventListener('abort', () => {
      try {
        control.error(signal?.reason);
      } catch {
        // Already closed.
      }
    });
    return new Response(body, {
      headers: {
        'content-type': 'text/event-stream',
        'x-generation-id': 'gen-live',
        ...headers,
      },
    });
  };
  return {
    reply,
    send: (event: object) => {
      control.enqueue(encoder.encode(frame(event)));
    },
    end: () => {
      control.close();
    },
    /** The line drops. */
    drop: () => {
      control.error(new TypeError('terminated'));
    },
    aborted: () => signal?.aborted ?? false,
  };
}

const sse =
  (events: object[], headers: Record<string, string> = {}): Reply =>
  () =>
    new Response(events.map(frame).join(''), {
      headers: { 'content-type': 'text/event-stream', 'x-generation-id': 'gen-1', ...headers },
    });
const fails =
  (status: number, error: object = {}, headers = {}): Reply =>
  () =>
    new Response(JSON.stringify({ error: { code: status, message: SECRET, ...error } }), {
      status,
      headers: { 'x-generation-id': 'gen-err', ...headers },
    });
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
  const speak = (more: Partial<SpeechRequest> = {}) =>
    client.speak({
      task: TASK,
      models: [
        { id: GEMINI, fields: PCM },
        { id: ELEVEN, fields: MP3 },
      ],
      tenantId: testId(1),
      userId: testId(3),
      subject: { type: 'conversation', id: testId(2) },
      text: TEXT,
      thirdParty: false,
      ...more,
    });
  return { speak, bodies, rows, completed, urls, headers };
}

async function readAll(stream: AsyncIterable<Uint8Array>) {
  const parts: number[][] = [];
  for await (const part of stream) parts.push([...part]);
  return parts;
}

/** Lets the stream and the row settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the request', () => {
  test('posts JSON to /audio/speech, asking for server-sent events', async () => {
    const { speak, bodies, urls, headers } = setUp(
      sse([delta(PCM_CHUNKS[0] ?? new Uint8Array()), done(24)]),
    );
    await readAll(await speak());
    expect(urls).toEqual(['https://openrouter.ai/api/v1/audio/speech']);
    expect(headers[0]?.get('authorization')).toBe('Bearer test-key');
    expect(headers[0]?.get('accept')).toBe('text/event-stream');
    expect(bodies[0]).toEqual({
      model: GEMINI,
      input: TEXT,
      voice: 'Kore',
      response_format: 'pcm',
      instructions: 'Read it.',
      stream_format: 'sse',
      session_id: expect.any(String) as string,
      provider: { data_collection: 'deny' },
    });
  });

  test('sends speed and provider options only when given, and ZDR for other people’s text', async () => {
    const { speak, bodies } = setUp(sse([delta(Uint8Array.from([1])), done()]));
    await readAll(
      await speak({
        models: [
          {
            id: ELEVEN,
            fields: { ...MP3, options: { elevenlabs: { language_code: 'ar' } } },
          },
        ],
        thirdParty: true,
      }),
    );
    expect(bodies[0]).toMatchObject({
      model: ELEVEN,
      voice: 'Rachel',
      response_format: 'mp3',
      speed: 1.1,
      provider: {
        data_collection: 'deny',
        zdr: true,
        options: { elevenlabs: { language_code: 'ar' } },
      },
    });
    expect(bodies[0]).not.toHaveProperty('instructions');
  });
});

describe('the audio', () => {
  test('pcm16 arrives piece by piece, decoded from base64, in order', async () => {
    const live = feed({ 'x-audio-media-type': 'audio/pcm;rate=24000' });
    const { speak, rows } = setUp(live.reply);
    const opening = speak();
    live.send(delta(PCM_CHUNKS[0] ?? new Uint8Array()));
    const answer = await opening;
    expect(answer).toMatchObject({ model: GEMINI, mediaType: 'audio/pcm;rate=24000', slow: false });
    // The first piece is there before the rest of the text is read.
    const iterator = answer[Symbol.asyncIterator]();
    expect([...((await iterator.next()).value as Uint8Array)]).toEqual([...(PCM_CHUNKS[0] ?? [])]);
    expect(rows).toEqual([]);
    live.send(delta(PCM_CHUNKS[1] ?? new Uint8Array()));
    expect([...((await iterator.next()).value as Uint8Array)]).toEqual([...(PCM_CHUNKS[1] ?? [])]);
    live.send(done(24));
    live.end();
    expect((await iterator.next()).done).toBe(true);
    expect(rows).toHaveLength(1);
  });

  test('mp3 comes through the same way', async () => {
    const { speak } = setUp(
      sse([
        delta(MP3_CHUNKS[0] ?? new Uint8Array()),
        delta(MP3_CHUNKS[1] ?? new Uint8Array()),
        done(),
      ]),
    );
    const answer = await speak({ models: [{ id: ELEVEN, fields: MP3 }] });
    expect(await readAll(answer)).toEqual(MP3_CHUNKS.map((chunk) => [...chunk]));
  });

  test('a provider that streams raw audio instead of events is read as it is', async () => {
    const { speak, rows } = setUp(
      () =>
        new Response(
          new Blob([MP3_CHUNKS[0] ?? new Uint8Array(), MP3_CHUNKS[1] ?? new Uint8Array()]),
          {
            headers: { 'content-type': 'audio/mpeg', 'x-generation-id': 'gen-raw' },
          },
        ),
    );
    const answer = await speak({ models: [{ id: ELEVEN, fields: MP3 }] });
    expect((await readAll(answer)).flat()).toEqual(MP3_CHUNKS.flatMap((chunk) => [...chunk]));
    expect(rows).toEqual([expect.objectContaining({ status: 'done', chars: charsOf(TEXT) })]);
  });

  test('events of other types, comments and empty pieces are skipped', async () => {
    const { speak } = setUp(
      () =>
        new Response(
          ': keep-alive\n\n' +
            frame({ type: 'speech.timestamps.delta', words: [] }) +
            frame(delta(new Uint8Array())) +
            frame(delta(Uint8Array.from([7]))) +
            'data: not json\n\n' +
            frame(done(24)),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    expect(await readAll(await speak())).toEqual([[7]]);
  });

  test('is read once', async () => {
    const { speak } = setUp(sse([delta(Uint8Array.from([1])), done()]));
    const answer = await speak();
    await readAll(answer);
    await expect(readAll(answer)).rejects.toThrow('read once');
  });
});

describe('the usage row', () => {
  test('is written once, when the stream ends, with the characters and an estimated cost', async () => {
    const { speak, rows, completed } = setUp(
      sse([delta(MP3_CHUNKS[0] ?? new Uint8Array()), done(24)]),
    );
    const answer = await speak({ models: [{ id: ELEVEN, fields: MP3 }] });
    await readAll(answer);
    await settle();
    const price = speechCostOf(catalog.get(ELEVEN), 24);
    expect(price).toBeCloseTo(24 * 0.00004, 10);
    expect(rows).toEqual([
      expect.objectContaining({
        tenantId: testId(1),
        userId: testId(3),
        subject: { type: 'conversation', id: testId(2) },
        task: TASK,
        chars: 24,
        audioSeconds: null,
        costUsd: price,
        costSource: 'estimated',
        inputTokens: null,
        outputTokens: null,
        servedModel: ELEVEN,
        generationId: 'gen-1',
        fallbackDepth: 1,
        ttftMs: expect.any(Number) as number,
        deadlineMs: TASK.timeoutMs,
        hedged: false,
        zdr: false,
        thirdParty: false,
        status: 'done',
        errorCode: null,
      }),
    ]);
    expect(answer.usage).toMatchObject({ chars: 24, costUsd: price, costSource: 'estimated' });
    // An estimate is a cost: nothing is asked of the generation later.
    expect(completed).toEqual([]);
  });

  test('counts characters itself when the provider does not, and takes a reported cost over the estimate', async () => {
    const { speak, rows } = setUp(
      sse([delta(Uint8Array.from([1])), done()]),
      sse([delta(Uint8Array.from([1])), done(undefined, { usage: { cost: 0.002 } })]),
    );
    await readAll(await speak({ models: [{ id: ELEVEN, fields: MP3 }] }));
    await readAll(await speak({ models: [{ id: ELEVEN, fields: MP3 }] }));
    expect(rows.map(({ chars, costUsd, costSource }) => ({ chars, costUsd, costSource }))).toEqual([
      {
        chars: charsOf(TEXT),
        costUsd: speechCostOf(catalog.get(ELEVEN), charsOf(TEXT)),
        costSource: 'estimated',
      },
      { chars: charsOf(TEXT), costUsd: 0.002, costSource: 'provider_reported' },
    ]);
  });

  test('a model priced by token gets its cost from the generation later', async () => {
    const { speak, rows } = setUp(sse([delta(Uint8Array.from([1])), done(24)]));
    await readAll(await speak());
    expect(rows[0]).toMatchObject({
      costUsd: null,
      costSource: null,
      generationId: 'gen-1',
      chars: 24,
    });
    expect(speechCostOf(catalog.get(GEMINI), 24)).toBeNull();
  });

  test('characters are code points, not UTF-16 units', () => {
    expect(charsOf('😀 ok')).toBe(4);
    expect(charsOf('تلاتة')).toBe(5);
  });
});

describe('failures before the first audio', () => {
  test('map to the pipeline’s codes, never quote the provider, and go to the next model', async () => {
    const { speak, rows, bodies } = setUp(fails(404), sse([delta(Uint8Array.from([9])), done(24)]));
    const answer = await speak();
    expect(answer.model).toBe(ELEVEN);
    await readAll(answer);
    expect(bodies.map(({ model }) => model)).toEqual([GEMINI, ELEVEN]);
    expect(
      rows.map(({ status, errorCode, servedModel, chars, costUsd, fallbackDepth }) => ({
        status,
        errorCode,
        servedModel,
        chars,
        costUsd,
        fallbackDepth,
      })),
    ).toEqual([
      // Nothing was read, so nothing is billed.
      {
        status: 'failed',
        errorCode: 'E_AI_NO_PROVIDER',
        servedModel: null,
        chars: null,
        costUsd: null,
        fallbackDepth: 0,
      },
      {
        status: 'done',
        errorCode: null,
        servedModel: ELEVEN,
        chars: 24,
        costUsd: speechCostOf(catalog.get(ELEVEN), 24),
        fallbackDepth: 1,
      },
    ]);
  });

  test('a transient failure is tried once more on the same model, then the next', async () => {
    const { speak, bodies, rows } = setUp(
      fails(503),
      fails(503),
      sse([delta(Uint8Array.from([1])), done()]),
    );
    await readAll(await speak());
    expect(bodies.map(({ model }) => model)).toEqual([GEMINI, GEMINI, ELEVEN]);
    expect(rows.map(({ errorCode }) => errorCode)).toEqual([
      'E_AI_UNAVAILABLE',
      'E_AI_UNAVAILABLE',
      null,
    ]);
  });

  test('a wrong key or no credit stops the walk', async () => {
    for (const [status, code] of [
      [401, 'E_AI_AUTH'],
      [402, 'E_AI_NO_CREDIT'],
    ] as const) {
      const { speak, bodies } = setUp(fails(status));
      const error = await speak().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AiError);
      expect(error).toMatchObject({ code });
      expect(String(error)).not.toContain(SECRET);
      expect(bodies).toHaveLength(1);
    }
  });

  test('the last model’s failure is thrown', async () => {
    const { speak, rows } = setUp(fails(400), fails(429, {}, { 'retry-after': '3' }));
    await expect(speak()).rejects.toMatchObject({ code: 'E_AI_RATE_LIMITED', retryAfterMs: 3000 });
    expect(rows).toHaveLength(2);
  });

  test('an error event before any audio, or a stream without audio, is a failure of that model', async () => {
    const { speak, rows } = setUp(
      sse([{ type: 'error', error: { code: 400, message: SECRET } }]),
      sse([done(24)]),
    );
    await expect(speak()).rejects.toMatchObject({ code: 'E_AI_BAD_ANSWER' });
    expect(rows.map(({ errorCode }) => errorCode)).toEqual(['E_AI_BAD_REQUEST', 'E_AI_BAD_ANSWER']);
  });

  test('no audio in time is a timeout, retried once', async () => {
    vi.useFakeTimers();
    try {
      const { speak, rows } = setUp(hangs, hangs, sse([delta(Uint8Array.from([1])), done()]));
      const opening = speak();
      await vi.advanceTimersByTimeAsync(TASK.timeoutMs);
      await vi.advanceTimersByTimeAsync(TASK.timeoutMs);
      const answer = await opening;
      expect(answer.model).toBe(ELEVEN);
      expect(rows.map(({ errorCode }) => errorCode)).toEqual(['E_AI_TIMEOUT', 'E_AI_TIMEOUT']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('failures after the first audio', () => {
  test('end the stream with an AiError, and no other model is asked', async () => {
    const live = feed();
    const { speak, rows, bodies } = setUp(live.reply);
    const opening = speak();
    live.send(delta(Uint8Array.from([1, 2])));
    const answer = await opening;
    const parts: number[][] = [];
    const reading = (async () => {
      for await (const part of answer) parts.push([...part]);
    })();
    live.send({ type: 'error', error: { code: 502, message: SECRET } });
    const error = await reading.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AiError);
    expect(error).toMatchObject({ code: 'E_AI_UNAVAILABLE' });
    expect(String(error)).not.toContain(SECRET);
    expect(parts).toEqual([[1, 2]]);
    expect(bodies).toHaveLength(1);
    // Audio was read, so the row has what was sent and what it cost.
    expect(rows).toEqual([
      expect.objectContaining({
        status: 'failed',
        errorCode: 'E_AI_UNAVAILABLE',
        servedModel: GEMINI,
        chars: charsOf(TEXT),
      }),
    ]);
  });

  test('a broken connection is E_AI_NETWORK, with one row', async () => {
    const live = feed();
    const { speak, rows } = setUp(live.reply);
    const opening = speak();
    live.send(delta(Uint8Array.from([1])));
    const answer = await opening;
    const iterator = answer[Symbol.asyncIterator]();
    await iterator.next();
    live.drop();
    await expect(iterator.next()).rejects.toMatchObject({ code: 'E_AI_NETWORK' });
    expect(rows).toEqual([
      expect.objectContaining({ status: 'failed', errorCode: 'E_AI_NETWORK' }),
    ]);
  });

  test('an event stream that closes without its end is cut short: E_AI_NETWORK, a failed row', async () => {
    const live = feed();
    const { speak, rows, bodies } = setUp(live.reply);
    const opening = speak();
    live.send(delta(Uint8Array.from([1])));
    const answer = await opening;
    const parts: number[][] = [];
    const reading = (async () => {
      for await (const part of answer) parts.push([...part]);
    })();
    live.send(delta(Uint8Array.from([2])));
    live.end();
    await expect(reading).rejects.toMatchObject({ code: 'E_AI_NETWORK' });
    expect(parts).toEqual([[1], [2]]);
    expect(bodies).toHaveLength(1);
    expect(rows).toEqual([
      expect.objectContaining({ status: 'failed', errorCode: 'E_AI_NETWORK', servedModel: GEMINI }),
    ]);
  });

  test('raw audio, which has no end event, is whole when its body ends', async () => {
    const { speak, rows } = setUp(
      () => new Response(Uint8Array.from([1, 2]), { headers: { 'content-type': 'audio/pcm' } }),
    );
    expect((await readAll(await speak())).flat()).toEqual([1, 2]);
    expect(rows).toEqual([expect.objectContaining({ status: 'done' })]);
  });

  test('silence between two pieces longer than the timeout is E_AI_TIMEOUT, with one row', async () => {
    vi.useFakeTimers();
    try {
      const live = feed();
      const { speak, rows } = setUp(live.reply);
      const opening = speak();
      live.send(delta(Uint8Array.from([1])));
      const answer = await opening;
      const iterator = answer[Symbol.asyncIterator]();
      await iterator.next();
      const next = iterator.next().catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(TASK.timeoutMs);
      expect(await next).toMatchObject({ code: 'E_AI_TIMEOUT' });
      expect(rows).toEqual([
        expect.objectContaining({ status: 'failed', errorCode: 'E_AI_TIMEOUT' }),
      ]);
      expect(live.aborted()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('cancellation', () => {
  test('the caller’s signal before any audio stops the request and the walk', async () => {
    const stop = new AbortController();
    const { speak, rows, bodies } = setUp(hangs, hangs);
    const opening = speak({ signal: stop.signal });
    await settle();
    stop.abort();
    await expect(opening).rejects.toMatchObject({ code: 'E_AI_CANCELLED' });
    expect(bodies).toHaveLength(1);
    expect(rows).toEqual([
      expect.objectContaining({
        status: 'cancelled',
        errorCode: 'E_AI_CANCELLED',
        chars: null,
        costUsd: null,
      }),
    ]);
  });

  test('the caller’s signal during the stream stops it, and the row is written once', async () => {
    const stop = new AbortController();
    const live = feed();
    const { speak, rows } = setUp(live.reply);
    const opening = speak({ signal: stop.signal, models: [{ id: ELEVEN, fields: MP3 }] });
    live.send(delta(Uint8Array.from([1])));
    const answer = await opening;
    const parts: number[][] = [];
    const reading = (async () => {
      for await (const part of answer) {
        parts.push([...part]);
        stop.abort();
      }
    })();
    await expect(reading).rejects.toMatchObject({ code: 'E_AI_CANCELLED' });
    await settle();
    expect(parts).toEqual([[1]]);
    expect(live.aborted()).toBe(true);
    // A stopped stream is billed for the text it was sent.
    expect(rows).toEqual([
      expect.objectContaining({
        status: 'cancelled',
        errorCode: 'E_AI_CANCELLED',
        servedModel: ELEVEN,
        chars: charsOf(TEXT),
        costSource: 'estimated',
      }),
    ]);
  });

  test('leaving the loop early stops the request and records it as cancelled, once', async () => {
    const live = feed();
    const { speak, rows } = setUp(live.reply);
    const opening = speak();
    live.send(delta(Uint8Array.from([1])));
    const answer = await opening;
    live.send(delta(Uint8Array.from([2])));
    for await (const part of answer) {
      expect([...part]).toEqual([1]);
      break;
    }
    await settle();
    expect(live.aborted()).toBe(true);
    expect(rows).toEqual([expect.objectContaining({ status: 'cancelled', servedModel: GEMINI })]);
  });

  test('a caller that stops without reading on still gets its one row', async () => {
    const stop = new AbortController();
    const live = feed();
    const { speak, rows } = setUp(live.reply);
    const opening = speak({ signal: stop.signal });
    live.send(delta(Uint8Array.from([1])));
    const answer = await opening;
    stop.abort();
    await settle();
    expect(rows).toEqual([expect.objectContaining({ status: 'cancelled' })]);
    await expect(readAll(answer)).rejects.toMatchObject({ code: 'E_AI_CANCELLED' });
    expect(rows).toHaveLength(1);
  });

  test('an answer nobody reads is reclaimed after the idle limit, not the silence timeout, with its row', async () => {
    vi.useFakeTimers();
    try {
      const live = feed();
      const { speak, rows } = setUp(live.reply);
      const opening = speak();
      live.send(delta(Uint8Array.from([1])));
      const answer = await opening;
      // Holding the first piece is the reader's time, not the provider's silence.
      await vi.advanceTimersByTimeAsync(TASK.timeoutMs);
      expect(live.aborted()).toBe(false);
      expect(rows).toEqual([]);
      await vi.advanceTimersByTimeAsync(SPEECH_IDLE_MS - TASK.timeoutMs);
      expect(live.aborted()).toBe(true);
      expect(rows).toEqual([
        expect.objectContaining({
          status: 'cancelled',
          errorCode: 'E_AI_CANCELLED',
          chars: charsOf(TEXT),
        }),
      ]);
      await expect(readAll(answer)).rejects.toMatchObject({ code: 'E_AI_CANCELLED' });
      expect(rows).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a reader that pauses longer than the silence timeout between pieces still gets all the audio', async () => {
    vi.useFakeTimers();
    try {
      const { speak, rows } = setUp(
        sse([...PCM_CHUNKS.map(delta), delta(Uint8Array.from([3])), done(24)]),
      );
      const answer = await speak();
      const parts: number[][] = [];
      for await (const part of answer) {
        parts.push([...part]);
        // Sentence N plays while N + 1 waits (T3.3-03).
        await vi.advanceTimersByTimeAsync(TASK.timeoutMs * 2);
      }
      expect(parts).toEqual([...PCM_CHUNKS.map((chunk) => [...chunk]), [3]]);
      expect(rows).toEqual([
        expect.objectContaining({ status: 'done', chars: 24, errorCode: null }),
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});
