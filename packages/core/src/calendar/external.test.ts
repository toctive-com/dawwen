// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { DEVICE_ROWS } from '../sync/rows.js';
import { CALENDAR_NAME_MAX, calendarHolds } from './external.js';

const calendar = {
  id: '019b0000-0000-7000-8000-000000000001',
  tenant_id: '019b0000-0000-7000-8000-000000000002',
  user_id: '019b0000-0000-7000-8000-000000000003',
  account_id: '019b0000-0000-7000-8000-000000000004',
  name: 'الشغل',
  created_at: '2027-01-02T08:00:00.000Z',
  updated_at: '2027-01-02T08:00:00.000Z',
};

test('[D-068] the "Dawwen" calendar is always written to; another one only when opted in (D-081)', () => {
  expect(calendarHolds({ is_dawwen_target: true, sync_direction: 'read_write' })).toBe(true);
  expect(calendarHolds({ is_dawwen_target: true, sync_direction: 'read' })).toBe(false);
  expect(calendarHolds({ is_dawwen_target: false, sync_direction: 'read' })).toBe(true);
  expect(calendarHolds({ is_dawwen_target: false, sync_direction: 'read_write' })).toBe(true);
});

test('[F4.6] a calendar on a device is read-only, unmapped and not the target by default', () => {
  expect(DEVICE_ROWS.calendars.parse(calendar)).toMatchObject({
    sync_direction: 'read',
    is_dawwen_target: false,
    workspace_id: null,
    color: null,
  });
});

test('[F4.6] a device refuses the rows that Postgres refuses', () => {
  const parse = (change: Record<string, unknown>) =>
    DEVICE_ROWS.calendars.safeParse({ ...calendar, ...change }).success;
  expect(parse({ is_dawwen_target: true })).toBe(false);
  expect(parse({ is_dawwen_target: true, sync_direction: 'read_write' })).toBe(true);
  expect(parse({ name: '' })).toBe(false);
  expect(parse({ name: 'x'.repeat(CALENDAR_NAME_MAX + 1) })).toBe(false);
  expect(parse({ color: 'teal' })).toBe(true);
  expect(parse({ color: '#00ff00' })).toBe(false);
  // The cursor never reaches a device, so a row with it is not a device row.
  expect(parse({ sync_token: 'cursor' })).toBe(false);
});
