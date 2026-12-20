// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from 'react';
import { Animated, type DimensionValue, Platform, StyleSheet, type ViewStyle } from 'react-native';
import { useReducedMotion } from '../accessibility.js';
import { useTheme } from '../theme.js';
import { RADII } from '../tokens.js';

const PULSE = 900;
const web = Platform.OS === 'web';

/** The shape of something that is loading. Screen readers skip it: put `aria-busy` on the list around it. */
export function Skeleton({
  width = '100%',
  height = 20,
  radius = 'sm',
}: {
  width?: DimensionValue;
  height?: number;
  radius?: keyof typeof RADII;
}) {
  const { colors } = useTheme();
  const isReduced = useReducedMotion();
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (web || isReduced) return undefined;
    const to = (toValue: number) =>
      Animated.timing(opacity, { toValue, duration: PULSE, useNativeDriver: true });
    const pulse = Animated.loop(Animated.sequence([to(0.4), to(1)]));
    pulse.start();
    return () => {
      pulse.stop();
      opacity.setValue(1);
    };
  }, [isReduced, opacity]);
  return (
    <Animated.View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.box,
        { width, height, borderRadius: RADII[radius], backgroundColor: colors.border },
        web ? !isReduced && styles.pulse : { opacity },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  box: { maxWidth: '100%' },
  // A browser has to do this itself. `Animated` renders with React there, on every frame, and then React never finishes
  // a part of the page that came later: the thing that the skeleton stands for.
  pulse: {
    animationKeyframes: [{ '50%': { opacity: 0.4 } }], // `Animated.View` drops an object outside a list
    animationDuration: `${String(PULSE * 2)}ms`,
    animationIterationCount: 'infinite',
  } as ViewStyle,
});
