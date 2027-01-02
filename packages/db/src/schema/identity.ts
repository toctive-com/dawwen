// SPDX-License-Identifier: AGPL-3.0-only
// Tenancy, identity and devices (02-architecture §2.2). Foreign keys include the tenant, so a row can never point into
// another tenant.
import {
  addressGenderSchema,
  captureKindSchema,
  devicePlatformSchema,
  deviceScopeSchema,
  formFactorSchema,
  identityProviderSchema,
  localeSchema,
  numeralsSchema,
  passkeyCeremonySchema,
  pushProviderSchema,
  securityEventKindSchema,
  securityOutcomeSchema,
  SYSTEM_TENANT_ID,
  tenantPlanSchema,
  tenantStatusSchema,
  themeSchema,
  userRoleSchema,
  userStatusSchema,
  verificationPurposeSchema,
} from '@dawwen/core';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { bytea, citext, enumFrom, id, instant, timestamps } from './columns.js';
import { authPolicies, jobsPolicy, tenantPolicy } from './policies.js';

export const tenantPlan = enumFrom('tenant_plan', tenantPlanSchema);
export const tenantStatus = enumFrom('tenant_status', tenantStatusSchema);
export const locale = enumFrom('locale', localeSchema);
export const userRole = enumFrom('user_role', userRoleSchema);
export const userStatus = enumFrom('user_status', userStatusSchema);
export const identityProvider = enumFrom('identity_provider', identityProviderSchema);
export const verificationPurpose = enumFrom('verification_purpose', verificationPurposeSchema);
export const passkeyCeremony = enumFrom('passkey_ceremony', passkeyCeremonySchema);
export const devicePlatform = enumFrom('device_platform', devicePlatformSchema);
export const formFactor = enumFrom('form_factor', formFactorSchema);
export const pushProvider = enumFrom('push_provider', pushProviderSchema);
export const deviceScope = enumFrom('device_scope', deviceScopeSchema);
export const captureKind = enumFrom('capture_kind', captureKindSchema);
export const numerals = enumFrom('numerals', numeralsSchema);
export const theme = enumFrom('theme', themeSchema);
export const addressGender = enumFrom('address_gender', addressGenderSchema);
export const securityOutcome = enumFrom('security_outcome', securityOutcomeSchema);
export const securityEventKind = enumFrom('security_event_kind', securityEventKindSchema);

export const tenants = pgTable(
  'tenants',
  {
    id: id(),
    name: text().notNull(),
    plan: tenantPlan().notNull().default('self'),
    status: tenantStatus().notNull().default('active'),
    default_locale: locale().notNull().default('ar'),
    default_timezone: text().notNull().default('Africa/Cairo'),
    /** Only made-up data: demos, probes and recorded fixtures. Excluded from usage and costs. */
    synthetic: boolean().notNull().default(false),
    ...timestamps(),
  },
  (table) => [tenantPolicy(table.id), jobsPolicy()],
);

const tenantId = () =>
  uuid()
    .notNull()
    .references(() => tenants.id);

/** The same email in two tenants is two users (ADR-06). */
export const users = pgTable(
  'users',
  {
    id: id(),
    tenant_id: tenantId(),
    email: citext().notNull(),
    phone_e164: text(),
    display_name: text().notNull(),
    locale: locale().notNull(),
    timezone: text().notNull(),
    role: userRole().notNull(),
    status: userStatus().notNull().default('active'),
    ...timestamps(),
  },
  (table) => [
    ...authPolicies(table.tenant_id, table.email, 'citext'),
    unique('users_tenant_id_id_key').on(table.tenant_id, table.id),
    unique('users_tenant_id_email_key').on(table.tenant_id, table.email),
    // Sign-in looks up the email before the tenant is known.
    index('users_email_idx').on(table.email),
    check('users_phone_e164_check', sql`${table.phone_e164} ~ '^\\+[1-9][0-9]{6,14}$'`),
    check(
      'users_system_tenant_check',
      sql`${table.tenant_id} <> '${sql.raw(SYSTEM_TENANT_ID)}'::uuid`,
    ),
  ],
);

/** Notification targets and session binding, plus credentials of clients that do not sync. */
export const devices = pgTable(
  'devices',
  {
    id: id(),
    tenant_id: tenantId(),
    user_id: uuid().notNull(),
    platform: devicePlatform().notNull(),
    form_factor: formFactor().notNull(),
    app_version: text(),
    locale: locale().notNull(),
    push_provider: pushProvider().notNull().default('none'),
    push_token: text(),
    webpush_subscription: jsonb(),
    last_seen_at: instant(),
    disabled_at: instant(),
    /** Until then the device cannot export or delete the account (D-109). */
    restricted_until: instant(),
    /** The last proof of presence on this device (§4.2 step-up), which counts for 5 minutes, and its level (1 or 2). */
    step_up_at: instant(),
    step_up_level: smallint(),
    scope: deviceScope().notNull().default('full'),
    capture_kind: captureKind(),
    credential_hash: bytea(),
    credential_prev_hash: bytea(),
    credential_expires_at: instant(),
    credential_rotated_at: instant(),
    paired_from_device_id: uuid(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('devices_tenant_id_id_key').on(table.tenant_id, table.id),
    foreignKey({
      name: 'devices_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'devices_paired_from_device_fk',
      columns: [table.tenant_id, table.paired_from_device_id],
      foreignColumns: [table.tenant_id, table.id],
    }),
    index('devices_tenant_id_user_id_idx').on(table.tenant_id, table.user_id),
    uniqueIndex('devices_credential_hash_key').on(table.credential_hash),
    uniqueIndex('devices_credential_prev_hash_key').on(table.credential_prev_hash),
    check(
      'devices_capture_kind_check',
      sql`(${table.scope} = 'capture') = (${table.capture_kind} IS NOT NULL)`,
    ),
    check(
      'devices_step_up_check',
      sql`(${table.step_up_at} IS NULL) = (${table.step_up_level} IS NULL) AND ${table.step_up_level} BETWEEN 1 AND 2`,
    ),
    check(
      'devices_credential_check',
      sql`${table.scope} <> 'full' OR (${table.credential_hash} IS NULL AND ${table.credential_prev_hash} IS NULL)`,
    ),
  ],
);

export const auth_sessions = pgTable(
  'auth_sessions',
  {
    id: id(),
    tenant_id: tenantId(),
    user_id: uuid().notNull(),
    device_id: uuid().notNull(),
    refresh_token_hash: bytea().notNull(),
    expires_at: instant().notNull(),
    last_seen_at: instant(),
    ip_hash: bytea(),
    user_agent: text(),
    revoked_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'auth_sessions_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'auth_sessions_device_fk',
      columns: [table.tenant_id, table.device_id],
      foreignColumns: [devices.tenant_id, devices.id],
    }),
    uniqueIndex('auth_sessions_refresh_token_hash_key').on(table.refresh_token_hash),
    index('auth_sessions_tenant_id_user_id_idx').on(table.tenant_id, table.user_id),
    index('auth_sessions_tenant_id_device_id_idx').on(table.tenant_id, table.device_id),
  ],
);

export const auth_passkeys = pgTable(
  'auth_passkeys',
  {
    id: id(),
    tenant_id: tenantId(),
    user_id: uuid().notNull(),
    credential_id: bytea().notNull(),
    public_key: bytea().notNull(),
    /** An unsigned 32-bit number, which does not fit in `integer`. */
    counter: bigint({ mode: 'number' }).notNull().default(0),
    transports: text().array(),
    name: text(),
    last_used_at: instant(),
    ...timestamps(),
  },
  (table) => [
    ...authPolicies(table.tenant_id, table.credential_id, 'hex'),
    foreignKey({
      name: 'auth_passkeys_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    uniqueIndex('auth_passkeys_credential_id_key').on(table.credential_id),
    index('auth_passkeys_tenant_id_user_id_idx').on(table.tenant_id, table.user_id),
  ],
);

/**
 * WebAuthn challenges (T0.4-05): each one is used once, within 5 minutes. A sign-in starts before the tenant is known, so
 * its challenge belongs to the system tenant and names no user; registration and step-up are bound to the user and the
 * device that asked. Only the SHA-256 of the challenge is kept.
 */
export const auth_challenges = pgTable(
  'auth_challenges',
  {
    id: id(),
    tenant_id: tenantId(),
    user_id: uuid(),
    device_id: uuid(),
    ceremony: passkeyCeremony().notNull(),
    challenge_hash: bytea().notNull(),
    expires_at: instant().notNull(),
    consumed_at: instant(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'auth_challenges_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'auth_challenges_device_fk',
      columns: [table.tenant_id, table.device_id],
      foreignColumns: [devices.tenant_id, devices.id],
    }),
    uniqueIndex('auth_challenges_challenge_hash_key').on(table.challenge_hash),
    check(
      'auth_challenges_owner_check',
      sql`(${table.ceremony} = 'sign_in') = (${table.user_id} IS NULL) AND (${table.user_id} IS NULL) = (${table.device_id} IS NULL)`,
    ),
  ],
);

export const auth_identities = pgTable(
  'auth_identities',
  {
    id: id(),
    tenant_id: tenantId(),
    user_id: uuid().notNull(),
    provider: identityProvider().notNull(),
    provider_subject: text().notNull(),
    email: citext(),
    ...timestamps(),
  },
  (table) => [
    ...authPolicies(table.tenant_id, table.provider_subject, 'text'),
    foreignKey({
      name: 'auth_identities_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    unique('auth_identities_tenant_id_provider_subject_key').on(
      table.tenant_id,
      table.provider,
      table.provider_subject,
    ),
    // Sign-in looks up the provider's id before the tenant is known.
    index('auth_identities_provider_subject_idx').on(table.provider, table.provider_subject),
    index('auth_identities_tenant_id_user_id_idx').on(table.tenant_id, table.user_id),
  ],
);

/** Emailed links and codes. Rows whose tenant is not known yet belong to the system tenant. */
export const auth_verifications = pgTable(
  'auth_verifications',
  {
    id: id(),
    tenant_id: tenantId(),
    /** NULL for `magic_link`; the other purposes start from a signed-in user. */
    user_id: uuid(),
    email: citext().notNull(),
    purpose: verificationPurpose().notNull(),
    token_hash: bytea().notNull(),
    code_hash: bytea(),
    /** Ties the code to the browser or device that asked for it. */
    request_nonce_hash: bytea(),
    attempts: smallint().notNull().default(0),
    expires_at: instant().notNull(),
    consumed_at: instant(),
    ...timestamps(),
  },
  (table) => [
    ...authPolicies(table.tenant_id, table.token_hash, 'hex'),
    foreignKey({
      name: 'auth_verifications_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    uniqueIndex('auth_verifications_token_hash_key').on(table.token_hash),
    // A new request must consume the previous one first.
    uniqueIndex('auth_verifications_active_key')
      .on(table.tenant_id, table.email, table.purpose)
      .where(sql`${table.consumed_at} IS NULL`),
    check(
      'auth_verifications_user_check',
      sql`(${table.purpose} = 'magic_link') = (${table.user_id} IS NULL)`,
    ),
    check('auth_verifications_attempts_check', sql`${table.attempts} BETWEEN 0 AND 5`),
  ],
);

/** Each group is versioned and validated by a zod schema in core/settings (§2.14.2, T0.5-17). */
const settingsGroup = () =>
  jsonb().$type<{ v: number } & Record<string, unknown>>().notNull().default({ v: 1 });

export const user_settings = pgTable(
  'user_settings',
  {
    /** UUIDv5 of the tenant and the user, so a device and the server create the same row. */
    id: id(),
    tenant_id: tenantId(),
    user_id: uuid().notNull(),
    locale: locale().notNull(),
    timezone: text().notNull(),
    numerals: numerals().notNull().default('latn'),
    theme: theme().notNull().default('system'),
    location_city: text(),
    /** The centre of the city. Two decimals, so an exact position cannot be stored (D-042). */
    location_lat: numeric({ precision: 4, scale: 2, mode: 'number' }),
    location_lng: numeric({ precision: 5, scale: 2, mode: 'number' }),
    /** NULL until the user answers the onboarding question (D-038). */
    religious_features_enabled: boolean(),
    address_gender: addressGender(),
    time_prefs: settingsGroup(),
    planning_prefs: settingsGroup(),
    notify_prefs: settingsGroup(),
    religious_prefs: settingsGroup(),
    ai_prefs: settingsGroup(),
    capture_prefs: settingsGroup(),
    security_prefs: settingsGroup(),
    portfolio_prefs: settingsGroup(),
    shell_prefs: settingsGroup(),
    feature_flags: settingsGroup(),
    ...timestamps(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    unique('user_settings_tenant_id_user_id_key').on(table.tenant_id, table.user_id),
    foreignKey({
      name: 'user_settings_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    check(
      'user_settings_location_check',
      sql`(${table.location_lat} IS NULL) = (${table.location_lng} IS NULL) AND ${table.location_lat} BETWEEN -90 AND 90 AND ${table.location_lng} BETWEEN -180 AND 180`,
    ),
  ],
);

/** Responses of finished requests, kept for 24 hours so a repeated request is not executed twice. */
export const idempotency_keys = pgTable(
  'idempotency_keys',
  {
    tenant_id: tenantId(),
    key: text().notNull(),
    route: text().notNull(),
    request_hash: bytea().notNull(),
    /** NULL while the first request is still running. */
    response_status: smallint(),
    response_body: jsonb(),
    created_at: instant().notNull().defaultNow(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    primaryKey({ name: 'idempotency_keys_pkey', columns: [table.tenant_id, table.key] }),
    index('idempotency_keys_created_at_idx').on(table.created_at),
  ],
);

/** Encrypted credentials (§9.1). Never synced and never logged. */
export const tenant_secrets = pgTable(
  'tenant_secrets',
  {
    id: id(),
    tenant_id: tenantId(),
    kind: text().notNull(),
    ciphertext: bytea().notNull(),
    dek_wrapped: bytea().notNull(),
    key_version: integer().notNull(),
    created_at: instant().notNull().defaultNow(),
    /** When the value was replaced. A new master key changes only `key_version`. */
    rotated_at: instant(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    // For the keys of the rows that name their credentials, such as `calendar_accounts.secret_id` (§2.1).
    unique('tenant_secrets_tenant_id_id_key').on(table.tenant_id, table.id),
    index('tenant_secrets_tenant_id_kind_idx').on(table.tenant_id, table.kind),
  ],
);

/** The security audit trail: rows are only added. `detail` holds ids, codes and counts, never content. */
export const security_events = pgTable(
  'security_events',
  {
    id: id(),
    tenant_id: tenantId(),
    user_id: uuid(),
    device_id: uuid(),
    kind: securityEventKind().notNull(),
    outcome: securityOutcome().notNull(),
    ip_hash: bytea(),
    user_agent: text(),
    detail: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    at: instant().notNull().defaultNow(),
  },
  (table) => [
    tenantPolicy(table.tenant_id),
    foreignKey({
      name: 'security_events_user_fk',
      columns: [table.tenant_id, table.user_id],
      foreignColumns: [users.tenant_id, users.id],
    }),
    foreignKey({
      name: 'security_events_device_fk',
      columns: [table.tenant_id, table.device_id],
      foreignColumns: [devices.tenant_id, devices.id],
    }),
    index('security_events_tenant_id_at_idx').on(table.tenant_id, table.at),
  ],
);
