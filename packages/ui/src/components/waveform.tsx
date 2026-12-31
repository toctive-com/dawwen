// SPDX-License-Identifier: AGPL-3.0-only
// The live level of the microphone while recording (F1.1, T0.2-09). The screen feeds the levels; this only draws them.
import { StyleSheet, View } from 'react-native';
import { useAccent, useTheme } from '../theme.js';
import { RADII } from '../tokens.js';

/** Below this many decibels under full scale the level is 0: the noise of a quiet room. */
export const SILENCE_DB = -60;

/** A metering value in dBFS (`expo-audio`, `AnalyserNode`) as a level from 0 to 1. */
export function levelOfDecibels(decibels: number, silence = SILENCE_DB): number {
  if (!Number.isFinite(decibels)) return 0;
  return Math.min(Math.max((decibels - silence) / -silence, 0), 1);
}

/** The levels with one more at the end, keeping the newest `max`. */
export function addLevel(levels: readonly number[], level: number, max = 64): number[] {
  return [...levels, level].slice(-max);
}

export interface WaveformProps {
  /** From 0 to 1, the oldest first. Only the newest `bars` show. */
  levels: readonly number[];
  /** What it shows, for example "مستوى الصوت". Screen readers say only this: the bars change too often. */
  label: string;
  bars?: number;
  height?: number;
  /** Paused: the bars stay, in a quieter colour. */
  isPaused?: boolean;
}

const BAR = 3;
const GAP = 2;

/**
 * Time goes from left to right in both languages, as on every control of sound (docs/design-system.md, icon mirroring),
 * so the newest bar is always at the right and the waveform does not turn around in Arabic.
 */
export function Waveform({
  levels,
  label,
  bars = 32,
  height = 40,
  isPaused = false,
}: WaveformProps) {
  const { colors } = useTheme();
  const { accent } = useAccent();
  const shown = levels.slice(-bars);
  const padded = [...Array<number>(bars - shown.length).fill(0), ...shown];
  const color = isPaused ? colors.control : accent;
  return (
    <View
      accessible
      role="img"
      aria-label={label}
      style={[styles.wave, { height, width: bars * (BAR + GAP) - GAP }]}
    >
      {padded.map((level, index) => (
        <View
          // The bars move along: a bar is its place, not its level.
          key={index}
          aria-hidden
          style={[
            styles.bar,
            {
              height: Math.max(BAR, Math.min(Math.max(level, 0), 1) * height),
              backgroundColor: color,
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wave: { direction: 'ltr', flexDirection: 'row', alignItems: 'center', gap: GAP },
  bar: { width: BAR, borderRadius: RADII.full },
});
