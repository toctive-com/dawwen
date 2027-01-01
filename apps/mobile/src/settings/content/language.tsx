// SPDX-License-Identifier: AGPL-3.0-only
// Language & region (F0.9, T0.9-02): the language of the interface, the digits (Western by default, D-062), the theme,
// the time zone (Cairo by default; the device's zone is only offered, and asked about by the travel prompt), the first
// day of the week (Saturday, D-036) and where «بكرة» begins (Fajr, D-037). With them, the other F2.4 readings of
// `time_prefs` (T2.4-10): a bare hour, and what «آخر الأسبوع» and «آخر الشهر» mean. Every choice is the account's and
// syncs.
import type { ThemeChoice } from '@dawwen/core';
import { createFormat, errorText, type Locale, type Numerals } from '@dawwen/i18n';
import {
  Button,
  ListItem,
  SegmentedControl,
  Sheet,
  SPACING,
  Text,
  TextField,
  useToast,
} from '@dawwen/ui';
import { type ReactNode, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n, useLanguageSetting } from '../../i18n';
import { useThemeSetting } from '../../theme';
import {
  type BareHourPolicy,
  type DayRollover,
  refusalOf,
  type RegionPatch,
  useRegion,
} from '../region';
import { dayOfWeekday } from './time-model';
import { cityOf, filterZones, offsetText, sameZone, zoneChoices } from '../time-zones';
import { useDeviceZone } from '../travel-prompt';

/** `time_prefs.week_start`, 0 being Sunday. */
const WEEK_STARTS = { saturday: 6, sunday: 0, monday: 1 } as const;
type WeekStart = keyof typeof WEEK_STARTS;
const weekStartOf = (day: number): WeekStart =>
  (Object.keys(WEEK_STARTS) as WeekStart[]).find((key) => WEEK_STARTS[key] === day) ?? 'saturday';

export function LanguageSection() {
  const i18n = useI18n();
  const { t } = i18n;
  const toast = useToast();
  const { chosen, locale, setLocale } = useLanguageSetting();
  const { choice, setChoice } = useThemeSetting();
  const { region, isReady, write } = useRegion();
  // Offline it waits in the queue of the sync, like every command (F0.5). A refusal on the device says why.
  const save = (change: RegionPatch) => {
    write(change).catch((failure: unknown) => {
      toast.show({ message: errorText(i18n, refusalOf(failure)), tone: 'danger' });
    });
  };

  const languages: { value: Locale; label: string }[] = [
    { value: 'ar', label: t('settings.language_ar') },
    { value: 'en', label: t('settings.language_en') },
  ];
  const numerals: { value: Numerals; label: string }[] = [
    { value: 'latn', label: t('settings.numerals_latn') },
    { value: 'arab', label: t('settings.numerals_arab') },
  ];
  const themes: { value: ThemeChoice; label: string }[] = [
    { value: 'light', label: t('settings.theme_light') },
    { value: 'dark', label: t('settings.theme_dark') },
    { value: 'system', label: t('settings.theme_system') },
  ];
  const weekStarts: { value: WeekStart; label: string }[] = [
    { value: 'saturday', label: t('settings.week_saturday') },
    { value: 'sunday', label: t('settings.week_sunday') },
    { value: 'monday', label: t('settings.week_monday') },
  ];
  const rollovers: { value: DayRollover; label: string }[] = [
    { value: 'fajr', label: t('settings.day_rollover_fajr') },
    { value: 'midnight', label: t('settings.day_rollover_midnight') },
  ];
  const bareHours: { value: BareHourPolicy; label: string }[] = [
    { value: 'waking_window', label: t('settings.bare_hour_waking') },
    { value: 'ask', label: t('settings.bare_hour_ask') },
  ];
  // Weekdays in the reader's language and digits, like the rest of the section.
  const format = useMemo(
    () =>
      createFormat({ locale: i18n.locale, numerals: region.numerals, timeZone: region.timeZone }),
    [i18n.locale, region.numerals, region.timeZone],
  );

  return (
    <View style={styles.section}>
      {/* The language is also kept on this device, for the first paint and for the server's mails to it. */}
      <Setting
        label={t('settings.language')}
        hint={chosen !== locale ? t('app.language_later') : undefined}
      >
        <SegmentedControl
          label={t('settings.language')}
          options={languages}
          value={chosen}
          onChange={setLocale}
          testID="language"
        />
      </Setting>
      <Setting label={t('settings.theme')}>
        <SegmentedControl
          label={t('settings.theme')}
          options={themes}
          value={choice}
          onChange={setChoice}
          testID="theme"
        />
      </Setting>
      {/* Choices of the synced settings row: they wait for it, as `settings.update` can only change a row that is here. */}
      {isReady ? (
        <>
          <Setting label={t('settings.numerals')}>
            <SegmentedControl
              label={t('settings.numerals')}
              options={numerals}
              value={region.numerals}
              onChange={(value) => {
                save({ group: 'general', patch: { numerals: value } });
              }}
              testID="numerals"
            />
          </Setting>
          <TimeZone
            zone={region.timeZone}
            numerals={region.numerals}
            onChange={(timezone) => {
              save({ group: 'general', patch: { timezone } });
            }}
          />
          <Setting label={t('settings.week_start')}>
            <SegmentedControl
              label={t('settings.week_start')}
              options={weekStarts}
              value={weekStartOf(region.weekStart)}
              onChange={(value) => {
                save({ group: 'time_prefs', patch: { week_start: WEEK_STARTS[value] } });
              }}
              testID="week-start"
            />
          </Setting>
          <Setting label={t('settings.day_rollover')} hint={t('settings.day_rollover_hint')}>
            <SegmentedControl
              label={t('settings.day_rollover')}
              options={rollovers}
              value={region.dayRollover}
              onChange={(value) => {
                save({ group: 'time_prefs', patch: { day_rollover: value } });
              }}
              testID="day-rollover"
            />
          </Setting>
          <Setting
            label={t('settings.bare_hour')}
            hint={t(
              region.bareHourPolicy === 'ask'
                ? 'settings.bare_hour_hint_ask'
                : 'settings.bare_hour_hint_waking',
            )}
          >
            <SegmentedControl
              label={t('settings.bare_hour')}
              options={bareHours}
              value={region.bareHourPolicy}
              onChange={(value) => {
                save({ group: 'time_prefs', patch: { bare_hour_policy: value } });
              }}
              testID="bare-hour"
            />
          </Setting>
          {/* One convention each for now (02 §2.14.2): shown, so the reader knows what the phrase will mean. */}
          <Setting label={t('settings.week_end')} isNamedByControl={false} testID="week-end">
            <Text>
              {t('settings.week_end_value', {
                weekday: format.weekday(dayOfWeekday(region.lastWorkDay)),
              })}
            </Text>
          </Setting>
          <Setting label={t('settings.month_end')} isNamedByControl={false} testID="month-end">
            <Text>{t('settings.month_end_value')}</Text>
          </Setting>
        </>
      ) : (
        <Text color="muted" testID="region-waiting">
          {t('settings.region_waiting')}
        </Text>
      )}
    </View>
  );
}

/**
 * One setting: its name above the control, and a line below that explains it. A control that says its name to screen
 * readers itself (`isNamedByControl`) does not have it read twice.
 */
function Setting({
  label,
  hint,
  isNamedByControl = true,
  children,
  testID,
}: {
  label: string;
  hint?: string | undefined;
  isNamedByControl?: boolean;
  children: ReactNode;
  testID?: string;
}) {
  return (
    <View style={styles.setting} testID={testID}>
      <View aria-hidden={isNamedByControl}>
        <Text variant="label">{label}</Text>
      </View>
      {children}
      {hint !== undefined && <Text color="muted">{hint}</Text>}
    </View>
  );
}

/** The zone with its offset now, a button to the device's zone when it differs, and a sheet with the others. */
function TimeZone({
  zone,
  numerals,
  onChange,
}: {
  zone: string;
  numerals: Numerals;
  onChange: (zone: string) => void;
}) {
  const { t, locale } = useI18n();
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // Read again when the app comes to the front, as the travel prompt does.
  const device = useDeviceZone();
  const label = useMemo(() => {
    const format = createFormat({ locale, numerals, timeZone: zone });
    const now = new Date();
    return (of: string) =>
      t('settings.time_zone_value', {
        city: cityOf(of),
        offset: offsetText(of, now, (value) => format.number(value)),
      });
  }, [t, locale, numerals, zone]);
  const zones = useMemo(() => filterZones(zoneChoices(zone, device), query), [zone, device, query]);
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  return (
    <Setting
      label={t('settings.time_zone')}
      hint={t('settings.time_zone_hint')}
      isNamedByControl={false}
      testID="time-zone"
    >
      <Text testID="time-zone-value">{label(zone)}</Text>
      <View style={styles.buttons}>
        <Button
          kind="secondary"
          label={t('settings.time_zone_change')}
          onPress={() => {
            setOpen(true);
          }}
          testID="time-zone-change"
        />
        {device && !sameZone(device, zone) && (
          <Button
            kind="quiet"
            label={t('settings.time_zone_use_device', { city: cityOf(device) })}
            onPress={() => {
              onChange(device);
            }}
            testID="time-zone-use-device"
          />
        )}
      </View>
      <Sheet
        isOpen={isOpen}
        onClose={close}
        title={t('settings.time_zone')}
        closeLabel={t('app.close')}
      >
        <TextField
          label={t('settings.time_zone_search')}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          testID="time-zone-search"
        />
        {zones.length === 0 ? (
          <Text color="muted">{t('settings.time_zone_none', { query })}</Text>
        ) : (
          zones.map((each) => (
            <ListItem
              key={each}
              title={label(each)}
              isSelected={each === zone}
              onPress={() => {
                if (each !== zone) onChange(each);
                close();
              }}
              testID={`time-zone-${each}`}
            />
          ))
        )}
      </Sheet>
    </Setting>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACING.xl, alignSelf: 'stretch' },
  setting: { gap: SPACING.xs, alignItems: 'flex-start' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
