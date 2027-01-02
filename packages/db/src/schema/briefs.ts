// SPDX-License-Identifier: AGPL-3.0-only
// The morning brief (02-architecture §2.7, E5 F5.2, T5.2-01). The worker writes it; a device changes only `played_at` and
// `listened_ms`, through `brief.markPlayed`. Devices get the last 30 days (§2.13).
import { BRIEF_LISTENED_MAX, briefStatusSchema, contentProvenanceSchema } from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumFrom, id, instant, inWindow, timestamps } from './columns.js';
import { locale, tenants, users } from './identity.js';
import { tenantPolicy } from './policies.js';

export const briefStatus = enumFrom('brief_status', briefStatusSchema);
export const contentProvenance = enumFrom('content_provenance', contentProvenanceSchema);

/**
 * One brief per user and day. The id is the UUIDv5 of tenant, user and date, so a brief generated late on first app open
 * (F5.2 Behavior 1) is the same row as the scheduled one. `plan_id` waits for `plans` (T5.1-01, `PENDING_FOREIGN_KEYS`).
 * The CHECKs are `briefHolds` of core, in their order.
 */
export const briefs = pgTable(
  'briefs',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    user_id: uuid().notNull(),
    /** The plan of the day that the brief reads (F5.1); NULL when it used the greedy fallback or no plan exists. */
    plan_id: uuid(),
    /** The owner's day (their `user_settings.timezone`), which also names the deep link `dawwen://brief/<date>`. */
    date: date().notNull(),
    locale: locale().notNull(),
    /** `{sections: [{kind, text, refs[]}]}` of `brief.morning.script` (03-ai); `retention.apply` empties it at 90 days. */
    script: jsonb().$type<Record<string, unknown>>(),
    /** With `voice`, the key of the TTS cache (F5.2 Behavior 4). */
    script_hash: text(),
    voice: text(),
    /** `t/{tenant_id}/tts/{id}.mp3`; NULL for a text-only brief. */
    audio_object_key: text(),
    duration_ms: integer(),
    status: briefStatus().notNull().default('scheduled'),
    /** The earliest moment the owner played it, from any device. */
    played_at: instant(),
    /** The furthest position heard, for resume; only grows. */
    listened_ms: integer().notNull().default(0),
    /** `external` when an input of the script came from someone else's text (§9.3 rule 2a). */
    content_provenance: contentProvenance().notNull().default('self'),
    in_window: inWindow(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('briefs_tenant_id_user_id_date_key').on(table.tenant_id, table.user_id, table.date),
    foreignKey({
      name: 'briefs_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    check('briefs_duration_ms_check', sql`${table.duration_ms} >= 0`),
    check(
      'briefs_listened_ms_check',
      sql`${table.listened_ms} BETWEEN 0 AND ${sql.raw(String(BRIEF_LISTENED_MAX))}`,
    ),
    check('briefs_played_check', sql`${table.played_at} IS NOT NULL OR ${table.listened_ms} = 0`),
    check(
      'briefs_ready_check',
      sql`${table.status} <> 'ready' OR ${table.audio_object_key} IS NOT NULL`,
    ),
    // `briefPlayedFloor` of core: nobody played a brief before the UTC midnight before its day.
    check(
      'briefs_played_at_check',
      sql`${table.played_at} >= (${table.date} - 1)::timestamp AT TIME ZONE 'UTC'`,
    ),
    check('briefs_audio_object_key_check', sql`${table.audio_object_key} <> ''`),
    check('briefs_script_hash_check', sql`${table.script_hash} <> ''`),
  ],
);
