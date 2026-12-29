// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { createI18n, priorityLabel, statusLabel } from './index.js';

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
