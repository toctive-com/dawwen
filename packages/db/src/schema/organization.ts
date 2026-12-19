// SPDX-License-Identifier: AGPL-3.0-only
// Workspaces (02-architecture §2.3). Projects, tags and people follow with their features.
import { workspaceColorSchema, workspaceIconSchema, workspaceKindSchema } from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  jsonb,
  pgTable,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumFrom, id, instant, sortKey, timestamps } from './columns.js';
import { tenants } from './identity.js';
import { tenantPolicy } from './policies.js';

export const workspaceKind = enumFrom('workspace_kind', workspaceKindSchema);
export const workspaceColor = enumFrom('workspace_color', workspaceColorSchema);
export const workspaceIcon = enumFrom('workspace_icon', workspaceIconSchema);

/** Who created a row. Always set by the server (§2.1). */
export interface Actor {
  kind: 'user' | 'agent' | 'pipeline' | 'system' | 'external';
  user_id?: string;
  device_id?: string;
  ref?: Record<string, unknown>;
}

export interface WorkHours {
  days: number[];
  start: string;
  end: string;
}

export const workspaces = pgTable(
  'workspaces',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    name: text().notNull(),
    /** The name in the other language. */
    name_alt: text(),
    kind: workspaceKind().notNull(),
    color: workspaceColor(),
    icon: workspaceIcon(),
    /** NULL: the user's time zone. */
    timezone: text(),
    capacity_share_pct: smallint(),
    /** Words of this business that help transcription and filing. */
    vocabulary: jsonb().$type<string[]>().notNull().default([]),
    pulse_enabled: boolean().notNull().default(true),
    /** NULL: the user's work week (D-097). 0 is Sunday. */
    work_days: smallint().array(),
    work_hours: jsonb().$type<WorkHours[]>(),
    weekend_active: boolean().notNull().default(false),
    sort_key: sortKey().notNull(),
    archived_at: instant(),
    created_by: jsonb().$type<Actor>().notNull(),
    deleted_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('workspaces_tenant_id_id_key').on(table.tenant_id, table.id),
    uniqueIndex('workspaces_tenant_id_name_key')
      .on(table.tenant_id, sql`lower(${table.name})`)
      .where(sql`${table.deleted_at} IS NULL`),
    check(
      'workspaces_capacity_share_pct_check',
      sql`${table.capacity_share_pct} BETWEEN 0 AND 100`,
    ),
    check(
      'workspaces_work_days_check',
      sql`cardinality(${table.work_days}) > 0 AND ${table.work_days} <@ '{0,1,2,3,4,5,6}'::smallint[]`,
    ),
  ],
);
