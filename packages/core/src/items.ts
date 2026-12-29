// SPDX-License-Identifier: AGPL-3.0-only
// What an item and its place may hold (02-architecture §2.3, §2.4, E4 F4.2). The database checks the same limits
// (packages/db items.ts); a device has no constraints and checks these through DEVICE_ROWS (§3.4.2).
import { z } from 'zod';
import type { ItemType } from './enums.js';

/** `project_groups.name`, `projects.name` and `tags.name`, in characters: as long as a workspace name. */
export const PLACE_NAME_MAX = 60;
/** `items.title`, in characters. The body holds the rest. */
export const ITEM_TITLE_MAX = 500;
/** Subtasks nest at most this deep under a top item (F4.2 Behavior 6). Commands keep it (T4.2-05). */
export const ITEM_DEPTH_MAX = 3;

/** The types that have a status (F4.2 Behavior 3). Every other type has none. */
export const ITEM_TYPES_WITH_STATUS = ['task', 'follow_up'] as const satisfies readonly ItemType[];

export const hasStatus = (type: ItemType): boolean =>
  (ITEM_TYPES_WITH_STATUS as readonly ItemType[]).includes(type);

/** The dominant language of an item's content. */
export const itemLangSchema = z.enum(['ar-EG', 'en', 'mixed']);

/** The free-text fields that can derive from external text (`items.tainted_fields`, §9.3 rule 2a). */
export const taintableFieldSchema = z.enum(['title', 'body']);
