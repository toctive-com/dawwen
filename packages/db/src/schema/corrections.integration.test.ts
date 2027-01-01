// SPDX-License-Identifier: AGPL-3.0-only
// The constraints and triggers of `corrections` (02-architecture §2.6, §2.13, §2.14.3, §3.4 rule 7, E2 F2.8, T2.8-11).
// A device checks the same through DEVICE_ROWS (packages/core corrections.test.ts); row-level security is in
// rls.integration.test.ts.
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { withNameNorm } from '../commands/repo.js';
import { createDatabase, type Database } from '../database.js';
import { migrate } from '../migrate.js';
import { sweepWindows } from '../sweep.js';
import {
  action_groups,
  captures,
  corrections,
  items,
  tenants,
  users,
  workspaces,
} from './index.js';

const [A, B] = [testId(1), testId(2)] as const;
/** Per tenant: its owner, workspace, item and action group share one id. */
const [PLACE_A, PLACE_B] = [testId(10), testId(11)] as const;
const placeOf = (tenant_id: string) => (tenant_id === B ? PLACE_B : PLACE_A);
/** Per tenant: the capture a correction can name (`corrections_capture_fk`, `captures` of migration 0029). */
const [CAPTURE_A, CAPTURE_B] = [testId(20), testId(21)] as const;
const DAY_MS = 86_400_000;

let postgres: TestPostgres;
let client: pg.Client;
let db: NodePgDatabase;
let ops: Database;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  client = new pg.Client({ connectionString: urls.ownerUrl });
  await client.connect();
  db = drizzle(client);
  ops = createDatabase(urls.opsUrl, { max: 1, onError: () => undefined });
  const created_by = { kind: 'system' } as const;
  for (const [tenant_id, id, capture_id] of [
    [A, PLACE_A, CAPTURE_A],
    [B, PLACE_B, CAPTURE_B],
  ] as const) {
    await db.insert(tenants).values({ id: tenant_id, name: tenant_id });
    await db.insert(users).values({
      id,
      tenant_id,
      email: `${id}@example.com`,
      display_name: 'منى',
      locale: 'ar',
      timezone: 'Africa/Cairo',
      role: 'owner',
    });
    await db.insert(workspaces).values(
      withNameNorm({
        id,
        tenant_id,
        name: 'شركة التغليف',
        kind: 'business',
        sort_key: 'a0',
        created_by,
      }),
    );
    await db.insert(items).values({
      id,
      tenant_id,
      workspace_id: id,
      sort_key: 'a0',
      created_by: { kind: 'pipeline' },
      type: 'task',
      status: 'todo',
      title: 'طلبية الكراتين',
    });
    await db.insert(action_groups).values({
      id,
      tenant_id,
      user_id: id,
      actor: { kind: 'user', user_id: id },
      source: 'ui',
      created_at: new Date(),
    });
    await db.insert(captures).values({
      id: capture_id,
      tenant_id,
      user_id: id,
      source: 'app_text',
      kind: 'text',
      recorded_at: new Date(),
      raw_text: 'طلبية الكراتين لشركة التغليف',
    });
  }
}, 120_000);
afterAll(async () => {
  await ops.close();
  await client.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

/** Drizzle wraps the database's error, which names the violated constraint or says what the trigger refused. */
const refused = async (
  query: PromiseLike<unknown>,
  reason: { constraint?: string; message?: RegExp },
) => {
  const error = await Promise.resolve(query).then(
    () => undefined,
    (cause: unknown) => cause,
  );
  const cause = (error as Error | undefined)?.cause as
    { constraint?: string; message?: string } | undefined;
  if (reason.constraint) expect(cause?.constraint, reason.constraint).toBe(reason.constraint);
  if (reason.message) expect(cause?.message).toMatch(reason.message);
  expect(error).toBeDefined();
};
const violates = (query: PromiseLike<unknown>, constraint: string) =>
  refused(query, { constraint });

let next = 100;
/** A fresh id for each row of the tests. */
const fresh = () => testId(next++);

const correction = (
  fields: Partial<typeof corrections.$inferInsert> = {},
): typeof corrections.$inferInsert => {
  const tenant_id = fields.tenant_id ?? A;
  const place = placeOf(tenant_id);
  return {
    id: fresh(),
    tenant_id,
    workspace_id: place,
    item_id: place,
    action_group_id: place,
    field: 'workspace',
    ai_value: fresh(),
    user_value: place,
    context_snippet: 'طلبية الكراتين لشركة التغليف',
    ...fields,
  };
};

test('[T2.8-11] the columns of 02 §2.6, with capture_id, embedding_id and action_group_id', async () => {
  const { rows } = await client.query<{ name: string; type: string; nullable: 'YES' | 'NO' }>(
    `SELECT column_name AS name, data_type AS type, is_nullable AS nullable
       FROM information_schema.columns WHERE table_name = 'corrections' ORDER BY ordinal_position`,
  );
  expect(
    rows.map(({ name, type, nullable }) => `${name} ${type}${nullable === 'YES' ? ' NULL' : ''}`),
  ).toEqual([
    'id uuid',
    'tenant_id uuid',
    'workspace_id uuid',
    'item_id uuid',
    'capture_id uuid NULL',
    'extraction_item_id uuid NULL',
    'action_group_id uuid',
    'field text',
    'ai_value jsonb',
    'user_value jsonb',
    'context_snippet text NULL',
    'embedding_id uuid NULL',
    'applied_at timestamp with time zone NULL',
    'in_window boolean',
    'created_at timestamp with time zone',
    'updated_at timestamp with time zone',
  ]);
});

test('[§2.6] the ids whose keys come later are indexed already', async () => {
  const { rows } = await client.query<{ name: string }>(
    `SELECT indexname AS name FROM pg_indexes WHERE tablename = 'corrections' ORDER BY indexname`,
  );
  expect(rows.map(({ name }) => name)).toEqual(
    expect.arrayContaining([
      'corrections_tenant_id_capture_id_idx',
      'corrections_tenant_id_extraction_item_id_idx',
      'corrections_tenant_id_embedding_id_idx',
    ]),
  );
});

test('[F2.8-AC1] a correction names its item, workspace and action group; the server-owned columns start empty', async () => {
  const row = correction({ capture_id: CAPTURE_A, extraction_item_id: fresh() });
  await db.insert(corrections).values(row);
  // The AI set no project and the owner chose one: the "nothing" side is JSON null, not SQL NULL.
  const cleared = correction({
    field: 'project',
    ai_value: sql`'null'::jsonb`,
    context_snippet: null,
  });
  await db.insert(corrections).values(cleared);
  const stored = await db.select().from(corrections).where(eq(corrections.tenant_id, A));
  expect(stored.find(({ id }) => id === row.id)).toMatchObject({
    capture_id: row.capture_id,
    extraction_item_id: row.extraction_item_id,
    embedding_id: null,
    applied_at: null,
    in_window: true,
  });
  expect(stored.find(({ id }) => id === cleared.id)).toMatchObject({
    ai_value: null,
    context_snippet: null,
  });
  const { rows } = await client.query<{ kind: string }>(
    `SELECT jsonb_typeof(ai_value) AS kind FROM corrections WHERE id = $1`,
    [cleared.id],
  );
  expect(rows).toEqual([{ kind: 'null' }]);
});

test('[§2.6] the field is a lowercase name and the snippet 1 to 200 characters', async () => {
  await db
    .insert(corrections)
    .values(correction({ field: 'due', context_snippet: 'ب'.repeat(200) }));
  await violates(
    db.insert(corrections).values(correction({ field: 'Due Date' })),
    'corrections_field_check',
  );
  await violates(
    db.insert(corrections).values(correction({ field: '' })),
    'corrections_field_check',
  );
  await violates(
    db.insert(corrections).values(correction({ context_snippet: 'ب'.repeat(201) })),
    'corrections_context_snippet_check',
  );
  await violates(
    db.insert(corrections).values(correction({ context_snippet: '' })),
    'corrections_context_snippet_check',
  );
});

test('[§2.1] the workspace, the item, the action group and the capture are of the same tenant', async () => {
  const other = PLACE_B;
  await violates(
    db.insert(corrections).values(correction({ workspace_id: other })),
    'corrections_workspace_fk',
  );
  await violates(
    db.insert(corrections).values(correction({ item_id: other })),
    'corrections_item_fk',
  );
  await violates(
    db.insert(corrections).values(correction({ action_group_id: other })),
    'corrections_action_group_fk',
  );
  await violates(
    db.insert(corrections).values(correction({ capture_id: CAPTURE_B })),
    'corrections_capture_fk',
  );
  await violates(
    db.insert(corrections).values(correction({ capture_id: fresh() })),
    'corrections_capture_fk',
  );
});

test('[§9.4.1] a purged capture takes its corrections with it (`corrections_capture_fk` cascades)', async () => {
  const capture_id = fresh();
  await db.insert(captures).values({
    id: capture_id,
    tenant_id: A,
    user_id: PLACE_A,
    source: 'app_text',
    kind: 'text',
    recorded_at: new Date(),
    raw_text: 'طلبية الكراتين',
  });
  const [derived, kept] = [correction({ capture_id }), correction({ capture_id: CAPTURE_A })];
  await db.insert(corrections).values([derived, kept]);

  await db.delete(captures).where(eq(captures.id, capture_id));

  const ids = await db
    .select({ id: corrections.id })
    .from(corrections)
    .where(sql`${corrections.id} IN (${derived.id}, ${kept.id})`);
  expect(ids).toEqual([{ id: kept.id }]);
});

test('[§3.4 rule 7] insert-only: the server sets embedding_id and applied_at, the purge empties the snippet', async () => {
  const row = correction();
  await db.insert(corrections).values(row);
  const embedding_id = fresh();
  const applied_at = new Date('2026-12-31T10:00:00.000Z');
  await db.update(corrections).set({ embedding_id, applied_at }).where(eq(corrections.id, row.id));
  await db.update(corrections).set({ context_snippet: null }).where(eq(corrections.id, row.id));

  const insertOnly = { message: /is insert-only/ };
  for (const change of [
    { field: 'project' },
    { user_value: fresh() },
    { ai_value: { other: true } },
    { item_id: fresh() },
    { action_group_id: fresh() },
    { capture_id: fresh() },
    { created_at: new Date() },
  ] satisfies Partial<typeof corrections.$inferInsert>[]) {
    await refused(db.update(corrections).set(change).where(eq(corrections.id, row.id)), insertOnly);
  }
  const [stored] = await db.select().from(corrections).where(eq(corrections.id, row.id));
  expect(stored).toMatchObject({
    field: 'workspace',
    user_value: row.user_value,
    embedding_id,
    applied_at,
    context_snippet: null,
  });
});

test('[§2.13] devices keep the last 365 days of corrections; the sweep is no change of the row', async () => {
  const now = new Date();
  const daysAgo = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const [recent, old] = [fresh(), fresh()];
  const then = daysAgo(366);
  await db
    .insert(corrections)
    .values([
      correction({ id: recent, tenant_id: B, created_at: daysAgo(364) }),
      correction({ id: old, tenant_id: B, created_at: then, updated_at: then }),
    ]);

  await sweepWindows(ops, { now });

  const rows = await db
    .select({
      id: corrections.id,
      in_window: corrections.in_window,
      updated_at: corrections.updated_at,
    })
    .from(corrections)
    .where(eq(corrections.tenant_id, B));
  expect(Object.fromEntries(rows.map(({ id, in_window }) => [id, in_window]))).toEqual({
    [recent]: true,
    [old]: false,
  });
  expect(rows.find(({ id }) => id === old)?.updated_at).toEqual(then);
});
