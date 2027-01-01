// SPDX-License-Identifier: AGPL-3.0-only
// The constraints of projects, tags and items (02-architecture §2.3, §2.4, E4 F4.2, T4.2-01). A device checks the same
// through DEVICE_ROWS (packages/core items.test.ts).
import { ITEM_TITLE_MAX, PLACE_NAME_MAX } from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { migrate } from '../migrate.js';
import {
  item_field_locks,
  item_occurrence_overrides,
  item_people,
  item_postponements,
  item_tags,
  items,
  people,
  project_groups,
  projects,
  tags,
  tenants,
  workspaces,
} from './index.js';

const [A, B] = [testId(1), testId(2)] as const;
/** Two workspaces of A, and one of B. */
const [SHOP, KITCHEN, OTHER] = [testId(10), testId(11), testId(12)] as const;
const created_by = { kind: 'system' } as const;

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
  await db.insert(tenants).values([
    { id: A, name: 'A' },
    { id: B, name: 'B' },
  ]);
  const workspace = { kind: 'business', sort_key: 'a0', created_by } as const;
  await db.insert(workspaces).values([
    { ...workspace, id: SHOP, tenant_id: A, name: 'المحل', name_norm: 'المحل' },
    { ...workspace, id: KITCHEN, tenant_id: A, name: 'المطبخ', name_norm: 'المطبخ' },
    { ...workspace, id: OTHER, tenant_id: B, name: 'المحل', name_norm: 'المحل' },
  ]);
}, 120_000);
afterAll(async () => {
  await client.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

/** Drizzle wraps the database's error, which names the violated constraint. */
const violates = async (query: PromiseLike<unknown>, constraint: string) => {
  const error = await Promise.resolve(query).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect((error as Error | undefined)?.cause, constraint).toMatchObject({ constraint });
};

let next = 100;
/** A fresh id for each row of the tests. */
const fresh = () => testId(next++);

const task = (): typeof items.$inferInsert => ({
  id: fresh(),
  tenant_id: A,
  workspace_id: SHOP,
  type: 'task',
  status: 'todo',
  title: 'كلم المحاسب',
  sort_key: 'a0',
  created_by,
});

test('[F4.2] tasks and follow-ups have a status, and the other types none', async () => {
  for (const type of ['task', 'follow_up'] as const) {
    await violates(
      db.insert(items).values({ ...task(), type, status: null }),
      'items_status_check',
    );
    await db.insert(items).values({ ...task(), type, status: 'inbox' });
  }
  for (const type of ['note', 'idea', 'event', 'decision'] as const) {
    await violates(
      db.insert(items).values({ ...task(), type, status: 'todo' }),
      'items_status_check',
    );
    await db.insert(items).values({ ...task(), type, status: null });
  }
  // A task cannot become a note and keep its status.
  const { id } = task();
  await db.insert(items).values({ ...task(), id });
  await violates(
    db.update(items).set({ type: 'note' }).where(eq(items.id, id)),
    'items_status_check',
  );
});

test('[F4.2] priority is 1 to 4 as given, or unset', async () => {
  for (const priority of [0, 5, -1]) {
    await violates(db.insert(items).values({ ...task(), priority }), 'items_priority_check');
  }
  for (const priority of [1, 2, 3, 4, null]) {
    await db.insert(items).values({ ...task(), priority });
  }
  // Notes, events and decisions can be urgent too: priority does not depend on the type.
  await db.insert(items).values({ ...task(), type: 'note', status: null, priority: 1 });
});

test('[F4.2] only a done item has a completion time', async () => {
  const completed_at = new Date('2026-12-29T10:00:00Z');
  await violates(
    db.insert(items).values({ ...task(), status: 'todo', completed_at }),
    'items_completed_at_check',
  );
  const { id } = task();
  await db.insert(items).values({ ...task(), id, status: 'done', completed_at });
  // Reopening clears it in the same write (AC 1).
  await violates(
    db.update(items).set({ status: 'todo' }).where(eq(items.id, id)),
    'items_completed_at_check',
  );
  await db.update(items).set({ status: 'todo', completed_at: null }).where(eq(items.id, id));
});

test('an item has a title, a due date with its precision, and an event ends after it starts', async () => {
  for (const title of ['', 'ك'.repeat(ITEM_TITLE_MAX + 1)]) {
    await violates(db.insert(items).values({ ...task(), title }), 'items_title_check');
  }
  await violates(db.insert(items).values({ ...task(), due_date: '2027-01-01' }), 'items_due_check');
  await violates(db.insert(items).values({ ...task(), due_precision: 'week' }), 'items_due_check');
  await db.insert(items).values({ ...task(), due_date: '2027-01-01', due_precision: 'week' });
  await db
    .insert(items)
    .values({ ...task(), due_at: new Date('2027-01-01T09:00:00Z'), due_precision: 'exact' });
  const event = { ...task(), type: 'event', status: null } as const;
  await violates(
    db.insert(items).values({
      ...event,
      start_at: new Date('2027-01-01T10:00:00Z'),
      end_at: new Date('2027-01-01T09:00:00Z'),
    }),
    'items_span_check',
  );
  await violates(db.insert(items).values({ ...task(), estimate_min: 0 }), 'items_numbers_check');
  await violates(db.insert(items).values({ ...task(), confidence: 1.5 }), 'items_numbers_check');
  await violates(db.insert(items).values({ ...task(), lang: 'fr' }), 'items_lang_check');
  await violates(
    db.insert(items).values({ ...task(), tainted_fields: ['priority'] }),
    'items_tainted_fields_check',
  );
  const [row] = await db
    .insert(items)
    .values({ ...task(), lang: 'ar-EG', tainted_fields: ['title', 'body'] })
    .returning();
  expect(row).toMatchObject({
    body: '',
    filing_state: 'manual',
    provenance: 'user',
    postponed_count: 0,
    all_day: false,
  });
});

test('an item points to a parent, a project and a workspace of its tenant only', async () => {
  const parent = task();
  await db.insert(items).values(parent);
  await db.insert(items).values({ ...task(), parent_item_id: parent.id });
  const own = task();
  await violates(db.insert(items).values({ ...own, parent_item_id: own.id }), 'items_parent_check');
  await violates(
    db
      .insert(items)
      .values({ ...task(), tenant_id: B, workspace_id: OTHER, parent_item_id: parent.id }),
    'items_parent_fk',
  );
  await violates(db.insert(items).values({ ...task(), workspace_id: OTHER }), 'items_workspace_fk');
  const project = fresh();
  await db.insert(projects).values({
    id: project,
    tenant_id: A,
    workspace_id: SHOP,
    name: 'افتتاح فرع التجمع',
    sort_key: 'a0',
    created_by,
  });
  await violates(
    db.insert(items).values({ ...task(), tenant_id: B, workspace_id: OTHER, project_id: project }),
    'items_project_fk',
  );
});

test('[F4.2] a project is in the workspace of its group, has a name, and ends after it starts', async () => {
  const group = fresh();
  const place = { tenant_id: A, sort_key: 'a0', created_by } as const;
  await db
    .insert(project_groups)
    .values({ ...place, id: group, workspace_id: SHOP, name: 'الفروع' });
  await violates(
    db.insert(project_groups).values({ ...place, id: fresh(), workspace_id: SHOP, name: '' }),
    'project_groups_name_check',
  );
  const project = { ...place, workspace_id: SHOP, group_id: group, name: 'فرع التجمع' } as const;
  const id = fresh();
  const [row] = await db
    .insert(projects)
    .values({ ...project, id })
    .returning();
  expect(row?.status).toBe('active');
  // Moving a project to another workspace leaves its group in the same write (Behavior 2).
  await violates(
    db.update(projects).set({ workspace_id: KITCHEN }).where(eq(projects.id, id)),
    'projects_group_fk',
  );
  await db
    .update(projects)
    .set({ workspace_id: KITCHEN, group_id: null })
    .where(eq(projects.id, id));
  await violates(
    db.insert(projects).values({ ...project, id: fresh(), name: 'ف'.repeat(PLACE_NAME_MAX + 1) }),
    'projects_name_check',
  );
  await violates(
    db
      .insert(projects)
      .values({ ...project, id: fresh(), start_date: '2027-02-01', target_date: '2027-01-01' }),
    'projects_dates_check',
  );
});

test('[F4.2] a tag name is unique in its workspace or among the tenant-wide tags, after the fold', async () => {
  const tag = (workspace_id: string | null, name = 'موردين') => ({
    id: fresh(),
    tenant_id: A,
    workspace_id,
    name,
    name_norm: name,
    created_by,
  });
  const wide = tag(null);
  await db.insert(tags).values(wide);
  await violates(db.insert(tags).values(tag(null)), 'tags_tenant_id_name_key');
  // The same name in a workspace and in another one is another tag (edge case: the filter shows the badge).
  await db.insert(tags).values([tag(SHOP), tag(KITCHEN)]);
  await violates(db.insert(tags).values(tag(SHOP)), 'tags_tenant_id_workspace_id_name_key');
  await violates(db.insert(tags).values(tag(OTHER)), 'tags_workspace_fk');
  // A deleted tag frees its name.
  await db.update(tags).set({ deleted_at: new Date() }).where(eq(tags.id, wide.id));
  await db.insert(tags).values(tag(null));
  await violates(db.insert(tags).values(tag(null, '')), 'tags_name_check');
});

test('[§2.3] a link of an item is one row per natural key, also after removal', async () => {
  const item = task();
  await db.insert(items).values(item);
  const tagId = fresh();
  await db
    .insert(tags)
    .values({ id: tagId, tenant_id: A, name: 'ضرايب', name_norm: 'ضرايب', created_by });
  const link = { tenant_id: A, item_id: item.id, tag_id: tagId } as const;
  const id = fresh();
  await db.insert(item_tags).values({ ...link, id });
  await db.update(item_tags).set({ deleted_at: new Date() }).where(eq(item_tags.id, id));
  await violates(
    db.insert(item_tags).values({ ...link, id: fresh() }),
    'item_tags_tenant_id_item_id_tag_id_key',
  );
  await violates(
    db.insert(item_tags).values({ ...link, id: fresh(), tenant_id: B }),
    'item_tags_item_fk',
  );

  const person = fresh();
  await db.insert(people).values({ id: person, tenant_id: A, display_name: 'حسن', created_by });
  const role = { tenant_id: A, item_id: item.id, person_id: person } as const;
  // One person in two roles is two rows; the same role twice is one.
  await db.insert(item_people).values([
    { ...role, id: fresh(), role: 'assignee' },
    { ...role, id: fresh(), role: 'mentioned' },
  ]);
  await violates(
    db.insert(item_people).values({ ...role, id: fresh(), role: 'assignee' }),
    'item_people_tenant_id_item_id_person_id_role_key',
  );
  await expect(
    client.query(
      `INSERT INTO item_people (id, tenant_id, item_id, person_id, role) VALUES ($1, $2, $3, $4, 'owner')`,
      [fresh(), A, item.id, person],
    ),
  ).rejects.toMatchObject({ code: '22P02' });

  const lock = { tenant_id: A, item_id: item.id, field: 'priority' } as const;
  const [locked] = await db
    .insert(item_field_locks)
    .values({ ...lock, id: fresh() })
    .returning();
  expect(locked).toMatchObject({ locked_by: 'user', unlocked_at: null });
  await violates(
    db.insert(item_field_locks).values({ ...lock, id: fresh() }),
    'item_field_locks_tenant_id_item_id_field_key',
  );
});

test('[§2.1] moving a postponement in or out of the window is no change of the row', async () => {
  const item = task();
  await db.insert(items).values(item);
  const id = fresh();
  const past = new Date('2020-01-01T00:00:00Z');
  await db.insert(item_postponements).values({
    id,
    tenant_id: A,
    item_id: item.id,
    from_date: '2026-12-29',
    to_date: '2026-12-30',
    source: 'close_day',
    updated_at: past,
  });
  const updatedAt = async () =>
    (
      await db
        .select({ at: item_postponements.updated_at })
        .from(item_postponements)
        .where(eq(item_postponements.id, id))
    )[0]?.at;
  await db
    .update(item_postponements)
    .set({ in_window: false })
    .where(eq(item_postponements.id, id));
  expect(await updatedAt()).toEqual(past);
  // The tombstone of an undo is a change (its values never change, migration 0030).
  await db.execute(sql`UPDATE item_postponements SET deleted_at = now() WHERE id = ${id}`);
  expect((await updatedAt())?.getTime()).toBeGreaterThan(past.getTime());
});

test('[F4.3] an occurrence points at a series of its tenant, has its key and no rule, and is one row per key; a split series continues one', async () => {
  const series = {
    ...task(),
    rrule: 'FREQ=DAILY',
    due_at: new Date('2027-01-03T07:00:00Z'),
    due_precision: 'exact' as const,
  };
  await db.insert(items).values(series);
  const at = new Date('2027-01-04T07:00:00Z');
  await db.insert(items).values({ ...task(), series_id: series.id, original_start: at });
  // Two rows for one occurrence: a device and the server made it with different ids.
  await violates(
    db.insert(items).values({ ...task(), series_id: series.id, original_start: at }),
    'items_tenant_id_series_id_original_start_key',
  );
  await violates(
    db.insert(items).values({ ...task(), series_id: series.id }),
    'items_occurrence_check',
  );
  await violates(
    db.insert(items).values({ ...task(), original_start: at }),
    'items_occurrence_check',
  );
  await violates(
    db.insert(items).values({ ...task(), original_start: at, original_date: '2027-01-04' }),
    'items_occurrence_check',
  );
  await violates(
    db.insert(items).values({
      ...task(),
      series_id: series.id,
      original_start: new Date('2027-01-05T07:00:00Z'),
      rrule: 'FREQ=DAILY',
    }),
    'items_occurrence_rule_check',
  );
  const own = task();
  await violates(
    db.insert(items).values({ ...own, series_id: own.id, original_start: at }),
    'items_series_check',
  );
  await violates(
    db.insert(items).values({
      ...task(),
      tenant_id: B,
      workspace_id: OTHER,
      series_id: series.id,
      original_start: at,
    }),
    'items_series_fk',
  );
  // A day occurrence is keyed by its day at 00:00 UTC, whatever the zone.
  await db.insert(items).values({
    ...task(),
    series_id: series.id,
    original_start: new Date('2027-01-06T00:00:00Z'),
    original_date: '2027-01-06',
  });
  await violates(
    db.insert(items).values({
      ...task(),
      series_id: series.id,
      original_start: new Date('2027-01-06T22:00:00Z'),
      original_date: '2027-01-07',
    }),
    'items_original_date_check',
  );
  // «دي والجاية»: a series continues a series of its tenant, never itself, and an occurrence continues none.
  await db.insert(items).values({ ...task(), rrule: 'FREQ=DAILY', split_from_id: series.id });
  const itself = task();
  await violates(
    db.insert(items).values({ ...itself, rrule: 'FREQ=DAILY', split_from_id: itself.id }),
    'items_split_from_check',
  );
  await violates(
    db.insert(items).values({
      ...task(),
      series_id: series.id,
      original_start: new Date('2027-01-08T07:00:00Z'),
      split_from_id: series.id,
    }),
    'items_split_from_check',
  );
  await violates(
    db.insert(items).values({
      ...task(),
      tenant_id: B,
      workspace_id: OTHER,
      rrule: 'FREQ=DAILY',
      split_from_id: series.id,
    }),
    'items_split_from_fk',
  );
});

test('[F4.3] an override is one row per occurrence of a series of its tenant, and moves forward only', async () => {
  const series = { ...task(), rrule: 'FREQ=WEEKLY;BYDAY=TU' };
  await db.insert(items).values(series);
  const original_start = new Date('2027-01-05T08:00:00Z');
  const override = { tenant_id: A, item_id: series.id, original_start };
  await db.insert(item_occurrence_overrides).values({ ...override, id: fresh(), cancelled: true });
  const [row] = await db
    .select()
    .from(item_occurrence_overrides)
    .where(eq(item_occurrence_overrides.item_id, series.id));
  expect(row).toMatchObject({ cancelled: true, fields: {}, deleted_at: null });
  await violates(
    db.insert(item_occurrence_overrides).values({ ...override, id: fresh() }),
    'item_occurrence_overrides_tenant_id_item_id_original_start_key',
  );
  const later = { ...override, original_start: new Date('2027-01-12T08:00:00Z') };
  await violates(
    db.insert(item_occurrence_overrides).values({
      ...later,
      id: fresh(),
      new_start_at: new Date('2027-01-12T10:00:00Z'),
      new_end_at: new Date('2027-01-12T09:00:00Z'),
    }),
    'item_occurrence_overrides_span_check',
  );
  await violates(
    db.execute(
      sql`INSERT INTO item_occurrence_overrides (id, tenant_id, item_id, original_start, fields) VALUES (${fresh()}, ${A}, ${series.id}, now(), '[]')`,
    ),
    'item_occurrence_overrides_fields_check',
  );
  await violates(
    db.insert(item_occurrence_overrides).values({ ...later, id: fresh(), tenant_id: B }),
    'item_occurrence_overrides_item_fk',
  );
  const other = { ...task(), tenant_id: B, workspace_id: OTHER };
  await db.insert(items).values(other);
  await violates(
    db
      .insert(item_occurrence_overrides)
      .values({ ...later, id: fresh(), materialized_item_id: other.id }),
    'item_occurrence_overrides_materialized_item_fk',
  );
});
