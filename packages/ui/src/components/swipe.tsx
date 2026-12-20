// SPDX-License-Identifier: AGPL-3.0-only
// Loaded by ListItem when the first row with actions shows: the libraries for gestures are 200 KB in a browser. So nothing
// else may import them, and each row has the root that they need.
import { type ReactNode, useRef } from 'react';
// eslint-disable-next-line no-restricted-imports -- see PHONE_DIRECTION
import { I18nManager, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import SwipeableModule, {
  SwipeDirection,
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import { directionProps, useDirection } from '../direction.js';
import { Icon } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import { SPACING } from '../tokens.js';
import type { SwipeAction } from './swipe-action.js';
import { Text } from './text.js';

// The library follows the phone and not the language of the app, so it gets a world where left is left for both.
const PHONE_DIRECTION = I18nManager.isRTL ? 'rtl' : 'ltr';
// TypeScript reads the package as CommonJS, where the default would be inside. Bundlers give the component itself.
const Swipeable = SwipeableModule as unknown as typeof SwipeableModule.default;
const ACTION_WIDTH = 112;

export default function Swipe({
  startAction,
  endAction,
  onMoving,
  children,
}: {
  startAction: SwipeAction | undefined;
  endAction: SwipeAction | undefined;
  /** True from the start of a movement until the row is back. */
  onMoving: (isMoving: boolean) => void;
  children: ReactNode;
}) {
  const direction = useDirection();
  const swipeable = useRef<SwipeableMethods>(null);
  const { style, ...dir } = directionProps(PHONE_DIRECTION);
  const [left, right] = direction === 'rtl' ? [endAction, startAction] : [startAction, endAction];
  return (
    <GestureHandlerRootView {...dir} style={[styles.root, style]}>
      <Swipeable
        ref={swipeable}
        {...(left && { renderLeftActions: () => <Behind {...left} /> })}
        {...(right && { renderRightActions: () => <Behind {...right} /> })}
        onSwipeableOpenStartDrag={() => {
          onMoving(true);
        }}
        onSwipeableClose={() => {
          onMoving(false);
        }}
        overshootLeft={false}
        overshootRight={false}
        leftThreshold={ACTION_WIDTH * 0.75}
        rightThreshold={ACTION_WIDTH * 0.75}
        onSwipeableWillOpen={(to) => {
          // The row goes back, because an action is not a state.
          swipeable.current?.close();
          (to === SwipeDirection.RIGHT ? left : right)?.onAction();
        }}
      >
        <View {...directionProps(direction)}>{children}</View>
      </Swipeable>
    </GestureHandlerRootView>
  );
}

function Behind({ label, icon, tone }: SwipeAction) {
  const { colors } = useTheme();
  const direction = useDirection();
  const { style, ...dir } = directionProps(direction);
  const text = {
    accent: colors.onAccent,
    success: colors.onSuccess,
    danger: colors.onDanger,
  }[tone];
  return (
    <View
      {...dir}
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.behind, style, { backgroundColor: colors[tone] }]}
    >
      <Icon name={icon} color={text} />
      <Text variant="caption" style={{ color: text, textAlign: 'center' }}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flexGrow: 0 }, // it fills the screen otherwise
  behind: {
    width: ACTION_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xs,
  },
});
