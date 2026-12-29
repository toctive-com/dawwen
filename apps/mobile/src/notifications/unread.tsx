// SPDX-License-Identifier: AGPL-3.0-only
// The unread count of the notification inbox (F4.3 Behavior 8, F4.7 Behavior 4), from what the device holds: it is right
// offline, and with notifications turned off in the OS. The same count goes on the app icon and the title of the tab.
import {
  badgeText,
  countsAsUnread,
  DEFAULT_ZONE,
  type InboxNotification,
  UNREAD_NOTIFICATIONS_SQL,
} from '@dawwen/core';
import { createFormat, type Format, type Numerals } from '@dawwen/i18n';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { showUnreadCount } from './app-badge';

type UnreadRow = Pick<InboxNotification, 'id' | 'kind' | 'status' | 'read_at' | 'created_at'>;

/** How often the inbox and the badges look at the clock again: a row leaves both as it leaves the window. */
export const INBOX_CLOCK_MS = 60_000;

/** The moment that the inbox and the badges count from, renewed every `INBOX_CLOCK_MS`. */
export function useInboxNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), INBOX_CLOCK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * The rows that count, in the window of the inbox at `now` (`countsAsUnread`): the badge never counts a row that the
 * inbox does not show. The query already leaves the other rows out.
 */
export function useUnreadCount(now: Date): number {
  const { data } = useQuery<UnreadRow>(UNREAD_NOTIFICATIONS_SQL);
  return useMemo(() => data.filter((row) => countsAsUnread(row, now)).length, [data, now]);
}

interface ReaderRow {
  timezone: string | null;
  numerals: string | null;
}

export const READER_QUERY = 'SELECT timezone, numerals FROM user_settings LIMIT 1';

/**
 * How the owner reads days, times and numbers: their time zone and digits (D-062) from the synced settings, in the
 * language of the interface. Cairo and Western digits until the settings arrive.
 */
export function useReaderFormat(): { format: Format; timeZone: string } {
  const { locale } = useI18n();
  const { data } = useQuery<ReaderRow>(READER_QUERY);
  const timeZone = data[0]?.timezone ?? DEFAULT_ZONE;
  const numerals: Numerals = data[0]?.numerals === 'arab' ? 'arab' : 'latn';
  const format = useMemo(
    () => createFormat({ locale, numerals, timeZone }),
    [locale, numerals, timeZone],
  );
  return { format, timeZone };
}

/**
 * Puts the unread count on the app icon (iOS, Android) or before the title of the tab (web) while the owner is signed
 * in, and takes it away when they sign out. Nothing until the database of the user is open.
 */
export function UnreadBadge() {
  return useSyncClient() ? <Badge /> : null;
}

function Badge() {
  const count = useUnreadCount(useInboxNow());
  const { format } = useReaderFormat();
  const badge = badgeText(count, (value) => format.number(value));
  useEffect(() => {
    showUnreadCount(count, badge);
  }, [count, badge]);
  useEffect(() => () => showUnreadCount(0, ''), []);
  return null;
}
