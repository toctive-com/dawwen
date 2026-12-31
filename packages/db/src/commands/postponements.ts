// SPDX-License-Identifier: AGPL-3.0-only
// The caches of F5.4 on `items` (02-architecture §2.4): `postponed_count` and `last_postponed_at` are counted from the
// live `item_postponements` rows, by the server only, in the transaction of the command that changed a row. No device
// writes them (F4.5-AC10, F5.4-AC9): a device counts its own rows.
import type { Change, Row } from '@dawwen/core';
import { and, count, eq, isNull, max } from 'drizzle-orm';
import type { Transaction } from '../database.js';
import { item_postponements, items } from '../schema/index.js';

/**
 * Recounts the caches of each item whose postponements the command inserted or tombstoned. The command holds the item
 * already (`items.postpone` and `items.removePostponement` lock it first), so the order of the locks stays.
 */
export async function refreshPostponedCounts(
  tx: Transaction,
  changes: readonly Change[],
  get: (table: string, id: string) => Promise<Row | undefined>,
  tenantId: string,
): Promise<void> {
  const itemIds = new Set<string>();
  for (const { entity_type, entity_id, after } of changes) {
    if (entity_type !== 'item_postponements') continue;
    // A tombstone names only `deleted_at`: the row has the item.
    const itemId = after['item_id'] ?? (await get(entity_type, entity_id))?.['item_id'];
    if (typeof itemId === 'string') itemIds.add(itemId);
  }
  for (const itemId of itemIds) {
    const live = and(
      eq(item_postponements.tenant_id, tenantId),
      eq(item_postponements.item_id, itemId),
      isNull(item_postponements.deleted_at),
    );
    const [counted] = await tx
      .select({ total: count(), last: max(item_postponements.at) })
      .from(item_postponements)
      .where(live);
    await tx
      .update(items)
      .set({ postponed_count: counted?.total ?? 0, last_postponed_at: counted?.last ?? null })
      .where(and(eq(items.tenant_id, tenantId), eq(items.id, itemId)));
  }
}
