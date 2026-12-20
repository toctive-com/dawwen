// SPDX-License-Identifier: AGPL-3.0-only
// Which AI models exist, and which ones a tenant chose (02-architecture §2.11). The defaults are in `packages/ai`.
import { aiModelKindSchema, aiModelPathSchema } from '@dawwen/core';
import {
  boolean,
  date,
  foreignKey,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumFrom, id, instant, timestamps } from './columns.js';
import { tenants, users } from './identity.js';
import { systemReadablePolicies, tenantPolicy } from './policies.js';

export const aiModelKind = enumFrom('ai_model_kind', aiModelKindSchema);
export const aiModelPath = enumFrom('ai_model_path', aiModelPathSchema);

const tenantId = () =>
  uuid()
    .notNull()
    .references(() => tenants.id);

/** The models of OpenRouter. The rows belong to the system tenant, and every tenant reads them. */
export const ai_model_catalog = pgTable(
  'ai_model_catalog',
  {
    /** UUIDv5 of the tenant and the model. */
    id: id(),
    tenant_id: tenantId(),
    model_id: text().notNull(),
    kind: aiModelKind().notNull(),
    path: aiModelPath().notNull(),
    /** The sizes of vector that an embedding model is known to give. */
    dims: integer().array(),
    capabilities: text().array().notNull(),
    /** As OpenRouter gives it: USD per token as text. For speech the unit differs per model. */
    price: jsonb().$type<Record<string, unknown>>().notNull(),
    context_length: integer(),
    has_batch: boolean().notNull(),
    /** At least one provider keeps nothing at all, also not for safety checks (03-ai §7.5). */
    has_zdr: boolean().notNull(),
    /** The last day, when its end is announced. */
    expires_on: date(),
    first_seen: instant().notNull(),
    last_seen: instant().notNull(),
    /** Since then the model is missing from the list. */
    deprecated_at: instant(),
  },
  (table) => [
    ...systemReadablePolicies(table.tenant_id),
    unique('ai_model_catalog_tenant_id_model_id_key').on(table.tenant_id, table.model_id),
  ],
);

/** What a tenant changed. NULL, or no row: the default. */
export const ai_task_config = pgTable(
  'ai_task_config',
  {
    id: id(),
    tenant_id: tenantId(),
    /** Such as `extract.items`. */
    task_key: text().notNull(),
    primary_model: text(),
    fallback_models: text().array(),
    /** A model, `greedy`, `template` or `pause` (03-ai §1.2). */
    budget_fallback_model: text(),
    params: jsonb().$type<Record<string, unknown>>(),
    provider_prefs: jsonb().$type<Record<string, unknown>>(),
    prompt_version: text(),
    max_cost_usd: numeric({ precision: 12, scale: 6, mode: 'number' }),
    enabled: boolean().notNull().default(true),
    updated_by: uuid().notNull(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('ai_task_config_tenant_id_task_key_key').on(table.tenant_id, table.task_key),
    foreignKey({
      name: 'ai_task_config_updated_by_fkey',
      columns: [table.tenant_id, table.updated_by],
      foreignColumns: [users.tenant_id, users.id],
    }),
  ],
);
