// SPDX-License-Identifier: AGPL-3.0-only
// The tree of subtasks under an item (F4.2 Behavior 6, T4.2-05), for the commands that change it as a whole. Apart from
// subtasks.ts so that the item commands can use it without importing the subtask commands.
import type { CommandContext } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Json, Row } from '../commands/repo.js';
import { ITEM_DEPTH_MAX } from '../items.js';

export const idOf = (value: Json | undefined): string | null =>
  typeof value === 'string' ? value : null;

/**
 * Locks `id` and its live subtasks at every depth, in the order of their ids, reading the tree again after each round
 * until no new subtask shows up. A later round locks only ids above the highest one it holds; a subtask of a lower id,
 * put under the tree by a command that finished in between, is refused with `E_NOT_FOUND` rather than locked out of
 * order. Returns the rows under their locks, the item first.
 */
export async function lockTree(context: CommandContext, id: string): Promise<Row[]> {
  const locked = new Map<string, Row | undefined>();
  let highest = '';
  for (;;) {
    const tree = [id, ...(await liveDescendants(context, id))];
    const fresh = tree.filter((one) => !locked.has(one)).sort();
    if (fresh.length === 0) {
      return tree.flatMap((one) => {
        const row = locked.get(one);
        return row ? [row] : [];
      });
    }
    for (const one of fresh) {
      if (one <= highest) throw new CommandError('E_NOT_FOUND', ['id']);
      locked.set(one, await context.lock('items', one));
      highest = one;
    }
  }
}

/** The ids of the live items under `id`, level by level. */
export async function liveDescendants(context: CommandContext, id: string): Promise<string[]> {
  const found: string[] = [];
  let level = [id];
  const seen = new Set(level);
  // A tree is at most `ITEM_DEPTH_MAX` levels deep; the bound keeps rows written outside the commands from looping.
  for (let depth = 0; depth <= ITEM_DEPTH_MAX && level.length > 0; depth += 1) {
    const next: string[] = [];
    for (const one of level) {
      for (const child of await context.find('items', { parent_item_id: one, deleted_at: null })) {
        const childId = child['id'] as string;
        if (!seen.has(childId)) {
          seen.add(childId);
          next.push(childId);
        }
      }
    }
    found.push(...next);
    level = next;
  }
  return found;
}
