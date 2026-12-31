// SPDX-License-Identifier: AGPL-3.0-only
// The item screen (E4 F4.2 Behavior 8, T4.2-08), `dawwen://i/:itemId`: one screen for every type of item. This file is
// its container and its first two sections, the header (order 100) and the chips (200). The section registry of
// T4.2-16 takes `BUILT_IN_SECTIONS` over and adds the others of the table (when, body, subtasks, …) as they land; inline
// editing of the title and the body is T4.2-17; the undo toast, the subtask prompt and the pickers are T4.2-19.
import type { ItemType, WorkspaceColor, WorkspaceIcon } from '@dawwen/core';
import type { MessageKey } from '@dawwen/i18n';
import { statusLabel } from '@dawwen/i18n';
import {
  Checkbox,
  Icon,
  RADII,
  Skeleton,
  SPACING,
  Text,
  useTheme,
  useWindowClass,
  WORKSPACE_COLORS,
  WorkspacePill,
} from '@dawwen/ui';
import { useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { useIsFocused } from 'expo-router';
import { isTauri } from '@tauri-apps/api/core';
import { type ComponentType, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { useReaderFormat } from '../notifications/unread';
import { backAlongPath, DestinationEmptyState } from '../shell/screen';
import { lookOf } from '../workspaces/workspace-list';
import { useItemActions } from './item-actions';
import { type ChipValues, ItemChips, type MenuRequest } from './item-chips';
import { ItemContainer } from './item-container';
import {
  appliedTags,
  checkboxOf,
  containerOf,
  factsOf,
  fittingTags,
  ITEM_QUERY,
  ITEM_TAGS_QUERY,
  type ItemDetailRow,
  type ItemFacts,
  type ItemTagRow,
  liveRowOf,
  MISSING_GRACE_MS,
  missingItemState,
  type NamedRow,
  PARENT_QUERY,
  PROJECT_QUERY,
  TAGS_QUERY,
  type TagRow,
} from './item-model';
import { listenForItemKeys } from './item-keys';

interface WorkspaceRow {
  id: string;
  name: string;
  kind: string;
  color: string;
  icon: string;
  deleted_at?: string | null;
}

const TYPE_LABELS: Record<ItemType, MessageKey> = {
  note: 'items.type_note',
  task: 'items.type_task',
  idea: 'items.type_idea',
  event: 'items.type_event',
  decision: 'items.type_decision',
  follow_up: 'items.type_follow_up',
};

const WORKSPACE_QUERY =
  'SELECT id, name, kind, color, icon, deleted_at FROM workspaces WHERE id = ?';

/** What every section gets. */
export interface ItemSectionProps {
  item: ItemFacts;
  row: ItemDetailRow;
  isDeleted: boolean;
  chips: ChipValues;
  workspace: { name: string; color: WorkspaceColor; icon: WorkspaceIcon } | undefined;
  /** A menu that a key asked for. */
  request: MenuRequest | undefined;
}

export interface ItemSection {
  /** As in the table of Behavior 8. */
  id: string;
  order: number;
  Component: ComponentType<ItemSectionProps>;
}

/** The screen for the route. Its container follows the width of the window, so turning a tablet keeps the item open. */
export function ItemDetailScreen({ itemId }: { itemId: string }) {
  const { t } = useI18n();
  const container = containerOf(useWindowClass());
  // While the database of the user opens, nothing can be read yet.
  const client = useSyncClient();
  // Only the screen on top listens to the keys: another item can be open above this one (its parent, say).
  const isFocused = useIsFocused();
  return (
    <ItemContainer kind={container} title={t('shell.item')} onClose={backAlongPath}>
      {client ? <Detail itemId={itemId} hasKeys={isFocused} /> : <Loading />}
    </ItemContainer>
  );
}

/**
 * Whether a missing item is still on its way (`missingItemState`), and whether the device is connected. The screen
 * looks again when the wait is over.
 */
function useMissingState(isMissing: boolean) {
  const sync = useSyncStatus();
  const [openedAt] = useState(() => Date.now());
  const [isGraceOver, setGraceOver] = useState(false);
  // Once the screen says the item is not here, it keeps saying so: a connection that comes back later does not turn
  // it into loading again. The item itself still replaces it when it arrives.
  const [hasAnswered, setAnswered] = useState(false);
  const now = isGraceOver ? openedAt + MISSING_GRACE_MS : openedAt;
  const computed = isMissing ? missingItemState(sync, openedAt, now) : 'missing';
  if (isMissing && computed === 'missing' && !hasAnswered) setAnswered(true);
  const state = hasAnswered ? 'missing' : computed;
  const isWaiting = isMissing && state === 'loading';
  useEffect(() => {
    if (!isWaiting) return undefined;
    const timer = setTimeout(() => {
      setGraceOver(true);
    }, MISSING_GRACE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [isWaiting]);
  return { state, connected: sync.connected };
}

/** `hasKeys`: whether the keys of `ITEM_KEYS` work, which only one item on the screen may. */
function Detail({ itemId, hasKeys = true }: { itemId: string; hasKeys?: boolean }) {
  const { locale, t } = useI18n();
  const items = useQuery<ItemDetailRow>(ITEM_QUERY, [itemId]);
  const row = items.data.find((one) => one.id === itemId);
  const missing = useMissingState(row === undefined);
  const parents = useQuery<NamedRow>(PARENT_QUERY, [row?.parent_item_id ?? '']);
  const projects = useQuery<NamedRow>(PROJECT_QUERY, [row?.project_id ?? '']);
  const workspaces = useQuery<WorkspaceRow>(WORKSPACE_QUERY, [row?.workspace_id ?? '']);
  const links = useQuery<ItemTagRow>(ITEM_TAGS_QUERY, [itemId]);
  const tags = useQuery<TagRow>(TAGS_QUERY);
  const request = useItemKeys(row, hasKeys);

  const chips = useMemo((): ChipValues | undefined => {
    if (!row) return undefined;
    const project = liveRowOf(projects.data, row.project_id);
    const parent = liveRowOf(parents.data, row.parent_item_id);
    return {
      item: factsOf(row),
      project: project ? { id: project.id, name: project.name ?? '' } : null,
      tags: appliedTags(links.data, tags.data, row.id, locale),
      tagChoices: fittingTags(tags.data, row.workspace_id, locale),
      parent: parent ? { id: parent.id, title: parent.title ?? '' } : null,
    };
  }, [row, projects.data, parents.data, links.data, tags.data, locale]);

  if (items.isLoading || (!row && missing.state === 'loading')) return <Loading />;
  // A link to an item that was never here, or not synced to this device: the registered "not here" state.
  if (!row || !chips) {
    return (
      <View style={styles.sections}>
        {!missing.connected && (
          <Banner icon="cloud-off" text={t('items.detail_offline')} testID="item-offline" />
        )}
        <DestinationEmptyState id="item" />
      </View>
    );
  }

  const workspaceRow = liveRowOf(workspaces.data, row.workspace_id);
  const props: ItemSectionProps = {
    item: chips.item,
    row,
    isDeleted: row.deleted_at !== null,
    chips,
    workspace: workspaceRow && { name: workspaceRow.name, ...lookOf(workspaceRow) },
    request,
  };
  return (
    <View style={styles.sections} testID="item-detail">
      {BUILT_IN_SECTIONS.map(({ id, Component }) => (
        <View key={id} testID={`item-section-${id}`}>
          <Component {...props} />
        </View>
      ))}
    </View>
  );
}

/**
 * The keys of web and desktop (`ITEM_KEYS`) while the screen is open: the priority at once, the status and tag menus
 * through their chips, `Esc` closes. The listener loads with the screen, which is a route of its own, so the first route
 * of the web app does not carry it.
 */
function useItemKeys(row: ItemDetailRow | undefined, isOn: boolean): MenuRequest | undefined {
  const actions = useItemActions();
  const [request, setRequest] = useState<MenuRequest>();
  const latest = useRef(row);
  useEffect(() => {
    latest.current = row;
  });
  useEffect(() => {
    if (Platform.OS !== 'web' || !isOn) return undefined;
    return listenForItemKeys({
      place: isTauri() ? 'desktop' : 'web',
      onAction: (action) => {
        const item = latest.current;
        if (action.kind === 'close') {
          backAlongPath();
          return true;
        }
        // A deleted item takes no command; the keys are the browser's then.
        if (!item || item.deleted_at !== null) return false;
        if (action.kind === 'priority') actions.setPriority(item.id, action.priority);
        else setRequest((last) => ({ menu: action.menu, n: (last?.n ?? 0) + 1 }));
        return true;
      },
    });
  }, [actions, isOn]);
  return request;
}

/**
 * Header (order 100): the workspace's colour and name, the type, the complete/reopen checkbox of tasks and follow-ups,
 * the title, when it was done, and the "اتمسحت" and offline banners. The title becomes editable in place in T4.2-17.
 */
function HeaderSection({ item, row, isDeleted, workspace }: ItemSectionProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { name: theme } = useTheme();
  const { connected } = useSyncStatus();
  const { format } = useReaderFormat();
  const actions = useItemActions();
  const checkbox = isDeleted ? null : checkboxOf(item);
  const isDone = item.status === 'done';
  const doneAt =
    isDone && row.completed_at !== null && !Number.isNaN(Date.parse(row.completed_at))
      ? format.relativeTime(new Date(row.completed_at), { now: new Date(), dayStart: '00:00' })
      : undefined;
  return (
    <View style={styles.header}>
      {workspace && (
        <View
          style={[styles.colorBar, { backgroundColor: WORKSPACE_COLORS[theme][workspace.color] }]}
          testID="item-color-bar"
        />
      )}
      {isDeleted && (
        <Banner icon="trash-2" text={t('items.detail_deleted')} testID="item-deleted" />
      )}
      {!connected && !isDeleted && (
        <Banner icon="cloud-off" text={t('items.detail_offline')} testID="item-offline" />
      )}
      <View style={styles.meta}>
        {workspace && <WorkspacePill workspace={workspace} />}
        <Text variant="caption" color="muted" testID="item-type">
          {t(TYPE_LABELS[item.type])}
        </Text>
      </View>
      <View style={styles.titleRow}>
        {checkbox && (
          <Checkbox
            isChecked={checkbox.isChecked}
            label={t(
              checkbox.action === 'complete' ? 'items.detail_complete' : 'items.detail_reopen',
              { title: item.title },
            )}
            onPress={() => {
              actions.toggleDone(item);
            }}
            testID="item-checkbox"
          />
        )}
        <View style={styles.title}>
          <Text
            variant="title"
            isHeading
            isContent
            style={(isDone || isDeleted) && styles.struck}
            testID="item-title"
          >
            {item.title}
          </Text>
          {item.status !== null && !checkbox?.isChecked && (
            <Text variant="caption" color="muted" testID="item-status">
              {statusLabel(i18n, item.status)}
            </Text>
          )}
          {doneAt !== undefined && (
            <Text variant="caption" color="muted" testID="item-done-at">
              {t('items.detail_done_at', { when: doneAt })}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}

/** Chips (order 200, "always"): status, priority, project, tags and parent with their quick menus (Behavior 7). */
function ChipsSection({ chips, isDeleted, request }: ItemSectionProps) {
  // A deleted item takes no command until it is restored.
  if (isDeleted) return null;
  return <ItemChips values={chips} variant="detail" request={request} testID="item-chips" />;
}

/** The sections of this task in the order of the table of Behavior 8; T4.2-16 moves them into its registry. */
export const BUILT_IN_SECTIONS: readonly ItemSection[] = [
  { id: 'header', order: 100, Component: HeaderSection },
  { id: 'chips', order: 200, Component: ChipsSection },
];

function Banner({
  icon,
  text,
  testID,
}: {
  icon: 'trash-2' | 'cloud-off';
  text: string;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <View
      role="status"
      style={[styles.banner, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={testID}
    >
      <Icon name={icon} size={16} color={colors.muted} />
      <Text variant="caption" style={styles.bannerText}>
        {text}
      </Text>
    </View>
  );
}

function Loading() {
  const { t } = useI18n();
  return (
    <View
      aria-busy
      aria-label={t('items.detail_loading')}
      role="progressbar"
      style={styles.sections}
      testID="item-loading"
    >
      <Skeleton width="30%" />
      <Skeleton width="80%" height={28} />
      <Skeleton width="60%" />
    </View>
  );
}

/** The content without its container, for the panel of the split pane of F4.5, which shows it beside its list. */
export { Detail as ItemDetailContent };

const styles = StyleSheet.create({
  sections: { gap: SPACING.xl },
  header: { gap: SPACING.sm },
  colorBar: { height: 4, borderRadius: RADII.full, alignSelf: 'stretch' },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: SPACING.sm },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md },
  title: { flex: 1, gap: SPACING.xs },
  struck: { textDecorationLine: 'line-through' },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADII.md,
  },
  bannerText: { flexShrink: 1 },
});
