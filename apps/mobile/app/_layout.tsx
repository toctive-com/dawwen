// SPDX-License-Identifier: AGPL-3.0-only
import '../src/intl-polyfills';
import { ToastProvider, useTheme } from '@dawwen/ui';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider, useSession } from '../src/auth/provider';
import { DirectionRoot } from '../src/direction';
import { I18nProvider, useI18n } from '../src/i18n';
import { runRequestedCheck } from '../src/sync/check';
import { AppSyncProvider } from '../src/sync/provider';
import { SyncStatus } from '../src/sync/status';
import { AppThemeProvider } from '../src/theme';

export default function RootLayout() {
  useEffect(runRequestedCheck, []);
  return (
    <SafeAreaProvider>
      <AppThemeProvider>
        <I18nProvider>
          <SessionProvider>
            <AppSyncProvider>
              <Screens />
            </AppSyncProvider>
          </SessionProvider>
        </I18nProvider>
      </AppThemeProvider>
    </SafeAreaProvider>
  );
}

function Screens() {
  const { colors, isDark } = useTheme();
  const { t } = useI18n();
  const route = usePathname();
  const session = useSession();
  const background = { backgroundColor: colors.background };
  // While the stored session is read. A device with one is signed in, also offline (F0.4 AC 1).
  const isSignedIn = session.status !== 'signed_out';
  return (
    <DirectionRoot style={background}>
      <ToastProvider closeLabel={t('app.close')} route={route}>
        <Stack screenOptions={{ headerShown: false, contentStyle: background }}>
          <Stack.Protected guard={isSignedIn} redirectTo="/sign-in">
            <Stack.Screen name="index" />
            <Stack.Screen name="passkeys" />
          </Stack.Protected>
          <Stack.Protected guard={!isSignedIn} redirectTo="/">
            <Stack.Screen name="sign-in" />
          </Stack.Protected>
          {/* The emailed link opens in either state; the pages for development need no account. */}
          <Stack.Screen name="auth/verify" />
        </Stack>
        {session.status === 'signed_in' && <SyncStatus />}
        {session.status === 'loading' && <View style={[StyleSheet.absoluteFill, background]} />}
      </ToastProvider>
      <StatusBar style={isDark ? 'light' : 'dark'} />
    </DirectionRoot>
  );
}
