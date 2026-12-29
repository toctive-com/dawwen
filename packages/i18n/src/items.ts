// SPDX-License-Identifier: AGPL-3.0-only
// The labels of an item's status and priority for chips, filters and group headers (E4 F4.2 Behaviors 3 and 4). They
// are precise MSA labels (D-061); the `inbox` status reads "مش متصنّف / Unfiled", never "الوارد / Inbox".
import type { ItemPriority, ItemStatus } from '@dawwen/core';
import type { I18n, MessageKey } from './translate.js';

/** One key per status: a new status of core has no label until it is added here. */
const STATUS_LABELS: Record<ItemStatus, MessageKey> = {
  inbox: 'items.status_inbox',
  todo: 'items.status_todo',
  in_progress: 'items.status_in_progress',
  waiting: 'items.status_waiting',
  done: 'items.status_done',
  cancelled: 'items.status_cancelled',
  someday: 'items.status_someday',
};

/** 1 is the most important. The value is stored as it is; only the label is shown. */
const PRIORITY_LABELS: Record<ItemPriority, MessageKey> = {
  1: 'items.priority_1',
  2: 'items.priority_2',
  3: 'items.priority_3',
  4: 'items.priority_4',
};

export const statusLabel = ({ t }: Pick<I18n, 't'>, status: ItemStatus): string =>
  t(STATUS_LABELS[status]);

export const priorityLabel = ({ t }: Pick<I18n, 't'>, priority: ItemPriority): string =>
  t(PRIORITY_LABELS[priority]);
