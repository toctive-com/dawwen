// SPDX-License-Identifier: AGPL-3.0-only
// The management screen of workspaces (F4.1, T4.1-05): the businesses in the order of the user, a sheet to create and
// edit them, moving, archiving and restoring, and the way to permanent deletion (F0.10). Every change is a command on
// this device (`workspace.*` of core), so all of it works offline and syncs later (F4.1-AC6). The header switches
// between the live ones (scope-switcher.tsx).
import { archiveWorkspace, moveSortKeys, unarchiveWorkspace } from '@dawwen/core';
import {
  Button,
  Dialog,
  EmptyState,
  Icon,
  ListItem,
  Menu,
  type MenuItem,
  Skeleton,
  SPACING,
  Text,
  useTheme,
  useToast,
  WORKSPACE_BADGE_SIZE,
  WORKSPACE_COLORS,
  WorkspaceBadge,
} from '@dawwen/ui';
import { useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { router } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { refusalText } from './refusal';
import {
  lookOf,
  type WorkspaceRow,
  type WorkspaceSummary,
  WORKSPACES_QUERY,
} from './workspace-form';
import { writeSortKeys } from './sort-keys';
import { WorkspaceSheet } from './workspace-sheet';

export { lookOf, type WorkspaceRow, type WorkspaceSummary, WORKSPACES_QUERY };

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
      {client ? <Manager /> : <Loading />}
    </View>
  );
}

type Sheet = { isOpen: false } | { isOpen: true; workspace: WorkspaceRow | undefined };

function Manager() {
  const { data, isLoading } = useQuery<WorkspaceRow>(WORKSPACES_QUERY);
  const { hasSynced } = useSyncStatus();
  const { t } = useI18n();
  const run = useRun();
  const { colors } = useTheme();
  const [sheet, setSheet] = useState<Sheet>({ isOpen: false });
  const [deleting, setDeleting] = useState<WorkspaceRow>();
  const live = data.filter((row) => row.archived_at === null);
  const archived = data.filter((row) => row.archived_at !== null);

  // What the device has shows at once, also offline. Nothing before the first complete sync is not an empty list yet.
  if (isLoading || (data.length === 0 && !hasSynced)) return <Loading />;

  const move = (index: number, by: -1 | 1) => {
    const row = live[index];
    const neighbour = live[index + by];
    if (!row || !neighbour) return;
    // Places in the whole list, archived rows included: they share the keys, and a new row goes after all of them.
    const changes = moveSortKeys(data, data.indexOf(row), data.indexOf(neighbour));
    void run((client) => writeSortKeys(client, changes));
  };

  const menuOf = (row: WorkspaceRow, index: number): [MenuItem, ...MenuItem[]] => [
    {
      label: t('workspaces.edit'),
      icon: 'pencil',
      onPress: () => setSheet({ isOpen: true, workspace: row }),
    },
    {
      label: t('workspaces.move_up'),
      icon: 'chevron-up',
      isDisabled: index === 0,
      onPress: () => move(index, -1),
    },
    {
      label: t('workspaces.move_down'),
      icon: 'chevron-down',
      isDisabled: index === live.length - 1,
      onPress: () => move(index, 1),
    },
    // Personal is where everything can always be filed: it is never archived (F4.1 Behavior 1).
    ...(row.kind === 'personal'
      ? []
      : [
          { label: t('workspaces.archive'), icon: 'archive', onPress: () => archive(row) } as const,
        ]),
  ];

  const restore = (row: WorkspaceRow) =>
    run(async (client, toast) => {
      await client.write(unarchiveWorkspace, { id: row.id });
      toast.show({ message: t('workspaces.restored_toast', { name: row.name }), tone: 'success' });
    });

  const archive = (row: WorkspaceRow) =>
    void run(async (client, toast) => {
      await client.write(archiveWorkspace, { id: row.id });
      toast.show({
        message: t('workspaces.archived_toast', { name: row.name }),
        actions: [{ label: t('workspaces.restore'), onPress: () => void restore(row) }],
      });
    });

  return (
    <>
      <Button
        label={t('workspaces.new')}
        icon="plus"
        kind="secondary"
        onPress={() => setSheet({ isOpen: true, workspace: undefined })}
        testID="workspace-new"
      />
      {live.length === 0 ? (
        <EmptyState
          icon="inbox"
          title={t('workspaces.empty_title')}
          message={t('workspaces.empty_message')}
        />
      ) : (
        <View role="list" testID="workspaces-live">
          {live.map((row, index) => (
            <View key={row.id} role="listitem">
              <Row
                row={row}
                subtitle={
                  row.name_alt ?? (row.kind === 'personal' ? t('workspaces.personal') : undefined)
                }
                // The workspace's page: its projects in their groups (F4.2, T4.2-07). Editing is in the menu.
                onPress={() => {
                  router.push({ pathname: '/w/[workspaceId]', params: { workspaceId: row.id } });
                }}
                trailing={
                  <Menu
                    label={t('workspaces.more', { name: row.name })}
                    items={menuOf(row, index)}
                    testID={`workspace-menu-${row.id}`}
                  />
                }
              />
            </View>
          ))}
        </View>
      )}
      {/* Tags are tenant-wide or of one workspace: their manager is one page for all (T4.2-09). */}
      <View role="list">
        <View role="listitem">
          <ListItem
            title={t('shell.tags')}
            leading={<Icon name="tag" color={colors.muted} />}
            trailing={<Icon name="chevron-right" color={colors.muted} />}
            onPress={() => {
              router.push('/w/tags');
            }}
            testID="workspaces-tags"
          />
        </View>
      </View>
      {archived.length > 0 && (
        <View style={styles.section} testID="workspaces-archived">
          <Text variant="heading" isHeading>
            {t('workspaces.archived_title')}
          </Text>
          <Text variant="caption" color="muted">
            {t('workspaces.archived_hint')}
          </Text>
          <View role="list">
            {archived.map((row) => (
              <View key={row.id} role="listitem">
                <Row
                  row={row}
                  // Words, not only the place in the list, say that it is archived.
                  subtitle={t('workspaces.archived_badge')}
                  trailing={
                    <View style={styles.actions}>
                      <Button
                        label={t('workspaces.restore')}
                        icon="archive-restore"
                        kind="quiet"
                        onPress={() => void restore(row)}
                        testID={`workspace-restore-${row.id}`}
                      />
                      <Menu
                        label={t('workspaces.more', { name: row.name })}
                        items={[
                          {
                            label: t('workspaces.delete_permanently'),
                            icon: 'trash-2',
                            isDanger: true,
                            onPress: () => setDeleting(row),
                          },
                        ]}
                        testID={`workspace-menu-${row.id}`}
                      />
                    </View>
                  }
                />
              </View>
            ))}
          </View>
        </View>
      )}
      <WorkspaceSheet
        isOpen={sheet.isOpen}
        workspace={sheet.isOpen ? sheet.workspace : undefined}
        workspaces={data}
        onClose={() => setSheet({ isOpen: false })}
      />
      <Dialog
        isOpen={deleting !== undefined}
        onClose={() => setDeleting(undefined)}
        title={t('workspaces.delete_title', { name: deleting?.name ?? '' })}
        message={t('workspaces.delete_message')}
        actions={[{ label: t('workspaces.delete_ok'), onPress: () => setDeleting(undefined) }]}
      />
    </>
  );
}

/** Runs a command and shows why it was refused. Signed out there is no client, and nothing happens. */
function useRun() {
  const client = useSyncClient();
  const toast = useToast();
  const i18n = useI18n();
  return async (
    action: (
      client: NonNullable<ReturnType<typeof useSyncClient>>,
      toast: ReturnType<typeof useToast>,
    ) => Promise<void>,
  ) => {
    if (!client) return;
    try {
      await action(client, toast);
    } catch (error) {
      toast.show({ message: refusalText(i18n, error), tone: 'danger' });
    }
  };
}

function Row({
  row,
  subtitle,
  onPress,
  trailing,
}: {
  row: WorkspaceRow;
  subtitle?: string | undefined;
  onPress?: () => void;
  trailing: ReactNode;
}) {
  const { name: theme } = useTheme();
  const look = lookOf(row);
  return (
    // The colour of the workspace as a bar at the start of the row, which flips in Arabic (F4.1 Behavior 7).
    <View
      style={[styles.row, { borderStartColor: WORKSPACE_COLORS[theme][look.color] }]}
      testID={`workspace-${row.id}`}
    >
      <ListItem
        title={row.name}
        {...(subtitle !== undefined && { subtitle })}
        leading={<WorkspaceBadge {...look} />}
        trailing={trailing}
        {...(onPress && { onPress })}
      />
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
  row: { borderStartWidth: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: 56,
    paddingHorizontal: SPACING.lg,
  },
});
