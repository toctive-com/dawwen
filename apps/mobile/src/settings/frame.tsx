// SPDX-License-Identifier: AGPL-3.0-only
// Settings (F0.9, T0.9-01): the list of sections and the chosen one, side by side on a tablet, a browser or the desktop
// and one at a time on a phone (`ListDetail`, D-100). `dawwen://settings/<section>` opens a section with the list behind
// it, so Back on a phone returns to the list and Back from the list to أنا.
import { settingsSectionOf, type SettingsSection } from '@dawwen/core';
import { ListDetail, useTheme, useWindowClass } from '@dawwen/ui';
import { router, Stack, useGlobalSearchParams, useSegments } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { keyOf } from '../shell/destinations';
import { ScreenBar } from '../shell/screen';
import { SettingsList } from './list';

/** The section whose route is open, if any. */
export function useChosenSection(): SettingsSection | undefined {
  // Not from the parameters alone: after `dismissTo` the list still has the parameter of the section.
  const isChosen = useSegments().at(-1) === '[section]';
  const { section } = useGlobalSearchParams<{ section?: string }>();
  return isChosen && typeof section === 'string' ? settingsSectionOf(section) : undefined;
}

export function SettingsFrame() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const isWide = useWindowClass() !== 'compact';
  const chosen = useChosenSection();
  // On a phone the section covers the list: the bar names it, and Back returns to the list.
  const isSectionAlone = !isWide && chosen !== undefined;
  return (
    <View style={styles.screen} testID={chosen ? 'screen-settings-section' : 'screen-settings'}>
      <ScreenBar
        title={isSectionAlone ? t(keyOf(chosen.title_key)) : t('shell.settings')}
        // The list that had the focus is hidden now, or comes back: the keyboard starts at the title.
        focusKey={isSectionAlone ? chosen.id : 'list'}
        onBack={() => {
          router.dismissTo(isSectionAlone ? '/settings' : '/me');
        }}
      />
      <ListDetail
        isChosen={chosen !== undefined}
        list={
          <SettingsList
            chosen={chosen?.id}
            isWide={isWide}
            onChoose={(section) => {
              const route = {
                pathname: '/settings/[section]',
                params: { section: section.id },
              } as const;
              // On a wide window one step back still leads to the list, however many sections were looked at.
              if (isWide && chosen) router.replace(route);
              else router.push(route);
            }}
          />
        }
        detail={
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.background },
            }}
          />
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1 } });
