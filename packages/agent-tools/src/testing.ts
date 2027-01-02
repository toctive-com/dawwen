// SPDX-License-Identifier: AGPL-3.0-only
// For tests only (`@dawwen/agent-tools/testing`): a handle map held in memory. The server always uses `agent_handles`
// (`agentHandleMap`, E3 F3.2 Behavior 3a), which the executor picks when `TurnContext.handles` is left out; this entry is
// apart from the main one so a runner cannot pass the memory map by mistake.
import { handleAt, type HandleKind } from '@dawwen/core';
import { entityKeyOf, type IssuedHandle } from '@dawwen/db';
import type { HandleMap } from './executor/handles.js';

/** A map held in memory, for tests: one conversation of one process. One handle at a time is enough there. */
export interface MemoryHandleMap extends HandleMap {
  /** The id of a handle issued for an entity of this kind, or undefined. */
  resolve: (kind: HandleKind, handle: string) => Promise<string | undefined>;
  /** The handle of an entity, issued now if it has none. */
  issue: (kind: HandleKind, id: string, options?: { tainted: boolean }) => Promise<string>;
}

export function memoryHandleMap(): MemoryHandleMap {
  const byHandle = new Map<string, IssuedHandle>();
  const byEntity = new Map<string, string>();
  const counts = new Map<HandleKind, number>();
  const issueOne = (kind: HandleKind, id: string, tainted: boolean): string => {
    const key = entityKeyOf({ kind, id });
    let handle = byEntity.get(key);
    if (handle === undefined) {
      const next = (counts.get(kind) ?? 0) + 1;
      counts.set(kind, next);
      handle = handleAt(kind, next);
      byEntity.set(key, handle);
      byHandle.set(handle, { kind, id, tainted });
    }
    return handle;
  };
  return {
    lookup: (_tx, handles) =>
      Promise.resolve(
        new Map(
          handles.flatMap((handle) => {
            const issued = byHandle.get(handle);
            return issued ? [[handle, issued] as const] : [];
          }),
        ),
      ),
    issueAll: (_tx, entities, { tainted }) =>
      Promise.resolve(
        new Map(
          entities.map((entity) => [
            entityKeyOf(entity),
            issueOne(entity.kind, entity.id, tainted),
          ]),
        ),
      ),
    resolve: (kind, handle) => {
      const issued = byHandle.get(handle);
      return Promise.resolve(issued?.kind === kind ? (issued.id ?? undefined) : undefined);
    },
    issue: (kind, id, options) => Promise.resolve(issueOne(kind, id, options?.tainted ?? false)),
  };
}
