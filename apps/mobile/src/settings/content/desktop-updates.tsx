// SPDX-License-Identifier: AGPL-3.0-only
// Settings → About → Updates, in the desktop app only (F0.7, T0.7-10): the channel of this computer (`stable` or `beta`,
// 06-quality §7), a check when the section opens and on request, and the install. The install never runs while commands
// wait for their upload (02-architecture §9.1): the queue is read before the download and again before the install. While
// it is not empty, sync is asked to send it («بنرفع تعديلاتك الأول»); offline the install waits for the network or for
// «بعدين».
import { Button, SegmentedControl, SPACING, Text } from '@dawwen/ui';
import { useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSession } from '../../auth/provider';
import {
  createDesktopUpdater,
  type DesktopUpdater,
  problemOf,
  type UpdateChannel,
  type UpdateOffer,
  type UpdateProblem,
} from '../../desktop-update/bridge';
import {
  countQueue,
  type QueueSource,
  type QueueWait,
  queueWait,
} from '../../desktop-update/install-gate';
import { useI18n } from '../../i18n';
import { openExternal } from '../../open-external';

/** Written out, so the check of the catalogs finds each key. */
const PROBLEM_TEXTS = {
  off: 'settings.update_problem_off',
  refused: 'settings.update_problem_refused',
  unavailable: 'settings.update_problem_unavailable',
  manual: 'settings.update_problem_manual',
} as const satisfies Record<UpdateProblem, string>;

const WAIT_TEXTS = {
  uploading: 'settings.update_uploading',
  offline: 'settings.update_offline',
  starting: 'settings.update_starting',
} as const satisfies Record<QueueWait, string>;

/** How long a wait for the queue sleeps when nothing of sync changes. */
const QUEUE_POLL_MS = 2000;

type Status =
  | { kind: 'checking' }
  | { kind: 'current' }
  | { kind: 'offer'; offer: UpdateOffer }
  | { kind: 'problem'; problem: UpdateProblem };

type Step =
  | { kind: 'idle' }
  | { kind: 'waiting'; wait: QueueWait }
  | { kind: 'downloading' }
  | { kind: 'installing' };

/** A newer press, «بعدين», a new check or leaving the page ended this install. */
class Superseded extends Error {}

/** Nothing outside the desktop app. */
export function DesktopUpdates({ updater }: { updater?: DesktopUpdater }) {
  const desktop = useMemo(() => updater ?? createDesktopUpdater(), [updater]);
  return desktop ? <Updates updater={desktop} /> : null;
}

function Updates({ updater }: { updater: DesktopUpdater }) {
  const { t } = useI18n();
  const [channel, setChannel] = useState<UpdateChannel>();
  const [status, setStatus] = useState<Status>({ kind: 'checking' });
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const checks = useRef(0);
  const installs = useRef(0);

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

  const stopInstall = () => {
    installs.current += 1;
    setStep({ kind: 'idle' });
  };

  const check = () => {
    stopInstall();
    setStatus({ kind: 'checking' });
    ask();
  };

  useEffect(() => {
    updater.channel().then(setChannel, () => setChannel('stable'));
    ask();
    return () => {
      // Leaving the page ends a wait; an install that already runs goes on.
      installs.current += 1;
    };
  }, [updater, ask]);

  const choose = (next: UpdateChannel) => {
    setChannel(next);
    stopInstall();
    setStatus({ kind: 'checking' });
    updater.setChannel(next).then(ask, (error: unknown) => {
      setStatus({ kind: 'problem', problem: problemOf(error) });
    });
  };

  // What sync looks like now, for the wait below, which outlives the render that started it.
  const client = useSyncClient();
  const signedIn = useSession().status !== 'signed_out';
  const syncStatus = useSyncStatus();
  const sync = useRef<QueueSource & { connected: boolean }>({
    signedIn,
    client,
    connected: syncStatus.connected,
  });
  const wake = useRef<(() => void) | undefined>(undefined);
  // A change of sync (an upload, a reconnect, the database opening) ends the sleep of a wait at once.
  useEffect(() => {
    sync.current = { signedIn, client, connected: syncStatus.connected };
    wake.current?.();
  }, [signedIn, client, syncStatus]);

  const untilQueueIsEmpty = async (id: number) => {
    let asked = false;
    for (;;) {
      const pending = await countQueue(sync.current);
      if (id !== installs.current) throw new Superseded();
      const wait = queueWait(pending, sync.current.connected);
      if (!wait) return;
      setStep((now) =>
        now.kind === 'waiting' && now.wait === wait ? now : { kind: 'waiting', wait },
      );
      if (wait === 'uploading' && !asked) {
        asked = true;
        void sync.current.client?.syncNow();
      }
      await new Promise<void>((resume) => {
        wake.current = resume;
        setTimeout(resume, QUEUE_POLL_MS);
      });
      if (id !== installs.current) throw new Superseded();
    }
  };

  const install = async () => {
    const id = ++installs.current;
    try {
      await untilQueueIsEmpty(id);
      setStep({ kind: 'downloading' });
      await updater.download();
      // Edits made during the download wait in the queue too.
      await untilQueueIsEmpty(id);
      setStep({ kind: 'installing' });
      // The app starts again when it succeeds; only a failure comes back.
      await updater.install();
    } catch (error) {
      if (error instanceof Superseded || id !== installs.current) return;
      setStep({ kind: 'idle' });
      setStatus({ kind: 'problem', problem: problemOf(error) });
    }
  };

  const offer = status.kind === 'offer' ? status.offer : undefined;
  const isIdle = step.kind === 'idle';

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
        <StatusText status={status} step={step} />
        {step.kind === 'waiting' && (
          <Text color="muted" testID="update-waiting">
            {t(WAIT_TEXTS[step.wait])}
          </Text>
        )}
      </View>
      <View style={styles.buttons}>
        {offer?.installsInPlace === true && isIdle && (
          <Button
            label={t('settings.update_install')}
            onPress={() => void install()}
            testID="update-install"
          />
        )}
        {step.kind === 'waiting' && (
          <Button
            kind="secondary"
            label={t('settings.update_later')}
            onPress={stopInstall}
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
        {isIdle && (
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

function StatusText({ status, step }: { status: Status; step: Step }) {
  const { t } = useI18n();
  switch (status.kind) {
    case 'checking':
      return <Text color="muted">{t('settings.update_checking')}</Text>;
    case 'current':
      return <Text>{t('settings.update_current')}</Text>;
    case 'offer': {
      const { version, notes, installsInPlace } = status.offer;
      if (step.kind === 'downloading') {
        return <Text>{t('settings.update_downloading', { version })}</Text>;
      }
      if (step.kind === 'installing') {
        return <Text>{t('settings.update_installing', { version })}</Text>;
      }
      return (
        <>
          <Text>{t('settings.update_available', { version })}</Text>
          {notes ? <Text color="muted">{notes}</Text> : null}
          {!installsInPlace && <Text color="muted">{t('settings.update_problem_manual')}</Text>}
        </>
      );
    }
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
