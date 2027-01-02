// SPDX-License-Identifier: AGPL-3.0-only
// The device checks the same shapes as the database (focus.ts of packages/db, tested in focus.integration.test.ts).
import { expect, test } from 'vitest';
import { DEVICE_ROWS } from '../sync/rows.js';
import { FOCUS_NEXT_STEP_MAX } from './row.js';

const [TENANT, USER, WORKSPACE, DEVICE, ITEM, SESSION, EARLIER] = [1, 2, 3, 4, 5, 6, 7].map(
  (n) => `0190a1b2-0000-7000-8000-00000000000${n}`,
);
const START = '2026-12-29T09:00:00.000Z';
const session = (fields: Record<string, unknown> = {}) =>
  DEVICE_ROWS.focus_sessions.safeParse({
    id: SESSION,
    tenant_id: TENANT,
    created_at: START,
    updated_at: START,
    user_id: USER,
    workspace_id: WORKSPACE,
    device_id: DEVICE,
    mode: 'focus',
    started_at: START,
    ...fields,
  });
const ENDED = { state: 'ended', ended_at: '2026-12-29T09:50:00.000Z' } as const;

test('[F5.7] a device starts a session: active, unpaused, without end, outcome, item or next step', () => {
  const parsed = session();
  expect(parsed.success).toBe(true);
  expect(parsed.data).toMatchObject({
    state: 'active',
    paused_ms: 0,
    item_id: null,
    planned_end_at: null,
    ended_at: null,
    outcome: null,
    next_step: null,
    continued_from_id: null,
    in_window: true,
  });
  expect(session({ item_id: ITEM, planned_end_at: '2026-12-29T09:50:00.000Z' }).success).toBe(true);
  expect(session({ mode: 'timer' }).success).toBe(true);
  expect(session({ mode: 'pomodoro' }).success).toBe(false);
});

test('[§2.7] a session has ended_at exactly when it has ended, and only then an outcome', () => {
  expect(session({ ...ENDED, outcome: 'done' }).success).toBe(true);
  expect(session({ ...ENDED }).success).toBe(true);
  expect(session({ state: 'ended' }).success).toBe(false);
  expect(session({ ended_at: ENDED.ended_at }).success).toBe(false);
  expect(session({ state: 'paused', ended_at: ENDED.ended_at }).success).toBe(false);
  expect(session({ outcome: 'partial' }).success).toBe(false);
  expect(session({ state: 'paused', outcome: 'abandoned' }).success).toBe(false);
});

test('[§2.7] a session ends no earlier, and is planned to end later, than it started', () => {
  expect(session({ state: 'ended', ended_at: START }).success).toBe(true);
  expect(session({ state: 'ended', ended_at: '2026-12-29T08:59:59.999Z' }).success).toBe(false);
  expect(session({ planned_end_at: START }).success).toBe(false);
});

test('[§2.7] paused time, the next step and the continuation keep the limits of the database', () => {
  expect(session({ paused_ms: -1 }).success).toBe(false);
  expect(session({ paused_ms: 1.5 }).success).toBe(false);
  expect(session({ next_step: '' }).success).toBe(false);
  expect(session({ next_step: 'ن'.repeat(FOCUS_NEXT_STEP_MAX) }).success).toBe(true);
  expect(session({ next_step: 'ن'.repeat(FOCUS_NEXT_STEP_MAX + 1) }).success).toBe(false);
  expect(session({ continued_from_id: EARLIER }).success).toBe(true);
  expect(session({ continued_from_id: SESSION }).success).toBe(false);
});
