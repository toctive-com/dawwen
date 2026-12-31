// SPDX-License-Identifier: AGPL-3.0-only
// Ramadan, the Eids and days off (02-architecture §2.7, E7 F7.2). The single source of these dates: `seasons` never is.
import {
  CALENDAR_OVERRIDE_NAME_MAX,
  calendarOverrideKindSchema,
  HOLIDAY_KEY_MAX,
  HOLIDAY_KEY_PATTERN,
  calendarOverrideSourceSchema,
  SYSTEM_TENANT_ID,
} from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  jsonb,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumFrom, id, instant, inWindow, timestamps } from './columns.js';
import { tenants, users } from './identity.js';
import { type Actor, workspaces } from './organization.js';
import { systemReadablePolicies } from './policies.js';

export const calendarOverrideKind = enumFrom('calendar_override_kind', calendarOverrideKindSchema);
export const calendarOverrideSource = enumFrom(
  'calendar_override_source',
  calendarOverrideSourceSchema,
);

const SYSTEM = sql.raw(`'${SYSTEM_TENANT_ID}'::uuid`);
const NAME_MAX = sql.raw(String(CALENDAR_OVERRIDE_NAME_MAX));
const KEY_FORMAT = sql.raw(`'${HOLIDAY_KEY_PATTERN}'`);
const KEY_MAX = sql.raw(String(HOLIDAY_KEY_MAX));

/**
 * Reference data with rows of the tenant (`system_readable`, §2.1): the curated national holidays belong to the system
 * tenant and every tenant reads them; a tenant's own rows are the computed Ramadan/Eid dates that the owner confirms or
 * shifts (T7.2-04) and the days off the owner adds. "Ramadan mode active on date D" reads the `ramadan` rows.
 */
export const calendar_overrides = pgTable(
  'calendar_overrides',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** NULL: for the whole tenant. */
    user_id: uuid(),
    /** NULL: for every workspace. */
    workspace_id: uuid(),
    kind: calendarOverrideKind().notNull(),
    /**
     * The built-in holiday the row is (`HolidayKey` of `core/calendar`), whatever its name: the seeded rows and an
     * owner-confirmed decree move have it, so «إجازة رسمية» on 7 October replaces 6 October. NULL: a day off, or a
     * holiday found by its name.
     */
    holiday_key: text(),
    name: text().notNull(),
    /** The name in the other language. */
    name_alt: text(),
    start_date: date().notNull(),
    /** Inclusive: a one-day holiday ends on its start. */
    end_date: date().notNull(),
    /** The Hijri year of a Ramadan or an Eid. A computed row has one: with `kind` it gives the row's id. */
    hijri_year: smallint(),
    source: calendarOverrideSource().notNull(),
    /** When the owner confirmed the date (an official sighting may differ from the computed one by a day). */
    confirmed_at: instant(),
    created_by: jsonb().$type<Actor>().notNull(),
    deleted_at: instant(),
    in_window: inWindow(),
    ...timestamps(),
  },
  (table) => [
    ...systemReadablePolicies(table.tenant_id),
    foreignKey({
      name: 'calendar_overrides_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'calendar_overrides_workspace_fk',
      columns: [table.tenant_id, table.workspace_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    // Merge policy `deterministic_id` on `(kind, hijri_year)`: one computed Ramadan or Eid per Hijri year.
    uniqueIndex('calendar_overrides_tenant_id_computed_key')
      .on(table.tenant_id, table.kind, table.hijri_year)
      .where(sql`${table.source} = 'computed'`),
    // `core/calendar` asks for the rows that touch a range of days.
    index('calendar_overrides_tenant_id_start_date_idx').on(table.tenant_id, table.start_date),
    check('calendar_overrides_dates_check', sql`${table.end_date} >= ${table.start_date}`),
    check(
      'calendar_overrides_name_check',
      sql`char_length(btrim(${table.name})) BETWEEN 1 AND ${NAME_MAX} AND char_length(btrim(${table.name_alt})) BETWEEN 1 AND ${NAME_MAX}`,
    ),
    // A format, not the list: a holiday that a later build adds needs no migration.
    check(
      'calendar_overrides_holiday_key_check',
      sql`${table.holiday_key} IS NULL OR (${table.holiday_key} ~ ${KEY_FORMAT} AND char_length(${table.holiday_key}) <= ${KEY_MAX} AND ${table.kind} IN ('ramadan', 'eid_fitr', 'eid_adha', 'public_holiday'))`,
    ),
    check('calendar_overrides_hijri_year_check', sql`${table.hijri_year} BETWEEN 1400 AND 1600`),
    // Only the built-in list is curated, and it belongs to the system tenant, which has nothing else (D-041).
    check(
      'calendar_overrides_curated_check',
      sql`(${table.source} = 'curated') = (${table.tenant_id} = ${SYSTEM})`,
    ),
    check(
      'calendar_overrides_computed_check',
      sql`${table.source} <> 'computed' OR (${table.hijri_year} IS NOT NULL AND ${table.kind} IN ('ramadan', 'eid_fitr', 'eid_adha'))`,
    ),
  ],
);
