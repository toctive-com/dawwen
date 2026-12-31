// SPDX-License-Identifier: AGPL-3.0-only
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createDatabase, type Database } from '../database.js';
import { migrate } from '../migrate.js';
import { Keyring } from './keyring.js';
import {
  addSecret,
  deleteSecret,
  listSecrets,
  readSecret,
  replaceSecret,
  rotateMasterKey,
} from './store.js';

const key = (byte: number) => Buffer.alloc(32, byte).toString('base64');
const old = new Keyring(`1:${key(1)}`);
const both = new Keyring(`1:${key(1)},2:${key(2)}`);
const onlyNew = new Keyring(`2:${key(2)}`);
const [A, B] = [{ tenantId: testId(1) }, { tenantId: testId(2) }];
const now = new Date('2026-12-19T10:00:00.000Z');

let postgres: TestPostgres;
let ownerUrl: string;
let owner: pg.Client;
let db: Database;
beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  ownerUrl = urls.ownerUrl;
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  await owner.query(`INSERT INTO tenants (id, name) VALUES ($1, 'a'), ($2, 'b')`, [
    A.tenantId,
    B.tenantId,
  ]);
  db = createDatabase(urls.appUrl, { max: 2, onError: () => undefined });
}, 120_000);
afterAll(async () => {
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

const add = (id: number, { tenantId }: typeof A, value: string, keys = old) =>
  db.withTenant({ tenantId }, (tx) =>
    addSecret(tx, keys, { id: testId(id), tenant_id: tenantId, kind: 'smtp', value }),
  );
const read = (id: number, scope: typeof A, keys: Keyring) =>
  db.withTenant(scope, (tx) => readSecret(tx, keys, testId(id)));

test('keeps a secret that only its tenant can read', async () => {
  await add(11, A, 'كلمة السر');
  await add(12, B, 'b');
  expect(await read(11, A, old)).toBe('كلمة السر');
  expect(await read(11, B, old)).toBeUndefined();
  expect(await read(99, A, old)).toBeUndefined();
  const { rows } = await owner.query<{ ciphertext: Buffer; dek_wrapped: Buffer }>(
    'SELECT ciphertext, dek_wrapped FROM tenant_secrets WHERE id = $1',
    [testId(11)],
  );
  expect(rows).toHaveLength(1);
  for (const { ciphertext, dek_wrapped } of rows) {
    expect(Buffer.concat([ciphertext, dek_wrapped]).includes('كلمة')).toBe(false);
  }
});

test('replaces a secret', async () => {
  const replace = (id: number, scope: typeof A) =>
    db.withTenant(scope, (tx) => replaceSecret(tx, old, { id: testId(id), value: 'new', now }));
  expect(await replace(11, A)).toBe(true);
  expect(await replace(12, A)).toBe(false);
  expect(await read(11, A, old)).toBe('new');
  const { rows } = await owner.query('SELECT rotated_at FROM tenant_secrets ORDER BY id');
  expect(rows).toEqual([{ rotated_at: now }, { rotated_at: null }]);
});

test('an id in capitals is the same id', async () => {
  const id = 'AAAAAAAA-BBBB-7CCC-8DDD-EEEEEEEEEEEE';
  const secret = { tenant_id: A.tenantId, kind: 'smtp', value: 'x' };
  await db.withTenant(A, async (tx) => {
    await addSecret(tx, old, { ...secret, id });
    expect(await readSecret(tx, old, id.toLowerCase())).toBe('x');
    await expect(addSecret(tx, old, { ...secret, id: id.replaceAll('-', '') })).rejects.toThrow(
      'id is not a UUID',
    );
  });
  await owner.query('DELETE FROM tenant_secrets WHERE id = $1', [id]);
});

test('a value that is replaced during the rotation survives', async () => {
  let rotation: Promise<unknown> | undefined;
  await db.withTenant(B, async (tx) => {
    await replaceSecret(tx, both, { id: testId(12), value: 'fresh', now });
    rotation = rotateMasterKey(ownerUrl, both);
    // Until the rotation waits for this row.
    await expect
      .poll(async () => {
        const { rows } = await owner.query(
          `SELECT FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        return rows.length;
      })
      .toBe(1);
  });
  await rotation;
  expect(await read(12, B, onlyNew)).toBe('fresh');
});

test('a row copied over another one does not open', async () => {
  await add(13, B, 'c');
  await owner.query(
    `UPDATE tenant_secrets t SET ciphertext = s.ciphertext, dek_wrapped = s.dek_wrapped
     FROM tenant_secrets s WHERE t.id = $1 AND s.id = $2`,
    [testId(13), testId(11)],
  );
  await expect(read(13, B, old)).rejects.toThrow('Cannot decrypt');
  await expect(rotateMasterKey(ownerUrl, both)).rejects.toThrow(`Secret ${testId(13)}: Cannot`);
  await owner.query('DELETE FROM tenant_secrets WHERE id = $1', [testId(13)]);
});

test('gives every tenant a new master key, and can be repeated', async () => {
  const rows = Array.from({ length: 101 }, (_, index) => index + 100);
  for (const id of rows) await add(id, A, `value ${id}`);
  // The runs above have already done the first rows.
  const { version, rewrapped, verified } = await rotateMasterKey(ownerUrl, both);
  expect({ version, verified }).toEqual({ version: 2, verified: 103 });
  expect(rewrapped).toBe(101);
  expect(await rotateMasterKey(ownerUrl, both)).toEqual({
    version: 2,
    rewrapped: 0,
    verified: 103,
  });

  // The old key is not needed any more.
  expect(await read(11, A, onlyNew)).toBe('new');
  expect(await read(12, B, onlyNew)).toBe('fresh');
  expect(await read(200, A, onlyNew)).toBe('value 200');
});

test('does not touch rows whose key is missing', async () => {
  await add(300, A, 'x', new Keyring(`3:${key(3)}`));
  await expect(rotateMasterKey(ownerUrl, both)).rejects.toThrow('Master key version 3 is missing');
  expect(await read(300, A, new Keyring(`3:${key(3)}`))).toBe('x');
});

test('lists secrets by kind without their values, and deletes one only in its tenant', async () => {
  await db.withTenant(A, (tx) =>
    addSecret(tx, old, {
      id: testId(400),
      tenant_id: A.tenantId,
      kind: 'speech_key:azure',
      value: 'k',
    }),
  );
  const listed = await db.withTenant(A, (tx) => listSecrets(tx, ['speech_key:azure', 'none']));
  expect(
    listed.map(({ created_at, ...rest }) => ({ ...rest, dated: created_at instanceof Date })),
  ).toEqual([{ id: testId(400), kind: 'speech_key:azure', rotated_at: null, dated: true }]);
  expect(await db.withTenant(B, (tx) => listSecrets(tx, ['speech_key:azure']))).toEqual([]);
  expect(await db.withTenant(A, (tx) => listSecrets(tx, []))).toEqual([]);

  expect(await db.withTenant(B, (tx) => deleteSecret(tx, testId(400)))).toBe(false);
  expect(await db.withTenant(A, (tx) => deleteSecret(tx, testId(400)))).toBe(true);
  expect(await read(400, A, old)).toBeUndefined();
});
