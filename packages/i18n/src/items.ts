// SPDX-License-Identifier: AGPL-3.0-only
// The labels of an item's status and priority for chips, filters and group headers (E4 F4.2 Behaviors 3 and 4). They
// are precise MSA labels (D-061); the `inbox` status reads "مش متصنّف / Unfiled", never "الوارد / Inbox".
import type { CompletionPrompt, ItemPriority, ItemStatus, Progress } from '@dawwen/core';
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

/**
 * The question of a completion prompt of core (`promptBeforeComplete`, `promptAfterComplete`, F4.2 Behavior 6):
 * "أخلّص الباقي؟" with the number of open subtasks, or the offer to complete the parent. Null: no prompt.
 */
export function completionPromptText(
  { t }: Pick<I18n, 't'>,
  prompt: CompletionPrompt,
): string | null {
  if (prompt === null) return null;
  return prompt.kind === 'complete_rest'
    ? t('items.subtasks_complete_rest', { count: prompt.open })
    : t('items.subtasks_complete_parent');
}

/** "2 من 5" on a parent and a project: done of the subtasks that are not cancelled. Null when nothing counts. */
export const progressText = ({ t }: Pick<I18n, 't'>, { done, total }: Progress): string | null =>
  total === 0 ? null : t('items.subtasks_progress', { done, total });
