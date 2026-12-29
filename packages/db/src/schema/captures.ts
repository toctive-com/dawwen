// SPDX-License-Identifier: AGPL-3.0-only
// Captures and the intents of devices against their server-owned state (02-architecture §2.5, §3.4 rule 12, E1 F1.2).
// `capture_events`, `attachments` and `transcripts` come with their tasks (T2.1-01, T1.6-05, T2.1-04).
import {
  CAPTURE_PARTS_MAX,
  CAPTURE_TEXT_MAX,
  captureContentSchema,
  captureFailureCodeSchema,
  captureIntentSchema,
  captureProvenanceSchema,
  captureRequestKindSchema,
  captureRequestStatusSchema,
  captureSourceSchema,
  processingStateSchema,
  uploadStateSchema,
} from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumFrom, id, instant, inWindow, timestamps } from './columns.js';
import { devices, tenants, users } from './identity.js';
import { workspaces } from './organization.js';
import { tenantPolicy } from './policies.js';

export const captureSource = enumFrom('capture_source', captureSourceSchema);
export const captureContent = enumFrom('capture_content', captureContentSchema);
export const uploadState = enumFrom('upload_state', uploadStateSchema);
export const processingState = enumFrom('processing_state', processingStateSchema);
export const captureProvenance = enumFrom('capture_provenance', captureProvenanceSchema);
export const captureIntent = enumFrom('capture_intent', captureIntentSchema);
export const captureFailureCode = enumFrom('capture_failure_code', captureFailureCodeSchema);
export const captureRequestKind = enumFrom('capture_request_kind', captureRequestKindSchema);
export const captureRequestStatus = enumFrom('capture_request_status', captureRequestStatusSchema);

/** One part of a two-part capture (§2.5 `parts`). */
export interface CapturePartRow {
  ix: number;
  role: 'self' | 'external';
  text?: string;
  attachment_id?: string;
  origin?: { kind: string; ref: string };
}

const TEXT_MAX = sql.raw(String(CAPTURE_TEXT_MAX));

/**
 * What the owner said, typed or shared, before the pipeline made items of it (§2.5). A device writes the columns of
 * `capture.create`; the server owns `upload_state` (monotonic), `processing_state`, the failure, `provenance` and
 * `device_id` (from the session, never from a body). The audio itself is in object storage, never here.
 */
export const captures = pgTable(
  'captures',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    user_id: uuid().notNull(),
    /** The device of the session that made it; NULL for captures of the server (email, WhatsApp). */
    device_id: uuid(),
    workspace_hint_id: uuid(),
    source: captureSource().notNull(),
    kind: captureContent().notNull(),
    /** The device's clock: date phrases resolve against it (F2.4). */
    recorded_at: instant().notNull(),
    duration_ms: integer(),
    /** The owner's own words only; someone else's are an `external` part (D-027). */
    raw_text: text(),
    parts: jsonb().$type<CapturePartRow[]>(),
    /** `t/{tenant_id}/captures/{id}/original.{ext}` (§8.3), set when the server has the object. */
    audio_object_key: text(),
    audio_sha256: text(),
    audio_mime: text(),
    audio_deleted_at: instant(),
    upload_state: uploadState().notNull().default('pending'),
    processing_state: processingState().notNull().default('pending'),
    failure_stage: text(),
    failure_code: captureFailureCode(),
    attempt_count: integer().notNull().default(0),
    provenance: captureProvenance().notNull().default('self'),
    intent: captureIntent().notNull().default('capture'),
    /** The WhatsApp message id or the email's Message-ID (F9.4, F1.8). */
    external_ref: jsonb().$type<Record<string, unknown>>(),
    locale_hint: text(),
    processed_at: instant(),
    deleted_at: instant(),
    /**
     * The moment of the window of §2.13 ("`recorded_at` within 90 days, or `processing_state ≠ filed`; a soft-deleted
     * capture stays until its purge"): `recorded_at` of a filed, live capture, NULL otherwise, which the sweep keeps on
     * devices. Only the window reads it.
     */
    window_at: instant().generatedAlwaysAs(
      sql`CASE WHEN processing_state = 'filed' AND deleted_at IS NULL THEN recorded_at END`,
    ),
    in_window: inWindow(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('captures_tenant_id_id_key').on(table.tenant_id, table.id),
    foreignKey({
      name: 'captures_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'captures_device_fk',
      columns: [table.tenant_id, table.device_id],
      foreignColumns: [devices.tenant_id, devices.id],
    }),
    foreignKey({
      name: 'captures_workspace_hint_fk',
      columns: [table.tenant_id, table.workspace_hint_id],
      foreignColumns: [workspaces.tenant_id, workspaces.id],
    }),
    // Inbox → Processing lists the user's captures that are not filed yet, newest first (F1.2, T1.2-08).
    index('captures_tenant_id_user_id_recorded_at_idx').on(
      table.tenant_id,
      table.user_id,
      table.recorded_at,
    ),
    check('captures_duration_check', sql`${table.duration_ms} >= 0`),
    check('captures_attempt_count_check', sql`${table.attempt_count} >= 0`),
    check('captures_raw_text_check', sql`char_length(${table.raw_text}) BETWEEN 1 AND ${TEXT_MAX}`),
    check(
      'captures_parts_check',
      sql`jsonb_typeof(${table.parts}) = 'array' AND jsonb_array_length(${table.parts}) BETWEEN 1 AND ${sql.raw(String(CAPTURE_PARTS_MAX))}`,
    ),
    check('captures_audio_sha256_check', sql`${table.audio_sha256} ~ '^[0-9a-f]{64}$'`),
    // A failed capture says why; another one carries no stale code.
    check(
      'captures_failure_check',
      sql`(${table.failure_code} IS NULL) OR ${table.upload_state} = 'failed' OR ${table.processing_state} = 'failed'`,
    ),
  ],
);

/**
 * The record of an intent of a device against server-owned capture state (§3.4 rule 12): retry, re-transcribe, return
 * to review, lost audio. Insert-only; the server sets `status` when it decides. The id is
 * `captureRequestId(tenant, capture, kind)` for the kinds that happen once per capture, such as `audio_missing`.
 */
export const capture_requests = pgTable(
  'capture_requests',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** The owner of the capture. */
    user_id: uuid().notNull(),
    capture_id: uuid().notNull(),
    kind: captureRequestKind().notNull(),
    from_stage: text(),
    /** The uploaded command that asked, from its envelope; NULL for a request of the server. */
    command_id: uuid(),
    status: captureRequestStatus().notNull().default('queued'),
    in_window: inWindow(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'capture_requests_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'capture_requests_capture_fk',
      columns: [table.tenant_id, table.capture_id],
      foreignColumns: [captures.tenant_id, captures.id],
    }),
    index('capture_requests_tenant_id_capture_id_idx').on(table.tenant_id, table.capture_id),
  ],
);
