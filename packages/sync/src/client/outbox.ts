// SPDX-License-Identifier: AGPL-3.0-only
// The local half of a command (02-architecture §3.4): its envelope in the upload queue, its changes for undo, and the commands
// that this app could not send. All in the transaction of the command.
import type {
  CommandEnvelope,
  LocalChange,
  Outbox,
  RejectedCommand,
  RejectedCommands,
} from '@dawwen/core';
import type { SqlValue } from './codec.js';
import type { SqlExecutor } from './repo.js';

const CLIENT_SEQ = 'client_seq';

/** Commands in the upload queue: PowerSync's `ps_crud`, whose rows of other tables are only local effects. */
export const PENDING_COMMANDS = `SELECT count(*) AS n FROM ps_crud WHERE json_extract(data, '$.type') = 'client_commands'`;

const COMMAND_COLUMNS = [
  'id',
  'name',
  'v',
  'args',
  'client_seq',
  'issued_at',
  'device_id',
  'build_id',
] as const;

const envelopeValues = (command: CommandEnvelope): SqlValue[] =>
  COMMAND_COLUMNS.map((column) =>
    column === 'args' ? JSON.stringify(command.args) : command[column],
  );

const placeholders = (count: number) => Array.from({ length: count }, () => '?').join(', ');

export function createOutbox(tx: SqlExecutor): Outbox {
  return {
    // A counter of its own: the rows of `client_commands` exist only in the upload queue.
    async nextSeq() {
      const [row] = await tx.getAll<{ value: number }>(
        'SELECT value FROM local_counters WHERE id = ?',
        [CLIENT_SEQ],
      );
      const next = (row?.value ?? 0) + 1;
      await (row
        ? tx.execute('UPDATE local_counters SET value = ? WHERE id = ?', [next, CLIENT_SEQ])
        : tx.execute('INSERT INTO local_counters (id, value) VALUES (?, ?)', [CLIENT_SEQ, next]));
      return next;
    },
    async addCommand(command) {
      await tx.execute(
        `INSERT INTO client_commands (${COMMAND_COLUMNS.join(', ')}) VALUES (${placeholders(COMMAND_COLUMNS.length)})`,
        envelopeValues(command),
      );
    },
    async addChanges(changes: LocalChange[]) {
      for (const change of changes) {
        await tx.execute(
          `INSERT INTO local_action_log (id, command_id, seq, command, entity_type, entity_id, before, after, at)
           VALUES (${placeholders(9)})`,
          [
            `${change.command_id}:${change.seq}`,
            change.command_id,
            change.seq,
            change.command,
            change.entity_type,
            change.entity_id,
            change.before === null ? null : JSON.stringify(change.before),
            JSON.stringify(change.after),
            change.at,
          ],
        );
      }
    },
  };
}

interface StoredRejection extends Omit<RejectedCommand, 'args'> {
  args: string;
}

/** `local_rejected_commands`, for `keepRejected()` and `replayRejected()` of `core` (§3.4 rule 15). */
export function createRejectedStore(tx: SqlExecutor): RejectedCommands {
  return {
    async list() {
      const rows = await tx.getAll<StoredRejection>('SELECT * FROM local_rejected_commands');
      return rows.map((row) => ({
        ...row,
        args: JSON.parse(row.args) as RejectedCommand['args'],
      }));
    },
    async add(command) {
      // A repeated outcome (the answer of an upload that was sent again) keeps one row.
      await tx.execute('DELETE FROM local_rejected_commands WHERE id = ?', [command.id]);
      // It may name a row that the server replaced in an earlier upload (§3.4 rule 11): kept with the server's id, as
      // `applyRemap()` rewrites the commands kept before the remap. Ids are UUIDs, so the text is unique.
      const text = JSON.stringify(command.args);
      const remaps = await tx.getAll<{ id: string; server_id: string }>(
        'SELECT id, server_id FROM local_id_remap WHERE instr(?, id) > 0',
        [text],
      );
      const args = remaps.reduce((args, { id, server_id }) => args.replaceAll(id, server_id), text);
      await tx.execute(
        `INSERT INTO local_rejected_commands (${COMMAND_COLUMNS.join(', ')}, code, rejected_at, rejected_build)
         VALUES (${placeholders(COMMAND_COLUMNS.length + 3)})`,
        [
          ...envelopeValues({ ...command, args: JSON.parse(args) as RejectedCommand['args'] }),
          command.code,
          command.rejected_at,
          command.rejected_build,
        ],
      );
    },
    async remove(id) {
      await tx.execute('DELETE FROM local_rejected_commands WHERE id = ?', [id]);
    },
  };
}
