// SPDX-License-Identifier: AGPL-3.0-only
import {
  type actionSourceSchema,
  type Command,
  executeCommand,
  type Session,
  type Touches,
} from '@dawwen/core';
import { DrizzleQueryError } from 'drizzle-orm';
import type { z } from 'zod';
import { DatabaseError, type Transaction } from '../database.js';
import { action_groups, action_log } from '../schema/index.js';
import type { Actor } from '../schema/organization.js';
import type { JobQueue } from '../jobs.js';
import { deriveAliases } from './aliases.js';
import { applyEffects } from './effects.js';
import { sendInteractions } from './interactions.js';
import { sendNudgeMaterialize } from './nudge-clock.js';
import { prepareFixup } from './person-merge.js';
import { refreshPostponedCounts } from './postponements.js';
import { createRepo } from './repo.js';

/** Where a change comes from. The caller on the server knows it; never take it from a request (§3.4 rule 13). */
export interface CommandOrigin {
  source: z.output<typeof actionSourceSchema>;
  actor: Actor;
  /** Ids of the cause, such as the uploaded command or the tool call. */
  ref?: Record<string, unknown>;
  /** One line for the activity list. */
  summary?: { ar: string; en: string };
}

export interface RunOptions {
  /** The scope of the transaction: the same values as for `withTenant()`. */
  session: Session;
  origin: CommandOrigin;
  now: Date;
  /** The `issued_at` of an uploaded command (`CommandContext.issuedAt`). */
  issuedAt?: Date | undefined;
  newId: () => string;
  /**
   * For commands whose effects send jobs in the transaction, such as `capture.create` (effects.ts), and for those that
   * add an interaction with a person (interactions.ts) or move the owner's nudge runs (nudge-clock.ts).
   */
  jobs?: JobQueue | undefined;
}

/**
 * Runs a command on the server and writes its history in the same transaction. Returns the id of the group, which undo
 * needs, or undefined when nothing changed.
 */
export async function runCommand<Args extends z.ZodType, T extends Touches>(
  tx: Transaction,
  command: Command<string, Args, T>,
  args: z.input<Args>,
  options: RunOptions,
): Promise<string | undefined> {
  try {
    return await runAndRecord(tx, command, args, options);
  } catch (error) {
    // Drizzle's message contains the values. A caller with a savepoint sees it before `withTenant()` can replace it.
    throw error instanceof DrizzleQueryError ? new DatabaseError(error.cause) : error;
  }
}

async function runAndRecord<Args extends z.ZodType, T extends Touches>(
  tx: Transaction,
  command: Command<string, Args, T>,
  args: z.input<Args>,
  { session, origin, now, issuedAt, newId, jobs }: RunOptions,
): Promise<string | undefined> {
  const repo = createRepo(tx, session.tenantId, origin.actor, session.userId);
  // An uploaded command has its envelope's id; a command the server runs for itself gets one.
  const commandId =
    typeof origin.ref?.['command_id'] === 'string' ? origin.ref['command_id'] : newId();
  const changes = await executeCommand(command, args, {
    repo,
    session,
    now,
    issuedAt,
    commandId,
  });
  if (changes.length === 0) return undefined;
  // Server-owned state and jobs that follow the change (§3.4 rule 12, §3.5), in the same transaction.
  await applyEffects(command.name, changes, { tx, session, origin, now, newId, jobs, args });
  // Any command that puts a person on an item or completes one: the worker moves `last_interaction_at` (F3.6).
  await sendInteractions(command.name, changes, { tx, tenantId: session.tenantId, jobs });
  // A change of the owner's zone, city, work days or prayer settings: the worker moves the nudge runs (F3.7).
  await sendNudgeMaterialize(changes, { tx, tenantId: session.tenantId, jobs });
  // What only the server holds and a command changes by meaning, such as the aliases of merged people: read before the
  // aliases are derived, written after them. Its record is the server's, so the undo can give it back.
  const fixup = await prepareFixup(command.name, changes, {
    tx,
    session,
    now,
    newId,
    args,
    commandId,
  });
  // Derived rows that no device writes: they are no change of the command, and its undo derives them again.
  await deriveAliases(tx, changes, (table, id) => repo.get(table, id), {
    tenantId: session.tenantId,
    now,
    newId,
  });
  await refreshPostponedCounts(tx, changes, (table, id) => repo.get(table, id), session.tenantId);
  await fixup?.();

  const group = newId();
  const owner = { tenant_id: session.tenantId, user_id: session.userId };
  await tx.insert(action_groups).values({
    ...owner,
    id: group,
    actor: origin.actor,
    source: origin.source,
    source_ref: origin.ref,
    summary: origin.summary,
    created_at: now,
  });
  await tx.insert(action_log).values(
    changes.map((change, index) => ({
      ...change,
      ...owner,
      id: newId(),
      group_id: group,
      seq: index + 1,
      command: command.name,
      at: now,
    })),
  );
  return group;
}
