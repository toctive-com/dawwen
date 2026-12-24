// SPDX-License-Identifier: AGPL-3.0-only
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import { schema } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { SessionTokens } from './sessions.js';
import { A, addUser, type AuthStack, B, startAuthStack, WEB_ORIGIN } from './testing/stack.js';

let stack: AuthStack;
let people = 0;
let addresses = 0;

beforeAll(async () => {
  stack = await startAuthStack();
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

const device = { platform: 'web', form_factor: 'web', locale: 'en' } as const;

/** A new user in tenant A for each test, so the limits of one test do not reach the next. */
async function newPerson(
  tenant = A.tenant,
): Promise<{ user: string; email: string; tenant: string }> {
  people += 1;
  const person = { user: testId(1000 + people), email: `person-${people}@example.com`, tenant };
  await addUser(stack.owner, tenant, person.user, person.email);
  return person;
}

/** A new address for each caller, so the limits per address stay out of the way unless a test wants them. */
const newIp = () => `198.51.100.${(addresses += 1) % 250}`;

async function ask(email: string, ip = newIp(), headers: Record<string, string> = {}) {
  return stack.app.inject({
    method: 'POST',
    url: '/v1/auth/magic-link',
    payload: { email },
    headers,
    remoteAddress: ip,
  });
}

/** Asks for a link and reads it from the mail, as the owner would. */
async function askAndRead(email: string) {
  const response = await ask(email);
  expect(response.statusCode).toBe(202);
  const { nonce } = response.json<{ nonce: string }>();
  const mail = stack.mailer.sent.at(-1);
  expect(mail?.to).toBe(email);
  const code = /Sign-in code: (\d{6})/.exec(mail?.text ?? '')?.[1] ?? '';
  const token = /#t=([\w-]{43})/.exec(mail?.text ?? '')?.[1] ?? '';
  return { nonce, code, token };
}

const verify = (
  payload: Record<string, unknown>,
  ip = newIp(),
  headers: Record<string, string> = {},
) =>
  stack.app.inject({
    method: 'POST',
    url: '/v1/auth/magic-link/verify',
    payload: { device, ...payload },
    headers,
    remoteAddress: ip,
  });

const rowsOf = (email: string) =>
  stack.owner
    .select()
    .from(schema.auth_verifications)
    .where(eq(schema.auth_verifications.email, email));
const eventsOf = (user: string, kind: 'auth.magic_link_verify_failed' | 'rate_limit.exceeded') =>
  stack.owner
    .select()
    .from(schema.security_events)
    .where(and(eq(schema.security_events.user_id, user), eq(schema.security_events.kind, kind)));
const sessionsOf = (user: string) =>
  stack.owner.select().from(schema.auth_sessions).where(eq(schema.auth_sessions.user_id, user));

/** A refusal without the parts that differ per request. */
const refusal = (response: { statusCode: number; json: () => Record<string, unknown> }) => {
  const { request_id: _, ...rest } = response.json();
  return { status: response.statusCode, ...rest };
};

describe('request', () => {
  test('[F0.4-AC5] an unknown email gets the same answer and no mail', async () => {
    const person = await newPerson();
    stack.mailer.sent.length = 0;
    const unknown = await ask('nobody@example.com');
    const known = await ask(person.email);
    expect([unknown.statusCode, known.statusCode]).toEqual([202, 202]);
    expect(Object.keys(unknown.json())).toEqual(Object.keys(known.json()));
    expect(unknown.json<{ nonce: string }>().nonce).toMatch(/^[\w-]{43}$/);
    expect(stack.mailer.sent.map(({ to }) => to)).toEqual([person.email]);
    expect(await rowsOf('nobody@example.com')).toEqual([]);
  });

  test('the row keeps hashes only, and a new request ends the previous one', async () => {
    const person = await newPerson();
    const first = await askAndRead(person.email);
    const second = await askAndRead(person.email);
    const rows = await rowsOf(person.email);
    expect(rows).toHaveLength(2);
    expect(rows.filter(({ consumed_at }) => consumed_at === null)).toHaveLength(1);
    for (const row of rows) {
      expect(row.tenant_id).toBe(A.tenant);
      expect(row.user_id).toBeNull();
      for (const secret of [first.token, first.code, first.nonce, second.token, second.code]) {
        expect(row.token_hash.toString('base64url')).not.toBe(secret);
        expect(row.code_hash?.toString()).not.toContain(secret);
      }
      expect(row.expires_at.getTime() - row.created_at.getTime()).toBe(15 * 60_000);
    }
    expect((await verify({ token: first.token })).statusCode).toBe(401);
    expect((await verify({ token: second.token, nonce: second.nonce })).statusCode).toBe(200);
  });

  test('the mail is in the language of the user, with the link to the landing page', async () => {
    const person = await newPerson();
    await stack.owner
      .update(schema.user_settings)
      .set({ locale: 'ar' })
      .where(eq(schema.user_settings.user_id, person.user));
    stack.mailer.sent.length = 0;
    await ask(person.email);
    const [mail] = stack.mailer.sent;
    expect(mail?.subject).toBe('تسجيل الدخول إلى دوّن');
    expect(mail?.html).toContain('dir="rtl"');
    expect(mail?.text).toMatch(new RegExp(`${WEB_ORIGIN}/auth/verify#t=[\\w-]{43}`));
  });

  test('[F0.4-AC7] 5 requests in an hour raise one burst alert; the 6th is refused', async () => {
    const person = await newPerson();
    stack.mailer.sent.length = 0;
    for (let n = 0; n < 5; n += 1) expect((await ask(person.email)).statusCode).toBe(202);
    const sixth = await ask(person.email);
    expect(sixth.statusCode).toBe(429);
    expect(sixth.json()).toMatchObject({ code: 'E_RATE_LIMITED' });
    expect(Number(sixth.headers['retry-after'])).toBeGreaterThan(0);
    const alerts = stack.mailer.sent.filter(
      ({ subject }) => subject === 'Many sign-in requests for this account',
    );
    expect(alerts).toHaveLength(1);
    const [event, ...more] = await eventsOf(person.user, 'rate_limit.exceeded');
    expect(more).toEqual([]);
    expect(event).toMatchObject({ outcome: 'blocked', tenant_id: A.tenant });
    expect(JSON.stringify(event?.detail)).not.toContain(person.email);
  });

  test('20 requests an hour per address, also for unknown emails', async () => {
    const ip = newIp();
    for (let n = 0; n < 20; n += 1)
      expect((await ask(`stranger-${n}@example.com`, ip)).statusCode).toBe(202);
    expect((await ask('stranger-21@example.com', ip)).statusCode).toBe(429);
  });
});

describe('[F0.4-AC12] the link signs in only by an explicit POST', () => {
  test('bare GETs change nothing; one POST signs in, and a second fails', async () => {
    const person = await newPerson();
    const { token, nonce } = await askAndRead(person.email);
    for (const url of [
      `/v1/auth/magic-link/verify?t=${token}`,
      `/auth/verify#t=${token}`,
      '/v1/auth/magic-link/verify',
    ]) {
      const response = await stack.app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(404);
    }
    const [row] = await rowsOf(person.email);
    expect(row?.consumed_at).toBeNull();
    expect(await sessionsOf(person.user)).toEqual([]);

    const first = await verify({ token, nonce });
    expect(first.statusCode).toBe(200);
    expect(first.json<SessionTokens>()).toMatchObject({
      user_id: person.user,
      tenant_id: A.tenant,
    });
    const second = await verify({ token, nonce });
    expect(refusal(second)).toMatchObject({ status: 401, code: 'E_UNAUTHENTICATED' });
    expect(await sessionsOf(person.user)).toHaveLength(1);
  });

  test('on the requesting device a mismatching nonce is refused, and leaves the link usable', async () => {
    const person = await newPerson();
    const { token, nonce } = await askAndRead(person.email);
    const other = await askAndRead((await newPerson()).email);
    expect((await verify({ token, nonce: other.nonce })).statusCode).toBe(401);
    expect((await rowsOf(person.email))[0]?.consumed_at).toBeNull();
    const [event] = await eventsOf(person.user, 'auth.magic_link_verify_failed');
    expect(event?.detail).toMatchObject({ reason: 'nonce' });
    expect((await verify({ token, nonce })).statusCode).toBe(200);
  });

  test('opened on another device it works without the nonce, and the address is told', async () => {
    const person = await newPerson();
    const { token } = await askAndRead(person.email);
    stack.mailer.sent.length = 0;
    expect((await verify({ token })).statusCode).toBe(200);
    expect(stack.mailer.sent).toMatchObject([
      { to: person.email, subject: 'Sign-in on another device' },
    ]);
  });

  test('a link older than 15 minutes is refused', async () => {
    const person = await newPerson();
    const { token, nonce } = await askAndRead(person.email);
    stack.clock.advance({ minutes: 15, seconds: 1 });
    expect((await verify({ token, nonce })).statusCode).toBe(401);
  });
});

describe('[F0.4-AC7] code rules', () => {
  const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

  test('the right code with the nonce of the request signs in once', async () => {
    const person = await newPerson();
    const { code, nonce } = await askAndRead(person.email);
    const response = await verify({ email: person.email.toUpperCase(), code, nonce });
    expect(response.statusCode).toBe(200);
    const session = response.json<SessionTokens>();
    expect(session.user_id).toBe(person.user);
    expect(session.refresh_token).toMatch(/^[\w-]{43}$/);
    expect((await verify({ email: person.email, code, nonce })).statusCode).toBe(401);
  });

  test('5 wrong codes from 5 addresses use up the row: the right code and the link then fail', async () => {
    const person = await newPerson();
    const { code, nonce, token } = await askAndRead(person.email);
    for (let n = 0; n < 5; n += 1) {
      expect(
        (await verify({ email: person.email, code: wrong(code), nonce }, newIp())).statusCode,
      ).toBe(401);
    }
    const [row] = await rowsOf(person.email);
    expect(row?.attempts).toBe(5);
    expect(row?.consumed_at).toBeInstanceOf(Date);
    expect((await verify({ email: person.email, code, nonce })).statusCode).toBe(401);
    expect((await verify({ token, nonce })).statusCode).toBe(401);
  });

  test('a code older than 15 minutes is refused', async () => {
    const person = await newPerson();
    const { code, nonce } = await askAndRead(person.email);
    stack.clock.advance({ minutes: 16 });
    expect((await verify({ email: person.email, code, nonce })).statusCode).toBe(401);
  });

  test('the right code without the nonce of its request is refused, and counts as wrong', async () => {
    const person = await newPerson();
    const { code, nonce } = await askAndRead(person.email);
    const stranger = await ask('nobody-else@example.com');
    const missing = await verify({ email: person.email, code });
    const foreign = await verify({
      email: person.email,
      code,
      nonce: stranger.json<{ nonce: string }>().nonce,
    });
    const wrongCode = await verify({ email: person.email, code: wrong(code), nonce });
    expect(refusal(missing)).toEqual(refusal(wrongCode));
    expect(refusal(foreign)).toEqual(refusal(wrongCode));
    expect((await rowsOf(person.email))[0]?.attempts).toBe(3);
    expect((await verify({ email: person.email, code, nonce })).statusCode).toBe(200);
  });

  test('an unknown email gets the answer of a wrong code', async () => {
    const response = await verify({
      email: 'nobody@example.com',
      code: '123456',
      nonce: 'n'.repeat(43),
    });
    const person = await newPerson();
    const { code, nonce } = await askAndRead(person.email);
    expect(refusal(response)).toEqual(
      refusal(await verify({ email: person.email, code: wrong(code), nonce })),
    );
  });

  test('10 failures in an hour refuse even the right code, and leave the link working', async () => {
    const person = await newPerson();
    let last = await askAndRead(person.email);
    for (let n = 0; n < 10; n += 1) {
      if (n === 4 || n === 8) last = await askAndRead(person.email);
      await verify({ email: person.email, code: wrong(last.code), nonce: last.nonce });
    }
    last = await askAndRead(person.email);
    expect(
      (await verify({ email: person.email, code: last.code, nonce: last.nonce })).statusCode,
    ).toBe(401);
    expect(
      (await rowsOf(person.email)).find(({ consumed_at }) => consumed_at === null)?.attempts,
    ).toBe(0);
    expect((await verify({ token: last.token, nonce: last.nonce })).statusCode).toBe(200);
  });

  test('20 failures in 24 hours lock codes for 24 hours, alert once, and the link still signs in', async () => {
    const person = await newPerson();
    stack.mailer.sent.length = 0;
    // 4 wrong codes on each of 5 rows, 40 minutes apart: under the limit of the hour and of the row.
    for (let round = 0; round < 5; round += 1) {
      const { code, nonce } = await askAndRead(person.email);
      for (let n = 0; n < 4; n += 1)
        await verify({ email: person.email, code: wrong(code), nonce });
      stack.clock.advance({ minutes: 40 });
    }
    const locks = (await eventsOf(person.user, 'auth.magic_link_verify_failed')).filter(
      ({ detail }) => detail['reason'] === 'code_locked',
    );
    expect(locks).toHaveLength(1);
    expect(locks[0]).toMatchObject({ outcome: 'blocked', tenant_id: A.tenant });
    const alerts = stack.mailer.sent.filter(
      ({ subject }) => subject === 'Sign-in codes locked for 24 hours',
    );
    expect(alerts).toMatchObject([{ to: person.email }]);

    const fresh = await askAndRead(person.email);
    const right = await verify({ email: person.email, code: fresh.code, nonce: fresh.nonce });
    const wrongOne = await verify({
      email: person.email,
      code: wrong(fresh.code),
      nonce: fresh.nonce,
    });
    expect(refusal(right)).toEqual(refusal(wrongOne));
    expect(right.statusCode).toBe(401);
    // The row was left alone: the link of the same mail still signs in.
    expect((await verify({ token: fresh.token, nonce: fresh.nonce })).statusCode).toBe(200);

    stack.clock.advance({ hours: 21 });
    const stillLocked = await askAndRead(person.email);
    expect(
      (await verify({ email: person.email, code: stillLocked.code, nonce: stillLocked.nonce }))
        .statusCode,
    ).toBe(401);
    stack.clock.advance({ hours: 3 });
    const after = await askAndRead(person.email);
    expect(
      (await verify({ email: person.email, code: after.code, nonce: after.nonce })).statusCode,
    ).toBe(200);
    expect(
      stack.mailer.sent.filter(({ subject }) => subject === 'Sign-in codes locked for 24 hours'),
    ).toHaveLength(1);
  });

  test('10 verifications a minute per address', async () => {
    const ip = newIp();
    for (let n = 0; n < 10; n += 1) {
      expect(
        (await verify({ email: 'nobody@example.com', code: '000000', nonce: 'n'.repeat(43) }, ip))
          .statusCode,
      ).toBe(401);
    }
    const limited = await verify(
      { email: 'nobody@example.com', code: '000000', nonce: 'n'.repeat(43) },
      ip,
    );
    expect(limited.statusCode).toBe(429);
  });
});

describe('tenants', () => {
  test('a link signs in the user of its own tenant only', async () => {
    const { token, nonce } = await askAndRead(B.email);
    const response = await verify({ token, nonce, tenant_id: A.tenant });
    expect(response.json<SessionTokens>()).toMatchObject({ user_id: B.user, tenant_id: B.tenant });
  });

  test('an email in two tenants waits in the system tenant until one is chosen', async () => {
    const shared = await newPerson(A.tenant);
    const twin = testId(9001);
    await addUser(stack.owner, B.tenant, twin, shared.email);
    const { token, nonce, code } = await askAndRead(shared.email);
    const [row] = (await rowsOf(shared.email)).filter(({ consumed_at }) => consumed_at === null);
    expect(row?.tenant_id).toBe(SYSTEM_TENANT_ID);

    const unchosen = await verify({ token, nonce });
    expect(unchosen.statusCode).toBe(400);
    expect(unchosen.json()).toMatchObject({ code: 'E_INVALID_REQUEST', fields: ['tenant_id'] });
    const byCode = await verify({ email: shared.email, code, nonce, tenant_id: B.tenant });
    expect(byCode.json<SessionTokens>()).toMatchObject({ user_id: twin, tenant_id: B.tenant });
  });
});

describe('the web app', () => {
  test('keeps the nonce and the refresh token in cookies', async () => {
    const person = await newPerson();
    const web = { 'x-dawwen-client': 'web', origin: WEB_ORIGIN };
    const asked = await ask(person.email, newIp(), web);
    expect(asked.json()).toEqual({});
    const cookie = String(asked.headers['set-cookie']);
    expect(cookie).toMatch(
      /^__Host-dawwen_nonce=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=900$/,
    );
    const code = /Sign-in code: (\d{6})/.exec(stack.mailer.sent.at(-1)?.text ?? '')?.[1];

    const nonceCookie = cookie.split(';')[0] ?? '';
    const response = await verify({ email: person.email, code }, newIp(), {
      ...web,
      cookie: nonceCookie,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).not.toHaveProperty('refresh_token');
    expect(String(response.headers['set-cookie'])).toMatch(/^__Host-dawwen_rt=[\w-]{43};/);
  });
});
