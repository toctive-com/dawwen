// SPDX-License-Identifier: AGPL-3.0-only
// What the prayer display reads from the synced `user_settings` row (F5.6 Behavior 6 and 7): whether it shows, where the
// times are computed and on which clock they are written. The same row and rules as Settings → Time & prayer.
import { createFormat, type Format } from '@dawwen/i18n';
import { useQuery } from '@dawwen/sync/client';
import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import {
  cityZone,
  groupOf,
  prayerPlace,
  religiousSwitches,
  TIME_SETTINGS_QUERY,
  type TimeSettingsRow,
} from '../settings/content/time-model';

export interface PrayerDisplay {
  /** The main switch and `features.prayer_display` (D-038). Off while the row has not synced: nothing flashes in. */
  isShown: boolean;
  place: { latitude: number; longitude: number };
  /** The chosen city's zone: the prayer times are "today in Cairo" even while the device travels. */
  timeZone: string;
  /** Times on the city's clock, in the reader's language and digits. */
  format: Format;
}

export function usePrayerDisplay(): PrayerDisplay {
  const { data } = useQuery<TimeSettingsRow>(TIME_SETTINGS_QUERY);
  const { locale } = useI18n();
  const row = data[0];
  const religious = row?.religious_prefs ?? null;
  const switches = religiousSwitches(
    row?.religious_features_enabled,
    groupOf('religious_prefs', religious),
  );
  const timeZone = cityZone(row?.location_city);
  const numerals = row?.numerals === 'arab' ? 'arab' : 'latn';
  const latitude = row?.location_lat ?? null;
  const longitude = row?.location_lng ?? null;
  const place = useMemo(
    () => prayerPlace({ location_lat: latitude, location_lng: longitude }),
    [latitude, longitude],
  );
  const format = useMemo(
    () => createFormat({ locale, numerals, timeZone }),
    [locale, numerals, timeZone],
  );
  return { isShown: row !== undefined && switches.prayerDisplay, place, timeZone, format };
}

/**
 * The time now, again at the start of every minute: a countdown in whole minutes changes then and only then. Aligned to
 * the minute so that "in 5 minutes" turns into "in 4 minutes" when the clock's minute turns, not up to a minute late.
 */
export function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(
        () => {
          setNow(new Date());
          schedule();
        },
        60_000 - (Date.now() % 60_000),
      );
    };
    schedule();
    return () => clearTimeout(timer);
  }, []);
  return now;
}
