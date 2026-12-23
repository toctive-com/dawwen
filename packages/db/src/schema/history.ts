// SPDX-License-Identifier: AGPL-3.0-only
// What happened to the data (02-architecture §2.9). Written only by ../commands/run.ts, on the server.
import { actionSourceSchema, type ErrorCode, outcomeStatusSchema, type Row } from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumFrom, id, instant, inWindow } from './columns.js';
import { devices, tenants, users } from './identity.js';
import type { Actor } from './organization.js';
import { tenantPolicy } from './policies.js';

export const actionSource = enumFrom('action_source', actionSourceSchema);
export const syncCommandStatus = enumFrom('sync_command_status', outcomeStatusSchema);

/** One thing that happened, as the user sees it, and one step of undo. */
export const action_groups = pgTable(
  'action_groups',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** Whose data changed. */
    user_id: uuid().notNull(),
    actor: jsonb().$type<Actor>().notNull(),
    source: actionSource().notNull(),
    /** The ids of the cause: a tool call, a capture or an uploaded command. */
    source_ref: jsonb().$type<Record<string, unknown>>(),
    summary: jsonb().$type<{ ar: string; en: string }>(),
    reversible: boolean().notNull().default(true),
    undone_at: instant(),
    undo_group_id: uuid(),
    created_at: instant().notNull(),
    in_window: inWindow(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('action_groups_tenant_id_id_key').on(table.tenant_id, table.id),
    foreignKey({
      name: 'action_groups_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'action_groups_undo_group_fk',
      columns: [table.tenant_id, table.undo_group_id],
      foreignColumns: [table.tenant_id, table.id],
    }),
    index('action_groups_tenant_id_user_id_created_at_idx').on(
      table.tenant_id,
      table.user_id,
      table.created_at,
    ),
  ],
);

/** One changed row. `before` and `after` have only the columns that changed. */
export const action_log = pgTable(
  'action_log',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    user_id: uuid().notNull(),
    group_id: uuid().notNull(),
    seq: integer().notNull(),
    command: text().notNull(),
    entity_type: text().notNull(),
    entity_id: uuid().notNull(),
    /** NULL: the row is new. */
    before: jsonb().$type<Row>(),
    after: jsonb().$type<Row>().notNull(),
    /** For display only. Undo computes the inverse again (§5.4). */
    inverse: jsonb(),
    explanation: text(),
    at: instant().notNull(),
    redacted_at: instant(),
    in_window: inWindow(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('action_log_tenant_id_group_id_seq_key').on(table.tenant_id, table.group_id, table.seq),
    foreignKey({
      name: 'action_log_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'action_log_group_fk',
      columns: [table.tenant_id, table.group_id],
      foreignColumns: [action_groups.tenant_id, action_groups.id],
    }),
    index('action_log_tenant_id_entity_idx').on(
      table.tenant_id,
      table.entity_type,
      table.entity_id,
      table.at,
    ),
  ],
);

/**
 * What the server did with each command that a device uploaded (§3.4). The id is the id of the command, so a repeated
 * upload gets the same answer (rule 10). Written only by the executor of @dawwen/sync.
 */
export const sync_commands = pgTable(
  'sync_commands',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    user_id: uuid().notNull(),
    /** From the session, not from the upload. */
    device_id: uuid().notNull(),
    name: text().notNull(),
    v: integer().notNull(),
    /** The build that made the command (§3.4 rule 15). */
    build_id: text().notNull(),
    /** SHA-256 of the arguments as uploaded, in hex. The arguments themselves are in `action_log`. */
    args_hash: text().notNull(),
    client_seq: bigint({ mode: 'number' }).notNull(),
    /** The clock of the device. Provenance only: the order is the order of arrival (§3.4 rule 2). */
    issued_at: instant().notNull(),
    sent_at: instant().notNull(),
    received_at: instant().notNull(),
    /** `sent_at − issued_at`: both from the clock of the device, so a wrong clock does not matter. */
    offline_delay_ms: bigint({ mode: 'number' }).notNull(),
    status: syncCommandStatus().notNull(),
    error_code: text().$type<ErrorCode>(),
    /** For `E_DEPENDENCY_REJECTED`: the command whose refusal caused this one (§3.4 rule 14). */
    root_command_id: uuid(),
    root_error_code: text().$type<ErrorCode>(),
    /** Of a refused command: the ids in its arguments, so the commands that need its rows are refused too. */
    arg_ids: uuid().array(),
    /** `{ device id: server id }` (§3.4 rule 11). */
    id_remap: jsonb().$type<Record<string, string>>(),
    action_group_id: uuid(),
    in_window: inWindow(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('sync_commands_tenant_id_id_key').on(table.tenant_id, table.id),
    foreignKey({
      name: 'sync_commands_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'sync_commands_device_fk',
      columns: [table.tenant_id, table.device_id],
      foreignColumns: [devices.tenant_id, devices.id],
    }),
    foreignKey({
      name: 'sync_commands_action_group_fk',
      columns: [table.tenant_id, table.action_group_id],
      foreignColumns: [action_groups.tenant_id, action_groups.id],
    }),
    // The refusals and remaps of a device, for its next uploads.
    index('sync_commands_tenant_id_device_id_received_at_idx')
      .on(table.tenant_id, table.device_id, table.received_at)
      .where(sql`${table.status} <> 'applied'`),
    index('sync_commands_tenant_id_user_id_received_at_idx').on(
      table.tenant_id,
      table.user_id,
      table.received_at,
    ),
    check(
      'sync_commands_error_code_check',
      sql`(${table.status} = 'rejected') = (${table.error_code} IS NOT NULL)`,
    ),
    check(
      'sync_commands_root_check',
      sql`(coalesce(${table.error_code}, '') = 'E_DEPENDENCY_REJECTED') = (${table.root_command_id} IS NOT NULL AND ${table.root_error_code} IS NOT NULL)`,
    ),
  ],
);
