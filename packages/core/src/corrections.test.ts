// SPDX-License-Identifier: AGPL-3.0-only
// The device checks the same shapes as the database (corrections.ts of packages/db, tested in
// corrections.integration.test.ts).
import { expect, test } from 'vitest';
import { CORRECTION_SNIPPET_MAX } from './corrections.js';
import { DEVICE_ROWS } from './sync/rows.js';

const [TENANT, WORKSPACE, ITEM, GROUP, ROW, OTHER] = [1, 2, 3, 4, 5, 6].map(
  (n) => `0190a1b2-0000-7000-8000-00000000000${n}`,
);
const correction = (fields: Record<string, unknown> = {}) =>
  DEVICE_ROWS.corrections.safeParse({
    id: ROW,
    tenant_id: TENANT,
    created_at: '2026-12-31T10:00:00.000Z',
    updated_at: '2026-12-31T10:00:00.000Z',
    workspace_id: WORKSPACE,
    item_id: ITEM,
    action_group_id: GROUP,
    field: 'workspace',
    ai_value: OTHER,
    user_value: WORKSPACE,
    ...fields,
  });

test('[F2.8-AC1] a device writes a correction; the optional ids and the server-owned columns start empty', () => {
  const parsed = correction();
  expect(parsed.success).toBe(true);
  expect(parsed.data).toMatchObject({
    capture_id: null,
    extraction_item_id: null,
    context_snippet: null,
    embedding_id: null,
    applied_at: null,
    in_window: true,
  });
  // The side that was empty is JSON null.
  expect(correction({ field: 'project', ai_value: null }).success).toBe(true);
  expect(correction({ field: 'tags', user_value: ['ضرايب'] }).success).toBe(true);
});

test('[§2.6] the field is a lowercase name and the snippet 1 to 200 characters, as the database checks', () => {
  expect(correction({ context_snippet: 'ب'.repeat(CORRECTION_SNIPPET_MAX) }).success).toBe(true);
  expect(correction({ context_snippet: 'ب'.repeat(CORRECTION_SNIPPET_MAX + 1) }).success).toBe(
    false,
  );
  expect(correction({ context_snippet: '' }).success).toBe(false);
  expect(correction({ field: 'Due Date' }).success).toBe(false);
  expect(correction({ field: '' }).success).toBe(false);
});

test('[§2.6] the workspace, the item and the action group are required', () => {
  for (const column of ['workspace_id', 'item_id', 'action_group_id']) {
    expect(correction({ [column]: undefined }).success, column).toBe(false);
  }
  expect(correction({ unknown: 1 }).success).toBe(false);
});
