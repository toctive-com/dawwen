// SPDX-License-Identifier: AGPL-3.0-only
// The `ViewQuery` grammar (E4 F4.5 Behavior 1, T4.5-01): what it takes, its defaults, and what it refuses.
import { describe, expect, test } from 'vitest';
import {
  VIEW_IDS_MAX,
  VIEW_LIMIT_DEFAULT,
  VIEW_LIMIT_MAX,
  VIEW_POSTPONED_MAX,
  VIEW_SORT_MAX,
  VIEW_TEXT_MAX,
  viewQuerySchema,
} from './query.js';

const ID = '01900000-0000-7000-8000-000000000001';
const refused = (input: unknown) => expect(viewQuerySchema.safeParse(input).success).toBe(false);

describe('[T4.5-01] ViewQuery schema', () => {
  test('an empty query is the portfolio in manual order, ungrouped, bounded', () => {
    expect(viewQuerySchema.parse({})).toEqual({
      scope: { kind: 'portfolio' },
      filters: {},
      sort: [{ field: 'manual', dir: 'asc' }],
      group_by: 'none',
      limit: VIEW_LIMIT_DEFAULT,
    });
  });

  test('every filter of F4.5 Behavior 1 is in the grammar', () => {
    const query = viewQuerySchema.parse({
      scope: { kind: 'workspaces', ids: [ID] },
      filters: {
        type: ['task', 'follow_up'],
        status: ['waiting'],
        priority: [1, 2],
        project_id: [ID],
        group_id: [ID],
        tag_id: [ID],
        person_id: [ID],
        person_role: 'waiting_on',
        goal_id: [ID],
        due: { preset: 'overdue' },
        scheduled_for: { from: '2026-12-01', to: '2026-12-31' },
        energy: ['low'],
        filing_state: ['needs_review'],
        provenance: ['pipeline'],
        postponed_min: 2,
        has_subtasks: true,
        q: '  المورد  ',
      },
      sort: [{ field: 'priority' }, { field: 'due', dir: 'desc' }],
      group_by: 'due_bucket',
      limit: 10,
    });
    expect(query.filters.q).toBe('المورد');
    expect(query.sort).toEqual([
      { field: 'priority', dir: 'asc' },
      { field: 'due', dir: 'desc' },
    ]);
  });

  test('ranges: one end at least, in order; `null` means no day planned', () => {
    expect(viewQuerySchema.parse({ filters: { due: { from: '2026-12-01' } } }).filters.due).toEqual(
      { from: '2026-12-01' },
    );
    expect(viewQuerySchema.parse({ filters: { scheduled_for: null } }).filters.scheduled_for).toBe(
      null,
    );
    refused({ filters: { due: {} } });
    refused({ filters: { due: { from: '2026-12-02', to: '2026-12-01' } } });
    refused({ filters: { due: { from: '2026-02-30' } } });
    refused({ filters: { due: { preset: 'yesterday' } } });
    refused({ filters: { due: { preset: 'today', from: '2026-12-01' } } });
  });

  test('[security] names outside the grammar are refused, not passed on', () => {
    refused({ filters: { 'title; DROP TABLE items': 'x' } });
    refused({ filters: { deleted_at: null } });
    refused({ filters: { tenant_id: ID } });
    refused({ sort: [{ field: 'id; DROP TABLE items' }] });
    refused({ sort: [{ field: 'title' }] });
    refused({ sort: [{ field: 'due', dir: 'asc; --' }] });
    refused({ group_by: 'title' });
    refused({ scope: { kind: 'tenant', id: ID } });
    refused({ extra: true });
  });

  test('[security] values have their type: ids are UUIDs, enums their values, numbers in range', () => {
    refused({ scope: { kind: 'workspace', id: "' OR 1=1 --" } });
    refused({ filters: { project_id: ["x' OR '1'='1"] } });
    refused({ filters: { status: ["todo') OR ('1'='1"] } });
    refused({ filters: { priority: [0] } });
    refused({ filters: { priority: ['1'] } });
    refused({ filters: { postponed_min: 0 } });
    refused({ filters: { postponed_min: VIEW_POSTPONED_MAX + 1 } });
    refused({ filters: { postponed_min: 1.5 } });
    refused({ filters: { has_subtasks: 'yes' } });
  });

  test('[security] sizes are bounded: ids, text, sort keys and rows', () => {
    const ids = (n: number) =>
      Array.from({ length: n }, (_, i) => `01900000-0000-7000-8000-${String(i).padStart(12, '0')}`);
    expect(viewQuerySchema.safeParse({ filters: { tag_id: ids(VIEW_IDS_MAX) } }).success).toBe(
      true,
    );
    refused({ filters: { tag_id: ids(VIEW_IDS_MAX + 1) } });
    refused({ filters: { tag_id: [] } });
    refused({ scope: { kind: 'workspaces', ids: [] } });
    refused({ filters: { q: 'x'.repeat(VIEW_TEXT_MAX + 1) } });
    refused({ filters: { q: '   ' } });
    refused({ limit: VIEW_LIMIT_MAX + 1 });
    refused({ limit: 0 });
    refused({ limit: 10.5 });
    refused({
      sort: ['priority', 'due', 'created', 'updated', 'manual'].map((field) => ({ field })),
    });
    expect(VIEW_SORT_MAX).toBe(4);
    refused({ sort: [{ field: 'due' }, { field: 'due', dir: 'desc' }] });
  });

  test('[security] text with control characters or lone surrogates is refused', () => {
    refused({ filters: { q: 'a\u0000b' } });
    refused({ filters: { q: 'a\nb' } });
    refused({ filters: { q: 'a\u007fb' } });
    refused({ filters: { q: 'a\ud800b' } });
    refused({ filters: { q: 'a\udc00b' } });
    refused({ filters: { q: 'a\ud800' } });
    // A pair is one character, emoji included.
    expect(viewQuerySchema.parse({ filters: { q: 'تم 👍' } }).filters.q).toBe('تم 👍');
    expect(viewQuerySchema.parse({ filters: { q: "O'Neil 50% a_b" } }).filters.q).toBe(
      "O'Neil 50% a_b",
    );
  });
});
