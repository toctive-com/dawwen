// SPDX-License-Identifier: AGPL-3.0-only
import { StyleSheet, View } from 'react-native';
import { Icon, type IconName } from '../icons/icon.js';
import { useAccent, useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { Text } from './text.js';

export interface BadgeProps {
  /** A state or a number. The colour alone says nothing. */
  label: string;
  tone?: 'neutral' | 'accent' | 'danger' | 'warning' | 'success';
  icon?: IconName;
}

/** Only shows something. A `Chip` can be pressed. */
export function Badge({ label, tone = 'neutral', icon }: BadgeProps) {
  const { colors } = useTheme();
  const { accent, onAccent } = useAccent();
  const look = {
    neutral: { fill: colors.surface, text: colors.text, edge: colors.border },
    accent: { fill: accent, text: onAccent, edge: accent },
    danger: { fill: colors.danger, text: colors.onDanger, edge: colors.danger },
    warning: { fill: colors.warning, text: colors.onWarning, edge: colors.warning },
    success: { fill: colors.success, text: colors.onSuccess, edge: colors.success },
  }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: look.fill, borderColor: look.edge }]}>
      {icon && <Icon name={icon} size={16} color={look.text} />}
      <Text variant="caption" style={[styles.label, { color: look.text }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADII.md,
  },
  label: { flexShrink: 1 },
});
