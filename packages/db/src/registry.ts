// SPDX-License-Identifier: AGPL-3.0-only
// What is true for a table beyond its columns (02-architecture §2.1). A table arrives here with its migration.
// registry.test.ts compares this file with the schema, and `pnpm check:tables` with the plan (§2.13).

import type { SyncWindow } from '@dawwen/core';

interface Sync {
  /** `both`: devices change it through commands. `down`: they only read it. */
  direction: 'both' | 'down';
  /** Who gets the rows: one user, or everybody in the tenant. */
  bucket: 'user' | 'tenant';
  /** Columns that a device never sets, also not through a command. Besides `id`, `tenant_id`, `user_id` and `in_window`, which no table lets it set. */
  serverOwned: 'all' | readonly string[];
  /** Only rows with `in_window` are on devices: the server keeps it true around the moment in this column. */
  window?: SyncWindow & { column: string };
  /** Columns that never leave the server. Binary columns never do. */
  onlyOnServer?: readonly string[];
  /** Only rows with one of these values in the column are on devices. */
  rows?: Readonly<Record<string, readonly string[]>>;
}

export interface TableEntry {
  /** Null: the rows never leave the server. */
  sync: Sync | null;
  /**
   * When a command creates a row that exists already under its natural key (§3.4 rule 11). `deterministic_id`: the key
   * gives the id, so it is the same row. `upsert_remap`: the server keeps its row and tells the device the id.
   */
  merge: 'deterministic_id' | 'upsert_remap' | 'reject';
  /**
   * `auth_lookup`: sign-in finds the row before the tenant is known (§2.1.1). `system_readable`: every tenant also reads
   * the rows of the system tenant.
   */
  rls: 'tenant' | 'auth_lookup' | 'system_readable';
  /** The rows belong to one user, or to the tenant. */
  owner: 'user_id' | 'tenant';
  /** Deleting a workspace deletes `direct` rows. `self` is the workspace itself. */
  workspace: 'direct' | 'self' | 'none';
  /** Whose personal data it can contain (§9.6). */
  subject: 'owner' | 'mixed' | 'none';
  /** When a row goes: with the account, some days after a moment, or 30 days after its `deleted_at` (§9.4.1). */
  retention: 'account' | 'tombstone' | { after: string; days: number };
  /** Columns that can hold what a person wrote or is: gone with the `row`, or emptied after some days. */
  content: Readonly<Record<string, 'row' | { redactAfterDays: number }>>;
  /** The other text and JSON columns: ids, codes, enums and settings of the system. */
  structural: readonly string[];
}

const onServer = {
  sync: null,
  merge: 'reject',
  rls: 'tenant',
  owner: 'tenant',
  workspace: 'none',
  subject: 'owner',
  retention: 'account',
  content: {},
  structural: [],
} as const satisfies TableEntry;

const signIn = { ...onServer, rls: 'auth_lookup' } as const satisfies TableEntry;

const history = {
  ...onServer,
  owner: 'user_id',
  subject: 'mixed',
} as const satisfies TableEntry;

const aged = { redactAfterDays: 90 } as const;

export const TABLES = {
  tenants: { ...onServer, content: { name: 'row' }, structural: ['default_timezone'] },
  users: {
    ...signIn,
    content: { email: 'row', phone_e164: 'row', display_name: 'row' },
    structural: ['timezone'],
  },
  devices: {
    ...onServer,
    owner: 'user_id',
    content: { push_token: 'row', webpush_subscription: 'row' },
    structural: ['app_version'],
  },
  auth_sessions: {
    ...onServer,
    owner: 'user_id',
    retention: { after: 'expires_at', days: 30 },
    content: { user_agent: 'row' },
  },
  auth_passkeys: {
    ...signIn,
    owner: 'user_id',
    content: { name: 'row' },
    structural: ['transports'],
  },
  // Ids and hashes only; a challenge is useless after its 5 minutes.
  auth_challenges: {
    ...onServer,
    subject: 'none',
    retention: { after: 'expires_at', days: 1 },
  },
  auth_identities: {
    ...signIn,
    owner: 'user_id',
    content: { email: 'row', provider_subject: 'row' },
  },
  // Also has the addresses of people without an account, so it cannot wait for the end of an account.
  auth_verifications: {
    ...signIn,
    subject: 'mixed',
    retention: { after: 'expires_at', days: 30 },
    content: { email: 'row' },
  },
  user_settings: {
    ...onServer,
    sync: { direction: 'both', bucket: 'user', serverOwned: [] },
    merge: 'deterministic_id',
    owner: 'user_id',
    content: {
      location_city: 'row',
      religious_prefs: 'row',
      ai_prefs: 'row',
      capture_prefs: 'row',
      shell_prefs: 'row',
    },
    structural: [
      'timezone',
      'time_prefs',
      'planning_prefs',
      'notify_prefs',
      'security_prefs',
      'portfolio_prefs',
      'feature_flags',
    ],
  },
  idempotency_keys: {
    ...onServer,
    subject: 'mixed',
    retention: { after: 'created_at', days: 1 },
    content: { response_body: 'row' },
    structural: ['key', 'route'],
  },
  tenant_secrets: { ...onServer, structural: ['kind'] },
  security_events: {
    ...onServer,
    retention: { after: 'at', days: 365 },
    content: { user_agent: 'row' },
    structural: ['detail'],
  },
  workspaces: {
    ...onServer,
    sync: {
      direction: 'both',
      bucket: 'tenant',
      serverOwned: ['created_by'],
      onlyOnServer: ['name_norm'],
    },
    merge: 'upsert_remap',
    workspace: 'self',
    retention: 'tombstone',
    content: { name: 'row', name_norm: 'row', name_alt: 'row', vocabulary: 'row' },
    structural: ['timezone', 'work_hours', 'sort_key', 'created_by'],
  },
  // No natural key: two "محمد" are two people, and duplicates are suggested, never merged on insert (F4.4).
  people: {
    ...onServer,
    sync: { direction: 'both', bucket: 'tenant', serverOwned: ['created_by'] },
    subject: 'mixed',
    retention: 'tombstone',
    content: {
      display_name: 'row',
      name_alt: 'row',
      phone_e164: 'row',
      email: 'row',
      wa_id: 'row',
      notes: 'row',
    },
    structural: ['avatar_key', 'created_by'],
  },
  person_workspaces: {
    ...onServer,
    sync: { direction: 'both', bucket: 'tenant', serverOwned: ['created_by'] },
    merge: 'deterministic_id',
    workspace: 'direct',
    subject: 'mixed',
    retention: 'tombstone',
    content: { role_title: 'row' },
    structural: ['created_by'],
  },
  project_groups: {
    ...onServer,
    sync: { direction: 'both', bucket: 'tenant', serverOwned: ['created_by'] },
    workspace: 'direct',
    retention: 'tombstone',
    content: { name: 'row' },
    structural: ['sort_key', 'created_by'],
  },
  projects: {
    ...onServer,
    sync: { direction: 'both', bucket: 'tenant', serverOwned: ['created_by'] },
    workspace: 'direct',
    retention: 'tombstone',
    content: { name: 'row', description: 'row' },
    structural: ['sort_key', 'created_by'],
  },
  // Two devices that create «مورّدين» offline end with one tag (F0.5-AC8): the server keeps its row and remaps the id.
  tags: {
    ...onServer,
    sync: {
      direction: 'both',
      bucket: 'tenant',
      serverOwned: ['created_by'],
      onlyOnServer: ['name_norm'],
    },
    merge: 'upsert_remap',
    workspace: 'direct',
    retention: 'tombstone',
    content: { name: 'row', name_norm: 'row' },
    structural: ['created_by'],
  },
  // Items name other people, and can hold forwarded text (§9.3).
  items: {
    ...onServer,
    sync: {
      direction: 'both',
      bucket: 'tenant',
      serverOwned: [
        'postponed_count',
        'last_postponed_at',
        'confidence',
        'provenance',
        'tainted_fields',
        'source_capture_id',
        'extraction_item_id',
        'created_by',
      ],
      onlyOnServer: ['search_norm', 'title_norm'],
    },
    workspace: 'direct',
    subject: 'mixed',
    retention: 'tombstone',
    content: { title: 'row', body: 'row', title_norm: 'row' },
    structural: ['lang', 'rrule', 'sort_key', 'tainted_fields', 'created_by'],
  },
  // Link tables (§2.3): the natural key gives the id, removal is a soft delete.
  item_tags: {
    ...onServer,
    sync: { direction: 'both', bucket: 'tenant', serverOwned: [] },
    merge: 'deterministic_id',
    retention: 'tombstone',
  },
  item_people: {
    ...onServer,
    sync: { direction: 'both', bucket: 'tenant', serverOwned: [] },
    merge: 'deterministic_id',
    subject: 'mixed',
    retention: 'tombstone',
  },
  // Insert-only: the rows go with their item.
  item_postponements: {
    ...onServer,
    sync: {
      direction: 'both',
      bucket: 'tenant',
      serverOwned: [],
      window: { column: 'at', days: 400 },
    },
    content: { reason_text: 'row' },
    structural: ['reason_code'],
  },
  // Unlocking sets `unlocked_at`, so the rows go with their item.
  item_field_locks: {
    ...onServer,
    sync: { direction: 'both', bucket: 'tenant', serverOwned: [] },
    merge: 'deterministic_id',
    structural: ['field'],
  },
  // Reminders go with their item. A device snoozes and cancels them through commands; only the server fires them.
  // On devices while waiting, and 30 days after they fired or were cancelled (`finished_at`, generated).
  reminders: {
    ...onServer,
    sync: {
      direction: 'both',
      bucket: 'tenant',
      serverOwned: ['status'],
      window: { column: 'finished_at', days: 30 },
      onlyOnServer: ['finished_at'],
    },
    structural: ['channel_pref'],
  },
  // The inbox. A device marks a notification read or dismissed and changes nothing else (F4.3 Behavior 8).
  notifications: {
    ...onServer,
    sync: {
      direction: 'both',
      bucket: 'user',
      serverOwned: [
        'kind',
        'title',
        'body',
        'deep_link',
        'payload',
        'priority',
        'channels',
        'dedupe_key',
        'sent_at',
        'related_entity',
      ],
      window: { column: 'created_at', days: 30 },
    },
    owner: 'user_id',
    subject: 'mixed',
    retention: { after: 'created_at', days: 180 },
    content: {
      title: { redactAfterDays: 30 },
      body: { redactAfterDays: 30 },
      payload: { redactAfterDays: 30 },
    },
    structural: ['kind', 'deep_link', 'channels', 'dedupe_key', 'related_entity'],
  },
  // Ids, channels and provider codes; they go with their notification.
  notification_deliveries: {
    ...onServer,
    retention: { after: 'at', days: 180 },
    structural: ['provider_message_id', 'error'],
  },
  scheduled_runs: {
    ...onServer,
    owner: 'user_id',
    structural: ['payload'],
  },
  // Metadata of what the owner said; the audio is in object storage (§2.5). On devices while recent or not filed yet
  // (`window_at`, generated: NULL while not filed or soft-deleted, so the sweep keeps it).
  captures: {
    ...onServer,
    sync: {
      direction: 'both',
      bucket: 'user',
      serverOwned: [
        'upload_state',
        'processing_state',
        'failure_stage',
        'failure_code',
        'attempt_count',
        'audio_object_key',
        'audio_deleted_at',
        'processed_at',
        'provenance',
      ],
      window: { column: 'window_at', days: 90 },
      onlyOnServer: ['window_at'],
    },
    owner: 'user_id',
    subject: 'mixed',
    retention: 'tombstone',
    content: { raw_text: 'row', parts: 'row' },
    structural: [
      'audio_object_key',
      'audio_sha256',
      'audio_mime',
      'failure_stage',
      'external_ref',
      'locale_hint',
    ],
  },
  // Insert-only intents against server-owned pipeline state (§3.4 rules 7 and 12); the server sets `status`. On devices
  // for 30 days; the rows go with their capture (`retention.purge` deletes a capture's derived rows, §9.4.1).
  extraction_reviews: {
    ...onServer,
    sync: {
      direction: 'both',
      bucket: 'user',
      serverOwned: ['status'],
      window: { column: 'created_at', days: 30 },
    },
    owner: 'user_id',
    // An edited item names other people.
    subject: 'mixed',
    content: { edited_payload: 'row' },
    structural: ['option_id'],
  },
  capture_requests: {
    ...onServer,
    sync: {
      direction: 'both',
      bucket: 'user',
      serverOwned: ['status'],
      window: { column: 'created_at', days: 30 },
    },
    owner: 'user_id',
    structural: ['from_stage'],
  },
  // Written by the server only (T4.1-03). Retention: an old name ends at `expires_at`; the others go with their entity.
  entity_aliases: {
    ...onServer,
    sync: { direction: 'down', bucket: 'tenant', serverOwned: 'all' },
    workspace: 'direct',
    subject: 'mixed',
    retention: { after: 'expires_at', days: 0 },
    content: { alias: 'row', alias_norm: 'row' },
    structural: [],
  },
  action_groups: {
    ...history,
    sync: {
      direction: 'down',
      bucket: 'user',
      serverOwned: 'all',
      window: { column: 'created_at', days: 7 },
    },
    content: { summary: aged },
    structural: ['actor', 'source_ref'],
  },
  action_log: {
    ...history,
    sync: {
      direction: 'down',
      bucket: 'user',
      serverOwned: 'all',
      window: { column: 'at', days: 7 },
    },
    content: { before: aged, after: aged, inverse: aged, explanation: aged },
    structural: ['command', 'entity_type'],
  },
  sync_commands: {
    ...history,
    sync: {
      direction: 'down',
      bucket: 'user',
      serverOwned: 'all',
      window: { column: 'received_at', days: 7 },
      // Only the executor needs them.
      onlyOnServer: ['args_hash', 'arg_ids'],
    },
    subject: 'owner',
    structural: ['name', 'build_id', 'args_hash', 'error_code', 'root_error_code', 'id_remap'],
  },
  // Public facts about models, without an account behind them.
  ai_model_catalog: {
    ...onServer,
    merge: 'deterministic_id',
    rls: 'system_readable',
    subject: 'none',
    structural: ['model_id', 'capabilities', 'price', 'reasoning'],
  },
  ai_task_config: {
    ...onServer,
    structural: [
      'task_key',
      'primary_model',
      'fallback_models',
      'budget_fallback_model',
      'params',
      'provider_prefs',
      'prompt_version',
    ],
  },
  // Numbers and names of models. Never what was asked or answered.
  // Ids, kinds and counts of what the owner was told. Never the content of an event.
  security_alerts: {
    ...onServer,
    retention: { after: 'fired_at', days: 365 },
    structural: ['rule'],
  },
  security_alert_cursors: onServer,
  // The outbox of the alerts: the address and the text stay until the message is sent or given up, at most a day.
  security_alert_messages: {
    ...onServer,
    retention: { after: 'created_at', days: 2 },
    content: { payload: 'row' },
    structural: [],
  },
  // Item ids whose search index is behind a commit (T3.5-01): ids only, gone within milliseconds.
  search_dirty: { ...onServer, subject: 'none' },
  // When the search sweep last served a tenant: a time per tenant.
  search_sweeps: { ...onServer, subject: 'none' },
  ai_usage: {
    ...onServer,
    retention: { after: 'created_at', days: 730 },
    structural: [
      'task_key',
      'config_hash',
      'prompt_version',
      'requested_chain',
      'served_model',
      'served_provider',
      'generation_id',
      'override_source',
      'escalated_from',
      'error_code',
    ],
  },
  // Caps, sums and counters per month. Nothing that a person wrote.
  ai_budgets: onServer,
} as const satisfies Record<string, TableEntry>;

/** A composite foreign key `(tenant_id, column)` that waits for its parent table. */
export interface PendingForeignKey {
  table: string;
  column: string;
  parent: string;
  /** The task whose migration creates the parent and adds the key. */
  task: string;
}

/**
 * Foreign keys that 02-architecture asks for but whose parent table did not exist when the child was created. Once the
 * parent is in the schema, registry.test.ts fails until the key exists; then the line goes.
 */
export const PENDING_FOREIGN_KEYS: readonly PendingForeignKey[] = [
  { table: 'capture_requests', column: 'capture_id', parent: 'captures', task: 'T1.2-03' },
  { table: 'items', column: 'source_capture_id', parent: 'captures', task: 'T1.2-03' },
  {
    table: 'extraction_reviews',
    column: 'extraction_item_id',
    parent: 'extraction_items',
    task: 'T2.3-04',
  },
  { table: 'items', column: 'extraction_item_id', parent: 'extraction_items', task: 'T2.3-04' },
];
