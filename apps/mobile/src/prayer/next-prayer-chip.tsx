// SPDX-License-Identifier: AGPL-3.0-only
// The next prayer and the time left, in the Today header (F5.6 Behavior 6, T5.6-05). Shown only with the religious
// features and `features.prayer_display` on (D-038). The chip changes every minute and is not a live region; screen
// readers hear the countdown once at each step of `ANNOUNCE_AT_MINUTES`, politely, so it never talks over the reader.
import { announce, Chip, Text } from '@dawwen/ui';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { PRAYER_KEYS } from './prayer-keys';
import { announcementStep, minutesUntil, nextPrayer } from './prayer-model';
import { type PrayerDisplay, useMinuteClock, usePrayerDisplay } from './use-prayer-display';

export function NextPrayerChip() {
  const display = usePrayerDisplay();
  return display.isShown ? <Countdown display={display} /> : null;
}

function Countdown({ display }: { display: PrayerDisplay }) {
  const { t } = useI18n();
  const now = useMinuteClock();
  const { prayer, at, isJumuah } = nextPrayer(now, display.place, display.timeZone);
  const left = minutesUntil(now, at);
  const name = t(isJumuah ? PRAYER_KEYS.jumuah : PRAYER_KEYS[prayer]);
  const duration = display.format.duration(left);
  const spoken = useStepAnnouncement(
    `${at.getTime()}|${announcementStep(left) ?? ''}`,
    announcementStep(left) === null ? null : t('prayer.announce', { prayer: name, duration }),
  );
  return (
    <View style={styles.chip}>
      <Chip
        isStatic
        isSmall
        icon="clock"
        label={t('prayer.chip', { prayer: name, duration })}
        readerLabel={t('prayer.chip_reader', {
          prayer: name,
          time: display.format.time(at),
          duration,
        })}
        testID="next-prayer-chip"
      />
      {Platform.OS === 'web' && (
        <View aria-live="polite" style={styles.hidden} testID="next-prayer-live">
          <Text>{spoken}</Text>
        </View>
      )}
    </View>
  );
}

/**
 * Says `text` when `step` changes after the first paint (phones), and gives it to the web's polite live region. The
 * first value is not said: opening Today is not news.
 */
function useStepAnnouncement(step: string, text: string | null): string {
  const [said, setSaid] = useState({ step, text: '' });
  // A new step is noted while rendering, as React advises for state that follows a value.
  if (said.step !== step) setSaid({ step, text: text ?? '' });
  const spoken = said.step === step ? said.text : (text ?? '');
  useEffect(() => {
    if (spoken) announce(spoken);
  }, [spoken]);
  return spoken;
}

const styles = StyleSheet.create({
  chip: { flexShrink: 1, justifyContent: 'center' },
  // Read by screen readers, not drawn: one pixel, clipped.
  hidden: {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    opacity: 0,
  },
});
