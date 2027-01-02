// SPDX-License-Identifier: AGPL-3.0-only
// A merge of people on Postgres (F4.4 Behavior 6, T4.4-07): the command moves the links, the server part moves the
// aliases and the last interaction, one undo gives every row back as it was (F4.4-AC3), a concurrent edit or merge
// waits for it without a deadlock, and another tenant's person is not found.
import {
  addPersonAlias,
  type AnyCommand,
  COMMANDS,
  createPerson,
  itemPersonId,
  linkPersonWorkspace,
  mergePeople,
  mergeUndo,
  resolveUpload,
  unmergePerson,
  deletePerson,
  restorePerson,
  updatePerson,
} from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createDatabase, type Database, type Transaction } from '../database.js';
import { migrate } from '../migrate.js';
import {
  action_log,
  entity_aliases,
  item_people,
  memory_facts,
  people,
  person_merges,
  person_workspaces,
  tenants,
  users,
} from '../schema/index.js';
import { erasePersonMemory } from '../erasure.js';
import { touchLastInteraction } from '../interactions.js';
import type { Job, JobQueue } from '../jobs.js';
import { createRepo } from './repo.js';
import { type CommandOrigin, runCommand, runCommands } from './run.js';
import { serverOwnedColumns } from './server-owned.js';

const [A, B] = [testId(1), testId(2)];
const session = { tenantId: A, userId: testId(11) };
const other = { tenantId: B, userId: testId(12) };
const originOf = (user: string): CommandOrigin => ({
  source: 'ui',
  actor: { kind: 'user', user_id: user },
});

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let count = 1000;
const newId = () => testId(count++);
let clock = Date.UTC(2027, 0, 1, 10);
/** A later moment for each command, as on a real clock. */
const tick = () => new Date((clock += 1000));

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  for (const [tenant, user, email] of [
    [A, session.userId, 'a@example.com'],
    [B, other.userId, 'b@example.com'],
  ] as const) {
    await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [tenant]);
    const all = drizzle(owner);
    await all.insert(tenants).values({ id: tenant, name: 'x' });
    await all.insert(users).values({
      id: user,
      tenant_id: tenant,
      email,
      display_name: 'x',
      role: 'owner',
      locale: 'ar',
      timezone: 'Africa/Cairo',
    });
  }
  db = createDatabase(appUrl, { max: 4, onError: () => undefined });
}, 120_000);
afterAll(async () => {
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

/** The jobs that the commands sent, such as `people.interaction` when the undo puts a link back (F3.6). */
const sent: Job[] = [];
const jobs: JobQueue = {
  send: (_tx, job) => {
    sent.push(job);
    return Promise.resolve();
  },
};

const runIn = (tx: Transaction, command: AnyCommand, args: unknown, as = session) =>
  runCommand(tx, command, args, {
    session: as,
    origin: originOf(as.userId),
    now: tick(),
    newId,
    jobs,
  });
const run = (command: AnyCommand, args: unknown, as = session) =>
  db.withTenant(as, (tx) => runIn(tx, command, args, as));

/**
 * Undoes groups as the undo engine does (02 §5.4): the last group first, the inverse of each change computed again from
 * its `before` and `after` and checked like an upload, the last change first, all in one transaction. Returns the
 * groups of the undo, in order, which a redo undoes in turn.
 */
async function undo(groups: readonly (string | undefined)[]): Promise<string[]> {
  return db.withTenant(session, async (tx) => {
    const done: string[] = [];
    for (const group of [...groups].reverse()) {
      if (!group) throw new Error('No group');
      const changes = await tx
        .select()
        .from(action_log)
        .where(eq(action_log.group_id, group))
        .orderBy(desc(action_log.seq));
      for (const { command: name, entity_type, entity_id, before, after } of changes) {
        const inverse = COMMANDS.find((one) => one.name === name)?.invert?.({
          entity_type,
          entity_id,
          before,
          after,
        });
        if (inverse === null) continue;
        if (!inverse) throw new Error(`${name} has no inverse for ${entity_type}`);
        const resolved = resolveUpload(inverse, serverOwnedColumns());
        const next = await runIn(tx, resolved.command, resolved.args);
        if (next) done.push(next);
      }
    }
    return done;
  });
}

/**
 * Undoes a merge as a device sends it (T4.4-08): the steps of `mergeUndo`, each its own upload in its own transaction,
 * from the changes of the group. Returns the code of each refused step, or `ok`.
 */
async function undoStepByStep(group: string | undefined): Promise<string[]> {
  if (!group) throw new Error('No group');
  const changes = await db.withTenant(session, (tx) =>
    tx.select().from(action_log).where(eq(action_log.group_id, group)).orderBy(asc(action_log.seq)),
  );
  const outcomes: string[] = [];
  for (const step of mergeUndo(changes)) {
    const resolved = resolveUpload(step, serverOwnedColumns());
    try {
      await run(resolved.command, resolved.args);
      outcomes.push('ok');
    } catch (error) {
      outcomes.push((error as { code?: string }).code ?? 'error');
    }
  }
  return outcomes;
}

/**
 * Undoes one group as one group, the way an undo step is recorded (02 §5.4): every inverse, the last change first, in
 * one `runCommands`, so the per-command steps (the merge fixup, aliases) run for each call in turn. Returns the group.
 */
async function undoAsOneGroup(group: string | undefined): Promise<string | undefined> {
  if (!group) throw new Error('No group');
  return db.withTenant(session, async (tx) => {
    const changes = await tx
      .select()
      .from(action_log)
      .where(eq(action_log.group_id, group))
      .orderBy(desc(action_log.seq));
    const calls = changes.flatMap(({ command: name, entity_type, entity_id, before, after }) => {
      const inverse = COMMANDS.find((one) => one.name === name)?.invert?.({
        entity_type,
        entity_id,
        before,
        after,
      });
      if (inverse === null) return [];
      if (!inverse) throw new Error(`${name} has no inverse for ${entity_type}`);
      return [resolveUpload(inverse, serverOwnedColumns())];
    });
    const { groupId } = await runCommands(tx, calls, {
      session,
      origin: originOf(session.userId),
      now: tick(),
      newId,
      jobs,
    });
    return groupId;
  });
}

/**
 * Erases a person as the job of `person.erase` does it (erasure.ts and its test): the memory and the records of the
 * merges they took part in, then the row. The owner stands in for the rights of that job.
 */
async function erase(personId: string) {
  await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [A]);
  const all = drizzle(owner);
  await all.transaction((tx) => erasePersonMemory(tx, { personId }));
  await all.delete(person_workspaces).where(eq(person_workspaces.person_id, personId));
  await all.delete(people).where(eq(people.id, personId));
}

/** Every alias row of the people, without the moment of its last write. */
const aliasRows = (ids: readonly string[], as = session) =>
  db.withTenant(as, async (tx) =>
    (
      await tx
        .select()
        .from(entity_aliases)
        .where(inArray(entity_aliases.entity_id, [...ids]))
        .orderBy(entity_aliases.id)
    ).map(({ updated_at: _updated, ...row }) => row),
  );

/** The spellings that route to a person now (no end, or one to come), sorted. */
const routing = (id: string) =>
  db.withTenant(session, async (tx) =>
    (
      await tx
        .select({ norm: entity_aliases.alias_norm })
        .from(entity_aliases)
        .where(
          and(
            eq(entity_aliases.entity_id, id),
            sql`(${entity_aliases.expires_at} IS NULL OR ${entity_aliases.expires_at} > now() + interval '1 day')`,
          ),
        )
    )
      .map(({ norm }) => norm)
      .sort(),
  );

const rowsOf = async (ids: readonly string[]) =>
  db.withTenant(session, async (tx) => ({
    people: (
      await tx
        .select()
        .from(people)
        .where(inArray(people.id, [...ids]))
    ).map(({ updated_at: _updated, ...row }) => row),
    items: (
      await tx
        .select()
        .from(item_people)
        .where(inArray(item_people.person_id, [...ids]))
    ).map(({ updated_at: _updated, created_at: _created, ...row }) => row),
    workspaces: (
      await tx
        .select()
        .from(person_workspaces)
        .where(inArray(person_workspaces.person_id, [...ids]))
    ).map(({ updated_at: _updated, created_at: _created, ...row }) => row),
  }));

const sortById = <Row extends { id: string }>(rows: Row[]) =>
  [...rows].sort((a, b) => (a.id < b.id ? -1 : 1));

/** The state of the people that a merge and its undo touch, in a form that compares. */
async function snapshot(ids: readonly string[]) {
  const rows = await rowsOf(ids);
  return {
    aliases: await aliasRows(ids),
    people: sortById(rows.people),
    // A link the undo soft-deletes again keeps its row: compare what is live.
    items: sortById(rows.items.filter((row) => row.deleted_at === null)),
    workspaces: sortById(rows.workspaces.filter((row) => row.deleted_at === null)),
    facts: await factRows(ids),
  };
}

/** The facts about the people, without the moment of their last write. */
const factRows = (ids: readonly string[]) =>
  db.withTenant(session, async (tx) =>
    (
      await tx
        .select()
        .from(memory_facts)
        .where(
          and(eq(memory_facts.subject_type, 'person'), inArray(memory_facts.subject_id, [...ids])),
        )
        .orderBy(memory_facts.id)
    ).map(({ updated_at: _updated, ...row }) => row),
  );

/**
 * A shop and a kitchen; «حسن» (Hassan) in the shop without a role, with a task and a note; «حسن المخزن» with the same
 * alt name, an alias of his own scoped to the shop, a later interaction, the shop with a role and the kitchen, and the
 * same task in the same role and another one; and «الواد حسن» on the note.
 */
async function given() {
  const [shop, kitchen, into, merged, third, task, note] = [
    newId(),
    newId(),
    newId(),
    newId(),
    newId(),
    newId(),
    newId(),
  ];
  await db.withTenant(session, async (tx) => {
    const repo = createRepo(tx, A, { kind: 'user', user_id: session.userId });
    for (const [id, name] of [
      [shop, `المحل ${shop}`],
      [kitchen, `المطبخ ${kitchen}`],
    ] as const) {
      await repo.insert('workspaces', { id, name, kind: 'business', sort_key: 'a0' });
    }
    for (const id of [task, note]) {
      await repo.insert('items', {
        id,
        workspace_id: shop,
        type: 'task',
        status: 'todo',
        title: 'استنى الجرد',
        sort_key: 'a0',
      });
    }
  });
  await run(createPerson, {
    id: into,
    display_name: 'حسن',
    name_alt: 'Hassan',
    relationship: 'staff',
    workspaces: [{ workspace_id: shop }],
  });
  await run(createPerson, {
    id: merged,
    display_name: 'حسن المخزن',
    name_alt: 'Hassan',
    phone_e164: '+201012345678',
    workspaces: [{ workspace_id: shop, role_title: 'أمين المخزن' }, { workspace_id: kitchen }],
  });
  await run(createPerson, { id: third, display_name: 'الواد حسن' });
  await run(addPersonAlias, { id: merged, alias: 'حسن بتاع المخزن', workspace_id: shop });
  await db.withTenant(session, async (tx) => {
    await tx
      .update(people)
      .set({ last_interaction_at: new Date('2026-12-30T09:00:00.000Z') })
      .where(eq(people.id, merged));
    await tx
      .update(people)
      .set({ last_interaction_at: new Date('2026-12-20T09:00:00.000Z') })
      .where(eq(people.id, into));
    const repo = createRepo(tx, A, { kind: 'user', user_id: session.userId });
    for (const [item, person, role] of [
      [task, into, 'waiting_on'],
      [task, merged, 'waiting_on'],
      [task, merged, 'requester'],
      [note, third, 'mentioned'],
    ] as const) {
      await repo.insert('item_people', {
        id: itemPersonId(A, item, person, role),
        item_id: item,
        person_id: person,
        role,
      });
    }
  });
  // Facts about each, in every status and sensitivity that the merge must move and the undo give back.
  const decided = new Date('2026-12-31T09:00:00.000Z');
  await db.withTenant(session, (tx) =>
    tx.insert(memory_facts).values(
      (
        [
          [merged, { status: 'accepted', decided_at: decided }],
          [merged, { status: 'rejected', decided_at: decided }],
          [merged, {}],
          [merged, { status: 'accepted', decided_at: decided, deleted_at: decided }],
          [
            merged,
            {
              fact: 'عنده سكر',
              sensitivity: 'sensitive',
              status: 'accepted',
              decided_at: decided,
              created_by: { kind: 'user', user_id: session.userId },
            },
          ],
          [into, { status: 'accepted', decided_at: decided }],
          [third, {}],
        ] as const
      ).map(([subject_id, change]) => ({
        id: newId(),
        tenant_id: A,
        user_id: session.userId,
        subject_type: 'person' as const,
        subject_id,
        fact: 'بيفضّل التواصل على الواتساب',
        source_item_id: task,
        created_by: { kind: 'pipeline' as const },
        ...change,
      })),
    ),
  );
  return { shop, kitchen, into, merged, third, task, note };
}

describe('people.merge on the server (T4.4-07)', () => {
  test('[F4.4-AC3] every reference points to the person that stays, and their names all route to them', async () => {
    const { shop, kitchen, into, merged, task } = await given();
    const namesOfMerged = await routing(merged);
    const namesOfInto = await routing(into);
    await run(mergePeople, { into, ids: [merged], patch: { display_name: 'حسن المخزن' } });

    // The aliases: every spelling of both routes to the one that stays, none to the one that went.
    expect(await routing(merged)).toEqual([]);
    expect(await routing(into)).toEqual([...new Set([...namesOfInto, ...namesOfMerged])].sort());
    // The old name of the one that stays keeps routing for good: a union, not a rename with 90 days.
    const [old] = await db.withTenant(session, (tx) =>
      tx
        .select()
        .from(entity_aliases)
        .where(and(eq(entity_aliases.entity_id, into), eq(entity_aliases.alias, 'حسن'))),
    );
    expect(old?.expires_at).toBeNull();
    // The scoped alias keeps its workspace.
    const [scoped] = await db.withTenant(session, (tx) =>
      tx.select().from(entity_aliases).where(eq(entity_aliases.alias, 'حسن بتاع المخزن')),
    );
    expect(scoped).toMatchObject({ entity_id: into, workspace_id: shop, source: 'user' });

    const rows = await rowsOf([into, merged]);
    const live = <Row extends { deleted_at: Date | null }>(list: Row[]) =>
      list.filter((row) => row.deleted_at === null);
    expect(
      live(rows.items)
        .map((row) => [row.item_id, row.person_id, row.role])
        .sort(),
    ).toEqual(
      [
        [task, into, 'requester'],
        [task, into, 'waiting_on'],
      ].sort(),
    );
    expect(
      live(rows.workspaces)
        .map((row) => [row.person_id, row.workspace_id, row.role_title])
        .sort(),
    ).toEqual(
      [
        [into, shop, 'أمين المخزن'],
        [into, kitchen, null],
      ].sort(),
    );
    const person = (id: string) => rows.people.find((row) => row.id === id);
    expect(person(merged)?.deleted_at).not.toBeNull();
    expect(person(into)).toMatchObject({
      display_name: 'حسن المخزن',
      last_interaction_at: new Date('2026-12-30T09:00:00.000Z'),
    });
    const [record] = await db.withTenant(session, (tx) =>
      tx.select().from(person_merges).where(eq(person_merges.into_id, into)),
    );
    expect(record).toMatchObject({ person_ids: [merged], undone_at: null });
  });

  test('[F4.4-AC3] one undo gives back every alias row with its id, every link and both people; the redo merges again', async () => {
    const { into, merged, third } = await given();
    const everyone = [into, merged, third];
    const before = await snapshot(everyone);
    const group = await run(mergePeople, {
      into,
      ids: [third, merged],
      patch: { display_name: 'الواد حسن', relationship: 'supplier' },
    });
    expect(await routing(third)).toEqual([]);

    const undone = await undo([group]);
    expect(await snapshot(everyone)).toEqual(before);

    // The redo, the undo of the undo, merges again; and its undo gives everything back once more.
    const redone = await undo(undone);
    expect(await routing(merged)).toEqual([]);
    expect(await routing(third)).toEqual([]);
    expect(await routing(into)).toEqual(
      expect.arrayContaining([...before.aliases.map((row) => row.alias_norm)].filter(Boolean)),
    );
    await undo(redone);
    expect(await snapshot(everyone)).toEqual(before);
  });

  test('undo and redo each as one group of several commands (runCommands) give the same rows back', async () => {
    const { into, merged, third } = await given();
    const everyone = [into, merged, third];
    const before = await snapshot(everyone);
    const group = await run(mergePeople, { into, ids: [third, merged] });
    const undone = await undoAsOneGroup(group);
    expect(await snapshot(everyone)).toEqual(before);
    const redone = await undoAsOneGroup(undone);
    expect(await routing(merged)).toEqual([]);
    expect(await routing(third)).toEqual([]);
    await undoAsOneGroup(redone);
    expect(await snapshot(everyone)).toEqual(before);
  });

  test('an alias purged by the retention before the undo comes back with its id', async () => {
    const { into, merged } = await given();
    // An old name of the one that goes, still in its 90 days: it moves, and the undo gives back its end.
    await run(updatePerson, { id: merged, patch: { name_alt: 'Hassan el Makhzan' } });
    const before = await snapshot([into, merged]);
    const group = await run(mergePeople, { into, ids: [merged] });
    const moved = before.aliases.find((row) => row.alias === 'Hassan el Makhzan');
    expect(moved).toBeDefined();
    // The retention purges an alias after its end (02 §9.4); here, one of those that moved.
    await db.withTenant(session, (tx) =>
      tx.delete(entity_aliases).where(eq(entity_aliases.id, moved?.id ?? '')),
    );
    await undo([group]);
    expect(await snapshot([into, merged])).toEqual(before);
  });

  test('an alias the owner adds to the person that stays after the merge outlives its undo', async () => {
    const { into, merged } = await given();
    const group = await run(mergePeople, { into, ids: [merged] });
    await run(addPersonAlias, { id: into, alias: 'أبو حسين' });
    await undo([group]);
    expect(await routing(into)).toContain('ابو حسين');
  });

  test('a merge and an edit of the person that goes, at once: the edit waits and then finds no person', async () => {
    const { into, merged } = await given();
    let release!: () => void;
    const open = new Promise<void>((resolve) => (release = resolve));
    let held!: () => void;
    const holding = new Promise<void>((resolve) => (held = resolve));
    const merge = db.withTenant(session, async (tx) => {
      await runIn(tx, mergePeople, { into, ids: [merged] });
      held();
      await open;
    });
    await holding;
    let finished = false;
    // Settled at once, so its refusal is never an unhandled rejection while the merge commits.
    const edit = run(updatePerson, { id: merged, patch: { notes: 'بيشتغل بالليل' } })
      .then(
        () => 'done' as const,
        (error: unknown) => error,
      )
      .finally(() => (finished = true));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(finished).toBe(false);
    release();
    await merge;
    expect(await edit).toMatchObject({ code: 'E_NOT_FOUND' });
  });

  test('an edit and a merge of the same person, at once: the merge waits, and the new name routes to the one that stays', async () => {
    const { into, merged } = await given();
    let release!: () => void;
    const open = new Promise<void>((resolve) => (release = resolve));
    let held!: () => void;
    const holding = new Promise<void>((resolve) => (held = resolve));
    const edit = db.withTenant(session, async (tx) => {
      await runIn(tx, updatePerson, { id: merged, patch: { display_name: 'حسونة' } });
      held();
      await open;
    });
    await holding;
    let finished = false;
    const merge = run(mergePeople, { into, ids: [merged] }).finally(() => (finished = true));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(finished).toBe(false);
    release();
    await Promise.all([edit, merge]);
    expect(await routing(into)).toContain('حسونه');
  });

  test('two merges of the same people in opposite directions, at once, do not deadlock: the second finds none', async () => {
    const { into, merged, shop } = await given();
    await run(linkPersonWorkspace, { person_id: into, workspace_id: shop, role_title: 'محاسب' });
    const results = await Promise.allSettled([
      run(mergePeople, { into, ids: [merged] }),
      run(mergePeople, { into: merged, ids: [into] }),
    ]);
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    const [failed] = results.filter((result) => result.status === 'rejected');
    expect(failed).toMatchObject({ reason: { code: 'E_NOT_FOUND' } });
  });

  test('a person of another tenant is not found, and nothing of either tenant changes', async () => {
    const { into, merged } = await given();
    const theirs = newId();
    await run(createPerson, { id: theirs, display_name: 'حسن' }, other);
    const mine = await snapshot([into, merged]);
    const theirAliases = await aliasRows([theirs], other);
    await expect(run(mergePeople, { into, ids: [theirs] })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['ids'],
    });
    await expect(run(mergePeople, { into: theirs, ids: [merged] })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['into'],
    });
    await expect(run(mergePeople, { into: merged, ids: [into] }, other)).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    });
    expect(await snapshot([into, merged])).toEqual(mine);
    expect(await aliasRows([theirs], other)).toEqual(theirAliases);
    // The record of a merge is the tenant's only: another tenant sees none of it.
    await run(mergePeople, { into, ids: [merged] });
    const seen = await db.withTenant(other, (tx) =>
      tx.select().from(person_merges).where(isNull(person_merges.undone_at)),
    );
    expect(seen).toEqual([]);
  });

  test('a person merged away cannot come back from "Recently deleted": the undo of the merge brings them back', async () => {
    const { into, merged } = await given();
    const group = await run(mergePeople, { into, ids: [merged] });
    await expect(run(restorePerson, { id: merged })).rejects.toMatchObject({
      code: 'E_PERSON_MERGED',
      fields: ['id'],
    });
    const [person] = await db.withTenant(session, (tx) =>
      tx.select().from(people).where(eq(people.id, merged)),
    );
    expect(person?.deleted_at).not.toBeNull();
    // Once the merge is undone, a delete and a restore of the same person are ordinary again.
    await undo([group]);
    await run(deletePerson, { id: merged });
    await expect(run(restorePerson, { id: merged })).resolves.toBeDefined();
  });

  test('the undo of a merge whose person that stayed was deleted since brings the other back, and no name of the deleted one routes', async () => {
    const { into, merged } = await given();
    const namesOfInto = await routing(into);
    const namesOfMerged = await routing(merged);
    const group = await run(mergePeople, { into, ids: [merged] });
    await run(deletePerson, { id: into });
    await undo([group]);
    expect(await routing(into)).toEqual([]);
    expect(await routing(merged)).toEqual(namesOfMerged);
    const [back] = await db.withTenant(session, (tx) =>
      tx.select().from(people).where(eq(people.id, merged)),
    );
    expect(back?.deleted_at).toBeNull();
    // Brought back from "Recently deleted", the person that stayed routes by their own names again.
    await run(restorePerson, { id: into });
    expect(await routing(into)).toEqual(namesOfInto);
  });

  test('with chosen fields, the undo of a merge whose person that stayed was deleted since still goes through', async () => {
    const { into, merged } = await given();
    const group = await run(mergePeople, {
      into,
      ids: [merged],
      patch: { display_name: 'حسن المخزن', notes: 'من التكرار' },
    });
    await run(deletePerson, { id: into });
    await undo([group]);
    const rows = await rowsOf([into, merged]);
    const person = (id: string) => rows.people.find((row) => row.id === id);
    // The deleted person keeps the fields of the merge; the other is back, with his links.
    expect(person(into)).toMatchObject({ display_name: 'حسن المخزن', notes: 'من التكرار' });
    expect(person(into)?.deleted_at).not.toBeNull();
    expect(person(merged)?.deleted_at).toBeNull();
    expect(
      rows.items.filter((row) => row.person_id === merged && row.deleted_at === null),
    ).toHaveLength(2);
    expect(await routing(into)).toEqual([]);
  });

  test('[F4.4-AC3] the facts about the people that go are about the one that stays, and the undo gives each back', async () => {
    const { into, merged, third } = await given();
    const before = await factRows([into, merged, third]);
    const ofMerged = before.filter((fact) => fact.subject_id === merged).map((fact) => fact.id);
    expect(ofMerged).toHaveLength(5);
    const group = await run(mergePeople, { into, ids: [merged] });
    const after = await factRows([into, merged, third]);
    expect(after.filter((fact) => fact.subject_id === merged)).toEqual([]);
    // Every one of them, whatever its status, sensitivity or deletion, with the same id and text.
    expect(
      after
        .filter((fact) => ofMerged.includes(fact.id))
        .map(({ subject_id, person_id }) => [subject_id, person_id]),
    ).toEqual(ofMerged.map(() => [into, into]));
    expect(after.filter((fact) => fact.subject_id === third)).toHaveLength(1);
    const [record] = await db.withTenant(session, (tx) =>
      tx.select().from(person_merges).where(eq(person_merges.into_id, into)),
    );
    expect(record?.facts.map((fact) => fact.id).sort()).toEqual([...ofMerged].sort());

    await undo([group]);
    expect(await factRows([into, merged, third])).toEqual(before);
    // No interaction came from moving links: the merge and its undo send no `people.interaction` of their own.
    expect(sent.some(({ data }) => (data as { person_id?: string }).person_id === into)).toBe(
      false,
    );
  });

  test('chained merges (A into B, then B into C): the older undo is refused until the newer one is undone, then both are exact', async () => {
    const { into, merged, third } = await given();
    const everyone = [into, merged, third];
    const before = await snapshot(everyone);
    const first = await run(mergePeople, { into, ids: [merged] });
    const second = await run(mergePeople, { into: third, ids: [into] });
    const chained = await snapshot(everyone);
    // Oldest first: refused as a whole, nothing of it written.
    await expect(undo([first])).rejects.toMatchObject({ code: 'E_PERSON_MERGED' });
    expect(await snapshot(everyone)).toEqual(chained);
    // Newest first, as the undo goes: each gives back what it changed, and the names of A route to A again.
    await undo([second]);
    await undo([first]);
    expect(await snapshot(everyone)).toEqual(before);
    expect((await routing(merged)).length).toBeGreaterThan(0);
  });

  test('chained merges undone newest first, in one undo of both groups, give everything back', async () => {
    const { into, merged, third } = await given();
    const everyone = [into, merged, third];
    const before = await snapshot(everyone);
    const first = await run(mergePeople, { into, ids: [merged] });
    const second = await run(mergePeople, { into: third, ids: [into] });
    // `undo` takes the last group first.
    await undo([first, second]);
    expect(await snapshot(everyone)).toEqual(before);
  });

  test('[F4.4-AC3] the undo a device sends step by step gives back everything the merge changed, fields and aliases too', async () => {
    const { into, merged, third } = await given();
    const everyone = [into, merged, third];
    const before = await snapshot(everyone);
    const group = await run(mergePeople, {
      into,
      ids: [merged],
      patch: { display_name: 'حسن المخزن', phone_e164: '+201012345678' },
    });
    expect(await undoStepByStep(group)).not.toContain('E_PERSON_MERGED');
    expect(await snapshot(everyone)).toEqual(before);
  });

  test('a device undo whose unmerge is refused (a later merge into the person that stayed) changes nothing at all', async () => {
    const { into, merged, third } = await given();
    const everyone = [into, merged, third];
    const before = await snapshot(everyone);
    const first = await run(mergePeople, {
      into,
      ids: [merged],
      patch: { display_name: 'حسن المخزن', phone_e164: '+201012345678' },
    });
    // Another device or the agent merges a third person into the same one meanwhile.
    const second = await run(mergePeople, { into, ids: [third] });
    const merged2 = await snapshot(everyone);
    const outcomes = await undoStepByStep(first);
    expect(outcomes[0]).toBe('E_PERSON_MERGED');
    // Every other step went through as no change: no field back, no link off, the other not back, no alias moved.
    expect(outcomes.slice(1).every((outcome) => outcome === 'ok')).toBe(true);
    expect(await snapshot(everyone)).toEqual(merged2);
    // Newest first, the undo goes through, and everything is as before both.
    await undo([second]);
    expect(await undoStepByStep(first)).not.toContain('E_PERSON_MERGED');
    expect(await snapshot(everyone)).toEqual(before);
  });

  test('[F4.4-AC3] a device undo of a merge of two people brings both back in one unmerge, and gives everything back', async () => {
    const { into, merged, third } = await given();
    const everyone = [into, merged, third];
    const before = await snapshot(everyone);
    const group = await run(mergePeople, {
      into,
      ids: [third, merged],
      patch: { display_name: 'حسن المخزن', phone_e164: '+201012345678' },
    });
    const outcomes = await undoStepByStep(group);
    expect(outcomes.every((outcome) => outcome === 'ok')).toBe(true);
    expect(await snapshot(everyone)).toEqual(before);
  });

  test('a device undo of a merge of two people, one of them erased since, changes nothing at all', async () => {
    const { into, merged, third } = await given();
    const group = await run(mergePeople, {
      into,
      ids: [third, merged],
      patch: { display_name: 'حسن المخزن', phone_e164: '+201012345678' },
    });
    await erase(third);
    const erased = await snapshot([into, merged]);
    const outcomes = await undoStepByStep(group);
    expect(outcomes[0]).toBe('E_NOT_FOUND');
    // No person back, no field of «حسن» back, no link off or back: every other step is no change, or refused when the
    // link it names went with the erased person.
    expect(outcomes.slice(1).every((outcome) => ['ok', 'E_NOT_FOUND'].includes(outcome))).toBe(
      true,
    );
    expect(await snapshot([into, merged])).toEqual(erased);
  });

  test('a device undo of a merge of two people whose person that stayed is erased since brings both back', async () => {
    const { into, merged, third } = await given();
    const group = await run(mergePeople, {
      into,
      ids: [third, merged],
      patch: { notes: 'بيشتغل بالليل' },
    });
    // The erase purges the record of the merge: the undo has no aliases to give back, and the people come back.
    await erase(into);
    const outcomes = await undoStepByStep(group);
    expect(outcomes[0]).toBe('ok');
    expect(outcomes.slice(1).every((outcome) => ['ok', 'E_NOT_FOUND'].includes(outcome))).toBe(
      true,
    );
    const { people: rows } = await rowsOf([merged, third]);
    expect(rows.map((row) => row.deleted_at)).toEqual([null, null]);
  });

  test('people.unmerge refuses others that did not go by the same merge, and writes nothing', async () => {
    const { into, merged, third } = await given();
    await run(mergePeople, { into, ids: [merged] });
    await run(deletePerson, { id: third });
    const state = await snapshot([into, merged, third]);
    await expect(run(unmergePerson, { id: merged, others: [third] })).rejects.toMatchObject({
      code: 'E_PERSON_MERGED',
    });
    expect(await snapshot([into, merged, third])).toEqual(state);
  });

  test('merge, undo and redo leave the last interaction of the person that stays at their real latest interaction', async () => {
    const { into, merged } = await given();
    const links = await db.withTenant(session, (tx) =>
      tx
        .select({ at: item_people.created_at })
        .from(item_people)
        .where(and(inArray(item_people.person_id, [into, merged]), isNull(item_people.deleted_at))),
    );
    const latest = new Date(Math.max(...links.map(({ at }) => at.getTime())));
    const group = await run(mergePeople, { into, ids: [merged] });
    // The link made for the person that stays keeps the moment the other one was put on the item.
    const made = await db.withTenant(session, (tx) =>
      tx
        .select({ at: item_people.created_at })
        .from(item_people)
        .where(and(eq(item_people.person_id, into), isNull(item_people.deleted_at))),
    );
    expect(made.every(({ at }) => at.getTime() <= latest.getTime())).toBe(true);
    const undone = await undo([group]);
    await undo(undone);
    // The job that the redo's relink sends for the person that stays.
    const far = new Date('2030-01-01T00:00:00.000Z');
    const touched = await db.withTenant(session, (tx) => touchLastInteraction(tx, into, far));
    expect(touched.lastInteractionAt).toEqual(latest);
  });
});
