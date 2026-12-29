// SPDX-License-Identifier: AGPL-3.0-only
// Deadlines, the one retry and second requests (03-ai §2.1 rules 1–3), on a fake clock and a fake OpenRouter.
import { testId } from '@dawwen/testing';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { readSnapshot } from '../catalog/store.js';
import type { TaskKey } from '../registry/defaults.js';
import type { Override } from '../registry/override.js';
import { resolveTask } from '../registry/resolve.js';
import type { LateUsage, UsageRecord } from '../usage/usage.js';
import { type ChatRequest, createAiClient } from './client.js';
import { createHedging, type Hedging } from './hedging.js';

const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const taskOf = (key: TaskKey, override: Override = {}) =>
  resolveTask(key, { env: override }, { catalog, now: new Date('2026-12-20') }).task;

// The first model cannot stop thinking, so it gets a request of its own.
const EXTRACT = taskOf('extract.items', { params: { reasoning: 'off' } });
const [FLASH, TERRA, HAIKU] = EXTRACT.models as [string, string, string];
const START = Date.parse('2026-12-29T08:00:00Z');

interface Call {
  models: string[];
  /** Ms on the fake clock when it was sent. */
  at: number;
  stopped: boolean;
}
type Reply = (signal: AbortSignal, generationId: string) => Promise<Response>;

/** Headers at once, then the answer after `ms`, unless the request is stopped first. */
const answers =
  (ms: number, model: string, cost = 0.001): Reply =>
  (signal, generationId) =>
    Promise.resolve(
      new Response(
        new ReadableStream({
          start(controller) {
            const send = () => {
              const body = {
                id: generationId,
                model,
                provider: 'Test',
                choices: [{ finish_reason: 'stop', message: { content: 'ok' } }],
                usage: { prompt_tokens: 100, completion_tokens: 10, cost },
              };
              controller.enqueue(new TextEncoder().encode(JSON.stringify(body)));
              controller.close();
            };
            if (ms === 0) {
              send();
              return;
            }
            const timer = setTimeout(send, ms);
            signal.addEventListener('abort', () => {
              clearTimeout(timer);
              controller.error(signal.reason);
            });
          },
        }),
        { headers: { 'x-generation-id': generationId } },
      ),
    );
/** An error of OpenRouter after `ms`. A timer of 0 ms would still wait for the next tick of the fake clock. */
const fails =
  (ms: number, status: number): Reply =>
  (signal, generationId) =>
    new Promise((resolve, reject) => {
      const answer = () => {
        const body = JSON.stringify({ error: { code: status, message: 'x' } });
        resolve(new Response(body, { status, headers: { 'x-generation-id': generationId } }));
      };
      if (ms === 0) {
        answer();
        return;
      }
      const timer = setTimeout(answer, ms);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(signal.reason as Error);
      });
    });
const never: Reply = (signal) =>
  new Promise((_, reject) => {
    signal.addEventListener('abort', () => {
      reject(signal.reason as Error);
    });
  });

function setUp(replies: Reply[], options: { hedging?: Hedging; random?: number } = {}) {
  const calls: Call[] = [];
  const rows: UsageRecord[] = [];
  const completed: [tenantId: string, id: string, usage: LateUsage][] = [];
  const onError = vi.fn();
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
    onError,
    costDelaysMs: [0],
    hedging: options.hedging,
    random: () => options.random ?? 0.5,
    fetch: (url, init = {}) => {
      const signal = init.signal ?? new AbortController().signal;
      const generation = /generation\?id=(.+)$/.exec(url as string)?.[1];
      if (generation) {
        const data = { total_cost: 0.0007, model: FLASH, native_tokens_prompt: 100 };
        return Promise.resolve(Response.json({ data: { ...data, id: generation } }));
      }
      const { models } = JSON.parse(init.body as string) as { models: string[] };
      const call = { models, at: Date.now() - START, stopped: false };
      calls.push(call);
      signal.addEventListener('abort', () => {
        call.stopped = true;
      });
      const reply = replies.shift();
      if (!reply) return Promise.reject(new Error('One request too many'));
      return reply(signal, `gen-${String(calls.length)}`);
    },
  });
  const chat = (more: Partial<ChatRequest> = {}) => {
    const answer = client.chat({
      task: EXTRACT,
      tenantId: testId(1),
      messages: [{ role: 'user', content: 'x' }],
      thirdParty: false,
      ...more,
    });
    // Checked later, after the clock moved.
    answer.catch(() => undefined);
    return answer;
  };
  return { chat, calls, rows, completed, onError };
}

/** A p90 of 3.6 s for the first model of `extract.items`, and room for second requests today. */
function hedgingFor(latencyMs = (index: number) => (index + 1) * 200, calls = 100, hedged = 0) {
  const hedging = createHedging({ now: Date.now });
  hedging.seed({
    latencies: Array.from({ length: 20 }, (_, index) => ({
      task: 'extract.items',
      model: FLASH,
      latencyMs: latencyMs(index),
    })),
    today: [{ task: 'extract.items', calls, hedged }],
  });
  return hedging;
}

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a deadline', () => {
  test('shortens the timeout to what is left before it, less the reserve', async () => {
    const { chat, calls, rows } = setUp([never, answers(100, TERRA)]);
    const answer = chat({ deadline: { at: START + 5000, reserveMs: 1000 } });
    await vi.advanceTimersByTimeAsync(3999);
    expect(calls).toMatchObject([{ stopped: false }]);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toMatchObject([{ stopped: true }]);
    expect(rows[0]).toMatchObject({
      status: 'failed',
      errorCode: 'E_AI_TIMEOUT',
      deadlineMs: 4000,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(answer).resolves.toMatchObject({ slow: false });
  });

  test('once passed, the request gets the full timeout and the answer is slow', async () => {
    const { chat, calls, rows } = setUp([never, answers(2000, FLASH)]);
    const answer = chat({ deadline: { at: START + 5000, reserveMs: 1000 } });
    await vi.advanceTimersByTimeAsync(4000);
    // The retry 150 ms later has less than a second left: the full 30 s.
    await vi.advanceTimersByTimeAsync(150);
    expect(calls.map(({ at }) => at)).toEqual([0, 4150]);
    await vi.advanceTimersByTimeAsync(2000);
    await expect(answer).resolves.toMatchObject({ model: FLASH, slow: true });
    expect(rows.map(({ deadlineMs }) => deadlineMs)).toEqual([4000, EXTRACT.timeoutMs]);
  });

  test('far away, the timeout of the task holds', async () => {
    const { chat, rows } = setUp([answers(10, FLASH)]);
    const answer = chat({ deadline: { at: START + 600_000 } });
    await vi.advanceTimersByTimeAsync(10);
    await expect(answer).resolves.toMatchObject({ slow: false });
    expect(rows[0]?.deadlineMs).toBe(EXTRACT.timeoutMs);
  });

  test('without one, the timeout of the task holds', async () => {
    const { chat, rows } = setUp([never, answers(10, TERRA)]);
    void chat();
    await vi.advanceTimersByTimeAsync(EXTRACT.timeoutMs);
    expect(rows[0]).toMatchObject({ errorCode: 'E_AI_TIMEOUT', deadlineMs: EXTRACT.timeoutMs });
  });
});

describe('the retry', () => {
  test('comes once, after a jitter of at most 300 ms, and then the next model', async () => {
    const { chat, calls } = setUp([fails(0, 502), fails(0, 502), answers(0, TERRA)], {
      random: 0.999,
    });
    const answer = chat();
    await vi.advanceTimersByTimeAsync(298);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(3);
    await expect(answer).resolves.toMatchObject({ model: TERRA });
    expect(calls.map(({ models }) => models)).toEqual([[FLASH], [FLASH], [TERRA, HAIKU]]);
    // The next model at once, without a wait of its own.
    expect(calls.map(({ at }) => at)).toEqual([0, 299, 299]);
  });

  test('is only one in a call, also when a later model fails the same way', async () => {
    const { chat, calls } = setUp([fails(0, 503), fails(0, 503), fails(0, 503)]);
    const answer = chat();
    await vi.advanceTimersByTimeAsync(1000);
    await expect(answer).rejects.toMatchObject({ code: 'E_AI_UNAVAILABLE' });
    expect(calls.map(({ models }) => models)).toEqual([[FLASH], [FLASH], [TERRA, HAIKU]]);
  });

  test.each([
    [400, 'E_AI_BAD_REQUEST'],
    [429, 'E_AI_RATE_LIMITED'],
    [404, 'E_AI_NO_PROVIDER'],
  ])('is not made after %s, which another try would not change', async (status, code) => {
    const { chat, calls, rows } = setUp([fails(0, status), answers(0, TERRA)]);
    const answer = chat();
    await vi.advanceTimersByTimeAsync(1000);
    await expect(answer).resolves.toMatchObject({ model: TERRA });
    expect(calls.map(({ models }) => models)).toEqual([[FLASH], [TERRA, HAIKU]]);
    expect(rows[0]).toMatchObject({ errorCode: code });
  });

  test.each([401, 402])('is not made after %s, which stops the call', async (status) => {
    const { chat, calls } = setUp([fails(0, status)]);
    const answer = chat();
    await vi.advanceTimersByTimeAsync(1000);
    await expect(answer).rejects.toBeDefined();
    expect(calls).toHaveLength(1);
  });

  test('does not wait for its jitter when the caller stops', async () => {
    const stop = new AbortController();
    const { chat, calls } = setUp([fails(0, 502)], { random: 0.9 });
    const answer = chat({ signal: stop.signal });
    await vi.advanceTimersByTimeAsync(10);
    stop.abort();
    await vi.advanceTimersByTimeAsync(0);
    await expect(answer).rejects.toMatchObject({ code: 'E_AI_CANCELLED' });
    expect(calls).toHaveLength(1);
  });
});

describe('a second request', () => {
  test('goes out at the p90 of the first model, from the next model on, and the first answer wins', async () => {
    const { chat, calls, rows, completed } = setUp([answers(10_000, FLASH), answers(500, TERRA)], {
      hedging: hedgingFor(),
    });
    const answer = chat();
    await vi.advanceTimersByTimeAsync(3599);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.map(({ models, at }) => [models, at])).toEqual([
      [[FLASH], 0],
      [[TERRA, HAIKU], 3600],
    ]);
    await vi.advanceTimersByTimeAsync(500);
    await expect(answer).resolves.toMatchObject({ model: TERRA, usage: { costUsd: 0.001 } });
    // The first is stopped, and recorded with the cost that OpenRouter reports for it.
    expect(calls[0]?.stopped).toBe(true);
    await vi.waitFor(() => {
      expect(completed).toHaveLength(1);
    });
    expect(rows).toHaveLength(2);
    const [won, lost] = [rows.find((row) => row.hedged), rows.find((row) => !row.hedged)];
    expect(won).toMatchObject({ status: 'done', servedModel: TERRA, costUsd: 0.001 });
    expect(lost).toMatchObject({
      status: 'cancelled',
      errorCode: 'E_AI_CANCELLED',
      generationId: 'gen-1',
      costUsd: null,
    });
    expect(completed[0]).toEqual([
      testId(1),
      lost?.id,
      expect.objectContaining({ costUsd: 0.0007 }),
    ]);
  });

  test('loses when the first answers before it, and is stopped', async () => {
    const { chat, calls, rows, completed } = setUp([answers(4000, FLASH), answers(5000, TERRA)], {
      hedging: hedgingFor(),
    });
    const answer = chat();
    await vi.advanceTimersByTimeAsync(4000);
    await expect(answer).resolves.toMatchObject({ model: FLASH });
    expect(calls.map(({ stopped }) => stopped)).toEqual([false, true]);
    await vi.waitFor(() => {
      expect(completed).toHaveLength(1);
    });
    expect(rows.find((row) => row.hedged)).toMatchObject({
      status: 'cancelled',
      generationId: 'gen-2',
    });
    expect(completed[0]?.[1]).toBe(rows.find((row) => row.hedged)?.id);
  });

  test('is never sent before 2 s, also when the p90 is lower', async () => {
    const { chat, calls } = setUp([answers(5000, FLASH), answers(100, TERRA)], {
      hedging: hedgingFor(() => 300),
    });
    const answer = chat();
    await vi.advanceTimersByTimeAsync(1999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(101);
    await expect(answer).resolves.toMatchObject({ model: TERRA });
    expect(calls[1]?.at).toBe(2000);
  });

  test('is not sent while the p90 is not known', async () => {
    const hedging = createHedging({ now: Date.now });
    const { chat, calls } = setUp([answers(10_000, FLASH)], { hedging });
    const answer = chat();
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(answer).resolves.toMatchObject({ model: FLASH });
    expect(calls).toHaveLength(1);
  });

  test('stops for the day at 10 % of the calls of the task', async () => {
    // 9 calls with 1 second request; this one makes 10 calls, and a second would make 20 %.
    const { chat, calls } = setUp([answers(5000, FLASH)], {
      hedging: hedgingFor(undefined, 9, 1),
    });
    const answer = chat();
    await vi.advanceTimersByTimeAsync(5000);
    await expect(answer).resolves.toMatchObject({ model: FLASH });
    expect(calls).toHaveLength(1);
  });

  test('is counted, and the share comes from the calls', async () => {
    const hedging = hedgingFor(undefined, 0, 0);
    // Answers within the p90: never a second request, but each call counts.
    const quick = Array.from({ length: 10 }, () => answers(100, FLASH));
    const { chat, calls } = setUp([...quick, answers(5000, FLASH), answers(100, TERRA)], {
      hedging,
    });
    for (let index = 0; index < 10; index += 1) {
      const answer = chat();
      await vi.advanceTimersByTimeAsync(100);
      await answer;
    }
    expect(calls).toHaveLength(10);
    const answer = chat();
    await vi.advanceTimersByTimeAsync(5000);
    // 11 calls: one second request is 9 %.
    await expect(answer).resolves.toMatchObject({ model: TERRA });
    expect(calls).toHaveLength(12);
  });

  test('only for the tasks that allow it', async () => {
    const hedging = hedgingFor();
    hedging.seed({
      latencies: Array.from({ length: 20 }, () => ({
        task: 'route.workspace',
        model: HAIKU,
        latencyMs: 100,
      })),
      today: [{ task: 'route.workspace', calls: 100, hedged: 0 }],
    });
    const { chat, calls } = setUp([answers(5000, HAIKU)], { hedging });
    const answer = chat({ task: taskOf('route.workspace') });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(answer).resolves.toBeDefined();
    expect(calls).toHaveLength(1);
  });

  test('never for a stream, whose text is shown at once', async () => {
    const { chat, calls } = setUp([never], { hedging: hedgingFor() });
    void chat({ onText: () => undefined });
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);
  });

  test('waits for the other when the first fails, without the retry', async () => {
    const { chat, calls } = setUp([fails(4000, 502), answers(1000, TERRA)], {
      hedging: hedgingFor(),
    });
    const answer = chat();
    await vi.advanceTimersByTimeAsync(4600);
    await expect(answer).resolves.toMatchObject({ model: TERRA });
    expect(calls).toHaveLength(2);
  });

  test('when both fail, the chain goes on after the models of the second', async () => {
    const { chat, calls } = setUp([fails(4000, 400), fails(5000, 500)], {
      hedging: hedgingFor(),
    });
    const answer = chat();
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(answer).rejects.toMatchObject({ code: 'E_AI_UNAVAILABLE' });
    expect(calls.map(({ models }) => models)).toEqual([[FLASH], [TERRA, HAIKU]]);
  });

  test('a first that fails early is retried, and the retry may get a second request', async () => {
    const { chat, calls } = setUp([fails(100, 502), answers(10_000, FLASH), answers(100, TERRA)], {
      hedging: hedgingFor(),
    });
    const answer = chat();
    await vi.advanceTimersByTimeAsync(250 + 3600 + 100);
    await expect(answer).resolves.toMatchObject({ model: TERRA });
    expect(calls.map(({ models, at }) => [models, at])).toEqual([
      [[FLASH], 0],
      [[FLASH], 250],
      [[TERRA, HAIKU], 3850],
    ]);
  });

  test('a stop by the caller stops both', async () => {
    const stop = new AbortController();
    const { chat, calls, rows } = setUp([never, never], { hedging: hedgingFor() });
    const answer = chat({ signal: stop.signal });
    await vi.advanceTimersByTimeAsync(3600);
    stop.abort();
    await vi.advanceTimersByTimeAsync(0);
    await expect(answer).rejects.toMatchObject({ code: 'E_AI_CANCELLED' });
    expect(calls.map(({ stopped }) => stopped)).toEqual([true, true]);
    expect(rows.map(({ status }) => status)).toEqual(['cancelled', 'cancelled']);
  });

  test('the latencies of answers feed the p90', async () => {
    const hedging = createHedging({ now: Date.now, minSamples: 3 });
    const { chat } = setUp([answers(1000, FLASH), answers(3000, FLASH), answers(5000, FLASH)], {
      hedging,
    });
    for (const ms of [1000, 3000, 5000]) {
      const answer = chat();
      await vi.advanceTimersByTimeAsync(ms);
      await answer;
    }
    expect(hedging.delayMs('extract.items', FLASH)).toBe(5000);
  });
});
