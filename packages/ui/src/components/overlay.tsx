// SPDX-License-Identifier: AGPL-3.0-only
// The window of Dialog and Sheet, and what the keyboard does to it.
import { type ReactNode, use, useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  type ViewStyle,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useReducedMotion } from '../accessibility.js';
import { useTheme } from '../theme.js';
import { ELEVATION, motionDuration } from '../tokens.js';
import { Window } from './window.js';

const web = Platform.OS === 'web';
const EASE_OUT = Easing.bezier(0.2, 0.6, 0.35, 1);
const NO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };

export function Overlay({
  isOpen,
  onClose,
  title,
  place,
  panelStyle,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  place: 'middle' | 'bottom';
  panelStyle: ViewStyle;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const isReduced = useReducedMotion();
  const insets = use(SafeAreaInsetsContext) ?? NO_INSETS;
  return (
    <Window isOpen={isOpen} onClose={onClose} title={title} isDark>
      <KeyboardAvoidingView
        behavior="padding"
        // The keyboard covers the space of the home indicator, which the panel already keeps free.
        keyboardVerticalOffset={-insets.bottom}
        pointerEvents="box-none"
        style={[
          styles.space,
          place === 'bottom' ? styles.bottom : styles.middle,
          { paddingTop: insets.top, paddingHorizontal: Math.max(insets.left, insets.right) },
        ]}
      >
        <Panel
          isReduced={isReduced || place === 'middle'}
          style={{
            ...panelStyle,
            backgroundColor: colors.raised,
            ...(place === 'bottom' && { paddingBottom: insets.bottom }),
          }}
        >
          {children}
        </Panel>
      </KeyboardAvoidingView>
    </Window>
  );
}

/** Comes up from below. It exists only while the window is open, so it starts again each time. */
function Panel(props: { isReduced: boolean; style: ViewStyle; children: ReactNode }) {
  const { isReduced } = props;
  const [offset] = useState(() => new Animated.Value(48));
  useEffect(() => {
    Animated.timing(offset, {
      toValue: 0,
      duration: motionDuration('normal', isReduced),
      easing: EASE_OUT,
      useNativeDriver: !web,
    }).start();
  }, [isReduced, offset]);
  return (
    <Animated.View
      accessibilityViewIsModal
      style={[
        styles.panel,
        props.style,
        { transform: [{ translateY: isReduced ? 0 : offset }], boxShadow: ELEVATION.high },
      ]}
    >
      {props.children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  space: { flex: 1, alignItems: 'center' },
  middle: { justifyContent: 'center' },
  bottom: { justifyContent: 'flex-end' },
  panel: { width: '100%', flexShrink: 1 },
});
