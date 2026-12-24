// SPDX-License-Identifier: AGPL-3.0-only
// The security alert class (06-quality §8.3, F0.8): what the worker rule over `security_events` sent to the owner, so
// that it sends a kind of one device at most once an hour, and where it stopped reading.
import { alertChannelSchema, alertDeliverySchema } from '@dawwen/core';
import { check, foreignKey, index, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { enumFrom, id, instant } from './columns.js';
import { devices, securityEventKind, tenants } from './identity.js';
import { tenantPolicy } from './policies.js';

export const alertDelivery = enumFrom('alert_delivery', alertDeliverySchema);
export const alertChannel = enumFrom('alert_channel', alertChannelSchema);

const tenantId = () =>
  uuid()
    .notNull()
    .references(() => tenants.id);

/**
 * One alert. Alerts of the system tenant (sign-in failures before a tenant is known) go to the operator. Later events
 * of the same kind and device within the hour only count in `repeats`.
 */
export const security_alerts = pgTable(
  'security_alerts',
  {
    id: id(),
    tenant_id: tenantId(),
    /** The `id` of the row of infra/alerts/security.yaml. */
    rule: text().notNull(),
    kind: securityEventKind().notNull(),
    /** Null when the alert is about the tenant, such as a burst of failed sign-ins. */
    device_id: uuid(),
    first_event_at: instant().notNull(),
    last_event_at: instant().notNull(),
    /** The events that made it fire. */
    events: integer().notNull(),
    /** Events of the same kind and device after it, inside the hour of dedupe. */
    repeats: integer().notNull().default(0),
    email: alertDelivery().notNull(),
    push: alertDelivery().notNull(),
    fired_at: instant().notNull(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'security_alerts_device_fk',
      columns: [table.tenant_id, table.device_id],
      foreignColumns: [devices.tenant_id, devices.id],
    }),
    check('security_alerts_events_check', sql`${table.events} > 0 AND ${table.repeats} >= 0`),
    index('security_alerts_tenant_id_kind_fired_at_idx').on(
      table.tenant_id,
      table.kind,
      table.fired_at,
    ),
  ],
);

/**
 * One email or push of security alerts, written in the transaction that records its alerts and sent after the commit:
 * an outbox, so that a crash before the send or a provider that fails does not lose it. The worker tries again with the
 * same idempotency key for 24 hours, then empties `payload`, which holds the address and the text.
 */
export const security_alert_messages = pgTable(
  'security_alert_messages',
  {
    id: id(),
    tenant_id: tenantId(),
    channel: alertChannel().notNull(),
    /** The alerts that it carries. The first one's channel status follows the message; the others are `collapsed`. */
    alerts: uuid().array().notNull(),
    /** The mail or the push as it goes out. Null once it is sent or given up. */
    payload: jsonb().$type<Record<string, unknown>>(),
    /** `pending`, `sent` or `failed`. */
    status: alertDelivery().notNull(),
    attempts: integer().notNull().default(0),
    /** When the worker tries again. Null: no more attempts. */
    next_attempt_at: instant(),
    created_at: instant().notNull(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    check(
      'security_alert_messages_status_check',
      sql`${table.status} IN ('pending', 'sent', 'failed') AND ${table.attempts} >= 0`,
    ),
    index('security_alert_messages_tenant_id_next_attempt_at_idx').on(
      table.tenant_id,
      table.next_attempt_at,
    ),
    index('security_alert_messages_tenant_id_channel_created_at_idx').on(
      table.tenant_id,
      table.channel,
      table.created_at,
    ),
  ],
);

/** Where the rule stopped reading `security_events` of a tenant. A restart goes on from there. */
export const security_alert_cursors = pgTable(
  'security_alert_cursors',
  {
    tenant_id: tenantId().primaryKey(),
    evaluated_until: instant().notNull(),
  },
  (table) => [tenantPolicy(table.tenant_id)],
);
