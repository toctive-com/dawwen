// SPDX-License-Identifier: AGPL-3.0-only
import { createDatabase, type Database, migrate, schema } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createWriter, loadRecipient, renderEmail, type Writer } from './index.js';

const tenantId = testId(1);
const userId = testId(2);
const otherUser = testId(3);
const deviceId = testId(4);
let postgres: TestPostgres;
let db: Database;

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  const owner = drizzle(ownerUrl);
  const common = { tenant_id: tenantId, locale: 'ar', timezone: 'Africa/Cairo' } as const;
  await owner.insert(schema.tenants).values({ id: tenantId, name: 'x' });
  for (const id of [userId, otherUser]) {
    await owner.insert(schema.users).values({
      ...common,
      id,
      email: `${id}@example.com`,
      display_name: 'x',
      role: 'owner',
    });
  }
  await owner.insert(schema.user_settings).values({ ...common, id: testId(5), user_id: userId });
  await owner.insert(schema.devices).values({
    id: deviceId,
    tenant_id: tenantId,
    user_id: userId,
    platform: 'ios',
    form_factor: 'phone',
    locale: 'en',
  });
  await owner.$client.end();
  db = createDatabase(appUrl, { max: 2, onError: () => undefined });
}, 120_000);
afterAll(async () => {
  await db.close();
  await postgres.stop();
}, CONTAINER_STOP_MS);

const load = (to: { userId: string; deviceId?: string }) =>
  db.withTenant({ tenantId }, (tx) => loadRecipient(tx, to));
const change = (values: Partial<typeof schema.user_settings.$inferInsert>) =>
  db.withTenant({ tenantId }, (tx) =>
    tx.update(schema.user_settings).set(values).where(eq(schema.user_settings.user_id, userId)),
  );

// What a job has in the queue: the data, not the text.
const job = { at: new Date('2026-12-19T13:30:00Z'), amount: 1500 };
const now = new Date('2026-12-18T10:00:00Z');
const push = ({ t, format }: Writer) => ({
  title: t('app.name'),
  body: `${format.relativeTime(job.at, { now, dayStart: '05:00' })} · ${format.money(job.amount)}`,
});
const send = async (to: { userId: string; deviceId?: string }) => {
  const recipient = await load(to);
  if (!recipient) throw new Error('No recipient');
  return createWriter(recipient);
};

test('[F0.3-AC5] a message uses the language at the moment of sending', async () => {
  expect(push(await send({ userId }))).toEqual({
    title: 'دوّن',
    body: 'بكرة 3:30 م · 1,500 ج.م',
  });
  await change({ locale: 'en', numerals: 'arab', timezone: 'Europe/Berlin', address_gender: 'f' });
  expect(await load({ userId })).toEqual({
    locale: 'en',
    numerals: 'arab',
    gender: 'f',
    timeZone: 'Europe/Berlin',
  });
  await change({ numerals: 'latn' });
  const writer = await send({ userId });
  expect(push(writer)).toEqual({ title: 'Dawwen', body: 'Tomorrow, 2:30 PM · EGP 1,500' });
  expect(renderEmail(writer, { subject: 'x', paragraphs: [] }).html).toContain('dir="ltr"');
});

test('a device can have its own language', async () => {
  await change({ locale: 'ar' });
  expect((await load({ userId, deviceId }))?.locale).toBe('en');
  // Unknown devices, and devices of somebody else.
  expect((await load({ userId, deviceId: testId(9) }))?.locale).toBe('ar');
  expect(await load({ userId: otherUser, deviceId })).toBeUndefined();
  // Another tenant.
  const tenant = { tenantId: testId(7) };
  expect(await db.withTenant(tenant, (tx) => loadRecipient(tx, { userId }))).toBeUndefined();
});
