// SPDX-License-Identifier: AGPL-3.0-only
// The sign-up gate and the owner's bootstrap (F0.4 "Sign-up gate", T0.4-07), on real Postgres as `dawwen_auth`.
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import { schema } from '@dawwen/db';
import { CONTAINER_STOP_MS } from '@dawwen/testing';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { runAdmin } from './admin.js';
import { createHasher } from './secrets.js';
import type { SessionTokens } from './sessions.js';
import { type AuthStack, startAuthStack } from './testing/stack.js';

let stack: AuthStack;
let open: NestFastifyApplication;
let invite: NestFastifyApplication;
let addresses = 0;
let emails = 0;

beforeAll(async () => {
  stack = await startAuthStack();
  open = await stack.appWith({ signupMode: 'open' });
  invite = await stack.appWith({ signupMode: 'invite' });
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

const device = { platform: 'android', form_factor: 'phone', locale: 'ar' } as const;
const newIp = () => `203.0.113.${(addresses += 1) % 250}`;
const newEmail = () => `new-${(emails += 1)}@example.com`;

const ask = (app: NestFastifyApplication, payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/v1/auth/magic-link', payload, remoteAddress: newIp() });
const verify = (app: NestFastifyApplication, payload: Record<string, unknown>) =>
  app.inject({
    method: 'POST',
    url: '/v1/auth/magic-link/verify',
    payload: { device, ...payload },
    remoteAddress: newIp(),
  });

/** The link, the code and the nonce of the last mail to `email`. */
async function askAndRead(
  app: NestFastifyApplication,
  payload: { email: string; invite?: string | undefined; locale?: string },
) {
  const response = await ask(app, payload);
  expect(response.statusCode).toBe(202);
  const mail = stack.mailer.sent.findLast(({ to }) => to === payload.email);
  const text = mail?.text ?? '';
  return {
    nonce: response.json<{ nonce: string }>().nonce,
    token: /#t=([\w-]{43})/.exec(text)?.[1] ?? '',
    code: /(?<![\w-])(\d{6})(?![\w-])/.exec(text)?.[1] ?? '',
    text,
  };
}

const usersOf = (email: string) =>
  stack.owner.select().from(schema.users).where(eq(schema.users.email, email));
const rowsOf = (email: string) =>
  stack.owner
    .select()
    .from(schema.auth_verifications)
    .where(eq(schema.auth_verifications.email, email));
const tenantCount = async () => (await stack.owner.select().from(schema.tenants)).length;

const admin = (argv: string[], { withKey = true } = {}) => {
  const printed: string[] = [];
  return {
    printed,
    run: runAdmin(argv, {
      db: stack.db,
      hasher: withKey ? createHasher(stack.hashKey) : undefined,
      clock: () => stack.clock.now(),
      print: (line) => printed.push(line),
    }),
  };
};

describe('closed (the default)', () => {
  test('[F0.4-AC5] an unknown email gets no mail, no row and no tenant, with the answer of a known one', async () => {
    const email = newEmail();
    const tenants = await tenantCount();
    const sent = stack.mailer.sent.length;
    const response = await ask(stack.app, { email, locale: 'en' });
    expect(response.statusCode).toBe(202);
    expect(Object.keys(response.json())).toEqual(['nonce']);
    expect(stack.mailer.sent.length).toBe(sent);
    expect(await rowsOf(email)).toEqual([]);
    // An invite changes nothing while sign-up is closed.
    const forged = await ask(stack.app, { email, invite: '1.x' });
    expect(Object.keys(forged.json())).toEqual(['nonce']);
    expect(await tenantCount()).toBe(tenants);
  });
});

describe('open', () => {
  test('an unknown email gets a link that creates its own tenant, owner and settings', async () => {
    const email = newEmail();
    const { token, nonce, text } = await askAndRead(open, { email, locale: 'ar' });
    // The mail is in the language that the request asked for.
    expect(text).toMatch(/[\u0600-\u06FF]/);
    const [row] = await rowsOf(email);
    expect(row?.tenant_id).toBe(SYSTEM_TENANT_ID);
    expect(await usersOf(email)).toEqual([]);

    const response = await verify(open, { token, nonce });
    expect(response.statusCode).toBe(200);
    const session = response.json<SessionTokens>();
    const [user] = await usersOf(email);
    expect(user).toMatchObject({
      id: session.user_id,
      tenant_id: session.tenant_id,
      role: 'owner',
    });
    expect(user?.locale).toBe('ar');
    const [tenant] = await stack.owner
      .select()
      .from(schema.tenants)
      .where(eq(schema.tenants.id, session.tenant_id));
    expect(tenant).toMatchObject({ synthetic: false, default_timezone: 'Africa/Cairo' });
    const [settings] = await stack.owner
      .select()
      .from(schema.user_settings)
      .where(eq(schema.user_settings.user_id, session.user_id));
    // Asked in the app, never assumed (D-101).
    expect(settings?.address_gender).toBeNull();
    // [F4.1-AC1] There is always somewhere to file.
    const spaces = await stack.owner
      .select()
      .from(schema.workspaces)
      .where(eq(schema.workspaces.tenant_id, session.tenant_id));
    expect(spaces).toMatchObject([
      {
        kind: 'personal',
        name: 'شخصي',
        name_alt: 'Personal',
        pulse_enabled: false,
        created_by: { kind: 'system' },
      },
    ]);

    const whoAmI = await open.inject({
      method: 'GET',
      url: '/v1/auth/session',
      headers: { authorization: `Bearer ${session.access_token}` },
    });
    expect(whoAmI.json()).toEqual({
      user_id: session.user_id,
      tenant_id: session.tenant_id,
      device_id: session.device_id,
    });
    // The link is used up: a second tap neither signs in nor makes a second tenant.
    const tenants = await tenantCount();
    expect((await verify(open, { token, nonce })).statusCode).toBe(401);
    expect(await tenantCount()).toBe(tenants);
  });

  test('the code finishes a sign-up too, and the next request signs in to the same tenant', async () => {
    const email = newEmail();
    const first = await askAndRead(open, { email });
    const created = await verify(open, { email, code: first.code, nonce: first.nonce });
    expect(created.statusCode).toBe(200);
    const tenants = await tenantCount();

    const again = await askAndRead(open, { email });
    // A known account now: its row is in its own tenant.
    const rows = await rowsOf(email);
    expect(rows.find(({ consumed_at }) => consumed_at === null)?.tenant_id).toBe(
      created.json<SessionTokens>().tenant_id,
    );
    const signedIn = await verify(open, { token: again.token, nonce: again.nonce });
    expect(signedIn.json<SessionTokens>().tenant_id).toBe(created.json<SessionTokens>().tenant_id);
    expect(await tenantCount()).toBe(tenants);
  });

  test('a sign-up link stops working when sign-up closes', async () => {
    const email = newEmail();
    const { token, nonce, code } = await askAndRead(open, { email });
    const tenants = await tenantCount();
    expect((await verify(stack.app, { token, nonce })).statusCode).toBe(401);
    expect((await verify(stack.app, { email, code, nonce })).statusCode).toBe(401);
    expect(await usersOf(email)).toEqual([]);
    expect(await tenantCount()).toBe(tenants);
  });
});

describe('invite', () => {
  test('[F0.4-AC5] without a valid invite, the answer of a known email and no mail', async () => {
    const email = newEmail();
    const sent = stack.mailer.sent.length;
    const other = admin(['admin:invite', '--email', 'someone-else@example.com']);
    expect(await other.run).toBe(0);
    for (const payload of [
      { email },
      { email, invite: other.printed[0] },
      { email, invite: '9.x' },
    ]) {
      const response = await ask(invite, payload);
      expect(response.statusCode).toBe(202);
      expect(Object.keys(response.json())).toEqual(['nonce']);
    }
    expect(stack.mailer.sent.length).toBe(sent);
    expect(await rowsOf(email)).toEqual([]);
  });

  test('an invite of admin:invite lets its email sign up until it expires', async () => {
    const email = newEmail();
    const issued = admin(['admin:invite', '--email', email, '--days', '2']);
    expect(await issued.run).toBe(0);
    const [code] = issued.printed;
    const { token, nonce } = await askAndRead(invite, { email, invite: code });
    expect((await verify(invite, { token, nonce })).statusCode).toBe(200);
    expect(await usersOf(email)).toHaveLength(1);

    const late = newEmail();
    const expiring = admin(['admin:invite', '--email', late, '--days', '1']);
    await expiring.run;
    stack.clock.advance({ days: 1 });
    const sent = stack.mailer.sent.length;
    await ask(invite, { email: late, invite: expiring.printed[0] });
    expect(stack.mailer.sent.length).toBe(sent);
  });

  test('admin:invite needs the hash key and sane days', async () => {
    const withoutKey = admin(['admin:invite', '--email', newEmail()], { withKey: false });
    expect(await withoutKey.run).toBe(2);
    expect(withoutKey.printed[0]).toContain('AUTH_HASH_KEY');
    for (const days of ['0', '15', 'x']) {
      expect(await admin(['admin:invite', '--email', newEmail(), '--days', days]).run).toBe(2);
    }
  });
});

describe('admin:bootstrap', () => {
  test("creates the owner's tenant once, and the owner then signs in by email while sign-up is closed", async () => {
    const email = 'first-owner@example.com';
    const tenants = await tenantCount();
    const created = admin([
      'admin:bootstrap',
      '--email',
      email,
      '--locale',
      'en',
      '--timezone',
      'Europe/Berlin',
    ]);
    expect(await created.run).toBe(0);
    expect(created.printed[0]).toMatch(/^Created tenant [\w-]+ with owner [\w-]+\./);
    const [user] = await usersOf(email);
    expect(user).toMatchObject({
      role: 'owner',
      locale: 'en',
      timezone: 'Europe/Berlin',
      status: 'active',
    });
    const [tenant] = await stack.owner
      .select()
      .from(schema.tenants)
      .where(eq(schema.tenants.id, user?.tenant_id ?? ''));
    expect(tenant).toMatchObject({
      synthetic: false,
      default_locale: 'en',
      default_timezone: 'Europe/Berlin',
    });
    const [settings] = await stack.owner
      .select()
      .from(schema.user_settings)
      .where(eq(schema.user_settings.user_id, user?.id ?? ''));
    expect(settings).toMatchObject({
      locale: 'en',
      timezone: 'Europe/Berlin',
      address_gender: null,
    });

    const again = admin([
      'admin:bootstrap',
      '--email',
      email,
      '--locale',
      'ar',
      '--timezone',
      'Africa/Cairo',
    ]);
    expect(await again.run).toBe(0);
    expect(again.printed[0]).toContain('Nothing changed');
    expect(await tenantCount()).toBe(tenants + 1);
    expect((await usersOf(email))[0]?.locale).toBe('en');

    const { token, nonce } = await askAndRead(stack.app, { email });
    const signedIn = await verify(stack.app, { token, nonce });
    expect(signedIn.json<SessionTokens>()).toMatchObject({
      tenant_id: user?.tenant_id,
      user_id: user?.id,
    });
  });

  test.each([
    ['no address gender flag (D-101)', ['--address-gender', 'm']],
    ['an unknown zone', ['--timezone', 'Cairo']],
    ['an unknown language', ['--locale', 'fr']],
    ['a broken email', ['--email', 'owner']],
  ])('refuses %s with the usage and writes nothing', async (_, change) => {
    const args: Record<string, string> = {
      '--email': 'refused@example.com',
      '--locale': 'ar',
      '--timezone': 'Africa/Cairo',
    };
    const [flag, value] = change as [string, string];
    args[flag] = value;
    const tenants = await tenantCount();
    const run = admin(['admin:bootstrap', ...Object.entries(args).flat()]);
    expect(await run.run).toBe(2);
    expect(run.printed[0]).toContain('Usage:');
    expect(await tenantCount()).toBe(tenants);
  });

  test('says how to use it without a command', async () => {
    const run = admin([]);
    expect(await run.run).toBe(2);
    expect(run.printed[0]).toContain('dawwen admin:bootstrap');
  });
});
