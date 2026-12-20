// SPDX-License-Identifier: AGPL-3.0-only
import type { WorkspaceIcon } from '@dawwen/core';
import type { LucideIcon } from 'lucide-react-native';
import { View } from 'react-native';
import { useDirection } from '../direction.js';
import { useTheme } from '../theme.js';
import { INTERFACE_ICONS, type InterfaceIcon } from './interface-icons.js';
import { mirrorStyle } from './mirror.js';
import { WORKSPACE_ICONS } from './workspace-icons.js';

export type IconName = InterfaceIcon | WorkspaceIcon;

const ICONS: Record<IconName, LucideIcon> = { ...INTERFACE_ICONS, ...WORKSPACE_ICONS };

/**
 * Screen readers skip it: the label of the button or the text next to it says what it means. It turns around in Arabic
 * when it points along the line.
 */
export function Icon({
  name,
  size = 20,
  color,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  const { colors } = useTheme();
  const direction = useDirection();
  const Drawing = ICONS[name];
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={mirrorStyle(name, direction)}
    >
      <Drawing size={size} color={color ?? colors.text} />
    </View>
  );
}
