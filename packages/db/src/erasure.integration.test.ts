// SPDX-License-Identifier: AGPL-3.0-only
// Erasing a person removes everything Dawwen remembers about them (02-architecture §9.6(c) step 1, D-052, D-053, F3.6).
// The job of T0.10-13 runs it under `dawwen_ops`, inside its transaction, before it deletes the `people` row.
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { learnAlias } from './commands/aliases.js';
import { createDatabase, type Database } from './database.js';
import { countPersonMemory, erasePersonMemory, type PersonErasureScope } from './erasure.js';
import { migrate } from './migrate.js';
import { TABLES } from './registry.js';
import {
  agent_handles,
  captures,
  entity_aliases,
  item_people,
  items,
  memory_facts,
  people,
  person_merges,
  person_workspaces,
  tenants,
  users,
  workspaces,
} from './schema/index.js';

const [A, B] = [testId(1), testId(2)] as const;
const [USER_A, USER_B] = [testId(3), testId(4)] as const;
const [SHOP, SHOP_B] = [testId(5), testId(6)] as const;
/** Hassan is erased; Salwa stays. */
const [HASSAN, SALWA, HASSAN_B] = [testId(7), testId(8), testId(9)] as const;
/** A note about Hassan that the owner keeps, one that a `full` erasure purges, and a note of tenant B. */
const [NOTE, PURGED_NOTE, NOTE_B] = [testId(10), testId(11), testId(12)] as const;
/** A capture made only from Hassan's messages, which the erasure purges, and one of the owner. */
const [HIS_CAPTURE, OWN_CAPTURE] = [testId(13), testId(14)] as const;

const system = { kind: 'system' } as const;
const owner = (user_id: string) => ({ kind: 'user', user_id }) as const;

let postgres: TestPostgres;
let client: pg.Client;
let db: NodePgDatabase;
let ops: Database;
let app: Database;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  client = new pg.Client({ connectionString: urls.ownerUrl });
  await client.connect();
  db = drizzle(client);
  ops = createDatabase(urls.opsUrl, { max: 1, onError: () => undefined });
  app = createDatabase(urls.appUrl, { max: 2, onError: () => undefined });
  await db.insert(tenants).values([
    { id: A, name: 'A' },
    { id: B, name: 'B' },
  ]);
  for (const [tenant_id, id] of [
    [A, USER_A],
    [B, USER_B],
  ] as const) {
    await db.insert(users).values({
      id,
      tenant_id,
      email: `${id}@example.com`,
      display_name: 'منى',
      locale: 'ar',
      timezone: 'Africa/Cairo',
      role: 'owner',
    });
  }
  const workspace = { kind: 'business', sort_key: 'a0', created_by: system } as const;
  await db.insert(workspaces).values([
    { ...workspace, id: SHOP, tenant_id: A, name: 'المحل', name_norm: 'المحل' },
    { ...workspace, id: SHOP_B, tenant_id: B, name: 'المحل', name_norm: 'المحل' },
  ]);
  await db.insert(captures).values(
    [HIS_CAPTURE, OWN_CAPTURE].map((id) => ({
      id,
      tenant_id: A,
      user_id: USER_A,
      source: 'app_text' as const,
      kind: 'text' as const,
      recorded_at: new Date(),
      raw_text: 'كلم حسن',
    })),
  );
  const note = { type: 'note', sort_key: 'a0', created_by: system } as const;
  await db.insert(items).values([
    { ...note, id: NOTE, tenant_id: A, workspace_id: SHOP, title: 'حسن بيفضّل الإيميل' },
    { ...note, id: PURGED_NOTE, tenant_id: A, workspace_id: SHOP, title: 'من رسالة حسن' },
    { ...note, id: NOTE_B, tenant_id: B, workspace_id: SHOP_B, title: 'حسن' },
  ]);
}, 120_000);
afterAll(async () => {
  await ops?.close();
  await app?.close();
  await client?.end();
  await postgres?.stop();
}, CONTAINER_STOP_MS);

let next = 100;
const fresh = () => testId(next++);

type Fact = typeof memory_facts.$inferInsert;
const fact = (change: Partial<Fact>): Fact => ({
  id: fresh(),
  tenant_id: A,
  user_id: USER_A,
  subject_type: 'person',
  subject_id: HASSAN,
  fact: 'بيفضّل التواصل على الإيميل',
  source_item_id: NOTE,
  created_by: { kind: 'pipeline' },
  ...change,
});
const alias = (entity_id: string, alias: string, weight = 1, tenant_id: string = A) => ({
  id: fresh(),
  tenant_id,
  entity_type: 'person' as const,
  entity_id,
  alias,
  alias_norm: alias,
  script: 'arab' as const,
  weight,
  source: 'user' as const,
});
const link = (
  person_id: string,
  role: 'requester' | 'mentioned',
  deleted_at: Date | null = null,
) => ({
  id: fresh(),
  tenant_id: A,
  item_id: NOTE,
  person_id,
  role,
  deleted_at,
});

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE memory_facts, entity_aliases, item_people, person_workspaces, people, agent_handles CASCADE`,
  );
  await db.insert(people).values([
    { id: HASSAN, tenant_id: A, display_name: 'حسن', created_by: owner(USER_A) },
    { id: SALWA, tenant_id: A, display_name: 'سلوى', created_by: owner(USER_A) },
    { id: HASSAN_B, tenant_id: B, display_name: 'حسن', created_by: owner(USER_B) },
  ]);
  await db.insert(person_workspaces).values({
    id: fresh(),
    tenant_id: A,
    person_id: HASSAN,
    workspace_id: SHOP,
    created_by: owner(USER_A),
  });
  const decided = new Date();
  await db.insert(memory_facts).values([
    // About Hassan, in every status and sensitivity (D-052, D-090, D-102), and one he was forgotten by.
    fact({}),
    fact({ status: 'accepted', decided_at: decided }),
    fact({ status: 'rejected', decided_at: decided }),
    fact({ status: 'accepted', workspace_id: SHOP, expires_at: new Date(Date.now() + 86_400_000) }),
    fact({ status: 'accepted', deleted_at: decided }),
    fact({
      fact: 'عنده سكر',
      sensitivity: 'sensitive',
      status: 'accepted',
      ai_use_allowed: true,
      created_by: {
        kind: 'user',
        user_id: USER_A,
        ref: { via: 'agent_instruction', confirmed: 'tap', turn_id: testId(99) },
      },
    }),
    // About Salwa, but from what the erasure purges: Hassan's message, and a note of a `full` erasure.
    fact({ subject_id: SALWA, source_capture_id: HIS_CAPTURE }),
    fact({ subject_id: SALWA, source_item_id: PURGED_NOTE }),
    // What stays: Salwa's own fact, a workspace fact, and tenant B's facts about its own Hassan and under A's id.
    fact({
      subject_id: SALWA,
      source_capture_id: OWN_CAPTURE,
      status: 'accepted',
      decided_at: decided,
    }),
    fact({ subject_type: 'workspace', subject_id: SHOP, workspace_id: SHOP }),
    fact({ tenant_id: B, user_id: USER_B, subject_id: HASSAN_B, source_item_id: NOTE_B }),
  ]);
  await db.insert(entity_aliases).values([
    alias(HASSAN, 'حسن'),
    alias(HASSAN, '7assan', 0.5),
    // A weak guess, which stays on the server (F2.6 Behavior 5), is a name of him all the same.
    alias(HASSAN, 'حسونة', 0.1),
    alias(SALWA, 'سلوى'),
    alias(HASSAN_B, 'حسن', 1, B),
  ]);
  await db
    .insert(item_people)
    .values([
      link(HASSAN, 'requester'),
      link(HASSAN, 'mentioned', new Date()),
      link(SALWA, 'mentioned'),
    ]);
});

const FULL: PersonErasureScope = {
  personId: HASSAN,
  purgedItemIds: [PURGED_NOTE],
  purgedCaptureIds: [HIS_CAPTURE],
};

/**
 * What the job of T0.10-13 does around this step: erase the memory as `dawwen_ops`, then delete the person. That job
 * brings the rights for its own deletes; here the owner stands in for it. The person's row can then go, because no
 * fact, alias or link is left to hold it.
 */
async function eraseHassan(scope: PersonErasureScope) {
  const erased = await ops.withTenant({ tenantId: A }, (tx) => erasePersonMemory(tx, scope));
  await db.delete(person_workspaces).where(eq(person_workspaces.person_id, HASSAN));
  await db.delete(people).where(eq(people.id, HASSAN));
  return erased;
}

const factsAbout = async (tenant: string, person: string) =>
  db
    .select({ id: memory_facts.id })
    .from(memory_facts)
    .where(
      and(
        eq(memory_facts.tenant_id, tenant),
        eq(memory_facts.subject_type, 'person'),
        eq(memory_facts.subject_id, person),
      ),
    );

/** The facts that a device of the user holds: the projection of infra/powersync/sync.yaml (§2.13). */
async function onDevice(user: string): Promise<string[]> {
  const sync = TABLES.memory_facts.sync;
  const filters = Object.entries(sync.rows).map(
    ([column, values]) => sql`${sql.identifier(column)}::text IN ${values}`,
  );
  const { rows } = await db.execute<{ fact: string; subject_id: string }>(
    sql`SELECT subject_id, fact FROM memory_facts
      WHERE user_id = ${user} AND deleted_at IS NULL AND ${sql.join(filters, sql` AND `)}
      ORDER BY id`,
  );
  return rows.map(({ subject_id }) => subject_id);
}

test('the preview counts what the erasure deletes, soft-deleted rows included', async () => {
  const preview = await ops.withTenant({ tenantId: A }, (tx) => countPersonMemory(tx, FULL));
  expect(preview).toEqual({
    memory_facts: 8,
    entity_aliases: 3,
    item_people: 2,
    person_merges: 0,
    agent_handles: 0,
  });
  expect(await eraseHassan(FULL)).toEqual(preview);
});

test('every fact about the erased person is gone, whatever its status, sensitivity or deletion', async () => {
  expect(await factsAbout(A, HASSAN)).toHaveLength(6);
  await eraseHassan(FULL);
  expect(await factsAbout(A, HASSAN)).toEqual([]);
  // Nor any alias or item link: nothing refers to him any more.
  expect(
    await db.select().from(entity_aliases).where(eq(entity_aliases.entity_id, HASSAN)),
  ).toEqual([]);
  expect(await db.select().from(item_people).where(eq(item_people.person_id, HASSAN))).toEqual([]);
});

test('facts derived from what the erasure purges go too; the rest stays', async () => {
  await eraseHassan(FULL);
  const left = await db
    .select({ tenant: memory_facts.tenant_id, subject: memory_facts.subject_id })
    .from(memory_facts)
    .orderBy(memory_facts.id);
  expect(left).toEqual([
    { tenant: A, subject: SALWA },
    { tenant: A, subject: SHOP },
    // Another tenant's row is not this tenant's erasure (RLS).
    { tenant: B, subject: HASSAN_B },
  ]);
  const { rows } = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM memory_facts
      WHERE source_item_id = ${PURGED_NOTE} OR source_capture_id = ${HIS_CAPTURE}`,
  );
  expect(rows[0]?.n).toBe(0);
  // Salwa keeps her alias and her link; the owner's note that named Hassan stays, for step 5 to redact.
  expect(
    await db.select().from(entity_aliases).where(eq(entity_aliases.entity_id, SALWA)),
  ).toHaveLength(1);
  expect(await db.select().from(item_people).where(eq(item_people.person_id, SALWA))).toHaveLength(
    1,
  );
  expect(await db.select().from(items).where(eq(items.id, NOTE))).toHaveLength(1);
});

test('a standard erasure keeps facts about others that came from content it does not purge', async () => {
  await eraseHassan({ personId: HASSAN });
  expect(await factsAbout(A, HASSAN)).toEqual([]);
  expect(await factsAbout(A, SALWA)).toHaveLength(3);
});

test('no orphan is left: every fact and alias of a person names a person that exists', async () => {
  await eraseHassan(FULL);
  const { rows } = await db.execute<{ kind: string }>(sql`
    SELECT 'fact' AS kind FROM memory_facts f
      WHERE f.subject_type = 'person'
        AND NOT EXISTS (SELECT FROM people p WHERE p.tenant_id = f.tenant_id AND p.id = f.subject_id)
    UNION ALL
    SELECT 'alias' FROM entity_aliases a
      WHERE a.entity_type = 'person'
        AND NOT EXISTS (SELECT FROM people p WHERE p.tenant_id = a.tenant_id AND p.id = a.entity_id)`);
  expect(rows).toEqual([]);
});

test('a fact names a person of its own tenant, never another tenant’s', async () => {
  const error = await db
    .insert(memory_facts)
    .values(fact({ tenant_id: B, user_id: USER_B, subject_id: HASSAN, source_item_id: NOTE_B }))
    .then(
      () => undefined,
      (reason: unknown) => reason,
    );
  expect((error as Error | undefined)?.cause).toMatchObject({
    constraint: 'memory_facts_person_fk',
  });
});

/** Settles, or is still waiting after a while: a write that the erasure's lock or key holds. */
const settledSoon = (work: Promise<unknown>) =>
  Promise.race([
    work.then(
      () => 'settled',
      () => 'settled',
    ),
    new Promise((resolve) => setTimeout(() => resolve('waiting'), 300)),
  ]);

/** A pipeline writer: the application role stores a new suggestion about Hassan and commits. */
const pipelineWrites = () =>
  app.withTenant({ tenantId: A }, (tx) => tx.insert(memory_facts).values(fact({})));

test('a fact written while the erasure runs does not outlive the person', async () => {
  // The erasure of `dawwen_ops` holds the person's row; the writer waits for it, then commits.
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const erasing = ops.withTenant({ tenantId: A }, async (tx) => {
    await erasePersonMemory(tx, FULL);
    await held;
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  const writing = pipelineWrites();
  expect(await settledSoon(writing)).toBe('waiting');
  release();
  await erasing;
  await writing;
  expect(await factsAbout(A, HASSAN)).toHaveLength(1);
  // Then the job deletes the person, and the fact goes with the row.
  await db.delete(person_workspaces).where(eq(person_workspaces.person_id, HASSAN));
  await db.delete(people).where(eq(people.id, HASSAN));
  expect(await factsAbout(A, HASSAN)).toEqual([]);
});

test('a fact written after the person is gone is refused', async () => {
  await eraseHassan(FULL);
  await expect(pipelineWrites()).rejects.toMatchObject({ constraint: 'memory_facts_person_fk' });
  expect(await factsAbout(A, HASSAN)).toEqual([]);
});

test('a command that renames the person waits for the erasure, then finds no person to alias', async () => {
  // The whole step 1 in one transaction, as the job runs it; the owner stands in for its rights.
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const erasing = db.transaction(async (tx) => {
    await erasePersonMemory(tx, FULL);
    await tx.delete(person_workspaces).where(eq(person_workspaces.person_id, HASSAN));
    await tx.delete(people).where(eq(people.id, HASSAN));
    await held;
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  // The rename of `people.update`, whose aliases `writeAliases` writes only for a row it changed.
  const renaming = app.withTenant({ tenantId: A }, async (tx) => {
    const changed = await tx
      .update(people)
      .set({ display_name: 'حسن المحاسب' })
      .where(eq(people.id, HASSAN))
      .returning({ id: people.id });
    if (changed.length > 0) await tx.insert(entity_aliases).values(alias(HASSAN, 'حسن المحاسب'));
    return changed.length;
  });
  expect(await settledSoon(renaming)).toBe('waiting');
  release();
  await erasing;
  expect(await renaming).toBe(0);
  expect(
    await db.select().from(entity_aliases).where(eq(entity_aliases.entity_id, HASSAN)),
  ).toEqual([]);
});

test('an alias that the pipeline learns meanwhile waits for the erasure, then writes nothing', async () => {
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const erasing = db.transaction(async (tx) => {
    await erasePersonMemory(tx, FULL);
    await tx.delete(person_workspaces).where(eq(person_workspaces.person_id, HASSAN));
    await tx.delete(people).where(eq(people.id, HASSAN));
    await held;
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  // F2.6 Behavior 3: a mention merged into Hassan, learned by the pipeline as the application role.
  const learning = app.withTenant({ tenantId: A }, (tx) =>
    learnAlias(
      tx,
      {
        entityType: 'person',
        entityId: HASSAN,
        workspaceId: null,
        alias: 'حسن بتاع المخزن',
        weight: 0.6,
        provenance: 'owner',
      },
      { tenantId: A, now: new Date(), newId: fresh },
    ),
  );
  expect(await settledSoon(learning)).toBe('waiting');
  release();
  await erasing;
  expect(await learning).toBe(false);
  expect(
    await db.select().from(entity_aliases).where(eq(entity_aliases.entity_id, HASSAN)),
  ).toEqual([]);
});

test('an alias learned for a person who exists is written, as before', async () => {
  const learned = await app.withTenant({ tenantId: A }, (tx) =>
    learnAlias(
      tx,
      {
        entityType: 'person',
        entityId: SALWA,
        workspaceId: null,
        alias: 'مدام سلوى',
        weight: 0.6,
        provenance: 'owner',
      },
      { tenantId: A, now: new Date(), newId: fresh },
    ),
  );
  expect(learned).toBe(true);
  expect(
    await db.select().from(entity_aliases).where(eq(entity_aliases.entity_id, SALWA)),
  ).toHaveLength(2);
});

test('the facts leave the devices with the rows (§2.13)', async () => {
  expect(await onDevice(USER_A)).toEqual(expect.arrayContaining([HASSAN, SALWA]));
  await eraseHassan(FULL);
  expect(await onDevice(USER_A)).not.toContain(HASSAN);
  expect(await onDevice(USER_B)).toContain(HASSAN_B);
});

test('the application cannot erase: only `dawwen_ops`, the role of `person.erase`, deletes facts', async () => {
  const { rows } = await db.execute<{ role: string; allowed: boolean }>(sql`
    SELECT r AS role, has_table_privilege(r, 'memory_facts', 'DELETE') AS allowed
      FROM unnest(ARRAY['dawwen_app', 'dawwen_ops']) AS r ORDER BY r`);
  expect(rows).toEqual([
    { role: 'dawwen_app', allowed: false },
    { role: 'dawwen_ops', allowed: true },
  ]);
});

test('refuses ids that are not UUIDs', async () => {
  await expect(
    ops.withTenant({ tenantId: A }, (tx) => erasePersonMemory(tx, { personId: "x' OR true" })),
  ).rejects.toThrow('not a UUID');
});

test('the records of merges the person took part in go too, and the preview counts them (T4.4-07)', async () => {
  const other = fresh();
  await db.insert(people).values({
    id: other,
    tenant_id: A,
    display_name: 'حسن المخزن',
    created_by: owner(USER_A),
  });
  const record = (into_id: string, person_ids: string[]) => ({
    id: fresh(),
    tenant_id: A,
    into_id,
    person_ids,
    aliases: [],
  });
  // Hassan stayed in one merge and went in another; a merge of Salwa and another person stays.
  const [kept, went, unrelated] = [
    record(HASSAN, [other]),
    record(SALWA, [HASSAN]),
    record(SALWA, [other]),
  ];
  await db.insert(person_merges).values([kept, went, unrelated]);
  const preview = await ops.withTenant({ tenantId: A }, (tx) => countPersonMemory(tx, FULL));
  expect(preview.person_merges).toBe(2);
  expect((await eraseHassan(FULL)).person_merges).toBe(2);
  expect(
    (await db.select({ id: person_merges.id }).from(person_merges)).map(({ id }) => id),
  ).toEqual([unrelated.id]);
});

test('an alias learned for a deleted person, such as one merged into another, is not written', async () => {
  await db.update(people).set({ deleted_at: new Date() }).where(eq(people.id, SALWA));
  const learned = await app.withTenant({ tenantId: A }, (tx) =>
    learnAlias(
      tx,
      {
        entityType: 'person',
        entityId: SALWA,
        workspaceId: null,
        alias: 'مدام سلوى',
        weight: 0.6,
        provenance: 'owner',
      },
      { tenantId: A, now: new Date(), newId: fresh },
    ),
  );
  expect(learned).toBe(false);
  expect(
    await db
      .select()
      .from(entity_aliases)
      .where(and(eq(entity_aliases.entity_id, SALWA), eq(entity_aliases.alias, 'مدام سلوى'))),
  ).toEqual([]);
});

test('[F3.2 Behavior 3a] the agent handles of the person and of purged items keep their strings, not their ids', async () => {
  const [conversation, turn, conversationB] = [fresh(), fresh(), fresh()];
  const handle = (
    conversation_id: string,
    tenant_id: string,
    handle: string,
    entity_kind: 'person' | 'item',
    entity_id: string,
  ) => ({ conversation_id, tenant_id, handle, entity_kind, entity_id, issued_turn_id: turn });
  await db
    .insert(agent_handles)
    .values([
      handle(conversation, A, 'P1', 'person', HASSAN),
      handle(conversation, A, 'P2', 'person', SALWA),
      handle(conversation, A, 'I1', 'item', PURGED_NOTE),
      handle(conversation, A, 'I2', 'item', NOTE),
      handle(conversationB, B, 'P1', 'person', HASSAN_B),
    ]);
  expect(
    (await ops.withTenant({ tenantId: A }, (tx) => countPersonMemory(tx, FULL))).agent_handles,
  ).toBe(2);
  expect((await eraseHassan(FULL)).agent_handles).toBe(2);
  const left = await db
    .select({ handle: agent_handles.handle, id: agent_handles.entity_id })
    .from(agent_handles)
    .orderBy(agent_handles.conversation_id, agent_handles.handle);
  expect(left).toEqual([
    { handle: 'I1', id: null },
    { handle: 'I2', id: NOTE },
    { handle: 'P1', id: null },
    { handle: 'P2', id: SALWA },
    { handle: 'P1', id: HASSAN_B },
  ]);
});
