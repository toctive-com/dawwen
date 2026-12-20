// SPDX-License-Identifier: AGPL-3.0-only
import { DirectionProvider, directionProps } from '@dawwen/ui';
import { LocaleProvider } from 'expo-router';
import { type ReactNode, useLayoutEffect } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { useI18n } from './i18n';
import { applyToPage } from './page-direction';

/**
 * Gives everything inside the direction of the language, and changes it while the app runs: navigation, our components
 * and layout (docs/spikes/RTL.md).
 */
export function DirectionRoot(props: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { direction, locale } = useI18n();
  useLayoutEffect(() => {
    applyToPage({ direction, locale });
  }, [direction, locale]);
  const root = directionProps(direction);
  return (
    <LocaleProvider direction={direction}>
      <DirectionProvider direction={direction}>
        <View {...root} style={[styles.root, props.style, root.style]}>
          {props.children}
        </View>
      </DirectionProvider>
    </LocaleProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
