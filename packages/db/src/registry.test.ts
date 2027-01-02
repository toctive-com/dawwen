// SPDX-License-Identifier: AGPL-3.0-only
import { ALIAS_VARIANT_WEIGHTS, REMOVED_VARIANT_WEIGHT } from '@dawwen/core';
import { getTableColumns, is } from 'drizzle-orm';
import { getTableConfig, type PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, test } from 'vitest';
import { TABLE_ACCESS } from './access.js';
import { NATURAL_KEYS } from './commands/natural-keys.js';
import { serverOwnedColumns } from './commands/server-owned.js';
import { type ExportMapping, PENDING_FOREIGN_KEYS, type TableEntry, TABLES } from './registry.js';
import * as schema from './schema/index.js';
import { JOBS_READABLE } from './schema/policies.js';

const tables = new Map(
  Object.values(schema)
    .filter((value) => is(value, PgTable))
    .map((table) => [getTableConfig(table).name, table]),
);
const sorted = (names: Iterable<string>) => [...names].sort();

test('has every table, and no other', () => {
  expect(sorted(Object.keys(TABLES))).toEqual(sorted(tables.keys()));
  expect(sorted(Object.keys(TABLES))).toEqual(sorted(Object.keys(TABLE_ACCESS)));
});

test('every table that merges with upsert_remap says how to find its natural key', () => {
  const remapped = Object.entries<TableEntry>(TABLES)
    .filter(([, entry]) => entry.merge === 'upsert_remap')
    .map(([name]) => name);
  expect(sorted(Object.keys(NATURAL_KEYS))).toEqual(sorted(remapped));
});

const entries: [string, TableEntry][] = Object.entries(TABLES);

describe.each(entries)('%s', (name, entry) => {
  const table = tables.get(name);
  if (!table) throw new Error(`No table ${name}`);
  const columns: Record<string, PgColumn> = getTableColumns(table);

  test('says for every text whether it is content', () => {
    const texts = Object.entries(columns)
      .filter(([, column]) => column.enumValues === undefined)
      .filter(([, column]) => /^(text|citext|jsonb)/.test(column.getSQLType()))
      .map(([column]) => column);
    expect(sorted([...Object.keys(entry.content), ...entry.structural])).toEqual(sorted(texts));
  });

  test('has the columns that the entry needs', () => {
    if (entry.owner === 'user_id') expect(columns).toMatchObject({ user_id: { notNull: true } });
    expect('workspace_id' in columns).toBe(entry.workspace === 'direct');
    expect('deleted_at' in columns).toBe(entry.retention === 'tombstone');
    expect('in_window' in columns).toBe(entry.sync?.window !== undefined);
    const used = [
      ...(typeof entry.retention === 'object'
        ? [entry.retention.after, ...Object.keys(entry.retention.keep ?? {})]
        : []),
      ...(entry.sync?.window ? [entry.sync.window.column] : []),
      ...(Array.isArray(entry.sync?.serverOwned) ? (entry.sync.serverOwned as string[]) : []),
    ];
    for (const column of used) expect(columns).toHaveProperty(column);
  });

  test('the cleaning job may delete what has an end', () => {
    const ends = entry.retention !== 'account' && entry.retention !== 'tombstone';
    if (ends) expect(TABLE_ACCESS[name]?.dawwen_ops).toContain('DELETE');
  });

  test('has the policies of its kind', () => {
    const policies = getTableConfig(table).policies.map((policy) => policy.name);
    const extra = {
      tenant: [],
      auth_lookup: ['lookup'],
      system_readable: ['system', 'system_write'],
    };
    const jobs = JOBS_READABLE.includes(name) ? ['jobs'] : [];
    expect(policies).toEqual(['tenant', ...extra[entry.rls], ...jobs]);
  });

  test('the application deletes no reference data: its guard covers only adding and changing', () => {
    if (entry.rls === 'system_readable') {
      expect(TABLE_ACCESS[name]?.dawwen_app ?? []).not.toContain('DELETE');
    }
  });

  test('a bucket of one user has only rows with a user', () => {
    if (entry.sync?.bucket === 'user') expect(entry.owner).toBe('user_id');
  });
});

describe.each(PENDING_FOREIGN_KEYS)(
  '[§2.1] $table.$column → $parent, waiting for $task',
  ({ table, column, parent, onDelete }) => {
    const child = tables.get(table);

    test('names a column of a table of the schema', () => {
      expect(child && column in getTableColumns(child)).toBe(true);
    });

    test('has its foreign key as soon as the parent table exists', () => {
      if (!child || !tables.has(parent)) return;
      const keys = getTableConfig(child).foreignKeys.map((key) => {
        const { columns, foreignTable } = key.reference();
        return {
          columns: columns.map(({ name }) => name),
          parent: getTableConfig(foreignTable).name,
          onDelete: key.onDelete,
        };
      });
      expect(keys).toContainEqual(
        expect.objectContaining({
          columns: ['tenant_id', column],
          parent,
          ...(onDelete && { onDelete }),
        }),
      );
    });
  },
);

test('[F2.9] extraction_items.decision has the type extraction_decision once the table exists', () => {
  const items = tables.get('extraction_items');
  if (!items) return;
  const decision = (getTableColumns(items) as Record<string, PgColumn | undefined>).decision;
  expect(decision?.getSQLType()).toBe('extraction_decision');
});

test('[F2.6 Behavior 5] the retention keeps a variant that the owner removed, so it is not generated again', () => {
  const { retention } = TABLES['entity_aliases'] ?? {};
  expect(retention).toEqual({
    after: 'expires_at',
    days: 0,
    keep: { weight: REMOVED_VARIANT_WEIGHT },
  });
  // No generated variant is that weak by itself: only a removal makes it.
  expect(Math.min(...Object.values(ALIAS_VARIANT_WEIGHTS))).toBeGreaterThan(REMOVED_VARIANT_WEIGHT);
});

test('[F4.6] devices set only the mapping of a calendar, and never get the credentials or the cursor (§2.13)', () => {
  const owned = serverOwnedColumns().calendars ?? [];
  const columns = Object.keys(getTableColumns(schema.calendars)).filter(
    (column) => column !== 'id',
  );
  expect(sorted(columns.filter((column) => !owned.includes(column)))).toEqual([
    'color',
    'workspace_id',
  ]);
  expect(TABLES.calendars.sync.onlyOnServer).toEqual(
    expect.arrayContaining(['sync_token', 'push_channel_id', 'push_token_hash', 'push_expires_at']),
  );
  expect(TABLES.calendar_accounts.sync).toBeNull();
  // Events and links are written by the server only; events reach devices for −60 … +60 days.
  expect(TABLES.calendar_events.sync).toMatchObject({
    direction: 'down',
    serverOwned: 'all',
    window: { column: 'start_at', days: 60, ahead: 60 },
  });
  expect(TABLES.calendar_links.sync).toMatchObject({ direction: 'down', serverOwned: 'all' });
  // Imported events are other people's text (§9.3.1), and never in an archive.
  expect(TABLES.calendar_events).toMatchObject({ subject: 'mixed', export: 'excluded' });
});

test('[D-052] every fact is exported with its status, sensitivity and AI flag, and devices get only the projection', () => {
  const { sync } = TABLES.memory_facts;
  const mapping: ExportMapping = TABLES.memory_facts.export;
  const omitted = typeof mapping === 'object' ? (mapping.omit ?? []) : ['everything'];
  for (const column of ['status', 'sensitivity', 'ai_use_allowed', 'fact', 'deleted_at']) {
    expect(omitted).not.toContain(column);
  }
  // Sensitive facts and decided-against suggestions stay on the server (§2.13, D-090).
  expect(sync).toMatchObject({
    direction: 'down',
    bucket: 'user',
    rows: { sensitivity: ['normal'], status: ['suggested', 'accepted'] },
    live: true,
  });
});

test('[F5.7] devices write every column of a session, and get the open ones and those ended within 90 days (§2.13)', () => {
  expect(TABLES.focus_sessions.sync).toEqual({
    direction: 'both',
    bucket: 'user',
    serverOwned: [],
    window: { column: 'ended_at', days: 90 },
  });
  // One open session per user is command semantics, not a natural key (§3.4 rule 11): a second create is refused.
  expect(TABLES.focus_sessions.merge).toBe('reject');
  expect(TABLES.focus_sessions).toMatchObject({ owner: 'user_id', workspace: 'direct' });
});

test('[F5.2] devices set only played_at and listened_ms of a brief, through brief.markPlayed (§2.13)', () => {
  const owned = serverOwnedColumns().briefs ?? [];
  const columns = Object.keys(getTableColumns(schema.briefs)).filter((column) => column !== 'id');
  expect(columns.filter((column) => !owned.includes(column)).sort()).toEqual([
    'listened_ms',
    'played_at',
  ]);
  expect(TABLES.briefs.sync).toMatchObject({
    direction: 'down',
    bucket: 'user',
    window: { column: 'date', days: 30 },
  });
});

test('[F6.5] time entries are the user’s, insert-only with a server-owned confidence and calendar link, and 90 days on devices (§2.13)', () => {
  expect(TABLES.time_entries.sync).toEqual({
    direction: 'both',
    bucket: 'user',
    serverOwned: ['confidence', 'calendar_link_id'],
    window: { column: 'started_at', days: 90 },
  });
  expect(TABLES.time_entries).toMatchObject({
    owner: 'user_id',
    workspace: 'direct',
    merge: 'reject',
    retention: 'tombstone',
    export: { import: 'commands' },
  });
});
