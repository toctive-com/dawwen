// SPDX-License-Identifier: AGPL-3.0-only
// The devices of Settings → Account & devices (F0.4, T0.4-09): every signed-in device and capture credential with its
// last activity in the owner's time zone, this one marked, and the owner revoke. A revoked device is signed out and erases
// what Dawwen keeps on it at its next request (`401 E_SESSION_REVOKED`, `wipe: true`). This device is not revoked here:
// signing out does that without deleting its data.
import { RequestError } from '@dawwen/api-client';
import { errorText, type I18n } from '@dawwen/i18n';
import { Badge, Button, Dialog, ListItem, SPACING, Text, useToast } from '@dawwen/ui';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAccountApi, useSession } from '../../auth/provider';
import type { Device } from '../../auth/types';
import { useI18n } from '../../i18n';
import { useReaderFormat } from '../../notifications/unread';

/** What the owner calls the device, from what it reported at sign-in. */
export function deviceName({ t }: Pick<I18n, 't'>, device: Device): string {
  if (device.capture_kind === 'share') return t('devices.platform_share');
  switch (device.platform) {
    case 'ios':
      return device.form_factor === 'tablet'
        ? t('devices.platform_ipad')
        : t('devices.platform_ios');
    case 'android':
      return device.form_factor === 'tablet'
        ? t('devices.platform_android_tablet')
        : t('devices.platform_android');
    case 'web':
      return t('devices.platform_web');
    case 'macos':
      return t('devices.platform_macos');
    case 'windows':
      return t('devices.platform_windows');
    case 'linux':
      return t('devices.platform_linux');
    case 'watchos':
      return t('devices.platform_watchos');
    case 'wearos':
      return t('devices.platform_wearos');
  }
}

const codeOf = (failure: unknown) =>
  failure instanceof RequestError ? failure.code : 'E_INTERNAL';

/** This device first, then the order of the server: the most recently seen first. */
const byCurrentFirst = (devices: readonly Device[]) =>
  [...devices].sort((a, b) => Number(b.is_current) - Number(a.is_current));

export function DevicesList() {
  const i18n = useI18n();
  const { t } = i18n;
  const account = useAccountApi();
  const session = useSession();
  const toast = useToast();
  const { format } = useReaderFormat();
  const [list, setList] = useState<Device[]>();
  const [error, setError] = useState<string>();
  const [asking, setAsking] = useState<Device>();
  const [isBusy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setList(byCurrentFirst(await account.devices()));
      setError(undefined);
    } catch (failure) {
      setError(errorText(i18n, codeOf(failure)));
    }
  }, [account, i18n]);

  // The section can render while the stored session is still read.
  const isSignedIn = session.status === 'signed_in';
  useEffect(() => {
    if (!isSignedIn) return;
    account.devices().then(
      (devices) => {
        setList(byCurrentFirst(devices));
      },
      (failure: unknown) => {
        setError(errorText(i18n, codeOf(failure)));
      },
    );
  }, [isSignedIn, account, i18n]);

  const revoke = async (device: Device) => {
    setBusy(true);
    try {
      await account.revokeDevice(device.id);
      toast.show({ message: t('devices.revoked'), tone: 'success' });
      setAsking(undefined);
      await load();
    } catch (failure) {
      setAsking(undefined);
      setError(errorText(i18n, codeOf(failure)));
    } finally {
      setBusy(false);
    }
  };

  const now = new Date();
  const subtitleOf = (device: Device) => {
    if (device.last_seen_at === null) return t('devices.never_seen');
    const time = format.relativeTime(new Date(device.last_seen_at), { now, dayStart: '00:00' });
    return device.app_version === null
      ? t('devices.last_seen', { time })
      : t('devices.last_seen_version', { time, version: device.app_version });
  };

  const others = list?.filter((device) => !device.is_current) ?? [];

  return (
    <View style={styles.section} testID="devices">
      <View style={styles.texts}>
        <Text variant="title" isHeading>
          {t('devices.heading')}
        </Text>
        <Text color="muted">{t('devices.intro')}</Text>
      </View>
      {error !== undefined && (
        <Text color="danger" testID="devices-error">
          {error}
        </Text>
      )}
      {list !== undefined && (
        <View role="list" testID="devices-list">
          {list.map((device) => (
            <View role="listitem" key={device.id}>
              <ListItem
                title={deviceName(i18n, device)}
                subtitle={subtitleOf(device)}
                trailing={
                  <View style={styles.trailing}>
                    {!device.signed_in && <Badge label={t('devices.signed_out')} />}
                    {device.restricted_until !== null && (
                      <Badge
                        tone="warning"
                        label={t('devices.restricted', {
                          time: format.time(new Date(device.restricted_until)),
                        })}
                      />
                    )}
                    {device.is_current ? (
                      <Badge tone="accent" label={t('devices.current')} />
                    ) : (
                      <Button
                        kind="quiet"
                        label={t('devices.revoke')}
                        isDisabled={isBusy}
                        onPress={() => {
                          setAsking(device);
                        }}
                        testID={`device-revoke-${device.id}`}
                      />
                    )}
                  </View>
                }
                testID={device.is_current ? 'device-current' : 'device'}
              />
            </View>
          ))}
        </View>
      )}
      {list !== undefined && others.length === 0 && (
        <Text color="muted" testID="devices-empty">
          {t('devices.empty')}
        </Text>
      )}
      <Dialog
        isOpen={asking !== undefined}
        onClose={() => {
          if (!isBusy) setAsking(undefined);
        }}
        title={asking ? t('devices.revoke_title', { device: deviceName(i18n, asking) }) : ''}
        message={t('devices.revoke_body')}
        actions={[
          {
            kind: 'secondary',
            label: t('devices.cancel'),
            isDisabled: isBusy,
            onPress: () => {
              setAsking(undefined);
            },
            testID: 'device-revoke-cancel',
          },
          {
            kind: 'danger',
            label: t('devices.revoke_confirm'),
            isBusy,
            onPress: () => {
              if (asking) void revoke(asking);
            },
            testID: 'device-revoke-confirm',
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', gap: SPACING.md },
  texts: { gap: SPACING.xs },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
});
