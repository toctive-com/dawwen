// SPDX-License-Identifier: AGPL-3.0-only
// The tables of the database on a device. Every table also has an `id`.
import type { CommandEnvelope, LocalChange, RejectedCommand } from '@dawwen/core';
import { SYNCED_DECODING, SYNCED_TABLES } from './synced-tables.gen.js';

export type ColumnType = 'text' | 'integer' | 'real';

/** Every field of `Fields`, and no other, so a new field cannot be lost on the device. */
type ColumnsOf<Fields> = Record<Exclude<keyof Fields, 'id'>, ColumnType>;

/** Received from the server. The server's values replace what a command wrote here. */
export { SYNCED_DECODING, SYNCED_TABLES };

export type SyncedTable = keyof typeof SYNCED_TABLES;

/** Commands that wait for their upload. Never received, so a row goes when the server has it. */
export const UPLOAD_TABLES = {
  client_commands: {
    name: 'text',
    v: 'integer',
    args: 'text',
    client_seq: 'integer',
    issued_at: 'text',
    device_id: 'text',
    build_id: 'text',
  } satisfies ColumnsOf<CommandEnvelope>,
} as const;

/** A row of `local_id_remap`: the server kept its own row for an id that this device made (§3.4 rule 11). */
export interface IdRemap {
  /** The id that this device made. */
  id: string;
  /** The id of the row that the server kept. */
  server_id: string;
  at: string;
}

/** A row of `local_counters`, such as the next `client_seq`. */
export interface Counter {
  id: string;
  value: number;
}

/** A row of `local_kv`: one setting of this device alone, as JSON (`DEVICE_VALUES`). */
export interface DeviceSetting {
  /** The key, such as `active_scope`. */
  id: string;
  value: string;
  updated_at: string;
}

/** Never leave the device. */
export const LOCAL_TABLES = {
  local_action_log: {
    command_id: 'text',
    seq: 'integer',
    command: 'text',
    entity_type: 'text',
    entity_id: 'text',
    before: 'text',
    after: 'text',
    at: 'text',
  } satisfies ColumnsOf<LocalChange>,
  local_rejected_commands: {
    ...UPLOAD_TABLES.client_commands,
    code: 'text',
    rejected_at: 'text',
    rejected_build: 'text',
  } satisfies ColumnsOf<RejectedCommand>,
  local_id_remap: { server_id: 'text', at: 'text' } satisfies ColumnsOf<IdRemap>,
  local_counters: { value: 'integer' } satisfies ColumnsOf<Counter>,
  local_kv: { value: 'text', updated_at: 'text' } satisfies ColumnsOf<DeviceSetting>,
} as const;
