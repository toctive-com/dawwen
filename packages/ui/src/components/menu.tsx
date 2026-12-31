// SPDX-License-Identifier: AGPL-3.0-only
import { type ComponentRef, useEffect, useRef, useState } from 'react';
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
  /** A verb. */
  label: string;
  icon?: IconName;
  /** Deletes something. Put it last. */
  isDanger?: boolean;
  isDisabled?: boolean;
  onPress: () => void;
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
  const direction = useDirection();
  const [waiting, setWaiting] = useState<() => void>();
  const close = () => {
    setOpen(false);
  };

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
      <Popover
        isOpen={isOpen}
        onClose={close}
        anchor={place}
        label={label}
        role="menu"
        panelProps={arrowKeys('menuitem', { direction, selects: false })}
        onDismiss={runWaiting}
      >
        <List
          items={items}
          onChoose={(action) => {
            close();
            if (Platform.OS === 'android') action();
            else setWaiting(() => action);
          }}
        />
      </Popover>
    </View>
  );
}

function List({
  items,
  onChoose,
}: {
  items: readonly MenuItem[];
  onChoose: (action: () => void) => void;
}) {
  const { colors } = useTheme();
  return (
    <ScrollView>
      {items.map((item) => {
        const color = item.isDanger ? colors.danger : colors.text;
        return (
          <Pressable
            key={item.label}
            role="menuitem"
            aria-label={item.label}
            aria-disabled={item.isDisabled ?? false}
            disabled={item.isDisabled ?? false}
            onPress={() => {
              onChoose(item.onPress);
            }}
            style={({ pressed }) => [styles.item, (pressed || item.isDisabled) && styles.faded]}
          >
            {item.icon && <Icon name={item.icon} color={color} />}
            <Text variant="label" style={[styles.label, { color }]}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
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
  label: { flexShrink: 1 },
  faded: { opacity: 0.6 },
});
