// SPDX-License-Identifier: AGPL-3.0-only
import { startTelemetry } from '@dawwen/observability';
import { testId } from '@dawwen/testing';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { readSnapshot } from '../catalog/store.js';
import { TASK_KEYS, type TaskKey } from '../registry/defaults.js';
import type { Override } from '../registry/override.js';
import { type ResolvedTask, resolveTask } from '../registry/resolve.js';
import type { LateUsage, UsageRecord } from '../usage/usage.js';
import { type ChatRequest, createAiClient } from './client.js';
import { strictSchema } from './schema.js';

const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const taskOf = (key: TaskKey, override: Override = {}) =>
  resolveTask(key, { env: override }, { catalog, now: new Date('2026-12-20') }).task;

const [FLASH, TERRA, HAIKU] = taskOf('extract.items').models as [string, string, string];
// The first one cannot stop thinking, so it gets a request of its own.
const EXTRACT = taskOf('extract.items', { params: { reasoning: 'off' } });
const [, LUNA, GEMINI] = taskOf('agent.chat').models as [string, string, string];
const SECRET = 'a private sentence';
const usage = {
  prompt_tokens: 100,
  completion_tokens: 20,
  cost: 0.0012,
  prompt_tokens_details: { cached_tokens: 40, cache_write_tokens: 5 },
  completion_tokens_details: { reasoning_tokens: 8 },
};

type Reply = (init: RequestInit) => Response | Promise<Response>;
const json =
  (body: object, status = 200, headers: Record<string, string> = {}): Reply =>
  () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'x-generation-id': 'gen-1', ...headers },
    });
const says = (content: string, more: object = {}, model = FLASH) =>
  json({
    id: 'gen-1',
    model,
    provider: 'Test',
    choices: [{ finish_reason: 'stop', message: { content }, ...more }],
    usage,
  });
const fails = (status: number, error: object = {}, headers = {}) =>
  json({ error: { code: status, message: SECRET, ...error } }, status, headers);
/** Sends the pieces, and then ends, or waits until the request is stopped. */
const streams =
  (pieces: (object | string)[], hangs = false): Reply =>
  ({ signal }) => {
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        start(controller) {
          for (const piece of pieces) {
            const line = typeof piece === 'string' ? piece : `data: ${JSON.stringify(piece)}`;
            controller.enqueue(encoder.encode(`${line}\n\n`));
          }
          if (!hangs) controller.close();
          signal?.addEventListener('abort', () => {
            controller.error(signal.reason);
          });
        },
      }),
      { headers: { 'x-generation-id': 'gen-1' } },
    );
  };
const delta = (content: string, more: object = {}) => ({
  id: 'gen-1',
  model: HAIKU,
  choices: [{ finish_reason: null, delta: { content, ...more } }],
});
const end = (reason = 'stop') => ({
  id: 'gen-1',
  model: HAIKU,
  provider: 'Test',
  choices: [{ finish_reason: reason, delta: { content: '' } }],
  usage,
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
  const onError = vi.fn();
  const log = {
    record: vi.fn((row: UsageRecord) => {
      rows.push(row);
      return Promise.resolve();
    }),
    complete: (...args: (typeof completed)[number]) => {
      completed.push(args);
      return Promise.resolve();
    },
  };
  const client = createAiClient({
    apiKey: 'test-key',
    catalog: () => catalog,
    log,
    onError,
    costDelaysMs: [0, 0],
    random: () => 0,
    fetch: async (url, init = {}) => {
      urls.push(url as string);
      if (typeof init.body === 'string') {
        bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      }
      const reply = replies.shift();
      if (!reply) throw new Error('One request too many');
      return reply(init);
    },
  });
  const chat = <T = undefined>(more: Partial<ChatRequest<T>> = {}) =>
    client.chat<T>({
      task: EXTRACT,
      tenantId: testId(1),
      messages: [{ role: 'user', content: SECRET }],
      thirdParty: false,
      ...more,
    });
  return { chat, bodies, rows, completed, urls, onError, log };
}

const output = {
  name: 'result',
  schema: z.object({ title: z.string(), due: z.string().nullable() }),
};
const good = JSON.stringify({ title: 'x', due: null });

afterEach(() => {
  vi.useRealTimers();
});

describe('the request', () => {
  test('carries the settings of the task, and never allows a provider that keeps data', async () => {
    const { chat, bodies } = setUp(says(good));
    await chat({ output });
    expect(bodies[0]).toEqual({
      models: [FLASH],
      messages: [{ role: 'user', content: SECRET }],
      max_tokens: 2500,
      reasoning: { effort: 'low' },
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'result',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              due: { type: ['string', 'null'] },
            },
            required: ['title', 'due'],
            additionalProperties: false,
          },
        },
      },
      plugins: [{ id: 'response-healing' }],
      session_id: expect.stringMatching(/^[\da-f]{32}$/) as string,
      provider: {
        data_collection: 'deny',
        require_parameters: true,
        max_price: { prompt: '3.125', completion: '12' },
      },
    });
  });

  test.each<[Partial<ChatRequest>, true | undefined]>([
    [{ thirdParty: true }, true],
    [{ strictPrivacy: true }, true],
    [{}, undefined],
  ])('%o asks for zero retention: %s', async (more, zdr) => {
    const { chat, bodies, rows } = setUp(says('x'));
    await chat(more);
    expect((bodies[0]?.['provider'] as { zdr?: boolean }).zdr).toBe(zdr);
    expect(rows[0]).toMatchObject({ zdr: zdr ?? false, thirdParty: more.thirdParty ?? false });
  });

  test.each([
    ['agent.chat', {}, { sort: 'latency' }],
    ['nudge.compose', {}, { sort: 'price' }],
    ['nudge.compose', { sort: 'throughput', ignore: ['x'] }, { sort: 'throughput', ignore: ['x'] }],
    ['nudge.compose', { order: ['y'] }, { order: ['y'] }],
  ] as const)('%s with the routing %o', async (key, routing, expected) => {
    const { chat, bodies } = setUp(says('x'));
    await chat({ task: taskOf(key, { routing: routing as Override['routing'] }) });
    const {
      max_price: _,
      data_collection: __,
      ...rest
    } = bodies[0]?.['provider'] as object & {
      max_price: unknown;
      data_collection: unknown;
    };
    expect(rest).toEqual(expected);
  });

  test('the session is the same for the same conversation only', async () => {
    const { chat, bodies } = setUp(says('x'), says('x'), says('x'), says('x'));
    await chat({ session: 'a' });
    await chat({ session: 'a' });
    await chat({ session: 'b' });
    await chat({ session: 'a', tenantId: testId(2) });
    const ids = bodies.map((body) => body['session_id']);
    expect(ids[0]).toBe(ids[1]);
    expect(new Set(ids).size).toBe(3);
  });

  test('the last turn of a review has its own settings', async () => {
    const { chat, bodies } = setUp(says('x', {}, TERRA), says('x', {}, TERRA));
    await chat({ task: taskOf('review.weekly') });
    await chat({ task: taskOf('review.weekly'), commit: true });
    expect(bodies.map((body) => body['reasoning'])).toEqual([
      { effort: 'low' },
      { effort: 'medium' },
    ]);
  });

  test('leaves out the models that reject a schema with many nullable fields', async () => {
    const schema = (fields: number) =>
      z.object(
        Object.fromEntries(
          Array.from({ length: fields }, (_, i) => [`f${String(i)}`, z.string().nullable()]),
        ),
      );
    const asked = async (fields: number, task?: ResolvedTask) => {
      const { chat, bodies } = setUp(fails(400), fails(400), fails(400));
      const call = chat({ output: { name: 'x', schema: schema(fields) }, ...(task && { task }) });
      await expect(call).rejects.toThrow();
      return bodies.flatMap((body) => body['models']);
    };
    expect(await asked(16)).toContain(HAIKU);
    expect(await asked(17)).toEqual([FLASH, TERRA]);
    expect(await asked(17, { ...EXTRACT, models: [HAIKU] })).toEqual([]);

    // Anthropic counts the strict tools too. A task that reads untrusted input gets no tools, so an agent task here.
    const parameters = strictSchema(schema(17));
    const modelsWith = async (strict: boolean) => {
      const { chat, bodies } = setUp(fails(400), fails(400), fails(400));
      const tool = { name: 'x', description: 'x', parameters, strict };
      const tools = [{ type: 'function' as const, function: tool }];
      await expect(chat({ task: taskOf('agent.chat'), tools })).rejects.toThrow();
      return bodies.flatMap((body) => body['models']);
    };
    expect(await modelsWith(true)).not.toContain(HAIKU);
    expect(await modelsWith(false)).toContain(HAIKU);
  });
});

test.each(TASK_KEYS.filter((key) => key !== 'tts.speak'))(
  'the price limit of %s leaves in its default models',
  async (key) => {
    const { chat, bodies } = setUp(says('x'));
    const task = taskOf(key);
    await chat({ task });
    const { max_price: limit } = bodies[0]?.['provider'] as {
      max_price: { prompt: string; completion: string };
    };
    for (const model of task.models) {
      const { price } = catalog.get(model) ?? {};
      expect(Number(price?.['prompt']) * 1e6).toBeLessThanOrEqual(Number(limit.prompt));
      expect(Number(price?.['completion']) * 1e6).toBeLessThanOrEqual(Number(limit.completion));
    }
  },
);

describe('the answer', () => {
  test('is checked, and its cost recorded', async () => {
    const { chat, rows } = setUp(says(good));
    const subject = { type: 'capture', id: testId(5) } as const;
    const escalation = { from: 'agent.chat', rule: 2 };
    const answer = await chat({ output, userId: testId(2), subject, escalation });
    const cost = {
      inputTokens: 100,
      cachedTokens: 40,
      cacheWriteTokens: 5,
      outputTokens: 20,
      reasoningTokens: 8,
      costUsd: 0.0012,
      costSource: 'provider_reported',
    };
    expect(answer).toEqual({
      message: { role: 'assistant', content: good },
      output: { title: 'x', due: null },
      toolCalls: [],
      end: 'stop',
      model: FLASH,
      usage: cost,
      slow: false,
    });
    expect(rows).toEqual([
      {
        ...cost,
        id: expect.any(String) as string,
        tenantId: testId(1),
        userId: testId(2),
        subject,
        escalation,
        task: EXTRACT,
        audioSeconds: null,
        chars: null,
        servedModel: FLASH,
        servedProvider: 'Test',
        generationId: 'gen-1',
        fallbackDepth: 0,
        latencyMs: expect.any(Number) as number,
        ttftMs: null,
        deadlineMs: 30_000,
        hedged: false,
        zdr: false,
        thirdParty: false,
        status: 'done',
        errorCode: null,
      },
    ]);
  });

  test('the length of the audio it carried is recorded', async () => {
    const { chat, rows } = setUp(says('x'));
    await chat({ audioSeconds: 42.5 });
    expect(rows[0]).toMatchObject({ audioSeconds: 42.5 });
  });

  test('a fallback of OpenRouter is recorded, also under the name of a dated version', async () => {
    const { chat, rows } = setUp(says('x', {}, 'openai/gpt-6-luna-2026-11-02'));
    const answer = await chat({ task: taskOf('agent.chat') });
    expect(answer.model).toBe('openai/gpt-6-luna');
    expect(rows[0]).toMatchObject({
      fallbackDepth: 1,
      servedModel: 'openai/gpt-6-luna-2026-11-02',
    });
  });

  test('without a cost it is estimated from the prices', async () => {
    const { prompt, completion } = catalog.get(FLASH)?.price as Record<string, string>;
    const reply = { prompt_tokens: 1000, completion_tokens: 100 };
    const { chat } = setUp(
      json({
        model: FLASH,
        choices: [{ finish_reason: 'stop', message: { content: 'x' } }],
        usage: reply,
      }),
    );
    const answer = await chat();
    expect(answer.usage.costSource).toBe('estimated');
    expect(answer.usage.costUsd).toBeCloseTo(1000 * Number(prompt) + 100 * Number(completion), 9);
  });

  test('calls of tools and the thinking come back for the next turn', async () => {
    const call = { id: 'c1', type: 'function', function: { name: 'find', arguments: '{"q":"x"}' } };
    const reasoning_details = [{ type: 'reasoning.text', text: 'x', index: 0 }];
    const message = { content: null, tool_calls: [call], reasoning_details };
    const { chat, bodies } = setUp(
      json({ model: HAIKU, choices: [{ finish_reason: 'tool_calls', message }], usage }),
    );
    const tools = [
      { type: 'function', function: { name: 'find', description: 'd', parameters: {} } },
    ] as const;
    const answer = await chat({ task: taskOf('agent.chat'), tools });
    expect(answer).toMatchObject({
      end: 'tool_calls',
      toolCalls: [{ id: 'c1', name: 'find', input: { q: 'x' } }],
      message: { role: 'assistant', ...message },
    });
    expect(bodies[0]).toMatchObject({ tools, provider: { require_parameters: true } });
  });

  test('a text that reached the limit is returned as such', async () => {
    const { chat } = setUp(says('half', { finish_reason: 'length' }));
    expect(await chat()).toMatchObject({ end: 'cut_off', message: { content: 'half' } });
  });

  test('a cost that cannot be recorded does not lose the answer', async () => {
    const { chat, log, onError } = setUp(says('x'));
    log.record.mockRejectedValueOnce(new Error('down'));
    expect((await chat()).message.content).toBe('x');
    expect(onError).toHaveBeenCalledWith(new Error('down'));
  });
});

describe('a bad answer', () => {
  test('the same model gets one chance to correct it', async () => {
    const { chat, bodies, rows } = setUp(says('{"title":1}'), says(good));
    expect((await chat({ output })).output).toEqual({ title: 'x', due: null });
    expect(bodies[1]?.['models']).toEqual([FLASH]);
    const messages = bodies[1]?.['messages'] as { role: string; content: string }[];
    expect(messages.map(({ role }) => role)).toEqual(['user', 'assistant', 'user']);
    expect(messages[1]?.content).toBe('{"title":1}');
    expect(messages[2]?.content).toContain('title');
    expect(rows).toMatchObject([
      { status: 'failed', errorCode: 'E_AI_BAD_ANSWER', costUsd: 0.0012 },
      { status: 'done', errorCode: null },
    ]);
  });

  test('then the next model is asked, without the bad answer, and at last it fails', async () => {
    const bad = (model?: string) => says('no', {}, model);
    const { chat, bodies, rows } = setUp(
      bad(),
      bad(),
      bad(TERRA),
      bad(TERRA),
      bad(HAIKU),
      bad(HAIKU),
    );
    await expect(chat({ output })).rejects.toMatchObject({ code: 'E_AI_BAD_ANSWER' });
    expect(bodies.map((body) => (body['models'] as string[])[0])).toEqual([
      FLASH,
      FLASH,
      TERRA,
      TERRA,
      HAIKU,
      HAIKU,
    ]);
    expect(bodies[2]?.['messages']).toHaveLength(1);
    expect(rows.map(({ fallbackDepth }) => fallbackDepth)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  test.each([
    ['cut off', says('{"ti', { finish_reason: 'length' })],
    ['filtered', says('', { finish_reason: 'content_filter' })],
    ['declined', says('', { message: { content: null, refusal: SECRET } })],
    ['empty', says('')],
    [
      'a tool without JSON',
      says('', { message: { tool_calls: [{ id: 'a', function: { name: 'f', arguments: '{' } }] } }),
    ],
    ['an error inside', json({ choices: [{ error: { code: 429 }, finish_reason: 'error' }] })],
  ])('%s: the next model is asked at once', async (_, reply) => {
    const { chat, bodies } = setUp(reply, says(good, {}, TERRA));
    expect((await chat({ output })).model).toBe(TERRA);
    expect(bodies).toHaveLength(2);
  });

  test.each([
    ['an error instead', json({ error: { code: 502, message: SECRET } })],
    ['not JSON', () => new Response(`<html>${SECRET}`)],
    ['no answer', json({ choices: [] })],
  ])('%s: the same model once more, and then the next', async (_, reply) => {
    const { chat, bodies } = setUp(reply, reply, says(good, {}, TERRA));
    expect((await chat({ output })).model).toBe(TERRA);
    expect(bodies.map((body) => body['models'])).toEqual([[FLASH], [FLASH], [TERRA, HAIKU]]);
  });
});

describe('an error', () => {
  test.each([
    [fails(429, {}, { 'retry-after': '7' }), 'E_AI_RATE_LIMITED'],
    [fails(400), 'E_AI_BAD_REQUEST'],
    [fails(400, { metadata: { error_type: 'context_length_exceeded' } }), 'E_AI_TOO_LONG'],
    [fails(403, { metadata: { error_type: 'refusal' } }), 'E_AI_REFUSED'],
    [fails(404), 'E_AI_NO_PROVIDER'],
    [fails(403, { metadata: { reasons: ['x'], flagged_input: SECRET } }), 'E_AI_REFUSED'],
    [fails(403, { metadata: { error_type: 'permission_denied' } }), 'E_AI_NO_PROVIDER'],
    [
      fails(402, { metadata: { limit_source: 'openrouter_in_flight_budget' } }),
      'E_AI_RATE_LIMITED',
    ],
  ] as [Reply, string][])('%# of one model: the next one is asked', async (reply, errorCode) => {
    const { chat, rows } = setUp(reply, says('x', {}, TERRA));
    expect((await chat()).model).toBe(TERRA);
    expect(rows).toMatchObject([
      { status: 'failed', errorCode, servedModel: null, fallbackDepth: 0 },
      { status: 'done', fallbackDepth: 1 },
    ]);
  });

  test.each([
    [fails(500), 'E_AI_UNAVAILABLE'],
    [fails(504), 'E_AI_TIMEOUT'],
    [() => Promise.reject(new TypeError('fetch failed')), 'E_AI_NETWORK'],
  ] as [Reply, string][])(
    '%# of one model: once more at once, and then the next one',
    async (reply, errorCode) => {
      const { chat, rows } = setUp(reply, reply, says('x', {}, TERRA));
      expect((await chat()).model).toBe(TERRA);
      expect(rows).toMatchObject([
        { status: 'failed', errorCode, fallbackDepth: 0 },
        { status: 'failed', errorCode, fallbackDepth: 0 },
        { status: 'done', fallbackDepth: 1 },
      ]);
    },
  );

  test.each([
    [fails(401), 'E_AI_AUTH'],
    [fails(402), 'E_AI_NO_CREDIT'],
    [fails(403, { metadata: { limit_source: 'openrouter_key_limit' } }), 'E_AI_NO_CREDIT'],
    // As OpenRouter sent it on 2026-12-25 for a balance too low for max_tokens (T0.8-90).
    [
      fails(402, {
        code: 402,
        message: 'This request requires more credits, or fewer max_tokens.',
        metadata: {
          limit_source: 'openrouter_credits',
          remedy_hint: 'Add credits',
          provider_name: null,
        },
      }),
      'E_AI_NO_CREDIT',
    ],
  ])('%# of our account: nobody else is asked', async (reply, code) => {
    const { chat, bodies } = setUp(reply);
    await expect(chat()).rejects.toMatchObject({ code });
    expect(bodies).toHaveLength(1);
  });

  test('marks the trace of the call, which has no content', async () => {
    const exporter = new InMemorySpanExporter();
    const stop = startTelemetry({ service: 'test', environment: 'test', exporter });
    const { chat } = setUp(says(SECRET), says(SECRET), says(good, {}, TERRA));
    await chat({ output });
    const spans = exporter.getFinishedSpans();
    await stop();
    expect(spans.map(({ status, attributes }) => [status.code, attributes['code']])).toEqual([
      [2, 'E_AI_BAD_ANSWER'],
      [2, 'E_AI_BAD_ANSWER'],
      [0, undefined],
    ]);
    expect(spans[2]?.attributes).toMatchObject({
      model_id: TERRA,
      fallback_depth: 1,
      cost_usd: 0.0012,
    });
    expect(JSON.stringify(spans.map(({ attributes }) => attributes))).not.toContain(SECRET);
  });

  test('says nothing of what was sent or answered', async () => {
    const failing = fails(429, { metadata: { error_type: SECRET } }, { 'retry-after': '7' });
    const { chat } = setUp(failing, failing, failing);
    const error = await chat().catch((thrown: unknown) => thrown);
    expect(error).toMatchObject({
      message: 'E_AI_RATE_LIMITED: OpenRouter answered 429',
      retryAfterMs: 7000,
    });
  });

  test('a model that does not answer in time is left', async () => {
    const { chat, rows } = setUp(hangs, hangs, says('x', {}, TERRA));
    const task = { ...EXTRACT, timeoutMs: 20 };
    expect((await chat({ task })).model).toBe(TERRA);
    expect(rows.slice(0, 2)).toMatchObject([
      { status: 'failed', errorCode: 'E_AI_TIMEOUT' },
      { status: 'failed', errorCode: 'E_AI_TIMEOUT' },
    ]);
  });

  const three = [HAIKU, LUNA, GEMINI];
  test.each([
    ['too slow', [hangs, hangs], [three, three, [LUNA, GEMINI]]],
    [
      'cut off',
      [streams([{ ...delta('x'), choices: [{ finish_reason: 'length', delta: {} }] }])],
      [three, [LUNA, GEMINI]],
    ],
    ['rejected with the models after it', [fails(500), fails(500)], [three, three]],
  ])('a first model that is %s in a request for three', async (name, replies, asked) => {
    const { chat, bodies } = setUp(...replies, streams([delta('x'), end()]));
    const task = { ...taskOf('agent.chat'), timeoutMs: 20 };
    const answer = chat({ task, onText: () => undefined });
    const rejected = name.startsWith('rejected');
    await (rejected ? expect(answer).rejects.toMatchObject({ code: 'E_AI_UNAVAILABLE' }) : answer);
    expect(bodies.map((body) => body['models'])).toEqual(asked);
  });

  test('a stop by the caller ends it', async () => {
    const { chat, rows } = setUp(hangs);
    await expect(chat({ signal: AbortSignal.timeout(20) })).rejects.toMatchObject({
      code: 'E_AI_CANCELLED',
    });
    expect(rows).toMatchObject([{ status: 'cancelled', costUsd: null }]);
  });

  test('nothing is sent or recorded for a call that was stopped before', async () => {
    const { chat, rows, urls } = setUp();
    await expect(chat({ signal: AbortSignal.abort() })).rejects.toMatchObject({
      code: 'E_AI_CANCELLED',
    });
    expect([rows, urls]).toEqual([[], []]);
  });
});

describe('a stream', () => {
  const agent = { task: taskOf('agent.chat') };

  test('gives the text while it arrives', async () => {
    const { chat, bodies, rows } = setUp(
      streams([': OPENROUTER PROCESSING', delta('أهلا '), delta('بيك'), end(), 'data: [DONE]']),
    );
    const parts: string[] = [];
    const answer = await chat({ ...agent, onText: (text) => parts.push(text) });
    expect(parts).toEqual(['أهلا ', 'بيك']);
    expect(answer).toMatchObject({ end: 'stop', message: { content: 'أهلا بيك' } });
    expect(bodies[0]).toMatchObject({ stream: true });
    expect(rows).toMatchObject([
      { status: 'done', costUsd: 0.0012, ttftMs: expect.any(Number) as number },
    ]);
  });

  test('keeps a last piece without an end of line', async () => {
    const last = (text: string) =>
      new Response(`data: ${JSON.stringify(delta(text))}\n\ndata: ${JSON.stringify(end())}`);
    const { chat, rows } = setUp(() => last('x'));
    expect((await chat({ ...agent, onText: () => undefined })).end).toBe('stop');
    expect(rows).toMatchObject([{ status: 'done', costUsd: 0.0012 }]);
  });

  test('puts the pieces of the thinking together, with its signature', async () => {
    const thought = (more: object) =>
      delta('', { reasoning_details: [{ type: 'reasoning.text', index: 0, ...more }] });
    const secret = { type: 'reasoning.encrypted', data: 'abc', index: 1 };
    const { chat } = setUp(
      streams([
        thought({ text: 'one ', signature: null }),
        thought({ text: 'two', signature: null }),
        thought({ signature: 'sig' }),
        delta('', { reasoning_details: [secret] }),
        delta('x'),
        end(),
      ]),
    );
    const { message } = await chat({ ...agent, onText: () => undefined });
    expect(message.reasoning_details).toEqual([
      { type: 'reasoning.text', index: 0, text: 'one two', signature: 'sig' },
      secret,
    ]);
  });

  test('puts the pieces of a tool call together', async () => {
    const piece = (index: number, more: object) => delta('', { tool_calls: [{ index, ...more }] });
    const { chat } = setUp(
      streams([
        piece(0, { id: 'a', function: { name: 'find', arguments: '{"q":' } }),
        piece(0, { function: { arguments: '"x"}' } }),
        piece(2, { id: 'b', function: { name: 'list' } }),
        end('tool_calls'),
      ]),
    );
    expect((await chat({ ...agent, onText: () => undefined })).toolCalls).toEqual([
      { id: 'a', name: 'find', input: { q: 'x' } },
      { id: 'b', name: 'list', input: {} },
    ]);
  });

  test('may take longer than the limit, while pieces keep coming', async () => {
    const slow: Reply = () => {
      const pieces = ['a', 'b', 'c', 'd'].map((text) => delta(text));
      const encoder = new TextEncoder();
      return new Response(
        new ReadableStream({
          async pull(controller) {
            await new Promise((resolve) => setTimeout(resolve, 40));
            const piece = pieces.shift();
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(piece ?? end())}\n\n`));
            if (!piece) controller.close();
          },
        }),
      );
    };
    const { chat } = setUp(slow);
    const task = { ...agent.task, timeoutMs: 120 };
    expect((await chat({ task, onText: () => undefined })).message.content).toBe('abcd');
  });

  const broken = { error: { code: 502, message: SECRET }, choices: [{ finish_reason: 'error' }] };

  test('that breaks before the first text goes to the next models', async () => {
    const { chat } = setUp(streams([broken]), streams([broken]), streams([delta('x'), end()]));
    const task = taskOf('agent.chat', {
      params: { reasoning: 'low' },
      primary: FLASH,
      fallbacks: [HAIKU],
    });
    const many = { ...task, models: [FLASH, 'qwen/qwen3.8-omni-flash', HAIKU] };
    expect((await chat({ task: many, onText: () => undefined })).message.content).toBe('x');
  });

  test.each([
    ['breaks', [delta('x'), broken]],
    ['ends early', [delta('x')]],
  ])('that %s after it fails, because the text was shown', async (_, pieces) => {
    const { chat, bodies } = setUp(streams(pieces), json({}, 404), json({}, 404));
    const parts: string[] = [];
    await expect(chat({ onText: (text) => parts.push(text) })).rejects.toMatchObject({
      code: 'E_AI_UNAVAILABLE',
    });
    expect([parts, bodies.length]).toEqual([['x'], 1]);
  });

  const generation = {
    data: {
      total_cost: 0.002,
      provider_name: 'Test',
      model: HAIKU,
      native_tokens_prompt: 90,
      native_tokens_completion: 4,
    },
  };

  test('that was stopped gets its cost a little later', async () => {
    const { chat, rows, completed, urls } = setUp(
      streams([delta('x')], true),
      json({}, 404),
      json(generation),
    );
    const stop = new AbortController();
    await expect(
      chat({
        ...agent,
        signal: stop.signal,
        onText: () => {
          stop.abort();
        },
      }),
    ).rejects.toMatchObject({ code: 'E_AI_CANCELLED' });
    expect(rows).toMatchObject([{ status: 'cancelled', costUsd: null, generationId: 'gen-1' }]);
    await vi.waitFor(() => {
      expect(completed).toHaveLength(1);
    });
    expect(urls.at(-1)).toBe('https://openrouter.ai/api/v1/generation?id=gen-1');
    expect(completed[0]).toEqual([
      testId(1),
      rows[0]?.id,
      {
        servedModel: HAIKU,
        servedProvider: 'Test',
        inputTokens: 90,
        cachedTokens: null,
        outputTokens: 4,
        reasoningTokens: null,
        costUsd: 0.002,
      },
    ]);
  });
});
