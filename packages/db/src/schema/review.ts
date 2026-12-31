// SPDX-License-Identifier: AGPL-3.0-only
// Review decisions and capture requests: what a device asks of server-owned pipeline state (02-architecture §2.5,
// §3.4 rule 12, E2 F2.9, T2.9-13). Both are insert-only (§3.4 rule 7); the server sets `status`.
// `extraction_items` arrives later (T2.3-04), and its migration adds the foreign key of `extraction_item_id`.
import {
  CAPTURE_STAGE_PATTERN,
  captureRequestKindSchema,
  captureRequestStatusSchema,
  extractionDecisionSchema,
  extractionReviewStatusSchema,
  REVIEW_OPTION_ID_MAX,
  reviewDecisionSchema,
} from '@dawwen/core';
import { sql } from 'drizzle-orm';
import { check, foreignKey, index, jsonb, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { captures } from './captures.js';
import { enumFrom, id, inWindow, timestamps } from './columns.js';
import { tenants, users } from './identity.js';
import { tenantPolicy } from './policies.js';

/** The type of `extraction_items.decision`, made here with `accepted` before its table (02 §2.14.3). */
export const extractionDecision = enumFrom('extraction_decision', extractionDecisionSchema);
export const reviewDecision = enumFrom('review_decision', reviewDecisionSchema);
export const extractionReviewStatus = enumFrom(
  'extraction_review_status',
  extractionReviewStatusSchema,
);
export const captureRequestKind = enumFrom('capture_request_kind', captureRequestKindSchema);
export const captureRequestStatus = enumFrom('capture_request_status', captureRequestStatusSchema);

/**
 * One decision of the owner on one extracted item (`review.decide`, F2.9 AC6), also made offline. The server writes it
 * first and then `extraction_items.decision` and the filing, in one transaction (T2.9-04). A later decision on the same
 * item marks the earlier `superseded`; history is never rewritten.
 */
export const extraction_reviews = pgTable(
  'extraction_reviews',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** The capture's owner, copied by the command; never changes (§2.1). */
    user_id: uuid().notNull(),
    extraction_item_id: uuid().notNull(),
    decision: reviewDecision().notNull(),
    /** The owner's edit of the proposed item (`edit` only). */
    edited_payload: jsonb().$type<Record<string, unknown>>(),
    /** The clarification option the owner picked (`answer` only). */
    option_id: text(),
    /** The `review.decide` command that wrote it; one row per command and item, so a replay finds its row. */
    command_id: uuid().notNull(),
    status: extractionReviewStatus().notNull().default('applied'),
    in_window: inWindow(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('extraction_reviews_tenant_id_id_key').on(table.tenant_id, table.id),
    unique('extraction_reviews_command_key').on(
      table.tenant_id,
      table.command_id,
      table.extraction_item_id,
    ),
    foreignKey({
      name: 'extraction_reviews_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    index('extraction_reviews_tenant_id_extraction_item_id_idx').on(
      table.tenant_id,
      table.extraction_item_id,
    ),
    index('extraction_reviews_tenant_id_user_id_created_at_idx').on(
      table.tenant_id,
      table.user_id,
      table.created_at,
    ),
    check(
      'extraction_reviews_edit_check',
      sql`(${table.decision} = 'edit') = (${table.edited_payload} IS NOT NULL)`,
    ),
    check(
      'extraction_reviews_answer_check',
      sql`(${table.decision} = 'answer') = (${table.option_id} IS NOT NULL)`,
    ),
    check(
      'extraction_reviews_edited_payload_check',
      sql`${table.edited_payload} IS NULL OR jsonb_typeof(${table.edited_payload}) = 'object'`,
    ),
    check(
      'extraction_reviews_option_id_check',
      sql`char_length(${table.option_id}) BETWEEN 1 AND ${sql.raw(String(REVIEW_OPTION_ID_MAX))}`,
    ),
  ],
);

/**
 * A device's intent against a capture's server-owned state (§3.4 rule 12): `capture.reprocess` and retry,
 * `capture.returnToReview`, `capture.reportAudioMissing`. The server records it, then moves `processing_state` or
 * `upload_state` and enqueues the pipeline job, which sets `status`.
 */
export const capture_requests = pgTable(
  'capture_requests',
  {
    id: id(),
    tenant_id: uuid()
      .notNull()
      .references(() => tenants.id),
    /** The capture's owner, copied by the command; never changes (§2.1). */
    user_id: uuid().notNull(),
    capture_id: uuid().notNull(),
    kind: captureRequestKind().notNull(),
    /** The pipeline stage to run again from (`CAPTURE_STAGE_PATTERN`), such as `stt` or `extract`. */
    from_stage: text(),
    /** The command that wrote it; one row per command and capture, so a replay finds its row. */
    command_id: uuid().notNull(),
    status: captureRequestStatus().notNull().default('queued'),
    in_window: inWindow(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('capture_requests_tenant_id_id_key').on(table.tenant_id, table.id),
    unique('capture_requests_command_key').on(table.tenant_id, table.command_id, table.capture_id),
    foreignKey({
      name: 'capture_requests_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    // Added with `captures` (migration 0029).
    foreignKey({
      name: 'capture_requests_capture_fk',
      columns: [table.tenant_id, table.capture_id],
      foreignColumns: [captures.tenant_id, captures.id],
    }),
    index('capture_requests_tenant_id_capture_id_idx').on(table.tenant_id, table.capture_id),
    index('capture_requests_tenant_id_user_id_created_at_idx').on(
      table.tenant_id,
      table.user_id,
      table.created_at,
    ),
    // Reprocessing names its stage; returning to review and a missing file have none.
    check(
      'capture_requests_from_stage_check',
      sql`CASE ${table.kind}
        WHEN 'reprocess' THEN ${table.from_stage} IS NOT NULL
        WHEN 'retry' THEN true
        ELSE ${table.from_stage} IS NULL
      END`,
    ),
    check(
      'capture_requests_stage_name_check',
      sql`${table.from_stage} ~ ${sql.raw(`'${CAPTURE_STAGE_PATTERN}'`)}`,
    ),
  ],
);
