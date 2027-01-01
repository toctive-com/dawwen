// SPDX-License-Identifier: AGPL-3.0-only
// The owner-only settings and the secrets they hold (F0.9 "Permissions", AC 4; T0.9-11), on a real database. Every route
// of the AI models and the speech providers is tried by a member, by the owner's own device credentials that are not a
// session (a PowerSync token, a refresh token, a capture credential) and by a probe credential whose user is an owner:
// each is refused and changes nothing. A speech key is write-only: no answer, error, synced row or log line ever holds
// it. The member case of each route is also in ai-config and speech; the generic token attacks of every route are in
// route-fuzz. This suite keeps the F0.9 promise in one place, route by route.
import { createHash } from 'node:crypto';
import { Keyring, schema, TABLES } from '@dawwen/db';
import { createLogger } from '@dawwen/observability';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { runAdmin } from '../auth/admin.js';
import { createHasher } from '../auth/secrets.js';
import { type DeviceInput, SessionService, type SessionTokens } from '../auth/sessions.js';
import { A, addUser, type AuthStack, startAuthStack } from '../auth/testing/stack.js';

const MEMBER = testId(103);
/** A synthetic tenant whose only user is its owner, with the probe credential (06-quality §2.7.1). */
const PROBE = { tenant: testId(301), user: testId(302), email: 'probe-settings@example.com' };
/** Made up, and long enough that any piece of it in an answer or a log line would be noticed. */
const KEY = ['made', 'up', 'speech', 'key', 'of', 'the', 'owner', 'suite'].join('-');
/** The end of the key: an answer that "masks" it by showing the last characters still leaks them. */
const KEY_END = KEY.slice(-6);
const MASTER = new Keyring(`1:${Buffer.alloc(32, 7).toString('base64')}`);

interface Route {
  method: 'GET' | 'PUT' | 'POST' | 'DELETE';
  /** As Fastify registered it. */
  path: string;
  url: string;
  payload?: Record<string, unknown>;
}

/**
 * Every route that holds the owner's AI settings or a secret (F0.9: "AI config, keys, budget and privacy are owner-role
 * only"). The first test fails when the API serves one that is not here.
 */
const ROUTES: readonly Route[] = [
  { method: 'GET', path: '/v1/ai/models', url: '/v1/ai/models?task=extract.items' },
  { method: 'GET', path: '/v1/ai/config', url: '/v1/ai/config' },
  {
    method: 'PUT',
    path: '/v1/ai/config',
    url: '/v1/ai/config',
    payload: { task_key: 'extract.items' },
  },
  { method: 'GET', path: '/v1/ai/samples', url: '/v1/ai/samples?task=text.cleanup' },
  {
    method: 'POST',
    path: '/v1/ai/try',
    url: '/v1/ai/try',
    payload: { task_key: 'text.cleanup', model: 'openai/gpt-5-mini', sample_id: 'cleanup-fillers' },
  },
  { method: 'GET', path: '/v1/ai/speech-providers', url: '/v1/ai/speech-providers' },
  {
    method: 'PUT',
    path: '/v1/ai/speech-providers/:provider',
    url: '/v1/ai/speech-providers/azure',
    payload: { enabled: true, region: 'westeurope' },
  },
  {
    method: 'PUT',
    path: '/v1/ai/speech-providers/:provider/key',
    url: '/v1/ai/speech-providers/google/key',
    payload: { key: KEY },
  },
  {
    method: 'DELETE',
    path: '/v1/ai/speech-providers/:provider/key',
    url: '/v1/ai/speech-providers/elevenlabs/key',
  },
  {
    method: 'POST',
    path: '/v1/ai/speech-providers/:provider/test',
    url: '/v1/ai/speech-providers/elevenlabs/test',
  },
];

let stack: AuthStack;
let logged = '';
/** Every call that reached a fake provider. None may, from a refused caller. */
let reached = 0;
const credentials: Record<string, string> = {};

const phone: DeviceInput = {
  platform: 'ios',
  form_factor: 'phone',
  app_version: '1.0',
  locale: 'ar',
};

async function signIn(tenantId: string, userId: string): Promise<SessionTokens> {
  const { tokens } = await stack.db.withTenant({ tenantId }, (tx) =>
    stack.app
      .get(SessionService)
      .start(
        tx,
        { tenantId, userId, device: phone, method: 'magic_link' },
        { ip: '203.0.113.9', userAgent: 'test' },
      ),
  );
  return tokens;
}

beforeAll(async () => {
  stack = await startAuthStack(
    {},
    {
      speech: {
        keyring: MASTER,
        // A provider that refuses every key and, carelessly, repeats it: the API must not pass it on.
        fetch: () => {
          reached += 1;
          return Promise.resolve(new Response(`{"detail":"invalid key ${KEY}"}`, { status: 401 }));
        },
      },
      log: createLogger({
        service: 'api',
        level: 'debug',
        destination: { write: (line: string) => void (logged += line) },
      }),
    },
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
  const owner = await signIn(A.tenant, A.user);
  credentials['owner'] = owner.access_token;
  credentials['member'] = (await signIn(A.tenant, MEMBER)).access_token;
  credentials['the owner’s refresh token'] = owner.refresh_token;
  credentials['the owner’s PowerSync token'] = await stack.keys.sign(
    'powersync',
    { sub: A.user, tenant_id: A.tenant, device_id: owner.device_id },
    stack.clock.now(),
  );
  // A capture credential of the owner's watch (T1.5-02): it has its own routes, and none of these.
  const capture = `dwp_${'C'.repeat(43)}`;
  await stack.owner.insert(schema.devices).values({
    id: testId(310),
    tenant_id: A.tenant,
    user_id: A.user,
    platform: 'watchos',
    form_factor: 'watch',
    locale: 'en',
    scope: 'capture',
    capture_kind: 'watch',
    credential_hash: createHash('sha256').update(capture).digest(),
  });
  credentials['the owner’s capture credential'] = capture;

  await stack.owner
    .insert(schema.tenants)
    .values({ id: PROBE.tenant, name: 'probe', synthetic: true });
  await addUser(stack.owner, PROBE.tenant, PROBE.user, PROBE.email);
  const printed: string[] = [];
  await runAdmin(['admin:probe-credential', '--tenant', PROBE.tenant], {
    db: stack.db,
    hasher: createHasher(stack.hashKey),
    clock: () => stack.clock.now(),
    print: (line) => printed.push(line),
  });
  const probe = /(dwp_[\w-]{43})/.exec(printed.join('\n'))?.[1];
  if (!probe) throw new Error('The admin command printed no probe credential');
  credentials['a probe credential of an owner'] = probe;
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

const send = ({ method, url, payload }: Pick<Route, 'method' | 'url' | 'payload'>, who: string) =>
  stack.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${credentials[who] ?? ''}` },
    ...(payload && { payload }),
  });

/** What the owner-only routes keep, for both tenants that a caller here could reach. */
async function ownerState(): Promise<string> {
  const rows = await Promise.all([
    stack.owner.select().from(schema.tenant_secrets),
    stack.owner.select().from(schema.ai_task_config),
    stack.owner
      .select({ tenant: schema.user_settings.tenant_id, ai: schema.user_settings.ai_prefs })
      .from(schema.user_settings),
    stack.owner.select().from(schema.action_groups),
    stack.owner
      .select({ kind: schema.security_events.kind })
      .from(schema.security_events)
      .where(sql`${schema.security_events.kind}::text LIKE 'settings.%'`),
  ]);
  return JSON.stringify(rows);
}

/** Every row of the tables that devices sync (02 §2.13), as text. */
async function syncedRows(tenantId: string): Promise<string> {
  const synced = Object.entries(TABLES).filter(([, entry]) => entry.sync !== null);
  expect(synced.map(([name]) => name)).toContain('user_settings');
  const texts: string[] = [];
  for (const [name] of synced) {
    const { rows } = await stack.owner.execute<{ row: unknown }>(
      sql`SELECT to_jsonb(t) AS row FROM ${sql.identifier(name)} t WHERE t.tenant_id = ${tenantId}`,
    );
    texts.push(JSON.stringify(rows));
  }
  return texts.join('\n');
}

test('[F0.9] every route of the AI settings and speech keys is in this suite', () => {
  const served = stack.served.filter((route) => / \/v1\/ai(\/|$)/.test(route));
  expect(served).toEqual(ROUTES.map(({ method, path }) => `${method} ${path}`).sort());
});

describe.each(ROUTES.map((route) => [`${route.method} ${route.path}`, route] as const))(
  '%s',
  (_, route) => {
    test('[F0.9] a member of the tenant gets 403 E_FORBIDDEN and changes nothing', async () => {
      const before = await ownerState();
      const response = await send(route, 'member');
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({ code: 'E_FORBIDDEN' });
      expect(response.body).not.toContain(KEY);
      expect(await ownerState()).toBe(before);
    });

    test.each([
      ['the owner’s refresh token', 401],
      ['the owner’s PowerSync token', 401],
      ['the owner’s capture credential', 401],
      ['a probe credential of an owner', 403],
    ] as const)('[F0.9] %s is refused with %i and changes nothing', async (who, status) => {
      const before = await ownerState();
      const calls = reached;
      const response = await send(route, who);
      expect(response.statusCode).toBe(status);
      expect(response.json()).toMatchObject({
        code: status === 401 ? 'E_UNAUTHENTICATED' : 'E_FORBIDDEN',
      });
      expect(response.body).not.toContain(KEY);
      expect(await ownerState()).toBe(before);
      expect(reached).toBe(calls);
    });
  },
);

describe('[F0.9-AC4] the speech key is write-only', () => {
  test('the owner stores it; afterwards no route answers with it or a piece of it', async () => {
    const stored = await send(
      ROUTES.find(({ path, method }) => method === 'PUT' && path.endsWith('/key')) as Route,
      'owner',
    );
    expect(stored.statusCode).toBe(200);
    expect(stored.json()).toMatchObject({ provider: 'google', key: { set: true } });
    for (const route of ROUTES) {
      // Reading routes, and the ones that change something other than the key.
      if (route.path.endsWith('/key')) continue;
      // Trying a model calls the AI, which this stack has no key for; ai-try covers the owner's run.
      if (route.path === '/v1/ai/try') continue;
      const response = await send(route, 'owner');
      const where = `${route.method} ${route.url}`;
      expect(response.statusCode, where).toBeLessThan(500);
      expect(response.body, where).not.toContain(KEY);
      expect(response.body, where).not.toContain(KEY_END);
    }
  });

  test('it is never in a synced table, the history or the security trail', async () => {
    const synced = await syncedRows(A.tenant);
    expect(synced).not.toContain(KEY);
    const history = await stack.owner
      .select()
      .from(schema.action_log)
      .where(eq(schema.action_log.tenant_id, A.tenant));
    const events = await stack.owner
      .select()
      .from(schema.security_events)
      .where(eq(schema.security_events.tenant_id, A.tenant));
    expect(JSON.stringify([history, events])).not.toContain(KEY);
    // The only copy is the ciphertext, which does not hold it either.
    const secrets = await stack.owner.select().from(schema.tenant_secrets);
    expect(secrets.map(({ kind }) => kind)).toEqual(['speech_key:google']);
    expect(Buffer.concat(secrets.map(({ ciphertext }) => ciphertext)).includes(KEY)).toBe(false);
    expect(secrets.every(({ tenant_id }) => tenant_id === A.tenant)).toBe(true);
  });

  test.each([
    [
      'an extra field beside the key',
      {
        method: 'PUT',
        url: '/v1/ai/speech-providers/google/key',
        payload: { key: KEY, note: KEY },
      },
    ],
    [
      'the key sent to a provider that does not exist',
      { method: 'PUT', url: '/v1/ai/speech-providers/openrouter/key', payload: { key: KEY } },
    ],
    [
      'the key sent with the switch of a provider',
      {
        method: 'PUT',
        url: '/v1/ai/speech-providers/google',
        payload: { enabled: true, key: KEY },
      },
    ],
    [
      'the key pasted into the AI config',
      {
        method: 'PUT',
        url: '/v1/ai/config',
        payload: { task_key: 'extract.items', api_key: KEY },
      },
    ],
    [
      'the key with a character that a key never has',
      { method: 'PUT', url: '/v1/ai/speech-providers/google/key', payload: { key: `${KEY}\n!` } },
    ],
  ] as const)('%s is refused with 400, and the error does not repeat it', async (_, request) => {
    const before = await ownerState();
    const response = await send(request, 'owner');
    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain(KEY);
    expect(response.body).not.toContain(KEY_END);
    expect(await ownerState()).toBe(before);
  });

  test('a body that is not JSON, holding the key, is refused without repeating it', async () => {
    const response = await stack.app.inject({
      method: 'PUT',
      url: '/v1/ai/speech-providers/google/key',
      headers: {
        authorization: `Bearer ${credentials['owner'] ?? ''}`,
        'content-type': 'application/json',
      },
      payload: `{"key": "${KEY}"`,
    });
    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain(KEY);
    expect(response.body).not.toContain(KEY_END);
  });

  test('a connection test that the provider refuses says so, without the key', async () => {
    const calls = reached;
    const response = await send(
      { method: 'POST', url: '/v1/ai/speech-providers/google/test' },
      'owner',
    );
    expect(reached).toBeGreaterThan(calls);
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain(KEY);
    expect(response.body).not.toContain(KEY_END);
  });

  test('no log line of this suite, refusals and errors included, ever held the key', () => {
    expect(logged.length).toBeGreaterThan(0);
    expect(logged).not.toContain(KEY);
    expect(logged).not.toContain(KEY_END);
  });
});
