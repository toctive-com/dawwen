// SPDX-License-Identifier: AGPL-3.0-only
// Commands that the server could not understand. They are the user's work, so the device keeps them and sends them again
// after the next update of the app (02-architecture §3.4 rule 15).
import type { ErrorCode } from '../errors.js';
import type { CommandEnvelope, Outbox } from './client.js';

/** The app and the server do not fit together. With every other code, the server understood the command and refused it. */
export const KEPT_REJECTIONS = [
  'E_CLIENT_TOO_OLD',
  'E_UNKNOWN_COMMAND',
  'E_INVALID_ARGS',
] as const satisfies readonly ErrorCode[];
export type KeptRejection = (typeof KEPT_REJECTIONS)[number];

export const isKeptRejection = (code: ErrorCode): code is KeptRejection =>
  (KEPT_REJECTIONS as readonly ErrorCode[]).includes(code);

const KEPT_DAYS = 30;

/** A row of the local-only table `local_rejected_commands`. `build_id` is the build that made the command. */
export interface RejectedCommand extends CommandEnvelope {
  code: KeptRejection;
  rejected_at: string;
  /** The build that sent it. The same build would be refused again. */
  rejected_build: string;
}

export interface RejectedCommands {
  list: () => Promise<RejectedCommand[]>;
  add: (command: RejectedCommand) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

/** In one local transaction with removing the command from the upload queue. */
export async function keepRejected(
  store: Pick<RejectedCommands, 'add'>,
  command: CommandEnvelope,
  rejection: { code: KeptRejection; buildId: string; now: Date },
): Promise<void> {
  await store.add({
    ...command,
    code: rejection.code,
    rejected_at: rejection.now.toISOString(),
    rejected_build: rejection.buildId,
  });
}

/**
 * At the start of the app, in one local transaction: queues again what an older build could not send, in the order in which
 * it happened, and removes what is older than 30 days. Returns how many commands it queued.
 */
export async function replayRejected({
  rejected,
  outbox,
  buildId,
  now,
  newId,
}: {
  rejected: RejectedCommands;
  outbox: Pick<Outbox, 'nextSeq' | 'addCommand'>;
  buildId: string;
  now: Date;
  newId: () => string;
}): Promise<number> {
  const oldest = new Date(now.getTime() - KEPT_DAYS * 86_400_000).toISOString();
  const commands = (await rejected.list()).sort((a, b) => a.client_seq - b.client_seq);
  let queued = 0;
  for (const { code: _code, rejected_at, rejected_build, ...command } of commands) {
    const expired = rejected_at < oldest;
    if (!expired && rejected_build === buildId) continue;
    await rejected.remove(command.id);
    if (expired) continue;
    // A new id: for the old one the server remembers its refusal. `v` stays, so that the server upgrades the arguments.
    await outbox.addCommand({ ...command, id: newId(), client_seq: await outbox.nextSeq() });
    queued += 1;
  }
  return queued;
}
