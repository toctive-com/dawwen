// SPDX-License-Identifier: AGPL-3.0-only
// The Repo keeps `items.search_norm` (02-architecture §2.1 *Text search*, T3.5-01).
import {
  type AnyCommand,
  applyTag,
  deleteTag,
  deterministicId,
  createProject,
  mergeTag,
  moveProject,
  removeTag,
  queryKeys,
  updateTag,
} from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq, inArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createRepo } from './commands/repo.js';
import { runCommand } from './commands/run.js';
import { createDatabase, type Database, type Transaction } from './database.js';
import { migrate } from './migrate.js';
import { items, search_dirty, tags, tenants, users } from './schema/index.js';
import { MAX_REFRESH, refreshItemSearch, searchQuery, SWEEP } from './search.js';

const A = testId(1);
const session = { tenantId: A, userId: testId(11) };
const actor = { kind: 'user' as const, user_id: session.userId };
const WORKSPACE = testId(100);

let postgres: TestPostgres;
let db: Database;
let ownerUrl: string;
let count = 1000;
const newId = () => testId(count++);

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  ownerUrl = urls.ownerUrl;
  const { appUrl } = urls;
  await migrate(ownerUrl);
  const owner = drizzle(ownerUrl);
  await owner.insert(tenants).values({ id: A, name: 'x' });
  await owner.insert(users).values({
    id: session.userId,
    tenant_id: A,
    email: 'a@example.com',
    display_name: 'x',
    role: 'owner',
    locale: 'ar',
    timezone: 'Africa/Cairo',
  });
  await owner.$client.end();
  db = createDatabase(appUrl, { max: 3, onError: () => undefined });
  await withRepo((repo) =>
    repo.insert('workspaces', {
      id: WORKSPACE,
      name: 'المحل',
      kind: 'business',
      color: 'blue',
      icon: 'store',
      sort_key: 'a0',
    }),
  );
}, 120_000);
afterAll(async () => {
  await db.close();
  await postgres.stop();
}, CONTAINER_STOP_MS);

function withRepo<T>(work: (repo: ReturnType<typeof createRepo>, tx: Transaction) => Promise<T>) {
  return db.withTenant(session, (tx) => work(createRepo(tx, A, actor), tx));
}

const newItem = async (title: string, body = '') => {
  const id = newId();
  await withRepo((repo) =>
    repo.insert('items', {
      id,
      workspace_id: WORKSPACE,
      type: 'note',
      title,
      body,
      sort_key: 'a0',
    }),
  );
  return id;
};

/** Whether the item is found by every word of `search`, by any key. */
const finds = (id: string, search: string) =>
  withRepo(async (_, tx) => {
    const [row] = await tx
      .select({
        hit: sql<boolean>`${items.search_norm} @@ ${searchQuery(queryKeys(search), '&')}::tsquery`,
      })
      .from(items)
      .where(eq(items.id, id));
    return row?.hit;
  });

const updatedAt = (id: string) =>
  withRepo(async (_, tx) => {
    const [row] = await tx.select({ at: items.updated_at }).from(items).where(eq(items.id, id));
    return row?.at;
  });

describe('items.search_norm', () => {
  test('[T3.5-01] an item is indexed by its title and body when it is written, in every spelling', async () => {
    const id = await newItem('أدفع فاتورة الكهرباء', 'بتاعة المحل قبل يوم الخميس');
    expect(await finds(id, 'فاتوره الكهربا')).toBe(true);
    expect(await finds(id, 'فواتير الكهرباء')).toBe(true);
    expect(await finds(id, 'fatoret el kahraba')).toBe(true);
    expect(await finds(id, 'الخميس')).toBe(true);
    expect(await finds(id, 'الجمعة')).toBe(false);

    await withRepo((repo) => repo.update('items', id, { body: 'يوم الجمعة' }));
    expect(await finds(id, 'الجمعة')).toBe(true);
    expect(await finds(id, 'الخميس')).toBe(false);
    await withRepo((repo) => repo.update('items', id, { title: 'تجديد عقد الإيجار' }));
    expect(await finds(id, 'عقد الايجار الجمعة')).toBe(true);
    expect(await finds(id, 'فاتورة')).toBe(false);
  });

  test('a rewrite that does not change the words leaves the row and its updated_at alone', async () => {
    const id = await newItem('مراجعة الحسابات');
    const before = await updatedAt(id);
    // Each call is its own transaction, so a rewrite would have moved updated_at.
    await db.withTenant(session, (tx) => refreshItemSearch(tx, [id, id]));
    expect(await updatedAt(id)).toEqual(before);
  });

  test('the names of live tags and people are indexed, and follow renames and removals', async () => {
    const id = await newItem('مكالمة');
    const [tag, person] = [newId(), newId()];
    const [tagLink, personLink] = [newId(), newId()];
    await withRepo(async (repo) => {
      await repo.insert('tags', { id: tag, workspace_id: WORKSPACE, name: 'موردين' });
      await repo.insert('item_tags', { id: tagLink, item_id: id, tag_id: tag });
      await repo.insert('people', { id: person, display_name: 'أحمد حسان', name_alt: 'Ahmed' });
      await repo.insert('item_people', {
        id: personLink,
        item_id: id,
        person_id: person,
        role: 'mentioned',
      });
    });
    expect(await finds(id, 'مكالمة موردين')).toBe(true);
    expect(await finds(id, 'a7mad 7assan')).toBe(true);
    expect(await finds(id, 'ahmed')).toBe(true);

    await withRepo((repo) => repo.update('tags', tag, { name: 'عملاء' }));
    expect(await finds(id, 'عملاء')).toBe(true);
    expect(await finds(id, 'موردين')).toBe(false);
    await withRepo((repo) => repo.update('people', person, { display_name: 'محمود' }));
    expect(await finds(id, 'محمود')).toBe(true);
    expect(await finds(id, 'حسان')).toBe(false);

    const removed = '2026-12-20T00:00:00.000Z';
    await withRepo((repo) => repo.update('item_tags', tagLink, { deleted_at: removed }));
    expect(await finds(id, 'عملاء')).toBe(false);
    await withRepo((repo) => repo.update('item_tags', tagLink, { deleted_at: null }));
    expect(await finds(id, 'عملاء')).toBe(true);
    await withRepo((repo) => repo.update('tags', tag, { deleted_at: removed }));
    expect(await finds(id, 'عملاء')).toBe(false);
    await withRepo((repo) => repo.update('item_people', personLink, { deleted_at: removed }));
    expect(await finds(id, 'محمود')).toBe(false);
  });

  test('a body whose keys would pass the 1 MB of a tsvector is indexed in part, and the write goes through', async () => {
    const letters = [...'بتجحخدرزسشعغفقكلمن'];
    let state = 1;
    const next = () => (state = (state * 48_271) % 2_147_483_647);
    const body = Array.from({ length: 10_000 }, () =>
      Array.from({ length: 90 }, () => letters[next() % letters.length]).join(''),
    ).join(' ');
    const id = await newItem('دفتر طويل', body);
    expect(await finds(id, 'دفتر طويل')).toBe(true);
    expect(await finds(id, body.slice(0, 90))).toBe(true);
  });

  test('a refresh that waits for a concurrent writer of the item reads what it committed', async () => {
    const id = await newItem('مكالمة المورد');
    const [first, second] = [newId(), newId()];
    await withRepo(async (repo) => {
      await repo.insert('tags', { id: first, workspace_id: WORKSPACE, name: 'كراتين' });
      await repo.insert('tags', { id: second, workspace_id: WORKSPACE, name: 'شحن' });
      await repo.insert('item_tags', { id: newId(), item_id: id, tag_id: first });
    });
    const watcher = new pg.Client({ connectionString: ownerUrl });
    await watcher.connect();
    const waiting = async () => {
      for (;;) {
        const { rows } = await watcher.query<{ n: string }>(
          // pg_stat_activity hides the waits of other roles; pg_locks does not.
          'SELECT count(*) AS n FROM pg_locks WHERE NOT granted',
        );
        if (Number(rows[0]?.n) > 0) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    };
    try {
      let release = () => undefined as void;
      const released = new Promise<void>((resolve) => (release = resolve));
      let locked = () => undefined as void;
      const isLocked = new Promise<void>((resolve) => (locked = resolve));
      // Tx2 locks the item, as a command does before it links a tag, and links the second tag once Tx1 waits.
      const tx2 = withRepo(async (repo, tx) => {
        await tx.select({ id: items.id }).from(items).where(eq(items.id, id)).for('update');
        locked();
        await released;
        await repo.insert('item_tags', { id: newId(), item_id: id, tag_id: second });
      });
      await isLocked;
      // Tx1 renames the first tag: its refresh of the item waits for Tx2.
      const tx1 = withRepo((repo) => repo.update('tags', first, { name: 'كرتون' }));
      await waiting();
      release();
      await Promise.all([tx1, tx2]);
    } finally {
      await watcher.end();
    }
    expect(await finds(id, 'كرتون')).toBe(true);
    expect(await finds(id, 'شحن')).toBe(true);
  });

  test('no command writes the index itself', async () => {
    const id = newId();
    await expect(
      withRepo((repo) =>
        repo.insert('items', {
          id,
          workspace_id: WORKSPACE,
          type: 'note',
          title: 'x',
          sort_key: 'a0',
          search_norm: "'x':1A",
        }),
      ),
    ).rejects.toThrow('The Repo fills items.search_norm');
  });
});

/** Resolves once a session of the database waits for a lock. `pg_stat_activity` hides the waits of other roles. */
async function someoneWaits(): Promise<void> {
  const watcher = new pg.Client({ connectionString: ownerUrl });
  await watcher.connect();
  try {
    for (;;) {
      const { rows } = await watcher.query<{ n: string }>(
        'SELECT count(*) AS n FROM pg_locks WHERE NOT granted',
      );
      if (Number(rows[0]?.n) > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  } finally {
    await watcher.end();
  }
}

const origin = { source: 'ui' as const, actor: { ...actor, device_id: testId(31) } };
const command = (tx: Transaction, run: AnyCommand, args: unknown) =>
  runCommand(tx, run, args, { session, origin, now: new Date(), newId });

describe('the lock order of tags: tag, then item, then link', () => {
  /**
   * Tx1 holds `tag` (as a command on it does first), then runs `first`, whose refresh locks the tag's items. Tx2 runs
   * `tags.apply` on an item of the tag meanwhile. With the item locked before the tag, the two would deadlock (40P01).
   */
  async function race(tag: string, first: (tx: Transaction) => Promise<unknown>, apply: unknown) {
    let release = () => undefined as void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let held = () => undefined as void;
    const isHeld = new Promise<void>((resolve) => (held = resolve));
    const tx1 = db.withTenant(session, async (tx) => {
      await tx.select({ id: tags.id }).from(tags).where(eq(tags.id, tag)).for('update');
      held();
      await released;
      await first(tx);
    });
    await isHeld;
    const tx2 = db.withTenant(session, (tx) => command(tx, applyTag, apply));
    await someoneWaits();
    release();
    return Promise.allSettled([tx1, tx2]);
  }

  const tagged = async (title: string, ...names: string[]) => {
    const item = await newItem(title);
    const ids = names.map(() => newId());
    await withRepo(async (repo) => {
      for (const [i, name] of names.entries()) {
        await repo.insert('tags', { id: ids[i] ?? '', workspace_id: WORKSPACE, name });
      }
      const tag = ids[0] ?? '';
      // The id of the link, as `tags.apply` makes it.
      await repo.insert('item_tags', {
        id: deterministicId(A, 'item_tags', item, tag),
        item_id: item,
        tag_id: tag,
      });
    });
    return { item, ids };
  };

  test('[T3.5-01] a rename and a repeated apply of the tag wait for each other', async () => {
    const { item, ids } = await tagged('فاتورة الشهر', 'كهرباء');
    const [tag = ''] = ids;
    const [rename, apply] = await race(
      tag,
      (tx) => command(tx, updateTag, { id: tag, patch: { name: 'نور' } }),
      { item_id: item, tag_id: tag },
    );
    expect(rename.status).toBe('fulfilled');
    expect(apply.status).toBe('fulfilled');
    expect(await finds(item, 'نور')).toBe(true);
  });

  test('a delete and an apply of the tag wait for each other: the apply then finds no tag', async () => {
    const { item, ids } = await tagged('جرد المخزن', 'بضاعة');
    const [tag = ''] = ids;
    const [remove, apply] = await race(tag, (tx) => command(tx, deleteTag, { id: tag }), {
      item_id: item,
      tag_id: tag,
    });
    expect(remove.status).toBe('fulfilled');
    expect(apply.status === 'rejected' && (apply.reason as { code?: string }).code).toBe(
      'E_NOT_FOUND',
    );
    expect(await finds(item, 'بضاعة')).toBe(false);
  });

  test('a merge into a tag and an apply of that tag wait for each other', async () => {
    const { item, ids } = await tagged('مكالمة التاجر', 'موردين', 'تجار');
    const [merged = '', kept = ''] = ids;
    const [merge, apply] = await race(
      kept,
      (tx) => command(tx, mergeTag, { id: merged, into: kept }),
      { item_id: item, tag_id: kept },
    );
    expect(merge.status).toBe('fulfilled');
    expect(apply.status).toBe('fulfilled');
    expect(await finds(item, 'تجار')).toBe(true);
    expect(await finds(item, 'موردين')).toBe(false);
  });
});

describe('the index follows a commit, outside the locks of the command', () => {
  test('[T3.5-01] a write marks its items, and their index is rewritten once it commits', async () => {
    const id = await newItem('ورق تغليف');
    const inside = await withRepo(async (repo, tx) => {
      await repo.update('items', id, { title: 'ورق كرافت' });
      const [row] = await tx
        .select({ hit: sql<boolean>`${items.search_norm} @@ 'كرافت'::tsquery` })
        .from(items)
        .where(eq(items.id, id));
      const marks = await tx.select().from(search_dirty).where(eq(search_dirty.item_id, id));
      return { hit: row?.hit, marks: marks.length };
    });
    // Inside the command the index is still the old one, and the item is marked.
    expect(inside).toEqual({ hit: false, marks: 1 });
    expect(await finds(id, 'كرافت')).toBe(true);
    const left = await withRepo((_, tx) =>
      tx.select().from(search_dirty).where(eq(search_dirty.item_id, id)),
    );
    expect(left).toEqual([]);
  });

  test('a mark that a crash left is taken on by the next rewrite in the tenant', async () => {
    const forgotten = await newItem('مفتاح');
    // A write whose rewrite never ran: the text changed and the mark stayed.
    await db.withTenant(session, async (tx) => {
      await tx.update(items).set({ title: 'مفتاح العربية' }).where(eq(items.id, forgotten));
      await tx.insert(search_dirty).values({ tenant_id: A, item_id: forgotten });
    });
    expect(await finds(forgotten, 'العربية')).toBe(false);
    await newItem('أي حاجة');
    expect(await finds(forgotten, 'العربية')).toBe(true);
  });

  test('[T3.5-01] a commit rewrites at most MAX_REFRESH of its items and leaves the rest marked', async () => {
    const marksOf = (ids: readonly string[]) =>
      withRepo(async (_, tx) => {
        const rows = await tx
          .selectDistinct({ id: search_dirty.item_id })
          .from(search_dirty)
          .where(inArray(search_dirty.item_id, [...ids]));
        return rows.length;
      });
    const count = MAX_REFRESH + SWEEP + 5;
    const ids = Array.from({ length: count }, newId);
    await withRepo(async (repo) => {
      for (const id of ids) {
        await repo.insert('items', {
          id,
          workspace_id: WORKSPACE,
          type: 'note',
          title: 'كرتونة',
          sort_key: 'a0',
        });
      }
    });
    // Its own items up to the cap, and the oldest marks besides them, which may be more of its own.
    const left = await marksOf(ids);
    expect(left).toBeGreaterThanOrEqual(count - MAX_REFRESH - SWEEP);
    expect(left).toBeLessThanOrEqual(count - MAX_REFRESH);
    const found = await Promise.all(ids.map((id) => finds(id, 'كرتونة')));
    expect(found.filter(Boolean)).toHaveLength(count - left);
    // Later commits in the tenant take on SWEEP of the marks each, oldest first, until none is left.
    for (let commit = 0; commit < Math.ceil(left / SWEEP); commit += 1) await newItem('أي حاجة');
    expect(await marksOf(ids)).toBe(0);
    for (const id of ids) expect(await finds(id, 'كرتونة')).toBe(true);
  });

  /** Holds the link, as `tags.remove` does first, then removes the tag while `tags.apply` of the same link runs. */
  test('[T3.5-01] tags.remove and tags.apply of one link wait for each other', async () => {
    const item = await newItem('علبة');
    const tag = newId();
    const link = deterministicId(A, 'item_tags', item, tag);
    await withRepo(async (repo) => {
      await repo.insert('tags', { id: tag, workspace_id: WORKSPACE, name: 'هدايا' });
      await repo.insert('item_tags', { id: link, item_id: item, tag_id: tag });
    });
    let release = () => undefined as void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let held = () => undefined as void;
    const isHeld = new Promise<void>((resolve) => (held = resolve));
    const remove = db.withTenant(session, async (tx) => {
      await tx.execute(sql`SELECT id FROM item_tags WHERE id = ${link} FOR UPDATE`);
      held();
      await released;
      await command(tx, removeTag, { item_id: item, tag_id: tag });
    });
    await isHeld;
    // tags.apply locks the tag, then the item, and waits for the link.
    const apply = db.withTenant(session, (tx) =>
      command(tx, applyTag, { item_id: item, tag_id: tag }),
    );
    await someoneWaits();
    release();
    const outcomes = await Promise.allSettled([remove, apply]);
    expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
    // The apply came last: the tag is on the item again, and its index says so.
    expect(await finds(item, 'هدايا')).toBe(true);
  });

  const OTHER = testId(101);
  let otherReady: Promise<unknown> | undefined;
  /** A project of two items with a tag of its workspace on both, and a workspace to move it to. */
  async function projectWithTag(...names: string[]) {
    otherReady ??= withRepo((repo) =>
      repo.insert('workspaces', {
        id: OTHER,
        name: 'البيت',
        kind: 'personal',
        color: 'green',
        icon: 'user',
        sort_key: 'a1',
      }),
    );
    await otherReady;
    const project = newId();
    await db.withTenant(session, (tx) =>
      command(tx, createProject, {
        id: project,
        workspace_id: WORKSPACE,
        name: `مشروع ${project.slice(-4)}`,
        sort_key: 'a0',
      }),
    );
    const itemIds = [newId(), newId()];
    const tagIds = names.map(() => newId());
    await withRepo(async (repo) => {
      for (const id of itemIds) {
        await repo.insert('items', {
          id,
          workspace_id: WORKSPACE,
          project_id: project,
          type: 'note',
          title: 'بند',
          sort_key: 'a0',
        });
      }
      for (const [i, name] of names.entries()) {
        const tag = tagIds[i] ?? '';
        await repo.insert('tags', {
          id: tag,
          workspace_id: WORKSPACE,
          name: `${name} ${tag.slice(-4)}`,
        });
      }
      // Every item gets the first tag, linked in the reverse order of the items.
      for (const id of [...itemIds].reverse()) {
        const tag = tagIds[0] ?? '';
        await repo.insert('item_tags', {
          id: deterministicId(A, 'item_tags', id, tag),
          item_id: id,
          tag_id: tag,
        });
      }
    });
    return { project, itemIds, tagIds };
  }

  const linked = (item: string, tag: string) =>
    withRepo(async (_, tx) => {
      const rows = await tx.execute(
        sql`SELECT 1 FROM item_tags WHERE item_id = ${item} AND tag_id = ${tag} AND deleted_at IS NULL`,
      );
      return rows.rows.length > 0;
    });
  const tagName = (tag: string) =>
    withRepo(async (_, tx) => {
      const [row] = await tx.select({ name: tags.name }).from(tags).where(eq(tags.id, tag));
      return row?.name ?? '';
    });

  const workspaceOf = (item: string) =>
    withRepo(async (_, tx) => {
      const [row] = await tx
        .select({ workspace: items.workspace_id })
        .from(items)
        .where(eq(items.id, item));
      return row?.workspace;
    });
  /** The live tags on the item that belong to another workspace than the item's: none, ever (F4.2 Behavior 5). */
  const foreignTagsOn = (item: string) =>
    withRepo(async (_, tx) => {
      const rows = await tx.execute<{ tag_id: string }>(
        sql`SELECT l.tag_id FROM item_tags l
          JOIN tags t ON t.tenant_id = l.tenant_id AND t.id = l.tag_id
          JOIN items i ON i.tenant_id = l.tenant_id AND i.id = l.item_id
          WHERE l.item_id = ${item} AND l.deleted_at IS NULL
            AND t.workspace_id IS NOT NULL AND t.workspace_id <> i.workspace_id`,
      );
      return rows.rows.map((row) => row.tag_id);
    });

  const deadlocked = (outcomes: PromiseSettledResult<unknown>[]) =>
    outcomes.filter(
      (outcome) =>
        outcome.status === 'rejected' &&
        /40P01|deadlock/u.test(`${String(outcome.reason)} ${JSON.stringify(outcome.reason)}`),
    );

  test('[T3.5-01] tags.delete and project.move of the items of the tag never deadlock', async () => {
    for (let round = 0; round < 15; round += 1) {
      const { project, itemIds, tagIds } = await projectWithTag('بضاعة');
      const [tag = ''] = tagIds;
      const outcomes = await Promise.allSettled([
        db.withTenant(session, (tx) => command(tx, deleteTag, { id: tag })),
        db.withTenant(session, (tx) =>
          command(tx, moveProject, { id: project, workspace_id: OTHER }),
        ),
      ]);
      expect(deadlocked(outcomes)).toEqual([]);
      expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
      for (const item of itemIds) {
        expect(await foreignTagsOn(item)).toEqual([]);
        expect(await linked(item, tag)).toBe(false);
        expect(await finds(item, 'بضاعة')).toBe(false);
      }
    }
  });

  test('[T3.5-01] tags.merge and project.move of the items of the tag never deadlock', async () => {
    for (let round = 0; round < 15; round += 1) {
      const { project, itemIds, tagIds } = await projectWithTag('موردين', 'تجار');
      const [merged = '', kept = ''] = tagIds;
      const outcomes = await Promise.allSettled([
        db.withTenant(session, (tx) => command(tx, mergeTag, { id: merged, into: kept })),
        db.withTenant(session, (tx) =>
          command(tx, moveProject, { id: project, workspace_id: OTHER }),
        ),
      ]);
      expect(deadlocked(outcomes)).toEqual([]);
      expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
      for (const item of itemIds) {
        // Whatever came first, the moved item keeps no tag of the workspace it left (F4.2 Behavior 5)…
        expect(await workspaceOf(item)).toBe(OTHER);
        expect(await foreignTagsOn(item)).toEqual([]);
        // …and the index says what the links say once both have committed.
        for (const tag of tagIds) {
          expect(await finds(item, await tagName(tag))).toBe(await linked(item, tag));
        }
      }
    }
  });

  /**
   * Tx1 runs `first` and holds its locks until `second`, in Tx2, waits for one of them: so `second` reads before Tx1
   * commits and writes after it.
   */
  async function whileHeld(
    first: (tx: Transaction) => Promise<unknown>,
    second: (tx: Transaction) => Promise<unknown>,
  ) {
    let release = () => undefined as void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let held = () => undefined as void;
    const isHeld = new Promise<void>((resolve) => (held = resolve));
    const tx1 = db.withTenant(session, async (tx) => {
      await first(tx);
      held();
      await released;
    });
    await isHeld;
    const tx2 = db.withTenant(session, second);
    await someoneWaits();
    release();
    return Promise.allSettled([tx1, tx2]);
  }

  const move = (project: string) => (tx: Transaction) =>
    command(tx, moveProject, { id: project, workspace_id: OTHER });

  test('[T4.2-03] a tag applied while the project moves is taken off its item with the others', async () => {
    const { project, itemIds, tagIds } = await projectWithTag('بضاعة', 'هدايا');
    const [item = '', other = ''] = itemIds;
    const [, added = ''] = tagIds;
    // tags.apply locks the tag, then the item, and links them; the move reads the links of the item meanwhile.
    const outcomes = await whileHeld(
      (tx) => command(tx, applyTag, { item_id: item, tag_id: added }),
      move(project),
    );
    expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
    for (const id of [item, other]) {
      expect(await workspaceOf(id)).toBe(OTHER);
      expect(await foreignTagsOn(id)).toEqual([]);
    }
    expect(await linked(item, added)).toBe(false);
    expect(await finds(item, await tagName(added))).toBe(false);
  });

  test('[T4.2-03] a tag applied after the project moved finds an item of another workspace', async () => {
    const { project, itemIds, tagIds } = await projectWithTag('بضاعة', 'هدايا');
    const [item = ''] = itemIds;
    const [, added = ''] = tagIds;
    const [moved, apply] = await whileHeld(move(project), (tx) =>
      command(tx, applyTag, { item_id: item, tag_id: added }),
    );
    expect(moved.status).toBe('fulfilled');
    expect(apply.status === 'rejected' && (apply.reason as { code?: string }).code).toBe(
      'E_NOT_FOUND',
    );
    expect(await foreignTagsOn(item)).toEqual([]);
  });

  test('[T4.2-03] a merge of the tags of the items while the project moves leaves them no old tag', async () => {
    const { project, itemIds, tagIds } = await projectWithTag('موردين', 'تجار');
    const [merged = '', kept = ''] = tagIds;
    // The merge links the items to `kept` and holds them; the move then waits and must find those links.
    const outcomes = await whileHeld(
      (tx) => command(tx, mergeTag, { id: merged, into: kept }),
      move(project),
    );
    expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
    for (const item of itemIds) {
      expect(await workspaceOf(item)).toBe(OTHER);
      expect(await foreignTagsOn(item)).toEqual([]);
      expect(await finds(item, await tagName(kept))).toBe(false);
    }
  });

  test('[T4.2-03] a merge after the move read the links does not put the merged tag back on the items', async () => {
    const { project, itemIds, tagIds } = await projectWithTag('موردين', 'تجار');
    const [merged = '', kept = ''] = tagIds;
    // The merge reads the links before the move commits, and writes after it took them off.
    const outcomes = await whileHeld(move(project), (tx) =>
      command(tx, mergeTag, { id: merged, into: kept }),
    );
    expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
    for (const item of itemIds) {
      expect(await foreignTagsOn(item)).toEqual([]);
      expect(await linked(item, kept)).toBe(false);
    }
  });
});
