// SPDX-License-Identifier: AGPL-3.0-only
// What the owner corrected of what the AI decided (02-architecture §2.6, E2 F2.8, T2.8-11). This is 03-ai's
// `ai_correction` (§2.14.1). Insert-only (§3.4 rule 7): the server sets `embedding_id` and `applied_at` later, and the
// purge of the source transcript empties `context_snippet` (§9.4.1).
// `captures`, `extraction_items` and `embeddings` arrive later (T1.2-03, T2.3-04, T3.5-02), and their migrations add the
// foreign keys of `capture_id`, `extraction_item_id` and `embedding_id`, as `items.source_capture_id` waits for them.
import { CORRECTION_FIELD_PATTERN, CORRECTION_SNIPPET_MAX } from '@dawwen/core';
import { sql } from 'drizzle-orm';
import { check, foreignKey, index, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { id, inWindow, instant, timestamps } from './columns.js';
import { action_groups } from './history.js';
import { tenants } from './identity.js';
import { items } from './items.js';
import { workspaces } from './organization.js';
import { tenantPolicy } from './policies.js';

/**
 * One change of the owner to a field the pipeline or the agent set (F2.8 Behavior 1). The edit command writes it, on
 * the device too, so "what Dawwen learned" works offline; the server learns from it (alias weights, few-shots).
 */
export const corrections = pgTable(
  'corrections',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** The item's workspace when it was corrected; deleting the workspace deletes its corrections (F2.8). */
    workspace_id: uuid().notNull(),
    item_id: uuid().notNull(),
    /** The capture the item came from, if any. */
    capture_id: uuid(),
    /** The extracted item the pipeline filed, if any. */
    extraction_item_id: uuid(),
    /** The group of the edit command that made the correction (§2.9). */
    action_group_id: uuid().notNull(),
    /** The corrected field (`CORRECTION_FIELD_PATTERN`), such as `workspace` or `due`. */
    field: text().notNull(),
    /** What the AI had set; JSON `null` when it set nothing. */
    ai_value: jsonb().$type<unknown>().notNull(),
    /** What the owner set instead; JSON `null` when they cleared it. */
    user_value: jsonb().$type<unknown>().notNull(),
    /** The source span around the value, at most 200 characters. NULL: none, or purged with the transcript. */
    context_snippet: text(),
    /** Server-owned: the embedding for few-shot retrieval (F2.8 Behavior 3, M2). */
    embedding_id: uuid(),
    /** Server-owned: when the server learned from it (alias weights, F2.8 Behavior 2). */
    applied_at: instant(),
    in_window: inWindow(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'corrections_workspace_fk',
      columns: [table.tenant_id, table.workspace_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    foreignKey({
      name: 'corrections_item_fk',
      columns: [table.tenant_id, table.item_id],
      foreignColumns: [items.tenant_id, items.id],
    }),
    foreignKey({
      name: 'corrections_action_group_fk',
      columns: [table.tenant_id, table.action_group_id],
      foreignColumns: [action_groups.tenant_id, action_groups.id],
    }),
    index('corrections_tenant_id_item_id_idx').on(table.tenant_id, table.item_id),
    // "What Dawwen learned" and forgetting a workspace's learning (F2.8 Behavior 5).
    index('corrections_tenant_id_workspace_id_created_at_idx').on(
      table.tenant_id,
      table.workspace_id,
      table.created_at,
    ),
    index('corrections_tenant_id_action_group_id_idx').on(table.tenant_id, table.action_group_id),
    // For the keys that come with their tables, and the deletes that follow them (purge, erasure, re-embedding).
    index('corrections_tenant_id_capture_id_idx').on(table.tenant_id, table.capture_id),
    index('corrections_tenant_id_extraction_item_id_idx').on(
      table.tenant_id,
      table.extraction_item_id,
    ),
    index('corrections_tenant_id_embedding_id_idx').on(table.tenant_id, table.embedding_id),
    check(
      'corrections_field_check',
      sql`${table.field} ~ ${sql.raw(`'${CORRECTION_FIELD_PATTERN}'`)}`,
    ),
    check(
      'corrections_context_snippet_check',
      sql`char_length(${table.context_snippet}) BETWEEN 1 AND ${sql.raw(String(CORRECTION_SNIPPET_MAX))}`,
    ),
  ],
);
