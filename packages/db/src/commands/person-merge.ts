// SPDX-License-Identifier: AGPL-3.0-only
// The server part of a merge of people (E4 F4.4 Behavior 6, T4.4-07). `people.merge` of core writes what a device
// holds; what only the server holds is fixed up here, in the same transaction, after the aliases that follow from the
// command's changes (`deriveAliases`): the aliases of the people that went route to the person that stays, whose own
// names all keep routing (a union, not a rename), and the person that stays gets the latest `last_interaction_at`.
// The state before is kept in `person_merges`, so that the undo (`people.unmerge`) gives back every alias row as it
// was, with its id, and the redo (`people.remerge`) merges again. A server-only table that comes later and names a
// person (`whatsapp_messages.person_id` of F9.4) is re-pointed here and kept in the record the same way; `delegations`
// and `meeting_people` sync to devices and are re-pointed by the command. `memory_facts` (F3.6) is written by the server
// only (devices read a projection), so its facts about the people that went move here, and back with the undo.
import {
  type Change,
  CommandError,
  mergePeople,
  parseArgs,
  remergePerson,
  restorePerson,
  type Row,
  type Session,
  unmergePerson,
} from '@dawwen/core';
import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { Transaction } from '../database.js';
import {
  entity_aliases,
  memory_facts,
  people,
  person_merges,
  workspaces,
} from '../schema/index.js';

/**
 * Every table that names a person, and who re-points it in a merge: `command` (`people.merge` of core, for what devices
 * hold), `fixup` (here), or `record` (this file's own record). `person-merge.test.ts` fails for a table with a foreign
 * key to `people` or a `person_id` column that is not listed, so a new one cannot miss the merge.
 */
export const PERSON_REFERENCES: Readonly<Record<string, 'command' | 'fixup' | 'record'>> = {
  item_people: 'command',
  person_workspaces: 'command',
  entity_aliases: 'fixup',
  memory_facts: 'fixup',
  people: 'fixup',
  person_merges: 'record',
};

export interface FixupContext {
  tx: Transaction;
  session: Session;
  now: Date;
  newId: () => string;
  /** The command's arguments as given (the command accepted them). */
  args: unknown;
  commandId: string | undefined;
}

/** Runs after the aliases of the command's changes are derived. */
export type Fixup = () => Promise<void>;

type AliasRow = typeof entity_aliases.$inferSelect;

/** Moments as text, as in every row of a command (§3.4.2): the record is JSON. */
const toRow = (row: AliasRow): Row =>
  Object.fromEntries(
    Object.entries(row).map(([name, value]) => [
      name,
      value instanceof Date ? value.toISOString() : (value as Row[string]),
    ]),
  );

const text = (value: Row[string] | undefined): string => (typeof value === 'string' ? value : '');

const moment = (value: Row[string] | undefined): Date | null =>
  typeof value === 'string' ? new Date(value) : null;

/** An alias row of the record, as Drizzle writes it. */
function fromRow(row: Row): AliasRow {
  return {
    id: text(row['id']),
    tenant_id: text(row['tenant_id']),
    workspace_id: typeof row['workspace_id'] === 'string' ? row['workspace_id'] : null,
    entity_type: row['entity_type'] as AliasRow['entity_type'],
    entity_id: text(row['entity_id']),
    alias: text(row['alias']),
    alias_norm: text(row['alias_norm']),
    script: row['script'] as AliasRow['script'],
    weight: Number(row['weight']),
    source: row['source'] as AliasRow['source'],
    provenance: row['provenance'] as AliasRow['provenance'],
    confirmed_at: moment(row['confirmed_at']),
    last_hit_at: moment(row['last_hit_at']),
    expires_at: moment(row['expires_at']),
    created_at: moment(row['created_at']) ?? new Date(0),
    updated_at: moment(row['updated_at']) ?? new Date(0),
  };
}

/** The aliases of people, locked, in the order of their ids. */
async function aliasesOf(tx: Transaction, ids: readonly string[]): Promise<AliasRow[]> {
  return tx
    .select()
    .from(entity_aliases)
    .where(
      and(eq(entity_aliases.entity_type, 'person'), inArray(entity_aliases.entity_id, [...ids])),
    )
    .orderBy(entity_aliases.id)
    .for('update');
}

const routes = (row: AliasRow, now: Date) => row.expires_at === null || row.expires_at > now;

/** The later end of two, where no end is the latest. */
const laterEnd = (a: Date | null, b: Date | null) =>
  a === null || b === null ? null : a > b ? a : b;

const sameMoment = (a: Date | null, b: Date | null) =>
  (a?.getTime() ?? null) === (b?.getTime() ?? null);

/** How much a source counts when two rows of one spelling meet: the owner's word, then a correction, then a guess. */
const RANK: Readonly<Record<AliasRow['source'], number>> = { user: 3, correction: 2, pipeline: 1 };

/**
 * What a row of the person that stays takes from a row of the same spelling of a person that goes: the later end, the
 * stronger weight and source, the owner's provenance and a confirmation, whichever of the two has them.
 */
function strengthened(kept: AliasRow, other: AliasRow): Partial<AliasRow> {
  const patch: Partial<AliasRow> = {};
  const end = laterEnd(kept.expires_at, other.expires_at);
  if (!sameMoment(end, kept.expires_at)) patch.expires_at = end;
  if (other.weight > kept.weight) patch.weight = other.weight;
  if (RANK[other.source] > RANK[kept.source]) patch.source = other.source;
  if (other.provenance === 'owner' && kept.provenance !== 'owner') patch.provenance = 'owner';
  if (kept.confirmed_at === null && other.confirmed_at !== null) {
    patch.confirmed_at = other.confirmed_at;
  }
  return patch;
}

/** The `last_interaction_at` and `deleted_at` of people, by id. */
async function peopleRows(tx: Transaction, ids: readonly string[]) {
  const rows = await tx
    .select({ id: people.id, at: people.last_interaction_at, deleted_at: people.deleted_at })
    .from(people)
    .where(inArray(people.id, [...ids]));
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * Reads the aliases of `into` and `merged` before the aliases of the command are derived, and returns what moves them
 * after: the routing aliases of `merged` go to `into` (or strengthen its row of the same spelling), the names of `into`
 * that the command's new name ended route again, and the record of it all is written.
 */
async function prepareMerge(
  context: FixupContext,
  into: string,
  merged: readonly string[],
): Promise<Fixup> {
  const { tx, session, now } = context;
  const everyone = [into, ...merged];
  const before = await aliasesOf(tx, everyone);
  return async () => {
    const current = new Map((await aliasesOf(tx, everyone)).map((row) => [row.id, row]));
    const update = async (id: string, patch: Partial<AliasRow>) => {
      if (Object.keys(patch).length === 0) return;
      await tx.update(entity_aliases).set(patch).where(eq(entity_aliases.id, id));
      const row = current.get(id);
      if (row) current.set(id, { ...row, ...patch });
    };
    // A union: a name of the person that stays keeps routing when the merge gives them another one.
    for (const old of before.filter((row) => row.entity_id === into && routes(row, now))) {
      const row = current.get(old.id);
      if (row && !sameMoment(row.expires_at, old.expires_at)) {
        await update(old.id, { expires_at: old.expires_at });
      }
    }
    const kept = new Map(
      [...current.values()]
        .filter((row) => row.entity_id === into)
        .map((row) => [row.alias_norm, row.id]),
    );
    // The people that went in the order of their ids, and their aliases in the order of theirs: the first of one
    // spelling moves, a later one strengthens it.
    for (const personId of [...merged].sort()) {
      for (const old of before.filter((row) => row.entity_id === personId && routes(row, now))) {
        const same = kept.get(old.alias_norm);
        const row = same === undefined ? undefined : current.get(same);
        if (row) {
          await update(row.id, strengthened(row, old));
        } else {
          // Its end as it was before the delete of the person ended it.
          await update(old.id, { entity_id: into, expires_at: old.expires_at });
          kept.set(old.alias_norm, old.id);
        }
      }
    }

    const interactions = await peopleRows(tx, everyone);
    const last = [...interactions.values()]
      .map((row) => row.at)
      .filter((at): at is Date => at !== null)
      .reduce<Date | null>((latest, at) => (latest === null || at > latest ? at : latest), null);
    const had = interactions.get(into)?.at ?? null;
    if (!sameMoment(last, had)) {
      await tx.update(people).set({ last_interaction_at: last }).where(eq(people.id, into));
    }

    // The facts about the people that went, whatever their status or sensitivity, are about the person that stays.
    const facts = await tx
      .select({ id: memory_facts.id, person_id: memory_facts.subject_id })
      .from(memory_facts)
      .where(
        and(eq(memory_facts.subject_type, 'person'), inArray(memory_facts.subject_id, [...merged])),
      )
      .orderBy(memory_facts.id)
      .for('update');
    if (facts.length > 0) {
      await tx
        .update(memory_facts)
        .set({ subject_id: into })
        .where(
          inArray(
            memory_facts.id,
            facts.map((fact) => fact.id),
          ),
        );
    }

    const known = new Set(before.map((row) => row.id));
    const made = (await aliasesOf(tx, everyone)).filter((row) => !known.has(row.id));
    // An older merge of one of them that was not undone, such as of a person brought back from "Recently deleted"
    // since, can no longer be undone as it was: only this one is.
    await tx
      .update(person_merges)
      .set({ undone_at: now })
      .where(
        and(
          isNull(person_merges.undone_at),
          sql`${person_merges.person_ids} && ${sql`ARRAY[${sql.join(
            merged.map((id) => sql`${id}::uuid`),
            sql`, `,
          )}]`}`,
        ),
      );
    await tx.insert(person_merges).values({
      id: context.newId(),
      tenant_id: session.tenantId,
      into_id: into,
      person_ids: [...merged],
      command_id: context.commandId,
      aliases: before.map(toRow),
      created_alias_ids: made.map((row) => row.id),
      facts,
      last_interaction_before: had,
      last_interaction_after: last,
    });
  };
}

/** The latest merge of a person that went, undone or not, locked. */
async function latestMerge(tx: Transaction, personId: string, undone: boolean) {
  const [record] = await tx
    .select()
    .from(person_merges)
    .where(
      and(
        sql`${personId}::uuid = ANY(${person_merges.person_ids})`,
        undone ? isNotNull(person_merges.undone_at) : isNull(person_merges.undone_at),
      ),
    )
    .orderBy(desc(person_merges.created_at), desc(person_merges.id))
    .limit(1)
    .for('update');
  return record;
}

/**
 * The undo of a merge, after the person came back and their aliases were derived: every alias row of the merge as it
 * was before, with its id, also one that the retention purged meanwhile; the rows the merge made, and those made for
 * a person that went while they were gone (such as by the derive of this undo), go. An alias that the owner added to
 * the person that stayed since the merge stays. The first person of a merge that comes back gives back all of it, and
 * the people that come back with it (`others` of `people.unmerge`) must have gone by the same merge, else
 * `E_PERSON_MERGED` (a refusal of the server's state, not of the arguments: the device does not keep it for an update).
 * With no record left, such as after `person.erase` of one of them purged it, the people just come back, as one by one.
 */
async function restoreMerge(context: FixupContext, back: readonly string[]): Promise<void> {
  const { tx, now } = context;
  const [personId, ...others] = back;
  if (!personId) return;
  const record = await latestMerge(tx, personId, false);
  if (!record) return;
  if (others.some((other) => !record.person_ids.includes(other))) {
    throw new CommandError('E_PERSON_MERGED', ['others']);
  }
  const everyone = [record.into_id, ...record.person_ids];
  // A later merge that is not undone and that took in one of these people (such as the person that stayed, merged into
  // a third since) recorded their aliases as this merge left them. Undone first, this merge would write rows back that
  // the later one moved, and the later undo would then move them to the wrong person. So the later merge is undone
  // first (the usual order of undo, newest first), and until then this undo is refused: nothing of it is written.
  const later = await tx
    .select({ id: person_merges.id })
    .from(person_merges)
    .where(
      and(
        isNull(person_merges.undone_at),
        ne(person_merges.id, record.id),
        // Compared in SQL: a JS Date would drop the microseconds of the stored moment.
        sql`(${person_merges.created_at}, ${person_merges.id}) > (SELECT m.created_at, m.id FROM person_merges m WHERE m.id = ${record.id})`,
        or(
          inArray(person_merges.into_id, everyone),
          sql`${person_merges.person_ids} && ${sql`ARRAY[${sql.join(
            everyone.map((id) => sql`${id}::uuid`),
            sql`, `,
          )}]`}`,
        ),
      ),
    )
    .limit(1);
  if (later.length > 0) throw new CommandError('E_PERSON_MERGED', ['id']);
  const before = record.aliases.map(fromRow);
  const known = new Set(before.map((row) => row.id));
  const made = new Set(record.created_alias_ids);
  const stale = (await aliasesOf(tx, everyone)).filter(
    (row) => made.has(row.id) || (record.person_ids.includes(row.entity_id) && !known.has(row.id)),
  );
  if (stale.length > 0) {
    await tx.delete(entity_aliases).where(
      inArray(
        entity_aliases.id,
        stale.map((row) => row.id),
      ),
    );
  }
  // A person of the merge that is deleted now, such as the person that stayed when it was deleted since, or another
  // that went and that the rest of this undo brings back: their aliases end at the moment of their delete, as
  // `deriveAliases` ends them, so they route only once that person is back (and `people.restore` revives them).
  const deletedAt = new Map(
    [...(await peopleRows(tx, everyone)).values()]
      .filter((row) => row.deleted_at !== null)
      .map((row) => [row.id, row.deleted_at]),
  );
  for (const { id, tenant_id: _tenant, updated_at: _updated, ...row } of before) {
    const columns = {
      ...row,
      expires_at: row.expires_at ?? deletedAt.get(row.entity_id) ?? null,
    };
    const restored = await tx
      .update(entity_aliases)
      .set(columns)
      .where(eq(entity_aliases.id, id))
      .returning({ id: entity_aliases.id });
    if (restored.length > 0) continue;
    // Purged after its end: it comes back, unless its workspace is gone with it or its spelling is taken.
    if (columns.workspace_id !== null) {
      const [workspace] = await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.id, columns.workspace_id));
      if (!workspace) continue;
    }
    await tx
      .insert(entity_aliases)
      .values({ id, tenant_id: context.session.tenantId, ...columns })
      .onConflictDoNothing();
  }
  const [kept] = await tx
    .select({ at: people.last_interaction_at })
    .from(people)
    .where(eq(people.id, record.into_id));
  // Unless a later interaction moved it since.
  if (kept && sameMoment(kept.at, record.last_interaction_after)) {
    await tx
      .update(people)
      .set({ last_interaction_at: record.last_interaction_before })
      .where(eq(people.id, record.into_id));
  }
  // Each fact goes back to the person it was about, unless it was moved or deleted since.
  for (const fact of record.facts) {
    await tx
      .update(memory_facts)
      .set({ subject_id: fact.person_id })
      .where(
        and(
          eq(memory_facts.id, fact.id),
          eq(memory_facts.subject_type, 'person'),
          eq(memory_facts.subject_id, record.into_id),
        ),
      );
  }
  await tx.update(person_merges).set({ undone_at: now }).where(eq(person_merges.id, record.id));
}

/**
 * A link of an item that the merge made for the person that stays is the link of a person that went, moved: it keeps
 * the moment that person was put on the item (the earliest, when several were), not the moment of the merge. The
 * interactions (`INTERACTION_SOURCES` of interactions.ts) read that moment, so a later `people.interaction` job, such
 * as one that the redo of the merge sends when it puts the link back, never takes the merge for an interaction.
 */
async function dateMovedLinks(
  tx: Transaction,
  changes: readonly Change[],
  merged: readonly string[],
): Promise<void> {
  for (const { entity_type, entity_id, before } of changes) {
    if (entity_type !== 'item_people' || before !== null) continue;
    await tx.execute(sql`
      UPDATE item_people AS kept SET created_at = moved.at
      FROM (
        SELECT min(old.created_at) AS at FROM item_people AS old, item_people AS made
        WHERE made.id = ${entity_id} AND old.item_id = made.item_id AND old.role = made.role
          AND old.person_id IN ${merged}
      ) AS moved
      WHERE kept.id = ${entity_id} AND moved.at IS NOT NULL`);
  }
}

/** The people that a change of `people` deleted, or brought back. */
const peopleWhere = (changes: readonly Change[], deleted: boolean) =>
  changes
    .filter(({ entity_type, after }) => {
      if (entity_type !== 'people' || !Object.hasOwn(after, 'deleted_at')) return false;
      return deleted ? typeof after['deleted_at'] === 'string' : after['deleted_at'] === null;
    })
    .map(({ entity_id }) => entity_id);

type Prepare = (changes: readonly Change[], context: FixupContext) => Promise<Fixup | undefined>;

const PERSON_FIXUPS: Readonly<Record<string, Prepare>> = {
  [mergePeople.name]: async (changes, context) => {
    const merged = peopleWhere(changes, true);
    if (merged.length === 0) return undefined;
    const { into } = parseArgs(mergePeople, context.args);
    const fixup = await prepareMerge(context, into, merged);
    return async () => {
      await fixup();
      await dateMovedLinks(context.tx, changes, merged);
    };
  },
  [unmergePerson.name]: (changes, context) => {
    const { id, others = [] } = parseArgs(unmergePerson, context.args);
    const back = new Set(peopleWhere(changes, false));
    // In the order of the arguments: `id` finds the merge, whatever the order of the changes.
    const people = [id, ...others].filter((personId) => back.has(personId));
    return Promise.resolve(people.length > 0 ? () => restoreMerge(context, people) : undefined);
  },
  // A person that went into another by a merge that can still be undone comes back with that undo, which gives back
  // their links and names too; a restore from "Recently deleted" would leave both people with the same names.
  [restorePerson.name]: async (changes, context) => {
    for (const personId of peopleWhere(changes, false)) {
      if (await latestMerge(context.tx, personId, false)) {
        throw new CommandError('E_PERSON_MERGED', ['id']);
      }
    }
    return undefined;
  },
  [remergePerson.name]: async (changes, context) => {
    const [personId] = peopleWhere(changes, true);
    if (!personId) return undefined;
    const record = await latestMerge(context.tx, personId, true);
    if (!record) return undefined;
    const [into] = await context.tx
      .select({ deleted_at: people.deleted_at })
      .from(people)
      .where(eq(people.id, record.into_id))
      .for('update');
    // The person they were merged into is gone since: the redo leaves their aliases with them.
    if (into?.deleted_at !== null) return undefined;
    return prepareMerge(context, record.into_id, [personId]);
  },
};

/**
 * The server fix-up of a command, if it has one: it reads what it needs before the aliases of the changes are derived,
 * and the returned function writes after them.
 */
export async function prepareFixup(
  command: string,
  changes: readonly Change[],
  context: FixupContext,
): Promise<Fixup | undefined> {
  const prepare = Object.hasOwn(PERSON_FIXUPS, command) ? PERSON_FIXUPS[command] : undefined;
  return prepare ? prepare(changes, context) : undefined;
}
