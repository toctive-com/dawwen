// SPDX-License-Identifier: AGPL-3.0-only
import '../src/intl-polyfills';
import { ToastProvider, useTheme } from '@dawwen/ui';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DirectionRoot } from '../src/direction';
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
  const { colors, isDark } = useTheme();
  const { t } = useI18n();
  const route = usePathname();
  const background = { backgroundColor: colors.background };
  return (
    <DirectionRoot style={background}>
      <ToastProvider closeLabel={t('app.close')} route={route}>
        <Stack screenOptions={{ headerShown: false, contentStyle: background }} />
      </ToastProvider>
      <StatusBar style={isDark ? 'light' : 'dark'} />
    </DirectionRoot>
  );
}
