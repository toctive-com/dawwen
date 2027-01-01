// SPDX-License-Identifier: AGPL-3.0-only
// Reminders, notifications and their deliveries, and the scheduled runs that fire them (02-architecture §2.8, §7.2,
// E4 F4.3). `notifications.class`, `body_purged_at` (T3.7-14) and `feedback` (F3.7) come with their tasks.
import {
  deliveryStatusSchema,
  NOTIFICATION_KIND_PATTERN,
  notificationStatusSchema,
  notifyChannelSchema,
  prayerSchema,
  reminderRuleSchema,
  reminderStatusSchema,
  scheduledRunKindSchema,
} from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumFrom, id, instant, inWindow, timestamps } from './columns.js';
import { devices, tenants, users } from './identity.js';
import { items } from './items.js';
import { jobsPolicy, tenantPolicy } from './policies.js';

export const prayer = enumFrom('prayer', prayerSchema);
export const notifyChannel = enumFrom('notify_channel', notifyChannelSchema);
export const reminderRule = enumFrom('reminder_rule', reminderRuleSchema);
export const reminderStatus = enumFrom('reminder_status', reminderStatusSchema);
export const notificationStatus = enumFrom('notification_status', notificationStatusSchema);
export const deliveryStatus = enumFrom('delivery_status', deliveryStatusSchema);
export const scheduledRunKind = enumFrom('scheduled_run_kind', scheduledRunKindSchema);

/** `'a', 'b'` for a CHECK, from a list of core. */
const listOf = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', '));

const CHANNELS = sql`ARRAY[${listOf(notifyChannelSchema.options)}]::text[]`;

/**
 * A reminder on an item (F4.3 Behavior 4). The server fires it through `scheduled_runs`; devices that receive its pushes
 * also schedule it as a local notification, deduped by the reminder's id (Behavior 5). Rule and snooze CHECKs come from
 * core (`reminderRuleHolds`, `snoozeHolds`), which `DEVICE_ROWS.reminders` applies on devices.
 */
export const reminders = pgTable(
  'reminders',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    item_id: uuid().notNull(),
    /** The next time it fires, computed from the rule in the owner's time zone. */
    fire_at: instant().notNull(),
    rule: reminderRule().notNull(),
    /** Minutes before the due time (`relative_to_due`) or after the prayer (`prayer_anchor`). */
    offset_min: integer(),
    /** The prayer of a `prayer_anchor` reminder. */
    anchor: prayer(),
    /** Channels the owner chose for this reminder; empty: those of the delivery policy (Behavior 6). */
    channel_pref: text().array().notNull().default([]),
    status: reminderStatus().notNull().default('scheduled'),
    snoozed_until: instant(),
    /**
     * When it stopped waiting: the last change of a `fired` or `cancelled` reminder, NULL while it waits. Only the
     * window of §2.13 reads it ("scheduled or snoozed, or fired/cancelled within 30 days"); the sweep keeps a row
     * without it on devices.
     */
    finished_at: instant().generatedAlwaysAs(
      sql`CASE WHEN status IN ('fired', 'cancelled') THEN updated_at END`,
    ),
    in_window: inWindow(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'reminders_item_fk',
      columns: [table.tenant_id, table.item_id],
      foreignColumns: [items.tenant_id, items.id],
    }),
    index('reminders_tenant_id_item_id_idx').on(table.tenant_id, table.item_id),
    check(
      'reminders_rule_check',
      sql`CASE ${table.rule}
        WHEN 'absolute' THEN ${table.offset_min} IS NULL AND ${table.anchor} IS NULL
        WHEN 'relative_to_due' THEN ${table.anchor} IS NULL AND (${table.offset_min} IS NULL OR ${table.offset_min} >= 0)
        WHEN 'prayer_anchor' THEN ${table.anchor} IS NOT NULL AND ${table.offset_min} IS NOT NULL
        ELSE false
      END`,
    ),
    check(
      'reminders_snooze_check',
      sql`${table.status} <> 'snoozed' OR ${table.snoozed_until} IS NOT NULL`,
    ),
    check('reminders_channel_pref_check', sql`${table.channel_pref} <@ ${CHANNELS}`),
  ],
);

/**
 * The owner's notification inbox (F4.3 Behavior 8). Written by the server; a device changes only `read_at` and
 * `status='dismissed'` (commands `notification.read`/`dismiss`). Unique `dedupe_key`: one notification per cause, also
 * when the worker restarts (AC 2).
 */
export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    user_id: uuid().notNull(),
    /** `NOTIFICATION_KIND_PATTERN`; the class registry of `packages/notify` knows the kinds (T3.7-14). */
    kind: text().notNull(),
    /** `title`, `body` and `payload` are emptied after 30 days (§9.4.1); the row stays for counts. */
    title: text(),
    body: text(),
    /** A route of the app, such as `/items/<id>`. */
    deep_link: text(),
    payload: jsonb().$type<Record<string, unknown>>(),
    /** That of the item, 1 the highest; quiet hours let only 1 through (F4.3 Behavior 6). */
    priority: smallint(),
    channels: text().array().notNull().default([]),
    dedupe_key: text().notNull(),
    status: notificationStatus().notNull().default('queued'),
    sent_at: instant(),
    read_at: instant(),
    /** `{type, id}` of what it is about, such as the reminder or the item. */
    related_entity: jsonb().$type<{ type: string; id: string }>(),
    in_window: inWindow(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('notifications_tenant_id_id_key').on(table.tenant_id, table.id),
    unique('notifications_tenant_id_dedupe_key_key').on(table.tenant_id, table.dedupe_key),
    foreignKey({
      name: 'notifications_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    index('notifications_tenant_id_user_id_created_at_idx').on(
      table.tenant_id,
      table.user_id,
      table.created_at,
    ),
    check(
      'notifications_kind_check',
      sql`${table.kind} ~ ${sql.raw(`'${NOTIFICATION_KIND_PATTERN}'`)}`,
    ),
    check('notifications_priority_check', sql`${table.priority} BETWEEN 1 AND 4`),
    check('notifications_channels_check', sql`${table.channels} <@ ${CHANNELS}`),
    check('notifications_dedupe_key_check', sql`${table.dedupe_key} <> ''`),
    check(
      'notifications_read_check',
      sql`${table.status} <> 'read' OR ${table.read_at} IS NOT NULL`,
    ),
  ],
);

/**
 * One send of a notification on one channel, to one device when the channel has devices (F4.3 Behavior 6a). Server-only;
 * Expo receipts update `status`. Unique per notification, channel and device, so a retried send is the same row.
 */
export const notification_deliveries = pgTable(
  'notification_deliveries',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    notification_id: uuid().notNull(),
    /** NULL for channels without devices (email, WhatsApp). */
    device_id: uuid(),
    channel: notifyChannel().notNull(),
    /** The provider's id of the send (an Expo ticket id), to match its receipt. */
    provider_message_id: text(),
    status: deliveryStatus().notNull(),
    /** The provider's error code, such as `DeviceNotRegistered`. Never the content. */
    error: text(),
    at: instant().notNull().defaultNow(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'notification_deliveries_notification_fk',
      columns: [table.tenant_id, table.notification_id],
      foreignColumns: [notifications.tenant_id, notifications.id],
    }),
    foreignKey({
      name: 'notification_deliveries_device_fk',
      columns: [table.tenant_id, table.device_id],
      foreignColumns: [devices.tenant_id, devices.id],
    }),
    unique('notification_deliveries_target_key')
      .on(table.tenant_id, table.notification_id, table.channel, table.device_id)
      .nullsNotDistinct(),
    index('notification_deliveries_tenant_id_provider_message_id_idx').on(
      table.tenant_id,
      table.provider_message_id,
    ),
  ],
);

/**
 * The next time of each scheduled job, in UTC (§7.2). `scheduler.tick` takes the due rows `FOR UPDATE SKIP LOCKED`,
 * enqueues the job with `singletonKey = <id>:<next_run_at>` and moves `next_run_at` on; NULL: nothing to run. One row
 * per user, kind and rule. Server-only. `dawwen_ops` reads the rows of every tenant (`jobs`), to find the tenants with
 * runs due; the payload holds ids and kinds only.
 */
export const scheduled_runs = pgTable(
  'scheduled_runs',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    user_id: uuid().notNull(),
    /** What the kind runs for: the reminder of a `reminder` run, the `nudge_rules` row of a nudge. */
    rule_id: uuid(),
    kind: scheduledRunKind().notNull(),
    next_run_at: instant(),
    last_run_at: instant(),
    /** Ids, kinds and numbers only, never text a user wrote: `dawwen_ops` reads it in every tenant (`jobs`). */
    payload: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    /** Raised by every change, so a tick that read an older row does not move it. */
    lock_version: integer().notNull().default(0),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    jobsPolicy(),
    foreignKey({
      name: 'scheduled_runs_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    unique('scheduled_runs_rule_key')
      .on(table.tenant_id, table.user_id, table.kind, table.rule_id)
      .nullsNotDistinct(),
    index('scheduled_runs_next_run_at_idx')
      .on(table.next_run_at)
      .where(sql`${table.next_run_at} IS NOT NULL`),
    check(
      'scheduled_runs_rule_check',
      sql`${table.kind} <> 'reminder' OR ${table.rule_id} IS NOT NULL`,
    ),
    check('scheduled_runs_lock_version_check', sql`${table.lock_version} >= 0`),
  ],
);
