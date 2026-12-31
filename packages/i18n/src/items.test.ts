// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import {
  completionPromptText,
  createI18n,
  priorityLabel,
  progressText,
  statusLabel,
} from './index.js';

const ar = createI18n({ locale: 'ar' });
const en = createI18n({ locale: 'en' });

test('[F4.2-AC6] status chips read the MSA labels and the English ones of the table', () => {
  const statuses = [
    'inbox',
    'todo',
    'in_progress',
    'waiting',
    'done',
    'cancelled',
    'someday',
  ] as const;
  expect(statuses.map((status) => statusLabel(ar, status))).toEqual([
    'مش متصنّف',
    'للتنفيذ',
    'قيد التنفيذ',
    'بانتظار شخص',
    'مكتملة',
    'ملغاة',
    'لاحقاً',
  ]);
  expect(statuses.map((status) => statusLabel(en, status))).toEqual([
    'Unfiled',
    'To do',
    'In progress',
    'Waiting',
    'Done',
    'Cancelled',
    'Someday',
  ]);
  // The untriaged status is never named after the tab.
  for (const i18n of [ar, en]) expect(statusLabel(i18n, 'inbox')).not.toMatch(/الوارد|Inbox/);
});

test('[F4.2-AC6] priority chips read 1 to 4 as Urgent, High, Normal and Low', () => {
  const priorities = [1, 2, 3, 4] as const;
  expect(priorities.map((priority) => priorityLabel(ar, priority))).toEqual([
    'عاجل جداً',
    'مهم',
    'عادي',
    'منخفض',
  ]);
  expect(priorities.map((priority) => priorityLabel(en, priority))).toEqual([
    'Urgent',
    'High',
    'Normal',
    'Low',
  ]);
});

test('[F4.2-AC10] a parent with open subtasks asks "أخلّص الباقي؟", with their number', () => {
  const rest = (open: number) => ({ kind: 'complete_rest', open }) as const;
  expect(completionPromptText(ar, rest(2))).toBe('فيه مهمتين فرعيتين لسه مفتوحين — أخلّص الباقي؟');
  expect(completionPromptText(ar, rest(3))).toBe('فيه 3 مهام فرعية لسه مفتوحة — أخلّص الباقي؟');
  expect(completionPromptText(ar, rest(1))).toMatch(/أخلّص الباقي؟$/);
  expect(completionPromptText(en, rest(2))).toBe('2 subtasks are still open. Complete them too?');
  expect(completionPromptText(en, rest(1))).toBe('One subtask is still open. Complete it too?');
  const parent = { kind: 'complete_parent', parent_id: 'p' } as const;
  expect(completionPromptText(ar, parent)).toBe('كل المهام الفرعية خلصت — أقفل المهمة؟');
  expect(completionPromptText(en, parent)).toBe('All subtasks are done. Complete the task?');
  expect(completionPromptText(ar, null)).toBeNull();
});

test('progress reads done of the counted subtasks, and nothing when none counts', () => {
  expect(progressText(ar, { done: 2, total: 5, ratio: 0.4 })).toBe('2 من 5');
  expect(progressText(en, { done: 2, total: 5, ratio: 0.4 })).toBe('2 of 5');
  expect(progressText(en, { done: 0, total: 0, ratio: null })).toBeNull();
});
