// SPDX-License-Identifier: AGPL-3.0-only
// The server's keyword index (02-architecture §2.1 *Text search*, SPIKE-08): `items.search_norm`, a `tsvector` of the
// three keys of every word, built by `searchKeys` of core. SQL keeps no copy of the rules, so the index of the server and
// the `local_search` table of a device cannot drift.
import { searchKeys, type WordKeys } from '@dawwen/core';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { afterCommit, type CommitHook, type Transaction } from './database.js';
import { item_people, item_tags, items } from './schema/items.js';
import { search_dirty } from './schema/search.js';

/**
 * Limits of a `tsvector`: a lexeme of at most 2 KB, 256 positions per lexeme, 1 MB in all. Longer "words" are not words,
 * and the words of a very long body after the first `MAX_WORDS` or `MAX_INDEXED_CHARS`, or once the vector reaches
 * `MAX_VECTOR_BYTES`, are not indexed: an item is never refused for its index.
 */
const MAX_KEY_LENGTH = 100;
const MAX_POSITIONS = 256;
const MAX_WORDS = 10_000;
/**
 * Characters of all texts together that are read for keys, so a write costs a bounded time whatever the body (a tag
 * rename rewrites every item of the tag). 10,000 words of ordinary length fit.
 */
export const MAX_INDEXED_CHARS = 100_000;

/** The start of `text` within `budget` characters, cut after a whole word when it is longer. */
const prefix = (text: string, budget: number): string => {
  if (text.length <= budget) return text;
  const cut = text.slice(0, budget + 1);
  const space = cut.search(/\s\S*$/u);
  return space > 0 ? cut.slice(0, space) : cut.slice(0, budget);
};
/** Half of what Postgres allows, measured as it stores a vector: so the estimate below may be rough. */
export const MAX_VECTOR_BYTES = 512 * 1024;
/** Stored bytes of a lexeme beside its text: its entry (4), alignment (1) and count of positions (2). */
const LEXEME_BYTES = 7;
/** Stored bytes of one position. */
const POSITION_BYTES = 2;

/** A lexeme of a `tsvector` or `tsquery` literal: quoted, with its quotes and backslashes doubled or escaped. */
export const lexeme = (text: string): string =>
  `'${text.replaceAll('\\', '\\\\').replaceAll("'", "''")}'`;

/**
 * The `tsvector` literal of `texts`, one key per word and weight (SPIKE-08): the folded word (A), its light stem (B) and
 * its sound keys (C), each at the position of the word. Cast it with `::tsvector`, never `to_tsvector`, which would
 * change the keys by a configuration of Postgres.
 */
export function searchVector(texts: readonly string[]): string {
  const positions = new Map<string, string[]>();
  let bytes = 0;
  const add = (key: string, position: number, weight: 'A' | 'B' | 'C') => {
    if (key.length > MAX_KEY_LENGTH) return;
    const known = positions.get(key);
    const entry = `${position}${weight}`;
    if (!known) {
      const cost = Buffer.byteLength(key) + LEXEME_BYTES + POSITION_BYTES;
      if (bytes + cost > MAX_VECTOR_BYTES) return;
      bytes += cost;
      positions.set(key, [entry]);
    } else if (known.length < MAX_POSITIONS && bytes + POSITION_BYTES <= MAX_VECTOR_BYTES) {
      bytes += POSITION_BYTES;
      known.push(entry);
    }
  };
  let position = 0;
  let budget = MAX_INDEXED_CHARS;
  for (const text of texts) {
    const read = prefix(text, budget);
    budget -= read.length;
    for (const keys of searchKeys(read)) {
      if (position === MAX_WORDS) break;
      position += 1;
      add(keys.word, position, 'A');
      if (keys.stem !== keys.word) add(keys.stem, position, 'B');
      for (const sound of keys.sounds) {
        if (sound !== keys.word && sound !== keys.stem) add(sound, position, 'C');
      }
    }
  }
  return [...positions].map(([key, at]) => `${lexeme(key)}:${at.join(',')}`).join(' ');
}

/** The alternatives that find one word of a search: its folded word, its stem and its sound keys, without repeats. */
export const wordAlternatives = (keys: WordKeys): string[] => [
  ...new Set([keys.word, keys.stem, ...keys.sounds].filter((key) => key.length <= MAX_KEY_LENGTH)),
];

/**
 * The `tsquery` literal that finds `words` by any of their keys: all of them (`&`) or any (`|`). Empty without words.
 * Cast it with `::tsquery`.
 */
export function searchQuery(words: readonly WordKeys[], join: '&' | '|'): string {
  return words
    .map(wordAlternatives)
    .filter((alternatives) => alternatives.length > 0)
    .map((alternatives) => `(${alternatives.map(lexeme).join(' | ')})`)
    .join(` ${join} `);
}

/** What an item is found by (F3.5 Behavior 1): its title, body, the names of its live tags and of its live people. */
export interface ItemText {
  title: string;
  body: string;
  tags: readonly string[];
  people: readonly string[];
}

/**
 * The `search_norm` literal of an item. The title comes first, so its words have the lowest positions, then the names
 * of tags and people, which are short: a long body, read last, never pushes them out of `MAX_INDEXED_CHARS`.
 */
export const itemSearchVector = ({
  title,
  body,
  tags: tagNames,
  people: names,
}: ItemText): string => searchVector([title, ...tagNames, ...names, body]);

/**
 * Items of its own commit that a `withTenant` rewrites before it returns, each in a short transaction of its own, so a
 * request waits for at most this many. Edits of one item, a capture or a project's move of a few dozen items stay under
 * it and are found by their new words once the request returns. A tag or person rename on more items leaves the rest
 * marked: each later commit in the tenant rewrites `SWEEP` of them, oldest first, and the worker's `search.dirty_sweep`
 * (`sweepSearchDirty` in search-sweep.ts) takes them on every minute between requests.
 */
export const MAX_REFRESH = 50;
/** Items left marked, by a crash or by `MAX_REFRESH`, that a commit rewrites besides its own, oldest first. */
export const SWEEP = 10;

/**
 * After a commit that marked items: rewrites the index of up to `MAX_REFRESH` of them and of up to `SWEEP` items left
 * marked before, each in a transaction of its own. The others, and any whose rewrite fails, keep their mark for a later
 * rewrite in the tenant.
 */
const rewriteMarked: CommitHook<Set<string>> = {
  create: () => new Set(),
  run: async (marked, inTenant, onError) => {
    const own = [...marked].slice(0, MAX_REFRESH);
    const ids = new Set(own);
    try {
      // The oldest marks may be of this commit: read enough to find `SWEEP` others.
      const oldest = await inTenant((tx) => markedInTenant(tx, SWEEP + own.length));
      for (const id of oldest.filter((id) => !ids.has(id)).slice(0, SWEEP)) ids.add(id);
    } catch (error) {
      onError(error instanceof Error ? error : new Error(String(error)));
    }
    for (const id of ids) {
      try {
        await inTenant((tx) => refreshItemSearch(tx, [id]));
      } catch (error) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
  },
};

/**
 * Marks items whose index a write changes (`search_dirty`). It runs in the transaction of the write and locks no item:
 * `withTenant` rewrites their index after the commit, in a transaction of its own per item (`refreshItemSearch`), so
 * the index never adds a lock to a command, whatever order its locks take. Until then a search finds the item by its
 * words before the write: for milliseconds, or until a later rewrite for an item past `MAX_REFRESH`.
 */
export async function markSearchDirty(
  tx: Transaction,
  tenantId: string,
  ids: readonly string[],
): Promise<void> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return;
  await tx.insert(search_dirty).values(unique.map((item_id) => ({ tenant_id: tenantId, item_id })));
  // Outside `withTenant`, as in the seed, the mark waits for the next rewrite in the tenant.
  const marked = afterCommit(rewriteMarked);
  for (const id of unique) marked?.add(id);
}

/**
 * The items of the tenant with a mark, such as one a crash left between a commit and its rewrite, oldest first. The
 * rewrite after a commit and the worker's sweep (`sweepSearchDirty`) read them here.
 */
export async function markedInTenant(tx: Transaction, limit: number): Promise<string[]> {
  const rows = await tx
    .select({ id: search_dirty.item_id })
    .from(search_dirty)
    .groupBy(search_dirty.item_id)
    // The oldest marks first, so none waits behind newer ones for ever.
    .orderBy(sql`min(${search_dirty.created_at})`)
    .limit(limit);
  return rows.map((row) => row.id);
}

/**
 * Writes `search_norm` of the given items from what they say now, and takes their marks away. Rows whose index is
 * already right are left alone, so their `updated_at` stays and devices get nothing again. After a commit it runs for
 * one item per transaction, which then holds that item's lock alone and cannot wait in a cycle; the seed runs it for
 * many.
 */
export async function refreshItemSearch(tx: Transaction, ids: readonly string[]): Promise<void> {
  const unique = [...new Set(ids)].sort();
  if (unique.length === 0) return;
  // Lock first, in the order of the ids, then read in new statements: under READ COMMITTED they see what a concurrent
  // writer of the same item committed while this one waited, so the last rewrite never writes from a stale read.
  await tx
    .select({ id: items.id })
    .from(items)
    .where(inArray(items.id, unique))
    .orderBy(items.id)
    .for('update');
  // The marks read before the texts: a mark committed later stays for the rewrite of its own write.
  const marks = await tx
    .select({ id: search_dirty.id })
    .from(search_dirty)
    .where(inArray(search_dirty.item_id, unique));
  const rows = await tx
    .select({
      id: items.id,
      title: items.title,
      body: items.body,
      // Raw names: inside a subquery Drizzle leaves a column without its table, which is ambiguous here.
      tags: sql<string[]>`coalesce((
        SELECT array_agg(t.name ORDER BY t.name)
        FROM item_tags l JOIN tags t ON t.tenant_id = l.tenant_id AND t.id = l.tag_id
        WHERE l.tenant_id = items.tenant_id AND l.item_id = items.id
          AND l.deleted_at IS NULL AND t.deleted_at IS NULL
      ), '{}')`,
      people: sql<string[]>`coalesce((
        SELECT array_agg(concat_ws(' ', p.display_name, p.name_alt) ORDER BY p.display_name)
        FROM item_people l JOIN people p ON p.tenant_id = l.tenant_id AND p.id = l.person_id
        WHERE l.tenant_id = items.tenant_id AND l.item_id = items.id
          AND l.deleted_at IS NULL AND p.deleted_at IS NULL
      ), '{}')`,
    })
    .from(items)
    .where(inArray(items.id, unique));
  for (const row of rows) {
    const vector = itemSearchVector(row);
    await tx
      .update(items)
      .set({ search_norm: sql`${vector}::tsvector` })
      .where(
        and(eq(items.id, row.id), sql`${items.search_norm} IS DISTINCT FROM ${vector}::tsvector`),
      );
  }
  if (marks.length > 0) {
    await tx.delete(search_dirty).where(
      inArray(
        search_dirty.id,
        marks.map((mark) => mark.id),
      ),
    );
  }
}

/** The live items that carry a tag, or name a person: their index holds its name. */
export async function itemsWith(
  tx: Transaction,
  link: 'tag' | 'person',
  id: string,
): Promise<string[]> {
  const rows =
    link === 'tag'
      ? await tx
          .select({ id: item_tags.item_id })
          .from(item_tags)
          .where(and(eq(item_tags.tag_id, id), isNull(item_tags.deleted_at)))
      : await tx
          .select({ id: item_people.item_id })
          .from(item_people)
          .where(and(eq(item_people.person_id, id), isNull(item_people.deleted_at)));
  return rows.map((row) => row.id);
}
