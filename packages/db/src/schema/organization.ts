// SPDX-License-Identifier: AGPL-3.0-only
// Workspaces (02-architecture §2.3). Projects and tags follow with their features; people are in people.ts.
import {
  type VocabularyTerm,
  WORKSPACE_NAME_MAX,
  WORKSPACE_VOCABULARY_MAX,
  type WorkHours,
  workspaceColorSchema,
  workspaceIconSchema,
  workspaceKindSchema,
} from '@dawwen/core';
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

export const workspaces = pgTable(
  'workspaces',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    name: text().notNull(),
    /** `normalizeArabic(name)`, written by the Repo (§3.4.2). Server-only: the key of `upsert_remap`. */
    name_norm: text().notNull(),
    /** The name in the other language. */
    name_alt: text(),
    kind: workspaceKind().notNull(),
    color: workspaceColor(),
    icon: workspaceIcon(),
    /** NULL: the user's time zone. */
    timezone: text(),
    capacity_share_pct: smallint(),
    /** Words of this business that help transcription and filing. */
    vocabulary: jsonb().$type<VocabularyTerm[]>().notNull().default([]),
    pulse_enabled: boolean().notNull().default(true),
    /** NULL: the user's work week (D-097). 0 is Sunday. */
    work_days: smallint().array(),
    work_hours: jsonb().$type<WorkHours>(),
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
      .on(table.tenant_id, table.name_norm)
      .where(sql`${table.deleted_at} IS NULL`),
    // The Personal workspace (F4.1): one per tenant, never archived or deleted, so there is always a filing target.
    uniqueIndex('workspaces_tenant_id_personal_key')
      .on(table.tenant_id)
      .where(sql`${table.kind} = 'personal'`),
    check(
      'workspaces_personal_check',
      sql`${table.kind} <> 'personal' OR (${table.archived_at} IS NULL AND ${table.deleted_at} IS NULL)`,
    ),
    check(
      'workspaces_name_check',
      sql`char_length(${table.name}) BETWEEN 1 AND ${sql.raw(String(WORKSPACE_NAME_MAX))} AND char_length(${table.name_alt}) BETWEEN 1 AND ${sql.raw(String(WORKSPACE_NAME_MAX))}`,
    ),
    // The terms themselves are checked by `workspaceVocabularySchema` of core, before any write.
    check(
      'workspaces_vocabulary_check',
      sql`jsonb_typeof(${table.vocabulary}) = 'array' AND jsonb_array_length(${table.vocabulary}) <= ${sql.raw(String(WORKSPACE_VOCABULARY_MAX))}`,
    ),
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
