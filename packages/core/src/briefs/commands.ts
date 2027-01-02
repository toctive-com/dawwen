// SPDX-License-Identifier: AGPL-3.0-only
// The one command of the morning brief (E5 F5.2, T5.2-01). The worker writes a brief; a device changes only `played_at`
// and `listened_ms`, through `brief.markPlayed`, which runs offline: the audio is prefetched, so the brief is often
// heard where there is no network (F5.2 AC 4), and the other devices learn that it was heard through the sync.
import { z } from 'zod';
import { type CommandContext, defineCommand } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Row } from '../commands/repo.js';
import { BRIEF_LISTENED_MAX, briefPlayedFloor } from './row.js';

const idSchema = z.uuid().transform((id) => id.toLowerCase());

/**
 * A brief of the session's user, locked for the rest of the command. Another user's is as unknown as a missing one:
 * briefs belong to one user (02 §2.13, bucket `user`), also within a tenant.
 */
async function ownBrief(context: CommandContext, id: string): Promise<Row> {
  const row = await context.lock('briefs', id);
  if (!row || row['user_id'] !== context.session.userId) {
    throw new CommandError('E_NOT_FOUND', ['briefs']);
  }
  return row;
}

/**
 * The owner played the brief, and heard `listened_ms` of it (F5.2 Behavior 6: resume, and the "heard" state on every
 * device). `played_at` is the earliest moment the owner played it (`issuedAt` of the device, never before
 * `briefPlayedFloor`), and `listened_ms` only grows: two devices that play the same brief offline, or a late upload of
 * an earlier position, never take back what was heard, so the order in which the server receives them does not matter. There is no undo: hearing a brief is no
 * change of the owner's data.
 */
export const markBriefPlayed = defineCommand({
  name: 'brief.markPlayed',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: idSchema, listened_ms: z.int().min(0).max(BRIEF_LISTENED_MAX) }),
  touches: { briefs: ['played_at', 'listened_ms'] },
  run: async (context, { id, listened_ms }) => {
    const row = await ownBrief(context, id);
    // A moment is ISO text on every Repo (§3.4.2).
    const played = typeof row['played_at'] === 'string' ? row['played_at'] : null;
    // When the owner played it, which the device knew: a brief heard offline in the car syncs hours later. A clock that
    // was set back cannot move it before the brief's day.
    const floor = briefPlayedFloor(typeof row['date'] === 'string' ? row['date'] : '');
    const at = Date.parse(context.issuedAt) < Date.parse(floor) ? floor : context.issuedAt;
    const patch = {
      ...(played === null || Date.parse(at) < Date.parse(played) ? { played_at: at } : {}),
      ...(listened_ms > Number(row['listened_ms'] ?? 0) ? { listened_ms } : {}),
    };
    if (Object.keys(patch).length > 0) await context.update('briefs', id, patch);
  },
});

export const BRIEF_COMMANDS = [markBriefPlayed] as const;
