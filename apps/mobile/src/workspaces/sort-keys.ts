// SPDX-License-Identifier: AGPL-3.0-only
// Writes the keys that `moveSortKeys` or `appendSortKey` of core chose: usually one, all of them when the list had to be
// rebalanced. Each is its own `workspace.reorder`, so another device's edits of other fields survive (§3.4 rule 2).
import { reorderWorkspace, type SortKeyChange } from '@dawwen/core';
import type { useSyncClient } from '@dawwen/sync/client';

type Client = NonNullable<ReturnType<typeof useSyncClient>>;

export async function writeSortKeys(
  client: Client,
  changes: readonly SortKeyChange[],
): Promise<void> {
  for (const { id, sort_key } of changes) await client.write(reorderWorkspace, { id, sort_key });
}
