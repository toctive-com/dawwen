// SPDX-License-Identifier: AGPL-3.0-only
// How long the recording runs (F1.1, T0.2-09): a warning before the limit of a voice note.
import type { Numerals } from '@dawwen/i18n';
import { StyleSheet, View } from 'react-native';
import { Icon } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import { SPACING } from '../tokens.js';
import { Text } from './text.js';

/** A voice note stops and saves at 30 minutes, with a warning from 25 (F1.1 Behavior, Limits). */
export const VOICE_NOTE_LIMIT_MS = 30 * 60_000;
export const VOICE_NOTE_WARNING_MS = 25 * 60_000;

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** `1:05`, or `1:02:05` from an hour, in the digits of the reader (D-062). */
export function formatElapsed(ms: number, numerals: Numerals = 'latn'): string {
  const total = Math.floor(Math.max(Number.isFinite(ms) ? ms : 0, 0) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = String(total % 60).padStart(2, '0');
  const text =
    hours > 0
      ? `${String(hours)}:${String(minutes).padStart(2, '0')}:${seconds}`
      : `${String(minutes)}:${seconds}`;
  return numerals === 'arab'
    ? text.replace(/\d/g, (digit) => ARABIC_DIGITS[Number(digit)] ?? digit)
    : text;
}

export interface RecordingTimerProps {
  elapsedMs: number;
  /** What it counts, for example "مدة التسجيل". Screen readers say it with the time. */
  label: string;
  numerals?: Numerals;
  /** From here the time shows as a warning, with an icon. The words of the warning are the screen's. */
  warningFromMs?: number;
  isPaused?: boolean;
}

/** The digits stay in one piece from left to right in both languages; it never speaks by itself. */
export function RecordingTimer({
  elapsedMs,
  label,
  numerals = 'latn',
  warningFromMs = VOICE_NOTE_WARNING_MS,
  isPaused = false,
}: RecordingTimerProps) {
  const { colors } = useTheme();
  const text = formatElapsed(elapsedMs, numerals);
  const isWarning = elapsedMs >= warningFromMs;
  const color = isWarning ? colors.warning : isPaused ? colors.muted : colors.text;
  return (
    <View
      accessible
      role="timer"
      aria-label={`${label} ${text}`}
      aria-live="off"
      style={styles.timer}
    >
      {isWarning && <Icon name="triangle-alert" size={16} color={colors.warning} />}
      <Text variant="label" style={[styles.digits, { color }]}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  timer: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  // The width of the digits does not change, so the timer does not move every second.
  digits: { direction: 'ltr', writingDirection: 'ltr', fontVariant: ['tabular-nums'] },
});
