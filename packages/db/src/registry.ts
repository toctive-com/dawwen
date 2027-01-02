// SPDX-License-Identifier: AGPL-3.0-only
// What is true for a table beyond its columns (02-architecture §2.1). A table arrives here with its migration.
// registry.test.ts compares this file with the schema, and `pnpm check:tables` with the plan (§2.13).

import { REMOVED_VARIANT_WEIGHT, SYNCED_ALIAS_MIN_WEIGHT, type SyncWindow } from '@dawwen/core';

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
  /** Only rows whose number in the column is at least this are on devices. */
  atLeast?: Readonly<Record<string, number>>;
  /** Only rows without `deleted_at` are on devices: a projection that a removal takes off them (§2.13). */
  live?: true;
}

/**
 * What an export archive holds of the table (docs/export-format.md, F0.10). Every table says it, so a new table cannot
 * ship without deciding: `excluded`, or the file `data/<table>.jsonl` with every column except those that no table
 * exports (binary, `tenant_id`, `in_window`, `tsvector`, `vector`) and those in `omit`.
 */
export type ExportMapping =
  | 'excluded'
  | {
      /** `commands`: written again through `core` commands. `history`: to `imported_history`. `none`: to read only. */
      import: 'commands' | 'history' | 'none';
      /** More columns left out, such as server-only folds (`*_norm`) that the importer computes again. */
      omit?: readonly string[];
      /** Ids inside JSON columns that the importer remaps: `column.key`, or `column.*` for every value of an object. */
      idPaths?: readonly string[];
      /** Columns that hold an object key, written again under the new tenant (§8.3). */
      objectKeys?: readonly string[];
      /** The Markdown file each row gets under `markdown/`, for reading without Dawwen. */
      markdown?: 'workspace' | 'project' | 'item';
    };

export interface TableEntry {
  /** Null: the rows never leave the server. */
  sync: Sync | null;
  /** Never in a preset below, so that every table states it (`pnpm check:export`). */
  export: ExportMapping;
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
  /**
   * When a row goes: with the account, some days after a moment, or 30 days after its `deleted_at` (§9.4.1). `keep`:
   * rows with these values do not go at that moment but with what they belong to (its purge, or the account).
   */
  retention:
    | 'account'
    | 'tombstone'
    | { after: string; days: number; keep?: Readonly<Record<string, string | number>> };
  /** Columns that can hold what a person wrote or is: gone with the `row`, or emptied after some days. */
  content: Readonly<Record<string, 'row' | { redactAfterDays: number }>>;
  /** The other text and JSON columns: ids, codes, enums and settings of the system. */
  structural: readonly string[];
}

/** A preset has everything but the export mapping, which each table states itself. */
type Preset = Omit<TableEntry, 'export'>;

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
} as const satisfies Preset;

const signIn = { ...onServer, rls: 'auth_lookup' } as const satisfies Preset;

const history = {
  ...onServer,
  owner: 'user_id',
  subject: 'mixed',
} as const satisfies Preset;

const aged = { redactAfterDays: 90 } as const;

/** The ids of an `Actor`. */
const CREATED_BY = ['created_by.user_id', 'created_by.device_id'];

export const TABLES = {
  tenants: {
    ...onServer,
    export: { import: 'commands' },
    content: { name: 'row' },
    structural: ['default_timezone'],
  },
  users: {
    ...signIn,
    export: { import: 'commands' },
    content: { email: 'row', phone_e164: 'row', display_name: 'row' },
    structural: ['timezone'],
  },
  devices: {
    ...onServer,
    export: 'excluded',
    owner: 'user_id',
    content: { push_token: 'row', webpush_subscription: 'row' },
    structural: ['app_version'],
  },
  auth_sessions: {
    ...onServer,
    export: 'excluded',
    owner: 'user_id',
    retention: { after: 'expires_at', days: 30 },
    content: { user_agent: 'row' },
  },
  auth_passkeys: {
    ...signIn,
    export: 'excluded',
    owner: 'user_id',
    content: { name: 'row' },
    structural: ['transports'],
  },
  // Ids and hashes only; a challenge is useless after its 5 minutes.
  auth_challenges: {
    ...onServer,
    export: 'excluded',
    subject: 'none',
    retention: { after: 'expires_at', days: 1 },
  },
  auth_identities: {
    ...signIn,
    export: 'excluded',
    owner: 'user_id',
    content: { email: 'row', provider_subject: 'row' },
  },
  // Also has the addresses of people without an account, so it cannot wait for the end of an account.
  auth_verifications: {
    ...signIn,
    export: 'excluded',
    subject: 'mixed',
    retention: { after: 'expires_at', days: 30 },
    content: { email: 'row' },
  },
  user_settings: {
    ...onServer,
    export: { import: 'commands' },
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
    export: 'excluded',
    subject: 'mixed',
    retention: { after: 'created_at', days: 1 },
    content: { response_body: 'row' },
    structural: ['key', 'route'],
  },
  tenant_secrets: { ...onServer, export: 'excluded', structural: ['kind'] },
  security_events: {
    ...onServer,
    export: { import: 'none' },
    retention: { after: 'at', days: 365 },
    content: { user_agent: 'row' },
    structural: ['detail'],
  },
  workspaces: {
    ...onServer,
    export: { import: 'commands', omit: ['name_norm'], idPaths: CREATED_BY, markdown: 'workspace' },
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
    export: { import: 'commands', idPaths: CREATED_BY, objectKeys: ['avatar_key'] },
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
    export: { import: 'commands', idPaths: CREATED_BY },
    sync: { direction: 'both', bucket: 'tenant', serverOwned: ['created_by'] },
    merge: 'deterministic_id',
    workspace: 'direct',
    subject: 'mixed',
    retention: 'tombstone',
    content: { role_title: 'row' },
    structural: ['created_by'],
  },
  // The handles of an agent conversation (F3.2 Behavior 3a, §2.9): ids and handle strings, no text anybody wrote. Only
  // the executor reads them, so they never leave the server, and an archive has no use for them. They live and die
  // with their conversation (`agent_message_days`, D-047): no age of their own, or the counter of a live conversation
  // could restart and give `W1` to another entity. The conversation's purge deletes them through the cascading key of
  // `conversation_id` (PENDING_FOREIGN_KEYS); a hard-purged entity keeps its handle with `entity_id` emptied.
  agent_handles: {
    ...onServer,
    export: 'excluded',
    subject: 'mixed',
    retention: 'account',
    structural: ['handle'],
  },
  // The server part of a merge of people (T4.4-07), kept for its undo: the aliases before, by whole rows. It names the
  // people of the merge, so it goes with an erase of any of them (D-053).
  person_merges: {
    ...onServer,
    export: 'excluded',
    subject: 'mixed',
    retention: { after: 'created_at', days: 30 },
    content: { aliases: 'row' },
    structural: ['facts'],
  },
  project_groups: {
    ...onServer,
    export: { import: 'commands', idPaths: CREATED_BY },
    sync: { direction: 'both', bucket: 'tenant', serverOwned: ['created_by'] },
    workspace: 'direct',
    retention: 'tombstone',
    content: { name: 'row' },
    structural: ['sort_key', 'created_by'],
  },
  projects: {
    ...onServer,
    export: { import: 'commands', idPaths: CREATED_BY, markdown: 'project' },
    sync: { direction: 'both', bucket: 'tenant', serverOwned: ['created_by'] },
    workspace: 'direct',
    retention: 'tombstone',
    content: { name: 'row', description: 'row' },
    structural: ['sort_key', 'created_by'],
  },
  // Two devices that create «مورّدين» offline end with one tag (F0.5-AC8): the server keeps its row and remaps the id.
  tags: {
    ...onServer,
    export: { import: 'commands', omit: ['name_norm'], idPaths: CREATED_BY },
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
    export: {
      import: 'commands',
      omit: ['title_norm', 'search_norm'],
      idPaths: CREATED_BY,
      markdown: 'item',
    },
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
    export: { import: 'commands' },
    sync: { direction: 'both', bucket: 'tenant', serverOwned: [] },
    merge: 'deterministic_id',
    retention: 'tombstone',
  },
  item_people: {
    ...onServer,
    export: { import: 'commands' },
    sync: { direction: 'both', bucket: 'tenant', serverOwned: [] },
    merge: 'deterministic_id',
    subject: 'mixed',
    retention: 'tombstone',
  },
  // Insert-only, but for the set-once tombstone of an undo (§3.4 rule 7): the rows go with their item.
  item_postponements: {
    ...onServer,
    export: { import: 'commands' },
    sync: {
      direction: 'both',
      bucket: 'tenant',
      serverOwned: [],
      window: { column: 'at', days: 400 },
    },
    retention: 'tombstone',
    content: { reason_text: 'row' },
    structural: ['reason_code'],
  },
  // Unlocking sets `unlocked_at`, so the rows go with their item.
  item_field_locks: {
    ...onServer,
    export: { import: 'commands' },
    sync: { direction: 'both', bucket: 'tenant', serverOwned: [] },
    merge: 'deterministic_id',
    structural: ['field'],
  },
  // F4.3 Behavior 3: what one occurrence of a series changes. One row per occurrence (its key gives the id); undoing a
  // change sets `deleted_at`, and the rows go with their series. The notes and the location are the owner's text.
  item_occurrence_overrides: {
    ...onServer,
    export: { import: 'commands' },
    sync: { direction: 'both', bucket: 'tenant', serverOwned: [] },
    merge: 'deterministic_id',
    subject: 'mixed',
    retention: 'tombstone',
    content: { fields: 'row' },
  },
  // Reminders go with their item. A device snoozes and cancels them through commands; only the server fires them.
  // On devices while waiting, and 30 days after they fired or were cancelled (`finished_at`, generated).
  reminders: {
    ...onServer,
    export: { import: 'commands' },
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
    export: { import: 'none', idPaths: ['related_entity.id'] },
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
    export: 'excluded',
    retention: { after: 'at', days: 180 },
    structural: ['provider_message_id', 'error'],
  },
  scheduled_runs: {
    ...onServer,
    export: 'excluded',
    owner: 'user_id',
    structural: ['payload'],
  },
  // Metadata of what the owner said; the audio is in object storage (§2.5). On devices while recent or not filed yet
  // (`window_at`, generated: NULL while not filed or soft-deleted, so the sweep keeps it).
  captures: {
    ...onServer,
    // Written again by `capture.create`; `window_at` is generated, and the recording moves to the new tenant's key.
    export: { import: 'commands', omit: ['window_at'], objectKeys: ['audio_object_key'] },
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
    export: { import: 'none' },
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
    export: { import: 'none' },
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
    export: { import: 'commands', omit: ['alias_norm'] },
    // A weak guess, such as a nickname that several names share, stays on the server (F2.6 Behavior 5).
    sync: {
      direction: 'down',
      bucket: 'tenant',
      serverOwned: 'all',
      atLeast: { weight: SYNCED_ALIAS_MIN_WEIGHT },
    },
    workspace: 'direct',
    subject: 'mixed',
    // A generated variant that the owner removed stays, so that the next rename does not generate it again (F2.6).
    retention: { after: 'expires_at', days: 0, keep: { weight: REMOVED_VARIANT_WEIGHT } },
    content: { alias: 'row', alias_norm: 'row' },
    structural: [],
  },
  // The running timer (F5.7 focus sessions, F6.5 manual timers, §2.7): a normal LWW row that devices write through the
  // focus and timer commands. On devices while open (`ended_at` NULL) and 90 days after it ended. One open session per
  // user is command semantics (`timer.start`), not a natural key, so a second create is refused (§3.4 rule 11). The
  // logged time is in `time_entries`; the archive keeps the sessions to read, and the import does not run them again.
  focus_sessions: {
    ...onServer,
    export: { import: 'none' },
    sync: {
      direction: 'both',
      bucket: 'user',
      serverOwned: [],
      window: { column: 'ended_at', days: 90 },
    },
    owner: 'user_id',
    workspace: 'direct',
    subject: 'mixed',
    content: { next_step: 'row' },
  },
  // The morning brief (F5.2), one per user and day. The worker writes it; devices get the last 30 days and change only
  // `played_at` and `listened_ms` (`brief.markPlayed`). Its id is the UUIDv5 of tenant, user and date (§3.4 rule 11).
  // `retention.apply` empties the script at 90 days; the audio goes by the TTS lifecycle of the object store (§9.4.1).
  briefs: {
    ...onServer,
    // Generated again by the worker after an import; the archive keeps what was heard.
    export: { import: 'none' },
    sync: {
      direction: 'down',
      bucket: 'user',
      serverOwned: [
        'plan_id',
        'date',
        'locale',
        'script',
        'script_hash',
        'voice',
        'audio_object_key',
        'duration_ms',
        'status',
        'content_provenance',
        'created_at',
        'updated_at',
      ],
      window: { column: 'date', days: 30 },
    },
    merge: 'deterministic_id',
    owner: 'user_id',
    subject: 'mixed',
    content: { script: { redactAfterDays: 90 } },
    structural: ['script_hash', 'voice', 'audio_object_key'],
  },
  // Connected external calendars (F4.6, §2.10). Server-only: the account and its credentials, which are in
  // `tenant_secrets` (never synced). The archive keeps the account so the owner knows what was connected; the import
  // does not connect it again, which needs a fresh consent.
  calendar_accounts: {
    ...onServer,
    export: { import: 'none', omit: ['secret_id'] },
    owner: 'user_id',
    content: { account_email: 'row' },
    structural: ['last_error'],
  },
  // The calendars of an account. Devices get all of them and change only the mapping (`workspace_id`, `color`); the
  // sync worker writes the rest, and the owner-only online commands `calendar.setTarget` and `calendar.setWriteAccess`
  // move `is_dawwen_target` and `sync_direction` (D-068, D-081). The cursor and the push channel stay here.
  calendars: {
    ...onServer,
    // The provider's ids, cursor and push channel are bookkeeping of this instance; the channel never leaves the server
    // (§2.13), its token hash included (binary columns are never exported anyway: it is named so nobody has to know).
    export: {
      import: 'none',
      omit: ['external_id', 'sync_token', 'push_channel_id', 'push_token_hash', 'push_expires_at'],
    },
    sync: {
      direction: 'both',
      bucket: 'user',
      serverOwned: [
        'account_id',
        'external_id',
        'name',
        'sync_direction',
        'is_dawwen_target',
        'sync_token',
        'push_channel_id',
        'push_token_hash',
        'push_expires_at',
        'created_at',
        'updated_at',
      ],
      onlyOnServer: [
        'external_id',
        'sync_token',
        'push_channel_id',
        'push_token_hash',
        'push_expires_at',
      ],
    },
    owner: 'user_id',
    workspace: 'direct',
    content: { name: 'row' },
    structural: ['external_id', 'sync_token', 'push_channel_id'],
  },
  // Imported events (F4.6 Behavior 4): other people's text, so they leave with the window and the account and are never
  // exported (the provider keeps them; an import connects again). Devices get −60 … +60 days of them; a deleted event is
  // a tombstone until the sync worker hard-deletes it.
  calendar_events: {
    ...onServer,
    export: 'excluded',
    sync: {
      direction: 'down',
      bucket: 'user',
      serverOwned: 'all',
      window: { column: 'start_at', days: 60, ahead: 60 },
    },
    owner: 'user_id',
    workspace: 'direct',
    subject: 'mixed',
    // A provider deletion is a tombstone. An event that leaves the server window (−60 … +180 days) is hard-deleted by
    // the calendar sync worker (§9.4.1, F4.6 Behavior 4), without a deleted_at: `retention` has no "window end" rule
    // for a table that also has tombstones, so that deletion is the worker's (open item of T4.6-02 in status.json).
    retention: 'tombstone',
    content: { title: 'row', description: 'row', location: 'row' },
    structural: ['provider_event_id', 'ical_uid', 'recurring_event_id', 'source_tz', 'etag'],
  },
  // Which item a provider event is (F4.6 Behavior 4 and 5), written by the server only. Excluded like the events:
  // after an import, connecting again links nothing until the owner promotes or Dawwen writes again.
  calendar_links: {
    ...onServer,
    export: 'excluded',
    sync: { direction: 'down', bucket: 'user', serverOwned: 'all' },
    owner: 'user_id',
    structural: ['external_event_id', 'recurring_event_id', 'etag'],
  },
  // Facts about people (F3.6). Devices get a projection: the user's normal facts that are suggested or accepted and not
  // deleted, with the columns of §2.13 and the `tenant_id` that every stream filters by. Sensitive facts stay here.
  memory_facts: {
    ...onServer,
    // Every fact, whatever its status or sensitivity, with its `ai_use_allowed` (D-052, D-090, D-102).
    // `person_id` is generated from the subject.
    export: { import: 'commands', omit: ['person_id'], idPaths: CREATED_BY },
    sync: {
      direction: 'down',
      bucket: 'user',
      serverOwned: 'all',
      rows: { sensitivity: ['normal'], status: ['suggested', 'accepted'] },
      live: true,
      onlyOnServer: [
        'person_id',
        'workspace_id',
        'source_capture_id',
        'confidence',
        'sensitivity',
        'ai_use_allowed',
        'decided_at',
        'created_by',
        'expires_at',
        'deleted_at',
        'updated_at',
      ],
    },
    owner: 'user_id',
    workspace: 'direct',
    subject: 'mixed',
    retention: 'tombstone',
    content: { fact: 'row' },
    structural: ['created_by'],
  },
  // Insert-only (§3.4 rule 7): the edit command writes it, on the device too (F2.8 works offline); the server sets
  // `embedding_id` and `applied_at`. On devices for 365 days ("what Dawwen learned"); kept with the account, deleted
  // with their workspace or by the owner (F2.8 Behavior 5). The importer writes them again with the new ids; the
  // embedding is made again (embeddings are not exported).
  // For the item purge (T0.5-19 `item.purge`, the nightly tombstone purge of §9.4.1): `corrections_item_fk` is NO ACTION
  // and corrections outlive a deleted item, so the purge of an item must delete its corrections first (they are its
  // derived rows), or it fails on the key.
  corrections: {
    ...onServer,
    export: { import: 'commands', omit: ['embedding_id'] },
    sync: {
      direction: 'both',
      bucket: 'tenant',
      serverOwned: ['embedding_id', 'applied_at'],
      window: { column: 'created_at', days: 365 },
    },
    workspace: 'direct',
    // A value or a snippet can name another person (D-053).
    subject: 'mixed',
    content: { ai_value: 'row', user_value: 'row', context_snippet: 'row' },
    structural: ['field'],
  },
  action_groups: {
    ...history,
    export: { import: 'history', idPaths: ['actor.user_id', 'actor.device_id', 'source_ref.*'] },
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
    export: { import: 'history' },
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
    export: 'excluded',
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
  // Ramadan, the Eids and days off (§2.7). The curated national holidays are rows of the system tenant, which devices
  // read as reference data; a tenant's own rows are written through commands. Only the server says where a row comes
  // from. Devices hold the rows that start in the previous, current or next year (Gregorian, so also Hijri).
  calendar_overrides: {
    ...onServer,
    // The tenant's own rows only; the system tenant's are reference data (docs/export-format.md).
    export: { import: 'commands', idPaths: CREATED_BY },
    sync: {
      direction: 'both',
      bucket: 'tenant',
      serverOwned: ['source', 'created_by'],
      window: { column: 'start_date', days: 731, ahead: 731 },
    },
    merge: 'deterministic_id',
    rls: 'system_readable',
    workspace: 'direct',
    retention: 'tombstone',
    content: { name: 'row', name_alt: 'row' },
    structural: ['holiday_key', 'created_by'],
  },
  // Public facts about models, without an account behind them.
  ai_model_catalog: {
    ...onServer,
    export: 'excluded',
    merge: 'deterministic_id',
    rls: 'system_readable',
    subject: 'none',
    structural: ['model_id', 'capabilities', 'price', 'reasoning'],
  },
  ai_task_config: {
    ...onServer,
    export: { import: 'commands' },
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
    export: { import: 'none' },
    retention: { after: 'fired_at', days: 365 },
    structural: ['rule'],
  },
  security_alert_cursors: { ...onServer, export: 'excluded' },
  // The outbox of the alerts: the address and the text stay until the message is sent or given up, at most a day.
  security_alert_messages: {
    ...onServer,
    export: 'excluded',
    retention: { after: 'created_at', days: 2 },
    content: { payload: 'row' },
    structural: [],
  },
  // Item ids whose search index is behind a commit (T3.5-01): ids only, gone within milliseconds.
  search_dirty: { ...onServer, export: 'excluded', subject: 'none' },
  // When the search sweep last served a tenant: a time per tenant.
  search_sweeps: { ...onServer, export: 'excluded', subject: 'none' },
  ai_usage: {
    ...onServer,
    export: { import: 'none', omit: ['generation_id'] },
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
  ai_budgets: { ...onServer, export: { import: 'none' } },
  // Sums of `ai_usage` per Cairo day: derived, so the export leaves them out and the new instance computes them again.
  ai_usage_rollups: {
    ...onServer,
    export: 'excluded',
    workspace: 'direct',
    retention: { after: 'day', days: 730 },
    structural: ['task_key', 'model'],
  },
  // OpenRouter's charge per key and UTC day next to ours, in the system tenant: about the installation, not an account.
  ai_cost_reconciliations: {
    ...onServer,
    export: 'excluded',
    subject: 'none',
    retention: { after: 'day', days: 400 },
    structural: ['model'],
  },
} as const satisfies Record<string, TableEntry>;

/** A composite foreign key `(tenant_id, column)` that waits for its parent table. */
export interface PendingForeignKey {
  table: string;
  column: string;
  parent: string;
  /** The task whose migration creates the parent and adds the key. */
  task: string;
  /** What the key must do when the parent row goes; registry.test.ts checks it once the key exists. */
  onDelete?: 'cascade' | 'set null';
}

/**
 * Foreign keys that 02-architecture asks for but whose parent table did not exist when the child was created. Once the
 * parent is in the schema, registry.test.ts fails until the key exists; then the line goes.
 */
export const PENDING_FOREIGN_KEYS: readonly PendingForeignKey[] = [
  {
    table: 'extraction_reviews',
    column: 'extraction_item_id',
    parent: 'extraction_items',
    task: 'T2.3-04',
  },
  { table: 'items', column: 'extraction_item_id', parent: 'extraction_items', task: 'T2.3-04' },
  // `corrections` is insert-only (`keep_appended`, migration 0033): `extraction_item_id` cannot be set to NULL, so
  // `SET NULL` would fail. A purged capture takes its derived rows with it (§2.5 soft delete, §9.4.1), and deleting a
  // workspace deletes corrections with the capture rows (§9.6), so the key cascades, as `corrections_capture_fk` does.
  {
    table: 'corrections',
    column: 'extraction_item_id',
    parent: 'extraction_items',
    task: 'T2.3-04',
    onDelete: 'cascade',
  },
  // An embedding is derived and goes when its content is purged (§9.4); the correction stays and is embedded again.
  // `embedding_id` is one of the columns `keep_appended` lets change.
  {
    table: 'corrections',
    column: 'embedding_id',
    parent: 'embeddings',
    task: 'T3.5-02',
    onDelete: 'set null',
  },
  // The handles of a conversation go with it (§9.4.1), and the turn that issued them is kept with it too.
  {
    table: 'agent_handles',
    column: 'conversation_id',
    parent: 'agent_conversations',
    task: 'T3.1-01',
    onDelete: 'cascade',
  },
  { table: 'agent_handles', column: 'issued_turn_id', parent: 'agent_turns', task: 'T3.1-17' },
  // A brief names the plan it read (§2.7). Plans are regenerated, not purged, while their brief exists; the key keeps
  // the brief when a plan goes all the same.
  { table: 'briefs', column: 'plan_id', parent: 'plans', task: 'T5.1-01', onDelete: 'set null' },
];
