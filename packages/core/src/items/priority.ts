// SPDX-License-Identifier: AGPL-3.0-only
// The priority of an item (E4 F4.2 Behavior 4): 1 to 4, stored as it is said and extracted (`ExtractResult` v2, 03-ai
// §5.3), with no mapping layer. NULL is unset. The labels are `items.priority_<n>` of packages/i18n.
import type { ItemPriority } from '../enums.js';

/** From the most to the least important: 1 "عاجل جداً / Urgent", 2 "مهم / High", 3 "عادي / Normal", 4 "منخفض / Low". */
export const ITEM_PRIORITIES = [1, 2, 3, 4] as const satisfies readonly ItemPriority[];

/** For sorting: the most important first, and an item without a priority after 4. */
export function comparePriority(a: ItemPriority | null, b: ItemPriority | null): number {
  return (a ?? ITEM_PRIORITIES.length + 1) - (b ?? ITEM_PRIORITIES.length + 1);
}
