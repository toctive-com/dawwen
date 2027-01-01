// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Prayer & seasons «الصلاة والمواسم» (E5 F5.6 Behavior 7, T5.6-05): the values of the prayer features, not
// their switches. The switches are F0.9's (T0.9-13, in Time & prayer) and this page links there instead of repeating
// them. It holds the city (the same `CitySetting` as Time & prayer, D-042), the method, today's table, the buffer of each
// prayer that the planner keeps free (`prayer_buffer_min`), the Jumu'ah block (`jumuah_block_min`) and the quiet minutes
// after the adhan (`prayer_quiet_min`, F3.7; 0 is off). With the religious features off, the values are hidden, not
// deleted (D-038).
import { JUMUAH_BLOCK_MIN_FLOOR } from '@dawwen/core/settings/groups';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import { Button, IconButton, SPACING, Text } from '@dawwen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../../i18n';
import { CitySetting } from '../../location/city-picker';
import { useReaderFormat } from '../../notifications/unread';
import { PRAYER_KEYS } from '../../prayer/prayer-keys';
import { Part, useSettingsWrite } from '../part';
import { PrayerTimes, useClock } from './time';
import {
  groupOf,
  type ReligiousSwitches,
  religiousSwitches,
  TABLE_PRAYERS,
  TIME_SETTINGS_QUERY,
  type TimeSettingsRow,
} from './time-model';

/** The steps of the − and + buttons. The settings take 0–240 minutes (02 §2.14.2). */
export const MINUTES_STEP = 5;
export const MINUTES_MAX = 240;

export function PrayerSection() {
  const { data } = useQuery<TimeSettingsRow>(TIME_SETTINGS_QUERY);
  const row = data[0];
  const now = useClock();
  const { t } = useI18n();
  const isReady = Boolean(useSyncClient()) && row !== undefined;
  const switches = religiousSwitches(row);
  return (
    <View style={styles.section}>
      <Switches isOn={switches.isOn} />
      {isReady ? (
        <CitySetting />
      ) : (
        <Text color="muted" testID="prayer-waiting">
          {t('time_settings.waiting')}
        </Text>
      )}
      <PrayerTimes row={row} now={now} />
      {isReady && switches.isOn && <PrayerMinutes row={row} switches={switches} />}
    </View>
  );
}

/** Where the switches are (T0.9-13): one link, and a word when they are off. */
function Switches({ isOn }: { isOn: boolean }) {
  const { t } = useI18n();
  return (
    <Part title={t('prayer.switches_heading')} testID="prayer-switches">
      <Text color="muted" testID="prayer-switches-state">
        {t(isOn ? 'prayer.switches_hint' : 'prayer.switches_off')}
      </Text>
      <Button
        kind="secondary"
        label={t('settings.open_linked', { name: t('settings.section_time') })}
        onPress={() => {
          router.navigate({ pathname: '/settings/[section]', params: { section: 'time' } });
        }}
        testID="prayer-open-switches"
      />
    </Part>
  );
}

type Religious = ReturnType<typeof groupOf<'religious_prefs'>>;

function PrayerMinutes({
  row,
  switches,
}: {
  row: TimeSettingsRow | undefined;
  switches: ReligiousSwitches;
}) {
  const { t } = useI18n();
  const write = useSettingsWrite();
  const religious: Religious = groupOf('religious_prefs', row?.religious_prefs);
  return (
    <>
      <Part title={t('prayer.buffers_heading')} testID="prayer-buffers">
        <Text color="muted">
          {t(switches.prayerAnchors ? 'prayer.buffers_hint' : 'prayer.anchors_off')}
        </Text>
        {TABLE_PRAYERS.map((prayer) => (
          <MinutesSetting
            key={prayer}
            name={t(PRAYER_KEYS[prayer])}
            value={religious.prayer_buffer_min[prayer]}
            min={0}
            onSave={(minutes) =>
              write({
                group: 'religious_prefs',
                patch: { prayer_buffer_min: { [prayer]: minutes } },
              })
            }
            testID={`prayer-buffer-${prayer}`}
          />
        ))}
      </Part>
      <Part title={t('prayer.jumuah_heading')} testID="prayer-jumuah">
        <Text color="muted">
          {t(switches.jumuahBlock ? 'prayer.jumuah_hint' : 'prayer.jumuah_off')}
        </Text>
        <MinutesSetting
          name={t('prayer.jumuah_minutes')}
          value={religious.jumuah_block_min}
          // The block starts 15 min before Dhuhr (F5.6 Behavior 4); settings.update refuses less.
          min={JUMUAH_BLOCK_MIN_FLOOR}
          onSave={(jumuah_block_min) =>
            write({ group: 'religious_prefs', patch: { jumuah_block_min } })
          }
          testID="prayer-jumuah-minutes"
        />
      </Part>
      <Part title={t('prayer.quiet_heading')} testID="prayer-quiet">
        <Text color="muted">
          {t(switches.prayerAnchors ? 'prayer.quiet_hint' : 'prayer.anchors_off')}
        </Text>
        <MinutesSetting
          name={t('prayer.quiet_minutes')}
          value={religious.prayer_quiet_min}
          min={0}
          onSave={(prayer_quiet_min) =>
            write({ group: 'religious_prefs', patch: { prayer_quiet_min } })
          }
          testID="prayer-quiet-minutes"
        />
      </Part>
    </>
  );
}

/** One number of minutes, one step per tap. Taps faster than sync build on the last written value. */
function MinutesSetting({
  name,
  value,
  min,
  onSave,
  testID,
}: {
  name: string;
  value: number;
  min: number;
  onSave: (minutes: number) => Promise<boolean>;
  testID: string;
}) {
  const { t } = useI18n();
  const { format } = useReaderFormat();
  const [pending, setPending] = useState<number>();
  if (pending !== undefined && pending === value) setPending(undefined);
  const shown = pending ?? value;
  const change = (by: number) => {
    const next = Math.min(MINUTES_MAX, Math.max(min, shown + by));
    if (next === shown) return;
    setPending(next);
    void onSave(next).then((isSaved) => {
      if (!isSaved) setPending(undefined);
    });
  };
  const text = shown === 0 ? t('prayer.minutes_off') : format.duration(shown);
  return (
    <View style={styles.minutes} testID={testID}>
      <Text style={styles.name}>{name}</Text>
      <View style={styles.stepper}>
        <IconButton
          icon="minus"
          label={t('prayer.less', { name })}
          isDisabled={shown <= min}
          onPress={() => change(-MINUTES_STEP)}
          testID={`${testID}-less`}
        />
        <Text style={styles.value} testID={`${testID}-value`}>
          {text}
        </Text>
        <IconButton
          icon="plus"
          label={t('prayer.more', { name })}
          isDisabled={shown >= MINUTES_MAX}
          onPress={() => change(MINUTES_STEP)}
          testID={`${testID}-more`}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', gap: SPACING.xl },
  minutes: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  name: { flexShrink: 1 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  value: { minWidth: 88, textAlign: 'center' },
});
