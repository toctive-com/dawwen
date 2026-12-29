// SPDX-License-Identifier: AGPL-3.0-only
// What the server does after some commands, in their transaction, and no device does (02-architecture §3.4 rule 12,
// §3.5): server-owned state of the rows they wrote, the jobs that follow, the notifications of the owner. A device runs
// the same command without these, and gets their result through the sync. They are no change of the command, so its
// undo does not see them.
import { captureProvenanceOf, type Change, type Session } from '@dawwen/core';
import { eq } from 'drizzle-orm';
import type { Transaction } from '../database.js';
import { CAPTURE_PROCESS, type CaptureProcessJob, type JobQueue } from '../jobs.js';
import { capture_requests, captures } from '../schema/captures.js';
import { notifications } from '../schema/notify.js';
import type { Actor } from '../schema/organization.js';

export interface EffectContext {
  tx: Transaction;
  session: Session;
  /** Who ran the command and why, as `CommandOrigin` of run.ts says. */
  origin: { actor: Actor; ref?: Record<string, unknown> | undefined };
  now: Date;
  newId: () => string;
  /** Where the jobs go. A command whose effects send one fails without it, so a missing wiring is never silent. */
  jobs?: JobQueue | undefined;
}

type Effect = (changes: readonly Change[], context: EffectContext) => Promise<void>;

type CaptureRow = typeof captures.$inferSelect;

/** The capture, locked: the pipeline and `/uploaded` change the same columns (§3.5 step 4). */
async function lockCapture(tx: Transaction, id: string): Promise<CaptureRow | undefined> {
  const [row] = await tx.select().from(captures).where(eq(captures.id, id)).for('update');
  return row;
}

/** Sends `capture.process` once per capture: `stately` with the capture as key (`SENT_QUEUES`). */
async function enqueueProcessing(context: EffectContext, captureId: string): Promise<void> {
  if (!context.jobs) throw new Error(`${CAPTURE_PROCESS} needs a job queue`);
  const data: CaptureProcessJob = { tenant_id: context.session.tenantId, capture_id: captureId };
  await context.jobs.send(context.tx, {
    name: CAPTURE_PROCESS,
    data: { ...data },
    singletonKey: captureId,
  });
}

/**
 * After `capture.create` (F1.3 "AI mode", §3.5 step 2): the device of the session, the provenance from the parts, and
 * for a typed capture `upload_state='stored'` with its `capture.process` job, since it has nothing to upload. A capture
 * that was stored already, such as a retry with a new command id or the row that `/uploaded` made first, is not sent
 * again: only the step to `stored` sends the job.
 */
const settleCreatedCapture: Effect = async (changes, context) => {
  const { tx, origin } = context;
  for (const { entity_type, entity_id, before } of changes) {
    if (entity_type !== 'captures') continue;
    const row = await lockCapture(tx, entity_id);
    if (!row) continue;
    const patch: Partial<typeof captures.$inferInsert> = {};
    const provenance = captureProvenanceOf(row.raw_text, row.parts);
    if (provenance !== row.provenance) patch.provenance = provenance;
    const device = origin.actor.device_id;
    if (before === null && row.device_id === null && device) patch.device_id = device;
    const stores = row.kind === 'text' && row.upload_state !== 'stored';
    if (stores) patch.upload_state = 'stored';
    if (Object.keys(patch).length > 0) {
      await tx.update(captures).set(patch).where(eq(captures.id, row.id));
    }
    if (stores && row.processing_state === 'pending' && row.deleted_at === null) {
      await enqueueProcessing(context, row.id);
    }
  }
};

/**
 * After `capture.reportAudioMissing` (§3.4 rule 12): unless the server holds the audio, the capture fails with
 * `E_AUDIO_MISSING` and the owner is told once; the request records what the server decided and which command asked.
 */
const decideAudioMissing: Effect = async (changes, context) => {
  const { tx, session, origin, newId } = context;
  for (const { entity_type, entity_id } of changes) {
    if (entity_type !== 'capture_requests') continue;
    const [request] = await tx
      .select()
      .from(capture_requests)
      .where(eq(capture_requests.id, entity_id));
    if (request?.kind !== 'audio_missing') continue;
    const capture = await lockCapture(tx, request.capture_id);
    if (!capture) continue;
    const held = capture.upload_state === 'stored';
    const commandId =
      typeof origin.ref?.['command_id'] === 'string' ? origin.ref['command_id'] : null;
    await tx
      .update(capture_requests)
      .set({ status: held ? 'rejected' : 'applied', command_id: commandId })
      .where(eq(capture_requests.id, request.id));
    if (held) continue;
    await tx
      .update(captures)
      .set({ upload_state: 'failed', failure_stage: 'upload', failure_code: 'E_AUDIO_MISSING' })
      .where(eq(captures.id, capture.id));
    // The text comes from the kind on the device (T3.7-14); the dedupe key makes a second report no second notice.
    await tx
      .insert(notifications)
      .values({
        id: newId(),
        tenant_id: session.tenantId,
        user_id: capture.user_id,
        kind: 'capture_audio_missing',
        priority: 2,
        dedupe_key: `capture_audio_missing:${capture.id}`,
        related_entity: { type: 'capture', id: capture.id },
      })
      .onConflictDoNothing();
  }
};

/** By command name. */
const EFFECTS: Readonly<Record<string, Effect>> = {
  'capture.create': settleCreatedCapture,
  'capture.reportAudioMissing': decideAudioMissing,
};

/** Runs the effects of `command`, if it has any, after it changed `changes`. */
export async function applyEffects(
  command: string,
  changes: readonly Change[],
  context: EffectContext,
): Promise<void> {
  const effect = Object.hasOwn(EFFECTS, command) ? EFFECTS[command] : undefined;
  if (effect && changes.length > 0) await effect(changes, context);
}
