// SPDX-License-Identifier: AGPL-3.0-only
import '../src/intl-polyfills';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider, useI18n } from '../src/i18n';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <I18nProvider>
        <Screens />
      </I18nProvider>
    </SafeAreaProvider>
  );
}

function Screens() {
  const { direction } = useI18n();
  return (
    <View style={[styles.root, { direction }]}>
      <Stack screenOptions={{ headerShown: false }} />
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
