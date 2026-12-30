// SPDX-License-Identifier: AGPL-3.0-only
import type { WorkspaceColor, WorkspaceIcon } from '@dawwen/core';
import { Pressable, StyleSheet, View } from 'react-native';
import { opensProps } from '../accessibility.js';
import { Icon } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { textOn, WORKSPACE_COLORS } from '../workspace-colors.js';
import { Text } from './text.js';

export interface WorkspacePillProps {
  workspace: { name: string; color: WorkspaceColor; icon: WorkspaceIcon };
  /** For example to open the business. */
  onPress?: () => void;
  /** For a pill that opens a panel, such as the switcher of the header: whether it is open. */
  opens?: boolean;
  testID?: string;
}

/** Which business something belongs to: always with its icon and name, not only its colour. */
export function WorkspacePill({ workspace, onPress, opens, testID }: WorkspacePillProps) {
  const { name: theme } = useTheme();
  const fill = WORKSPACE_COLORS[theme][workspace.color];
  const text = textOn(fill);
  const pill = (
    <View style={[styles.pill, { backgroundColor: fill }]}>
      <Icon name={workspace.icon} size={14} color={text} />
      <Text variant="caption" isContent style={[styles.name, { color: text }]}>
        {workspace.name}
      </Text>
    </View>
  );
  if (!onPress) {
    return (
      <View testID={testID} style={styles.place}>
        {pill}
      </View>
    );
  }
  return (
    <Pressable
      role="button"
      aria-label={workspace.name}
      {...opensProps(opens)}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.place, styles.target, pressed && styles.pressed]}
    >
      {pill}
    </Pressable>
  );
}

/** The diameter of `WorkspaceBadge`, for the skeleton that stands in its place. */
export const WORKSPACE_BADGE_SIZE = 32;

/**
 * The icon of a business on its colour, at the start of a row. Screen readers skip it: the name next to it says the
 * rest (WCAG 1.4.1).
 */
export function WorkspaceBadge({ color, icon }: { color: WorkspaceColor; icon: WorkspaceIcon }) {
  const { name: theme } = useTheme();
  const fill = WORKSPACE_COLORS[theme][color];
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.badge, { backgroundColor: fill }]}
    >
      <Icon name={icon} size={18} color={textOn(fill)} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    width: WORKSPACE_BADGE_SIZE,
    height: WORKSPACE_BADGE_SIZE,
    borderRadius: RADII.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  place: { alignSelf: 'flex-start', maxWidth: '100%' },
  // The pill stays small, and a finger still meets it.
  target: { minHeight: 48, minWidth: 48, justifyContent: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADII.full,
  },
  name: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
});
