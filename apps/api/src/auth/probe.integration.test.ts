// SPDX-License-Identifier: AGPL-3.0-only
// The probe credential (06-quality §2.7.1, T0.4-16) on real Postgres, with the API as `dawwen_auth`.
import { createHash } from 'node:crypto';
import { schema } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { runAdmin } from './admin.js';
import { createHasher } from './secrets.js';
import { A, addUser, type AuthStack, startAuthStack } from './testing/stack.js';

/** The synthetic tenant of the probes, with its made-up owner. */
const PROBE = { tenant: testId(301), user: testId(302), email: 'probe@example.com' };

let stack: AuthStack;

beforeAll(async () => {
  stack = await startAuthStack();
  // Only dawwen_owner creates a synthetic tenant (the seed, T0.4-14).
  await stack.owner
    .insert(schema.tenants)
    .values({ id: PROBE.tenant, name: 'probe', synthetic: true });
  await addUser(stack.owner, PROBE.tenant, PROBE.user, PROBE.email);
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

async function issue(
  tenant = PROBE.tenant,
): Promise<{ code: number; printed: string[]; token: string }> {
  const printed: string[] = [];
  const code = await runAdmin(['admin:probe-credential', '--tenant', tenant], {
    db: stack.db,
    hasher: createHasher(stack.hashKey),
    clock: () => stack.clock.now(),
    print: (line) => printed.push(line),
  });
  return { code, printed, token: /(dwp_[\w-]{43})/.exec(printed.join('\n'))?.[1] ?? '' };
}

const call = (token: string, method: 'GET' | 'POST', url: string) =>
  stack.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${token}` },
    ...(method === 'POST' && { payload: {} }),
  });
const health = (token: string) => call(token, 'GET', '/healthz');

const probeDevices = () =>
  stack.owner
    .select()
    .from(schema.devices)
    .where(and(eq(schema.devices.tenant_id, PROBE.tenant), eq(schema.devices.scope, 'probe')));
const events = (
  kind:
    | 'device.probe_credential_rejected'
    | 'device.probe_credential_issued'
    | 'device.probe_credential_rotated',
) =>
  stack.owner
    .select()
    .from(schema.security_events)
    .where(
      and(
        eq(schema.security_events.tenant_id, PROBE.tenant),
        eq(schema.security_events.kind, kind),
      ),
    );
const rejections = async () =>
  (await events('device.probe_credential_rejected')).map(({ detail }) => detail);

/** Turns the flag off behind the API's back, which only a broken migration could do (the triggers of T0.4-14 forbid it). */
async function setSynthetic(synthetic: boolean): Promise<void> {
  await stack.owner.execute(sql`ALTER TABLE tenants DISABLE TRIGGER USER`);
  await stack.owner
    .update(schema.tenants)
    .set({ synthetic })
    .where(eq(schema.tenants.id, PROBE.tenant));
  await stack.owner.execute(sql`ALTER TABLE tenants ENABLE TRIGGER USER`);
}

let token = '';

test('the credential of a synthetic tenant is shown once and stored as a hash, on a probe device', async () => {
  const issued = await issue();
  expect(issued.code).toBe(0);
  ({ token } = issued);
  expect(token).toMatch(/^dwp_[\w-]{43}$/);
  const [device] = await probeDevices();
  expect(device).toMatchObject({
    user_id: PROBE.user,
    scope: 'probe',
    disabled_at: null,
    credential_prev_hash: null,
  });
  expect(device?.credential_hash).toEqual(createHash('sha256').update(token).digest());
  expect(device?.credential_expires_at?.getTime()).toBe(
    stack.clock.now().getTime() + 90 * 86_400_000,
  );
  const [event] = await events('device.probe_credential_issued');
  expect(event).toMatchObject({ user_id: PROBE.user, device_id: device?.id, outcome: 'success' });
});

test('it calls the routes of the allow-list and marks the device as seen', async () => {
  const response = await health(token);
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
  const [device] = await probeDevices();
  expect(device?.last_seen_at).toEqual(stack.clock.now());
  // Uses are counted in metrics, not written to the trail.
  expect(await rejections()).toEqual([]);
});

test.each([
  ['GET', '/v1/auth/session'],
  ['POST', '/v1/auth/refresh'],
  ['POST', '/v1/auth/logout'],
  ['POST', '/v1/auth/magic-link'],
  // Not on the allow-list of 06-quality §2.7.1.
  ['POST', '/v1/sync/upload'],
  ['GET', '/.well-known/jwks.json'],
] as const)(
  'every other route, such as %s %s, answers 403 and writes the refusal',
  async (method, url) => {
    const before = (await rejections()).length;
    const response = await call(token, method, url);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'E_FORBIDDEN' });
    const after = await rejections();
    expect(after).toHaveLength(before + 1);
    expect(after.at(-1)).toEqual({ reason: 'route', route: url });
  },
);

test('an unknown credential, or a capture credential presented as one, is a plain 401', async () => {
  const unknown = `dwp_${'A'.repeat(43)}`;
  expect((await health(unknown)).statusCode).toBe(401);
  // A capture credential (T1.5-02) has its own routes; the probe check does not accept it.
  const capture = `dwp_${'B'.repeat(43)}`;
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
  expect((await health(capture)).statusCode).toBe(401);
});

test('refused for any tenant that is not synthetic: by the command, by the database and at each use', async () => {
  const refused = await issue(A.tenant);
  expect(refused.code).toBe(2);
  expect(refused.printed[0]).toContain('is not synthetic');
  // The database refuses the row itself, whoever writes it.
  await expect(
    stack.db.withTenant({ tenantId: A.tenant }, (tx) =>
      tx.insert(schema.devices).values({
        id: testId(311),
        tenant_id: A.tenant,
        user_id: A.user,
        platform: 'linux',
        form_factor: 'desktop',
        locale: 'en',
        scope: 'probe',
        credential_hash: Buffer.alloc(32, 1),
      }),
    ),
  ).rejects.toMatchObject({ constraint: 'devices_probe_check' });

  await setSynthetic(false);
  try {
    const response = await health(token);
    expect(response.statusCode).toBe(403);
    expect((await rejections()).at(-1)).toEqual({ reason: 'not_synthetic', route: '/healthz' });
  } finally {
    await setSynthetic(true);
  }
  expect((await health(token)).statusCode).toBe(200);
});

test('a rotation keeps the old credential for 24 hours, then refuses it', async () => {
  const old = token;
  const rotated = await issue();
  expect(rotated.printed[0]).toMatch(/^Rotated/);
  token = rotated.token;
  expect(await probeDevices()).toHaveLength(1);
  expect(await events('device.probe_credential_rotated')).toHaveLength(1);
  expect((await health(token)).statusCode).toBe(200);
  // The first use of the new one does not end the old one: CI and the worker update at different moments.
  expect((await health(old)).statusCode).toBe(200);

  stack.clock.advance({ hours: 24, seconds: 1 });
  expect((await health(old)).statusCode).toBe(401);
  expect((await rejections()).at(-1)).toEqual({ reason: 'rotated', route: '/healthz' });
  expect((await health(token)).statusCode).toBe(200);
});

test('a credential expires after 90 days', async () => {
  stack.clock.advance({ days: 90 });
  expect((await health(token)).statusCode).toBe(401);
  expect((await rejections()).at(-1)).toEqual({ reason: 'expired', route: '/healthz' });
});

test('the application role cannot use the credential lookup', async () => {
  const { rows } = await stack.owner.execute<{ app: boolean; auth: boolean }>(sql`
    SELECT has_function_privilege('dawwen_app', 'resolve_capture_credential(bytea)', 'EXECUTE') AS app,
      has_function_privilege('dawwen_auth', 'resolve_capture_credential(bytea)', 'EXECUTE') AS auth`);
  expect(rows[0]).toEqual({ app: false, auth: true });
});
