// SPDX-License-Identifier: AGPL-3.0-only
// `/v1/ai/speech-providers` (F0.9 "Speech providers", T0.9-09) on a real database. The providers are a fake fetch that
// answers in their recorded shapes: no test here reaches the network or costs anything.
import { readSnapshot } from '@dawwen/ai';
import { deterministicId, SYSTEM_TENANT_ID } from '@dawwen/core';
import { Keyring, schema } from '@dawwen/db';
import { createLogger } from '@dawwen/observability';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type DeviceInput, SessionService } from '../auth/sessions.js';
import { A, type AuthStack, B, startAuthStack } from '../auth/testing/stack.js';

const MEMBER = testId(103);
/** Made up, and long enough that any piece of it in an answer or a log line would be noticed. */
const KEY = ['fake', 'speech', 'key', 'for', 'the', 'api', 'tests'].join('-');
const OTHER_KEY = ['another', 'fake', 'speech', 'key', 'for', 'tests'].join('-');
const MASTER = new Keyring(`1:${Buffer.alloc(32, 9).toString('base64')}`);

let stack: AuthStack;
let logged = '';
const tokens: Record<string, string> = {};
/** What the fake providers were sent, and how they answer next. */
const sent: { url: string; headers: Headers }[] = [];
let answer: (url: string) => Response = () => new Response(null, { status: 500 });

const fakeFetch: typeof fetch = (input, init) => {
  const url = input instanceof Request ? input.url : input.toString();
  sent.push({ url, headers: new Headers(init?.headers) });
  return Promise.resolve(answer(url));
};

/** ElevenLabs in its recorded shapes: audio for the sentence, then what it heard. */
const elevenLabsWorks = (url: string) =>
  url.includes('/text-to-speech/')
    ? new Response(new Uint8Array([0x49, 0x44, 0x33, 0x04]), {
        headers: { 'content-type': 'audio/mpeg' },
      })
    : Response.json({ language_code: 'ara', text: 'ده اختبار صغير من دوّن' });

const phone: DeviceInput = {
  platform: 'ios',
  form_factor: 'phone',
  app_version: '1.0',
  locale: 'ar',
};

async function signIn(tenantId: string, userId: string): Promise<string> {
  const { tokens: issued } = await stack.db.withTenant({ tenantId }, (tx) =>
    stack.app
      .get(SessionService)
      .start(
        tx,
        { tenantId, userId, device: phone, method: 'magic_link' },
        { ip: '203.0.113.9', userAgent: 'test' },
      ),
  );
  return issued.access_token;
}

beforeAll(async () => {
  stack = await startAuthStack(
    {},
    {
      speech: { keyring: MASTER, fetch: fakeFetch },
      log: createLogger({
        service: 'api',
        level: 'debug',
        destination: { write: (line: string) => void (logged += line) },
      }),
    },
  );
  const { takenAt, models } = readSnapshot();
  const seen = new Date(takenAt);
  await stack.owner.insert(schema.ai_model_catalog).values(
    models.map((one) => ({
      id: deterministicId(SYSTEM_TENANT_ID, 'ai_model_catalog', one.id),
      tenant_id: SYSTEM_TENANT_ID,
      model_id: one.id,
      kind: one.kind,
      path: one.path,
      dims: one.dims && [...one.dims],
      capabilities: [...one.capabilities],
      price: one.price,
      reasoning: one.reasoning,
      context_length: one.contextLength,
      has_batch: one.hasBatch,
      has_zdr: one.hasZdr,
      expires_on: one.expiresOn,
      first_seen: seen,
      last_seen: seen,
    })),
  );
  await stack.owner.insert(schema.users).values({
    tenant_id: A.tenant,
    locale: 'en',
    timezone: 'Africa/Cairo',
    id: MEMBER,
    email: 'member-a@example.com',
    display_name: 'x',
    role: 'member',
  });
  tokens['a'] = await signIn(A.tenant, A.user);
  tokens['b'] = await signIn(B.tenant, B.user);
  tokens['member'] = await signIn(A.tenant, MEMBER);
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

const call = (
  method: 'GET' | 'PUT' | 'POST' | 'DELETE',
  url: string,
  who = 'a',
  payload?: object,
) =>
  stack.app.inject({
    method,
    url: `/v1/ai/speech-providers${url}`,
    headers: { authorization: `Bearer ${tokens[who]}` },
    ...(payload && { payload: payload as Record<string, unknown> }),
  });

interface View {
  provider: string;
  enabled: boolean;
  region: string | null;
  key: { set: boolean; set_at: string | null };
  usable: boolean;
}
const providers = async (who = 'a') =>
  (await call('GET', '', who)).json<{ can_store_keys: boolean; providers: View[] }>();
const secretsOf = (tenant: string) =>
  stack.owner
    .select()
    .from(schema.tenant_secrets)
    .where(eq(schema.tenant_secrets.tenant_id, tenant));

describe('the list', () => {
  test('every provider is off and has no key until the owner sets one up', async () => {
    expect(await providers()).toEqual({
      can_store_keys: true,
      providers: [
        {
          provider: 'elevenlabs',
          enabled: false,
          needs_region: false,
          region: null,
          key: { set: false, set_at: null },
          usable: false,
        },
        {
          provider: 'azure',
          enabled: false,
          needs_region: true,
          region: null,
          key: { set: false, set_at: null },
          usable: false,
        },
        {
          provider: 'google',
          enabled: false,
          needs_region: false,
          region: null,
          key: { set: false, set_at: null },
          usable: false,
        },
        {
          provider: 'soniox',
          enabled: false,
          needs_region: false,
          region: null,
          key: { set: false, set_at: null },
          usable: false,
        },
      ],
    });
  });

  test('[F0.9] a member gets 403 on every route, and nothing changes', async () => {
    for (const [method, url, payload] of [
      ['GET', '', undefined],
      ['PUT', '/google', { enabled: true }],
      ['PUT', '/google/key', { key: KEY }],
      ['DELETE', '/google/key', undefined],
      ['POST', '/google/test', undefined],
    ] as const) {
      const response = await call(method, url, 'member', payload);
      expect(response.statusCode, `${method} ${url}`).toBe(403);
      expect(response.json()).toMatchObject({ code: 'E_FORBIDDEN' });
    }
    expect(await secretsOf(A.tenant)).toHaveLength(0);
  });

  test('an unknown provider is a 400', async () => {
    const response = await call('PUT', '/openrouter/key', 'a', { key: KEY });
    expect(response.statusCode).toBe(400);
  });
});

describe('the key is write-only', () => {
  test('[F0.9] stored encrypted; the answer and the list say only that it is set', async () => {
    const response = await call('PUT', '/elevenlabs/key', 'a', { key: `  ${KEY}\n` });
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain(KEY);
    expect(response.json()).toMatchObject({
      provider: 'elevenlabs',
      enabled: false,
      key: { set: true },
      usable: false,
    });
    // When the database stored it.
    expect(Date.parse(response.json<View>().key.set_at ?? '')).not.toBeNaN();
    const list = await call('GET', '');
    expect(list.body).not.toContain(KEY);
    expect(list.body).not.toContain(KEY.slice(-4));

    const rows = await secretsOf(A.tenant);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'speech_key:elevenlabs', key_version: 1 });
    expect(Buffer.concat([rows[0]!.ciphertext, rows[0]!.dek_wrapped]).includes(KEY)).toBe(false);
    // Another tenant sees nothing of it.
    expect((await providers('b')).providers.every(({ key }) => !key.set)).toBe(true);
  });

  test('replacing keeps one row and says when; the security trail has the change without the key', async () => {
    stack.clock.advance({ minutes: 1 });
    const response = await call('PUT', '/elevenlabs/key', 'a', { key: OTHER_KEY });
    expect(response.json<View>().key.set_at).toBe('2026-12-23T10:01:00.000Z');
    const rows = await secretsOf(A.tenant);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.rotated_at).toEqual(new Date('2026-12-23T10:01:00.000Z'));

    const events = await stack.owner
      .select()
      .from(schema.security_events)
      .where(eq(schema.security_events.kind, 'settings.ai_config_changed'));
    expect(events.map(({ detail }) => detail)).toEqual([
      { area: 'speech_provider', provider: 'elevenlabs', change: 'key_set' },
      { area: 'speech_provider', provider: 'elevenlabs', change: 'key_replaced' },
    ]);
    expect(JSON.stringify(events)).not.toContain(KEY);
  });

  test.each([
    ['too short', 'short'],
    ['with a space', 'two words-in-a-key'],
    ['too long', 'x'.repeat(513)],
  ])('a key %s is refused without repeating it', async (_, key) => {
    const response = await call('PUT', '/google/key', 'a', { key });
    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain(key);
  });
});

describe('switches', () => {
  test('on and off with the region of Azure, written to the owner settings', async () => {
    const on = await call('PUT', '/azure', 'a', { enabled: true, region: 'westeurope' });
    expect(on.statusCode).toBe(200);
    expect(on.json()).toMatchObject({ enabled: true, region: 'westeurope', usable: false });
    // Without a key it stays unusable; a region for another provider is refused.
    const wrong = await call('PUT', '/google', 'a', { enabled: true, region: 'westeurope' });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json()).toMatchObject({ code: 'E_INVALID_REQUEST', fields: ['region'] });
    expect(
      (await call('PUT', '/azure', 'a', { enabled: true, region: 'west europe' })).statusCode,
    ).toBe(400);

    const [settings] = await stack.owner
      .select({ ai_prefs: schema.user_settings.ai_prefs })
      .from(schema.user_settings)
      .where(eq(schema.user_settings.user_id, A.user));
    expect(settings?.ai_prefs).toMatchObject({
      speech_providers: { azure: { enabled: true, region: 'westeurope' } },
    });
  });

  test('[F0.9] a direct speech model can be chosen only once its provider is on and has a key', async () => {
    const choose = () =>
      stack.app.inject({
        method: 'PUT',
        url: '/v1/ai/config',
        headers: { authorization: `Bearer ${tokens['a']}` },
        payload: {
          task_key: 'stt.transcribe',
          primary: 'elevenlabs:scribe_v2',
          confirm_unevaluated: true,
        },
      });
    // ElevenLabs has a key, but is off.
    expect((await choose()).json()).toMatchObject({ code: 'E_MODEL_UNAVAILABLE' });
    const on = await call('PUT', '/elevenlabs', 'a', { enabled: true });
    expect(on.json()).toMatchObject({ enabled: true, usable: true });
    const chosen = await choose();
    expect(chosen.statusCode).toBe(200);
    expect(chosen.json<{ resolved: { models: string[] } }>().resolved.models[0]).toBe(
      'elevenlabs:scribe_v2',
    );
  });
});

describe('the connection test', () => {
  test('[F0.9] reads the Arabic sentence aloud and hears it back, with the stored key', async () => {
    sent.length = 0;
    answer = elevenLabsWorks;
    const response = await call('POST', '/elevenlabs/test');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      ok: true,
      heard: 'ده اختبار صغير من دوّن',
      reason: null,
      step: null,
    });
    expect(response.body).not.toContain(OTHER_KEY);
    expect(sent.map(({ url }) => new URL(url).host)).toEqual([
      'api.elevenlabs.io',
      'api.elevenlabs.io',
    ]);
    // The stored key, decrypted only for the call.
    expect(sent.every(({ headers }) => headers.get('xi-api-key') === OTHER_KEY)).toBe(true);
  });

  test('a refused key is an answer, not an error', async () => {
    answer = () => new Response(`{"detail":"invalid key ${OTHER_KEY}"}`, { status: 401 });
    const response = await call('POST', '/elevenlabs/test');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      ok: false,
      reason: 'key_rejected',
      step: 'speak',
      heard: null,
    });
    expect(response.body).not.toContain(OTHER_KEY);
  });

  test('without a key, or Azure without a region, nothing is called', async () => {
    sent.length = 0;
    const response = await call('POST', '/google/test');
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'E_INVALID_REQUEST', fields: ['key'] });
    await call('PUT', '/azure', 'a', { enabled: true, region: null });
    await call('PUT', '/azure/key', 'a', { key: KEY });
    expect((await call('POST', '/azure/test')).json()).toMatchObject({ fields: ['region'] });
    expect(sent).toHaveLength(0);
  });

  test('a stored key that cannot be opened asks for it again: no 500, and nothing is called', async () => {
    await call('PUT', '/google/key', 'a', { key: KEY });
    const [row] = (await secretsOf(A.tenant)).filter(({ kind }) => kind === 'speech_key:google');
    const damaged = Buffer.from(row!.ciphertext);
    damaged[0] = (damaged[0] ?? 0) ^ 0xff;
    await stack.owner
      .update(schema.tenant_secrets)
      .set({ ciphertext: damaged })
      .where(eq(schema.tenant_secrets.id, row!.id));
    sent.length = 0;
    const response = await call('POST', '/google/test');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      ok: false,
      heard: null,
      reason: 'key_unreadable',
      step: null,
    });
    expect(sent).toHaveLength(0);
    // Entering it again replaces the damaged row.
    await call('PUT', '/google/key', 'a', { key: KEY });
    answer = () => new Response(null, { status: 401 });
    expect((await call('POST', '/google/test')).json()).toMatchObject({ reason: 'key_rejected' });
    await call('DELETE', '/google/key');
  });
});

describe('saves at once', () => {
  const googleRows = async () =>
    (await secretsOf(A.tenant)).filter(({ kind }) => kind === 'speech_key:google');

  test('two saves of a key at once leave one row, and a delete leaves none', async () => {
    const saves = await Promise.all(
      [KEY, OTHER_KEY, KEY, OTHER_KEY].map((key) => call('PUT', '/google/key', 'a', { key })),
    );
    expect(saves.map(({ statusCode }) => statusCode)).toEqual([200, 200, 200, 200]);
    expect(await googleRows()).toHaveLength(1);
    expect((await call('DELETE', '/google/key')).json()).toMatchObject({ key: { set: false } });
    expect(await googleRows()).toHaveLength(0);
  });

  test('rows that two saves left before there was a lock: a save keeps one, a delete removes all', async () => {
    await call('PUT', '/google/key', 'a', { key: KEY });
    const [row] = await googleRows();
    await stack.owner.insert(schema.tenant_secrets).values({ ...row!, id: testId(104) });
    expect(await googleRows()).toHaveLength(2);
    await call('PUT', '/google/key', 'a', { key: OTHER_KEY });
    expect(await googleRows()).toHaveLength(1);
    await stack.owner.insert(schema.tenant_secrets).values({ ...row!, id: testId(105) });
    await call('DELETE', '/google/key');
    expect(await googleRows()).toHaveLength(0);
  });
});

test('deleting the key makes the provider unusable', async () => {
  const response = await call('DELETE', '/elevenlabs/key');
  expect(response.json()).toMatchObject({ enabled: true, key: { set: false }, usable: false });
  expect((await secretsOf(A.tenant)).map(({ kind }) => kind)).toEqual(['speech_key:azure']);
});

test('[F0.9] no answer and no log line ever held a key', () => {
  expect(logged.length).toBeGreaterThan(0);
  expect(logged).not.toContain(KEY);
  expect(logged).not.toContain(OTHER_KEY);
});
