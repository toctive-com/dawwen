// SPDX-License-Identifier: AGPL-3.0-only
// The header of every tab (E4 F4.7 Behavior 1): at the inline start the scope of the views and its switcher (F4.1,
// T4.1-06), at the inline end search (F3.5) and the sync indicator (F0.5, T0.5-10). No settings gear: Settings is in أنا
// and at the bottom of the sidebar.
import { IconButton, SPACING, StatusButton } from '@dawwen/ui';
import { useSyncClient } from '@dawwen/sync/client';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { SyncBanner, SyncIndicator } from '../sync/status';
import { ScopeSwitcher } from '../workspaces/scope-switcher';

/** `hasSearch` is false where the sidebar has the search field already. */
export function ShellHeader({ hasSearch }: { hasSearch: boolean }) {
  const { t } = useI18n();
  const client = useSyncClient();
  return (
    <View style={styles.header} testID="shell-header">
      <View style={styles.row}>
        <View style={styles.start}>{client ? <ScopeSwitcher /> : <PortfolioChip />}</View>
        {hasSearch && (
          <IconButton
            icon="search"
            label={t('shell.search')}
            onPress={() => {
              router.push('/search');
            }}
            testID="header-search"
          />
        )}
        <SyncIndicator />
      </View>
      <SyncBanner />
    </View>
  );
}

/** Before the database of the user opens there is nothing to switch to yet. */
function PortfolioChip() {
  const { t } = useI18n();
  return (
    <StatusButton
      label={t('shell.portfolio')}
      icon="layout-grid"
      onPress={() => {
        router.navigate('/w');
      }}
      testID="scope"
    />
  );
}

const styles = StyleSheet.create({
  header: { gap: SPACING.sm, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  start: { flex: 1, flexDirection: 'row', alignItems: 'center' },
});
