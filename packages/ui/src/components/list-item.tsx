// SPDX-License-Identifier: AGPL-3.0-only
import { type ComponentType, lazy, type ReactNode, Suspense, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { FOCUS_INSIDE } from '../focus.js';
import { useAccent, useTheme } from '../theme.js';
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
  testID?: string;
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
  testID,
}: ListItemProps) {
  const { colors } = useTheme();
  const { accent } = useAccent();
  const actions = [startAction, endAction].filter((action) => action !== undefined);
  // Nobody can swipe with a screen reader, so it has the actions in its menu.
  const accessibility = {
    accessibilityActions: actions.map(({ label }) => ({ name: label, label })),
    onAccessibilityAction: ({ nativeEvent }: { nativeEvent: { actionName: string } }) => {
      actions.find(({ label }) => label === nativeEvent.actionName)?.onAction();
    },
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
          {...accessibility}
          style={({ pressed }) => [styles.main, pressed && styles.pressed]}
        >
          {texts}
        </Pressable>
      ) : (
        <View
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
