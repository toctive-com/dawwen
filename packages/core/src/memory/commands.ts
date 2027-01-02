// SPDX-License-Identifier: AGPL-3.0-only
// The owner's decisions on the facts that Dawwen keeps about people (E3 F3.6, E4 F4.4 Behavior 5, D-052, D-090): a
// suggested fact is accepted or rejected, an accepted one is edited or forgotten. Only the server writes `memory_facts`
// (02 §2.6; devices hold a down-only projection, §2.13), so these commands are online-only, like `alias.confirm`, and
// reach the person page through `POST /v1/commands` (02 §4.1). Sensitive facts are added by `memory.addSensitive`
// (T3.6-03), never by these.
import { z } from 'zod';
import { type CommandContext, defineCommand } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Row } from '../commands/repo.js';
import { MEMORY_FACT_MAX } from '../enums.js';
import { idSchema } from '../ids.js';
import { isSensitiveFactText } from './sensitivity.js';

/** One sentence about a person, as the owner types it. */
export const factTextSchema = z.string().trim().min(1).max(MEMORY_FACT_MAX);

/**
 * A live fact of the session's user, locked for the rest of the command. Another user's fact is as unknown as a missing
 * one: facts come from one user's private items (02 §2.13, bucket `user`).
 */
async function ownFact(context: CommandContext, id: string): Promise<Row> {
  const row = await context.lock('memory_facts', id);
  if (!row || row['user_id'] !== context.session.userId || row['deleted_at'] !== null) {
    throw new CommandError('E_NOT_FOUND', ['memory_facts']);
  }
  return row;
}

const refuseSensitive = (): never => {
  throw new CommandError('E_INVALID_ARGS', ['fact', 'sensitive']);
};

/**
 * Accepts a suggested fact: from now on it is used (F3.6 Behavior 4). A fact that names health, religion or politics is
 * never accepted from a suggestion, whatever wrote it (D-052): the check of `sensitivity.ts` runs here too. Accepting
 * an accepted fact is no change; a rejected one stays rejected.
 */
export const acceptFact = defineCommand({
  name: 'memory.accept',
  v: 1,
  clientCallable: false,
  args: z.strictObject({ id: idSchema }),
  touches: { memory_facts: ['status', 'decided_at'] },
  run: async (context, { id }) => {
    const fact = await ownFact(context, id);
    if (fact['status'] === 'accepted') return;
    if (fact['status'] !== 'suggested') throw new CommandError('E_STATUS_TRANSITION', ['status']);
    if (
      fact['sensitivity'] !== 'normal' ||
      isSensitiveFactText(typeof fact['fact'] === 'string' ? fact['fact'] : '')
    ) {
      refuseSensitive();
    }
    await context.update('memory_facts', id, { status: 'accepted', decided_at: context.now });
  },
});

/** Dismisses a suggested fact («لأ»): it is never used, and leaves the devices. Rejecting a rejected one is no change. */
export const rejectFact = defineCommand({
  name: 'memory.reject',
  v: 1,
  clientCallable: false,
  args: z.strictObject({ id: idSchema }),
  touches: { memory_facts: ['status', 'decided_at'] },
  run: async (context, { id }) => {
    const fact = await ownFact(context, id);
    if (fact['status'] === 'rejected') return;
    if (fact['status'] !== 'suggested') throw new CommandError('E_STATUS_TRANSITION', ['status']);
    await context.update('memory_facts', id, { status: 'rejected', decided_at: context.now });
  },
});

/**
 * Changes the text of an accepted fact. A normal fact that the new text makes sensitive is refused: a sensitive fact is
 * stored only as one, by the owner's confirmed act (D-090, `memory.addSensitive`). A sensitive fact keeps its marker and
 * loses its "AI may use this" opt-in, so a changed text must be allowed again (02 §2.6, D-102).
 */
export const editFact = defineCommand({
  name: 'memory.edit',
  v: 1,
  clientCallable: false,
  args: z.strictObject({ id: idSchema, fact: factTextSchema }),
  touches: { memory_facts: ['fact', 'ai_use_allowed'] },
  run: async (context, { id, fact: text }) => {
    const fact = await ownFact(context, id);
    if (fact['status'] !== 'accepted') throw new CommandError('E_STATUS_TRANSITION', ['status']);
    if (fact['sensitivity'] === 'sensitive') {
      await context.update('memory_facts', id, { fact: text, ai_use_allowed: false });
      return;
    }
    if (isSensitiveFactText(text)) refuseSensitive();
    await context.update('memory_facts', id, { fact: text });
  },
});

/**
 * Forgets a fact («انسى إن …», or delete on the person page): it leaves the devices at once and is never used again;
 * the row goes with the purge of its sources (02 §9.4.1). Any status, sensitive facts too.
 */
export const forgetFact = defineCommand({
  name: 'memory.forget',
  v: 1,
  clientCallable: false,
  args: z.strictObject({ id: idSchema }),
  touches: { memory_facts: ['deleted_at', 'ai_use_allowed'] },
  run: async (context, { id }) => {
    await ownFact(context, id);
    await context.update('memory_facts', id, { deleted_at: context.now, ai_use_allowed: false });
  },
});

export const MEMORY_COMMANDS = [acceptFact, rejectFact, editFact, forgetFact] as const;
