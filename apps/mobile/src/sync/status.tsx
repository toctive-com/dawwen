// SPDX-License-Identifier: AGPL-3.0-only
// What the user sees of sync (docs/plan F0.5 "Sync status UX", T0.5-10): a small indicator that opens the details, the
// "update required" banner, and the `sync_rejected` notice. None of it stops the user: the screen below keeps working.
import {
  Button,
  Icon,
  RADII,
  Sheet,
  SPACING,
  StatusButton,
  type StatusButtonProps,
  Text,
  useTheme,
  useToast,
} from '@dawwen/ui';
import { createFormat } from '@dawwen/i18n';
import {
  isRejectedNoticeDue,
  syncIndicator,
  type SyncIndicator,
  type SyncState,
  useSyncClient,
  useSyncStatus,
  waitingForUpdate,
} from '@dawwen/sync/client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '../auth/provider';
import { useI18n } from '../i18n';
import { lostEditsOf } from './lost-edits';
import { useSyncStart } from './provider';

/** Times of sync are shown in Cairo time (F0.5), whatever the zone of the device. */
const SYNC_TIME_ZONE = 'Africa/Cairo';

const LOOKS: Record<SyncIndicator, Pick<StatusButtonProps, 'icon' | 'tone'>> = {
  synced: { icon: 'cloud-check', tone: 'success' },
  syncing: { icon: 'cloud-sync', tone: 'neutral' },
  offline: { icon: 'cloud-off', tone: 'neutral' },
  error: { icon: 'cloud-alert', tone: 'danger' },
};

function useIndicatorText(state: SyncState): string {
  const { t } = useI18n();
  const indicator = syncIndicator(state);
  if (indicator === 'offline' && state.pending > 0) {
    return t('sync.offline_pending', { count: state.pending });
  }
  return t(`sync.${indicator}`);
}

/**
 * Above the screens of a signed-in user, inside the `ToastProvider`. Nothing while the database opens; the error state
 * while it could not be opened (provider.tsx tries again, and at once when pressed).
 */
export function SyncStatus() {
  const client = useSyncClient();
  const { failed, retry } = useSyncStart();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  if (client) return <SyncStatusOf />;
  if (!failed) return null;
  return (
    <View pointerEvents="box-none" style={[styles.top, { top: insets.top + SPACING.sm }]}>
      <StatusButton label={t('sync.error')} {...LOOKS.error} onPress={retry} testID="sync-status" />
    </View>
  );
}

function SyncStatusOf() {
  const state = useSyncStatus();
  const [isOpen, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  useRejectedNotice(state, () => setOpen(true));
  const lostBefore = useLostEditsNotice(() => setOpen(true));
  return (
    <>
      {/* Only the banner and the indicator take touches: the screen below stays usable around them. */}
      <View pointerEvents="box-none" style={[styles.top, { top: insets.top + SPACING.sm }]}>
        {state.updateRequired && <UpdateRequiredBanner />}
        <SyncIndicatorButton state={state} onPress={() => setOpen(true)} />
      </View>
      <SyncDetailsSheet
        state={state}
        lostBefore={lostBefore}
        isOpen={isOpen}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

function SyncIndicatorButton({ state, onPress }: { state: SyncState; onPress: () => void }) {
  return (
    <StatusButton
      label={useIndicatorText(state)}
      {...LOOKS[syncIndicator(state)]}
      onPress={onPress}
      testID="sync-status"
    />
  );
}

/**
 * The server refuses this build (`426 E_CLIENT_TOO_OLD`, §3.4 rule 15). Not modal, and without a button that leaves the
 * page, so a recording or an edit that runs is never interrupted ("capture-safe"); everything stays queued.
 */
function UpdateRequiredBanner() {
  const { colors } = useTheme();
  const { t } = useI18n();
  return (
    <View
      role="alert"
      testID="update-required"
      style={[styles.banner, { backgroundColor: colors.warning, borderColor: colors.warning }]}
    >
      <Icon name="triangle-alert" color={colors.onWarning} />
      <Text style={[styles.bannerText, { color: colors.onWarning }]}>
        {t('sync.update_required')}
      </Text>
    </View>
  );
}

function SyncDetailsSheet({
  state,
  lostBefore,
  isOpen,
  onClose,
}: {
  state: SyncState;
  /** The notice of useLostEditsNotice, kept here while the app runs. */
  lostBefore: string | undefined;
  isOpen: boolean;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const client = useSyncClient();
  const [isSyncing, setSyncing] = useState(false);
  const format = useMemo(() => createFormat({ locale, timeZone: SYNC_TIME_ZONE }), [locale]);
  const status = useIndicatorText(state);
  const waiting = waitingForUpdate(state);
  const lastSynced = state.lastSyncedAt
    ? format.relativeTime(new Date(state.lastSyncedAt), { now: new Date(), dayStart: '00:00' })
    : t('sync.never_synced');
  const syncNow = () => {
    if (!client) return;
    setSyncing(true);
    // A failure shows in the status; PowerSync keeps trying by itself.
    client
      .syncNow()
      .catch(() => undefined)
      .finally(() => setSyncing(false));
  };
  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={t('sync.title')}
      closeLabel={t('app.close')}
      footer={
        <Button
          label={t('sync.sync_now')}
          icon="cloud-sync"
          onPress={syncNow}
          isBusy={isSyncing}
          testID="sync-now"
        />
      }
    >
      <Detail label={t('sync.status')} value={status} testID="sync-detail-status" />
      <Detail label={t('sync.last_synced')} value={lastSynced} testID="sync-detail-last" />
      <Detail
        label={t('sync.pending')}
        value={t('sync.count', { count: state.pending })}
        testID="sync-detail-pending"
      />
      {lostBefore && (
        <Text testID="sync-lost-edits" style={styles.lost}>
          {lostBefore}
        </Text>
      )}
      {/* Pending uploads of recordings join here with F1.2 (local_uploads). */}
      {waiting > 0 && (
        <View testID="sync-waiting-for-update" style={styles.waiting}>
          <Text variant="label">{t('sync.waiting_for_update', { count: waiting })}</Text>
          <Text color="muted">{t('sync.waiting_for_update_hint')}</Text>
        </View>
      )}
    </Sheet>
  );
}

function Detail({ label, value, testID }: { label: string; value: string; testID: string }) {
  return (
    <View style={styles.detail} testID={testID}>
      <Text color="muted" style={styles.detailLabel}>
        {label}
      </Text>
      <Text variant="label">{value}</Text>
    </View>
  );
}

/**
 * `sync_rejected` on this device (§3.4 rules 4 and 15): a message when the server keeps commands back or this build
 * can no longer send them. Its action opens the details.
 */
function useRejectedNotice(state: SyncState, openDetails: () => void): void {
  const toast = useToast();
  const { t } = useI18n();
  const previous = useRef(state);
  const open = useRef(openDetails);
  useEffect(() => {
    open.current = openDetails;
  }, [openDetails]);
  useEffect(() => {
    const before = previous.current;
    previous.current = state;
    if (!isRejectedNoticeDue(before, state)) return;
    toast.show({
      message: t('sync.rejected_notice', { count: waitingForUpdate(state) }),
      tone: 'danger',
      actions: [{ label: t('sync.details'), onPress: () => open.current() }],
    });
  }, [state, toast, t]);
}

/**
 * The database of this user had lost its key and was set aside with what it had not uploaded (database.native.ts): said
 * once in a toast, then in the details while the app runs. Read when the new database is open, after the note is written.
 */
function useLostEditsNotice(openDetails: () => void): string | undefined {
  const session = useSession();
  const userId = session.status === 'signed_in' ? session.userId : undefined;
  const toast = useToast();
  const { t, locale } = useI18n();
  const lostAt = userId ? lostEditsOf(userId) : undefined;
  const open = useRef(openDetails);
  const told = useRef<Date>(undefined);
  useEffect(() => {
    open.current = openDetails;
  }, [openDetails]);
  const message = useMemo(() => {
    if (!lostAt) return undefined;
    const format = createFormat({ locale, timeZone: SYNC_TIME_ZONE });
    return t('sync.lost_edits', { date: format.date(lostAt, { weekday: false, year: true }) });
  }, [lostAt, locale, t]);
  useEffect(() => {
    // Once, also when the language changes later.
    if (!message || told.current === lostAt) return;
    told.current = lostAt;
    toast.show({
      message,
      tone: 'danger',
      actions: [{ label: t('sync.details'), onPress: () => open.current() }],
    });
  }, [message, lostAt, toast, t]);
  return message;
}

const styles = StyleSheet.create({
  top: {
    position: 'absolute',
    start: SPACING.lg,
    end: SPACING.lg,
    alignItems: 'flex-end',
    gap: SPACING.sm,
  },
  banner: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderWidth: 1,
    borderRadius: RADII.md,
  },
  bannerText: { flex: 1 },
  detail: { gap: SPACING.xs },
  detailLabel: { flexShrink: 1 },
  waiting: { gap: SPACING.xs },
  lost: { flexShrink: 1 },
});
