// SPDX-License-Identifier: AGPL-3.0-only
import {
  type actionSourceSchema,
  type Change,
  type Command,
  executeCommand,
  type Layer2Result,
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
  /**
   * Layer 2 of the fact sensitivity check for the fact texts of these commands (`Environment.factChecks` of core): the
   * route builds each entry with `factCheckEntry` of packages/pipeline before it opens the transaction. Without it
   * `memory.edit` stores every changed fact sensitive (fail closed).
   */
  factChecks?: ReadonlyMap<string, Layer2Result> | undefined;
}

/** One command and its arguments, for `runCommands`. */
export interface CommandCall<Args extends z.ZodType = z.ZodType, T extends Touches = Touches> {
  command: Command<string, Args, T>;
  args: z.input<Args>;
}

/** What `runCommands` did: the changes of every call, in order, and their one group. */
export interface CommandsRun {
  changes: Change[];
  /** Undefined when nothing changed: an empty group would be an undo step that undoes nothing. */
  groupId: string | undefined;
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
  const { groupId } = await runCommands(tx, [{ command, args }], options);
  return groupId;
}

/**
 * Runs several commands as one thing that happened: one `action_groups` row for all their changes, so one undo step
 * undoes them all (02-architecture §5.4), as an agent tool call on six items (E3 F3.2 Behavior 3).
 */
export async function runCommands(
  tx: Transaction,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each call has its own command
  calls: readonly CommandCall<any, any>[],
  options: RunOptions,
): Promise<CommandsRun> {
  try {
    return await runAndRecord(tx, calls, options);
  } catch (error) {
    // Drizzle's message contains the values. A caller with a savepoint sees it before `withTenant()` can replace it.
    throw error instanceof DrizzleQueryError ? new DatabaseError(error.cause) : error;
  }
}

async function runAndRecord(
  tx: Transaction,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each call has its own command
  calls: readonly CommandCall<any, any>[],
  { session, origin, now, issuedAt, newId, jobs, factChecks }: RunOptions,
): Promise<CommandsRun> {
  const repo = createRepo(tx, session.tenantId, origin.actor, session.userId);
  const logged: { change: Change; command: string }[] = [];
  for (const { command, args } of calls) {
    // An uploaded command has its envelope's id; a command the server runs for itself gets one.
    const commandId =
      calls.length === 1 && typeof origin.ref?.['command_id'] === 'string'
        ? origin.ref['command_id']
        : newId();
    const changes = await executeCommand(command, args, {
      repo,
      session,
      now,
      issuedAt,
      commandId,
      factChecks,
    });
    if (changes.length === 0) continue;
    // Server-owned state and jobs that follow the change (§3.4 rule 12, §3.5), in the same transaction.
    await applyEffects(command.name, changes, { tx, session, origin, now, newId, jobs, args });
    // Any command that puts a person on an item or completes one: the worker moves `last_interaction_at` (F3.6).
    await sendInteractions(command.name, changes, { tx, tenantId: session.tenantId, jobs });
    // A change of the owner's zone, city, work days or prayer settings: the worker moves the nudge runs (F3.7).
    await sendNudgeMaterialize(changes, { tx, tenantId: session.tenantId, jobs });
    // What only the server holds and a command changes by meaning, such as the aliases of merged people: read before
    // the aliases are derived, written after them. Its record is the server's, so the undo can give it back.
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
    logged.push(...changes.map((change) => ({ change, command: command.name })));
  }
  if (logged.length === 0) return { changes: [], groupId: undefined };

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
    logged.map(({ change, command }, index) => ({
      ...change,
      ...owner,
      id: newId(),
      group_id: group,
      seq: index + 1,
      command,
      at: now,
    })),
  );
  return { changes: logged.map(({ change }) => change), groupId: group };
}
