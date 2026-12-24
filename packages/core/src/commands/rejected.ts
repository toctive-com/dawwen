// SPDX-License-Identifier: AGPL-3.0-only
// Commands that the server could not understand. They are the user's work, so the device keeps them and sends them again
// after the next update of the app (02-architecture §3.4 rule 15).
import type { ErrorCode } from '../errors.js';
import type { CommandEnvelope, Outbox } from './client.js';

/** The app and the server do not fit together. With every other code, the server understood the command and refused it. */
const MISFITS: readonly ErrorCode[] = ['E_CLIENT_TOO_OLD', 'E_UNKNOWN_COMMAND', 'E_INVALID_ARGS'];
/** The command needs a row of another command that was refused (§3.4 rule 14). */
const DEPENDENT = 'E_DEPENDENCY_REJECTED' satisfies ErrorCode;
/**
 * The server refused the build before it ran any command (`426`), or the device held the command back behind such a
 * refusal without sending it. Either way the server has no outcome of it.
 */
const UNSENT = 'E_CLIENT_TOO_OLD' satisfies ErrorCode;

/** `rootCode` is why the first command was refused, when this one was refused because of it. */
export const isKeptRejection = (code: ErrorCode, rootCode?: ErrorCode): boolean =>
  MISFITS.includes(code === DEPENDENT && rootCode ? rootCode : code);

const KEPT_DAYS = 30;

/** A row of the local-only table `local_rejected_commands`. `build_id` is the build that made the command. */
export interface RejectedCommand extends CommandEnvelope {
  code: ErrorCode;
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
  rejection: { code: ErrorCode; buildId: string; now: Date },
): Promise<void> {
  await store.add({
    ...command,
    code: rejection.code,
    rejected_at: rejection.now.toISOString(),
    rejected_build: rejection.buildId,
  });
}

/**
 * Queues again what an older build could not send, in the order in which it happened. Returns how many commands it queued.
 *
 * A command the server refused itself goes with a new id (for the old one the server keeps its refusal) and is removed
 * after 30 days, as long as the server keeps the outcomes that cascade to dependents. A command the server never ran
 * (`E_CLIENT_TOO_OLD`) keeps its id, so that a command that did run, and whose answer was lost before the build was
 * refused, gets its stored outcome instead of running twice (rule 10). It never expires: the server has never seen it,
 * and dropping it would lose an edit (F0.5 AC 12). Call it in one local transaction, after the start of the app and only when
 * the upload queue is empty: a command that still waits there can need one that is kept here, and then joins it.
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
  const isExpired = ({ code, rejected_at }: RejectedCommand) =>
    code !== UNSENT && rejected_at < oldest;
  const isDue = ({ code, rejected_build }: RejectedCommand) =>
    code !== DEPENDENT && rejected_build !== buildId;
  const replays = commands.some((command) => !isExpired(command) && isDue(command));
  let queued = 0;
  for (const command of commands) {
    // Dependent commands go with the others, whichever build sent them.
    const sends =
      !isExpired(command) && (isDue(command) || (replays && command.code === DEPENDENT));
    if (!sends && !isExpired(command)) continue;
    await rejected.remove(command.id);
    if (!sends) continue;
    const { code: _code, rejected_at: _at, rejected_build: _build, ...envelope } = command;
    // `v` stays, so that the server upgrades the arguments.
    const id = command.code === UNSENT ? command.id : newId();
    await outbox.addCommand({ ...envelope, id, client_seq: await outbox.nextSeq() });
    queued += 1;
  }
  return queued;
}
