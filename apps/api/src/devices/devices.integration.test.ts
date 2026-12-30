// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from 'node:crypto';
import { schema } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  type DeviceInput,
  REFRESH_DAYS,
  SessionService,
  SIGNED_OUT_LIST_DAYS,
  type SessionTokens,
} from '../auth/sessions.js';
import { A, addUser, type AuthStack, B, startAuthStack } from '../auth/testing/stack.js';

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

async function signIn(device: DeviceInput = phone, who = A): Promise<SessionTokens> {
  const { tokens } = await stack.db.withTenant({ tenantId: who.tenant }, (tx) =>
    stack.app
      .get(SessionService)
      .start(
        tx,
        { tenantId: who.tenant, userId: who.user, device, method: 'magic_link' },
        { ip: '203.0.113.9', userAgent: 'test' },
      ),
  );
  return tokens;
}

const change = (payload: unknown, access?: string) =>
  stack.app.inject({
    method: 'PATCH',
    url: '/v1/devices/current',
    headers: access ? { authorization: `Bearer ${access}` } : {},
    payload: payload as Record<string, unknown>,
  });

const localeOf = async (deviceId: string) =>
  (await stack.owner.select().from(schema.devices).where(eq(schema.devices.id, deviceId)))[0]
    ?.locale;

describe('PATCH /v1/devices/current', () => {
  test('[T0.3-04] changes the language of the signed-in device only, through a command with history', async () => {
    const phoneTokens = await signIn();
    const laptop = await signIn({ ...phone, platform: 'web', form_factor: 'web' });

    expect((await change({ locale: 'en' }, phoneTokens.access_token)).statusCode).toBe(204);

    expect(await localeOf(phoneTokens.device_id)).toBe('en');
    expect(await localeOf(laptop.device_id)).toBe('ar');
    const history = await stack.owner
      .select()
      .from(schema.action_log)
      .where(eq(schema.action_log.entity_id, phoneTokens.device_id));
    expect(history).toMatchObject([
      {
        command: 'devices.setLocale',
        entity_type: 'devices',
        before: { locale: 'ar' },
        after: { locale: 'en' },
      },
    ]);
  });

  test('the same language again changes nothing and writes no history', async () => {
    const tokens = await signIn();
    expect((await change({ locale: 'ar' }, tokens.access_token)).statusCode).toBe(204);
    const history = await stack.owner
      .select()
      .from(schema.action_log)
      .where(eq(schema.action_log.entity_id, tokens.device_id));
    expect(history).toEqual([]);
  });

  test('needs a session, and refuses a language or a field that it does not know', async () => {
    const tokens = await signIn();
    expect((await change({ locale: 'en' })).statusCode).toBe(401);
    expect((await change({ locale: 'fr' }, tokens.access_token)).statusCode).toBe(400);
    expect((await change({ locale: 'en', user_id: A.user }, tokens.access_token)).statusCode).toBe(
      400,
    );
    expect(await localeOf(tokens.device_id)).toBe('ar');
  });
});

/** The part of node-postgres's pool that the lock test uses. */
interface Pool {
  connect(): Promise<{
    query(text: string, values?: unknown[]): Promise<unknown>;
    release(): void;
  }>;
  query<Row>(text: string): Promise<{ rows: Row[] }>;
}

let users = 0;
/** A user of its own in tenant A, so a test sees only its devices. */
async function newUser() {
  users += 1;
  const who = {
    tenant: A.tenant,
    user: testId(300 + users),
    email: `user-${String(users)}@example.com`,
  };
  await addUser(stack.owner, who.tenant, who.user, who.email);
  return who;
}

const bearer = (access?: string) => (access ? { authorization: `Bearer ${access}` } : {});
const list = (access?: string) =>
  stack.app.inject({ method: 'GET', url: '/v1/devices', headers: bearer(access) });
const revoke = (id: string, access?: string) =>
  stack.app.inject({ method: 'DELETE', url: `/v1/devices/${id}`, headers: bearer(access) });
const deviceRow = async (id: string) =>
  (await stack.owner.select().from(schema.devices).where(eq(schema.devices.id, id)))[0];
const revokedEvents = (deviceId: string) =>
  stack.owner
    .select()
    .from(schema.security_events)
    .where(eq(schema.security_events.device_id, deviceId));
const liveSessions = (deviceId: string) =>
  stack.owner
    .select()
    .from(schema.auth_sessions)
    .where(
      and(eq(schema.auth_sessions.device_id, deviceId), isNull(schema.auth_sessions.revoked_at)),
    );

/** A watch credential paired from `from`, as T1.5-02 will issue it. */
async function addWatch(from: string, expiresInDays: number, who = B): Promise<string> {
  const id = crypto.randomUUID();
  await stack.owner.insert(schema.devices).values({
    id,
    tenant_id: who.tenant,
    user_id: who.user,
    platform: 'watchos',
    form_factor: 'watch',
    locale: 'ar',
    scope: 'capture',
    capture_kind: 'watch',
    credential_hash: randomBytes(32),
    credential_expires_at: new Date(stack.clock.now().getTime() + expiresInDays * 86_400_000),
    paired_from_device_id: from,
  });
  return id;
}

describe('GET /v1/devices', () => {
  test('[T0.4-09] lists the signed-in devices and live capture credentials of the user, this one marked', async () => {
    // B's own devices only: the other tests of this file sign in as A.
    const laptop = await signIn({ ...phone, platform: 'web', form_factor: 'web' }, B);
    stack.clock.advance({ minutes: 1 });
    const mine = await signIn(phone, B);
    const signedOut = await signIn({ ...phone, platform: 'android' }, B);
    await stack.app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      payload: { refresh_token: signedOut.refresh_token },
    });
    // A watch never seen and long expired, and a revoked device, are not listed.
    const revokedOne = await signIn({ ...phone, platform: 'macos', form_factor: 'desktop' }, B);
    await stack.owner
      .update(schema.devices)
      .set({ disabled_at: stack.clock.now() })
      .where(eq(schema.devices.id, revokedOne.device_id));
    const watch = await addWatch(mine.device_id, 30);
    await addWatch(mine.device_id, -1);
    // A's devices are never listed to B.
    await signIn();

    const response = await list(mine.access_token);
    expect(response.statusCode).toBe(200);
    const { devices } = response.json<{ devices: Record<string, unknown>[] }>();
    expect(devices.map(({ id }) => id).sort()).toEqual(
      [laptop.device_id, mine.device_id, signedOut.device_id, watch].sort(),
    );
    // Logged out, but it may still hold the local database: listed, marked, and revocable.
    expect(devices.find(({ id }) => id === signedOut.device_id)).toMatchObject({
      signed_in: false,
      is_current: false,
    });
    expect(devices.find(({ id }) => id === mine.device_id)).toMatchObject({
      platform: 'ios',
      form_factor: 'phone',
      app_version: '1.0',
      scope: 'full',
      capture_kind: null,
      is_current: true,
      signed_in: true,
      last_seen_at: stack.clock.now().toISOString(),
    });
    expect(devices.find(({ id }) => id === laptop.device_id)).toMatchObject({
      is_current: false,
    });
    expect(devices.find(({ id }) => id === watch)).toMatchObject({
      scope: 'capture',
      capture_kind: 'watch',
      is_current: false,
      signed_in: true,
    });
    // Most recently seen first (the laptop a minute before the others); the watch was never seen.
    expect(devices.map(({ id }) => id).slice(2)).toEqual([laptop.device_id, watch]);
  });

  test('needs a session', async () => {
    expect((await list()).statusCode).toBe(401);
  });

  test('[F0.4-AC6] a phone kept offline past its refresh lifetime stays listed and revocable, and erases itself if it comes back', async () => {
    const who = await newUser();
    const stolen = await signIn({ ...phone, platform: 'android' }, who);
    stack.clock.advance({ days: REFRESH_DAYS + 30 });
    const mine = await signIn(phone, who);

    const listed = (await list(mine.access_token)).json<{ devices: Record<string, unknown>[] }>();
    expect(listed.devices.find(({ id }) => id === stolen.device_id)).toMatchObject({
      signed_in: false,
    });
    expect((await revoke(stolen.device_id, mine.access_token)).statusCode).toBe(204);
    // Its refresh token expired long ago, but the revoke is read first.
    const back = await stack.app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refresh_token: stolen.refresh_token },
    });
    expect(back.json()).toMatchObject({ code: 'E_SESSION_REVOKED', wipe: true });
  });

  test('a device whose sessions ended by refresh reuse (wipe: false) stays listed and revocable', async () => {
    const who = await newUser();
    const mine = await signIn(phone, who);
    const copied = await signIn({ ...phone, platform: 'android' }, who);
    const refresh = (token: string) =>
      stack.app.inject({
        method: 'POST',
        url: '/v1/auth/refresh',
        payload: { refresh_token: token },
      });
    expect((await refresh(copied.refresh_token)).statusCode).toBe(200);
    stack.clock.advance({ seconds: 31 });
    expect((await refresh(copied.refresh_token)).json()).toMatchObject({ wipe: false });

    const listed = (await list(mine.access_token)).json<{ devices: Record<string, unknown>[] }>();
    expect(listed.devices.find(({ id }) => id === copied.device_id)).toMatchObject({
      signed_in: false,
    });
    expect((await revoke(copied.device_id, mine.access_token)).statusCode).toBe(204);
  });

  test(`a signed-out device last seen more than ${String(SIGNED_OUT_LIST_DAYS)} days ago is no longer listed`, async () => {
    const who = await newUser();
    const old = await signIn({ ...phone, platform: 'android' }, who);
    stack.clock.advance({ days: SIGNED_OUT_LIST_DAYS - 1 });
    const ids = async () => {
      // A new sign-in each time: an access token lives 10 minutes of the clock.
      const mine = await signIn(phone, who);
      return (await list(mine.access_token))
        .json<{ devices: { id: string }[] }>()
        .devices.map(({ id }) => id);
    };
    expect(await ids()).toContain(old.device_id);
    stack.clock.advance({ days: 2 });
    expect(await ids()).not.toContain(old.device_id);
  });
});

describe('DELETE /v1/devices/:id: the owner revoke (F0.4 AC 6)', () => {
  test('[F0.4-AC6] ends the sessions, disables push and makes every route answer wipe: true', async () => {
    const mine = await signIn();
    const lost = await signIn({ ...phone, platform: 'android' });
    await stack.owner
      .update(schema.devices)
      .set({ push_provider: 'expo', push_token: 'ExponentPushToken[made-up]' })
      .where(eq(schema.devices.id, lost.device_id));

    expect((await revoke(lost.device_id, mine.access_token)).statusCode).toBe(204);

    expect(await deviceRow(lost.device_id)).toMatchObject({
      disabled_at: stack.clock.now(),
      push_provider: 'none',
      push_token: null,
      webpush_subscription: null,
    });
    expect(await liveSessions(lost.device_id)).toEqual([]);
    expect(await revokedEvents(lost.device_id)).toContainEqual(
      expect.objectContaining({
        kind: 'device.revoked',
        outcome: 'success',
        user_id: A.user,
        detail: { via: 'devices_screen', by_device_id: mine.device_id },
      }),
    );

    // Its access token, still unexpired, is refused at once on every route, and so is its refresh token.
    const wipe = { code: 'E_SESSION_REVOKED', wipe: true };
    const syncToken = await stack.app.inject({
      method: 'GET',
      url: '/v1/sync/token',
      headers: { ...bearer(lost.access_token), 'x-dawwen-build': 'android-1' },
    });
    expect(syncToken.statusCode).toBe(401);
    expect(syncToken.json()).toMatchObject(wipe);
    const upload = await stack.app.inject({
      method: 'POST',
      url: '/v1/sync/upload',
      headers: { ...bearer(lost.access_token), 'x-dawwen-build': 'android-1' },
      payload: { batch_id: crypto.randomUUID(), commands: [] },
    });
    expect(upload.statusCode).toBe(401);
    expect(upload.json()).toMatchObject(wipe);
    expect((await list(lost.access_token)).json()).toMatchObject(wipe);
    const refreshed = await stack.app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refresh_token: lost.refresh_token },
    });
    expect(refreshed.statusCode).toBe(401);
    expect(refreshed.json()).toMatchObject(wipe);

    // The revoking device keeps working, and no longer sees the revoked one.
    const after = await list(mine.access_token);
    expect(after.statusCode).toBe(200);
    expect(after.json<{ devices: { id: string }[] }>().devices.map(({ id }) => id)).not.toContain(
      lost.device_id,
    );
  });

  test('a second revoke changes nothing', async () => {
    const mine = await signIn();
    const lost = await signIn({ ...phone, platform: 'android' });
    expect((await revoke(lost.device_id, mine.access_token)).statusCode).toBe(204);
    const disabledAt = (await deviceRow(lost.device_id))?.disabled_at;
    stack.clock.advance({ minutes: 1 });
    expect((await revoke(lost.device_id, mine.access_token)).statusCode).toBe(204);
    expect((await deviceRow(lost.device_id))?.disabled_at).toEqual(disabledAt);
    const revokes = (await revokedEvents(lost.device_id)).filter(
      ({ kind }) => kind === 'device.revoked',
    );
    expect(revokes).toHaveLength(1);
  });

  test('a revoked device that signs in again is a new device, and the old row stays disabled', async () => {
    const mine = await signIn();
    const lost = await signIn({ ...phone, platform: 'android' });
    await revoke(lost.device_id, mine.access_token);
    const again = await signIn({ ...phone, platform: 'android', id: lost.device_id });
    expect(again.device_id).not.toBe(lost.device_id);
    expect((await deviceRow(lost.device_id))?.disabled_at).not.toBeNull();
  });

  test('revokes a capture credential: its hashes go, and the trail says so', async () => {
    const mine = await signIn(phone, B);
    const watch = await addWatch(mine.device_id, 30);
    expect((await revoke(watch, mine.access_token)).statusCode).toBe(204);
    expect(await deviceRow(watch)).toMatchObject({
      credential_hash: null,
      credential_prev_hash: null,
      disabled_at: stack.clock.now(),
    });
    expect(await revokedEvents(watch)).toMatchObject([
      { kind: 'device.capture_credential_revoked', detail: { via: 'devices_screen' } },
    ]);
  });

  test('refuses this device, another user’s device and an unknown one, and changes nothing', async () => {
    const mine = await signIn();
    const other = await signIn(phone, B);

    const self = await revoke(mine.device_id, mine.access_token);
    expect(self.statusCode).toBe(400);
    expect(self.json()).toMatchObject({ code: 'E_INVALID_REQUEST', fields: ['id'] });
    expect((await revoke(other.device_id, mine.access_token)).statusCode).toBe(404);
    expect((await revoke(crypto.randomUUID(), mine.access_token)).statusCode).toBe(404);
    expect((await revoke('not-an-id', mine.access_token)).statusCode).toBe(400);
    expect((await revoke(other.device_id)).statusCode).toBe(401);

    expect((await deviceRow(mine.device_id))?.disabled_at).toBeNull();
    expect((await deviceRow(other.device_id))?.disabled_at).toBeNull();
    expect((await list(other.access_token)).statusCode).toBe(200);
  });

  test('another user of the same tenant neither sees nor revokes the owner’s devices', async () => {
    const member = { tenant: A.tenant, user: testId(103), email: 'member-a@example.com' };
    await addUser(stack.owner, member.tenant, member.user, member.email);
    const owners = await signIn();
    const members = await signIn(phone, member);

    const listed = (await list(members.access_token)).json<{ devices: { id: string }[] }>();
    expect(listed.devices.map(({ id }) => id)).toEqual([members.device_id]);
    expect((await revoke(owners.device_id, members.access_token)).statusCode).toBe(404);
    expect((await deviceRow(owners.device_id))?.disabled_at).toBeNull();
    expect((await list(owners.access_token)).statusCode).toBe(200);
  });

  test('a revoke and a refresh of the same device that wait for each other both finish (lock order)', async () => {
    const mine = await signIn();
    const lost = await signIn({ ...phone, platform: 'android' });
    // A third connection holds the device's sessions, so the refresh and then the revoke queue up behind it in that
    // order. Released, the refresh goes first; a revoke that locked the device before the sessions would now deadlock
    // with it (40P01, a 500 to one of them).
    const pool = (stack.owner as unknown as { $client: Pool }).$client;
    const holder = await pool.connect();
    const { rows: me } = (await holder.query('SELECT pg_backend_pid() AS pid')) as {
      rows: { pid: number }[];
    };
    // The connections that wait for the holder. pg_locks shows every role's waits, where pg_stat_activity hides those
    // of other roles; other test files share the server, so only waits behind this holder count.
    const waiting = async () => {
      // A waiter queued behind another waits for that one, not for the holder: two links of the chain.
      const holderPid = String(me[0]?.pid);
      const { rows } = await pool.query<{ n: number }>(
        `WITH w AS (SELECT DISTINCT pid FROM pg_locks WHERE NOT granted)
         SELECT count(*)::int AS n FROM w
         WHERE ${holderPid} = ANY(pg_blocking_pids(w.pid))
            OR EXISTS (SELECT 1 FROM w AS first WHERE first.pid = ANY(pg_blocking_pids(w.pid))
                       AND ${holderPid} = ANY(pg_blocking_pids(first.pid)))`,
      );
      return rows[0]?.n ?? 0;
    };
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM auth_sessions WHERE device_id = $1 FOR UPDATE', [
        lost.device_id,
      ]);
      const refreshed = stack.app.inject({
        method: 'POST',
        url: '/v1/auth/refresh',
        payload: { refresh_token: lost.refresh_token },
      });
      await expect.poll(waiting).toBe(1);
      const revoked = revoke(lost.device_id, mine.access_token);
      await expect.poll(waiting).toBe(2);
      await holder.query('COMMIT');

      expect((await refreshed).statusCode).toBe(200);
      expect((await revoked).statusCode).toBe(204);
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      holder.release();
    }
    expect((await deviceRow(lost.device_id))?.disabled_at).not.toBeNull();
    // The session that the refresh made ended with the revoke.
    expect(await liveSessions(lost.device_id)).toEqual([]);
  });

  test('the alert revoke and the screen revoke are one path: refresh reuse still never sets disabled_at', async () => {
    // Reuse is covered in sessions.integration.test.ts (AC 2); here the screen's revoke must not have changed it.
    const tokens = await signIn();
    const first = await stack.app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refresh_token: tokens.refresh_token },
    });
    expect(first.statusCode).toBe(200);
    stack.clock.advance({ seconds: 31 });
    const reused = await stack.app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refresh_token: tokens.refresh_token },
    });
    expect(reused.json()).toMatchObject({ code: 'E_SESSION_REVOKED', wipe: false });
    expect((await deviceRow(tokens.device_id))?.disabled_at).toBeNull();
  });
});
