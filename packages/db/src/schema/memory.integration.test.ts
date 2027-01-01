// SPDX-License-Identifier: AGPL-3.0-only
// The constraints of `memory_facts` (02-architecture §2.6, E3 F3.6, D-052, D-090, D-102, migration 0036).
import { MEMORY_FACT_MAX } from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { migrate } from '../migrate.js';
import { items, memory_facts, people, tenants, users, workspaces } from './index.js';
import type { MemoryFactActor } from './memory.js';

const A = testId(1);
const USER = testId(2);
const [SHOP, KITCHEN] = [testId(3), testId(4)] as const;
const NOTE = testId(5);
const HASSAN = testId(6);
const TURN = testId(7);

let postgres: TestPostgres;
let client: pg.Client;
let db: NodePgDatabase;

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  db = drizzle(client);
  await db.insert(tenants).values({ id: A, name: 'A' });
  await db.insert(users).values({
    id: USER,
    tenant_id: A,
    email: 'a@example.com',
    display_name: 'منى',
    locale: 'ar',
    timezone: 'Africa/Cairo',
    role: 'owner',
  });
  const created_by = { kind: 'system' } as const;
  await db.insert(workspaces).values(
    [SHOP, KITCHEN].map((id) => ({
      id,
      tenant_id: A,
      name: id,
      name_norm: id,
      kind: 'business' as const,
      sort_key: 'a0',
      created_by,
    })),
  );
  await db.insert(people).values({ id: HASSAN, tenant_id: A, display_name: 'حسن', created_by });
  await db.insert(items).values({
    id: NOTE,
    tenant_id: A,
    workspace_id: SHOP,
    type: 'note',
    title: 'افتكر إن حسن بيفضّل الإيميل',
    sort_key: 'a0',
    created_by,
  });
}, 120_000);
afterAll(async () => {
  await client?.end();
  await postgres?.stop();
}, CONTAINER_STOP_MS);

let next = 100;

type Fact = typeof memory_facts.$inferInsert;
const fact = (change: Partial<Fact> = {}): Fact => ({
  id: testId(next++),
  tenant_id: A,
  user_id: USER,
  subject_type: 'person',
  subject_id: HASSAN,
  fact: 'بيفضّل التواصل على الإيميل',
  source_item_id: NOTE,
  created_by: { kind: 'pipeline' },
  ...change,
});

const ownerSaid = (ref?: MemoryFactActor['ref']): MemoryFactActor => ({
  kind: 'user',
  user_id: USER,
  ...(ref ? { ref } : {}),
});

/** Drizzle wraps the database's error, which names the violated constraint. */
async function violates(change: Partial<Fact>, constraint: string) {
  const error = await db
    .insert(memory_facts)
    .values(fact(change))
    .then(
      () => undefined,
      (reason: unknown) => reason,
    );
  expect((error as Error | undefined)?.cause, constraint).toMatchObject({ constraint });
}
const accepts = (change: Partial<Fact>) => db.insert(memory_facts).values(fact(change));

test('a suggestion of the pipeline, with its defaults', async () => {
  const [row] = await db.insert(memory_facts).values(fact()).returning();
  expect(row).toMatchObject({
    status: 'suggested',
    sensitivity: 'normal',
    ai_use_allowed: false,
    confidence: 1,
    decided_at: null,
    deleted_at: null,
  });
});

describe('[D-052, D-090] a sensitive fact exists only by the owner’s confirmed act', () => {
  const sensitive = { sensitivity: 'sensitive', status: 'accepted', fact: 'عنده سكر' } as const;

  test.each([
    ['typed on the person page', ownerSaid()],
    ['typed on the person page, with the UI ref', ownerSaid({ via: 'ui', confirmed: 'ui' })],
    [
      'told to the agent and confirmed by a tap',
      ownerSaid({ via: 'agent_instruction', confirmed: 'tap', turn_id: TURN }),
    ],
  ])('is stored when %s', async (_, created_by) => {
    await accepts({ ...sensitive, created_by });
  });

  test.each([
    ['the pipeline writes it', { created_by: { kind: 'pipeline' } }],
    ['the agent writes it by itself', { created_by: { kind: 'agent' } }],
    ['it is a suggestion', { status: 'suggested', created_by: ownerSaid() }],
    [
      'the agent carried it without the tap',
      {
        created_by: ownerSaid({
          via: 'agent_instruction',
          confirmed: 'instruction',
          turn_id: TURN,
        }),
      },
    ],
  ] as const)('is refused when %s', async (_, change) => {
    await violates({ ...sensitive, ...change }, 'memory_facts_sensitivity_check');
  });
});

test('[D-102] only a sensitive fact has the AI opt-in', async () => {
  await violates({ ai_use_allowed: true }, 'memory_facts_ai_use_check');
  await accepts({
    sensitivity: 'sensitive',
    status: 'accepted',
    ai_use_allowed: true,
    created_by: ownerSaid(),
  });
});

test('a suggestion has no decision time; a decision may have one', async () => {
  await violates({ decided_at: new Date() }, 'memory_facts_decided_check');
  await accepts({ status: 'accepted', decided_at: new Date() });
  await accepts({ status: 'rejected', decided_at: new Date() });
});

describe('§2.6: the one shape of an owner-instructed fact', () => {
  test.each([
    ['no kind', {} as MemoryFactActor],
    ['an unknown kind', { kind: 'device' } as unknown as MemoryFactActor],
    ['a UI fact with a turn', ownerSaid({ via: 'ui', confirmed: 'ui', turn_id: TURN })],
    ['a UI fact confirmed otherwise', ownerSaid({ via: 'ui', confirmed: 'tap' })],
    ['an instruction without its turn', ownerSaid({ via: 'agent_instruction', confirmed: 'tap' })],
    [
      'an instruction confirmed by the UI',
      ownerSaid({ via: 'agent_instruction', confirmed: 'ui', turn_id: TURN }),
    ],
    [
      'another way in',
      ownerSaid({ via: 'whatsapp', confirmed: 'ui' } as unknown as MemoryFactActor['ref']),
    ],
  ])('refuses %s', async (_, created_by) => {
    await violates({ status: 'accepted', created_by }, 'memory_facts_created_by_check');
  });

  test('accepts a normal fact that the owner told the agent', async () => {
    await accepts({
      status: 'accepted',
      created_by: ownerSaid({ via: 'agent_instruction', confirmed: 'instruction', turn_id: TURN }),
    });
  });
});

test('the text of a fact is one sentence, never empty', async () => {
  await violates({ fact: '' }, 'memory_facts_fact_check');
  await violates({ fact: 'x'.repeat(MEMORY_FACT_MAX + 1) }, 'memory_facts_fact_check');
  await accepts({ fact: 'x'.repeat(MEMORY_FACT_MAX) });
});

test('confidence is between 0 and 1', async () => {
  await violates({ confidence: 1.5 }, 'memory_facts_confidence_check');
});

test('a fact about a workspace belongs to that workspace', async () => {
  await violates(
    { subject_type: 'workspace', subject_id: SHOP, workspace_id: KITCHEN },
    'memory_facts_workspace_check',
  );
  await accepts({ subject_type: 'workspace', subject_id: SHOP, workspace_id: SHOP });
});

test('a fact names its source item and its user in the same tenant', async () => {
  await violates({ source_item_id: testId(999) }, 'memory_facts_source_item_fk');
  await violates({ user_id: testId(999) }, 'memory_facts_user_fk');
  await violates({ source_capture_id: testId(999) }, 'memory_facts_source_capture_fk');
  await violates({ subject_id: testId(999) }, 'memory_facts_person_fk');
});

test('person_id follows the subject, and only a person is one', async () => {
  const [person] = await db.insert(memory_facts).values(fact()).returning();
  expect(person?.person_id).toBe(HASSAN);
  const [place] = await db
    .insert(memory_facts)
    .values(fact({ subject_type: 'workspace', subject_id: SHOP, workspace_id: SHOP }))
    .returning();
  expect(place?.person_id).toBeNull();
});
