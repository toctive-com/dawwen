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

test('does not pass when the plan has another form', () => {
  expect(checkTables('# 02', TABLES)).toEqual(['The table of §2.13 was not found']);
});
