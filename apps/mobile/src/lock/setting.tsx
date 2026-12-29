// SPDX-License-Identifier: AGPL-3.0-only
// The app lock of this device in Settings (F0.4 "App lock"): a device-local choice ("على هذا الجهاز فقط") that never
// syncs. The account's default (`security_prefs`) is changed with step-up in Settings → Account (T0.9-01).
import { Chip, SPACING, Text } from '@dawwen/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { choiceOf, LOCK_AFTER_CHOICES, type LockChoice } from './policy';
import { isBrowser } from './platform';
import { useAppLock } from './provider';

const CHOICES: readonly LockChoice[] = [...LOCK_AFTER_CHOICES, 'off'];

export function AppLockSetting() {
  const { t } = useI18n();
  const lock = useAppLock();
  const current = choiceOf(lock.lock);
  const labelOf = (choice: LockChoice) => {
    if (choice === 'off') return t('lock.off');
    if (choice === 0) return t('lock.immediately');
    return t('lock.after', { count: choice });
  };
  return (
    <View style={styles.setting} testID="app-lock-setting">
      <Text variant="heading" isHeading>
        {t('lock.setting')}
      </Text>
      {!lock.isAvailable && lock.status !== 'checking' ? (
        <Text color="muted" testID="app-lock-unavailable">
          {isBrowser() ? t('lock.unavailable_web') : t('lock.unavailable')}
        </Text>
      ) : (
        <>
          <Text color="muted">{t('lock.setting_hint')}</Text>
          <View style={styles.choices}>
            {CHOICES.map((choice) => (
              <Chip
                key={choice}
                label={labelOf(choice)}
                isSelected={choice === current}
                onPress={() => void lock.choose(choice)}
                testID={`app-lock-${choice}`}
              />
            ))}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  setting: { width: '100%', maxWidth: 420, gap: SPACING.sm },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
