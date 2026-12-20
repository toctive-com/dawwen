// SPDX-License-Identifier: AGPL-3.0-only
// The window of Dialog and Sheet: the dark page behind, the keyboard, Back and Esc.
import { type ReactNode, use, useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useReducedMotion } from '../accessibility.js';
import { directionProps, useDirection } from '../direction.js';
import { useTheme } from '../theme.js';
import { ELEVATION, motionDuration } from '../tokens.js';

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
  const direction = useDirection();
  const { colors } = useTheme();
  const isReduced = useReducedMotion();
  const insets = use(SafeAreaInsetsContext) ?? NO_INSETS;
  const { style: directionStyle, ...dir } = directionProps(direction);
  return (
    <Modal
      visible={isOpen}
      onRequestClose={onClose}
      animationType={isReduced ? 'none' : 'fade'}
      transparent
      testID="window"
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'portrait-upside-down', 'landscape']}
      {...(web && { 'aria-label': title })}
    >
      <View {...dir} style={[styles.window, directionStyle]}>
        {/* Not a button: the keyboard has Esc, and screen readers have the buttons inside. */}
        <View
          testID="backdrop"
          aria-hidden
          importantForAccessibility="no"
          onStartShouldSetResponder={() => true}
          onResponderRelease={onClose}
          style={styles.backdrop}
        />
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
      </View>
    </Modal>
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
  window: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  space: { flex: 1, alignItems: 'center' },
  middle: { justifyContent: 'center' },
  bottom: { justifyContent: 'flex-end' },
  panel: { width: '100%', flexShrink: 1 },
});
