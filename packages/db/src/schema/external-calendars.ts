// SPDX-License-Identifier: AGPL-3.0-only
// Connected external calendars (02-architecture §2.10, §2.13, §2.14.3, E4 F4.6, T4.6-02): the accounts, their calendars,
// the imported events and the links between provider events and items. External events are never items (F4.6
// Behavior 4): they live in `calendar_events` until the owner acts on one, which promotes it to an item with a link.
// The provider adapters and the sync worker that write these rows are other F4.6 tasks.
import {
  CALENDAR_NAME_MAX,
  calendarAccountStatusSchema,
  calendarEventStatusSchema,
  calendarLinkOriginSchema,
  calendarAccountProviderSchema,
  calendarResponseSchema,
  calendarSyncDirectionSchema,
} from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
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
import { bytea, citext, enumFrom, id, instant, inWindow, timestamps } from './columns.js';
import { tenant_secrets, tenants, users } from './identity.js';
import { items } from './items.js';
import { workspaceColor, workspaces } from './organization.js';
import { tenantPolicy } from './policies.js';

export const calendarAccountProvider = enumFrom('calendar_provider', calendarAccountProviderSchema);
export const calendarAccountStatus = enumFrom(
  'calendar_account_status',
  calendarAccountStatusSchema,
);
export const calendarSyncDirection = enumFrom(
  'calendar_sync_direction',
  calendarSyncDirectionSchema,
);
export const calendarEventStatus = enumFrom('calendar_event_status', calendarEventStatusSchema);
export const calendarResponse = enumFrom('calendar_response', calendarResponseSchema);
export const calendarLinkOrigin = enumFrom('calendar_link_origin', calendarLinkOriginSchema);

/** The longest `last_error` of an account: a provider code and a short reason, never a token. */
const LAST_ERROR_MAX = sql.raw('500');

/**
 * One connected provider account of a user (F4.6 Behavior 2). Server-only: devices see its calendars, never the account.
 * The credentials (OAuth refresh token, CalDAV app password) are envelope-encrypted in `tenant_secrets`
 * (`kind='calendar_oauth'`, §9), like the speech keys (T0.9-09): never synced, logged or returned.
 */
export const calendar_accounts = pgTable(
  'calendar_accounts',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    user_id: uuid().notNull(),
    provider: calendarAccountProvider().notNull(),
    /** The address of the account, which the adapter reads for its own attendee entries (F4.6 Behavior 4 and 5). */
    account_email: citext().notNull(),
    /** The credentials; NULL once disconnected, when they are revoked and deleted (F4.6 Behavior 7). */
    secret_id: uuid(),
    status: calendarAccountStatus().notNull().default('connected'),
    /** What went wrong last, for Settings › Calendars: a code and a short reason, never a token. */
    last_error: text(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('calendar_accounts_tenant_id_id_key').on(table.tenant_id, table.id),
    // Connecting an account again reconnects it, with its calendars.
    unique('calendar_accounts_tenant_id_user_id_provider_account_email_key').on(
      table.tenant_id,
      table.user_id,
      table.provider,
      table.account_email,
    ),
    foreignKey({
      name: 'calendar_accounts_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'calendar_accounts_secret_fk',
      columns: [table.tenant_id, table.secret_id],
      foreignColumns: [tenant_secrets.tenant_id, tenant_secrets.id],
    }),
    check(
      'calendar_accounts_secret_check',
      sql`${table.secret_id} IS NOT NULL OR ${table.status} = 'disconnected'`,
    ),
    check('calendar_accounts_account_email_check', sql`char_length(${table.account_email}) >= 3`),
    check(
      'calendar_accounts_last_error_check',
      sql`char_length(${table.last_error}) BETWEEN 1 AND ${LAST_ERROR_MAX}`,
    ),
  ],
);

/**
 * One calendar of a connected account (§2.10). Devices get every calendar of their user and change only its mapping
 * (`workspace_id`, `color`). D-068: plan blocks go only to the one calendar per account with `is_dawwen_target`, which
 * Dawwen creates and always writes to; D-081: another calendar is written to only after the owner opted it in
 * (`sync_direction='read_write'`). Both change only through the owner-only online commands `calendar.setTarget` and
 * `calendar.setWriteAccess`. The cursor and the push channel never leave the server.
 */
export const calendars = pgTable(
  'calendars',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** The owner, copied from the account; never changes (§2.1). */
    user_id: uuid().notNull(),
    account_id: uuid().notNull(),
    /** The provider's id of the calendar. */
    external_id: text().notNull(),
    name: text().notNull(),
    /** Where its events file (F4.6 Behavior 3); NULL: Personal. */
    workspace_id: uuid(),
    sync_direction: calendarSyncDirection().notNull().default('read'),
    is_dawwen_target: boolean().notNull().default(false),
    /** Google `syncToken`, Graph delta link or CalDAV sync token; NULL before the first full sync. */
    sync_token: text(),
    /** The Google channel or Graph subscription that pushes changes (§2.1.1 `resolve_calendar_channel`). */
    push_channel_id: text(),
    /** A hash of the channel's token (Google) or `clientState` (Graph), which every push must match. */
    push_token_hash: bytea(),
    /** When the channel ends; the renewal job renews it a day before (F4.6 Behavior 4). */
    push_expires_at: instant(),
    /** NULL: the color of its workspace. */
    color: workspaceColor(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('calendars_tenant_id_id_key').on(table.tenant_id, table.id),
    unique('calendars_tenant_id_account_id_external_id_key').on(
      table.tenant_id,
      table.account_id,
      table.external_id,
    ),
    foreignKey({
      name: 'calendars_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    // Disconnecting deletes the account's calendars with their events and links (F4.6 Behavior 7).
    foreignKey({
      name: 'calendars_account_fk',
      columns: [table.tenant_id, table.account_id],
      foreignColumns: [calendar_accounts.tenant_id, calendar_accounts.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'calendars_workspace_fk',
      columns: [table.tenant_id, table.workspace_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    // D-068: one "Dawwen" calendar per account.
    uniqueIndex('calendars_dawwen_target_key')
      .on(table.tenant_id, table.account_id)
      .where(sql`${table.is_dawwen_target}`),
    // A push names its channel before the tenant is known (§2.1.1); the provider's ids are unique, ours too.
    uniqueIndex('calendars_push_channel_id_key')
      .on(table.push_channel_id)
      .where(sql`${table.push_channel_id} IS NOT NULL`),
    // `calendarHolds` of core: the "Dawwen" calendar is always written to (D-068).
    check(
      'calendars_dawwen_target_check',
      sql`NOT ${table.is_dawwen_target} OR ${table.sync_direction} = 'read_write'`,
    ),
    // A channel has its token and its end, or there is none.
    check(
      'calendars_push_check',
      sql`(${table.push_channel_id} IS NULL) = (${table.push_token_hash} IS NULL) AND (${table.push_channel_id} IS NULL) = (${table.push_expires_at} IS NULL)`,
    ),
    check(
      'calendars_name_check',
      sql`char_length(${table.name}) BETWEEN 1 AND ${sql.raw(String(CALENDAR_NAME_MAX))}`,
    ),
    check('calendars_external_id_check', sql`${table.external_id} <> ''`),
    check('calendars_push_channel_id_check', sql`${table.push_channel_id} <> ''`),
  ],
);

/**
 * One imported event, or one instance of an imported series, inside the server window of −60 … +180 days (F4.6
 * Behavior 4; the column list there is the normative one). Written by the sync worker only; devices get the events of
 * −60 … +60 days, which `sync.window_sweep` keeps in `in_window` as rows enter the forward edge and leave the back one.
 * `organizer_is_self` is the D-073 taint flag, computed by the adapter from provider-asserted facts on every upsert; it
 * has no default, so no writer can forget it. Title, description and location are someone else's text (§9.3.1).
 */
export const calendar_events = pgTable(
  'calendar_events',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** The owner, copied from the calendar; never changes (§2.1). */
    user_id: uuid().notNull(),
    calendar_id: uuid().notNull(),
    /** From the calendar's mapping; NULL: Personal. */
    workspace_id: uuid(),
    provider_event_id: text().notNull(),
    /** The iCalendar UID, with `original_start` the key that shows one meeting of two calendars once. */
    ical_uid: text(),
    /** The provider's series of an instance. */
    recurring_event_id: text(),
    /** The instance key (RECURRENCE-ID): the start of the occurrence before any move. */
    original_start: instant(),
    title: text(),
    description: text(),
    location: text(),
    start_at: instant().notNull(),
    end_at: instant().notNull(),
    all_day: boolean().notNull().default(false),
    /** The time zone the event was made in, shown in its details (F4.6 Behavior 8). */
    source_tz: text(),
    status: calendarEventStatus().notNull().default('confirmed'),
    /** NULL: the owner is not an attendee. */
    my_response: calendarResponse(),
    attendee_count: integer().notNull().default(0),
    /** D-073: true only for the owner's own events that the provider asserts (F4.6 Behavior 4). */
    organizer_is_self: boolean().notNull(),
    etag: text(),
    /** The item that the owner made of the event (F4.6 Behavior 4, Promotion). */
    promoted_item_id: uuid(),
    in_window: inWindow(),
    ...timestamps(),
    deleted_at: instant(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('calendar_events_tenant_id_id_key').on(table.tenant_id, table.id),
    unique('calendar_events_tenant_id_calendar_id_provider_event_id_key').on(
      table.tenant_id,
      table.calendar_id,
      table.provider_event_id,
    ),
    foreignKey({
      name: 'calendar_events_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'calendar_events_calendar_fk',
      columns: [table.tenant_id, table.calendar_id],
      foreignColumns: [calendars.tenant_id, calendars.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'calendar_events_workspace_fk',
      columns: [table.tenant_id, table.workspace_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    foreignKey({
      name: 'calendar_events_promoted_item_fk',
      columns: [table.tenant_id, table.promoted_item_id],
      foreignColumns: [items.tenant_id, items.id],
    }),
    // `calendar.busy(range)` and the calendar view read a user's events by time (F4.6 Behavior 6).
    index('calendar_events_tenant_id_user_id_start_at_idx').on(
      table.tenant_id,
      table.user_id,
      table.start_at,
    ),
    // One meeting in two connected calendars shows once (F4.6 edge cases).
    index('calendar_events_tenant_id_ical_uid_idx')
      .on(table.tenant_id, table.ical_uid, table.original_start)
      .where(sql`${table.ical_uid} IS NOT NULL`),
    // An occurrence exception finds its instance by `(recurring_event_id, original_start)`.
    index('calendar_events_tenant_id_calendar_id_recurring_event_id_idx')
      .on(table.tenant_id, table.calendar_id, table.recurring_event_id, table.original_start)
      .where(sql`${table.recurring_event_id} IS NOT NULL`),
    index('calendar_events_tenant_id_promoted_item_id_idx')
      .on(table.tenant_id, table.promoted_item_id)
      .where(sql`${table.promoted_item_id} IS NOT NULL`),
    check('calendar_events_end_at_check', sql`${table.end_at} >= ${table.start_at}`),
    check('calendar_events_attendee_count_check', sql`${table.attendee_count} >= 0`),
    // An instance has its series and its key; an event of its own has neither.
    check(
      'calendar_events_instance_check',
      sql`(${table.recurring_event_id} IS NULL) = (${table.original_start} IS NULL)`,
    ),
    check('calendar_events_provider_event_id_check', sql`${table.provider_event_id} <> ''`),
  ],
);

/**
 * A provider event that is an item (§2.10, §2.14.3): a promoted import (`origin='external'`) or an event Dawwen wrote
 * (`origin='dawwen'`). With `recurring_event_id` and `instance_key` a link maps one instance of a series, otherwise the
 * whole event or series (F4.6 Behavior 5). Written by the server only.
 */
export const calendar_links = pgTable(
  'calendar_links',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** The owner, copied from the calendar; never changes (§2.1). */
    user_id: uuid().notNull(),
    calendar_id: uuid().notNull(),
    item_id: uuid().notNull(),
    external_event_id: text().notNull(),
    /** The provider's series of a linked instance. */
    recurring_event_id: text(),
    /** The original start of a linked instance (its RECURRENCE-ID). */
    instance_key: instant(),
    /** The provider's version at the last sync: an edit on both sides keeps the external one (F4.6 Behavior 5). */
    etag: text(),
    last_synced_at: instant(),
    origin: calendarLinkOrigin().notNull(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('calendar_links_tenant_id_id_key').on(table.tenant_id, table.id),
    // One link per provider event, or per instance of it: a series and its overrides can share the event id (a CalDAV
    // UID), and two promoted occurrences of one series share the series id. NULL is a value here, so the whole
    // series is linked once.
    unique('calendar_links_event_instance_key')
      .on(table.tenant_id, table.calendar_id, table.external_event_id, table.instance_key)
      .nullsNotDistinct(),
    foreignKey({
      name: 'calendar_links_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'calendar_links_calendar_fk',
      columns: [table.tenant_id, table.calendar_id],
      foreignColumns: [calendars.tenant_id, calendars.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'calendar_links_item_fk',
      columns: [table.tenant_id, table.item_id],
      foreignColumns: [items.tenant_id, items.id],
    }),
    // An item's links: the same meeting in two calendars is one item with two links (F4.6 edge cases).
    index('calendar_links_tenant_id_item_id_idx').on(table.tenant_id, table.item_id),
    check(
      'calendar_links_instance_check',
      sql`${table.instance_key} IS NULL OR ${table.recurring_event_id} IS NOT NULL`,
    ),
    check('calendar_links_external_event_id_check', sql`${table.external_event_id} <> ''`),
  ],
);
