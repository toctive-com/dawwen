// SPDX-License-Identifier: AGPL-3.0-only
import '../src/intl-polyfills';
import { useTheme } from '@dawwen/ui';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider, useI18n } from '../src/i18n';
import { AppThemeProvider } from '../src/theme';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppThemeProvider>
        <I18nProvider>
          <Screens />
        </I18nProvider>
      </AppThemeProvider>
    </SafeAreaProvider>
  );
}

function Screens() {
  const { direction } = useI18n();
  const { colors, isDark } = useTheme();
  const background = { backgroundColor: colors.background };
  return (
    <View style={[styles.root, background, { direction }]}>
      <Stack screenOptions={{ headerShown: false, contentStyle: background }} />
      <StatusBar style={isDark ? 'light' : 'dark'} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
