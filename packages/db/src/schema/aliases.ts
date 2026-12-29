// SPDX-License-Identifier: AGPL-3.0-only
// Other names of workspaces, people, projects and tags (02-architecture §2.6, E2 F2.6, E4 F4.1 Behavior 3).
import {
  ALIAS_MAX,
  aliasEntityTypeSchema,
  aliasProvenanceSchema,
  aliasScriptSchema,
  aliasSourceSchema,
} from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  pgTable,
  real,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumFrom, id, instant, timestamps } from './columns.js';
import { tenants } from './identity.js';
import { workspaces } from './organization.js';
import { tenantPolicy } from './policies.js';

export const aliasEntityType = enumFrom('alias_entity_type', aliasEntityTypeSchema);
export const aliasScript = enumFrom('alias_script', aliasScriptSchema);
export const aliasSource = enumFrom('alias_source', aliasSourceSchema);
export const aliasProvenance = enumFrom('alias_provenance', aliasProvenanceSchema);

/**
 * Written by the server only: the names of an entity when a command writes them (`deriveAliases`), and later the
 * variants of F2.6 and the corrections of F2.8. Routing and voice switching look up `alias_norm` before any model.
 */
export const entity_aliases = pgTable(
  'entity_aliases',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** The workspace that the alias belongs to, which deletes it with itself. For a workspace: the workspace. */
    workspace_id: uuid(),
    entity_type: aliasEntityType().notNull(),
    /** No foreign key: the table depends on `entity_type`. */
    entity_id: uuid().notNull(),
    /** As written: "مطبخ زايد", "Zayed Kitchen", "el mat3am". */
    alias: text().notNull(),
    /** `aliasNormOf(entity_type, alias)` of core: `normalizePersonName` for a person, else `normalizeArabic`. */
    alias_norm: text().notNull(),
    script: aliasScript().notNull(),
    /** 1 for names; lower for guessed variants such as nicknames (F2.6). Devices get rows of at least 0.2. */
    weight: real().notNull().default(1),
    source: aliasSource().notNull(),
    provenance: aliasProvenance().notNull().default('owner'),
    /** When the owner confirmed an `external` alias (`alias.confirm`). Until then it feeds no keyterm or context. */
    confirmed_at: instant(),
    last_hit_at: instant(),
    /** For an old name after a rename: the alias goes then (F4.1 "Edge cases"). NULL: it stays. */
    expires_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'entity_aliases_workspace_fk',
      columns: [table.tenant_id, table.workspace_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    // One row per spelling of an entity, so a name written again renews its row.
    uniqueIndex('entity_aliases_tenant_id_entity_key').on(
      table.tenant_id,
      table.entity_type,
      table.entity_id,
      table.alias_norm,
    ),
    // Exact matching (F2.6 Behavior 1). The trigram index comes with the route stage (T2.6-04).
    index('entity_aliases_tenant_id_alias_norm_idx').on(table.tenant_id, table.alias_norm),
    check(
      'entity_aliases_alias_check',
      sql`char_length(${table.alias}) BETWEEN 1 AND ${sql.raw(String(ALIAS_MAX))} AND ${table.alias_norm} <> ''`,
    ),
    check('entity_aliases_weight_check', sql`${table.weight} BETWEEN 0 AND 1`),
    check(
      'entity_aliases_workspace_check',
      sql`${table.entity_type} <> 'workspace' OR ${table.workspace_id} = ${table.entity_id}`,
    ),
  ],
);
