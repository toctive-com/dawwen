// SPDX-License-Identifier: AGPL-3.0-only
// How important a task is and how far it is. Each has a shape of its own, because many people cannot tell the colours.
import type { ItemPriority, ItemStatus } from '@dawwen/core';
import { View } from 'react-native';
import { Icon, type IconName } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import type { Colors } from '../tokens.js';

type Look = readonly [IconName, keyof Colors];

const PRIORITIES: Record<ItemPriority, Look> = {
  1: ['chevrons-up', 'danger'],
  2: ['chevron-up', 'warning'],
  3: ['minus', 'muted'],
  4: ['chevron-down', 'muted'],
};

const STATUSES: Record<ItemStatus, Look> = {
  inbox: ['inbox', 'muted'],
  todo: ['circle', 'muted'],
  in_progress: ['circle-dot', 'accent'],
  waiting: ['hourglass', 'warning'],
  done: ['circle-check', 'success'],
  cancelled: ['circle-x', 'muted'],
  someday: ['moon', 'muted'],
};

interface Common {
  /** What it means, for screen readers. `null` only when the same words stand next to it. */
  label: string | null;
  size?: number;
}

export const PriorityIcon = ({ priority, ...rest }: Common & { priority: ItemPriority }) => (
  <Meaning look={PRIORITIES[priority]} {...rest} />
);

export const StatusIcon = ({ status, ...rest }: Common & { status: ItemStatus }) => (
  <Meaning look={STATUSES[status]} {...rest} />
);

function Meaning({ look: [name, color], label, size = 20 }: Common & { look: Look }) {
  const { colors } = useTheme();
  const icon = <Icon name={name} size={size} color={colors[color]} />;
  if (label === null) return icon;
  return (
    <View accessible role="img" aria-label={label}>
      {icon}
    </View>
  );
}
