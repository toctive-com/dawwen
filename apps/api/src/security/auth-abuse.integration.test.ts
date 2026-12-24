// SPDX-License-Identifier: AGPL-3.0-only
// The sign-in and step-up cases of T0.4-11 that the suites of apps/api/src/auth do not cover yet. What those suites
// already prove is listed in docs/auth.md ("Security test suites"); the cases that wait for a component are `todo`
// below, each with the task that builds it.
import { stepUpOf, updateSecurity } from '@dawwen/core';
import { schema } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { and, eq, isNull } from 'drizzle-orm';
import { decodeJwt } from 'jose';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { SessionTokens } from '../auth/sessions.js';
import { createMemoryPushes } from '../auth/push.js';
import { StepUpService } from '../auth/step-up.js';
import { type Ceremony, SoftAuthenticator } from '../auth/testing/authenticator.js';
import {
  A,
  addUser,
  type AuthStack,
  B,
  startAuthStack,
  WEB_ORIGIN,
} from '../auth/testing/stack.js';

const pushes = createMemoryPushes();
let stack: AuthStack;
let people = 0;
let addresses = 0;

beforeAll(async () => {
  stack = await startAuthStack({ pushes });
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

const newIp = () => `203.0.113.${(addresses = (addresses % 250) + 1)}`;

/** A user of their own in tenant A, so that devices, limits and proofs of one test stay out of the next. */
async function newPerson(): Promise<{ user: string; email: string }> {
  people += 1;
  const person = { user: testId(4000 + people), email: `abuse-${people}@example.com` };
  await addUser(stack.owner, A.tenant, person.user, person.email);
  return person;
}

type Platform = 'web' | 'ios';

/** Signs in with the emailed link, as the app does, on a new device or on the device `id`. */
async function signIn(email: string, platform: Platform, id?: string): Promise<SessionTokens> {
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
    payload: {
      token,
      nonce,
      device: { id, platform, form_factor: platform === 'ios' ? 'phone' : 'web', locale: 'en' },
    },
    remoteAddress: newIp(),
  });
  expect(response.statusCode).toBe(200);
  return response.json<SessionTokens>();
}

const post = (session: SessionTokens, url: string, payload: object = {}) =>
  stack.app.inject({
    method: 'POST',
    url,
    payload,
    headers: { authorization: `Bearer ${session.access_token}` },
    remoteAddress: newIp(),
  });

const refresh = (token: string) =>
  stack.app.inject({
    method: 'POST',
    url: '/v1/auth/refresh',
    payload: { refresh_token: token },
    remoteAddress: newIp(),
  });

const command = (n: number, device: string, patch: object) => ({
  id: testId(5000 + n),
  name: 'settings.update',
  v: 1,
  args: { group: 'general', patch },
  client_seq: n,
  issued_at: '2026-12-23T09:00:00.000Z',
  device_id: device,
  build_id: 'ios-1',
});

const upload = (session: SessionTokens, commands: object[]) =>
  stack.app.inject({
    method: 'POST',
    url: '/v1/sync/upload',
    headers: { authorization: `Bearer ${session.access_token}`, 'x-dawwen-build': 'ios-1' },
    payload: { sent_at: '2026-12-23T09:30:00.000Z', commands },
    remoteAddress: newIp(),
  });

async function proveByEmail(session: SessionTokens, email: string): Promise<void> {
  expect((await post(session, '/v1/auth/step-up/email')).statusCode).toBe(204);
  const text = stack.mailer.sent.findLast(({ to }) => to === email)?.text ?? '';
  const code = /Confirmation code: (\d{6})/.exec(text)?.[1] ?? '';
  expect((await post(session, '/v1/auth/step-up/email/verify', { code })).statusCode).toBe(200);
}

describe('[F0.4-AC11] a reused refresh token never costs the pending commands', () => {
  test('revoked without a wipe, the same device signs in again and uploads its queue', async () => {
    const { email } = await newPerson();
    const phone = await signIn(email, 'ios');
    // The server rotated, the answer was lost, and the retry came after the 30-second grace.
    expect((await refresh(phone.refresh_token)).statusCode).toBe(200);
    stack.clock.advance({ seconds: 31 });
    const reuse = await refresh(phone.refresh_token);
    expect(reuse.statusCode).toBe(401);
    expect(reuse.json()).toMatchObject({ code: 'E_SESSION_REVOKED', wipe: false });

    // Three commands made offline in the meantime are refused with the same flag: nothing is lost or wiped.
    const queue = [
      command(1, phone.device_id, { numerals: 'latn' }),
      command(2, phone.device_id, { theme: 'dark' }),
      command(3, phone.device_id, { numerals: 'arab' }),
    ];
    const refused = await upload(phone, queue);
    expect(refused.json()).toMatchObject({ code: 'E_SESSION_REVOKED', wipe: false });
    const [device] = await stack.owner
      .select()
      .from(schema.devices)
      .where(eq(schema.devices.id, phone.device_id));
    expect(device?.disabled_at).toBeNull();

    // Signed in again as the same user on the same device: the same row, and the whole queue goes up.
    const again = await signIn(email, 'ios', phone.device_id);
    expect(again.device_id).toBe(phone.device_id);
    const uploaded = await upload(again, queue);
    expect(uploaded.statusCode).toBe(200);
    expect(
      uploaded.json<{ outcomes: { status: string }[] }>().outcomes.map(({ status }) => status),
    ).toEqual(['applied', 'applied', 'applied']);
    const live = await stack.owner
      .select()
      .from(schema.auth_sessions)
      .where(
        and(
          eq(schema.auth_sessions.device_id, phone.device_id),
          isNull(schema.auth_sessions.revoked_at),
        ),
      );
    expect(live).toHaveLength(1);
  });

  test.todo(
    '[F0.4-AC11] the 3 pending captures upload and process after re-sign-in (blocked: capture upload routes, T1.2-03; the client keeping its database, key, queue and audio is T0.4-08/T0.4-09)',
  );
});

describe('[F0.4-AC13] Level 2 for security_prefs (02-architecture §4.2)', () => {
  const requireFor = async (session: SessionTokens, user: string, patch: object) => {
    const rule = stepUpOf(updateSecurity, { patch });
    if (rule === undefined) throw new Error('settings.updateSecurity must need a step-up');
    return stack.app
      .get(StepUpService)
      .require({ sub: user, tenant_id: A.tenant, device_id: session.device_id }, rule);
  };

  test('accepts Level 1 while the account has one device and no passkey', async () => {
    const { user, email } = await newPerson();
    const web = await signIn(email, 'web');
    await proveByEmail(web, email);
    await expect(requireFor(web, user, { app_lock: false })).resolves.toBe(1);
  });

  test('refuses an email code once the account has a passkey', async () => {
    const { user, email } = await newPerson();
    const web = await signIn(email, 'web');
    await proveByEmail(web, email);
    await stack.owner.insert(schema.auth_passkeys).values({
      id: testId(4900 + people),
      tenant_id: A.tenant,
      user_id: user,
      credential_id: Buffer.from(`passkey-${people}`),
      public_key: Buffer.from('made-up'),
    });
    await expect(requireFor(web, user, { app_lock: false })).rejects.toMatchObject({
      code: 'E_STEP_UP_REQUIRED',
      options: { stepUp: { level: 2 } },
    });
  });

  test('refuses an email code once a second full device is signed in', async () => {
    const { user, email } = await newPerson();
    const web = await signIn(email, 'web');
    await proveByEmail(web, email);
    await signIn(email, 'ios');
    await expect(requireFor(web, user, { app_lock: false })).rejects.toMatchObject({
      code: 'E_STEP_UP_REQUIRED',
      options: { stepUp: { level: 2 } },
    });
  });

  test('the strong factor for new devices is always Level 2 (D-109)', async () => {
    const { user, email } = await newPerson();
    const web = await signIn(email, 'web');
    await proveByEmail(web, email);
    await expect(requireFor(web, user, { new_device_strong_factor: true })).rejects.toMatchObject({
      code: 'E_STEP_UP_REQUIRED',
      options: { stepUp: { level: 2 } },
    });
  });

  test('a guarded command cannot be slipped in through the sync upload', async () => {
    const { user, email } = await newPerson();
    const web = await signIn(email, 'web');
    await proveByEmail(web, email);
    const response = await upload(web, [
      {
        ...command(90 + people, web.device_id, {}),
        name: 'settings.updateSecurity',
        args: { patch: { app_lock: false } },
      },
      { ...command(190 + people, web.device_id, {}), name: 'settings.enableDebugBodies', args: {} },
    ]);
    expect(
      response
        .json<{ outcomes: { error_code: string }[] }>()
        .outcomes.map(({ error_code }) => error_code),
    ).toEqual(['E_NOT_CLIENT_CALLABLE', 'E_NOT_CLIENT_CALLABLE']);
    const [settings] = await stack.owner
      .select({ security: schema.user_settings.security_prefs, ai: schema.user_settings.ai_prefs })
      .from(schema.user_settings)
      .where(eq(schema.user_settings.user_id, user));
    expect(settings?.security).not.toMatchObject({ app_lock: false });
    expect(settings?.ai).not.toMatchObject({ debug_bodies: true });
  });

  test('[F0.4-AC13] a passkey assertion proves Level 2 and the covered change succeeds', async () => {
    const { user, email } = await newPerson();
    const web = await signIn(email, 'web');
    // The first passkey is added at Level 1; from then on security_prefs is Level 2.
    await proveByEmail(web, email);
    const key = new SoftAuthenticator(new URL(WEB_ORIGIN).hostname, WEB_ORIGIN);
    const creation = await post(web, '/v1/auth/passkey/register/options');
    const added = await post(web, '/v1/auth/passkey/register/verify', {
      credential: key.register(creation.json<Ceremony>()),
    });
    expect(added.statusCode).toBe(200);
    await proveByEmail(web, email);
    await expect(requireFor(web, user, { app_lock: false })).rejects.toMatchObject({
      code: 'E_STEP_UP_REQUIRED',
      options: { stepUp: { level: 2, methods: ['passkey'] } },
    });

    const request = await post(web, '/v1/auth/step-up/passkey/options');
    const proof = await post(web, '/v1/auth/step-up/passkey/verify', {
      credential: key.assert(request.json<Ceremony>()),
    });
    expect(proof.json()).toMatchObject({ level: 2 });
    await expect(requireFor(web, user, { app_lock: false })).resolves.toBe(2);
    await expect(requireFor(web, user, { new_device_strong_factor: true })).resolves.toBe(2);
  });
  test.todo(
    '[F0.4-AC13] a push-approve with the right number on another full device proves Level 2; a wrong number is refused (blocked: push-approve, F4.3; the open part of T0.4-17)',
  );
  test.todo(
    '[F0.4-AC13] the security_prefs route refuses an email code with a passkey or second full device (blocked: the settings route / POST /v1/commands, open part of T0.4-17; proven above at the service level)',
  );
  test.todo(
    '[F0.4-AC13] account-scope export download needs Level 2 with a passkey or a second full device, and Level 1 without (blocked: GET /v1/exports/:id/download, T0.10-03)',
  );
  test.todo(
    '[F0.4-AC13] account deletion needs Level 2 with a passkey or a second full device, and Level 1 without (blocked: account deletion, T0.10-05)',
  );
  test.todo(
    '[F0.4-AC13] the new-device tripwire push reaches the other devices (blocked: push delivery, F4.3; the push interface is proven in auth/step-up.integration.test.ts)',
  );
});

describe('[F0.4-AC3] secrets of one tenant never open another', () => {
  test("the attacker's own valid code, sent with the victim's email, signs nobody in", async () => {
    const { email } = await newPerson();
    const asked = await stack.app.inject({
      method: 'POST',
      url: '/v1/auth/magic-link',
      payload: { email },
      remoteAddress: newIp(),
    });
    const { nonce } = asked.json<{ nonce: string }>();
    const text = stack.mailer.sent.findLast(({ to }) => to === email)?.text ?? '';
    const code = /\b(\d{6})\b/.exec(text)?.[1] ?? '';
    const sessionsOfB = () =>
      stack.owner.$count(schema.auth_sessions, eq(schema.auth_sessions.user_id, B.user));
    const before = await sessionsOfB();
    for (const tenant_id of [undefined, B.tenant]) {
      const response = await stack.app.inject({
        method: 'POST',
        url: '/v1/auth/magic-link/verify',
        payload: {
          email: B.email,
          code,
          nonce,
          ...(tenant_id && { tenant_id }),
          device: { platform: 'web', form_factor: 'web', locale: 'en' },
        },
        remoteAddress: newIp(),
      });
      expect(response.statusCode).toBe(401);
    }
    expect(await sessionsOfB()).toBe(before);
  });

  test("the attacker's own revoke token, with the victim's tenant or device in it, is refused", async () => {
    const victim = await signIn(B.email, 'ios');
    const { email } = await newPerson();
    await signIn(email, 'ios');
    await signIn(email, 'web');
    const alert = pushes.sent.at(-1)?.push;
    const token = alert?.kind === 'new_device_sign_in' ? alert.revokeToken : '';
    const [tenant, device, expiry, signature] = token.split('.');
    expect(tenant).toBe(A.tenant);
    for (const forged of [
      `${B.tenant}.${device}.${expiry}.${signature}`,
      `${B.tenant}.${victim.device_id}.${expiry}.${signature}`,
      `${tenant}.${victim.device_id}.${expiry}.${signature}`,
    ]) {
      const response = await stack.app.inject({
        method: 'POST',
        url: '/v1/auth/new-device/revoke',
        payload: { token: forged },
        remoteAddress: newIp(),
      });
      expect(response.statusCode).toBe(401);
    }
    const still = await stack.app.inject({
      method: 'GET',
      url: '/v1/auth/session',
      headers: { authorization: `Bearer ${victim.access_token}` },
    });
    expect(still.statusCode).toBe(200);
  });
});

describe('step-up code limits', () => {
  test('5 code requests an hour and 10 verifications a minute per device', async () => {
    const { email } = await newPerson();
    const web = await signIn(email, 'web');
    for (let n = 0; n < 5; n += 1) {
      expect((await post(web, '/v1/auth/step-up/email')).statusCode).toBe(204);
    }
    const sixth = await post(web, '/v1/auth/step-up/email');
    expect(sixth.statusCode).toBe(429);
    expect(sixth.headers['retry-after']).toBeDefined();

    for (let n = 0; n < 10; n += 1) {
      // 5 wrong codes use the code up; every attempt still counts against the limit.
      expect(
        (await post(web, '/v1/auth/step-up/email/verify', { code: '000000' })).statusCode,
      ).toBe(400);
    }
    expect((await post(web, '/v1/auth/step-up/email/verify', { code: '000000' })).statusCode).toBe(
      429,
    );
  });
});

describe('[F0.4-AC7] owner alerts by push', () => {
  test.todo(
    '[F0.4-AC7] the 24-hour code lock pushes one alert to the owner (blocked: push delivery, F4.3; the mail and the security event are proven in auth/magic-link.integration.test.ts)',
  );
  test.todo(
    '[F0.4-AC7] a burst of 5 magic-link requests in an hour pushes one alert (blocked: push delivery, F4.3; the mail is proven in auth/magic-link.integration.test.ts)',
  );
});

describe('[F0.4-AC10] audience separation on the PowerSync side', () => {
  test('[F0.4-AC10] GET /v1/sync/token issues a token whose aud is exactly powersync, with no API scope', async () => {
    const { email } = await newPerson();
    const phone = await signIn(email, 'ios');
    const response = await stack.app.inject({
      method: 'GET',
      url: '/v1/sync/token',
      headers: { authorization: `Bearer ${phone.access_token}`, 'x-dawwen-build': 'ios-1' },
    });
    expect(response.statusCode).toBe(200);
    const { token } = response.json<{ token: string }>();
    const claims = decodeJwt(token);
    expect(claims.aud).toBe('powersync');
    expect(Object.keys(claims).sort()).toEqual([
      'aud',
      'device_id',
      'exp',
      'iat',
      'sub',
      'tenant_id',
    ]);
    expect(claims).toMatchObject({
      sub: phone.user_id,
      tenant_id: A.tenant,
      device_id: phone.device_id,
    });
    // Every session route refuses it.
    const session = await stack.app.inject({
      method: 'GET',
      url: '/v1/auth/session',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(session.statusCode).toBe(401);
  });

  test('a device without a live session gets no sync token (02-architecture §4.2)', async () => {
    const { email } = await newPerson();
    const phone = await signIn(email, 'ios');
    await stack.app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      payload: { refresh_token: phone.refresh_token },
    });
    const response = await stack.app.inject({
      method: 'GET',
      url: '/v1/sync/token',
      headers: { authorization: `Bearer ${phone.access_token}`, 'x-dawwen-build': 'ios-1' },
    });
    expect(response.statusCode).toBe(401);
  });
  // The running PowerSync refusing aud=api and keys that the JWKS does not serve: sync/powersync.integration.test.ts.
});

describe('E_DEVICE_RESTRICTED gate (D-109; 02-architecture §4.2)', () => {
  test.todo(
    'a device signed in by email alone gets 403 E_DEVICE_RESTRICTED with the time it lifts on account export, account deletion, WhatsApp credentials and security_prefs, while capture and sync work (blocked: the gate, T0.4-18, and those routes)',
  );
  test.todo(
    'the first device of an account and a device signed in with a passkey are never restricted (blocked: T0.4-18, T0.4-05)',
  );
  test.todo(
    'E_DEVICE_RESTRICTED is checked before E_STEP_UP_REQUIRED, so a fresh step-up does not lift it (blocked: T0.4-18)',
  );
});
