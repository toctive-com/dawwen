// SPDX-License-Identifier: AGPL-3.0-only
// The workspaces of the tenant, as they arrived on this device through sync (F0.1 AC 1). Until the workspace switcher
// of F4.1, the home screen shows them here.
import {
  type WorkspaceColor,
  workspaceColorSchema,
  type WorkspaceIcon,
  workspaceIconSchema,
} from '@dawwen/core';
import {
  EmptyState,
  Icon,
  ListItem,
  RADII,
  Skeleton,
  SPACING,
  Text,
  textOn,
  useTheme,
  WORKSPACE_COLORS,
} from '@dawwen/ui';
import { useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { router } from 'expo-router';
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
            // The workspace's page: its projects in their groups (F4.2, T4.2-07).
            onPress={() => {
              router.push({ pathname: '/w/[workspaceId]', params: { workspaceId: row.id } });
            }}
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
          <Skeleton width={BADGE} height={BADGE} radius="full" />
          <Skeleton width="60%" />
        </View>
      ))}
    </View>
  );
}

const BADGE = 32;

/** The icon on the colour of the workspace, as in `WorkspacePill`: the name next to it says the rest. */
function WorkspaceBadge({ color, icon }: { color: WorkspaceColor; icon: WorkspaceIcon }) {
  const { name: theme } = useTheme();
  const fill = WORKSPACE_COLORS[theme][color];
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.badge, { backgroundColor: fill }]}
    >
      <Icon name={icon} size={18} color={textOn(fill)} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', gap: SPACING.sm },
  badge: {
    width: BADGE,
    height: BADGE,
    borderRadius: RADII.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: 56,
    paddingHorizontal: SPACING.lg,
  },
});
