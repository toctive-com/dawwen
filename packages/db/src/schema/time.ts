// SPDX-License-Identifier: AGPL-3.0-only
// Logged time (02-architecture §2.7, E6 F6.5, E5 F5.7): finished spans only; the running timer is a `focus_sessions` row
// (focus.ts). Insert-only (§3.4 rule 7): an edit or a trim inserts a replacement that voids the old row. Pulled forward
// from T6.5-01 by T5.7-02, whose focus commands write the first rows; `plan_entry_id` comes with F6.5 once
// `plan_entries` exists.
import { TIME_ENTRY_NOTE_MAX, timeEntrySourceSchema } from '@dawwen/core';
import { sql } from 'drizzle-orm';
import { check, foreignKey, index, pgTable, real, text, unique, uuid } from 'drizzle-orm/pg-core';
import { enumFrom, id, instant, inWindow, timestamps } from './columns.js';
import { calendar_links } from './external-calendars.js';
import { focus_sessions } from './focus.js';
import { tenants, users } from './identity.js';
import { items } from './items.js';
import { workspaces } from './organization.js';
import { tenantPolicy } from './policies.js';

export const timeEntrySource = enumFrom('time_entry_source', timeEntrySourceSchema);

/**
 * One finished span of work on a workspace, and maybe an item. A focus session writes one row per active stretch (F5.7
 * Behavior 6): the pauses are the gaps between them. The CHECKs are `timeEntryHolds` of core, in their order.
 */
export const time_entries = pgTable(
  'time_entries',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    user_id: uuid().notNull(),
    /** Where the time is logged; stays when the item moves (F6.5 edge cases: history is history). */
    workspace_id: uuid().notNull(),
    item_id: uuid(),
    /** The calendar event the time was spent in (`source='calendar'`, F6.5 Behavior 1), written by the server. */
    calendar_link_id: uuid(),
    /** The focus session or timer that logged it. */
    focus_session_id: uuid(),
    started_at: instant().notNull(),
    ended_at: instant().notNull(),
    source: timeEntrySource().notNull(),
    /** 1 for what the owner logged; 0.5 for an abandoned session (F5.7 edge cases), 0.6 for `inferred` (F6.5). */
    confidence: real().notNull().default(1),
    /** The owner's text: «وقفت عند…» of a stopped session (F5.7 Behavior 6), or a retroactive log. */
    note: text(),
    /** Set once, when the owner confirms an `inferred` entry (F6.5 Behavior 4). */
    confirmed_at: instant(),
    /** The entry this one replaces (an edit or a trim, F6.5 Behavior 5). */
    voids_entry_id: uuid(),
    in_window: inWindow(),
    /** Set once: the tombstone of an undo. */
    deleted_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('time_entries_tenant_id_id_key').on(table.tenant_id, table.id),
    foreignKey({
      name: 'time_entries_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'time_entries_workspace_fk',
      columns: [table.tenant_id, table.workspace_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    foreignKey({
      name: 'time_entries_item_fk',
      columns: [table.tenant_id, table.item_id],
      foreignColumns: [items.tenant_id, items.id],
    }),
    // A disconnected calendar's links are deleted (02 §13): the time stays and loses only its link. Migration 0041
    // narrows the action to `SET NULL (calendar_link_id)` (Postgres 15+), which drizzle cannot say: the plain form
    // would empty `tenant_id` too. The insert-only trigger allows exactly that change.
    foreignKey({
      name: 'time_entries_calendar_link_fk',
      columns: [table.tenant_id, table.calendar_link_id],
      foreignColumns: [calendar_links.tenant_id, calendar_links.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'time_entries_focus_session_fk',
      columns: [table.tenant_id, table.focus_session_id],
      foreignColumns: [focus_sessions.tenant_id, focus_sessions.id],
    }),
    foreignKey({
      name: 'time_entries_voids_entry_fk',
      columns: [table.tenant_id, table.voids_entry_id],
      foreignColumns: [table.tenant_id, table.id],
    }),
    // Reports read a user's spans by time (F6.5 Behavior 8).
    index('time_entries_tenant_id_user_id_started_at_idx').on(
      table.tenant_id,
      table.user_id,
      table.started_at,
    ),
    // The focus commands read the stretches a session logged.
    index('time_entries_tenant_id_focus_session_id_idx')
      .on(table.tenant_id, table.focus_session_id)
      .where(sql`${table.focus_session_id} IS NOT NULL`),
    index('time_entries_tenant_id_item_id_idx')
      .on(table.tenant_id, table.item_id)
      .where(sql`${table.item_id} IS NOT NULL`),
    // The key a link's deletion checks (F4.6: a disconnected calendar's links go).
    index('time_entries_tenant_id_calendar_link_id_idx')
      .on(table.tenant_id, table.calendar_link_id)
      .where(sql`${table.calendar_link_id} IS NOT NULL`),
    check('time_entries_span_check', sql`${table.ended_at} > ${table.started_at}`),
    check('time_entries_confidence_check', sql`${table.confidence} BETWEEN 0 AND 1`),
    check('time_entries_voids_entry_check', sql`${table.voids_entry_id} <> ${table.id}`),
    check(
      'time_entries_note_check',
      sql`char_length(${table.note}) BETWEEN 1 AND ${sql.raw(String(TIME_ENTRY_NOTE_MAX))}`,
    ),
  ],
);
