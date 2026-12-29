// SPDX-License-Identifier: AGPL-3.0-only
// The notification inbox (E4 F4.3 Behavior 8, T4.3-09) and its unread count (F4.7 Behavior 4): the rows of the last 30
// days, newest first, grouped by the owner's day; the count is computed from what the device holds, so it works offline
// and with notifications turned off in the OS (F4.3 "Edge cases").
import { windowEdges } from '../sync/window.js';
import { daysBetween, isoDate, localDateOf } from '../time/zone.js';

/** The days that devices hold (02 §2.13, the `notifications` window). */
export const NOTIFICATION_INBOX_DAYS = 30;

/**
 * Whether a notification is in the inbox at `now`: in the sync window, 30 × 24 hours back, with the edges that the
 * nightly sweep applies (`windowEdges`). The list and the badges both use it, so a row that the sweep has not removed
 * yet is neither shown nor counted.
 */
export const isInInbox = (row: Pick<InboxNotification, 'created_at'>, now: Date): boolean =>
  new Date(row.created_at) >= windowEdges({ days: NOTIFICATION_INBOX_DAYS }, now).from;

/**
 * Capture confirmations need no action and are read when their toast or push is seen (F2.7 Behavior 3c): they never
 * count towards a badge.
 */
export const UNCOUNTED_NOTIFICATION_KINDS: readonly string[] = ['capture_result'];

/** What the inbox reads of a notification. */
export interface InboxNotification {
  id: string;
  kind: string;
  status: string;
  read_at: string | null;
  /** ISO 8601 in UTC. */
  created_at: string;
}

/**
 * The rows that may count towards the badges (F4.7 Behavior 4): `read_at IS NULL AND status <> 'dismissed' AND kind <>
 * 'capture_result'`. A device holds only the user's own rows, so the SQL needs no user. The badge is the number of them
 * that `countsAsUnread` keeps, which also applies the window of the inbox at the moment it counts.
 */
export const UNREAD_NOTIFICATIONS_SQL =
  'SELECT id, kind, status, read_at, created_at FROM notifications ' +
  "WHERE read_at IS NULL AND status <> 'dismissed' " +
  `AND kind NOT IN (${UNCOUNTED_NOTIFICATION_KINDS.map((kind) => `'${kind}'`).join(', ')})`;

/** Whether a row counts towards the badges at `now`: the rule of `UNREAD_NOTIFICATIONS_SQL`, in the inbox's window. */
export const countsAsUnread = (
  row: Pick<InboxNotification, 'kind' | 'status' | 'read_at' | 'created_at'>,
  now: Date,
) =>
  row.read_at === null &&
  row.status !== 'dismissed' &&
  !UNCOUNTED_NOTIFICATION_KINDS.includes(row.kind) &&
  isInInbox(row, now);

/** Not read yet, whatever its kind: the row shows the unread mark and "mark all read" reads it. */
export const isUnread = (row: Pick<InboxNotification, 'status' | 'read_at'>) =>
  row.read_at === null && row.status !== 'dismissed';

/** One day of the inbox. `day` is `YYYY-MM-DD` in the owner's time zone; `daysAgo` 0 is today. */
export interface InboxDay<Row> {
  day: string;
  daysAgo: number;
  rows: Row[];
}

/**
 * The inbox as it is shown: dismissed rows left out, the rest newest first, in one group per day of `zone`, the newest
 * day first. Rows outside the window (`isInInbox`), which the sync sweep has not removed yet, are left out too, as
 * they are from the badges.
 */
export function inboxDays<Row extends InboxNotification>(
  rows: readonly Row[],
  { zone, now }: { zone: string; now: Date },
): InboxDay<Row>[] {
  const today = localDateOf(now, zone);
  const days = new Map<string, InboxDay<Row>>();
  const shown = rows
    .filter((row) => row.status !== 'dismissed' && isInInbox(row, now))
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  for (const row of shown) {
    const date = localDateOf(new Date(row.created_at), zone);
    const day = isoDate(date);
    let group = days.get(day);
    if (!group) {
      group = { day, daysAgo: daysBetween(date, today), rows: [] };
      days.set(day, group);
    }
    group.rows.push(row);
  }
  return [...days.values()];
}

/** The most a badge shows as a number; more is "99+" (F4.7 "Edge cases"). */
export const BADGE_MAX = 99;

/**
 * The text of a badge: nothing for 0, the number up to `BADGE_MAX`, then "99+". `formatNumber` writes the digits of the
 * user's numerals (D-062), so "٩٩+" with Arabic-Indic ones.
 */
export function badgeText(count: number, formatNumber: (value: number) => string = String): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  return count > BADGE_MAX ? `${formatNumber(BADGE_MAX)}+` : formatNumber(Math.floor(count));
}

/** The title of a browser tab with the unread count before it, as "(3) الوارد · دوّن"; the bare title without any. */
export function titleWithCount(title: string, badge: string): string {
  return badge === '' ? title : `(${badge}) ${title}`;
}
