// SPDX-License-Identifier: AGPL-3.0-only
import { Pressable, StyleSheet } from 'react-native';
import { opensProps } from '../accessibility.js';
import { Icon, type IconName } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { Text } from './text.js';

export interface StatusButtonProps {
  /** The state in words, which is also what screen readers say. The colour alone says nothing. */
  label: string;
  icon: IconName;
  /** The colour of the icon. The label keeps the colour of text, so it reads on every theme. */
  tone?: 'neutral' | 'success' | 'danger';
  /** Opens the details of the state. */
  onPress: () => void;
  /** For a button that opens a panel: whether it is open. */
  opens?: boolean;
  testID?: string;
}

/** A small state that opens its details, such as the state of sync. Smaller than a `Button`, with the same target. */
export function StatusButton({
  label,
  icon,
  tone = 'neutral',
  onPress,
  opens,
  testID,
}: StatusButtonProps) {
  const { colors } = useTheme();
  const iconColor = { neutral: colors.muted, success: colors.success, danger: colors.danger }[tone];
  return (
    <Pressable
      role="button"
      aria-label={label}
      {...opensProps(opens)}
      onPress={onPress}
      // 32 high and 8 around: a finger-sized target (48) around the small pill.
      hitSlop={SPACING.sm}
      testID={testID}
      style={({ pressed }) => [
        styles.status,
        { backgroundColor: colors.surface, borderColor: colors.border },
        pressed && styles.pressed,
      ]}
    >
      <Icon name={icon} size={16} color={iconColor} />
      <Text variant="caption">{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: 32,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderRadius: RADII.full,
  },
  pressed: { opacity: 0.7 },
});
