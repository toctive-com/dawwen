// SPDX-License-Identifier: AGPL-3.0-only
// The ar/en previews of the F4.2 agent tools (T4.2-11), rendered as the confirmation card and the activity log show
// them. `packages/agent-tools` checks which key and values each tool passes; this renders them.
import { expect, test } from 'vitest';
import { createI18n, statusLabel } from './index.js';

const ar = createI18n({ locale: 'ar' });
const en = createI18n({ locale: 'en' });

test('[T4.2-11] a status change counts the items with Arabic plurals and names the MSA chip label', () => {
  const arOf = (count: number, status: Parameters<typeof statusLabel>[1]) =>
    ar.t('tools.items.set_status', { count, status: statusLabel(ar, status) });
  expect(arOf(1, 'in_progress')).toBe('تغيير حالة حاجة إلى «قيد التنفيذ»');
  expect(arOf(2, 'done')).toBe('تغيير حالة حاجتين إلى «مكتملة»');
  expect(arOf(3, 'cancelled')).toBe('تغيير حالة 3 حاجات إلى «ملغاة»');
  expect(arOf(11, 'someday')).toBe('تغيير حالة 11 حاجة إلى «لاحقاً»');
  // The untriaged state is «مش متصنّف / Unfiled», never the Inbox tab's name (F4.2 Behavior 3).
  expect(arOf(1, 'inbox')).toBe('تغيير حالة حاجة إلى «مش متصنّف»');
  expect(en.t('tools.items.set_status', { count: 1, status: statusLabel(en, 'inbox') })).toBe(
    'Set an item to “Unfiled”',
  );
  expect(en.t('tools.items.set_status', { count: 6, status: statusLabel(en, 'waiting') })).toBe(
    'Set 6 items to “Waiting”',
  );
});

test('[T4.2-11] the project tools', () => {
  expect([ar.t('tools.projects.list'), en.t('tools.projects.list')]).toEqual([
    'عرض المشاريع',
    'List projects',
  ]);
  const name = 'افتتاح فرع التجمع';
  expect([
    ar.t('tools.projects.create', { name }),
    en.t('tools.projects.create', { name }),
  ]).toEqual(['بدء مشروع «افتتاح فرع التجمع»', 'Start the project “افتتاح فرع التجمع”']);
  expect(ar.t('tools.projects.update', { count: 1 })).toBe('تعديل خانة في بيانات مشروع');
  expect(ar.t('tools.projects.update', { count: 2 })).toBe('تعديل خانتين في بيانات مشروع');
  expect(en.t('tools.projects.update', { count: 3 })).toBe('Edit 3 fields of a project');
  expect(ar.t('tools.projects.set_status', { status: ar.t('projects.status_archived') })).toBe(
    'تغيير حالة مشروع إلى «مؤرشف»',
  );
  expect(en.t('tools.projects.set_status', { status: en.t('projects.status_paused') })).toBe(
    'Set a project to “Paused”',
  );
  const archived = { status: ar.t('projects.status_archived') };
  expect(ar.t('tools.projects.update_and_set_status', { count: 1, ...archived })).toBe(
    'تعديل خانة في بيانات مشروع وتغيير حالته إلى «مؤرشف»',
  );
  expect(
    en.t('tools.projects.update_and_set_status', {
      count: 2,
      status: en.t('projects.status_archived'),
    }),
  ).toBe('Edit 2 fields of a project and set it to “Archived”');
  expect([ar.t('tools.projects.move'), en.t('tools.projects.move')]).toEqual([
    'نقل مشروع بكل حاجاته لنشاط تاني',
    'Move a project and its items to another business',
  ]);
});

test('[T4.2-11] the tag tools', () => {
  expect(ar.t('tools.tags.apply', { count: 1, tag: 'ضرايب' })).toBe('وضع وسم «ضرايب» على حاجة');
  expect(ar.t('tools.tags.apply', { count: 2, tag: 'ضرايب' })).toBe('وضع وسم «ضرايب» على حاجتين');
  expect(en.t('tools.tags.apply', { count: 2, tag: 'supplier' })).toBe('Tag 2 items “supplier”');
  expect(ar.t('tools.tags.remove', { count: 3, tag: 'موردين' })).toBe(
    'شيل وسم «موردين» من 3 حاجات',
  );
  expect(en.t('tools.tags.remove', { count: 1, tag: 'موردين' })).toBe(
    'Take the tag “موردين” off an item',
  );
});
