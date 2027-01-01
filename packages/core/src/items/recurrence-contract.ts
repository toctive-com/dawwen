// SPDX-License-Identifier: AGPL-3.0-only
// The contract of the recurrence commands (T4.3-04): their runs for COMMAND_RUNS, which every Repo replays (the memory
// one, SQLite on devices and Postgres). The bench's owner is in Africa/Cairo; the runs' `now` is Saturday 19 December
// 2026. Each command has its own workspace, so the runs do not meet.
import type { Json, Row } from '../commands/repo.js';

interface GivenRun {
  name: string;
  given: string;
  row: Row & { id: string };
}
type Run = GivenRun | { name: string; command?: string; args: Json; after?: Row[] };

/** Fixed ids, because the runs are recorded for old clients. */
const ID = (n: number) => `01900000-0000-7000-8000-00000000e5${n.toString(16).padStart(2, '0')}`;

const givenWorkspace = (k: number): GivenRun => ({
  name: 'holds a workspace',
  given: 'workspaces',
  row: { id: ID(k), name: `Recurrence ${ID(k)}`, kind: 'business', sort_key: 'r0' },
});

/** A task due on Monday 21 December 2026 at 09:00 in Cairo. */
const task = (workspace: number, id: number, more: Row = {}): GivenRun => ({
  name: 'holds a task',
  given: 'items',
  row: {
    id: ID(id),
    workspace_id: ID(workspace),
    type: 'task',
    status: 'todo',
    title: 'راجع الطلبات',
    sort_key: 'a0',
    due_at: '2026-12-21T07:00:00.000Z',
    due_precision: 'exact',
    ...more,
  },
});

/** A weekly event on Tuesdays at 16:00–17:30 in Cairo, from 22 December 2026. */
const event = (workspace: number, id: number): GivenRun => ({
  name: 'holds a weekly event',
  given: 'items',
  row: {
    id: ID(id),
    workspace_id: ID(workspace),
    type: 'event',
    title: 'اجتماع الموردين',
    sort_key: 'a0',
    start_at: '2026-12-22T14:00:00.000Z',
    end_at: '2026-12-22T15:30:00.000Z',
    rrule: 'FREQ=WEEKLY;BYDAY=TU',
  },
});

/** The columns a made occurrence or a split-off series copies, as the given rows above have them. */
const copied = (workspace: number, more: Row): Row => ({
  workspace_id: ID(workspace),
  project_id: null,
  goal_id: null,
  body: '',
  lang: null,
  priority: null,
  all_day: false,
  sort_key: 'a0',
  estimate_min: null,
  energy: null,
  due_at: null,
  due_date: null,
  due_precision: null,
  start_at: null,
  end_at: null,
  ...more,
});

/** For every recurrence command: what it must change, given the `now` of the runs. */
export const recurrenceRuns = (moment: string): Readonly<Record<string, readonly Run[]>> => ({
  'items.setRecurrence': [
    givenWorkspace(0x01),
    task(0x01, 0x02),
    {
      name: 'a task repeats every day from its due, and its first occurrence is made',
      args: { id: ID(0x02), rrule: 'FREQ=DAILY' },
      after: [
        { rrule: 'FREQ=DAILY' },
        copied(0x01, {
          type: 'task',
          title: 'راجع الطلبات',
          status: 'todo',
          due_at: '2026-12-21T07:00:00.000Z',
          due_precision: 'exact',
          series_id: ID(0x02),
          original_start: '2026-12-21T07:00:00.000Z',
          original_date: null,
        }),
      ],
    },
    {
      name: 'changes nothing the second time',
      args: { id: ID(0x02), rrule: 'FREQ=DAILY' },
      after: [],
    },
    { name: 'refuses a rule it cannot evaluate', args: { id: ID(0x02), rrule: 'FREQ=HOURLY' } },
  ],
  'occurrences.materialize': [
    givenWorkspace(0x10),
    event(0x10, 0x11),
    {
      name: 'an event occurrence gets its own row, with the series length',
      args: { series_id: ID(0x11), original_start: '2026-12-29T14:00:00.000Z' },
      after: [
        copied(0x10, {
          type: 'event',
          title: 'اجتماع الموردين',
          status: null,
          start_at: '2026-12-29T14:00:00.000Z',
          end_at: '2026-12-29T15:30:00.000Z',
          series_id: ID(0x11),
          original_start: '2026-12-29T14:00:00.000Z',
          original_date: null,
        }),
      ],
    },
    {
      name: 'changes nothing the second time',
      args: { series_id: ID(0x11), original_start: '2026-12-29T14:00:00.000Z' },
      after: [],
    },
    { name: 'refuses an occurrence without its key', args: { series_id: ID(0x11) } },
  ],
  'occurrences.override': [
    givenWorkspace(0x20),
    event(0x20, 0x21),
    {
      name: '«عدّي المرة دي»',
      args: {
        series_id: ID(0x21),
        original_start: '2026-12-29T14:00:00.000Z',
        patch: { cancelled: true },
      },
      after: [{ item_id: ID(0x21), original_start: '2026-12-29T14:00:00.000Z', cancelled: true }],
    },
    {
      name: 'moves an occurrence to Wednesday and renames it',
      args: {
        series_id: ID(0x21),
        original_start: '2027-01-05T14:00:00.000Z',
        patch: {
          new_start_at: '2027-01-06T14:00:00.000Z',
          new_end_at: '2027-01-06T15:00:00.000Z',
          fields: { title: 'اجتماع الموردين في المخزن' },
        },
      },
      after: [
        {
          item_id: ID(0x21),
          original_start: '2027-01-05T14:00:00.000Z',
          new_start_at: '2027-01-06T14:00:00.000Z',
          new_end_at: '2027-01-06T15:00:00.000Z',
          fields: { title: 'اجتماع الموردين في المخزن' },
        },
      ],
    },
    {
      name: 'refuses an empty patch',
      args: { series_id: ID(0x21), original_start: '2027-01-05T14:00:00.000Z', patch: {} },
    },
  ],
  'occurrences.updateOverride': [
    givenWorkspace(0x30),
    event(0x30, 0x31),
    {
      name: 'holds a skipped occurrence',
      given: 'item_occurrence_overrides',
      row: {
        id: ID(0x32),
        item_id: ID(0x31),
        original_start: '2026-12-29T14:00:00.000Z',
        cancelled: true,
      },
    },
    {
      name: 'removes the override: the occurrence is back',
      args: { id: ID(0x32), patch: { removed: true } },
      after: [{ deleted_at: moment }],
    },
    {
      name: 'applies it again, no longer skipped',
      args: { id: ID(0x32), patch: { removed: false, cancelled: false } },
      after: [{ cancelled: false, deleted_at: null }],
    },
    { name: 'refuses an empty patch', args: { id: ID(0x32), patch: {} } },
  ],
  'occurrences.reassign': [
    givenWorkspace(0x40),
    task(0x40, 0x41, { rrule: 'FREQ=DAILY' }),
    task(0x40, 0x42, { rrule: 'FREQ=DAILY', due_at: '2026-12-22T07:00:00.000Z' }),
    task(0x40, 0x43, {
      series_id: ID(0x41),
      original_start: '2026-12-21T07:00:00.000Z',
    }),
    {
      name: 'an occurrence goes to another series with the edit',
      args: { id: ID(0x43), series_id: ID(0x42), patch: { title: 'راجع المخزن' } },
      after: [{ series_id: ID(0x42), title: 'راجع المخزن' }],
    },
    {
      name: 'changes nothing the second time',
      args: { id: ID(0x43), series_id: ID(0x42) },
      after: [],
    },
  ],
  'items.splitSeries': [
    givenWorkspace(0x50),
    // Every Tuesday at 10:00, from 22 December 2026.
    task(0x50, 0x51, { rrule: 'FREQ=WEEKLY;BYDAY=TU', due_at: '2026-12-22T08:00:00.000Z' }),
    task(0x50, 0x52, {
      series_id: ID(0x51),
      original_start: '2026-12-29T08:00:00.000Z',
      due_at: '2026-12-29T08:00:00.000Z',
    }),
    {
      name: 'holds a skipped later occurrence',
      given: 'item_occurrence_overrides',
      row: {
        id: ID(0x53),
        item_id: ID(0x51),
        original_start: '2027-01-05T08:00:00.000Z',
        cancelled: true,
      },
    },
    {
      name: '«دي والجاية» from 29 December: a new series with the edit takes the later overrides and occurrences',
      args: {
        series_id: ID(0x51),
        from: '2026-12-29T08:00:00.000Z',
        new_series_id: ID(0x54),
        patch: { title: 'راجع المخزن' },
      },
      after: [
        { rrule: 'FREQ=WEEKLY;BYDAY=TU;UNTIL=20261228' },
        copied(0x50, {
          type: 'task',
          title: 'راجع المخزن',
          status: 'todo',
          rrule: 'FREQ=WEEKLY;BYDAY=TU',
          split_from_id: ID(0x51),
          due_at: '2026-12-29T08:00:00.000Z',
          due_precision: 'exact',
        }),
        {
          item_id: ID(0x54),
          original_start: '2027-01-05T08:00:00.000Z',
          cancelled: true,
          new_start_at: null,
          new_end_at: null,
          fields: {},
          materialized_item_id: null,
        },
        { deleted_at: moment },
        { series_id: ID(0x54), title: 'راجع المخزن' },
      ],
    },
    {
      name: 'refuses a new rule it cannot evaluate',
      args: {
        series_id: ID(0x54),
        from: '2026-12-29T08:00:00.000Z',
        new_series_id: ID(0x55),
        patch: { body: 'x', rrule: 'FREQ=MINUTELY' },
      },
    },
  ],
  'items.joinSeries': [
    givenWorkspace(0x60),
    // Split on 23 December: the earlier series ends on the 22nd, and the new one has made its first occurrence.
    task(0x60, 0x61, { rrule: 'FREQ=DAILY;UNTIL=20261222' }),
    task(0x60, 0x62, {
      title: 'راجع المخزن',
      rrule: 'FREQ=DAILY',
      due_at: '2026-12-23T07:00:00.000Z',
      split_from_id: ID(0x61),
    }),
    task(0x60, 0x63, {
      title: 'راجع المخزن',
      series_id: ID(0x62),
      original_start: '2026-12-23T07:00:00.000Z',
      due_at: '2026-12-23T07:00:00.000Z',
    }),
    {
      name: 'holds a skipped occurrence of the new series',
      given: 'item_occurrence_overrides',
      row: {
        id: ID(0x64),
        item_id: ID(0x62),
        original_start: '2026-12-25T07:00:00.000Z',
        cancelled: true,
      },
    },
    {
      name: 'the new series gives its occurrence and its override back to the earlier one, and is deleted',
      args: { id: ID(0x62) },
      after: [
        { series_id: ID(0x61), title: 'راجع الطلبات' },
        {
          item_id: ID(0x61),
          original_start: '2026-12-25T07:00:00.000Z',
          cancelled: true,
          new_start_at: null,
          new_end_at: null,
          fields: {},
          materialized_item_id: null,
        },
        { deleted_at: moment },
        { deleted_at: moment },
      ],
    },
    {
      name: 'changes nothing the second time',
      args: { id: ID(0x62) },
      after: [],
    },
    { name: 'refuses a series without its id', args: {} },
  ],
});
