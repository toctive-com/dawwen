// SPDX-License-Identifier: AGPL-3.0-only
// What a confirmation card showed of the data (E3 F3.4 Behavior 2, AC2, T3.4-02): the rows that existed before the call
// and that it changes, and a fingerprint of their content. On approve, the executor reads the same rows again; if one
// changed since the card ("حصل تغيير من ساعتها — دي النسخة الجديدة"), it shows a new card instead of writing over the
// change.
import { type Change, entityRefOf, type Row } from '@dawwen/core';
import { createHash } from 'node:crypto';
import { stableJson } from './keys.js';

/** The card's view of the data: `entity_type:entity_id` of each row, in order, and the fingerprint of their content. */
export interface PreviewSnapshot {
  entityRefs: readonly string[];
  fingerprint: string;
}

/**
 * Columns the server moves without anyone changing the row: the sync window, the time of the last write (a timestamp
 * of millisecond precision could also hide a change made in the same millisecond) and the search index, which is
 * rewritten after the commit. The content itself says whether the row changed.
 */
const NOT_CONTENT: ReadonlySet<string> = new Set(['in_window', 'updated_at', 'search_norm']);

/** The rows that existed before the call and that it changes. A row the call creates has nothing to go stale. */
export function entityRefsOf(changes: readonly Change[]): string[] {
  const refs = changes
    .filter(({ before }) => before !== null)
    .map(({ entity_type, entity_id }) => entityRefOf(entity_type, entity_id));
  return [...new Set(refs)].sort();
}

/** The content of one row, or `∅` when it is gone (deleted, or never there for this tenant). */
export function contentOf(row: Row | undefined): string {
  if (row === undefined) return '∅';
  return stableJson(
    Object.fromEntries(Object.entries(row).filter(([key]) => !NOT_CONTENT.has(key))),
  );
}

const splitRef = (ref: string): [string, string] => {
  const at = ref.indexOf(':');
  return [ref.slice(0, at), ref.slice(at + 1)];
};

/** Reads the rows of `entityRefs` as they are now and fingerprints their content. */
export async function snapshotOf(
  entityRefs: readonly string[],
  read: (table: string, id: string) => Promise<Row | undefined>,
): Promise<PreviewSnapshot> {
  const refs = [...new Set(entityRefs)].sort();
  const hash = createHash('sha256');
  for (const ref of refs) {
    const [table, id] = splitRef(ref);
    hash.update(stableJson([ref, contentOf(await read(table, id))]));
  }
  return { entityRefs: refs, fingerprint: hash.digest('hex') };
}
