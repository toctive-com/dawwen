# 02 · Architecture

Binding inputs: D-002 (multi-tenant from day one), D-003 (pnpm + Turborepo, Expo, Tauri), D-004 (self-hosted Hono +
Postgres + Drizzle + local-first sync + S3 audio), D-005 (OpenRouter + per-task registry, pluggable STT/TTS),
D-006 (public AGPL repo, no secrets), D-007 (ar/en), D-008 (two WhatsApp adapters), D-009 (one VPS, Docker Compose,
Caddy). This file makes the engineering decisions those leave open (ADRs in §10) and lists the owner decisions it
cannot make (§11). Model choices, prompts, speech providers and evals live in [03-ai.md](03-ai.md); CI/CD,
observability backends and testing in [06-quality.md](06-quality.md).

Facts marked **(verify)** come from vendor docs or memory and must be confirmed by the named spike before the
dependent work starts.

---

## 1. Monorepo layout

```
dawwen/
├─ apps/
│  ├─ mobile/            Expo (Expo Router) — iOS, Android, web. The only UI codebase.
│  │  └─ targets/        Native extension targets: iOS widgets + watchOS app (Swift), Android widget (Kotlin)
│  ├─ wear/              Wear OS app (Kotlin, Compose) — capture-only companion
│  ├─ desktop/           Tauri v2 shell around apps/mobile's static web export (Rust + config only)
│  ├─ api/               Hono on Node: REST/RPC, auth, sync upload, agent (SSE), webhooks
│  ├─ worker/            pg-boss consumers: AI pipeline, scheduler, notifications, integrations, retention
│  └─ whatsapp-bridge/   OPTIONAL unofficial (Baileys-style) adapter process, off by default (D-008)
├─ packages/
│  ├─ config/            tsconfig bases, ESLint/Prettier presets, dependency-boundary rules
│  ├─ core/              Pure domain: types, zod schemas, commands (the command registry = the sync write
│  │                     allow-list, §3.4), invariants, settings schemas, planning & capacity math.
│  │                     `core/time/`: Egyptian date/expression resolver, periods, prayer-time wrapper (this is
│  │                     the single home; there is no separate `packages/time-eg`). No I/O.
│  ├─ db/                Drizzle schema, SQL migrations, RLS policies, seeds, tenant-scoped query helper,
│  │                     table registry (`registry.ts`: sync scope, merge policy, RLS variant, lint exemptions,
│  │                     retention) (server-only)
│  ├─ sync/              PowerSync client schema (generated from db), sync-stream config, client upload
│  │                     command-upload connector, server command executor
│  ├─ api-client/        Typed Hono RPC client + SSE stream parser shared by mobile/desktop/worker tests
│  ├─ ai/                OpenRouter client, task registry + resolution (code defaults ⊕ ai_task_config),
│  │                     prompt registry (versioned), structured output, usage/cost accounting,
│  │                     STT/TTS/embedding provider interfaces + adapters (server-only)
│  ├─ agent-tools/       Tool registry over core commands: schemas, risk level, executor, inverse (undo)
│  ├─ pipeline/          Capture pipeline stage functions (normalize, stt, cleanup, extract, route, file) (server-only)
│  ├─ integrations/      whatsapp/ (adapter interface + Cloud API adapter + bridge client), calendar/
│  │                     (Google, Microsoft, CalDAV), email/ (outbound + inbound parsing) (server-only)
│  ├─ notify/            Channel abstraction: Expo push, Web Push, desktop, email, WhatsApp template (server-only)
│  ├─ storage/           S3 client, presigning, key layout, multipart helpers (server-only)
│  ├─ i18n/              ar/en ICU catalogs, formatting (dates, numerals, Hijri), Egyptian lexicon data
│  ├─ ui/                Design system: RN components (react-native-web on web), tokens, RTL utilities, icons
│  ├─ observability/     pino logger, OpenTelemetry setup, trace-context propagation through jobs
│  └─ testing/           Factories, ephemeral Postgres (Testcontainers), fake AI/STT providers, fixtures
├─ tools/
│  ├─ evals/             Egyptian-Arabic eval runner (owned by 03-ai; this is the single home, there is no
│  │                     separate `packages/ai-evals`)
│  └─ scripts/           codegen (db → sync schema), release, backup-restore drill
├─ infra/
│  ├─ compose/           docker-compose.yml + per-env override files (dev/staging/prod)
│  ├─ caddy/             Caddyfile
│  ├─ postgres/          init SQL (extensions, roles), pgBackRest config
│  └─ powersync/         service.yaml + sync config (no secrets; env-substituted)
└─ docs/
```

### Responsibilities

| Unit | Owns | Never does |
|---|---|---|
| `apps/mobile` | All screens, local reads/writes via PowerSync SQLite, audio recording, offline upload queue, platform adapters (`src/platform/{native,web,desktop}.ts`) | Import `db`, `ai`, `pipeline`, `integrations`, `notify`, `storage` |
| `apps/desktop` | Window, tray, global hotkey, autostart, native notifications, deep links; loads `apps/mobile` web export | Contain UI code (UI lives in `apps/mobile`; desktop-only UI is gated by `isTauri()`) |
| `apps/api` | HTTP surface, auth, PowerSync token issuing, sync command executor (§3.4), agent loop for interactive turns, webhook ingress, presigned URLs | Long work (> ~2 s) — it enqueues jobs |
| `apps/worker` | All jobs: pipeline, scheduled briefs/nudges, reminders, outbound messages, calendar sync, embeddings, retention, exports | Serve HTTP (except `/healthz` on an internal port) |
| `apps/whatsapp-bridge` | Holding the unofficial WhatsApp session; translating to the `WhatsAppAdapter` wire protocol over internal HTTP | Touch Postgres directly |
| `packages/core` | The single definition of domain rules, used on client and server | I/O, `Date.now()` (clock is injected), env access |

### Dependency rules (enforced by ESLint `import/no-restricted-paths` + a dependency-cruiser CI check; Turborepo `boundaries` once stable (verify))

1. `core` → only `zod`, date/temporal libs, `adhan` (§7). Everything may depend on `core`.
2. `i18n` → `core` types. `ui` → `i18n`, `core` (types only).
3. **Server-only** packages (`db`, `ai`, `pipeline`, `integrations`, `notify`, `storage`) carry `"dawwen": {"serverOnly": true}`
   in `package.json`; the lint rule forbids importing them from `apps/mobile`, `apps/desktop`, `ui`, `sync/client`.
4. `agent-tools` → `core`, `db` (server executor) — exposes a client-safe entry `agent-tools/schema` (tool names,
   zod inputs, risk levels) so the UI can render confirmations and previews without server code.
5. `sync` has two entry points: `sync/client` (mobile/desktop) and `sync/server` (api). Only `sync/server` may import `db`.
6. Apps never import other apps. No cycles (dependency-cruiser `no-circular`).

---

## 2. Data model (Postgres 17 + pgvector + pg_trgm)

### 2.1 Conventions (apply to every table unless stated)

| Column / rule | Definition |
|---|---|
| `id` | `uuid` PK, **UUIDv7 generated by the client** (offline inserts never collide; time-sortable). Exception: tables with a natural key use a **deterministic UUIDv5** of `(tenant_id, table, natural key)` so a client and the server that create "the same" row produce the same id (merge policy, §3.4 rule 11). |
| `tenant_id` | `uuid NOT NULL REFERENCES tenants(id)`; first column of every composite index; RLS key (§9). `tenants.id` is its own tenant id. **Every product table has it** (D-002), including reference data (below). The only objects without it are infrastructure schemas listed in the lint exemption registry (§2.1.1). |
| Reference data | Public, non-user data shared by all tenants (OpenRouter model catalog, curated Egyptian holidays) is stored with `tenant_id` = the reserved **system tenant** (`00000000-…-0000`, §2.2). RLS variant `system_readable`: `dawwen_app` may SELECT rows where `tenant_id IN (current tenant, system tenant)`; INSERT/UPDATE/DELETE of system-tenant rows only by the `dawwen_ops` role (migrator, catalog job). A tenant may add its own rows (e.g. a company holiday) under its own `tenant_id`. |
| `workspace_id` | `uuid NOT NULL` on all business-owned objects; nullable only where noted ("portfolio-wide"). |
| `created_at`, `updated_at` | `timestamptz NOT NULL DEFAULT now()`; `updated_at` set by trigger, server time is authoritative. |
| `deleted_at` | `timestamptz NULL` soft-delete tombstone on synced tables; purged after 30 days by `retention.purge` job. |
| `created_by` | `jsonb` actor `{kind: 'user'\|'agent'\|'pipeline'\|'system'\|'external', user_id?, device_id?, ref?}` on synced, user-visible tables. **Always set by the server**: for client-uploaded commands it is forced to `{kind:'user', user_id, device_id}` from the session; client-supplied values are ignored (§3.4 rule 13). |
| Time | All instants `timestamptz` (UTC). Calendar dates `date` + the user's IANA zone (default `Africa/Cairo`). Never fixed offsets (Egypt observes DST again since 2023). |
| Enums | Postgres enums mirrored as zod enums in `core`; new values via migration only. |
| Ordering | `sort_key text` fractional index (no renumbering on reorder → no sync conflicts). |
| Text search | `search_norm tsvector GENERATED` over Arabic-normalized text (alef/yaa/taa-marbuta folding, tatweel and harakat stripped, Franco digits mapped) + `pg_trgm` GIN on `title`. Normalizer is a SQL function mirrored by `core/text/normalizeArabic` (SPIKE-08). |
| Naming | snake_case, plural tables, `<thing>_id` FKs, all FKs include `tenant_id` in a composite FK `(tenant_id, x_id)` so cross-tenant references are impossible. One name per concept: the naming resolutions in §2.14.1 are binding for every plan file. |
| Registry | Every table has one entry in `packages/db/registry.ts`: sync direction and window (§2.13), merge policy (§3.4 rule 11), RLS variant (`tenant` default / `system_readable` / `auth_lookup`), retention row and content columns with their knob (§9.4), workspace scope (§9.4), data-subject class (§9.6). Codegen and `db:lint` read it; a table without an entry fails CI. |

#### 2.1.1 `db:lint` exemption registry

`db:lint` fails on any table without `tenant_id` + RLS policy unless it is listed in
`packages/db/lint/exemptions.ts`. Each entry has a reason and a reviewer; the file is in CODEOWNERS (owner review
required), and an entry may never cover a table that stores user content.

| Object | Why exempt | Compensating control |
|---|---|---|
| `pgboss.*` (pg-boss schema, ADR-05) | Third-party schema; cannot carry RLS | Job payloads carry ids only (`tenant_id` mandatory, no transcript/message text); worker sets the tenant from the payload (§9.2); `dawwen_app` has no direct grant, only the worker's queue role. |
| `drizzle.__drizzle_migrations` | Migration bookkeeping, no user data | Writable only by `dawwen_ops`. |
| PowerSync storage database `powersync_storage` | Separate database owned by the PowerSync service; rebuildable (§8.2) | Not reachable by `dawwen_app`; deleted/re-synced on tenant deletion (§9.4). |

Not exempt, but with a non-default RLS variant: auth tables (`users`, `auth_*`) carry `tenant_id` (tenant-scoped
identity, ADR-06) and use variant `auth_lookup`: the auth module's role `dawwen_auth` may SELECT across tenants
**only** by `email`/`credential_id`/`provider_subject` lookups needed before a tenant is known (magic link, passkey,
OAuth); every other access is tenant-scoped. Reference data uses `system_readable` (above).

### 2.2 Tenancy, identity, devices

| Table | Key columns | Notes |
|---|---|---|
| `tenants` | id, name, plan (`'self'` only now), default_locale, default_timezone (`Africa/Cairo`), status | One row at launch. |
| `users` | id, tenant_id, email (citext), phone_e164, display_name, locale (`ar`/`en`), timezone, role (`owner`/`member`), status | **Tenant-scoped identity** (Slack model): the same email in two tenants = two rows. Keeps D-002 literal. Unique `(tenant_id, email)`. |
| `auth_sessions` | id, tenant_id, user_id, device_id, refresh_token_hash, expires_at, last_seen_at, ip_hash, user_agent, revoked_at | One per device login. |
| `auth_passkeys` | id, tenant_id, user_id, credential_id, public_key, counter, transports, name, last_used_at | WebAuthn credentials. |
| `auth_identities` | id, tenant_id, user_id, provider (`google`/`apple`/`microsoft`), provider_subject, email | OAuth links. |
| `auth_verifications` | id, tenant_id, email, token_hash, purpose (`magic_link`/`email_change`), expires_at, consumed_at | Magic links are issued **before** a tenant is known; row stores the resolved `tenant_id` once the email maps to exactly one user, else the user picks a tenant on the landing screen. Pre-resolution rows use the reserved **system tenant** `00000000-…-0000` (only non-user tenant; holds no user data). |
| `devices` | id, tenant_id, user_id, platform (`ios`/`android`/`web`/`macos`/`windows`/`linux`/`watchos`/`wearos`), app_version, push_provider (`expo`/`webpush`/`none`), push_token, webpush_subscription jsonb, locale, last_seen_at, disabled_at, scope (`full`/`capture`, default `full`), capture_kind NULL (`watch`/`share`; set iff `scope='capture'`), credential_hash bytea NULL, credential_prev_hash bytea NULL, credential_expires_at NULL, credential_rotated_at NULL, paired_from_device_id NULL | Notification targets + session binding. `scope='capture'` rows are capture credentials for non-sync clients (watch direct upload, iOS share extension); they hold no `auth_sessions` row and no refresh token. Rules: §4.2 "Capture credentials". |
| `user_settings` | id (UUIDv5 of tenant_id + user_id), tenant_id, user_id (unique pair), scalar columns `locale`, `timezone`, `numerals` (`arab`/`latn`), `theme` (`light`/`dark`/`system`), `location_lat`, `location_lng`, `religious_features_enabled` bool (**master switch**, see below), and **typed groups** (one versioned `jsonb` each, `{v, …}`): `time_prefs`, `planning_prefs`, `notify_prefs`, `religious_prefs`, `ai_prefs`, `capture_prefs`, `portfolio_prefs` | Synced. Group schemas, defaults and field owners: §2.14.2. Not a column bag: every field lives in exactly one group, validated by zod in `core/settings`; writes go through `settings.update {group, patch}` which merges per field (§3.4). |
| `idempotency_keys` | tenant_id, key, route, request_hash, response_status, response_body jsonb, created_at | 24 h TTL; see §4. |
| `tenant_secrets` | id, tenant_id, kind (`whatsapp_token`/`calendar_oauth`/`openrouter_key`/`smtp`/…), ciphertext bytea, dek_wrapped bytea, key_version, created_at, rotated_at | Envelope-encrypted (§9). Never synced, never logged. |
| `security_events` | id, tenant_id, user_id NULL, device_id NULL, kind (enum below), outcome (`success`/`failure`/`blocked`), ip_hash NULL, user_agent NULL, detail jsonb (ids, codes, counts only; never content, tokens or full phone numbers/emails), at | **Security audit trail** (separate from `action_groups`, which records data changes). Server-only, insert-only (no UPDATE/DELETE grant to `dawwen_app`; purge only by `retention.apply` under `dawwen_ops`), RLS variant `tenant`; events raised before a tenant is known (unknown email on magic link) go to the system tenant with `detail` holding only a keyed hash of the email. Retention 1 year (§9.4.1); included in export. `kind` (complete list, new values via §2.14.4): `auth.sign_in`, `auth.sign_in_failed`, `auth.magic_link_verify_failed`, `auth.refresh_reuse_revoked`, `auth.logout`, `auth.passkey_registered`, `auth.passkey_removed`, `auth.oauth_linked`, `auth.oauth_unlinked`, `auth.email_changed`, `device.revoked`, `device.capture_credential_issued`, `device.capture_credential_revoked`, `device.capture_credential_rejected`, `whatsapp.bridge_enabled` (detail: risk-ack version + timestamp; the typed acknowledgement text stays in `whatsapp_channels.health.ack`), `whatsapp.bridge_disabled`, `whatsapp.owner_verified`, `whatsapp.owner_number_changed`, `whatsapp.button_payload_rejected`, `whatsapp.webhook_signature_failed`, `whatsapp.webhook_channel_mismatch`, `email.suspicious_rejected` (F1.7), `settings.ai_config_changed`, `settings.privacy_changed` (retention, push previews, debug bodies), `settings.budget_changed`, `export.requested`, `export.downloaded`, `deletion.requested`, `deletion.cancelled`, `deletion.executed`, `person.erased` (§9.6), `rate_limit.exceeded`. Owner view: Settings → Account & devices → "Security activity" (النشاط الأمني), last 90 days with filters (F0.4, T0.4-09). |

**Religious master switch.** `user_settings.religious_features_enabled` gates every religious behaviour: Ramadan
mode (`religious_prefs.ramadan_mode` has effect only when the switch is true), prayer-based quiet windows for nudges
(§7.1), planner prayer blocks and Jumu'ah block, religious habit templates. It does **not** gate the date resolver's
understanding of prayer-anchored expressions ("بعد الضهر" always resolves, because it is language, not practice).
The switch is set by the single onboarding choice; its default is **Open question pending** (O-E5-01 / O-E7-02,
owned by E5/E7). Until decided, seeds use `false` and onboarding asks explicitly.

### 2.3 Organization

| Table | Key columns | Notes |
|---|---|---|
| `workspaces` | id, tenant_id, name, name_alt (other-language name), kind (`business`/`personal`), color, icon, timezone NULL (override), capacity_share_pct, vocabulary jsonb (business-specific terms for STT/extraction), pulse_enabled bool (default true; false for `personal`, F8.5), weekend_active bool (default false, F3.7), sort_key, archived_at | "Business". Merge policy `upsert_remap` on `lower(name)` (§3.4 rule 11). |
| `project_groups` | id, tenant_id, workspace_id, name, sort_key | F4.2 groups. |
| `projects` | id, tenant_id, workspace_id, group_id NULL, goal_id NULL, name, description, status (`active`/`paused`/`done`/`archived`), color, start_date, target_date, sort_key | |
| `tags` | id, tenant_id, workspace_id NULL (NULL = tenant-wide), name, color | Unique `(tenant_id, workspace_id, lower(name))`; merge policy `upsert_remap` (§3.4 rule 11). |
| `people` | id, tenant_id, display_name, name_alt, phone_e164, email, wa_id, relationship (`staff`/`client`/`supplier`/`partner`/`family`/`other`), notes, avatar_key, last_interaction_at | Tenant-level so one person can span businesses. |
| `person_workspaces` | tenant_id, person_id, workspace_id, role_title | Which businesses a person belongs to. |
| `items` | see 2.4 | Central table. |
| `item_tags` | tenant_id, item_id, tag_id | |
| `item_people` | tenant_id, item_id, person_id, role (`assignee`/`waiting_on`/`mentioned`/`attendee`/`requester`) | The role enum is canonical: 03-ai `ExtractResult.people[].role` must use exactly these values; "the owner will do it" = no `item_people` row (§2.14.1). |
| `item_links` | tenant_id, from_item_id, to_item_id, kind (`blocks`/`relates`/`duplicate_of`/`follow_up_of`) | |
| `attachments` | id, tenant_id, item_id NULL, capture_id NULL, object_key, mime, bytes, sha256, kind (`image`/`doc`/`audio`) | |

### 2.4 `items` (notes, tasks, ideas, events, decisions, follow-ups)

One table, `type` discriminator, type-specific columns nullable and constrained by CHECKs generated from `core`.

| Column | Type | Meaning |
|---|---|---|
| id, tenant_id, workspace_id | | |
| project_id, goal_id, parent_item_id, meeting_id | uuid NULL | Placement; `goal_id` answers "why am I doing this?" (principle 4). |
| type | enum `note`/`task`/`idea`/`event`/`decision`/`follow_up` | |
| title, body | text, text (Markdown) | `body` may be empty. |
| lang | text | Dominant language of the content (`ar-EG`/`en`/`mixed`). |
| status | enum `inbox`/`todo`/`in_progress`/`waiting`/`done`/`cancelled`/`someday` NULL | Tasks and follow-ups only. |
| priority | smallint 1–4 NULL | 1 = highest. Canonical value set: 03-ai `ExtractResult.priority` must emit the integers 1–4 (no `p0…p3` mapping layer, §2.14.1). |
| due_at / due_date / due_precision | timestamptz / date / enum `exact`/`day`/`week`/`month`/`fuzzy` | From F2.4; "آخر الأسبوع" → `due_date`=last workday, precision `week`. |
| start_at, end_at, all_day, rrule | | Events and recurring tasks (RFC 5545 RRULE, evaluated in the user's zone). |
| series_id, original_start, original_date | uuid NULL, timestamptz NULL, date NULL | F4.3 recurrence: a materialized occurrence points at its series item; id = UUIDv5 of (series_id, original_start) so device and server materialize the same row (merge policy `deterministic_id`). Unique `(tenant_id, series_id, original_start)`. Per-occurrence edits live in `item_occurrence_overrides` (§2.14.3). |
| scheduled_for | date NULL | Day the task is planned for (daily plan). |
| estimate_min, energy | int, enum `low`/`medium`/`high` | F5.5. |
| postponed_count, last_postponed_at | int, timestamptz | F5.4. **Server-maintained cache**, never written by clients: recomputed in the same transaction from `item_postponements` (below). Clients compute the live value locally from synced `item_postponements` rows. |
| completed_at | timestamptz | |
| sort_key | text | |
| source_capture_id, extraction_item_id | uuid NULL | Provenance link to pipeline. |
| filing_state | enum `manual`/`auto_filed`/`needs_review`/`confirmed` | F2.9. |
| confidence | real NULL | Extraction confidence at filing time. |
| provenance | enum `user`/`pipeline`/`agent`/`external` | `external` = derived from forwarded/WhatsApp/email content (§9.3). |
| ~~user_locked_fields~~ | — | Retired (cycle 1): a whole-array LWW column loses concurrent locks. Locks are rows in `item_field_locks` (below). Code reads them through `core` `lockedFields(item)`. |
| search_norm | tsvector generated | |
| created_by, created_at, updated_at, deleted_at | | |

Indexes: `(tenant_id, workspace_id, status, due_date)`, `(tenant_id, scheduled_for)`, `(tenant_id, goal_id)`,
`(tenant_id, source_capture_id)`, GIN `search_norm`, GIN trgm `title`.

Companion tables (both synced; written only through `core` commands, §3.4). `item_postponements` is append-only
(rule 7); `item_field_locks` is one row per (item, field) with deterministic id (rule 11):

| Table | Key columns | Notes |
|---|---|---|
| `item_postponements` | id, tenant_id, item_id, from_date, to_date NULL, reason_code NULL, reason_text NULL, source (`ui`/`agent`/`close_day`/`plan`), at | One row per postpone (F5.4, F5.3, F6.1 look-back, F6.4 metrics). Two offline postpones = two rows; nothing is lost. |
| `item_field_locks` | id (UUIDv5 of tenant + item_id + field), tenant_id, item_id, field, locked_at, unlocked_at NULL, locked_by (`user`) | Set semantics: lock = upsert with `unlocked_at = NULL`; unlock sets `unlocked_at`. Pipeline/agent writers read locks **inside the same transaction** as their write (`SELECT … FOR SHARE`) and turn a locked-field write into a suggestion (§3.4 rule 6). |

### 2.5 Capture pipeline

| Table | Key columns | Notes |
|---|---|---|
| `captures` | id, tenant_id, user_id, device_id, workspace_hint_id NULL, source (`app_voice`/`app_text`/`widget`/`watch`/`share`/`desktop_hotkey`/`car`/`email`/`whatsapp`/`meeting`/`agent_voice`/`future_letter`), kind (`audio`/`text`/`media`/`link`), recorded_at (client clock), duration_ms, raw_text (the owner's own words only), parts jsonb NULL, audio_object_key, audio_sha256, audio_mime, audio_deleted_at NULL, upload_state (`pending`/`stored`/`failed`, **server-owned, monotonic**), processing_state (`pending`/`normalizing`/`transcribing`/`cleaning`/`extracting`/`routing`/`filed`/`needs_review`/`failed`, server-owned), failure_stage, failure_code, attempt_count, provenance (`self`/`external`/`mixed`), intent (`capture`/`query`, default `capture`, **server-owned**), external_ref jsonb (whatsapp message id, email message-id), locale_hint, created_at, processed_at | Synced (metadata only). `intent='query'` is set by the cleanup stage when the F3.5 query-cue lexicon matches (T3.5-16); the pipeline then skips `extract` and opens the voice-search flow. It cannot be derived from `extraction_items` because a query capture has none; "مش سؤال — سجّلها" is `capture.reprocess {from_stage:'extract'}`, which resets it to `capture`. Client-side upload progress (`local`/`uploading`) lives only in the local-only `local_uploads` table (§3.5); the client never writes `upload_state`/`processing_state`. `parts` holds two-part captures (F1.6, F1.7, F9.4): `[{ix, role: 'self'\|'external', text?, attachment_id?, origin?: {kind, ref}}]`; `role='external'` parts are quarantined per part (§9.3) while `self` parts stay trusted; `provenance='mixed'` when both exist. `agent_voice` captures skip extract; `future_letter` captures stop after normalize until delivery (F7.5). |
| `transcripts` | id, tenant_id, capture_id, version, is_current, provider, model, language_tags text[], text_raw, text_clean, segments jsonb (start/end ms, text, lang, confidence), avg_confidence, cleanup_model, cleanup_prompt_version, offset_map jsonb NULL (monotonic piecewise `clean_offset → raw_offset` map, 03-ai §3.7; validated before write) | `text_clean` synced for current version only. `offset_map` is server-only (not in the synced projection) and is purged with `text_raw` (§9.4.1). |
| `extractions` | id, tenant_id, capture_id, transcript_id, version, is_current, task_key, model, prompt_version, output jsonb (validated schema from 03-ai), status (`ok`/`invalid`/`failed`), overall_confidence | Server-only. |
| `extraction_items` | id, tenant_id, extraction_id, ix, proposed jsonb (type, title, workspace, project, goal, priority, due spans, people, tags), resolved jsonb (ids after routing), decision (`auto_filed`/`needs_confirmation`/`accepted`/`rejected`/`merged`), item_id NULL, confidence, explanation (ar/en short text) | Explain-why (F2.7) reads `explanation`. Synced (lean projection) for the review UI. `decision` is server-owned; the owner's offline accept/reject/edit is the `review.decide` command, recorded in `extraction_reviews` (§3.4 rule 12). |
| `extraction_reviews` | id, tenant_id, extraction_item_id, decision (`accept`/`reject`/`edit`/`answer`), edited_payload jsonb NULL, option_id NULL, command_id, status (`applied`/`rejected`/`superseded`), created_at | Append-only history of review decisions (F2.9 AC6 offline review). Synced. |
| `capture_events` | id, tenant_id, capture_id, stage, status, attempt, duration_ms, error jsonb (codes and ids only, no content), trace_id, at | Append-only stage log for observability; projected to clients by `GET /v1/captures/:id/events` (F1.2). |
| `capture_requests` | id, tenant_id, capture_id, kind (`reprocess`/`needs_review`/`retry`), from_stage NULL, command_id, status (`queued`/`applied`/`rejected`), created_at | Server-written record of a client intent against server-owned capture state (§3.4 rule 12); produced by commands `capture.reprocess` / `capture.returnToReview`. Synced down (last 30 days). |

### 2.6 Learning & memory

| Table | Key columns | Notes |
|---|---|---|
| `corrections` | id, tenant_id, workspace_id, item_id, capture_id NULL, extraction_item_id NULL, action_group_id, field, ai_value jsonb, user_value jsonb, context_snippet (≤ 200 chars, purged with the transcript, §9.4), embedding_id NULL, created_at, applied_at NULL | F2.8. Written by the server while executing the user's edit command (the client also writes it optimistically so F2.8's "what I learned" works offline). Append-only. This is 03-ai's `ai_correction` (§2.14.1). |
| `entity_aliases` | id, tenant_id, workspace_id NULL, entity_type (`workspace`/`project`/`person`/`tag`/`place`/`goal`), entity_id, alias, alias_norm, script (`arab`/`latn`/`franco`), weight real, source (`user`/`correction`/`pipeline`), last_hit_at | "الواد حسن", "Hassan", "7assan" → person. Exact/trigram lookup before any LLM. |
| `memory_facts` | id, tenant_id, user_id (the user whose item/capture produced the fact), workspace_id NULL, subject_type, subject_id, fact, source_item_id, source_capture_id NULL, confidence, sensitivity (`normal`/`sensitive`), created_by jsonb, expires_at NULL, deleted_at | People memory (F3.6), workspace context. Server-written. A **down-only projection** (rows with `sensitivity='normal'` and `deleted_at IS NULL`; columns id, subject_type, subject_id, fact, source_item_id, created_at) syncs for the person page; the owner deletes a fact through the `memory.forget` command. |
| `embeddings` | id, tenant_id, workspace_id NULL, entity_type, entity_id, chunk_ix, content_hash, model, dims, embedding `halfvec(N)`, created_at | Server-only. This is 03-ai's `embedding` (§2.14.1). `N` = the dimension chosen by 03-ai **T3.5-90**, default `halfvec(1536)` (03-ai §5.1). HNSW index `halfvec_cosine_ops` partial per `model`; changing model = new partition/column + background re-embed. Rows are deleted when their source content is purged (§9.4). |

### 2.7 Goals, seasons, calendar, habits, planning, reviews, time

| Table | Key columns | Notes |
|---|---|---|
| `goals` | id, tenant_id, workspace_id NULL (NULL = portfolio/personal-wide), parent_id NULL, level (`vision`/`yearly`/`season`/`monthly`/`weekly`), season_id NULL, title, description, why, metric jsonb (`{kind: 'number'\|'boolean'\|'milestones'\|'tasks', source: 'manual'\|'habit'\|'children', target, unit}`), progress real, period_start, period_end, status (`active`/`achieved`/`dropped`/`paused`), is_maintenance bool (default false; one per workspace), achieved_at, dropped_reason, sort_key | Goal Tree. CHECK: parent level is strictly higher. Period containment (child period inside parent period) is a command invariant checked on the server against current state (§3.4 rule 4). |
| `seasons` | id, tenant_id, name, theme, start_date, end_date (CHECK `end_date = start_date + 83`, 12 weeks), kind (`regular`/`ramadan`), hijri_year NULL, status (`planned`/`active`/`closed`), review_id NULL | `kind='ramadan'` only means "a 12-week season themed around Ramadan". Seasons are **not** a source of Ramadan/Eid dates. |
| `calendar_overrides` | id, tenant_id (system tenant for curated national rows, §2.1), user_id NULL (NULL = tenant-wide), workspace_id NULL, kind (`ramadan`/`eid_fitr`/`eid_adha`/`public_holiday`/`company_day_off`/`personal_day_off`), name, name_alt, start_date, end_date, hijri_year NULL, source (`computed`/`curated`/`user`), confirmed_at NULL, created_by, created_at, updated_at, deleted_at | **The single source of Ramadan/Eid dates and days off** (F7.2, F6.2, F2.4 "بعد العيد", F8.1, F8.2). "Ramadan mode active on date D" = `religious_features_enabled` ∧ `religious_prefs.ramadan_mode ≠ off` ∧ (`on` ∨ a `ramadan` override covers D). Computed rows come from `Intl` `islamic-umalqura` (SPIKE-09) and are user-confirmed (official sighting may differ by a day). Merge policy `deterministic_id` on `(kind, hijri_year)` for computed rows. Until T7.2-01 lands (M3), `core/calendar` ships a stub provider returning computed-only dates so T2.4-05 is not blocked. |
| `habits` | id, tenant_id, workspace_id NULL, goal_id NULL, title, kind (`check`/`count`/`minutes`), unit NULL, schedule_rrule, target_per_period, anchor (`fajr`/`dhuhr`/`asr`/`maghrib`/`isha`/time), anchor_offset_min (default 0), ramadan_behavior (`normal`/`pause`/`only`), grace_per_week smallint (default 1), status (`active`/`paused`/`archived`), active_from, active_to, sort_key, deleted_at | F7.3. |
| `habit_logs` | id, tenant_id, habit_id, date, value real, note, source (`app`/`notification`/`widget`/`watch`/`voice`/`whatsapp`), created_at, deleted_at | Append-only with a set-once tombstone (§3.4 rule 7): undo = set `deleted_at` once. |
| `plans` | id (UUIDv5 of tenant + user + kind + period_start), tenant_id, user_id, kind (`daily`/`weekly`), period_start date, status (`draft`/`committed`/`closed`), energy_checkin (`low`/`ok`/`high`) NULL, generated_by_run_id NULL, summary, closed_at | Unique `(tenant_id, user_id, kind, period_start)`; merge policy `deterministic_id` so an offline greedy plan (F5.1) and the server-scheduled plan are the same row. |
| `plan_entries` | id, tenant_id, plan_id, item_id NULL, habit_id NULL, workspace_id, slot_start, slot_end, anchor (prayer/time/none), energy, sort_key, outcome (`done`/`moved`/`dropped`/NULL) | Time-blocks and ordering. |
| `briefs` | id (UUIDv5 of tenant + user + date), tenant_id, user_id, plan_id NULL, date, locale, script jsonb (sections + refs), script_hash, voice, audio_object_key NULL, duration_ms, status (`scheduled`/`scripting`/`synthesizing`/`ready`/`text_only`/`failed`), played_at NULL, listened_ms, created_at, updated_at | F5.2. Unique `(tenant_id, user_id, date)`. Server-written except `played_at`/`listened_ms` (command `brief.markPlayed`). |
| `theme_days` | id (UUIDv5 of tenant + user + (weekday or date) + part), tenant_id, user_id, weekday smallint NULL, date date NULL (one-off override), part (`day`/`am`/`pm`, default `day`), workspace_id, label, deleted_at | F6.3. CHECK exactly one of `weekday`/`date`. Merge policy `deterministic_id`. |
| `capacity_budgets` | id (UUIDv5 of tenant + user + workspace + period_kind + period_start), tenant_id, user_id, workspace_id, period_kind (`week`/`month`/`season`), period_start, planned_hours, share_pct | Actuals are aggregated from `time_entries`. "Shares ≤ 100 % across workspaces" is a command invariant evaluated on the server against current rows (§3.4 rule 4). |
| `focus_sessions` | id, tenant_id, user_id, item_id NULL, workspace_id, device_id, mode (`focus`/`timer`), started_at, planned_end_at NULL, ended_at NULL, paused_ms, state (`active`/`paused`/`ended`), outcome (`done`/`partial`/`abandoned`) NULL, next_step NULL, continued_from_id NULL, created_at, updated_at | **The running timer** for both F5.7 focus mode and F6.5 manual timers (`mode`). Mutable (normal LWW table). "One open session per user": `timer.start`, executed on the server against current state, ends any open session at the new start time as part of the same command (recorded in that command's action group and shown to the user); partial unique index `(tenant_id, user_id) WHERE state <> 'ended'` is a DB backstop. Stopping inserts the `time_entries` rows. |
| `time_entries` | id, tenant_id, user_id, workspace_id, item_id NULL, plan_entry_id NULL, calendar_link_id NULL, focus_session_id NULL, started_at, ended_at (NOT NULL), source (`manual`/`focus`/`inferred`/`calendar`), confidence, note, confirmed_at NULL, voids_entry_id NULL, created_at, deleted_at | F6.5. Append-only: value columns are immutable. Set-once columns: `confirmed_at` (for `inferred`) and `deleted_at`. Editing/trimming an entry = insert a replacement with `voids_entry_id` → the old one, in one command. No running state here. |
| `reviews` | id, tenant_id, user_id, kind (`day_close`/`weekly`/`monthly_letter`/`yearly_wrapped`/`future_letter`/`season_kickoff`/`season_close`), period_start, period_end, status (`scheduled`/`preparing`/`ready`/`in_progress`/`committed`/`skipped`/`failed`), content jsonb (typed per `kind` by zod in `core`), audio_object_key NULL, deliver_at NULL (future letters), conversation_id NULL | |

### 2.8 Reminders, notifications, nudges

| Table | Key columns | Notes |
|---|---|---|
| `reminders` | id, tenant_id, item_id, fire_at, rule (`absolute`/`relative_to_due`/`prayer_anchor`), offset_min, anchor, channel_pref text[], status (`scheduled`/`fired`/`snoozed`/`cancelled`), snoozed_until | Synced; fired by the server scheduler, also scheduled as local OS notifications on device as an offline fallback (dedupe by reminder id). |
| `nudge_rules` | id (UUIDv5 of tenant + user + kind), tenant_id, user_id, kind, enabled, schedule jsonb, max_per_day, channels text[] | User-controlled (principle 7). `kind` enum (complete list; new values only via §2.14 + T0.5-17): `morning_brief`, `day_close`, `postponement`, `starving_goal`, `waiting_for_overdue`, `orphan_tasks`, `weekly_review`, `conflict` (F8.2), `capacity_drift`, `monthly_letter`, `timer_forgotten` (E6), `habit_checkin`, `season_review`, `ramadan_confirm`, `future_letter_delivery`, `wrapped_ready` (E7), `deadline_risk`, `review_inbox` (F3.7, F2.9). One rule per kind per user. |
| `scheduled_runs` | id, tenant_id, user_id, rule_id NULL, kind, next_run_at, last_run_at, payload jsonb, lock_version | Materialized next fire times (§7.2). |
| `notifications` | id, tenant_id, user_id, kind, class (`scheduled`/`ritual`/`nudge`/`system`, NOT NULL; derived from `kind` by the class registry in `packages/notify`, T3.7-14), title, body, deep_link, payload jsonb, priority, channels text[], dedupe_key, status (`queued`/`sent`/`failed`/`read`/`dismissed`), sent_at, read_at, related_entity jsonb, feedback (`useful`/`not_useful`) NULL, body_purged_at NULL | Synced (inbox). Unique `(tenant_id, dedupe_key)`. `title`/`body`/`payload` text is purged after 30 days (§9.4.1), leaving `kind`, `class`, ids and timestamps. Clients change only `read_at`/`dismissed`/`feedback` (commands `notification.read/dismiss/feedback`). |
| `notification_deliveries` | id, tenant_id, notification_id, device_id NULL, channel, provider_message_id, status, error, at | Server-only; Expo receipts reconciled here. |

### 2.9 Agent, actions, undo

| Table | Key columns | Notes |
|---|---|---|
| `agent_conversations` | id, tenant_id, user_id, channel (`app`/`voice`/`whatsapp`/`system`), workspace_id NULL (context), title, status, last_message_at, summary (rolling) | |
| `agent_messages` | id, tenant_id, conversation_id, role (`user`/`assistant`/`tool`/`system`), parts jsonb (part types: `text`, `audio` ref, `tool_call` ref, `citation {entity_type, entity_id, span?}`, `confirmation {tool_call_id}`), model, ai_usage_id NULL, tainted bool, created_at | Content is untrusted when `channel='whatsapp'` from non-owner (never; see §9.3). |
| `agent_tool_calls` | id, tenant_id, conversation_id, message_id, tool_name, args jsonb, risk (`read`/`write`/`bulk`/`external`), status (`proposed`/`awaiting_confirmation`/`approved`/`rejected`/`executed`/`failed`/`expired`), idempotency_key UNIQUE, result jsonb, action_group_id NULL, tainted bool, taint_sources jsonb NULL (`[{entity_type, entity_id, chunk_ix}]`, ids only, 03-ai §7.3), decided_at, scrubbed_at NULL | `args`/`result` free text follows `agent_message_days` and is scrubbed when a referenced entity is hard-purged (§9.4.1); `taint_sources` holds ids only and is kept. |
| `action_groups` | id, tenant_id, actor jsonb, source (`ui`/`agent`/`pipeline`/`whatsapp`/`system`), source_ref jsonb (tool_call_id / capture_id / command_id), summary (ar/en), reversible bool, undone_at, undo_group_id NULL | One user-visible "thing that happened" = one undo step. **Server-written only** (§3.4 rule 13): `actor`/`source` come from the session or the server caller, never from a client payload. |
| `action_log` | id, tenant_id, group_id, seq, command, entity_type, entity_id, before jsonb, after jsonb, inverse jsonb (command + args), explanation NULL, at, redacted_at NULL | Insert-only, server-written. The only in-place change is **retention redaction** by `retention.*` under `dawwen_ops` (§9.4.1): content fields in `before`/`after`/`inverse`/`explanation` are replaced by `{redacted: true, fields: [...]}` (field names kept) when the entity is hard-purged or erased, and for every row older than 90 days. `inverse` is informational for the UI; server undo **recomputes** the inverse from `before`/`after` and the command registry (§5.4). Last 7 days synced down for the undo UI. Clients keep their own optimistic copy in the local-only `local_action_log` until the server's rows arrive. |
| `sync_commands` | id (= client command id), tenant_id, user_id, device_id, name, args_hash, client_seq, issued_at (client clock), sent_at (client clock at upload), received_at (server clock), offline_delay_ms (`sent_at − issued_at`, both on the device clock so a constant device-clock offset cancels), status (`applied`/`rejected`/`reconciled`), error_code NULL, id_remap jsonb NULL (`{client_id: server_id}`), action_group_id NULL | Server-written outcome of every uploaded command (§3.4). Replay key: a repeated id returns the stored outcome. Synced down (last 7 days) so the client can drop pending state, apply id remaps and show rejections. |

### 2.10 Meetings, delegation, external channels

| Table | Key columns | Notes |
|---|---|---|
| `meetings` | id, tenant_id, workspace_id, capture_id NULL, title, started_at, ended_at, status (`recording`/`processing`/`ready`/`failed`), summary jsonb, speaker_map jsonb (`{"S1": {person_id\|null, is_owner}}`), marks jsonb (`[{at_ms, kind}]`), consent jsonb (`{acknowledged_at, method}`), calendar_link_id NULL | Decisions and action items are `items` with `meeting_id`. |
| `meeting_people` | tenant_id, meeting_id, person_id, role | |
| `delegations` | id, tenant_id, item_id, person_id, channel (`whatsapp`/`email`/`in_person`), delegated_at, expected_by, status (`pending`/`acknowledged`/`done`/`overdue`/`cancelled`), follow_up_policy jsonb, next_follow_up_at, last_follow_up_at, last_reply jsonb NULL (`{at, intent, snippet, wa_message_id}`), outbound_message_id NULL | Waiting-for (F8.3). "Item `waiting` ⇔ an open delegation" is maintained by the delegation commands on the server (§3.4 rule 4), not by independent row writes. |
| `whatsapp_channels` | id, tenant_id, adapter (`cloud_api`/`bridge`), display_number, phone_number_id NULL, waba_id NULL, secret_id → tenant_secrets, webhook_verify_secret_id, status, enabled bool, health jsonb, last_event_at, voice_replies bool, owner_verified_at NULL, agent_allowlist text[] (E.164 numbers allowed to talk to the agent), capture_allowlist_mode (`owner_only`/`known_people`/`anyone`) | |
| `whatsapp_contacts` | id, tenant_id, channel_id, e164, wa_id, person_id NULL, last_inbound_at (24 h window), opt_in_status (`unknown`/`opted_in`/`opted_out`), opt_in_at, opt_in_source (`owner_attested`/`inbound_message`/`keyword`), opted_out_at, created_at, updated_at | Unique `(tenant_id, channel_id, e164)`. Server-only; a read-only `opted_out` flag is projected into the person view (§2.13). |
| `whatsapp_messages` | id, tenant_id, channel_id, direction (`in`/`out`), wa_message_id NULL (until sent), from_e164, to_e164, person_id NULL, type (`text`/`audio`/`image`/`document`/`template`/`interactive`), text, media_object_key, template_name, status (`received`/`queued`/`held`/`sent`/`delivered`/`read`/`failed`/`blocked`/`expired`), forwarded bool, reply_to_wa_message_id NULL, delegation_id NULL, pricing jsonb NULL, error_code NULL, idempotency_key NULL, confirmed_at NULL (**server receipt time** of the confirming command, never a client value), confirmed_by_command_id NULL, preview_send_at NULL (slot shown to the owner in the preview), scheduled_send_at NULL (slot computed by the server with `core/whatsapp/sendWindow`), held_reason NULL (`offline_delay`/`late_slot`/`window_closed`/`channel_down`), capture_id NULL, conversation_id NULL, raw jsonb, at | Unique `(tenant_id, channel_id, wa_message_id)` = webhook idempotency; unique `(tenant_id, idempotency_key)` = outbound dedupe (§3.4 rule 12). Server-only. |
| `whatsapp_templates` | id, tenant_id, channel_id, name, language (`ar`/`en`), category, body, variables jsonb, approval_status | Cloud API outbound outside the 24 h window (verify). |
| `email_inboxes` | id, tenant_id, address (unique, e.g. `<random>@in.<domain>`), workspace_id NULL, allowed_senders text[], status | F1.7. |
| `email_messages` | id, tenant_id, inbox_id, provider_message_id, message_id_header, from_addr, subject, allowed bool, capture_id NULL, raw_object_key NULL, status (`received`/`captured`/`rejected`), at | F1.7 inbound idempotency (unique `(tenant_id, message_id_header)`). Raw MIME is stored as an object under `t/{tenant}/email/{id}.eml`, not in the row; retention per §9.4. Server-only. |
| `calendar_accounts` | id, tenant_id, user_id, provider (`google`/`microsoft`/`caldav`), account_email, secret_id, status, last_error | |
| `calendars` | id, tenant_id, account_id, external_id, name, workspace_id NULL, sync_direction (`read`/`read_write`), sync_token, color | |
| `calendar_links` | id, tenant_id, calendar_id, item_id, external_event_id, etag, last_synced_at, origin (`dawwen`/`external`) | |

### 2.11 AI configuration, usage, budget

Column sets follow 03-ai §1.4 (its proposal is adopted); table names follow §2.1 naming (§2.14.1).

| Table | Key columns | Notes |
|---|---|---|
| `ai_task_config` | id, tenant_id, task_key, primary_model, fallback_models text[], budget_fallback_model NULL, params jsonb (temperature, max_tokens, reasoning), provider_prefs jsonb (routing, `data_collection`, `zdr`), prompt_version NULL, max_cost_usd NULL, enabled, updated_by, updated_at | **Overrides only.** Unique `(tenant_id, task_key)`. Defaults live in code (`packages/ai/src/registry/defaults.ts`, owned by 03-ai), so there is no global row (D-002). Effective config = code default ⊕ env ⊕ tenant override (03-ai §1.3), validated against `ai_model_catalog`. For `stt.*`/`tts.*` the model ids are provider-qualified (03-ai §3.1). |
| `ai_model_catalog` | id (UUIDv5 of tenant + model_id), tenant_id (= system tenant for the synced OpenRouter catalog), model_id, kind (`chat`/`embedding`/`transcription`/`speech`), capabilities text[], price jsonb, context_length, has_batch, has_zdr, first_seen, last_seen, deprecated_at | Reference data, RLS variant `system_readable` (§2.1). Written only by the `ai.catalog.sync` job under `dawwen_ops`. No user content. |
| `ai_usage` | id, tenant_id, user_id NULL, task_key, config_hash, prompt_version, requested_chain text[], served_model, served_provider, generation_id, fallback_depth, override_source NULL, subject_type NULL, subject_id NULL (capture/conversation/job), input_tokens, cached_tokens, output_tokens, audio_seconds, chars (TTS), cost_usd numeric(12,6), cost_source (`provider_reported`/`estimated`), latency_ms, ttft_ms NULL, status, error_code, created_at | Every AI call writes one row (§6.5). **No prompt or completion bodies** (03-ai §7.4). Monthly partitions. This is 03-ai's `ai_call`. |
| `ai_budgets` | id, tenant_id, period (`month`), period_start, cap_usd, spent_usd (cache, reconciled daily from `ai_usage`), alert_levels int[] (default {50,80,100}), state (`ok`/`warn`/`degraded`/`capped`), updated_at | NFR cost cap. Behaviour per state is 03-ai §8.2; `capped` **never stops capture** (§6.4). This is 03-ai's `ai_budget`. Cap default is an owner question (03-ai §10 Q3). |
| `ai_debug_bodies` | id, tenant_id, ai_usage_id, ciphertext bytea, dek_wrapped bytea, expires_at | Only if the owner enables debug body logging (03-ai §10 Q7, pending). Envelope-encrypted like `tenant_secrets`; purged at 7 days (§9.4). |

### 2.12 Compliance

| Table | Key columns | Notes |
|---|---|---|
| `retention_policies` | tenant_id, workspace_id NULL, audio_days NULL (NULL = forever; default pending O-A04), transcript_days NULL, agent_message_days NULL, whatsapp_raw_days default 30, email_raw_days default 30 | Every stored copy maps to one of these knobs in the retention matrix (§9.4). |
| `data_exports` | id, tenant_id, requested_by, status, object_key, expires_at, sha256 | |
| `deletion_requests` | id, tenant_id, scope (`account`/`workspace`), target_id, requested_at, execute_after (requested + 7 days), executed_at, status | |

### 2.13 What syncs to devices (sync scope registry)

This table is the **single source** for the PowerSync sync config, the generated client SQLite schema and the server
command executor's table guards. It is encoded in `packages/db/registry.ts`; T0.5-04 generates all three from it and
CI fails on drift. A table absent from this list does not exist on devices.

Direction: **both** = synced down; local `core` commands may write it optimistically and upload the *command*
(§3.4) · **down** = synced down, read-only on device (no local command writes it) · **none** = server-only (API on
demand) · **local** = device-only. Buckets: `user` = `tenant_id` + `user_id` from the JWT; `tenant` = `tenant_id`
(shared across a tenant's users, SaaS-later); `ref` = system-tenant reference rows. **Server-owned columns** are
never taken from a client: a local command may set them optimistically for instant UI, and the server's value
replaces them on the next checkpoint.

| Table | Dir. | Server-owned columns (never accepted from clients) | Window / filter | Bucket |
|---|---|---|---|---|
| `user_settings` | both | — | own row | user |
| `workspaces`, `project_groups`, `projects`, `tags`, `people`, `person_workspaces` | both | `created_by` | all non-purged | tenant |
| `items` | both | `postponed_count`, `last_postponed_at`, `confidence`, `provenance`, `source_capture_id`, `extraction_item_id`, `created_by` (`search_norm` not synced) | all non-purged (tombstones 30 days) | user |
| `item_tags`, `item_people`, `item_links`, `item_occurrence_overrides` | both | — | follows parent item | user |
| `item_postponements` | both (insert-only) | — | last 400 days | user |
| `item_field_locks` | both | — | rows for synced items | user |
| `attachments` | both (metadata) | `object_key`, `sha256`, `bytes` | follows parent | user |
| `captures` | both (metadata) | `upload_state`, `processing_state`, `failure_*`, `attempt_count`, `audio_object_key`, `audio_deleted_at`, `processed_at`, `provenance` (computed from `parts`) | last 90 days + any not `filed` | user |
| `capture_requests` | both (insert-only) | `status` | last 30 days | user |
| `transcripts` | down | all | current version only; columns `id, capture_id, text_clean, language_tags, version`; last 365 days | user |
| `extraction_items` | down | all (`decision` included) | last 30 days; lean columns (`proposed` minus raw spans, `decision`, `confidence`, `explanation`, `item_id`) | user |
| `extraction_reviews` | both (insert-only) | `status` | last 30 days | user |
| `corrections` | both (insert-only) | `embedding_id`, `applied_at` | last 365 days (F2.8 "what I learned") | user |
| `entity_aliases` | down | all | all rows with `weight ≥ 0.2` (F1.3 Franco/alias autocomplete, F4.4, F2.8) | tenant |
| `memory_facts` (projection) | down | all | `sensitivity='normal'`, not deleted; columns `id, subject_type, subject_id, fact, source_item_id, created_at` | user (facts derive from one user's private items) |
| `goals`, `seasons`, `habits` | both | — | all non-purged | user |
| `calendar_overrides` | both (user/tenant rows) · down (system rows) | `source='curated'` rows | previous, current and next Hijri/Gregorian year | user + ref |
| `habit_logs` | both (insert-only + set-once `deleted_at`) | — | last 400 days | user |
| `plans`, `plan_entries` | both | `generated_by_run_id` | last 60 days + future | user |
| `briefs` | down (+ `brief.markPlayed` command sets `played_at`, `listened_ms`) | all except `played_at`, `listened_ms` | last 30 days | user |
| `theme_days`, `capacity_budgets` | both | — | all | user |
| `focus_sessions` | both | — | open + last 90 days | user |
| `time_entries` | both (insert-only + set-once `confirmed_at`, `deleted_at`) | `confidence` for `inferred` | last 90 days | user |
| `reviews` | both | `status` transitions owned by jobs (`preparing`, `ready`, `failed`), `audio_object_key` | all (small) | user |
| `reminders`, `nudge_rules` | both | `status` (`fired`) | reminders: active + last 30 days | user |
| `notifications` | both (`read_at`, `status='dismissed'`, `feedback` only) | everything else | last 30 days | user |
| `conflicts` | both (`status`, `snoozed_until` only) | everything else | open + last 30 days | user |
| `workspace_pulses` | down | all | last 26 weeks | tenant |
| `saved_views` | both | — | all | user |
| `agent_conversations` | both (title, archive) | `summary`, `last_message_at`, `tainted_at` | last 30 days | user |
| `agent_messages`, `agent_tool_calls` | down | all | last 30 days | user |
| `action_groups`, `action_log` | down | all | last 7 days | user |
| `sync_commands` | down | all | last 7 days | user |
| `meetings`, `meeting_people`, `delegations` | both | `meetings.status`, `summary`; `delegations.last_reply`, `next_follow_up_at`, `outbound_message_id` | meetings last 365 days; delegations open + last 90 days | user |
| `calendars` | both (`workspace_id`, `sync_direction`, `color` only) | `sync_token`, `external_id` | all | user |
| `calendar_links` | down | all | follows linked item | user |
| `calendar_events` | down | all | server window (F4.6) | user |
| `whatsapp_templates` | down | all | `approval_status='approved'` (F9.5 offline template confirm) | tenant |
| `whatsapp_contacts` (projection) | down | all | columns `id, channel_id, person_id, opt_in_status, last_inbound_at` | tenant |
| `client_commands` | upload-only (PowerSync insert-only table; never synced down) | — | until uploaded | — |
| `local_uploads`, `local_action_log`, widget snapshot | local | — | — | — |

Server-only (**none**): `tenants`, auth tables, `devices`, `tenant_secrets`, `security_events`, `idempotency_keys`, `extractions`,
`capture_events` (API projection), `embeddings`, full `memory_facts`, `whatsapp_channels`, `whatsapp_messages`,
`email_inboxes`, `email_messages`, `calendar_accounts`, `ai_*`, `notification_deliveries`, `scheduled_runs`,
`agent_turns`, `agent_tool_call_executions`, compliance tables. Older history is fetched on demand through the API.

**SaaS-later gate (multi-user tenants).** The `tenant` bucket and RLS variant `tenant` are correct only while every
tenant has one user. Before any `users.role='member'` account is enabled, (1) `entity_aliases`, `people`,
`person_workspaces`, `whatsapp_contacts`, `whatsapp_templates`, `workspace_pulses` and the workspace-level tables
need workspace-membership RLS (a `workspace_members` table and a `workspace_member` RLS variant) and bucket filters
on membership, and (2) every `user`-bucket table needs a `user_id` RLS check in addition to `tenant_id`. Tracked as
a SaaS-later gate in 05-roadmap (05 owner to add); `memory_facts` already syncs per user (above).

### 2.14 Consolidated schema register (v1)

§2.2–§2.13 are the single source of truth for the schema. Epic files and 03-ai reference these sections; they do not
define tables or columns. New proposals go to this section first (§2.14.4).

#### 2.14.1 Naming resolutions (binding for every plan file)

| Concept | Name used everywhere | Retired aliases | Notes |
|---|---|---|---|
| Per-call AI usage row | `ai_usage` (§2.11) | 03-ai `ai_call` | Column set = 03-ai's, incl. `ttft_ms`, `cached_tokens`, `config_hash`, `fallback_depth`, `override_source`. |
| Learned corrections | `corrections` (§2.6) | 03-ai `ai_correction` | 03-ai's `before`/`after`/`source_text_excerpt` = `ai_value`/`user_value`/`context_snippet`. |
| Monthly AI budget | `ai_budgets` (§2.11) | 03-ai `ai_budget`; 02 `limit_usd`, `hard_stop`, `degrade_policy` | Columns `cap_usd`, `spent_usd`, `alert_levels`, `state` (03-ai §8.2). |
| Vectors | `embeddings` (§2.6), `halfvec(N)`, N per 03-ai T3.5-90 (default 1536) | 03-ai `embedding`; 02 `vector(1024)` | Columns `entity_type`/`entity_id` (03-ai `subject_type`/`subject_id`). |
| Task config model fields | `primary_model`, `fallback_models`, `budget_fallback_model`, `max_cost_usd` | 02 `model_id`, `fallback_model_ids` | §2.11. |
| Date/time resolver package | `packages/core` → `core/time/` | 03-ai `packages/time-eg` | §1. |
| Eval harness | `tools/evals/` | 03-ai `packages/ai-evals` | §1. |
| Cleanup task key | `text.cleanup` | 02 `transcript.cleanup` | Task keys are owned by 03-ai. |
| Daily plan task key | `plan.daily` | 02 `agent.plan_day` | Task keys are owned by 03-ai. |
| Priority values | integers 1–4 (1 = highest) in DB, `core` and `ExtractResult` | 03-ai `p0…p3` | 03-ai §5.3 schema to emit 1–4. |
| Person roles on items | `assignee`/`waiting_on`/`mentioned`/`attendee`/`requester` | 03-ai `owner`, `waiting_for` | Owner-does-it = no row. 03-ai §5.3 schema to use this enum. |
| Edit locks | `item_field_locks` (§2.4) | `items.user_locked_fields` | Retired cycle 1 (array LWW loses locks). |
| Ramadan/Eid dates | `calendar_overrides` (§2.7) | "confirmed `seasons` of kind `ramadan`" | Seasons are always 12 weeks. |

Epic headers that carry their own "naming reconciliation" notes (E2, E3) should replace them with a link here.

#### 2.14.2 `user_settings` groups

Each group is a `jsonb` column validated by a zod schema in `core/settings/<group>.ts` with a `v` field for
migrations-in-code (old versions upgraded on read, rewritten on next update). `settings.update {group, patch}` is the
only writer; it merges per field on the server (so two devices editing different fields of a group both win) and
rejects unknown fields (the zod schema is the field-level allow-list). Scalar columns: `locale`, `timezone`,
`numerals`, `theme`, `location_lat`, `location_lng`, `religious_features_enabled`.

| Group | Fields (default) | Proposed by → merged |
|---|---|---|
| `time_prefs` | `weekend_days` ({5,6}), `week_start` (6 = Saturday; O-E2-02), `day_rollover` (`fajr`; O-E2-03), `work_hours`, `prayer_method` (`egyptian`), `bare_hour_policy` (`waking_window`), `week_end_convention` (`last_workday`), `month_end_convention` (`calendar`) | 02, E0 F0.2, E2 F2.4, E4 F4.5, E6 (one `week_start`, not three) |
| `planning_prefs` | E5 `planning_prefs` fields `slack_pct`, `default_estimate_min` (30), `plan_weekends`, `brief_days`, `brief_weather`, `postpone_threshold`, `postpone_police`, `focus_default_min`, `focus_pause_at_prayer`; plus `energy_profile`, `brief_time`, `close_day_time`, `weekly_review_slot` (E6) | 02, E5, E6 (E6 `default_estimate_min` = this field) |
| `notify_prefs` | `nudge_level` (`normal`), `quiet_hours`, `system_push_max_per_day` (6; class-4 `system` pushes per day, F3.7) | 02, E3 F3.7 (E3 lists `system_push_max_per_day` as a `user_settings` column; it lives in this group) |
| `religious_prefs` | `ramadan_mode` (`auto`/`on`/`off`, default `auto`; effective only if the master switch is on), `prayer_buffer_min {fajr…isha}` (15 each; used by the planner and by capacity — replaces E6 `prayer_break_min`), `prayer_quiet_min` (15; post-adhan nudge silence, E3), `jumuah_block_min` (60), `ramadan_profile` (E7 F7.2 structure incl. `work_hours`, `energy_profile`, `brief_time`, `close_day_time`, `capacity_factor`, `iftar_quiet`, `taraweeh`, `suhoor_offset_min`, `last_ten_capacity_factor`, `per_workspace`) | 02, E3, E5 (`prayer_features` → master switch; `taraweeh_block_min`, `ramadan_work_hours`, `ramadan_energy_profile` → `ramadan_profile`), E6, E7 |
| `ai_prefs` | `filing_autonomy` (`balanced`), `confidence_overrides`, `agent_reply_voice` (`auto`), `tts_voice`, `tts_speed` (1.0), `agent_tone` (`masri`) | E2 F2.9, E3 |
| `capture_prefs` | auto-stop, `local_keep_days` (7), car-mode options, widget privacy, desktop hotkeys | E1 |
| `portfolio_prefs` | `hidden_workspace_ids`, `card_order` (`urgency`), `hide_personal_in_work_hours` | E8 F8.1 |

#### 2.14.3 Accepted additions register

Every epic proposal, where it was merged, and the migration task that creates it. Enum value sets for
`captures.source`, `nudge_rules.kind`, `reviews.kind`/`status`, `security_events.kind`, `notifications.class` and all `user_settings` group schemas are created in
full in M0 by T0.4-02 / T0.5-17 so later epics never edit the same enum in parallel.

| Addition | Merged into | Migration task | Milestone |
|---|---|---|---|
| `user_settings` groups + master switch (§2.14.2) | §2.2 | T0.4-02 (+ T0.5-17 group schemas) | M0 |
| `captures.source` values `agent_voice`, `future_letter`; `captures.parts`, `provenance='mixed'`, `audio_deleted_at`; server-owned `upload_state` | §2.5 | T0.5-17 (enum), T1.2-03 (columns) | M0 / M1 |
| `nudge_rules.kind` full list | §2.8 | T0.5-17 | M0 |
| `reviews.kind`/`status` values | §2.7 | T0.5-17 | M0 |
| `sync_commands`, `local_action_log` | §2.9, §2.13 | T0.5-06 | M0 |
| `item_postponements`, `item_field_locks` | §2.4 | T0.5-06 (locks), T4.2-01 (postponements) | M0 / M1 |
| `items.series_id`/`original_start`/`original_date`, `item_occurrence_overrides` (E4 F4.3 spec) | §2.4 | T4.3-04 | M1 |
| `extraction_reviews`, `capture_requests`, `extraction_items.decision` value `accepted` | §2.5 | E2 F2.9 migration task (E2 owner to add) | M1 |
| `corrections` columns (`capture_id`, `embedding_id`, `action_group_id`) | §2.6 | T2.8 migration (E2 owner) | M1 |
| `memory_facts.sensitivity`/`created_by`/`deleted_at` + projection | §2.6 | E3 F3.6 migration task | M2 |
| `notifications.feedback`, `workspaces.weekend_active` | §2.8, §2.3 | E3 F3.7 migration task | M2 |
| `agent_messages.parts` types, `tainted` | §2.9 | T3.1 migration | M2 |
| `agent_turns`, `agent_tool_call_executions`, `agent_tool_calls.turn_id`/`step_index`, `agent_conversations.tainted_at` (E3 spec, server-only) | §2.9 by reference to E3 F3.1/F3.4 column lists | T3.1-17 | M2 |
| `saved_views` (E4 F4.5 spec) | §2.13 | T4.5-05 | M2 |
| `calendar_events`, `calendar_links.recurring_event_id`/`instance_key` (E4 F4.6 spec) | §2.10 by reference, §2.13 | T4.6-02 | M2 |
| `plans.energy_checkin`, `plans.committed_at`, `plans.commit_mode` (`manual`/`edited`/`auto`) | §2.7 | T5.1-01 | M2 |
| `briefs` | §2.7 | T5.2-01 | M2 |
| `focus_sessions` (incl. `mode` for F6.5 timers) | §2.7 | T5.7-01 | M2 |
| `theme_days.date`/`part`/`deleted_at`, deterministic id | §2.7 | T6.3-01 | M3 |
| `time_entries` columns (immutable + set-once; no running timer, no partial unique index) | §2.7 | T6.5-01 | M3 |
| `capacity_budgets` deterministic id | §2.7 | T6.2-01 | M3 |
| `calendar_overrides`, `seasons` CHECK/status/review_id | §2.7 | T7.2-01 (stub provider for T2.4-05 until then) | M3 |
| `goals.is_maintenance`/`achieved_at`/`dropped_reason`, metric kinds | §2.7 | T7.1-01 | M3 |
| `habits` columns, `habit_logs.source`/`deleted_at`, `entity_aliases.entity_type` value `habit` | §2.7, §2.6 | T7.3-05 | M6 |
| `conflicts` (E8 F8.2 spec; merge policy `deterministic_id` on `fingerprint`) | §2.13 | T8.2-01 | M3 |
| `workspace_pulses` (E8 F8.5 spec; deterministic id on `(workspace_id, period_start)`), `workspaces.pulse_enabled` | §2.13, §2.3 | T8.5-01 | M3 |
| `meetings.speaker_map`/`marks`/`consent`, status `failed`; `delegations.last_reply` | §2.10 | T8.4-01, T8.3 migration | M4 |
| `whatsapp_contacts`, `whatsapp_messages`/`whatsapp_channels` columns | §2.10 | T9.1-02 | M4 |
| `email_messages` (raw MIME as object) | §2.10 | T1.7 migration (E1 owner) | M5 |
| `ai_task_config`/`ai_usage`/`ai_budgets` column sets, `ai_model_catalog`, `ai_debug_bodies` | §2.11 | T0.9-91/92, T0.8-07, T0.8-92 | M0 / M1 |
| `security_events` (cycle 2) | §2.2 | T0.4-11 (table + writers for auth/device events); later kinds written by their features (F0.9, F0.10, F1.7, E9) | M0 |
| `devices.scope`/`capture_kind`/`credential_*`/`paired_from_device_id` (capture credentials, cycle 2) | §2.2, §4.2 | T1.5-02 | M5 |
| `nudge_rules.kind` values `deadline_risk`, `review_inbox` (cycle 2) | §2.8 | T0.5-17 (enum in M0), triggers T3.7-05 | M0 / M2 |
| `notifications.class`, `notifications.body_purged_at`; `notify_prefs.system_push_max_per_day` (cycle 2) | §2.8, §2.14.2 | T3.7-14 | M2 |
| `captures.intent` (cycle 2) | §2.5 | T3.5-16 | M1 |
| `transcripts.offset_map` (cycle 2) | §2.5 | T2.2-04 (03-ai §3.7 alignment) | M1 |
| `agent_tool_calls.taint_sources`, `scrubbed_at` (cycle 2) | §2.9 | T3.2-16 | M2 |
| `action_log.redacted_at`; `sync_commands.sent_at`/`offline_delay_ms` (cycle 2) | §2.9 | T0.5-06 (columns), T0.10-01 (redaction job) | M0 / M2 |
| `whatsapp_messages.preview_send_at`/`scheduled_send_at`/`held_reason`, status `held` (cycle 2) | §2.10 | T9.1-02 | M4 |
| `memory_facts.user_id`, bucket `user` (cycle 2) | §2.6, §2.13 | E3 F3.6 migration task | M2 |

Tables whose full column list lives in an epic spec (`agent_turns`, `agent_tool_call_executions`,
`item_occurrence_overrides`, `calendar_events`, `saved_views`, `conflicts`, `workspace_pulses`) are accepted as
specified there; renames or column changes go through §2.14.4.

#### 2.14.4 Schema freeze and change process

- **M0 schema freeze (v1):** at the M0 exit every table in §2.2–§2.13 and §2.14.3 has a registry entry (sync scope,
  merge policy, RLS variant, retention row), and the M0-owned migrations exist. Later milestones only add tables
  and columns already in this register (expand-only migrations, T0.7-06 checker). This is an M0 exit criterion
  (05-roadmap owner to add it).
- **New proposals:** an epic adds a row to "Pending proposals" below with the owning task; the 02 owner merges it
  into §2.2–§2.13 and §2.14.3 before the task starts. Epic text then references the section, never a private
  column list.
- **Task T0.5-17 (proposed to the E0 owner; renumbered from T0.5-16 in cycle 2, because 04/05 register `T0.5-16` = desktop SQLCipher, M5): schema registry merge** — create `packages/db/registry.ts`,
  `core/settings/*` group schemas, the full enum sets above, and the CI check that every Drizzle table has a
  registry entry and every registry entry is referenced by §2.13 (S, M0, depends on T0.4-02).

Pending proposals: none open. Cycle 2 merged the epic/03-ai proposals listed above (`notifications.class`, `notify_prefs.system_push_max_per_day`, nudge kinds `deadline_risk`/`review_inbox`, `captures.intent`, `transcripts.offset_map`, `agent_tool_calls.taint_sources`, `devices.scope`); epic text should now cite these sections instead of marking them "proposed".

---

## 3. Local-first sync

### 3.1 Requirements

- Offline **writes** (capture, edit, complete, plan) on iOS, Android, web and desktop; durable across app restarts.
- Postgres stays the source of truth; Drizzle owns the schema; RLS applies to server writes.
- Self-hostable in the Compose stack (D-004/D-009); works from Expo (Hermes) and the Tauri webview.
- Partial replication per tenant/user (SaaS-later), ~10⁴–10⁵ rows per user.
- Server-side writers (pipeline, agent, integrations) must reach clients without extra code paths.

### 3.2 Options

| Option | Offline writes | Expo native | Expo web / Tauri | Self-host | Fit / risks |
|---|---|---|---|---|---|
| **PowerSync (Open Edition)** | Yes: local SQLite + persistent upload queue; writes go to **our** API | React Native SDK GA (verify) | Web SDK (wa-sqlite, IndexedDB/OPFS); RN-web **beta**, Tauri SDK **alpha** (verify) | Docker image `journeyapps/powersync-service`; Postgres as both source and bucket storage (verify) | Writes through our own backend = our validation, RLS and domain rules stay in one place. License is FSL (source-available, not OSI) (verify). Adds one service. |
| ElectricSQL + TanStack DB | Since TanStack DB 0.6 via `@tanstack/offline-transactions` (verify); Electric itself is read-path only, writes via our API | Expo starter exists (verify) | Yes (web-native) | Yes (Apache-2.0) | Newer offline-write path; persistence adapters young; query model ties UI to TanStack DB. Strong runner-up. |
| Zero (Rocicorp) 1.x | **No** — writes are rejected while offline (official docs, open bug) | Yes (kvStore adapter) | Yes | Yes (`zero-cache`) | Disqualified: violates "never lose a thought" for edits made offline. |
| Triplit | Yes | Partial (verify) | Yes | Yes | Own database model, not Postgres-native; would duplicate Drizzle schema. Rejected. |
| Custom (SQLite + change log + pull/push API) | Yes | Yes | Yes | Yes | Full control, but we would rebuild checkpointing, partial replication, resumable streams and web persistence: months of work and the most bug-prone part of the product. Kept as fallback. |

### 3.3 Decision: PowerSync Open Edition, self-hosted (ADR-03)

Rationale: the only mature option with durable offline writes on all three Expo targets that leaves writes in our
own Hono API (single validation path, RLS, `core` commands). Postgres logical replication → PowerSync service →
clients; clients' command outbox → `POST /v1/sync/upload` → `core` command re-executed on Postgres (§3.4). Licence acceptability is an owner question (O-list,
§11). Fallback if SPIKE-01 fails on web/Tauri: Electric + TanStack DB on web/desktop with the same server upload
command executor; the client data layer is wrapped in `sync/client` (`useQuery`, `db.write(command)`) so it can be swapped.

Shape:
- Postgres `wal_level=logical`; publication `powersync` on synced tables; dedicated `powersync_repl` role
  (REPLICATION, SELECT on synced tables only).
- PowerSync bucket storage in a separate database `powersync_storage` on the same Postgres cluster (verify supported).
- Sync config (Sync Streams / sync rules, key name to verify) in `infra/powersync/`, generated from the table
  registry (§2.13, `packages/db/registry.ts`) so a synced table cannot be added without a stream entry. Column
  projections and windows (e.g. `memory_facts`, `whatsapp_contacts`, `transcripts`) need sync-rule column selection
  and time filters (verify supported in SPIKE-02; fallback: a server-maintained projection table).
- Auth: `apps/api` issues short-lived (10 min) RS256 JWTs (`sub`=user_id, `tenant_id`, `aud`=`powersync`) and serves
  JWKS at `/.well-known/jwks.json`; PowerSync validates via `jwks_uri` (verify config key).
- Client schema (`sync/client/schema.ts`) is **generated** from the Drizzle schema (`tools/scripts/codegen-sync`) —
  CI fails on drift.

### 3.4 Write path and conflict resolution (ADR-15: upload commands, not row CRUD)

**Model.** Clients upload **commands**, not row-level CRUD. A client write is always a `core` command
(`items.complete`, `items.postpone`, `review.decide`, `settings.update`, …) executed against the local SQLite for
instant, offline UI. In the same PowerSync write transaction the command inserts one row into the upload-only table
`client_commands(id, name, args jsonb, client_seq, issued_at, device_id)`. The upload connector
(`sync/client/connector.ts`) walks the CRUD queue **per transaction**, sends only the `client_commands` op to
`POST /v1/sync/upload` (batches of ≤ 50 commands, in `client_seq` order) and discards the row ops of that
transaction: they were the optimistic local effect. The server **re-executes the same `core` command** against
Postgres; the rows it writes stream back through PowerSync and replace the optimistic state once the upload queue is
empty and the covering checkpoint arrives (PowerSync write-checkpoint behaviour (verify in SPIKE-01, including
insert-only table support for `client_commands`)).

Why (rejected alternative: CRUD upload + a post-batch invariant pass per aggregate): multi-row invariants (shares
≤ 100 %, one running timer, goal containment, waiting ⇔ open delegation, moves, undo inverses) are only correct if
evaluated against the *current server state*; row ops validated one by one depend on arrival order, and repairing
them afterwards means the server fabricating rows the client never wrote. Commands make "core commands run
identically on both sides" literally true, remove hand-written per-column allow-lists, and let the server derive the
audit log itself.

The server executor (`sync/server/apply.ts`) runs each batch in one transaction with RLS set:

1. **Identity.** Commands carry client-generated UUIDv7 ids for every entity they create, so later commands (and
   local rows) can reference them before the server has seen them. Commands are keyed by their own id in
   `sync_commands`: a replayed command returns the stored outcome (rule 10).
2. **Field-level last-writer-wins by server arrival order.** Update commands carry only the fields the user changed
   (`items.update {id, patch}`); the server applies exactly those fields, so concurrent edits of different fields
   both survive. Client `updated_at` is ignored; the server stamps it.
3. **The command registry is the allow-list.** Only commands registered in `core` with `clientCallable: true` are
   accepted; args must pass the command's zod schema; each command declares which tables/columns it may touch, and
   **server-owned columns** (§2.13) are never set from args. Unknown commands or invalid args → rejected and logged.
4. **Invariants on current state.** The command's `core` validators run against Postgres inside the transaction
   (enum transitions, goal level/period containment, workspace shares ≤ 100 %, tenant/workspace FK match, waiting ⇔
   open delegation). Outcome per command: `applied`; `reconciled` (the command's own declared semantics adapted it
   to current state, e.g. `timer.start` ended another device's open session; `capacity.set_share` clamped and raised
   a conflict note); or `rejected` with a typed `error_code`. The outcome is written to `sync_commands` and syncs
   down; a `sync_rejected` notification is raised only if user-visible data was lost.
5. **Deletes are soft** (`deleted_at`). Delete vs concurrent edit: delete wins; the edit is kept in `action_log` and
   the entity is restorable from "Recently deleted" for 30 days.
6. **Human beats machine.** A user edit command adds `item_field_locks` rows for the fields it set (set semantics,
   one row per (item, field), §2.4). Pipeline and agent writers read the locks **in the same transaction** as their
   write and turn a locked-field write into a suggestion (`needs_review`) instead.
7. **Append-only where history matters.** `item_postponements`, `habit_logs`, `time_entries`, `corrections`,
   `extraction_reviews`, `capture_requests`, `action_log`, `capture_events` are insert-only: value columns are never
   updated in place. The only permitted mutation is a **set-once column** (NULL → value, never changed again, first
   arrival wins, idempotent): `deleted_at` (tombstone for undo) and `time_entries.confirmed_at`. Corrections to a
   time entry insert a replacement row with `voids_entry_id`. There are no stored counters that clients increment;
   counts (e.g. `items.postponed_count`) are server-maintained caches recomputed from these rows.
8. **Ordering** uses fractional `sort_key` strings; concurrent reorders converge without renumbering.
9. **Long text** (`items.body`): LWW per field in v1 (single user, concurrency is rare); previous versions are
   recoverable from `action_log.before` for **90 days** (after that the content is redacted, §9.4.1). Re-evaluate a CRDT (Yjs) for long notes only if conflicts show up in
   telemetry (SPIKE-01 measures).
10. **Idempotent upload.** Each command carries its id; the executor is replay-safe (stored outcome in
    `sync_commands`), so a crash between commit and ack is harmless.
11. **Natural keys declare a merge policy** in the table registry (`packages/db/registry.ts`), used by the
    executor when a create command meets an existing row with the same natural key:
    - `deterministic_id` — the id is UUIDv5 of `(tenant_id, table, natural key)`, computed identically by device and
      server, so "create" on both sides targets one row and merges by rule 2. Used for `user_settings`, `plans`,
      `briefs`, `capacity_budgets`, `theme_days`, `nudge_rules`, `item_field_locks`, recurrence occurrences,
      `conflicts` (fingerprint), `workspace_pulses`, computed `calendar_overrides`, `ai_model_catalog`.
    - `upsert_remap` — the server keeps the existing row and returns `id_remap {client_id → server_id}` in
      `sync_commands`; later commands in the same batch are rewritten through the remap, and `sync/client` rewrites
      pending commands and local references when the outcome syncs down. Used for `tags` and `workspaces`
      (normalized name), `people` merges (F4.4).
    - `reject` — typed `E_CONFLICT_NATURAL_KEY` surfaced in the UI with a resolve action. Default for any table not
      listed.
    Running-timer uniqueness is not a natural key: it is command semantics (rule 4, `focus_sessions`, §2.7).
12. **Intents against server-owned state.** A client never writes server-owned state; it issues an intent command
    that the server validates and turns into state changes in the same transaction:
    - `review.decide {extraction_item_id, decision, edited_payload?, option_id?}` → `extraction_reviews` row, then
      `extraction_items.decision` and filing (F2.9 offline review inbox).
    - `capture.returnToReview {capture_id}` / `capture.reprocess {capture_id, from_stage}` → `capture_requests`
      row, then `processing_state` and a pipeline job (F2.7 offline undo, F2.1 re-transcribe).
    - `outbound.confirm {draft, recipient_person_id, template_name?, idempotency_key, preview_send_at}` → a
      `whatsapp_messages` row with `status='queued'` (F9.5, F6.1 checklist commit, F8.3). No client timestamp is
      trusted for age: `confirmed_at` = the server receipt time of the command, and the server computes
      `scheduled_send_at` with `core/whatsapp/sendWindow` (recipient zone, workdays, weekend, Jumu'ah, quiet hours)
      starting no earlier than `preview_send_at` (the slot the preview showed the owner, shifted by the measured device-clock skew `received_at − sent_at`). Two staleness rules, both
      measured without the device clock's absolute value:
      (a) **Offline delay:** `sync_commands.offline_delay_ms` (`sent_at − issued_at`, both read from the device
      clock, so a constant offset cancels) > 24 h → `status='held'`, `held_reason='offline_delay'`, owner asked to
      re-confirm. Online confirmations (`POST /v1/commands`) have delay ≈ 0.
      (b) **Late slot:** if the worker reaches the message more than 24 h after `scheduled_send_at` (downtime,
      budget pause, channel outage) → `held`, `held_reason='late_slot'` (same rule as F9.1).
      A message whose slot is days away (Thursday 22:30 confirm → Sunday 09:00 send, ≈ 58 h) is **not** stale and
      sends without re-confirmation. **At send time** the worker also re-checks recipient eligibility, opt-out
      (`whatsapp_contacts`), the 24 h customer-service window / template requirement and channel state (opt-out →
      `blocked`; closed window without a template or channel down → `held` with the matching reason; owner notified), then sends with dedupe on `idempotency_key`. E9 F9.5 owner
      to add ACs: (1) a Thursday-night confirm sends Sunday 09:00 without re-confirmation; (2) a command uploaded
      30 h after issue is held for re-confirmation.
13. **Audit integrity.** `action_groups`/`action_log` are written **only by the server** while executing a command;
    client-local copies live in the local-only `local_action_log`. `actor`/`source` come from the session
    (`source='ui'`, `user_id`, `device_id` for uploaded commands) or from the server caller (pipeline, agent,
    WhatsApp, system); a client can never produce `agent`/`pipeline`/`whatsapp`/`system`. `created_by` on every row
    is forced the same way. Undo (offline included) is itself a command, `actions.undo {group_id}`; the server
    **recomputes** the inverse from its own `action_log.before/after` and the command registry, applies it with the
    guard in §5.4, and never executes a stored `inverse` payload. Only `undone_at`/`undo_group_id` are ever updated on
    an existing group, by the server.
14. **Failure isolation.** Each command runs in its own **savepoint**: a rejection rolls back only that command.
    **Dependent cascade:** a command that references an id created by a rejected command in the same or an earlier
    pending batch (tracked per device in `sync_commands`) is rejected with `E_DEPENDENCY_REJECTED`, and the UI groups
    the cascade under the root rejection ("الحاجة دي ما اتحفظتش، و٣ تعديلات عليها كمان").

Commands that need no server state change (pure local UI state) are local-only and never uploaded. Server-side
writers (pipeline, agent, integrations) call the same commands through the Drizzle `Repo` (ADR-02).

### 3.5 Offline audio capture and upload resumption

Audio never travels through the sync engine (blobs in SQLite would bloat buckets).

1. **Record.** `expo-audio` records AAC-LC mono 32–48 kbps `.m4a` on iOS/Android (verify settings); web/desktop use
   `MediaRecorder` (`audio/webm;codecs=opus`, Safari `audio/mp4`). Chunks are flushed to disk while recording so a
   crash loses at most the last few seconds.
2. **Persist before anything else** (NFR: saved locally before any network call):
   native → `FileSystem.documentDirectory/captures/<capture_id>.<ext>` (not cache, not purgeable);
   web/Tauri → OPFS file (fallback IndexedDB blob). Then run `capture.create` (local row + uploaded command; the
   server sets `upload_state='pending'`) and insert the `local_uploads` row (local-only progress: `local` →
   `uploading` → `done`). The client never writes `captures.upload_state`.
3. **Upload queue** (`apps/mobile/src/capture/uploader.ts`), one per device, persisted in a local-only SQLite table
   `local_uploads(capture_id, path, bytes, sha256, upload_id, parts_done jsonb, attempts, next_attempt_at)`:
   - ≤ 8 MB: `POST /v1/captures/:id/upload` → presigned `PUT` URL (15 min) → upload → `POST /v1/captures/:id/uploaded {sha256, bytes}`.
   - > 8 MB (meetings): S3 multipart, 8 MB parts, presigned per part; completed parts are recorded so a resumed
     upload continues from the last part. `ListParts` reconciles after an app reinstall.
   - Triggers: app foreground, connectivity regained (`@react-native-community/netinfo`), after each recording,
     background task (`expo-background-task`, OS-scheduled, best-effort (verify)), and iOS background `URLSession`
     uploads via `expo-file-system` `uploadAsync` with background session type (verify).
   - Retry with exponential backoff (2 s → 10 min cap, jitter), forever; the user can see "3 recordings waiting to upload".
4. **Server confirm (idempotent, either order).** `/uploaded` verifies object existence + sha256 (S3
   `ChecksumSHA256` (verify for chosen store)), moves `upload_state` to `stored` and enqueues `capture.process`
   (singleton per capture) in the same transaction. `upload_state` is **server-owned and monotonic**
   (`pending` → `stored`, or → `failed` → `stored` on retry; never backwards); a replayed `/uploaded` is a no-op
   that returns the current state. Both arrival orders work:
   - *Row first* (normal): the `capture.create` command created the row; `/uploaded` completes it.
   - *Audio first* (the command outbox is blocked behind earlier commands): `/uploaded` carries a **capture
     manifest** `{id, source, kind, workspace_hint_id, recorded_at, duration_ms, audio_mime, sha256, bytes}`,
     authenticated by the device's access token (tenant, user, device from the session, never from the body).
     The server creates a **stub** `captures` row from it and starts the pipeline. When `capture.create` later
     arrives it merges into the stub by id: client fields fill gaps, server-owned fields are kept (rule 3).
   - Orphans: an object under `t/{tenant}/captures/{id}/` with neither row nor manifest after 7 days is reported by
     `retention.apply` and deleted (§9.4).
   The pipeline is triggered only by this confirm, never by the row insert. Tests for both orders: T1.2 integration
   suite (E1 owner).
5. **Local deletion.** The local file is deleted only after `processing_state ∈ {filed, needs_review}` arrives via
   sync **and** 7 days have passed (configurable) — principle 2.
6. **Text captures** need no upload: the `capture.create` command for `kind='text'` sets `upload_state='stored'`
   and enqueues `capture.process` on the server.

---

## 4. API

### 4.1 Style

**Hono + zod with `@hono/zod-openapi`** routes; the app type is exported for the **Hono RPC client** in
`packages/api-client` (ADR-04). We get end-to-end types (like tRPC) plus a real OpenAPI document (useful for the
public AGPL repo, webhooks, third-party clients and SaaS-later) without tRPC's batching/transport conventions.
Versioned prefix `/v1`. Errors: RFC 9457 problem+json with a stable `code` (`E_TENANT_MISMATCH`, …) translated
client-side via i18n.

Main routes:

| Route | Purpose |
|---|---|
| `POST /v1/auth/magic-link`, `POST /v1/auth/magic-link/verify` | Email sign-in |
| `/v1/auth/passkey/{register,authenticate}/{options,verify}` | WebAuthn |
| `GET /v1/auth/oauth/:provider/start`, `/callback` | Google / Apple sign-in (Microsoft sign-in later, unscheduled per F0.4; the `microsoft` provider value is reserved. Microsoft *calendar* OAuth is F4.6 and separate) |
| `POST /v1/auth/refresh`, `POST /v1/auth/logout`, `GET/DELETE /v1/devices[/:id]` | Session rotation, device list & revoke |
| `GET /v1/sync/token`, `POST /v1/sync/upload` | PowerSync credentials and command upload (§3.4) |
| `POST /v1/captures/:id/upload`, `/upload/parts`, `/uploaded` | Audio upload (§3.5); `/uploaded` accepts a capture manifest |
| `POST /v1/captures` | Capture creation for non-sync clients (watch direct upload, iOS share extension) with a capture credential (§4.2 "Capture credentials"; F1.5, F1.6) |
| `POST /v1/devices/capture-credentials` | Issue a capture credential from a signed-in `full` device (pairing); revoke via `DELETE /v1/devices/:id` |
| `GET /v1/security/events` | Owner's security activity (`security_events`, last 90 days; F0.4) |
| `GET /v1/captures/:id/events` | Projection of server-only `capture_events` (F1.2 timeline) |
| `POST /v1/commands` | Online execution of a single `core` command with `Idempotency-Key` (same executor as §3.4; used by surfaces that bypass sync, e.g. notification actions) |
| `POST /v1/agent/conversations/:id/turns` (SSE) | Agent turn (text or `capture_id` for voice) |
| `POST /v1/agent/turns/:id/confirm` (SSE) | Resume a paused turn with approve/reject decisions per tool call (E3 F3.4) |
| `POST /v1/actions/:groupId/undo` | Server-side undo (also used by WhatsApp/agent); same code path as the `actions.undo` command (§3.4 rule 13) |
| `GET /v1/search`, `POST /v1/ask` (SSE) | Hybrid search, second-brain Q&A |
| `GET /v1/tts/:id` | Streamed TTS audio (brief, replies) |
| `GET/PUT /v1/ai/config`, `GET /v1/ai/usage` | Model registry overrides (F0.9), cost |
| `POST /v1/exports`, `POST /v1/account/delete` | F0.10 |
| `/v1/webhooks/whatsapp/:channelId` (GET verify, POST events) | WhatsApp Cloud API |
| `/v1/webhooks/email/:provider` | Inbound email |
| `/v1/webhooks/calendar/:provider` | Google push / Graph subscriptions |
| `/internal/bridge/*` | Bridge ↔ API, internal network + HMAC only |

### 4.2 Auth

- **Methods:** passkeys (primary on iOS/Android/web), email magic link (universal fallback + desktop), OAuth
  (Google, Apple — Apple is required on iOS if other social logins are offered (verify current App Store rule)).
- **Library:** Better Auth (Hono handler, Drizzle adapter, passkey and magic-link plugins, Expo integration) with its
  tables mapped onto §2.2 and `tenant_id` added (verify additional-field support) — SPIKE-03. If it cannot keep
  tenant-scoped identity, use `@simplewebauthn/server` + a ~400-line own session module.
- **Tauri:** WebAuthn inside WKWebView/WebView2/WebKitGTK is inconsistent (verify); desktop signs in with magic link
  or OAuth in the **system browser** and returns via deep link `dawwen://auth/callback` (Tauri deep-link plugin) using
  PKCE.
- **Device sessions:** access token = 10-min JWT (also used for PowerSync); refresh token = opaque, 60-day sliding,
  rotated on each use with reuse detection (reuse → revoke the device's session family). Stored in `expo-secure-store`
  (native), Tauri Stronghold/OS keychain plugin (desktop, verify), `HttpOnly` `SameSite=Strict` cookie on web.
- Every request resolves `{tenant_id, user_id, device_id}` from the token; there is no tenant id in URLs.
- **Capture credentials** (non-sync clients: watch direct upload F1.5, iOS share extension F1.6; T1.5-02). A
  `devices` row with `scope='capture'` and `capture_kind` (`watch`/`share`), issued only by
  `POST /v1/devices/capture-credentials` from a signed-in `full` device (recorded in `paired_from_device_id`).
  - *Format:* opaque `dwc_` + 256-bit random (base64url), sent as `Authorization: Bearer`; stored only as
    `credential_hash` (SHA-256). Not a JWT, not accepted by PowerSync or any other route.
  - *Lifetime and rotation:* 90 days (`credential_expires_at`). Every successful `/uploaded` (or text
    `POST /v1/captures`) returns a replacement token and extends the expiry; the previous hash
    (`credential_prev_hash`) stays valid until the new token is first used or 24 h pass, so a lost response never
    strands the watch. After that, `credential_prev_hash` is kept but no longer accepted: presenting it means the
    token was copied, so the credential is revoked (`device.capture_credential_revoked`, reuse detected) and the
    owner is notified.
  - *Allowed routes (allow-list, everything else 403):* `POST /v1/captures`, `POST /v1/captures/:id/upload`,
    `/upload/parts`, `/uploaded`, only for captures created by the same credential. No read route, no sync token, no
    `/v1/commands`.
  - *Classification:* `capture_kind='watch'` may create only `source='watch'`, `kind='audio'` captures;
    `capture_kind='share'` only `source='share'`, where shared content is always a `role='external'` part (§9.3) and
    only the owner's typed/spoken note is a `self` part. `captures.device_id` = the credential's device, and the UI
    shows a "from watch" / "from share" badge on such captures and their items.
  - *Limits:* per credential 100 captures/day and 500 MB/day of uploads (429 beyond, `rate_limit.exceeded` event);
    a capture count spike over 3× the 14-day daily median raises an owner notification.
  - *Revocation:* from Settings → Account & devices (F0.4), by `full` device sign-out-everywhere, or by deletion of
    the pairing device. Issue/revoke/reject are `security_events`.
  - *Tests:* the credential routes are in the cross-tenant fuzz suite (§9.2) plus a scope test calling every other
    route with a capture credential (expects 403).
- **Security audit:** auth, device, credential, WhatsApp-channel, privacy-setting and export events write
  `security_events` (§2.2): success events in the same transaction as the action; failure/blocked events in their
  own transaction, so a rejected request still leaves a record (rate-limited per ip_hash to stop log flooding).

### 4.3 Streaming

Agent turns and Q&A stream **Server-Sent Events** over `POST` (fetch streaming). Native uses `expo/fetch`
(streaming response bodies (verify Expo SDK version)); web/Tauri use `fetch` + `ReadableStream`. Event types
(zod-typed in `api-client`):
`turn.started`, `text.delta`, `tool.call` (name, args preview, risk), `tool.result`, `confirmation.required`
(tool_call_id, human-readable diff ar/en), `tts.ready` (url), `turn.completed` (usage), `error`.
Caddy is configured with `flush_interval -1` for SSE routes. Reconnect: the turn is persisted server-side; the client
re-fetches `agent_messages` through sync, so a dropped stream never loses the answer.

### 4.4 Webhooks

Common pattern: verify signature → insert raw payload with a unique external id (idempotency) → `200` within
< 1 s → enqueue a job. Never call an LLM inside the request.
- **WhatsApp Cloud API:** GET `hub.verify_token` challenge; POST verified with `X-Hub-Signature-256` HMAC of the raw
  body using the app secret (verify); dedupe on `wa_message_id`; media fetched later by the worker (media URLs expire
  (verify)).
- **Email-in:** provider-specific signature verification (depends on O-A03); allowed-senders check; message-id dedupe.
- **Calendar:** Google channel token / Graph `clientState` validation, then a delta-sync job.

### 4.5 Idempotency & rate limits

All mutating non-sync routes accept `Idempotency-Key`; stored in `idempotency_keys` with the request hash (same key +
different body → `409`). Rate limits per device and per tenant (token bucket in Postgres or in-memory per process;
single API instance at launch).

---

## 5. Agent runtime

### 5.1 Where it runs

Server only. Interactive turns run in `apps/api` inside the SSE request (bounded: ≤ 8 model steps, ≤ 60 s, per-turn
token cap from `ai_task_config.params`). Non-interactive agent work (WhatsApp turns, weekly-review prep, monthly
letter, nudges) runs in `apps/worker` with the **same** runner (`packages/agent-tools/runner.ts`). LLM access only via
`packages/ai` (task keys like `agent.chat`, `agent.tool_use`, `plan.daily` — defined in 03-ai §1.2). Offline, the app shows "the agent
needs a connection"; capture still works.

Implementation: Vercel AI SDK core with the OpenRouter provider for the tool loop and streaming, wrapped behind
`packages/ai` so it can be replaced by a direct OpenAI-compatible client (verify provider maturity, usage/cost fields)
— SPIKE-04.

### 5.2 Tool registry shared with UI actions

```ts
// packages/agent-tools/src/define.ts
export const completeTask = defineTool({
  name: 'items.complete',
  input: z.object({ itemIds: z.array(z.string().uuid()).min(1).max(200) }),
  risk: ({ itemIds }) => (itemIds.length > BULK_THRESHOLD ? 'bulk' : 'write'),
  command: core.commands.completeTask,        // the same command the UI calls locally
  describe: (input, ctx) => ctx.t('tools.items.complete', { count: input.itemIds.length }), // ar/en preview
  // inverse is produced by the command itself (before/after → action_log.inverse)
});
```

- Every UI action that the agent may perform is a `core` command; tools are thin wrappers (name, zod input, risk,
  preview). One implementation, two callers: UI (local SQLite via sync) and agent (server Drizzle, RLS).
- `core` commands are written against a `Repo` interface with two implementations: `sync/client` (PowerSync SQLite)
  and `db` (Drizzle). Contract tests run the same command suite against both.
- Read tools (`search`, `items.list`, `people.get`, `plan.get`, `goals.tree`) are server queries; they return compact
  projections, capped and paginated, to control tokens.
- Tool catalog per conversation is filtered by channel and taint (§9.3).

### 5.3 Permission / confirmation levels

| Level | Examples | Behavior |
|---|---|---|
| `read` (03-ai T0) | search, list, summarize | Auto. |
| `write` (T1) | create/edit/complete/postpone/move ≤ `BULK_THRESHOLD` (default 5) items in the current scope | Auto; toast/message with **Undo**. In a tainted run: confirm (§9.3.1). |
| `bulk` (T2) | > threshold items, cross-workspace moves, delete, goal tree restructuring, plan regeneration overwriting a committed plan | **Confirm** with a diff preview. |
| `external` (T3) | send WhatsApp/email to someone else, write to an external calendar with attendees, share anything | **Always confirm** (not reversible). Pre-approved automatic sends are **pending owner decision (03-ai §10 Q6)**; if ever approved they never apply to content derived from tainted input (§9.3.1). |

These rules hold for un-tainted runs. Tainted runs follow the taint policy table (§9.3.1), which is the single
normative source for the agent, WhatsApp (F9.6), weekly review (F6.1) and delegation follow-ups (F8.3).

The F2.9 confidence policy (pipeline) maps onto the same levels: high confidence → `write` (auto-file + undo), low →
`needs_review`. Thresholds are user settings.

### 5.4 Audit log, idempotency, undo

- Every executed command — uploaded by a client (§3.4), called by a tool, the pipeline or an integration — creates
  one `action_groups` row + N `action_log` rows **on the server**, in the same transaction as the change. Actor and
  source are set by the server (§3.4 rule 13).
- **Idempotency:** `agent_tool_calls.idempotency_key = sha256(conversation_id, message_id, tool_call_index)`;
  re-execution returns the stored result. Outbound messages additionally use the provider's idempotency where
  available and a `notifications.dedupe_key`.
- **Undo** = for each `action_log` row of the group in reverse `seq`, the server **derives** the inverse command from
  `before`/`after` and the command registry (each command declares `invert(before, after)`), validates it like any
  command (registry allow-list, zod args, tenant/workspace match), and applies it as a new group with
  `undo_group_id` set. The stored `inverse` jsonb is display-only and never executed. Guard: if the entity changed
  after the group (current state ≠ `after` for the touched fields), undo applies only untouched fields and reports
  the rest. Non-reversible groups (`external`) show "can't unsend" and offer a follow-up action instead. Undo is
  available from the UI (offline: optimistic local undo from `local_action_log`, uploaded as `actions.undo`), from
  the agent ("رجّع اللي عملته"), and over WhatsApp.

---

## 6. AI pipeline

### 6.1 Job queue: pg-boss (ADR-05)

pg-boss over BullMQ: no Redis to run/back up on a single VPS; jobs live in the same Postgres (one backup, PITR covers
the queue); **enqueue inside the domain transaction** (`send` with the transaction's executor via the `db` option
(verify)) so "capture stored" and "job created" are atomic; built-in retries with backoff, `singletonKey` dedupe,
cron schedules, dead-letter queues, expiry. Our throughput (hundreds of jobs/day per tenant) is far below where
BullMQ's speed matters. Latency: polling interval set to 0.5 s for the `pipeline.*` queues to meet p50 < 10 s
(SPIKE-06 measures; LISTEN/NOTIFY wake-up if needed).

Queues (each with its own concurrency in the worker):

| Queue | Concurrency | Retry policy |
|---|---|---|
| `pipeline.capture` (orchestrates stages) | 4 | 5 tries, exp backoff 5 s→5 min |
| `pipeline.audio` (normalize/ffmpeg, VAD, meeting chunking) | **1** | 5 tries; jobs run under `nice 10`; owner's short notes are prioritised over meeting audio (pg-boss priority) |
| `pipeline.stt` | 4 | 5 tries; provider fallback after 2 |
| `pipeline.llm` (cleanup, extract, route) | 8 | 5 tries; model fallback chain after 2 |
| `pipeline.embed` (low priority) | 2 | 10 tries |
| `agent.background` | 2 | 3 tries |
| `notify.send` | 8 | 8 tries |
| `whatsapp.inbound`, `whatsapp.outbound` | 4 / 2 | 8 tries; outbound idempotent |
| `calendar.sync` | 2 | 10 tries |
| `scheduler.tick` (cron, every minute) | 1 | singleton |
| `retention.*`, `export.*`, `deletion.*` | 1 | 3 tries, alert on DLQ |

### 6.2 Stages

```
capture.stored ─► normalize ─► stt ─► cleanup ─► extract ─► route ─► file ─► notify
     (text captures enter at cleanup)                                  └─► embed (async)
```

| Stage | Input → output | Notes |
|---|---|---|
| `normalize` | original audio → `normalized.opus` (16 kHz mono) + duration + VAD chunks | ffmpeg in the worker image, queue `pipeline.audio` (§6.1). Chunking (size, overlap, per-adapter cap, stitching) follows **03-ai §3.3** (currently 60–300 s at silences, 1.5 s overlap, `stt` input ≤ 5 min); this file does not restate the numbers. Same rule for meetings (F8.4). |
| `stt` | chunks → `transcripts` (version n, segments, lang tags) | `SpeechToTextProvider` interface (`packages/ai/speech`), provider + model from `ai_task_config` task `stt.transcribe`; workspace `vocabulary` + people names passed as hints/prompt where supported. |
| `cleanup` | `text_raw` → `text_clean` | LLM task `text.cleanup`: punctuation, fillers, dialect kept, Franco → Arabic script only when safe; never changes meaning (eval-gated, 03-ai). |
| `extract` | `text_clean` + context pack → `extractions.output` (structured, multi-item) | Context pack = workspaces, active projects, goals, recent people, aliases top-k (bounded tokens). Date spans resolved **deterministically** by `core/time/resolveEgyptianExpression` against the user's zone, weekend and prayer times; the LLM only marks spans. |
| `route` | proposed items → resolved ids | Order: exact/trigram `entity_aliases` → embeddings top-k → LLM disambiguation only if ambiguous. Produces `explanation`. |
| `file` | resolved → `items` via `core` commands | Applies confidence policy (auto / `needs_review`); writes `action_groups` (source `pipeline`) so the whole capture undoes as one step; respects `item_field_locks` (§3.4 rule 6). |
| `notify` | → notification "سجلت ٣ حاجات" with Undo/Review | Collapsed per capture. |
| `embed` | changed items/transcripts → `embeddings` | Debounced per entity, content_hash skip. |

### 6.3 Idempotency

- Job `singletonKey = <capture_id>:<stage>:<input_version>`; each stage reads the current input version and writes
  a new output version (`transcripts.version`, `extractions.version`) — re-running never duplicates.
- `file` is idempotent through `extraction_items.item_id`: an extraction item already filed is skipped.
- Re-processing (user taps "re-transcribe", or a better model is configured) creates new versions; previously filed
  items are left untouched unless the user accepts a diff.

### 6.4 Failure handling

- Transient (429, 5xx, timeouts, network): retry with backoff; after 2 failures use the next model/provider in the
  fallback chain.
- Schema-invalid structured output: **one** repair retry to the same model with the validation error, then the next
  model in the chain, then `needs_review` with the transcript kept (03-ai §5.3).
- Permanent (unsupported audio, policy refusal, chain exhausted for STT): mark `processing_state='failed'` +
  `failure_stage`, notify "تعذّر فهم التسجيل — اسمعه أو أعد المحاولة", keep the audio, show in Inbox with Retry. A DLQ
  entry alerts the operator.
- Budget (`ai_budgets.state`, behaviour owned by 03-ai §8.2): at `degraded` non-capture generative tasks switch to
  their cheapest chain; at `capped` the **capture pipeline never stops** — `stt.transcribe`, `text.cleanup`,
  `extract.items` (and `route.workspace`) continue on their `budget_fallback_model`; only non-capture tasks (letters,
  pulses, nudges, agent beyond its budget fallback) pause until the cap is raised or the month resets.

### 6.5 Observability

- OpenTelemetry traces: API span → job (trace context in job data) → each stage → each provider call. Attributes:
  `tenant_id`, `capture_id`, `task_key`, `model_id`, `attempt`. No transcript text in spans/logs (PII); text is only
  in the DB.
- pino JSON logs with the same ids. Metrics: stage latency histograms (for the p50/p95 NFR), queue depth & age,
  failure rate per stage/model, cost per day, STT seconds.
- `ai_usage` row per call; cost from OpenRouter's reported usage/cost when available (verify response fields),
  otherwise estimated from catalog prices. Daily rollup feeds F0.8 and budget alerts.
- `capture_events` gives a per-capture timeline in the app ("why is this still processing?").
- Backend for traces/metrics/logs is chosen in 06-quality; the Compose stack reserves an `otel-collector` service.

---

## 7. Notifications & scheduling

### 7.1 Channels

| Channel | Mechanism | Notes |
|---|---|---|
| iOS/Android push | Expo Push Service → APNs/FCM (`expo-notifications`) | Payloads minimal (see O-A05); receipts polled into `notification_deliveries`; invalid tokens disable the device. Actions (Undo, Snooze, Done) via notification categories. |
| Local notifications | `expo-notifications` scheduled on device for upcoming `reminders` (next 7 days) | Offline fallback; dedupe by reminder id when the server push also arrives (client drops duplicates). |
| Web | Web Push (VAPID) via a service worker (Expo web export + custom SW (verify)) | Optional; desktop-class users get Tauri. |
| Desktop | Tauri notification plugin, fed by the sync stream (`notifications` table) while the app runs; tray badge | No server push to desktop; if the app is closed, mobile push covers it. |
| Email | SMTP/API provider (O-A03) | Digests, magic links, export ready. |
| WhatsApp | Template to the owner's own number (opt-in) | For people who live on WhatsApp; rate-limited. |

Delivery policy in `packages/notify`: respect quiet hours, prayer windows (no nudges in the
`religious_prefs.prayer_quiet_min` (default 15) after adhan — **only when `religious_features_enabled`**), Ramadan
iftar quiet (only when Ramadan mode is active on that date, §2.7), `nudge_rules.max_per_day`, and collapse
duplicates by `dedupe_key`. Morning brief audio is generated
ahead of time (TTS job at brief_time − 15 min) and linked from the push.

### 7.2 Scheduling

- `scheduled_runs.next_run_at` is materialized per user/rule in UTC, computed from the user's IANA zone (default
  `Africa/Cairo`), weekend days and prayer times; recomputed when settings, location or DST rules change.
- `scheduler.tick` (pg-boss cron, every minute, singleton) selects due rows `FOR UPDATE SKIP LOCKED`, enqueues the
  concrete job with `singletonKey = <run_id>:<next_run_at>` (no double sends after restarts), then advances
  `next_run_at`. Missed runs (downtime) fire once if within a grace window (brief: 2 h), else skip.
- Reminders use the same mechanism (`reminders.fire_at` → `notify.send`).

### 7.3 Prayer times & calendar specifics

- Computed locally and on the server with **`adhan` (adhan-js)**, method **Egyptian General Authority of Survey**
  (verify parameters: Fajr 19.5°, Isha 17.5°), Shafi Asr, location from `user_settings` (default Cairo
  30.0444, 31.2357). Wrapped in `core/time/prayer.ts`; no network dependency (works offline, used by the date resolver:
  "بعد الضهر" → after Dhuhr). SPIKE-09 compares a year of output with the official Egyptian timetable.
- Hijri dates via `Intl.DateTimeFormat` `islamic-umalqura` (verify Hermes `Intl` calendar support; fallback library
  in SPIKE-09). Ramadan and Eid dates are computed into `calendar_overrides` rows (`source='computed'`), then
  confirmed or shifted ±1 day by the user (F7.2); every Ramadan-dependent behaviour asks `core/calendar`
  "is Ramadan mode active on date D?" (§2.7) and never reads `seasons`. Ramadan 1448 AH is expected to begin around
  early-to-mid February 2027 (verify with SPIKE-09 output and the official announcement), so the stub provider must
  ship with M1.
- Weekend default Fri+Sat; "آخر الأسبوع" resolves to the last workday (Thursday) by default.

---

## 8. Infrastructure (D-009)

### 8.1 Docker Compose services (prod)

| Service | Image | Notes |
|---|---|---|
| `caddy` | `caddy:2` | TLS (ACME), reverse proxy, serves the static web build, security headers, SSE flush. |
| `api` | `ghcr.io/toctive-com/dawwen-api:<sha>` | Node 22 LTS (verify current LTS), stateless. |
| `worker` | `ghcr.io/toctive-com/dawwen-worker:<sha>` | Includes ffmpeg. Can scale to N replicas (pg-boss is multi-consumer safe). |
| `powersync` | `journeyapps/powersync-service:<pinned>` | Config from `infra/powersync`, secrets via env. |
| `postgres` | `pgvector/pgvector:pg17` (verify tag) | `wal_level=logical`, extensions `vector`, `pg_trgm`, `citext`, `pgcrypto`. Data on a LUKS-encrypted volume. |
| `pgbackrest` | sidecar (cron) | WAL archive + backups to off-site S3 (§8.2). |
| `objectstore` | Garage or MinIO — **or none** if external S3 is chosen (O-A01) | Note: MinIO's community distribution changed in 2025 (binary/console availability) (verify); Garage (AGPL, S3-compatible) is the self-host candidate. |
| `otel-collector` | `otel/opentelemetry-collector-contrib` | Exporters chosen in 06-quality. |
| `whatsapp-bridge` | `ghcr.io/toctive-com/dawwen-whatsapp-bridge:<sha>` | Compose **profile `bridge`**, not started by default (D-008). |

Networks: `edge` (caddy ↔ api, powersync, objectstore) and `internal` (everything else); Postgres is never exposed.
Hostnames (domain pending D-001 follow-up): `app.<domain>` (web), `api.<domain>`, `sync.<domain>`,
`s3.<domain>` (only if self-hosted, needed for presigned URLs). Sizing estimate: 4 vCPU / 8 GB RAM / 160 GB disk
for single-tenant use (verify under SPIKE-06 load).

#### 8.1.1 Resource budget (8 GB / 4 vCPU host)

Every container has a hard `mem_limit` and a `cpu_shares` weight in Compose; the budget below must sum to ≤ 7.2 GB
so the OS and page cache keep ≥ 0.8 GB. Numbers are starting points, re-measured by SPIKE-06 and 06-quality Q-01.

| Service | Memory limit | CPU shares (default 1024) | Notes |
|---|---|---|---|
| `postgres` | 2.5 GB (`shared_buffers` 768 MB, `work_mem` 16 MB, `maintenance_work_mem` 256 MB) | 2048 | Includes pgvector HNSW builds; index builds run off-peak. |
| `powersync` | 512 MB | 1536 | Sync latency is user-visible; higher weight than the worker. |
| `api` | 512 MB | 1536 | |
| `worker` | 1.25 GB | 512 | ffmpeg for one audio job at a time (`pipeline.audio` concurrency 1, `nice 10`); a 3 h meeting transcode can never starve api/powersync. |
| `caddy` | 128 MB | 512 | |
| `objectstore` (if self-hosted) | 384 MB | 512 | |
| `pgbackrest` | 128 MB | 256 | |
| `otel-collector` | 192 MB | 256 | Memory limiter processor; drops telemetry under pressure, never blocks the app. |
| Ops stack (06-quality §8.1) | **≤ 1.0 GB total** | 256 | Retention: metrics 7 days on-host (longer only if Q-01 shows headroom), logs 7 days, traces 3 days. If Q-01 shows the full Grafana + Prometheus + Loki + Tempo stack does not fit 1.0 GB, the ladder is: drop Tempo (traces sampled to logs) → replace Loki with rotated JSON files (`docker` `local` driver, 7 days) → OpenObserve single binary. 06-quality owns the choice; this budget is the constraint. |
| `whatsapp-bridge` (profile `bridge`) | 256 MB | 256 | Off by default. |
| **Total** | **≈ 6.8 GB** | | |

Staging does not exist before M5 and is never placed in this budget by default (§8.5, 06-quality §2.7).

### 8.2 Backups (PITR)

- **pgBackRest**: continuous WAL archiving + weekly full / daily differential to an **off-site** S3 bucket, repo
  encryption `aes-256-cbc` with a key held outside the VPS. Retention: 2 full (≈14 days PITR) + monthly fulls kept 6
  months. RPO ≤ 5 min (`archive_timeout=300`), RTO ≤ 2 h.
- **Object storage** (deletion must reach every copy, §9.4.1):
  1. *Versioning* on the primary bucket (where the store supports it; Garage's S3 versioning support is
     **(verify)** in SPIKE-07, and without it the primary keeps current objects only) with a lifecycle rule that
     **expires noncurrent versions and delete markers after 14 days** (`OBJECT_NONCURRENT_DAYS`, ≤ 30 by rule;
     stated in the retention matrix and on the privacy page).
  2. *Off-site replica* (O-A01 (a)): nightly one-way sync of `t/` to the off-site bucket that **propagates
     deletions** (sync mode, not copy; e.g. `rclone sync` (verify)), so `retention.apply` and `deletion.execute`
     deletions reach the replica within 24 h. The replica bucket has the same 14-day noncurrent-version expiry
     (ransomware protection without indefinite retention). Total worst case after a deletion: ≤ 1 day + 14 days.
  3. *Client-side encryption* of replicated objects (e.g. rclone `crypt` remote, AES-256 (verify)) with
     `OBJECT_REPLICA_KEY`, escrowed off-VPS like the pgBackRest key (below); the replica provider sees only
     ciphertext and encrypted names.
  4. `retention.apply`, `deletion.execute` and `person.erase` (§9.6) delete the current key and **all its versions**
     on the primary (`DeleteObject` with `versionId` per version), then enqueue a replica purge for the same keys
     rather than waiting for the nightly sync; the F0.10 scanner lists object versions and the replica bucket.
  E0 owner: update F0.6 Behavior "Object storage" and T0.6-05 (versioning + noncurrent-expiry lifecycle) / T0.6-06
  (delete-propagating encrypted replication, version-aware purge) to match.
- **Restore drill** monthly (`tools/scripts/restore-drill.sh` into a scratch container; checks row counts and a
  checksum query) — a backup never restored is not a backup. The drill also (a) decrypts one `tenant_secrets` row
  **per `key_version`** with the escrowed `DAWWEN_MASTER_KEY` (fetched from escrow, not from the VPS env file),
  (b) restores using the pgBackRest repo key retrieved from off-VPS escrow, and (c) restores one object from the
  off-site replica with the escrowed `OBJECT_REPLICA_KEY`. A drill that only works with keys from the live VPS fails.
- **Key escrow.** `DAWWEN_MASTER_KEY` (all versions still referenced), the pgBackRest repo cipher passphrase and
  `OBJECT_REPLICA_KEY` are held in **two** off-VPS locations: the owner's password manager and a second, offline
  copy (printed sealed copy or a hardware-encrypted USB in a separate physical location). Rotation order for the
  master key: add new version → re-wrap all DEKs (job) → verify decrypt of every row → update escrow in both
  locations → retire the old version only after the oldest backup that references it has aged out of PITR
  retention. Runbook: T0.6-08 (E0 owner).
- **Bridge auth state is not escrowed.** `BRIDGE_AUTH_STATE_KEY` is generated on the host when the bridge is
  enabled, is never backed up or escrowed, and the restore drill does not touch it: restoring the bridge means
  re-pairing (F9.3: re-pairing is cheaper than a stolen WhatsApp session). Only if the owner explicitly enables
  auth-state backups (F9.3 option, off by default) is the key escrowed like the others and added to the drill.
- PowerSync bucket storage is **not** backed up: it is rebuildable from Postgres (verify re-sync behavior).

### 8.3 Object storage layout

`t/{tenant_id}/captures/{capture_id}/original.{ext}`, `…/normalized.opus`, `…/chunks/{n}.opus`,
`t/{tenant_id}/attachments/{id}`, `t/{tenant_id}/wa-media/{id}`, `t/{tenant_id}/email/{id}.eml`,
`t/{tenant_id}/tts/{id}.mp3` (lifecycle: 30 days), `t/{tenant_id}/exports/{id}.zip` (lifecycle: 7 days). Every
prefix has a row in the retention matrix (§9.4.1). Tenant prefix enables per-tenant
deletion and export. Presigned URLs are scoped to a single key, ≤ 15 min.

### 8.4 Secrets (public repo, D-006)

- The repo contains only `.env.example` files with every variable documented and dummy values. `gitleaks` runs as a
  pre-commit hook (lefthook) and in CI; GitHub secret scanning + push protection enabled.
- **Prod/staging secrets** live only on the host that runs that environment, in `/etc/dawwen/<env>.env` (root-owned, `0600`), referenced by
  `env_file:` in Compose. The canonical copy is in the owner's password manager. No encrypted secrets in the repo
  either (an AGPL public repo makes ciphertext a permanent public target; key loss/leak is unrecoverable).
- CI deploy credentials (SSH deploy key, GHCR token, EAS token) are GitHub **environment** secrets with required
  reviewers for `production`.
- Per-tenant integration secrets (WhatsApp tokens, calendar OAuth refresh tokens, optional per-tenant OpenRouter key)
  are stored in `tenant_secrets` with envelope encryption: AES-256-GCM per-row DEK, wrapped by `DAWWEN_MASTER_KEY`
  (env, 32 bytes, rotatable via `key_version`).
- Mobile/desktop builds contain no secrets (only public URLs and the Expo project id).

### 8.5 Environments

| Env | Where | Data | Notes |
|---|---|---|---|
| `dev` | Developer machine: `docker compose -f compose.yml -f compose.dev.yml up` (postgres, powersync, objectstore, otel) + `pnpm dev` for api/worker/mobile | Seed data, fake STT/LLM providers by default (`AI_FAKE=1`), real OpenRouter key optional | Expo dev client; Tauri dev pointing at Metro web. |
| `staging` | **From M5 only** (`T0.6-09`), placed per O-A08 and 06-quality §2.7: a separate low-cost VPS (preferred) or the production host under hard cgroup caps (`cpus: 1.0`, `mem_limit: 1.5g` total, `blkio` weight 100; this then needs a re-measured §8.1.1 budget, because the 1.5 GB does not fit the current 0.4 GB headroom without shrinking the ops stack). Separate Compose project `dawwen-staging`, DB, bucket and hostnames. Used for deploy rehearsal, smoke tests, a low-rate latency probe and demos. **Never used for E2E, load or chaos**, which run on the ephemeral CI stack (06-quality §2.7). **Before M5 there is no staging:** release smoke runs on production against the synthetic tenant, and manual pre-release checks that need real external services (Google Calendar sandbox account F4.6, WhatsApp test number F9.2/F9.6) run on production in the synthetic tenant. | Synthetic + anonymized eval data only, never prod copies | EAS `preview` channel (points at production's synthetic tenant until M5), Tauri pre-release channel. |
| `prod` | VPS, Compose project `dawwen-prod` | Real | EAS `production` channel; desktop updater signed. |

Mobile app variants: bundle ids `com.toctive.dawwen` / `.preview` / `.dev` so all three can be installed side by side.
Deployments: CI builds images → GHCR → SSH `docker compose pull && up -d` with migrations run by a one-shot
`migrate` service before `api`/`worker` start (details in 06-quality).

---

## 9. Security & privacy

### 9.1 Encryption

- In transit: TLS 1.2+ everywhere (Caddy); internal Compose network traffic is unencrypted but never leaves the host.
- At rest: Postgres and object-store volumes on LUKS (key entered/unsealed at boot via the provider's rescue console
  or a remote key server — operational procedure in 06-quality (verify VPS provider support)); backups encrypted by
  pgBackRest; object-store server-side encryption where the chosen store supports it (verify); `tenant_secrets`
  envelope-encrypted.
- On device: PowerSync SQLite is plaintext by default; enable SQLCipher on native (verify PowerSync encryption
  support) — SPIKE-01. Audio files rely on OS file protection: the capture queue directory uses iOS
  `completeUntilFirstUserAuthentication` (`NSFileProtectionCompleteUntilFirstUserAuthentication`) because lock-screen
  capture (widgets, watch hand-off, F1.4/F1.5) and background upload (§3.5) must read/write while the device is
  locked; files not needed in the background (exports, cached TTS) use `complete`. Setting the class per directory
  from Expo needs a config plugin or native module (verify, SPIKE-05).
- **No end-to-end encryption**: server-side STT/LLM processing needs plaintext. Stated honestly in the privacy page.

### 9.2 Tenant isolation

- Every query runs inside `withTenant(tenantId, fn)` which opens a transaction and `SET LOCAL app.tenant_id = …`,
  `app.user_id = …`. The application role `dawwen_app` is `NOBYPASSRLS`, non-owner of tables.
- RLS on **every** product table: `USING (tenant_id = current_setting('app.tenant_id')::uuid)` + same
  `WITH CHECK` (variant `tenant`), or the registry variant `system_readable` (reference data) / `auth_lookup` (auth
  tables) from §2.1; generated by a migration helper so a new table without a policy fails the `db:lint` CI check.
  `db:lint` reads the exemption registry (§2.1.1); an exemption needs owner review and can never cover user
  content.
- Roles: `dawwen_app` (api/worker, `NOBYPASSRLS`), `dawwen_auth` (auth module, `auth_lookup` reads only),
  `dawwen_ops` (migrator, catalog job, reference data), `powersync_repl` (replication, SELECT on synced tables).
- Composite FKs `(tenant_id, x_id)` prevent cross-tenant references even for buggy code.
- Workers set the tenant from the job payload; a job without `tenant_id` is rejected.
- PowerSync replication reads all tenants by design; isolation on the client side is enforced by sync streams keyed on
  JWT claims — CI test: a second tenant's rows never appear in the first user's local DB.
- Test suite includes a cross-tenant "fuzz" that calls every route/tool with a foreign id and expects 404,
  including the capture-credential routes (§4.2) with a credential from another tenant.
- **Single-user assumption.** RLS is tenant-only and several tables sync in the `tenant` bucket (§2.13). This is
  safe only while each tenant has one user; the SaaS-later gate in §2.13 (workspace-membership RLS, per-user checks
  on `user`-bucket tables) must ship before `users.role='member'` is enabled.

### 9.3 Prompt-injection defenses (forwarded / WhatsApp / email content)

1. **Provenance tagging.** Captures from WhatsApp messages not authored by the owner, forwarded content, emails,
   shared links and other people's voice in meetings are `provenance='external'`; two-part captures tag each part
   (`captures.parts[].role`, §2.5), so the owner's own note stays trusted. Derived items and any agent context
   carrying external content are **tainted**.
2. **What taints.** Free text from outside the owner: external capture parts, `provenance='external'` item
   titles/bodies, WhatsApp/email message text, web page text, meeting transcripts of other speakers, **and the free
   text of imported calendar events** (`calendar_events.title/description/location`, attendee display names).
   **Structured fields do not taint**: times (`start_at`/`end_at`/`all_day`), status, `my_response`,
   `attendee_count`, ids mapped by Dawwen (workspace, person ids resolved from the owner's own `people`), counts and
   dates. Context builders put free external text in delimited data blocks and pass structured fields as typed
   values, so reading the owner's calendar for planning (F5.1, F5.2, F8.2, F6.1) does not taint the run unless an
   event's free text is included.
3. **Extraction has no tools.** The pipeline uses structured-output calls only; untrusted text is placed in a
   delimited data block with a per-request random boundary and an instruction hierarchy note (03-ai §7.3); the output
   is schema-validated. Worst case: a wrong item, which is undoable.
4. **Capability limits on tainted runs: the taint policy table (§9.3.1)** is the only normative rule. 03-ai §7.3,
   E3 F3.2, E6 F6.1, E8 F8.3 and E9 F9.6 cite it instead of restating it; the injection eval gates on it.
5. **Agent channel allowlist.** Only numbers in `whatsapp_channels.agent_allowlist` (the owner) can talk to the agent;
   everyone else's messages become captures (if `capture_allowlist_mode` permits) and never instruct the agent.
6. **No exfiltration paths.** The agent cannot fetch arbitrary URLs or send to non-`people` recipients; outbound
   content to others is always previewed. **All rendering of user and external content** (model output, `items.body`
   and titles, transcripts, forwarded email/WhatsApp text, shared links, calendar descriptions, letters) goes through
   one Markdown renderer in `packages/ui` that: never fetches remote images (shows a placeholder with a "load"
   (تحميل) action per image; only `attachments` served by our own presigned URLs render inline); allows only
   `https:`, `mailto:`, `tel:` and `dawwen:` link schemes (everything else, incl. `javascript:`, `data:`, `file:`,
   `http:`, renders as plain text); adds `rel="noopener noreferrer"` and opens links in the system browser on
   Tauri; strips raw HTML. Unit tests in `packages/ui` cover each scheme and the image placeholder; E1 F1.7 owner to
   add an AC (a forwarded email with a remote tracking image opens with no network request to the image host).
7. **Eval set.** 03-ai maintains injection cases (Arabic, English, Franco) that must pass in CI against §9.3.1.

#### 9.3.1 Taint policy (normative)

A run (interactive turn, background agent job, WhatsApp turn) is **tainted** from the moment any tainted content
(rule 2) enters its context, for the rest of the turn; `agent_turns.tainted` / `agent_tool_calls.tainted` record it.

| Tier | Un-tainted run | Tainted run |
|---|---|---|
| T0 `read` | Auto | Auto (results remain data; reading more external content keeps the run tainted) |
| T1 `write` | Auto + Undo | **Confirm**; the preview shows the proposed change **and the originating source block** |
| T2 `bulk` | Confirm with diff | Confirm with diff **and the source block** |
| T3 `external` | Always confirm | **Not in the tool catalog** unless the owner's own un-tainted message in this turn explicitly asks for that send; then always confirm with exact text, recipient and the source block. Pre-approved/automatic sends (if ever allowed by 03-ai §10 Q6) **never** apply. |
| T4 | Not a tool | Not a tool |

Additional rules, all tiers:
- **Identifiers from external content are never tool targets without confirmation**: phone numbers, emails, URLs, and
  person/entity ids first seen in the tainted content (not already in the owner's `people`/entities before the run).
- Scope: writes in a tainted run are limited to the workspace of the originating capture/conversation unless the
  owner's un-tainted message names another.
- Confirmations are per call; a batch "approve all" is allowed only for T1 calls sharing the same source block.

### 9.4 Data retention, export, deletion

- Defaults (raw-audio default pending O-A04): transcripts and items until the user deletes; WhatsApp/email raw 30
  days; `capture_events` 90 days; `ai_usage` 2 years (numbers only, no content). Enforced daily by
  `retention.apply` (F0.10 T0.10-01 implements the matrix below).
- **Registry-driven.** Every table's registry entry (§2.1) lists its **content columns** (free text or jsonb that
  can hold user or third-party text) with the governing knob from the matrix below, and its **workspace scope**
  (`direct` = has `workspace_id`; `via:<fk>` = inherits from a parent; `tenant` = shared across workspaces, e.g.
  `people`; `none`). `db:lint` fails if a `text`/`jsonb` column is neither listed as content nor marked
  `structural` (ids, codes, enums) by a reviewer, so a new copy of user text cannot appear without a retention row.

#### 9.4.1 Retention matrix (every stored copy)

| Copy (table.column / object prefix) | Governing knob | Default | Purge job / rule |
|---|---|---|---|
| `t/{tenant}/captures/{id}/` — **every key** (`original.*`, `normalized.opus`, STT/VAD chunks, meeting chunks) | `audio_days` (after `processing_state ∈ {filed, needs_review}`; never before processing) | pending O-A04 (rec. 30 days) | `retention.apply`: delete the prefix (all versions, §8.2), set `captures.audio_deleted_at`. Chunks and `normalized.opus` are also deleted 7 days after `filed` regardless of `audio_days`. |
| Attachments / WhatsApp media / email attachments (`t/{tenant}/attachments/`, `t/{tenant}/wa-media/`) | `audio_days` for audio media; otherwise kept with the item | as left | `retention.apply` |
| Raw email MIME (`t/{tenant}/email/`), `email_messages` raw ref | `email_raw_days` | 30 days | `retention.apply` |
| `email_messages.subject`, `from_addr` | `email_raw_days` | 30 days | `retention.apply` nulls them (keeps `message_id_header` for dedupe, `status`, `at`) |
| `whatsapp_messages.raw` and `.text` | `whatsapp_raw_days` | 30 days | `retention.apply`; for **non-allowed senders** (no capture created) the whole row's `text` and media are purged too, leaving ids/status only |
| `captures.raw_text` and `captures.parts[].text` with `role='self'` | `transcript_days` | until deleted | Purged together with the capture's transcript (next row) |
| `captures.parts[].text` with `role='external'` | `origin.kind='whatsapp'` → `whatsapp_raw_days`; `origin.kind='email'` → `email_raw_days`; other external (share, link) → `transcript_days` | 30 / 30 days / until deleted | `retention.apply` replaces the part's `text` with `null` and sets `purged_at` on the part; items already filed from it keep their own (owner-visible, owner-deletable) text |
| `transcripts.text_raw`, `text_clean`, `segments`, `offset_map` | `transcript_days` | until deleted | Purging a capture's transcript also purges, in the same job: transcript-chunk `embeddings`, `extractions.output`, `extraction_items.proposed` (text fields) and `explanation`, `corrections.context_snippet`, `memory_facts.fact` whose only source is that capture, `capture_events.error` detail, `meetings.summary` of a meeting capture |
| `agent_messages.parts`, `agent_turns.model_messages`, `agent_tool_calls.args`/`result` (free text) | `agent_message_days` | until deleted | `retention.apply` (+ conversation `summary` rebuilt or cleared); tool calls keep `tool_name`, ids, `risk`, `status`, `taint_sources` |
| `briefs.script` (+ TTS audio) | fixed | 90 days | `retention.apply` nulls `script`; audio by the TTS lifecycle (30 days) |
| `reviews.content` (day close, weekly, letters, wrapped) | owner content, kept until deleted; references to purged entities | until deleted | On entity hard purge, quoted titles of that entity inside `content` are replaced by a "(deleted)" placeholder (rule (a) below) |
| `meetings.summary`, `meetings.speaker_map` names | `transcript_days` (summary is derived from the transcript); speaker map follows the person (§9.6) | until deleted | With the meeting transcript; `person.erase` removes the person's speaker-map entry |
| `delegations.last_reply.snippet` | `whatsapp_raw_days` (email replies: `email_raw_days`) | 30 days | `retention.apply` nulls `snippet`, keeps `at`, `intent`, `wa_message_id` |
| `calendar_events.title`, `description`, `location` (attendee names, if stored) | follows the provider sync window | while inside the F4.6 server window and the account is connected | Rows leaving the window are hard-deleted (not soft); disconnecting a calendar account hard-deletes its `calendar_events` and `calendar_links` within 24 h |
| `notifications.title`, `body`, `payload` text | fixed | 30 days | `retention.apply` nulls them and sets `body_purged_at` (row kept for counts/feedback until the 30-day sync window ends, then deleted at 180 days) |
| `entity_aliases.alias`, `alias_norm` (people's names, nicknames) | follows the entity | while the entity exists | Hard-deleted with the entity (purge, workspace deletion) or by `person.erase` (§9.6) |
| `memory_facts.fact` | follows sources | until deleted | Deleted when every source item/capture is purged; `memory.forget`; `person.erase` |
| `action_log.before`, `after`, `inverse`, `explanation` | rule (a) on hard purge; fixed age | 90 days | `retention.apply`: rows older than 90 days keep ids, `command`, `entity_type`, `entity_id`, `seq`, `at` and **field names only** (`{redacted:true, fields:[…]}`), set `redacted_at` |
| `action_groups.summary` | fixed | 90 days | Replaced by a content-free template summary ("edited 3 items") at 90 days |
| `embeddings` of any purged/deleted entity | follows source | — | `embeddings.gc` (nightly; content_hash orphan scan) |
| TTS cache `t/{tenant}/tts/` | fixed | 30 days | object lifecycle rule |
| Noncurrent object versions and delete markers (primary and off-site replica, §8.2) | fixed (`OBJECT_NONCURRENT_DAYS`) | 14 days (max 30) | object lifecycle rule on both buckets |
| Off-site object replica (`t/` mirror, §8.2) | same knobs as the primary | as primary + ≤ 1 day | delete-propagating nightly sync + immediate replica purge enqueued by `retention.apply`/`deletion.execute`/`person.erase` |
| `ai_debug_bodies` | fixed (only if enabled, 03-ai Q7) | 7 days | `retention.apply` |
| `capture_events` | fixed | 90 days | `retention.apply` |
| `security_events` | fixed | 1 year | `retention.apply` (under `dawwen_ops`) |
| `ai_usage` | fixed | 2 years | partition drop |
| Exports `t/{tenant}/exports/` | fixed | 7 days | object lifecycle rule |
| Local device audio | `capture_prefs.local_keep_days` | 7 days after processed | client uploader (§3.5 step 5) |
| Local SQLite copies of synced rows | sync window (§2.13) | — | PowerSync removes rows that leave the window or are purged on the server |
| Owner samples promoted to the private eval bucket (03-ai §6.2) | explicit per-sample consent; not governed by tenant knobs | until consent withdrawn | removal tool in `tools/evals`; each sample's manifest lists the `people` ids it contains so `person.erase` can purge it (§9.6); listed in the privacy page |
| Orphan capture objects (no row, no manifest, §3.5) | fixed | 7 days | `retention.apply` |
| Soft-deleted rows (`deleted_at`) | fixed | 30 days | `retention.purge` (hard delete + rule (a)) |
| pgBackRest backups | fixed | ≤ 14 days PITR, monthly fulls 6 months | age-out only; stated on the privacy page |

**Cross-copy rules** (implemented once in `retention.*` and reused by `deletion.execute` and `person.erase`):
- **(a) Hard purge cascades to copies.** When an entity is hard-purged (30-day `retention.purge`, workspace or
  account deletion, `person.erase`): its `action_log.before/after/inverse` content fields are redacted to
  `{redacted:true, fields:[…]}`; `agent_tool_calls.args/result` that reference it are scrubbed (`scrubbed_at` set);
  its `embeddings`, `entity_aliases` and `memory_facts` are deleted; `notifications` whose `related_entity` points
  at it lose `title`/`body`/`payload`; `reviews.content` and `briefs.script` replace its quoted title with a
  placeholder. Undo of a group whose rows are redacted reports "can't undo: content deleted".
- **(b) Captures:** `raw_text` and `self` parts follow `transcript_days`; `external` parts follow
  `whatsapp_raw_days` / `email_raw_days` by `origin.kind` (table above).
- **(c) Notifications** lose their text after 30 days.
- **(d) Audit content ages out:** `action_log` content older than 90 days keeps ids and field names only.

**Test (F0.10, T0.10-08).** The fixture tenant seeds a unique **canary string** (Arabic, English and Franco
variants) into every content column listed in the registry and into every object prefix. After `retention.apply`
(with the clock advanced past each window), after `retention.purge`, after workspace deletion and after
`person.erase`, a scanner (1) runs a full-text search for the canaries over **every `text`/`jsonb` column of every
table** (not only row existence), (2) lists every object key **and every object version** on the primary bucket
and the off-site replica, and (3) asserts that no canary or key past its window remains, except in copies the
matrix explicitly keeps.

- Export (F0.10): zip with JSON per table (documented schema version), Markdown rendering of items per workspace,
  original audio, attachments, `security_events`; generated by a worker job, link valid 7 days. Import remaps every
  id through T0.10-11 (new UUIDv7 per row, FKs, `action_log` payloads, object keys and embeddings rewritten); ids are
  never preserved across tenants.
- **Account deletion:** `deletion_requests` with a 7-day grace period (cancellable), then hard delete by
  `tenant_id` across all tables, object prefix `t/{tenant_id}/` (all versions, primary and replica, §8.2),
  PowerSync storage (re-sync), and revoked devices and capture credentials. Backups age out within the PITR window
  (≤ 6 months for monthly fulls); the privacy page states this.
- **Workspace deletion** (F0.10, T0.10-06): hard-deletes every row whose registry workspace scope resolves to the
  workspace — `direct` tables (`projects`, `project_groups`, `tags` with that `workspace_id`, `items` and all item
  children: `item_tags`, `item_people`, `item_links`, `item_postponements`, `item_field_locks`,
  `item_occurrence_overrides`, `attachments`, `reminders`; `goals`, `habits`, `habit_logs`, `plan_entries`,
  `time_entries`, `focus_sessions`, `capacity_budgets`, `theme_days`, `meetings`, `meeting_people`, `delegations`,
  `conflicts` touching it, `workspace_pulses`, `saved_views` filtered to it, `calendars` mapped to it and their
  `calendar_events`/`calendar_links`, `email_inboxes` bound to it and their `email_messages`, `retention_policies`
  row, `person_workspaces`) and `via` tables (`captures` whose items all lie in the workspace or whose
  `workspace_hint_id` is it and that produced no item elsewhere, with their `transcripts`, `extractions`,
  `extraction_items`, `extraction_reviews`, `capture_requests`, `capture_events`; `corrections`;
  `entity_aliases` and `memory_facts` with that `workspace_id` or about deleted entities; `embeddings` of every
  deleted entity; `agent_conversations` scoped to it with their messages, turns and tool calls), plus their
  objects (all versions, primary and replica). Rule (a) runs for every deleted entity (audit redaction,
  notification text). `tenant`-scope rows (`people`) are preserved but lose their `person_workspaces` link; the
  owner can then erase a person explicitly (§9.6).
- AI providers: OpenRouter requests use provider routing that excludes providers that train on prompts
  (`data_collection: "deny"` (verify)); details and trade-offs in 03-ai.

### 9.5 Outbound HTTP policy

Any server-side request to a URL that a user, a client or external content supplied (CalDAV servers, Web Push
endpoints, link previews if ever added) goes through `packages/integrations/http` `safeFetch` (T4.3-16): `https`
only; DNS resolved once and the connection pinned to that IP; private, loopback, link-local, CGNAT, ULA and cloud
metadata ranges and Compose service names rejected; re-checked on every redirect, ≤ 3 redirects; connect/read
timeouts; response size cap. Fixed vendor APIs (OpenRouter, WhatsApp Cloud API, Google/Microsoft) use their own
clients with a host allow-list.

### 9.6 Data subjects, processors and erasure

Dawwen stores the owner's data **and third parties' personal data** (staff, clients, suppliers, family: names,
phones, WhatsApp messages, meeting voices, facts in `memory_facts`), including sensitive categories (health and
religious practice in `memory_facts`, habits F7.3, `religious_prefs`). Egypt's Personal Data Protection Law
No. 151/2020 and its executive regulations are the baseline: applicability to a self-hosted single-owner tool,
cross-border transfer licensing (EU VPS, US AI processors), data-subject rights and any registration duty are all
**(verify)** in spike **T0.10-10** (M3, before M4). The lawful-basis and consent posture is owner decision
**O-R03** (05-roadmap) — **Open question pending**; this section defines the mechanisms so either answer can be
implemented. 01-product's Compliance NFR and the 05-roadmap M4 entry refer to this section (01/05 owners: replace
"§9.5, pending" with "§9.6").

**(a) Processor register** (`docs/privacy/processors.md`, T0.10-12; published in summary on the privacy page and
reviewed at every release that adds an integration):

| Processor (class) | Data categories sent | Region | Retention / training terms | Gate |
|---|---|---|---|---|
| OpenRouter (router) | prompts and completions: transcripts, item text, people names, external content; audio for OpenRouter STT/TTS models | US (verify) | per OpenRouter policy; prompt logging off (verify); `data_collection: "deny"` routing (verify) | always (D-005) |
| Upstream model providers reached via OpenRouter (per task in 03-ai registry) | same as above, per task | per provider (verify per default model) | per provider; only providers that do not train on prompts; ZDR where `has_zdr` (03-ai) | `ai_task_config.provider_prefs` |
| Dedicated STT/TTS vendors (03-ai §3, e.g. ElevenLabs, Azure, Soniox if enabled) | audio, transcripts, TTS text | per vendor (verify) | per vendor contract (verify no-training options) | off until the owner enables the provider (F0.9) |
| Meta — WhatsApp Cloud API | message text and media to/from staff/clients, phone numbers, templates | global (verify) | Meta terms | E9 enabled |
| Email provider (O-A03) | magic links, digests; inbound forwarded emails (F1.7) | per vendor (verify) | per vendor | always (magic link) |
| Push: Expo Push Service → APNs (Apple) / FCM (Google) | push payloads (minimal by default, O-A05), device tokens | US | per vendor | push enabled |
| Client crash reporter (O-E0-08) | scrubbed stack traces, device model, app version (no content, F0.8 scrubbing) | per vendor (verify) | per vendor | O-E0-08 |
| Calendar providers (Google, Microsoft, CalDAV) | event data the owner writes back (F4.6) | per provider | per provider | owner connects an account |
| VPS provider (O-A07) | everything at rest (LUKS-encrypted volumes) | EU (rec.) | contract | always |
| Off-site backup / replica bucket provider (O-A02) | pgBackRest repo (encrypted), object replica (client-side encrypted, §8.2) | per provider | ciphertext only | always |

**(b) Data-category map** (`docs/privacy/data-map.md`, T0.10-12; generated from the registry, §9.4): per table,
the data subject (`owner` / `third_party` / `mixed`), categories (identity, contact, communications content, voice,
location, health, religious practice, behavioural), sensitive flag, retention row (§9.4.1), export inclusion and
erasure path. Third-party-bearing tables: `people`, `person_workspaces`, `item_people`, `entity_aliases`,
`memory_facts`, `whatsapp_contacts`, `whatsapp_messages`, `email_messages`, `meetings` (`speaker_map`, audio of
other speakers), `meeting_people`, `delegations` (`last_reply`), `calendar_events` (attendees, descriptions),
`captures`/`transcripts` with external parts, `embeddings` of those, eval samples. CI fails if a registry table has
no data-map entry.

**(c) Third-party erasure — `person.erase {person_id, scrub_mentions: bool}`** (server command, `external`-tier
confirmation with a preview of counts, not undoable; T0.10-13, M3):
1. Deletes the `people` row, `person_workspaces`, `item_people`, `meeting_people`, the person's `entity_aliases`,
   `memory_facts` (subject or source), their `embeddings`, and `whatsapp_contacts` rows linked by `person_id` or
   by the person's `e164`/`wa_id`.
2. Deletes inbound `whatsapp_messages` from the person's number (text, raw, media objects in all versions and the
   replica, §8.2) and the captures/transcripts created **only** from those messages; captures with an owner part keep
   the owner part and lose the external parts.
3. Removes the person from `meetings.speaker_map` (entry becomes `{person_id:null, erased:true}`) and nulls
   `delegations.last_reply.snippet` for their delegations; outbound messages to them keep ids/status only.
4. Removes the person's attendee entries from `calendar_events` where stored.
5. Item text: mentions of the person's name in `items.title/body` are **kept by default** (owner's own notes); with
   `scrub_mentions=true` they are replaced by "[محذوف]"/"[removed]" through normal item updates.
6. Purges eval samples whose manifest lists the person (§9.4.1) and runs cross-copy rule (a) (audit redaction, tool
   call scrub, notification text).
7. Writes one content-free completion record: `security_events` kind `person.erased`, `detail` =
   `{request_ref, counts_by_table}` (no name, no number).
Handling a **third-party request** (a staff member asks to be forgotten): the owner runs `person.erase` from the
person page; the help page (T0.10-09) documents the procedure and the response time the owner commits to
(pending O-R03). F3.6's "Person deleted → facts deleted; items keep a text mention" is the soft `people` delete;
erasure is this command (E3/E4 owners: link it from F3.6/F4.4).

**(d) Export of a data subject's data** (if O-R03 requires access requests): `person.export {person_id}` reuses
the export job filtered to the tables in (b); scheduled only if T0.10-10 shows the duty applies.

Tasks proposed to the E0 owner (F0.10): **T0.10-12** processor register + data-category map + registry
data-subject fields and CI check (S, M3, depends on T0.5-17, T0.10-10); **T0.10-13** `person.erase` command,
UI on the person page, canary-scanner coverage (M, M3, depends on T0.10-01, T0.10-12). Both before M4 (WhatsApp
and meeting recordings at scale). Already registered in 04-features: `T0.10-10` (PDPL spike, M3) and `T0.10-11`
(import id remap, M7); F0.10 import text must say "remapped through T0.10-11", not "preserving ids".

### 9.7 Desktop shell (Tauri v2)

The desktop app holds the full synced database and the refresh token, so the webview gets least privilege
(T1.8-09, proposed to the E1 owner, M5):
- **Capabilities per window:** capability files in `apps/desktop/src-tauri/capabilities/`; the main window gets
  only the plugins it uses (notification, deep-link, global-shortcut, autostart, updater, keychain/secure storage,
  window); the quick-capture window gets capture commands only (record, save capture, close). **No shell plugin**;
  the opener plugin (if used) is restricted to `https:`/`mailto:` URLs. CI check: capability and permission files
  contain no wildcard permissions and no plugin outside an allow-list.
- **File system scope** = the app data directory only (SQLite, OPFS fallback, audio queue); no user-home access.
- **CSP** identical to Caddy's web CSP (one source in `infra/caddy/csp.json`, injected into `tauri.conf.json` at
  build), `connect-src` limited to `api.`, `sync.`, `s3.` hosts.
- **No remote navigation:** the webview never navigates off the bundled origin (navigation handler rejects other
  origins); OAuth, magic links and external links open in the system browser (§4.2).
- **Deep links** (`dawwen://auth/callback`, `dawwen://capture/...`, `dawwen://oauth/calendar`) are parsed by a zod
  schema in `core`; unknown paths or parameters are dropped; `auth/callback` requires the PKCE `state` the app
  issued; `capture` links can only open the recorder, never auto-submit content.
- **Updater:** the update signature public key is compiled into the binary; updates are fetched over HTTPS only.
- **Secrets:** refresh token in the OS keychain (§4.2); never in `localStorage`.

---

## 10. Architecture decisions (ADR summary)

| ID | Decision | Why | Alternatives rejected |
|---|---|---|---|
| ADR-01 | One UI codebase (`apps/mobile`, Expo Router) for iOS/Android/web; desktop = Tauri v2 loading its static web export | D-003; no duplicated screens | Separate React web app (two UIs to maintain) |
| ADR-02 | `packages/core` holds all domain commands and is executed on both client (SQLite) and server (Drizzle) via a `Repo` interface | Offline writes need the same rules as server writes; agent tools = UI actions | Server-only logic (breaks offline), duplicated logic |
| ADR-03 | PowerSync Open Edition, self-hosted, writes via our API | Only mature offline-write option on all Expo targets keeping Postgres + our API authoritative | Zero (no offline writes), Triplit (non-Postgres model), Electric+TanStack DB (runner-up, fallback), custom (cost) |
| ADR-04 | Hono + zod-openapi + Hono RPC client; SSE for streaming | Types end to end and an OpenAPI doc; SSE works through Caddy and on RN via `expo/fetch` | tRPC (no OpenAPI, adapter overhead), WebSockets (stateful, unnecessary) |
| ADR-05 | pg-boss job queue | No Redis; transactional enqueue; PITR covers jobs | BullMQ (+Redis service, separate durability) |
| ADR-06 | Tenant-scoped identity (`users.tenant_id`) + RLS on every table + composite tenant FKs | D-002 literal; defense in depth | Global users table (exception to D-002), app-level filtering only |
| ADR-07 | UUIDv7 client-generated ids (UUIDv5 for natural keys), soft deletes, field-level LWW via update commands, `item_field_locks`, per-table merge policy registry | Deterministic offline conflict resolution; human edits beat AI | CRDT everywhere (complexity), server-generated ids (offline inserts impossible), `user_locked_fields` array (loses concurrent locks) |
| ADR-08 | Audio outside the sync engine; presigned S3 (multipart for large files), local file kept until processed | Bucket bloat; resumable; principle 2 | Blobs in SQLite/sync, uploads through the API process |
| ADR-09 | Agent loop server-side; tools = `core` commands + risk level; every change logged as an undoable action group | One audit/undo model for UI, agent, pipeline, WhatsApp | Client-side agent (keys on device, no offline benefit) |
| ADR-10 | Pipeline stages as versioned, idempotent jobs; deterministic date resolution in code, LLM only marks spans | Re-runnable on model change; testable Egyptian date logic | Single monolithic LLM call |
| ADR-11 | AI defaults in code, tenant overrides in `ai_task_config` | No global DB singleton (D-002); defaults reviewed in PRs | Global config table |
| ADR-12 | Secrets only on the VPS / GitHub environments; envelope encryption for per-tenant secrets; no encrypted secrets in the repo | D-006 public repo | SOPS-encrypted files in repo |
| ADR-13 | Unofficial WhatsApp bridge as a separate optional container with an internal HTTP contract | Isolates ToS risk and crashes; off by default (D-008) | In-process adapter |
| ADR-14 | Prayer times and Hijri dates computed offline in `core` | Works offline; used by the date resolver | Prayer-time web API |
| ADR-15 | Clients upload **`core` commands** (via an upload-only `client_commands` table), not row CRUD; the server re-executes them against Postgres with savepoint-per-command, dependent-rejection cascade, server-derived audit log and recomputed undo inverses (§3.4) | Multi-row invariants are evaluated on current server state; no hand-written column allow-lists; clients cannot forge actor/source/inverse | CRUD upload + post-batch invariant/compensation pass (order-dependent results, server fabricates rows, trusts client audit rows) |
| ADR-16 | Reference data (model catalog, curated holidays) stored under the system tenant with RLS variant `system_readable`; infrastructure schemas exempted only through a reviewed registry | Keeps D-002 literal (every product table has `tenant_id`) while avoiding per-tenant copies of public data | Global table without `tenant_id` (breaks D-002 and `db:lint`); per-tenant copies (N× catalog sync); JSON cache file (two processes, no SQL joins for the Settings picker) |

## 10.1 Spikes

Each spike is time-boxed (S/M), produces a short note in `docs/spikes/SPIKE-xx.md` (question, method, numbers,
decision, follow-up tasks; same location as 05-roadmap) and a go/no-go. `research/` holds only external snapshots. Suggested feature mapping in
brackets for the epic owners.

| ID | Spike | Size | Answers | Feeds |
|---|---|---|---|---|
| SPIKE-01 | PowerSync end to end: Expo iOS/Android, Expo web (OPFS/IndexedDB), Tauri on macOS WKWebView, Windows WebView2, Linux WebKitGTK; offline command → `client_commands` upload-only table → server re-execution → write checkpoint replaces optimistic rows (ADR-15); per-transaction upload, id remap, rejection cascade; conflict cases from §3.4; SQLCipher on native; 50k-row initial sync time | M | ADR-03 go/no-go; web/Tauri maturity (beta/alpha) | F0.5 |
| SPIKE-02 | PowerSync self-host: Postgres bucket storage, sync-stream config for tenant/user, JWKS auth, re-sync after storage loss, licence text review | S | Ops model; config keys | F0.5, F0.6 |
| SPIKE-03 | Better Auth with tenant-scoped users, passkeys on iOS/Android/web, magic link, OAuth in system browser + deep link for Tauri | M | Auth library go/no-go | F0.4 |
| SPIKE-04 | Agent loop: AI SDK + OpenRouter provider (tool calls, streaming, usage/cost fields) vs direct client; `expo/fetch` SSE on iOS/Android | S | Runtime library; streaming on native | F3.1, F0.8 |
| SPIKE-05 | Background audio upload: iOS background URLSession via expo-file-system, Android WorkManager via expo-background-task, OPFS persistence on web/Tauri, crash-safe recording; iOS file-protection class `completeUntilFirstUserAuthentication` on the capture directory from Expo; audio-first `/uploaded` manifest ordering | M | Upload reliability | F1.1, F1.2 |
| SPIKE-06 | pg-boss latency (poll 0.5 s vs NOTIFY), transactional `send`, throughput on target VPS size; full 60 s voice note → filed timing | S | p50/p95 NFR feasibility, VPS size | F2.x, F0.6 |
| SPIKE-07 | Object storage: Garage vs MinIO (current licence/distribution) vs external S3; presigned multipart + SHA-256 checksums + SSE support; S3 versioning + noncurrent-version lifecycle support; version-aware delete; delete-propagating, client-side-encrypted replication to the off-site bucket (e.g. rclone `sync` + `crypt`) and its restore path (§8.2) | S | O-A01 inputs; §9.4.1 deletion reach | F0.6 |
| SPIKE-08 | Arabic search: normalization function, `arabic` text-search config (verify availability), trigram on Franco, hybrid with pgvector; quality on 200 real queries | S | Search design | F3.5 |
| SPIKE-09 | `adhan` Egyptian method vs official timetable (1 year, Cairo/Alexandria/Aswan); Hermes `Intl` Hijri support | S | Prayer-time accuracy | F5.6, F2.4, F7.2 |
| SPIKE-10 | Expo push (with action buttons), Tauri notifications on 3 OSes, Web Push from an Expo web export service worker | S | Notification matrix | F4.3, F3.7 |
| SPIKE-11 | WhatsApp Cloud API: webhook signature, media download/expiry, template approval flow for Arabic, 24 h window rules | S | E9 feasibility | F9.2 |
| SPIKE-12 | Native extension targets with Expo (iOS widgets + watchOS via config plugin, Android widget) and data sharing (app group) with the sync DB | M | Widget/watch approach | F1.4, F1.5 |
| SPIKE-13 | RLS performance and correctness with Drizzle (`SET LOCAL` per transaction, pool behavior), PowerSync replication role unaffected | S | ADR-06 | F0.4 |

---

## 11. Owner decisions raised by this file

These are proposed for `00-decisions.md` → Open (this file does not edit it). IDs are provisional (`O-A01`…).

| ID | Question | Options | Recommendation | Blocks |
|---|---|---|---|---|
| O-A01 | Where does audio/object storage live? | (a) Self-hosted Garage/MinIO on the VPS + nightly copy to an off-site bucket; (b) external S3-compatible (Cloudflare R2, Backblaze B2, Hetzner Object Storage) as primary; | (a) — audio stays on our server, off-site bucket used only for encrypted backups | F0.6, F1.2 |
| O-A02 | Off-site backup destination (paid) for pgBackRest and object copies | R2 / B2 / Hetzner Storage Box / other | Any S3-compatible bucket in a different provider than the VPS; B2 or R2 for low cost | F0.6 |
| O-A03 | Transactional + inbound email provider (paid) | Postmark (outbound + inbound webhook); Resend outbound + Cloudflare Email Routing inbound; self-hosted mail server | Postmark for both (one vendor, inbound parsing, good deliverability) (verify pricing) | F0.4 magic links, F1.7 |
| O-A04 | Default raw-audio retention after successful processing | Keep forever; delete after 30 days; delete after 7 days | 30 days, configurable per workspace | F0.10, F1.2, §9.4 |
| O-A05 | Push payload privacy | Full content in push (convenient lock-screen text, passes through Expo/Apple/Google); minimal content ("3 new items filed") and fetch on open | Minimal by default, user toggle for full previews | F4.3, F3.7 |
| O-A06 | Accept a source-available (FSL) sync service in an AGPL project's deployment stack | Accept PowerSync Open Edition; require OSI-licensed (Electric + TanStack DB); build custom | Accept PowerSync (separate service, not linked into our code); revisit if SaaS terms conflict | F0.5 |
| O-A07 | VPS provider and region (data residency vs latency from Egypt) | EU (e.g. Hetzner Germany/Finland); Middle East region of a hyperscaler; Egypt-local hosting | EU provider with good Cairo latency; confirm LUKS/rescue-console support | F0.6, §9.1 |
| O-A08 | Staging host (from M5; before M5 there is no staging, §8.5) | (a) a separate low-cost VPS (~4 GB, paid) running staging permanently; (b) the production host with hard cgroup caps (`cpus: 1.0`, `mem_limit: 1.5g`), requiring a re-measured §8.1.1 budget; (c) upgrade the single VPS to 16 GB and run staging capped on it | (a), matching 06-quality §2.7 (isolation of the owner's latency, no shared failure domain) | `T0.6-09` (M5), §8.1.1; not E2E (ephemeral CI stack) |

Owner decisions owned by other files that this file depends on (not re-raised here): **03-ai §10 Q6** (external
action autonomy — §5.3 and §9.3.1 assume "always confirm" until decided), 03-ai §10 Q3 (AI budget cap, §2.11),
03-ai §10 Q7 (debug body logging, `ai_debug_bodies`), O-E5-01 / O-E7-02 (default of the religious master switch,
§2.2), O-E2-02 / O-E2-03 (`week_start`, `day_rollover` defaults, §2.14.2), **O-R03** (data-protection posture, 05-roadmap — lawful basis, consent points and third-party request response time in §9.6), O-E0-08 (crash reporter, §9.6 processor register).
