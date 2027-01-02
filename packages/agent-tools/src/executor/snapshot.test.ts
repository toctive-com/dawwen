// SPDX-License-Identifier: AGPL-3.0-only
// What a confirmation card showed of the data, and the check an approve makes against it (E3 F3.4 Behavior 2, AC2,
// T3.4-02): a stale preview is any change of the content of a row the card shows.
import type { Change, Row } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { contentOf, entityRefsOf, snapshotOf } from './snapshot.js';

const item = (id: string, title: string): Change => ({
  entity_type: 'items',
  entity_id: id,
  before: { title },
  after: { title: 'بعد' },
});

describe('[F3.4] the rows a card shows', () => {
  test('are the rows that existed and that the call changes, once each, in order', () => {
    const created: Change = { entity_type: 'items', entity_id: 'n', before: null, after: {} };
    expect(entityRefsOf([item('b', 'x'), created, item('a', 'y'), item('b', 'z')])).toEqual([
      'items:a',
      'items:b',
    ]);
  });
});

describe('[F3.4-AC2] the fingerprint of the card', () => {
  const rows = new Map<string, Row>([
    ['items:a', { id: 'a', title: 'فاتورة', priority: 2, updated_at: '2027-01-02T09:00:00.000Z' }],
    ['items:b', { id: 'b', title: 'كهربا', priority: null, in_window: true }],
  ]);
  const reader =
    (changes: Readonly<Record<string, Row | undefined>> = {}) =>
    (table: string, id: string) =>
      Promise.resolve(
        `${table}:${id}` in changes ? changes[`${table}:${id}`] : rows.get(`${table}:${id}`),
      );
  const shown = () => snapshotOf(['items:b', 'items:a'], reader());

  test('is the same for the same rows, whatever the order they are named in', async () => {
    const first = await shown();
    expect(first.entityRefs).toEqual(['items:a', 'items:b']);
    expect(await snapshotOf(['items:a', 'items:b', 'items:a'], reader())).toEqual(first);
  });

  test.each([
    ['the field the call changes', { 'items:a': { id: 'a', title: 'غيّرتها', priority: 2 } }],
    ['another field of a shown row', { 'items:b': { id: 'b', title: 'كهربا', priority: 1 } }],
    ['a row that is gone', { 'items:a': undefined }],
  ])('changes when %s changed: the approve shows a new card', async (_name, changed) => {
    const { fingerprint } = await shown();
    const now = await snapshotOf(['items:a', 'items:b'], reader(changed));
    expect(now.fingerprint).not.toBe(fingerprint);
  });

  test('ignores what the server moves without a change of the row: window, write time, search index', async () => {
    const { fingerprint } = await shown();
    const moved = await snapshotOf(
      ['items:a', 'items:b'],
      reader({
        'items:a': {
          id: 'a',
          title: 'فاتورة',
          priority: 2,
          updated_at: '2027-01-02T10:00:00.000Z',
          search_norm: "'فاتور'",
        },
        'items:b': { id: 'b', title: 'كهربا', priority: null, in_window: false },
      }),
    );
    expect(moved.fingerprint).toBe(fingerprint);
  });

  test("ignores a person's last interaction, which the people.interaction job moves, and only on people", () => {
    const person = {
      id: 'p',
      display_name: 'حسن',
      last_interaction_at: '2027-01-02T09:00:00.000Z',
    };
    const moved = { ...person, last_interaction_at: '2027-01-02T11:00:00.000Z' };
    expect(contentOf('people', moved)).toBe(contentOf('people', person));
    expect(contentOf('people', { ...person, display_name: 'حسن علي' })).not.toBe(
      contentOf('people', person),
    );
    // Another table with a column of that name keeps it as content.
    expect(contentOf('items', moved)).not.toBe(contentOf('items', person));
  });

  test('a card of no existing rows (it only creates) has a fingerprint too, and never goes stale', async () => {
    const none = await snapshotOf([], reader());
    expect(none.entityRefs).toEqual([]);
    expect(none.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(await snapshotOf([], reader({ 'items:a': undefined }))).toEqual(none);
  });

  test('a gone row is not the same as an empty one', () => {
    expect(contentOf('items', undefined)).not.toBe(contentOf('items', {}));
  });
});
