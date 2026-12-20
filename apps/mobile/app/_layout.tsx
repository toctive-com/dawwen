// SPDX-License-Identifier: AGPL-3.0-only
import '../src/intl-polyfills';
import { useTheme } from '@dawwen/ui';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DirectionRoot } from '../src/direction';
import { I18nProvider } from '../src/i18n';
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
  const { colors, isDark } = useTheme();
  const background = { backgroundColor: colors.background };
  return (
    <DirectionRoot style={background}>
      <Stack screenOptions={{ headerShown: false, contentStyle: background }} />
      <StatusBar style={isDark ? 'light' : 'dark'} />
    </DirectionRoot>
  );
}
