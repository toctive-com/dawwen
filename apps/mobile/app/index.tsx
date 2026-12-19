// SPDX-License-Identifier: AGPL-3.0-only
import { fontStyle, scriptOf, useTheme } from '@dawwen/ui';
import { Platform, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useI18n } from '../src/i18n';

/** Placeholder until the Today screen lands (F4.7). */
export default function HomeScreen() {
  const { t, direction } = useI18n();
  const { colors } = useTheme();
  const name = t('app.name');
  const font = {
    script: scriptOf(name, direction === 'rtl' ? 'arabic' : 'latin'),
    size: 48,
    weight: 'bold',
    web: Platform.OS === 'web',
  } as const;
  return (
    <SafeAreaView style={styles.screen}>
      <Text accessibilityRole="header" style={[fontStyle(font), { color: colors.text }]}>
        {name}
      </Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
