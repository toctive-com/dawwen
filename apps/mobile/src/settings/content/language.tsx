// SPDX-License-Identifier: AGPL-3.0-only
// Language & region. The theme is here now; the language, numerals, time zone, week start and day boundary are T0.9-02.
import type { ThemeChoice } from '@dawwen/core';
import { SegmentedControl } from '@dawwen/ui';
import { useI18n } from '../../i18n';
import { useThemeSetting } from '../../theme';

export function LanguageSection() {
  const { t } = useI18n();
  const { choice, setChoice } = useThemeSetting();
  const themes: { value: ThemeChoice; label: string }[] = [
    { value: 'light', label: t('settings.theme_light') },
    { value: 'dark', label: t('settings.theme_dark') },
    { value: 'system', label: t('settings.theme_system') },
  ];
  // The choice syncs to the other devices of the account.
  return (
    <SegmentedControl
      label={t('settings.theme')}
      options={themes}
      value={choice}
      onChange={setChoice}
      testID="theme"
    />
  );
}
