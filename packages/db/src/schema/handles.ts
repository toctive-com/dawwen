// SPDX-License-Identifier: AGPL-3.0-only
// The handles of an agent conversation (02-architecture §2.9, E3 F3.2 Behavior 3a, T3.2-20): the server-only map from the
// short handles the model reads and writes (`I12`, `P3`) to the UUIDs they stand for. Kept in Postgres, never in API
// memory, so a handle resolves after a pause and on any replica for as long as the conversation's history shows it.
// Written by the executor only (`issueHandles`, `resolveHandles` in ../handles.ts); never synced (§2.13).
//
// A handle is never reused in its conversation: the number of the next one is one more than the largest of its kind, and
// a row is never deleted while its conversation lives. When the entity is hard-purged (§9.4.1 rule (a), `person.erase`)
// only `entity_id` is emptied, so the handle stays taken and resolves to nothing. The rows go with the conversation.
//
// The foreign key of `conversation_id` comes with `agent_conversations` (T3.1-01), the one of `issued_turn_id` with
// `agent_turns` (T3.1-17): `PENDING_FOREIGN_KEYS` in ../registry.ts.
import { HANDLE_KINDS, handleKindSchema } from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumFrom, instant } from './columns.js';
import { tenants } from './identity.js';
import { tenantPolicy } from './policies.js';

export const agentHandleKind = enumFrom('agent_handle_kind', handleKindSchema);

/** The letter of each kind, for the check that a handle's letter is its kind's. */
const letterOfKind = sql.raw(
  `CASE "agent_handles"."entity_kind" ${Object.entries(HANDLE_KINDS)
    .map(([kind, letter]) => `WHEN '${kind}' THEN '${letter}'`)
    .join(' ')} END`,
);

/** One handle of one conversation (Behavior 3a). */
export const agent_handles = pgTable(
  'agent_handles',
  {
    conversation_id: uuid().notNull(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** The kind's letter and its number in the conversation: `I12`. */
    handle: text().notNull(),
    entity_kind: agentHandleKind().notNull(),
    /** The entity it stands for; NULL once the entity was hard-purged (the handle stays taken). */
    entity_id: uuid(),
    /** The turn whose tool result first showed it. */
    issued_turn_id: uuid().notNull(),
    /**
     * It was first shown inside a tainted result (02 §9.3.1): a `write`/`bulk` call that names it waits for the owner.
     * Set once, when the handle is issued; a later clean result does not clear it.
     */
    tainted: boolean().notNull().default(false),
    created_at: instant().notNull().defaultNow(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    primaryKey({ name: 'agent_handles_pkey', columns: [table.conversation_id, table.handle] }),
    // An entity has one handle per conversation. NULLs are distinct, so purged entities do not collide.
    unique('agent_handles_entity_key').on(
      table.conversation_id,
      table.entity_kind,
      table.entity_id,
    ),
    // The purge of an entity finds its handles in every conversation.
    index('agent_handles_entity_idx').on(table.tenant_id, table.entity_kind, table.entity_id),
    check(
      'agent_handles_handle_check',
      // Numbers from 1, without leading zeros, at most six digits (HANDLE_MAX), after the letter of the kind.
      sql`${table.handle} ~ '^[A-Z][1-9][0-9]{0,5}$' AND left(${table.handle}, 1) = ${letterOfKind}`,
    ),
  ],
);
