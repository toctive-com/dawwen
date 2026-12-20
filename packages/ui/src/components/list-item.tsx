// SPDX-License-Identifier: AGPL-3.0-only
import { lazy, type ReactNode, Suspense, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme.js';
import { SPACING } from '../tokens.js';
import type { SwipeAction } from './swipe-action.js';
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
  /** A swipe that begins at the start: from the left in English, from the right in Arabic. */
  startAction?: SwipeAction;
  endAction?: SwipeAction;
  testID?: string;
}

const Swipe = lazy(() => import('./swipe.js'));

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
  startAction,
  endAction,
  testID,
}: ListItemProps) {
  const { colors } = useTheme();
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
    <View testID={testID} style={[styles.row, { backgroundColor: colors.background }]}>
      {onPress ? (
        <Pressable
          role="button"
          onPress={onPress}
          {...accessibility}
          style={({ pressed }) => [styles.main, pressed && styles.pressed]}
        >
          {texts}
        </Pressable>
      ) : (
        <View accessible {...accessibility} style={styles.main}>
          {texts}
        </View>
      )}
      {trailing !== undefined && <View style={styles.trailing}>{trailing}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  main: {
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
