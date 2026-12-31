// SPDX-License-Identifier: AGPL-3.0-only
import {
  type ComponentRef,
  type ComponentType,
  lazy,
  type ReactNode,
  Suspense,
  useRef,
} from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { FOCUS_INSIDE } from '../focus.js';
import { useAccent, useTheme } from '../theme.js';
import type { Anchor } from './popover.js';
import { SPACING } from '../tokens.js';
import type { SwipeAction, SwipeProps } from './swipe-action.js';
import { Text } from './text.js';

export interface ListItemProps {
  /** A text of the user. It starts where its own language starts. */
  title: string;
  /** A text of the interface, for example the date. */
  subtitle?: string;
  /** Before the texts, for example an `Avatar`. */
  leading?: ReactNode;
  /** After the texts. Buttons here work on their own. */
  trailing?: ReactNode;
  onPress?: () => void;
  /** For a row that shows or hides the rows below it, such as a group: whether they are shown. Needs `onPress`. */
  isExpanded?: boolean;
  /**
   * The row whose thing is open beside the list, as in `ListDetail` on a wide window: it is marked for the eye and for a
   * screen reader (`aria-current`).
   */
  isSelected?: boolean;
  /** A swipe that begins at the start: from the left in English, from the right in Arabic. */
  startAction?: SwipeAction;
  endAction?: SwipeAction;
  /**
   * The actions of the row in a menu: a long press opens it on a phone, a right click or the context-menu key in a
   * browser, and a screen reader has it among its actions. `onOpen` gets where the menu belongs, for a `MenuPanel`.
   */
  menu?: RowMenu;
  testID?: string;
}

export interface RowMenu {
  /** What screen readers say for the action that opens it, for example "Actions". */
  label: string;
  onOpen: (anchor: Anchor) => void;
}

// Without a network it may not load. Then the row does everything except the swipe, until the page loads again.
const Swipe = lazy<ComponentType<SwipeProps>>(() =>
  import('./swipe.js').catch(() => ({ default: JustTheRow })),
);

function JustTheRow({ children }: SwipeProps) {
  return children;
}

export function ListItem(props: ListItemProps) {
  const { startAction, endAction, onPress } = props;
  const wasMoved = useRef(false);
  if (!startAction && !endAction) return <Row {...props} />;
  const row = (
    <Row
      {...props}
      {...(onPress && {
        // With a mouse, the end of a swipe is also a click.
        onPress: () => {
          if (!wasMoved.current) onPress();
        },
      })}
    />
  );
  // The row mounts again when the swipe arrives, so `leading` and `trailing` must not keep a state of their own.
  return (
    <Suspense fallback={row}>
      <Swipe
        startAction={startAction}
        endAction={endAction}
        onMoving={(isMoving) => {
          wasMoved.current = isMoving;
        }}
      >
        {row}
      </Swipe>
    </Suspense>
  );
}

function Row({
  title,
  subtitle,
  leading,
  trailing,
  onPress,
  isExpanded,
  isSelected = false,
  startAction,
  endAction,
  menu,
  testID,
}: ListItemProps) {
  const { colors } = useTheme();
  const { accent } = useAccent();
  const main = useRef<ComponentRef<typeof View>>(null);
  const actions = [startAction, endAction].filter((action) => action !== undefined);
  // The whole row, for a menu that was not opened at a point: by a screen reader or by the context-menu key.
  const openAtRow = () => {
    main.current?.measureInWindow((x, y, width, height) => menu?.onOpen({ x, y, width, height }));
  };
  // Nobody can swipe with a screen reader, so it has the actions in its menu.
  const accessibility = {
    accessibilityActions: [
      ...actions.map(({ label }) => ({ name: label, label })),
      ...(menu ? [{ name: 'longpress', label: menu.label }] : []),
    ],
    onAccessibilityAction: ({ nativeEvent }: { nativeEvent: { actionName: string } }) => {
      if (menu && nativeEvent.actionName === 'longpress') openAtRow();
      else actions.find(({ label }) => label === nativeEvent.actionName)?.onAction();
    },
    // A right click opens the menu of the row instead of the browser's. The context-menu key clicks at no point.
    ...(menu &&
      Platform.OS === 'web' && {
        onContextMenu: (event: { preventDefault: () => void; nativeEvent: PointerAt }) => {
          event.preventDefault();
          const { pageX, pageY } = event.nativeEvent;
          if (pageX === 0 && pageY === 0) openAtRow();
          else menu.onOpen({ x: pageX, y: pageY, width: 0, height: 0 });
        },
      }),
  };
  const texts = (
    <>
      {leading}
      <View style={styles.texts}>
        <Text isContent>{title}</Text>
        {subtitle !== undefined && (
          <Text variant="caption" color="muted">
            {subtitle}
          </Text>
        )}
      </View>
    </>
  );
  return (
    <View
      testID={testID}
      style={[styles.row, { backgroundColor: isSelected ? colors.surface : colors.background }]}
    >
      {isSelected && <View style={[styles.mark, { backgroundColor: accent }]} />}
      {onPress ? (
        <Pressable
          role="button"
          aria-current={isSelected ? 'page' : undefined}
          accessibilityState={{
            selected: isSelected,
            ...(isExpanded !== undefined && { expanded: isExpanded }),
          }}
          onPress={onPress}
          {...(isExpanded !== undefined && { 'aria-expanded': isExpanded })}
          {...(menu && {
            onLongPress: ({ nativeEvent }: { nativeEvent: PointerAt }) =>
              menu.onOpen({ x: nativeEvent.pageX, y: nativeEvent.pageY, width: 0, height: 0 }),
          })}
          ref={main}
          {...accessibility}
          style={({ pressed }) => [styles.main, pressed && styles.pressed]}
        >
          {texts}
        </Pressable>
      ) : (
        <View
          ref={main}
          accessible
          aria-current={isSelected ? 'page' : undefined}
          {...accessibility}
          style={styles.main}
        >
          {texts}
        </View>
      )}
      {trailing !== undefined && <View style={styles.trailing}>{trailing}</View>}
    </View>
  );
}

interface PointerAt {
  pageX: number;
  pageY: number;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  /** At the start edge of the chosen row: on the right in Arabic. */
  mark: { position: 'absolute', start: 0, top: 0, bottom: 0, width: 3 },
  main: {
    ...FOCUS_INSIDE,
    flex: 1,
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  texts: { flex: 1 },
  trailing: { paddingEnd: SPACING.lg },
  pressed: { opacity: 0.6 },
});
