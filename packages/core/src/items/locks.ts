// SPDX-License-Identifier: AGPL-3.0-only
// Which owner-locked fields of an item a change writes (02-architecture §3.4 rule 6, `item_field_locks`). A person beats
// a machine: the agent and the pipeline only suggest a locked field, so a writer that is not the owner asks before it
// changes one. The executor of the agent tools (E3 F3.2 Behavior 3, T3.2-03) reads the changes of a call through this.
import type { Change } from '../commands/define.js';
import type { Row } from '../commands/repo.js';

/** One field of one item, as `item_field_locks` names it. */
export interface ItemField {
  itemId: string;
  field: string;
}

/** The lock names of the columns whose lock name is not the column's own (`CONSTRAINED_FIELDS` says `workspace`). */
const FIELD_OF_COLUMN: Readonly<Record<string, string>> = Object.freeze({
  workspace_id: 'workspace',
});

/** Link tables whose rows are one field of their item. */
const FIELD_OF_LINK_TABLE: Readonly<Record<string, string>> = Object.freeze({
  item_tags: 'tags',
  item_people: 'people',
});

/**
 * The fields of items that a change writes. `row` is the changed row as it is now (after the change), for a link row
 * whose update names only the changed columns. A new item has no lock yet, so creating one writes none.
 */
export function itemFieldsOf(change: Change, row?: Row): ItemField[] {
  const { entity_type, entity_id, before, after } = change;
  if (entity_type === 'items') {
    if (before === null) return [];
    return Object.keys(after).map((column) => ({
      itemId: entity_id,
      field: FIELD_OF_COLUMN[column] ?? column,
    }));
  }
  const field = Object.hasOwn(FIELD_OF_LINK_TABLE, entity_type)
    ? FIELD_OF_LINK_TABLE[entity_type]
    : undefined;
  if (field === undefined) return [];
  const itemId = after['item_id'] ?? before?.['item_id'] ?? row?.['item_id'];
  return typeof itemId === 'string' ? [{ itemId, field }] : [];
}
