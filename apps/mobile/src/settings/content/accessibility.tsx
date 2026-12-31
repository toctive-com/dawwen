// SPDX-License-Identifier: AGPL-3.0-only
// Accessibility & feedback (E0 F0.9, T0.9-14): text size on top of the device's, reduced motion and high contrast (each
// "like the device" by default), haptics, earcons, and spoken confirmations. All but the last are kept on this device
// (accessibility/prefs.ts); spoken confirmations are `capture_prefs.spoken_confirmations` and reach every device.
import { CommandError, readSettings, updateSettings } from '@dawwen/core';
import { errorText } from '@dawwen/i18n';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import { SegmentedControl, SPACING, Text, useToast } from '@dawwen/ui';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { type Follow, TEXT_SCALES, type TextScale } from '../../accessibility/prefs';
import { useAccessibilitySetting } from '../../accessibility/provider';
import { useI18n } from '../../i18n';

/** The labels of the steps of `TEXT_SCALES`, in order. */
const SCALE_KEYS = [
  'settings.a11y_text_default',
  'settings.a11y_text_large',
  'settings.a11y_text_larger',
  'settings.a11y_text_largest',
] as const;

type OnOff = 'on' | 'off';

export const CAPTURE_PREFS_QUERY = 'SELECT capture_prefs FROM user_settings LIMIT 1';

/** The local database keeps a group as JSON text. Broken text reads as the defaults, as `readSettings` does. */
function groupOf(stored: unknown): unknown {
  if (typeof stored !== 'string') return stored;
  try {
    return JSON.parse(stored);
  } catch {
    return undefined;
  }
}

/** A choice with its name above it, and what it does under the name. */
function Choice({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View style={styles.choice}>
      <Text variant="label">{label}</Text>
      {hint !== undefined && (
        <Text variant="caption" color="muted">
          {hint}
        </Text>
      )}
      {children}
    </View>
  );
}

/**
 * Spoken confirmations of the account. Signed out there is no account to keep them in, so the choice is not shown. Until
 * the first sync brings the settings row, `settings.update` has nothing to change (`E_NOT_FOUND`), so the choice waits.
 */
function SpokenConfirmations({ onOff }: { onOff: { value: OnOff; label: string }[] }) {
  const i18n = useI18n();
  const { t } = i18n;
  const toast = useToast();
  const client = useSyncClient();
  const { data } = useQuery<{ capture_prefs: unknown }>(CAPTURE_PREFS_QUERY);
  if (!client) return null;
  const row = data[0];
  if (!row) {
    return (
      <Choice label={t('settings.a11y_spoken')} hint={t('settings.a11y_spoken_hint')}>
        <Text color="muted" testID="a11y-spoken-waiting">
          {t('settings.a11y_spoken_waiting')}
        </Text>
      </Choice>
    );
  }
  const isOn = readSettings('capture_prefs', groupOf(row.capture_prefs)).spoken_confirmations;
  return (
    <Choice label={t('settings.a11y_spoken')} hint={t('settings.a11y_spoken_hint')}>
      <SegmentedControl
        label={t('settings.a11y_spoken')}
        options={onOff}
        value={isOn ? 'on' : 'off'}
        onChange={(value) => {
          // Offline it waits in the queue of the sync, like every command (F0.5). A refusal on the device says why.
          client
            .write(updateSettings, {
              group: 'capture_prefs',
              patch: { spoken_confirmations: value === 'on' },
            })
            .catch((failure: unknown) => {
              const code = failure instanceof CommandError ? failure.code : 'E_INTERNAL';
              toast.show({ message: errorText(i18n, code), tone: 'danger' });
            });
        }}
        testID="a11y-spoken"
      />
    </Choice>
  );
}

export function AccessibilitySection() {
  const { t } = useI18n();
  const { prefs, change } = useAccessibilitySetting();
  const follow: { value: Follow; label: string }[] = [
    { value: 'system', label: t('settings.theme_system') },
    { value: 'on', label: t('settings.a11y_on') },
    { value: 'off', label: t('settings.a11y_off') },
  ];
  const onOff: { value: OnOff; label: string }[] = [
    { value: 'on', label: t('settings.a11y_on') },
    { value: 'off', label: t('settings.a11y_off') },
  ];
  const scales = TEXT_SCALES.map((scale, index) => ({
    value: String(scale),
    label: t(SCALE_KEYS[index] ?? SCALE_KEYS[0]),
  }));
  const switchOf = (isOn: boolean): OnOff => (isOn ? 'on' : 'off');
  return (
    <View style={styles.section}>
      <Text color="muted" testID="a11y-device-note">
        {t('settings.a11y_device_note')}
      </Text>
      <Choice label={t('settings.a11y_text')} hint={t('settings.a11y_text_hint')}>
        <SegmentedControl
          label={t('settings.a11y_text')}
          options={scales}
          value={String(prefs.text_scale)}
          onChange={(value) => {
            const scale = TEXT_SCALES.find((step) => String(step) === value);
            if (scale !== undefined) change({ text_scale: scale satisfies TextScale });
          }}
          testID="a11y-text"
        />
      </Choice>
      <Choice label={t('settings.a11y_motion')} hint={t('settings.a11y_motion_hint')}>
        <SegmentedControl
          label={t('settings.a11y_motion')}
          options={follow}
          value={prefs.reduced_motion}
          onChange={(reduced_motion) => change({ reduced_motion })}
          testID="a11y-motion"
        />
      </Choice>
      <Choice label={t('settings.a11y_contrast')} hint={t('settings.a11y_contrast_hint')}>
        <SegmentedControl
          label={t('settings.a11y_contrast')}
          options={follow}
          value={prefs.high_contrast}
          onChange={(high_contrast) => change({ high_contrast })}
          testID="a11y-contrast"
        />
      </Choice>
      <Choice label={t('settings.a11y_haptics')} hint={t('settings.a11y_haptics_hint')}>
        <SegmentedControl
          label={t('settings.a11y_haptics')}
          options={onOff}
          value={switchOf(prefs.haptics)}
          onChange={(value) => change({ haptics: value === 'on' })}
          testID="a11y-haptics"
        />
      </Choice>
      <Choice label={t('settings.a11y_earcons')} hint={t('settings.a11y_earcons_hint')}>
        <SegmentedControl
          label={t('settings.a11y_earcons')}
          options={onOff}
          value={switchOf(prefs.earcons)}
          onChange={(value) => change({ earcons: value === 'on' })}
          testID="a11y-earcons"
        />
      </Choice>
      <SpokenConfirmations onOff={onOff} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', alignItems: 'flex-start', gap: SPACING.xl },
  choice: { alignSelf: 'stretch', alignItems: 'flex-start', gap: SPACING.xs },
});
