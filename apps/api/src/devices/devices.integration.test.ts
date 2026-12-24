// SPDX-License-Identifier: AGPL-3.0-only
import { schema } from '@dawwen/db';
import { CONTAINER_STOP_MS } from '@dawwen/testing';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type DeviceInput, SessionService, type SessionTokens } from '../auth/sessions.js';
import { A, type AuthStack, startAuthStack } from '../auth/testing/stack.js';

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

async function signIn(device: DeviceInput = phone): Promise<SessionTokens> {
  const { tokens } = await stack.db.withTenant({ tenantId: A.tenant }, (tx) =>
    stack.app
      .get(SessionService)
      .start(
        tx,
        { tenantId: A.tenant, userId: A.user, device, method: 'magic_link' },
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
