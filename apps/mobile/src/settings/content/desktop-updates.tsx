// SPDX-License-Identifier: AGPL-3.0-only
// Settings → About → Updates, in the desktop app only (F0.7, T0.7-10): the channel of this computer (`stable` or `beta`,
// 06-quality §7), a check when the section opens and on request, and the install. The install waits while commands wait
// for their upload (02-architecture §9.1): it asks sync to send them, shows «بنرفع تعديلاتك الأول», and offline it waits
// for the network or for «بعدين».
import { Button, SegmentedControl, SPACING, Text } from '@dawwen/ui';
import { useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  createDesktopUpdater,
  type DesktopUpdater,
  problemOf,
  type UpdateChannel,
  type UpdateOffer,
  type UpdateProblem,
} from '../../desktop-update/bridge';
import { installGate } from '../../desktop-update/install-gate';
import { useI18n } from '../../i18n';
import { openExternal } from '../../open-external';

/** Written out, so the check of the catalogs finds each key. */
const PROBLEM_TEXTS = {
  off: 'settings.update_problem_off',
  refused: 'settings.update_problem_refused',
  unavailable: 'settings.update_problem_unavailable',
  manual: 'settings.update_problem_manual',
} as const satisfies Record<UpdateProblem, string>;

type Status =
  | { kind: 'checking' }
  | { kind: 'current' }
  | { kind: 'offer'; offer: UpdateOffer }
  | { kind: 'problem'; problem: UpdateProblem };

/** Nothing outside the desktop app. */
export function DesktopUpdates({ updater }: { updater?: DesktopUpdater }) {
  const desktop = useMemo(() => updater ?? createDesktopUpdater(), [updater]);
  return desktop ? <Updates updater={desktop} /> : null;
}

function Updates({ updater }: { updater: DesktopUpdater }) {
  const { t } = useI18n();
  const [channel, setChannel] = useState<UpdateChannel>();
  const [status, setStatus] = useState<Status>({ kind: 'checking' });
  /** The person pressed install; it starts as soon as no command waits for its upload. */
  const [wantsInstall, setWantsInstall] = useState(false);
  const checks = useRef(0);
  const isInstallRunning = useRef(false);

  /** Only the answer sets the status, so the first check can start from an effect. */
  const ask = useCallback(() => {
    const id = ++checks.current;
    updater.check().then(
      (offer) => {
        if (id === checks.current)
          setStatus(offer ? { kind: 'offer', offer } : { kind: 'current' });
      },
      (error: unknown) => {
        if (id === checks.current) setStatus({ kind: 'problem', problem: problemOf(error) });
      },
    );
  }, [updater]);

  const check = () => {
    setWantsInstall(false);
    setStatus({ kind: 'checking' });
    ask();
  };

  useEffect(() => {
    updater.channel().then(setChannel, () => setChannel('stable'));
    ask();
  }, [updater, ask]);

  const choose = (next: UpdateChannel) => {
    setChannel(next);
    setWantsInstall(false);
    setStatus({ kind: 'checking' });
    updater.setChannel(next).then(ask, (error: unknown) => {
      setStatus({ kind: 'problem', problem: problemOf(error) });
    });
  };

  const client = useSyncClient();
  const gate = installGate(useSyncStatus());
  const offer = status.kind === 'offer' ? status.offer : undefined;
  const isInstalling = wantsInstall && offer !== undefined && gate === 'ready';

  useEffect(() => {
    if (!wantsInstall || !offer) return;
    if (gate === 'uploading') {
      void client?.syncNow();
      return;
    }
    if (gate !== 'ready' || isInstallRunning.current) return;
    isInstallRunning.current = true;
    // The app starts again when it succeeds; only a failure comes back.
    updater.install().catch((error: unknown) => {
      isInstallRunning.current = false;
      setWantsInstall(false);
      setStatus({ kind: 'problem', problem: problemOf(error) });
    });
  }, [wantsInstall, offer, gate, client, updater]);

  return (
    <View style={styles.section} testID="desktop-updates">
      <Text variant="title" isHeading>
        {t('settings.update_heading')}
      </Text>
      {channel !== undefined && (
        <View style={styles.texts}>
          <SegmentedControl
            label={t('settings.update_channel')}
            options={[
              { value: 'stable', label: t('settings.update_channel_stable') },
              { value: 'beta', label: t('settings.update_channel_beta') },
            ]}
            value={channel}
            onChange={choose}
            testID="update-channel"
          />
          <Text color="muted">{t('settings.update_channel_hint')}</Text>
        </View>
      )}
      <View style={styles.texts} role="status" testID="update-status">
        <StatusText status={status} isInstalling={isInstalling} />
        {wantsInstall && !isInstalling && (
          <Text color="muted" testID="update-waiting">
            {t(gate === 'uploading' ? 'settings.update_uploading' : 'settings.update_offline')}
          </Text>
        )}
      </View>
      <View style={styles.buttons}>
        {offer?.installsInPlace === true && !wantsInstall && (
          <Button
            label={t('settings.update_install')}
            onPress={() => setWantsInstall(true)}
            testID="update-install"
          />
        )}
        {offer !== undefined && wantsInstall && !isInstalling && (
          <Button
            kind="secondary"
            label={t('settings.update_later')}
            onPress={() => setWantsInstall(false)}
            testID="update-later"
          />
        )}
        {offer?.installsInPlace === false && (
          <Button
            label={t('settings.update_download')}
            onPress={() => openExternal(offer.releasePage)}
            testID="update-download"
          />
        )}
        {!wantsInstall && (
          <Button
            kind="secondary"
            label={t('settings.update_check')}
            onPress={check}
            isBusy={status.kind === 'checking'}
            testID="update-check"
          />
        )}
      </View>
    </View>
  );
}

function StatusText({ status, isInstalling }: { status: Status; isInstalling: boolean }) {
  const { t } = useI18n();
  if (isInstalling && status.kind === 'offer') {
    return <Text>{t('settings.update_installing', { version: status.offer.version })}</Text>;
  }
  switch (status.kind) {
    case 'checking':
      return <Text color="muted">{t('settings.update_checking')}</Text>;
    case 'current':
      return <Text>{t('settings.update_current')}</Text>;
    case 'offer':
      return (
        <>
          <Text>{t('settings.update_available', { version: status.offer.version })}</Text>
          {status.offer.notes ? <Text color="muted">{status.offer.notes}</Text> : null}
          {!status.offer.installsInPlace && (
            <Text color="muted">{t('settings.update_problem_manual')}</Text>
          )}
        </>
      );
    case 'problem':
      return (
        <Text color={status.problem === 'refused' ? 'danger' : 'muted'}>
          {t(PROBLEM_TEXTS[status.problem])}
        </Text>
      );
  }
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', gap: SPACING.md },
  texts: { gap: SPACING.xs },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
