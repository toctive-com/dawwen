// SPDX-License-Identifier: AGPL-3.0-only
import '../src/intl-polyfills';
import { ToastProvider, useTheme } from '@dawwen/ui';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { type ComponentProps, type ReactNode, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider, useSession } from '../src/auth/provider';
import { QuickCaptureHost } from '../src/capture/quick-capture-host';
import { DirectionRoot } from '../src/direction';
import { I18nProvider, useI18n } from '../src/i18n';
import { LockScreen, PrivacyCover } from '../src/lock/lock-screen';
import { AppLockProvider, useAppLock } from '../src/lock/provider';
import { useCanonicalWebLink } from '../src/shell/canonical-link';
import { preloadTabsFrame } from '../src/shell/tabs-frame';
import { runRequestedCheck } from '../src/sync/check';
import { AppSyncProvider } from '../src/sync/provider';
import { AppThemeProvider } from '../src/theme';

export default function RootLayout() {
  useEffect(runRequestedCheck, []);
  return (
    <SafeAreaProvider>
      <AppThemeProvider>
        <I18nProvider>
          <SessionProvider>
            <AppLockProvider>
              <AppSyncProvider>
                <Screens />
              </AppSyncProvider>
            </AppLockProvider>
          </SessionProvider>
        </I18nProvider>
      </AppThemeProvider>
    </SafeAreaProvider>
  );
}

/** The screens for an account only, mounted once the stored session is known. */
const SIGNED_IN_SCREENS: ReadonlySet<string> = new Set([
  '(tabs)',
  'search',
  'passkeys',
  'i/[itemId]',
  'brief/[date]',
  'capture/text',
]);

/**
 * Screens that work while the app lock is engaged: the capture surfaces (record button overlay, quick capture; F1.1,
 * D-045). They record and save, read `useAppLock().status`, and show no other data. None exists yet.
 */
export const LOCK_FREE_SCREENS: ReadonlySet<string> = new Set();

/**
 * The item screen (F4.2 Behavior 8) is transparent: the list it was opened from stays behind it, with its scroll
 * position, and the screen draws its own sheet or panel and its own motion.
 */
const SCREEN_OPTIONS: Readonly<Record<string, ComponentProps<typeof Stack.Screen>['options']>> = {
  'i/[itemId]': { presentation: 'transparentModal', animation: 'none' },
};

/** A cold link to a screen above the tabs, such as an item, opens it over Today (the first tab). */
export const unstable_settings = { anchor: '(tabs)' };

function Screens() {
  const { colors, isDark } = useTheme();
  const { t } = useI18n();
  const route = usePathname();
  const session = useSession();
  useCanonicalWebLink();
  const background = { backgroundColor: colors.background };
  // While the stored session is read. A device with one is signed in, also offline (F0.4 AC 1).
  const isSignedIn = session.status !== 'signed_out';
  const isLoading = session.status === 'loading';
  const lock = useAppLock();
  // The app lock (D-045): until it opens, the screens of the account are not rendered at all, so no note can show
  // through, be read by a screen reader, or be queried. Navigation keeps its place for after the unlock.
  const isLocked = isSignedIn && lock.status !== 'unlocked';
  // The frame of the tabs loads with the session in a browser, so a signed-in start does not wait for it afterwards.
  useEffect(() => {
    if (session.status === 'signed_in') preloadTabsFrame();
  }, [session.status]);
  // Behind the cover nobody sees them, but a screen reader would read them and their queries would run: they wait.
  const screenLayout = (screen: { route: { name: string }; children: ReactNode }) => {
    const name = screen.route.name;
    const waits =
      (isLoading && SIGNED_IN_SCREENS.has(name)) ||
      (isLocked && SIGNED_IN_SCREENS.has(name) && !LOCK_FREE_SCREENS.has(name));
    return <>{waits ? null : screen.children}</>;
  };
  return (
    <DirectionRoot style={background}>
      <ToastProvider closeLabel={t('app.close')} route={route}>
        <Stack
          screenOptions={{ headerShown: false, contentStyle: background }}
          screenLayout={screenLayout}
        >
          <Stack.Protected guard={isSignedIn} redirectTo="/sign-in">
            {[...SIGNED_IN_SCREENS].map((name) => (
              <Stack.Screen key={name} name={name} options={SCREEN_OPTIONS[name] ?? {}} />
            ))}
          </Stack.Protected>
          <Stack.Protected guard={!isSignedIn} redirectTo="/">
            <Stack.Screen name="sign-in" />
          </Stack.Protected>
          {/* The emailed link opens in either state; the pages for development need no account. */}
          <Stack.Screen name="auth/verify" />
          {/* Only a redirect to Today, which is guarded itself. */}
          <Stack.Screen name="index" />
        </Stack>
        {/* Over every screen, once the database of the user is open. Save writes through T1.3-04 once it lands.
            Hidden while the app lock is engaged: its suggestions show people and workspaces (D-045). */}
        {!isLocked && <QuickCaptureHost />}
        {isLoading && <View style={[StyleSheet.absoluteFill, background]} />}
        {isLocked && !isLoading && lock.status === 'locked' && <LockScreen />}
        {isLocked && lock.status === 'checking' && <PrivacyCover />}
        {lock.isCovered && <PrivacyCover />}
      </ToastProvider>
      <StatusBar style={isDark ? 'light' : 'dark'} />
    </DirectionRoot>
  );
}
