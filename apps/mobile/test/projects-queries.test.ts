/**
 * @jest-environment node
 */
// SPDX-License-Identifier: AGPL-3.0-only
// The SQL of the project screens (T4.2-07) on SQLite, which the fake sync client of the screen tests does not run: no
// deleted row is read, items are those of a project or a subtask of one, and the order is `sort_key`, then `id`. The
// tables have the columns devices sync (SYNCED_TABLES of packages/sync).
import { DatabaseSync } from 'node:sqlite';
import { SYNCED_TABLES } from '@dawwen/sync/tables';
import { PROJECT_GROUPS_QUERY, PROJECT_ITEMS_QUERY, PROJECTS_QUERY } from '../src/projects/model';

const TYPES = { text: 'TEXT', integer: 'INTEGER', real: 'REAL' } as const;

let db: DatabaseSync;

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const table of ['projects', 'project_groups', 'items'] as const) {
    const columns = Object.entries(SYNCED_TABLES[table]).map(
      ([name, type]) => `${name} ${TYPES[type]}`,
    );
    db.exec(`CREATE TABLE ${table} (id TEXT PRIMARY KEY, ${columns.join(', ')})`);
  }
});

afterEach(() => db.close());

function insert(table: string, row: Record<string, string | number | null>) {
  const names = Object.keys(row);
  db.prepare(
    `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
  ).run(...Object.values(row));
}

const ids = (query: string) => (db.prepare(query).all() as { id: string }[]).map((row) => row.id);

const DELETED = '2026-12-20T10:00:00.000Z';

test('projects: the live ones, by sort_key and then id', () => {
  const project = (id: string, sort_key: string, deleted_at: string | null = null) =>
    insert('projects', { id, workspace_id: 'w', name: id, status: 'active', sort_key, deleted_at });
  project('b', 'k2');
  project('c', 'k1');
  project('a', 'k2');
  project('gone', 'k0', DELETED);
  expect(ids(PROJECTS_QUERY)).toEqual(['c', 'a', 'b']);
});

test('project groups: the live ones, by sort_key and then id', () => {
  const group = (id: string, sort_key: string, deleted_at: string | null = null) =>
    insert('project_groups', { id, workspace_id: 'w', name: id, sort_key, deleted_at });
  group('y', 'k1');
  group('x', 'k1');
  group('first', 'k0');
  group('gone', 'k0', DELETED);
  expect(ids(PROJECT_GROUPS_QUERY)).toEqual(['first', 'x', 'y']);
});

test('items: live ones in a project or under a parent; loose and deleted ones are not read', () => {
  const item = (
    id: string,
    fields: { project_id?: string; parent_item_id?: string; deleted_at?: string },
    sort_key = id,
  ) =>
    insert('items', {
      id,
      workspace_id: 'w',
      type: 'task',
      title: id,
      status: 'todo',
      sort_key,
      project_id: fields.project_id ?? null,
      parent_item_id: fields.parent_item_id ?? null,
      deleted_at: fields.deleted_at ?? null,
    });
  item('in-project', { project_id: 'p' }, 'k2');
  item('subtask-of-loose', { parent_item_id: 'loose' }, 'k1');
  item('loose', {}, 'k0');
  item('deleted-in-project', { project_id: 'p', deleted_at: DELETED });
  item('deleted-subtask', { parent_item_id: 'in-project', deleted_at: DELETED });
  item('also-k2', { project_id: 'p' }, 'k2');
  expect(ids(PROJECT_ITEMS_QUERY)).toEqual(['subtask-of-loose', 'also-k2', 'in-project']);
});
