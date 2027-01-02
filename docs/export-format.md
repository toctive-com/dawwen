# Export format (v1)

An owner can take all of their data out of Dawwen as one zip file, read it without Dawwen, and bring it back into an
empty Dawwen. This page is the contract for that file: what is in it, how each value is written, how the format
changes, and how an import gives every row a new id. Whoever writes or reads an archive follows it: the serializer
(`packages/db/export`, `T0.10-14`), the export job (`T0.10-03`), the importer (`T0.10-07`) and the id remap
(`T0.10-11`).

The product rules are in [E0 F0.10](plan/features/E0-foundations.md#f010-data-exportimport--account-deletion), the
architecture in [02-architecture](plan/02-architecture.md) §9.4 (export, retention), §8.3 (object keys) and §2 (tables).
D-069 decides that Dawwen has its own import format; D-052, D-090, D-101 and D-102 decide that facts about people,
sensitive facts with their AI-use flag, and `address_gender` are part of it.

Every table's entry in `packages/db/src/registry.ts` carries its export mapping (`export`, see
[Adding a table](#adding-a-table)). `pnpm check:export` fails when a table of the database has no mapping, when a
mapping names a column the table does not have, and when the [table list](#tables) says something else than the
mappings, so a new table cannot be added without deciding whether it is exported.

## The archive

A zip file (ZIP64 when it needs it). Every entry name is UTF-8 (general-purpose flag bit 11), NFC, with `/` between
folders, relative, with no `..` segment, and every entry is a regular file: no symlinks, no device files, no folder
entries. Text files are deflated; audio and attachments, which are compressed already, are stored.

```text
dawwen-export-2026-12-29-0194f3a2.zip
├─ manifest.json                       what is in the archive, with a sha256 per file
├─ README.md                           what each folder holds, in Arabic and English
├─ schema/<table>.schema.json          JSON Schema of one line of data/<table>.jsonl
├─ data/<table>.jsonl                  every row of a table, one JSON object per line
├─ markdown/<workspace>/<project>/<item>.md
├─ markdown/<workspace>/_no-project/<item>.md
├─ markdown/_captures/<yyyy-mm>/<capture>.md
├─ audio/<capture_id>.<ext>
└─ attachments/<attachment_id>.<ext>
```

The folders `markdown/`, `audio/` and `attachments/` are there from the milestone that brings their tables: items,
projects and tags are in the database now; captures and attachments arrive later. An archive has no other entries: whatever `manifest.json` does not list is
refused by the importer (zip-slip rule, F0.10).

The archive is built in the object store at `t/{tenant_id}/exports/{id}.zip` and lives 7 days (§8.3); how it is
downloaded is `T0.10-03`'s and does not change the format.

## `manifest.json`

The last entry of the zip, because it holds the hashes of everything before it, so the archive can be written as a
stream; a reader finds it through the zip's central directory. It is a JSON object:

```json
{
  "format": "dawwen-export",
  "format_version": 1,
  "created_at": "2026-12-29T09:41:07.512345Z",
  "export_id": "0194f3a2-7c1e-7b52-9d0a-5c2f61e0a913",
  "scope": { "kind": "workspace", "workspace_id": "0194f0aa-1b2c-7d3e-8f40-1a2b3c4d5e6f" },
  "tenant": { "id": "0194e9c0-0000-7000-8000-000000000001", "name": "مطبخ زايد" },
  "source": { "build_id": "2026.12.28-4f1c2ab", "migration": "0021_entity-aliases" },
  "timezone": "Africa/Cairo",
  "tables": {
    "workspaces": {
      "rows": 3,
      "files": ["data/workspaces.jsonl"],
      "schema": "schema/workspaces.schema.json"
    }
  },
  "files": [
    { "path": "data/workspaces.jsonl", "bytes": 1832, "sha256": "9f2c…" },
    { "path": "schema/workspaces.schema.json", "bytes": 2410, "sha256": "41aa…" },
    { "path": "README.md", "bytes": 3120, "sha256": "c07e…" }
  ],
  "missing": [
    { "kind": "audio", "capture_id": "0194f3a0-…", "reason": "pending_upload" },
    { "kind": "audio", "capture_id": "0194d1b4-…", "reason": "retention" }
  ]
}
```

| Field | Meaning |
|---|---|
| `format` | Always `dawwen-export`. A reader refuses anything else. |
| `format_version` | The integer of [Versions](#versions). This page is version **1**. |
| `created_at` | When the snapshot was read, as a [time](#values). Every row in the archive is as it was at that moment. |
| `export_id` | The `data_exports.id` of the export. |
| `scope` | `{ "kind": "account" }`, or `{ "kind": "workspace", "workspace_id" }` (see [Scope](#scope)). |
| `tenant` | The id and name of the tenant the data came from. The importer never reuses the id. |
| `source` | The build that wrote the archive and the last database migration it knew: together they say which columns a table had. |
| `timezone` | The tenant's `default_timezone`. Times stay in UTC; Markdown dates use this zone. |
| `tables` | One key per exported table, always present even with 0 rows: `rows` (the number of lines), `files` (its JSONL files in order) and `schema`. |
| `files` | Every other entry of the zip, each with `bytes` and the lowercase hex `sha256` of its bytes. The manifest does not list itself. |
| `missing` | Files the archive should hold but does not, each with a `reason`: `pending_upload` (the audio or attachment is still on a device, F0.10 edge case; the app warns before export), `retention` (purged by `retention.apply`, `captures.audio_deleted_at` is set), `discarded` (the owner deleted it). |

A reader checks, before it reads anything else: `format`, `format_version`, that each listed file exists with its
size and sha256, and that no entry is unlisted. Unknown keys in the manifest are ignored, so a later version can add
keys without breaking an older reader of the same `format_version`.

## Tables

`data/<table>.jsonl` holds every row of a user-data table: synced tables and tables that stay on the server, people
and facts about them included (D-052), and sensitive facts with their `ai_use_allowed` flag (D-090, D-102). Secrets,
sessions, credentials, sign-in tokens and bookkeeping of the system are never in an archive.

The registry entry of a table decides; this list says the same in words, and `pnpm check:export` fails when the two
disagree about a table, its Export or its Import. **Export** is `jsonl` (with the columns left out, if any) or
`excluded`. **Import** says what the importer does with the rows:

- `commands`: live rows are created through `core` commands run on the server (F0.10), with new ids.
- `history`: the rows go to the read-only `imported_history` table (02 §2.9) and never feed undo.
- `none`: the rows are there to read; the new tenant writes its own.
- `—`: the table is not in an archive.

| Table | Export | Import | Notes |
|---|---|---|---|
| `tenants` | jsonl | commands | One row. Its name, locale and timezone go to the new tenant; plan and status do not. |
| `users` | jsonl | commands | The people of the account. All map to the importing user (v1 has one user per tenant); the importing user keeps their own email and sign-in. |
| `user_settings` | jsonl | commands | Every settings group, and `address_gender` (D-101). Written with `settings.update`. |
| `workspaces` | jsonl without `name_norm` | commands | The archive's personal workspace becomes the new tenant's personal workspace (there is one per tenant). |
| `people` | jsonl | commands | Tenant-level, so one person can span workspaces. |
| `person_workspaces` | jsonl | commands | The id is recomputed from the new ids (see [Ids on import](#ids-on-import)). |
| `project_groups` | jsonl | commands | |
| `projects` | jsonl | commands | `goal_id` follows the map once goals exist; until then it is `null`. |
| `tags` | jsonl without `name_norm` | commands | `workspace_id` NULL is a tenant-wide tag. Two tags with the same name fold into one, as two devices' tags do (merge `upsert_remap`). |
| `items` | jsonl without `title_norm`, `search_norm` | commands | A series keeps its `rrule`; a materialized occurrence keeps `series_id`, `original_start` and `original_date`, and its id is computed again from the new series id and `original_start` (F4.3). A split-off series keeps `split_from_id`, which follows the map of `items`. Keeps `provenance` and `tainted_fields` (02 §2.4): the importer sets them server-side as the archive says, never trusting a row more than it was. `postponed_count` and `last_postponed_at` are recomputed from `item_postponements`. `source_capture_id` follows the map of `captures`. Links to rows that are not in the archive yet (`goal_id`, `meeting_id`, `extraction_item_id`) become `null`. |
| `item_tags` | jsonl | commands | The id is recomputed from the new item and tag ids. |
| `item_people` | jsonl | commands | The id is recomputed from the new item and person ids and the role. |
| `item_postponements` | jsonl | commands | Insert-only; every row, also those outside the 400-day device window, with the `deleted_at` of an undone postpone. |
| `item_field_locks` | jsonl | commands | The id is recomputed from the new item id and the field, so a locked field stays locked. |
| `item_occurrence_overrides` | jsonl | commands | What one occurrence of a series changes (F4.3): the id is recomputed from the new series id and `original_start`, and `materialized_item_id` follows the map. |
| `reminders` | jsonl | commands | Written again by the reminder commands with the new item id; `finished_at` is generated from the status and recomputed. A reminder whose `fire_at` has passed stays as it was, it does not fire again. |
| `captures` | jsonl without `window_at` | commands | With `parts`, `provenance` and `audio_deleted_at`; the audio is in `files` or `missing`, and `audio_object_key` is written again under the new tenant (rule 6 below). Written again by `capture.create` with the new ids; the server-owned state (`upload_state`, `processing_state`, the failure) is set as the archive says, and an imported capture is not sent to the pipeline again unless the owner asks. `window_at` is generated. |
| `notifications` | jsonl | none | What the owner was told and when they read it. The import does not send them again. |
| `extraction_reviews` | jsonl | none | The owner's review decisions, as they are. The import does not decide again; the new tenant's items carry the outcome. |
| `capture_requests` | jsonl | none | What the owner asked of a capture (reprocess, back to review, audio missing), as it is. The import runs nothing again. |
| `focus_sessions` | jsonl | none | Focus sessions (F5.7) and manual timers (F6.5), also the open one: item, workspace, planned and real end, paused time, outcome and the owner's next step. The time they logged is in `time_entries`; the import does not start or end them again. |
| `time_entries` | jsonl | commands | Every logged span (F6.5, focus sessions of F5.7), also those outside the 90-day device window, with `confirmed_at`, the `deleted_at` of an undone entry and the `voids_entry_id` of an edit. Written again with the new workspace, item and entry ids; `focus_session_id` becomes `null`, since the sessions are only there to read, and so does `calendar_link_id`, since `calendar_links` are not exported. |
| `briefs` | jsonl | none | The morning briefs (F5.2): the script (empty after 90 days, §9.4.1), its status and when the owner played it and how far. The audio is synthesized speech of the script and is not in the archive; `audio_object_key` stays as it was. The import does not generate or send them again. |
| `calendar_accounts` | jsonl without `secret_id` | none | The connected calendar accounts (F4.6): provider, address and status, so the owner sees what was connected. The credentials are in `tenant_secrets` and never in an archive; the import connects nothing, which needs a new consent. |
| `calendars` | jsonl without `external_id`, `sync_token`, `push_channel_id`, `push_token_hash`, `push_expires_at` | none | The calendars of those accounts with their mapping: workspace, color, writing (D-068, D-081). The provider's ids, cursor and push channel belong to this instance; the push channel never leaves the server. |
| `corrections` | jsonl without `embedding_id` | commands | What the owner corrected of what the AI decided (F2.8), every row, also those outside the 365-day device window. Written again with the new item, workspace and action group ids; ids inside `ai_value`/`user_value` follow the map. The embedding is made again. |
| `entity_aliases` | jsonl without `alias_norm` | commands | Aliases that come from a name (`source='user'`) are written again by the commands that create the entity; corrections and learned variants are written with the new `entity_id`. |
| `memory_facts` | jsonl without `person_id` | commands | Every fact about a person or workspace, whatever its `status` (`suggested`, `accepted`, `rejected`, D-052) or `sensitivity`, with `ai_use_allowed` (D-090, D-102), `expires_at` and the `deleted_at` of a forgotten fact. `source_item_id` and `source_capture_id` follow the maps of `items` and `captures`; `subject_id` follows the map of `people` or `workspaces` by `subject_type`; `person_id` is generated from it. The importer writes a sensitive fact only with the owner's `created_by.kind='user'` as the archive has it, never from a suggestion. |
| `calendar_overrides` | jsonl | commands | The tenant's own rows only: confirmed or shifted Ramadan/Eid dates and the owner's days off. The curated holidays of the system tenant are reference data and are not in the archive; the new instance has its own. A computed row keeps its id, which `(kind, hijri_year)` gives. |
| `action_groups` | jsonl | history | As they are: rows older than 90 days carry the content-free summary (§9.4.1). |
| `action_log` | jsonl | history | As they are: redacted rows keep only field names (`redacted_at` set). |
| `security_events` | jsonl | none | The security activity of the account (02 §9.4). |
| `security_alerts` | jsonl | none | What the owner was told; ids, kinds and counts only. |
| `ai_task_config` | jsonl | commands | The owner's AI overrides. A model the new instance does not know falls back to the code default. |
| `ai_usage` | jsonl without `generation_id` | none | Numbers only. `generation_id` is a raw provider id (F0.10). |
| `ai_budgets` | jsonl | none | The caps and sums per month. The importer keeps the owner's caps, alert levels and escalation limit; the new instance reconciles `spent_usd` from `ai_usage`. |
| `devices` | excluded | — | Push tokens and capture credentials. A device signs in again on the new instance. |
| `auth_sessions` | excluded | — | Sessions. |
| `auth_passkeys` | excluded | — | Credentials bound to the old instance's domain. |
| `auth_challenges` | excluded | — | Sign-in bookkeeping that ends in minutes. |
| `auth_identities` | excluded | — | Sign-in links to Google and Apple; the owner links them again. |
| `auth_verifications` | excluded | — | Magic-link and code hashes. |
| `idempotency_keys` | excluded | — | 24 h replay cache of the API (02 §2.2). |
| `tenant_secrets` | excluded | — | Never secrets. |
| `sync_commands` | excluded | — | Sync bookkeeping (hashes, device clocks, error codes); the changes themselves are in `action_log`. |
| `security_alert_cursors` | excluded | — | Where the alert job stopped reading. |
| `search_dirty` | excluded | — | Items whose search index waits for its rewrite after a commit. |
| `search_sweeps` | excluded | — | When the search sweep last served the tenant. |
| `person_merges` | excluded | — | What the undo of a merge of people gives back (aliases before it), kept 30 days; the merge itself is in `action_log`. |
| `security_alert_messages` | excluded | — | Outbox of alerts, kept at most 2 days. |
| `notification_deliveries` | excluded | — | Per-device delivery bookkeeping with raw provider message ids; devices are excluded too. |
| `scheduled_runs` | excluded | — | Job bookkeeping. The import schedules the next runs again from the reminders. |
| `calendar_events` | excluded | — | Copies of the provider's events, with other people's titles, descriptions and places (F4.6); they stay with the provider and arrive again when the owner connects the calendar on the new instance. An event the owner acted on is an item and is exported as one. |
| `calendar_links` | excluded | — | Which provider event an item is. The new instance has no connected calendar to link to; a promoted or Dawwen-written event is exported as its item. |
| `ai_model_catalog` | excluded | — | Public facts about models in the system tenant, not the owner's data. |
| `ai_usage_rollups` | excluded | — | Daily sums of `ai_usage`; the new instance computes them again from the imported calls. |
| `ai_cost_reconciliations` | excluded | — | The installation's daily comparison with OpenRouter, in the system tenant. |

### Tables that come later

Every table that a later migration adds gets its line above in the same pull request. What the plan already says
about them, so their authors do not have to decide again:

- **Content tables are exported and imported through commands:** `item_links`,
  `attachments`, `transcripts`, goals, seasons, habits, plans, reviews, meetings, calendar rows that Dawwen owns,
  `retention_policies`, `import_jobs`. When one of them arrives, the `null` links of `items` above to it follow the map
  instead.
- **Pipeline rows are exported and not imported** (`none`): `extractions`, `extraction_items`, `extraction_reviews`,
  `capture_events`. They explain how an item was understood; the import does not run the pipeline
  again unless the owner asks.
- **Derived rows are excluded and rebuilt** by jobs after an import: `embeddings`, search columns (`search_norm`,
  `title_norm`, every `*_norm`), and `in_window`.
- **`imported_history`** is exported (`history`): an archive of an imported tenant carries its older history on.
- **`data_exports`** and `deletion_requests` are excluded: they describe this instance's jobs, and an archive never
  contains another archive.
- WhatsApp and email rows follow their retention windows (§9.4.1): what has been nulled is exported as `null`.

### Columns

A JSONL line has **every column** of the table except:

- binary columns (`bytea`: hashes, keys, credentials), which never leave the server;
- `tenant_id` (the manifest names the tenant once);
- `in_window`, `tsvector` and `vector` columns, and server-only folds (`name_norm`, `title_norm`, `alias_norm`, …),
  which the importer computes again;
- the columns that the table's line above lists after "without".

A column whose value was redacted or purged by retention is exported as it is now (`null`, or the redacted shape).
Soft-deleted rows (`deleted_at` set, F0.5 Recently deleted) are exported with their `deleted_at`, and the import keeps
them deleted, so the 30-day purge goes on counting.

## Values

Every JSONL file is UTF-8 without a byte-order mark, one JSON object per line, `\n` after every line including the
last, no blank lines. Text is written exactly as it is stored: no Unicode normalisation, no bidi marks added, so an
Arabic title such as `"اتصل بالمورد بكرة"` is byte-for-byte what the owner wrote.

| Postgres type | JSON |
|---|---|
| `uuid` | string, lowercase with hyphens |
| `text`, `citext`, enums | string |
| `boolean` | `true` / `false` |
| `smallint`, `integer`, `bigint` | number (a `bigint` column that can pass 2⁵³ − 1 is mapped as a string by its registry entry) |
| `real`, `double precision` | number, the shortest form that reads back the same value |
| `numeric` | string with the column's scale: `"0.012500"`; never a float |
| `timestamptz` | string in UTC with microseconds: `"2026-12-29T09:41:07.512345Z"` |
| `date` | string `"2026-12-29"` |
| `jsonb` | the JSON value itself, not a string |
| arrays | JSON array of the element type |
| NULL | `null`; the key is always present |

**Canonical lines.** Keys are sorted by Unicode code point; there is no whitespace outside strings; strings use the
escapes of `JSON.stringify` and no others. Rows are sorted by `id` (by their primary-key columns in order when the table
has no `id`). The same rows therefore always give the same bytes, and the sha256 of a table's files is its content
hash: the coverage harness of `T0.10-14` compares it with the source tenant, and a same-id restore must give it back
(F0.10 AC 13).

**Large tables.** A JSONL file stops before 1 GiB at a line end, and the table goes on in
`data/<table>.2.jsonl`, `data/<table>.3.jsonl`, and so on; `tables.<table>.files` lists them in order. The import
limit of 2 GB per entry (F0.10) is never reached by a valid archive.

**Schemas.** `schema/<table>.schema.json` is a JSON Schema (draft 2020-12) of one line, generated from the registry and
the database schema by `T0.10-14`: types and formats as in the table above, the enum values, `null` where the column
is nullable, `additionalProperties: false`. Anyone can validate an archive with any JSON Schema tool.

## Scope

An **account** archive has every row of every exported table of the tenant.

A **workspace** archive has:

- the workspace's own row (registry `workspace: 'self'`) and every row with its `workspace_id` (`direct`);
- rows of child tables whose parent is in the archive (planned `via:<fk>` scope of §9.4, such as an item's tags);
- tenant-level rows that those rows point to: the people linked to the workspace through `person_workspaces`, the
  tags with `workspace_id` NULL that its items use, the captures its items came from;
- no account tables: `tenants`, `users`, `user_settings`, `security_events`, `security_alerts`, `ai_task_config`,
  `ai_usage` and `ai_budgets` are in `tables` with 0 rows.

A fact about a person who is also in another workspace is in the archive only when its `workspace_id` is the
archive's workspace or NULL.

## Markdown

`markdown/` is for reading, in any editor or file browser, without Dawwen. The importer never reads it; the JSONL is
the data.

```text
markdown/
├─ مطبخ-زايد--5e6f7a8b/
│  ├─ README.md                      the workspace: name, projects, counts
│  ├─ افتتاح-الفرع--9a0b1c2d/
│  │  ├─ README.md                   the project: description, status, dates
│  │  └─ اتصل-بالمورد-بكرة--e0a913c4.md
│  └─ _no-project/
│     └─ فكرة-منيو-رمضان--77b1d0e2.md
└─ _captures/
   └─ 2026-12/
      └─ 2026-12-29-0941--3fa8c2b1.md
```

**File and folder names.** From the title or name:

1. NFC, then keep letters and digits of any script (Unicode `L`, `M` and `N`), so Arabic stays Arabic.
2. Every run of other characters (spaces, punctuation, emoji, tatweel `ـ`, bidi and control characters) becomes one
   `-`; leading and trailing `-` go.
3. At most 60 characters; an empty result becomes `item`, `project` or `workspace`.
4. Then `--` and the last 8 hex digits of the row's id, so two items called "متابعة" never collide and a rename
   keeps its file findable.

So "🔥 اتصل بالمورد بكرة!" becomes `اتصل-بالمورد-بكرة--e0a913c4.md`, and the original title stays inside the file. The
names are the same on Linux, macOS and Windows: none of `<>:"/\|?*`, no trailing dot or space, and the Windows device
names (`CON`, `NUL`, …) never appear because of the id suffix. Folders that Dawwen adds start with `_`, which step 2
cannot produce.

**An item file.** YAML front matter, then the title, then the body as it is stored (it is Markdown already):

```markdown
---
id: 0194f3a2-7c1e-7b52-9d0a-5c2f61e0a913
type: task
status: todo
priority: 1
due: 2026-12-31
workspace: مطبخ زايد
project: افتتاح الفرع
tags: [موردين]
people: [{ name: حسن, role: assignee }]
lang: ar-EG
dir: rtl
created_at: 2026-12-29T11:41:07+02:00
updated_at: 2026-12-29T11:41:07+02:00
audio: ../../../audio/0194f3a0-5b6c-7d8e-9f01-23456789abcd.m4a
---

# اتصل بالمورد بكرة

اسأله عن أسعار الزيت الجديدة قبل الخميس.
```

- Times are in the tenant's `timezone` with their offset; `due` is the `due_date` when the precision is a day or wider.
- `dir: rtl` is written when `lang` is `ar-EG` or `mixed`, for viewers that read it; the text itself carries no bidi
  marks.
- `audio` and attachments are relative links into `audio/` and `attachments/`; a file that is
  [missing](#manifestjson) is written as a comment saying why ("الصوت اتمسح بعد 30 يوم حسب إعداداتك").
- Soft-deleted items have no Markdown file.

**A capture file** (`_captures/<yyyy-mm>/<yyyy-mm-dd-hhmm>--<id8>.md`): front matter with the capture's id, source,
time, provenance and audio link, then the current clean transcript, then links to the items filed from it. A
`role='external'` part is set apart under its own heading, so what other people said is never mixed with the owner's
words.

## Audio and attachments

- `audio/<capture_id>.<ext>`: the capture's original recording (`original.*` of §8.3), byte for byte, with the
  extension of its `audio_mime` (`m4a`, `opus`, `ogg`, `webm`, `wav`, `mp3`). Normalized audio and chunks are working
  copies and are not exported. The capture's `audio_sha256` must equal the file's sha256 in the manifest.
- Future-letter audio is the owner's own and is exported like any capture, sealed or not.
- `attachments/<attachment_id>.<ext>`: the stored object of an `attachments` row, extension from `mime`; its `sha256`
  column must match. WhatsApp media that belongs to an attachment is exported the same way.
- Cached TTS audio, raw email (`.eml`) and other archives are not exported: the first is derived, the email's text is
  in its capture and items, and an archive never holds an archive.
- A file the archive should hold but cannot (still uploading, purged by retention, discarded) is listed in
  `missing` and has no entry.

## Versions

`format_version` is a whole number. A reader accepts the versions it knows and refuses a newer one with a message that
says which Dawwen version can read it (F0.10 edge case); it never guesses.

The version stays the same when a change only adds:

- a new table (a new file and a new key in `tables`);
- a new nullable column, or a column with a default (the importer uses the default when the key is missing);
- a new key in `manifest.json`;
- a new enum value that the importer of the same build accepts.

The version goes up when a change removes or renames a table, a column, a file or a folder; changes how a value is
written; or changes what a value means. Each new version comes with an upgrade step in the importer (`v1 → v2`, then
`v2 → v3`, …) that turns an older archive into the current shape before any check, so every archive Dawwen ever wrote
can still be imported. The step and a fixture archive of the older version are in the same pull request as the change.

## Ids on import

An archive is imported only into an **empty** tenant (v1, `E_IMPORT_TENANT_NOT_EMPTY` otherwise), and ids are never
kept across tenants (02 §9.4). The importer (`T0.10-07`) and its remap (`T0.10-11`) follow these rules:

1. **Every row gets a new id.** Plain ids are new UUIDv7s, kept in a remap table `old id → new id` for the length of
   the import job (its checkpoints let a stopped import resume with the same map).
2. **Deterministic ids are computed, not mapped.** Ids that are a UUIDv5 of a natural key (`user_settings`,
   `person_workspaces`, the item link tables, `item_field_locks`, recurrence occurrences) are computed again by `core`
   from the new ids of their parts, as on any device.
3. **Foreign keys** follow the map: `workspace_id`, `person_id`, `project_id`, `source_capture_id` and every other uuid
   column that points at a row. A uuid that points at a row that is not in the archive (for example a workspace
   archive's item linked to an item of another workspace) becomes `null`, or the link row is dropped, and the dry-run
   report counts it.
4. **Ids inside JSON** are rewritten by path, from the list of id paths in each table's registry mapping: for example
   `action_log.entity_id`, `action_groups.source_ref`, `captures.parts[].attachment_id`, `extraction_items.resolved`,
   and the `user_id` and `device_id` of `created_by` and `actor`. An id path that the mapping does not list is a bug
   that the coverage harness finds.
5. **People ids.** Every `user_id` of the archive becomes the importing user, and `created_by` is that user with a
   `ref` to the import job (F0.10). `device_id` values become `null`: devices are not exported.
6. **Object keys** are written again under the new tenant: `t/{new tenant}/captures/{new capture id}/original.{ext}`
   and `t/{new tenant}/attachments/{new attachment id}`, and the files are uploaded from the archive.
7. **Times are kept.** `created_at`, `completed_at`, `recorded_at` and the other times of the archive are the
   original ones; `imported_history.at` keeps the original time and `imported_at` says when it arrived.
8. **Derived data is rebuilt** by jobs after the import: embeddings, search folds, aliases that come from names, sync
   windows. No AI runs unless the owner asks.

The test-only restore of the coverage harness (`T0.10-14`, `packages/testing`) is the one reader that keeps the ids:
it loads an archive into an empty database as it is, to prove that the export lost nothing.

## Adding a table

When your migration adds a table:

1. Add its registry entry with its export mapping. The type requires `export`, so typecheck and `pnpm check:export`
   fail without it. It is `'excluded'`, or an object:
   - `import`: `commands`, `history` or `none` ([Tables](#tables));
   - `omit`: columns left out besides those no table exports ([Columns](#columns)); every `*_norm` fold must be here;
   - `idPaths`: ids inside jsonb columns, as `column.key` or `column.*` ([Ids on import](#ids-on-import), rule 4);
     `created_by` and `actor` must be listed;
   - `objectKeys`: columns that hold an object key (rule 6);
   - `markdown`: `workspace`, `project` or `item`, when each row gets a [Markdown](#markdown) file.
2. Add its line to [Tables](#tables), with the Export and Import that the mapping says, in the same pull request.
   `pnpm check:export` fails until you do.
3. If the table changes what an existing file means, read [Versions](#versions) first.
