// SPDX-License-Identifier: AGPL-3.0-only
// The notification inbox (E4 F4.3 Behavior 8, T4.3-09): the last 30 days, newest first and grouped by day, with read,
// dismiss and the deep link of each notification. Reading and dismissing are offline commands, so the list and the
// badges change at once and the other devices follow when they sync. F4.7 mounts it as the Notifications segment of
// the Inbox (T4.7-03, T4.7-09).
import {
  countsAsUnread,
  dismissNotification,
  type InboxNotification,
  inboxDays,
  isUnread,
  NOTIFICATIONS_READ_MAX,
  readNotifications,
} from '@dawwen/core';
import type { Day } from '@dawwen/i18n';
import { useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import {
  Button,
  EmptyState,
  Icon,
  IconButton,
  ListItem,
  Skeleton,
  SPACING,
  Text,
  useAccent,
  useToast,
} from '@dawwen/ui';
import { router } from 'expo-router';
import { type ReactNode, useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { canonicalPathOf, LINK_NOT_FOUND } from '../shell/links';
import { useInboxNow, useReaderFormat } from './unread';

export interface NotificationRow extends InboxNotification {
  title: string | null;
  body: string | null;
  deep_link: string | null;
}

/** What the list shows. `inboxDays` leaves out dismissed rows and those past the window. */
export const NOTIFICATIONS_QUERY =
  'SELECT id, kind, status, read_at, title, body, deep_link, created_at FROM notifications ' +
  'ORDER BY created_at DESC, id DESC';

const SKELETON_ROWS = 3;
const DOT = 10;

/**
 * `whenEmpty` replaces the list and its own empty state when there is no notification: the Inbox shows its registered
 * empty state while Notifications is all it has (F4.7 Behavior 2).
 */
export function NotificationInbox({ whenEmpty }: { whenEmpty?: ReactNode }) {
  const { t } = useI18n();
  // While the database of the user opens, nothing can be read yet.
  const client = useSyncClient();
  return (
    <View style={styles.section} testID="notifications">
      {client ? (
        <Rows whenEmpty={whenEmpty} />
      ) : (
        <>
          <Header title={t('notifications.title')} />
          <Loading />
        </>
      )}
    </View>
  );
}

/** Runs a command; a refusal says so, and the list stays as the device has it. */
function useWrite() {
  const client = useSyncClient();
  const toast = useToast();
  const { t } = useI18n();
  return useCallback(
    async (work: (sync: NonNullable<typeof client>) => Promise<unknown>) => {
      if (!client) return;
      try {
        await work(client);
      } catch {
        toast.show({ message: t('notifications.failed'), tone: 'danger' });
      }
    },
    [client, toast, t],
  );
}

function Rows({ whenEmpty }: { whenEmpty: ReactNode }) {
  const { t } = useI18n();
  const { data, isLoading } = useQuery<NotificationRow>(NOTIFICATIONS_QUERY);
  const { hasSynced } = useSyncStatus();
  const { format, timeZone } = useReaderFormat();
  const write = useWrite();
  // At most 30 days of rows: grouping them again at each tick costs nothing, and "today" stays today. The badge counts
  // with the same clock and window (`useUnreadCount`).
  const now = useInboxNow();
  const days = inboxDays(data, { zone: timeZone, now });
  const unread = days.flatMap(({ rows }) => rows.filter(isUnread).map(({ id }) => id));
  // The number is the badge's: capture confirmations are unread, but never counted (F4.7 Behavior 4).
  const counted = days.reduce(
    (sum, { rows }) => sum + rows.filter((row) => countsAsUnread(row, now)).length,
    0,
  );

  const read = (ids: readonly string[]) =>
    write(async (client) => {
      for (let start = 0; start < ids.length; start += NOTIFICATIONS_READ_MAX) {
        await client.write(readNotifications, {
          ids: ids.slice(start, start + NOTIFICATIONS_READ_MAX),
        });
      }
    });
  const dismiss = (id: string) => write((client) => client.write(dismissNotification, { id }));
  const open = (row: NotificationRow) => {
    if (isUnread(row)) void read([row.id]);
    const path = row.deep_link === null ? LINK_NOT_FOUND : canonicalPathOf(row.deep_link);
    // A link to a place this build does not have stays here: the notification is read, nothing else happens.
    if (path !== LINK_NOT_FOUND) router.navigate(path);
  };

  const header = (
    <Header
      title={t('notifications.title')}
      {...(unread.length > 0 && { onReadAll: () => void read(unread) })}
      count={counted}
    />
  );
  // What the device already has shows at once, also offline. Nothing before the first complete sync is no answer yet.
  if (isLoading || (data.length === 0 && !hasSynced)) {
    return (
      <>
        {header}
        <Loading />
      </>
    );
  }
  if (days.length === 0) {
    if (whenEmpty !== undefined) return whenEmpty;
    return (
      <>
        {header}
        <View testID="notifications-empty">
          <EmptyState
            icon="inbox"
            title={t('notifications.empty_title')}
            message={t('notifications.empty_message')}
          />
        </View>
      </>
    );
  }
  return (
    <>
      {header}
      {days.map(({ day, rows }) => (
        <View key={day} style={styles.day} testID={`notifications-day-${day}`}>
          <Text variant="label" color="muted" isHeading>
            {format.relativeDay(day as Day, { now, dayStart: '00:00' })}
          </Text>
          <View role="list">
            {rows.map((row) => (
              <View key={row.id} role="listitem">
                <NotificationItem
                  row={row}
                  subtitle={format.phrases(
                    [row.body ?? '', format.time(new Date(row.created_at))].filter(Boolean),
                  )}
                  onOpen={() => open(row)}
                  onRead={() => void read([row.id])}
                  onDismiss={() => void dismiss(row.id)}
                />
              </View>
            ))}
          </View>
        </View>
      ))}
    </>
  );
}

function Header({
  title,
  count = 0,
  onReadAll,
}: {
  title: string;
  count?: number;
  onReadAll?: () => void;
}) {
  const { t } = useI18n();
  return (
    <View style={styles.header}>
      <View style={styles.headerTitle}>
        <Text variant="heading" isHeading>
          {title}
        </Text>
        {/* Screen readers hear how many are new; the dots say it to the eye. */}
        <Text variant="caption" color="muted" testID="notifications-unread-count">
          {t('notifications.unread_count', { count })}
        </Text>
      </View>
      {onReadAll && (
        <Button
          kind="quiet"
          icon="check"
          label={t('notifications.mark_all_read')}
          onPress={onReadAll}
          testID="notifications-read-all"
        />
      )}
    </View>
  );
}

function NotificationItem({
  row,
  subtitle,
  onOpen,
  onRead,
  onDismiss,
}: {
  row: NotificationRow;
  subtitle: string;
  onOpen: () => void;
  onRead: () => void;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  const { accent } = useAccent();
  const isNew = isUnread(row);
  return (
    <ListItem
      title={row.title ?? t('notifications.untitled')}
      subtitle={subtitle}
      leading={
        isNew ? (
          <View
            role="img"
            aria-label={t('notifications.unread')}
            testID={`notification-unread-${row.id}`}
          >
            <Icon name="circle-dot" size={DOT + 6} color={accent} />
          </View>
        ) : (
          <View style={styles.readSpace} />
        )
      }
      trailing={
        <IconButton
          icon="x"
          label={t('notifications.dismiss')}
          onPress={onDismiss}
          testID={`notification-dismiss-${row.id}`}
        />
      }
      onPress={onOpen}
      // A swipe from the start reads it, one from the end dismisses it; screen readers get both in their menu.
      {...(isNew && {
        startAction: {
          label: t('notifications.mark_read'),
          icon: 'check' as const,
          tone: 'success' as const,
          onAction: onRead,
        },
      })}
      endAction={{
        label: t('notifications.dismiss'),
        icon: 'x',
        tone: 'danger',
        onAction: onDismiss,
      }}
      testID={`notification-${row.id}`}
    />
  );
}

function Loading() {
  const { t } = useI18n();
  return (
    <View
      aria-busy
      aria-label={t('notifications.loading')}
      role="progressbar"
      testID="notifications-loading"
    >
      {Array.from({ length: SKELETON_ROWS }, (_, n) => (
        <View key={n} style={styles.skeletonRow}>
          <Skeleton width={DOT + 6} height={DOT + 6} radius="full" />
          <Skeleton width="60%" />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', gap: SPACING.md },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  headerTitle: { flex: 1, minWidth: 160 },
  day: { gap: SPACING.xs },
  readSpace: { width: DOT + 6 },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: 56,
    paddingHorizontal: SPACING.lg,
  },
});
