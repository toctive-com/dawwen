// SPDX-License-Identifier: AGPL-3.0-only
// Passkeys (F0.4, 02-architecture §4.2, T0.4-05) on real Postgres as `dawwen_auth`, with a software authenticator.
import { schema } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { Controller, HttpCode, Post } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { userHandleOf } from './passkeys.js';
import { createMemoryPushes } from './push.js';
import type { SessionTokens } from './sessions.js';
import { StepUp } from './step-up.guard.js';
import { type Ceremony, SoftAuthenticator } from './testing/authenticator.js';
import { A, addUser, type AuthStack, B, startAuthStack, WEB_ORIGIN } from './testing/stack.js';

/** A covered action of each level, as a settings route declares them. */
@Controller('test-passkey')
class CoveredController {
  @Post('two')
  @HttpCode(204)
  @StepUp(2, 'test.two')
  two(): void {}

  @Post('adaptive')
  @HttpCode(204)
  @StepUp('adaptive', 'test.adaptive')
  adaptive(): void {}
}

const RP_ID = new URL(WEB_ORIGIN).hostname;
const pushes = createMemoryPushes();
let stack: AuthStack;
let people = 0;
let addresses = 0;

beforeAll(async () => {
  stack = await startAuthStack({ pushes }, { testControllers: [CoveredController] });
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

const newIp = () => `198.18.0.${(addresses = (addresses % 250) + 1)}`;
const newKey = (options?: { counts?: boolean }) =>
  new SoftAuthenticator(RP_ID, WEB_ORIGIN, options);

/** A user of their own in tenant A, so that devices, limits and proofs of one test stay out of the next. */
async function newPerson(tenant = A.tenant): Promise<{ user: string; email: string }> {
  people += 1;
  const person = { user: testId(6000 + people), email: `passkey-${people}@example.com` };
  await addUser(stack.owner, tenant, person.user, person.email);
  return person;
}

type Platform = 'web' | 'ios';
const device = (platform: Platform, id?: string) => ({
  ...(id && { id }),
  platform,
  form_factor: platform === 'ios' ? 'phone' : 'web',
  locale: 'en',
});

async function signInByLink(email: string, platform: Platform = 'web'): Promise<SessionTokens> {
  const asked = await stack.app.inject({
    method: 'POST',
    url: '/v1/auth/magic-link',
    payload: { email },
    remoteAddress: newIp(),
  });
  const { nonce } = asked.json<{ nonce: string }>();
  const text = stack.mailer.sent.findLast(({ to }) => to === email)?.text ?? '';
  const token = /#t=([\w-]{43})/.exec(text)?.[1] ?? '';
  const response = await stack.app.inject({
    method: 'POST',
    url: '/v1/auth/magic-link/verify',
    payload: { token, nonce, device: device(platform) },
    remoteAddress: newIp(),
  });
  expect(response.statusCode).toBe(200);
  return response.json<SessionTokens>();
}

const call = (
  method: 'GET' | 'POST' | 'DELETE',
  url: string,
  session?: SessionTokens,
  payload?: object,
  headers: Record<string, string> = {},
) =>
  stack.app.inject({
    method,
    url,
    ...(payload && { payload }),
    headers: { ...headers, ...(session && { authorization: `Bearer ${session.access_token}` }) },
    remoteAddress: newIp(),
  });
const post = (url: string, session?: SessionTokens, payload: object = {}) =>
  call('POST', url, session, payload);

async function proveByEmail(session: SessionTokens, email: string): Promise<void> {
  expect((await post('/v1/auth/step-up/email', session)).statusCode).toBe(204);
  const text = stack.mailer.sent.findLast(({ to }) => to === email)?.text ?? '';
  const code = /Confirmation code: (\d{6})/.exec(text)?.[1] ?? '';
  expect((await post('/v1/auth/step-up/email/verify', session, { code })).statusCode).toBe(200);
}

async function registerOptions(session: SessionTokens): Promise<Ceremony> {
  const response = await post('/v1/auth/passkey/register/options', session);
  expect(response.statusCode).toBe(200);
  return response.json<Ceremony>();
}

/** A web user with a passkey, added after an email step-up, as the first passkey may be. */
async function withPasskey(): Promise<{
  user: string;
  email: string;
  web: SessionTokens;
  key: SoftAuthenticator;
}> {
  const { user, email } = await newPerson();
  const web = await signInByLink(email);
  await proveByEmail(web, email);
  const key = newKey();
  const credential = key.register(await registerOptions(web));
  const response = await post('/v1/auth/passkey/register/verify', web, {
    credential,
    name: 'Laptop',
  });
  expect(response.statusCode).toBe(200);
  return { user, email, web, key };
}

async function signInOptions(): Promise<Ceremony> {
  const response = await post('/v1/auth/passkey/authenticate/options');
  expect(response.statusCode).toBe(200);
  return response.json<Ceremony>();
}

const signInWith = (credential: object, platform: Platform = 'web', headers = {}) =>
  call(
    'POST',
    '/v1/auth/passkey/authenticate/verify',
    undefined,
    { credential, device: device(platform) },
    headers,
  );

const eventsOf = (user: string, kind: string) =>
  stack.owner
    .select()
    .from(schema.security_events)
    .where(
      and(
        eq(schema.security_events.user_id, user),
        eq(schema.security_events.kind, kind as 'auth.sign_in'),
      ),
    );

describe('registration', () => {
  test('[F0.4-AC13] adding the first passkey needs a fresh Level 1 proof, and sends the notice', async () => {
    const { user, email } = await newPerson();
    const web = await signInByLink(email);
    const refused = await post('/v1/auth/passkey/register/options', web);
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({
      code: 'E_STEP_UP_REQUIRED',
      step_up: { level: 1, methods: ['email_code'] },
    });

    await proveByEmail(web, email);
    const options = await registerOptions(web);
    expect(options).toMatchObject({
      rp: { id: RP_ID, name: 'Dawwen' },
      user: { id: userHandleOf(user), name: email },
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    const key = newKey();
    const sent = stack.mailer.sent.length;
    const response = await post('/v1/auth/passkey/register/verify', web, {
      credential: key.register(options),
      name: 'Laptop',
    });
    expect(response.statusCode).toBe(200);
    const view = response.json<{ id: string }>();
    expect(view).toMatchObject({ name: 'Laptop', last_used_at: null });

    const [row] = await stack.owner
      .select()
      .from(schema.auth_passkeys)
      .where(eq(schema.auth_passkeys.id, view.id));
    expect(row).toMatchObject({
      tenant_id: A.tenant,
      user_id: user,
      counter: 0,
      transports: ['internal', 'hybrid'],
    });
    expect(row?.credential_id.toString('base64url')).toBe(key.id);
    const [event] = await eventsOf(user, 'auth.passkey_registered');
    expect(event).toMatchObject({ device_id: web.device_id, detail: { passkey_id: view.id } });
    expect(stack.mailer.sent.slice(sent).map(({ to, subject }) => [to, subject])).toEqual([
      [email, 'A security setting was changed'],
    ]);

    const listed = await call('GET', '/v1/auth/passkeys', web);
    expect(listed.json<{ passkeys: { id: string }[] }>().passkeys.map(({ id }) => id)).toEqual([
      view.id,
    ]);
  });

  test('[F0.4-AC13] a further passkey needs Level 2: an email code is no longer enough', async () => {
    const { web, email, key } = await withPasskey();
    await proveByEmail(web, email);
    const refused = await post('/v1/auth/passkey/register/options', web);
    expect(refused.json()).toMatchObject({
      code: 'E_STEP_UP_REQUIRED',
      step_up: { level: 2, methods: ['passkey'] },
    });

    const options = await post('/v1/auth/step-up/passkey/options', web);
    const proof = await post('/v1/auth/step-up/passkey/verify', web, {
      credential: key.assert(options.json<Ceremony>()),
    });
    expect(proof.statusCode).toBe(200);
    const second = newKey();
    const response = await post('/v1/auth/passkey/register/verify', web, {
      credential: second.register(await registerOptions(web)),
    });
    expect(response.statusCode).toBe(200);
  });

  test('a challenge works once, on the device that asked, for 5 minutes', async () => {
    const { email } = await newPerson();
    const web = await signInByLink(email);
    const other = await signInByLink(email);
    await proveByEmail(web, email);
    await proveByEmail(other, email);
    const key = newKey();
    const verify = (session: SessionTokens, credential: object) =>
      post('/v1/auth/passkey/register/verify', session, { credential });

    // Another device of the same user cannot answer this device's challenge.
    const options = await registerOptions(web);
    expect((await verify(other, key.register(options))).statusCode).toBe(400);
    // A failed answer of this device uses it up: the right answer comes too late.
    expect(
      (await verify(web, key.register(options, { origin: 'https://evil.example.org' }))).statusCode,
    ).toBe(400);
    expect((await verify(web, key.register(options))).statusCode).toBe(400);

    const late = await registerOptions(web);
    stack.clock.advance({ minutes: 5, seconds: 1 });
    await proveByEmail(web, email);
    expect((await verify(web, key.register(late))).statusCode).toBe(400);

    const once = key.register(await registerOptions(web));
    expect((await verify(web, once)).statusCode).toBe(200);
    // A further passkey needs Level 2: with it, the same answer still finds its challenge used up.
    const proof = (await post('/v1/auth/step-up/passkey/options', web)).json<Ceremony>();
    await post('/v1/auth/step-up/passkey/verify', web, { credential: key.assert(proof) });
    expect((await verify(web, once)).statusCode).toBe(400);
  });

  test('a credential made for another site or without user verification is refused', async () => {
    const { user, email } = await newPerson();
    const web = await signInByLink(email);
    await proveByEmail(web, email);
    const verify = (credential: object) =>
      post('/v1/auth/passkey/register/verify', web, { credential });
    const key = newKey();
    for (const wrong of [
      { origin: 'https://evil.example.org' },
      { rpId: 'evil.example.org' },
      { verified: false },
    ]) {
      const response = await verify(key.register(await registerOptions(web), wrong));
      expect(response.statusCode, JSON.stringify(wrong)).toBe(400);
      expect(response.json()).toMatchObject({ code: 'E_INVALID_REQUEST', fields: ['credential'] });
    }
    expect(
      await stack.owner.$count(schema.auth_passkeys, eq(schema.auth_passkeys.user_id, user)),
    ).toBe(0);
  });

  test('a credential id that exists already is refused, also from another tenant', async () => {
    const { key } = await withPasskey();
    const { email } = await newPerson(B.tenant);
    const web = await signInByLink(email);
    await proveByEmail(web, email);
    const response = await post('/v1/auth/passkey/register/verify', web, {
      credential: key.register(await registerOptions(web)),
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('sign-in', () => {
  test('a passkey signs a new device in like a magic link, without an email', async () => {
    const { user, key } = await withPasskey();
    const response = await signInWith(key.assert(await signInOptions()), 'ios');
    expect(response.statusCode).toBe(200);
    const tokens = response.json<SessionTokens>();
    expect(tokens).toMatchObject({ user_id: user, tenant_id: A.tenant });
    expect(tokens.refresh_token).toMatch(/^[\w-]{43}$/);
    const whoAmI = await call('GET', '/v1/auth/session', tokens);
    expect(whoAmI.json()).toEqual({
      user_id: user,
      tenant_id: A.tenant,
      device_id: tokens.device_id,
    });
    const signIns = await eventsOf(user, 'auth.sign_in');
    expect(signIns.at(-1)).toMatchObject({
      device_id: tokens.device_id,
      detail: { method: 'passkey', new_device: true },
    });
    const [row] = await stack.owner
      .select()
      .from(schema.auth_passkeys)
      .where(eq(schema.auth_passkeys.user_id, user));
    expect(row).toMatchObject({ counter: 1, last_used_at: stack.clock.now() });
  });

  test('the web app gets its refresh token as the cookie', async () => {
    const { key } = await withPasskey();
    const response = await signInWith(key.assert(await signInOptions()), 'web', {
      'x-dawwen-client': 'web',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).not.toHaveProperty('refresh_token');
    expect(String(response.headers['set-cookie'])).toMatch(/^__Host-dawwen_rt=[\w-]{43}; /);
  });

  test('the other devices hear of the new device, worded as a notice', async () => {
    const { web, key } = await withPasskey();
    const response = await signInWith(key.assert(await signInOptions()), 'ios');
    expect(response.statusCode).toBe(200);
    expect(pushes.sent.at(-1)).toMatchObject({
      deviceIds: [web.device_id],
      push: { kind: 'new_device_sign_in', platform: 'ios', method: 'passkey' },
    });
  });

  test('a replayed assertion, a reused challenge and a counter that goes back are refused', async () => {
    const { user, key } = await withPasskey();
    const options = await signInOptions();
    const first = key.assert(options);
    expect((await signInWith(first)).statusCode).toBe(200);
    // The same answer again: its challenge is used up.
    const replay = await signInWith(first);
    expect(replay.statusCode).toBe(401);
    expect(replay.json()).toMatchObject({ code: 'E_UNAUTHENTICATED' });
    // A new challenge, signed by a copy of the key whose counter is behind (a cloned authenticator).
    key.counter -= 1;
    expect((await signInWith(key.assert(await signInOptions()))).statusCode).toBe(401);
    const failures = await eventsOf(user, 'auth.sign_in_failed');
    expect(failures.map(({ detail }) => detail)).toEqual([
      expect.objectContaining({ method: 'passkey', reason: 'challenge' }),
      expect.objectContaining({ method: 'passkey', reason: 'assertion' }),
    ]);
  });

  test('an authenticator that does not count may sign in again', async () => {
    const { user, email } = await newPerson();
    const web = await signInByLink(email);
    await proveByEmail(web, email);
    const key = newKey({ counts: false });
    expect(
      (
        await post('/v1/auth/passkey/register/verify', web, {
          credential: key.register(await registerOptions(web)),
        })
      ).statusCode,
    ).toBe(200);
    for (let n = 0; n < 2; n += 1) {
      expect((await signInWith(key.assert(await signInOptions()))).statusCode).toBe(200);
    }
    expect(await eventsOf(user, 'auth.sign_in_failed')).toHaveLength(0);
  });

  test('every other refusal is 401 E_UNAUTHENTICATED', async () => {
    const { key, user } = await withPasskey();
    const refusals = [
      key.assert(await signInOptions(), { origin: 'https://evil.example.org' }),
      key.assert(await signInOptions(), { rpId: 'evil.example.org' }),
      key.assert(await signInOptions(), { verified: false }),
      // Another user's handle: the passkey must name its own user.
      key.assert(await signInOptions(), { userHandle: userHandleOf(B.user) }),
      // A key that the server never saw.
      newKey().assert(await signInOptions()),
      // A challenge that the server never issued.
      key.assert({ challenge: 'A'.repeat(43) }),
    ];
    for (const credential of refusals) {
      const response = await signInWith(credential);
      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({ code: 'E_UNAUTHENTICATED' });
    }
    expect(await eventsOf(user, 'auth.sign_in')).toHaveLength(1);

    // A challenge of another ceremony does not sign in either.
    const { web: other } = await withPasskey();
    const stepUp = (await post('/v1/auth/step-up/passkey/options', other)).json<Ceremony>();
    expect((await signInWith(key.assert(stepUp))).statusCode).toBe(401);
  });

  test('a disabled user cannot sign in with a passkey', async () => {
    const { user, key } = await withPasskey();
    await stack.owner
      .update(schema.users)
      .set({ status: 'disabled' })
      .where(eq(schema.users.id, user));
    expect((await signInWith(key.assert(await signInOptions()))).statusCode).toBe(401);
  });
});

describe('step-up', () => {
  test('[F0.4-AC13] a passkey assertion proves Level 2, the covered change succeeds and sends its notice', async () => {
    const { user, email, web, key } = await withPasskey();
    const refused = await post('/v1/test-passkey/two', web);
    expect(refused.json()).toMatchObject({
      code: 'E_STEP_UP_REQUIRED',
      step_up: { level: 2, methods: ['passkey'] },
    });

    const options = await post('/v1/auth/step-up/passkey/options', web);
    expect(options.json<{ allowCredentials: { id: string }[] }>().allowCredentials).toEqual([
      expect.objectContaining({ id: key.id }),
    ]);
    const proof = await post('/v1/auth/step-up/passkey/verify', web, {
      credential: key.assert(options.json<Ceremony>()),
    });
    expect(proof.statusCode).toBe(200);
    expect(proof.json()).toEqual({
      level: 2,
      expires_at: new Date(stack.clock.now().getTime() + 5 * 60_000).toISOString(),
    });
    const verified = await eventsOf(user, 'auth.step_up_verified');
    expect(verified.at(-1)).toMatchObject({
      device_id: web.device_id,
      detail: { method: 'passkey', level: 2 },
    });

    const sent = stack.mailer.sent.length;
    expect((await post('/v1/test-passkey/two', web)).statusCode).toBe(204);
    expect((await post('/v1/test-passkey/adaptive', web)).statusCode).toBe(204);
    expect(stack.mailer.sent.slice(sent).map(({ to }) => to)).toEqual([email, email]);

    stack.clock.advance({ minutes: 5, seconds: 1 });
    expect((await post('/v1/test-passkey/two', web)).statusCode).toBe(403);
  });

  test('[F0.4-AC13] once the account has a passkey, adaptive actions refuse an email code', async () => {
    const { web, email } = await withPasskey();
    await proveByEmail(web, email);
    const response = await post('/v1/test-passkey/adaptive', web);
    expect(response.json()).toMatchObject({
      code: 'E_STEP_UP_REQUIRED',
      step_up: { level: 2, methods: ['passkey'] },
    });
  });

  test("only the user's own passkey, on the device that asked, proves presence", async () => {
    const { user, web, key } = await withPasskey();
    const { key: otherKey } = await withPasskey();
    const options = (await post('/v1/auth/step-up/passkey/options', web)).json<Ceremony>();
    const verify = (credential: object) =>
      post('/v1/auth/step-up/passkey/verify', web, { credential });
    // Another user's passkey on this user's challenge.
    expect((await verify(otherKey.assert(options))).statusCode).toBe(400);
    // The challenge is used up by the failed try.
    expect((await verify(key.assert(options))).statusCode).toBe(400);
    expect(await eventsOf(user, 'auth.step_up_failed')).toHaveLength(2);
    expect((await post('/v1/test-passkey/two', web)).statusCode).toBe(403);
  });

  test('a user without a passkey gets no step-up challenge', async () => {
    const { email } = await newPerson();
    const web = await signInByLink(email);
    const response = await post('/v1/auth/step-up/passkey/options', web);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'E_FORBIDDEN' });
  });
});

describe('removal', () => {
  test('removing a passkey needs Level 2, writes its event and leaves the others', async () => {
    const { user, email, web, key } = await withPasskey();
    const [{ id } = { id: '' }] = (await call('GET', '/v1/auth/passkeys', web)).json<{
      passkeys: { id: string }[];
    }>().passkeys;
    await proveByEmail(web, email);
    const refused = await call('DELETE', `/v1/auth/passkeys/${id}`, web);
    expect(refused.json()).toMatchObject({ code: 'E_STEP_UP_REQUIRED', step_up: { level: 2 } });

    const options = (await post('/v1/auth/step-up/passkey/options', web)).json<Ceremony>();
    await post('/v1/auth/step-up/passkey/verify', web, { credential: key.assert(options) });
    // Another user's passkey is not found, like an id that exists nowhere.
    const { user: other } = await withPasskey();
    const [foreign] = await stack.owner
      .select({ id: schema.auth_passkeys.id })
      .from(schema.auth_passkeys)
      .where(eq(schema.auth_passkeys.user_id, other));
    expect((await call('DELETE', `/v1/auth/passkeys/${foreign?.id ?? ''}`, web)).statusCode).toBe(
      404,
    );

    expect((await call('DELETE', `/v1/auth/passkeys/${id}`, web)).statusCode).toBe(204);
    expect((await call('GET', '/v1/auth/passkeys', web)).json()).toEqual({ passkeys: [] });
    const [event] = await eventsOf(user, 'auth.passkey_removed');
    expect(event).toMatchObject({ device_id: web.device_id, detail: { passkey_id: id } });
    expect(
      await stack.owner.$count(schema.auth_passkeys, eq(schema.auth_passkeys.user_id, other)),
    ).toBe(1);
    // Removed, it signs nobody in.
    expect((await signInWith(key.assert(await signInOptions()))).statusCode).toBe(401);
  });
});
