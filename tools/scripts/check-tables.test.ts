// SPDX-License-Identifier: AGPL-3.0-only
import { type TableEntry, TABLES } from '@dawwen/db';
import { expect, test } from 'vitest';
import { checkTables } from './check-tables.ts';

const plan = `### 2.13 Sync scope

| Table | Dir. | Server-owned columns | Window rule | Bucket |
|---|---|---|---|---|
| \`workspaces\`, \`tags\` | both | \`created_by\` | all non-purged | tenant |
| \`action_log\` | down | all | \`at\` within 7 days | user |

### 2.14 Next
| \`tenants\` | both | — | — | tenant |
`;
const { workspaces, action_log, tenants } = TABLES;
const check = (tables: Record<string, TableEntry>) => checkTables(plan, tables);

test('accepts what the plan says', () => {
  expect(check({ workspaces, action_log, tenants })).toEqual([]);
});

test('finds every difference', () => {
  const sync = { direction: 'both', bucket: 'user', serverOwned: ['id'] } as const;
  expect(
    check({ action_log: { ...action_log, sync }, workspaces: tenants, users: workspaces }),
  ).toEqual([
    'action_log: direction "both", but the plan has "down"',
    'action_log: server-owned columns "id", but the plan has "all"',
    'action_log: window "none", but the plan has "7"',
    'workspaces: is in the plan for devices',
    'users: is not in the plan for devices',
  ]);
});

test('a table named inside the parentheses of another row is not that row', () => {
  const mentioned = `### 2.13 Sync scope
| \`action_log\` | down | all | \`at\` within 7 days | user |
| \`local_kv\` (settings; \`action_log\` rows are never copied here) | local | — | — | — |
### 2.14 Next
`;
  expect(checkTables(mentioned, { action_log })).toEqual([]);
});

test('a projection of the plan keeps the tenant_id that every stream filters by', () => {
  const projection = `### 2.13 Sync scope
| \`action_log\` (projection) | down | all | within 7 days; columns \`id, at, in_window, user_id, seq, command, entity_type, entity_id, group_id, before, after, inverse, redacted_at, explanation\` | user |
### 2.14 Next
`;
  expect(checkTables(projection, { action_log })).toEqual([]);
});

test('[T5.2-01] "all except" names the only columns on devices that a device may set', () => {
  const { briefs } = TABLES;
  const except = (columns: string) => `### 2.13 Sync scope
| \`briefs\` | down (+ a command) | all except ${columns} | \`date\` within 30 days | user |
### 2.14 Next
`;
  expect(checkTables(except('`played_at`, `listened_ms`'), { briefs })).toEqual([]);
  expect(checkTables(except('`played_at`'), { briefs })).toEqual([
    'briefs: server-owned columns "all except listened_ms,played_at", but the plan has "all except played_at"',
  ]);
  const sync = { ...briefs.sync, serverOwned: 'all' } as const;
  expect(
    checkTables(except('`played_at`, `listened_ms`'), { briefs: { ...briefs, sync } }),
  ).toEqual([
    'briefs: server-owned columns "all", but the plan has "all except listened_ms,played_at"',
  ]);
});

test('[T4.6-02] "all except" stops before the columns that the plan keeps on the server', () => {
  const { calendars } = TABLES;
  const row = (kept: string) => `### 2.13 Sync scope
| \`calendars\` | both | all except \`workspace_id\`, \`color\` (${kept} not synced) | all | user |
### 2.14 Next
`;
  const hidden =
    '`sync_token`, `external_id`, `push_channel_id`, `push_token_hash`, `push_expires_at`';
  expect(checkTables(row(hidden), { calendars })).toEqual([]);
  // A column that devices get, but that the plan keeps on the server, is still found.
  expect(checkTables(row(`${hidden}, \`name\``), { calendars })).toEqual([
    'calendars: name goes to devices, but the plan keeps it on the server',
  ]);
});

test('does not pass when the plan has another form', () => {
  expect(checkTables('# 02', TABLES)).toEqual(['The table of §2.13 was not found']);
});

test('finds columns and rows that the plan keeps on the server', () => {
  const limited = `### 2.13 Sync scope
| \`workspaces\` | both | \`created_by\` (\`vocabulary\` not synced) | \`kind='business'\`, \`color IN ('red')\` | tenant |
| \`action_log\` | down | all | 7 days; within 7 days; columns \`id, at, in_window, tenant_id, user_id, seq, command, entity_type, entity_id, group_id, before, after, inverse, redacted_at\` | user |
### 2.14 Next
`;
  expect(checkTables(limited, { workspaces, action_log })).toEqual([
    'workspaces: vocabulary goes to devices, but the plan keeps it on the server',
    'workspaces: the plan sends only some rows, by kind',
    'workspaces: the plan sends only some rows, by color',
    'action_log: explanation goes to devices, but the plan keeps it on the server',
  ]);
  const sync = {
    ...workspaces.sync,
    onlyOnServer: ['vocabulary'],
    rows: { kind: ['business'], color: ['red'] },
  };
  expect(checkTables(limited, { workspaces: { ...workspaces, sync } })).toEqual([]);
});

test('a least value of the registry answers a condition of the plan', () => {
  const plan = `### 2.13 Sync scope
| \`entity_aliases\` | down | all | \`weight ≥ 0.2\` | tenant |
### 2.14 Next
`;
  const { entity_aliases } = TABLES;
  if (!entity_aliases?.sync) throw new Error('entity_aliases is not synced');
  expect(checkTables(plan, { entity_aliases })).toEqual([]);
  const sync = { ...entity_aliases.sync, atLeast: {} };
  expect(checkTables(plan, { entity_aliases: { ...entity_aliases, sync } })).toEqual([
    'entity_aliases: the plan sends only some rows, by weight',
  ]);
});
