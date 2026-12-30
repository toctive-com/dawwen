// SPDX-License-Identifier: AGPL-3.0-only
// `ViewQuery` on a device (T4.5-01): the columns it reads are on devices, and the due buckets cut the days of
// Africa/Cairo where the user lives them. The parity with Postgres is view-parity.integration.test.ts.
import { VIEW_COLUMNS, type ViewContext } from '@dawwen/core';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { openDevice, type TestDevice } from './test/device.js';
import { SYNCED_TABLES } from './tables.js';
import { deviceViewSql, readView } from './view-query.js';

const TENANT = '01900000-0000-7000-8000-000000000001';
const OTHER = '01900000-0000-7000-8000-000000000002';
const WS = '01900000-0000-7000-8000-000000000010';
/** Tuesday 29 December 2026, 12:30 in Cairo (UTC+2). The Saturday week is 26 December to 1 January. */
const CONTEXT: ViewContext = {
  tenantId: TENANT,
  now: new Date('2026-12-29T10:30:00.000Z'),
  zone: 'Africa/Cairo',
  today: '2026-12-29',
  weekStart: 6,
};

let device: TestDevice;
let next = 100;

interface Item {
  title: string;
  due_at?: string;
  due_date?: string;
  status?: string;
  tenant_id?: string;
  deleted_at?: string;
  project_id?: string;
}

async function add(...items: Item[]) {
  await device.db.writeTransaction(async (tx) => {
    for (const {
      title,
      due_at,
      due_date,
      status = 'todo',
      tenant_id = TENANT,
      deleted_at,
      project_id,
    } of items) {
      await tx.execute(
        `INSERT INTO items (id, tenant_id, workspace_id, type, title, body, status, due_at, due_date, sort_key,
           created_at, updated_at, deleted_at, project_id)
         VALUES (?, ?, ?, 'task', ?, '', ?, ?, ?, ?, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', ?, ?)`,
        [
          `01900000-0000-7000-8000-${String(next++).padStart(12, '0')}`,
          tenant_id,
          WS,
          title,
          status,
          due_at ?? null,
          due_date ?? null,
          title,
          deleted_at ?? null,
          project_id ?? null,
        ],
      );
    }
  });
}

const titles = async (query: Parameters<typeof readView>[1], context = CONTEXT) => {
  const rows = await readView(device.db, query, context);
  const named = await device.db.getAll<{ id: string; title: string }>(
    'SELECT id, title FROM items',
  );
  const byId = new Map(named.map(({ id, title }) => [id, title]));
  return rows.map(({ id, group_key }) => [byId.get(id), group_key]);
};

beforeEach(async () => {
  device = await openDevice();
});
afterEach(() => device.close());

test('[T4.5-01] every column a view reads is on devices', () => {
  for (const [table, columns] of Object.entries(VIEW_COLUMNS)) {
    const known = ['id', ...Object.keys(SYNCED_TABLES[table as keyof typeof SYNCED_TABLES])];
    for (const column of columns) expect(known, `${table}.${column}`).toContain(column);
  }
});

describe('[F4.5] due buckets in Africa/Cairo', () => {
  beforeEach(() =>
    add(
      { title: 'a-yesterday-late', due_at: '2026-12-28T21:59:59.999Z' },
      { title: 'b-yesterday', due_date: '2026-12-28' },
      { title: 'c-this-morning', due_at: '2026-12-29T07:00:00.000Z' },
      { title: 'd-today', due_date: '2026-12-29' },
      { title: 'e-tonight', due_at: '2026-12-29T21:59:59.999Z' },
      { title: 'f-tomorrow-midnight', due_at: '2026-12-29T22:00:00.000Z' },
      { title: 'g-tomorrow', due_date: '2026-12-30' },
      { title: 'h-friday', due_date: '2027-01-01' },
      { title: 'i-saturday', due_date: '2027-01-02' },
      { title: 'j-none' },
      { title: 'k-done-yesterday', due_date: '2026-12-28', status: 'done' },
      { title: 'x-deleted', due_date: '2026-12-29', deleted_at: '2026-12-02T00:00:00.000Z' },
      { title: 'x-other-tenant', due_date: '2026-12-29', tenant_id: OTHER },
    ),
  );

  test('the buckets cut at Cairo midnight, and a passed moment of today is overdue', async () => {
    expect(await titles({ group_by: 'due_bucket' })).toEqual([
      ['a-yesterday-late', 'overdue'],
      ['b-yesterday', 'overdue'],
      ['c-this-morning', 'overdue'],
      ['k-done-yesterday', 'overdue'],
      ['d-today', 'today'],
      ['e-tonight', 'today'],
      ['f-tomorrow-midnight', 'tomorrow'],
      ['g-tomorrow', 'tomorrow'],
      ['h-friday', 'this_week'],
      ['i-saturday', 'later'],
      ['j-none', 'no_date'],
    ]);
  });

  test('the presets: overdue only open items; today and this week by the user’s days', async () => {
    const names = async (preset: 'overdue' | 'today' | 'this_week' | 'no_date') =>
      (await titles({ filters: { due: { preset } } })).map(([title]) => title);
    expect(await names('overdue')).toEqual(['a-yesterday-late', 'b-yesterday', 'c-this-morning']);
    expect(await names('today')).toEqual(['c-this-morning', 'd-today', 'e-tonight']);
    expect(await names('this_week')).toEqual([
      'a-yesterday-late',
      'b-yesterday',
      'c-this-morning',
      'd-today',
      'e-tonight',
      'f-tomorrow-midnight',
      'g-tomorrow',
      'h-friday',
      'k-done-yesterday',
    ]);
    expect(await names('no_date')).toEqual(['j-none']);
  });

  test('before Fajr the user-day is still yesterday: its items are today, not overdue', async () => {
    // 01:30 in Cairo on Wednesday 30 December, before Fajr: the user-day is Tuesday 29 (D-037).
    const night = { ...CONTEXT, now: new Date('2026-12-29T23:30:00.000Z') };
    const today = (await titles({ filters: { due: { preset: 'today' } } }, night)).map(
      ([title]) => title,
    );
    expect(today).toEqual(['c-this-morning', 'd-today', 'e-tonight']);
  });

  test('[security] a text filter with SQL is a value: it finds nothing and changes nothing', async () => {
    const attack = "x' OR '1'='1";
    expect(await titles({ filters: { q: attack } })).toEqual([]);
    expect(deviceViewSql({ filters: { q: attack } }, CONTEXT).sql).not.toContain(attack);
    const [count] = await device.db.getAll<{ n: number }>('SELECT count(*) AS n FROM items');
    expect(count?.n).toBe(13);
  });
});

test('[T4.5-01] groups by project follow the projects’ sort keys, not their ids', async () => {
  // The project with the smaller id comes second by its sort key.
  const [first, second] = [
    '01900000-0000-7000-8000-0000000000f2',
    '01900000-0000-7000-8000-0000000000f1',
  ];
  await device.db.writeTransaction(async (tx) => {
    for (const [id, key] of [
      [first, 'a0'],
      [second, 'b0'],
    ] as const) {
      await tx.execute(
        `INSERT INTO projects (id, tenant_id, workspace_id, name, status, sort_key) VALUES (?, ?, ?, ?, 'active', ?)`,
        [id, TENANT, WS, key, key],
      );
    }
  });
  await add(
    { title: 'a', project_id: second },
    { title: 'b', project_id: first },
    { title: 'c' },
    { title: 'd', project_id: first },
  );
  expect(await titles({ group_by: 'project' })).toEqual([
    ['b', first],
    ['d', first],
    ['a', second],
    ['c', null],
  ]);
});

test('[D-037] a time before Fajr belongs to the running user-day', async () => {
  // 03:30 in Cairo on Wednesday 30 December, before Fajr (04:50): the user-day is still Tuesday 29.
  const fajr = (date: string) => new Date(`${date}T02:50:00.000Z`);
  const night: ViewContext = {
    ...CONTEXT,
    now: new Date('2026-12-30T01:30:00.000Z'),
    dayStart: fajr,
  };
  await add(
    { title: 'a-at-0430-tonight', due_at: '2026-12-30T02:30:00.000Z' },
    { title: 'b-after-fajr', due_at: '2026-12-30T03:00:00.000Z' },
    { title: 'c-before-tuesday-fajr', due_at: '2026-12-29T02:00:00.000Z' },
  );
  expect(await titles({ filters: { due: { preset: 'today' } } }, night)).toEqual([
    ['a-at-0430-tonight', null],
  ]);
  expect(await titles({ group_by: 'due_bucket', sort: [{ field: 'due' }] }, night)).toEqual([
    ['c-before-tuesday-fajr', 'overdue'],
    ['a-at-0430-tonight', 'today'],
    ['b-after-fajr', 'tomorrow'],
  ]);
});
