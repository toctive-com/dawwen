// SPDX-License-Identifier: AGPL-3.0-only
import type { ThemeChoice } from '@dawwen/core';
import { Button, SegmentedControl, SPACING } from '@dawwen/ui';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSessionManager } from '../../../src/auth/provider';
import { useI18n } from '../../../src/i18n';
import { AppLockSetting } from '../../../src/lock/setting';
import { DestinationEmptyState, DestinationScreen } from '../../../src/shell/screen';
import { useThemeSetting } from '../../../src/theme';

/** أنا → النظام → الإعدادات. The sections of F0.9 (T0.9-01) replace what is here until then. */
export default function Settings() {
  const { t } = useI18n();
  const session = useSessionManager();
  const { choice, setChoice } = useThemeSetting();
  const themes: { value: ThemeChoice; label: string }[] = [
    { value: 'light', label: t('settings.theme_light') },
    { value: 'dark', label: t('settings.theme_dark') },
    { value: 'system', label: t('settings.theme_system') },
  ];
  return (
    <DestinationScreen id="settings" isBelowTab>
      <View style={styles.settings}>
        {/* Until Settings → Language & region (T0.9-02). The choice syncs to the other devices of the account. */}
        <SegmentedControl
          label={t('settings.theme')}
          options={themes}
          value={choice}
          onChange={setChoice}
          testID="theme"
        />
        {/* Until Settings → Account (T0.9-01), which also changes the account's default with step-up. */}
        <AppLockSetting />
        {/* Until Settings → Account (T0.9-01) and its guard for pending uploads (F1.2). */}
        <Button
          kind="secondary"
          label={t('sign_in.passkeys')}
          onPress={() => {
            router.push('/passkeys');
          }}
          testID="open-passkeys"
        />
        <Button
          kind="secondary"
          label={t('sign_in.sign_out')}
          onPress={() => void session.signOut()}
          testID="sign-out"
        />
      </View>
      <DestinationEmptyState id="settings" />
    </DestinationScreen>
  );
}

const styles = StyleSheet.create({
  settings: { alignItems: 'center', gap: SPACING.xl },
});
