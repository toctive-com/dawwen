// SPDX-License-Identifier: AGPL-3.0-only
// The device checks the same shapes as the database (items.ts and organization.ts of packages/db, tested in
// items.integration.test.ts).
import { expect, test } from 'vitest';
import { itemTypeSchema } from './enums.js';
import { deterministicId } from './ids.js';
import {
  dayOccurrenceKey,
  hasStatus,
  ITEM_TITLE_MAX,
  ITEM_TYPES_WITH_STATUS,
  PLACE_NAME_MAX,
} from './items.js';
import { DEVICE_ROWS } from './sync/rows.js';

const TENANT = '0190a1b2-0000-7000-8000-000000000001';
const [WORKSPACE, ITEM, TAG, PERSON] = [
  '0190a1b2-0000-7000-8000-000000000002',
  '0190a1b2-0000-7000-8000-000000000003',
  '0190a1b2-0000-7000-8000-000000000004',
  '0190a1b2-0000-7000-8000-000000000005',
];
const stamps = {
  tenant_id: TENANT,
  created_at: '2026-12-29T10:00:00.000Z',
  updated_at: '2026-12-29T10:00:00.000Z',
} as const;
const created_by = { kind: 'user', user_id: '0190a1b2-0000-7000-8000-000000000006' } as const;

const task = DEVICE_ROWS.items.parse({
  ...stamps,
  id: ITEM,
  workspace_id: WORKSPACE,
  type: 'task',
  status: 'inbox',
  title: 'كلم المحاسب',
  sort_key: 'a0',
  created_by,
});
const valid = (row: Record<string, unknown>) => DEVICE_ROWS.items.safeParse(row).success;

test('[F4.2] tasks and follow-ups have a status, and the other types none', () => {
  expect(ITEM_TYPES_WITH_STATUS).toEqual(['task', 'follow_up']);
  for (const type of itemTypeSchema.options) {
    expect(valid({ ...task, type, status: 'todo' })).toBe(hasStatus(type));
    expect(valid({ ...task, type, status: null })).toBe(!hasStatus(type));
  }
});

test('[F4.2] a new task on a device gets the defaults of the database', () => {
  expect(task).toMatchObject({
    body: '',
    priority: null,
    all_day: false,
    postponed_count: 0,
    filing_state: 'manual',
    provenance: 'user',
    tainted_fields: [],
    deleted_at: null,
  });
});

test('[F4.2] an item keeps the CHECKs of the database', () => {
  for (const priority of [1, 2, 3, 4, null]) expect(valid({ ...task, priority })).toBe(true);
  for (const priority of [0, 5, 1.5]) expect(valid({ ...task, priority })).toBe(false);
  expect(valid({ ...task, title: '' })).toBe(false);
  expect(valid({ ...task, title: 'ك'.repeat(ITEM_TITLE_MAX + 1) })).toBe(false);
  const completed_at = '2026-12-29T11:00:00.000Z';
  expect(valid({ ...task, completed_at })).toBe(false);
  expect(valid({ ...task, status: 'done', completed_at })).toBe(true);
  expect(valid({ ...task, due_date: '2027-01-01' })).toBe(false);
  expect(valid({ ...task, due_precision: 'week' })).toBe(false);
  expect(valid({ ...task, due_date: '2027-01-01', due_precision: 'week' })).toBe(true);
  const event = { ...task, type: 'event', status: null };
  expect(valid({ ...event, start_at: completed_at, end_at: stamps.created_at })).toBe(false);
  expect(valid({ ...event, start_at: stamps.created_at, end_at: completed_at })).toBe(true);
  expect(valid({ ...task, parent_item_id: ITEM })).toBe(false);
  expect(valid({ ...task, lang: 'fr' })).toBe(false);
  expect(valid({ ...task, tainted_fields: ['priority'] })).toBe(false);
  expect(valid({ ...task, confidence: 1.5 })).toBe(false);
});

test('[F4.2] projects, groups and tags have names of 1 to 60 characters', () => {
  const place = { ...stamps, id: TAG, workspace_id: WORKSPACE, sort_key: 'a0', created_by };
  const project = DEVICE_ROWS.projects.parse({ ...place, name: 'فرع التجمع' });
  expect(project).toMatchObject({ status: 'active', group_id: null, color: null });
  expect(
    DEVICE_ROWS.projects.safeParse({
      ...project,
      start_date: '2027-02-01',
      target_date: '2027-01-01',
    }).success,
  ).toBe(false);
  for (const name of ['', 'ف'.repeat(PLACE_NAME_MAX + 1)]) {
    expect(DEVICE_ROWS.project_groups.safeParse({ ...place, name }).success).toBe(false);
    expect(DEVICE_ROWS.tags.safeParse({ ...place, name }).success).toBe(false);
  }
  const { sort_key: _, ...tag } = place;
  expect(
    DEVICE_ROWS.tags.parse({ ...tag, workspace_id: undefined, name: 'ضرايب' }).workspace_id,
  ).toBeNull();
});

test('[§2.3] link rows have the id of their natural key', () => {
  const id = deterministicId(TENANT, 'item_tags', ITEM, TAG);
  expect(
    DEVICE_ROWS.item_tags.parse({ ...stamps, id, item_id: ITEM, tag_id: TAG }).deleted_at,
  ).toBeNull();
  const role = { ...stamps, item_id: ITEM, person_id: PERSON };
  const assignee = deterministicId(TENANT, 'item_people', ITEM, PERSON, 'assignee');
  expect(deterministicId(TENANT, 'item_people', ITEM, PERSON, 'mentioned')).not.toBe(assignee);
  expect(
    DEVICE_ROWS.item_people.safeParse({ ...role, id: assignee, role: 'assignee' }).success,
  ).toBe(true);
  // 03-ai's old names are not roles (§2.14.1).
  expect(DEVICE_ROWS.item_people.safeParse({ ...role, id: assignee, role: 'owner' }).success).toBe(
    false,
  );
  const lock = DEVICE_ROWS.item_field_locks.parse({
    ...stamps,
    id: deterministicId(TENANT, 'item_field_locks', ITEM, 'priority'),
    item_id: ITEM,
    field: 'priority',
    locked_at: stamps.created_at,
  });
  expect(lock).toMatchObject({ locked_by: 'user', unlocked_at: null });
});

test('[§3.4] a postponement is in the window until the server says otherwise', () => {
  const row = DEVICE_ROWS.item_postponements.parse({
    ...stamps,
    id: TAG,
    item_id: ITEM,
    from_date: '2026-12-29',
    source: 'close_day',
    at: stamps.created_at,
  });
  expect(row).toMatchObject({ in_window: true, to_date: null, reason_text: null });
  expect(DEVICE_ROWS.item_postponements.safeParse({ ...row, source: 'cron' }).success).toBe(false);
});

test('[F4.3] an occurrence keeps the CHECKs of the database', () => {
  const SERIES = '0190a1b2-0000-7000-8000-000000000007';
  const occurrence = { ...task, series_id: SERIES, original_start: '2027-01-04T07:00:00.000Z' };
  expect(valid(occurrence)).toBe(true);
  expect(valid({ ...task, series_id: SERIES })).toBe(false);
  expect(valid({ ...task, original_start: '2027-01-04T07:00:00.000Z' })).toBe(false);
  expect(valid({ ...occurrence, rrule: 'FREQ=DAILY' })).toBe(false);
  expect(valid({ ...occurrence, series_id: ITEM })).toBe(false);
  expect(
    valid({
      ...occurrence,
      original_start: dayOccurrenceKey('2027-01-06'),
      original_date: '2027-01-06',
    }),
  ).toBe(true);
  expect(valid({ ...occurrence, original_date: '2027-01-06' })).toBe(false);
});

test('[F4.3] an override holds a patch of the occurrence and moves forward only', () => {
  const override = {
    ...stamps,
    id: ITEM,
    item_id: WORKSPACE,
    original_start: '2027-01-05T08:00:00.000Z',
  };
  expect(DEVICE_ROWS.item_occurrence_overrides.parse(override)).toMatchObject({
    cancelled: false,
    fields: {},
    deleted_at: null,
  });
  const parse = (row: Record<string, unknown>) =>
    DEVICE_ROWS.item_occurrence_overrides.safeParse({ ...override, ...row }).success;
  expect(parse({ fields: { title: 'اجتماع الموردين', priority: 1, location: 'المحل' } })).toBe(
    true,
  );
  expect(parse({ fields: { color: 'red' } })).toBe(false);
  expect(
    parse({ new_start_at: '2027-01-05T10:00:00.000Z', new_end_at: '2027-01-05T09:00:00.000Z' }),
  ).toBe(false);
});
