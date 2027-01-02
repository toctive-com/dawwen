// SPDX-License-Identifier: AGPL-3.0-only
// The item tools that F4.2 owns, server half (E3 F3.2 Behavior 2, E4 F4.2 Behavior 3, T4.2-11): `items.set_status`
// runs `items.setStatus` of the status chip once per item, all in one action group that one undo reverts. The command
// checks the transition (`E_STATUS_TRANSITION`, F4.2-AC2), so a refused one changes none of the items.
import { setStatus } from '@dawwen/core';
import { defineTool } from './define.js';
import { entityRef } from './executor/handles.js';
import { setItemStatusSchema } from './schema/items.js';

export const setItemStatusTool = defineTool(setItemStatusSchema, {
  command: setStatus,
  args: ({ item_ids, status }) => [...new Set(item_ids)].map((id) => ({ id, status })),
  project: ({ changes }, { item_ids, status }) => {
    const changed = new Set(
      changes
        .filter(({ entity_type, after }) => entity_type === 'items' && 'status' in after)
        .map(({ entity_id }) => entity_id),
    );
    return {
      status,
      changed: [...new Set(item_ids)]
        .filter((id) => changed.has(id))
        .map((id) => entityRef('item', id)),
      // Already in that status: nothing to do for them.
      unchanged: [...new Set(item_ids)]
        .filter((id) => !changed.has(id))
        .map((id) => entityRef('item', id)),
    };
  },
});

export const ITEM_TOOLS = [setItemStatusTool] as const;
