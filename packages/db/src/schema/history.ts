// SPDX-License-Identifier: AGPL-3.0-only
// What happened to the data (02-architecture §2.9). Written only by ../commands/run.ts, on the server.
import { actionSourceSchema, type Row } from '@dawwen/core';
import {
  boolean,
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
import { tenants, users } from './identity.js';
import type { Actor } from './organization.js';
import { tenantPolicy } from './policies.js';

export const actionSource = enumFrom('action_source', actionSourceSchema);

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
