// SPDX-License-Identifier: AGPL-3.0-only
// What Dawwen remembers about people and workspaces (02-architecture §2.6, E3 F3.6, D-052, D-090, D-102).
import {
  factSensitivitySchema,
  MEMORY_FACT_MAX,
  memoryFactStatusSchema,
  memorySubjectTypeSchema,
} from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  real,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { captures } from './captures.js';
import { enumFrom, id, instant, timestamps } from './columns.js';
import { tenants, users } from './identity.js';
import { items } from './items.js';
import { type Actor, workspaces } from './organization.js';
import { people } from './people.js';
import { tenantPolicy } from './policies.js';

export const memorySubjectType = enumFrom('memory_subject_type', memorySubjectTypeSchema);
export const factSensitivity = enumFrom('fact_sensitivity', factSensitivitySchema);
export const memoryFactStatus = enumFrom('memory_fact_status', memoryFactStatusSchema);

/**
 * Who stored a fact. The one shape of a fact that the owner told the agent or typed (§2.6, §3.4 rule 13): the server
 * builds it from the confirmed turn or the UI session, never from model output or a client payload.
 */
export interface MemoryFactActor extends Actor {
  ref?: {
    via?: 'ui' | 'agent_instruction';
    /** `tap` for every sensitive fact that the agent carried (D-090). */
    confirmed?: 'ui' | 'instruction' | 'tap';
    /** The un-tainted turn in which the owner gave the instruction; only with `via='agent_instruction'`. */
    turn_id?: string;
    [key: string]: unknown;
  };
}

const kind = (column: unknown) => sql`${column}->>'kind'`;
const ref = (column: unknown, key: string) => sql`${column}->'ref'->>${sql.raw(`'${key}'`)}`;

/**
 * Server-written. Pipeline and agent writers insert `suggested` facts only; health, religion and political facts are
 * stored only by the owner's explicit, confirmed act, as `sensitive` and `accepted` (D-052, D-090). Devices receive
 * the normal, undecided or accepted, live facts of their user (§2.13), and every fact is in export and erasure.
 */
export const memory_facts = pgTable(
  'memory_facts',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** The user whose item or capture produced the fact. */
    user_id: uuid().notNull(),
    /** The workspace that the fact belongs to, which deletes it with itself. NULL: the fact is portfolio-wide. */
    workspace_id: uuid(),
    subject_type: memorySubjectType().notNull(),
    /** A person or a workspace, by `subject_type`; the key is on `person_id` or `workspace_id`. */
    subject_id: uuid().notNull(),
    /**
     * `subject_id` when the fact is about a person, for the foreign key that deletes the fact with the person: a fact
     * written while `person.erase` runs cannot outlive it, nor name another tenant's person (§9.6(c)).
     */
    person_id: uuid().generatedAlwaysAs(sql`CASE WHEN subject_type = 'person' THEN subject_id END`),
    /** "بتفضّل التواصل على الإيميل". */
    fact: text().notNull(),
    /** The item that holds what the owner said; a fact goes when its sources are purged (§9.4.1). */
    source_item_id: uuid().notNull(),
    source_capture_id: uuid(),
    confidence: real().notNull().default(1),
    sensitivity: factSensitivity().notNull().default('normal'),
    /** The owner let the AI use this sensitive fact (D-102); only the command `memory.setAiUse` sets it. */
    ai_use_allowed: boolean().notNull().default(false),
    status: memoryFactStatus().notNull().default('suggested'),
    /** When the owner accepted or rejected the suggestion. */
    decided_at: instant(),
    created_by: jsonb().$type<MemoryFactActor>().notNull(),
    /** "الأسبوع ده": hidden after this moment (F3.6). */
    expires_at: instant(),
    deleted_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'memory_facts_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'memory_facts_person_fk',
      columns: [table.tenant_id, table.person_id],
      foreignColumns: [people.tenant_id, people.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'memory_facts_workspace_fk',
      columns: [table.tenant_id, table.workspace_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    foreignKey({
      name: 'memory_facts_source_item_fk',
      columns: [table.tenant_id, table.source_item_id],
      foreignColumns: [items.tenant_id, items.id],
    }),
    foreignKey({
      name: 'memory_facts_source_capture_fk',
      columns: [table.tenant_id, table.source_capture_id],
      foreignColumns: [captures.tenant_id, captures.id],
    }),
    // The person page, `people.get` and `person.erase` find the facts of a subject; the cascade finds a person's.
    index('memory_facts_tenant_id_subject_idx').on(
      table.tenant_id,
      table.subject_type,
      table.subject_id,
    ),
    index('memory_facts_tenant_id_person_id_idx')
      .on(table.tenant_id, table.person_id)
      .where(sql`${table.person_id} IS NOT NULL`),
    // Purging an item or a capture deletes the facts that came from it.
    index('memory_facts_tenant_id_source_item_id_idx').on(table.tenant_id, table.source_item_id),
    index('memory_facts_tenant_id_source_capture_id_idx')
      .on(table.tenant_id, table.source_capture_id)
      .where(sql`${table.source_capture_id} IS NOT NULL`),
    check(
      'memory_facts_fact_check',
      sql`char_length(${table.fact}) BETWEEN 1 AND ${sql.raw(String(MEMORY_FACT_MAX))}`,
    ),
    check('memory_facts_confidence_check', sql`${table.confidence} BETWEEN 0 AND 1`),
    check(
      'memory_facts_workspace_check',
      sql`${table.subject_type} <> 'workspace' OR ${table.workspace_id} = ${table.subject_id}`,
    ),
    // D-052, D-090: a sensitive fact is never a suggestion and never written by the pipeline or the agent alone; one
    // that the agent carried needs the owner's tap.
    check(
      'memory_facts_sensitivity_check',
      sql`${table.sensitivity} = 'normal' OR (${kind(table.created_by)} = 'user' AND ${table.status} = 'accepted' AND ${ref(table.created_by, 'confirmed')} IS DISTINCT FROM 'instruction')`,
    ),
    // D-102: normal facts have no such flag.
    check(
      'memory_facts_ai_use_check',
      sql`NOT ${table.ai_use_allowed} OR ${table.sensitivity} = 'sensitive'`,
    ),
    check(
      'memory_facts_decided_check',
      sql`${table.status} <> 'suggested' OR ${table.decided_at} IS NULL`,
    ),
    // §2.6: the single shape of an owner-instructed fact.
    check(
      'memory_facts_created_by_check',
      sql`${kind(table.created_by)} IS NOT NULL AND ${kind(table.created_by)} IN ('user', 'agent', 'pipeline', 'system', 'external') AND (${kind(table.created_by)} <> 'user' OR ${ref(table.created_by, 'via')} IS NULL OR (${ref(table.created_by, 'via')} = 'ui' AND ${ref(table.created_by, 'confirmed')} = 'ui' AND ${ref(table.created_by, 'turn_id')} IS NULL) OR (${ref(table.created_by, 'via')} = 'agent_instruction' AND ${ref(table.created_by, 'confirmed')} IN ('instruction', 'tap') AND ${ref(table.created_by, 'turn_id')} IS NOT NULL))`,
    ),
  ],
);
