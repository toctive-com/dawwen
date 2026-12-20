// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Circle, Svg } from 'react-native-svg';
import { useAccent, useTheme } from '../theme.js';

/** It fills like a clock, so in the same way in both languages. */
export function ProgressRing({
  value,
  label,
  size: wanted = 48,
  children,
}: {
  /** From 0 to 1. */
  value: number;
  /** What it is the progress of. Screen readers say it with the percentage. */
  label: string;
  size?: number;
  /** In the middle, for example a number. Screen readers skip it. */
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  const { accent } = useAccent();
  // With large letters, the number in the middle needs a larger ring.
  const { fontScale } = useWindowDimensions();
  const size = children === undefined ? wanted : wanted * Math.max(fontScale, 1);
  const part = Math.min(Math.max(value, 0), 1) || 0; // 0 of 0 tasks is not a number
  const width = Math.max(size / 10, 3);
  const ring = {
    cx: size / 2,
    cy: size / 2,
    r: (size - width) / 2,
    strokeWidth: width,
    fill: 'none',
  };
  const length = 2 * Math.PI * ring.r;
  return (
    <View
      accessible
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(part * 100)}
      style={[styles.box, { width: size, height: size }]}
    >
      <Svg width={size} height={size} style={styles.ring}>
        <Circle {...ring} stroke={colors.control} strokeWidth={width / 3} />
        {part > 0 && (
          <Circle
            {...ring}
            stroke={accent}
            strokeLinecap={part < 1 ? 'round' : 'butt'}
            strokeDasharray={[part * length, length]}
          />
        )}
      </Svg>
      <View aria-hidden importantForAccessibility="no-hide-descendants">
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  ring: { ...StyleSheet.absoluteFill, transform: [{ rotate: '-90deg' }] }, // begins at the top
});
