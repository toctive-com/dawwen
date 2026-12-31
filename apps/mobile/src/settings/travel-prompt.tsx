// SPDX-License-Identifier: AGPL-3.0-only
// «إنت مسافر؟ نغيّر التوقيت؟» (F0.9 Language & region, T0.9-02): when this device is in another zone than the owner's,
// Dawwen asks instead of switching by itself. «لا» is kept on this device (`local_kv.declined_zone`) for as long as the
// device stays in that zone; back home, the next trip asks again. Checked again whenever the app comes to the front.
import { updateSettings } from '@dawwen/core';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import { Dialog, useToast } from '@dawwen/ui';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { z } from 'zod';
import { useI18n } from '../i18n';
import { regionOf, REGION_QUERY, type RegionRow } from './region';
import { cityOf, deviceZone, isDeclineOver, travelQuestion } from './time-zones';

const DECLINED_QUERY = "SELECT id, value FROM local_kv WHERE id = 'declined_zone'";
const declinedSchema = z.string().nullable();

/** The stored JSON of `local_kv`, or null; a bad row is no answer. */
export function declinedOf(rows: readonly { id: string; value: string | null }[]): string | null {
  const text = rows.find(({ id }) => id === 'declined_zone')?.value;
  if (typeof text !== 'string') return null;
  try {
    return declinedSchema.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
}

/** The zone of the device, read again when the app comes to the front: the owner may have landed meanwhile. */
function useDeviceZone(): string | undefined {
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
  const { t } = useI18n();
  const toast = useToast();
  const client = useSyncClient();
  const device = useDeviceZone();
  const { data: settings } = useQuery<RegionRow>(REGION_QUERY);
  const { data: kept } = useQuery<{ id: string; value: string | null }>(DECLINED_QUERY);
  const row = settings[0];
  const facts = {
    // Only a zone the row really holds: nothing is asked before the account's settings are on the device.
    ownerZone: row?.timezone ? regionOf(row).timeZone : undefined,
    device,
    declined: declinedOf(kept),
  };
  /** The zone answered in this run, so a write that is still on its way does not ask again. */
  const [answered, setAnswered] = useState<string>();
  const question = facts.device === answered ? undefined : travelQuestion(facts);
  const isOver = isDeclineOver(facts);

  useEffect(() => {
    if (isOver) void client?.setDeviceValue('declined_zone', null).catch(() => undefined);
  }, [isOver, client]);

  if (!question || !client) return null;
  const keep = () => {
    setAnswered(question.to);
    client.setDeviceValue('declined_zone', question.to).catch(() => undefined);
  };
  const change = () => {
    setAnswered(question.to);
    client
      .write(updateSettings, { group: 'general', patch: { timezone: question.to } })
      .catch(() => {
        toast.show({ message: t('settings.save_failed'), tone: 'danger' });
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
