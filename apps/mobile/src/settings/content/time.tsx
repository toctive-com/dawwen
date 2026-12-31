// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Time & prayer (E0 F0.9 Behavior "Time & prayer", T0.9-03): the city (D-042: only the city is stored or
// sent, `CitySetting` of T5.6-02), the prayer method and Asr method, today's prayer times live from `core/time/prayer`
// at the city's own coordinates, the days off (the complement of `time_prefs.work_days`, D-097), the built-in Egyptian
// holidays (D-041), the times of the morning brief and of closing the day, the weekly review slot (Friday, D-039, owned
// by F6.1) and a link to quiet hours in Notifications. The religious switches are T0.9-13.
import { updateSettings } from '@dawwen/core/settings';
import { localDateOf } from '@dawwen/core/zone';
import { createFormat, type WallTime } from '@dawwen/i18n';
import { cityById, cityLabel, DEFAULT_CITY_ID } from '@dawwen/i18n/places';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import { Badge, Button, Chip, SPACING, Text, TimePicker, useToast } from '@dawwen/ui';
import { router } from 'expo-router';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { z } from 'zod';
import { useI18n } from '../../i18n';
import { CitySetting } from '../../location/city-picker';
import { useReaderFormat } from '../../notifications/unread';
import { refusalText } from '../refusal';
import {
  cityZone,
  dayOfWeekday,
  groupOf,
  prayerPlace,
  reviewSlotText,
  showsPrayerTimes,
  TIME_SETTINGS_QUERY,
  type TimeSettingsRow,
  todaysPrayers,
  toggleDayOff,
  upcomingHolidays,
  weekOrder,
} from './time-model';

const PRAYER_KEYS = {
  fajr: 'time_settings.fajr',
  dhuhr: 'time_settings.dhuhr',
  asr: 'time_settings.asr',
  maghrib: 'time_settings.maghrib',
  isha: 'time_settings.isha',
  jumuah: 'time_settings.jumuah',
} as const;

/** The table marks the next prayer and the day changes at midnight: the section looks at the clock every minute. */
export const TIME_SECTION_CLOCK_MS = 60_000;

function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), TIME_SECTION_CLOCK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

type SettingsPatch = z.input<(typeof updateSettings)['args']>;

/** Writes one patch of `settings.update`, offline like every setting; a failure says so. */
function useSettingsWrite() {
  const client = useSyncClient();
  const toast = useToast();
  const i18n = useI18n();
  return async (args: SettingsPatch): Promise<boolean> => {
    if (!client) return false;
    try {
      await client.write(updateSettings, args);
      return true;
    } catch (failure) {
      toast.show({ message: refusalText(i18n, failure), tone: 'danger' });
      return false;
    }
  };
}

export function TimeSection() {
  const { data } = useQuery<TimeSettingsRow>(TIME_SETTINGS_QUERY);
  const row = data[0];
  const now = useClock();
  const { t } = useI18n();
  // `settings.update` changes the synced row, so the choices wait for it; what is only shown uses the defaults.
  const isReady = Boolean(useSyncClient()) && row !== undefined;
  return (
    <View style={styles.section}>
      {isReady ? (
        <CitySetting />
      ) : (
        <Text color="muted" testID="time-waiting">
          {t('time_settings.waiting')}
        </Text>
      )}
      <PrayerTimes row={row} now={now} />
      {isReady && <DaysOff row={row} />}
      <Holidays row={row} now={now} />
      {isReady && <Rituals row={row} />}
      <WeeklyReview row={row} />
      <QuietHours />
    </View>
  );
}

function Part({ title, children, testID }: { title: string; children: ReactNode; testID: string }) {
  return (
    <View style={styles.part} testID={testID}>
      <Text variant="heading" isHeading>
        {title}
      </Text>
      {children}
    </View>
  );
}

function PrayerTimes({ row, now }: { row: TimeSettingsRow | undefined; now: Date }) {
  const { t, locale } = useI18n();
  const format = useCityFormat(row);
  const religious = groupOf('religious_prefs', row?.religious_prefs);
  const place = prayerPlace(row);
  const today = localDateOf(now, format.timeZone);
  const todayKey = `${today.year}-${today.month}-${today.day}`;
  // Computed again when the city, the day or the minute changes; `prayerTimes` keeps the day in its cache.
  const prayers = useMemo(
    () => todaysPrayers(today, place, now),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `today` is a new object each render; its key is not.
    [todayKey, place.latitude, place.longitude, now],
  );
  const city = cityById(row?.location_city) ?? cityById(DEFAULT_CITY_ID);

  return (
    <Part title={t('time_settings.prayer_heading')} testID="time-prayer">
      <Fact label={t('time_settings.method')} value={t('time_settings.method_egyptian')} />
      <Fact label={t('time_settings.asr_method')} value={t('time_settings.asr_shafi')} />
      {showsPrayerTimes(row?.religious_features_enabled, religious) ? (
        <View style={styles.texts}>
          <Text color="muted" testID="time-prayer-city">
            {t('time_settings.today_in', { city: city ? cityLabel(city, locale) : '' })}
          </Text>
          <View role="list" testID="time-prayer-table">
            {prayers.map(({ prayer, at, isNext }) => (
              <View role="listitem" key={prayer} style={styles.line} testID={`prayer-${prayer}`}>
                <Text>{t(PRAYER_KEYS[prayer])}</Text>
                <View style={styles.trailing}>
                  {isNext && <Badge tone="accent" label={t('time_settings.next')} />}
                  <Text testID={`prayer-${prayer}-time`}>{format.time(at)}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : (
        <Text color="muted" testID="time-prayer-hidden">
          {t('time_settings.prayer_hidden')}
        </Text>
      )}
    </Part>
  );
}

/**
 * Dates and times on the clock of the chosen city, in the reader's language and digits: the table is "today in Cairo"
 * even while `user_settings.timezone` follows a trip (T0.9-02).
 */
function useCityFormat(row: TimeSettingsRow | undefined) {
  const { locale } = useI18n();
  const timeZone = cityZone(row?.location_city);
  const numerals = row?.numerals === 'arab' ? 'arab' : 'latn';
  return useMemo(
    () => ({ ...createFormat({ locale, numerals, timeZone }), timeZone }),
    [locale, numerals, timeZone],
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.texts}>
      <Text variant="caption" color="muted">
        {label}
      </Text>
      <Text>{value}</Text>
    </View>
  );
}

function DaysOff({ row }: { row: TimeSettingsRow | undefined }) {
  const { t } = useI18n();
  const { format } = useReaderFormat();
  const toast = useToast();
  const write = useSettingsWrite();
  const time = groupOf('time_prefs', row?.time_prefs);
  // Taps faster than the synced row: each one builds on the last written value, not on the last rendered one.
  const [pending, setPending] = useState<number[]>();
  const stored = time.work_days.join();
  if (pending && pending.join() === stored) setPending(undefined);
  const workDays = pending ?? time.work_days;
  const toggle = (day: number) => {
    const work_days = toggleDayOff(workDays, day);
    if (!work_days) {
      toast.show({ message: t('time_settings.days_off_last'), tone: 'neutral' });
      return;
    }
    setPending(work_days);
    void write({ group: 'time_prefs', patch: { work_days } }).then((isWritten) => {
      if (!isWritten) setPending(undefined);
    });
  };
  const isOff = (day: number) => !workDays.includes(day);
  const none = weekOrder(time.week_start).every((day) => !isOff(day));
  return (
    <Part title={t('time_settings.days_off_heading')} testID="time-days-off">
      <Text color="muted">{t('time_settings.days_off_hint')}</Text>
      <View style={styles.chips}>
        {weekOrder(time.week_start).map((day) => (
          <Chip
            key={day}
            label={format.weekday(dayOfWeekday(day))}
            isSelected={isOff(day)}
            onPress={() => toggle(day)}
            testID={`day-off-${day}`}
          />
        ))}
      </View>
      {none && (
        <Text variant="caption" color="muted" testID="time-days-off-none">
          {t('time_settings.days_off_none')}
        </Text>
      )}
    </Part>
  );
}

function Holidays({ row, now }: { row: TimeSettingsRow | undefined; now: Date }) {
  const { t, locale } = useI18n();
  const format = useCityFormat(row);
  const today = localDateOf(now, format.timeZone);
  const holidays = upcomingHolidays(today, locale);
  return (
    <Part title={t('time_settings.holidays_heading')} testID="time-holidays">
      <Text color="muted">{t('time_settings.holidays_hint')}</Text>
      <View role="list">
        {holidays.map((holiday) => {
          const when =
            holiday.start === holiday.end
              ? format.date(holiday.start)
              : t('time_settings.holiday_range', {
                  start: format.date(holiday.start),
                  end: format.date(holiday.end),
                });
          return (
            <View
              role="listitem"
              key={`${holiday.key}-${holiday.start}`}
              style={styles.holiday}
              testID={`holiday-${holiday.key}`}
            >
              <Text>{holiday.name}</Text>
              <Text variant="caption" color="muted">
                {holiday.mayMove
                  ? format.phrases([when, t('time_settings.holiday_may_move')])
                  : when}
              </Text>
            </View>
          );
        })}
      </View>
    </Part>
  );
}

function Rituals({ row }: { row: TimeSettingsRow | undefined }) {
  const { t } = useI18n();
  const planning = groupOf('planning_prefs', row?.planning_prefs);
  const write = useSettingsWrite();
  return (
    <Part title={t('time_settings.rituals_heading')} testID="time-rituals">
      <RitualTime
        name={t('time_settings.brief_time')}
        value={planning.brief_time}
        onSave={(brief_time) => write({ group: 'planning_prefs', patch: { brief_time } })}
        testID="brief-time"
      />
      <RitualTime
        name={t('time_settings.close_day_time')}
        value={planning.close_day_time}
        onSave={(close_day_time) => write({ group: 'planning_prefs', patch: { close_day_time } })}
        testID="close-day-time"
      />
    </Part>
  );
}

/** A time to change with the spinners and keep with one tap, so a few taps on the arrows are one command. */
function RitualTime({
  name,
  value,
  onSave,
  testID,
}: {
  name: string;
  value: string;
  onSave: (time: string) => Promise<boolean>;
  testID: string;
}) {
  const { t } = useI18n();
  const { format } = useReaderFormat();
  const toast = useToast();
  const [draft, setDraft] = useState<string>();
  const [isBusy, setBusy] = useState(false);
  const shown = (draft ?? value) as WallTime;
  const save = async () => {
    setBusy(true);
    const isSaved = await onSave(shown);
    setBusy(false);
    if (!isSaved) return;
    setDraft(undefined);
    toast.show({ message: t('time_settings.saved'), tone: 'success' });
  };
  return (
    <View style={styles.ritual}>
      <Text variant="label">{name}</Text>
      <TimePicker
        format={format}
        time={shown}
        onChangeTime={setDraft}
        timeLabels={{
          hour: t('time_settings.hour'),
          minute: t('time_settings.minute'),
          dayPeriod: t('time_settings.day_period'),
        }}
        testID={testID}
      />
      {draft !== undefined && draft !== value && (
        <Button
          label={t('time_settings.save', { name, time: format.wallTime(shown) })}
          isBusy={isBusy}
          onPress={() => void save()}
          testID={`${testID}-save`}
        />
      )}
    </View>
  );
}

function WeeklyReview({ row }: { row: TimeSettingsRow | undefined }) {
  const { t } = useI18n();
  const { format } = useReaderFormat();
  const planning = groupOf('planning_prefs', row?.planning_prefs);
  const enabled = row?.religious_features_enabled;
  const slot = reviewSlotText(planning.weekly_review_slot, enabled === 1 || enabled === true);
  const weekday = format.weekday(dayOfWeekday(slot.weekday));
  const text =
    slot.kind === 'at'
      ? t('time_settings.review_at', { weekday, time: format.wallTime(slot.time as WallTime) })
      : t(slot.kind === 'after' ? 'time_settings.review_after' : 'time_settings.review_before', {
          weekday,
          duration: format.duration(slot.minutes),
          prayer: t(PRAYER_KEYS[slot.prayer]),
        });
  return (
    <Part title={t('time_settings.review_heading')} testID="time-review">
      <Text testID="time-review-slot">{text}</Text>
    </Part>
  );
}

function QuietHours() {
  const { t } = useI18n();
  return (
    <Part title={t('time_settings.quiet_hours_heading')} testID="time-quiet-hours">
      <Text color="muted">{t('time_settings.quiet_hours_hint')}</Text>
      <Button
        kind="secondary"
        label={t('settings.open_linked', { name: t('settings.section_notifications') })}
        onPress={() => {
          router.navigate({
            pathname: '/settings/[section]',
            params: { section: 'notifications' },
          });
        }}
        testID="time-open-notifications"
      />
    </Part>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', gap: SPACING.xl },
  part: { alignSelf: 'stretch', gap: SPACING.md },
  texts: { gap: SPACING.xs },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  holiday: { gap: 2, paddingVertical: SPACING.xs },
  ritual: { gap: SPACING.sm, alignItems: 'flex-start' },
});
