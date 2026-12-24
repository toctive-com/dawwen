// SPDX-License-Identifier: AGPL-3.0-only
import { Button, SPACING, Text } from '@dawwen/ui';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSessionManager } from '../src/auth/provider';
import { useI18n } from '../src/i18n';

/** Placeholder until the Today screen lands (F4.7). */
export default function HomeScreen() {
  const { t } = useI18n();
  const session = useSessionManager();
  return (
    <SafeAreaView style={styles.screen}>
      <Text variant="display" isHeading>
        {t('app.name')}
      </Text>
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING.xl },
});
