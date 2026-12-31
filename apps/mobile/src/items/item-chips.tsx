// SPDX-License-Identifier: AGPL-3.0-only
// The chips of an item (E4 F4.2 Behavior 7): status, priority, project, tags and parent, each with its quick menu. The
// item screen shows all of them as its chips section ("always", Behavior 8); a row of a list shows the ones that have a
// value, smaller. Choosing the project or another parent, and making a tag, need the pickers of T4.2-19: until then the
// project chip only shows the project, and the parent's menu opens it or moves the item to the top level.
import { type ItemPriority, type ItemStatus } from '@dawwen/core';
import { priorityLabel, statusLabel } from '@dawwen/i18n';
import {
  type Anchor,
  Chip,
  MenuPanel,
  type MenuGroup,
  PriorityIcon,
  SPACING,
  StatusIcon,
} from '@dawwen/ui';
import { router } from 'expo-router';
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { useItemActions } from './item-actions';
import { type ItemFacts, PRIORITY_CHOICES, statusChoices, type TagRow } from './item-model';

/** What the chips show. A field left out is unknown to the list that gave it, and its chip is not shown. */
export interface ChipValues {
  item: ItemFacts;
  /** Null: no project ("بدون مشروع"). */
  project?: { id: string; name: string } | null;
  /** The tags on the item, with the link that `tags.remove` takes. */
  tags?: readonly (TagRow & { linkId: string })[];
  /** The tags the menu offers: those that fit the item's workspace (`fittingTags`). */
  tagChoices?: readonly TagRow[];
  /** Null: a top-level item. */
  parent?: { id: string; title: string } | null;
}

/** A menu that a key asked for (`ITEM_KEYS`): `n` changes with every press, so the same key opens it again. */
export interface MenuRequest {
  menu: 'status' | 'tags';
  n: number;
}

export function ItemChips({
  values,
  variant,
  request,
  testID,
}: {
  values: ChipValues;
  variant: 'detail' | 'row';
  request?: MenuRequest | undefined;
  testID?: string;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const actions = useItemActions();
  const { item, project, tags, tagChoices, parent } = values;
  const isRow = variant === 'row';
  const statuses = statusChoices(item);
  const priority = item.priority;
  const chips: ReactNode[] = [];

  if (item.status !== null && statuses.length > 0) {
    const status = item.status;
    chips.push(
      <MenuChip
        key="status"
        id="status"
        label={statusLabel(i18n, status)}
        readerLabel={t('items.chip_status', { status: statusLabel(i18n, status) })}
        leading={<StatusIcon status={status} label={null} size={16} />}
        isSmall={isRow}
        request={request?.menu === 'status' ? request.n : undefined}
        groups={[
          {
            key: 'status',
            title: t('items.menu_status'),
            choice: 'one',
            items: statuses.map((to: ItemStatus) => ({
              label: statusLabel(i18n, to),
              isChecked: to === status,
              leading: <StatusIcon status={to} label={null} size={16} />,
              onPress: () => {
                if (to !== status) actions.setStatus(item.id, to);
              },
              testID: `menu-status-${to}`,
            })),
          },
        ]}
      />,
    );
  }

  if (priority !== undefined && !(isRow && priority === null)) {
    const text = priority === null ? t('items.chip_no_priority') : priorityLabel(i18n, priority);
    chips.push(
      <MenuChip
        key="priority"
        id="priority"
        label={text}
        readerLabel={t('items.chip_priority', { priority: text })}
        {...(priority !== null && {
          leading: <PriorityIcon priority={priority} label={null} size={16} />,
        })}
        isSmall={isRow}
        groups={[priorityGroup(i18n, priority, (to) => actions.setPriority(item.id, to))]}
      />,
    );
  }

  if (project !== undefined && !(isRow && project === null)) {
    const name = project?.name ?? t('items.chip_no_project');
    // Moving the item to another project is the project picker's (T4.2-19); the chip shows where it is.
    chips.push(
      <Chip
        key="project"
        isStatic
        label={name}
        readerLabel={t('items.chip_project', { project: name })}
        isContent={project !== null}
        icon="briefcase"
        isSmall={isRow}
        testID="chip-project"
      />,
    );
  }

  if (tags !== undefined && !(isRow && tags.length === 0)) {
    const applied = new Map(tags.map((tag) => [tag.id, tag.linkId]));
    const names =
      tags.length === 0
        ? t('items.chip_no_tags')
        : new Intl.ListFormat(i18n.locale, { type: 'unit', style: 'narrow' }).format(
            tags.map((tag) => tag.name),
          );
    chips.push(
      <MenuChip
        key="tags"
        id="tags"
        label={names}
        readerLabel={`${t('items.chip_tags')}: ${names}`}
        isContent={tags.length > 0}
        isSmall={isRow}
        request={request?.menu === 'tags' ? request.n : undefined}
        groups={[
          {
            key: 'tags',
            title: t('items.menu_tags'),
            choice: 'many',
            empty: t('items.menu_no_tags'),
            items: (tagChoices ?? tags).map((tag) => {
              const linkId = applied.get(tag.id);
              return {
                label: tag.name,
                isContent: true,
                isChecked: linkId !== undefined,
                onPress: () => {
                  if (linkId !== undefined) actions.removeTag(linkId);
                  else actions.addTag(item.id, tag.id);
                },
                testID: `menu-tag-${tag.id}`,
              };
            }),
          },
        ]}
      />,
    );
  }

  if (parent) {
    chips.push(
      <MenuChip
        key="parent"
        id="parent"
        label={t('items.chip_parent', { title: parent.title })}
        readerLabel={t('items.chip_parent', { title: parent.title })}
        isContent
        isSmall={isRow}
        groups={[
          {
            key: 'parent',
            title: t('items.menu_parent'),
            items: [
              {
                label: t('items.menu_open_parent'),
                onPress: () => {
                  router.push(`/i/${parent.id}`);
                },
                testID: 'menu-parent-open',
              },
              {
                label: t('items.menu_top_level'),
                onPress: () => {
                  actions.leaveParent(item.id);
                },
                testID: 'menu-parent-top',
              },
            ],
          },
        ]}
      />,
    );
  }

  if (chips.length === 0) return null;
  // On the item screen the chips are a list of their own. In a row they are a group: the row is already one item of its
  // list, and a list inside it would make a screen reader count every chip as another item of the list.
  if (isRow) {
    return (
      <View
        role="group"
        aria-label={t('items.detail_chips')}
        style={[styles.chips, styles.rowChips]}
        testID={testID}
      >
        {chips}
      </View>
    );
  }
  return (
    <View role="list" aria-label={t('items.detail_chips')} style={styles.chips} testID={testID}>
      {chips.map((chip, index) => (
        <View key={index} role="listitem">
          {chip}
        </View>
      ))}
    </View>
  );
}

/** The priorities 1 to 4 and none, the current one checked. Shared by the chip and the row menu. */
export function priorityGroup(
  i18n: Pick<ReturnType<typeof useI18n>, 't'>,
  current: ItemPriority | null | undefined,
  onChoose: (priority: ItemPriority | null) => void,
): MenuGroup {
  return {
    key: 'priority',
    title: i18n.t('items.menu_priority'),
    ...(current !== undefined && { choice: 'one' as const }),
    items: PRIORITY_CHOICES.map((to) => ({
      label: to === null ? i18n.t('items.chip_no_priority') : priorityLabel(i18n, to),
      ...(current !== undefined && { isChecked: to === current }),
      ...(to !== null && { leading: <PriorityIcon priority={to} label={null} size={16} /> }),
      onPress: () => {
        if (to !== current) onChoose(to);
      },
      testID: `menu-priority-${String(to)}`,
    })),
  };
}

interface ChipLook {
  id: string;
  /** What the eye reads. */
  label: string;
  /** What a screen reader says: the label with what it is, such as "Status: To do". */
  readerLabel: string;
  leading?: ReactNode;
  isContent?: boolean;
  isSmall: boolean;
}

/** A chip that opens its menu. A key can open it too (`request`). */
function MenuChip({
  id,
  groups,
  request,
  ...look
}: ChipLook & { groups: readonly MenuGroup[]; request?: number | undefined }) {
  const chip = useRef<ComponentRef<typeof View>>(null);
  const [anchor, setAnchor] = useState<Anchor>();
  const [isOpen, setOpen] = useState(false);
  const open = () => {
    chip.current?.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height });
      setOpen(true);
    });
  };
  const asked = useRef(request);
  useEffect(() => {
    if (request === undefined || request === asked.current) return;
    asked.current = request;
    open();
  }, [request]);
  return (
    <View ref={chip} collapsable={false}>
      <Chip {...look} opens={isOpen} onPress={open} testID={`chip-${id}`} />
      <MenuPanel
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
        }}
        anchor={anchor}
        label={look.readerLabel}
        groups={groups}
        testID={`menu-${id}`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  rowChips: { gap: SPACING.xs },
});
