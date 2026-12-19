// SPDX-License-Identifier: AGPL-3.0-only
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { expect, test } from 'vitest';
import { TABLE_ACCESS } from './access.js';
import { createDatabase, DatabaseError } from './database.js';
import * as schema from './schema/index.js';

const tables = Object.values(schema).filter((value) => is(value, PgTable));

test('every table has rights for its roles and a tenant policy', () => {
  const configs = tables.map((table) => getTableConfig(table));
  expect(configs.map(({ name }) => name).sort()).toEqual(Object.keys(TABLE_ACCESS).sort());
  for (const { policies } of configs) {
    expect(policies.map(({ name }) => name)).toContain('tenant');
  }
});

test('a connection error does not show the address or the password', async () => {
  const db = createDatabase('postgres://someone:hunter2@127.0.0.1:1/x', {
    max: 1,
    onError: () => undefined,
  });
  const tenantId = '01900000-0000-7000-8000-000000000001';
  const error = await db
    .withTenant({ tenantId }, () => Promise.resolve())
    .catch((reason: unknown) => reason);
  await db.close();
  expect(error).toBeInstanceOf(DatabaseError);
  expect(String(error)).toBe('DatabaseError: Query failed: ECONNREFUSED');
  await expect(db.withTenant({ tenantId: 'x' }, () => Promise.resolve())).rejects.toThrow('UUID');
});

test('a failed query without a database answer is named as a connection error', () => {
  expect(new DatabaseError(new Error('secret')).message).toBe('Query failed: connection error');
});
