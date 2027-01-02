// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { itemFieldsOf } from './locks.js';

const item = '01900000-0000-7000-8000-000000000001';
const link = '01900000-0000-7000-8000-000000000002';

describe('[F3.2] the owner-locked fields a change writes', () => {
  test('an item update writes its changed columns, the workspace under its lock name', () => {
    expect(
      itemFieldsOf({
        entity_type: 'items',
        entity_id: item,
        before: { priority: 2, workspace_id: 'a' },
        after: { priority: 1, workspace_id: 'b' },
      }),
    ).toEqual([
      { itemId: item, field: 'priority' },
      { itemId: item, field: 'workspace' },
    ]);
  });

  test('a new item has no lock to write', () => {
    expect(
      itemFieldsOf({ entity_type: 'items', entity_id: item, before: null, after: { title: 'x' } }),
    ).toEqual([]);
  });

  test('a tag or a person linked or unlinked writes the tags or the people of its item', () => {
    expect(
      itemFieldsOf({
        entity_type: 'item_tags',
        entity_id: link,
        before: null,
        after: { item_id: item, tag_id: 't' },
      }),
    ).toEqual([{ itemId: item, field: 'tags' }]);
    // An unlink names only `deleted_at`: the item comes from the row.
    expect(
      itemFieldsOf(
        {
          entity_type: 'item_people',
          entity_id: link,
          before: { deleted_at: null },
          after: { deleted_at: '2027-01-01T00:00:00.000Z' },
        },
        { id: link, item_id: item },
      ),
    ).toEqual([{ itemId: item, field: 'people' }]);
  });

  test('other tables write no field of an item', () => {
    expect(
      itemFieldsOf({
        entity_type: 'projects',
        entity_id: link,
        before: null,
        after: { name: 'x' },
      }),
    ).toEqual([]);
  });
});
