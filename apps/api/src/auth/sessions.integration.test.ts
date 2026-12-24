// SPDX-License-Identifier: AGPL-3.0-only
import { schema } from '@dawwen/db';
import { CONTAINER_STOP_MS } from '@dawwen/testing';
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type DeviceInput, SessionService, type SessionTokens } from './sessions.js';
import { A, type AuthStack, B, startAuthStack, WEB_ORIGIN } from './testing/stack.js';

let stack: AuthStack;

beforeAll(async () => {
  stack = await startAuthStack();
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

const phone: DeviceInput = {
  platform: 'ios',
  form_factor: 'phone',
  app_version: '1.0',
  locale: 'ar',
};
const requester = { ip: '203.0.113.7', userAgent: 'test' };

/** What a successful magic link does at its end. */
async function signIn(who = A, device: DeviceInput = phone): Promise<SessionTokens> {
  const sessions = stack.app.get(SessionService);
  const { tokens } = await stack.db.withTenant({ tenantId: who.tenant }, (tx) =>
    sessions.start(
      tx,
      { tenantId: who.tenant, userId: who.user, device, method: 'magic_link' },
      requester,
    ),
  );
  return tokens;
}

const refresh = (token: string) =>
  stack.app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refresh_token: token } });
const whoAmI = (access: string) =>
  stack.app.inject({
    method: 'GET',
    url: '/v1/auth/session',
    headers: { authorization: `Bearer ${access}` },
  });
const events = (kind: string, tenant = A.tenant) =>
  stack.owner
    .select()
    .from(schema.security_events)
    .where(
      and(
        eq(schema.security_events.tenant_id, tenant),
        eq(schema.security_events.kind, kind as 'auth.logout'),
      ),
    );
const liveSessions = (deviceId: string) =>
  stack.owner
    .select()
    .from(schema.auth_sessions)
    .where(
      and(eq(schema.auth_sessions.device_id, deviceId), isNull(schema.auth_sessions.revoked_at)),
    );

describe('sign-in', () => {
  test('registers the device, stores only a hash and answers with working tokens', async () => {
    const tokens = await signIn();
    const [device] = await stack.owner
      .select()
      .from(schema.devices)
      .where(eq(schema.devices.id, tokens.device_id));
    expect(device).toMatchObject({
      tenant_id: A.tenant,
      user_id: A.user,
      platform: 'ios',
      scope: 'full',
    });
    const [session] = await liveSessions(tokens.device_id);
    expect(session?.refresh_token_hash).toHaveLength(32);
    expect(session?.refresh_token_hash.toString()).not.toContain(tokens.refresh_token);
    expect(session?.ip_hash).toHaveLength(32);

    const response = await whoAmI(tokens.access_token);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      user_id: A.user,
      tenant_id: A.tenant,
      device_id: tokens.device_id,
    });
    const signIns = await events('auth.sign_in');
    expect(signIns.at(-1)).toMatchObject({ outcome: 'success', device_id: tokens.device_id });
    expect(signIns.at(-1)?.detail).toEqual({ method: 'magic_link', new_device: true });
  });

  test('a known device keeps its row; a device id of another tenant gets a new row', async () => {
    const first = await signIn();
    const again = await signIn(A, { ...phone, id: first.device_id, app_version: '1.1' });
    expect(again.device_id).toBe(first.device_id);
    const other = await signIn(B, { ...phone, id: first.device_id });
    expect(other.device_id).not.toBe(first.device_id);
    const [rowB] = await stack.owner
      .select()
      .from(schema.devices)
      .where(eq(schema.devices.id, other.device_id));
    expect(rowB?.tenant_id).toBe(B.tenant);
  });

  test('[F0.4-AC10] a PowerSync token cannot call the API', async () => {
    const { device_id } = await signIn();
    const sync = await stack.keys.sign(
      'powersync',
      { sub: A.user, tenant_id: A.tenant, device_id },
      stack.clock.now(),
    );
    const response = await whoAmI(sync);
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'E_UNAUTHENTICATED' });
    expect((await stack.app.inject({ method: 'GET', url: '/v1/auth/session' })).statusCode).toBe(
      401,
    );
  });
});

describe('refresh', () => {
  test('[F0.4-AC1] a device offline for 10 days refreshes without signing in again', async () => {
    const first = await signIn();
    stack.clock.advance({ days: 10 });
    const response = await refresh(first.refresh_token);
    expect(response.statusCode).toBe(200);
    const next = response.json<SessionTokens>();
    expect(next.refresh_token).not.toBe(first.refresh_token);
    expect(next.device_id).toBe(first.device_id);
    expect((await whoAmI(next.access_token)).statusCode).toBe(200);
    expect(await liveSessions(first.device_id)).toHaveLength(1);
  });

  test('the 60 days slide with each use, and a token unused for longer is refused', async () => {
    let token = (await signIn()).refresh_token;
    for (let use = 0; use < 3; use += 1) {
      stack.clock.advance({ days: 50 });
      const response = await refresh(token);
      expect(response.statusCode).toBe(200);
      token = response.json<SessionTokens>().refresh_token;
    }
    stack.clock.advance({ days: 61 });
    const response = await refresh(token);
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'E_UNAUTHENTICATED' });
  });

  test('an unknown token is refused without detail', async () => {
    const response = await refresh('x'.repeat(43));
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual(expect.objectContaining({ code: 'E_UNAUTHENTICATED' }));
    expect(response.json()).not.toHaveProperty('wipe');
  });

  test('two refreshes that race after a resume both get tokens within 30 seconds', async () => {
    const first = await signIn();
    const [one, two] = await Promise.all([
      refresh(first.refresh_token),
      refresh(first.refresh_token),
    ]);
    expect([one.statusCode, two.statusCode]).toEqual([200, 200]);
    const kept = two.json<SessionTokens>().refresh_token;
    stack.clock.advance({ seconds: 20 });
    // The app kept the second answer; the next use of it ends the first one.
    expect((await refresh(kept)).statusCode).toBe(200);
    stack.clock.advance({ minutes: 5 });
    const late = await refresh(one.json<SessionTokens>().refresh_token);
    expect(late.statusCode).toBe(401);
    expect(late.json()).toMatchObject({ code: 'E_SESSION_REVOKED', wipe: false });
  });

  test('two refreshes that race keep getting tokens, every time', async () => {
    // The race above depends on which refresh takes the lock first; a few rounds make the waiting one certain.
    for (let round = 0; round < 10; round += 1) {
      const first = await signIn();
      const answers = await Promise.all([
        refresh(first.refresh_token),
        refresh(first.refresh_token),
        refresh(first.refresh_token),
      ]);
      expect(answers.map((answer) => answer.statusCode)).toEqual([200, 200, 200]);
    }
  });

  test('[F0.4-AC2] a token used twice outside the grace revokes the device, without a wipe, and alerts', async () => {
    const first = await signIn();
    const rotated = (await refresh(first.refresh_token)).json<SessionTokens>();
    stack.mailer.sent.length = 0;
    stack.clock.advance({ seconds: 31 });

    const reuse = await refresh(first.refresh_token);
    expect(reuse.statusCode).toBe(401);
    expect(reuse.json()).toMatchObject({ code: 'E_SESSION_REVOKED', wipe: false });

    expect(await liveSessions(first.device_id)).toHaveLength(0);
    const [device] = await stack.owner
      .select()
      .from(schema.devices)
      .where(eq(schema.devices.id, first.device_id));
    expect(device?.disabled_at).toBeNull();
    const next = await whoAmI(rotated.access_token);
    expect(next.statusCode).toBe(401);
    expect(next.json()).toMatchObject({ code: 'E_SESSION_REVOKED', wipe: false });
    const afterwards = await refresh(rotated.refresh_token);
    expect(afterwards.json()).toMatchObject({ code: 'E_SESSION_REVOKED', wipe: false });

    const [event] = (await events('auth.refresh_reuse_revoked')).filter(
      ({ device_id }) => device_id === first.device_id,
    );
    expect(event).toMatchObject({ outcome: 'blocked', user_id: A.user });
    expect(event?.detail).toEqual({ seconds_since_rotation: 31 });
    expect(stack.mailer.sent).toHaveLength(1);
    expect(stack.mailer.sent[0]).toMatchObject({
      to: A.email,
      subject: 'Sign-in ended on one of your devices',
    });
    expect(stack.mailer.sent[0]?.text).not.toContain(first.refresh_token);

    // The device signs in again and keeps its row.
    const back = await signIn(A, { ...phone, id: first.device_id });
    expect(back.device_id).toBe(first.device_id);
  });

  test('[F0.4-AC6] a device the owner revoked is told to wipe', async () => {
    const tokens = await signIn();
    await stack.owner
      .update(schema.devices)
      .set({ disabled_at: stack.clock.now() })
      .where(eq(schema.devices.id, tokens.device_id));
    expect((await refresh(tokens.refresh_token)).json()).toMatchObject({
      code: 'E_SESSION_REVOKED',
      wipe: true,
    });
    expect((await whoAmI(tokens.access_token)).json()).toMatchObject({
      code: 'E_SESSION_REVOKED',
      wipe: true,
    });
  });
});

describe('logout', () => {
  test('ends the device sessions, records it, and is not taken for a theft afterwards', async () => {
    const tokens = await signIn();
    stack.mailer.sent.length = 0;
    const response = await stack.app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      payload: { refresh_token: tokens.refresh_token },
    });
    expect(response.statusCode).toBe(204);
    expect(await liveSessions(tokens.device_id)).toHaveLength(0);
    expect(
      (await events('auth.logout')).some(({ device_id }) => device_id === tokens.device_id),
    ).toBe(true);
    stack.clock.advance({ minutes: 5 });
    expect((await refresh(tokens.refresh_token)).json()).toMatchObject({
      code: 'E_SESSION_REVOKED',
      wipe: false,
    });
    expect(stack.mailer.sent).toHaveLength(0);
  });
});

describe('the web app keeps the refresh token in a cookie (02-architecture §4.2)', () => {
  const cookieRefresh = (token: string, headers: Record<string, string>) =>
    stack.app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: {},
      headers: { cookie: `__Host-dawwen_rt=${token}`, ...headers },
    });

  test('from the web origin with the client header: a new cookie and no token in the body', async () => {
    const { refresh_token } = await signIn();
    const response = await cookieRefresh(refresh_token, {
      origin: WEB_ORIGIN,
      'x-dawwen-client': 'web',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).not.toHaveProperty('refresh_token');
    expect(response.headers['set-cookie']).toMatch(
      /^__Host-dawwen_rt=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=5184000$/,
    );
  });

  test.each([
    ['a foreign origin', { origin: 'https://evil.example.com', 'x-dawwen-client': 'web' }],
    ['no client header', { origin: WEB_ORIGIN }],
    ['no origin', { 'x-dawwen-client': 'web' }],
  ])('refuses the cookie with %s', async (_, headers: Record<string, string>) => {
    const { refresh_token } = await signIn();
    const response = await cookieRefresh(refresh_token, headers);
    expect(response.statusCode).toBe(403);
    // Refused before use: the token still works.
    expect((await refresh(refresh_token)).statusCode).toBe(200);
  });

  test('a body token wins over a stale cookie, which stays untouched', async () => {
    const { refresh_token } = await signIn();
    const response = await stack.app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refresh_token },
      headers: { cookie: '__Host-dawwen_rt=stale' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toHaveProperty('refresh_token');
    expect(response.headers['set-cookie']).toBeUndefined();
  });
});

test('the application role cannot use the refresh lookup', async () => {
  const { rows } = await stack.owner.execute<{ allowed: boolean }>(
    "SELECT has_function_privilege('dawwen_app', 'resolve_refresh(bytea)', 'EXECUTE') AS allowed",
  );
  expect(rows[0]?.allowed).toBe(false);
});
