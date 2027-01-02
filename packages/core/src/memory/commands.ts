// SPDX-License-Identifier: AGPL-3.0-only
// The owner's decisions on the facts that Dawwen keeps about people (E3 F3.6, E4 F4.4 Behavior 5, D-052, D-090): a
// suggested fact is accepted or rejected, an accepted one is edited, unmarked or forgotten. Only the server writes
// `memory_facts` (02 §2.6; devices hold a down-only projection, §2.13), so these commands are online-only, like
// `alias.confirm`, and reach the person page through `POST /v1/commands` (02 §4.1). A new sensitive fact is added by
// `memory.addSensitive` (T3.6-03); an edit on the person page makes one of a normal fact when the check of F3.6
// Behavior 4a (lexicon and model, fail closed) finds its new text sensitive.
import { z } from 'zod';
import { type CommandContext, defineCommand } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Row } from '../commands/repo.js';
import { MEMORY_FACT_MAX } from '../enums.js';
import { deterministicId, idSchema } from '../ids.js';
import {
  combineSensitivity,
  isSensitiveFactText,
  LAYER2_FAILURES,
  MODEL_SENSITIVITIES,
  SENSITIVE_CATEGORIES,
} from './sensitivity.js';

/** One sentence about a person, as the owner types it. */
export const factTextSchema = z.string().trim().min(1).max(MEMORY_FACT_MAX);

/**
 * What layer 2 of F3.6 Behavior 4a said about a fact text (`Layer2Result`): the server runs `facts.sensitivity` on the
 * text (`checkFactSensitivity` of packages/pipeline) before it runs the command, and puts the result here. The route
 * replaces whatever a device sent; a missing one is a failed check, so the fact is sensitive (fail closed).
 */
export const layer2ResultSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('answered'),
    sensitivity: z.enum(MODEL_SENSITIVITIES),
    categories: z.array(z.enum(SENSITIVE_CATEGORIES)).max(SENSITIVE_CATEGORIES.length),
  }),
  z.strictObject({ status: z.literal('failed'), reason: z.enum(LAYER2_FAILURES) }),
]);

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

/** The id of the sensitive fact that an edit makes of a normal one: the same on every run of the command. */
export const markedFactId = (tenantId: string, factId: string): string =>
  deterministicId(tenantId.toLowerCase(), 'memory_facts', factId.toLowerCase(), 'sensitive');

/**
 * Changes the text of an accepted fact on the person page. The owner's typing is the explicit act of D-090: a normal
 * fact whose new text the check of F3.6 Behavior 4a finds sensitive (the lexicon, or the model's `sensitive`/`unsure`,
 * or no model answer: `combineSensitivity`) is saved without an extra tap and **auto-marked sensitive**. A sensitive fact must be the owner's own (`memory_facts_sensitivity_check`), and only the Repo
 * writes `created_by` (§3.4 rule 13), so the edit forgets the old row and inserts the new text as a sensitive fact that
 * the Repo stamps with the caller, the owner: it leaves the devices and every AI context, and the owner can unmark it
 * (`memory.unmarkSensitive`). A sensitive fact stays sensitive in place. Either way "AI may use this" is off after an
 * edit, so a changed text must be allowed again (02 §2.6, D-102).
 */
export const editFact = defineCommand({
  name: 'memory.edit',
  v: 1,
  clientCallable: false,
  args: z.strictObject({
    id: idSchema,
    fact: factTextSchema,
    sensitivity_check: layer2ResultSchema.optional(),
  }),
  touches: {
    memory_facts: [
      'user_id',
      'workspace_id',
      'subject_type',
      'subject_id',
      'fact',
      'source_item_id',
      'source_capture_id',
      'confidence',
      'sensitivity',
      'ai_use_allowed',
      'status',
      'decided_at',
      'expires_at',
      'deleted_at',
    ],
  },
  run: async (context, { id, fact: text, sensitivity_check: layer2 }) => {
    const fact = await ownFact(context, id);
    if (fact['status'] !== 'accepted') throw new CommandError('E_STATUS_TRANSITION', ['status']);
    if (fact['sensitivity'] === 'sensitive') {
      await context.update('memory_facts', id, { fact: text, ai_use_allowed: false });
      return;
    }
    const verdict = combineSensitivity(text, layer2 ?? { status: 'failed', reason: 'no_chain' });
    if (!verdict.sensitive) {
      await context.update('memory_facts', id, { fact: text });
      return;
    }
    await context.update('memory_facts', id, { deleted_at: context.now });
    await context.insert('memory_facts', {
      id: markedFactId(context.session.tenantId, id),
      user_id: context.session.userId,
      workspace_id: fact['workspace_id'] ?? null,
      subject_type: fact['subject_type'] ?? null,
      subject_id: fact['subject_id'] ?? null,
      fact: text,
      source_item_id: fact['source_item_id'] ?? null,
      source_capture_id: fact['source_capture_id'] ?? null,
      // The owner typed it.
      confidence: 1,
      sensitivity: 'sensitive',
      ai_use_allowed: false,
      status: 'accepted',
      decided_at: context.now,
      expires_at: fact['expires_at'] ?? null,
    });
  },
});

/**
 * The owner's "not sensitive" on a sensitive fact (F3.6 Behavior 4a: an auto-marked fact can be unmarked on the person
 * page). The fact becomes normal: it syncs to the devices and may enter AI context like any accepted fact, so the page
 * asks first. Its "AI may use this" opt-in, which only sensitive facts have, goes. A normal fact is no change.
 */
export const unmarkSensitiveFact = defineCommand({
  name: 'memory.unmarkSensitive',
  v: 1,
  clientCallable: false,
  args: z.strictObject({ id: idSchema }),
  touches: { memory_facts: ['sensitivity', 'ai_use_allowed'] },
  run: async (context, { id }) => {
    const fact = await ownFact(context, id);
    if (fact['sensitivity'] !== 'sensitive') return;
    await context.update('memory_facts', id, { sensitivity: 'normal', ai_use_allowed: false });
  },
});

/**
 * Forgets a fact («انسى إن …», or delete on the person page): it leaves the devices at once and is never used again.
 * The row is a tombstone: the nightly purge deletes it 30 days after `deleted_at` (registry `retention: 'tombstone'`,
 * 02 §9.4.1), or earlier with its source item or capture. Any status, sensitive facts too.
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

export const MEMORY_COMMANDS = [
  acceptFact,
  rejectFact,
  editFact,
  unmarkSensitiveFact,
  forgetFact,
] as const;
