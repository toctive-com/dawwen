// SPDX-License-Identifier: AGPL-3.0-only
// The tables of the database on a device. Every table also has an `id`.
import type { CommandEnvelope, LocalChange, RejectedCommand } from '@dawwen/core';
import { SYNCED_TABLES } from './synced-tables.gen.js';

export type ColumnType = 'text' | 'integer' | 'real';

/** Every field of `Fields`, and no other, so a new field cannot be lost on the device. */
type ColumnsOf<Fields> = Record<Exclude<keyof Fields, 'id'>, ColumnType>;

/** Received from the server. The server's values replace what a command wrote here. */
export { SYNCED_TABLES };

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
} as const;
