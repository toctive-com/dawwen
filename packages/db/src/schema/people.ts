// SPDX-License-Identifier: AGPL-3.0-only
// The people directory (02-architecture §2.3, E4 F4.4). `item_people` follows with `items` (T4.2-01).
import { PERSON_NAME_MAX, personRelationshipSchema, ROLE_TITLE_MAX, type Row } from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumFrom, id, instant, timestamps } from './columns.js';
import { tenants } from './identity.js';
import { type Actor, workspaces } from './organization.js';
import { tenantPolicy } from './policies.js';

export const personRelationship = enumFrom('person_relationship', personRelationshipSchema);

const PERSON_NAME = sql.raw(String(PERSON_NAME_MAX));

/** Tenant-level, so that one supplier of two businesses is one person (F4.4). */
export const people = pgTable(
  'people',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** As the user typed it; matching uses the aliases of `entity_aliases` (T4.4-03). */
    display_name: text().notNull(),
    /** The name in the other language. */
    name_alt: text(),
    phone_e164: text(),
    email: text(),
    /** The WhatsApp id: the digits of the number (F9.4). */
    wa_id: text(),
    relationship: personRelationship().notNull().default('other'),
    /** Markdown. Also holds a second phone, and a number that did not parse (F4.4). */
    notes: text(),
    /** The object of the avatar, `t/{tenant_id}/attachments/{id}`. */
    avatar_key: text(),
    last_interaction_at: instant(),
    created_by: jsonb().$type<Actor>().notNull(),
    deleted_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('people_tenant_id_id_key').on(table.tenant_id, table.id),
    // A picked contact with a known number opens that person (F4.4), and duplicate suggestions compare numbers.
    index('people_tenant_id_phone_e164_idx')
      .on(table.tenant_id, table.phone_e164)
      .where(sql`${table.phone_e164} IS NOT NULL AND ${table.deleted_at} IS NULL`),
    check(
      'people_name_check',
      sql`char_length(${table.display_name}) BETWEEN 1 AND ${PERSON_NAME} AND char_length(${table.name_alt}) BETWEEN 1 AND ${PERSON_NAME}`,
    ),
    // The same patterns as `phoneE164Schema` and `whatsappIdSchema` of core.
    check('people_phone_e164_check', sql`${table.phone_e164} ~ '^\\+[1-9][0-9]{6,14}$'`),
    check('people_wa_id_check', sql`${table.wa_id} ~ '^[1-9][0-9]{6,14}$'`),
    check(
      'people_email_check',
      sql`char_length(${table.email}) <= 254 AND ${table.email} ~ '^[^@[:space:]]+@[^@[:space:]]+$'`,
    ),
  ],
);

/**
 * Which businesses a person works with. A link table (§2.3): the id is the UUIDv5 of the tenant, the table and the pair,
 * removal is a soft delete, and adding the pair again clears `deleted_at` of the same row.
 */
export const person_workspaces = pgTable(
  'person_workspaces',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    person_id: uuid().notNull(),
    workspace_id: uuid().notNull(),
    /** "مدير الفرع", "محاسب". */
    role_title: text(),
    created_by: jsonb().$type<Actor>().notNull(),
    deleted_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'person_workspaces_person_fk',
      columns: [table.tenant_id, table.person_id],
      foreignColumns: [people.tenant_id, people.id],
    }),
    foreignKey({
      name: 'person_workspaces_workspace_fk',
      columns: [table.tenant_id, table.workspace_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    // The backstop of the deterministic id, also over removed links: they come back as the same row.
    uniqueIndex('person_workspaces_tenant_id_person_id_workspace_id_key').on(
      table.tenant_id,
      table.person_id,
      table.workspace_id,
    ),
    index('person_workspaces_tenant_id_workspace_id_idx').on(table.tenant_id, table.workspace_id),
    check(
      'person_workspaces_role_title_check',
      sql`char_length(${table.role_title}) BETWEEN 1 AND ${sql.raw(String(ROLE_TITLE_MAX))}`,
    ),
  ],
);

/**
 * What the server did besides the command when it merged people (`people.merge`, F4.4 Behavior 6, T4.4-07), so that the
 * undo gives it back exactly: the aliases of the people as they were before (`aliases`, whole rows), the aliases that
 * the merge made (`created_alias_ids`), the facts it moved (`facts`), and `last_interaction_at` of the person that
 * stayed before and after. Only the
 * server reads and writes it (`packages/db/src/commands/person-merge.ts`); `undone_at` is set by the undo
 * (`people.unmerge`) and cleared by the redo (`people.remerge`). The undo window is 7 days, so the rows go after 30.
 */
export const person_merges = pgTable(
  'person_merges',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** The person that stayed. */
    into_id: uuid().notNull(),
    /** The people that went. */
    person_ids: uuid().array().notNull(),
    /** The command whose server part this is (`CommandContext.commandId`). */
    command_id: uuid(),
    /** The rows of `entity_aliases` of all of them before the merge. */
    aliases: jsonb().$type<Row[]>().notNull(),
    created_alias_ids: uuid()
      .array()
      .notNull()
      .default(sql`'{}'`),
    /** The facts (`memory_facts`) that the merge moved to `into_id`, each with the person it was about. */
    facts: jsonb()
      .$type<{ id: string; person_id: string }[]>()
      .notNull()
      .default(sql`'[]'`),
    last_interaction_before: instant(),
    last_interaction_after: instant(),
    undone_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'person_merges_into_fk',
      columns: [table.tenant_id, table.into_id],
      foreignColumns: [people.tenant_id, people.id],
    }),
    // The undo and the redo look up the latest merge of a person that went.
    index('person_merges_tenant_id_person_ids_idx').using('gin', table.person_ids),
    // The erasure of a person finds the merges they stayed in (`erasePersonMemory`).
    index('person_merges_tenant_id_into_id_idx').on(table.tenant_id, table.into_id),
    check('person_merges_person_ids_check', sql`cardinality(${table.person_ids}) >= 1`),
  ],
);
