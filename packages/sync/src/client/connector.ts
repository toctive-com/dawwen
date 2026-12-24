// SPDX-License-Identifier: AGPL-3.0-only
// The two halves that connect a device to the server (02-architecture §3.3, §3.4): the token for PowerSync's stream from
// `GET /v1/sync/token`, and the upload of the queued commands to `POST /v1/sync/upload`.
import {
  type CommandEnvelope,
  type CommandOutcome,
  type ErrorCode,
  isKeptRejection,
  keepRejected,
  UPLOAD_BATCH_MAX,
  type UploadRequest,
} from '@dawwen/core';
import { type CommonPowerSyncDatabase, type CrudTransaction, UpdateType } from '@powersync/common';
import { createRejectedStore } from './outbox.js';
import { applyRemap } from './remap.js';
import type { SqlExecutor } from './repo.js';

/** The routes of the API that sync uses. Errors carry the `code` of the API (`RequestError` of `@dawwen/api-client`). */
export interface SyncApi {
  token: () => Promise<{ token: string; expires_at: string }>;
  upload: (request: UploadRequest) => Promise<CommandOutcome[]>;
}

/** The API refused this build (`426`): the device keeps its queue and waits for an update (§3.4 rule 15). */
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
      await applyRemap(tx, outcome.id_remap, now);
      settled.remapped += 1;
    }
  }
  return settled;
}

export interface UploaderOptions {
  api: SyncApi;
  buildId: string;
  clock: () => Date;
  onTooOld: (isTooOld: boolean) => void;
  onSettled?: (settled: Settled) => void;
}

/** Sends the queue in batches of at most 50 commands, in `client_seq` order, until it is empty. */
export function createUploader({ api, buildId, clock, onTooOld, onSettled }: UploaderOptions) {
  return async ({ database }: { database: CommonPowerSyncDatabase }): Promise<void> => {
    for (;;) {
      const batch = await nextBatch(database);
      if (!batch) return;
      const { commands, last } = batch;
      for (let start = 0; start < commands.length; start += UPLOAD_BATCH_MAX) {
        const part = commands.slice(start, start + UPLOAD_BATCH_MAX);
        let outcomes: CommandOutcome[];
        try {
          outcomes = await api.upload({ sent_at: clock().toISOString(), commands: part });
          onTooOld(false);
        } catch (error) {
          // The commands stay in the queue; PowerSync tries again.
          if (isTooOld(error)) onTooOld(true);
          throw error;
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
