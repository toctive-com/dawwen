// SPDX-License-Identifier: AGPL-3.0-only
// The Postgres side of the `ViewQuery` compiler (T4.5-01): the columns it reads exist, and Drizzle gets its values as
// parameters. The rows are compared with SQLite's in `@dawwen/sync` (view-parity.integration.test.ts).
import { compileViewQuery, VIEW_COLUMNS, type ViewContext, viewSql } from '@dawwen/core';
import { getTableColumns } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, test } from 'vitest';
import * as schema from './schema/index.js';
import { viewQuerySql } from './views.js';

const CONTEXT: ViewContext = {
  tenantId: '01900000-0000-7000-8000-000000000001',
  now: new Date('2026-12-29T10:30:00.000Z'),
  zone: 'Africa/Cairo',
  today: '2026-12-29',
  weekStart: 6,
};

test('[T4.5-01] every column a view reads is a column of the Postgres schema', () => {
  for (const [table, columns] of Object.entries(VIEW_COLUMNS)) {
    const known = Object.keys(getTableColumns(schema[table as keyof typeof VIEW_COLUMNS]));
    for (const column of columns) expect(known, `${table}.${column}`).toContain(column);
  }
});

test('[T4.5-01] Drizzle receives the values as parameters, the text from the compiler', () => {
  const compiled = compileViewQuery(
    { filters: { q: "'; DROP TABLE items; --", tag_id: [CONTEXT.tenantId] } },
    CONTEXT,
    'postgres',
  );
  const { sql, params } = new PgDialect().sqlToQuery(viewQuerySql(compiled));
  expect(sql).not.toContain('DROP');
  // The same text and placeholders as the compiler's own positional form.
  expect(sql).toBe(viewSql(compiled).sql);
  expect(sql).toContain('strpos(items.title, $4::text) > 0');
  expect(params).toEqual([...compiled.params]);
  expect(params).toContain("'; DROP TABLE items; --");
});

test('[T4.5-01] a SQLite view is not run on Postgres', () => {
  expect(() => viewQuerySql(compileViewQuery({}, CONTEXT, 'sqlite'))).toThrow(/Postgres/);
});
