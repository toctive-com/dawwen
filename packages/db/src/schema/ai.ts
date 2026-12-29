// SPDX-License-Identifier: AGPL-3.0-only
// Which AI models exist, which ones a tenant chose, and what every call cost (02-architecture §2.11). The defaults are in `packages/ai`.
import {
  aiCallStatusSchema,
  aiCostSourceSchema,
  aiModelKindSchema,
  aiModelPathSchema,
  aiSubjectSchema,
  budgetPeriodSchema,
  budgetStateSchema,
  spendScopeSchema,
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
  numeric,
  pgTable,
  real,
  smallint,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumFrom, id, instant, timestamps } from './columns.js';
import { tenants, users } from './identity.js';
import { systemReadablePolicies, tenantPolicy } from './policies.js';

export const aiModelKind = enumFrom('ai_model_kind', aiModelKindSchema);
export const aiModelPath = enumFrom('ai_model_path', aiModelPathSchema);
export const aiSubject = enumFrom('ai_subject', aiSubjectSchema);
export const aiCallStatus = enumFrom('ai_call_status', aiCallStatusSchema);
export const aiCostSource = enumFrom('ai_cost_source', aiCostSourceSchema);
export const spendScope = enumFrom('spend_scope', spendScopeSchema);
export const budgetPeriod = enumFrom('budget_period', budgetPeriodSchema);
export const budgetState = enumFrom('budget_state', budgetStateSchema);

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
    /** NULL: the model does not reason. `efforts`: the levels it accepts; null for all, empty when it has none. */
    reasoning: jsonb().$type<{ mandatory: boolean; efforts: string[] | null }>(),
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

/** One row per request to a model, also when it failed. Never what was asked or answered. */
export const ai_usage = pgTable(
  'ai_usage',
  {
    id: id(),
    tenant_id: tenantId(),
    /** NULL: a job that no user started. */
    user_id: uuid(),
    task_key: text().notNull(),
    config_hash: text().notNull(),
    prompt_version: text().notNull(),
    /** The models of the task, in order. `fallback_depth`: the place of the one that answered, or of the first one asked. */
    requested_chain: text().array().notNull(),
    served_model: text(),
    served_provider: text(),
    generation_id: text(),
    fallback_depth: smallint(),
    override_source: text(),
    subject_type: aiSubject(),
    subject_id: uuid(),
    input_tokens: integer(),
    /** Part of the input: read from the cache, and written to it. */
    cached_tokens: integer(),
    cache_write_tokens: integer(),
    output_tokens: integer(),
    /** Part of the output. */
    reasoning_tokens: integer(),
    audio_seconds: real(),
    chars: integer(),
    /** NULL: not known, or not yet (a stream that was cancelled). */
    cost_usd: numeric({ precision: 12, scale: 6, mode: 'number' }),
    cost_source: aiCostSource(),
    latency_ms: integer().notNull(),
    ttft_ms: integer(),
    deadline_ms: integer(),
    hedged: boolean().notNull().default(false),
    /** Sent only to providers that keep nothing, and whether it had content of other people (D-027). */
    zdr: boolean().notNull(),
    third_party: boolean().notNull(),
    escalated_from: text(),
    escalation_rule: smallint(),
    status: aiCallStatus().notNull(),
    error_code: text(),
    created_at: instant().notNull().defaultNow(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'ai_usage_user_id_fkey',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    index('ai_usage_tenant_id_created_at_idx').on(table.tenant_id, table.created_at),
    check('ai_usage_third_party_check', sql`${table.zdr} OR NOT ${table.third_party}`),
    check(
      'ai_usage_subject_check',
      sql`(${table.subject_type} IS NULL) = (${table.subject_id} IS NULL)`,
    ),
    check('ai_usage_cost_check', sql`(${table.cost_usd} IS NULL) = (${table.cost_source} IS NULL)`),
  ],
);

/**
 * The spend cap of a tenant per scope and month (03-ai §8.2, D-026). `spent_usd` is a cache of `ai_usage`: every call
 * adds its cost, and the reconciliation every 15 minutes sets it to the sum again. A month gets its row with its first
 * cost.
 */
export const ai_budgets = pgTable(
  'ai_budgets',
  {
    id: id(),
    tenant_id: tenantId(),
    period: budgetPeriod().notNull().default('month'),
    /** The first day of the month in Cairo. */
    period_start: date().notNull(),
    scope: spendScope().notNull().default('ai'),
    /** $50 for `ai` (D-026), $10 for `whatsapp` (D-059) and `ops` (D-084): the code sets the default per scope. */
    cap_usd: numeric({ precision: 10, scale: 2, mode: 'number' }).notNull().default(50),
    spent_usd: numeric({ precision: 12, scale: 6, mode: 'number' }).notNull().default(0),
    /** Percent of the cap where the owner is told, once each per month. */
    alert_levels: integer()
      .array()
      .notNull()
      .default(sql`'{50,80,100}'`),
    state: budgetState().notNull().default('ok'),
    /** The escalations to `agent.chat.deep` on `escalations_day`, a day of Cairo (03-ai §5.8). */
    escalations_today: integer().notNull().default(0),
    escalations_day: date(),
    /** The owner's daily limit of escalations, a hard total over all rules. The pacing guard halves it while it trips. */
    escalation_cap: smallint().notNull().default(4),
    /** The share of the cap that the captures of other people over WhatsApp may use (F9.4). */
    non_owner_capture_pct: smallint().notNull().default(10),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('ai_budgets_tenant_id_scope_period_start_key').on(
      table.tenant_id,
      table.scope,
      table.period_start,
    ),
    check('ai_budgets_period_start_check', sql`extract(day FROM ${table.period_start}) = 1`),
    check('ai_budgets_cap_usd_check', sql`${table.cap_usd} >= 0`),
    check('ai_budgets_spent_usd_check', sql`${table.spent_usd} >= 0`),
    check(
      'ai_budgets_alert_levels_check',
      sql`cardinality(${table.alert_levels}) <= 10 AND 0 < ALL (${table.alert_levels}) AND 100 >= ALL (${table.alert_levels})`,
    ),
    check(
      'ai_budgets_escalations_check',
      sql`${table.escalations_today} >= 0 AND (${table.escalations_day} IS NOT NULL OR ${table.escalations_today} = 0)`,
    ),
    check('ai_budgets_escalation_cap_check', sql`${table.escalation_cap} BETWEEN 0 AND 50`),
    check(
      'ai_budgets_non_owner_capture_pct_check',
      sql`${table.non_owner_capture_pct} BETWEEN 0 AND 100`,
    ),
  ],
);
