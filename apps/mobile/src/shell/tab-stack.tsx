// SPDX-License-Identifier: AGPL-3.0-only
import { useTheme } from '@dawwen/ui';
import { Stack } from 'expo-router';

/**
 * The stack inside one tab: at most one level below its root (Behavior 2). The native stack swipes back from the right
 * edge in Arabic on iOS (docs/spikes/RTL.md, measured on simulators).
 */
export function TabStack() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}
    />
  );
}
