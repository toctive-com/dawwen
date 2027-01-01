// SPDX-License-Identifier: AGPL-3.0-only
// Which changes of a command are interactions with a person (F3.6 Behavior 5, F4.4 Behavior 5), and the job that moves
// `people.last_interaction_at` for each of them (interactions.ts). Server-owned: a device runs the same command without
// it and gets the column through the sync.
import type { Change } from '@dawwen/core';
import { and, inArray, isNull, or } from 'drizzle-orm';
import type { Transaction } from '../database.js';
import { sendPersonInteraction } from '../interactions.js';
import type { JobQueue } from '../jobs.js';
import { item_people } from '../schema/items.js';

export interface InteractionContext {
  tx: Transaction;
  tenantId: string;
  /** A command that adds an interaction fails without it, so a missing wiring is never silent. */
  jobs?: JobQueue | undefined;
}

/**
 * Commands whose new links are no interaction: a merge of people moves the links of the people that go to the person
 * that stays (F4.4 Behavior 6), and its server part gives that person the latest `last_interaction_at` of them all.
 */
const MOVES_LINKS: ReadonlySet<string> = new Set([
  'people.merge',
  'people.unmerge',
  'people.remerge',
]);

/** A link that is live after the change and was not before: new, or restored. */
const linked = ({ before, after }: Change) =>
  (after['deleted_at'] ?? null) === null &&
  (before === null || (Object.hasOwn(before, 'deleted_at') && before['deleted_at'] !== null));

/** An item that the change completed. */
const completed = ({ before, after }: Change) =>
  typeof after['completed_at'] === 'string' && after['completed_at'] !== before?.['completed_at'];

/** The people that `changes` interacted with, read after the writes: live links of the command's items. */
async function peopleOf(tx: Transaction, changes: readonly Change[]): Promise<string[]> {
  const links: string[] = [];
  const done: string[] = [];
  for (const change of changes) {
    if (change.entity_type === 'item_people' && linked(change)) links.push(change.entity_id);
    if (change.entity_type === 'items' && completed(change)) done.push(change.entity_id);
  }
  if (links.length === 0 && done.length === 0) return [];
  const rows = await tx
    .selectDistinct({ person_id: item_people.person_id })
    .from(item_people)
    .where(
      and(
        isNull(item_people.deleted_at),
        or(
          links.length > 0 ? inArray(item_people.id, links) : undefined,
          done.length > 0 ? inArray(item_people.item_id, done) : undefined,
        ),
      ),
    );
  return rows.map(({ person_id }) => person_id).sort();
}

/**
 * Sends `people.interaction` for every person that `changes` put on an item or whose item they completed. In the
 * command's transaction: the job commits with the change, or neither does.
 */
export async function sendInteractions(
  command: string,
  changes: readonly Change[],
  { tx, tenantId, jobs }: InteractionContext,
): Promise<void> {
  if (MOVES_LINKS.has(command)) return;
  const people = await peopleOf(tx, changes);
  if (people.length === 0) return;
  if (!jobs) throw new Error('An interaction with a person needs a job queue');
  for (const personId of people) await sendPersonInteraction(tx, jobs, tenantId, personId);
}
