// SPDX-License-Identifier: AGPL-3.0-only
// The parity of the `ViewQuery` compiler (E4 F4.5 Behavior 1, T4.5-01): random queries over a 5k-item fixture give the
// same ordered ids and groups on Postgres (through `withTenant` and row-level security) and on PowerSync's SQLite of a
// device that holds what the sync rules send it.
import {
  filingStateSchema,
  itemEnergySchema,
  itemPersonRoleSchema,
  itemProvenanceSchema,
  itemStatusSchema,
  itemTypeSchema,
  hasStatus,
  type ViewContext,
  type ViewQueryInput,
  viewSortFieldSchema,
  viewGroupBySchema,
  VIEW_LIMIT_MAX,
} from '@dawwen/core';
import { createDatabase, type Database, migrate, readView as serverView, schema } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { getTableColumns, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { openDevice, type TestDevice } from '../client/test/device.js';
import { readView as deviceView, SYNCED_TABLES } from '../client/index.js';

const {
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
} = schema;

const A = testId(1);
const B = testId(2);
const ITEMS = 5000;
const QUERIES = 200;
const created_by = { kind: 'system' } as const;

/** Mulberry32: the same fixture and queries on every run, so a failure can be replayed. */
function prng(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(values: readonly T[]): T => values[int(0, values.length - 1)]!;
  const chance = (p: number) => next() < p;
  const some = <T>(values: readonly T[], max = values.length): T[] => {
    const count = int(1, Math.min(max, values.length));
    return [...new Set(Array.from({ length: count }, () => pick(values)))];
  };
  return { next, int, pick, chance, some };
}

const rand = prng(20261229);
let counter = 1000;
const fresh = () => testId(counter++);

const NOW = new Date('2026-12-29T10:30:00.000Z');
const DAY = 86_400_000;
const day = (offset: number) => new Date(NOW.getTime() + offset * DAY).toISOString().slice(0, 10);
/** A moment within `days` of NOW, to the millisecond, as devices write them. */
const moment = (days: number) =>
  new Date(NOW.getTime() + Math.round((rand.next() * 2 - 1) * days * DAY)).toISOString();
/** A server stamp with microseconds, which a device receives truncated to milliseconds. */
const stamp = () => `${moment(60).slice(0, 23)}${String(rand.int(0, 999)).padStart(3, '0')}Z`;

/** Words of titles and of `q`: Arabic, Latin of both cases, and what LIKE or SQL would read as syntax. */
const WORDS = [
  'كلم',
  'المورد',
  'الفاتورة',
  'إيجار',
  'اجتماع',
  'Hassan',
  'hassan',
  'Invoice',
  'invoice',
  '50%',
  'a_b',
  "O'Neil",
  '"quoted"',
  '\\path',
  "'; DROP TABLE items; --",
  'Robert"); DELETE FROM items;--',
  '$1',
  '?',
];
const sentence = (max: number) =>
  Array.from({ length: rand.int(1, max) }, () => rand.pick(WORDS)).join(' ');

/** Fractional keys of mixed case: byte order and a language's order differ on them. */
const KEY_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const sortKey = () =>
  Array.from({ length: rand.int(1, 3) }, () => rand.pick([...KEY_CHARS])).join('');

interface Fixture {
  workspaces: string[];
  groups: string[];
  projects: string[];
  tags: string[];
  people: string[];
  goals: string[];
}

let postgres: TestPostgres;
let owner: pg.Client;
let ownerDb: NodePgDatabase;
let db: Database;
let device: TestDevice;
const fixture: Fixture = {
  workspaces: [],
  groups: [],
  projects: [],
  tags: [],
  people: [],
  goals: [fresh(), fresh(), fresh()],
};
/** Rows of tenant B, which no view of A may return. */
const foreign: { workspace: string; items: Set<string> } = { workspace: fresh(), items: new Set() };

async function insertAll<T extends Parameters<NodePgDatabase['insert']>[0]>(
  table: T,
  rows: T['$inferInsert'][],
) {
  for (let start = 0; start < rows.length; start += 500) {
    await ownerDb.insert(table).values(rows.slice(start, start + 500));
  }
}

async function seedPostgres() {
  await ownerDb.insert(tenants).values([
    { id: A, name: 'A' },
    { id: B, name: 'B' },
  ]);
  const wsKeys = ['a0', 'Z0', 'a1'];
  fixture.workspaces = wsKeys.map(() => fresh());
  await insertAll(workspaces, [
    ...fixture.workspaces.map((id, index) => ({
      id,
      tenant_id: A,
      name: `ws${index}`,
      name_norm: `ws${index}`,
      kind: 'business' as const,
      sort_key: wsKeys[index]!,
      created_by,
    })),
    {
      id: foreign.workspace,
      tenant_id: B,
      name: 'ws',
      name_norm: 'ws',
      kind: 'business' as const,
      sort_key: 'a0',
      created_by,
    },
  ]);
  fixture.groups = [fresh(), fresh()];
  await insertAll(
    project_groups,
    fixture.groups.map((id, index) => ({
      id,
      tenant_id: A,
      workspace_id: fixture.workspaces[index]!,
      name: `g${index}`,
      sort_key: 'a0',
      created_by,
    })),
  );
  fixture.projects = Array.from({ length: 6 }, () => fresh());
  await insertAll(
    projects,
    fixture.projects.map((id, index) => ({
      id,
      tenant_id: A,
      // A group's projects are in its workspace.
      workspace_id: fixture.workspaces[index < 4 ? index % 2 : index % 3]!,
      group_id: index < 4 ? fixture.groups[index % 2]! : null,
      name: `p${index}`,
      sort_key: sortKey(),
      created_by,
      // A deleted project: its items stay, but its group no longer finds them.
      deleted_at: index === 1 ? new Date(NOW) : null,
    })),
  );
  fixture.tags = Array.from({ length: 5 }, () => fresh());
  await insertAll(
    tags,
    fixture.tags.map((id, index) => ({
      id,
      tenant_id: A,
      name: `t${index}`,
      name_norm: `t${index}`,
      created_by,
    })),
  );
  fixture.people = Array.from({ length: 4 }, () => fresh());
  await insertAll(
    people,
    fixture.people.map((id, index) => ({
      id,
      tenant_id: A,
      display_name: `p${index}`,
      created_by,
    })),
  );

  const itemRows: (typeof items.$inferInsert)[] = [];
  const tagRows: (typeof item_tags.$inferInsert)[] = [];
  const personRows: (typeof item_people.$inferInsert)[] = [];
  const postponementRows: (typeof item_postponements.$inferInsert)[] = [];
  for (let index = 0; index < ITEMS; index++) {
    const id = fresh();
    const type = rand.pick(itemTypeSchema.options);
    const status = hasStatus(type) ? rand.pick(itemStatusSchema.options) : null;
    const dueKind = rand.int(0, 3);
    const due_at = dueKind === 1 || dueKind === 3 ? moment(20) : null;
    const due_date = dueKind === 2 || dueKind === 3 ? day(rand.int(-20, 20)) : null;
    const project_id = rand.chance(0.6) ? rand.pick(fixture.projects) : null;
    itemRows.push({
      id,
      tenant_id: A,
      workspace_id: rand.pick(fixture.workspaces),
      project_id,
      goal_id: rand.chance(0.2) ? rand.pick(fixture.goals) : null,
      parent_item_id: index > 0 && rand.chance(0.1) ? itemRows[rand.int(0, index - 1)]!.id : null,
      type,
      title: sentence(4),
      body: rand.chance(0.5) ? sentence(8) : '',
      status,
      priority: rand.chance(0.3) ? null : rand.int(1, 4),
      due_at: due_at ? new Date(due_at) : null,
      due_date,
      due_precision: due_at ? 'exact' : due_date ? 'day' : null,
      scheduled_for: rand.chance(0.3) ? day(rand.int(-10, 10)) : null,
      energy: rand.chance(0.5) ? rand.pick(itemEnergySchema.options) : null,
      completed_at: status === 'done' && rand.chance(0.5) ? new Date(moment(10)) : null,
      sort_key: sortKey(),
      filing_state: rand.pick(filingStateSchema.options),
      provenance: rand.pick(itemProvenanceSchema.options),
      created_by,
      deleted_at: rand.chance(0.05) ? new Date(NOW) : null,
      // Inserted as text, so Postgres keeps the microseconds.
      created_at: sql`${stamp()}::timestamptz` as unknown as Date,
      updated_at: sql`${stamp()}::timestamptz` as unknown as Date,
    });
    for (const tag of rand.chance(0.5) ? rand.some(fixture.tags, 2) : []) {
      tagRows.push({
        id: fresh(),
        tenant_id: A,
        item_id: id,
        tag_id: tag,
        deleted_at: rand.chance(0.15) ? new Date(NOW) : null,
      });
    }
    const roles = new Set<string>();
    for (const person of rand.chance(0.5) ? rand.some(fixture.people, 2) : []) {
      const role = rand.pick(itemPersonRoleSchema.options);
      if (roles.has(`${person}:${role}`)) continue;
      roles.add(`${person}:${role}`);
      personRows.push({
        id: fresh(),
        tenant_id: A,
        item_id: id,
        person_id: person,
        role,
        deleted_at: rand.chance(0.15) ? new Date(NOW) : null,
      });
    }
    for (let count = rand.chance(0.4) ? rand.int(1, 4) : 0; count > 0; count--) {
      postponementRows.push({
        id: fresh(),
        tenant_id: A,
        item_id: id,
        from_date: day(-30),
        to_date: day(-29),
        source: 'ui',
        // Outside the sync window: the device does not have it, so neither side counts it.
        in_window: !rand.chance(0.2),
        // An undone postponement keeps its row with a tombstone (F4.5 Behavior 2): neither side counts it.
        deleted_at: rand.chance(0.2) ? new Date(NOW) : null,
      });
    }
  }
  // Tenant B: an item of each kind that A's queries must never see, even with A's filters.
  for (let index = 0; index < 50; index++) {
    const id = fresh();
    foreign.items.add(id);
    itemRows.push({
      id,
      tenant_id: B,
      workspace_id: foreign.workspace,
      type: 'task',
      status: 'todo',
      title: sentence(3),
      sort_key: sortKey(),
      due_date: day(rand.int(-3, 3)),
      due_precision: 'day',
      created_by,
    });
  }
  await insertAll(items, itemRows);
  await insertAll(item_tags, tagRows);
  await insertAll(item_people, personRows);
  await insertAll(item_postponements, postponementRows);
  // As autovacuum would after a bulk load: without statistics the planner expects one row and loops over the joins.
  await owner.query('ANALYZE');
}

/** What the sync rules send: every row of the tables, the windowed ones inside their window, as PowerSync encodes it. */
async function seedDevice() {
  const encode = (value: unknown): string | number | null => {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'object') return JSON.stringify(value);
    return value as string | number;
  };
  const tables = {
    workspaces,
    project_groups,
    projects,
    tags,
    people,
    items,
    item_tags,
    item_people,
    item_postponements,
  } as const;
  for (const [name, table] of Object.entries(tables)) {
    const columns = ['id', ...Object.keys(SYNCED_TABLES[name as keyof typeof SYNCED_TABLES])];
    const known = getTableColumns(table);
    const rows = (await ownerDb.select().from(table)) as Record<string, unknown>[];
    const sent = name === 'item_postponements' ? rows.filter((row) => row.in_window) : rows;
    expect(columns.every((column) => column in known)).toBe(true);
    await device.db.writeTransaction(async (tx) => {
      for (const row of sent) {
        await tx.execute(
          `INSERT INTO ${name} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
          columns.map((column) => encode(row[column])),
        );
      }
    });
  }
}

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  ownerDb = drizzle(owner);
  db = createDatabase(appUrl, { max: 4, onError: () => undefined });
  device = await openDevice();
  await seedPostgres();
  await seedDevice();
}, 300_000);

afterAll(async () => {
  await device?.close();
  await db?.close();
  await owner?.end();
  await postgres?.stop();
}, CONTAINER_STOP_MS);

const CONTEXTS: ViewContext[] = [
  { tenantId: A, now: NOW, zone: 'Africa/Cairo', today: '2026-12-29', weekStart: 6 },
  // Before Fajr the user-day is still yesterday (D-037).
  {
    tenantId: A,
    now: new Date('2026-12-30T01:30:00.000Z'),
    zone: 'Africa/Cairo',
    today: '2026-12-29',
    weekStart: 0,
  },
  {
    tenantId: A,
    now: NOW,
    zone: 'America/New_York',
    today: '2026-12-29',
    weekStart: 1,
  },
  // The user-day from Fajr to Fajr (D-037), as `viewContextOf` gives it under `day_rollover='fajr'`.
  {
    tenantId: A,
    now: new Date('2026-12-30T01:30:00.000Z'),
    zone: 'Africa/Cairo',
    today: '2026-12-29',
    weekStart: 6,
    dayStart: (date) => new Date(`${date}T02:50:00.000Z`),
  },
];

const range = () => {
  const from = rand.int(-15, 15);
  const to = from + rand.int(0, 10);
  return rand.pick([{ from: day(from) }, { to: day(to) }, { from: day(from), to: day(to) }]);
};

function randomQuery(): ViewQueryInput {
  const idsOr = (known: readonly string[]) =>
    rand.chance(0.9) ? rand.some(known, 3) : [fresh(), ...rand.some(known, 1)];
  const filters: Record<string, unknown> = {};
  const add = (p: number, key: string, value: () => unknown) => {
    if (rand.chance(p)) filters[key] = value();
  };
  add(0.25, 'type', () => rand.some(itemTypeSchema.options, 3));
  add(0.25, 'status', () => rand.some(itemStatusSchema.options, 3));
  add(0.2, 'priority', () => rand.some([1, 2, 3, 4], 2));
  add(0.15, 'project_id', () => idsOr(fixture.projects));
  add(0.1, 'group_id', () => idsOr(fixture.groups));
  add(0.15, 'tag_id', () => idsOr(fixture.tags));
  add(0.15, 'person_id', () => idsOr(fixture.people));
  add(0.15, 'person_role', () => rand.pick(itemPersonRoleSchema.options));
  add(0.1, 'goal_id', () => idsOr(fixture.goals));
  add(0.35, 'due', () =>
    rand.chance(0.6)
      ? { preset: rand.pick(['overdue', 'today', 'this_week', 'no_date'] as const) }
      : range(),
  );
  add(0.15, 'scheduled_for', () => (rand.chance(0.3) ? null : range()));
  add(0.15, 'energy', () => rand.some(itemEnergySchema.options, 2));
  add(0.15, 'filing_state', () => rand.some(filingStateSchema.options, 2));
  add(0.1, 'provenance', () => rand.some(itemProvenanceSchema.options, 2));
  add(0.15, 'postponed_min', () => rand.int(1, 3));
  add(0.1, 'has_subtasks', () => rand.chance(0.5));
  add(0.15, 'q', () => rand.pick(WORDS));
  const scope = rand.pick([
    { kind: 'portfolio' as const },
    { kind: 'workspace' as const, id: rand.pick(fixture.workspaces) },
    { kind: 'workspaces' as const, ids: rand.some(fixture.workspaces, 2) },
    // Another tenant's workspace: nothing, not B's items.
    { kind: 'workspace' as const, id: foreign.workspace },
  ]);
  const sortFields = rand.chance(0.2)
    ? []
    : rand.some(viewSortFieldSchema.options, 3).map((field) => ({
        field,
        dir: rand.pick(['asc', 'desc'] as const),
      }));
  return {
    scope,
    filters,
    sort: sortFields,
    group_by: rand.pick(viewGroupBySchema.options),
    limit: rand.chance(0.7) ? VIEW_LIMIT_MAX : rand.int(1, 200),
  };
}

const onServer = (query: ViewQueryInput, context: ViewContext) =>
  db.withTenant({ tenantId: context.tenantId }, (tx) => serverView(tx, query, context));

describe('[T4.5-01] ViewQuery parity: SQLite (PowerSync) and Postgres', () => {
  test('[F4.5-AC1] 200 random queries over a 5k-item fixture give the same ordered ids', async () => {
    let nonEmpty = 0;
    for (let index = 0; index < QUERIES; index++) {
      const query = randomQuery();
      const context = CONTEXTS[index % CONTEXTS.length]!;
      const [server, local] = [
        await onServer(query, context),
        await deviceView(device.db, query, context),
      ];
      expect(local, JSON.stringify({ index, query })).toEqual(server);
      expect(server.some(({ id }) => foreign.items.has(id))).toBe(false);
      if (server.length > 0) nonEmpty++;
    }
    // The queries test something: most of them find items.
    expect(nonEmpty).toBeGreaterThan(QUERIES / 2);
  }, 300_000);

  test('every filter, sort and group alone gives the same result on both', async () => {
    const context = CONTEXTS[0]!;
    const single: ViewQueryInput[] = [
      ...viewGroupBySchema.options.map((group_by) => ({ group_by })),
      ...viewSortFieldSchema.options.flatMap((field) =>
        (['asc', 'desc'] as const).map((dir) => ({ sort: [{ field, dir }] })),
      ),
      { filters: { due: { preset: 'overdue' as const } } },
      { filters: { due: { preset: 'today' as const } } },
      { filters: { due: { preset: 'this_week' as const } } },
      { filters: { due: { preset: 'no_date' as const } } },
      { filters: { scheduled_for: null } },
      { filters: { postponed_min: 2 } },
      { filters: { has_subtasks: true } },
      { filters: { has_subtasks: false } },
      { filters: { group_id: fixture.groups } },
      { filters: { person_role: 'waiting_on' as const } },
    ];
    for (const query of single) {
      const server = await onServer(query, context);
      expect(server.length, JSON.stringify(query)).toBeGreaterThan(0);
      expect(await deviceView(device.db, query, context), JSON.stringify(query)).toEqual(server);
    }
  }, 120_000);

  test('an undone postponement does not count, on both', async () => {
    const context = CONTEXTS[0]!;
    // The items whose in-window rows reach 2 only with the tombstoned ones.
    const { rows } = await owner.query<{ item_id: string }>(
      `SELECT item_id FROM item_postponements WHERE tenant_id = $1 AND in_window
       GROUP BY item_id HAVING count(*) >= 2 AND count(*) FILTER (WHERE deleted_at IS NULL) < 2`,
      [A],
    );
    expect(rows.length).toBeGreaterThan(0);
    const undone = new Set(rows.map((row) => row.item_id));
    const query: ViewQueryInput = { filters: { postponed_min: 2 } };
    const server = await onServer(query, context);
    expect(server.length).toBeGreaterThan(0);
    expect(server.some((row) => undone.has(row.id))).toBe(false);
    expect(await deviceView(device.db, query, context)).toEqual(server);
  }, 60_000);

  test('SQL in the text filter is a value, on both: it matches titles and runs nothing', async () => {
    const context = CONTEXTS[0]!;
    const count = async () =>
      Number((await owner.query<{ n: string }>('SELECT count(*) AS n FROM items')).rows[0]!.n);
    const before = await count();
    for (const q of [
      "'; DROP TABLE items; --",
      'Robert"); DELETE FROM items;--',
      '50%',
      'a_b',
      '$1',
      '?',
    ]) {
      const query: ViewQueryInput = { filters: { q }, sort: [{ field: 'created', dir: 'asc' }] };
      const server = await onServer(query, context);
      // `%` and `_` are no wildcards: every match holds the text itself.
      expect(server.length).toBeGreaterThan(0);
      expect(await deviceView(device.db, query, context)).toEqual(server);
      const titles = await owner.query<{ title: string; body: string }>(
        'SELECT title, body FROM items WHERE id = ANY($1::uuid[])',
        [server.map(({ id }) => id)],
      );
      expect(titles.rows.every(({ title, body }) => title.includes(q) || body.includes(q))).toBe(
        true,
      );
    }
    expect(await count()).toBe(before);
    expect((await device.db.getAll<{ n: number }>('SELECT count(*) AS n FROM items'))[0]?.n).toBe(
      before,
    );
  }, 60_000);

  test('Postgres dates do not follow the session DateStyle', async () => {
    const context = CONTEXTS[0]!;
    const query: ViewQueryInput = { sort: [{ field: 'due', dir: 'asc' }], limit: VIEW_LIMIT_MAX };
    const usual = await onServer(query, context);
    const german = await db.withTenant({ tenantId: A }, async (tx) => {
      await tx.execute(sql`SET LOCAL DateStyle = 'German, DMY'`);
      return serverView(tx, query, context);
    });
    expect(german).toEqual(usual);
    expect(await deviceView(device.db, query, context)).toEqual(usual);
  }, 60_000);

  test('a view of another tenant finds nothing: the query and row-level security both hold', async () => {
    const asB: ViewContext = { ...CONTEXTS[0]!, tenantId: B };
    // The device has only A's rows in practice; here it also has B's, and the query still names the tenant.
    const mine = await deviceView(device.db, {}, CONTEXTS[0]!);
    expect(mine.some(({ id }) => foreign.items.has(id))).toBe(false);
    expect(mine.length).toBeGreaterThan(0);
    // Inside A's transaction, a context naming B sees nothing: RLS hides B's rows, the query hides A's.
    const crossed = await db.withTenant({ tenantId: A }, (tx) => serverView(tx, {}, asB));
    expect(crossed).toEqual([]);
  }, 60_000);
});
