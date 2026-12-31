// SPDX-License-Identifier: AGPL-3.0-only
// A small panel next to the button that opened it, without darkening the page: the list of a `Menu`, the switcher of the
// workspaces (F4.1). It opens towards the side with more space, so it does not need to know its own size.
import { type ComponentProps, type ReactNode, use, useEffect } from 'react';
import {
  Dimensions,
  type ScaledSize,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewProps,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useDirection } from '../direction.js';
import { useTheme } from '../theme.js';
import { ELEVATION, RADII, SPACING } from '../tokens.js';
import { Window } from './window.js';

/** Where the button is in the window, as `measureInWindow()` gives it. */
export interface Anchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PopoverProps {
  isOpen: boolean;
  onClose: () => void;
  /** The button it belongs to. Without it nothing shows yet. */
  anchor: Anchor | undefined;
  /** What screen readers say for the panel. */
  label: string;
  /** For example `menu`; a panel with a list and a field has none. */
  role?: ViewProps['role'];
  /** The widest it gets, where the window has the space. */
  maxWidth?: number;
  minWidth?: number;
  children: ReactNode;
  testID?: string;
  /** More props of the panel, such as `onKeyDown` of `arrowKeys()`. */
  panelProps?: object;
}

const GAP = SPACING.xs;

/** A panel at its button. Back, Esc, a press next to it and a new size of the window close it. */
export function Popover({
  isOpen,
  onClose,
  anchor,
  label,
  onDismiss,
  ...panel
}: PopoverProps & Pick<ComponentProps<typeof Window>, 'onDismiss'>) {
  return (
    <Window
      isOpen={isOpen}
      onClose={onClose}
      title={label}
      isDark={false}
      isSudden
      {...(onDismiss && { onDismiss })}
    >
      {anchor && <Panel anchor={anchor} label={label} onClose={onClose} {...panel} />}
    </Window>
  );
}

function Panel({
  anchor,
  label,
  role,
  maxWidth = 320,
  minWidth = 180,
  onClose,
  children,
  testID,
  panelProps,
}: Omit<PopoverProps, 'isOpen' | 'anchor'> & { anchor: Anchor }) {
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

  const isBelow = anchor.y + anchor.height / 2 < window.height / 2;
  const isOnLeft = anchor.x + anchor.width / 2 < window.width / 2;
  const fromLeft = anchor.x;
  const fromRight = window.width - anchor.x - anchor.width;
  const side = isOnLeft ? Math.max(fromLeft, GAP) : Math.max(fromRight, GAP);
  const above = anchor.y - GAP;
  const below = window.height - anchor.y - anchor.height - GAP;
  return (
    <View
      role={role}
      aria-label={label}
      accessibilityViewIsModal
      testID={testID}
      {...panelProps}
      style={[
        styles.panel,
        isOnLeft === (direction === 'ltr') ? { start: side } : { end: side },
        isBelow
          ? { top: anchor.y + anchor.height + GAP, maxHeight: below - insets.bottom - GAP }
          : { bottom: window.height - above, maxHeight: above - insets.top - GAP },
        {
          minWidth,
          maxWidth: Math.min(window.width - side - GAP, maxWidth),
          backgroundColor: colors.raised,
          borderColor: colors.border,
          boxShadow: ELEVATION.high,
        },
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    borderWidth: 1,
    borderRadius: RADII.md,
    overflow: 'hidden',
  },
});
