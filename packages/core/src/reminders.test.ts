// SPDX-License-Identifier: AGPL-3.0-only
// The device checks the same shapes as the database (notify.ts of packages/db, tested in notify.integration.test.ts).
import { expect, test } from 'vitest';
import { notifyChannelSchema, reminderStatusSchema } from './enums.js';
import { NOTIFICATION_KIND_PATTERN, reminderRuleHolds, snoozeHolds } from './reminders.js';
import { DEVICE_ROWS } from './sync/rows.js';

const TENANT = '0190a1b2-0000-7000-8000-000000000001';
const [ITEM, REMINDER, NOTIFICATION, USER] = [
  '0190a1b2-0000-7000-8000-000000000002',
  '0190a1b2-0000-7000-8000-000000000003',
  '0190a1b2-0000-7000-8000-000000000004',
  '0190a1b2-0000-7000-8000-000000000005',
];
const stamps = {
  tenant_id: TENANT,
  created_at: '2026-12-29T10:00:00.000Z',
  updated_at: '2026-12-29T10:00:00.000Z',
} as const;

const reminder = DEVICE_ROWS.reminders.parse({
  ...stamps,
  id: REMINDER,
  item_id: ITEM,
  fire_at: '2026-12-29T16:00:00.000Z',
  rule: 'absolute',
});
const notification = DEVICE_ROWS.notifications.parse({
  ...stamps,
  id: NOTIFICATION,
  user_id: USER,
  kind: 'reminder',
  dedupe_key: `reminder:${REMINDER}`,
});

test('[F4.3] a new reminder and notification on a device get the defaults of the database', () => {
  expect(reminder).toMatchObject({
    offset_min: null,
    anchor: null,
    channel_pref: [],
    status: 'scheduled',
    snoozed_until: null,
    in_window: true,
  });
  expect(notification).toMatchObject({
    channels: [],
    status: 'queued',
    read_at: null,
    in_window: true,
  });
});

test('[F4.3] a reminder has the offset and the prayer of its rule, and no other', () => {
  const cases = [
    [{ rule: 'absolute', offset_min: null, anchor: null }, true],
    [{ rule: 'absolute', offset_min: 15, anchor: null }, false],
    [{ rule: 'absolute', offset_min: null, anchor: 'asr' }, false],
    [{ rule: 'relative_to_due', offset_min: 15, anchor: null }, true],
    [{ rule: 'relative_to_due', offset_min: 0, anchor: null }, true],
    [{ rule: 'relative_to_due', offset_min: null, anchor: null }, true],
    [{ rule: 'relative_to_due', offset_min: -5, anchor: null }, false],
    [{ rule: 'relative_to_due', offset_min: 15, anchor: 'asr' }, false],
    [{ rule: 'prayer_anchor', offset_min: 10, anchor: 'maghrib' }, true],
    [{ rule: 'prayer_anchor', offset_min: -15, anchor: 'fajr' }, true],
    [{ rule: 'prayer_anchor', offset_min: null, anchor: 'asr' }, false],
    [{ rule: 'prayer_anchor', offset_min: 10, anchor: null }, false],
  ] as const;
  for (const [fields, holds] of cases) {
    expect(reminderRuleHolds(fields), JSON.stringify(fields)).toBe(holds);
    expect(DEVICE_ROWS.reminders.safeParse({ ...reminder, ...fields }).success).toBe(holds);
  }
});

test('[F4.3] only a snoozed reminder needs snoozed_until', () => {
  for (const status of reminderStatusSchema.options) {
    expect(snoozeHolds(status, null)).toBe(status !== 'snoozed');
    expect(snoozeHolds(status, '2026-12-29T17:00:00.000Z')).toBe(true);
  }
  expect(DEVICE_ROWS.reminders.safeParse({ ...reminder, status: 'snoozed' }).success).toBe(false);
});

test('[F4.3] channels are the known ones', () => {
  expect(
    DEVICE_ROWS.reminders.safeParse({ ...reminder, channel_pref: notifyChannelSchema.options })
      .success,
  ).toBe(true);
  expect(DEVICE_ROWS.reminders.safeParse({ ...reminder, channel_pref: ['sms'] }).success).toBe(
    false,
  );
  expect(DEVICE_ROWS.notifications.safeParse({ ...notification, channels: ['sms'] }).success).toBe(
    false,
  );
});

test('[F4.3] a notification kind is a lowercase name, and a read notification has its time', () => {
  const kind = new RegExp(NOTIFICATION_KIND_PATTERN);
  for (const name of ['reminder', 'capture_result', 'morning_brief']) {
    expect(kind.test(name)).toBe(true);
  }
  for (const name of ['', 'Reminder', 'capture-result', '1kind']) {
    expect(kind.test(name)).toBe(false);
    expect(DEVICE_ROWS.notifications.safeParse({ ...notification, kind: name }).success).toBe(
      false,
    );
  }
  const valid = (row: Record<string, unknown>) =>
    DEVICE_ROWS.notifications.safeParse({ ...notification, ...row }).success;
  expect(valid({ status: 'read' })).toBe(false);
  expect(valid({ status: 'read', read_at: '2026-12-29T16:01:00.000Z' })).toBe(true);
  expect(valid({ status: 'dismissed' })).toBe(true);
  expect(valid({ priority: 5 })).toBe(false);
  expect(valid({ dedupe_key: '' })).toBe(false);
});
