// SPDX-License-Identifier: AGPL-3.0-only
// «إنت مسافر؟ نغيّر التوقيت؟» (F0.9 Language & region, T0.9-02): when this device's own zone moves (a trip, or the way
// back), Dawwen asks instead of switching the owner's zone by itself. The zone the device settled in is kept on the
// device (`local_kv.seen_zone`), so each move is asked about once, whatever the answer, and a change of the owner's zone
// made on another device is never a question here. Checked again whenever the app comes to the front.
import { updateSettings } from '@dawwen/core';
import { errorText } from '@dawwen/i18n';
import { parseDeviceValue, useQuery, useSyncClient } from '@dawwen/sync/client';
import { Dialog, useToast } from '@dawwen/ui';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useI18n } from '../i18n';
import { refusalOf, regionOf, REGION_QUERY, type RegionRow } from './region';
import { cityOf, deviceZone, travelStep } from './time-zones';

const SEEN_QUERY = "SELECT id, value FROM local_kv WHERE id = 'seen_zone'";

/** The settled zone from the `local_kv` rows; a missing or bad row is nothing seen. */
export function seenOf(rows: readonly { id: string; value: string | null }[]): string | null {
  return parseDeviceValue('seen_zone', rows.find(({ id }) => id === 'seen_zone')?.value);
}

/** The zone of the device, read again when the app comes to the front: the owner may have landed meanwhile. */
export function useDeviceZone(): string | undefined {
  const [zone, setZone] = useState(deviceZone);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setZone(deviceZone());
    });
    return () => {
      subscription.remove();
    };
  }, []);
  return zone;
}

/** Mounted once in the frame of a signed-in user; nothing until the database of the user is open. */
export function TravelPrompt() {
  return useSyncClient() ? <Prompt /> : null;
}

function Prompt() {
  const i18n = useI18n();
  const { t } = i18n;
  const toast = useToast();
  const client = useSyncClient();
  const device = useDeviceZone();
  const settings = useQuery<RegionRow>(REGION_QUERY);
  const kept = useQuery<{ id: string; value: string | null }>(SEEN_QUERY);
  // Before both answers are in, an empty list is not "nothing stored": deciding then could ask a settled device.
  const isLoading = settings.isLoading || kept.isLoading;
  const row = settings.data[0];
  const seen = seenOf(kept.data);
  const step = travelStep({
    // Only a zone the row really holds: nothing is asked before the account's settings are on the device.
    ownerZone: row?.timezone ? regionOf(row).timeZone : undefined,
    device,
    seen,
  });
  /**
   * The move just answered, so the dialog closes before the stored zone comes back from the database. It lasts only
   * until that zone changes, so a later trip to the same place asks again.
   */
  const [answered, setAnswered] = useState<{ to: string; seen: string | null }>();
  if (answered && answered.seen !== seen) setAnswered(undefined);
  const settle = step.kind === 'settle' && !isLoading ? step.zone : undefined;

  useEffect(() => {
    if (settle) void client?.setDeviceValue('seen_zone', settle).catch(() => undefined);
  }, [settle, client]);

  if (isLoading || step.kind !== 'ask' || step.to === answered?.to || !client) return null;
  const question = step;
  const keep = () => {
    setAnswered({ to: question.to, seen });
    client.setDeviceValue('seen_zone', question.to).catch(() => undefined);
  };
  const change = () => {
    keep();
    client
      .write(updateSettings, { group: 'general', patch: { timezone: question.to } })
      .catch((failure: unknown) => {
        toast.show({ message: errorText(i18n, refusalOf(failure)), tone: 'danger' });
      });
  };
  return (
    <Dialog
      isOpen
      onClose={keep}
      title={t('settings.travel_title')}
      message={t('settings.travel_message', {
        device: cityOf(question.to),
        current: cityOf(question.from),
      })}
      actions={[
        {
          label: t('settings.travel_switch', { city: cityOf(question.to) }),
          onPress: change,
          testID: 'travel-switch',
        },
        {
          label: t('settings.travel_keep', { city: cityOf(question.from) }),
          kind: 'secondary',
          onPress: keep,
          testID: 'travel-keep',
        },
      ]}
    />
  );
}
