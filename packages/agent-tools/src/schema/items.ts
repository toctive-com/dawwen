// SPDX-License-Identifier: AGPL-3.0-only
// The item tools that F4.2 owns, client half (E3 F3.2 Behavior 2 row `items.set_status`, E4 F4.2 Behavior 3, T4.2-11):
// any transition of the status machine. A priority is changed with `items.update {priority}` (F3.2, T3.2-04); there is
// no `items.set_priority`.
import { itemStatusSchema } from '@dawwen/core';
import { z } from 'zod';
import { defineToolSchema } from './define.js';
import { handleOf } from './handle.js';
import { bulkAbove, distinctCount } from './risk.js';

/** The most items one status call changes. More than `BULK_THRESHOLD` of them is bulk. */
export const STATUS_ITEMS_MAX = 50;

export const setItemStatusSchema = defineToolSchema({
  name: 'items.set_status',
  description:
    'Set the status of tasks and follow-ups: inbox (unfiled), todo, in_progress, waiting, done, cancelled or ' +
    'someday. A status the item cannot go to is refused. e.g. «خلّي تاسك المورد شغال فيها»',
  input: z.strictObject({
    item_ids: z.array(handleOf('item')).min(1).max(STATUS_ITEMS_MAX),
    status: itemStatusSchema,
  }),
  tier: 'write',
  risk: ({ item_ids }) => bulkAbove(distinctCount(item_ids)),
  // The label of the chips (MSA, D-061): «مش متصنّف / Unfiled» for `inbox`, never "Inbox" (F4.2 Behavior 3).
  describe: ({ item_ids, status }, { t }) =>
    t('tools.items.set_status', {
      count: distinctCount(item_ids),
      status: t(`items.status_${status}`),
    }),
  scope: 'workspace',
  owner: 'F4.2',
  milestone: 'M2',
});

export const ITEM_TOOL_SCHEMAS = [setItemStatusSchema] as const;
