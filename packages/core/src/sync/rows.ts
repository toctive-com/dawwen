// SPDX-License-Identifier: AGPL-3.0-only
// The rows that commands write on a device, as the device's Repo checks them (02-architecture §3.4.2). Postgres checks the
// same with its types and constraints; SQLite on a device has neither, so these schemas are the only check there. A new
// table that devices write gets its schema here with its migration, and `@dawwen/sync` tests that the columns agree with
// the generated client tables.
import { z } from 'zod';
import { BRIEF_LISTENED_MAX, briefHolds } from '../briefs/row.js';
import { CALENDAR_NAME_MAX, calendarHolds } from '../calendar/external.js';
import { CAPTURE_TEXT_MAX } from '../capture/limits.js';
import { CORRECTION_FIELD_PATTERN, CORRECTION_SNIPPET_MAX } from '../corrections.js';
import {
  addressGenderSchema,
  briefStatusSchema,
  calendarSyncDirectionSchema,
  captureContentSchema,
  captureFailureCodeSchema,
  captureIntentSchema,
  capturePartRoleSchema,
  captureProvenanceSchema,
  captureRequestKindSchema,
  captureRequestStatusSchema,
  captureSourceSchema,
  contentProvenanceSchema,
  duePrecisionSchema,
  extractionReviewStatusSchema,
  fieldLockActorSchema,
  filingStateSchema,
  focusModeSchema,
  focusOutcomeSchema,
  focusStateSchema,
  itemEnergySchema,
  itemPersonRoleSchema,
  itemPrioritySchema,
  itemProvenanceSchema,
  itemStatusSchema,
  itemTypeSchema,
  localeSchema,
  notificationStatusSchema,
  notifyChannelSchema,
  numeralsSchema,
  personRelationshipSchema,
  postponementSourceSchema,
  prayerSchema,
  processingStateSchema,
  projectStatusSchema,
  reminderRuleSchema,
  reminderStatusSchema,
  reviewDecisionSchema,
  themeSchema,
  timeEntrySourceSchema,
  uploadStateSchema,
  workspaceColorSchema,
  workspaceIconSchema,
  workspaceKindSchema,
} from '../enums.js';
import {
  FOCUS_NEXT_STEP_MAX,
  focusSessionHolds,
  TIME_ENTRY_NOTE_MAX,
  timeEntryHolds,
} from '../focus/row.js';
import {
  hasStatus,
  dayOccurrenceKey,
  ITEM_TITLE_MAX,
  itemLangSchema,
  occurrenceFieldsSchema,
  PLACE_NAME_MAX,
  taintableFieldSchema,
} from '../items.js';
import {
  emailSchema,
  PERSON_NAME_MAX,
  phoneE164Schema,
  ROLE_TITLE_MAX,
  whatsappIdSchema,
} from '../people.js';
import { NOTIFICATION_KIND_PATTERN, reminderRuleHolds, snoozeHolds } from '../reminders.js';
import {
  CAPTURE_STAGE_PATTERN,
  captureRequestStageHolds,
  REVIEW_OPTION_ID_MAX,
  reviewDecisionHolds,
} from '../review.js';
import { SETTINGS_GROUPS } from '../settings/groups.js';
import { WORKSPACE_NAME_MAX, workspaceVocabularySchema } from '../workspaces.js';

/** As every platform stores a moment: UTC with milliseconds (§3.4.2). */
const instant = z.iso.datetime({ precision: 3 });
const stamps = { id: z.uuid(), tenant_id: z.uuid(), created_at: instant, updated_at: instant };
const date = z.iso.date();
const placeName = z.string().min(1).max(PLACE_NAME_MAX);

/**
 * Who made a row, as the server stores it (`Actor` of @dawwen/db). A device writes `{kind: 'user', user_id}` itself, but the
 * rows it receives name the device of the upload (§3.4 rule 13), or another author such as the pipeline or the system: the
 * device must be able to edit those rows too.
 */
const author = z.strictObject({
  kind: z.enum(['user', 'agent', 'pipeline', 'system', 'external']),
  user_id: z.uuid().optional(),
  device_id: z.uuid().optional(),
  ref: z.record(z.string(), z.json()).optional(),
});
const settingsGroups = Object.fromEntries(
  Object.keys(SETTINGS_GROUPS).map((group) => [group, z.json().default({ v: 1 })]),
);

/** Every column of each table, with the defaults of the database. */
export const DEVICE_ROWS = {
  workspaces: z
    .strictObject({
      ...stamps,
      name: z.string().min(1).max(WORKSPACE_NAME_MAX),
      name_alt: z.string().min(1).max(WORKSPACE_NAME_MAX).nullable().default(null),
      kind: workspaceKindSchema,
      color: workspaceColorSchema.nullable().default(null),
      icon: workspaceIconSchema.nullable().default(null),
      timezone: z.string().nullable().default(null),
      capacity_share_pct: z.int().min(0).max(100).nullable().default(null),
      vocabulary: workspaceVocabularySchema.default([]),
      pulse_enabled: z.boolean().default(true),
      work_days: z.array(z.int().min(0).max(6)).min(1).nullable().default(null),
      work_hours: z.array(z.json()).nullable().default(null),
      weekend_active: z.boolean().default(false),
      sort_key: z.string(),
      archived_at: instant.nullable().default(null),
      created_by: author,
      deleted_at: instant.nullable().default(null),
    })
    // `workspaces_personal_check`: the Personal workspace is the filing target that always exists (F4.1).
    .refine(
      (row) => row.kind !== 'personal' || (row.archived_at === null && row.deleted_at === null),
      {
        message: 'The Personal workspace cannot be archived or deleted',
      },
    ),
  people: z.strictObject({
    ...stamps,
    display_name: z.string().min(1).max(PERSON_NAME_MAX),
    name_alt: z.string().min(1).max(PERSON_NAME_MAX).nullable().default(null),
    phone_e164: phoneE164Schema.nullable().default(null),
    email: emailSchema.nullable().default(null),
    wa_id: whatsappIdSchema.nullable().default(null),
    relationship: personRelationshipSchema.default('other'),
    notes: z.string().nullable().default(null),
    avatar_key: z.string().nullable().default(null),
    last_interaction_at: instant.nullable().default(null),
    created_by: author,
    deleted_at: instant.nullable().default(null),
  }),
  // A link table (§2.3): the id is `deterministicId(tenant, 'person_workspaces', person_id, workspace_id)`.
  person_workspaces: z.strictObject({
    ...stamps,
    person_id: z.uuid(),
    workspace_id: z.uuid(),
    role_title: z.string().min(1).max(ROLE_TITLE_MAX).nullable().default(null),
    created_by: author,
    deleted_at: instant.nullable().default(null),
  }),
  project_groups: z.strictObject({
    ...stamps,
    workspace_id: z.uuid(),
    name: placeName,
    sort_key: z.string(),
    created_by: author,
    deleted_at: instant.nullable().default(null),
  }),
  projects: z
    .strictObject({
      ...stamps,
      workspace_id: z.uuid(),
      group_id: z.uuid().nullable().default(null),
      goal_id: z.uuid().nullable().default(null),
      name: placeName,
      description: z.string().nullable().default(null),
      status: projectStatusSchema.default('active'),
      color: workspaceColorSchema.nullable().default(null),
      start_date: date.nullable().default(null),
      target_date: date.nullable().default(null),
      sort_key: z.string(),
      created_by: author,
      deleted_at: instant.nullable().default(null),
    })
    // `projects_dates_check`; ISO dates compare as text.
    .refine(
      (row) =>
        row.start_date === null || row.target_date === null || row.start_date <= row.target_date,
      { message: 'A project cannot end before it starts' },
    ),
  // `workspace_id` NULL: the tag is tenant-wide (F4.2 Behavior 5).
  tags: z.strictObject({
    ...stamps,
    workspace_id: z.uuid().nullable().default(null),
    name: placeName,
    color: workspaceColorSchema.nullable().default(null),
    created_by: author,
    deleted_at: instant.nullable().default(null),
  }),
  items: z
    .strictObject({
      ...stamps,
      workspace_id: z.uuid(),
      project_id: z.uuid().nullable().default(null),
      goal_id: z.uuid().nullable().default(null),
      parent_item_id: z.uuid().nullable().default(null),
      meeting_id: z.uuid().nullable().default(null),
      type: itemTypeSchema,
      title: z.string().min(1).max(ITEM_TITLE_MAX),
      body: z.string().default(''),
      lang: itemLangSchema.nullable().default(null),
      status: itemStatusSchema.nullable().default(null),
      priority: itemPrioritySchema.nullable().default(null),
      due_at: instant.nullable().default(null),
      due_date: date.nullable().default(null),
      due_precision: duePrecisionSchema.nullable().default(null),
      start_at: instant.nullable().default(null),
      end_at: instant.nullable().default(null),
      all_day: z.boolean().default(false),
      rrule: z.string().nullable().default(null),
      series_id: z.uuid().nullable().default(null),
      original_start: instant.nullable().default(null),
      original_date: date.nullable().default(null),
      split_from_id: z.uuid().nullable().default(null),
      scheduled_for: date.nullable().default(null),
      estimate_min: z.int().positive().nullable().default(null),
      energy: itemEnergySchema.nullable().default(null),
      postponed_count: z.int().nonnegative().default(0),
      last_postponed_at: instant.nullable().default(null),
      completed_at: instant.nullable().default(null),
      sort_key: z.string(),
      source_capture_id: z.uuid().nullable().default(null),
      extraction_item_id: z.uuid().nullable().default(null),
      filing_state: filingStateSchema.default('manual'),
      confidence: z.number().min(0).max(1).nullable().default(null),
      provenance: itemProvenanceSchema.default('user'),
      tainted_fields: z.array(taintableFieldSchema).default([]),
      created_by: author,
      deleted_at: instant.nullable().default(null),
    })
    // The CHECKs of `items` (packages/db items.ts), in their order.
    .refine((row) => hasStatus(row.type) === (row.status !== null), {
      message: 'Tasks and follow-ups have a status, and other types none',
      path: ['status'],
    })
    .refine((row) => row.completed_at === null || row.status === 'done', {
      message: 'Only a done item has a completion time',
      path: ['completed_at'],
    })
    .refine(
      (row) => (row.due_precision === null) === (row.due_at === null && row.due_date === null),
      {
        message: 'A due date has a precision, and a precision a due date',
        path: ['due_precision'],
      },
    )
    .refine((row) => row.start_at === null || row.end_at === null || row.start_at <= row.end_at, {
      message: 'An event cannot end before it starts',
      path: ['end_at'],
    })
    .refine((row) => row.parent_item_id !== row.id, {
      message: 'An item cannot be its own parent',
      path: ['parent_item_id'],
    })
    .refine(
      (row) =>
        (row.series_id === null) === (row.original_start === null) &&
        (row.original_date === null || row.series_id !== null),
      { message: 'An occurrence has its key, and only an occurrence has one', path: ['series_id'] },
    )
    .refine((row) => row.series_id === null || row.rrule === null, {
      message: 'An occurrence has no rule of its own',
      path: ['rrule'],
    })
    .refine((row) => row.series_id !== row.id, {
      message: 'An item cannot be its own series',
      path: ['series_id'],
    })
    .refine(
      (row) =>
        row.split_from_id === null || (row.split_from_id !== row.id && row.series_id === null),
      { message: 'Only a series continues another one', path: ['split_from_id'] },
    )
    .refine(
      (row) =>
        row.original_date === null || row.original_start === dayOccurrenceKey(row.original_date),
      { message: 'A day occurrence is keyed by its day at 00:00 UTC', path: ['original_start'] },
    ),
  // Link tables (§2.3): the id is `deterministicId(tenant, table, ...natural key)`; removal sets `deleted_at`.
  item_tags: z.strictObject({
    ...stamps,
    item_id: z.uuid(),
    tag_id: z.uuid(),
    deleted_at: instant.nullable().default(null),
  }),
  item_people: z.strictObject({
    ...stamps,
    item_id: z.uuid(),
    person_id: z.uuid(),
    role: itemPersonRoleSchema,
    deleted_at: instant.nullable().default(null),
  }),
  // Insert-only (§3.4 rule 7): two offline postponements are two rows. The server keeps `in_window`. The undo of a
  // postpone sets `deleted_at` once, and only rows without it count.
  item_postponements: z.strictObject({
    ...stamps,
    item_id: z.uuid(),
    from_date: date,
    to_date: date.nullable().default(null),
    reason_code: z.string().nullable().default(null),
    reason_text: z.string().nullable().default(null),
    source: postponementSourceSchema,
    at: instant,
    in_window: z.boolean().default(true),
    deleted_at: instant.nullable().default(null),
  }),
  // One row per item and field, id `deterministicId(tenant, 'item_field_locks', item_id, field)`: unlocking sets
  // `unlocked_at`, locking again clears it.
  item_field_locks: z.strictObject({
    ...stamps,
    item_id: z.uuid(),
    field: z.string().min(1),
    locked_at: instant,
    unlocked_at: instant.nullable().default(null),
    locked_by: fieldLockActorSchema.default('user'),
  }),
  // F4.3 Behavior 3: one row per occurrence of a series, id
  // `deterministicId(tenant, 'item_occurrence_overrides', item_id, original_start)`.
  item_occurrence_overrides: z
    .strictObject({
      ...stamps,
      item_id: z.uuid(),
      original_start: instant,
      new_start_at: instant.nullable().default(null),
      new_end_at: instant.nullable().default(null),
      cancelled: z.boolean().default(false),
      fields: occurrenceFieldsSchema.default({}),
      materialized_item_id: z.uuid().nullable().default(null),
      deleted_at: instant.nullable().default(null),
    })
    // The CHECKs of `item_occurrence_overrides` (packages/db items.ts).
    .refine(
      (row) =>
        row.new_start_at === null || row.new_end_at === null || row.new_start_at <= row.new_end_at,
      { message: 'An occurrence cannot end before it starts', path: ['new_end_at'] },
    ),
  // The server fires a reminder (`status` `fired`); commands snooze and cancel it. The server keeps `in_window`.
  reminders: z
    .strictObject({
      ...stamps,
      item_id: z.uuid(),
      fire_at: instant,
      rule: reminderRuleSchema,
      offset_min: z.int().nullable().default(null),
      anchor: prayerSchema.nullable().default(null),
      channel_pref: z.array(notifyChannelSchema).default([]),
      status: reminderStatusSchema.default('scheduled'),
      snoozed_until: instant.nullable().default(null),
      in_window: z.boolean().default(true),
    })
    // The CHECKs of `reminders` (packages/db notify.ts), in their order.
    .refine(reminderRuleHolds, {
      message: 'The offset and the prayer do not fit the rule',
      path: ['rule'],
    })
    .refine((row) => snoozeHolds(row.status, row.snoozed_until), {
      message: 'A snoozed reminder needs snoozed_until',
      path: ['snoozed_until'],
    }),
  // The running timer of F5.7 and F6.5 (02 §2.7), a normal LWW row. One open session per user is a rule of the command
  // that starts one (`timer.start`), with a partial unique index on the server behind it.
  focus_sessions: z
    .strictObject({
      ...stamps,
      user_id: z.uuid(),
      item_id: z.uuid().nullable().default(null),
      workspace_id: z.uuid(),
      device_id: z.uuid(),
      mode: focusModeSchema,
      started_at: instant,
      planned_end_at: instant.nullable().default(null),
      ended_at: instant.nullable().default(null),
      paused_ms: z.int().min(0).default(0),
      paused_at: instant.nullable().default(null),
      state: focusStateSchema.default('active'),
      outcome: focusOutcomeSchema.nullable().default(null),
      next_step: z.string().min(1).max(FOCUS_NEXT_STEP_MAX).nullable().default(null),
      continued_from_id: z.uuid().nullable().default(null),
      in_window: z.boolean().default(true),
    })
    // The CHECKs of `focus_sessions` (packages/db focus.ts).
    .refine(focusSessionHolds, {
      message:
        'An ended session has ended_at and may have an outcome, after it started; it does not continue itself; a paused one has paused_at',
      path: ['state'],
    }),
  // Insert-only (§3.4 rule 7): the focus and timer commands add finished spans; `confirmed_at` and `deleted_at` are set
  // once. `confidence` is the server's for `inferred` rows (02 §2.13).
  time_entries: z
    .strictObject({
      ...stamps,
      user_id: z.uuid(),
      workspace_id: z.uuid(),
      item_id: z.uuid().nullable().default(null),
      calendar_link_id: z.uuid().nullable().default(null),
      focus_session_id: z.uuid().nullable().default(null),
      started_at: instant,
      ended_at: instant,
      source: timeEntrySourceSchema,
      confidence: z.number().default(1),
      note: z.string().min(1).max(TIME_ENTRY_NOTE_MAX).nullable().default(null),
      confirmed_at: instant.nullable().default(null),
      voids_entry_id: z.uuid().nullable().default(null),
      in_window: z.boolean().default(true),
      deleted_at: instant.nullable().default(null),
    })
    // The CHECKs of `time_entries` (packages/db time.ts).
    .refine(timeEntryHolds, {
      message:
        'A time entry ends after it starts, its confidence is between 0 and 1, and it voids another entry',
      path: ['ended_at'],
    }),
  // Written by the server; a device sets only `read_at` and `status` (read, dismissed).
  notifications: z
    .strictObject({
      ...stamps,
      user_id: z.uuid(),
      kind: z.string().regex(new RegExp(NOTIFICATION_KIND_PATTERN)),
      title: z.string().nullable().default(null),
      body: z.string().nullable().default(null),
      deep_link: z.string().nullable().default(null),
      payload: z.record(z.string(), z.json()).nullable().default(null),
      priority: itemPrioritySchema.nullable().default(null),
      channels: z.array(notifyChannelSchema).default([]),
      dedupe_key: z.string().min(1),
      status: notificationStatusSchema.default('queued'),
      sent_at: instant.nullable().default(null),
      read_at: instant.nullable().default(null),
      related_entity: z.strictObject({ type: z.string(), id: z.uuid() }).nullable().default(null),
      in_window: z.boolean().default(true),
    })
    .refine((row) => row.status !== 'read' || row.read_at !== null, {
      message: 'A read notification has read_at',
      path: ['read_at'],
    }),
  // Written by the worker; a device sets only `played_at` and `listened_ms` (`brief.markPlayed`, F5.2).
  briefs: z
    .strictObject({
      ...stamps,
      user_id: z.uuid(),
      plan_id: z.uuid().nullable().default(null),
      date,
      locale: localeSchema,
      script: z.json().nullable().default(null),
      script_hash: z.string().nullable().default(null),
      voice: z.string().nullable().default(null),
      audio_object_key: z.string().nullable().default(null),
      duration_ms: z.int().min(0).nullable().default(null),
      status: briefStatusSchema.default('scheduled'),
      played_at: instant.nullable().default(null),
      listened_ms: z.int().min(0).max(BRIEF_LISTENED_MAX).default(0),
      content_provenance: contentProvenanceSchema.default('self'),
      in_window: z.boolean().default(true),
    })
    // The CHECKs of `briefs` (packages/db briefs.ts).
    .refine(briefHolds, {
      message: 'A brief that nobody played has heard nothing, and a ready one has its audio',
      path: ['played_at'],
    }),
  // A capture as the device holds it (02 §2.5): `capture.create` writes the device's columns, the server the others.
  captures: z.strictObject({
    ...stamps,
    user_id: z.uuid(),
    device_id: z.uuid().nullable().default(null),
    workspace_hint_id: z.uuid().nullable().default(null),
    source: captureSourceSchema,
    kind: captureContentSchema,
    recorded_at: instant,
    duration_ms: z.int().min(0).nullable().default(null),
    raw_text: z.string().min(1).max(CAPTURE_TEXT_MAX).nullable().default(null),
    parts: z
      .array(
        z.looseObject({
          ix: z.int().min(0),
          role: capturePartRoleSchema,
          text: z.string().optional(),
        }),
      )
      .nullable()
      .default(null),
    audio_object_key: z.string().nullable().default(null),
    audio_sha256: z.string().nullable().default(null),
    audio_mime: z.string().nullable().default(null),
    audio_deleted_at: instant.nullable().default(null),
    upload_state: uploadStateSchema.default('pending'),
    processing_state: processingStateSchema.default('pending'),
    failure_stage: z.string().nullable().default(null),
    failure_code: captureFailureCodeSchema.nullable().default(null),
    attempt_count: z.int().min(0).default(0),
    provenance: captureProvenanceSchema.default('self'),
    intent: captureIntentSchema.default('capture'),
    external_ref: z.record(z.string(), z.json()).nullable().default(null),
    locale_hint: z.string().nullable().default(null),
    processed_at: instant.nullable().default(null),
    deleted_at: instant.nullable().default(null),
    in_window: z.boolean().default(true),
  }),
  // `review.decide` writes one on the device (F2.9 AC6, offline review); the server sets `status`.
  extraction_reviews: z
    .strictObject({
      ...stamps,
      user_id: z.uuid(),
      extraction_item_id: z.uuid(),
      decision: reviewDecisionSchema,
      edited_payload: z.record(z.string(), z.json()).nullable().default(null),
      option_id: z.string().min(1).max(REVIEW_OPTION_ID_MAX).nullable().default(null),
      command_id: z.uuid(),
      status: extractionReviewStatusSchema.default('applied'),
      in_window: z.boolean().default(true),
    })
    // `extraction_reviews_edit_check` and `extraction_reviews_answer_check` (packages/db review.ts).
    .refine(reviewDecisionHolds, {
      message: 'Only an edit has an edited payload, and only an answer has an option',
      path: ['decision'],
    }),
  // The capture commands of §3.4 rule 12 write one on the device; the server sets `status`.
  capture_requests: z
    .strictObject({
      ...stamps,
      user_id: z.uuid(),
      capture_id: z.uuid(),
      kind: captureRequestKindSchema,
      from_stage: z.string().regex(new RegExp(CAPTURE_STAGE_PATTERN)).nullable().default(null),
      command_id: z.uuid(),
      status: captureRequestStatusSchema.default('queued'),
      in_window: z.boolean().default(true),
    })
    // `capture_requests_from_stage_check` (packages/db review.ts).
    .refine((row) => captureRequestStageHolds(row.kind, row.from_stage), {
      message: 'Only reprocessing and retry name a stage, and reprocessing must',
      path: ['from_stage'],
    }),
  // The edit command writes one on the device (F2.8 works offline); the server sets `embedding_id` and `applied_at`.
  corrections: z.strictObject({
    ...stamps,
    workspace_id: z.uuid(),
    item_id: z.uuid(),
    capture_id: z.uuid().nullable().default(null),
    extraction_item_id: z.uuid().nullable().default(null),
    action_group_id: z.uuid(),
    field: z.string().regex(new RegExp(CORRECTION_FIELD_PATTERN)),
    ai_value: z.json(),
    user_value: z.json(),
    context_snippet: z.string().min(1).max(CORRECTION_SNIPPET_MAX).nullable().default(null),
    embedding_id: z.uuid().nullable().default(null),
    applied_at: instant.nullable().default(null),
    in_window: z.boolean().default(true),
  }),
  // A connected external calendar (02 §2.10, F4.6). The sync worker writes it; a device changes only its mapping
  // (`workspace_id`, `color`). Writing to it changes through the online commands `calendar.setTarget` and
  // `calendar.setWriteAccess` (D-068, D-081).
  calendars: z
    .strictObject({
      ...stamps,
      user_id: z.uuid(),
      account_id: z.uuid(),
      name: z.string().min(1).max(CALENDAR_NAME_MAX),
      workspace_id: z.uuid().nullable().default(null),
      sync_direction: calendarSyncDirectionSchema.default('read'),
      is_dawwen_target: z.boolean().default(false),
      color: workspaceColorSchema.nullable().default(null),
    })
    // The CHECK of `calendars` (packages/db external-calendars.ts).
    .refine(calendarHolds, {
      message: 'The "Dawwen" calendar is always written to (D-068)',
      path: ['sync_direction'],
    }),
  user_settings: z.strictObject({
    ...stamps,
    user_id: z.uuid(),
    locale: localeSchema,
    timezone: z.string(),
    numerals: numeralsSchema.default('latn'),
    theme: themeSchema.default('system'),
    address_gender: addressGenderSchema.nullable().default(null),
    location_lat: z.number().nullable().default(null),
    location_lng: z.number().nullable().default(null),
    location_city: z.string().nullable().default(null),
    religious_features_enabled: z.boolean().nullable().default(null),
    ...settingsGroups,
  }),
} as const;

export type DeviceTable = keyof typeof DEVICE_ROWS;

/** A natural key of a table on a device: see DEVICE_NATURAL_KEYS. */
export interface DeviceNaturalKey {
  column: string;
  live: string;
  /** Rows compare only with rows that have the same value here, NULL included. */
  scope?: string;
}

/**
 * Natural keys that a device checks when it writes the column (§3.4 rule 11), like the unique indexes of Postgres: the
 * column, compared after `normalizeArabic`, among the rows whose `live` column is null (and in the same `scope`). The
 * server decides the race between two devices.
 */
export const DEVICE_NATURAL_KEYS: Readonly<Partial<Record<DeviceTable, DeviceNaturalKey>>> = {
  // `workspaces_tenant_id_name_key`, on `name_norm`
  workspaces: { column: 'name', live: 'deleted_at' },
  // `tags_tenant_id_name_key` and `tags_tenant_id_workspace_id_name_key`, on `name_norm`
  tags: { column: 'name', live: 'deleted_at', scope: 'workspace_id' },
};

/**
 * Columns that only the server has, which its Repo fills with `normalizeArabic` of another column on every write of that
 * column (02-architecture §3.4.2). Postgres compares and indexes them, because SQL has no copy of the fold.
 */
export const NORMALIZED_COLUMNS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  workspaces: { name_norm: 'name' },
  tags: { name_norm: 'name' },
  items: { title_norm: 'title' },
};

/** Tables whose rows belong to one user (`owner: 'user_id'` in the registry), whose `user_id` the Repo fills from the session. */
export const OWNED_TABLES: readonly DeviceTable[] = [
  'captures',
  'capture_requests',
  'focus_sessions',
  'time_entries',
];

/** Whether a table holds who made a row, which the Repo fills from the session. */
export const AUTHORED_TABLES: readonly DeviceTable[] = [
  'workspaces',
  'people',
  'person_workspaces',
  'project_groups',
  'projects',
  'tags',
  'items',
];
