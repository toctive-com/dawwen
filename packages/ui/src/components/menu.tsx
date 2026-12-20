// SPDX-License-Identifier: AGPL-3.0-only
import { type ComponentRef, use, useEffect, useRef, useState } from 'react';
import {
  Dimensions,
  Platform,
  Pressable,
  type ScaledSize,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { arrowKeys } from '../arrow-keys.js';
import { useDirection } from '../direction.js';
import { FOCUS_INSIDE } from '../focus.js';
import { Icon, type IconName } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import { ELEVATION, RADII, SPACING } from '../tokens.js';
import { IconButton } from './button.js';
import { Text } from './text.js';
import { Window } from './window.js';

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

interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

const GAP = SPACING.xs;

/** A button that opens a few actions next to it. */
export function Menu({ label, icon = 'ellipsis', items, testID }: MenuProps) {
  const button = useRef<ComponentRef<typeof View>>(null);
  const [place, setPlace] = useState<Place>();
  const [isOpen, setOpen] = useState(false);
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
      <Window
        isOpen={isOpen}
        onClose={close}
        title={label}
        isDark={false}
        isSudden
        onDismiss={runWaiting}
      >
        {place && (
          <List
            place={place}
            items={items}
            label={label}
            onClose={close}
            onChoose={(action) => {
              close();
              if (Platform.OS === 'android') action();
              else setWaiting(() => action);
            }}
          />
        )}
      </Window>
    </View>
  );
}

function List({
  place,
  items,
  label,
  onClose,
  onChoose,
}: {
  place: Place;
  items: readonly MenuItem[];
  label: string;
  onClose: () => void;
  onChoose: (action: () => void) => void;
}) {
  const { colors } = useTheme();
  const direction = useDirection();
  const window = useWindowDimensions();
  const insets = use(SafeAreaInsetsContext) ?? { top: 0, bottom: 0 };

  // The button moves when the phone turns or the window changes its size.
  useEffect(() => {
    const listener = Dimensions.addEventListener('change', (next: { window: ScaledSize }) => {
      // A browser also calls this for a zoom with two fingers.
      const { width, height } = next.window;
      if (width !== window.width || height !== window.height) onClose();
    });
    return () => {
      listener.remove();
    };
  });

  // It opens towards the side with more space, so it does not need to know its own size.
  const isBelow = place.y + place.height / 2 < window.height / 2;
  const isOnLeft = place.x + place.width / 2 < window.width / 2;
  const fromLeft = place.x;
  const fromRight = window.width - place.x - place.width;
  const side = isOnLeft ? Math.max(fromLeft, GAP) : Math.max(fromRight, GAP);
  const above = place.y - GAP;
  const below = window.height - place.y - place.height - GAP;
  return (
    <View
      role="menu"
      aria-label={label}
      accessibilityViewIsModal
      {...arrowKeys('menuitem', { direction, selects: false })}
      style={[
        styles.menu,
        isOnLeft === (direction === 'ltr') ? { start: side } : { end: side },
        isBelow
          ? { top: place.y + place.height + GAP, maxHeight: below - insets.bottom - GAP }
          : { bottom: window.height - above, maxHeight: above - insets.top - GAP },
        {
          maxWidth: Math.min(window.width - side - GAP, 320),
          backgroundColor: colors.raised,
          borderColor: colors.border,
          boxShadow: ELEVATION.high,
        },
      ]}
    >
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
    </View>
  );
}

const styles = StyleSheet.create({
  button: { alignSelf: 'flex-start' },
  menu: {
    position: 'absolute',
    minWidth: 180,
    borderWidth: 1,
    borderRadius: RADII.md,
    overflow: 'hidden',
  },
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
