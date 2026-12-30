// SPDX-License-Identifier: AGPL-3.0-only
// Account & devices (F0.4): passkeys, signing out, the signed-in devices (T0.4-09). App lock (T0.4-12) is named here so
// the section reads complete, and its task replaces the row.
import { Button, ListItem, SPACING } from '@dawwen/ui';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSessionManager } from '../../auth/provider';
import { useI18n } from '../../i18n';
import { DevicesList } from './devices';

export function AccountSection() {
  const { t } = useI18n();
  const session = useSessionManager();
  return (
    <View style={styles.section}>
      <View style={styles.buttons}>
        <Button
          kind="secondary"
          label={t('sign_in.passkeys')}
          onPress={() => {
            router.push('/passkeys');
          }}
          testID="open-passkeys"
        />
        {/* Its guard for pending uploads comes with F1.2. */}
        <Button
          kind="secondary"
          label={t('sign_in.sign_out')}
          onPress={() => void session.signOut()}
          testID="sign-out"
        />
      </View>
      <DevicesList />
      <View role="list">
        <View role="listitem">
          <ListItem
            title={t('settings.app_lock')}
            subtitle={t('settings.soon')}
            testID="app-lock"
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', gap: SPACING.lg },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
});
