// SPDX-License-Identifier: AGPL-3.0-only
import type { WorkspaceColor, WorkspaceIcon } from '@dawwen/core';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { textOn, WORKSPACE_COLORS } from '../workspace-colors.js';
import { Text } from './text.js';

export interface WorkspacePillProps {
  workspace: { name: string; color: WorkspaceColor; icon: WorkspaceIcon };
  /** For example to open the business. */
  onPress?: () => void;
  testID?: string;
}

/** Which business something belongs to: always with its icon and name, not only its colour. */
export function WorkspacePill({ workspace, onPress, testID }: WorkspacePillProps) {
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
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.place, styles.target, pressed && styles.pressed]}
    >
      {pill}
    </Pressable>
  );
}

const styles = StyleSheet.create({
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
