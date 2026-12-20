// SPDX-License-Identifier: AGPL-3.0-only
import { LocaleProvider } from 'expo-router';
import { type ReactNode, useLayoutEffect } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { useI18n } from './i18n';
import { applyToPage, directionProps } from './page-direction';

/**
 * Gives everything inside the direction of the language, and changes it while the app runs. Nothing may read
 * `I18nManager`: it has the direction of the phone, from when the app started (docs/spikes/RTL.md).
 */
export function DirectionRoot(props: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { direction, locale } = useI18n();
  useLayoutEffect(() => {
    applyToPage({ direction, locale });
  }, [direction, locale]);
  return (
    <LocaleProvider direction={direction}>
      <View {...directionProps(direction)} style={[styles.root, props.style, { direction }]}>
        {props.children}
      </View>
    </LocaleProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
