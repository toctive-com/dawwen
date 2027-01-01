// SPDX-License-Identifier: AGPL-3.0-only
// `people.last_interaction_at` on Postgres (F3.6 Behavior 5, T3.6-04): the jobs that commands send in their transaction,
// and the update that the worker runs for each, forward only and the same under replay, in the tenant of the job.
import {
  type AnyCommand,
  completeTask,
  createItem,
  createWorkspace,
  deleteItem,
  mergeItems,
  removePersonItemLinks,
  setStatus,
  splitItem,
} from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createDatabase, type Database, type Transaction } from './database.js';
import { runPersonInteraction } from './interactions.js';
import { type Job, type JobQueue, PERSON_INTERACTION } from './jobs.js';
import { migrate } from './migrate.js';
import { runCommand } from './commands/run.js';
import { item_people, items, people, tenants, users } from './schema/index.js';

const [A, B] = [testId(1), testId(2)];
const session = { tenantId: A, userId: testId(11) };
const other = { tenantId: B, userId: testId(12) };
const actor = { kind: 'user' as const, user_id: session.userId };
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let count = 1000;
const newId = () => testId(count++);

/** What the commands sent; reset before each test. */
let sent: Job[] = [];
const jobs: JobQueue = {
  send: (_tx, job) => {
    sent.push(job);
    return Promise.resolve();
  },
};
const interactions = () =>
  sent.filter(({ name }) => name === PERSON_INTERACTION).map(({ data }) => data['person_id']);

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  for (const { tenantId, userId } of [session, other]) {
    await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [tenantId]);
    const all = drizzle(owner);
    await all.insert(tenants).values({ id: tenantId, name: 'x' });
    await all.insert(users).values({
      id: userId,
      tenant_id: tenantId,
      locale: 'ar',
      timezone: 'Africa/Cairo',
      email: 'a@example.com',
      display_name: 'x',
      role: 'owner',
    });
  }
  db = createDatabase(appUrl, { max: 4, onError: () => undefined });
}, 120_000);
afterAll(async () => {
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);
beforeEach(() => {
  sent = [];
});

const inTenant = <T>(work: (tx: Transaction) => Promise<T>) => db.withTenant(session, work);

/** `null`: no job queue, as a caller that did not wire one. */
const run = (command: AnyCommand, args: unknown, queue: JobQueue | null = jobs) =>
  inTenant((tx) =>
    runCommand(tx, command, args, {
      session,
      origin: { source: 'ui', actor, ref: { command_id: newId() } },
      now: new Date(),
      newId,
      jobs: queue ?? undefined,
    }),
  );

/** The worker's run of a job, at `now`. */
const touch = (personId: string, now = later(1), tenantId = A) =>
  runPersonInteraction(db, { tenant_id: tenantId, person_id: personId }, now);

const lastOf = async (personId: string): Promise<Date | null> => {
  const { rows } = await owner.query<{ at: Date | null }>(
    'SELECT last_interaction_at AS at FROM people WHERE id = $1',
    [personId],
  );
  return rows[0]?.at ?? null;
};

async function workspace(): Promise<string> {
  const id = newId();
  await run(createWorkspace, { id, name: `مكتب ${id}`, sort_key: 'a0' });
  return id;
}

async function person(): Promise<string> {
  const id = newId();
  await inTenant((tx) =>
    tx.insert(people).values({ id, tenant_id: A, display_name: 'حسن', created_by: actor }),
  );
  return id;
}

/** A note with the people on it, through `items.create`. */
async function note(place: string, personIds: string[]): Promise<string> {
  const id = newId();
  await run(createItem, {
    id,
    workspace_id: place,
    type: 'note',
    title: 'كلم حسن',
    person_ids: personIds,
  });
  return id;
}

/** An open task with a person on it, as the pipeline files one. */
async function task(place: string, personId: string): Promise<{ id: string; link: string }> {
  const [id, link] = [newId(), newId()];
  await inTenant(async (tx) => {
    await tx.insert(items).values({
      id,
      tenant_id: A,
      workspace_id: place,
      type: 'task',
      title: 'ابعت العرض',
      status: 'todo',
      sort_key: 'a0',
      created_by: actor,
      created_at: new Date('2026-01-01T00:00:00.000Z'),
    });
    await tx.insert(item_people).values({
      id: link,
      tenant_id: A,
      item_id: id,
      person_id: personId,
      role: 'requester',
      created_at: new Date('2026-01-01T00:00:00.000Z'),
    });
  });
  return { id, link };
}

describe('the commands send people.interaction in their transaction', () => {
  test('a note with two people sends one job per person, without a key', async () => {
    const place = await workspace();
    const [hassan, salwa] = [await person(), await person()];
    await note(place, [salwa, hassan]);
    expect(sent.filter(({ name }) => name === PERSON_INTERACTION)).toEqual(
      [hassan, salwa].sort().map((id) => ({
        name: PERSON_INTERACTION,
        data: { tenant_id: A, person_id: id },
      })),
    );
  });

  test('a note without people sends none, and needs no job queue', async () => {
    const place = await workspace();
    await expect(note(place, [])).resolves.toBeDefined();
    expect(interactions()).toEqual([]);
    await expect(
      run(createItem, { id: newId(), workspace_id: place, type: 'note', title: 'x' }, null),
    ).resolves.toBeDefined();
  });

  test('a command that adds an interaction fails without a job queue, and writes nothing', async () => {
    const place = await workspace();
    const hassan = await person();
    const id = newId();
    await expect(
      run(
        createItem,
        { id, workspace_id: place, type: 'note', title: 'x', person_ids: [hassan] },
        null,
      ),
    ).rejects.toThrow('job queue');
    const { rows } = await owner.query('SELECT id FROM items WHERE id = $1', [id]);
    expect(rows).toEqual([]);
  });

  test('completing a task sends a job for its people; reopening or removing a link does not', async () => {
    const place = await workspace();
    const hassan = await person();
    const { id, link } = await task(place, hassan);
    await run(completeTask, { id });
    expect(interactions()).toEqual([hassan]);
    sent = [];
    await run(setStatus, { id, status: 'todo' });
    await run(removePersonItemLinks, { link_ids: [link] });
    expect(interactions()).toEqual([]);
  });

  test('items.setStatus to done sends a job for its people; to another status it does not', async () => {
    const place = await workspace();
    const hassan = await person();
    const { id } = await task(place, hassan);
    await run(setStatus, { id, status: 'in_progress' });
    expect(interactions()).toEqual([]);
    await run(setStatus, { id, status: 'done' });
    expect(interactions()).toEqual([hassan]);
  });

  test('a split sends a job for the people it copies onto the new item', async () => {
    const place = await workspace();
    const hassan = await person();
    const id = await note(place, [hassan]);
    sent = [];
    await run(splitItem, { id, new_id: newId(), title: 'جزء' });
    expect(interactions()).toEqual([hassan]);
  });

  test('a merge sends a job for the people it moves onto the item that stays', async () => {
    const place = await workspace();
    const hassan = await person();
    const from = await note(place, [hassan]);
    const into = await note(place, []);
    sent = [];
    await run(mergeItems, { id: into, from: [from] });
    expect(interactions()).toEqual([hassan]);
  });

  test('completing an item without people sends none', async () => {
    const place = await workspace();
    const hassan = await person();
    const { id, link } = await task(place, hassan);
    await run(removePersonItemLinks, { link_ids: [link] });
    await run(completeTask, { id });
    expect(interactions()).toEqual([]);
  });
});

describe('the worker moves last_interaction_at', () => {
  test('[F3.6-AC4] to the moment the person was put on a new item', async () => {
    const place = await workspace();
    const hassan = await person();
    expect(await lastOf(hassan)).toBeNull();
    const before = new Date();
    await note(place, [hassan]);
    const result = await touch(hassan);
    expect(result.moved).toBe(true);
    const at = await lastOf(hassan);
    expect(at).toEqual(result.lastInteractionAt);
    expect(at?.getTime()).toBeGreaterThanOrEqual(before.getTime() - 1000);
  });

  test('to the moment a task with the person was completed', async () => {
    const place = await workspace();
    const hassan = await person();
    const { id } = await task(place, hassan);
    await touch(hassan);
    expect(await lastOf(hassan)).toEqual(new Date('2026-01-01T00:00:00.000Z'));
    const completed = '2026-06-01T10:00:00.000Z';
    await run(setStatus, { id, status: 'done', completed_at: completed });
    await touch(hassan);
    expect(await lastOf(hassan)).toEqual(new Date(completed));
  });

  test('a replay writes the same value and moves nothing', async () => {
    const place = await workspace();
    const hassan = await person();
    await note(place, [hassan]);
    const first = await touch(hassan);
    const again = await touch(hassan);
    expect(again).toEqual({ lastInteractionAt: first.lastInteractionAt, moved: false });
  });

  test('never backwards: an older interaction, a deleted item or a removed link leave it', async () => {
    const place = await workspace();
    const hassan = await person();
    const noteId = await note(place, [hassan]);
    const { lastInteractionAt: recent } = await touch(hassan);
    // An old completion arrives late, as an offline device's or the undo of a reopen.
    const { id } = await task(place, hassan);
    await run(setStatus, { id, status: 'done', completed_at: '2026-02-01T00:00:00.000Z' });
    expect(await touch(hassan)).toEqual({ lastInteractionAt: recent, moved: false });
    // The newest interaction goes away: the column keeps what happened.
    await run(deleteItem, { id: noteId });
    expect(await touch(hassan)).toEqual({ lastInteractionAt: recent, moved: false });
    expect(await lastOf(hassan)).toEqual(recent);
  });

  test('a value written meanwhile that is newer stays', async () => {
    const place = await workspace();
    const hassan = await person();
    await note(place, [hassan]);
    const newer = later(30);
    await owner.query('UPDATE people SET last_interaction_at = $2 WHERE id = $1', [hassan, newer]);
    expect(await touch(hassan)).toEqual({ lastInteractionAt: newer, moved: false });
  });

  test('capped at the run: a moment ahead of the clock never sets it in the future', async () => {
    const place = await workspace();
    const hassan = await person();
    const { id } = await task(place, hassan);
    await run(setStatus, { id, status: 'done', completed_at: '2099-01-01T00:00:00.000Z' });
    const now = new Date('2030-01-01T00:00:00.000Z');
    expect(await touch(hassan, now)).toEqual({ lastInteractionAt: now, moved: true });
  });

  test('a person without interactions, deleted or unknown is left alone', async () => {
    const place = await workspace();
    const [lonely, gone] = [await person(), await person()];
    expect(await touch(lonely)).toEqual({ lastInteractionAt: null, moved: false });
    await note(place, [gone]);
    await owner.query('UPDATE people SET deleted_at = now() WHERE id = $1', [gone]);
    expect(await touch(gone)).toEqual({ lastInteractionAt: null, moved: false });
    expect(await lastOf(gone)).toBeNull();
    expect(await touch(newId())).toEqual({ lastInteractionAt: null, moved: false });
  });

  test('in the tenant of the job only: another tenant cannot reach the person', async () => {
    const place = await workspace();
    const hassan = await person();
    await note(place, [hassan]);
    expect(await touch(hassan, later(1), B)).toEqual({ lastInteractionAt: null, moved: false });
    expect(await lastOf(hassan)).toBeNull();
    await db.withTenant(other, async (tx) => {
      expect(await tx.select().from(people).where(eq(people.id, hassan))).toEqual([]);
    });
  });
});
