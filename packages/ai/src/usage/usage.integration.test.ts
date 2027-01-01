// SPDX-License-Identifier: AGPL-3.0-only
import { createDatabase, type Database, migrate } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createAiClient } from '../client/client.js';
import { readSnapshot } from '../catalog/store.js';
import { resolveTask } from '../registry/resolve.js';
import { createUsageLog, readHedgeHistory } from './store.js';
import type { UsageRecord } from './usage.js';

const [TENANT, USER, CAPTURE] = [testId(1), testId(2), testId(3)];
const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const { task } = resolveTask('agent.chat', {}, { catalog, now: new Date('2026-12-20') });
const [HAIKU] = task.models as [string];

let postgres: TestPostgres;
let owner: pg.Client;
let app: Database;
beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  app = createDatabase(urls.appUrl, { max: 2, onError: () => undefined });
  await owner.query(`INSERT INTO tenants (id, name) VALUES ($1, 'a')`, [TENANT]);
  await owner.query(
    `INSERT INTO users (id, tenant_id, email, display_name, locale, timezone, role)
      VALUES ($1, $2, 'mona@example.com', 'منى', 'ar', 'Africa/Cairo', 'owner')`,
    [USER, TENANT],
  );
}, 120_000);
afterAll(async () => {
  await Promise.all([app.close(), owner.end()]);
  await postgres.stop();
}, CONTAINER_STOP_MS);

function clientFor(...replies: Response[]) {
  const onError = vi.fn();
  const client = createAiClient({
    apiKey: 'test-key',
    catalog: () => catalog,
    log: createUsageLog(app),
    onError,
    costDelaysMs: [0],
    fetch: () => Promise.resolve(replies.shift() ?? new Response(null, { status: 500 })),
  });
  return { client, onError };
}
const rows = async () => {
  const result = await owner.query<Record<string, unknown>>(
    'SELECT * FROM ai_usage ORDER BY created_at DESC, id DESC LIMIT 1',
  );
  return result.rows[0];
};
const request = {
  task,
  tenantId: TENANT,
  userId: USER,
  subject: { type: 'capture', id: CAPTURE },
  messages: [{ role: 'user', content: 'private words' }],
  thirdParty: true,
} as const;

test('every column of a call is stored, without what was said', async () => {
  const { client, onError } = clientFor(
    Response.json({
      id: 'gen-1',
      model: HAIKU,
      provider: 'Test',
      choices: [{ finish_reason: 'stop', message: { content: 'secret answer' } }],
      usage: {
        prompt_tokens: 100,
        completion_tokens: 20,
        cost: 0.0012,
        prompt_tokens_details: { cached_tokens: 40, cache_write_tokens: 5 },
        completion_tokens_details: { reasoning_tokens: 8 },
      },
    }),
  );
  await client.chat({ ...request, escalation: { from: 'agent.chat', rule: 2 } });
  const row = await rows();
  expect(onError).not.toHaveBeenCalled();
  expect(row).toMatchObject({
    tenant_id: TENANT,
    user_id: USER,
    task_key: 'agent.chat',
    config_hash: task.configHash,
    prompt_version: task.promptVersion,
    requested_chain: task.models,
    served_model: HAIKU,
    served_provider: 'Test',
    generation_id: 'gen-1',
    fallback_depth: 0,
    subject_type: 'capture',
    subject_id: CAPTURE,
    input_tokens: 100,
    cached_tokens: 40,
    cache_write_tokens: 5,
    output_tokens: 20,
    reasoning_tokens: 8,
    cost_usd: '0.001200',
    cost_source: 'provider_reported',
    deadline_ms: task.timeoutMs,
    hedged: false,
    zdr: true,
    third_party: true,
    escalated_from: 'agent.chat',
    escalation_rule: 2,
    status: 'done',
    error_code: null,
  });
  expect(JSON.stringify(row)).not.toMatch(/private|secret/);
});

test('the cost of a stream that was stopped is added later', async () => {
  const stop = new AbortController();
  const chunk = { id: 'gen-2', model: HAIKU, choices: [{ delta: { content: 'x' } }] };
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
      stop.signal.addEventListener('abort', () => {
        controller.error(new Error('stopped'));
      });
    },
  });
  const generation = { total_cost: 0.002, native_tokens_prompt: 90, native_tokens_completion: 4 };
  const { client, onError } = clientFor(new Response(body), Response.json({ data: generation }));
  const onText = () => {
    stop.abort();
  };
  await expect(client.chat({ ...request, signal: stop.signal, onText })).rejects.toMatchObject({
    code: 'E_AI_CANCELLED',
  });
  await vi.waitFor(async () => {
    expect(await rows()).toMatchObject({
      generation_id: 'gen-2',
      status: 'cancelled',
      served_model: HAIKU,
      input_tokens: 90,
      output_tokens: 4,
      cost_usd: '0.002000',
      cost_source: 'provider_reported',
    });
  });
  expect(onError).not.toHaveBeenCalled();
});

test('the history for hedging: latencies by the model of the task, and the calls of the day of Cairo', async () => {
  const extract = resolveTask('extract.items', {}, { catalog, now: new Date('2026-12-20') }).task;
  const [FLASH, TERRA] = extract.models as [string, string];
  const log = createUsageLog(app);
  const base: Omit<UsageRecord, 'id'> = {
    tenantId: TENANT,
    userId: null,
    subject: null,
    task: extract,
    inputTokens: 10,
    cachedTokens: null,
    cacheWriteTokens: null,
    outputTokens: 1,
    reasoningTokens: null,
    audioSeconds: null,
    chars: null,
    costUsd: 0.001,
    costSource: 'provider_reported',
    servedModel: FLASH,
    servedProvider: 'Test',
    generationId: null,
    fallbackDepth: 0,
    latencyMs: 3000,
    ttftMs: null,
    deadlineMs: 30_000,
    hedged: false,
    zdr: false,
    thirdParty: false,
    escalation: null,
    status: 'done',
    errorCode: null,
  };
  const ids = Array.from({ length: 6 }, (_, index) => testId(900 + index));
  const records: UsageRecord[] = [
    { ...base, id: ids[0] ?? '' },
    // A dated version of the second model: named as the task knows it.
    {
      ...base,
      id: ids[1] ?? '',
      servedModel: `${TERRA}-2026-11-02`,
      fallbackDepth: 1,
      latencyMs: 5000,
      hedged: true,
      audioSeconds: 61.5,
      chars: 330,
    },
    { ...base, id: ids[2] ?? '', status: 'failed', latencyMs: 100 },
    { ...base, id: ids[3] ?? '', status: 'cancelled', hedged: true, latencyMs: 200 },
    // Yesterday in Cairo, though the same day in UTC.
    { ...base, id: ids[4] ?? '', latencyMs: 4000 },
    // Another task.
    { ...base, id: ids[5] ?? '', task, latencyMs: 9000 },
  ];
  for (const record of records) await log.record(record);
  const now = new Date('2026-12-29T10:00:00Z');
  await owner.query(`UPDATE ai_usage SET created_at = $1 WHERE id = ANY($2)`, [
    '2026-12-29T09:00:00Z',
    ids,
  ]);
  await owner.query(`UPDATE ai_usage SET created_at = $1 WHERE id = $2`, [
    '2026-12-28T21:30:00Z',
    ids[4],
  ]);
  const hedgedColumn = await owner.query<{
    hedged: boolean;
    audio_seconds: number | null;
    chars: number | null;
  }>('SELECT hedged, audio_seconds, chars FROM ai_usage WHERE id = $1', [ids[1]]);
  expect(hedgedColumn.rows[0]).toEqual({ hedged: true, audio_seconds: 61.5, chars: 330 });

  const history = await readHedgeHistory(app, TENANT, { tasks: ['extract.items'], now });
  expect(history.latencies).toEqual(
    expect.arrayContaining([
      { task: 'extract.items', model: FLASH, latencyMs: 3000 },
      { task: 'extract.items', model: TERRA, latencyMs: 5000 },
      { task: 'extract.items', model: FLASH, latencyMs: 4000 },
    ]),
  );
  expect(history.latencies).toHaveLength(3);
  expect(history.today).toEqual([{ task: 'extract.items', calls: 2, hedged: 2 }]);
  expect(await readHedgeHistory(app, TENANT, { tasks: [], now })).toEqual({
    latencies: [],
    today: [],
  });
});
