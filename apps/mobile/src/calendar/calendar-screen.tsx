// SPDX-License-Identifier: AGPL-3.0-only
// The calendar of a workspace (E4 F4.5 Behavior 4, T4.5-09): `/w/:workspaceId?view=calendar`, from the F4.7 route map.
// It reads everything on the device, so it works offline: the owner's zone, week start, work days and day rollover
// from `user_settings`, and the items of the days it shows. A move is `items.setDates` with its undo in the toast.
// Other sources join as lists of entries (`extraSources`): the imported events of F4.6 (`calendar_events`, T4.6-02)
// and the plan slots of F5.1 (`plan_entries`) when their tables land; the prayer markers of F5.6 join through
// `renderDayOverlay`.
import { nextOccurrences, setItemDates, userDayAt } from '@dawwen/core';
import { prayerTimes } from '@dawwen/core/prayer';
import { DEFAULT_ZONE, isoDate } from '@dawwen/core/zone';
import { createFormat, type Day } from '@dawwen/i18n';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import { type Weekday, useToast } from '@dawwen/ui';
import { router } from 'expo-router';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { groupOf, prayerPlace } from '../settings/content/time-model';
import type { Hours } from '../time-grid';
import { CalendarView } from './calendar-view';
import {
  CALENDAR_ITEMS_QUERY,
  type CalendarEntry,
  type CalendarItemRow,
  type CalendarViewKind,
  calendarQueryParams,
  daysOfView,
  entriesOfItems,
  expandWith,
  type Move,
  movePatch,
} from './model';

/** What the calendar reads of the owner's settings. */
export const CALENDAR_SETTINGS_QUERY =
  'SELECT timezone, numerals, time_prefs, location_lat, location_lng FROM user_settings LIMIT 1';

interface SettingsRow {
  timezone: string | null;
  numerals: string | null;
  time_prefs: string | null;
  location_lat: number | null;
  location_lng: number | null;
}

/** The "now" line moves and "today" changes at the rollover: the view looks at the clock every minute. */
export const CALENDAR_CLOCK_MS = 60_000;

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, CALENDAR_CLOCK_MS);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return now;
}

const expand = expandWith(nextOccurrences);
/** No other sources: one list for every render, so the entries are not worked out again each minute. */
const NO_SOURCES: readonly (readonly CalendarEntry[])[] = [];

export interface CalendarScreenProps {
  /** The workspace whose items show; none for every workspace. */
  workspaceId: string | null;
  view: CalendarViewKind;
  /** The day the view shows; none for today. */
  anchor?: Day | undefined;
  onChangeView: (view: CalendarViewKind) => void;
  onChangeAnchor: (day: Day) => void;
  /** Entries of other sources for the days shown (F4.6 imported events, F5.1 slots), already in the range. */
  extraSources?: readonly (readonly CalendarEntry[])[];
  renderDayOverlay?: (day: Day, hours: Hours) => ReactNode;
}

export function CalendarScreen({
  workspaceId,
  view,
  anchor: chosen,
  onChangeView,
  onChangeAnchor,
  extraSources = NO_SOURCES,
  renderDayOverlay,
}: CalendarScreenProps) {
  const { t, locale } = useI18n();
  const client = useSyncClient();
  const toast = useToast();
  const now = useNow();
  const settings = useQuery<SettingsRow>(CALENDAR_SETTINGS_QUERY).data[0];
  const zone = settings?.timezone ?? DEFAULT_ZONE;
  // The settings are text in the row: parsed once per change, so the lists below keep their identity.
  const time = useMemo(() => groupOf('time_prefs', settings?.time_prefs), [settings?.time_prefs]);
  const latitude = settings?.location_lat;
  const longitude = settings?.location_lng;
  const place = useMemo(
    () => prayerPlace({ location_lat: latitude ?? null, location_lng: longitude ?? null }),
    [latitude, longitude],
  );
  const format = useMemo(
    () =>
      createFormat({
        locale,
        numerals: settings?.numerals === 'arab' ? 'arab' : 'latn',
        timeZone: zone,
      }),
    [locale, settings?.numerals, zone],
  );
  // Today is the user-day (D-037): with the rollover at Fajr, the hours after midnight still belong to yesterday.
  // It is worked out again when the clock ticks, not at every other render.
  const today = useMemo(
    () =>
      isoDate(
        userDayAt(now, {
          zone,
          time_prefs: time,
          prayer_times: (date) => prayerTimes(date, place),
        }).date,
      ) as Day,
    [now, zone, time, place],
  );
  const anchor = chosen ?? today;
  const weekStart = time.week_start as Weekday;
  const days = useMemo(() => daysOfView(view, anchor, weekStart), [view, anchor, weekStart]);
  const range = { first: days[0] ?? anchor, last: days.at(-1) ?? anchor };
  const rows = useQuery<CalendarItemRow>(
    CALENDAR_ITEMS_QUERY,
    calendarQueryParams(workspaceId, range, zone),
  ).data;
  const entries = useMemo(
    () => [
      ...entriesOfItems(
        rows.filter((row) => workspaceId === null || row.workspace_id === workspaceId),
        range,
        zone,
        expand,
      ),
      ...extraSources.flat(),
    ],
    // `range` is new each render; its days are not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, range.first, range.last, zone, workspaceId, extraSources],
  );

  const move = (entry: CalendarEntry, step: Move) => {
    const planned = movePatch(entry, step, zone);
    if (!planned) {
      if (entry.movable === 'none') toast.show({ message: t('calendar.read_only') });
      return;
    }
    if (!client) return;
    const { itemId, patch, undo, day } = planned;
    client.write(setItemDates, { id: itemId, patch }).then(
      () => {
        toast.show({
          message: t('calendar.moved', { day: format.date(day) }),
          tone: 'success',
          actions: [
            {
              label: t('calendar.undo'),
              onPress: () => {
                client.write(setItemDates, { id: itemId, patch: undo }).then(
                  () => {
                    toast.show({ message: t('calendar.undone') });
                  },
                  () => {
                    toast.show({ message: t('calendar.failed'), tone: 'danger' });
                  },
                );
              },
            },
          ],
        });
      },
      () => {
        toast.show({ message: t('calendar.failed'), tone: 'danger' });
      },
    );
  };

  return (
    <CalendarView
      view={view}
      anchor={anchor}
      today={today}
      now={now}
      zone={zone}
      weekStart={weekStart}
      workDays={time.work_days}
      entries={entries}
      format={format}
      onChangeView={onChangeView}
      onChangeAnchor={onChangeAnchor}
      onOpen={(entry) => {
        if (entry.itemId) router.push(`/i/${entry.itemId}`);
      }}
      onMove={move}
      {...(renderDayOverlay && { renderDayOverlay })}
    />
  );
}
