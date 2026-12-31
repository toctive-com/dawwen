// SPDX-License-Identifier: AGPL-3.0-only
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { arrowKeys } from '../arrow-keys.js';
import { useDirection } from '../direction.js';
import { FOCUS_INSIDE } from '../focus.js';
import { Icon, type IconName } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import { SPACING } from '../tokens.js';
import { IconButton } from './button.js';
import { type Anchor, Popover } from './popover.js';
import { Text } from './text.js';

export interface MenuItem {
  /** A verb, or the value that it chooses. */
  label: string;
  icon?: IconName;
  /** Before the label instead of `icon`, such as the coloured icon of a status. */
  leading?: ReactNode;
  /** The label is a text of the user, such as a tag. */
  isContent?: boolean;
  /** Deletes something. Put it last. */
  isDanger?: boolean;
  isDisabled?: boolean;
  /** In a group with a `choice`: whether the thing has this value now. */
  isChecked?: boolean;
  onPress: () => void;
  testID?: string;
}

export interface MenuGroup {
  key: string;
  /** Over the group, in a menu with more than one, such as "Status". */
  title?: string;
  /**
   * The entries are values: `one` of them is chosen (a status), or `many` (tags). A check marks those that are, and
   * screen readers say it.
   */
  choice?: 'one' | 'many';
  items: readonly MenuItem[];
  /** Instead of entries when there are none, such as "no tags yet". */
  empty?: string;
}

export interface MenuProps {
  /** What the button opens, for example "More about the note". */
  label: string;
  icon?: IconName;
  items: readonly [MenuItem, ...MenuItem[]];
  testID?: string;
}

/** A button that opens a few actions next to it. */
export function Menu({ label, icon = 'ellipsis', items, testID }: MenuProps) {
  const button = useRef<ComponentRef<typeof View>>(null);
  const [place, setPlace] = useState<Anchor>();
  const [isOpen, setOpen] = useState(false);
  return (
    <View testID={testID}>
      <View ref={button} collapsable={false} style={styles.button}>
        <IconButton
          icon={icon}
          label={label}
          opens={isOpen}
          onPress={() => {
            button.current?.measureInWindow((x, y, width, height) => {
              setPlace({ x, y, width, height });
              setOpen(true);
            });
          }}
        />
      </View>
      <MenuPanel
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
        }}
        anchor={place}
        label={label}
        groups={[{ key: 'items', items }]}
      />
    </View>
  );
}

export interface MenuPanelProps {
  isOpen: boolean;
  onClose: () => void;
  /**
   * What opened it: a button or a chip (`measureInWindow()`), or the place of a long press or a right click (`ListItem`'s `menu`).
   */
  anchor: Anchor | undefined;
  /** What screen readers say for the menu. */
  label: string;
  groups: readonly MenuGroup[];
  testID?: string;
}

/**
 * The list of a menu, without its button: for a chip that opens values, and for the menu of a row, which a long press
 * or a right click opens where it was. Groups of entries, one under the other.
 */
export function MenuPanel({ isOpen, onClose, anchor, label, groups, testID }: MenuPanelProps) {
  const direction = useDirection();
  const [waiting, setWaiting] = useState<() => void>();

  // An action often opens a window of its own. An iPhone does not show it until this one has gone, and a browser must give
  // the focus back to the button first. Android does not call `onDismiss`. The timer is for the case that it is lost.
  const runWaiting = () => {
    setWaiting(undefined);
    waiting?.();
  };
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(runWaiting, 600);
    return () => {
      clearTimeout(timer);
    };
  });

  return (
    <Popover
      isOpen={isOpen}
      onClose={onClose}
      anchor={anchor}
      label={label}
      role="menu"
      panelProps={arrowKeys('menuitem', { direction, selects: false })}
      onDismiss={runWaiting}
      {...(testID !== undefined && { testID })}
    >
      <ScrollView>
        {groups.map((group, index) => (
          <Group
            key={group.key}
            group={group}
            isFirst={index === 0}
            onChoose={(action) => {
              onClose();
              if (Platform.OS === 'android') action();
              else setWaiting(() => action);
            }}
          />
        ))}
      </ScrollView>
    </Popover>
  );
}

/**
 * The role of an entry. React Native knows only `menuitem`; a browser also has the two that can be checked, and only
 * they may say that they are (WAI-ARIA).
 */
const roleOf = (choice: MenuGroup['choice']) =>
  (Platform.OS === 'web' && choice !== undefined
    ? { one: 'menuitemradio', many: 'menuitemcheckbox' }[choice]
    : 'menuitem') as 'menuitem';

function Group({
  group,
  isFirst,
  onChoose,
}: {
  group: MenuGroup;
  isFirst: boolean;
  onChoose: (action: () => void) => void;
}) {
  const { colors } = useTheme();
  const { title, choice, items, empty } = group;
  const role = roleOf(choice);
  const entries = items.map((item) => {
    const color = item.isDanger ? colors.danger : colors.text;
    const isDisabled = item.isDisabled ?? false;
    return (
      <Pressable
        key={item.testID ?? item.label}
        role={role}
        aria-label={item.label}
        aria-disabled={isDisabled}
        {...(choice !== undefined && { 'aria-checked': item.isChecked ?? false })}
        disabled={isDisabled}
        onPress={() => {
          onChoose(item.onPress);
        }}
        testID={item.testID}
        style={({ pressed }) => [
          styles.item,
          choice !== undefined && styles.choice,
          (pressed || isDisabled) && styles.faded,
        ]}
      >
        {choice !== undefined && (
          <View style={styles.check}>
            {item.isChecked === true && <Icon name="check" size={16} color={color} />}
          </View>
        )}
        {item.leading ?? (item.icon && <Icon name={item.icon} color={color} />)}
        <Text variant="label" isContent={item.isContent ?? false} style={[styles.label, { color }]}>
          {item.label}
        </Text>
      </Pressable>
    );
  });
  // One group without a title is the plain list of a `Menu`.
  if (isFirst && title === undefined && empty === undefined) return entries;
  return (
    <View
      role="group"
      {...(title !== undefined && { 'aria-label': title })}
      style={!isFirst && [styles.divided, { borderColor: colors.border }]}
    >
      {title !== undefined && (
        <Text variant="caption" color="muted" style={styles.title}>
          {title}
        </Text>
      )}
      {items.length === 0 && empty !== undefined && (
        <Text color="muted" style={styles.empty}>
          {empty}
        </Text>
      )}
      {entries}
    </View>
  );
}

const styles = StyleSheet.create({
  button: { alignSelf: 'flex-start' },
  item: {
    ...FOCUS_INSIDE,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  choice: { gap: SPACING.sm, paddingStart: SPACING.sm },
  check: { width: 16, alignItems: 'center' },
  label: { flexShrink: 1 },
  faded: { opacity: 0.6 },
  divided: { borderTopWidth: 1 },
  title: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.sm },
  empty: { paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm },
});
