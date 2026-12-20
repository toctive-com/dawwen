// SPDX-License-Identifier: AGPL-3.0-only
import { ActivityIndicator, Platform, Pressable, StyleSheet } from 'react-native';
import { Icon, type IconName } from '../icons/icon.js';
import { useAccent, useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { Text } from './text.js';

/** Large enough for a finger on every platform (48 dp on Android, 44 pt on iOS). */
const TARGET = 48;

interface PressProps {
  onPress: () => void;
  isDisabled?: boolean;
  testID?: string;
}

export interface ButtonProps extends PressProps {
  /** What it does, as a verb. Also what screen readers say. */
  label: string;
  /** One `primary` per screen. `danger` deletes something. `quiet` has no box. */
  kind?: 'primary' | 'secondary' | 'danger' | 'quiet';
  icon?: IconName;
  /** Shows that it is working, and ignores more presses. */
  isBusy?: boolean;
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  icon,
  isBusy = false,
  isDisabled = false,
  testID,
}: ButtonProps) {
  const { colors } = useTheme();
  const { accent, onAccent } = useAccent();
  const look = {
    primary: { fill: accent, text: onAccent, edge: accent },
    secondary: { fill: colors.surface, text: colors.text, edge: colors.control },
    danger: { fill: colors.danger, text: colors.onDanger, edge: colors.danger },
    quiet: { fill: 'transparent', text: accent, edge: 'transparent' },
  }[kind];
  return (
    <Pressable
      role="button"
      aria-label={label}
      aria-busy={isBusy}
      aria-disabled={isDisabled || isBusy}
      disabled={isDisabled || isBusy}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: look.fill, borderColor: look.edge },
        (pressed || isDisabled) && styles.faded,
      ]}
    >
      {isBusy ? (
        <ActivityIndicator color={look.text} />
      ) : (
        icon && <Icon name={icon} color={look.text} />
      )}
      <Text variant="label" style={[styles.label, { color: look.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

export interface IconButtonProps extends PressProps {
  icon: IconName;
  /** What it does. Nobody sees it, but screen readers say it. */
  label: string;
  /** For a button that opens a menu: whether it is open. */
  opens?: boolean;
}

export function IconButton({
  icon,
  label,
  onPress,
  isDisabled = false,
  opens,
  testID,
}: IconButtonProps) {
  return (
    <Pressable
      role="button"
      aria-label={label}
      aria-disabled={isDisabled}
      disabled={isDisabled}
      {...(opens !== undefined && {
        'aria-expanded': opens,
        ...(Platform.OS === 'web' && { 'aria-haspopup': 'menu' }),
      })}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.iconButton, (pressed || isDisabled) && styles.faded]}
    >
      <Icon name={icon} size={24} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADII.md,
  },
  // Long labels and large letters go on in the next line.
  label: { flexShrink: 1, textAlign: 'center' },
  iconButton: {
    width: TARGET,
    height: TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.full,
  },
  faded: { opacity: 0.6 },
});
