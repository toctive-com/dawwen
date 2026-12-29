// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  badgeText,
  countsAsUnread,
  type InboxNotification,
  inboxDays,
  isUnread,
  titleWithCount,
  UNREAD_NOTIFICATIONS_SQL,
} from './inbox.js';

const row = (
  id: string,
  created_at: string,
  more: Partial<InboxNotification> = {},
): InboxNotification => ({
  id,
  kind: 'reminder',
  status: 'sent',
  read_at: null,
  created_at,
  ...more,
});

describe('the unread rule (F4.7 Behavior 4)', () => {
  test.each([
    ['an unread reminder', {}, true],
    ['a read one', { read_at: '2026-12-29T09:00:00.000Z', status: 'read' }, false],
    ['a dismissed one', { status: 'dismissed' }, false],
    ['a capture confirmation', { kind: 'capture_result' }, false],
    ['a queued one', { status: 'queued' }, true],
  ] as const)('%s', (_, more, counted) => {
    expect(countsAsUnread(row('a', '2026-12-29T09:00:00.000Z', more))).toBe(counted);
  });

  test('a capture confirmation is still unread in the list, but never counted', () => {
    const confirmation = row('a', '2026-12-29T09:00:00.000Z', { kind: 'capture_result' });
    expect(isUnread(confirmation)).toBe(true);
    expect(countsAsUnread(confirmation)).toBe(false);
  });

  test('the SQL is the reference query of F4.7', () => {
    expect(UNREAD_NOTIFICATIONS_SQL).toBe(
      "SELECT id, kind, status, read_at FROM notifications WHERE read_at IS NULL AND status <> 'dismissed' " +
        "AND kind NOT IN ('capture_result')",
    );
  });
});

describe('the days of the inbox (F4.3 Behavior 8)', () => {
  const now = new Date('2026-12-29T10:00:00.000Z');

  test("newest first, one group per day of the owner's zone, without dismissed or older rows", () => {
    const days = inboxDays(
      [
        row('old', '2026-11-20T10:00:00.000Z'),
        row('yesterday', '2026-12-28T09:00:00.000Z'),
        // 21:30 UTC is 23:30 in Cairo: still the 28th.
        row('late', '2026-12-28T21:30:00.000Z'),
        // 22:30 UTC on the 28th is 00:30 on the 29th in Cairo: today.
        row('after-midnight', '2026-12-28T22:30:00.000Z'),
        row('dismissed', '2026-12-29T08:00:00.000Z', { status: 'dismissed' }),
        row('today', '2026-12-29T08:00:00.000Z'),
      ],
      { zone: 'Africa/Cairo', now },
    );
    expect(days.map(({ day, daysAgo, rows }) => [day, daysAgo, rows.map(({ id }) => id)])).toEqual([
      ['2026-12-29', 0, ['today', 'after-midnight']],
      ['2026-12-28', 1, ['late', 'yesterday']],
    ]);
  });

  test('the 30th day back is still in, the 31st is out', () => {
    const days = inboxDays(
      [row('in', '2026-11-30T10:00:00.000Z'), row('out', '2026-11-29T10:00:00.000Z')],
      { zone: 'Africa/Cairo', now },
    );
    expect(days.flatMap(({ rows }) => rows.map(({ id }) => id))).toEqual(['in']);
    expect(days[0]?.daysAgo).toBe(29);
  });

  test('the same moment is ordered by id, so that the list does not jump', () => {
    const at = '2026-12-29T08:00:00.000Z';
    const days = inboxDays([row('a', at), row('b', at)], { zone: 'Africa/Cairo', now });
    expect(days[0]?.rows.map(({ id }) => id)).toEqual(['b', 'a']);
  });
});

describe('badges', () => {
  test.each([
    [0, ''],
    [-1, ''],
    [Number.NaN, ''],
    [1, '1'],
    [99, '99'],
    [100, '99+'],
  ])('%d is shown as "%s"', (count, text) => {
    expect(badgeText(count)).toBe(text);
  });

  test('with Arabic-Indic numerals (D-062)', () => {
    const arab = (value: number) => new Intl.NumberFormat('ar-EG-u-nu-arab').format(value);
    expect(badgeText(3, arab)).toBe('٣');
    expect(badgeText(250, arab)).toBe('٩٩+');
  });

  test('the title of a tab carries the count only when there is one', () => {
    expect(titleWithCount('الوارد · دوّن', '3')).toBe('(3) الوارد · دوّن');
    expect(titleWithCount('Inbox · Dawwen', '')).toBe('Inbox · Dawwen');
  });
});
