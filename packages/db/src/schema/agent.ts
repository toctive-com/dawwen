// SPDX-License-Identifier: AGPL-3.0-only
// The tool calls of the agent and their confirmation state (02-architecture §2.9, E3 F3.4 Behavior 2, T3.4-02). The state
// machine lives here, in Postgres, never in API memory: packages/db moves `status` under a row lock with the rules of
// core (`transitionToolCall`), and the trigger of migration 0042 refuses every other move. Written by the server only;
// devices get the last 30 days to show confirmation cards and tool chips (§2.13).
//
// The foreign keys of `conversation_id` and `message_id` come with the migration that creates `agent_conversations` and
// `agent_messages` (T3.1). The one of `turn_id`, and `step_index`, come with `agent_turns` (T3.1-17); `taint_sources` and
// `scrubbed_at` with T3.2-16; `not_before` with the cancel window of T3.4-06.
import { AGENT_RISKS, toolCallStatusSchema } from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumFrom, id, instant, inWindow, timestamps } from './columns.js';
import { action_groups } from './history.js';
import { tenants, users } from './identity.js';
import { tenantPolicy } from './policies.js';

export const agentRisk = pgEnum('agent_risk', [...AGENT_RISKS]);
export const agentToolCallStatus = enumFrom('agent_tool_call_status', toolCallStatusSchema);

/** One tool call of the model, from its proposal to its end (E3 F3.2 Behavior 3, F3.4 Behavior 2). */
export const agent_tool_calls = pgTable(
  'agent_tool_calls',
  {
    /** `toolCallIdOf(tenant, idempotency_key)`: the id its action group names in `source_ref.tool_call_id`. */
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** The owner of the conversation. */
    user_id: uuid().notNull(),
    conversation_id: uuid().notNull(),
    /** The turn that made the call (its foreign key comes with `agent_turns`, T3.1-17). */
    turn_id: uuid().notNull(),
    /** The assistant message that made the call. */
    message_id: uuid().notNull(),
    /** Its place among the calls of that message, from 0: with the two ids, the idempotency key (02 §5.4). */
    call_index: integer().notNull(),
    /** The dotted name (`items.complete`). */
    tool_name: text().notNull(),
    /** The validated arguments: exactly what an approve runs. */
    args: jsonb().notNull(),
    /** The risk of these arguments; NULL for a call refused before it was known (an unknown tool, bad arguments). */
    risk: agentRisk(),
    status: agentToolCallStatus().notNull().default('proposed'),
    /** `sha256(conversation_id, message_id, tool_call_index)` as hex. */
    idempotency_key: text().notNull(),
    /** What the model read: the projection of an executed call, or the error of a failed one. */
    result: jsonb(),
    action_group_id: uuid(),
    tainted: boolean().notNull().default(false),
    /** Why the card asks the owner (`bulk`, `external`, `tainted`, `locked_field`, `cross_workspace`). */
    escalations: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** The owner-locked fields the call writes, as `item_id:field`. */
    locked_fields: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** The card's text, ar/en, from the tool's `describe`. */
    preview: jsonb().$type<{ ar: string; en: string }>(),
    /** The rows that existed before the call and that it changes, as `entity_type:entity_id`. */
    entity_refs: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /**
     * `sha256` of the versions of `entity_refs` when the card was made. On approve, the executor reads them again: if
     * one changed, the call is not run but shown again (F3.4 Behavior 2, AC2). Only the executor needs it.
     */
    preview_fingerprint: text(),
    /** When the card was last shown again because a row it shows had changed (stale preview). */
    repreviewed_at: instant(),
    /**
     * The card the owner sees, from 1; a re-issued card (stale preview) moves it on. A decision names it, so a decision
     * made on an older card never approves a newer one (F3.4 Behavior 2).
     */
    card_version: integer().notNull().default(1),
    /** The end of the owner's window (24 h from the card); set while the call waits. */
    expires_at: instant(),
    /** When the owner approved or rejected, or the window closed. */
    decided_at: instant(),
    in_window: inWindow(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('agent_tool_calls_tenant_id_id_key').on(table.tenant_id, table.id),
    unique('agent_tool_calls_tenant_id_idempotency_key_key').on(
      table.tenant_id,
      table.idempotency_key,
    ),
    foreignKey({
      name: 'agent_tool_calls_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'agent_tool_calls_action_group_fk',
      columns: [table.tenant_id, table.action_group_id],
      foreignColumns: [action_groups.tenant_id, action_groups.id],
    }),
    // The expiry job's scan: only waiting calls, by the end of their window.
    index('agent_tool_calls_awaiting_expires_idx')
      .on(table.tenant_id, table.expires_at)
      .where(sql`${table.status} = 'awaiting_confirmation'`),
    // The waiting calls of a conversation, which a newer change of the same rows expires.
    index('agent_tool_calls_awaiting_conversation_idx')
      .on(table.tenant_id, table.conversation_id)
      .where(sql`${table.status} = 'awaiting_confirmation'`),
    check('agent_tool_calls_call_index_check', sql`${table.call_index} >= 0`),
    check('agent_tool_calls_card_version_check', sql`${table.card_version} >= 1`),
    check(
      'agent_tool_calls_risk_check',
      sql`${table.risk} IS NOT NULL OR ${table.status} = 'failed'`,
    ),
    check(
      'agent_tool_calls_awaiting_check',
      sql`${table.status} <> 'awaiting_confirmation' OR (${table.expires_at} IS NOT NULL AND ${table.preview} IS NOT NULL AND ${table.preview_fingerprint} IS NOT NULL)`,
    ),
    check(
      'agent_tool_calls_decided_check',
      sql`${table.status} NOT IN ('approved', 'rejected', 'expired') OR ${table.decided_at} IS NOT NULL`,
    ),
    check(
      'agent_tool_calls_executed_check',
      sql`${table.status} <> 'executed' OR ${table.result} IS NOT NULL`,
    ),
  ],
);
