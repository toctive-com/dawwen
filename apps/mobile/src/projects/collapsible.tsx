// SPDX-License-Identifier: AGPL-3.0-only
// The heading of a part of a list that folds away: a project group (F4.2 Behavior 2) or the closed items of a project.
import { Icon, ListItem, Text, useTheme } from '@dawwen/ui';

export function CollapsibleHeading({
  title,
  count,
  isOpen,
  onToggle,
  testID,
}: {
  /** Such as a group's name: it starts where its own language starts. */
  title: string;
  /** Shown at the end, such as how many projects the group has. */
  count: string;
  isOpen: boolean;
  onToggle: () => void;
  testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <ListItem
      title={title}
      isExpanded={isOpen}
      onPress={onToggle}
      // Folded, it points where reading goes: to the left in Arabic.
      leading={
        <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={20} color={colors.muted} />
      }
      trailing={
        <Text variant="label" color="muted">
          {count}
        </Text>
      }
      {...(testID !== undefined && { testID })}
    />
  );
}
