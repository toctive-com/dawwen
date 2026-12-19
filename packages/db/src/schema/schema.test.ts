// SPDX-License-Identifier: AGPL-3.0-only
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { getTableColumns, is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { expect, test } from 'vitest';
import * as schema from './index.js';

const tables = Object.values(schema).filter((value) => is(value, PgTable));
const meta = resolve(import.meta.dirname, '../../migrations/meta');

test('the migrations contain every change of the schema (run `pnpm --filter @dawwen/db generate`)', async () => {
  const latest = readdirSync(meta)
    .filter((file) => file.endsWith('_snapshot.json'))
    .sort()
    .at(-1);
  // drizzle-kit's own snapshot type does not resolve: it needs a package that drizzle-kit does not declare.
  const snapshot = JSON.parse(readFileSync(join(meta, latest ?? ''), 'utf8')) as { id: string };
  const current: unknown = generateDrizzleJson(schema, snapshot.id);
  expect(await generateMigration(snapshot as never, current as never)).toEqual([]);
});

test.each(tables.map((table) => [getTableConfig(table).name, table] as const))(
  '%s: belongs to a tenant, also through its foreign keys',
  (name, table) => {
    if (name === 'tenants') return;
    expect(getTableColumns(table)).toMatchObject({ tenant_id: { notNull: true } });
    const targets = getTableConfig(table).foreignKeys.map((key) => {
      const { columns, foreignTable } = key.reference();
      return { to: getTableConfig(foreignTable).name, columns: columns.map((c) => c.name) };
    });
    expect(targets).toContainEqual({ to: 'tenants', columns: ['tenant_id'] });
    for (const { to, columns } of targets) {
      if (to !== 'tenants') expect(columns[0], `${name} → ${to}`).toBe('tenant_id');
    }
  },
);
