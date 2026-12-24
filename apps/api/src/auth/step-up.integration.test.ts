// SPDX-License-Identifier: AGPL-3.0-only
// Step-up and the new-device tripwire (02-architecture §4.2, F0.4 AC 13, T0.4-17) on real Postgres as `dawwen_auth`.
import { schema } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { Controller, HttpCode, Post } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createMemoryPushes } from './push.js';
import type { SessionTokens } from './sessions.js';
import { StepUp } from './step-up.guard.js';
import { A, addUser, type AuthStack, startAuthStack } from './testing/stack.js';

/** Covered actions of each rule, as a settings route declares them. */
@Controller('test-covered')
class CoveredController {
  @Post('one')
  @HttpCode(204)
  @StepUp(1, 'test.one')
  one(): void {}

  @Post('two')
  @HttpCode(204)
  @StepUp(2, 'test.two')
  two(): void {}

  @Post('adaptive')
  @HttpCode(204)
  @StepUp('adaptive', 'test.adaptive')
  adaptive(): void {}
}

const pushes = createMemoryPushes();
let stack: AuthStack;
let people = 0;
let addresses = 0;

beforeAll(async () => {
  stack = await startAuthStack({ pushes }, { testControllers: [CoveredController] });
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

type Platform = 'web' | 'macos' | 'ios' | 'android';
const formOf = { web: 'web', macos: 'desktop', ios: 'phone', android: 'phone' } as const;
const newIp = () => `192.0.2.${(addresses += 1) % 250}`;

/** A user of their own in tenant A, so that devices and limits of one test stay out of the next. */
async function newPerson(): Promise<{ user: string; email: string }> {
  people += 1;
  const person = { user: testId(2000 + people), email: `step-${people}@example.com` };
  await addUser(stack.owner, A.tenant, person.user, person.email);
  return person;
}

/** Signs in with the emailed link, on a new device of `platform`. */
async function signIn(
  email: string,
  platform: Platform = 'web',
  id?: string,
): Promise<SessionTokens> {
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
      device: { id, platform, form_factor: formOf[platform], locale: 'en' },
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

async function proveByEmail(session: SessionTokens, email: string) {
  expect((await post(session, '/v1/auth/step-up/email')).statusCode).toBe(204);
  const text = stack.mailer.sent.findLast(({ to }) => to === email)?.text ?? '';
  const code = /Confirmation code: (\d{6})/.exec(text)?.[1] ?? '';
  return post(session, '/v1/auth/step-up/email/verify', { code });
}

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

describe('step-up', () => {
  test('[F0.4-AC13] a covered action without a fresh proof answers 403 E_STEP_UP_REQUIRED with what to prove', async () => {
    const { email } = await newPerson();
    const web = await signIn(email, 'web');
    const response = await post(web, '/v1/test-covered/one');
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      code: 'E_STEP_UP_REQUIRED',
      step_up: { level: 1, methods: ['email_code'] },
    });
  });

  test('[F0.4-AC13] an email code proves Level 1 on the web for 5 minutes, and the change sends its notice', async () => {
    const { user, email } = await newPerson();
    const web = await signIn(email, 'web');
    const wrong = await post(web, '/v1/auth/step-up/email/verify', { code: '000000' });
    expect(wrong.statusCode).toBe(400);
    expect(await eventsOf(user, 'auth.step_up_failed')).toHaveLength(1);

    const proof = await proveByEmail(web, email);
    expect(proof.statusCode).toBe(200);
    expect(proof.json()).toEqual({
      level: 1,
      expires_at: new Date(stack.clock.now().getTime() + 5 * 60_000).toISOString(),
    });
    const [verified] = await eventsOf(user, 'auth.step_up_verified');
    expect(verified).toMatchObject({
      device_id: web.device_id,
      detail: { method: 'email_code', level: 1 },
    });

    const sent = stack.mailer.sent.length;
    expect((await post(web, '/v1/test-covered/one')).statusCode).toBe(204);
    // The out-of-band notice goes to the account address.
    expect(stack.mailer.sent.slice(sent).map(({ to, subject }) => [to, subject])).toEqual([
      [email, 'A security setting was changed'],
    ]);

    stack.clock.advance({ minutes: 5, seconds: 1 });
    expect((await post(web, '/v1/test-covered/one')).statusCode).toBe(403);
  });

  test('[F0.4-AC13] an email code is refused on every Level 2 action', async () => {
    const { email } = await newPerson();
    const web = await signIn(email, 'web');
    expect((await proveByEmail(web, email)).statusCode).toBe(200);
    const response = await post(web, '/v1/test-covered/two');
    expect(response.statusCode).toBe(403);
    // Without a passkey, Level 2 needs a device-bound biometric or a push-approve, which this server cannot check yet.
    expect(response.json()).toMatchObject({ step_up: { level: 2, methods: [] } });
  });

  test('[F0.4-AC13] adaptive actions accept Level 1 from a single device, and need Level 2 once a second device signs in', async () => {
    const { email } = await newPerson();
    const web = await signIn(email, 'web');
    expect((await proveByEmail(web, email)).statusCode).toBe(200);
    expect((await post(web, '/v1/test-covered/adaptive')).statusCode).toBe(204);

    await signIn(email, 'android');
    const response = await post(web, '/v1/test-covered/adaptive');
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ step_up: { level: 2 } });
  });

  test('the code is typed only on the device that asked for it, and 5 wrong codes use it up', async () => {
    const { email } = await newPerson();
    const first = await signIn(email, 'web');
    const second = await signIn(email, 'macos');
    expect((await post(first, '/v1/auth/step-up/email')).statusCode).toBe(204);
    const text = stack.mailer.sent.findLast(({ to }) => to === email)?.text ?? '';
    const code = /Confirmation code: (\d{6})/.exec(text)?.[1] ?? '';
    expect((await post(second, '/v1/auth/step-up/email/verify', { code })).statusCode).toBe(400);

    const wrong = code === '111111' ? '222222' : '111111';
    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect((await post(first, '/v1/auth/step-up/email/verify', { code: wrong })).statusCode).toBe(
        400,
      );
    }
    expect((await post(first, '/v1/auth/step-up/email/verify', { code })).statusCode).toBe(400);
  });

  test('the notice of a covered change is pushed to the other full devices', async () => {
    const { email } = await newPerson();
    const web = await signIn(email, 'web');
    const desktop = await signIn(email, 'macos');
    expect((await proveByEmail(web, email)).statusCode).toBe(200);
    expect((await post(web, '/v1/test-covered/one')).statusCode).toBe(204);
    expect(pushes.sent.at(-1)).toEqual({
      deviceIds: [desktop.device_id],
      push: { kind: 'step_up_change', action: 'test.one' },
    });
  });

  test('a new sign-in on a known device does not keep its proof', async () => {
    const { email } = await newPerson();
    const web = await signIn(email, 'web');
    expect((await proveByEmail(web, email)).statusCode).toBe(200);
    const again = await signIn(email, 'web', web.device_id);
    expect(again.device_id).toBe(web.device_id);
    expect((await post(again, '/v1/test-covered/one')).statusCode).toBe(403);
  });

  test('iOS and Android never prove presence with a code from the mailbox', async () => {
    const { email } = await newPerson();
    const phone = await signIn(email, 'ios');
    expect((await post(phone, '/v1/auth/step-up/email')).statusCode).toBe(403);
    const response = await post(phone, '/v1/test-covered/one');
    expect(response.json()).toMatchObject({
      code: 'E_STEP_UP_REQUIRED',
      step_up: { level: 1, methods: [] },
    });
  });

  test('a covered route needs a signed-in device', async () => {
    const response = await stack.app.inject({ method: 'POST', url: '/v1/test-covered/one' });
    expect(response.statusCode).toBe(401);
  });
});

describe('new-device tripwire', () => {
  test("the first device alerts nobody; the next one pushes 'not you? revoke' to every other device", async () => {
    const { user, email } = await newPerson();
    const pushed = pushes.sent.length;
    const first = await signIn(email, 'ios');
    expect(pushes.sent.length).toBe(pushed);
    const [quiet] = await eventsOf(user, 'auth.new_device_sign_in');
    expect(quiet?.detail).toEqual({
      method: 'magic_link',
      platform: 'ios',
      alerted_devices: 0,
      alert_sent: false,
    });

    const intruder = await signIn(email, 'web');
    const alert = pushes.sent.at(-1);
    expect(alert?.deviceIds).toEqual([first.device_id]);
    expect(alert?.push).toMatchObject({ kind: 'new_device_sign_in', platform: 'web' });
    const events = await eventsOf(user, 'auth.new_device_sign_in');
    expect(events.at(-1)).toMatchObject({
      device_id: intruder.device_id,
      detail: { alerted_devices: 1, alert_sent: true },
    });

    // One tap, without a session or a step-up.
    const token = alert?.push.kind === 'new_device_sign_in' ? alert.push.revokeToken : '';
    const tap = () =>
      stack.app.inject({ method: 'POST', url: '/v1/auth/new-device/revoke', payload: { token } });
    expect((await tap()).statusCode).toBe(204);
    const after = await stack.app.inject({
      method: 'GET',
      url: '/v1/auth/session',
      headers: { authorization: `Bearer ${intruder.access_token}` },
    });
    expect(after.json()).toMatchObject({ code: 'E_SESSION_REVOKED', wipe: true });
    expect(await eventsOf(user, 'device.revoked')).toHaveLength(1);
    expect((await tap()).statusCode).toBe(204);
    expect(await eventsOf(user, 'device.revoked')).toHaveLength(1);
    // The first device is untouched.
    const still = await stack.app.inject({
      method: 'GET',
      url: '/v1/auth/session',
      headers: { authorization: `Bearer ${first.access_token}` },
    });
    expect(still.statusCode).toBe(200);
  });

  test('a known device id alerts like a new device once that device has no live session', async () => {
    const { user, email } = await newPerson();
    const phone = await signIn(email, 'ios');
    const web = await signIn(email, 'web');
    const alerts = async () => (await eventsOf(user, 'auth.new_device_sign_in')).length;
    expect(await alerts()).toBe(2);
    // Signed in again on a device that still has its session: nothing new.
    await signIn(email, 'web', web.device_id);
    expect(await alerts()).toBe(2);

    const out = await stack.app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      payload: { refresh_token: web.refresh_token },
    });
    expect(out.statusCode).toBe(204);
    const pushed = pushes.sent.length;
    const back = await signIn(email, 'web', web.device_id);
    expect(back.device_id).toBe(web.device_id);
    expect(await alerts()).toBe(3);
    expect(pushes.sent.slice(pushed).map(({ deviceIds }) => deviceIds)).toEqual([
      [phone.device_id],
    ]);
  });

  test('a forged, changed or expired revoke is refused', async () => {
    const { email } = await newPerson();
    await signIn(email, 'ios');
    await signIn(email, 'web');
    const alert = pushes.sent.at(-1)?.push;
    const token = alert?.kind === 'new_device_sign_in' ? alert.revokeToken : '';
    const [tenant, device, expiry, signature] = token.split('.');
    const tap = (value: string) =>
      stack.app.inject({
        method: 'POST',
        url: '/v1/auth/new-device/revoke',
        payload: { token: value },
      });
    for (const forged of [
      'x',
      `${tenant}.${testId(9)}.${expiry}.${signature}`,
      `${tenant}.${device}.${Number(expiry) + 1}.${signature}`,
    ]) {
      expect((await tap(forged)).statusCode).toBe(401);
    }
    stack.clock.advance({ days: 7, seconds: 1 });
    expect((await tap(token)).statusCode).toBe(401);
  });
});
