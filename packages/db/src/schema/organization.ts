// SPDX-License-Identifier: AGPL-3.0-only
// Workspaces, project groups, projects and tags (02-architecture §2.3, E4 F4.2). People are in people.ts, items in items.ts.
import {
  PLACE_NAME_MAX,
  projectStatusSchema,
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
  date,
  foreignKey,
  index,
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
export const projectStatus = enumFrom('project_status', projectStatusSchema);

const PLACE_NAME = sql.raw(String(PLACE_NAME_MAX));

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

/** Groups of projects in a workspace, one level only (F4.2 Behavior 2). Deleting a group ungroups its projects. */
export const project_groups = pgTable(
  'project_groups',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    workspace_id: uuid().notNull(),
    name: text().notNull(),
    sort_key: sortKey().notNull(),
    created_by: jsonb().$type<Actor>().notNull(),
    deleted_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('project_groups_tenant_id_id_key').on(table.tenant_id, table.id),
    // The target of `projects_group_fk`, which keeps a project in the workspace of its group.
    unique('project_groups_tenant_id_workspace_id_id_key').on(
      table.tenant_id,
      table.workspace_id,
      table.id,
    ),
    foreignKey({
      name: 'project_groups_workspace_fk',
      columns: [table.tenant_id, table.workspace_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    check('project_groups_name_check', sql`char_length(${table.name}) BETWEEN 1 AND ${PLACE_NAME}`),
  ],
);

/** A project of one workspace (F4.2 Behavior 1). Deleting it leaves its items in the workspace, without a project. */
export const projects = pgTable(
  'projects',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    workspace_id: uuid().notNull(),
    /** A group of the same workspace. */
    group_id: uuid(),
    /** The goal that answers "ليه؟" (F7.1). The `goals` table comes with F7.1, and its foreign key with it. */
    goal_id: uuid(),
    name: text().notNull(),
    /** Markdown. */
    description: text(),
    status: projectStatus().notNull().default('active'),
    color: workspaceColor(),
    start_date: date({ mode: 'string' }),
    target_date: date({ mode: 'string' }),
    sort_key: sortKey().notNull(),
    created_by: jsonb().$type<Actor>().notNull(),
    deleted_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('projects_tenant_id_id_key').on(table.tenant_id, table.id),
    foreignKey({
      name: 'projects_workspace_fk',
      columns: [table.tenant_id, table.workspace_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    // With the workspace, so that moving a project to another workspace must also leave its group (F4.2 Behavior 2).
    foreignKey({
      name: 'projects_group_fk',
      columns: [table.tenant_id, table.workspace_id, table.group_id],
      foreignColumns: [project_groups.tenant_id, project_groups.workspace_id, project_groups.id],
    }),
    index('projects_tenant_id_workspace_id_idx').on(table.tenant_id, table.workspace_id),
    check('projects_name_check', sql`char_length(${table.name}) BETWEEN 1 AND ${PLACE_NAME}`),
    check('projects_dates_check', sql`${table.start_date} <= ${table.target_date}`),
  ],
);

/**
 * Tags of a workspace, or of the whole tenant when `workspace_id` is NULL (F4.2 Behavior 5). A name is unique in its
 * scope after the Arabic fold: `name_norm` is `normalizeArabic(name)`, written by the Repo (§3.4.2).
 */
export const tags = pgTable(
  'tags',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** NULL: the tag is tenant-wide. */
    workspace_id: uuid(),
    name: text().notNull(),
    /** Server-only: the key of `upsert_remap`. */
    name_norm: text().notNull(),
    color: workspaceColor(),
    created_by: jsonb().$type<Actor>().notNull(),
    deleted_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('tags_tenant_id_id_key').on(table.tenant_id, table.id),
    foreignKey({
      name: 'tags_workspace_fk',
      columns: [table.tenant_id, table.workspace_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    // Two indexes, because NULL never equals NULL in a unique index: one for the tenant-wide tags, one per workspace.
    uniqueIndex('tags_tenant_id_name_key')
      .on(table.tenant_id, table.name_norm)
      .where(sql`${table.workspace_id} IS NULL AND ${table.deleted_at} IS NULL`),
    uniqueIndex('tags_tenant_id_workspace_id_name_key')
      .on(table.tenant_id, table.workspace_id, table.name_norm)
      .where(sql`${table.workspace_id} IS NOT NULL AND ${table.deleted_at} IS NULL`),
    check(
      'tags_name_check',
      sql`char_length(${table.name}) BETWEEN 1 AND ${PLACE_NAME} AND ${table.name_norm} <> ''`,
    ),
  ],
);
