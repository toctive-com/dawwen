// SPDX-License-Identifier: AGPL-3.0-only
import type { IconName } from '../icons/icon.js';

export interface SwipeAction {
  /** A verb. It shows behind the row, and screen readers offer it. */
  label: string;
  icon: IconName;
  tone: 'accent' | 'success' | 'danger';
  onAction: () => void;
}
