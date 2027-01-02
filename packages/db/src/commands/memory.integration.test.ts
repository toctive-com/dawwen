// SPDX-License-Identifier: AGPL-3.0-only
// The owner's decisions on facts about people (F3.6, F4.4 Behavior 5, T4.4-15) on Postgres: the online commands of
// core, as the app role runs them, against the CHECKs of migration 0036 and the device projection's filter.
import {
  acceptFact,
  type AnyCommand,
  editFact,
  forgetFact,
  type Layer2Result,
  markedFactId,
  rejectFact,
  suggestableFacts,
  unmarkSensitiveFact,
} from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createDatabase, type Database } from '../database.js';
import { migrate } from '../migrate.js';
import { items, memory_facts, people, tenants, users, workspaces } from '../schema/index.js';
import { type CommandOrigin, runCommand } from './run.js';

const A = testId(1);
const session = { tenantId: A, userId: testId(2) };
const OTHER = testId(3);
const [SHOP, NOTE, HASSAN] = [testId(4), testId(5), testId(6)] as const;
const origin: CommandOrigin = { source: 'ui', actor: { kind: 'user', user_id: session.userId } };

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let count = 1000;
const newId = () => testId(count++);

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  const all = drizzle(owner);
  await all.insert(tenants).values({ id: A, name: 'x' });
  await all.insert(users).values(
    [session.userId, OTHER].map((id) => ({
      id,
      tenant_id: A,
      email: `${id}@example.com`,
      display_name: 'x',
      role: 'owner' as const,
      locale: 'ar' as const,
      timezone: 'Africa/Cairo',
    })),
  );
  const created_by = { kind: 'system' } as const;
  await all.insert(workspaces).values({
    id: SHOP,
    tenant_id: A,
    name: 'المحل',
    name_norm: 'المحل',
    kind: 'business',
    sort_key: 'a0',
    created_by,
  });
  await all.insert(people).values({ id: HASSAN, tenant_id: A, display_name: 'حسن', created_by });
  await all.insert(items).values({
    id: NOTE,
    tenant_id: A,
    workspace_id: SHOP,
    type: 'note',
    title: 'حسن',
    sort_key: 'a0',
    created_by,
  });
  db = createDatabase(appUrl, { max: 2, onError: () => undefined });
}, 120_000);
afterAll(async () => {
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

type Fact = typeof memory_facts.$inferInsert;

async function addFact(change: Partial<Fact> = {}): Promise<string> {
  const id = newId();
  await drizzle(owner)
    .insert(memory_facts)
    .values({
      id,
      tenant_id: A,
      user_id: session.userId,
      subject_type: 'person',
      subject_id: HASSAN,
      fact: 'بيفضّل التواصل على الإيميل',
      source_item_id: NOTE,
      created_by: { kind: 'pipeline' },
      ...change,
    });
  return id;
}

const run = (
  command: AnyCommand,
  args: unknown,
  now = new Date(),
  factChecks?: ReadonlyMap<string, Layer2Result>,
) =>
  db.withTenant(session, (tx) =>
    runCommand(tx, command, args, { session, origin, now, newId, factChecks }),
  );

const factOf = async (id: string) =>
  (await drizzle(owner).select().from(memory_facts).where(eq(memory_facts.id, id)))[0];

const refusal = (work: Promise<unknown>) =>
  work.then(
    () => undefined,
    (reason: unknown) => reason,
  );

describe('[F4.4-AC8] facts on the person page, decided by the owner (D-052)', () => {
  test('accept and dismiss a suggestion; the history names the owner', async () => {
    const [kept, dismissed] = [await addFact(), await addFact({ fact: 'ابنه عنده امتحانات' })];
    const decided = new Date('2027-01-02T09:00:00.000Z');
    expect(await run(acceptFact, { id: kept }, decided)).toBeDefined();
    await run(rejectFact, { id: dismissed }, decided);
    expect(await factOf(kept)).toMatchObject({ status: 'accepted', decided_at: decided });
    expect(await factOf(dismissed)).toMatchObject({ status: 'rejected', decided_at: decided });
  });

  test('edit and forget an accepted fact', async () => {
    const id = await addFact({ status: 'accepted', decided_at: new Date() });
    // The route ran `facts.sensitivity` on the text before the transaction.
    await run(
      editFact,
      { id, fact: 'بيفضّل الواتساب' },
      new Date(),
      new Map([['بيفضّل الواتساب', { status: 'answered', sensitivity: 'none', categories: [] }]]),
    );
    expect(await factOf(id)).toMatchObject({ fact: 'بيفضّل الواتساب' });
    await run(forgetFact, { id });
    expect((await factOf(id))?.deleted_at).toBeInstanceOf(Date);
    expect(await refusal(run(forgetFact, { id }))).toMatchObject({ code: 'E_NOT_FOUND' });
  });

  test('a sensitive fact typed by the owner is edited, loses its AI opt-in, and is forgotten', async () => {
    const id = await addFact({
      fact: 'عنده سكر',
      sensitivity: 'sensitive',
      status: 'accepted',
      ai_use_allowed: true,
      created_by: { kind: 'user', user_id: session.userId, ref: { via: 'ui', confirmed: 'ui' } },
    });
    await run(editFact, { id, fact: 'عنده سكر من النوع التاني' });
    expect(await factOf(id)).toMatchObject({ sensitivity: 'sensitive', ai_use_allowed: false });
    await run(forgetFact, { id });
    expect((await factOf(id))?.deleted_at).toBeInstanceOf(Date);
  });

  test('[D-090] an edit into a sensitive text makes an owner-typed sensitive fact that passes the CHECKs', async () => {
    const id = await addFact({
      status: 'accepted',
      decided_at: new Date(),
      created_by: { kind: 'pipeline' },
    });
    await run(editFact, { id, fact: 'بيروح الكنيسة كل حد' });
    expect((await factOf(id))?.deleted_at).toBeInstanceOf(Date);
    const marked = await factOf(markedFactId(A, id));
    expect(marked).toMatchObject({
      subject_id: HASSAN,
      source_item_id: NOTE,
      fact: 'بيروح الكنيسة كل حد',
      sensitivity: 'sensitive',
      status: 'accepted',
      ai_use_allowed: false,
      created_by: { kind: 'user', user_id: session.userId },
    });
    // Unmarked by the owner, it is a normal accepted fact again, which the devices receive.
    await run(unmarkSensitiveFact, { id: markedFactId(A, id) });
    expect(await factOf(markedFactId(A, id))).toMatchObject({
      sensitivity: 'normal',
      deleted_at: null,
    });
  });

  test('the shared filter: a suggestion that names health or religion is hidden and cannot be accepted', async () => {
    // Written as normal, as if the writer's check had missed it: the page and the command check again.
    const health = await addFact({ fact: 'عنده سكر ومش بياكل حلويات' });
    const religion = await addFact({ fact: 'بيروح الكنيسة كل حد' });
    const rows = await drizzle(owner)
      .select()
      .from(memory_facts)
      .where(eq(memory_facts.status, 'suggested'));
    const shown = suggestableFacts(rows).map(({ id }) => id);
    expect(shown).not.toContain(health);
    expect(shown).not.toContain(religion);
    for (const id of [health, religion]) {
      expect(await refusal(run(acceptFact, { id }))).toMatchObject({
        code: 'E_INVALID_ARGS',
        fields: ['fact', 'sensitive'],
      });
      expect(await factOf(id)).toMatchObject({ status: 'suggested' });
    }
  });

  test("another user's fact is unknown", async () => {
    const id = await addFact({ user_id: OTHER });
    expect(await refusal(run(acceptFact, { id }))).toMatchObject({ code: 'E_NOT_FOUND' });
    expect(await factOf(id)).toMatchObject({ status: 'suggested' });
  });
});
