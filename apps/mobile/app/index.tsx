// SPDX-License-Identifier: AGPL-3.0-only
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useI18n } from '../src/i18n';

/** Placeholder until the Today screen lands (F4.7). */
export default function HomeScreen() {
  const { t } = useI18n();
  return (
    <SafeAreaView style={styles.screen}>
      <Text accessibilityRole="header" style={styles.title}>
        {t('app.name')}
      </Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 48, fontWeight: '700' },
});
