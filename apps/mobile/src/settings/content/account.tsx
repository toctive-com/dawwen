// SPDX-License-Identifier: AGPL-3.0-only
// Account & devices (F0.4). Passkeys and signing out work now; the devices list (T0.4-09) and app lock (T0.4-12) are
// named here so the section reads complete, and their tasks replace the rows.
import { Button, ListItem, SPACING } from '@dawwen/ui';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSessionManager } from '../../auth/provider';
import { useI18n } from '../../i18n';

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
      <View role="list">
        <View role="listitem">
          <ListItem title={t('settings.devices')} subtitle={t('settings.soon')} testID="devices" />
        </View>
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
