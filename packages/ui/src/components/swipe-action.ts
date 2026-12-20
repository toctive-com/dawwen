// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from 'react';
import type { IconName } from '../icons/icon.js';

export interface SwipeAction {
  /** A verb. It shows behind the row, and screen readers offer it. */
  label: string;
  icon: IconName;
  tone: 'accent' | 'success' | 'danger';
  onAction: () => void;
}

export interface SwipeProps {
  startAction: SwipeAction | undefined;
  endAction: SwipeAction | undefined;
  /** True from the start of a movement until the row is back. */
  onMoving: (isMoving: boolean) => void;
  children: ReactNode;
}
