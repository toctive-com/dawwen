// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { LOCAL_TABLES, SYNCED_TABLES, UPLOAD_TABLES } from './index.js';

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
