// SPDX-License-Identifier: AGPL-3.0-only
// What the app shows while it is locked or off the screen (F0.4 "App lock", D-045). Neither shows a note, a title or a
// count: the screens behind them are not even rendered (app/_layout.tsx).
import { Button, Pane, SPACING, Text, useTheme } from '@dawwen/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useI18n } from '../i18n';
import { useAppLock } from './provider';

/** The lock: the prompt of the system opens by itself once, and the button asks again. */
export function LockScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const lock = useAppLock();
  const [hasFailed, setFailed] = useState(false);
  const { unlock, isCovered } = lock;
  const ask = useCallback(() => {
    setFailed(false);
    void unlock().then((result) => {
      setFailed(result === 'failed');
    });
  }, [unlock]);
  // Once, and only while the app is on the screen: a prompt for an app in the background fails at once.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || isCovered || AppState.currentState !== 'active') return;
    asked.current = true;
    ask();
  }, [ask, isCovered]);
  return (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}
      testID="app-lock"
      accessibilityViewIsModal
    >
      <SafeAreaView style={styles.fill}>
        <Pane>
          <View style={styles.column}>
            <Text variant="title" isHeading>
              {t('lock.title')}
            </Text>
            <Text color="muted">{t('lock.body')}</Text>
            <Button
              kind="primary"
              label={t('lock.unlock')}
              isBusy={lock.isAuthenticating}
              onPress={ask}
              testID="app-lock-unlock"
            />
            {hasFailed && (
              <View accessibilityRole="alert" accessibilityLiveRegion="polite">
                <Text color="danger" testID="app-lock-failed">
                  {t('lock.failed')}
                </Text>
              </View>
            )}
          </View>
        </Pane>
      </SafeAreaView>
    </View>
  );
}

/** A plain sheet in the colour of the app, for the picture that the app switcher takes. */
export function PrivacyCover() {
  const { colors } = useTheme();
  return (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}
      testID="privacy-cover"
      aria-hidden
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'center', padding: SPACING.lg },
  column: { width: '100%', maxWidth: 420, alignSelf: 'center', gap: SPACING.lg },
});
