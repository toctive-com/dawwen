// SPDX-License-Identifier: AGPL-3.0-only
// Items and what hangs on them (02-architecture §2.3, §2.4, E4 F4.2). The recurrence columns and
// `item_occurrence_overrides` come with T4.3-04, `item_links` and `attachments` with their features.
import {
  duePrecisionSchema,
  fieldLockActorSchema,
  filingStateSchema,
  ITEM_TITLE_MAX,
  ITEM_TYPES_WITH_STATUS,
  itemEnergySchema,
  itemLangSchema,
  itemPersonRoleSchema,
  itemProvenanceSchema,
  itemStatusSchema,
  itemTypeSchema,
  postponementSourceSchema,
  taintableFieldSchema,
} from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { captures } from './captures.js';
import { enumFrom, id, instant, inWindow, sortKey, timestamps, tsvector } from './columns.js';
import { tenants } from './identity.js';
import { type Actor, projects, tags, workspaces } from './organization.js';
import { people } from './people.js';
import { tenantPolicy } from './policies.js';

export const itemType = enumFrom('item_type', itemTypeSchema);
export const itemStatus = enumFrom('item_status', itemStatusSchema);
export const duePrecision = enumFrom('due_precision', duePrecisionSchema);
export const itemEnergy = enumFrom('item_energy', itemEnergySchema);
export const filingState = enumFrom('filing_state', filingStateSchema);
export const itemProvenance = enumFrom('item_provenance', itemProvenanceSchema);
export const itemPersonRole = enumFrom('item_person_role', itemPersonRoleSchema);
export const postponementSource = enumFrom('postponement_source', postponementSourceSchema);
export const fieldLockActor = enumFrom('field_lock_actor', fieldLockActorSchema);

/** `'a', 'b'` for a CHECK, from a list of core. */
const listOf = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', '));

/**
 * Notes, tasks, ideas, events, decisions and follow-ups in one table (§2.4). The CHECKs come from core; a device has
 * none and checks the same through `DEVICE_ROWS.items`. That an item's workspace is its project's is a rule of the item
 * commands (§3.4 rule 4, T4.2-06), because a project moves to another workspace with its items in one command.
 */
export const items = pgTable(
  'items',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    workspace_id: uuid().notNull(),
    project_id: uuid(),
    /** "ليه؟" (principle 4). The foreign key comes with `goals` (F7.1). */
    goal_id: uuid(),
    /** At most `ITEM_DEPTH_MAX` deep, a rule of the commands (T4.2-05). */
    parent_item_id: uuid(),
    /** The foreign key comes with `meetings` (F8.4). */
    meeting_id: uuid(),
    type: itemType().notNull(),
    title: text().notNull(),
    /** Markdown, with checklist lines (F4.2 Behavior 8). */
    body: text().notNull().default(''),
    lang: text(),
    /** Tasks and follow-ups only. */
    status: itemStatus(),
    /** 1 is the most important; NULL sorts after 4. */
    priority: smallint(),
    due_at: instant(),
    due_date: date({ mode: 'string' }),
    due_precision: duePrecision(),
    start_at: instant(),
    end_at: instant(),
    all_day: boolean().notNull().default(false),
    /** RFC 5545, in the user's time zone (F4.3). */
    rrule: text(),
    scheduled_for: date({ mode: 'string' }),
    estimate_min: integer(),
    energy: itemEnergy(),
    /** Kept by the server from `item_postponements` (§2.4). */
    postponed_count: integer().notNull().default(0),
    last_postponed_at: instant(),
    completed_at: instant(),
    sort_key: sortKey().notNull(),
    /** The foreign keys come with `captures` and `extraction_items` (F1.1, F2.3). */
    source_capture_id: uuid(),
    extraction_item_id: uuid(),
    filing_state: filingState().notNull().default('manual'),
    confidence: real(),
    provenance: itemProvenance().notNull().default('user'),
    /** Server-owned: the free-text fields whose value derives from external text (§9.3 rule 2a). */
    tainted_fields: text().array().notNull().default([]),
    /** Written by the search of F3.5 (§2.1 "Text search"). */
    search_norm: tsvector(),
    /** `normalizeArabic(title)`, written by the Repo with the title. */
    title_norm: text(),
    created_by: jsonb().$type<Actor>().notNull(),
    deleted_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('items_tenant_id_id_key').on(table.tenant_id, table.id),
    foreignKey({
      name: 'items_workspace_fk',
      columns: [table.tenant_id, table.workspace_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    foreignKey({
      name: 'items_project_fk',
      columns: [table.tenant_id, table.project_id],
      foreignColumns: [projects.tenant_id, projects.id],
    }),
    foreignKey({
      name: 'items_parent_fk',
      columns: [table.tenant_id, table.parent_item_id],
      foreignColumns: [table.tenant_id, table.id],
    }),
    // Added with `captures` (migration 0029).
    foreignKey({
      name: 'items_source_capture_fk',
      columns: [table.tenant_id, table.source_capture_id],
      foreignColumns: [captures.tenant_id, captures.id],
    }),
    index('items_tenant_id_workspace_id_status_due_date_idx').on(
      table.tenant_id,
      table.workspace_id,
      table.status,
      table.due_date,
    ),
    index('items_tenant_id_scheduled_for_idx').on(table.tenant_id, table.scheduled_for),
    index('items_tenant_id_goal_id_idx').on(table.tenant_id, table.goal_id),
    index('items_tenant_id_source_capture_id_idx').on(table.tenant_id, table.source_capture_id),
    index('items_tenant_id_project_id_idx').on(table.tenant_id, table.project_id),
    index('items_tenant_id_parent_item_id_idx').on(table.tenant_id, table.parent_item_id),
    index('items_search_norm_idx').using('gin', table.search_norm),
    index('items_title_norm_idx').using('gin', table.title_norm.op('gin_trgm_ops')),
    // F4.2 Behavior 3: a status for tasks and follow-ups, and none for the other types.
    check(
      'items_status_check',
      sql`(${table.type} IN (${listOf(ITEM_TYPES_WITH_STATUS)})) = (${table.status} IS NOT NULL)`,
    ),
    check('items_priority_check', sql`${table.priority} BETWEEN 1 AND 4`),
    // Entering `done` sets it, and reopening clears it (F4.2 Behavior 3).
    check(
      'items_completed_at_check',
      sql`${table.completed_at} IS NULL OR ${table.status} = 'done'`,
    ),
    check(
      'items_title_check',
      sql`char_length(${table.title}) BETWEEN 1 AND ${sql.raw(String(ITEM_TITLE_MAX))}`,
    ),
    check(
      'items_due_check',
      sql`(${table.due_precision} IS NULL) = (${table.due_at} IS NULL AND ${table.due_date} IS NULL)`,
    ),
    check('items_span_check', sql`${table.start_at} <= ${table.end_at}`),
    check('items_parent_check', sql`${table.parent_item_id} <> ${table.id}`),
    check(
      'items_numbers_check',
      sql`${table.estimate_min} > 0 AND ${table.postponed_count} >= 0 AND ${table.confidence} BETWEEN 0 AND 1`,
    ),
    check('items_lang_check', sql`${table.lang} IN (${listOf(itemLangSchema.options)})`),
    check(
      'items_tainted_fields_check',
      sql`${table.tainted_fields} <@ ARRAY[${listOf(taintableFieldSchema.options)}]::text[]`,
    ),
  ],
);

/** A tag on an item. A link table (§2.3): id `deterministicId(tenant, 'item_tags', item_id, tag_id)`. */
export const item_tags = pgTable(
  'item_tags',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    item_id: uuid().notNull(),
    tag_id: uuid().notNull(),
    deleted_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'item_tags_item_fk',
      columns: [table.tenant_id, table.item_id],
      foreignColumns: [items.tenant_id, items.id],
    }),
    foreignKey({
      name: 'item_tags_tag_fk',
      columns: [table.tenant_id, table.tag_id],
      foreignColumns: [tags.tenant_id, tags.id],
    }),
    // The backstop of the deterministic id, also over removed links: they come back as the same row.
    uniqueIndex('item_tags_tenant_id_item_id_tag_id_key').on(
      table.tenant_id,
      table.item_id,
      table.tag_id,
    ),
    index('item_tags_tenant_id_tag_id_idx').on(table.tenant_id, table.tag_id),
  ],
);

/**
 * A person on an item in a role (§2.3). That the owner does it is no row. A link table: id
 * `deterministicId(tenant, 'item_people', item_id, person_id, role)`.
 */
export const item_people = pgTable(
  'item_people',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    item_id: uuid().notNull(),
    person_id: uuid().notNull(),
    role: itemPersonRole().notNull(),
    deleted_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'item_people_item_fk',
      columns: [table.tenant_id, table.item_id],
      foreignColumns: [items.tenant_id, items.id],
    }),
    foreignKey({
      name: 'item_people_person_fk',
      columns: [table.tenant_id, table.person_id],
      foreignColumns: [people.tenant_id, people.id],
    }),
    uniqueIndex('item_people_tenant_id_item_id_person_id_role_key').on(
      table.tenant_id,
      table.item_id,
      table.person_id,
      table.role,
    ),
    index('item_people_tenant_id_person_id_idx').on(table.tenant_id, table.person_id),
  ],
);

/**
 * One row per postponement (F5.4), insert-only (§3.4 rule 7): two offline postponements are two rows, and
 * `items.postponed_count` is counted from the rows without `deleted_at`. The undo of a postpone sets it, once
 * (`items.removePostponement`); no value column ever changes.
 */
export const item_postponements = pgTable(
  'item_postponements',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    item_id: uuid().notNull(),
    from_date: date({ mode: 'string' }).notNull(),
    /** NULL: postponed without a new day. */
    to_date: date({ mode: 'string' }),
    /** A code of F5.4. */
    reason_code: text(),
    /** What the owner said. */
    reason_text: text(),
    source: postponementSource().notNull(),
    at: instant().notNull().defaultNow(),
    in_window: inWindow(),
    /** Set once by the undo of the postpone; the row then no longer counts. */
    deleted_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'item_postponements_item_fk',
      columns: [table.tenant_id, table.item_id],
      foreignColumns: [items.tenant_id, items.id],
    }),
    index('item_postponements_tenant_id_item_id_idx').on(table.tenant_id, table.item_id),
  ],
);

/**
 * The fields of an item that the owner edited by hand, which the pipeline and the agent then only suggest (§3.4 rule 6).
 * One row per item and field, id `deterministicId(tenant, 'item_field_locks', item_id, field)`: locking upserts it with
 * `unlocked_at` NULL, unlocking sets `unlocked_at`.
 */
export const item_field_locks = pgTable(
  'item_field_locks',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    item_id: uuid().notNull(),
    /** A column of `items`. */
    field: text().notNull(),
    locked_at: instant().notNull().defaultNow(),
    unlocked_at: instant(),
    locked_by: fieldLockActor().notNull().default('user'),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'item_field_locks_item_fk',
      columns: [table.tenant_id, table.item_id],
      foreignColumns: [items.tenant_id, items.id],
    }),
    uniqueIndex('item_field_locks_tenant_id_item_id_field_key').on(
      table.tenant_id,
      table.item_id,
      table.field,
    ),
    check('item_field_locks_field_check', sql`${table.field} <> ''`),
  ],
);
