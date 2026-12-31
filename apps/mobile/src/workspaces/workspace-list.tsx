// SPDX-License-Identifier: AGPL-3.0-only
// The workspaces of the tenant, as they arrived on this device through sync (F0.1 AC 1). The header switches between
// them (scope-switcher.tsx).
import {
  type WorkspaceColor,
  workspaceColorSchema,
  type WorkspaceIcon,
  workspaceIconSchema,
} from '@dawwen/core';
import {
  EmptyState,
  ListItem,
  Skeleton,
  SPACING,
  Text,
  WORKSPACE_BADGE_SIZE,
  WorkspaceBadge,
} from '@dawwen/ui';
import { useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';

/** The columns of `workspaces` that the list shows. Colour and icon are optional in the schema. */
export interface WorkspaceRow {
  id: string;
  name: string;
  kind: string;
  color: string | null;
  icon: string | null;
}

/** Live and in the order the user gave them; archived and deleted ones are not shown. */
export const WORKSPACES_QUERY =
  'SELECT id, name, kind, color, icon FROM workspaces ' +
  'WHERE deleted_at IS NULL AND archived_at IS NULL ORDER BY sort_key, id';

/** A workspace without a colour or an icon of its own still gets a valid one. */
export function lookOf(row: Pick<WorkspaceRow, 'kind' | 'color' | 'icon'>): {
  color: WorkspaceColor;
  icon: WorkspaceIcon;
} {
  return {
    color: workspaceColorSchema.safeParse(row.color).data ?? 'slate',
    icon:
      workspaceIconSchema.safeParse(row.icon).data ??
      (row.kind === 'personal' ? 'user' : 'briefcase'),
  };
}

const SKELETON_ROWS = 3;

export function WorkspaceList() {
  const { t } = useI18n();
  // While the database of the user opens, nothing can be read yet.
  const client = useSyncClient();
  return (
    <View style={styles.section} testID="workspaces">
      <Text variant="heading" isHeading>
        {t('workspaces.title')}
      </Text>
      {client ? <Rows /> : <Loading />}
    </View>
  );
}

function Rows() {
  const { data, isLoading } = useQuery<WorkspaceRow>(WORKSPACES_QUERY);
  const { hasSynced } = useSyncStatus();
  const { t } = useI18n();
  // What the device has shows at once, also offline. Nothing before the first complete sync is not an empty list yet.
  if (isLoading || (data.length === 0 && !hasSynced)) return <Loading />;
  if (data.length === 0) {
    return (
      <EmptyState
        icon="inbox"
        title={t('workspaces.empty_title')}
        message={t('workspaces.empty_message')}
      />
    );
  }
  return (
    <View role="list">
      {data.map((row) => (
        <View key={row.id} role="listitem">
          <ListItem
            title={row.name}
            leading={<WorkspaceBadge {...lookOf(row)} />}
            testID={`workspace-${row.id}`}
          />
        </View>
      ))}
    </View>
  );
}

function Loading() {
  const { t } = useI18n();
  return (
    <View
      aria-busy
      aria-label={t('workspaces.loading')}
      role="progressbar"
      testID="workspaces-loading"
    >
      {Array.from({ length: SKELETON_ROWS }, (_, n) => (
        <View key={n} style={styles.skeletonRow}>
          <Skeleton width={WORKSPACE_BADGE_SIZE} height={WORKSPACE_BADGE_SIZE} radius="full" />
          <Skeleton width="60%" />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', gap: SPACING.sm },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: 56,
    paddingHorizontal: SPACING.lg,
  },
});
