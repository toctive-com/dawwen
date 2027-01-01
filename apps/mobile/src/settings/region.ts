// SPDX-License-Identifier: AGPL-3.0-only
// The settings of Language & region (F0.9, T0.9-02) as the synced `user_settings` row holds them, and the writes that
// change them: numerals and time zone are columns; week start, day boundary and the reading of a bare hour (F2.4,
// T2.4-10) are fields of `time_prefs`. Every write
// goes through `settings.update`, so it applies on this device at once, also offline, and reaches the others by sync.
import {
  CommandError,
  DEFAULT_ZONE,
  effectiveWorkWeek,
  type GroupPatch,
  numeralsSchema,
  isZone,
  readSettings,
  updateSettings,
} from '@dawwen/core';
import type { Numerals } from '@dawwen/i18n';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import { useMemo } from 'react';

export interface RegionRow {
  timezone: string | null;
  numerals: string | null;
  /** JSON text: the local database keeps the groups as text. */
  time_prefs: string | null;
}

export const REGION_QUERY = 'SELECT timezone, numerals, time_prefs FROM user_settings LIMIT 1';

export type DayRollover = 'fajr' | 'midnight';
/** How a bare «الساعة 5» reads (F2.4 R03): by waking hours, or always asking for 7–11. */
export type BareHourPolicy = 'waking_window' | 'ask';

export interface Region {
  /** Whether the row of the account is on this device yet. */
  hasRow: boolean;
  timeZone: string;
  numerals: Numerals;
  /** 0 is Sunday, as in `Date.getDay()`; Saturday by default (D-036). */
  weekStart: number;
  /** Where «بكرة» begins: at Fajr by default (D-037). */
  dayRollover: DayRollover;
  bareHourPolicy: BareHourPolicy;
  /** «آخر الأسبوع» (`week_end_convention` `last_workday`): the last workday of the week, Friday by default (D-098). */
  lastWorkDay: number;
}

/** A group as the local database keeps it, as JSON text; broken text reads as nothing, so as the defaults. */
export const parseJson = (text: string | null | undefined): unknown => {
  if (typeof text !== 'string') return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};

/** The defaults of a fresh tenant (F0.9 AC 7) replace a missing or broken value. */
export function regionOf(row: RegionRow | undefined): Region {
  const time = readSettings('time_prefs', parseJson(row?.time_prefs));
  return {
    hasRow: row !== undefined,
    timeZone: row?.timezone && isZone(row.timezone) ? row.timezone : DEFAULT_ZONE,
    numerals: numeralsSchema.safeParse(row?.numerals).data ?? 'latn',
    weekStart: time.week_start,
    dayRollover: time.day_rollover,
    bareHourPolicy: time.bare_hour_policy,
    lastWorkDay: effectiveWorkWeek(time).last_work_day,
  };
}

export type RegionPatch =
  | { group: 'general'; patch: { numerals: Numerals } | { timezone: string } }
  | { group: 'time_prefs'; patch: GroupPatch<'time_prefs'> };

/** The code of a refused write, for `errorText`: what the device's run of the command said, or `E_INTERNAL`. */
export const refusalOf = (failure: unknown): string =>
  failure instanceof CommandError ? failure.code : 'E_INTERNAL';

/**
 * The settings of the signed-in owner and their writer. Until the first sync brings the settings row, `settings.update`
 * has nothing to change on the device (`E_NOT_FOUND`): `isReady` is false and the section waits instead of offering
 * choices that would be refused. A write that is refused anyway rejects, with a `CommandError` when the command said why.
 */
export function useRegion(): {
  region: Region;
  isReady: boolean;
  write: (change: RegionPatch) => Promise<void>;
} {
  const client = useSyncClient();
  const { data } = useQuery<RegionRow>(REGION_QUERY);
  const row = data[0];
  const region = useMemo(() => regionOf(row), [row]);
  const write = useMemo(
    () => async (change: RegionPatch) => {
      if (!client) throw new Error('No sync client: the database of the user is not open');
      await client.write(updateSettings, change);
    },
    [client],
  );
  return { region, isReady: Boolean(client) && region.hasRow, write };
}
