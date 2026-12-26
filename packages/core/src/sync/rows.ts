// SPDX-License-Identifier: AGPL-3.0-only
// The rows that commands write on a device, as the device's Repo checks them (02-architecture §3.4.2). Postgres checks the
// same with its types and constraints; SQLite on a device has neither, so these schemas are the only check there. A new
// table that devices write gets its schema here with its migration, and `@dawwen/sync` tests that the columns agree with
// the generated client tables.
import { z } from 'zod';
import {
  addressGenderSchema,
  localeSchema,
  numeralsSchema,
  personRelationshipSchema,
  themeSchema,
  workspaceColorSchema,
  workspaceIconSchema,
  workspaceKindSchema,
} from '../enums.js';
import {
  emailSchema,
  PERSON_NAME_MAX,
  phoneE164Schema,
  ROLE_TITLE_MAX,
  whatsappIdSchema,
} from '../people.js';
import { SETTINGS_GROUPS } from '../settings/groups.js';
import { WORKSPACE_NAME_MAX, workspaceVocabularySchema } from '../workspaces.js';

/** As every platform stores a moment: UTC with milliseconds (§3.4.2). */
const instant = z.iso.datetime({ precision: 3 });
const stamps = { id: z.uuid(), tenant_id: z.uuid(), created_at: instant, updated_at: instant };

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

/**
 * Natural keys that a device checks when it writes the column (§3.4 rule 11), like the unique indexes of Postgres: the
 * column, compared after `normalizeArabic`, among the rows whose `live` column is null. The server decides the race
 * between two devices.
 */
export const DEVICE_NATURAL_KEYS: Readonly<
  Partial<Record<DeviceTable, { column: string; live: string }>>
> = {
  // `workspaces_tenant_id_name_key`, on `name_norm`
  workspaces: { column: 'name', live: 'deleted_at' },
};

/**
 * Columns that only the server has, which its Repo fills with `normalizeArabic` of another column on every write of that
 * column (02-architecture §3.4.2). Postgres compares and indexes them, because SQL has no copy of the fold.
 */
export const NORMALIZED_COLUMNS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  workspaces: { name_norm: 'name' },
};

/** Whether a table holds who made a row, which the Repo fills from the session. */
export const AUTHORED_TABLES: readonly DeviceTable[] = [
  'workspaces',
  'people',
  'person_workspaces',
];
