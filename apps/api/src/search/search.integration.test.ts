// SPDX-License-Identifier: AGPL-3.0-only
// GET /v1/search (F3.5 Behavior 3, T3.5-01) on a migrated database with two tenants.
import { readFileSync } from 'node:fs';
import { deterministicId, normalizeArabic } from '@dawwen/core';
import { type Database, itemSearchVector, schema } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { SessionService } from '../auth/sessions.js';
import { A, type AuthStack, B, startAuthStack } from '../auth/testing/stack.js';
import { DATABASE } from '../database/database.module.js';
import { type SearchResult, searchQuerySchema } from './search.dto.js';
import { SearchService, withinBudget } from './search.service.js';

let stack: AuthStack;
const tokens: Record<string, string> = {};

const SHOP = testId(1001);
const HOME = testId(1002);
const OTHER = testId(2001);
const SPIKE = testId(1003);

let next = 10_000;
const newId = () => testId(next++);

interface NewItem {
  tenant?: string;
  workspace?: string;
  title: string;
  body?: string;
  type?: 'note' | 'task' | 'idea';
  status?: 'inbox' | 'done' | null;
  created_at?: string;
  deleted?: boolean;
  tags?: string[];
  people?: string[];
}

/** Items as the Repo writes them, many in one statement. */
async function addItems<const T extends readonly NewItem[]>(
  given: T,
): Promise<{ [K in keyof T]: string }> {
  const rows = given.map((item) => {
    const type = item.type ?? 'note';
    return {
      id: newId(),
      tenant_id: item.tenant ?? A.tenant,
      workspace_id: item.workspace ?? SHOP,
      type,
      status: item.status === undefined ? (type === 'task' ? 'inbox' : null) : item.status,
      title: item.title,
      body: item.body ?? '',
      sort_key: 'a0',
      created_by: { kind: 'system' as const },
      title_norm: normalizeArabic(item.title),
      search_norm: sql`${itemSearchVector({
        title: item.title,
        body: item.body ?? '',
        tags: item.tags ?? [],
        people: item.people ?? [],
      })}::tsvector`,
      ...(item.created_at && { created_at: new Date(item.created_at) }),
      ...(item.deleted && { deleted_at: new Date('2026-12-01T00:00:00Z') }),
    } as const;
  });
  for (let at = 0; at < rows.length; at += 500) {
    await stack.owner.insert(schema.items).values(rows.slice(at, at + 500));
  }
  return rows.map((row) => row.id) as { [K in keyof T]: string };
}

async function signIn(tenant: typeof A): Promise<string> {
  const { tokens: session } = await stack.db.withTenant({ tenantId: tenant.tenant }, (tx) =>
    stack.app.get(SessionService).start(
      tx,
      {
        tenantId: tenant.tenant,
        userId: tenant.user,
        device: { platform: 'web', form_factor: 'web', app_version: '1.0', locale: 'ar' },
        method: 'magic_link',
      },
      { ip: '203.0.113.9', userAgent: 'test' },
    ),
  );
  return session.access_token;
}

const get = (query: Record<string, string | number>, tenant = A, access = tokens[tenant.tenant]) =>
  stack.app.inject({
    method: 'GET',
    url: '/v1/search',
    query: Object.fromEntries(Object.entries(query).map(([k, v]) => [k, String(v)])),
    headers: access ? { authorization: `Bearer ${access}` } : {},
  });

async function search(query: Record<string, string | number>, tenant = A): Promise<SearchResult> {
  const response = await get(query, tenant);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<SearchResult>();
}

const idsOf = (result: SearchResult) => result.groups.flatMap((g) => g.hits.map((h) => h.id));

beforeAll(async () => {
  stack = await startAuthStack();
  const workspace = (tenant: string, id: string, name: string, kind: 'business' | 'personal') => ({
    id,
    tenant_id: tenant,
    name,
    name_norm: normalizeArabic(name),
    kind,
    sort_key: 'a0',
    created_by: { kind: 'system' as const },
  });
  await stack.owner
    .insert(schema.workspaces)
    .values([
      workspace(A.tenant, SHOP, 'المحل', 'business'),
      workspace(A.tenant, HOME, 'شخصي', 'personal'),
      workspace(A.tenant, SPIKE, 'تجربة', 'business'),
      workspace(B.tenant, OTHER, 'المحل', 'business'),
    ]);
  tokens[A.tenant] = await signIn(A);
  tokens[B.tenant] = await signIn(B);
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

describe('GET /v1/search', () => {
  test('[F3.5-AC6] never finds an item of another tenant, by any word, filter or spelling', async () => {
    const [theirs] = await addItems([
      { tenant: B.tenant, workspace: OTHER, title: 'فاتورة الكهرباء السرية', body: 'كود زمرد' },
    ]);
    const [ours] = await addItems([{ title: 'فاتورة الكهرباء بتاعة المحل' }]);
    const searches = [
      'فاتورة الكهرباء السرية',
      'فاتوره الكهربا السريه',
      'fatoret el kahraba',
      'زمرد',
      'zomorod',
      'السرية كود',
      'سري',
    ];
    for (const q of searches) {
      for (const filter of [{}, { workspace_id: OTHER }, { limit: 50 }]) {
        expect(idsOf(await search({ q, ...filter }))).not.toContain(theirs);
      }
    }
    expect(idsOf(await search({ q: 'زمرد' }))).toEqual([]);
    expect(idsOf(await search({ q: 'زمرد' }, B))).toEqual([theirs]);
    expect(idsOf(await search({ q: 'فاتورة الكهرباء' }, B))).not.toContain(ours);
  });

  test('[F3.5-AC4] finds Arabic in every spelling, Franco names and forms, and marks the words as written', async () => {
    const [ahmed, hospital, invoice] = await addItems([
      { title: 'أكلم أحمد حسان بخصوص الخصم', workspace: HOME },
      { title: 'زيارة المستشفى', body: 'مع إسلام يوم الأحد', workspace: HOME },
      { title: 'فواتير المورد', body: 'كلها متأخرة', workspace: HOME },
    ]);
    const first = async (q: string) => (await search({ q, workspace_id: HOME })).groups[0]?.hits[0];

    for (const q of ['احمد حسان', 'أحمد حسّان', 'a7mad 7assan', 'ahmed hassan', 'AHMED']) {
      expect((await first(q))?.id, q).toBe(ahmed);
    }
    for (const q of ['المستشفي', 'مستشفى', 'اسلام الاحد', 'el mostashfa']) {
      expect((await first(q))?.id, q).toBe(hospital);
    }
    for (const q of ['فاتورة المورد', 'الفاتوره', 'fatoora']) {
      expect((await first(q))?.id, q).toBe(invoice);
    }

    const hit = await first('a7mad');
    expect(hit?.title.slice(...(hit.title_highlights[0] ?? [0, 0]))).toBe('أحمد');
    const body = await first('إسلام');
    expect(body?.snippet).toBe('مع إسلام يوم الأحد');
    expect(body?.snippet?.slice(...(body.snippet_highlights[0] ?? [0, 0]))).toBe('إسلام');
    expect(body?.stage).toBe('all');
  });

  test('items with all words come before items with any word, and the stage says how each was found', async () => {
    const workspace = HOME;
    const [both, one] = await addItems([
      { title: 'تجديد رخصة العربية', workspace },
      { title: 'تجديد الاشتراك', workspace },
    ]);
    const { groups, complete } = await search({ q: 'تجديد رخصة', workspace_id: workspace });
    expect(complete).toBe(true);
    expect(groups[0]?.hits.map((h) => [h.id, h.stage])).toEqual([
      [both, 'all'],
      [one, 'any'],
    ]);
  });

  test('a title with all words nearly is found by its trigrams before items with any word', async () => {
    const [near, any] = await addItems([
      { title: 'مراجعة المحاسبة', workspace: SHOP },
      { title: 'مراجعة', workspace: SHOP },
    ]);
    // A typo that changes a consonant: "المحاسفة" has no key of "المحاسبة", but most of its trigrams.
    const hits = (await search({ q: 'مراجعة المحاسفة', workspace_id: SHOP })).groups[0]?.hits;
    expect(hits?.map((h) => [h.id, h.stage])).toEqual([
      [near, 'near'],
      [any, 'any'],
    ]);

    // One misspelled word alone: only its trigrams find it.
    const alone = (await search({ q: 'المحاسفة', workspace_id: SHOP })).groups[0]?.hits;
    expect(alone?.map((h) => [h.id, h.stage])).toEqual([[near, 'near']]);
  });

  test('filters: workspace, type, status, person, tag, dates; deleted items are never found', async () => {
    const word = 'كشكول';
    const [note, task, done, old, deleted, home] = await addItems([
      { title: `${word} أول`, created_at: '2026-12-01T10:00:00Z' },
      { title: `${word} تاني`, type: 'task', created_at: '2026-12-10T10:00:00Z' },
      { title: `${word} تالت`, type: 'task', status: 'done', created_at: '2026-12-10T10:00:00Z' },
      { title: `${word} قديم`, created_at: '2025-01-01T10:00:00Z' },
      { title: `${word} ممسوح`, deleted: true },
      { title: `${word} البيت`, workspace: HOME, created_at: '2026-12-05T10:00:00Z' },
    ]);
    const found = async (filter: Record<string, string>) =>
      new Set(idsOf(await search({ q: word, ...filter })));

    expect(await found({})).toEqual(new Set([note, task, done, old, home]));
    expect(await found({ workspace_id: HOME })).toEqual(new Set([home]));
    expect(await found({ type: 'task' })).toEqual(new Set([task, done]));
    expect(await found({ type: 'task,note', status: 'done' })).toEqual(new Set([done]));
    expect(await found({ from: '2026-12-02T00:00:00Z', to: '2026-12-10T10:00:00Z' })).toEqual(
      new Set([home]),
    );
    expect(deleted).toBeDefined();

    // A tag or a person: the links, as the Repo writes them.
    const [tag, person] = [newId(), newId()];
    await stack.owner.insert(schema.tags).values({
      id: tag,
      tenant_id: A.tenant,
      name: 'مدرسة',
      name_norm: 'مدرسه',
      created_by: { kind: 'system' },
    });
    await stack.owner.insert(schema.people).values({
      id: person,
      tenant_id: A.tenant,
      display_name: 'سيد',
      created_by: { kind: 'system' },
    });
    await stack.owner.insert(schema.item_tags).values({
      id: deterministicId(A.tenant, 'item_tags', note, tag),
      tenant_id: A.tenant,
      item_id: note,
      tag_id: tag,
    });
    await stack.owner.insert(schema.item_people).values({
      id: deterministicId(A.tenant, 'item_people', task, person, 'assignee'),
      tenant_id: A.tenant,
      item_id: task,
      person_id: person,
      role: 'assignee',
    });
    expect(await found({ tag_id: tag })).toEqual(new Set([note]));
    expect(await found({ person_id: person })).toEqual(new Set([task]));
  });

  test('results are grouped by workspace, in the order of their best hit, and cut at the limit', async () => {
    const word = 'مسطرة';
    const [shop, home] = await addItems([
      { title: `${word} ${word} طويلة`, workspace: SHOP },
      { title: `${word}`, workspace: HOME },
      { title: `${word} وقلم`, workspace: SHOP },
    ]);
    const { groups } = await search({ q: word });
    expect(groups.map((g) => g.workspace_id)).toEqual([SHOP, HOME]);
    expect(groups[0]?.hits).toHaveLength(2);
    expect(idsOf(await search({ q: word, limit: 1 }))).toHaveLength(1);
    expect(shop && home).toBeTruthy();
  });

  test('refuses a request without a session, and a query it does not understand', async () => {
    expect((await get({ q: 'x' }, A, '')).statusCode).toBe(401);
    for (const query of [
      {},
      { q: '' },
      { q: '   ' },
      { q: 'x'.repeat(201) },
      { q: Array.from({ length: 33 }, (_, i) => `w${i}`).join(' ') },
      { q: 'ب '.repeat(33) },
      { q: 'x', type: 'meeting' },
      { q: 'x', status: 'open' },
      { q: 'x', limit: 0 },
      { q: 'x', limit: 51 },
      { q: 'x', workspace_id: 'shop' },
      { q: 'x', from: 'yesterday' },
      { q: 'x', tenant_id: B.tenant },
    ]) {
      const response = await get(query);
      expect(response.statusCode, JSON.stringify(query)).toBe(400);
      expect(response.json()).toMatchObject({ code: 'E_INVALID_REQUEST' });
    }
  });

  test('a search of 32 words is answered', async () => {
    const q = Array.from({ length: 32 }, (_, i) => `w${i}`).join(' ');
    expect((await get({ q })).statusCode).toBe(200);
  });

  test('a search of only left-out words finds nothing, without an error', async () => {
    expect(await search({ q: 'في من على el' })).toEqual({ groups: [], complete: true });
  });
});

describe('the time limit of the later stages', () => {
  test('[T3.5-01] after the limit no later stage starts: the first stage still answers, marked incomplete', async () => {
    const [all] = await addItems([
      { title: 'دفتر حسابات', workspace: HOME },
      { title: 'دفتر', workspace: HOME },
    ]);
    const db = stack.app.get<Database>(DATABASE);
    let clock = 0;
    // Every reading of the clock is a second later: the limit has passed when the second stage would start.
    const slow = new SearchService(db, { budgetMs: 500, now: () => (clock += 1000) });
    const session = { tenantId: A.tenant, userId: A.user, deviceId: newId() };
    const query = { q: 'دفتر حسابات', workspace_id: HOME, limit: 20 };
    const result = await slow.search(session, query);
    expect(result.complete).toBe(false);
    expect(result.groups[0]?.hits.map((h) => [h.id, h.stage])).toEqual([[all, 'all']]);

    const fast = new SearchService(db, { budgetMs: 500, now: () => 0 });
    expect((await fast.search(session, query)).groups[0]?.hits).toHaveLength(2);
    expect((await fast.search(session, query)).complete).toBe(true);
  });

  test('Postgres cancels a stage that runs out of its time, and the transaction goes on', async () => {
    const db = stack.app.get<Database>(DATABASE);
    const result = await db.withTenant({ tenantId: A.tenant }, async (tx) => {
      const started = performance.now();
      const slow = await withinBudget(tx, 50, (on) => on.execute(sql`SELECT pg_sleep(5)`));
      const took = performance.now() - started;
      const quick = await withinBudget(
        tx,
        1000,
        async (on) => (await on.execute(sql`SELECT 1 AS one`)).rows,
      );
      const after = (await tx.execute(sql`SHOW statement_timeout`)).rows;
      return { slow, took, quick, after };
    });
    expect(result.slow).toBeUndefined();
    expect(result.took).toBeLessThan(2000);
    expect(result.quick).toEqual([{ one: 1 }]);
    // The limit of a stage does not outlive it.
    expect(result.after).not.toEqual([{ statement_timeout: '1s' }]);
  });
});

/** A seeded pseudo-random generator, so the hidden notes are the same at every run. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const HIDDEN = 20_000;
const spikeQueries = readFileSync(
  new URL('../../../../docs/spikes/SPIKE-08-queries.tsv', import.meta.url),
  'utf8',
);

describe('the searches of SPIKE-08', () => {
  test('[F3.5-AC4] at least 85 % of the 300 searches find their note among the first ten, among 20,000 others', async () => {
    const rows = spikeQueries
      .trim()
      .split('\n')
      .slice(1)
      .map((line) => line.split('\t'));
    expect(rows).toHaveLength(60);
    const notes = rows.map(([, note]) => note ?? '');
    // Other notes that share their words (SPIKE-08 "Quality"): titles of 2 to 4 words of the notes among 3 to 8 made-up
    // words, and bodies.
    // Made-up words stand for the rest of a real vocabulary; with the 400 words of the notes alone, eight random notes
    // would have both words of a typical search.
    const next = random(8);
    const any = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
    const vocabulary = notes.flatMap((note) => note.split(' '));
    const letters = [...'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'];
    const madeUp = Array.from({ length: 5000 }, () =>
      Array.from({ length: 3 + Math.floor(next() * 4) }, () => any(letters)).join(''),
    );
    const sentence = (fromNotes: number, others: number) =>
      [
        ...Array.from({ length: fromNotes }, () => any(vocabulary)),
        ...Array.from({ length: others }, () => any(madeUp)),
      ]
        .map((word) => ({ word, at: next() }))
        .sort((a, b) => a.at - b.at)
        .map(({ word }) => word)
        .join(' ');
    // A title, and a body of 10 to 40 words of which one or two are words of the notes.
    const hidden = Array.from({ length: HIDDEN }, () => ({
      title: sentence(2 + Math.floor(next() * 3), 3 + Math.floor(next() * 6)),
      body: sentence(1 + Math.floor(next() * 2), 9 + Math.floor(next() * 29)),
    }));
    // In one shuffled order, so that no note is older or newer than the others that tie with it.
    const all = [
      ...notes.map((title, n) => ({ title, body: '', n })),
      ...hidden.map((note) => ({ ...note, n: -1 })),
    ]
      .map((note) => ({ ...note, at: next() }))
      .sort((a, b) => a.at - b.at);
    const allIds = await addItems(
      all.map(({ title, body }) => ({ title, body, workspace: SPIKE })),
    );
    const ids: string[] = [];
    all.forEach(({ n }, i) => {
      if (n >= 0) ids[n] = allIds[i] ?? '';
    });
    await stack.owner.execute(sql`ANALYZE items`);

    const columns = ['same words', 'spelling', 'other form', 'Franco or mixed', 'typo'];
    const searches = rows.flatMap(([, , ...qs], n) =>
      qs.map((q, i) => ({ q, note: ids[n] ?? '', column: columns[i] ?? '' })),
    );
    const query = (q: string) => ({ q, workspace_id: SPIKE, limit: 10 });

    // Recall: what the stages and the ranking find, with time for every stage, so a loaded machine cannot change it.
    const unhurried = new SearchService(stack.app.get<Database>(DATABASE), { budgetMs: 60_000 });
    const session = { tenantId: A.tenant, userId: A.user, deviceId: newId() };
    const found = new Map(columns.map((column) => [column, 0]));
    for (const { q, note, column } of searches) {
      const result = await unhurried.search(session, searchQuerySchema.parse(query(q)));
      if (idsOf(result).includes(note)) found.set(column, (found.get(column) ?? 0) + 1);
    }
    const total = [...found.values()].reduce((a, b) => a + b, 0);

    // Speed: the same searches over HTTP, with the time limit of production.
    const times: number[] = [];
    let incomplete = 0;
    let foundInTime = 0;
    for (const { q, note } of searches) {
      const started = performance.now();
      const result = await search(query(q));
      times.push(performance.now() - started);
      if (!result.complete) incomplete += 1;
      if (idsOf(result).includes(note)) foundInTime += 1;
    }
    times.sort((a, b) => a - b);
    const p50 = times[Math.floor(times.length * 0.5)] ?? 0;
    const p95 = times[Math.floor(times.length * 0.95)] ?? 0;
    // The numbers for the write-up of T3.5-01; the bars are the acceptance criterion and the time target.
    console.info(
      `SPIKE-08 searches: ${total}/300 found in the first ten`,
      Object.fromEntries(found),
      `over HTTP: p50 ${p50.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, ${incomplete} cut by the time limit,`,
      `${foundInTime}/300 found`,
    );
    expect(total).toBeGreaterThanOrEqual(255);
    // The target of F3.5: the later stages stop 200 ms after a search began, which leaves 100 ms for the rest.
    expect(p95).toBeLessThan(300);
    // What a user gets under the time limit: the stages that the limit cuts lose some notes (255/300 on an idle machine,
    // 40 searches cut). The floor leaves room for a loaded CI runner; it can rise once searches use the GIN indexes.
    expect(foundInTime).toBeGreaterThanOrEqual(240);
  }, 300_000);
});
