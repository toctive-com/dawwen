// SPDX-License-Identifier: AGPL-3.0-only
import { DEVICE_ROWS } from '@dawwen/core';
import { expect, test } from 'vitest';
import { APP_SCHEMA, LOCAL_TABLES, SYNCED_TABLES, UPLOAD_TABLES } from './index.js';

test('a table is received, uploaded or local, and never two of them', () => {
  const names = [SYNCED_TABLES, UPLOAD_TABLES, LOCAL_TABLES].flatMap((one) => Object.keys(one));
  expect(new Set(names).size).toBe(names.length);
  expect(names).toContain('workspaces');
});

test('no table names the column that every table has', () => {
  for (const columns of Object.values({ ...SYNCED_TABLES, ...UPLOAD_TABLES, ...LOCAL_TABLES })) {
    expect(columns).not.toHaveProperty('id');
  }
});

test('the rows that commands write on a device have exactly the columns of their synced table', () => {
  for (const [table, schema] of Object.entries(DEVICE_ROWS)) {
    const synced = SYNCED_TABLES[table as keyof typeof SYNCED_TABLES];
    expect(synced, table).toBeDefined();
    expect(Object.keys(schema.shape).sort(), table).toEqual(['id', ...Object.keys(synced)].sort());
  }
});

test('the schema of PowerSync has every table, and keeps commands only in the upload queue', () => {
  const tables = Object.fromEntries(APP_SCHEMA.tables.map((table) => [table.name, table]));
  expect(Object.keys(tables).sort()).toEqual(
    Object.keys({ ...SYNCED_TABLES, ...UPLOAD_TABLES, ...LOCAL_TABLES }).sort(),
  );
  expect(tables['client_commands']?.insertOnly).toBe(true);
  expect(tables['local_rejected_commands']?.localOnly).toBe(true);
  expect(tables['workspaces']?.localOnly).toBe(false);
});
