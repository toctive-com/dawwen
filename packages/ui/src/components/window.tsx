// SPDX-License-Identifier: AGPL-3.0-only
// Something above the page: the dark or clear page behind it, Back and Esc.
import type { ComponentProps, ReactNode } from 'react';
import { Modal, Platform, StyleSheet, View } from 'react-native';
import { useReducedMotion } from '../accessibility.js';
import { directionProps, useDirection } from '../direction.js';

export function Window({
  isOpen,
  onClose,
  title,
  isDark,
  isSudden = false,
  children,
  ...rest
}: {
  isOpen: boolean;
  onClose: () => void;
  /** For screen readers in browsers. */
  title: string;
  /** Whether the page behind gets dark. */
  isDark: boolean;
  /** Without fading, for something that people open all the time. */
  isSudden?: boolean;
  children: ReactNode;
} & Pick<ComponentProps<typeof Modal>, 'onDismiss'>) {
  const isReduced = useReducedMotion();
  const { style, ...dir } = directionProps(useDirection());
  return (
    <Modal
      visible={isOpen}
      onRequestClose={onClose}
      animationType={isReduced || isSudden ? 'none' : 'fade'}
      transparent
      testID="window"
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'portrait-upside-down', 'landscape']}
      {...(Platform.OS === 'web' && { 'aria-label': title })}
      {...rest}
    >
      <View {...dir} style={[styles.window, style]}>
        {/* Not a button: the keyboard has Esc, and screen readers have the buttons inside. */}
        <View
          testID="backdrop"
          aria-hidden
          importantForAccessibility="no"
          onStartShouldSetResponder={() => true}
          onResponderRelease={onClose}
          style={[StyleSheet.absoluteFill, isDark && styles.dark]}
        />
        {children}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  window: { flex: 1 },
  dark: { backgroundColor: 'rgba(0, 0, 0, 0.5)' },
});
