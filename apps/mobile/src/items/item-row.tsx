// SPDX-License-Identifier: AGPL-3.0-only
// A row of an item in a list (E4 F4.2 Behaviors 7 and 8): its title and its row chips. A press opens the item screen; a
// long press (phone) or a right click (web, desktop, also the context-menu key) opens its menu where it was pressed: open,
// complete or reopen, status and priority. Lists of every feature use this row, so an item behaves the same everywhere.
import { statusLabel } from '@dawwen/i18n';
import { type Anchor, ListItem, MenuPanel, type MenuGroup, SPACING, StatusIcon } from '@dawwen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { useItemActions } from './item-actions';
import { type ChipValues, ItemChips, priorityGroup } from './item-chips';
import { checkboxOf, statusChoices } from './item-model';

/** The route of the item screen. */
export const itemPath = (id: string) => `/i/${id}` as const;

export function ItemRow({
  values,
  subtitle,
  testID,
}: {
  values: ChipValues;
  /** A line under the title, such as the workspace. */
  subtitle?: string | undefined;
  testID?: string;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const actions = useItemActions();
  const { item } = values;
  const [anchor, setAnchor] = useState<Anchor>();
  const [isOpen, setOpen] = useState(false);

  const checkbox = checkboxOf(item);
  const statuses = statusChoices(item);
  const groups: MenuGroup[] = [
    {
      key: 'actions',
      items: [
        {
          label: t('items.menu_open'),
          onPress: () => {
            router.push(itemPath(item.id));
          },
          testID: 'menu-open',
        },
        ...(checkbox
          ? [
              {
                label: t(
                  checkbox.action === 'complete' ? 'items.menu_complete' : 'items.menu_reopen',
                ),
                onPress: () => {
                  actions.toggleDone(item);
                },
                testID: `menu-${checkbox.action}`,
              },
            ]
          : []),
      ],
    },
    ...(item.status !== null && statuses.length > 0
      ? [
          {
            key: 'status',
            title: t('items.menu_status'),
            choice: 'one' as const,
            items: statuses.map((to) => ({
              label: statusLabel(i18n, to),
              isChecked: to === item.status,
              leading: <StatusIcon status={to} label={null} size={16} />,
              onPress: () => {
                if (to !== item.status) actions.setStatus(item.id, to);
              },
              testID: `menu-status-${to}`,
            })),
          },
        ]
      : []),
    priorityGroup(i18n, item.priority, (to) => {
      actions.setPriority(item.id, to);
    }),
  ];

  const label = t('items.menu_actions', { title: item.title });
  return (
    <View style={styles.row} testID={testID}>
      <ListItem
        title={item.title}
        {...(subtitle !== undefined && { subtitle })}
        {...(item.status !== null && {
          leading: <StatusIcon status={item.status} label={statusLabel(i18n, item.status)} />,
        })}
        onPress={() => {
          router.push(itemPath(item.id));
        }}
        menu={{
          label,
          onOpen: (at: Anchor) => {
            setAnchor(at);
            setOpen(true);
          },
        }}
      />
      <View style={styles.chips}>
        <ItemChips values={values} variant="row" testID={`row-chips-${item.id}`} />
      </View>
      <MenuPanel
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
        }}
        anchor={anchor}
        label={label}
        groups={groups}
        testID="item-row-menu"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingBottom: SPACING.xs },
  // Under the title: past the status icon (20) and the gap after it.
  chips: { paddingStart: SPACING.lg + 20 + SPACING.md, paddingEnd: SPACING.lg },
});
