// SPDX-License-Identifier: AGPL-3.0-only
// What erasing a person removes of what Dawwen remembers about them (02-architecture §9.6(c) step 1, D-052, D-053;
// E3 F3.6). `person.erase` (T0.10-13) calls it inside its own transaction, under `dawwen_ops`, before it deletes the
// `people` row: every fact about the person or from content that the erasure purges, whatever its status or
// sensitivity, the person's aliases and their links to items, and the records of merges they took part in. Deleted rows leave devices with them (§2.13).
// The agent's handles of the person and of the purged items lose their ids (§9.4.1 rule (a)): the handle strings stay
// taken in their conversations, so no handle is ever given to another entity, but name nothing any more.
//
// Writes that race the erasure: a fact names its person through a foreign key that cascades (`memory_facts.person_id`),
// so one written meanwhile goes with the `people` row, and one written after fails. Aliases name their entity without
// a key, so the erasure first locks the person's row until it commits, and every writer of a person's aliases holds
// that row too and waits for the erasure, then finds no row: the command that changes the person (in its own
// transaction) and `learnAlias` (`FOR KEY SHARE`). A new writer of person aliases must do the same.
//
// This holds only when the job deletes the `people` row (and its `person_workspaces`, which the key needs gone first)
// in the same transaction as this step, so T0.10-13 must run the whole erasure in one transaction and grant
// `dawwen_ops` DELETE on `people` and `person_workspaces` (or run as a role that has it). It does not have it yet.
import { and, eq, inArray, or, type SQL, sql } from 'drizzle-orm';
import { assertUuid, type Transaction } from './database.js';
import { entity_aliases } from './schema/aliases.js';
import { agent_handles } from './schema/handles.js';
import { item_people } from './schema/items.js';
import { memory_facts } from './schema/memory.js';
import { people, person_merges } from './schema/people.js';

export interface PersonErasureScope {
  personId: string;
  /** Items that the erasure purges (`full` mode): the facts that came from them go too. */
  purgedItemIds?: readonly string[];
  /** Captures made only from the person's messages or mails (steps 2 and 3): the facts that came from them go too. */
  purgedCaptureIds?: readonly string[];
}

/** Rows per table: what the preview shows, and what the erasure deleted. */
export interface PersonMemoryCounts {
  memory_facts: number;
  entity_aliases: number;
  item_people: number;
  /** Records of merges that the person took part in (T4.4-07): they hold the aliases of the people of the merge. */
  person_merges: number;
  /** Handles of the agent that named the person or a purged item; emptied, not deleted. */
  agent_handles: number;
}

const among = (column: Parameters<typeof inArray>[0], ids: readonly string[] = []): SQL =>
  ids.length > 0 ? inArray(column, [...ids]) : sql`false`;

/** Soft-deleted rows included: a forgotten fact or a removed link still names the person until it is purged. */
function scopeOf({ personId, purgedItemIds, purgedCaptureIds }: PersonErasureScope) {
  for (const id of [personId, ...(purgedItemIds ?? []), ...(purgedCaptureIds ?? [])]) {
    assertUuid('id', id);
  }
  return {
    memory_facts: or(
      and(eq(memory_facts.subject_type, 'person'), eq(memory_facts.subject_id, personId)),
      among(memory_facts.source_item_id, purgedItemIds),
      among(memory_facts.source_capture_id, purgedCaptureIds),
    ),
    entity_aliases: and(
      eq(entity_aliases.entity_type, 'person'),
      eq(entity_aliases.entity_id, personId),
    ),
    item_people: eq(item_people.person_id, personId),
    person_merges: or(
      eq(person_merges.into_id, personId),
      sql`${personId}::uuid = ANY(${person_merges.person_ids})`,
    ),
    agent_handles: or(
      and(eq(agent_handles.entity_kind, 'person'), eq(agent_handles.entity_id, personId)),
      and(eq(agent_handles.entity_kind, 'item'), among(agent_handles.entity_id, purgedItemIds)),
    ),
  };
}

const count = async (tx: Transaction, table: string, where: SQL | undefined) => {
  const { rows } = await tx.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)} WHERE ${where}`,
  );
  return rows[0]?.n ?? 0;
};

/** The rows that `erasePersonMemory` would delete, for the preview of `person.erase`. */
export async function countPersonMemory(
  tx: Transaction,
  scope: PersonErasureScope,
): Promise<PersonMemoryCounts> {
  const where = scopeOf(scope);
  return {
    memory_facts: await count(tx, 'memory_facts', where.memory_facts),
    entity_aliases: await count(tx, 'entity_aliases', where.entity_aliases),
    item_people: await count(tx, 'item_people', where.item_people),
    person_merges: await count(tx, 'person_merges', where.person_merges),
    agent_handles: await count(tx, 'agent_handles', where.agent_handles),
  };
}

/**
 * Hard-deletes the person's facts, aliases and item links in the tenant of `tx`, holding the person's row until the
 * commit. Nothing here is undoable: the grace of `person.erase` comes before it (§9.6(c)).
 */
export async function erasePersonMemory(
  tx: Transaction,
  scope: PersonErasureScope,
): Promise<PersonMemoryCounts> {
  const where = scopeOf(scope);
  // Until the commit, no command changes the person and so writes their aliases (see the top of the file).
  await tx
    .select({ id: people.id })
    .from(people)
    .where(eq(people.id, scope.personId))
    .for('update');
  const facts = await tx.delete(memory_facts).where(where.memory_facts);
  const aliases = await tx.delete(entity_aliases).where(where.entity_aliases);
  const links = await tx.delete(item_people).where(where.item_people);
  // A merge of the person can no longer be undone once they are erased, and its record names them.
  const merges = await tx.delete(person_merges).where(where.person_merges);
  const handles = await tx
    .update(agent_handles)
    .set({ entity_id: null })
    .where(where.agent_handles);
  return {
    memory_facts: facts.rowCount ?? 0,
    entity_aliases: aliases.rowCount ?? 0,
    item_people: links.rowCount ?? 0,
    person_merges: merges.rowCount ?? 0,
    agent_handles: handles.rowCount ?? 0,
  };
}
