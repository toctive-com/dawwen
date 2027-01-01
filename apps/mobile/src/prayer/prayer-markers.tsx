// SPDX-License-Identifier: AGPL-3.0-only
// The prayer markers of a calendar day (F5.6 Behavior 6, F4.5): a thin line at each prayer in the column of a day, placed
// with `slotBox` of time-grid.ts like every block of the grid. Made for the calendar view (T4.5-09): it renders one
// `<DayPrayerMarkers>` over each day column. Nothing shows unless the religious features and `features.prayer_display`
// are on (D-038). A marker is a line, not a block: it takes no time and never stops a tap on what is under it.
import type { Day } from '@dawwen/i18n';
import { SPACING, Text, useTheme } from '@dawwen/ui';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { type Hours, slotBox } from '../time-grid';
import { PRAYER_KEYS } from './prayer-keys';
import { type PrayerMarker, prayerMarkers } from './prayer-model';
import { usePrayerDisplay } from './use-prayer-display';

/** The markers of `day` from the synced settings, or none when the display is off. */
export function DayPrayerMarkers({ day, hours }: { day: Day; hours: Hours }) {
  const display = usePrayerDisplay();
  const { place, timeZone, isShown } = display;
  const markers = useMemo(
    () => (isShown ? prayerMarkers([day], place, timeZone) : []),
    [isShown, day, place, timeZone],
  );
  if (markers.length === 0) return null;
  return <PrayerMarkers markers={markers} hours={hours} formatTime={display.format.time} />;
}

/** Lines at the given markers of one day column. The parent column is the positioned box. */
export function PrayerMarkers({
  markers,
  hours,
  formatTime,
}: {
  markers: readonly PrayerMarker[];
  hours: Hours;
  formatTime: (at: Date) => string;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const shown = markers.filter(
    ({ minutes }) => minutes >= hours.first * 60 && minutes < hours.last * 60,
  );
  return (
    <>
      {shown.map((marker) => {
        const { top } = slotBox(marker.minutes, marker.minutes, hours);
        const name = t(PRAYER_KEYS[marker.prayer]);
        const time = formatTime(marker.at);
        return (
          <View
            key={`${marker.day}-${marker.prayer}`}
            pointerEvents="none"
            role="img"
            aria-label={t('prayer.marker', { prayer: name, time })}
            style={[styles.marker, { top }]}
            testID={`prayer-marker-${marker.day}-${marker.prayer}`}
          >
            <View
              style={[styles.line, { backgroundColor: colors.muted }]}
              testID={`prayer-marker-${marker.day}-${marker.prayer}-line`}
            />
            <View style={styles.label}>
              <Text variant="caption" color="muted">
                {name}
              </Text>
            </View>
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  // A box of no height at the prayer's minute, from the start edge to the end edge (the same in Arabic and English):
  // the line is drawn at its very top, and the name hangs below it, so the minute is where the line is.
  marker: { position: 'absolute', start: 0, end: 0, height: 0, overflow: 'visible' },
  line: {
    position: 'absolute',
    top: 0,
    start: 0,
    end: 0,
    height: StyleSheet.hairlineWidth * 2,
    opacity: 0.6,
  },
  label: { position: 'absolute', top: SPACING.xs / 2, end: 0 },
});
