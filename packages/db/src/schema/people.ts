// SPDX-License-Identifier: AGPL-3.0-only
// The people directory (02-architecture §2.3, E4 F4.4). `item_people` follows with `items` (T4.2-01).
import { PERSON_NAME_MAX, personRelationshipSchema, ROLE_TITLE_MAX } from '@dawwen/core';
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
