// SPDX-License-Identifier: AGPL-3.0-only
// The management screen of workspaces (F4.1, T4.1-05): the businesses in the order of the user, a sheet to create and
// edit them, moving, archiving and restoring, and the way to permanent deletion (F0.10). Every change is a command on
// this device (`workspace.*` of core), so all of it works offline and syncs later (F4.1-AC6).
import {
  archiveWorkspace,
  CommandError,
  reorderWorkspace,
  sortKeyBetween,
  unarchiveWorkspace,
  type WorkspaceColor,
  type WorkspaceIcon,
} from '@dawwen/core';
import { errorText } from '@dawwen/i18n';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Icon,
  ListItem,
  Menu,
  type MenuItem,
  RADII,
  Skeleton,
  SPACING,
  Text,
  textOn,
  useTheme,
  useToast,
  WORKSPACE_COLORS,
} from '@dawwen/ui';
import { useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { lookOf, type WorkspaceRow, WORKSPACES_QUERY } from './workspace-form';
import { WorkspaceSheet } from './workspace-sheet';

export { lookOf, type WorkspaceRow, WORKSPACES_QUERY };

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
  const [sheet, setSheet] = useState<Sheet>({ isOpen: false });
  const [deleting, setDeleting] = useState<WorkspaceRow>();
  const live = data.filter((row) => row.archived_at === null);
  const archived = data.filter((row) => row.archived_at !== null);

  // What the device has shows at once, also offline. Nothing before the first complete sync is not an empty list yet.
  if (isLoading || (data.length === 0 && !hasSynced)) return <Loading />;

  const move = (index: number, by: -1 | 1) => {
    const row = live[index];
    if (!row) return;
    // The keys of the two neighbours on the side it moves to.
    const [before, after] =
      by === -1
        ? [live[index - 2]?.sort_key, live[index - 1]?.sort_key]
        : [live[index + 1]?.sort_key, live[index + 2]?.sort_key];
    void run(async (client) => {
      await client.write(reorderWorkspace, { id: row.id, sort_key: sortKeyBetween(before, after) });
    });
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
                onPress={() => setSheet({ isOpen: true, workspace: row })}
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
                  badge={<Badge label={t('workspaces.archived_badge')} icon="archive" />}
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
      const code = error instanceof CommandError ? error.code : 'E_UNKNOWN';
      toast.show({ message: errorText(i18n, code), tone: 'danger' });
    }
  };
}

function Row({
  row,
  subtitle,
  badge,
  onPress,
  trailing,
}: {
  row: WorkspaceRow;
  subtitle?: string | undefined;
  badge?: ReactNode;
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
        trailing={
          <View style={styles.actions}>
            {badge}
            {trailing}
          </View>
        }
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
  row: { borderStartWidth: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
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
