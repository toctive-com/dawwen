// SPDX-License-Identifier: AGPL-3.0-only
// The key of a direct speech provider as an adapter opens it (T2.1-93): from `tenant_secrets`, in the tenant of the call,
// only while the owner has the provider on (T0.9-09). Against a real database.
import { type Json, mergeSettings } from '@dawwen/core';
import { addSecret, createDatabase, type Database, Keyring, migrate } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { speechKeyKind } from './providers.js';
import { createSpeechKeys, readSpeechSetup } from './setup.js';

const [A, B] = [testId(1), testId(2)];
const keyring = new Keyring(`1:${Buffer.alloc(32, 7).toString('base64')}`);
/** Made up. */
const KEY = ['fake', 'soniox', 'key', 'for', 'tests'].join('-');
const AZURE_KEY = ['fake', 'azure', 'key', 'for', 'tests'].join('-');

let postgres: TestPostgres;
let owner: pg.Client;
let app: Database;

async function tenant(id: string, aiPrefs: Record<string, Json>) {
  const user = testId(Number.parseInt(id.slice(-2), 16) + 10);
  await owner.query(`INSERT INTO tenants (id, name) VALUES ($1, 't')`, [id]);
  await owner.query(
    `INSERT INTO users (id, tenant_id, email, display_name, locale, timezone, role)
      VALUES ($1, $2, $3, 'منى', 'ar', 'Africa/Cairo', 'owner')`,
    [user, id, `owner-${id}@example.com`],
  );
  await owner.query(
    `INSERT INTO user_settings (id, tenant_id, user_id, locale, timezone, ai_prefs)
      VALUES ($1, $2, $3, 'ar', 'Africa/Cairo', $4)`,
    [
      testId(Number.parseInt(id.slice(-2), 16) + 20),
      id,
      user,
      JSON.stringify(mergeSettings('ai_prefs', null, aiPrefs)),
    ],
  );
}

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  app = createDatabase(urls.appUrl, { max: 2, onError: () => undefined });
  await tenant(A, {
    speech_providers: { soniox: { enabled: true }, azure: { enabled: true, region: 'westeurope' } },
  });
  // B has a Soniox key but the provider is off.
  await tenant(B, { speech_providers: { soniox: { enabled: false } } });
  await app.withTenant({ tenantId: A }, async (tx) => {
    await addSecret(tx, keyring, {
      id: testId(40),
      tenant_id: A,
      kind: speechKeyKind('soniox'),
      value: KEY,
    });
    await addSecret(tx, keyring, {
      id: testId(41),
      tenant_id: A,
      kind: speechKeyKind('azure'),
      value: AZURE_KEY,
    });
  });
  await app.withTenant({ tenantId: B }, (tx) =>
    addSecret(tx, keyring, {
      id: testId(42),
      tenant_id: B,
      kind: speechKeyKind('soniox'),
      value: KEY,
    }),
  );
}, 120_000);
afterAll(async () => {
  await Promise.all([app.close(), owner.end()]);
  await postgres.stop();
}, CONTAINER_STOP_MS);

test('[T2.1-93] an adapter opens the key of its provider in the tenant of the call', async () => {
  const keys = createSpeechKeys(app, keyring);
  expect(await keys(A, 'soniox')).toEqual({ key: KEY, region: null });
  expect(await keys(A, 'azure')).toEqual({ key: AZURE_KEY, region: 'westeurope' });
});

test('a provider that is off, or has no key, gives no key', async () => {
  const keys = createSpeechKeys(app, keyring);
  expect(await keys(B, 'soniox')).toBeUndefined();
  expect(await keys(A, 'elevenlabs')).toBeUndefined();
});

test('a key stored under a master key that is gone is a provider that is not set up', async () => {
  const other = new Keyring(`2:${Buffer.alloc(32, 9).toString('base64')}`);
  expect(await createSpeechKeys(app, other)(A, 'soniox')).toBeUndefined();
});

test('the setup lists Soniox with the others, never the key', async () => {
  const setup = await app.withTenant({ tenantId: A }, readSpeechSetup);
  expect(setup.map(({ provider, usable }) => [provider, usable])).toEqual([
    ['elevenlabs', false],
    ['azure', true],
    ['google', false],
    ['soniox', true],
  ]);
  expect(JSON.stringify(setup)).not.toContain(KEY);
});
