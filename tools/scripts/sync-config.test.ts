// SPDX-License-Identifier: AGPL-3.0-only
// Runs the generated streams in the engine of PowerSync, without its server.
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import { syncedTables, TABLES } from '@dawwen/db';
import { LOCAL_TABLES, SYNCED_TABLES, UPLOAD_TABLES } from '@dawwen/sync/client';
import {
  DEFAULT_HYDRATION_STATE,
  nodeSqlite,
  parseSyncConfig,
  RequestJwtPayload,
  RequestParameters,
  type SqliteRow,
} from '@powersync/service-sync-rules';
import * as sqlite from 'node:sqlite';
import { describe, expect, test } from 'vitest';
import { renderStreams, renderTables } from './sync-config.js';

const tables = syncedTables();
const { config, errors } = parseSyncConfig(renderStreams(tables), {
  defaultSchema: 'public',
  throwOnError: false,
});
const streams = config.hydrate({
  hydrationState: DEFAULT_HYDRATION_STATE,
  sqlite: nodeSqlite(sqlite),
});

/** A row of every table that passes its filters: the tenant, the user, the window, the rows and the least values. */
const row: SqliteRow = {
  tenant_id: 'tenant-a',
  user_id: 'mona',
  in_window: 1n,
  deleted_at: null,
  secret: 'x',
  ...Object.fromEntries(tables.flatMap(({ atLeast }) => Object.entries(atLeast))),
  ...Object.fromEntries(
    tables.flatMap(({ rows }) => Object.entries(rows).map(([column, [value]]) => [column, value])),
  ),
};
const received = (name: string, change: SqliteRow = {}) =>
  streams.evaluateRow({
    sourceTable: { connectionTag: 'default', schema: 'public', name },
    record: { id: '1', ...row, ...change },
  });

/** The buckets that a device asks for with this token. */
const bucketsOf = (claims: { sub: string; tenant_id?: string }) => {
  const { querier, errors: failed } = streams.getBucketParameterQuerier({
    globalParameters: new RequestParameters(new RequestJwtPayload(claims), {}),
    hasDefaultStreams: true,
    streams: {},
  });
  expect(failed).toEqual([]);
  expect(querier.hasDynamicBuckets).toBe(false);
  return querier.staticBuckets.map(({ bucket }) => bucket);
};

test('PowerSync accepts the streams', () => {
  expect(errors).toEqual([]);
});

describe.each(tables.map((table) => [table.name, table] as const))('%s', (name, table) => {
  const own = () => received(name).map(({ bucket }) => bucket);

  test('reaches the devices of its user, with the columns of the device', () => {
    const [sent, ...more] = received(name);
    expect(more).toEqual([]);
    expect(bucketsOf({ sub: 'mona', tenant_id: 'tenant-a' })).toContain(sent?.bucket);
    expect(sent?.table).toBe(name);
    const columns = Object.keys(table.columns);
    expect(Object.keys(sent?.data ?? {}).every((one) => ['id', ...columns].includes(one))).toBe(
      true,
    );
    expect(sent?.data).not.toHaveProperty('secret');
  });

  test('does not reach another tenant, or a token without a tenant', () => {
    expect(bucketsOf({ sub: 'mona', tenant_id: 'tenant-b' })).not.toContain(own()[0]);
    expect(bucketsOf({ sub: 'mona' })).not.toContain(own()[0]);
  });

  test('reaches another user of the tenant only if it belongs to the tenant', () => {
    const others = bucketsOf({ sub: 'sara', tenant_id: 'tenant-a' });
    expect(others.includes(own()[0] ?? '')).toBe(table.bucket === 'tenant');
  });

  test('leaves the device with its window', () => {
    expect(received(name, { in_window: 0n })).toHaveLength(table.windowed ? 0 : 1);
  });

  test('leaves the device when deleted only if it is a projection of live rows', () => {
    expect(received(name, { deleted_at: '2027-01-01T00:00:00Z' })).toHaveLength(table.live ? 0 : 1);
  });
});

describe('[F5.7] focus_sessions reach the devices of their user while open and 90 days after (02 §2.13, T5.7-01)', () => {
  test('are windowed on ended_at and in the bucket of their user', () => {
    const [sessions] = tables.filter(({ name }) => name === 'focus_sessions');
    expect(sessions).toMatchObject({ windowed: true, bucket: 'user', live: false });
    expect(TABLES.focus_sessions.sync.window).toEqual({ column: 'ended_at', days: 90 });
  });

  test('carry the running session to every device of the user, so another device can offer to move it', () => {
    const open = { mode: 'focus', state: 'active', ended_at: null, device_id: 'laptop' };
    const [sent] = received('focus_sessions', open);
    expect(sent?.data).toMatchObject(open);
    expect(bucketsOf({ sub: 'mona', tenant_id: 'tenant-a' })).toContain(sent?.bucket);
    expect(bucketsOf({ sub: 'sara', tenant_id: 'tenant-a' })).not.toContain(sent?.bucket);
  });

  test('leave the devices when the sweep takes an old ended session out of the window', () => {
    const ended = { state: 'ended', ended_at: '2026-09-01T10:00:00.000Z' };
    expect(received('focus_sessions', ended)).toHaveLength(1);
    expect(received('focus_sessions', { ...ended, in_window: 0n })).toEqual([]);
  });
});

describe('[F5.2] briefs reach the devices of their user for 30 days (02-architecture §2.13, T5.2-01)', () => {
  const [briefs] = tables.filter(({ name }) => name === 'briefs');

  test('are windowed and in the bucket of their user', () => {
    expect(briefs).toMatchObject({ windowed: true, bucket: 'user', live: false });
    expect(TABLES.briefs.sync.window).toEqual({ column: 'date', days: 30 });
  });

  test('leave the devices when the sweep takes them out of the window', () => {
    expect(received('briefs', { date: '2026-12-29' })).toHaveLength(1);
    expect(received('briefs', { date: '2026-11-01', in_window: 0n })).toEqual([]);
  });

  test("never reach another user's devices of the tenant", () => {
    const [sent] = received('briefs');
    expect(bucketsOf({ sub: 'sara', tenant_id: 'tenant-a' })).not.toContain(sent?.bucket);
  });

  test('carry what brief.markPlayed sets, so every device shows the brief as heard', () => {
    const [sent] = received('briefs', {
      played_at: '2026-12-29T06:05:00.000Z',
      listened_ms: 118_000n,
    });
    expect(sent?.data).toMatchObject({
      played_at: '2026-12-29T06:05:00.000Z',
      listened_ms: 118_000n,
    });
  });
});

describe('[F4.6] external calendars reach the devices of their user (02-architecture §2.13, T4.6-02)', () => {
  const byName = (name: string) => tables.find((table) => table.name === name);

  test('the calendars, without the cursor and the push channel, which stay on the server', () => {
    expect(byName('calendars')).toMatchObject({ windowed: false, bucket: 'user', live: false });
    const [sent] = received('calendars', {
      name: 'Work',
      color: 'teal',
      sync_token: 'cursor',
      external_id: 'primary',
      push_channel_id: 'channel',
      push_token_hash: new Uint8Array([1]),
      push_expires_at: '2027-01-09T00:00:00.000Z',
    });
    expect(sent?.data).toMatchObject({ name: 'Work', color: 'teal' });
    for (const column of [
      'sync_token',
      'external_id',
      'push_channel_id',
      'push_token_hash',
      'push_expires_at',
    ]) {
      expect(sent?.data, column).not.toHaveProperty(column);
    }
  });

  test('the events of −60 … +60 days, which the sweep turns on and off by start_at', () => {
    expect(byName('calendar_events')).toMatchObject({ windowed: true, bucket: 'user' });
    expect(TABLES.calendar_events.sync.window).toEqual({ column: 'start_at', days: 60, ahead: 60 });
    const event = { start_at: '2027-03-01T09:00:00.000Z', organizer_is_self: 0n };
    expect(received('calendar_events', event)).toHaveLength(1);
    expect(received('calendar_events', { ...event, in_window: 0n })).toEqual([]);
  });

  test("the events, calendars and links never reach another user's devices of the tenant", () => {
    const others = bucketsOf({ sub: 'sara', tenant_id: 'tenant-a' });
    for (const name of ['calendars', 'calendar_events', 'calendar_links']) {
      const [sent] = received(name);
      expect(others, name).not.toContain(sent?.bucket);
    }
  });

  test('the accounts, which name the credentials, never leave the server', () => {
    expect(byName('calendar_accounts')).toBeUndefined();
    expect(received('calendar_accounts')).toEqual([]);
  });
});

describe('[F3.6] memory_facts reach devices as a projection (02-architecture §2.13)', () => {
  const sent = (change: SqliteRow) =>
    received('memory_facts', { id: 'f', subject_type: 'person', fact: 'x', ...change });

  test.each(['suggested', 'accepted'])('a normal %s fact reaches its user', (status) => {
    expect(sent({ sensitivity: 'normal', status })).toHaveLength(1);
  });

  test.each([
    ['a sensitive fact (D-090)', { sensitivity: 'sensitive', status: 'accepted' }],
    ['a rejected suggestion (D-052)', { sensitivity: 'normal', status: 'rejected' }],
    ['a forgotten fact', { status: 'accepted', deleted_at: '2027-01-01T00:00:00Z' }],
  ])('%s stays on the server', (_, change: SqliteRow) => {
    expect(sent(change)).toEqual([]);
  });

  test('only the columns of the plan reach the device', () => {
    const [one] = sent({ sensitivity: 'normal', status: 'accepted' });
    expect(Object.keys(one?.data ?? {}).sort()).toEqual(
      [
        'id',
        'tenant_id',
        'user_id',
        'subject_type',
        'subject_id',
        'fact',
        'status',
        'source_item_id',
        'created_at',
      ].sort(),
    );
  });
});

describe.each(
  tables.filter(({ reference }) => reference).map((table) => [table.name, table] as const),
)('%s, rows of the system tenant', (name, table) => {
  const shared = (change: SqliteRow = {}) =>
    received(name, { tenant_id: SYSTEM_TENANT_ID, user_id: null, ...change });

  // The tenant query also puts them in the bucket of the system tenant, which no device has.
  const reaching = (claims: { sub: string; tenant_id: string }) => {
    const buckets = bucketsOf(claims);
    return shared().filter(({ bucket }) => buckets.includes(bucket));
  };

  test('reach the devices of every tenant, in one bucket that they share', () => {
    const [sent, ...more] = reaching({ sub: 'mona', tenant_id: 'tenant-a' });
    expect(more).toEqual([]);
    expect(sent?.table).toBe(name);
    expect(sent?.data).not.toHaveProperty('secret');
    expect(reaching({ sub: 'sara', tenant_id: 'tenant-b' }).map(({ bucket }) => bucket)).toEqual([
      sent?.bucket,
    ]);
  });

  test('leave the devices with their window', () => {
    expect(shared({ in_window: 0n }).length === 0).toBe(table.windowed);
  });
});

test('rows of the system tenant of a table that is not reference data reach no device', () => {
  expect(received('workspaces', { tenant_id: SYSTEM_TENANT_ID })).toHaveLength(1);
  expect(bucketsOf({ sub: 'mona', tenant_id: 'tenant-a' })).not.toContain(
    received('workspaces', { tenant_id: SYSTEM_TENANT_ID })[0]?.bucket,
  );
});

test('no table has the same name twice on a device', () => {
  const names = [SYNCED_TABLES, UPLOAD_TABLES, LOCAL_TABLES].flatMap(Object.keys);
  expect(new Set(names).size).toBe(names.length);
});

test('renders the tables of a device', () => {
  const rendered = renderTables([
    {
      name: 'tags',
      bucket: 'tenant',
      reference: false,
      windowed: false,
      rows: {},
      atLeast: {},
      live: false,
      columns: { name: 'text', uses: 'integer', pinned: 'integer' },
      decoding: { pinned: 'boolean' },
    },
  ]);
  expect(rendered).toContain(
    `  tags: {\n    name: 'text',\n    uses: 'integer',\n    pinned: 'integer',\n  },\n`,
  );
  // How a device reads what SQLite stores (§3.4.2).
  expect(rendered).toContain(`SYNCED_DECODING = {\n  tags: {\n    pinned: 'boolean',\n  },\n}`);
});

test('a device decodes booleans, JSON and lists, and nothing that stays on the server', () => {
  const { workspaces } = TABLES;
  const [table] = syncedTables({
    workspaces: { ...workspaces, sync: { ...workspaces.sync, onlyOnServer: ['vocabulary'] } },
  });
  expect(table?.decoding).toMatchObject({
    pulse_enabled: 'boolean',
    work_days: 'json',
    created_by: 'json',
  });
  expect(table?.decoding).not.toHaveProperty('vocabulary');
  expect(table?.decoding).not.toHaveProperty('name');
});

test('sends only the columns and the rows that the registry allows', () => {
  const { workspaces } = TABLES;
  const sync = {
    ...workspaces.sync,
    onlyOnServer: ['vocabulary'],
    rows: { kind: ['business', 'side'] },
  };
  const [table, ...none] = syncedTables({ workspaces: { ...workspaces, sync } });
  if (!table) throw new Error('No table');
  expect(none).toEqual([]);
  expect(table.columns).not.toHaveProperty('vocabulary');
  const { config: limited } = parseSyncConfig(renderStreams([table]), { defaultSchema: 'public' });
  const send = (kind: string) =>
    limited
      .hydrate({ hydrationState: DEFAULT_HYDRATION_STATE, sqlite: nodeSqlite(sqlite) })
      .evaluateRow({
        sourceTable: { connectionTag: 'default', schema: 'public', name: 'workspaces' },
        record: { id: '1', tenant_id: 'tenant-a', kind, name: 'x', vocabulary: 'secret' },
      });
  expect(send('business').map(({ data }) => data)).toEqual([
    { id: '1', tenant_id: 'tenant-a', kind: 'business', name: 'x' },
  ]);
  expect(send('side')).toHaveLength(1);
  expect(send('personal')).toEqual([]);
});

test('[T2.6-02] devices get the aliases of weight 0.2 and more, not the weak guesses (02 §2.13)', () => {
  const alias = (weight: number) =>
    received('entity_aliases', { id: '1', alias: 'ميدو', weight }).map(({ data }) => data['alias']);
  expect(alias(1)).toEqual(['ميدو']);
  expect(alias(0.2)).toEqual(['ميدو']);
  expect(alias(0.3)).toEqual(['ميدو']);
  expect(alias(0.1)).toEqual([]);
});
