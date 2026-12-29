// SPDX-License-Identifier: AGPL-3.0-only
// The constraints and triggers of review decisions and capture requests (02-architecture §2.5, §3.4 rules 7 and 12,
// E2 F2.9, T2.9-13). A device checks the same through DEVICE_ROWS (packages/core review.test.ts); row-level security is
// in rls.integration.test.ts.
import { extractionDecisionSchema } from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createDatabase, type Database } from '../database.js';
import { migrate } from '../migrate.js';
import { sweepWindows } from '../sweep.js';
import { capture_requests, captures, extraction_reviews, tenants, users } from './index.js';

const [A, B] = [testId(1), testId(2)] as const;
const [USER_A, USER_B, OTHER_A] = [testId(10), testId(11), testId(12)] as const;
const DAY_MS = 86_400_000;
/** The captures that the requests name (`capture_requests_capture_fk`, migration 0029). */
const [CAPTURE_A, CAPTURE_B, SECOND_CAPTURE_A] = [testId(20), testId(21), testId(22)] as const;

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
  const people = [
    [A, USER_A, 'owner'],
    [B, USER_B, 'owner'],
    [A, OTHER_A, 'member'],
  ] as const;
  for (const [tenant_id] of [[A], [B]] as const) {
    await db.insert(tenants).values({ id: tenant_id, name: tenant_id });
  }
  for (const [tenant_id, id, role] of people) {
    await db.insert(users).values({
      id,
      tenant_id,
      email: `${id}@example.com`,
      display_name: 'منى',
      locale: 'ar',
      timezone: 'Africa/Cairo',
      role,
    });
  }
  for (const [tenant_id, user_id, id] of [
    [A, USER_A, CAPTURE_A],
    [B, USER_B, CAPTURE_B],
    [A, USER_A, SECOND_CAPTURE_A],
  ] as const) {
    await db.insert(captures).values({
      id,
      tenant_id,
      user_id,
      source: 'app_text',
      kind: 'text',
      recorded_at: new Date(),
      raw_text: 'كلم حسن',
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

const review = (
  fields: Partial<typeof extraction_reviews.$inferInsert> = {},
): typeof extraction_reviews.$inferInsert => ({
  id: fresh(),
  tenant_id: A,
  user_id: USER_A,
  extraction_item_id: fresh(),
  decision: 'accept',
  command_id: fresh(),
  ...fields,
});

const request = (
  fields: Partial<typeof capture_requests.$inferInsert> = {},
): typeof capture_requests.$inferInsert => ({
  id: fresh(),
  tenant_id: A,
  user_id: USER_A,
  capture_id: fields.tenant_id === B ? CAPTURE_B : CAPTURE_A,
  kind: 'needs_review',
  command_id: fresh(),
  ...fields,
});

test('[F2.9] the type of extraction_items.decision has every value of core, accepted included', async () => {
  const { rows } = await client.query<{ value: string }>(
    `SELECT unnest(enum_range(NULL::extraction_decision))::text AS value`,
  );
  expect(rows.map(({ value }) => value)).toEqual(extractionDecisionSchema.options);
  expect(extractionDecisionSchema.options).toContain('accepted');
});

test('[F2.9-AC6] a review decision is applied by default; an edit has its payload and an answer its option', async () => {
  const accepted = review();
  await db.insert(extraction_reviews).values(accepted);
  const [row] = await db
    .select()
    .from(extraction_reviews)
    .where(eq(extraction_reviews.id, accepted.id));
  expect(row).toMatchObject({
    status: 'applied',
    in_window: true,
    edited_payload: null,
    option_id: null,
  });
  await db
    .insert(extraction_reviews)
    .values([
      review({ decision: 'reject' }),
      review({ decision: 'edit', edited_payload: { title: 'كلم المورد بكرة' } }),
      review({ decision: 'answer', option_id: 'person:new' }),
    ]);

  await violates(
    db.insert(extraction_reviews).values(review({ decision: 'edit' })),
    'extraction_reviews_edit_check',
  );
  await violates(
    db.insert(extraction_reviews).values(review({ edited_payload: { title: 'x' } })),
    'extraction_reviews_edit_check',
  );
  await violates(
    db.insert(extraction_reviews).values(review({ decision: 'answer' })),
    'extraction_reviews_answer_check',
  );
  await violates(
    db.insert(extraction_reviews).values(review({ option_id: 'a' })),
    'extraction_reviews_answer_check',
  );
  await violates(
    db.insert(extraction_reviews).values(review({ decision: 'answer', option_id: '' })),
    'extraction_reviews_option_id_check',
  );
  await violates(
    db.insert(extraction_reviews).values(review({ decision: 'answer', option_id: 'x'.repeat(65) })),
    'extraction_reviews_option_id_check',
  );
  await violates(
    db.execute(
      sql`INSERT INTO extraction_reviews (id, tenant_id, user_id, extraction_item_id, decision, edited_payload, command_id)
        VALUES (${fresh()}, ${A}, ${USER_A}, ${fresh()}, 'edit', '["a"]'::jsonb, ${fresh()})`,
    ),
    'extraction_reviews_edited_payload_check',
  );
});

test('[F2.9] one review row per command and item, so a replayed command finds its row', async () => {
  const first = review();
  await db.insert(extraction_reviews).values(first);
  await violates(
    db
      .insert(extraction_reviews)
      .values(
        review({ command_id: first.command_id, extraction_item_id: first.extraction_item_id }),
      ),
    'extraction_reviews_command_key',
  );
  // One command may decide several items (accept all).
  await db.insert(extraction_reviews).values(review({ command_id: first.command_id }));
});

test('[§3.4] a capture request names its stage only when it reprocesses or retries', async () => {
  await db
    .insert(capture_requests)
    .values([
      request(),
      request({ kind: 'audio_missing' }),
      request({ kind: 'reprocess', from_stage: 'stt' }),
      request({ kind: 'retry' }),
      request({ kind: 'retry', from_stage: 'extract' }),
    ]);
  const queued = request({ kind: 'reprocess', from_stage: 'extract' });
  await db.insert(capture_requests).values(queued);
  const [row] = await db
    .select({ status: capture_requests.status, in_window: capture_requests.in_window })
    .from(capture_requests)
    .where(eq(capture_requests.id, queued.id));
  expect(row).toEqual({ status: 'queued', in_window: true });

  await violates(
    db.insert(capture_requests).values(request({ kind: 'reprocess' })),
    'capture_requests_from_stage_check',
  );
  await violates(
    db.insert(capture_requests).values(request({ from_stage: 'stt' })),
    'capture_requests_from_stage_check',
  );
  await violates(
    db.insert(capture_requests).values(request({ kind: 'audio_missing', from_stage: 'stt' })),
    'capture_requests_from_stage_check',
  );
  await violates(
    db.insert(capture_requests).values(request({ kind: 'reprocess', from_stage: 'Re Transcribe' })),
    'capture_requests_stage_name_check',
  );
  const first = request();
  await db.insert(capture_requests).values(first);
  await violates(
    db
      .insert(capture_requests)
      .values(request({ command_id: first.command_id, capture_id: first.capture_id })),
    'capture_requests_command_key',
  );
});

test('[§2.1] the owner of a review or a request is a user of its tenant', async () => {
  await violates(
    db.insert(extraction_reviews).values(review({ user_id: USER_B })),
    'extraction_reviews_user_fk',
  );
  await violates(
    db.insert(capture_requests).values(request({ user_id: USER_B })),
    'capture_requests_user_fk',
  );
});

test('[§3.4 rule 7] both are insert-only: the server moves status, and nothing else changes, not even the owner', async () => {
  const decided = review({ decision: 'edit', edited_payload: { title: 'أ' } });
  const asked = request();
  await db.insert(extraction_reviews).values(decided);
  await db.insert(capture_requests).values(asked);

  await db
    .update(extraction_reviews)
    .set({ status: 'superseded' })
    .where(eq(extraction_reviews.id, decided.id));
  await db
    .update(capture_requests)
    .set({ status: 'applied' })
    .where(eq(capture_requests.id, asked.id));

  const insertOnly = { message: /is insert-only/ };
  await refused(
    db
      .update(extraction_reviews)
      .set({ edited_payload: { title: 'ب' } })
      .where(eq(extraction_reviews.id, decided.id)),
    insertOnly,
  );
  await refused(
    db
      .update(extraction_reviews)
      .set({ decision: 'reject', edited_payload: null })
      .where(eq(extraction_reviews.id, decided.id)),
    insertOnly,
  );
  await refused(
    db
      .update(capture_requests)
      .set({ capture_id: SECOND_CAPTURE_A })
      .where(eq(capture_requests.id, asked.id)),
    insertOnly,
  );
  // Either trigger refuses it; `keep_appended` fires first.
  const owner = { message: /is insert-only|user_id of \w+ cannot change/ };
  await refused(
    db
      .update(extraction_reviews)
      .set({ user_id: OTHER_A })
      .where(eq(extraction_reviews.id, decided.id)),
    owner,
  );
  await refused(
    db.update(capture_requests).set({ user_id: OTHER_A }).where(eq(capture_requests.id, asked.id)),
    owner,
  );
  const [row] = await db
    .select()
    .from(extraction_reviews)
    .where(eq(extraction_reviews.id, decided.id));
  expect(row).toMatchObject({
    status: 'superseded',
    decision: 'edit',
    edited_payload: { title: 'أ' },
  });
});

test('[§2.13] devices keep the last 30 days of reviews and requests; the sweep is no change of the row', async () => {
  const now = new Date();
  const daysAgo = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const [recentReview, oldReview, recentRequest, oldRequest] = [fresh(), fresh(), fresh(), fresh()];
  const old = daysAgo(31);
  await db
    .insert(extraction_reviews)
    .values([
      review({ id: recentReview, tenant_id: B, user_id: USER_B, created_at: daysAgo(29) }),
      review({ id: oldReview, tenant_id: B, user_id: USER_B, created_at: old, updated_at: old }),
    ]);
  await db
    .insert(capture_requests)
    .values([
      request({ id: recentRequest, tenant_id: B, user_id: USER_B, created_at: daysAgo(29) }),
      request({ id: oldRequest, tenant_id: B, user_id: USER_B, created_at: old, updated_at: old }),
    ]);

  await sweepWindows(ops, { now });

  const reviews = await db
    .select({
      id: extraction_reviews.id,
      in_window: extraction_reviews.in_window,
      updated_at: extraction_reviews.updated_at,
    })
    .from(extraction_reviews)
    .where(eq(extraction_reviews.tenant_id, B));
  expect(Object.fromEntries(reviews.map(({ id, in_window }) => [id, in_window]))).toEqual({
    [recentReview]: true,
    [oldReview]: false,
  });
  expect(reviews.find(({ id }) => id === oldReview)?.updated_at).toEqual(old);
  const requests = await db
    .select({ id: capture_requests.id, in_window: capture_requests.in_window })
    .from(capture_requests)
    .where(eq(capture_requests.tenant_id, B));
  expect(Object.fromEntries(requests.map(({ id, in_window }) => [id, in_window]))).toEqual({
    [recentRequest]: true,
    [oldRequest]: false,
  });
});
