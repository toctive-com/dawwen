// SPDX-License-Identifier: AGPL-3.0-only
// The running timer (02-architecture §2.7, E5 F5.7 focus mode, E6 F6.5 manual timers, T5.7-01). A normal LWW table that
// devices write through the focus and timer commands (core `focus/commands.ts`); each active stretch of a session becomes
// a `time_entries` row (time.ts) when it pauses or ends (T5.7-02).
// Devices get the open sessions and those that ended within 90 days (§2.13).
import {
  FOCUS_NEXT_STEP_MAX,
  focusModeSchema,
  focusOutcomeSchema,
  focusStateSchema,
} from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumFrom, id, instant, inWindow, timestamps } from './columns.js';
import { devices, tenants, users } from './identity.js';
import { items } from './items.js';
import { workspaces } from './organization.js';
import { tenantPolicy } from './policies.js';

export const focusMode = enumFrom('focus_mode', focusModeSchema);
export const focusState = enumFrom('focus_state', focusStateSchema);
export const focusOutcome = enumFrom('focus_outcome', focusOutcomeSchema);

/**
 * One focus session (`mode='focus'`, F5.7) or manual timer (`mode='timer'`, F6.5). "One open session per user" is command
 * semantics: `timer.start`, executed on the server against current state, ends any open session at the new start time
 * in the same action group (§2.7, §3.4 rule 4). `focus_sessions_open_key` is the backstop behind it, so two devices that
 * start offline can never leave two open sessions. The CHECKs are `focusSessionHolds` of core, in their order.
 */
export const focus_sessions = pgTable(
  'focus_sessions',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    user_id: uuid().notNull(),
    /** The task in focus; NULL for a timer on no item. */
    item_id: uuid(),
    /** Where the time is logged: the item's workspace, or the one the owner chose for a timer. */
    workspace_id: uuid().notNull(),
    /** The device that started it, which "move it here?" names (F5.7 Behavior 7). */
    device_id: uuid().notNull(),
    mode: focusMode().notNull(),
    started_at: instant().notNull(),
    /** NULL for an open-ended session. */
    planned_end_at: instant(),
    /** Set exactly when `state='ended'`; the sync window reads it, so an open session stays on devices. */
    ended_at: instant(),
    /** Time spent paused so far (prayer, F5.7 Behavior 5), excluded from the logged duration. */
    paused_ms: integer().notNull().default(0),
    /**
     * When the running pause began: set exactly when `state='paused'`. Resuming adds the pause to `paused_ms`; the active
     * stretch before it is already a `time_entries` row (F5.7 Behavior 6).
     */
    paused_at: instant(),
    state: focusState().notNull().default('active'),
    outcome: focusOutcome(),
    /** The "next step" line of the focus screen (F5.7 Behavior 2): the owner's text. */
    next_step: text(),
    /** The session this one continues after a move to another device (F5.7 Behavior 7). */
    continued_from_id: uuid(),
    in_window: inWindow(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('focus_sessions_tenant_id_id_key').on(table.tenant_id, table.id),
    foreignKey({
      name: 'focus_sessions_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'focus_sessions_item_fk',
      columns: [table.tenant_id, table.item_id],
      foreignColumns: [items.tenant_id, items.id],
    }),
    foreignKey({
      name: 'focus_sessions_workspace_fk',
      columns: [table.tenant_id, table.workspace_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    foreignKey({
      name: 'focus_sessions_device_fk',
      columns: [table.tenant_id, table.device_id],
      foreignColumns: [devices.tenant_id, devices.id],
    }),
    foreignKey({
      name: 'focus_sessions_continued_from_fk',
      columns: [table.tenant_id, table.continued_from_id],
      foreignColumns: [table.tenant_id, table.id],
    }),
    // At most one open session per user (§2.7); also how the server finds it.
    uniqueIndex('focus_sessions_open_key')
      .on(table.tenant_id, table.user_id)
      .where(sql`${table.state} <> 'ended'`),
    // "اتعلمت خلصت — تقفل الـ focus؟" when the item is completed elsewhere (F5.7 edge cases).
    // `timer.start` reads the latest end among the owner's sessions: no session starts before it (T5.7-02).
    index('focus_sessions_tenant_id_user_id_ended_at_idx')
      .on(table.tenant_id, table.user_id, table.ended_at)
      .where(sql`${table.state} = 'ended'`),
    index('focus_sessions_tenant_id_item_id_idx')
      .on(table.tenant_id, table.item_id)
      .where(sql`${table.item_id} IS NOT NULL`),
    check(
      'focus_sessions_ended_check',
      sql`(${table.state} = 'ended') = (${table.ended_at} IS NOT NULL)`,
    ),
    check(
      'focus_sessions_outcome_check',
      sql`${table.outcome} IS NULL OR ${table.state} = 'ended'`,
    ),
    check('focus_sessions_ended_at_check', sql`${table.ended_at} >= ${table.started_at}`),
    check(
      'focus_sessions_planned_end_at_check',
      sql`${table.planned_end_at} > ${table.started_at}`,
    ),
    check('focus_sessions_continued_from_check', sql`${table.continued_from_id} <> ${table.id}`),
    check('focus_sessions_paused_ms_check', sql`${table.paused_ms} >= 0`),
    check(
      'focus_sessions_next_step_check',
      sql`char_length(${table.next_step}) BETWEEN 1 AND ${sql.raw(String(FOCUS_NEXT_STEP_MAX))}`,
    ),
    check(
      'focus_sessions_paused_at_check',
      sql`(${table.state} = 'paused') = (${table.paused_at} IS NOT NULL) AND ${table.paused_at} >= ${table.started_at}`,
    ),
  ],
);
