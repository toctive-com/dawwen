// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { serverOwnedColumns } from './server-owned.js';

test('devices never name the columns that the server keeps', () => {
  const owned = serverOwnedColumns();
  expect(owned['workspaces']).toEqual(['tenant_id', 'created_by']);
  expect(owned['user_settings']).toEqual(['tenant_id', 'user_id']);
  // Everything that devices only receive, except the id that a command can name.
  expect(owned['action_log']).toContain('before');
  expect(owned['sync_commands']).toContain('status');
  expect(owned['sync_commands']).not.toContain('id');
  // Never on devices: only what no table lets them set.
  expect(owned['devices']).toEqual(['tenant_id', 'user_id']);
});
