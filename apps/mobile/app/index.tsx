// SPDX-License-Identifier: AGPL-3.0-only
import type { ThemeChoice } from '@dawwen/core';
import { Button, SegmentedControl, SPACING, Text } from '@dawwen/ui';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSessionManager } from '../src/auth/provider';
import { useI18n } from '../src/i18n';
import { StorageNotice } from '../src/storage-notice';
import { useThemeSetting } from '../src/theme';
import { WorkspaceList } from '../src/workspaces/workspace-list';

/** Placeholder until the Today screen lands (F4.7). */
export default function HomeScreen() {
  const { t } = useI18n();
  const session = useSessionManager();
  const { choice, setChoice } = useThemeSetting();
  const themes: { value: ThemeChoice; label: string }[] = [
    { value: 'light', label: t('settings.theme_light') },
    { value: 'dark', label: t('settings.theme_dark') },
    { value: 'system', label: t('settings.theme_system') },
  ];
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="display" isHeading>
          {t('app.name')}
        </Text>
        <StorageNotice />
        <WorkspaceList />
        <View style={styles.settings}>
          {/* Until Settings → Language & region (T0.9-02). The choice syncs to the other devices of the account. */}
          <SegmentedControl
            label={t('settings.theme')}
            options={themes}
            value={choice}
            onChange={setChoice}
            testID="theme"
          />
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
      </ScrollView>
    </SafeAreaView>
  );
}

/** A readable column, also in a wide window, until the layout of F4.7 places the screens. */
const COLUMN = 560;

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    flexGrow: 1,
    alignItems: 'center',
    gap: SPACING.xl,
    padding: SPACING.lg,
    // Room for the sync indicator above.
    paddingTop: SPACING.xxxl,
    width: '100%',
    maxWidth: COLUMN,
    alignSelf: 'center',
  },
  settings: { alignItems: 'center', gap: SPACING.xl },
});
