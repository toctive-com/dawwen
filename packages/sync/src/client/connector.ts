// SPDX-License-Identifier: AGPL-3.0-only
// The two halves that connect a device to the server (02-architecture §3.3, §3.4): the token for PowerSync's stream from
// `GET /v1/sync/token`, and the upload of the queued commands to `POST /v1/sync/upload`.
import {
  type CommandEnvelope,
  type CommandOutcome,
  type ErrorCode,
  isKeptRejection,
  keepRejected,
  replayRejected,
  UPLOAD_BATCH_MAX,
  type UploadRequest,
} from '@dawwen/core';
import { type CommonPowerSyncDatabase, type CrudTransaction, UpdateType } from '@powersync/common';
import { createOutbox, createRejectedStore, PENDING_COMMANDS } from './outbox.js';
import { applyRemap } from './remap.js';
import type { SqlExecutor } from './repo.js';

/** The routes of the API that sync uses. Errors carry the `code` of the API (`RequestError` of `@dawwen/api-client`). */
export interface SyncApi {
  token: () => Promise<{ token: string; expires_at: string }>;
  upload: (request: UploadRequest) => Promise<CommandOutcome[]>;
}

/** The API refused this build (`426`): its commands wait in `local_rejected_commands` for an update (§3.4 rule 15). */
export const isTooOld = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === 'E_CLIENT_TOO_OLD';

/** A token is asked again this long before it expires, so a stream never opens with one about to end. */
const TOKEN_MARGIN_MS = 60_000;

export function createAuthenticator(
  api: SyncApi,
  { clock, onTooOld }: { clock: () => Date; onTooOld: (isTooOld: boolean) => void },
) {
  let cached: { token: string; until: number } | undefined;
  return {
    async resolveCredentials(): Promise<string> {
      if (cached && cached.until - TOKEN_MARGIN_MS > clock().getTime()) return cached.token;
      try {
        const { token, expires_at } = await api.token();
        onTooOld(false);
        cached = { token, until: new Date(expires_at).getTime() };
        return token;
      } catch (error) {
        if (isTooOld(error)) onTooOld(true);
        throw error;
      }
    },
    invalidateCredentials(): void {
      cached = undefined;
    },
  };
}

/** A row of `client_commands` as PowerSync queued it: every column, the arguments as JSON text. */
interface QueuedCommand {
  name: string;
  v: number;
  args: string;
  client_seq: number;
  issued_at: string;
  device_id: string;
  build_id: string;
}

const envelopeOf = (id: string, data: Record<string, unknown> | undefined): CommandEnvelope => {
  const row = data as unknown as QueuedCommand;
  return { ...row, id, args: JSON.parse(row.args) as CommandEnvelope['args'] };
};

/**
 * The commands of the oldest transactions in the queue: at most one batch, never two transactions of which one would be
 * cut. A single transaction may hold more (a replay of kept commands); the uploader then sends it in several batches.
 */
async function nextBatch(
  db: CommonPowerSyncDatabase,
): Promise<{ commands: CommandEnvelope[]; last: CrudTransaction } | undefined> {
  const commands: CommandEnvelope[] = [];
  let last: CrudTransaction | undefined;
  for await (const transaction of db.getCrudTransactions()) {
    // The other changes of the transaction were only its local effect: the server runs the command again.
    const found = transaction.crud
      .filter(({ table, op }) => table === 'client_commands' && op === UpdateType.PUT)
      .map(({ id, opData }) => envelopeOf(id, opData));
    if (last && commands.length + found.length > UPLOAD_BATCH_MAX) break;
    commands.push(...found);
    last = transaction;
    if (commands.length >= UPLOAD_BATCH_MAX) break;
  }
  return last && { commands: commands.sort((a, b) => a.client_seq - b.client_seq), last };
}

export interface Settled {
  rejected: number;
  kept: number;
  remapped: number;
}

/** Records what the server did with each command, in one local transaction. */
export async function settleOutcomes(
  tx: SqlExecutor,
  commands: readonly CommandEnvelope[],
  outcomes: readonly CommandOutcome[],
  { buildId, now }: { buildId: string; now: Date },
): Promise<Settled> {
  const settled: Settled = { rejected: 0, kept: 0, remapped: 0 };
  const store = createRejectedStore(tx);
  const remaps: Readonly<Record<string, string>>[] = [];
  for (const outcome of outcomes) {
    const command = commands.find(({ id }) => id === outcome.id);
    if (!command) continue;
    if (outcome.status === 'rejected') {
      settled.rejected += 1;
      // Nothing to undo any more: PowerSync puts back the server's rows when the queue is empty (§3.4).
      await tx.execute('DELETE FROM local_action_log WHERE command_id = ?', [command.id]);
      const code: ErrorCode = outcome.error_code ?? 'E_INTERNAL';
      if (isKeptRejection(code, outcome.root_error_code ?? undefined)) {
        await keepRejected(store, command, { code, buildId, now });
        settled.kept += 1;
      }
    } else if (outcome.id_remap) {
      remaps.push(outcome.id_remap);
    }
  }
  // After the refusals: a command of this batch that the device keeps may name an id that the server replaced (rule 11).
  for (const remap of remaps) {
    await applyRemap(tx, remap, now);
    settled.remapped += 1;
  }
  return settled;
}

/**
 * The commands that the server refused as a whole batch, before it ran any (`426 E_CLIENT_TOO_OLD`), and those the device
 * held back behind them without sending: the server has no outcome of either, so they go again under their own ids
 * (`replayRejected()` of @dawwen/core).
 */
const TOO_OLD = 'E_CLIENT_TOO_OLD' satisfies ErrorCode;

/**
 * Moves the commands to `local_rejected_commands` and takes the queue up to `last` away, in the caller's transaction: no
 * command is both queued and kept, and none is in neither. PowerSync's `complete()` deletes the same rows of `ps_crud`;
 * called after this, it deletes nothing more and only moves its checkpoint on.
 */
async function keepAll(
  tx: SqlExecutor,
  commands: readonly CommandEnvelope[],
  last: CrudTransaction,
  rejection: { code: ErrorCode; buildId: string; now: Date },
): Promise<void> {
  const store = createRejectedStore(tx);
  for (const command of commands) {
    // As for a refusal: PowerSync puts back the server's rows when the queue is empty (§3.4).
    await tx.execute('DELETE FROM local_action_log WHERE command_id = ?', [command.id]);
    await keepRejected(store, command, rejection);
  }
  const lastClientId = Math.max(...last.crud.map(({ clientId }) => clientId));
  await tx.execute('DELETE FROM ps_crud WHERE id <= ?', [lastClientId]);
}

export interface UploaderOptions {
  api: SyncApi;
  buildId: string;
  clock: () => Date;
  /** Ids of replayed commands (§3.4 rule 15). */
  newId: () => string;
  onTooOld: (isTooOld: boolean) => void;
  onSettled?: (settled: Settled) => void;
}

/**
 * Sends the queue in batches of at most 50 commands, in `client_seq` order, until it is empty.
 *
 * A `426 E_CLIENT_TOO_OLD` moves the batch to `local_rejected_commands`, and from then on every later command follows it
 * there without being sent, until the next build sends them all again in their order (F0.5 AC 12). The server ran none of
 * them, so a later command that needs a row of a kept one would otherwise reach it first and fail for good.
 */
export function createUploader({
  api,
  buildId,
  clock,
  newId,
  onTooOld,
  onSettled,
}: UploaderOptions) {
  return async ({ database }: { database: CommonPowerSyncDatabase }): Promise<void> => {
    for (;;) {
      const batch = await nextBatch(database);
      if (!batch) return;
      const { commands, last } = batch;
      const isHeld = await database.writeTransaction(async (tx) => {
        const [blocking] = await tx.getAll<{ rejected_build: string }>(
          `SELECT rejected_build FROM local_rejected_commands WHERE code = ?
           ORDER BY rejected_at DESC LIMIT 1`,
          [TOO_OLD],
        );
        if (!blocking) return false;
        // Held for the build that was refused, so they are due with it: on any other build, and in their order.
        await keepAll(tx, commands, last, {
          code: TOO_OLD,
          buildId: blocking.rejected_build,
          now: clock(),
        });
        // A new build that started with commands in the queue sends what it kept once the queue is empty, behind them.
        const [waiting] = await tx.getAll<{ n: number }>(PENDING_COMMANDS);
        if ((waiting?.n ?? 0) === 0) {
          await replayRejected({
            rejected: createRejectedStore(tx),
            outbox: createOutbox(tx),
            buildId,
            now: clock(),
            newId,
          });
        }
        return true;
      });
      if (isHeld) {
        await last.complete();
        onSettled?.({ rejected: 0, kept: commands.length, remapped: 0 });
        continue;
      }
      for (let start = 0; start < commands.length; start += UPLOAD_BATCH_MAX) {
        const part = commands.slice(start, start + UPLOAD_BATCH_MAX);
        let outcomes: CommandOutcome[];
        try {
          outcomes = await api.upload({ sent_at: clock().toISOString(), commands: part });
          onTooOld(false);
        } catch (error) {
          // Anything else leaves the commands in the queue, and PowerSync tries again.
          if (!isTooOld(error)) throw error;
          onTooOld(true);
          // This part and the rest of the batch; the parts before it have their outcomes.
          const refused = commands.slice(start);
          await database.writeTransaction((tx) =>
            keepAll(tx, refused, last, { code: TOO_OLD, buildId, now: clock() }),
          );
          onSettled?.({ rejected: refused.length, kept: refused.length, remapped: 0 });
          break;
        }
        const settled = await database.writeTransaction((tx) =>
          settleOutcomes(tx, part, outcomes, { buildId, now: clock() }),
        );
        onSettled?.(settled);
      }
      // Repeating a batch after a crash here, or the first part of a long transaction, is safe: the server answers with the
      // stored outcomes (§3.4 rule 10), and a kept command is kept once.
      await last.complete();
    }
  };
}
