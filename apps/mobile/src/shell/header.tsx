// SPDX-License-Identifier: AGPL-3.0-only
// The header of every tab (E4 F4.7 Behavior 1): at the inline start the scope of the views (F4.1; its switcher is
// T4.1-06), at the inline end search (F3.5) and the sync indicator (F0.5, T0.5-10). No settings gear: Settings is in أنا
// and at the bottom of the sidebar.
import { IconButton, SPACING, StatusButton, WorkspacePill } from '@dawwen/ui';
import { useActiveScope, useQuery, useSyncClient } from '@dawwen/sync/client';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { SyncBanner, SyncIndicator } from '../sync/status';
import { lookOf, WORKSPACES_QUERY, type WorkspaceRow } from '../workspaces/workspace-list';

/** `hasSearch` is false where the sidebar has the search field already. */
export function ShellHeader({ hasSearch }: { hasSearch: boolean }) {
  const { t } = useI18n();
  const client = useSyncClient();
  return (
    <View style={styles.header} testID="shell-header">
      <View style={styles.row}>
        <View style={styles.start}>{client ? <ScopeChip /> : <PortfolioChip />}</View>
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

/** What the views show: one workspace, or the whole portfolio. */
function ScopeChip() {
  const { scope } = useActiveScope();
  const { data } = useQuery<WorkspaceRow>(WORKSPACES_QUERY);
  const workspace =
    scope.kind === 'workspace' ? data.find((row) => row.id === scope.id) : undefined;
  if (!workspace) return <PortfolioChip />;
  return (
    <WorkspacePill workspace={{ name: workspace.name, ...lookOf(workspace) }} testID="scope" />
  );
}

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
