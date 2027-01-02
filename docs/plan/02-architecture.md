# 02 · Architecture

Binding inputs: D-002 (multi-tenant from day one), D-003 (pnpm + Turborepo, Expo, Tauri), D-004 (self-hosted NestJS/Fastify (D-120) +
Postgres + Drizzle + local-first sync + S3 audio), D-005 (OpenRouter + per-task registry, pluggable STT/TTS),
D-006 (public AGPL repo, no secrets), D-007 (ar/en), D-008 (two WhatsApp adapters), D-009 (the owner's existing
**Coolify** server: one Docker Compose resource, Coolify's proxy for TLS, Coolify-managed env/secrets, deploys
through the Coolify API). Infrastructure and vendors: D-013 (all platforms + full observability in M0), D-014
(domains), D-018 (object storage on the server), D-019 (Backblaze B2 off-site backups), D-020 (Resend out,
Cloudflare Email Routing in), D-021 (PowerSync accepted), D-022 (self-hosted GlitchTip + external uptime check),
D-023 (staging as a separate Coolify project on the same host). Privacy defaults: D-026/D-030 (AI cap, debug
bodies), D-027 (no-training / ZDR), D-033 (external sends), D-038 (religious features), D-043…D-047 (push, app
lock, retention), D-052/D-053 (people facts, erasure), D-055 (no legal review), D-072/D-073 (command upload, taint
rule). Round 2 (D-075…D-096) is applied where it touches this file: push budget and device fan-out (D-076…D-079),
autonomy suggestion (D-080), external-calendar write opt-in (D-081), non-owner WhatsApp senders and opt-outs
(D-082, D-088), ops AI cap (D-084), volunteer audio (D-085), car mode + app lock (D-087), meeting audio pinning
(D-089), sensitive facts (D-090), staging on demand (D-091), email-in DNS (D-092), macOS signing identity (D-093) and
desktop at-rest fallback (D-094). Round 3 (D-097…D-119) is applied where it touches this file: every-day work week and
Friday week end (D-097, D-098), rituals vs the nudge window (D-099), tablet layouts (D-100), optional address gender
(D-101), sensitive facts and AI (D-102), link-only off-app delivery (D-103), no trust button (D-104), TTS cost rule
(D-105), interim Apple account and native-builds-first (D-107, D-108), new-device restriction (D-109), failed-capture
retention (D-110), backup-outage and restore-drill rules (D-111, D-112) and the engineering defaults D-113…D-119. This file makes the engineering decisions those leave open (ADRs in §10) and lists the owner decisions it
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
│  ├─ api/               NestJS on Fastify (D-120): REST, auth, sync upload, agent (SSE), webhooks
│  ├─ worker/            NestJS standalone context (no public HTTP) + pg-boss consumers: AI pipeline, scheduler, notifications, integrations, retention
│  ├─ sandbox/           No-network, no-secret media sandbox: ffmpeg normalize/VAD, image re-encode, MIME parse
│  │                     (file-spool protocol with the worker, §8.1.2). Imports only `core` and `config`.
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
│  ├─ api-client/        Typed client generated from the API's OpenAPI doc (CI drift check) + SSE parser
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
│  ├─ compose/           docker-compose.yml = the Coolify resource (prod and staging use the same file with
│  │                     different Coolify env), compose.dev.yml for local dev
│  ├─ web/               static web server config for the `web` service (headers, `csp.json`, `/.well-known/*`);
│  │                     TLS and routing are Coolify's proxy, not ours (§8.1)
│  ├─ coolify/           README + `env.schema` listing every env var name per service (names only, never
│  │                     values), deploy script calling the Coolify API (§8.5)
│  ├─ email-worker/      Cloudflare Email Routing Worker (inbound mail → signed webhook, §4.4; D-020)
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
| `apps/sandbox` | Decoding attacker-controlled files (audio, images, MIME) with hard time/size limits, in a container with no network, no secrets and no DB access (§8.1.2) | Touch the network, Postgres, object store or env secrets |
| `apps/whatsapp-bridge` | Holding the unofficial WhatsApp session; translating to the `WhatsAppAdapter` wire protocol over internal HTTP | Touch Postgres directly |
| `packages/core` | The single definition of domain rules, used on client and server | I/O, `Date.now()` (clock is injected), env access |

### Dependency rules

Written once in `packages/config/boundaries/policy.js` and enforced twice: the ESLint rule `dawwen/boundaries` checks
every import and names the broken rule, and a dependency-cruiser check (`pnpm check:graph`) finds cycles and server code
that client code reaches through other modules. (`import/no-restricted-paths` is not used: `eslint-plugin-import` does
not support ESLint 10, and a path rule cannot see an import that does not resolve.)

1. `core` → only `zod`, date/temporal libs, `adhan` (§7), `libphonenumber-js` (phone parsing, F4.4 T4.4-02). Everything
   may depend on `core`.
2. `i18n` → `core` types. `ui` → `i18n`, `core` (types only).
3. **Server-only** packages (`db`, `ai`, `pipeline`, `integrations`, `notify`, `storage`) carry `"dawwen": {"serverOnly": true}`
   in `package.json`; the lint rule forbids importing them from `apps/mobile`, `apps/desktop`, `ui`, `sync/client`.
4. `agent-tools` → `core`, `db` (server executor) — exposes a client-safe entry `agent-tools/schema` (tool names,
   zod inputs, risk levels) so the UI can render confirmations and previews without server code.
5. `sync` has two entry points: `sync/client` (mobile/desktop) and `sync/server` (api). Only `sync/server` may import `db`.
   Packages with a client-safe entry list it as `"dawwen": {"clientEntries": ["client"]}` (`sync`) or `["schema"]`
   (`agent-tools`); everything else in them counts as server-only for rule 3.
6. Apps never import other apps. No cycles (dependency-cruiser `no-circular`).

### Layout classes (D-100: phones, tablets, desktop, web)

Platform scope is iOS (iPhone **and iPad**), Android (phones **and tablets**), web and desktop (D-013, D-100). There is
still one UI codebase (ADR-01); tablets are an **adaptive layout of the same screens**, not a separate app. Layout is
chosen from the **live window size class**, never from the device type, so iPad Split View / Slide Over, Android
multi-window and foldables, a resized desktop window and a narrow browser all use the same rules:

| Class | Width (dp/CSS px, `packages/ui` `useWindowClass()`; breakpoints are engineering defaults) | Navigation | Content |
|---|---|---|---|
| `compact` | < 600 | Bottom tabs: Today · Inbox · Workspaces · دوّن · أنا (D-063) | One pane; push navigation |
| `medium` | 600–1023 | Navigation rail (same five destinations, RTL-mirrored) | Two panes where a list has a detail (Inbox → item, Workspaces → project, دوّن chat + sources); one pane otherwise |
| `expanded` | ≥ 1024 | Persistent sidebar | Two panes everywhere a list has a detail; Today uses its wide multi-column composition (F4.7) |

Rules: (1) screens are built from `packages/ui` `ListDetail`/`Pane` primitives that collapse to a single pane in
`compact`; a screen never reads `Platform.isPad` or the device model. (2) Selection state (selected item/project)
lives in the route, so rotating, resizing, or entering Split View keeps the selection and never loses an unsaved
draft or an in-progress recording. (3) Navigation placement, pane order and every pane's mirroring follow the locale
direction (D-007): in Arabic the list is on the right and the detail on the left. (4) The record button, capture
quick actions and the lock-screen capture path (D-067) behave identically in every class. (5) Both iPad orientations
and Android landscape are supported; `apps/mobile` declares `UIRequiresFullScreen` false and iPad multitasking
support, and the Android manifest does not lock orientation (`docs/spikes/SPIKE-16.md`). (6) Tablet
widgets, the watch and Wear OS companions are unchanged. Tests (06-quality owns the matrix): Maestro/Detox runs on an
iPad simulator and an Android tablet emulator at both orientations for the capture, Inbox review, item edit and agent
chat flows; Playwright runs web at one width per class; visual-regression snapshots per class and per direction
(ar RTL / en LTR) for the five tab roots; a resize test keeps selection and drafts. The owner's reference devices are
phones (D-017), so the tablet legs run on simulators/emulators and are not physical-device gated.

---

## 2. Data model (Postgres 17 + pgvector + pg_trgm)

### 2.1 Conventions (apply to every table unless stated)

| Column / rule | Definition |
|---|---|
| `id` | `uuid` PK, **UUIDv7 generated by the client** (offline inserts never collide; time-sortable). Exception: tables with a natural key use a **deterministic UUIDv5** of `(tenant_id, table, natural key)` so a client and the server that create "the same" row produce the same id (merge policy, §3.4 rule 11): `deterministicId()` in `core/ids.ts`, with the tenant as namespace and the JSON array `[table, ...key]` as name. |
| `tenant_id` | `uuid NOT NULL REFERENCES tenants(id)`; first column of every composite index; RLS key (§9). `tenants.id` is its own tenant id. **Every product table has it** (D-002), including reference data (below). The only objects without it are infrastructure schemas listed in the lint exemption registry (§2.1.1). |
| Reference data | Public, non-user data shared by all tenants (OpenRouter model catalog, curated Egyptian holidays) is stored with `tenant_id` = the reserved **system tenant** (`00000000-…-0000`, §2.2). RLS variant `system_readable`: `dawwen_app` may SELECT rows where `tenant_id IN (current tenant, system tenant)`; INSERT/UPDATE/DELETE of system-tenant rows only by `dawwen_ops` (catalog job, curated-holiday refresh) and `dawwen_owner` (migration-time seeds), §9.2; a restrictive policy `system_write` refuses `dawwen_app` a system-tenant row in any scope, so a table whose own rows the application writes (`calendar_overrides`) stays safe. Devices get the system-tenant rows of a synced table in the shared `reference` stream (§2.13). A tenant may add its own rows (e.g. a company holiday) under its own `tenant_id`. |
| `workspace_id` | `uuid NOT NULL` on all business-owned objects; nullable only where noted ("portfolio-wide"). |
| Owner `user_id` | Every table in the sync `user` bucket (§2.13) has `user_id uuid NOT NULL`, composite FK `(tenant_id, user_id)` → `users`. On child tables that would otherwise reach the user only through a parent (`transcripts`, `extraction_items`, `extraction_reviews`, `capture_requests`, `plan_entries`, `habit_logs`, `agent_messages`, `agent_tool_calls`, `action_groups`, `action_log`, `calendars`, `calendar_links`, `calendar_events`) it is a **denormalized owner column**: server-owned, copied from the parent (or the session) by the `core` command that inserts the row, immutable afterwards (command guard + a `BEFORE UPDATE` trigger that rejects changes). A PowerSync filter that joins to a parent row makes one bucket per parent, with a limit of 1 000 per device (SPIKE-02), so the column is what the stream and the SaaS-later per-user RLS check filter on. The registry records the choice per table (`owner: 'user_id' \| 'tenant'`). |
| `in_window` | `boolean NOT NULL DEFAULT true` on every table whose sync scope (§2.13) is time-bounded. **Server-maintained**: computed by `core/sync/window.ts` (pure, clock injected) in the command that writes the row, and re-evaluated nightly by the `sync.window_sweep` job (§3.3). Sync streams filter on `in_window = true`, never on `now()`. The `updated_at` trigger does not fire when `in_window` is the only changed column. |
| `created_at`, `updated_at` | `timestamptz NOT NULL DEFAULT now()`; `updated_at` set by trigger, server time is authoritative. |
| `deleted_at` | `timestamptz NULL` soft-delete tombstone on synced tables; purged after 30 days by `retention.purge` job. |
| `created_by` | `jsonb` actor `{kind: 'user'\|'agent'\|'pipeline'\|'system'\|'external', user_id?, device_id?, ref?}` on synced, user-visible tables. **Always set by the server**: for client-uploaded commands it is forced to `{kind:'user', user_id, device_id}` from the session; client-supplied values are ignored (§3.4 rule 13). |
| Time | All instants `timestamptz` (UTC). Calendar dates `date` + the user's IANA zone (default `Africa/Cairo`). Never fixed offsets (Egypt observes DST again since 2023). |
| Enums | Postgres enums mirrored as zod enums in `core`; new values via migration only. |
| Ordering | `sort_key text` fractional index (no renumbering on reorder → no sync conflicts). |
| Text search | `search_norm tsvector` with three keys per word: folded word (weight A), light stem (B) and sound key (C), plus `pg_trgm` GIN on the folded title (`title_norm`). An ordinary column that the `Repo` writes with `core/text/searchKeys` (built on `normalizeArabic`); there is no version of the rules in SQL (SPIKE-08). A new version of the rules (`SEARCH_KEYS_VERSION`, also `local_search.normalizer_version`) rewrites the column in the background. The column trails the commit: in the command's transaction the `Repo` only marks the items it touched (`search_dirty`); after the commit, before the request returns, each one is rewritten in its own short transaction (lock the item, read the committed texts, write, drop its marks), so the index never takes a lock out of the order tag → item → link. A request rewrites at most 50 items of its own commit (`MAX_REFRESH`), so for most writes the column trails by milliseconds; every commit in the tenant also rewrites the 10 oldest marks left before it (`SWEEP`). The rest (a rename of a tag or person on more items, a rewrite that failed, marks a crash left) wait for the worker's `search.dirty_sweep` (scheduled every minute, pg-boss policy `stately`, so one run at a time): `dawwen_ops` reads which tenants have marks (policy `jobs`, ids and times only), then `dawwen_app` rewrites them, oldest mark first, one item per transaction with a 2 s `lock_timeout`. A run rewrites up to 6,000 items, shared evenly among the n tenants with marks (at least 50 and at most 500 each; a share a tenant does not need goes to the others), stops between items after 240 s and leaves a tenant after 5 lock timeouts in a row. It serves first the tenants it served longest ago (`search_sweeps`, below), then the oldest mark, so with more than 120 tenants with marks each is still served at least every ⌈n / 120⌉ runs, whichever worker runs the sweep and across restarts. **Worst case, in runs:** a mark with k marks before it in its tenant is rewritten within about 1 + ⌈k / s⌉ runs, s = min(500, 6,000 / n), even if no tenant sends another request (one tenant renaming a tag on 5,000 items: about 11 runs; 20 tenants doing so at once: about 18; 30: about 26). Runs follow each other every max(60 s, the run's time), and a run of 6,000 rewrites takes 6,000 × the time of one rewrite, at most 240 s. Later commits only shorten this; an item a long transaction holds is tried again on the next run. The `SearchIndexBehind` alert fires when the oldest mark is older than 30 minutes for 10 minutes. A healthy sweep stays under that while a run takes at most about a minute (a rewrite of about 10 ms or less) and the backlog is at most about 30 tenants × 5,000 marks; a slower database or a larger backlog makes it fire. |
| Naming | snake_case, plural tables, `<thing>_id` FKs, all FKs include `tenant_id` in a composite FK `(tenant_id, x_id)` so cross-tenant references are impossible. One name per concept: the naming resolutions in §2.14.1 are binding for every plan file. |
| Registry | Every table has one entry in `packages/db/src/registry.ts`: sync direction, bucket, owner column and window rule (§2.13), merge policy (§3.4 rule 11), RLS variant (`tenant` default / `system_readable` / `auth_lookup`; plus a `routing_lookup` key list where a pre-tenant lookup is allowed, §2.1.1), retention row and content columns with their knob (§9.4), workspace scope (§9.4), data-subject class (§9.6), free-text taint fields (§9.3 rule 2a; with the first table that has them). Codegen reads it; a table without an entry, and a text or JSON column that is neither content nor structural, fail CI. |

#### 2.1.1 `db:lint` exemption registry

`db:lint` fails on any table without `tenant_id` + RLS policy unless it is listed in
`packages/db/src/lint/exemptions.ts`. Each entry has a reason and a reviewer; the file is in CODEOWNERS (owner review
required), and an entry may never cover a table that stores user content.

| Object | Why exempt | Compensating control |
|---|---|---|
| `pgboss.*` (pg-boss schema, ADR-05) | Third-party schema; cannot carry RLS | Schema owned by `dawwen_owner` and created/migrated only by the `migrate` service (api/worker start pg-boss with its schema migration disabled (verify option name for the pinned version)). `dawwen_app` gets `USAGE` on the schema and only the DML/EXECUTE grants pg-boss's runtime operations need (send inside the domain transaction, fetch, complete, fail, maintenance), never DDL; exact grant list per §9.2, verified against the pinned pg-boss version in SPIKE-06. Job payloads carry ids only (`tenant_id` mandatory, no transcript/message text; a `packages/observability` payload lint rejects text fields); the worker sets the tenant from the payload (§9.2). |
| `drizzle.__drizzle_migrations` | Migration bookkeeping, no user data | Writable only by `dawwen_owner` (the `migrate` service). |
| `ops.erasure_log` (**erasure ledger**, E0 F0.10, T0.10-19): `id` (UUIDv7), `tenant_id` (plain uuid, **no FK**, so it survives the tenant), `entity_type`, `entity_id`, `kind` (`retention_purge`/`item_purge`/`person_erase`/`workspace_delete`/`tenant_delete`; `item_purge` = the 30-day Recently-deleted purge of items, projects, people and captures, and items removed by a `full` person purge; `retention_purge` = audio/raw-copy expiry), `erased_at`, `reason` (code only, e.g. `audio_days`, `owner_request`, `soft_delete_30d`) | Must survive the erasure it records (including the tenant's own deletion) and be replayable after any restore (D-046, D-053); holds no user content (no names, text, keys or numbers) | Separate schema `ops`; `INSERT`/`SELECT` only by `dawwen_ops` (no `UPDATE`/`DELETE` grant to anyone but `dawwen_owner`); no grant to `dawwen_app`; **never removed by `deletion.execute`**; every insert is also appended to the off-database ledger copy in B2 (§8.2); read by `ops:erasure-replay` before the API opens after any restore (§8.2). Retention: kept while any backup that predates the row can still be restored (≥ the 6-month monthly-full window, §8.2), then pruned by `dawwen_owner` migration-time maintenance only. Replaces the earlier `ops.deleted_tenants` (whole-tenant only). |
| PowerSync storage database `powersync_storage` | Separate database owned by the PowerSync service; rebuildable (§8.2) | Not reachable by `dawwen_app`; deleted/re-synced on tenant deletion (§9.4); dropped and rebuilt after any restore (§8.2). |

Not exempt, but with a non-default RLS variant: auth tables (`users`, `auth_*`) carry `tenant_id` (tenant-scoped
identity, ADR-06) and use variant `auth_lookup`: the auth module's role `dawwen_auth` may SELECT across tenants
**only** by `email`/`credential_id`/`provider_subject` lookups needed before a tenant is known (magic link, passkey,
OAuth); every other access is tenant-scoped. Reference data uses `system_readable` (above).

**Routing lookups (pre-tenant resolution, no BYPASSRLS).** Webhooks, refresh and capture credentials must find a
tenant from a key before any `withTenant()` scope exists. They never open an ad-hoc privileged connection; they call
one `SECURITY DEFINER` function per key, owned by the `NOLOGIN` role `dawwen_routing` (§9.2), which has column-level
`SELECT` on only the key, `id` and `tenant_id` of the listed table through an RLS policy `TO dawwen_routing`.
Each function takes the key, returns at most one `(tenant_id, id)` row (plus the minimum ids named below) and
nothing else; `EXECUTE` is granted only to the roles listed. After resolution the caller opens `withTenant()` and
reads everything else under normal RLS.

| Function | Key → result | Callers (`EXECUTE`) | Used by |
|---|---|---|---|
| `resolve_wa_channel(channel_id uuid)` | `whatsapp_channels.id` → `tenant_id`, `id` | `dawwen_app` | WhatsApp webhook `/v1/webhooks/whatsapp/:channelId` (§4.4) |
| `resolve_email_inbox(address citext)` | `email_inboxes.address` → `tenant_id`, `id` | `dawwen_app` | Email-in webhook (§4.4, F1.7) |
| `resolve_calendar_channel(channel_id text)` | `calendars.push_channel_id` → `tenant_id`, `id` (token checked after resolution against `push_token_hash`) | `dawwen_app` | Calendar push (§4.4, F4.6) |
| `resolve_refresh(token_hash bytea)` | `auth_sessions.refresh_token_hash` → `tenant_id`, `id` | `dawwen_auth` | `POST /v1/auth/refresh`, logout (§4.2) |
| `resolve_capture_credential(hash bytea)` | `devices.credential_hash` / `credential_prev_hash` → `tenant_id`, `id`, `matched` (`current`/`prev`) | `dawwen_app` | Capture-credential routes (§4.2) |

The registry lists each table's `routing_lookup` keys; `db:lint` fails if a function exists without a registry
entry, if a function returns columns beyond the allowed set, or if application code queries these tables outside
`withTenant()` other than through these functions. Every function is in the cross-tenant fuzz suite (T0.4-11: a key
from tenant A never yields tenant B; unknown keys return no row and the route answers exactly as for a wrong signature, with no error detail).
New keys are added only through §2.14.4.

### 2.2 Tenancy, identity, devices

| Table | Key columns | Notes |
|---|---|---|
| `tenants` | id, name, plan (`'self'` only now), default_locale, default_timezone (`Africa/Cairo`), status (`active`/`deleting`), synthetic bool (default false) | One row at launch. `synthetic=true` = generated data only (demo, latency probes, fixture recording; 06-quality §2.2): excluded from usage/cost/budget rollups and dashboards of the `ai` and `whatsapp` scopes, required by the `fixtures:record` guard (T0.4-14). Its AI spend is counted only against the owner tenant's `ops` budget (§2.11, D-084). |
| `users` | id, tenant_id, email (citext), phone_e164, display_name, locale (`ar`/`en`), timezone, role (`owner`/`member`), status (`active`/`disabled`) | **Tenant-scoped identity** (Slack model): the same email in two tenants = two rows. Keeps D-002 literal. Unique `(tenant_id, email)`. |
| `auth_sessions` | id, tenant_id, user_id, device_id, refresh_token_hash, expires_at, last_seen_at, ip_hash, user_agent, revoked_at | One per device login. |
| `auth_passkeys` | id, tenant_id, user_id, credential_id, public_key, counter, transports, name, last_used_at | WebAuthn credentials. |
| `auth_challenges` | id, tenant_id, user_id NULL, device_id NULL, ceremony (`register`/`sign_in`/`step_up`), challenge_hash (SHA-256, unique), expires_at (5 min), consumed_at | WebAuthn challenges (T0.4-05), consumed once, before the answer is checked. `register` and `step_up` are bound to the session's user and device; `sign_in` rows belong to the system tenant with no user or device (CHECK). Server-only; retention 1 day after `expires_at`. |
| `auth_identities` | id, tenant_id, user_id, provider (`google`/`apple`/`microsoft`), provider_subject, email | OAuth links. |
| `auth_verifications` | id, tenant_id, user_id NULL (NULL iff `purpose='magic_link'`; the other purposes start from a signed-in user), email, token_hash, code_hash (6-digit code, hashed), request_nonce_hash (binds the code to the requesting browser or device, E0 F0.4), attempts smallint (default 0; consume fails after 5), purpose (`magic_link`/`email_change`/`step_up`), expires_at (15 min), consumed_at | `purpose` also has `step_up` (6-digit code for §4.2 step-up on web/desktop; bound to the session's `user_id`, never pre-tenant). Magic links are issued **before** a tenant is known; row stores the resolved `tenant_id` once the email maps to exactly one user, else the user picks a tenant on the landing screen. Pre-resolution rows use the reserved **system tenant** `00000000-…-0000` (only non-user tenant; holds no user data). |
| `devices` | id, tenant_id, user_id, platform (`ios`/`android`/`web`/`macos`/`windows`/`linux`/`watchos`/`wearos`), form_factor (`phone`/`tablet`/`desktop`/`watch`/`web`; reported by the client from the OS idiom (iPad vs iPhone, Android smallest-width ≥ 600 dp = tablet), used for diagnostics and the tablet test matrix only: the layout itself follows the live window size class (§1 Layout classes), never this column, D-100), restricted_until timestamptz NULL (D-109 new-device restriction, set at sign-in by an email-only method while another `full` device exists, cleared by a passkey/approval or on expiry; §4.2), app_version, push_provider (`expo`/`webpush`/`none`), push_token, webpush_subscription jsonb, locale, last_seen_at, disabled_at, scope (`full`/`capture`/`probe`, default `full`), capture_kind NULL (`watch`/`share`; set iff `scope='capture'`), credential_hash bytea NULL, credential_prev_hash bytea NULL, credential_expires_at NULL, credential_rotated_at NULL, paired_from_device_id NULL | Notification targets + session binding. `scope='capture'` rows are capture credentials for non-sync clients (watch direct upload, iOS share extension); they hold no `auth_sessions` row and no refresh token. Rules: §4.2 "Capture credentials". `scope='probe'` rows are the machine credential of CI smoke tests and the latency probe (06-quality §2.7.1, T0.4-16): allowed only when the row's tenant has `tenants.synthetic=true` (CHECK-backed trigger), bound to the synthetic tenant and user, same hashed-token columns as capture credentials; route allow-list and rotation in §4.2 "Probe credential". |
| `user_settings` | id (UUIDv5 of tenant_id + user_id), tenant_id, user_id (unique pair), scalar columns `locale`, `timezone`, `numerals` (`arab`/`latn`, default `latn`, D-062), `theme` (`light`/`dark`/`system`), `location_city` (city name/id), `location_lat`, `location_lng` (the **city centroid**, rounded to 2 decimals, never a raw GPS fix: the device converts coarse location to a city and only the city leaves the device, D-042), `religious_features_enabled` bool NULL (**master switch**, see below; NULL = onboarding question not answered yet, treated as off), `address_gender` (D-101 `male`/`female`/`unset`, stored as `m`/`f`/NULL; NULL = `unset` = neutral phrasing, never seeded for any user including the owner that avoids gendered second-person verbs; **optional (D-101)**: asked **once** in first-run step 1 (the question can be skipped, which leaves NULL), editable any time in Settings → المساعد, never inferred from the name or voice; read by the ICU `select` rule of F0.3 for client and server-rendered text and passed to 03-ai prompts as `address_gender` so Arabic replies avoid gendered second-person forms when unset; included in the account export and removed by account erasure like any `user_settings` field, §9.6), and **typed groups** (one versioned `jsonb` each, `{v, …}`): `time_prefs`, `planning_prefs`, `notify_prefs`, `religious_prefs`, `ai_prefs`, `capture_prefs`, `security_prefs`, `portfolio_prefs`, `shell_prefs`, `feature_flags` | Synced. Group schemas, defaults and field owners: §2.14.2. Not a column bag: every field lives in exactly one group, validated by zod in `core/settings`; writes go through `settings.update {group, patch}` which merges per field (§3.4). |
| `idempotency_keys` | tenant_id, key, route, request_hash, response_status, response_body jsonb, created_at | 24 h TTL; see §4. `response_body` can echo user content, so it is a registry content column with its own retention row (hard delete at 24 h, §9.4.1); rows are excluded from export. |
| `tenant_secrets` | id, tenant_id, kind (`whatsapp_token`/`calendar_oauth`/`openrouter_key` (one row per key: the main key and the D-084 ops key)/`whatsapp_suppression_key`/`smtp`/`speech_key:<provider>` (T0.9-09)/…), ciphertext bytea, dek_wrapped bytea, key_version, created_at, rotated_at | Envelope-encrypted (§9). Never synced, never logged. |
| `security_events` | id, tenant_id, user_id NULL, device_id NULL, kind (enum below), outcome (`success`/`failure`/`blocked`), ip_hash NULL, user_agent NULL, detail jsonb (ids, codes, counts only; never content, tokens or full phone numbers/emails), at | **Security audit trail** (separate from `action_groups`, which records data changes). Server-only, insert-only (no UPDATE/DELETE grant to `dawwen_app`; purge only by `retention.apply` under `dawwen_ops`), RLS variant `tenant`; events raised before a tenant is known (unknown email on magic link) go to the system tenant with `detail` holding only a keyed hash of the email. Retention 1 year (§9.4.1); included in export. `kind` (complete list, new values via §2.14.4): `auth.sign_in`, `auth.sign_in_failed`, `auth.magic_link_verify_failed`, `auth.refresh_reuse_revoked`, `auth.logout`, `auth.passkey_registered`, `auth.passkey_removed`, `auth.oauth_linked`, `auth.oauth_unlinked`, `auth.email_changed`, `auth.step_up_verified`, `auth.step_up_failed` (§4.2 step-up; detail: method, setting key), `auth.signing_key_rotated` (§8.4), `auth.new_device_sign_in` (§4.2 new-device alert; detail: method, platform, whether the alert was sent), `device.revoked`, `device.capture_credential_issued`, `device.capture_credential_revoked`, `device.capture_credential_rejected`, `device.probe_credential_issued`, `device.probe_credential_rotated`, `device.probe_credential_rejected` (06-quality §2.7.1; T0.4-16), `whatsapp.bridge_enabled` (detail: risk-ack version + timestamp; the typed acknowledgement text stays in `whatsapp_channels.health.ack`), `whatsapp.bridge_disabled`, `whatsapp.owner_verified`, `whatsapp.owner_number_changed`, `whatsapp.button_payload_rejected`, `whatsapp.webhook_signature_failed`, `whatsapp.webhook_channel_mismatch`, `whatsapp.capture_mode_changed` (detail: from/to `capture_allowlist_mode`; T9.4-01), `whatsapp.capture_mode_auto_downgraded` (spike guard, F9.4; T9.4-01), `whatsapp.bridge_paired`, `whatsapp.bridge_repaired`, `whatsapp.bridge_kill_switch` (F9.3; T9.3-07), `whatsapp.agent_paused`, `whatsapp.agent_resumed` (F9.6; T9.6-07), `whatsapp.agent_allowlist_changed` (detail: count added/removed and last 2 digits only; F9.6, T9.6-01), `email.suspicious_rejected` (F1.7), `email.inbox_created`, `email.inbox_rotated`, `email.inbox_disabled`, `email.allowed_senders_changed` (detail: counts added/removed, no addresses; T1.7-06), `calendar.account_connected`, `calendar.account_disconnected` (F4.6; T4.6-04), `calendar.write_enabled`, `calendar.write_disabled` (D-081, detail: calendar id only), `meeting.recording_notice_acknowledged` (detail: `notice_version`, D-054; T8.4-07), `settings.ai_config_changed`, `settings.privacy_changed` (retention, push previews, debug bodies), `settings.budget_changed`, `export.requested`, `export.downloaded`, `deletion.requested`, `deletion.cancelled`, `deletion.executed`, `person.erased` (§9.6), `rate_limit.exceeded`. Owner view: Settings → Account & devices → "Security activity" (النشاط الأمني), last 90 days with filters (F0.4, T0.4-09). |
| `security_alerts` | id, tenant_id, rule (row id of `infra/alerts/security.yaml`), kind (`security_events.kind`), device_id NULL, first_event_at, last_event_at, events, repeats, email and push (`alert_delivery`: `pending`/`sent`/`collapsed`/`rate_limited`/`failed`/`no_recipient`/`unavailable`), fired_at | **Security alert class** (06-quality §8.3, F0.8, T0.8-05): one row per alert the worker rule raised; dedupe reads it (same kind and device within 1 h adds to `repeats`). Server-only, ids and counts only; alerts of the system tenant and synthetic tenants are rows of those tenants and go to the operator. Retention 1 year. |
| `security_alert_cursors` | tenant_id (PK), evaluated_until | Where the worker rule stopped reading `security_events` per tenant, so a restart catches up (≤ 24 h). It trails the clock by 2 min, so events whose transaction commits late are still read. Server-only. |
| `search_dirty` | id (PK), tenant_id, item_id, created_at | Items whose `search_norm` waits for its rewrite after the commit (§2.1 *Text search*). No FK and no unique key: a mark outlives a hard delete harmlessly, and two transactions may mark one item. Server-only. |
| `search_sweeps` | tenant_id (PK), swept_at | When `search.dirty_sweep` last served the tenant (§2.1 *Text search*): a run serves the tenants served longest ago first. Written per tenant by the sweep as `dawwen_app`; `dawwen_ops` reads all rows with the backlog (policy `jobs`). Server-only, ids and a time only. |
| `security_alert_messages` | id, tenant_id, channel (`alert_channel`: `email`/`push`), alerts uuid[], payload jsonb NULL, status (`pending`/`sent`/`failed`), attempts, next_attempt_at NULL, created_at | **Outbox of the security alerts**: each email or push is written with its alerts and sent after the commit; a failed or interrupted send is tried again with the same idempotency key (`security-alert/<id>`) and backoff for 24 h, then `payload` (address and text) is emptied. The hourly delivery limits count these rows, so retries never exceed them. Server-only. Retention 2 days. |

**Religious master switch.** `user_settings.religious_features_enabled` gates every religious behaviour: Ramadan
mode (`religious_prefs.ramadan_mode` has effect only when the switch is true), prayer-based quiet windows for nudges
(§7.1), planner prayer blocks and Jumu'ah block, religious habit templates. It does **not** gate the date resolver's
understanding of prayer-anchored expressions ("بعد الضهر" always resolves, because it is language, not practice).
The switch is set by the single onboarding choice (D-038): the owner's tenant is seeded with it **on**; every new
user answers the onboarding question (the column has no implicit default for them). Each religious feature can also
be switched off on its own in `religious_prefs.features` (§2.14.2: `prayer_anchors`, `prayer_display` (next-prayer chip, calendar markers, prayer table, F5.6), `jumuah_block`,
`ramadan_mode`, `habit_templates`, `ramadan_stats`, all default `true`; E5's retired `prayer_blocks` is `prayer_anchors`).
A feature is active only when the master switch **and** its own flag are on.

### 2.3 Organization

| Table | Key columns | Notes |
|---|---|---|
| `workspaces` | id, tenant_id, name, name_alt (other-language name), kind (`business`/`personal`), color and icon (enums of names, `workspaceColorSchema`/`workspaceIconSchema`, F0.2), timezone NULL (override), capacity_share_pct, vocabulary jsonb (business-specific terms for STT/extraction), pulse_enabled bool (default true; false for `personal`, F8.5), work_days smallint[] NULL and work_hours jsonb NULL (**per-workspace override of the user's work week, D-097**: NULL = inherit `time_prefs`; same shapes as `time_prefs.work_days`/`work_hours`; a workspace that trades only on some days sets them; used by capacity, nudges and the planner for that workspace's items), weekend_active bool (default false, F3.7; meaningful only for a user who has configured days off, since the default week has none, D-097), sort_key, archived_at, name_norm (server-only: `normalizeArabic(name)`, written by the `Repo`, §3.4.2) | "Business". Merge policy `upsert_remap` on `name_norm` among live rows (unique index, migration 0020; devices compare the same fold in JavaScript) (§3.4 rule 11). CHECKs (migration 0017): `name`/`name_alt` 1–60 chars; `vocabulary` a JSON array of ≤ 200 entries (each `{term, variants[], kind}`, checked by `workspaceVocabularySchema` of core before any write, not by the database, F4.1); one `personal` workspace per tenant (partial unique index), never archived or deleted, and its `kind` never changes (trigger `keep_personal`, migration 0019). Sign-up inserts it (`PERSONAL_WORKSPACE`, F4.1-AC1). |
| `project_groups` | id, tenant_id, workspace_id, name, sort_key | F4.2 groups. Migration 0022 (T4.2-01): `name` 1–60 chars (`PLACE_NAME_MAX`); unique `(tenant_id, workspace_id, id)` as the target of `projects_group_fk`. |
| `projects` | id, tenant_id, workspace_id, group_id NULL, goal_id NULL, name, description, status (`active`/`paused`/`done`/`archived`), color, start_date, target_date, sort_key | Migration 0022: `name` 1–60 chars; `start_date ≤ target_date`; `color` uses the workspace palette enum; composite FK `(tenant_id, workspace_id, group_id)` → `project_groups`, so a project and its group share a workspace (a cross-workspace move clears `group_id` in the same write); `goal_id` gets its FK with `goals` (F7.1). Commands (T4.2-03, `core` `project-commands.ts`, all offline): `project.create`/`update`/`setStatus` (transitions `PROJECT_STATUS_TRANSITIONS`, else `E_STATUS_TRANSITION`)/`regroup`/`move` (to another workspace with all its items, one action group; the items lose the tags of the old workspace)/`delete` (soft; its items keep their workspace with `project_id` NULL)/`restore` (leaves a group deleted meanwhile)/`removeItems` (the undo of putting items back), and `project_group.create`/`update`/`delete` (ungroups its live projects)/`restore`. |
| `tags` | id, tenant_id, workspace_id NULL (NULL = tenant-wide), name, color, name_norm (server-only: `normalizeArabic(name)`, written by the `Repo`, §3.4.2) | Unique on `name_norm` among live rows, per workspace and among the tenant-wide tags (two partial unique indexes, migration 0022; devices compare the same fold in JavaScript within the same `workspace_id`); merge policy `upsert_remap` (§3.4 rule 11). `name` 1–60 chars. |
| `people` | id, tenant_id, display_name, name_alt, phone_e164, email, wa_id, relationship (`staff`/`client`/`supplier`/`partner`/`family`/`other`), notes, avatar_key, last_interaction_at | Tenant-level so one person can span businesses. CHECKs (migration 0018): `display_name`/`name_alt` 1–100 chars (`PERSON_NAME_MAX`); `phone_e164` E.164 (`phoneE164Schema`, parsing what the user typed is T4.4-02); `wa_id` the digits of the number; `email` ≤ 254 chars with one `@`; `relationship` defaults to `other`. Index on `(tenant_id, phone_e164)` of live rows for the picked-contact lookup and duplicate suggestions (F4.4). |
| `person_workspaces` | id (UUIDv5 of tenant + `person_workspaces` + person_id + workspace_id), tenant_id, person_id, workspace_id, role_title, deleted_at | Which businesses a person belongs to. Composite FKs `(tenant_id, person_id)` and `(tenant_id, workspace_id)`; unique `(tenant_id, person_id, workspace_id)` over removed rows too; `role_title` 1–60 chars. Link-table rules below. |
| `person_merges` | id, tenant_id, into_id, person_ids uuid[], command_id, aliases jsonb (the `entity_aliases` rows of all of them before the merge), created_alias_ids uuid[], facts jsonb (`[{id, person_id}]` of the `memory_facts` it moved), last_interaction_before, last_interaction_after, undone_at | Server-only (T4.4-07): the fix-up of `people.merge` records what it changed besides the command, so that `people.unmerge` gives every alias row back with its id and each moved fact back to its person, and `people.remerge` merges again; `person.erase` purges the rows that name the person. Composite FK `(tenant_id, into_id)` to `people`; retention 30 days after `created_at` (the undo window is 7 days); not exported. |
| `items` | see 2.4 | Central table. |
| `item_tags` | id (UUIDv5 of tenant + `item_tags` + item_id + tag_id), tenant_id, item_id, tag_id, deleted_at | Link-table rules below. Migration 0022. |
| `item_people` | id (UUIDv5 of tenant + `item_people` + item_id + person_id + role), tenant_id, item_id, person_id, role (`assignee`/`waiting_on`/`mentioned`/`attendee`/`requester`), deleted_at | Migration 0022 (with `items`, completing T4.4-01). The role enum is canonical: 03-ai `ExtractResult.people[].role` must use exactly these values; "the owner will do it" = no `item_people` row (§2.14.1). Link-table rules below. |
| `item_links` | id (UUIDv5 of tenant + `item_links` + from_item_id + to_item_id + kind), tenant_id, from_item_id, to_item_id, kind (`blocks`/`relates`/`duplicate_of`/`follow_up_of`), deleted_at | Link-table rules below. |
| `attachments` | id, tenant_id, item_id NULL, capture_id NULL, object_key, mime, bytes, sha256, kind (`image`/`doc`/`audio`) | |

**Link tables** (`item_tags`, `item_people`, `item_links`, `person_workspaces`, `meeting_people` §2.10). PowerSync needs
a text `id` on every synced table, in the sync config and the client schema (SPIKE-02), so each link
table has an `id` = **UUIDv5 of `(tenant_id, table name, natural key)`** computed by `core/ids.ts` on device and
server, with a unique index on `(tenant_id, natural key)` as a backstop. Merge policy `deterministic_id` (§3.4 rule
11): two offline devices that add the same tag, person-role or link produce the same row and merge silently (an
idempotent action never raises `E_CONFLICT_NATURAL_KEY`). Removal is a soft delete (`deleted_at`); re-adding the same
link is an upsert of the same id that clears `deleted_at`. Purge after 30 days like any tombstone (§2.1).

### 2.4 `items` (notes, tasks, ideas, events, decisions, follow-ups)

One table, `type` discriminator, type-specific columns nullable and constrained by CHECKs generated from `core` (**Postgres only**; the client has no DB-level constraints and validates in zod, §3.4.2).

| Column | Type | Meaning |
|---|---|---|
| id, tenant_id, workspace_id | | |
| project_id, goal_id, parent_item_id, meeting_id | uuid NULL | Placement; `goal_id` answers "why am I doing this?" (principle 4). |
| type | enum `note`/`task`/`idea`/`event`/`decision`/`follow_up` | |
| title, body | text, text (Markdown) | `body` may be empty. |
| lang | text | Dominant language of the content (`ar-EG`/`en`/`mixed`). |
| status | enum `inbox`/`todo`/`in_progress`/`waiting`/`done`/`cancelled`/`someday` NULL | Tasks and follow-ups only. |
| priority | smallint 1–4 NULL | 1 = highest. Canonical value set: 03-ai `ExtractResult.priority` must emit the integers 1–4 (no `p0…p3` mapping layer, §2.14.1). |
| due_at / due_date / due_precision | timestamptz / date / enum `exact`/`day`/`week`/`month`/`fuzzy` | From F2.4; "آخر الأسبوع" → `due_date`=last workday of the week (**Friday** for the default every-day week, D-097/D-098), precision `week`. |
| start_at, end_at, all_day, rrule | | Events and recurring tasks (RFC 5545 RRULE, evaluated in the user's zone). |
| series_id, original_start, original_date | uuid NULL, timestamptz NULL, date NULL | F4.3 recurrence: a materialized occurrence points at its series item; id = UUIDv5 of (series_id, original_start) so device and server materialize the same row (merge policy `deterministic_id`). Unique `(tenant_id, series_id, original_start)`. For a day series `original_start` is the day at 00:00 UTC (a zone-free RFC 5545 `VALUE=DATE` key) and `original_date` that day. CHECKs (migration 0034, T4.3-04): an occurrence has its key and no `rrule`, never itself as series, and a day key matches `original_date`. Per-occurrence edits live in `item_occurrence_overrides` (§2.14.3; same key, CHECKs `new_start_at ≤ new_end_at` and `fields` an object). |
| split_from_id | uuid NULL | F4.3 «دي والجاية» (`items.splitSeries`, T4.3-04): the series this one continues. When the earlier task series ends, completing its last occurrence makes the first occurrence of this one, so a split series keeps one open occurrence (F4.3-AC8). Undoing the split deletes the row. CHECK: only a series (no `series_id`) continues another, never itself. |
| scheduled_for | date NULL | Day the task is planned for (daily plan). |
| estimate_min, energy | int, enum `low`/`medium`/`high` | F5.5. |
| postponed_count, last_postponed_at | int, timestamptz | F5.4. **Server-maintained cache**, never written by clients: recomputed in the same transaction from `item_postponements` (below). Clients compute the live value locally from synced `item_postponements` rows. |
| completed_at | timestamptz | |
| sort_key | text | |
| source_capture_id, extraction_item_id | uuid NULL | Provenance link to pipeline. |
| filing_state | enum `manual`/`auto_filed`/`needs_review`/`confirmed` | F2.9. |
| confidence | real NULL | Extraction confidence at filing time. |
| provenance | enum `user`/`pipeline`/`agent`/`external`/`import` | `external` = derived from forwarded/WhatsApp/email content, or created by a tainted run / a task whose payload carried external text (§9.3 rule 2a). `import` = created by an app importer (F0.10, D-069; owner's own data from another app, trusted like `user`). Server-owned. |
| tainted_fields | text[] NOT NULL DEFAULT '{}' | **Server-owned** set of free-text fields (`title`, `body`) whose current value derives from external text (§9.3 rule 2a). Set to `{title, body}` when an `external` item is created and per field when a tainted run or an external-payload task writes it; a field leaves the set **only** by a hand edit that shares no ≥ 8-character run with the previous tainted value (§9.3 rule 2a; there is no "trust this" button at launch, D-104); any other hand edit keeps it tainted and adds the `item_field_locks` row. Only the server writes it (no client merge, so the array is safe here unlike the retired `user_locked_fields`). Context builders treat a field as external iff it is in this set. |
| ~~user_locked_fields~~ | — | Retired (cycle 1): a whole-array LWW column loses concurrent locks. Locks are rows in `item_field_locks` (below). Code reads them through `core` `lockedFields(item)`. |
| search_norm | tsvector | written by the `Repo` (§2.1 *Text search*) |
| title_norm | text | folded title, written by the `Repo`; server-only |
| created_by, created_at, updated_at, deleted_at | | |

Indexes: `(tenant_id, workspace_id, status, due_date)`, `(tenant_id, scheduled_for)`, `(tenant_id, goal_id)`,
`(tenant_id, source_capture_id)`, `(tenant_id, project_id)`, `(tenant_id, parent_item_id)`, GIN `search_norm`, GIN trgm
`title_norm`.

CHECKs (migration 0022, T4.2-01; the values come from `core` `items.ts`, and `DEVICE_ROWS.items` checks the same on
devices): `status` is set exactly for the types of `ITEM_TYPES_WITH_STATUS` (`task`, `follow_up`) and NULL for the
others; `priority` 1–4 or NULL for every type; `completed_at` only with `status='done'`; `title` 1–500 chars
(`ITEM_TITLE_MAX`); `due_precision` set exactly when `due_at` or `due_date` is; `start_at ≤ end_at`; `parent_item_id ≠
id`; `estimate_min > 0`, `postponed_count ≥ 0`, `confidence` 0–1; `lang` in `ar-EG`/`en`/`mixed`; `tainted_fields ⊆
{title, body}`. Composite FKs to `workspaces`, `projects` and the parent item; `goal_id`, `meeting_id`,
`source_capture_id` got its own with `captures` (migration 0029); `extraction_item_id` gets its own with its table. That `workspace_id` equals the project's
workspace is a command invariant (§3.4 rule 4, T4.2-06), not a FK, because a project moves with its items in one bulk
command. `title_norm` is written by the `Repo` (`NORMALIZED_COLUMNS`); `search_norm` by F3.5.

Companion tables (both synced; written only through `core` commands, §3.4). `item_postponements` is append-only
(rule 7); `item_field_locks` is one row per (item, field) with deterministic id (rule 11):

| Table | Key columns | Notes |
|---|---|---|
| `item_postponements` | id, tenant_id, item_id, from_date, to_date NULL, reason_code NULL, reason_text NULL, source (`ui`/`agent`/`close_day`/`plan`), at, deleted_at NULL | One row per postpone (F5.4, F5.3, F6.1 look-back, F6.4 metrics). Two offline postpones = two rows; nothing is lost. Inserted only by `items.postpone` (T5.3-01) when the F5.4 predicate counts the move; its undo `items.removePostponement` sets the set-once `deleted_at` tombstone (rule 7, migration 0030, whose trigger refuses any other update, a second tombstone or clearing it), and only rows without it count. `runCommand` recounts `items.postponed_count`/`last_postponed_at` in the same transaction. |
| `item_field_locks` | id (UUIDv5 of tenant + item_id + field), tenant_id, item_id, field, locked_at, unlocked_at NULL, locked_by (`user`) | Set semantics: lock = upsert with `unlocked_at = NULL`; unlock sets `unlocked_at`. Pipeline/agent writers read locks **inside the same transaction** as their write (`SELECT … FOR SHARE`) and turn a locked-field write into a suggestion (§3.4 rule 6). |

### 2.5 Capture pipeline

| Table | Key columns | Notes |
|---|---|---|
| `captures` | id, tenant_id, user_id, device_id, workspace_hint_id NULL, source (`app_voice`/`app_text`/`shortcut`/`widget`/`watch`/`share`/`desktop_hotkey`/`car`/`email`/`whatsapp`/`meeting`/`agent_voice`/`future_letter`/`onboarding_test`; `shortcut` = F1.4 lite quick actions, launcher shortcut, App Shortcut / Action button; `onboarding_test` = the first-run test, which stops after transcription, F4.7), kind (`audio`/`text`/`media`/`link`), recorded_at (client clock), duration_ms, raw_text (the owner's own words only), parts jsonb NULL, audio_object_key, audio_sha256, audio_mime, audio_deleted_at NULL, upload_state (`pending`/`stored`/`failed`, **server-owned, monotonic**), processing_state (`pending`/`normalizing`/`transcribing`/`cleaning`/`extracting`/`routing`/`filed`/`needs_review`/`failed`, server-owned), failure_stage, failure_code, attempt_count, provenance (`self`/`external`/`mixed`), intent (`capture`/`query`, default `capture`, **server-owned**), external_ref jsonb (whatsapp message id, email message-id), locale_hint, created_at, processed_at, deleted_at NULL (soft-delete tombstone, see below) | Synced (metadata only). `intent='query'` is set by the cleanup stage when the F3.5 query-cue lexicon matches (T3.5-16); the pipeline then skips `extract` and the capture's result card **offers** the voice-search flow (F3.5 Behavior 6a; the client never navigates automatically). It cannot be derived from `extraction_items` because a query capture has none; "مش سؤال — سجّلها" is `capture.reprocess {from_stage:'extract'}`, which resets it to `capture`. Client-side upload progress (`local`/`uploading`) lives only in the local-only `local_uploads` table (§3.5); the client never writes `upload_state`/`processing_state`. `parts` holds two-part captures (F1.6, F1.7, F9.4): `[{ix, role: 'self'\|'external', text?, attachment_id?, origin?: {kind, ref}}]`; `role='external'` parts are quarantined per part (§9.3) while `self` parts stay trusted; `provenance='mixed'` when both exist. `agent_voice` captures skip extract; `future_letter` captures stop after normalize until delivery (F7.5). `failure_code` values are a `core` enum; `E_NO_ZDR_PROVIDER` = the chain has no ZDR-capable entry for an external-provenance capture (D-027): the capture ends **`processing_state='failed'`** (never `needs_review`), `failure_stage` = the stage that needed the call, content unsent, audio kept, Retry offered (normative rule: E2 F2.1/F2.3; §9.4; 03-ai uses this same code, not a separate reason name), `E_AUDIO_MISSING` = set by `capture.reportAudioMissing`. **Soft delete (F1.1 "احذف التسجيل", F0.5 Recently deleted):** `capture.delete` sets `deleted_at` and, in the same action group, soft-deletes the items already filed from the capture; the audio object and local file are **kept** and uploads continue, the pipeline stops before filing (a capture deleted mid-pipeline never files). `capture.restore` clears `deleted_at`, restores the items of that group and re-enqueues processing from the first unfinished stage. After 30 days `retention.purge` hard-deletes the row, its audio (all versions, §8.2) and its derived rows and appends an `item_purge` ledger row (§2.1.1). The audio-retention clock (`audio_days`) does not run while the capture is soft-deleted. Both commands are in the offline inventory (§3.4.1). |
| `transcripts` | id, tenant_id, user_id (owner, from the capture), capture_id, version, is_current, provider, model, language_tags text[], text_raw, text_clean, segments jsonb (start/end ms, text, lang, confidence), avg_confidence, cleanup_model, cleanup_prompt_version, offset_map jsonb NULL (monotonic piecewise `clean_offset → raw_offset` map, 03-ai §3.7; validated before write) | `text_clean` synced for current version only. `offset_map` is server-only (not in the synced projection) and is purged with `text_raw` (§9.4.1). |
| `extractions` | id, tenant_id, capture_id, transcript_id, version, is_current, task_key, model, prompt_version, output jsonb (validated schema from 03-ai), status (`ok`/`invalid`/`failed`), overall_confidence | Server-only. |
| `extraction_items` | id, tenant_id, user_id (owner, from the capture), extraction_id, ix, proposed jsonb (type, title, workspace, project, goal, priority, due spans, people, tags), resolved jsonb (ids after routing; for a meeting row also `quote` `{segment_id, start, end, audio_ms: [start, end] \| null}`: offsets of the located quote in the stitched clean transcript, no text, E8 F8.4), decision (`auto_filed`/`needs_confirmation`/`accepted`/`rejected`/`merged`), item_id NULL, confidence, explanation (ar/en short text) | Explain-why (F2.7) reads `explanation`. Synced (lean projection) for the review UI. `decision` is server-owned; the owner's offline accept/reject/edit is the `review.decide` command, recorded in `extraction_reviews` (§3.4 rule 12). |
| `extraction_reviews` | id, tenant_id, user_id (owner, from the capture), extraction_item_id, decision (`accept`/`reject`/`edit`/`answer`), edited_payload jsonb NULL, option_id NULL, command_id, status (`applied`/`rejected`/`superseded`), created_at | Append-only history of review decisions (F2.9 AC6 offline review). Synced. |
| `capture_events` | id, tenant_id, capture_id, stage, status, attempt, duration_ms, error jsonb (codes and ids only, no content), trace_id, at | Append-only stage log for observability; projected to clients by `GET /v1/captures/:id/events` (F1.2). |
| `capture_requests` | id, tenant_id, user_id (owner, from the capture), capture_id, kind (`reprocess`/`needs_review`/`retry`/`audio_missing`), from_stage NULL, command_id, status (`queued`/`applied`/`rejected`), created_at | Server-written record of a client intent against server-owned capture state (§3.4 rule 12); produced by commands `capture.reprocess` / `capture.returnToReview` / `capture.reportAudioMissing` (§3.4 rule 12). Synced down (last 30 days). |

### 2.6 Learning & memory

| Table | Key columns | Notes |
|---|---|---|
| `corrections` | id, tenant_id, workspace_id, item_id, capture_id NULL, extraction_item_id NULL, action_group_id, field, ai_value jsonb, user_value jsonb, context_snippet (≤ 200 chars, purged with the transcript, §9.4), embedding_id NULL, created_at, applied_at NULL | F2.8. Written by the server while executing the user's edit command (the client also writes it optimistically so F2.8's "what I learned" works offline). Append-only. This is 03-ai's `ai_correction` (§2.14.1). |
| `entity_aliases` | id, tenant_id, workspace_id NULL, entity_type (`workspace`/`project`/`person`/`tag`/`place`/`goal`), entity_id, alias, alias_norm, script (`arab`/`latn`/`franco`), weight real, source (`user`/`correction`/`pipeline`), provenance (`owner`/`external`; server-owned: `external` when a `source='pipeline'` alias was first learned from external-provenance content), confirmed_at NULL, last_hit_at, expires_at NULL (an old name after a rename: kept 90 days, F4.1), created_at, updated_at | "الواد حسن", "Hassan", "7assan" → person. Exact/trigram lookup before any LLM. **Provenance gate (03-ai §3.4, §7.3 rule 6):** a `provenance='external'` alias is not used as an STT keyterm or in tenant context until the owner confirms it (`confirmed_at` set by `alias.confirm`, Settings → vocabulary or the F2.6 alias card). |
| `memory_facts` | id, tenant_id, user_id (the user whose item/capture produced the fact), workspace_id NULL, subject_type, subject_id, fact, source_item_id, source_capture_id NULL, confidence, sensitivity (`normal`/`sensitive`), ai_use_allowed bool (default false; sensitive facts only, per-fact AI opt-in, D-102), status (`suggested`/`accepted`/`rejected`, D-052), decided_at NULL, created_by jsonb, expires_at NULL, deleted_at | People memory (F3.6), workspace context. Server-written. **Facts are suggestions the owner accepts (D-052):** pipeline/agent writers insert `status='suggested'` only; only `accepted` facts are used in prompts, Q&A and the person page's fact list, **and sensitive facts are part of an AI context only when the owner opted that single fact in (D-102, rule below)**. Health, religion and political facts are **never suggested** (D-052): the writer drops them before insert (03-ai classifier). **They are stored only by the owner's explicit, confirmed act (D-090):** typing the fact on the person page, or saying "افتكر إن …" and tapping the confirmation. Both go through **one command, `memory.addSensitive`** (`stepUp` not required); the agent tool `people.remember` (E3 F3.6) is a thin wrapper of that same command, not a second writer. It inserts `sensitivity='sensitive'`, `status='accepted'` and the single `created_by` shape `{kind:'user', user_id, device_id?, ref:{via:'ui'\|'agent_instruction', confirmed:'ui'\|'instruction'\|'tap', turn_id?}}` (`via='ui'` ⇒ `confirmed='ui'`, no `turn_id`; `via='agent_instruction'` ⇒ `turn_id` of the un-tainted turn in which the owner's own message gave the instruction, `confirmed` = `'instruction'` for a non-sensitive fact and `'tap'` for a sensitive one, which always needs the tap, D-090). This is the **one stated exception** to "`created_by` comes from the caller/session" (§3.4 rule 13): the owner's explicit, confirmed instruction is a user write carried by the agent, and the server builds the object itself from the confirmed turn, never from model output or a client payload. A CHECK allows `sensitivity='sensitive'` only with `created_by.kind='user'` and `status='accepted'`; the command is not in the tool catalog of a tainted run (§9.3.1), and tests assert that a tainted turn and every pipeline/system writer cannot produce `kind:'user'` (T0.5-09 fuzz, T3.6-03). Sensitive facts are marked in the UI, never suggested, never used for suggestions or nudges, and are included in export and erasure. **AI exclusion rule (D-102):** `sensitivity='sensitive'` facts are **excluded from every AI context builder and tool result by default** (Q&A retrieval, `people.get`, briefs, nudges, planning, extraction context packs), and `people.get` returns them only to the UI projection, never to the model. The owner can opt a **single fact** in with a per-fact **"allow دوّن to use this" (`ai_use_allowed`, default `false`)** toggle on the person page (command `memory.setAiUse {fact_id, allowed}`, owner-only, online, one confirmation tap, `security_events` `settings.privacy_changed` with the fact id only; the toggle is cleared when the fact is edited, so a changed text must be re-allowed). `ai_use_allowed=true` is legal only with `sensitivity='sensitive'` (CHECK; normal facts have no such flag). An opted-in fact is added to a context **only by direct subject lookup** (the person is already in the run's context, or the owner asks about them by name), never through vector search (**no `embeddings` row is ever created for a sensitive fact**, and it is never indexed in `local_search`), and **any run that includes one is routed ZDR-only** (03-ai marks the context `zdr_required`, the same machinery as D-027's third-party rule; if the chain has no ZDR-capable entry the fact is dropped from the context, the run proceeds without it and the answer says it left something out, never an `E_NO_ZDR_PROVIDER` failure of the whole turn). Opted-in facts are still never suggested, never used by nudges or the morning brief, and never sent to `debug_bodies` logging beyond the existing opt-in. Revoking the toggle takes effect on the next run. Unit test on every context builder (default: no sensitive fact in any prompt; opted-in: present only for the lookup paths above and only on a ZDR route) plus an eval case (03-ai owner: "what do you know about Hassan" must not reveal a sensitive fact that is not opted in; an opted-in fact is used only when asked about that person). Export includes the flag; erasure removes the fact as before. A **down-only projection** (rows with `sensitivity='normal'`, `status IN ('suggested','accepted')` and `deleted_at IS NULL`; columns id, subject_type, subject_id, fact, status, source_item_id, created_at) syncs for the person page; the owner decides with `memory.accept` / `memory.reject` and deletes with `memory.forget`. All facts are in export and deletion (§9.4, §9.6). |
| `embeddings` | id, tenant_id, workspace_id NULL, entity_type, entity_id, chunk_ix, content_hash, model, dims, embedding `halfvec(N)`, created_at | Server-only. This is 03-ai's `embedding` (§2.14.1). `N` = the dimension chosen by 03-ai **T3.5-90**, default `halfvec(1536)` (03-ai §5.1). **No vector index at first:** comparing all chunks of a tenant is exact and fast enough up to about 50,000 chunks (SPIKE-08). Then, or if T3.5-90 decides so: HNSW index `halfvec_cosine_ops` partial per `model`; changing model = new partition/column + background re-embed. Rows are deleted when their source content is purged (§9.4). **Filtered search (recall):** every query filters (RLS `tenant_id`, `workspace_id`, `entity_type`, `model`, the D-047 conversation exclusion), and HNSW applies filters after the candidate scan, so a small workspace or rare `entity_type` can return too few rows. Rules: pgvector **≥ 0.8** pinned in the Postgres image (§8.1); queries run with `hnsw.iterative_scan = relaxed_order` and a `hnsw.max_scan_tuples` cap (verify names and defaults for the pinned version, SPIKE-08), results re-ordered by exact distance; when the filtered candidate set is small (count estimate < 5 000 rows for the filter, threshold tuned in SPIKE-08) the query skips the index and does an exact scan. Before HNSW is turned on, measure recall@10 on real embeddings against exact search per filter shape (one small workspace, one rare `entity_type`, conversations excluded); pass ≥ 0.95. With invented vectors SPIKE-08 reached 0.94 for a tenant and 0.74 for a small business, so a small filter keeps the exact search. SaaS-later: per-tenant partial indexes or partitioning by `tenant_id` (gate, §2.13). |

### 2.7 Goals, seasons, calendar, habits, planning, reviews, time

| Table | Key columns | Notes |
|---|---|---|
| `goals` | id, tenant_id, workspace_id NULL (NULL = portfolio/personal-wide), parent_id NULL, level (`vision`/`yearly`/`season`/`monthly`/`weekly`), season_id NULL, title, description, why, metric jsonb (`{kind: 'number'\|'boolean'\|'milestones'\|'tasks', source: 'manual'\|'habit'\|'children', target, unit}`), progress real, period_start, period_end, status (`active`/`achieved`/`dropped`/`paused`), is_maintenance bool (default false; one per workspace), achieved_at, dropped_reason, sort_key | Goal Tree. CHECK: parent level is strictly higher. Period containment (child period inside parent period) is a command invariant checked on the server against current state (§3.4 rule 4). |
| `seasons` | id, tenant_id, name, theme, start_date, end_date (CHECK `end_date = start_date + 83`, 12 weeks), kind (`regular`/`ramadan`), hijri_year NULL, status (`planned`/`active`/`closed`), review_id NULL | `kind='ramadan'` only means "a 12-week season themed around Ramadan". Seasons are **not** a source of Ramadan/Eid dates. |
| `calendar_overrides` | id, tenant_id (system tenant for curated national rows, §2.1), user_id NULL (NULL = tenant-wide), workspace_id NULL, kind (`ramadan`/`eid_fitr`/`eid_adha`/`public_holiday`/`company_day_off`/`personal_day_off`), holiday_key NULL, name, name_alt, start_date, end_date, hijri_year NULL, source (`computed`/`curated`/`user`), confirmed_at NULL, created_by, created_at, updated_at, deleted_at | **The single source of Ramadan/Eid dates and days off** (F7.2, F6.2, F2.4 "بعد العيد", F8.1, F8.2). "Ramadan mode active on date D" = `religious_features_enabled` ∧ `religious_prefs.ramadan_mode ≠ off` ∧ (`on` ∨ a `ramadan` override covers D). Computed rows come from `Intl` `islamic-umalqura` (SPIKE-09) and are user-confirmed (official sighting may differ by a day). Merge policy `deterministic_id` on `(kind, hijri_year)` for computed rows. `holiday_key` (owner to confirm, added by T7.2-01) is the built-in holiday a row is (`HolidayKey` of `core/calendar`: `july_23`, `armed_forces_day`, …), set on seeded rows and on an owner-confirmed decree move, so a move named only «إجازة رسمية» still replaces its holiday; NULL for a day off or a holiday found by its name. Its CHECK is the key format (`^[a-z][a-z0-9]*(_[a-z0-9]+)*$`, at most 40 characters) and a holiday kind, never the list, so a new holiday needs no migration. Created by T7.2-01 in **M1** (Ramadan lite, D-040, 05-roadmap § Ramadan lite); until it lands inside M1, `core/calendar` ships a stub provider returning computed-only dates so T2.4-05 is not blocked. |
| `habits` | id, tenant_id, user_id, workspace_id NULL, goal_id NULL, title, kind (`check`/`count`/`minutes`), unit NULL, schedule_rrule, target_per_period, anchor (`fajr`/`dhuhr`/`asr`/`maghrib`/`isha`/time), anchor_offset_min (default 0), ramadan_behavior (`normal`/`pause`/`only`), grace_per_week smallint (default 1), status (`active`/`paused`/`archived`), active_from, active_to, sort_key, deleted_at | F7.3. |
| `habit_logs` | id, tenant_id, user_id (owner, from the habit), habit_id, date, value real, note, source (`app`/`notification`/`widget`/`watch`/`voice`/`whatsapp`), created_at, deleted_at | Append-only with a set-once tombstone (§3.4 rule 7): undo = set `deleted_at` once. |
| `plans` | id (UUIDv5 of tenant + user + kind + period_start), tenant_id, user_id, kind (`daily`/`weekly`), period_start date, status (`draft`/`committed`/`closed`), committed_at NULL (set by `plan.apply`; the plan counts as the owner's commitment only when set, F5.1/F5.4), commit_mode (`manual`/`edited`/`auto`) NULL, energy_checkin (`low`/`ok`/`high`) NULL, generated_by_run_id NULL, summary, content_provenance (`self`/`external`, server-owned, §9.3 rule 2a), closed_at | Unique `(tenant_id, user_id, kind, period_start)`; merge policy `deterministic_id` so an offline greedy plan (F5.1) and the server-scheduled plan are the same row. |
| `plan_entries` | id, tenant_id, user_id (owner, from the plan), plan_id, item_id NULL, habit_id NULL, workspace_id, slot_start, slot_end, anchor (prayer/time/none), energy, sort_key, outcome (`done`/`moved`/`dropped`/NULL) | Time-blocks and ordering. Entries of a `kind='weekly'` plan (unslotted, one per item) have id = UUIDv5 of (tenant, `plan_id`, `item_id`), merge policy `deterministic_id` (F6.1 concurrent commit); daily-plan entries keep client UUIDv7 ids. |
| `briefs` | id (UUIDv5 of tenant + user + date), tenant_id, user_id, plan_id NULL, date, locale, script jsonb (sections + refs), script_hash, voice, audio_object_key NULL, duration_ms, status (`scheduled`/`scripting`/`synthesizing`/`ready`/`text_only`/`failed`), played_at NULL, listened_ms, content_provenance (`self`/`external`, server-owned, §9.3 rule 2a), created_at, updated_at | F5.2. Unique `(tenant_id, user_id, date)`. Server-written except `played_at`/`listened_ms` (command `brief.markPlayed`). `script`, `script_hash`, `voice` and `duration_ms` are NULL on a `scheduled` row until the worker scripts it, `voice`/`duration_ms` stay NULL on a `text_only` brief, and `retention.apply` empties `script` at 90 days (§9.4.1). `brief.markPlayed` keeps the earliest `played_at` and the furthest `listened_ms`; `played_at` is never before the UTC midnight before `date` (CHECK, so a device clock set back cannot fix a wrong first play). |
| `theme_days` | id (UUIDv5 of tenant + user + (weekday or date) + part), tenant_id, user_id, weekday smallint NULL, date date NULL (one-off override), part (`day`/`am`/`pm`, default `day`), workspace_id, label, deleted_at | F6.3. CHECK exactly one of `weekday`/`date`. Merge policy `deterministic_id`. |
| `capacity_budgets` | id (UUIDv5 of tenant + user + workspace + period_kind + period_start), tenant_id, user_id, workspace_id, period_kind (`week`/`month`/`season`), period_start, planned_hours, share_pct | Actuals are aggregated from `time_entries`. "Shares ≤ 100 % across workspaces" is a command invariant evaluated on the server against current rows (§3.4 rule 4). |
| `focus_sessions` | id, tenant_id, user_id, item_id NULL, workspace_id, device_id, mode (`focus`/`timer`), started_at, planned_end_at NULL, ended_at NULL, paused_ms, state (`active`/`paused`/`ended`), outcome (`done`/`partial`/`abandoned`) NULL, next_step NULL, continued_from_id NULL, created_at, updated_at | **The running timer** for both F5.7 focus mode and F6.5 manual timers (`mode`). Mutable (normal LWW table). "One open session per user": `timer.start`, executed on the server against current state, ends any open session at the new start time as part of the same command (recorded in that command's action group and shown to the user); partial unique index `(tenant_id, user_id) WHERE state <> 'ended'` is a DB backstop. Stopping inserts the `time_entries` rows. |
| `time_entries` | id, tenant_id, user_id, workspace_id, item_id NULL, plan_entry_id NULL, calendar_link_id NULL, focus_session_id NULL, started_at, ended_at (NOT NULL), source (`manual`/`focus`/`inferred`/`calendar`), confidence, note, confirmed_at NULL, voids_entry_id NULL, created_at, deleted_at | F6.5. Append-only: value columns are immutable. Set-once columns: `confirmed_at` (for `inferred`) and `deleted_at`. Editing/trimming an entry = insert a replacement with `voids_entry_id` → the old one, in one command. No running state here. |
| `reviews` | id, tenant_id, user_id, kind (`day_close`/`weekly`/`monthly_letter`/`yearly_wrapped`/`future_letter`/`season_kickoff`/`season_close`), period_start, period_end, status (`scheduled`/`preparing`/`ready`/`in_progress`/`committed`/`skipped`/`failed`), content jsonb (typed per `kind` by zod in `core`), content_provenance (`self`/`external`, server-owned, §9.3 rule 2a), audio_object_key NULL, deliver_at NULL (future letters), pinned_at NULL (future letters, D-046), conversation_id NULL | Period kinds (`weekly`, `monthly_letter`, `yearly_wrapped`, `season_kickoff`, `season_close`) have id = UUIDv5 of (tenant, user, kind, `period_start`), merge policy `deterministic_id`, so an offline checklist review and the server-prepared review are one row (F6.1, F6.4); `day_close` and `future_letter` keep client UUIDv7 ids. **Future-letter statuses are merged into this `status` enum (D-117), with no separate enum:** sealed = `scheduled`, delivered or opened early = `ready` (`content.opened_early_at` records an early open), as specified by E7 T7.5-01. `future_letter` audio (the capture and `audio_object_key`) is kept until `deliver_at` + 365 days, then purged unless `pinned_at` is set (D-046, §9.4.1). |

### 2.8 Reminders, notifications, nudges

| Table | Key columns | Notes |
|---|---|---|
| `reminders` | id, tenant_id, item_id, fire_at, rule (`absolute`/`relative_to_due`/`prayer_anchor`), offset_min, anchor (enum `prayer`: `fajr`/`dhuhr`/`asr`/`maghrib`/`isha`), channel_pref text[], status (`scheduled`/`fired`/`snoozed`/`cancelled`), snoozed_until, finished_at (generated, server-only), in_window | Synced; fired by the server scheduler, also scheduled as local OS notifications on device as an offline fallback (dedupe by reminder id). CHECKs (from `core/reminders.ts`): `absolute` has neither offset nor anchor; `relative_to_due` has no anchor and an offset ≥ 0 or none (none = `brief_time` on the due day); `prayer_anchor` has both (offset may be negative); `snoozed` needs `snoozed_until`; `channel_pref` ⊆ the `notify_channel` values. `finished_at` = `updated_at` while `status IN ('fired','cancelled')`, else NULL: the moment of the §2.13 window (migration 0023, T4.3-01). `fire_at` is the time of the rule, evaluated by `core/reminders/rules.ts` in `user_settings.timezone` (T4.3-03); a snoozed reminder fires at `snoozed_until` and keeps `fire_at` for the undo of the snooze (`effectiveFireAt`). The notification of one firing has `dedupe_key = reminder:<id>:<effective fire time>` (`reminderDedupeKey`), so an undo that gives back a time that already fired sends nothing again. |
| `nudge_rules` | id (UUIDv5 of tenant + user + kind), tenant_id, user_id, kind, enabled, schedule jsonb, max_per_day, channels text[] | User-controlled (principle 7). `kind` enum (complete list; new values only via §2.14 + T0.5-17): `morning_brief`, `day_close`, `postponement`, `starving_goal`, `waiting_for_overdue`, `orphan_tasks`, `weekly_review`, `conflict` (F8.2), `capacity_drift`, `monthly_letter`, `timer_forgotten` (E6), `habit_checkin`, `season_review`, `ramadan_confirm`, `future_letter_delivery`, `wrapped_ready` (E7), `deadline_risk`, `review_inbox` (F3.7, F2.9). One rule per kind per user. |
| `scheduled_runs` | id, tenant_id, user_id, rule_id NULL, kind (enum `scheduled_run_kind`), next_run_at NULL, last_run_at, payload jsonb, lock_version | Materialized next fire times (§7.2). Unique `(tenant_id, user_id, kind, rule_id)` with NULLs not distinct; `next_run_at` NULL = nothing to run. `kind` values arrive with their jobs: `reminder` (rule_id = the reminder, required) with T4.3-01; the brief, plan, review and nudge kinds with F5.1, F5.2, F6.1 and F3.7. |
| `notifications` | id, tenant_id, user_id, kind, class (`scheduled`/`ritual`/`nudge`/`system`, NOT NULL; derived from `kind` by the class registry in `packages/notify`, T3.7-14), title, body, deep_link, payload jsonb, priority, channels text[], dedupe_key, status (`queued`/`sent`/`failed`/`read`/`dismissed`), sent_at, read_at, related_entity jsonb, feedback (`useful`/`not_useful`) NULL, body_purged_at NULL | Synced (inbox). Unique `(tenant_id, dedupe_key)`; `kind` matches `^[a-z][a-z0-9_]*$` (the class registry knows the kinds), `channels` ⊆ the `notify_channel` values, `priority` 1–4, `read` needs `read_at`; `title`/`body`/`payload` are nullable for the purge. Migration 0023 (T4.3-01) creates the table with `in_window` and without `class`, `body_purged_at` (T3.7-14) and `feedback` (F3.7), which follow as nullable/backfilled columns. `title`/`body`/`payload` text is purged after 30 days (§9.4.1), leaving `kind`, `class`, ids and timestamps. Clients change only `read_at`/`dismissed`/`feedback` (commands `notification.read/dismiss/feedback`). **Fan-out (D-078):** reminders, nudges and rituals are delivered to **all** of the owner's devices (one `notification_deliveries` row per device); dismissing or acting on one sets `status='dismissed'`, which syncs to the others and cancels their delivered and locally scheduled notifications (a silent data push wakes a backgrounded phone to remove it; delivery and timing are best-effort, verify per OS in SPIKE-10). Capture confirmations (`class='system'` confirmation kind) go **only to the capturing device**. |
| `notification_deliveries` | id, tenant_id, notification_id, device_id NULL, channel (enum `notify_channel`: `push`/`local`/`web_push`/`desktop`/`email`/`whatsapp`), provider_message_id, status (`sent`/`delivered`/`failed`), error (provider code, never content), at | Server-only; Expo receipts reconciled here. Unique `(tenant_id, notification_id, channel, device_id)` with NULLs not distinct: a retried send is the same row (F4.3 AC 2, AC 15). |

### 2.9 Agent, actions, undo

| Table | Key columns | Notes |
|---|---|---|
| `agent_conversations` | id, tenant_id, user_id, channel (`app`/`voice`/`whatsapp`/`system`), workspace_id NULL (context), title, status, last_message_at, summary (rolling) | Kept for `agent_message_days` (default 365, D-047). Excluded from the F3.5 Q&A corpus and from `embeddings` unless `ai_prefs.qa_include_conversations` is on (default off, D-047). |
| `agent_messages` | id, tenant_id, user_id (owner, from the conversation), conversation_id, role (`user`/`assistant`/`tool`/`system`), parts jsonb (part types: `text`, `audio` ref, `tool_call` ref, `citation {entity_type, entity_id, span?}`, `confirmation {tool_call_id}`), model, ai_usage_id NULL, tainted bool, created_at | Content is untrusted when `channel='whatsapp'` from non-owner (never; see §9.3). Parts carrying external text (`tainted=true`) are replaced by id placeholders after 30 days (§9.4.1); the rest follow `agent_message_days`. |
| `agent_tool_calls` | id, tenant_id, user_id (owner, from the conversation), conversation_id, message_id, tool_name, args jsonb, risk (`read`/`write`/`bulk`/`external`), status (`proposed`/`awaiting_confirmation`/`approved`/`rejected`/`executed`/`failed`/`expired`/`cancelled`), idempotency_key UNIQUE, result jsonb, action_group_id NULL, tainted bool, taint_sources jsonb NULL (`[{entity_type, entity_id, chunk_ix}]`, ids only, 03-ai §7.3), not_before NULL (`external` calls only: earliest execution time = confirm time + 5 s for voice confirmations, D-033), decided_at, scrubbed_at NULL; the confirmation card (T3.4-02): turn_id, call_index, escalations text[], locked_fields text[], preview jsonb (ar/en), entity_refs text[] (`entity_type:entity_id` of the rows the card shows), preview_fingerprint (server-only: sha256 of their content), repreviewed_at NULL, card_version int (from 1; a re-issued card moves it on, and a decision names the card it was made on), expires_at NULL (24 h from the card) | **State machine** (E3 F3.4 Behavior 2): moves only by core's `TOOL_CALL_TRANSITIONS` under the row lock, and a trigger (`agent_tool_calls_status_move`) refuses any other move whoever writes. `risk` is NULL only on a `failed` call refused before its tool was known. On approve the executor reads `entity_refs` again and re-issues the card (`approved → awaiting_confirmation`, new window) when their content changed; the expiry job `agent.confirmations_expire` and a newer turn that changes a row of the card move a waiting call to `expired`. `args`/`result` free text follows `agent_message_days` (**30 days when `tainted`/`taint_sources` is non-empty**, §9.4.1) and is scrubbed when a referenced entity is hard-purged (§9.4.1); `taint_sources` holds ids only and is kept. A confirmed `external` call is executed by a job scheduled at `not_before`; `actions.cancel_send {tool_call_id}` (command, valid while `now < not_before`) sets `status='cancelled'` and removes the job (F3.4, T3.4-06). |
| `agent_handles` | conversation_id, tenant_id, handle text (`I12`, `P3`, `W2`: kind letter + monotonic number per conversation and kind), entity_kind, entity_id uuid, issued_turn_id, tainted bool, created_at; PK `(conversation_id, handle)` | **Server-only** (E3 F3.2 Behavior 3a, T3.2-20). The conversation-scoped **handle → UUID map** of the agent tool layer: tools show the model short handles instead of 36-character UUIDs (as extraction does, 03-ai §5.3 rule 1) and the executor resolves them, so the map must survive pause/resume and any API replica. `tainted` is set when the handle was first issued inside a tainted result (§9.3.1: an entity first seen in external content is never a tool target without confirmation). RLS variant `tenant`, same as `agent_turns`; not synced (§2.13). Contains ids and handle strings only (no free text), kept and purged **with its conversation** (`agent_message_days`, D-047) and deleted with a hard-purged entity (§9.4.1 rule (a)). |
| `action_groups` | id, tenant_id, user_id (owner: the session user for `ui`; the capture's / conversation's user for `pipeline`/`agent`/`whatsapp`; the user a scheduled job runs for, else the tenant's `owner` user, for `system`), actor jsonb, source (`ui`/`agent`/`pipeline`/`whatsapp`/`system`), source_ref jsonb (tool_call_id / capture_id / command_id / `{kind:'weekly_commit', plan_id, amends?: action_group_id}` for F6.1 commits), summary (ar/en), reversible bool, undone_at, undo_group_id NULL | One user-visible "thing that happened" = one undo step. **Server-written only** (§3.4 rule 13): `actor`/`source` come from the session or the server caller, never from a client payload. |
| `action_log` | id, tenant_id, user_id (from the group), group_id, seq, command, entity_type, entity_id, before jsonb, after jsonb, inverse jsonb (command + args), explanation NULL, at, redacted_at NULL | Insert-only, server-written. The only in-place change is **retention redaction** by `retention.*` under `dawwen_ops` (§9.4.1): content fields in `before`/`after`/`inverse`/`explanation` are replaced by `{redacted: true, fields: [...]}` (field names kept) when the entity is hard-purged or erased, and for every row older than 90 days. `inverse` is informational for the UI; server undo **recomputes** the inverse from `before`/`after` and the command registry (§5.4). Last 7 days synced down for the undo UI. Clients keep their own optimistic copy in the local-only `local_action_log` until the server's rows arrive. |
| `imported_history` | id, tenant_id, import_job_id, source_group_id (the archive's `action_groups.id`, remapped), seq, source (archive `source`), summary, command, entity_type, entity_id (remapped through T0.10-11), before jsonb, after jsonb, explanation NULL, at (original time), imported_at, redacted_at NULL | **Read-only copy of an imported Dawwen archive's audit rows** (E0 F0.10, T0.10-07). Written once by the importer under `dawwen_ops`; no `UPDATE` except retention redaction; **never replayed, never read by undo** (§3.4 rule 13, §5.4) and never fed to AI context. Shown in item history after the live `action_log`. Server-only (served by the item-history API). Content columns follow `action_log` exactly: 90-day redaction by original `at` (rows already redacted in the archive stay redacted), rule (a) on hard purge, and `person.erase` step 5 (§9.4.1, §9.6(c)). |
| `sync_commands` | id (= client command id), tenant_id, user_id, device_id, name, v, build_id, args_hash, client_seq, issued_at (client clock), sent_at (client clock at upload), received_at (server clock), offline_delay_ms (`sent_at − issued_at`, both on the device clock so a constant device-clock offset cancels), status (`applied`/`rejected`/`reconciled`), error_code NULL, root_command_id NULL + root_error_code NULL (for `E_DEPENDENCY_REJECTED`: the first refused command of the chain and its code, rule 14), arg_ids uuid[] NULL (of a refused command: the ids in its args, so a later upload of the same device that needs one of them joins the cascade; server-only, like `args_hash`), id_remap jsonb NULL (`{client_id: server_id}`), action_group_id NULL | Server-written outcome of every uploaded command (§3.4). Replay key: a repeated id returns the stored outcome. Synced down (last 7 days) so the client can drop pending state, apply id remaps and show rejections. |

### 2.10 Meetings, delegation, external channels

| Table | Key columns | Notes |
|---|---|---|
| `meetings` | id, tenant_id, workspace_id, capture_id NULL, title, started_at, ended_at, status (`recording`/`processing`/`ready`/`failed`), summary jsonb, speaker_map jsonb (`{"S1": {person_id\|null, is_owner}}`), marks jsonb (`[{at_ms, kind}]`), notice_version smallint (server-written), calendar_link_id NULL | Decisions and action items are `items` with `meeting_id`. Recording consent is the owner's responsibility (D-054, E8 F8.4): `notice_version` records the recording-notice version in force when recording started, copied by `meeting.start` from the one-time settings acknowledgement `capture_prefs.meeting_recording_notice {acknowledged_at, notice_version}`; there is no per-meeting consent step and no `meetings.consent` column. Recording is refused only if that acknowledgement was never given. |
| `meeting_people` | id (UUIDv5 of tenant + `meeting_people` + meeting_id + person_id), tenant_id, meeting_id, person_id, role, deleted_at | Link table (§2.3 rules; merge policy `deterministic_id`). |
| `delegations` | id, tenant_id, item_id, person_id, channel (`whatsapp`/`email`/`in_person`), delegated_at, expected_by, status (`pending`/`acknowledged`/`done`/`overdue`/`cancelled`), follow_up_policy jsonb, next_follow_up_at, last_follow_up_at, last_reply jsonb NULL (`{at, intent, snippet, wa_message_id}`), outbound_message_id NULL | Waiting-for (F8.3). "Item `waiting` ⇔ an open delegation" is maintained by the delegation commands on the server (§3.4 rule 4), not by independent row writes. |
| `whatsapp_channels` | id, tenant_id, adapter (`cloud_api`/`bridge`), display_number, phone_number_id NULL, waba_id NULL, secret_id → tenant_secrets, webhook_verify_secret_id, payload_key_id → tenant_secrets (per-channel HMAC key for button payloads and `from_e164_hash`, F9.4), status, enabled bool, health jsonb (incl. `number_origin` `migrated_business`: the channel uses the owner's former business number, D-082, F9.2), last_event_at, voice_replies bool, owner_verified_at NULL, agent_allowlist text[] (E.164 numbers allowed to talk to the agent), agent_paused_at NULL (F9.6), capture_allowlist_mode (`owner_only`/`known_people`/`anyone`), capture_mode_auto_downgraded_at NULL (F9.4 spike guard) | Changes of `capture_allowlist_mode`, pause/resume and bridge pairing write `security_events` (§2.2). |
| `whatsapp_contacts` | id, tenant_id, channel_id, e164, wa_id, person_id NULL, last_inbound_at (24 h window), opt_in_status (`unknown`/`opted_in`/`opted_out`; an `opted_out` is written to every channel's row for the number and to `whatsapp_suppressions`, D-088), opt_in_at, opt_in_source (`owner_attested`/`inbound_message`/`keyword`), opted_out_at, daily_capture_count, daily_media_bytes, counters_day date (F9.4 per-sender limits), created_at, updated_at | Unique `(tenant_id, channel_id, e164)`. Never created for a non-allowed sender (F9.4). Server-only; a read-only `opted_out` flag is projected into the person view (§2.13). |
| `whatsapp_messages` | id, tenant_id, channel_id, direction (`in`/`out`), wa_message_id NULL (until sent), from_e164 NULL, from_e164_hash NULL (keyed HMAC-SHA256 with the channel's `payload_key_id` key; set on non-allowed-sender rows, which keep metadata only, F9.4), to_e164, person_id NULL, type (`text`/`audio`/`image`/`document`/`template`/`interactive`), text, media_object_key, template_name, status (`received`/`queued`/`held`/`sent`/`delivered`/`read`/`failed`/`blocked`/`expired`), forwarded bool, reply_to_wa_message_id NULL, delegation_id NULL, pricing jsonb NULL, error_code NULL, idempotency_key NULL, confirmed_at NULL (**server receipt time** of the confirming command, never a client value), confirmed_by_command_id NULL, preview_send_at NULL (slot shown to the owner in the preview), scheduled_send_at NULL (slot computed by the server with `core/whatsapp/sendWindow`), held_reason NULL (`offline_delay`/`late_slot`/`window_closed`/`channel_down`/`budget`), capture_id NULL, ack_capture_ids uuid[] NULL (outbound ack rows: the captures one ack covers, in display order, F9.4), conversation_id NULL, raw jsonb, at | Unique `(tenant_id, channel_id, wa_message_id)` = webhook idempotency; unique `(tenant_id, idempotency_key)` = outbound dedupe (§3.4 rule 12). Server-only. |
| `whatsapp_templates` | id, tenant_id, channel_id, name, language (`ar`/`en`), category, body, variables jsonb, approval_status | Cloud API outbound outside the 24 h window (verify). |
| `whatsapp_send_ledger` | tenant_id, channel_id, day date, sent_count int, last_sent_at, per_recipient jsonb (`{e164: count}`) | PK `(tenant_id, channel_id, day)`. Server-only. Daily caps, spacing and per-recipient caps under a row lock (F9.1, T9.1-08). `per_recipient` keys are purged with the day row after 7 days. |
| `whatsapp_suppressions` | tenant_id, e164_hash (keyed HMAC-SHA256 with a **tenant-level** key, `tenant_secrets` kind `whatsapp_suppression_key`, so the same number hashes identically on every channel), source_channel_id, reason (`opted_out`), created_at | PK `(tenant_id, e164_hash)`. Server-only. **Tenant-wide (D-088):** an opt-out ("وقف") received on any Dawwen WhatsApp channel (Cloud API or bridge) suppresses sends from all of the tenant's channels, and `person.erase` applies to messages on all of them. Checked by send eligibility (F9.5); survives `person.erase` so an opt-out stays effective (§9.6), removed only on an explicit owner request in a full purge. |
| `email_inboxes` | id, tenant_id, address (unique, e.g. `<random>@in.dawwen.toctive.com`, D-014/D-020), workspace_id NULL, allowed_senders text[], status | F1.7. Resolved pre-tenant only through `resolve_email_inbox` (§2.1.1). |
| `email_messages` | id, tenant_id, inbox_id, provider_message_id, message_id_header, from_addr, subject, allowed bool, capture_id NULL, raw_object_key NULL, status (`received`/`captured`/`rejected`), at | F1.7 inbound idempotency (unique `(tenant_id, message_id_header)`). Raw MIME is stored as an object under `t/{tenant}/email/{id}.eml`, not in the row; retention per §9.4. Server-only. |
| `calendar_accounts` | id, tenant_id, user_id, provider (`google`/`microsoft`/`caldav`), account_email, secret_id, status, last_error | |
| `calendars` | id, tenant_id, user_id (owner, from the account), account_id, external_id, name, workspace_id NULL, sync_direction (`read`/`read_write`, default `read`), is_dawwen_target bool (default false), sync_token, push_channel_id NULL, push_token_hash NULL, push_expires_at NULL (Google channel / Graph subscription, server-owned), color | D-068: external calendars are **read** for conflicts; plan blocks are written only to the one calendar per account with `is_dawwen_target=true`, a separate "Dawwen" calendar the app creates (`sync_direction='read_write'` automatically). **D-081: main external calendars have a per-calendar write opt-in**, off by default: the owner sets `sync_direction='read_write'` on a calendar they choose (owner-only command, online, `security_events` `calendar.write_enabled`/`calendar.write_disabled`); only then may Dawwen create or edit events there. An event with attendees, or any change that would notify attendees, is an `external`-tier action (§5.3, D-033) and always needs confirmation, opt-in or not. Turning the opt-in off stops writes immediately and leaves existing events untouched. |
| `calendar_links` | id, tenant_id, user_id (owner, from the calendar), calendar_id, item_id, external_event_id, etag, last_synced_at, origin (`dawwen`/`external`) | |

### 2.11 AI configuration, usage, budget

Column sets follow 03-ai §1.4 (its proposal is adopted); table names follow §2.1 naming (§2.14.1).

| Table | Key columns | Notes |
|---|---|---|
| `ai_task_config` | id, tenant_id, task_key, primary_model NULL, fallback_models text[] NULL, budget_fallback_model NULL, params jsonb NULL (temperature, max_tokens, reasoning), provider_prefs jsonb NULL (`order`, `only`, `ignore`, `sort`; never privacy, which code decides, 03-ai §7.5), prompt_version NULL, max_cost_usd NULL, enabled, updated_by, updated_at | **Overrides only**, NULL = the layer below. Unique `(tenant_id, task_key)`. Defaults live in code (`packages/ai/src/registry/defaults.ts`, owned by 03-ai), so there is no global row (D-002). Effective config = code default ⊕ env ⊕ tenant override (03-ai §1.3), validated against `ai_model_catalog`. For `stt.*`/`tts.*` the model ids are provider-qualified (03-ai §3.1). |
| `ai_model_catalog` | id (UUIDv5 of tenant + model_id), tenant_id (= system tenant for the synced OpenRouter catalog), model_id, kind (`chat`/`embedding`/`transcription`/`speech`), path (`chat`/`audio.transcriptions`/`audio.speech`/`embeddings`), dims int[] NULL (embedding models), capabilities text[], price jsonb, reasoning jsonb NULL (whether the model must think, and the levels it accepts), context_length, has_batch, has_zdr, expires_on date NULL (the last day, when OpenRouter announces one), first_seen, last_seen, deprecated_at | Reference data, RLS variant `system_readable` (§2.1). Written by the `ai.catalog.sync` job under `dawwen_ops`, and at migration time by `seedCatalog()` as `dawwen_owner`. No user content. |
| `ai_usage` | id, tenant_id, user_id NULL, task_key, config_hash, prompt_version, requested_chain text[], served_model, served_provider, generation_id, fallback_depth, override_source NULL, subject_type NULL, subject_id NULL (capture/conversation/job), input_tokens, cached_tokens, cache_write_tokens, output_tokens, reasoning_tokens, audio_seconds, chars (TTS), cost_usd numeric(12,6) NULL, cost_source NULL (`provider_reported`/`estimated`; both NULL = not known, or not yet: a call that broke off gets its cost a little later), latency_ms, ttft_ms NULL, deadline_ms NULL (03-ai §2.1 rule 1), hedged bool (default false; 03-ai §2.1 rule 3), zdr bool + third_party bool (D-027 routing evidence, §9.4, 03-ai §7.5), escalated_from NULL (task key, e.g. `agent.chat` for an `agent.chat.deep` turn) + escalation_rule smallint NULL (03-ai §5.8), status (`done`/`failed`/`cancelled`), error_code, created_at | Every request to a model writes one row (§6.5), so a second try or another model is a second row. **No prompt or completion bodies** (03-ai §7.4). An ordinary table with the index `(tenant_id, created_at)`: at a few hundred rows a day, partitions would cost more than they save. This is 03-ai's `ai_call`. |
| `ai_budgets` | id, tenant_id, period (`month`), period_start, cap_usd, spent_usd (cache, reconciled daily from `ai_usage`), alert_levels int[] (default {50,80,100}), scope (`ai`/`whatsapp`/`ops`, default `ai`), state (`ok`/`warn`/`degraded`/`capped`), escalations_today int (default 0) + escalations_day date (counter resets when the Cairo day changes; 03-ai §5.8/§8.2 pacing guard), escalation_cap smallint (default 4, a hard total of deep escalations per day; halved by the pacing guard, 03-ai §5.8/§8.2/§8.5; the $50 fit holds only at 4, D-026), non_owner_capture_pct smallint (default 10; share of the cap that non-owner WhatsApp captures may use, F9.4), updated_at | NFR cost cap. Unique `(tenant_id, scope, period_start)`. Defaults: `scope='ai'` **$50/month per tenant** (D-026), `scope='whatsapp'` **$10/month** (D-059, spend from `whatsapp_messages.pricing`; final value after the Egypt price check in E9), `scope='ops'` **$10/month** (D-084: prod probes, deploy smoke and staging demos, probes are sized to fit the cap, about 20 runs a night, and **the cap wins over the run count** (D-113); paid with its own OpenRouter key, a `tenant_secrets` row of kind `openrouter_key` labelled `ops`; the synthetic tenant's `ai_usage` rows are summed into the owner tenant's `ops` row, reconciled against that key's usage (verify the OpenRouter key-usage endpoint, SPIKE-04); a capped `ops` budget stops probes and smoke AI calls only), all three shown on the cost dashboard. AI behaviour per state is 03-ai §8.2; `capped` **never stops capture** (§6.4). A capped `whatsapp` budget holds outbound sends (`held_reason='budget'`) and never drops inbound capture. This is 03-ai's `ai_budget`. |
| `ai_usage_rollups` | id, tenant_id, day (Africa/Cairo calendar day), task_key, model NULL (served model; NULL = none answered), workspace_id NULL, calls, failed, cancelled, fallbacks, hedged, input_tokens, cached_tokens, output_tokens, reasoning_tokens, audio_seconds, cost_usd numeric(14,6), estimated (calls with `cost_source='estimated'`, shown "≈"), cost_unknown, latency_p50_ms NULL, latency_p95_ms NULL, computed_at | F0.8 daily rollups (T0.8-08), server-only and derived: the worker job `ai.usage.rollup` (hourly, singleton) deletes a tenant's day and writes it again from `ai_usage` for the last 3 Cairo days, so a recompute is idempotent and late costs (§6.5 late usage fetch) are counted; a job with `{day}` recomputes one day. Unique `(tenant_id, day, task_key, model, workspace_id)` NULLS NOT DISTINCT. Synthetic tenants have no rows. `workspace_id` stays NULL until calls record a workspace (captures, T1.2-03). Retention 2 years after `day`; excluded from export (recomputed from `ai_usage`). |
| `ai_cost_reconciliations` | id, tenant_id (= system tenant), day (UTC day), scope (`ai` = main key vs real tenants, `ops` = ops key vs synthetic tenants), model NULL (OpenRouter's slug; NULL = the day's total), our_calls, our_cost_usd, our_cost_unknown, their_requests, their_cost_usd, drift_usd (ours − theirs), drift_ratio, mismatch bool (> 1 % and > $0.001, F0.8-AC3), checked_at | The daily comparison with OpenRouter's activity (`GET /api/v1/activity`, management key, filtered by the key's SHA-256; completed UTC days only) by the worker job `ai.cost.reconcile` (04:30 Cairo, last 3 UTC days, T0.8-08). Rows of a day and scope are replaced on every run. The worst daily total drift per scope is the gauge `dawwen.ai.cost_drift_ratio`, alert `AiCostDrift`. Unique `(tenant_id, day, scope, model)` NULLS NOT DISTINCT. Retention 400 days; excluded from export. |
| `ai_debug_bodies` | id, tenant_id, ai_usage_id, ciphertext bytea, dek_wrapped bytea, expires_at | D-030: body logging is **off by default**; rows exist only while the owner has opted in (`ai_prefs.debug_bodies`, change logged as `settings.privacy_changed`). Envelope-encrypted like `tenant_secrets`; purged at 7 days (§9.4). Metadata (`ai_usage`) is always written. |

### 2.12 Compliance

| Table | Key columns | Notes |
|---|---|---|
| `retention_policies` | tenant_id, workspace_id NULL, audio_days NULL (NULL = forever; default **30**, D-046), transcript_days NULL, agent_message_days NULL (default **365**, D-047), whatsapp_raw_days default 30, email_raw_days default 30 | Every stored copy maps to one of these knobs in the retention matrix (§9.4). |
| `data_exports` | id, tenant_id, requested_by, scope (`account`/`workspace`), workspace_id NULL, status, object_key, expires_at (archive: 7 days), sha256, download_count int, last_download_at NULL, last_download_device_id NULL | The archive lives 7 days; downloads are single-use short-lived presigned URLs (§9.4). Every download also writes `security_events` `export.downloaded` (device, at): that is the download history shown in the activity log. |
| `deletion_requests` | id, tenant_id, scope (`account`/`workspace`/`person`), target_id, mode NULL (`standard`/`full`, scope `person` only), preview jsonb NULL (counts per table; `full`: the item ids the owner kept selected), requested_at, execute_after (requested + 7 days), executed_at, status (`pending`/`cancelled`/`executed`/`failed`) | Grace period, cancel and execution are shared by account, workspace and person erasure (§9.6(c)). |
| `import_jobs` | id, tenant_id, source (`dawwen`/`todoist`/`keep`/`notion`), status, mapping jsonb (source container → workspace), counts jsonb, source_ids jsonb (source id → created item id, for re-run dedupe), action_group_id NULL, error_code NULL, created_at, finished_at | F0.10 app importers (D-069, T0.10-15). Server-only; `source_ids` is structural (ids only). |

### 2.13 What syncs to devices (sync scope registry)

This table is the **single source** for the PowerSync sync config, the generated client SQLite schema and the server
command executor's table guards. It is encoded in `packages/db/src/registry.ts`; T0.5-04 generates all three from it and
CI fails on drift. A table absent from this list does not exist on devices.

Direction: **both** = synced down; local `core` commands may write it optimistically and upload the *command*
(§3.4) · **down** = synced down, read-only on device (no local command writes it) · **none** = server-only (API on
demand) · **local** = device-only. **Server-owned columns** are never taken from a client: a local command may set
them optimistically for instant UI, and the server's value replaces them on the next checkpoint. The owner
`user_id` and `in_window` (§2.1) are server-owned on every table that has them.

**Buckets.** `user` = `tenant_id` + `user_id` from the JWT, filtered on the row's **own** `user_id` column (every
`user`-bucket table has one, §2.1; bucket filters never join to a parent: a join works, but makes one bucket per
parent row, with a limit of 1 000 per device, SPIKE-02); `tenant` = `tenant_id` (workspace-owned data shared across a
tenant's users; SaaS-later moves it to workspace-membership buckets, gate below); `ref` = system-tenant reference
rows. Rule for choosing: data that belongs to a **workspace** (items and their children, goals, meetings, delegations,
reminders) is `tenant`; data that belongs to **one person's private activity** (captures and everything derived from
them, plans, reviews, agent conversations, audit, own calendars, settings) is `user`. In a single-user tenant (all of
v1, D-002) the two are equivalent; the split is chosen so the SaaS-later gate does not need to re-bucket private data.

**Windows (no clocks in sync rules).** PowerSync re-evaluates bucket membership when a row changes, not as time
passes. A "last N days" window is therefore the server-maintained `in_window` flag (§2.1): the writing command sets
it, and the nightly `sync.window_sweep` job (§3.3) flips it when a row leaves (or, for future-dated rows such as
`calendar_events`, enters) its window. The sync stream filters `in_window = true`; the flip is a row change, so the
row leaves the device. "Copied from parent" windows are set by the same command and by the sweep in the same
transaction as the parent. "All" / "all non-purged" tables have no `in_window` column.

| Table | Dir. | Server-owned columns (never accepted from clients) | Window rule (→ `in_window`) / filter | Bucket |
|---|---|---|---|---|
| `user_settings` | both | — | own row | user |
| `workspaces`, `project_groups`, `projects`, `tags`, `people`, `person_workspaces` | both | `created_by` | all non-purged | tenant |
| `items` | both | `postponed_count`, `last_postponed_at`, `confidence`, `provenance`, `tainted_fields`, `source_capture_id`, `extraction_item_id`, `created_by` (`search_norm`, `title_norm` not synced) | all non-purged (tombstones until the 30-day purge) | tenant |
| `item_tags`, `item_people`, `item_links`, `item_occurrence_overrides` | both | — | all non-purged (parent `items` is unwindowed); link tables carry a deterministic `id` (§2.3) | tenant |
| `item_postponements` | both (insert-only; set-once `deleted_at` of an undo) | — | `at` within 400 days | tenant |
| `item_field_locks` | both | — | all non-purged | tenant |
| `attachments` | both (metadata) | `object_key`, `sha256`, `bytes` | copied from parent (item: always in; capture: the capture's flag) | tenant |
| `captures` | both (metadata) | `upload_state`, `processing_state`, `failure_stage`, `failure_code`, `attempt_count`, `audio_object_key`, `audio_deleted_at`, `processed_at`, `provenance` (derived from the roles of the parts) | `recorded_at` within 90 days, or `processing_state ≠ filed`; a soft-deleted capture (`deleted_at`) stays until its 30-day purge so Recently deleted can restore it (the generated server-only `window_at`) | user |
| `capture_requests` | both (insert-only) | `status` | `created_at` within 30 days | user |
| `transcripts` | down | all | current version only; columns `id, user_id, capture_id, text_clean, language_tags, version`; 365 days | user |
| `extraction_items` | down | all (`decision` included) | 30 days; lean columns (`proposed` minus raw spans, `resolved.quote`, `decision`, `confidence`, `explanation`, `item_id`) | user |
| `extraction_reviews` | both (insert-only) | `status` | `created_at` within 30 days | user |
| `corrections` | both (insert-only) | `embedding_id`, `applied_at` | `created_at` within 365 days (F2.8 "what I learned") | tenant |
| `entity_aliases` | down | all | `weight ≥ 0.2` (F1.3 Franco/alias autocomplete, F4.4, F2.8): the names and their likely variants; weak guesses such as a nickname that several names share (F2.6 Behavior 5, T2.6-02) stay on the server, where routing reads every row | tenant |
| `memory_facts` (projection) | down (+ `memory.accept`/`memory.reject`/`memory.forget` commands) | all | `sensitivity='normal'`, `status IN ('suggested','accepted')`, not deleted; columns `id, user_id, subject_type, subject_id, fact, status, source_item_id, created_at` | user (facts derive from one user's private items) |
| `goals`, `seasons` | both | — | all non-purged | tenant |
| `habits` | both | — | all non-purged | user |
| `habit_logs` | both (insert-only + set-once `deleted_at`) | — | `date` within 400 days | user |
| `calendar_overrides` | both (tenant rows) · down (system rows) | `source`, `created_by`; the system tenant's rows (`source='curated'`) are read-only (RLS variant system_readable, §2.1) | `start_date` within 731 days, and up to 731 days ahead: the previous, current and next Gregorian year, so also the Hijri ones | tenant + ref (system-tenant rows in the shared `reference` stream) |
| `plans` | both | `generated_by_run_id`, `content_provenance` | `period_start` within 60 days, or in the future | user |
| `plan_entries` | both | — | copied from the plan | user |
| `briefs` | down (+ `brief.markPlayed` command sets `played_at`, `listened_ms`) | all except `played_at`, `listened_ms` | `date` within 30 days | user |
| `theme_days`, `capacity_budgets` | both | — | all | user |
| `focus_sessions` | both | — | `state ≠ ended`, or ended within 90 days | user |
| `time_entries` | both (insert-only + set-once `confirmed_at`, `deleted_at`) | `confidence` for `inferred` | `started_at` within 90 days | user |
| `reviews` | both | `status` transitions owned by jobs (`preparing`, `ready`, `failed`), `audio_object_key`, `content_provenance` | all (small) | user |
| `reminders` | both | `status` (only the server fires; snooze and cancel are commands that set it) (`finished_at` not synced) | waiting (`finished_at` NULL: scheduled or snoozed), or `finished_at` (fired/cancelled) within 30 days | tenant |
| `nudge_rules` | both | — | all | user |
| `notifications` | both (`read_at`, `status='dismissed'`, `feedback` only) | `kind`, `title`, `body`, `deep_link`, `payload`, `priority`, `channels`, `dedupe_key`, `sent_at`, `related_entity` | `created_at` within 30 days | user |
| `conflicts` | both (`status`, `snoozed_until` only) | everything else | `status='open'`, or closed within 30 days | tenant |
| `workspace_pulses` | down | all | `period_start` within 26 weeks | tenant |
| `saved_views` | both | — | all | user |
| `agent_conversations` | both (title, archive) | `summary`, `last_message_at`, `tainted_at` | `last_message_at` within 30 days | user |
| `agent_messages`, `agent_tool_calls` | down | all | `created_at` within 30 days | user |
| `action_groups`, `action_log` | down | all | `created_at`/`at` within 7 days | user |
| `sync_commands` | down | all | `received_at` within 7 days | user |
| `meetings`, `meeting_people` | both | `meetings.status`, `summary`, `notice_version` | meetings: `started_at` within 365 days; `meeting_people` copied from the meeting | tenant |
| `delegations` | both | `last_reply`, `next_follow_up_at`, `outbound_message_id` | open, or closed within 90 days | tenant |
| `calendars` | both (`workspace_id`, `color` only; `sync_direction`/`is_dawwen_target` change only through the owner-only online calendar commands `calendar.setTarget` and `calendar.setWriteAccess` (E4 owner names the second), which enforce D-068/D-081) | (`sync_token`, `external_id`, `push_channel_id`, `push_token_hash`, `push_expires_at` not synced) | all | user |
| `calendar_links` | down | all | all non-purged | user |
| `calendar_events` | down | all | `start_at` within −60 … +60 days (F4.6; the sweep turns rows **on** as they enter the forward edge) | user |
| `whatsapp_templates` | down | all | `approval_status='approved'` (F9.5 offline template confirm) | tenant |
| `whatsapp_contacts` (projection) | down | all | columns `id, channel_id, person_id, opt_in_status, last_inbound_at` | tenant |
| `client_commands` | upload-only (PowerSync insert-only table; never synced down); envelope `(id, name, v, args, client_seq, issued_at, device_id, build_id)`, §3.4 rule 15 | — | until uploaded | — |
| `local_kv` (settings of this device alone, JSON by key: `active_scope` of F4.1, T4.1-04; later the F4.7 device keys), `local_drafts` (F1.3 text-sheet autosave, T1.3-06), `local_uploads` (`capture_id`, `kind` `capture_audio`/`attachment`, `attachment_id` NULL, `path`, `bytes`, `sha256`, `state`, multipart bookkeeping; §3.5), `local_action_log`, `local_search` (**derived**, `entity_type, entity_id, workspace_id, norm_text, normalizer_version`, plus an FTS5 virtual table `local_search_fts` over `norm_text` when the SQLite build has FTS5 (verify, SPIKE-01/SPIKE-08); offline search index (F3.5, T3.5-20): never synced and never uploaded, rebuilt from synced rows by the `Repo` and the sync-apply hook with `core/text/normalizeArabic`, rows removed on tombstone, erase and retention, whole table rebuilt when `normalizer_version` changes or after `disconnectAndClear`; sensitive `memory_facts` are never indexed; a **real SQLite table** created by `sync/client` migrations outside the PowerSync-managed views, because FTS5 cannot index a view, §3.4.2), `local_rejected_commands` (commands the server refused with `E_CLIENT_TOO_OLD`/`E_UNKNOWN_COMMAND`/`E_INVALID_ARGS`, kept 30 days and replayed after an app update, §3.4 rule 15), widget snapshot; lock-screen capture sidecar files (`captures/<id>.json`, not a table, §3.5) | local | — | — | — |

Server-only (**none**): `tenants`, auth tables, `devices`, `tenant_secrets`, `security_events`, `idempotency_keys`, `extractions`,
`capture_events` (API projection), `embeddings`, full `memory_facts`, `whatsapp_channels`, `whatsapp_messages`,
`whatsapp_send_ledger`, `whatsapp_suppressions`, `email_inboxes`, `email_messages`, `calendar_accounts`, `ai_*`,
`notification_deliveries`, `scheduled_runs`, `agent_turns`, `agent_tool_call_executions`, `agent_handles`, compliance tables
(incl. `import_jobs`), `imported_history`, `ops.erasure_log`. Older history is fetched on demand through the API.

**SaaS-later gate (multi-user tenants).** The `tenant` bucket and RLS variant `tenant` are correct only while every
tenant has one user. Before any `users.role='member'` account is enabled: (1) every `tenant`-bucket table above
(workspace-owned data, `entity_aliases`, `people`, `person_workspaces`, `corrections`, `conflicts`,
`whatsapp_contacts`, `whatsapp_templates`, `workspace_pulses`) needs workspace-membership RLS (a `workspace_members`
table and a `workspace_member` RLS variant) and bucket filters on membership; (2) every `user`-bucket table gets a
`user_id = current_setting('app.user_id')` RLS check in addition to `tenant_id` — possible without further schema
work because each already carries its own `user_id` (§2.1); (3) `corrections` and `conflicts` are re-examined for
per-user content (a member's correction snippet quotes that member's capture); (4) `embeddings` vector search gets
per-tenant partial HNSW indexes or partitioning by `tenant_id` (shared-index filtered recall, §2.6), re-measured with
the SPIKE-08 recall cases at the expected tenant count. Tracked as a SaaS-later gate in 05-roadmap (05 owner to add).

### 2.14 Consolidated schema register (v1)

§2.2–§2.13 are the single source of truth for the schema. Epic files and 03-ai reference these sections; they do not
define tables or columns. New proposals go to this section first (§2.14.4).

#### 2.14.1 Naming resolutions (binding for every plan file)

| Concept | Name used everywhere | Retired aliases | Notes |
|---|---|---|---|
| Per-call AI usage row | `ai_usage` (§2.11) | 03-ai `ai_call` | Column set = 03-ai §1.4's in full (cycle 3): incl. `ttft_ms`, `cached_tokens`, `cache_write_tokens`, `reasoning_tokens`, `config_hash`, `fallback_depth`, `override_source`, `hedged`, `deadline_ms`, `zdr`, `third_party`, `escalated_from` (+ `escalation_rule`). |
| Learned corrections | `corrections` (§2.6) | 03-ai `ai_correction` | 03-ai's `before`/`after`/`source_text_excerpt` = `ai_value`/`user_value`/`context_snippet`. |
| Monthly AI budget | `ai_budgets` (§2.11) | 03-ai `ai_budget`; 02 `limit_usd`, `hard_stop`, `degrade_policy` | Columns `cap_usd`, `spent_usd`, `alert_levels`, `state`, `escalations_today`/`escalations_day`/`escalation_cap` (03-ai §5.8, §8.2). |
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
| Dawwen target calendar flag | `calendars.is_dawwen_target` (§2.10) | E4 `calendars.is_dawwen` | D-068; per-calendar write opt-in for other calendars is `sync_direction='read_write'` (D-081). |
| Meeting recording notice | `capture_prefs.meeting_recording_notice` (§2.14.2) + `meetings.notice_version` (§2.10) | `meetings.consent`, `capture_prefs.meeting_consent_ack`, E8 `user_settings.meeting_recording_notice` column | D-054; a group field, not a scalar column. |
| User's city | `user_settings.location_city` (§2.2) | E5 `time_prefs.city_id` | One field for display, weather (D-042) and prayer location. |

Epic headers that carry their own "naming reconciliation" notes (E2, E3) should replace them with a link here.

#### 2.14.2 `user_settings` groups

Each group is a `jsonb` column described in `core/settings/groups.ts` with a `v` field for
migrations-in-code (old versions upgraded on read, rewritten on next update). The column holds only the fields that
the user changed; `readSettings` fills in the defaults, and uses the default for a value that this version of the app
does not know. `settings.update {group, patch}` merges per field on the server (so two devices editing different fields
of a group both win, also fields inside an object such as `features`), and rejects unknown fields. `null` in a patch goes
back to the default. It refuses what an offline device may not change: `security_prefs` and turning on
`ai_prefs.debug_bodies` (both need step-up, §4.2, T0.4-17), `ai_prefs.speech_providers` (the API's, T0.9-09), and `feature_flags` (T0.5-18). The
group name of the scalar columns in this command is `general`. Scalar columns: `locale`, `timezone`,
`numerals`, `theme`, `location_city`, `location_lat`, `location_lng`, `religious_features_enabled`, `address_gender`
(`m`/`f`/NULL, optional, D-101, §2.2; proposed by E0 F0.3/F0.9, merged round 3).

| Group | Fields (default) | Proposed by → merged |
|---|---|---|
| `time_prefs` | `work_days` (**default all seven days `{0..6}`, D-097**: the owner works flexibly every day; a future tenant picks their own week in first-run step 7), `weekend_days` (**derived, not stored**: `{0..6} − work_days`, computed by `core/settings`; empty by default, so the "weekend" rules of F3.7/F5/E6 are inactive until someone configures days off), `week_start` (6 = Saturday, D-036), `day_rollover` (`fajr`, D-037), `work_hours` (**default `[{days: [0,1,2,3,4,5,6], start: '09:00', end: '21:00'}]`, D-097** (supersedes the earlier five-day 09:00–17:00 default), owner-editable in the same first-run step 7 "مواعيد الشغل والهدوء" (F4.7); an `end` before the `start` is after midnight; days that are not in `work_days` have no effect; **per-workspace overrides** live on `workspaces.work_days`/`work_hours`, §2.3; the planner, capacity and the F3.7 weekend rule read the effective value `core/settings.effectiveWorkWeek(user, workspace)`), `prayer_method` (`egyptian`), `bare_hour_policy` (`waking_window`; `ask` always asks which reading of a bare 7–11 is meant, F2.4 R03), `week_end_convention` (`last_workday`: the last day of the Sat–Fri week that is in `work_days`, i.e. **Friday** by default, D-097/D-098), `month_end_convention` (`calendar`) | 02, E0 F0.2, E2 F2.4, E4 F4.5, E6 (one `week_start`, not three) |
| `planning_prefs` | E5 `planning_prefs` fields `slack_pct`, `default_estimate_min` (30), `plan_auto_commit` (`off`/`offer`/`on`, default `offer`, F5.1), `plan_weekends`, `brief_days`, `brief_weather` (`false`, opt-in, D-042), `postpone_threshold`, `postpone_police`, `focus_default_min`, `focus_pause_at_prayer`; plus `energy_profile`, `brief_time`, `close_day_time`, `weekly_review_slot` (`{weekday, anchor: 'time', time}` or `{weekday, anchor: 'dhuhr'\|'asr'\|'maghrib'\|'isha', offset_min, fallback_time}`; default Friday after Jumu'ah, D-039: Dhuhr + 90 min, fallback 14:00; `dhuhr` on a Friday means after Jumu'ah, `fallback_time` applies when religious features are off) (E6) | 02, E5, E6 (E6 `default_estimate_min` = this field) |
| `notify_prefs` | `nudge_level` (`normal`), `quiet_hours` (engineering default, owner-editable: `{start: '23:00', end: '07:00'}` every day in the user zone, or `'off'`; matching the F4.3 AC5 example; holds pushes per F4.3, set or confirmed in the same first-run step), `push_previews` (`full`/`minimal`, default `full`, D-043), `push_max_per_day` (12, all classes together, D-044), `capture_confirm_push` (`true`, D-044; capturing device only, D-078; never for `source='whatsapp'` captures, whose in-chat "saved" reply with Undo is the confirmation, D-076; **if that in-chat ack is switched off or fails to send, the capture falls back to the ordinary capture-confirmation push**, D-115), `system_push_max_per_day` (6; class-4 `system` pushes per day, within `push_max_per_day`, F3.7), `long_content_channels` (`[]`; opt-in `email`, `whatsapp_self` for monthly letter, Wrapped and future letters, D-048; **delivery is link-only, D-103**: the message carries a short notice and a deep link that opens the item in the app after sign-in, never the content), `monthly_letter_include_text` (`false`; D-103: when `true`, **only the monthly letter's** text is included in the email/WhatsApp-to-self body; future letters and Wrapped are always link-only and nothing attaches audio), `nudge_windows` (list of `{days, start, end}` in the user zone; **default `[{days: all, start: '09:00', end: '22:00'}]`, D-079**, editable in onboarding and settings, no longer tied to `work_hours`; a nudge outside every window is deferred to the next window start, D-044; the F3.7 weekend rule still applies), `capture_confirm_individual_max` (3 per day, D-077; engineering default, owner-editable) | 02, E3 F3.7 (E3 lists `system_push_max_per_day` as a `user_settings` column; it lives in this group) |
| `religious_prefs` | `features` (`{prayer_anchors, prayer_display, jumuah_block, ramadan_mode, habit_templates, ramadan_stats}`, all `true`; per-feature switches under the master switch, D-038; `prayer_anchors` = planner prayer blocks and prayer-anchored reminders (E5's proposed `prayer_blocks` is this flag), `prayer_display` = next-prayer chip, calendar markers and prayer table, F5.6), `ramadan_mode` (`auto`/`on`/`off`, default `auto`; effective only if the master switch and `features.ramadan_mode` are on), `prayer_buffer_min {fajr…isha}` (15 each; used by the planner and by capacity — replaces E6 `prayer_break_min`), `prayer_quiet_min` (15; post-adhan nudge silence, E3), `jumuah_block_min` (60), `ramadan_profile` (E7 F7.2 structure incl. `work_hours`, `energy_profile`, `brief_time`, `close_day_time`, `capacity_factor`, `iftar_quiet`, `taraweeh`, `suhoor_offset_min`, `last_ten_capacity_factor`, `per_workspace`) | 02, E3, E5 (`prayer_features` → master switch; `taraweeh_block_min`, `ramadan_work_hours`, `ramadan_energy_profile` → `ramadan_profile`), E6, E7 |
| `ai_prefs` | `filing_autonomy` (`cautious`; one suggestion to switch to `balanced` at the D-032 point, ~2 weeks / 100 captures, D-080: fields whose calibration has fewer than ~300 labels stay cautious and the suggestion says so), `autonomy_suggested_at` (NULL), `confidence_overrides` (`{type, workspace, when, people}`: the auto-file limit of that key field, 0 to 1, or NULL = the limit of `filing_autonomy`; the flag and ask limits stay those of `filing_autonomy`, but never above this one), `agent_reply_voice` (`auto`), `tts_voice` (from the TTS bake-off, D-025/D-034), `tts_speed` (1.0), `agent_tone` (`masri`), `address_form` (`enta`, D-034), `qa_include_conversations` (`false`, D-047), `debug_bodies` (`false`, D-030), `speech_providers` (`{elevenlabs: {enabled}, azure: {enabled, region}, google: {enabled}}`, all off, region NULL; the direct speech providers of F0.9; only the API changes them, for the owner, with `settings.setSpeechProvider`, and only the owner's row counts; the keys are in `tenant_secrets`, T0.9-09) | E2 F2.9, E3, F0.9 |
| `capture_prefs` | **Complete field list (round 3, E1/E8/E9 merged):** `local_keep_days` (7), `auto_stop_silence_s` (2.0; range 1.5–4; shared by hands-free recording and car mode, F1.1/F1.9), `car` (`{mic: 'phone'\|'bluetooth' (default `phone`), read_reminders: false, bt_device_ids: []}`, F1.9), `widget_titles` (`{home: true, lock: false}`, F1.4: show task titles in widgets), `desktop` (`{hotkey_text, hotkey_voice, autostart, close_to_tray}`; hotkeys NULL = the per-OS default of F1.8 (`Ctrl+Alt+N`/`Ctrl+Alt+R`, `⌃⌥N`/`⌃⌥R`), `autostart` false, `close_to_tray` true; engineering defaults, owner-editable in Settings → Capture → Desktop), `meeting_recording_notice` (`{acknowledged_at, notice_version}` or NULL; the one-time legal warning, D-054; replaces `meeting_consent_ack`), `unknown_sender_reply` (`{enabled: true, text, alt_contact}`; D-082: a non-allowed sender writing to the migrated business number gets one polite auto-reply with the owner's alternative contact, at most one per sender per 24 h, counted against the WhatsApp cap; `text` has a default per locale), `notify_unknown_senders` (`true`; D-082: the owner gets one notification naming the sender (number, or the person's name if known) and nothing of the message, kept ≤ 24 h, F9.4), `spoken_confirmations` (`false`; F0.9 Accessibility & feedback, T0.9-14: the bundled «تمام، اتسجّلت» after a capture **outside** car mode, which always speaks it; the only synced choice of that section, whose others are device-local) | E1 (F1.1, F1.4, F1.8, F1.9), E8 F8.4, E9 F9.4, E0 F0.9 |
| `security_prefs` | `app_lock` (`true`, D-045), `app_lock_after_min` (5), `lock_screen_capture` (`true`: record without unlock, Inbox only, no data shown, D-045/D-067), `new_device_strong_factor` (`false`; D-109: when `true`, a device signed in by email alone stays restricted until a passkey or an approval from an existing device, with no 24 h expiry; changing it is a Level 2 step-up action, §4.2) | 02, E0 F0.4, E1 |
| `portfolio_prefs` | `hidden_workspace_ids`, `card_order` (`urgency`), `hide_personal_in_work_hours` | E8 F8.1 |
| `shell_prefs` | `onboarding` (`{v, current_step, done[], skipped[]}`; first run, resumable on any device, F4.7), `today_dismissals` (`{card_id: {mode: 'day'\|'permanent', until?}}`, F4.7 Today contract), `addressed_name` (how دوّن addresses the user; default `users.display_name`, F4.7 step 1) | 04 cycle 2, E4 F4.7 |
| `feature_flags` | `flags` (`{[key]: boolean}`, default `{}` = every unfinished feature off); keys are a closed zod enum in `core/flags.ts`, changed by the online-only command `settings.setFlag`, removed within one milestone after the feature's DoD. Flags are per tenant (06-quality §7): `core/flags` reads the tenant `owner` user's row, which is equivalent while tenants have one user (SaaS-later gate, §2.13) | E0 T0.5-18, 06-quality §7 |

#### 2.14.3 Accepted additions register

Every epic proposal, where it was merged, and the migration task that creates it. Enum value sets for
`captures.source`, `capture_requests.kind`, `items.provenance`, `nudge_rules.kind`, `reviews.kind`/`status`, `security_events.kind`, `notifications.class`,
`deletion_requests.scope` are fixed here in full, so later epics never edit the same enum in parallel. The `user_settings` groups exist in code (T0.5-17). Where a row names T0.5-17 for an enum, a projection or a registry entry of a table that does not exist yet, the migration that creates the table creates it, with the full list.

| Addition | Merged into | Migration task | Milestone |
|---|---|---|---|
| `user_settings` groups + master switch (§2.14.2) | §2.2 | T0.4-02 (+ T0.5-17 group schemas) | M0 |
| `captures.source` values `agent_voice`, `future_letter`; `captures.parts`, `provenance='mixed'`, `audio_deleted_at`; server-owned `upload_state` | §2.5 | T0.5-17 (enum), T1.2-03 (columns) | M0 / M1 |
| `nudge_rules.kind` full list | §2.8 | T0.5-17 | M0 |
| `reviews.kind`/`status` values | §2.7 | T0.5-17 | M0 |
| `sync_commands`, `local_action_log` | §2.9, §2.13 | T0.5-06 | M0 |
| `item_postponements`, `item_field_locks` | §2.4 | T4.2-01 (both, migration 0022; the locks were deferred from T0.5-06 because they need `items`) | M1 |
| `items.series_id`/`original_start`/`original_date`, `item_occurrence_overrides` (E4 F4.3 spec) | §2.4 | T4.3-04 | M1 |
| `reminders` (+ generated `finished_at`, enum `prayer`), `notifications` (without `class`/`body_purged_at`/`feedback`), `notification_deliveries`, `scheduled_runs` (enum `scheduled_run_kind`, value `reminder`), enum `notify_channel` | §2.8, §2.13 | T4.3-01 (migration 0023; `scheduled_runs` had no owning task and is created here for reminders; later kinds come with their jobs) | M1 |
| `extraction_reviews`, `capture_requests`, `extraction_items.decision` value `accepted` | §2.5 | T2.9-13 (migration 0028: both tables and the type `extraction_decision` with its full value list, created before `extraction_items`). `captures` came with T1.2-07 (migration 0029), which added the composite foreign keys of `capture_requests.capture_id` and `items.source_capture_id`; the migration that creates `extraction_items` (T2.3-04) adds the one of `extraction_reviews.extraction_item_id` and uses that type | M1 |
| `corrections` columns (`capture_id`, `embedding_id`, `action_group_id`) | §2.6 | T2.8-11 (migration 0033 creates the table with its full column list and the composite foreign key of `capture_id`, since `captures` (migration 0029) came first; the migrations that create `extraction_items` (T2.3-04) and `embeddings` (T3.5-02) add the ones of `extraction_item_id` and `embedding_id`) | M1 |
| `memory_facts.sensitivity`/`created_by`/`deleted_at` + projection | §2.6 | E3 F3.6 migration task | M2 |
| `notifications.feedback`, `workspaces.weekend_active` | §2.8, §2.3 | E3 F3.7 migration task | M2 |
| `agent_messages.parts` types, `tainted` | §2.9 | T3.1 migration | M2 |
| `agent_tool_calls` with its confirmation columns (incl. `turn_id` without its foreign key), enums `agent_risk`, `agent_tool_call_status` (full list) | §2.9 | T3.4-02 (migration 0042; the foreign keys of `conversation_id`, `message_id` and `turn_id` come with the tables they name) | M2 |
| `agent_turns`, `agent_tool_call_executions`, `agent_tool_calls.step_index` (+ the foreign key of `turn_id`), `agent_conversations.tainted_at` (E3 spec, server-only) | §2.9 by reference to E3 F3.1/F3.4 column lists | T3.1-17 | M2 |
| `saved_views` (E4 F4.5 spec) | §2.13 | T4.5-05 | M2 |
| `calendar_events` (incl. `organizer_is_self bool NOT NULL`: computed by the provider adapter on every upsert, `true` when the organizer equals `calendar_accounts.account_email` or the event lives in the `is_dawwen_target` calendar; D-073 taint rule reads only this column; plus `user_id`, `in_window`), `calendar_links.recurring_event_id`/`instance_key` (E4 F4.6 spec) | §2.10 by reference, §2.13 | T4.6-02 | M2 |
| `plans.energy_checkin`, `plans.committed_at`, `plans.commit_mode` (`manual`/`edited`/`auto`) | §2.7 | T5.1-01 | M2 |
| `briefs` | §2.7 | T5.2-01 | M2 |
| `focus_sessions` (incl. `mode` for F6.5 timers) | §2.7 | T5.7-01 | M2 |
| `theme_days.date`/`part`/`deleted_at`, deterministic id | §2.7 | T6.3-01 | M3 |
| `time_entries` columns (immutable + set-once; no running timer, no partial unique index) | §2.7 | T6.5-01 | M3 |
| `capacity_budgets` deterministic id | §2.7 | T6.2-01 | M3 |
| `calendar_overrides` | §2.7 | T7.2-01 (moved M3 → M1 for Ramadan lite, D-040; the T2.4-05 stub provider covers only the gap inside M1) | M1 |
| `seasons` CHECK/status/review_id | §2.7 | T7.2-01 (same migration) | M1 |
| `goals.is_maintenance`/`achieved_at`/`dropped_reason`, metric kinds | §2.7 | T7.1-01 | M3 |
| `habits` columns, `habit_logs.source`/`deleted_at`, `entity_aliases.entity_type` value `habit` | §2.7, §2.6 | T7.3-05 | M6 |
| `conflicts` (E8 F8.2 spec; merge policy `deterministic_id` on `fingerprint`) | §2.13 | T8.2-01 | M3 |
| `workspace_pulses` (E8 F8.5 spec; deterministic id on `(workspace_id, period_start)`), `workspaces.pulse_enabled` | §2.13, §2.3 | T8.5-01 | M3 |
| `meetings.speaker_map`/`marks`/`notice_version`, status `failed`; `delegations.last_reply` | §2.10 | T8.4-01, T8.3 migration | M4 |
| `whatsapp_contacts`, `whatsapp_messages`/`whatsapp_channels` columns | §2.10 | T9.1-02 | M4 |
| `email_messages` (raw MIME as object) | §2.10 | T1.7 migration (E1 owner) | M5 |
| `ai_task_config`/`ai_usage`/`ai_budgets` column sets, `ai_model_catalog`, `ai_debug_bodies` | §2.11 | T0.9-91/92, T0.8-07, T0.8-92 | M0 / M1 |
| `ai_usage_rollups`, `ai_cost_reconciliations` (F0.8 daily rollups and the OpenRouter reconciliation) | §2.11 | T0.8-08 (migration 0029) | M1 |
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
| Owner decisions 2026-12-18: `user_settings.location_city`, `numerals` default `latn`, group `security_prefs`, new fields in `time_prefs`/`planning_prefs`/`notify_prefs`/`religious_prefs.features`/`ai_prefs`/`capture_prefs.meeting_recording_notice` (D-030, D-032, D-034, D-036…D-039, D-042…D-045, D-047, D-048, D-054, D-062) | §2.2, §2.14.2 | T0.4-02 + T0.5-17 (group schemas are created in full in M0) | M0 |
| `memory_facts.status`/`decided_at`, sensitive-category CHECK (D-052) | §2.6, §2.13 | E3 F3.6 migration task | M2 |
| `ai_budgets.scope` (`ai`/`whatsapp`), unique `(tenant_id, scope, period_start)`; `whatsapp_messages.held_reason` value `budget` (D-026, D-059) | §2.11, §2.10 | T0.8-92 (column), T9.1-02 (WhatsApp row and hold) | M0 / M4 |
| `retention_policies` defaults `audio_days=30`, `agent_message_days=365`; `reviews.pinned_at` (D-046, D-047) | §2.12, §2.7 | T0.10-01 (defaults), T7.5 migration (E7 owner) | M0 / M6 |
| `calendars.is_dawwen_target` + CHECK (D-068) | §2.10 | T4.6-02 | M2 |
| ~~`meetings.consent` shape `{ack_version, acknowledged_at}`~~ | — | — | Retired cycle 3: replaced by `meetings.notice_version` + `capture_prefs.meeting_recording_notice` (E8 D-054 model) |
| **Cycle 3 merges** (each epic/03-ai proposal below is merged; epics link to the section) | | | |
| Owner `user_id` on child `user`-bucket tables (`transcripts`, `extraction_items`, `extraction_reviews`, `capture_requests`, `plan_entries`, `habit_logs`, `agent_messages`, `agent_tool_calls`, `action_groups`, `action_log`, `calendars`, `calendar_links`, `calendar_events`); `habits.user_id`; re-bucketing of workspace-owned tables to `tenant` | §2.1, §2.13 | Created with each table by its migration task (rows above); M0 tables in T0.5-06 / T0.5-17 | per table |
| `in_window` on windowed tables + `sync.window_sweep` job | §2.1, §2.13, §3.3 | T0.5-17 (registry window rules), T0.5-04 (stream generation, `core/sync/window.ts`, the sweep job), each table's migration task | M0 |
| `tenants.synthetic` | §2.2 | T0.4-02 (column), T0.4-14 (seed + exclusions) | M0 |
| `auth_verifications.code_hash`/`attempts` | §2.2 | T0.4-02, T0.4-04 | M0 |
| `auth_challenges`, enum `passkey_ceremony` | §2.2, §4.2 | T0.4-05 | M0 |
| Routing-lookup functions + role `dawwen_routing` | §2.1.1, §9.2 | T0.4-03 (role, helper), owning tasks add their function (T0.4-04 refresh, T1.5-02 capture credential, T9.1-02 WhatsApp, T1.7-01 email, T4.6-04 calendar) | M0 … M5 |
| `user_settings` groups `shell_prefs`, `feature_flags`; fields `planning_prefs.plan_auto_commit`, `weekly_review_slot` anchors incl. `dhuhr` + `fallback_time`, `notify_prefs.nudge_windows`, `religious_prefs.features.prayer_display`, `capture_prefs.meeting_recording_notice`/`notify_unknown_senders` | §2.2, §2.14.2 | T0.5-17 (group schemas are created in full in M0) | M0 |
| `captures.source` value `shortcut`; `capture_requests.kind` value `audio_missing`; command `capture.reportAudioMissing`; failure codes `E_NO_ZDR_PROVIDER`, `E_AUDIO_MISSING` | §2.5, §3.4 | T0.5-17 (enums), T1.2-07 (command) | M0 / M1 |
| `local_uploads.kind`/`attachment_id` (local-only) | §2.13, §3.5 | F1.2 uploader task (E1 owner names it; local-only, no server migration) | M1 |
| `items.provenance` value `import`; `items.tainted_fields`; `plans`/`briefs`/`reviews.content_provenance` | §2.4, §2.7, §9.3 | T0.5-17 (enum), T3.2-16 (taint inheritance writers) | M0 / M2 |
| `entity_aliases.provenance`/`confirmed_at` | §2.6 | migration 0021 of T4.1-03, which creates the table (writers of `external` and `alias.confirm`: T2.6-02) | M1 |
| `ai_model_catalog.path`/`dims`; `ai_usage.cache_write_tokens`/`reasoning_tokens`/`hedged`/`deadline_ms`/`zdr`/`third_party`/`escalated_from`/`escalation_rule`; `ai_budgets.escalations_today`/`escalations_day`/`escalation_cap` (**default 4**)/`non_owner_capture_pct` | §2.11 | T0.9-91 (catalog), T0.9-92 / T0.8-07 (usage), T0.8-92 (budget) | M0 |
| `plans.committed_at`/`commit_mode` (in the §2.7 row) | §2.7 | T5.1-01 | M2 |
| Deterministic ids: weekly `plan_entries`, period-kind `reviews`; `action_groups.source_ref` `weekly_commit` | §2.7, §2.9 | T6.1-01 | M3 |
| `actions.undo {group_id, entity_ids?}`; `POST /v1/actions/:groupId/redo`; `capture.returnToReview` undo-then-review semantics | §3.4 rules 12–13, §4.1, §5.4 | T3.4-01 (engine), T2.7-03, T2.7-07, T3.4-14 | M1 / M2 |
| `agent_tool_calls.not_before`, status `cancelled`, command `actions.cancel_send` | §2.9 | T3.4-06 | M2 |
| `POST /v1/stt/utterance` | §4.1 | T3.5-18 | M2 |
| `meetings.notice_version` (replaces `meetings.consent`) | §2.10 | T8.4-01 | M4 |
| `whatsapp_channels.payload_key_id`/`agent_paused_at`/`capture_mode_auto_downgraded_at`; `whatsapp_contacts` per-sender counters; `whatsapp_messages.from_e164_hash`/`ack_capture_ids`, `from_e164` nullable; `whatsapp_send_ledger`, `whatsapp_suppressions` | §2.10 | T9.1-02 | M4 |
| `calendars.push_channel_id`/`push_token_hash`/`push_expires_at` | §2.10 | T4.6-02 | M2 |
| `security_events.kind` values for WhatsApp capture mode/bridge pairing/agent pause, email inbox, calendar account, meeting notice | §2.2 | T0.5-17 (enum in M0); writers T9.4-01, T9.3-07, T9.6-07, T1.7-06, T4.6-04, T8.4-07 | M0 |
| `data_exports.scope`/`workspace_id`/download counters; `deletion_requests.scope='person'`/`mode`/`preview`; `import_jobs` | §2.12 | T0.10-03, T0.10-13, T0.10-15 | M3 / M7 |
| **Round-2 merges (2026-12-18)** | | | |
| `ops.erasure_log` (replaces `ops.deleted_tenants`) + off-database B2 ledger copy + `ops:erasure-replay` | §2.1.1, §8.2, §9.2, §9.4.1 | **T0.10-19** (table, B2 copy, replay, `retention_purge` writer) M1; T0.10-13 (`person_erase` writer) M3; **T0.10-18** (`workspace_delete`/`tenant_delete` writers + replay handlers) M7 | M1 / M3 / M7 |
| `imported_history` (E0 F0.10 archive audit rows) | §2.9 | T0.10-07 (table + writer), T0.10-11 (id remap) | M7 |
| Link tables `item_tags`, `item_people`, `item_links`, `person_workspaces`, `meeting_people`: deterministic `id` + `deleted_at`, merge policy `deterministic_id` | §2.3, §2.10, §3.4 rule 11 | Registry entries in T0.5-17 (M0); columns in each table's creating migration: T4.2-01 (`item_tags`), T4.4-01 (`item_people`, `person_workspaces`), the `item_links` migration (E4 owner names it), T8.4-01 (`meeting_people`) | M0 / M1 / M4 |
| `security_events.kind` values `auth.step_up_verified`, `auth.step_up_failed`, `auth.new_device_sign_in`, `auth.signing_key_rotated`, `whatsapp.agent_allowlist_changed`; `auth_verifications.purpose` value `step_up` | §2.2, §4.2 | T0.5-17 (enum in M0); writers: the F0.4 step-up middleware (E0 owner names the task; tests in T0.4-11), T9.6-01 (allowlist) | M0 |
| `time_prefs.work_hours`, `notify_prefs.quiet_hours` defaults | §2.14.2 | T0.5-17 (group schemas) | M0 |
| **Round-2 owner decisions (D-075…D-096) and merged review items (2026-12-18)** | | | |
| `notify_prefs.nudge_windows` default 09:00–22:00 every day (D-079, no longer `work_hours`), `notify_prefs.capture_confirm_individual_max` (D-077), `capture_confirm_push` capturing-device-only and never for WhatsApp captures (D-076, D-078) | §2.14.2, §7.1 | T0.5-17 (group schemas), T3.7-14 | M0 / M2 |
| `capture_prefs.unknown_sender_reply`, `notify_unknown_senders` default `true` with sender-only notification (D-082) | §2.14.2, §9.4.1 | T0.5-17 (schema), T9.4 migration/job (E9 owner names it) | M0 / M4 |
| `whatsapp_suppressions` PK `(tenant_id, e164_hash)` with a tenant-level hash key (`tenant_secrets` kind `whatsapp_suppression_key`), `source_channel_id` (D-088) | §2.10 | T9.1-02 | M4 |
| `ai_budgets.scope='ops'` ($10, D-084) + ops OpenRouter key row | §2.11 | T0.8-92 (scope), T0.8-18 (ops key and cap; 06-quality §2.7) | M0 |
| `calendars.sync_direction='read_write'` per-calendar opt-in on non-Dawwen calendars, command `calendar.setWriteAccess`, `security_events.kind` `calendar.write_enabled`/`calendar.write_disabled` (D-081) | §2.10, §2.2, §2.13 | T4.6-02 (column semantics), E4 owner names the command task | M2 |
| `memory_facts` sensitive rows via command `memory.addSensitive` (D-090) | §2.6 | E3 F3.6 migration task | M2 |
| `devices.scope='probe'`, `security_events.kind` `device.probe_credential_issued`/`_rotated`/`_rejected`, §4.2 "Probe credential" | §2.2, §4.2 | T0.4-16 (06-quality §2.7.1) | M0 |
| `GET /v1/ai/models` | §4.1 | T0.9-06 | M1 |
| `GET /v1/ai/samples`, `POST /v1/ai/try` ("Try this model", `override_source='settings_try'`) | §4.1 | T0.9-08 | M1 |
| `GET /v1/ai/speech-providers`, `PUT /v1/ai/speech-providers/:provider`, `PUT/DELETE /v1/ai/speech-providers/:provider/key`, `POST /v1/ai/speech-providers/:provider/test`; `tenant_secrets` kind `speech_key:<provider>`; `ai_prefs.speech_providers` | §4.1, §2.2, §2.14.2 | T0.9-09 | M1 |
| `local_drafts` (local-only) | §2.13 | T1.3-06 | M1 |
| `local_kv` (local-only key-value table of device settings) | §2.13 | T4.1-04 | M1 |
| **Round-4 merges (E3 pending proposals, 2026-12-18)** | | | |
| `agent_handles` (server-only handle → UUID map, F3.2 Behavior 3a) | §2.9, §2.13 (server-only list), §9.4.1 | T3.2-20 | M2 |
| `local_search` + FTS5 `local_search_fts` (local-only derived search index, F3.5) | §2.13 (local list), §3.4.2 | T3.5-20 | M1 |
| SSE event `turn.restarted {turn_id, tier}` | §4.3 | T3.1-01 | M2 |
| **Merge pass `T0.5-26` (2026-12-20)** | | | |
| `extraction_items.resolved.quote` (jsonb key + lean projection, E8 F8.4) | §2.5, §2.13 | T0.5-17 (projection), E8 F8.4 tasks (writer) | M0 / M4 |
| `whatsapp_channels.health.number_origin` (jsonb key, E9 F9.4) | §2.10 | T9.2-14 | M4 |
| View `reporting.ai_budgets_current` (06-quality §8.1) | §9.2 | T0.8-15 | M0 |
| `captures.source` value `onboarding_test` (E4 F4.7) | §2.5 | T0.5-17 (enum), T4.7-11 (writer) | M0 / M1 |
| **Round-3 merges (review round 1 of the plan, 2026-12-18)** | | | |
| `captures.deleted_at`, commands `capture.delete` / `capture.restore` / `capture.reclassify` (§3.4 rule 12), erasure-ledger kind `item_purge` | §2.5, §3.4, §2.1.1 | T0.5-11 (Recently deleted), T1.1-06 (delete/restore), T1.6-12 (`capture.reclassify`), T0.10-19 (ledger kind) | M1 / M5 |
| `user_settings.address_gender` (`m`/`f`/NULL scalar = D-101 male/female/unset; no seeded value) | §2.2, §2.14.2 | T0.4-02 (column), T0.5-17 (schema) | M0 |
| `calendar_events.organizer_is_self` | §2.14.3 row above | T4.6-02 | M2 |
| `capture_prefs` complete field list (`auto_stop_silence_s`, `car`, `widget_titles`, `desktop`) | §2.14.2 | T0.5-17 (group schema) | M0 |
| `client_commands.v`/`build_id`, `sync_commands.v`/`build_id`, local-only `local_rejected_commands`, error codes `E_CLIENT_TOO_OLD`/`E_UNKNOWN_COMMAND`/`E_INVALID_ARGS` (§3.4 rule 15) | §2.9, §2.13, §3.4 | T0.5-25; T0.5-06 creates `sync_commands` | M0 |
| `memory_facts.created_by` single shape for owner-instructed facts (`ref.via`, `ref.confirmed`); AI-exclusion rule for sensitive facts | §2.6 | E3 F3.6 migration task, T3.6-03 | M2 |
| `agent_turns.model_messages` lifecycle (nulled at terminal state) | §9.4.1 | T3.1-17 | M2 |
| `captures.failure_code` value `E_MEDIA_REJECTED` (sandbox refusal, §8.1.2); `sandbox` and `egress-proxy` services; error codes of §3.4 rule 15 | §2.5, §8.1, §8.1.2 | T0.5-17 (enum), T0.6-17/T0.6-18 (Compose) | M0 |
| **Round-3 owner decisions (D-097…D-119) and merged review items (2026-12-18)** | | | |
| `time_prefs.work_days` (default all seven, D-097), `time_prefs.work_hours` default 09:00–21:00 every day, `weekend_days` derived (empty by default), `workspaces.work_days`/`work_hours` per-workspace overrides, `week_end_convention` = last workday (Friday by default, D-098) | §2.3, §2.14.2 | T0.4-02 (workspace columns), T0.5-17 (group schema, `effectiveWorkWeek`) | M0 |
| `devices.form_factor`, layout classes (`useWindowClass()`), SPIKE-16 (D-100) | §1, §2.2, §10.1 | T0.5-17 (enum), `packages/ui` layout primitives (E0 F0.3 owner names the task), SPIKE-16 | M0 |
| `memory_facts.ai_use_allowed`, command `memory.setAiUse` (D-102) | §2.6 | E3 F3.6 migration task | M2 |
| `notify_prefs.monthly_letter_include_text`, link-only off-app delivery (D-103) | §2.14.2, §7.1 | T0.5-17 (schema), E7 delivery task | M0 / M6 |
| `item.markFieldTrusted` / "ده كلامي" retired (D-104) | §2.4, §9.3 | E3/E4 owners drop the task; T3.4-91 clearing cases reduced | M2 |
| `devices.restricted_until`, `security_prefs.new_device_strong_factor`, error `E_DEVICE_RESTRICTED` (D-109) | §2.2, §2.14.2, §4.2 | T0.4-02 (column), T0.5-17 (field), T0.4-11 (tests) | M0 |
| Failed-capture retention split: owner's own audio kept until processed or discarded, third-party audio 30 days (D-110) | §9.4.1 | T0.10-08 (canary timings), E2 F2.1 purge task | M1 |
| Backup-outage wording "pause archiving" (D-111), owner-run interactive restore drill (D-112) | §8.2 | T0.6-04/T0.6-06, T0.6-12 runbook, `tools/scripts/restore-drill.sh` | M0 |
| `reviews.status` carries future-letter states (D-117); Coolify team-wide token default (D-118); ops probe count (D-113); `النهارده` before Fajr (D-114); WhatsApp ack fallback (D-115); account-deletion provider failure (D-116) | §2.7, §8.4, §2.11, §7.3, §2.14.2, §9.4 | existing owning tasks (T7.5-01, T0.6-15, T0.8-18, T2.4 resolver, T9.4, T0.10-03) | M0–M6 |

Tables whose full column list lives in an epic spec (`agent_turns`, `agent_tool_call_executions`,
`item_occurrence_overrides`, `calendar_events`, `saved_views`, `conflicts`, `workspace_pulses`) are accepted as
specified there, with the cycle-3 additions above (`calendar_events.user_id`, `in_window` where windowed); renames or
column changes go through §2.14.4.

#### 2.14.4 Schema freeze and change process

- **M0 schema freeze (v1):** §2.2–§2.13 and §2.14.3 are complete, and the M0-owned migrations exist. A table gets its
  registry entry together with its migration, because an entry without a table cannot be tested; `pnpm check:tables`
  then compares the entry with §2.13, so the code cannot leave the frozen plan unnoticed. Later milestones only add tables
  and columns already in this register (expand-only migrations, T0.7-06 checker). This is an M0 exit criterion.
- **New proposals:** an epic adds a row to "Pending proposals" below with the owning task; the 02 owner merges it
  into §2.2–§2.13 and §2.14.3 before the task starts. Epic text then references the section, never a private
  column list.
- **Task T0.5-17 (E0): schema registry merge** — `packages/db/src/registry.ts` (one entry per existing table: bucket,
  owner column, window rule, merge policy, retention and content columns), the settings groups in
  `core/settings/groups.ts`, and the CI checks that every Drizzle table has an entry and that the entries agree with
  §2.13. The enums, `routing_lookup` keys and taint fields of a later table arrive with its migration. (`T0.5-16` is
  desktop SQLCipher, M1.)
- **Plan-lint rule:** `plan-lint` fails if an epic or 03-ai marks a table, column, enum value, settings field, route or
  command as "proposed", or leaves a "note for the 02 owner". List a new one under "Pending proposals" below instead. Every Postgres
  role name used in any plan file must be a row of the §9.2 role table.

**Pending proposals.** The merge pass `T0.5-26` (2026-12-20) replaced the last markers by links to the sections
above and merged the four that were still missing (the 2026-12-20 rows of §2.14.3). Since then:

| Proposal | Owning task | Section | Why | Status |
|---|---|---|---|---|
| Offline command `reminder.update {id, patch, undo_fired?}` | T4.3-03 | §3.4.1 Reminders | The reminder picker edits a reminder's time offline (T4.3-03 task row: "create/update/snooze/cancel"); its inverse is the undo of the edit | Built in PR #221; needs the 02 owner's (CODEOWNERS) approval |
| Offline commands `reminder.unsnooze {id, undo_fired?}` and `reminder.restore {id}` | T4.3-03 | §3.4.1 Reminders | The inverses of `reminder.snooze` and `reminder.cancel`: the undo engine (T3.4-01) checks an inverse like an upload, so it must be an offline command (as `items.unlockField` is for the priority lock) | Built in PR #221; needs the 02 owner's (CODEOWNERS) approval |
| Offline commands `items.setRecurrence {id, rrule}`, `occurrences.materialize {series_id, original_start}`, `occurrences.override {series_id, original_start, patch}`, `items.splitSeries {series_id, from, new_series_id, patch}`, and their undo `occurrences.updateOverride {id, patch}`, `occurrences.reassign {id, series_id, patch?}` and `items.joinSeries {id, fields?} | {made}`; error code `E_RECURRENCE`; column `items.split_from_id` (§2.4); `CommandContext.issuedAt` (the device's clock, at most `received_at`), from which a rule «من آخر مرة» counts | T4.3-04 | §3.4.1 Items | F4.3 Behavior 3: repeating a task, «عدّي المرة دي», moving one occurrence and «دي والجاية» work offline like the other item fields, and each is undone by one undo (F4.3-AC9) | Built with T4.3-04; needs the 02 owner's (CODEOWNERS) approval |

Rejected proposals, with the replacement to cite:

| Proposal | Decision | Cite instead |
|---|---|---|
| E5 `time_prefs.city_id` | Rejected: duplicates `user_settings.location_city` (D-042) | §2.2 `location_city` |
| E5 `religious_prefs.prayer_blocks` | Rejected: same switch as `features.prayer_anchors` | §2.14.2 `religious_prefs.features.prayer_anchors` |
| E5 `religious_prefs.prayer_display` as a top-level field | Merged as `features.prayer_display` (all per-feature switches live in `features`) | §2.14.2 |
| E8 `user_settings.meeting_recording_notice` as a scalar column | Merged as a `capture_prefs` field (every setting lives in a group, §2.14.2) | §2.14.2 `capture_prefs.meeting_recording_notice` |
| E4 `calendars.is_dawwen` | Renamed | §2.10 `calendars.is_dawwen_target` |
| E0 "`ai_model_catalog` as a deployment JSON file" | Rejected earlier by ADR-16 | §2.11 |
| `extraction_items.quote_range` | Not needed: E8 locates `source_quote` in the stitched clean transcript at use time, no column | E8 F8.4 |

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
| ElectricSQL + TanStack DB | Since TanStack DB 0.6 via `@tanstack/offline-transactions` (verify); Electric itself is read-path only, writes via our API | Expo starter exists (verify) | Yes (web-native) | Yes (Apache-2.0) | Newer offline-write path; persistence adapters young; query model ties UI to TanStack DB. Strong runner-up, but **not** the fallback: TanStack DB is collection-based, not SQL, so using it needs a third `Repo` implementation (§3.3). |
| Zero (Rocicorp) 1.x | **No** — writes are rejected while offline (official docs, open bug) | Yes (kvStore adapter) | Yes | Yes (`zero-cache`) | Disqualified: violates "never lose a thought" for edits made offline. |
| Triplit | Yes | Partial (verify) | Yes | Yes | Own database model, not Postgres-native; would duplicate Drizzle schema. Rejected. |
| Custom (SQLite + change log + pull/push API) | Yes | Yes | Yes | Yes | Full control, but we would rebuild checkpointing, partial replication, resumable streams and web persistence: months of work and the most bug-prone part of the product. Kept as the **web/desktop fallback only**, reusing PowerSync's SQLite shape and the same `Repo` (§3.3). |

### 3.3 Decision: PowerSync Open Edition, self-hosted (ADR-03)

Rationale: the only mature option with durable offline writes on all three Expo targets that leaves writes in our
own NestJS API (single validation path, RLS, `core` commands). Postgres logical replication → PowerSync service →
clients; clients' command outbox → `POST /v1/sync/upload` → `core` command re-executed on Postgres (§3.4). Its licence
was FSL when it was accepted (D-021) and is **Apache-2.0 since 1.28.0** (SPIKE-02), so never an older one. PowerSync runs as a separate service in
the Compose resource, not linked into our code. **Fallback if SPIKE-01 fails on web or Tauri (decided here;
ADR-03): option (a), a custom SQLite client for web and desktop only, behind the same `Repo` and the same command
outbox.** iOS/Android stay on PowerSync. `core` commands are written against a SQL `Repo` whose client implementation
sits on a thin `SqlDriver` interface; PowerSync's SQLite and wa-sqlite (OPFS/IndexedDB, with the encryption path of
§9.1) are two drivers under the *same* client `Repo`, so there are still exactly two `Repo` implementations (client
SQLite, server Drizzle), one contract suite, one generated client schema, the same `client_commands` upload-only
outbox, local-only tables, local FTS5 and upload connector. Only the replication half is rebuilt: a checkpointed delta
endpoint `GET /v1/sync/pull` on `apps/api`, generated from the same registry (§2.13 bucket, window and projection
rules), plus a client applier that replaces optimistic rows when the covering checkpoint arrives. **Option (b),
Electric + TanStack DB, is rejected as the fallback:** TanStack DB is collection-based, not SQL, so it would need a
**third** `Repo` implementation with its own contract suite, a different offline-write queue (no `client_commands`
upload-only trick), no local-FTS or SQLCipher story, and web/desktop would then run a different data layer than
native. **Cost, in the plan now:** `T0.5-20` (pull endpoint, checkpoint format, generated stream rules; L) and
`T0.5-21` (wa-sqlite driver, applier, local FTS and local tables, the §3.4 conflict matrix and contract suite on that
driver; L), roughly 3–4 weeks of supervised agent work in relative terms (D-011). Both are **conditional**: E0 F0.5
lists them so M0 can be re-planned, and they start only on a SPIKE-01 web/Tauri no-go. **Decision deadline:**
SPIKE-01's web and Tauri legs and SPIKE-02 cases 1–3 report go/no-go **before `T0.5-06` (command executor) and
`T0.5-07` (client write path and UI) start**, so a failure is known before those are built; 05-roadmap M0 gets a
checkpoint "SPIKE-01 web/desktop verdict" and the forecast carries the T0.5-20/21 contingency (05 owner to add; the
230-point M0 estimate has none today). A no-go on **native** PowerSync is outside this fallback and reopens ADR-03.

Shape:
- Postgres `wal_level=logical`; publication `powersync` on synced tables; dedicated `powersync_repl` role
  (REPLICATION, SELECT on synced tables only, through a policy on each of them). **A published table without that policy is copied as empty, with only a warning, and existing devices then delete their rows** (SPIKE-02), so every
  migration run writes the publication, the policies and the rights from the registry (`packages/db/src/replication.ts`),
  `pnpm db:lint` compares them, and a test reads every published table as `powersync_repl` (T0.5-04).
- PowerSync bucket storage in a separate database `powersync_storage` on the same Postgres cluster (SPIKE-02). It
  holds **whole rows**, also columns that no stream selects, and keeps deleted text until the service's `compact`
  command runs, every night (§9.4.1).
- **Replication-slot WAL bound.** PowerSync's logical slot pins WAL while the `powersync` service is down, stuck or
  rebuilding, and that WAL sits on the shared LUKS volume with audio and the pgBackRest spool (§9.1); unbounded, it
  would stop Postgres and capture with it. T0.6-04 sets **`max_slot_wal_keep_size`** (start at 15 GB, sized in SPIKE-06 against the volume
  and the measured WAL rate; never below 10 times the synced tables, because a full copy writes about 5 times their size
  as WAL and a limit that cuts it off makes the service copy again for ever, SPIKE-02), so Postgres invalidates the slot rather than filling the
  disk. F0.8 alerts (06-quality owns the rule): retained slot WAL > 2 GB, or slot `active = false` for > 30 min, or
  slot `wal_status` = `unreserved`/`lost`. Runbook "invalidated PowerSync slot" (T0.6-12): start `powersync`: it
  replaces the slot and copies everything again by itself (SPIKE-02); if it does not, stop it, drop the slot, **drop
  and recreate `powersync_storage`** and start it; clients re-sync; pending client commands are unaffected because
  they live in each device's upload queue, not in bucket storage. The **WAL archive backlog** has its own independent
  bound and degradation order (§8.2 "Archive-failure policy"); the two limits are budgeted together (§8.2, with the
  object-store quota of §8.1) so neither can fill the volume.
- Sync config (Sync Streams, `config: {edition: 3}`) in `infra/powersync/`, generated from the table
  registry (§2.13, `packages/db/src/registry.ts`) so a synced table cannot be added without a stream entry. Column
  projections (e.g. `memory_facts`, `whatsapp_contacts`, `transcripts`) use column selection in the stream query. Any
  change to the streams makes every device download its data again, so it goes out with a release, not casually.
  Stream filters use only the row's own columns (`tenant_id`, `user_id`, `in_window`, status columns) and JWT claims:
  no joins to a parent and no `now()`.
- **Time windows = `in_window` + sweep.** Bucket membership is re-evaluated when a row changes, not on a clock, so
  every windowed table carries the server-maintained `in_window` flag (§2.1, §2.13). The writing command computes it
  with `core/sync/window.ts`; the pg-boss cron job **`sync.window_sweep`** (nightly, 03:30 Africa/Cairo, singleton,
  per tenant under `withTenant`) recomputes it for rows whose window edge has passed (both directions: rows ageing out
  and future-dated rows such as `calendar_events` entering), and propagates the flag to "copied from parent" children
  in the same transaction. Batches of ≤ 5 000 rows per table per transaction keep WAL bursts small. A metric counts
  flips per table (`dawwen.sync.window_flips`); an alert fires if the sweep has not completed in 26 h. A job that failed
  on its last try waits 90 days in the queue `dead_letters`. Built so far (T0.5-04): windows by the row's own moment. The first
  table whose flag is copied from its parent (`attachments`, `plan_entries`, `meeting_people`) or depends on a status
  extends the registry and the sweep in its migration task.
- Auth: `apps/api` issues short-lived (10 min) RS256 JWTs and serves JWKS at `/.well-known/jwks.json`; PowerSync
  validates via `client_auth.jwks_uri`. The private key is an `api`-only Coolify secret with a `kid`, a
  rotation runbook and an emergency-rotate procedure (§8.4); PowerSync's JWKS cache lifetime (5 minutes, SPIKE-02)
  sets the rotation overlap. **Two audiences, never one token for both** (§4.2): the PowerSync token from
  `GET /v1/sync/token` has `aud=powersync` only (`sub`=user_id, `tenant_id`, no API scope); API access tokens have
  `aud=api`. The API rejects any token whose `aud` is not exactly `api`, so a token leaked from the PowerSync service
  (third-party code, its logs or memory) cannot call API routes. PowerSync is configured to accept only
  `aud=powersync` (`client_auth.audience`).
- The synced tables of the client (`packages/sync/src/client/synced-tables.gen.ts`) are **generated** with the streams
  from the Drizzle schema and the registry (`pnpm sync:config`); CI fails on drift (`pnpm check:sync`).

### 3.4 Write path and conflict resolution (ADR-15: upload commands, not row CRUD; D-072)

**Model.** Clients upload **commands**, not row-level CRUD. A client write is always a `core` command
(`items.complete`, `items.postpone`, `review.decide`, `settings.update`, …) executed against the local SQLite for
instant, offline UI. In the same PowerSync write transaction the command inserts one row into the upload-only table
`client_commands(id, name, v, args jsonb, client_seq, issued_at, device_id, build_id)` (`v` = the command's schema version, `build_id` = the app build, rule 15). The upload connector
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
3. **The command registry is the allow-list.** Only commands registered in `core` with `clientCallable: true` **and
   listed in the offline write inventory (§3.4.1)** are accepted; args must pass the command's zod schema; each command declares which tables/columns it may touch, and
   **server-owned columns** (§2.13) are never set from args. Unknown commands or invalid args → rejected and logged, and (rule 15) the client keeps the command and never drops it.
4. **Invariants on current state.** The command's `core` validators run against Postgres inside the transaction
   (enum transitions, goal level/period containment, workspace shares ≤ 100 %, tenant/workspace FK match, waiting ⇔
   open delegation). Outcome per command: `applied`; `reconciled` (the command's own declared semantics adapted it
   to current state, e.g. `timer.start` ended another device's open session; `capacity.set_share` clamped and raised
   a conflict note); or `rejected` with a typed `error_code`. The outcome is written to `sync_commands` and syncs
   down; a `sync_rejected` notification is raised only if user-visible data was lost, or when a command waits for an update (rule 15).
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
11. **Natural keys declare a merge policy** in the table registry (`packages/db/src/registry.ts`), used by the
    executor when a create command meets an existing row with the same natural key:
    - `deterministic_id` — the id is UUIDv5 of `(tenant_id, table, natural key)`, computed identically by device and
      server, so "create" on both sides targets one row and merges by rule 2. **On the device the merge is `Repo`
      SELECT-then-INSERT/UPDATE inside one write transaction, not an SQLite upsert** (§3.4.2: synced tables are
      PowerSync views without `ON CONFLICT`, verify SPIKE-01). Used for `user_settings`, `plans`,
      `briefs`, `capacity_budgets`, `theme_days`, `nudge_rules`, `item_field_locks`, recurrence occurrences,
      `conflicts` (fingerprint), `workspace_pulses`, computed `calendar_overrides`, `ai_model_catalog`, and the
      link tables `item_tags`, `item_people`, `item_links`, `person_workspaces`, `meeting_people` (§2.3: a create
      that meets a soft-deleted row of the same id clears `deleted_at`; two adds of the same link are one row).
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
      `extraction_items.decision` and filing (F2.9; offline decisions from Inbox › Needs review).
    - `capture.returnToReview {capture_id}` / `capture.reprocess {capture_id, from_stage}` → `capture_requests`
      row, then `processing_state` and a pipeline job (F2.7 offline undo, F2.1 re-transcribe). `returnToReview`
      first undoes the capture's live pipeline group if it is not already undone (same derive/validate path as
      `actions.undo`, rule 13) and then sets `needs_review`, in one transaction, so "تراجع وأعيد التصنيف" is never
      half-applied.
    - `capture.reportAudioMissing {capture_id}` (F1.2 startup reconciler: a `local_uploads` row whose file is gone)
      → `capture_requests` row (`kind='audio_missing'`), then `upload_state='failed'`,
      `failure_code='E_AUDIO_MISSING'` and an owner notification, unless the server already holds the audio
      (`upload_state='stored'`), in which case it is a no-op.
    - `capture.delete {capture_id}` / `capture.restore {capture_id}` (F1.1 save-toast "احذف التسجيل", F0.5 Recently
      deleted; §2.5 soft delete) → set / clear `captures.deleted_at`, soft-delete / restore the items of the
      capture's pipeline action group in the same group (one undo step), and for `restore` re-enqueue processing
      from the first unfinished stage. The audio is never touched by either command.
    - `capture.reclassify {capture_id, part_ix, role}` (F1.6 "ده بتاعي", `role ∈ {self, external}`; **full session
      only**, never a capture credential, the device app unlocked) → updates `captures.parts[part_ix].role`, recomputes
      `captures.provenance` and writes the action group. It is **the only way an `external` part becomes `self`**
      (the monotonic merge of §3.5 step 4 governs uploads, not this deliberate owner act). Items already filed from
      the part keep their `tainted_fields` until cleared under §9.3 rule 2a (a substantial rewrite by hand, not a partial edit, D-104). The share
      extension queues a pending reclassification locally; the main app issues the command.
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
      A message whose slot is far away (e.g. a workspace with Friday off: Thursday 22:30 confirm → Saturday 09:00 send, ≈ 34 h) is **not** stale and
      sends without re-confirmation. **At send time** the worker also re-checks recipient eligibility, opt-out
      (`whatsapp_contacts`), the 24 h customer-service window / template requirement and channel state (opt-out →
      `blocked`; closed window without a template or channel down → `held` with the matching reason; owner notified), then sends with dedupe on `idempotency_key`. E9 F9.5 owner
      to add ACs: (1) a confirm whose scheduled slot is more than 24 h away (workspace override with Friday off: Thursday 22:30 → Saturday 09:00) sends at the slot without re-confirmation; (2) a command uploaded
      30 h after issue is held for re-confirmation.
13. **Audit integrity.** `action_groups`/`action_log` are written **only by the server** while executing a command;
    client-local copies live in the local-only `local_action_log`. `actor`/`source` come from the session
    (`source='ui'`, `user_id`, `device_id` for uploaded commands) or from the server caller (pipeline, agent,
    WhatsApp, system); a client can never produce `agent`/`pipeline`/`whatsapp`/`system`. `created_by` on every row
    is forced the same way. **One exception, stated once:** `memory_facts.created_by` for an owner-instructed
    sensitive fact is built by the server from the confirmed turn (or the UI session) in the exact shape and with the
    allowed `via` values of §2.6; no other writer can produce `kind:'user'` outside a user session. Undo (offline included) is itself a command, `actions.undo {group_id, entity_ids?}`; the
    server **recomputes** the inverse from its own `action_log.before/after` and the command registry, applies it
    with the guard in §5.4, and never executes a stored `inverse` payload. `entity_ids` (optional) restricts the undo
    to those entities' `action_log` rows of the group (F2.7 per-item undo of a pipeline group); a partial undo
    leaves `undone_at` NULL on the group and records the undone entity ids in the new group's `source_ref`. Redo =
    undo of the undo group (`POST /v1/actions/:groupId/redo`, same path). Only `undone_at`/`undo_group_id` are ever updated on
    an existing group, by the server.
14. **Failure isolation.** Each command runs in its own **savepoint**: a rejection rolls back only that command.
    **Dependent cascade:** a command that references an id created by a rejected command in the same or an earlier
    pending batch (tracked per device in `sync_commands`) is rejected with `E_DEPENDENCY_REJECTED`, and the UI groups
    the cascade under the root rejection ("الحاجة دي ما اتحفظتش، و٣ تعديلات عليها كمان").
15. **Command compatibility across client channels (store builds, OTA, web, desktop updater).** A device may upload
    commands queued by an old build days after the server moved on (the 3-day offline backlog scenario), so the
    command surface is versioned like a public API:
    - **Additive-only.** A command's args change only by adding *optional* args or widening an enum. Renaming or
      removing a command or arg, making an arg required, or narrowing a type is a **breaking change**: it needs a new
      `v` (the command registry entry carries `v` and an `upcast(args_v_n) → args_v_n+1` function), and the server keeps
      the handler of every `v` published in the last **3 store releases and ≥ 90 days** (whichever is longer).
    - **Envelope.** Every uploaded command carries `name`, `v` and the client `build_id` (§2.13 `client_commands`; `<channel>-<number>`, such as `ios-42`, where the number goes up with every release of the channel, also over the air);
      `sync_commands` records them next to the outcome, so a rejection can be attributed to a build.
    - **CI gate (`T0.7-31`, like the `T0.7-06` migration checker):** the zod args of every `clientCallable` command are
      exported as JSON Schema (`packages/core/client-commands.json`) and diffed against `main`, so every release follows from the one before (the label `contract` accepts a difference); removed/renamed commands, new required args
      and narrowed types fail unless `v` is bumped and an `upcast` + fixture exist.
    - **Min-supported client.** The server holds `MIN_CLIENT_BUILD_{IOS,ANDROID,WEB,DESKTOP}` (Coolify env). A batch
      from an older build is answered `426 E_CLIENT_TOO_OLD` **before any command executes** (the build that *sends* it, in the header `X-Dawwen-Build`: an updated app may upload commands that its older build made, and `upcast` upgrades them), as is the sync token
      response; the shells show a blocking-but-capture-safe "update required" banner (recording and local edits keep
      working and queue; nothing is deleted). The min build is raised only deliberately, never as a side effect of a
      deploy.
    - **Never drop.** A command rejected with `E_CLIENT_TOO_OLD`, `E_UNKNOWN_COMMAND` or `E_INVALID_ARGS`, or with `E_DEPENDENCY_REJECTED` because of such a command (the outcome carries the code of the root), is **kept on the device**: the client moves it to the local-only `local_rejected_commands` (30 days, shown as "N تعديلات
      مستنية تحديث"), and replays it after the next app update (a changed `build_id`) through the upcast path, with a new command id, because the server remembers its refusal of the old one, and only when the upload queue is empty, so that a waiting command that needs a kept one joins it and goes after it. A
      `sync_rejected` notification is raised for these (user data is at risk), unlike ordinary invariant rejections.
    - **Tests (E0 F0.5/F0.7):** `T0.5-25` (envelope, upcasters, min-build gate, `local_rejected_commands`), `T0.7-28`
      (the CI diff), and the command leg of `T0.7-23` runs from **M0**: a recorded command-fixture set from the
      previous release tag is replayed against the new server in CI (no store build needed); the previous-store-build
      leg stays M1. 06-quality §2.5 cites this rule.

#### 3.4.1 Offline write inventory (the bound on `clientCallable`)

A command is `clientCallable` **only if it appears in this inventory**. Every inventory entry costs a client SQLite
implementation, a Drizzle implementation, a contract suite on both, local evaluation of its invariants and a rule-15
compatibility burden, so the default is **online-only** and an entry needs an offline user story. The inventory lives
in `packages/core/commands/offline-inventory.ts` (name, `v`, first milestone, owning task); CI (`T0.5-03`/`T0.5-17`)
fails if a `clientCallable: true` command is not listed, if a listed name does not exist, or if its milestone differs
from its owning task's. Adding an entry is a CODEOWNERS-reviewed change and a §2.14.4 proposal. The table names the
commands the plan already uses; where an epic has not fixed a spelling, the function is given and the owning task fixes
the name (the inventory file is the single place the final names are recorded).

| Family | Offline commands (`clientCallable`) | First milestone | Owning tasks |
|---|---|---|---|
| Reference | `capture.create` (the reference command of the M0 conflict matrix, T0.5-08/09), `settings.update {group, patch}` | M0 | T0.5-03, T0.5-17 |
| Capture | `capture.delete`, `capture.restore`, `capture.reprocess`, `capture.returnToReview`, `capture.reportAudioMissing` | M1 | T1.1-06, T1.2-07, T2.7-07 |
| Review and undo | `review.decide`, `actions.undo` (redo = undo of the undo group), `alias.confirm` | M1 | F2.9, T3.4-01, T2.6 |
| Items | create, update `{id, patch}`, complete, reopen, postpone, move, reorder, delete, restore; link-table add/remove (tag, person role, item link) | M1 | T4.2-01, T4.4-01, T4.3 |
| Organization | workspaces and projects/groups create/update/archive, tags create/update, `people.create`/`people.update`/`people.merge`, person-workspace link | M1 | F4.1, F4.2, F4.4 |
| Reminders | create, snooze, cancel (`reminder.create`, `reminder.snooze`, `reminder.cancel`; `reminder.update`, `reminder.unsnooze` and `reminder.restore` pending, §2.14.4) | M1 | F4.3, T4.3-03 |
| Notification inbox | `notification.read {ids}` (one, or all for "mark all read"), `notification.dismiss {id}` | M1 | T4.3-09 |
| Notifications, memory, planning (M2) | `notification.feedback`, `memory.accept`/`reject`/`forget`, `brief.markPlayed`, daily-plan edits (entry add/move/drop, `plan.energy_checkin`, manual plan commit), `timer.start`/`timer.stop` (reconciled on the server, rule 4), saved views create/update/delete | M2 | T3.7-14, F3.6, F5.1, F5.2, F5.7, T4.5-05 |
| Goals, time, week (M3) | goals/seasons create/update/move, `capacity.set_budget`, `theme_days` set, `time.log`/edit/confirm, `plan.commit_week` and review commits (day close, weekly), conflict `status`/`snoozed_until` | M3 | F7.1, F6.2, F6.3, F6.5, F6.1, T8.2-01 |
| Meetings, delegation (M4) | `meeting.start`/stop/set speaker map/confirm items, delegation create/acknowledge/done/cancel, `outbound.confirm` (queued offline; the held/late-slot rules of rule 12 apply) | M4 | F8.4, F8.3, F9.5 |
| Habits, letters (M6) | habit create/update/archive, `habit.log`, future-letter create | M6 | T7.3-05, F7.5 |
| Share extension follow-up (M5) | `capture.reclassify` (full session) | M5 | T1.6-12 |

**Online-only by rule (never `clientCallable`; run through `POST /v1/commands` or on the server):** everything marked
`stepUp: true` (§4.2), `person.erase`, `deletion.*`, export/import, `memory.addSensitive` (sensitive facts are not in
the sync projection and must not touch a device's local DB), `calendar.setTarget`/`calendar.setWriteAccess`,
`actions.cancel_send`, capture/probe credential issue and revoke, WhatsApp channel and allowlist commands, and every
pipeline/agent/integration/retention writer.

#### 3.4.2 Postgres → SQLite type mapping (used by the codegen, `T0.5-04`)

PowerSync's client schema has only `text`, `integer` and `real` column types (verify, SPIKE-01); the generated client
schema and the SQLite `Repo` therefore follow one mapping. Columns that are server-only (never in §2.13) are not mapped.

| Postgres | SQLite (client) | Rules |
|---|---|---|
| `uuid` | `TEXT` | Lowercase canonical string; UUIDv7/v5 produced by `core/ids.ts`, never by SQLite. |
| `text`, `citext` | `TEXT` | `citext` columns store the value as typed; case/Arabic-folded comparison uses a **plain `*_norm` column written by the `Repo`** (`lower()` + `core/text/normalizeArabic`), not a generated column (generated columns do not exist on the client, below). |
| `smallint`, `int`, `bigint` | `INTEGER` | `bigint` only for byte counts (safe below 2⁵³). |
| `real`, `numeric` | `REAL` | `numeric(12,6)` money columns (`ai_usage`) are server-only; clients never compute cost. |
| `boolean` | `INTEGER` 0/1 | Range enforced by zod `boolean` ↔ 0/1 in the `Repo`, not by a CHECK. |
| Postgres enum | `TEXT` | Validated by the `core` zod enum in the `Repo` (one source), so a new enum value is a `core` change plus a Postgres migration; there is no client-side CHECK. |
| `timestamptz` | `TEXT` ISO-8601 UTC, millisecond precision (`YYYY-MM-DDTHH:MM:SS.sssZ`) | Lexicographic order = chronological order; never local time, never an offset. |
| `date` | `TEXT` `YYYY-MM-DD` | The user's IANA zone is applied in `core/time`, not in SQL. |
| `text[]` | `TEXT` JSON array | Validity checked by zod in the `Repo`; membership via `json_each`; no array operators or GIN, so array columns are never used in a client-side query predicate that needs an index. |
| `jsonb` | `TEXT` JSON | Validity checked by zod in the `Repo`; read/written whole through zod; client queries do not filter inside JSON (project the field into a column if the UI needs it). |
| `halfvec`, `tsvector`, `bytea` | not mapped | Server-only. Client search is a local **FTS5** table over the normalized text (`search_norm` is not synced, §2.13); the normalizer is the same `core/text/normalizeArabic` (SPIKE-08). |
| Generated columns, partial/GIN/UNIQUE indexes, triggers, foreign keys | not mapped | Server-maintained values arrive as plain columns; the client schema has plain, non-unique indexes only. |
| Deterministic ids (UUIDv5) | `TEXT` primary key | Same `core/ids.ts` on both sides (§2.3, §3.4 rule 11). |

**Synced client tables are PowerSync views, so the client has no database-level constraints.** PowerSync exposes each
synced table as a **view over JSON-backed internal tables** with only `text`/`integer`/`real` columns and plain indexes;
such a view takes no `CHECK`, `UNIQUE` or foreign-key constraint, no generated column, no trigger of ours and no
`ON CONFLICT` upsert (verify each in SPIKE-01, checklist below). The client `Repo` therefore must not be written
against real-table semantics:

1. **Validation lives in `core` zod and the `Repo`:** enum sets, ranges (`priority 1–4`), type-specific item columns,
   boolean and JSON validity are checked by the zod schema on every local write and every `Repo` read from sync. A
   value that fails on a **synced-down** row is not rejected (the server is authoritative); it is surfaced as a typed
   decode error, the row is skipped in the UI and `client.decode_error` is counted (F0.8). The codegen emits **no**
   CHECK for synced tables; the sentence "CHECK emitted to SQLite" of earlier drafts is withdrawn.
2. **Uniqueness and merge policies (§3.4 rule 11) are `Repo` logic:** a create under `deterministic_id` is
   `SELECT` by id then `INSERT` or `UPDATE` (clearing `deleted_at` for link tables), and an `upsert_remap` natural key
   (`tags`, `workspaces`, `people`) is `SELECT` by normalized name then `INSERT` or "use the existing row", **inside one
   write transaction** (`db.writeTransaction`), never `INSERT … ON CONFLICT`. Two devices can still both insert; that
   race is resolved by the server executor (rule 11), which is why uniqueness is not relied on locally.
3. **`*_norm` columns are plain columns** the `Repo` fills on every write of the source column (and the sync-apply
   path fills for rows that arrive without one); they are indexed with a plain index, and the unique/natural-key
   lookup compares `*_norm` values.
4. **FTS5 and other derived indexes** cannot be triggers over the synced views. Offline search indexes the separate
   **local-only `local_search` table** (§2.13), which the `Repo` and the sync-apply hook fill (T3.5-20); the FTS5
   virtual table is created over that table, which must be a **real SQLite table** created by `sync/client`
   migrations outside the PowerSync-managed schema (verify that raw tables can coexist in the PowerSync database,
   SPIKE-01).
5. **Local-only tables** (`local_drafts`, `local_uploads`, `local_action_log`, `local_rejected_commands`,
   `local_search`) may carry `CHECK`/`UNIQUE` only if they are real tables; PowerSync `localOnly` tables are also
   views (verify), so by default they follow the same no-constraint rule and `local_search` is the one planned real
   table.

Invariants that need other rows (rule 4) run in the `core` command against the local `Repo` and are **re-evaluated by
the server**, which is authoritative. The contract suite (§5.2) includes a round-trip test of this mapping per column
type (write on SQLite, upload, read on Postgres, sync down, compare) and, because the `Repo` carries all the
validation, runs its enum/range/boolean/JSON cases and its merge-policy cases against **the real PowerSync client
schema**, not an in-memory SQLite stand-in with constraints (T0.5-07).

**SPIKE-01 checklist for this subsection (all legs, §10.1):** (a) the view limits: attempt `CHECK`, `UNIQUE`, a
generated column and an `INSERT … ON CONFLICT` on a synced table and record which fail; (b) a SELECT-then-write
merge inside one `writeTransaction` under two concurrent local writers; (c) a `localOnly` table: view or real, and
whether `CHECK`/`UNIQUE` hold; (d) a raw `CREATE TABLE` plus an FTS5 virtual table in the same database, surviving a
PowerSync schema update and a `disconnectAndClear()`; (e) FTS5 availability in each SQLite build (iOS, Android, OPFS web
build, each Tauri webview path); (f) triggers on a synced view (expected: unsupported).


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
   **Locked device (D-045, D-067; one design for iOS and Android):** a capture started while the device is locked
   (lock-screen widget/control, Action button, shortcut, watch hand-off) never opens the SQLCipher database and never
   reads its key. It writes only the audio file plus a JSON **sidecar manifest** `captures/<capture_id>.json`
   (`{id, source, kind, workspace_hint_id, recorded_at, duration_ms, audio_mime, has_external, part_roles}`, written
   at record start and completed at stop; `has_external` and `part_roles` follow the step 4 manifest rules) into the capture directory, whose file-protection class allows writes while locked (§9.1).
   At the next unlock/foreground the F1.2 startup reconciler turns each sidecar into `capture.create` (+
   `local_uploads` row) and deletes the sidecar; the capture then lands in Inbox → Processing (D-067). Upload of
   such captures starts after that first unlock. E2E (E1 owner, F1.2/F1.4): on each reference device, lock the
   phone, record from the lock screen, verify the file + sidecar exist and no DB access happened, unlock, verify the
   capture appears in Inbox → Processing and uploads.
3. **Upload queue** (`apps/mobile/src/capture/uploader.ts`), one per device, persisted in a local-only SQLite table
   `local_uploads(capture_id, kind ('capture_audio'/'attachment'), attachment_id NULL, path, bytes, sha256, upload_id,
   parts_done jsonb, attempts, next_attempt_at)` (share-sheet attachments use the same queue, F1.6):
   - ≤ 8 MB: `POST /v1/captures/:id/upload {bytes, sha256}` → presigned `PUT` URL (15 min) → upload → `POST /v1/captures/:id/uploaded {sha256, bytes}`.
   - > 8 MB (meetings): S3 multipart, 8 MB parts, presigned per part; completed parts are recorded so a resumed
     upload continues from the last part. `ListParts` reconciles after an app reinstall.
   - **Size is enforced when the URL is issued, not only at confirm.** The upload request declares `bytes`. The
     presigned `PUT` signs `Content-Length` (= declared bytes) and `x-amz-checksum-sha256` as SigV4 signed headers
     (or, where the store lacks that, a presigned `POST` policy with `content-length-range`; verify per store,
     SPIKE-07), so the store rejects a larger body. Multipart: each part URL signs its part's length; per capture at
     most `ceil(declared/8 MB)` parts and a declared total ≤ 2 GB (a 3 h meeting at 48 kbps ≈ 65 MB, so the cap is
     generous); `/upload/parts` refuses part numbers beyond the declared count. Quotas are **reserved at issue
     time** against the declared bytes: per device 1 GB/day for `full` sessions, per capture credential 500 MB/day
     (§4.2), per tenant 3 GB/day; a reservation not confirmed within 24 h is released and its object deleted by
     `retention.apply`. Over quota → 429 + `rate_limit.exceeded`, before any URL exists. Tests: T1.2 integration suite
     and T1.5-02 (oversized PUT rejected by the store, part count beyond declared refused, quota exhausted at issue).
   - **Signing host and addressing.** SigV4 signs the `Host` header, so URLs are signed against the **public**
     endpoint `S3_PUBLIC_ENDPOINT` (`https://s3.<env host>`) with **path-style** addressing
     (`https://s3.<env host>/<bucket>/<key>`): one host, no wildcard DNS and no per-bucket certificates (virtual-host
     style is not used). The API's own calls (`HeadObject`, `ListParts`, `CompleteMultipartUpload`, version-aware
     `DeleteObject`) go to the internal `S3_ENDPOINT` on the Compose network through a second client. The Coolify
     proxy must forward `Host` unchanged and must not rewrite the path or drop signed headers (verify, SPIKE-15).
     The browser-side CORS rule is in §4.1. **Download URLs** are signed with forced response headers
     (`response-content-type` from a server-side allow-list, never the stored client-supplied type, and
     `response-content-disposition: attachment` except for sandbox-re-encoded images and normalized audio; plus
     `X-Content-Type-Options: nosniff` set by the store or the proxy, §8.1.2). Test (SPIKE-07, `T0.6-05`): presign in
     the API with the public endpoint, `PUT` from a real browser origin and a native client through the proxy
     (checksum header, declared length, multipart `ETag` readable), reject an oversized body and a foreign origin,
     then verify the same object from the API on the internal endpoint.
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
     manifest** `{id, source, kind, workspace_hint_id, recorded_at, duration_ms, audio_mime, sha256, bytes,
     has_external, part_roles}`, authenticated by the device's access token (tenant, user, device from the session,
     never from the body). `has_external` (bool, required) is true when any part of the capture is someone else's
     content (a shared WhatsApp voice note, a forwarded email, meeting audio of others); `part_roles` lists the
     roles of the capture's parts in order (`['external','self']`, …; text stays in `capture.create`). The same two
     fields are in the F1.2 lock-screen sidecar (step 2) and the T1.5-01 watch/share contract (E1 owner). The
     server creates a **stub** `captures` row from it with `provenance` derived from them (`external`/`mixed`
     when `has_external`), and starts the pipeline with that provenance, so D-027 ZDR routing and §9.3 quarantine
     apply from the first stage. A manifest **without** `has_external` (older client) is treated as external when
     `source ∈ {share, whatsapp, email, meeting}`. When `capture.create` later arrives it merges into the stub by
     id: client fields fill gaps, server-owned fields are kept (rule 3), **except provenance, which merges
     monotonically**: the parts in `capture.create` can move it from `self` to `mixed`/`external`, never from
     `mixed`/`external` back to `self` (between `mixed` and `external` the parts decide; both quarantine every
     external part). If it escalates after
     the pipeline started, the server cancels the running stage jobs, discards unfiled outputs, re-runs from
     `normalize` with ZDR routing and quarantine (§9.3), and sets `provenance='external'` and `tainted_fields` on
     items already filed from the capture (§9.3 rule 2a); a metric `capture.provenance_escalated` alerts, because
     it means a non-ZDR call may already have happened. Tests (T1.2 suite, E1 owner): each arrival order (row
     first, audio first, sidecar after unlock) × {self only, external share part, mixed}, asserting `provenance`,
     `ai_usage.zdr` on every call and `tainted_fields` on the filed items.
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

**NestJS on the Fastify adapter** (D-120, ADR-04). Each bounded area is a Nest module (`auth`, `sync`, `captures`,
`agent`, `webhooks`, `settings`, `ai-config`, `exports`, `health`), with thin controllers that call `core` commands
through providers; guards carry authentication, tenant context (`withTenant()`), device restriction (D-109) and
agent risk tiers; interceptors carry idempotency keys, audit/undo grouping and problem+json errors. Request and
response DTOs are **zod schemas via `nestjs-zod`** (the same zod schemas `core` and `agent-tools` use, no
class-validator duplicates). The **OpenAPI 3.1 document is generated** from those DTOs (`@nestjs/swagger` +
`nestjs-zod`) and **`packages/api-client` is generated from it** in CI
(`openapi-typescript` + a thin wrapper of `openapi-fetch`, `pnpm api-client`), with a drift check that fails the build when the committed client
differs. SSE endpoints use Nest's `@Sse()` or a raw Fastify reply for fine-grained flushing (verify through Coolify's
proxy, SPIKE-15). Webhooks need the raw body for signature checks: Fastify `rawBody: true` on those routes only.
We get end-to-end types plus a real OpenAPI document (useful for the public AGPL repo, webhooks, third-party clients
and SaaS-later). The worker (`apps/worker`) is a **Nest standalone application context** importing the same
`db`, `ai`, `pipeline`, `agent-tools` and `notify` provider modules, so DI wiring exists once.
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
| `POST /v1/actions/:groupId/undo`, `POST /v1/actions/:groupId/redo` | Server-side undo (body: optional `entity_ids`) and redo (= undo of the undo group; keyboard redo, F3.4); same code path as the `actions.undo` command (§3.4 rule 13) |
| `GET /v1/search`, `POST /v1/ask` (SSE) | Hybrid search, second-brain Q&A |
| `GET /v1/tts/:id` | Streamed TTS audio (brief, replies) |
| `POST /v1/stt/utterance` | Short utterance (≤ 20 s audio) → `{text}` via task `stt.utterance`; audio held in memory only, never stored, no `captures` row; rate-limited per device (search-field mic, F3.5) |
| `GET/PUT /v1/ai/config`, `GET /v1/ai/usage`, `GET /v1/ai/models`, `GET /v1/ai/samples`, `POST /v1/ai/try` | Model registry overrides (F0.9), cost; `models` = the `ai_model_catalog` filtered by capability for the picker (T0.9-06); `samples`/`try` = "Try this model" on a stored synthetic sample, side by side with the current model (T0.9-08) |
| `GET /v1/ai/speech-providers`, `PUT …/:provider` (on/off, Azure region), `PUT/DELETE …/:provider/key`, `POST …/:provider/test` | Direct speech providers (F0.9, T0.9-09), owner only. Keys are write-only: stored in `tenant_secrets` (kind `speech_key:<provider>`) and never returned; the answer says only that one is set and when. One row per provider: saves and deletes of a key take an advisory lock per tenant and provider. The test reads a 3-second Arabic sentence aloud with the provider and transcribes it back (no redirects; answers capped at 2 MB of audio and 64 KB of transcript); a stored key the master keys cannot open answers `key_unreadable`, so the owner enters it again. A member gets 403; for the owner, 503 `E_UNAVAILABLE` while the API has no `DAWWEN_MASTER_KEY` |
| `POST /v1/exports`, `GET /v1/exports/:id`, `GET /v1/exports/:id/download`, `POST /v1/account/delete` | F0.10; download requires a session (+ recent re-auth for account scope) and returns a single-use presigned URL (§9.4) |
| `/v1/webhooks/whatsapp/:channelId` (GET verify, POST events) | WhatsApp Cloud API |
| `/v1/webhooks/email/cloudflare` | Inbound email from the Cloudflare Email Worker (§4.4, D-020) |
| `/v1/webhooks/calendar/:provider` | Google push / Graph subscriptions |
| `/internal/bridge/*` | Bridge ↔ API, HMAC-signed, served **only on the internal listener** (`:8081`, internal Compose network, never attached to a Coolify domain, §8.1); the public listener answers 404 for every `/internal/*` path |

**CORS (api. and sync.).** The web app and the Tauri webview call `api.` and `sync.` cross-origin. One allow-list per
environment, in `infra/web/cors.json` (read by the API's Fastify CORS plugin, `@fastify/cors`, and rendered into the PowerSync
service config):

| Origin | `api.` | `sync.` (PowerSync) | Credentials (cookies) |
|---|---|---|---|
| `https://dawwen.toctive.com` (prod web) / `https://staging.dawwen.medisync-solutions.com` (staging web) | allowed | allowed | **yes**, `api.` only (refresh cookie, §4.2) |
| Tauri v2 webview origins: `tauri://localhost` (macOS/Linux), `http://tauri.localhost` (Windows) (verify exact strings per OS, SPIKE-01) | allowed | allowed | no (bearer tokens only) |
| `http://localhost:8081` / Metro web dev origin | `dev` env only | `dev` env only | no |
| anything else, `null` | rejected (no CORS headers) | rejected | — |

Allowed request headers: `Authorization`, `Content-Type`, `Idempotency-Key`, `X-Dawwen-Client`, `X-Dawwen-Build`, trace headers;
exposed response headers: `Retry-After`, `X-Request-Id`; preflight cache 10 min. Native iOS/Android `fetch` sends no
`Origin` and is unaffected by CORS. The PowerSync service answers every origin with `*` and has no setting for that
(SPIKE-02), so `sync.` relies on bearer tokens only (no cookies are ever sent to it); the `sync.` column above needs a
header rule in the proxy (T0.6-03). Test (T0.4-11): a preflight from a foreign origin gets no
`Access-Control-Allow-Origin`; the web origin gets `Access-Control-Allow-Credentials: true` on `api.` and the Tauri
origins never do.

**CORS (s3.).** Browser and webview uploads `PUT` straight to the object store with presigned URLs (§3.5), so the
bucket carries its own CORS rule, set by `T0.6-05` through `PutBucketCors` from the same `infra/web/cors.json` (a third
column, so one file is the source for `api.`, `sync.` and `s3.`; whether Garage/MinIO apply bucket CORS is verified in
SPIKE-07):

| Setting | Value |
|---|---|
| Allowed origins | Exactly the `api.` list above for the environment (web origin, Tauri origins, dev origin in `dev` only); never `*` |
| Allowed methods | `PUT`, `GET`, `HEAD` (no `POST` unless the presigned-POST-policy fallback of §3.5 is used) |
| Allowed request headers | `Content-Type`, `x-amz-checksum-sha256`, `x-amz-sdk-checksum-algorithm` (verify), `x-amz-content-sha256`; `Content-Length` is set by the browser itself and is signed, not listed |
| Exposed response headers | `ETag` (multipart part completion), `x-amz-version-id` (verify) |
| Credentials | none (the signature is in the URL); preflight cache 10 min |

Test (SPIKE-07, `T0.6-05`): a preflight from a foreign origin gets no `Access-Control-Allow-Origin`; a browser `PUT`
with a wrong checksum or a larger body than declared fails at the store.

### 4.2 Auth

- **Methods:** passkeys (primary on iOS/Android/web), email magic link (universal fallback + desktop), OAuth
  (Google, Apple — Apple is required on iOS if other social logins are offered (verify current App Store rule)).
- **Domains (D-014):** WebAuthn RP ID `dawwen.toctive.com` (prod); iOS associated domains
  (`webcredentials:`/`applinks:`) and Android `assetlinks.json` are served by the `web` service at
  `https://dawwen.toctive.com/.well-known/`; OAuth redirect URIs are registered only on `api.dawwen.toctive.com`.
  Staging has its own RP ID (its staging host, §8.5) and its own OAuth client; passkeys are never shared between
  environments. Magic-link emails are sent through Resend (D-020) from the `dawwen.toctive.com` sending domain.
- **Library:** `@simplewebauthn/server` for passkeys, `jose` for JWTs, and our own Nest module for links, codes and
  sessions on the tables of §2.2. SPIKE-03 tried Better Auth and rejected it: it finds users by email without the
  tenant, cannot work through our row-level security, and has no refresh rotation (`docs/spikes/SPIKE-03.md`).
- **Tauri:** WebAuthn inside WKWebView/WebView2/WebKitGTK is inconsistent (verify). In M0 the desktop app signs in with
  the emailed **code**, typed in the app that asked for it. OAuth (M1, `T0.4-06`) runs in the **system browser** and
  returns via deep link `dawwen://auth/callback` (Tauri deep-link plugin) using PKCE.
- **Device sessions:** access token = 10-min JWT with `aud=api`; PowerSync gets its own 10-min token with
  `aud=powersync` from `GET /v1/sync/token` (§3.3), and the API rejects `aud=powersync` tokens (T0.4-11 test: a
  PowerSync token on any `/v1/*` route → 401); refresh token = opaque (resolved
  pre-tenant only through `resolve_refresh`, §2.1.1), 60-day sliding,
  rotated on each use with reuse detection (reuse → revoke the device's session family). The JWT signing key, `kid`, rotation and emergency rotation are in §8.4. Stored in `expo-secure-store`
  (native), Tauri Stronghold/OS keychain plugin (desktop, verify), and on web in a cookie
  `__Host-dawwen_rt` set by `api.dawwen.toctive.com`: `Secure`, `HttpOnly`, `SameSite=Strict`, **host-only** (no
  `Domain` attribute; the `__Host-` prefix enforces this and requires `Path=/`, so a path-scoped variant is not
  possible with the prefix). Because every `*.toctive.com` host is same-site, SameSite does not stop a compromised
  sibling service. `POST /v1/auth/refresh` and `POST /v1/auth/logout` therefore have **two modes, chosen by where
  the refresh token is**:
  - *Cookie mode (web):* the request carries no body token and the `__Host-dawwen_rt` cookie is present. It must
    also carry (1) an `Origin` header equal to the environment's **web** origin (`https://dawwen.toctive.com` in
    prod; missing `Origin` → 403) and (2) `X-Dawwen-Client: web` (not settable cross-origin without a CORS
    preflight, which the API answers with credentials only for the web origin, §4.1).
  - *Body mode (native iOS/Android, Tauri keychain):* the refresh token is in the JSON body. The cookie is ignored
    even if present, and no `Origin` check applies (native `fetch` sends none; the Tauri webview sends its own
    origin). The token itself is the credential; reuse detection applies as usual.
  No other route reads the cookie. Tests (T0.4-11): cookie mode from a foreign origin, from the web origin without
  the header, and with the cookie but no `Origin` → 403; body mode with no `Origin` (native style) → 200; body mode
  from a Tauri origin → 200; body mode plus a stale cookie → the body token is used and the cookie is untouched.
- **Step-up re-authentication for security-sensitive changes.** A fresh proof of presence **within the last 5
  minutes** is required (else `403 E_STEP_UP_REQUIRED`, the client prompts and retries). There are two levels.
  **Level 1** (all covered actions): passkey assertion or OS biometric/passcode unlocking a device-bound key on
  iOS/Android; a passkey or a 6-digit email code (the `auth_verifications` code path with `purpose='step_up'`) on web
  and desktop. **Level 2 (highest risk: `agent_allowlist` changes, enabling/pairing/re-pairing the WhatsApp bridge,
  issuing a capture credential, turning on `ai_prefs.debug_bodies`, changing the account email): the email code is
  not accepted**, because the mailbox is the same factor as the magic-link fallback sign-in and the out-of-band notice
  also goes there, so whoever controls it could sign in, pass step-up and delete the notice. Level 2 needs a passkey
  assertion, a device-bound biometric, or a **push-approve on another signed-in `full` device** (a two-digit number
  shown on the requesting screen must be typed on the approving device after its biometric unlock, 2-minute expiry,
  to resist approval fatigue). If the account has no passkey and no second device, Level 2 actions are unavailable
  until the owner registers a passkey from a native device (adding the **first** passkey is itself allowed at Level 1,
  because nothing stronger exists yet, and still sends the notice). Covered actions (enforced in the command registry by a
  `stepUp: true` flag, so the online `POST /v1/commands` path and settings routes share it; these commands are
  online-only and never queued offline): adding/removing a number in `whatsapp_channels.agent_allowlist`;
  enabling, pairing or re-pairing the WhatsApp bridge; changing `capture_allowlist_mode`; adding a passkey; linking
  an OAuth identity; changing the account email; issuing a capture credential; changing an email-in inbox's
  `allowed_senders`; turning on `ai_prefs.debug_bodies` (D-030); changing `retention_policies`. Adding a passkey is
  Level 1 for the first and Level 2 once the account has one (rule `'until_passkey'`), and removing a passkey is always
  Level 2, so a mailbox alone can neither replace the passkeys nor remove them and fall back to email-code step-up
  (T0.4-05). Three further actions are
  **Level 2 whenever the account has a passkey or a second signed-in `full` device, and Level 1 otherwise** (a
  single-device owner with no passkey must still be able to export and delete): **account-scope export download,
  account deletion (`deletion_requests` scope `account`/`tenant`) and any change to `security_prefs`**. Without this, a
  mailbox takeover (magic link or OAuth, then an email code at Level 1) could sign in, download every item, audio file
  and third-party record, and request deletion while the owner is never alerted. Their existing recent-re-auth rule
  (§4.1, §9.4) stays and the notice below is sent. Each covered change
  writes its `security_events` row plus `auth.step_up_verified`, and sends an **out-of-band notice**: an email
  through Resend to the account address and a push to every other `full` device ("اتضاف رقم جديد يكلّم دوّن على
  واتساب — مش إنت؟"), with a deep link to revoke. The notice is not suppressible by notification settings.
- **New-device sign-in alert (mailbox takeover tripwire).** The mailbox is a full account-takeover factor (magic-link
  fallback, OAuth), and the email notice above can be deleted by whoever controls it. So when a session is created on a
  **new device** (no earlier `devices` row for this device key) through an **email-only method** (magic link, email
  code, or OAuth without a passkey or a push-approval from an existing device), and **at least one other `full` device
  is signed in**, the server sends a push to **every existing `full` device**: "جهاز جديد سجّل دخول (<platform>،
  <city from coarse IP, verify>) — مش إنت؟ اضغط للإلغاء", with a deep link that revokes the new device's session
  family in one tap (no step-up needed to *revoke*). The push is a `security` class notification: not suppressible,
  not counted against the daily push budget (D-077), and content-free beyond platform/city/time. The event is a
  `security_events` row (`auth.new_device_sign_in`, kind added to the T0.5-17 enum). A new device that signed in with a
  passkey or an approved push-approve sends the same push as an informational notice (no "not you?" urgency
  wording). **New-device restriction (D-109).** A device whose session was created by an email-only method (magic
  link, email code, OAuth without a passkey or push-approval) is **restricted** until the earlier of 24 h
  (`devices.restricted_until`, server-set at sign-in) or a passkey assertion / a push-approve from an existing `full`
  device on that device (which clears the column). While `restricted_until > now()` the session may capture, read and
  edit, but **cannot** request or download an account export, request account deletion, issue or view WhatsApp
  credentials (pairing the bridge, changing the Cloud API token or `agent_allowlist`) or change `security_prefs`;
  those routes answer `403 E_DEVICE_RESTRICTED` with the time it lifts, and the first-ever device of an account (no
  other `full` device) is never restricted, because nothing stronger exists to wait for. `security_prefs.new_device_strong_factor`
  (default `false`) makes the restriction permanent for email-only devices: such a device stays restricted until it
  completes a passkey or approval, with no 24 h expiry (owner-editable at Level 2, §4.2 step-up). Restriction
  starts and lifts write `security_events` (`auth.new_device_sign_in` detail carries `restricted_until`; a lift by
  passkey/approval writes `auth.step_up_verified`).
- **Sign out everywhere / device compromise** (Settings → Account & devices, F0.4) revokes all sessions and then
  lists everything that grants access without a session, each with a revoke toggle defaulting to on: numbers in
  `agent_allowlist` other than the verified owner number, capture credentials, passkeys other than the one just
  used, OAuth links, the bridge pairing, and email-in `allowed_senders` added in the last 30 days. Tests: T0.4-11
  (step-up required on each covered route, notice sent, expiry at 5 min, **an email code is refused on every Level 2
  route**, push-approve number-match; **account-scope export download, account deletion and `security_prefs` changes
  refuse an email code when the account has a passkey or a second `full` device and accept Level 1 when it has
  neither; a magic-link or OAuth sign-in on a new device with another `full` device signed in pushes the
  "not you? revoke" alert to every existing device, one tap revokes the new session family, and no alert is sent
  when no other device exists**) and T9.6-01 (allowlist change without
  step-up → 403; with step-up → notice email and push).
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
  - *Limits:* per credential **200 captures/day** and **500 MB/day** of uploads, both checked and reserved when the
    upload URL is issued (declared bytes, signed `Content-Length`, §3.5 step 3), not only at `/uploaded` (429
    beyond, `rate_limit.exceeded` event; tunable server-side; E1 F1.5 cites these values);
    a capture count spike over 3× the 14-day daily median raises an owner notification.
  - *Revocation:* from Settings → Account & devices (F0.4), by `full` device sign-out-everywhere, or by deletion of
    the pairing device. Issue/revoke/reject are `security_events`.
  - *Tests:* the credential routes are in the cross-tenant fuzz suite (§9.2) plus a scope test calling every other
    route with a capture credential (expects 403).
- **Probe credential** (CI post-deploy smoke, rollback drill, in-worker latency probe; T0.4-16; normative text
  06-quality §2.7.1). A `devices` row with `scope='probe'`, valid only for a tenant with `tenants.synthetic=true`
  and bound to its synthetic user; opaque token, stored hashed, same format and rotation mechanics as capture
  credentials, rotated every 90 days or on suspected leak, held only as a GitHub `staging`/`production` environment
  secret and in Coolify env. *Allowed routes (everything else 403 + `device.probe_credential_rejected`):* health,
  `GET /v1/sync/token`, `POST /v1/captures` and the upload routes of §3.5, capture status
  (`GET /v1/captures/:id/events`), and the agent turn route for the T0.8-17 probe. Refused for any tenant with
  `synthetic=false`. Events: `device.probe_credential_issued`/`_rotated`/`_rejected`. It joins the cross-tenant fuzz
  suite and the scope test of the capture credentials.
- **Security audit:** auth, device, credential, WhatsApp-channel, privacy-setting and export events write
  `security_events` (§2.2): success events in the same transaction as the action; failure/blocked events in their
  own transaction, so a rejected request still leaves a record (rate-limited per ip_hash to stop log flooding).

### 4.3 Streaming

Agent turns and Q&A stream **Server-Sent Events** over `POST` (fetch streaming). Native uses `expo/fetch`
(streaming response bodies (verify Expo SDK version)); web/Tauri use `fetch` + `ReadableStream`. Event types
(zod-typed in `api-client`):
`turn.started`, `text.delta`, `tool.call` (name, args preview, risk), `tool.result`, `confirmation.required`
(tool_call_id, human-readable diff ar/en), `tts.ready` (url), `turn.restarted` `{turn_id, tier}` (D-026 tiering, E3 F3.1 Behavior 2a rule 4: the turn is restarted once on the deep tier `agent.chat.deep` after cheap steps made no write, so the client **discards the streamed text and read-only tool cards of the earlier steps** of that `turn_id` and renders the events that follow; it is emitted before the first `text.delta` of the new tier and only once per turn), `turn.completed` (usage), `error`.
SSE passes through Coolify's proxy (Traefik by default (verify the proxy type on the host, SPIKE-15)) without
buffering: the API sets `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`, sends a comment
heartbeat every 15 s, and SPIKE-15 checks first-byte and per-event latency through the proxy (if the proxy buffers,
the route gets a proxy flush setting via Compose labels). These hosts are DNS-only (not proxied by Cloudflare), §8.1. Reconnect: the turn is persisted server-side; the client
re-fetches `agent_messages` through sync, so a dropped stream never loses the answer.

### 4.4 Webhooks

Common pattern: resolve the tenant from the route key through its §2.1.1 routing function (never a privileged
connection) → verify signature with that tenant's secret → insert raw payload with a unique external id
(idempotency) under `withTenant()` → `200` within < 1 s → enqueue a job. Never call an LLM inside the request.
- **WhatsApp Cloud API:** GET `hub.verify_token` challenge; POST verified with `X-Hub-Signature-256` HMAC of the raw
  body using the app secret (verify); dedupe on `wa_message_id`; media fetched later by the worker (media URLs expire
  (verify)).
- **Email-in (D-020):** Cloudflare Email Routing delivers mail for `*@in.dawwen.toctive.com` to an Email Worker
  (`infra/email-worker/`, deployed with Wrangler from CI) that reads the raw MIME (size cap (verify Worker limits),
  over-cap mail is rejected with a bounce), and POSTs it to `/v1/webhooks/email/cloudflare` with
  `X-Dawwen-Signature` = HMAC-SHA256 over `timestamp + body` (shared secret held as a Worker secret and a Coolify
  secret; ±5 min timestamp window, replay rejected by Message-ID dedupe). The Worker forwards Cloudflare's SPF/DKIM/
  DMARC verdict headers (verify which are exposed) for the F1.7 sender policy. Then: allowed-senders check;
  message-id dedupe. The API stores the raw MIME as an object untouched; it is **parsed only in the no-network
  `sandbox`** (§8.1.2), never in `api` or `worker`.
  **API outage (deploys included) never bounces mail.** Cloudflare Email Workers expose `message.setReject(reason)`,
  which is understood to be a permanent SMTP rejection, with no temp-fail API (verify, SPIKE-14), and each Coolify
  deploy recreates the single `api` container. So the Worker rejects **only over-cap mail**; for everything else, if
  the POST fails (network error, 5xx, timeout > 10 s), it **buffers** the message: the raw MIME is encrypted in the
  Worker with the environment's email-buffer public key (HPKE or RSA-OAEP + AES-256-GCM via WebCrypto (verify);
  the private key is a Coolify secret, so Cloudflare stores only ciphertext) and written to a private R2 bucket
  `dawwen-<env>-email-buffer` with a 72 h object lifecycle; a Worker Cron Trigger (every 5 min) retries delivery
  with exponential backoff (5 min → 1 h cap) and deletes the object on `200`/`409` (duplicate). After 72 h the
  object expires undelivered; the Worker logs a content-free count that the API picks up on its next successful
  call and turns into one owner notification ("N إيميل ما وصلوش"). Cloudflare Queues may replace the cron if the
  plan includes them (verify pricing/limits; not required). The buffer is in the §9.6(a) processor register and
  the §9.4.1 retention matrix. Pass criterion for SPIKE-14 and an F1.7 AC (E1 owner): during a 10-minute API outage,
  mail sent to an inbox produces **no bounce** and is captured within 15 min of the API's return.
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
  and `db` (Drizzle). Contract tests run the same command suite against both **only for commands that run offline**
  (`clientCallable: true`); server-only commands (pipeline filing internals, retention, erasure, integrations) are
  tested against the Drizzle `Repo` alone. The offline surface is **bounded by the inventory of §3.4.1** (a command
  is `clientCallable` only if listed there), so the dual-implementation cost is a reviewed list, not a per-epic
  habit; the Postgres → SQLite type mapping (§3.4.2) is covered by a per-column-type round-trip test in the same suite.
- Read tools (`search`, `items.list`, `people.get`, `plan.get`, `goals.tree`) are server queries; they return compact
  projections, capped and paginated, to control tokens.
- Tool catalog per conversation is filtered by channel and taint (§9.3).

### 5.3 Permission / confirmation levels

| Level | Examples | Behavior |
|---|---|---|
| `read` (03-ai T0) | search, list, summarize | Auto. |
| `write` (T1) | create/edit/complete/postpone/move ≤ `BULK_THRESHOLD` (default 5) items in the current scope | Auto; toast/message with **Undo**. In a tainted run: confirm (§9.3.1). |
| `bulk` (T2) | > threshold items, cross-workspace moves, delete, goal tree restructuring, plan regeneration overwriting a committed plan | **Confirm** with a diff preview. |
| `external` (T3) | send WhatsApp/email to someone else, create or change an external-calendar event that has attendees or would notify them (writes to a main calendar at all need its per-calendar opt-in, D-081), share anything | **Always confirm** (not reversible; D-033): a tap on the preview, or in voice-only contexts (car mode, voice turn) a spoken read-back of recipient and text + an explicit confirming verb + a 5 s cancel window; the voice path is **never** offered on a tainted run. No pre-approved recipients or whitelists at launch (revisit with audit data). From the WhatsApp channel (F9.6) the owner may confirm `bulk` (undoable) actions in the chat, but never an `external` send. |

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
  `before`/`after` and the command registry (each command declares `invert(change)` over the entity, `before` and `after` of the row), validates it like any
  command (registry allow-list, zod args, tenant/workspace match), and applies it as a new group with
  `undo_group_id` set. The stored `inverse` jsonb is display-only and never executed. Guard: if the entity changed
  after the group (current state ≠ `after` for the touched fields), undo applies only untouched fields and reports
  the rest. Non-reversible groups (`external`) show "can't unsend" and offer a follow-up action instead. Undo is
  available from the UI (offline: optimistic local undo from `local_action_log`, uploaded as `actions.undo`), from
  the agent ("رجّع اللي عملته"), and over WhatsApp.

---

## 6. AI pipeline

### 6.1 Job queue: pg-boss (ADR-05)

pg-boss over BullMQ: no Redis to run/back up on a single host; jobs live in the same Postgres (one backup, PITR covers
the queue); **enqueue inside the domain transaction** (`send` with the transaction's executor via the `db` option
(verify)) so "capture stored" and "job created" are atomic; built-in retries with backoff, `singletonKey` dedupe,
cron schedules, dead-letter queues, expiry. Our throughput (hundreds of jobs/day per tenant) is far below where
BullMQ's speed matters. Latency: polling interval set to 0.5 s for the `pipeline.*` queues to meet p50 < 10 s
(SPIKE-06 measures; LISTEN/NOTIFY wake-up if needed).

Queues (each with its own concurrency in the worker):

Model/adapter fallback inside a job follows **03-ai §2.1 rule 2** on every queue: on a transient error or timeout,
one in-process retry after ≤ 300 ms jitter, then the next model/adapter in the chain; the pg-boss retries below
(with backoff) apply only after the whole chain is exhausted for that stage.

| Queue | Concurrency | pg-boss retry policy (after the chain is exhausted) |
|---|---|---|
| `pipeline.capture` (orchestrates stages) | 4 | 5 tries, exp backoff 5 s→5 min |
| `pipeline.audio` (**short lane**: owner voice notes and forwarded/email audio up to the duration cap below; normalize/ffmpeg, VAD; executed by the **`sandbox` container** through the worker's file-spool handoff, §8.1.2) | **1** | 5 tries; own sandbox lane (`media-spool/short/`), **hard cap: probed duration ≤ `AUDIO_SHORT_MAX_S` (600 s)**; a longer file is never processed here |
| `pipeline.audio.long` (**long lane**: meeting audio and any file over the cap; meeting chunking; executed by the separate **`sandbox-long` container**, `media-spool/long/`) | **1** | 5 tries; runs at `nice 15` on one CPU; **one pg-boss job per 10-minute chunk** (below), so a deploy or kill loses at most one chunk |
| `pipeline.stt` | 4 | 5 tries, exp backoff 5 s→5 min (in-job adapter chain first, 03-ai §2.1 rule 2) |
| `pipeline.llm` (cleanup, extract, route) | 8 | 5 tries, exp backoff 5 s→5 min (in-job model chain first, 03-ai §2.1 rule 2) |
| `pipeline.embed` (low priority) | 2 | 10 tries |
| `agent.background` | 2 | 3 tries |
| `notify.send` | 8 | 8 tries |
| `whatsapp.inbound`, `whatsapp.outbound` | 4 / 2 | 8 tries; outbound idempotent |
| `calendar.sync` | 2 | 10 tries |
| `scheduler.tick` (cron, every minute) | 1 | singleton |
| `nudge.evaluate` (started by `scheduler.tick` per due nudge run, F3.7) | default | `exclusive` per `singletonKey` (`<run_id>:<next_run_at>`), 3 tries, exp backoff 30 s, DLQ |
| `retention.*`, `export.*`, `deletion.*`, `sync.window_sweep` | 1 | 3 tries, alert on DLQ |
| `agent.confirmations_expire` (cron, every 5 minutes; moves waiting `agent_tool_calls` past `expires_at` to `expired`, per tenant as `dawwen_app`, `SKIP LOCKED` beside a decision, E3 F3.4 Behavior 2) | 1 | `stately` (one running, at most one waiting), 3 tries, DLQ |
| `search.dirty_sweep` (cron, every minute, §2.1 *Text search*) | 1 | `stately` (one running, at most one waiting), 3 tries, alert on DLQ and on `SearchIndexBehind` |
| `people.interaction` (sent in the command's transaction for each person put on an item or on an item completed; later by the meeting, WhatsApp and calendar writers; moves `people.last_interaction_at`, F3.6 Behavior 5) | default | `standard`, one job per command and **no** `singletonKey` (a waiting job keyed by the person could be claimed before a later command that links them commits, and would absorb its job); the job carries no time, the worker reads the latest interaction from the rows and only moves the column forward, capped at now, so duplicates are harmless; 5 tries, DLQ |

**Two audio lanes (no head-of-line blocking).** pg-boss `priority` only orders jobs that have **not started**, and
`pipeline.audio` has concurrency 1, so a single shared audio queue would let a running 3 h meeting transcode (or a long
forwarded file) hold the lane while every short voice note waits, which breaks the p50 < 10 s voice-to-filed NFR
and "capture never waits". The audio work is therefore split by **duration**, each lane with its own queue, own
worker concurrency and own sandbox container (§8.1.1, §8.1.2), so the lanes never share a running slot:

- **Routing.** `capture.source='meeting'` (and any capture whose client-reported duration is over the cap) is enqueued
  straight to `pipeline.audio.long`. For every other source the short lane first runs a fast `audio.probe` (ffprobe,
  seconds); if the **probed** duration is over `AUDIO_SHORT_MAX_S` (600 s; the client value is never trusted) the job
  does no transcoding and re-enqueues the capture on `pipeline.audio.long` with the same `singletonKey`. A short-lane
  job whose manifest would exceed the cap is rejected by the sandbox itself (hard cap enforced in the sandbox, not
  only by the worker).
- **Chunk jobs on the long lane.** The long lane transcodes and VAD-chunks one 10-minute window per job
  (`pipeline.audio.long`, `singletonKey = <capture_id>:normalize:<window_ix>:<input_version>`), then enqueues the next
  window; the last window enqueues `stt`. A retry or deploy interruption resumes at the unfinished window, and each
  window's output is an object, so nothing is redone. F8.4 progress ("N of M windows") is computed from these jobs.
- **Priority inside each lane** still applies to jobs that have not started: owner voice notes before forwarded audio on
  the short lane, `source='meeting'` before re-transcription on the long lane.
- **CPU isolation.** `sandbox` (short lane) runs at normal priority with the higher `cpu_shares`; `sandbox-long` runs
  at `nice 15`, `cpus: 1.0` and the lowest weight, so even a 3 h meeting transcode takes at most one CPU and yields to
  the short lane and to `api`/`powersync`.
- **Test (new test task T2.1-99, E2 owner; also in the F8.4 test list):** with a 3 h file mid-transcode on `pipeline.audio.long`,
  a 30 s owner voice note enqueued afterwards completes `normalize` within the short-lane budget (p95 ≤ 5 s, expiry
  120 s) and reaches `filed` inside the NFR; a 20 min forwarded file is probed on the short lane and moved to the long
  lane without being transcoded there; a short-lane manifest with a 15 min input is refused by the sandbox.

**Job expiry and deploy-time interruption.** pg-boss re-queues a job held by a killed worker only after the job's
expiration (verify option name and default for the pinned version, SPIKE-06), so every queue sets an explicit
`expireInSeconds` near its stage budget: `pipeline.capture`/`pipeline.stt`/`pipeline.llm` 120 s,
`pipeline.audio` 120 s (short lane: cap 600 s of audio, finishes in seconds), `pipeline.audio.long` 600 s (one 10-minute chunk, at most 300 s of ffmpeg wall time, §8.1.2 item 3), `pipeline.embed` 300 s,
`agent.background` 180 s, `notify.send`/`whatsapp.*` 60 s, `calendar.sync` 300 s, `scheduler.tick` 50 s, `nudge.evaluate` 120 s,
`retention.*`/`export.*`/`deletion.*`/`sync.window_sweep` 3 600 s (batched; each batch commits, so a re-run resumes),
`search.dirty_sweep` 300 s (a run stops itself after 240 s and on pg-boss's abort signal; each item commits by itself),
`people.interaction` 60 s (one statement), `agent.confirmations_expire` 240 s (a run stops itself after 180 s and on the abort signal; each batch of 500 commits by itself).
Shutdown: on `SIGTERM` the worker stops fetching and calls `boss.stop({ graceful: true, timeout: 60_000 })`
(verify signature), so in-flight stages finish; `api` stops accepting new agent turns and uploads (`503` +
`Retry-After`, clients retry), lets open SSE turns finish within their 60 s bound (§5.1) and then exits. Compose sets
`stop_grace_period: 75s` on `api` and `worker` (≥ the 60 s turn bound + margin); SPIKE-15 verifies that Coolify
honours `stop_grace_period` on redeploy. The E3 restart sweeper stays as the backstop for a hard kill.

### 6.2 Stages

```
capture.stored ─► normalize ─► stt ─► cleanup ─► extract ─► route ─► file ─► notify
     (text captures enter at cleanup)                                  └─► embed (async)
```

| Stage | Input → output | Notes |
|---|---|---|
| `normalize` | original audio → `normalized.opus` (16 kHz mono) + duration + VAD chunks | ffmpeg runs only in the no-network `sandbox` container (§8.1.2: protocol/format allow-lists, duration and size caps), driven by the `worker` through a file spool; queue `pipeline.audio` (short notes, ≤ 600 s) or `pipeline.audio.long` (meetings and longer files, 10-minute window jobs), §6.1. Chunking (size, overlap, per-adapter cap, stitching) follows **03-ai §3.3** (currently 60–300 s at silences, 1.5 s overlap, `stt` input ≤ 5 min); this file does not restate the numbers. Same rule for meetings (F8.4). |
| `stt` | chunks → `transcripts` (version n, segments, lang tags) | `SpeechToTextProvider` interface (`packages/ai/speech`), provider + model from `ai_task_config` task `stt.transcribe`; workspace `vocabulary` + people names passed as hints/prompt where supported. |
| `cleanup` | `text_raw` → `text_clean` | LLM task `text.cleanup`: punctuation, fillers, dialect kept, Franco → Arabic script only when safe; never changes meaning (eval-gated, 03-ai). |
| `extract` | `text_clean` + context pack → `extractions.output` (structured, multi-item) | Context pack = workspaces, active projects, goals, recent people, aliases top-k (bounded tokens). Date spans resolved **deterministically** by `core/time/resolveEgyptianExpression` against the user's zone, work week (D-097) and prayer times; the LLM only marks spans. |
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

- Transient (429, 5xx, timeouts, network): one in-process retry, then the next model/adapter in the chain (03-ai
  §2.1 rule 2); pg-boss backoff applies only after the chain is exhausted. No backoff on the critical path, so the
  8 s STT / 6 s extract p95 budgets (03-ai §2.1) and the 25 s NFR hold.
- Schema-invalid structured output: **one** repair retry to the same model with the validation error, then the next
  model in the chain, then **`processing_state='failed'`** (`failure_stage='extracting'`) with the transcript and audio kept
  and Retry offered; `needs_review` is reserved for successful runs with low-confidence or flagged output (03-ai §2,
  E2 F2.3 B8 are authoritative).
- Permanent (unsupported audio, policy refusal, chain exhausted for STT): mark `processing_state='failed'` +
  `failure_stage`, notify "تعذّر فهم التسجيل — اسمعه أو أعد المحاولة", keep the audio, show in Inbox with Retry. A DLQ
  entry alerts the operator.
- Budget (`ai_budgets` row with `scope='ai'`, cap $50/month per tenant with alerts at 50/80/100 %, D-026; behaviour
  owned by 03-ai §8.2): at `degraded` non-capture generative tasks switch to
  their cheapest chain; at `capped` the **capture pipeline never stops** — `stt.*`, `text.cleanup`, `extract.items`,
  `extract.datetime`, `intent.whatsapp` (and `route.workspace`) continue on their `budget_fallback_model`, the agent
  runs on its budget fallback without escalation, and the brief is text-only; every task marked `pause` in 03-ai
  §8.2 (letters, pulses, nudges, …) waits until the cap is raised or the month resets. The task list is 03-ai §8.2's;
  this file does not restate it beyond the capture path.

### 6.5 Observability

- OpenTelemetry traces: API span → job (trace context in job data) → each stage → each provider call. Attributes:
  `tenant_id`, `capture_id`, `task_key`, `model_id`, `attempt`. No transcript text in spans/logs (PII); text is only
  in the DB.
- pino JSON logs with the same ids. Metrics: stage latency histograms (for the p50/p95 NFR), queue depth & age,
  failure rate per stage/model, cost per day, STT seconds.
- `ai_usage` row per call; cost from OpenRouter's reported usage/cost when available (verify response fields),
  otherwise estimated from catalog prices. Daily rollup feeds F0.8 and budget alerts.
- `capture_events` gives a per-capture timeline in the app ("why is this still processing?").
- **Errors and crashes (D-022):** self-hosted **GlitchTip** receives Sentry-SDK events from api, worker, mobile
  (iOS/Android), web and desktop; `beforeSend` scrubbing removes content (F0.8) and source maps/dSYMs are uploaded
  from CI. GlitchTip is a separate Coolify resource with its own database (§8.1), so an app outage does not take the
  error tracker with it. A **free external uptime checker** probes `/healthz` of web, api and sync and the backup
  heartbeat (T0.8-10); it is the only monitor that works when the whole host is down.
- **Metrics, logs and traces ship in M0** (D-013, D-022): the Compose resource runs an `otel-collector` and the ops
  stack chosen in 06-quality §8.1 inside the §8.1.1 budget; nothing is deferred to a later milestone.

---

## 7. Notifications & scheduling

### 7.1 Channels

| Channel | Mechanism | Notes |
|---|---|---|
| iOS/Android push | Expo Push Service → APNs/FCM (`expo-notifications`) | **Full content by default** (D-043): title and body carry the real text (it passes through Expo/Apple/Google, listed in §9.6); `notify_prefs.push_previews='minimal'` switches to content-free payloads ("3 new items filed") fetched on open. Receipts polled into `notification_deliveries`; invalid tokens disable the device. Actions (Undo, Snooze, Done) via notification categories. |
| Local notifications | `expo-notifications` scheduled on device for upcoming `reminders` (next 7 days) | Offline fallback; dedupe by reminder id when the server push also arrives (client drops duplicates). |
| Web | Web Push (VAPID) via a service worker (Expo web export + custom SW (verify)) | Optional; desktop-class users get Tauri. |
| Desktop | Tauri notification plugin, fed by the sync stream (`notifications` table) while the app runs; tray badge | No server push to desktop; if the app is closed, mobile push covers it. |
| Email | **Resend** API (D-020), sending domain `dawwen.toctive.com` (SPF/DKIM/DMARC records, verify Resend's required records) | Magic links, digests, export ready; long personal content (monthly letter, Wrapped, future letters) only if `notify_prefs.long_content_channels` includes `email` (D-048) and **link-only** (D-103: a notice plus a deep link; the monthly letter's own text may be included only if `monthly_letter_include_text` is on; future letters and Wrapped never include text; no audio attachments, ever). |
| WhatsApp | Template (or session message) to the owner's own number (opt-in) | For people who live on WhatsApp; rate-limited; long personal content only if `long_content_channels` includes `whatsapp_self` (D-048), link-only under the same D-103 rules as email; counts against the WhatsApp spend cap (D-059). |

Delivery policy in `packages/notify`: at most `notify_prefs.push_max_per_day` (12) pushes per user per day across all
classes (D-044). **Budget on heavy days (D-077):** ritual pushes (`class='ritual'`: morning brief, close-the-day,
weekly review) are always reserved and never dropped for budget; a filed capture gets one collapsed confirmation push
(`capture_confirm_push`) to the **capturing device only** (D-078) for the first `capture_confirm_individual_max` (3)
captures of the day, after which further confirmations batch into one "N more saved" push (cadence owned by F3.7) or
show silently in-app. **WhatsApp-sourced captures get no push at all (D-076)**: the in-chat "saved" reply with Undo is
that channel's confirmation. Reminders, nudges and rituals go to **all** the owner's devices and dismissal on one
clears the others (D-078, §2.8). Nudges only inside the user's `notify_prefs.nudge_windows` (default 09:00–22:00 every
day, D-079), deferred to the next window start otherwise (D-044). **The window gates nudges only (D-099):** rituals
(`class='ritual'`: morning brief at `brief_time`, default 08:00, close-the-day at `close_day_time`, weekly review at
`weekly_review_slot`) fire at their own configured times even when those fall outside every nudge window, and are
never deferred to a window start; `scheduler.tick` therefore evaluates `nudge_windows` only for `class='nudge'`
rows; respect quiet hours, prayer windows (no nudges in the
`religious_prefs.prayer_quiet_min` (default 15) after adhan — **only when `religious_features_enabled`** and `religious_prefs.features.prayer_anchors`), Ramadan
iftar quiet (only when Ramadan mode is active on that date, §2.7), `nudge_rules.max_per_day`, and collapse
duplicates by `dedupe_key`. Morning brief audio is generated
ahead of time (TTS job at brief_time − 15 min) and linked from the push. **TTS cost rule (D-105):** every spoken output
(brief, agent replies, car mode) uses an in-envelope voice (one that keeps the monthly AI spend inside the D-026 cap);
the morning-brief voice is upgraded to a premium voice only when a named cost lever (03-ai: caching, batching, a
cheaper model elsewhere) demonstrably pays for the difference, recorded in `ai_task_config` with that lever named,
and an upgrade is reverted automatically if the budget state reaches `degraded`; TTS never silently pushes spend over D-026.

### 7.2 Scheduling

- `scheduled_runs.next_run_at` is materialized per user/rule in UTC, computed from the user's IANA zone (default
  `Africa/Cairo`), work days (`time_prefs.work_days`, D-097) and prayer times; recomputed when settings, location or DST rules change.
- `scheduler.tick` (pg-boss cron, every minute, singleton) selects due rows `FOR UPDATE SKIP LOCKED`, enqueues the
  concrete job with `singletonKey = <run_id>:<next_run_at>` (no double sends after restarts), then advances
  `next_run_at`. Missed runs (downtime) fire once if within a grace window (brief: 2 h), else skip. The job is sent in
  the transaction that advances the row (pg-boss `send` with the transaction as `db`), so a killed tick did both or
  neither. `dawwen_ops` finds the tenants with rows due (RLS policy `jobs`, ids and times only); each tenant's rows are
  then taken as `dawwen_app` in that tenant's scope, one savepoint per row, so a failing row or tenant never stops the
  others. Nudge rows: `kind='nudge'`, `rule_id` = the `nudge_rules` id, `payload.kind` the nudge kind (T3.7-01).
- **Nudge run materialization (T3.7-02).** The times come from `core/notifications/nudge-schedule.ts`
  (`nextNudgeRunAt`, `dueNudgeRun`), pure and shared by the worker and the API: a trigger's schedule (`interval` on a UTC
  grid, or `daily` at a wall time; optional `days`: `work_days` or fixed weekdays) in the user's zone, skipping days
  outside it, with a time the clocks skip moved to the end of the gap and a repeated one taken once; an occurrence
  inside a prayer hold moves to the hold's end. Holds exist only with `religious_features_enabled`: adhan →
  +`prayer_quiet_min` for the five prayers (`features.prayer_anchors`), Friday Dhuhr − 30 → +`jumuah_block_min`
  (`features.jumuah_block`), at the user's city (Cairo without one). Ramadan holds stay with the policy (T3.7-03).
  The worker writes one row per registered trigger and user (id and `rule_id` deterministic; until the `nudge_rules`
  table exists every kind runs on its trigger's default) in three ways: `nudge.materialize {tenant_id, user_id}`
  (queue `stately`, key = user), sent by a command in its own transaction when a `user_settings` change moves the clock
  (zone, city, religious switch, work days, prayer settings: `nudgeClockMoved`). A send while a job for the user waits
  is dropped by `stately`; that job still reads the change, because the materializer reads `user_settings` `FOR
  SHARE` first and so waits for the command, which holds the row (`lockSettings`) from before its send until its
  commit. Then `nudge.materialize_sweep` every hour
  and on boot, for every user (new accounts, new triggers, changed time-zone data); and the tick, which moves each run
  with the clock as it is when the run fires. The materializer writes only changed times (each write raises
  `lock_version`), reads the current time only after it holds the user's rows (locked in id order), leaves a row that
  is already due to the tick and never writes a time at or before the row's `last_run_at` (a recompute never drops or
  repeats a run), and inserts with `ON CONFLICT DO NOTHING`; lock order is settings, then runs, and the tick takes rows
  `SKIP LOCKED`, so nothing deadlocks. The sweep is one pass over all users, not batched or checkpointed (to revisit
  when the tenant count grows).
- Reminders use the same mechanism (`reminders.fire_at` → `notify.send`).

### 7.3 Prayer times & calendar specifics

- Computed locally and on the server with **`adhan` (adhan-js)**, method **Egyptian General Authority of Survey**
  (Fajr 19.5°, Isha 17.5°; `methodAdjustments.dhuhr = 0`, because the library adds a minute that Egypt does not print),
  Shafi Asr, location from `user_settings` (default Cairo 30.0444, 31.2357). Wrapped in `core/time/prayer.ts`;
  no network dependency (works offline, used by the date resolver:
  "بعد الضهر" → after Dhuhr). Within a minute of the times printed in Egypt (`docs/spikes/SPIKE-09.md`).
  The day is passed as year, month and day: `adhan` reads a `Date` in the zone of the process.
- **Parts of the day (T2.4-03):** `core/time/parts-of-day.ts` maps every `part_of_day` but `work_end` to an instant
  on the day it is said of: the F2.4 R02/R17 rows, and for the parts those rows do not list, «بعد <صلاة>» = the adhan
  + 30 min (window to the next prayer), «قبل <صلاة>» = the adhan as a deadline and 30 min before it as a reminder or
  start, «صلاة الجمعة» = Friday's Dhuhr (+45 min after it), «التراويح» = Isha (window to Isha + 90). Prayer times
  come through the context's `prayer_times`; whether a day is in Ramadan (R17 confidence 0.6 outside it) is asked of
  `core/calendar` (`ramadan` rows), never `seasons`. The resolution carries the part's `window` for the explanation.
- **Time zones (T2.4-01):** `core/time/zone.ts` takes zone offsets from the engine's `Intl.DateTimeFormat` (IANA
  data in ICU on Node, browsers and the Tauri webview), with no time-zone library and never a fixed offset. On Hermes,
  `apps/mobile` loads FormatJS `DateTimeFormat` with every zone (`add-all-tz`) when the `@dawwen/i18n` probe fails;
  the probe also checks Egypt's summer time, so a phone with zone data from before 2023 gets the bundled data.
  A local time skipped in spring moves to the first valid minute; one repeated in autumn takes the first occurrence.
  The resolver context (`resolveContext`) injects `now`, the zone, `time_prefs` with the effective work week, prayer
  times, the Hijri table and `core/calendar`.
- **Prayer anchors (T5.6-03, F5.6 Behavior 3):** `core/time/anchor.ts` holds `AnchorSpec = {prayer, relation:
  'after'|'before', offset_min ≥ 0}` (offset at most 720) and `anchorToInstant(date, spec, prayerTimes)` = the adhan
  of that day's prayer ± the offset in elapsed minutes, so clock changes cannot move it; `nextAnchorInstant(now, spec,
  zone, prayerTimes)` gives the first one at or after `now` (said after it has passed: the next day's). Defaults:
  «بعد X» = X + `religious_prefs.prayer_buffer_min[X]` (15), «قبل X» = X − 30 (`defaultAnchor`, `anchorForPart` for
  the resolver's five-prayer parts of the day). `anchorFromColumns` / `anchorToColumns` convert to the signed
  `offset_min` that `reminders` (`prayer_anchor`) and `habits.anchor_offset_min` store. Pure: `now` and the prayer
  times are passed in.
- **Recurrence (T2.4-06, F2.4 R15):** `core/time/rrule.ts` turns a `WhenSpec` with a `recurrence` into a canonical
  RFC 5545 RRULE (`items.rrule`; BYDAY in the order of the user's week, WKST written only for WEEKLY with INTERVAL > 1,
  where Saturday weeks (D-036) change the occurrences) plus the time of each occurrence: a wall-clock time, a prayer
  `AnchorSpec` («كل يوم بعد الفجر» = daily + Fajr + 30 min, never a fixed clock time) or the whole day. What the phrase
  leaves to DTSTART is written out («كل أسبوع» said on a Monday = `BYDAY=MO`), and the series starts on its first
  matching day, so an INTERVAL counts from there. `nextOccurrences(series, from, zone, n, {prayer_times})` evaluates
  the rule on the civil days of the zone and only then makes instants, so clock times keep their wall time across
  Egypt's clock changes and anchors follow each day's adhan. A time past midnight is stored on the day it happens:
  «كل خميس نص الليل» (R02: 00:00 of the next date) is `BYDAY=FR` at 00:00. «قبل <صلاة>» as a deadline is the adhan
  itself; R17 Ramadan parts whose first fasting day is outside Ramadan (`core/calendar`) get confidence 0.6. Only FREQ
  DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, BYDAY without ordinals, BYMONTHDAY, BYMONTH, WKST, COUNT and UNTIL are read;
  any other part is refused, not evaluated wrongly, and a rule with no occurrence within 400 years (one Gregorian
  cycle) throws instead of ending quietly. No RRULE library (decided in T4.3-04): the `rrule` package's TZID support
  returns floating dates that every caller must convert, and the DST fixtures of `core/time/recurrence.test.ts`
  (Cairo's skipped 00:30 and repeated 23:30, wall clocks kept across both changes) hold on this engine by construction.
  `X-DAWWEN-FROM=COMPLETION` marks a rule that counts from the last completion («كل 3 أيام من آخر مرة»; no BY part,
  no COUNT). `core/time/recurrence.ts` builds F4.3 on it: `expand(series, overrides, range, zone)` (skipped, moved and
  edited occurrences; overrides the rule no longer has come back as `orphans` for «مواعيد اتغيرت»), the picker presets
  (`presetRule`/`presetOf`; «كل يوم شغل» writes out the owner's work days), `nextOccurrenceAfter` (by the rule from the
  owner's day, or from the completion) and `splitRule` for «دي والجاية». A bare 7–11 inside a recurrence always asks (R03's
  «nearer reading» says nothing about later occurrences). `resolveEgyptianExpression` sends every spec with a
  `recurrence` here (after the `now` and Hijri-event rules, which refuse one; a time log with one is refused): the
  value is `{kind: 'recurrence', rrule, start, time, first}`, where `start` is DTSTART's day, `time` the clock time,
  prayer anchor (`reminders.anchor` + `offset_min`) or whole day, and `first` the first occurrence (an instant, or a day
  for a day series); each R03 ambiguity option is such a series. The marks of the parts of the day, the Ramadan check
  and the R17 confidence are `parts-of-day.ts`'s (`PART_RULES`, `isRamadanDay`), one source for one-off and repeating
  phrases.
- Hijri dates that drive behavior come from a table of Umm al-Qura months in `core/calendar/hijri.ts`, generated from
  Node's ICU and compared with it in a test, so every device agrees with the server (SPIKE-09). `Intl`
  (`islamic-umalqura`) only displays them. Egypt starts a month a day later when the moon sets soon after the
  sun; the table marks those. Ramadan and Eid dates are computed into `calendar_overrides` rows
  (`source='computed'`), then confirmed or shifted ±1 day by the user (F7.2); every Ramadan-dependent behaviour asks `core/calendar`
  "is Ramadan mode active on date D?" (§2.7) and never reads `seasons`. Ramadan 1448 AH is expected to begin around
  8 February 2027 (computed and forecast in Egypt; the announcement decides), so the stub provider must
  ship with M1 (date understanding such as "بعد رمضان"). Ramadan **lite** (shifted hours, iftar/suhoor anchors,
  lighter plans) ships in whichever milestone is live before Ramadan 1449 (28 Jan 2028, SPIKE-09) (D-040); full mode
  stays M6.
- Egyptian holidays (D-041): curated national rows are maintained under the system tenant in `calendar_overrides`
  (`source='curated'`), Islamic holidays are computed from the Hijri calendar, and a decree that moves a holiday is a
  curated update the owner confirms before it affects plans.
- **`core/calendar` as built (T2.4-05).** `hijri-table.ts` holds 1440–1480 AH (2018–2058): per year the first day of
  Muharram, the twelve month lengths and the minutes the moon stays up after sunset in Cairo on the eve of Ramadan,
  Shawwal and Dhu al-Hijja. `pnpm hijri:table` writes it from Node's ICU and a low-precision Sun/Moon model (within a
  minute of SPIKE-09's figures); a `tools/scripts` test fails when it is stale, and a `core` test compares every day
  with the engine's `islamic-umalqura`. Under 30 minutes (`LOW_MOON_MINUTES`) the month is marked `egypt_may_lag`:
  Egypt's sighting may start it a day after Umm al-Qura, so the confirmation (T7.2-05) offers the next day first.
  `holidays.ts` is the built-in list (`HolidayKey`s; Coptic Christmas, 25 January, Sham el-Nessim from the Coptic
  Easter, 25 April, 1 May, 30 June, 23 July, 6 October as `curated` rows; Islamic New Year, the Mawlid, Arafat,
  Ramadan, Eid al-Fitr (3 days) and Eid al-Adha (4 days) as `computed` rows). `calendarProvider({rows})` is
  `ctx.calendar`: the built-in rows plus the visible `calendar_overrides` rows (none until T7.2-01), one row per
  occurrence (Ramadan and the Eids: kind + Hijri year, whatever the name; a public holiday: its `HolidayKey`, from
  an optional `holiday_key` or else found in the folded `name`/`name_alt`, + Hijri or Gregorian year), `user` beating
  `curated` beating `computed`, then the narrower scope, the confirmed row and the latest `updated_at`. Each row
  stands alone: shifting Ramadan does not move Eid al-Fitr, so the owner confirms each (T7.2-01 should store
  `holiday_key` when the owner confirms a decree move). The resolver flags a day taken from an
  unconfirmed row as `calendar_unconfirmed: 'computed' | 'curated'` for the explanation. R16 runs from `WhenSpec`
  (`anchor:'hijri_event'`); R21 is `resolveHoliday({holiday, relation}, ctx)`, because `WhenSpec` v1 has no holiday
  field: a v2 `anchor:'holiday'` with `holiday: HolidayKey | null` maps onto it one to one, and the date lexicon
  (T2.4-07) would map holiday words to the same keys.
- **The date chip's quick chips (T2.4-11).** `core/time` `quickDates(ctx)` resolves the editor's quick chips
  (`QUICK_DATE_KEYS`: «بكرة», «بعد الضهر», «آخر الأسبوع», «الأسبوع الجاي», «بعد العيد») as fixed `WhenSpec`s through
  `resolveEgyptianExpression`, so a chip gives the same day as the phrase said in a capture (rollover, `week_start`,
  prayer times, `calendar_overrides`); a chip that does not resolve is left out. `pickedWhenOf(value, zone)` turns a
  resolved value into the picker's `{day, time}`; `quickDateSpec(key)` is the spec to store with the item.
  `@dawwen/i18n` `dateChipText()` writes the chip («الجمعة، 15 يناير · آخر الأسبوع») and `dateFieldTexts()` the
  editor's words; `@dawwen/ui` `DateField` is the chip and its editor (docs/design-system.md).
- **Every day is a workday by default** (D-097: `time_prefs.work_days` = all seven, hours 09:00–21:00, per-workspace
  overrides); the week starts **Saturday** (D-036) and ends **Friday**; "آخر الأسبوع" resolves to the last workday of
  the week (Friday by default; the last `work_days` day if the owner configures days off) and "الأسبوع الجاي" tasks
  are due **Friday of next week** (D-098, amending D-036's Thursday rule; the same `week_end_convention` rule, so a tenant with configured days off gets their last workday of next week). "بكرة" rolls over at **Fajr** by default
  (D-037); a date-only "النهارده" said after midnight and before Fajr resolves to the end of the running user-day
  (the next Fajr), consistent with D-037 (D-114); the explanation shows the rule applied.

---

## 8. Infrastructure (D-009, D-013, D-018, D-019, D-022, D-023)

The whole stack runs on **the owner's existing Coolify server**. Each environment is one Coolify **Docker Compose
resource** built from `infra/compose/docker-compose.yml`, in its own Coolify project (`dawwen-prod`,
`dawwen-staging`). Coolify's proxy terminates TLS (Let's Encrypt) and routes hostnames to services; Coolify stores
the environment variables and secrets; CI deploys through the Coolify API (§8.5). The Compose file stays portable
(plain Compose + labels), so services can later move to another host (D-009). Coolify behaviour used here (proxy type
and labels, compose `depends_on` conditions, env injection, per-service domains, API endpoints, token scopes, RBAC)
is **(verify)** in **SPIKE-15**.

### 8.1 Docker Compose services (prod resource)

| Service | Image | Notes |
|---|---|---|
| `web` | `caddy:2` (file-server mode, no TLS, verify tag) | Serves the static Expo web export with the CSP and security headers from `infra/web/` (single source `infra/web/csp.json`, also injected into Tauri, §9.7), cache rules, `/.well-known/apple-app-site-association` and `assetlinks.json`. TLS, HSTS and routing are Coolify's proxy. Replaces the former edge `caddy` service. |
| `api` | `ghcr.io/toctive-com/dawwen-api:${DAWWEN_IMAGE_TAG}` | Node 22 LTS (verify current LTS), stateless. Sets its own security headers (`@fastify/helmet`) and CORS (§4.1). **Two listeners:** public `:8080` (the only port attached to the Coolify domain; `/internal/*` → 404) and internal `:8081` (internal Compose network only, never routed by the proxy; serves `/internal/bridge/*` and `/healthz` detail). `stop_grace_period: 75s` (§6.1). |
| `migrate` | same image as `api`, one-shot | Runs Drizzle migrations and pg-boss schema migration as `dawwen_owner` (§9.2); `api` and `worker` `depends_on: {migrate: {condition: service_completed_successfully}}` (verify Coolify honours it, SPIKE-15). **Fallback** if Coolify does not honour the condition (or restarts the exited container): migrations run as a Coolify **pre-deployment command** in the `api` container (verify availability for Compose resources), else as a separate one-shot Coolify resource the deploy script runs and polls before triggering the app deploy (§8.5); `api`/`worker` additionally refuse to start if the schema version is behind their image (startup check). |
| `worker` | `ghcr.io/toctive-com/dawwen-worker:${DAWWEN_IMAGE_TAG}` | No ffmpeg, image decoder or MIME parser in this image: those run in `sandbox` (§8.1.2). Can scale to N replicas (pg-boss is multi-consumer safe). Graceful pg-boss stop on `SIGTERM`, `stop_grace_period: 75s` (§6.1). |
| `sandbox` | `ghcr.io/toctive-com/dawwen-sandbox:${DAWWEN_IMAGE_TAG}` | ffmpeg, image re-encode, MIME parse for attacker-controlled files. **`network_mode: none`, no secrets, no DB or object-store credentials**, read-only root, shares only the `media-spool` volume with `worker` (file-spool protocol, limits and CI checks in §8.1.2). **Short audio lane** (`pipeline.audio`, input ≤ 600 s), images and MIME. |
| `sandbox-long` | same image as `sandbox`, `SANDBOX_LANE=long` | **Long audio lane** (`pipeline.audio.long`: meetings and files over 600 s, one 10-minute window per job, §6.1). Identical isolation to `sandbox` (`network_mode: none`, no secrets, read-only root); `nice 15`, `cpus: 1.0`, lowest `cpu_shares`; mounts only `media-spool/long/`. Exists so a running 3 h transcode cannot block a short voice note. |
| `egress-proxy` | squid or equivalent, pinned (verify, SPIKE-15) | Only route to the internet for `api` and `worker`: CONNECT allow-list from `infra/egress/allowlist.txt`, a second listener without allow-list but with the `safeFetch` IP rules for user-supplied hosts (CalDAV, Web Push, §9.5). Target design; enforcement layers, fallback and residual risk in §8.1.2 item 7. |
| `powersync` | `journeyapps/powersync-service:<pinned>` | Config from `infra/powersync`, secrets via Coolify env. Version 1.31.1, the one tested, or later; usage reports off (`telemetry.disable_telemetry_sharing: true`). The proxy routes only `/sync/stream`, `/sync/checkpoint-request` and `/write-checkpoint2.json` on `sync.`; the admin API (`/api/*`, token `api.tokens`, a Coolify secret) and `/probes/*` share the same port and stay internal (SPIKE-02). CORS per §4.1. |
| `powersync-compact` | same image as `powersync` | Runs the service's `compact` every night at 04:30 Africa/Cairo (after `sync.window_sweep` and the retention jobs, §9.4.1) from a small Node scheduler as its entrypoint, in its own container so a large compaction cannot take `powersync`'s memory (SPIKE-02, T0.5-05). Storage credentials only; no port. |
| `postgres` | `ghcr.io/toctive-com/dawwen-postgres:<pg17-pgvector-pgbackrest pinned>`: built in CI from `pgvector/pgvector:pg17` (verify tag; pgvector ≥ 0.8, §2.6) plus the **pgBackRest binary of the same version** as the backup runner and its config from `infra/postgres/` (no secrets; repo keys via Coolify env) | `wal_level=logical`, `max_slot_wal_keep_size` (§3.3), `max_connections=70` (budget in §8.1.1), `archive_mode=on`, `archive_command = pgbackrest --stanza=dawwen archive-push %p` pushing **straight to the B2 repo** with **`archive-async=y`, a quota'd spool dir on the LUKS volume and `archive-push-queue-max`** (backlog budget and degradation order: §8.2 "Archive-failure policy"), `archive_timeout=300`; extensions `vector`, `pg_trgm`, `citext`, `pgcrypto`. Data on the encrypted Dawwen data volume (§9.1). No domain, no published port. Image rebuilt and re-pinned by Renovate; CI checks that the pgBackRest versions of `postgres` and `pgbackrest` match. |
| `pgbackrest` | same `dawwen-postgres` image, entrypoint = scheduler (e.g. `supercronic`) | Scheduled `backup --type=full` (weekly) / `diff` (daily), `expire`, `check`, and a heartbeat to the uptime checker (T0.8-10). It mounts the Postgres data volume **read-only** and the Postgres Unix-socket volume, which is how pgBackRest backs up a co-located cluster without SSH (verify against the pinned version in SPIKE-07; **fallback**: pgBackRest TLS server mode (`tls-server-*`) inside the `postgres` container, with the sidecar as the TLS client). WAL archiving does not depend on this container (it runs inside `postgres`). |
| `objectstore` | **Garage or MinIO, self-hosted on the server** (D-018; SPIKE-07 picks) | Note: MinIO's community distribution changed in 2025 (binary/console availability) (verify); Garage (AGPL, S3-compatible) is the leading candidate. Data on the encrypted volume. External S3 as primary is ruled out by D-018. **Addressing:** path-style on the single host `s3.<env host>` (no wildcard DNS, no per-bucket TLS), presigned URLs signed against `S3_PUBLIC_ENDPOINT` while the API talks to the store on `S3_ENDPOINT` internally (§3.5); bucket CORS for browser `PUT` is in §4.1. **Disk isolation:** object data sits on its own LUKS volume (`/srv/dawwen/<env>/objects`) or, if only one volume is available, under a filesystem quota (XFS project quota or a fixed-size LUKS file container; verify in SPIKE-15) sized so a full object store cannot exhaust Postgres's disk; F0.8 alerts at 80 % of the object-store quota and separately at 80 % of the Postgres volume (06-quality owns the rules). |
| `otel-collector` | `otel/opentelemetry-collector-contrib` | Exporters chosen in 06-quality; part of the M0 observability stack (D-013). |
| Ops stack (metrics/logs/traces, 06-quality §8.1) | per 06-quality | Ships in **M0** (D-013, D-022), internal only; dashboards reachable only through an authenticated Coolify-proxied host or an SSH tunnel (06-quality decides). |
| `whatsapp-bridge` | `ghcr.io/toctive-com/dawwen-whatsapp-bridge:${DAWWEN_IMAGE_TAG}` | Compose **profile `bridge`**, not started by default (D-008) (verify Coolify honours Compose `profiles`, SPIKE-15). **Fallback:** the bridge is its own Coolify resource from a separate `infra/compose/bridge.yml`, attached to the prod resource's internal network (verify cross-resource networking) and deployed only when the owner enables it. |

**Separate Coolify resource: GlitchTip** (D-022), in its own Coolify project with its own Postgres (and whatever
cache it needs, verify current GlitchTip requirements), on host `errors.dawwen.toctive.com`. It receives Sentry-SDK
events from every app and service of both environments (one GlitchTip project per app per environment). Kept out of
the app resource so an app outage or a bad deploy does not take error reporting down with it.

**Networks.** Only `web`, `api`, `powersync` and `objectstore` get a Coolify domain (and so join the proxy network);
everything else is on an internal Compose network with no domain and no published port. Postgres is never exposed.
For `objectstore`, only the **S3 API port** is routed to `s3.<env host>`; its admin API, web console and metrics
ports stay on the internal network (metrics scraped by the ops stack internally), and the admin credentials are
Coolify secrets. Buckets are private: no anonymous/public bucket policy, anonymous listing disabled, access only by
scoped keys and presigned URLs. Post-deploy check (T0.6-05, run by the §8.5 health gate): unauthenticated `GET` of a
known object key and unauthenticated `LIST` of each bucket on the public host return 403, and the admin/console
ports are unreachable from outside.
The bridge talks to `api` only over the internal network (`/internal/bridge/*` on the internal listener `:8081`, HMAC);
the public `api.` host never serves `/internal/*`. **Post-deploy check (T0.6-05, extended):** from outside the host,
`https://api.<env host>/internal/bridge/allowlist` (and any `/internal/*` path) returns 404, the PowerSync admin and
health paths (`/api/*`, `/probes/*`) on `https://sync.<env host>` return 404 or 403, and a request with a valid
PowerSync token to an API route returns 401 (§4.2).

**Hostnames (D-014).**

| Env | Web | API | Sync | Object store (presigned URLs) | Email-in |
|---|---|---|---|---|---|
| prod | `dawwen.toctive.com` | `api.dawwen.toctive.com` | `sync.dawwen.toctive.com` | `s3.dawwen.toctive.com` | `*@in.dawwen.toctive.com` (MX → Cloudflare Email Routing, §4.4) |
| staging (D-023) | `staging.dawwen.medisync-solutions.com` | `api.staging.dawwen.medisync-solutions.com` | `sync.staging.dawwen.medisync-solutions.com` | `s3.staging.dawwen.medisync-solutions.com` | none (email-in tests use the CI stack with signed fixture posts) |

`dawwen.medisync-solutions.com` itself answers with a permanent redirect to `https://dawwen.toctive.com` (Coolify
proxy redirect, or a Cloudflare redirect rule if that zone is on Cloudflare). The passkey RP ID, universal/app links,
OAuth redirect URIs and the Resend sending domain all use `dawwen.toctive.com` (§4.2). DNS records for app hosts are
**DNS-only** (not proxied by Cloudflare) so TLS ends at Coolify's proxy and SSE, PowerSync streams and multipart
uploads are not subject to CDN buffering, body limits or timeouts. Cloudflare Email Routing needs the
`toctive.com` zone on Cloudflare DNS, which is already the case (checked 2026-12-18, D-092); SPIKE-14 still verifies that
Routing accepts the `in.` subdomain with a catch-all.

#### 8.1.1 Resource budget (shared Coolify host)

The host is shared with Coolify itself (and possibly the owner's other apps), so the budget is stated as **Dawwen's
footprint** plus the headroom the host must have. Every Dawwen container has a hard `mem_limit` and a `cpu_shares`
weight in Compose. Numbers are starting points, re-measured by SPIKE-06, SPIKE-15 and 06-quality Q-01.

| Service | Memory limit | CPU shares (default 1024) | Notes |
|---|---|---|---|
| `postgres` | 2.5 GB (`shared_buffers` 768 MB, `work_mem` 16 MB, `maintenance_work_mem` 256 MB) | 2048 | Index builds run off-peak (pgvector HNSW only once it is needed, §2.6). |
| `powersync` | 512 MB | 1536 | Sync latency is user-visible; higher weight than the worker. |
| `powersync-compact` | 512 MB | 256 | Idle except for the nightly `compact`; SPIKE-02 compacted 50 000 overwritten rows within 512 MB. |
| `api` | 512 MB | 1536 | |
| `worker` | 0.75 GB | 512 | Orchestration and API calls only; media decoding moved to `sandbox`. |
| `sandbox` (short lane) | 0.5 GB (`pids_limit` 128, tmpfs workdir 256 MB) | 512 | ffmpeg for one short audio job at a time (`pipeline.audio` concurrency 1, input ≤ 600 s), image re-encode, MIME parse. Normal priority: owner voice notes are never queued behind a long job. |
| `sandbox-long` (long lane) | 0.75 GB (`pids_limit` 128, tmpfs workdir 512 MB) | 128 | Same image, `SANDBOX_LANE=long`; one 10-minute window of `pipeline.audio.long` at a time, `nice 15`, `cpus: 1.0`. A 3 h meeting transcode can never starve the short lane, `api` or `powersync`. |
| `egress-proxy` | 128 MB | 256 | Allow-list proxy for `api`/`worker` (§8.1.2). |
| `web` | 64 MB | 256 | Static files only. |
| `objectstore` | 384 MB | 512 | |
| `pgbackrest` | 128 MB | 256 | |
| `otel-collector` | 192 MB | 256 | Memory limiter processor; drops telemetry under pressure, never blocks the app. |
| Ops stack (06-quality §8.1) | **≤ 1.0 GB total** | 256 | Retention: metrics 7 days on-host (longer only if Q-01 shows headroom), logs 7 days, traces 3 days. If Q-01 shows the full Grafana + Prometheus + Loki + Tempo stack does not fit 1.0 GB, the ladder is: drop Tempo (traces sampled to logs) → replace Loki with rotated JSON files (`docker` `local` driver, 7 days) → OpenObserve single binary. 06-quality owns the choice; this budget is the constraint. |
| `whatsapp-bridge` (profile `bridge`) | 256 MB | 256 | Off by default. |
| **Prod resource total** | **≈ 8.2 GB** (≈ 7.7 GB before `powersync-compact`, ≈ 7.2 GB before the second sandbox lane) | | |
| GlitchTip resource | ≈ 1.0 GB (verify) | 256 | Separate resource, D-022. |
| Staging resource (D-023) | **1.75 GB hard cap** total (1.5 GB before the sandboxes) (`cpus: 1.0`, `blkio` weight 100) | 256 | Smaller limits per service; runs only while needed (below). |
| Coolify itself (proxy, Coolify app, its DB/Redis) | measured by SPIKE-15 (≈ 1 GB, verify) | — | Not ours to limit; counted for headroom. |
| OS + page cache | ≥ 0.8 GB | — | |

**Host requirement:** free RAM on the Coolify host ≥ prod + GlitchTip + staging + Coolify + OS ≈ **12.75 GB** (12 GB before `powersync-compact`, whose 512 MB are used only at night, and the 0.25 GB staging gained for the sandboxes) (≈ 6 vCPU
and ≥ 200 GB disk for audio, backups spool and images), on top of any other workloads already there. SPIKE-15
inventories the host (CPU, RAM, disk, other workloads, Coolify version, proxy, volume-encryption options). If the
headroom is short, staging runs **on demand only** (stopped by default; CI starts it through the Coolify API for a
deploy rehearsal and stops it afterwards) before anything is cut from prod. **Decided (D-091):** if SPIKE-15 finds the
host short of headroom, staging runs on demand and no extra server is bought; the ops-stack ladder below is the next
step, and only a shortfall that survives both is raised to the owner as a new question.

**Reservations, OOM priority and restart policy.** `mem_limit` is a ceiling, not a reservation: if the owner's other
workloads exhaust host RAM the kernel OOM killer still picks a victim by score, and it must never be Postgres. The
Compose spec therefore sets for every service: `mem_reservation` (≈ 80 % of the limit for `postgres`, `powersync` and
`api`, 50 % for the rest), **`oom_score_adj`** (Postgres −500, `powersync` and `api` −200, `objectstore` −100, `web` 0,
`worker`, `sandbox` and `sandbox-long` +300, `otel-collector` +500, `whatsapp-bridge` +600, ops stack +700, the staging resource +800, so
the kernel takes the ops stack and staging first and Postgres last), **`restart: unless-stopped`** on every service, a
`pg_isready` healthcheck on Postgres with `start_period: 60s` (an OOM-killed Postgres comes back by itself and crash
recovery is not treated as flapping) and `stop_grace_period: 60s` for it. Whether Coolify passes `oom_score_adj`,
`mem_reservation` and `pids_limit` through to the containers is **(verify, SPIKE-15)**; fallback: the owner sets
`oom_score_adj` for the Postgres container with a host start hook recorded in `docs/ops/host.md` (T0.6-13). F0.8 alerts
on any container OOM-kill event and on any Postgres restart (06-quality owns the rule). SPIKE-15 also records the other
workloads' memory over a week; if their peaks plus this table exceed host RAM, the D-091 ladder applies before
anything else. (The E0 F0.6 edge case "Dawwen containers keep their reserved limits" is replaced by this paragraph;
E0 owner.)

**Postgres connection budget** (`max_connections=70`, `superuser_reserved_connections=3`, about 10 MB per backend
inside the 2.5 GB limit). Pool sizes come from env (`DB_POOL_*`) **per replica**:

| Consumer | Role | Connections |
|---|---|---|
| `api` main pool | `dawwen_app` | 12 |
| `api` auth pool | `dawwen_auth` | 3 |
| `api` pg-boss (`send` inside domain transactions) | `dawwen_app` | 2 |
| `worker` main pool (jobs hold a connection only inside a transaction, so this is below the sum of queue concurrencies) | `dawwen_app` | 10 |
| `worker` pg-boss (fetch, maintenance) | `dawwen_app` | 6 |
| `worker` ops pool | `dawwen_ops` | 3 |
| `powersync` (highest count in SPIKE-02 with source pool 2, storage pool 5 and `max_data_fetch_concurrency: 5`: it opens more than its pool sizes) | `powersync_repl`, `powersync_storage` | 5 + 11 |
| `powersync-compact` (one bucket at a time on a storage pool of 5; a test measures its peak against this, T0.5-05) | `powersync_storage` | 5 |
| Grafana data source | `dawwen_reporting` | 2 |
| `pgbackrest` sidecar (check, backup control) | backup role (verify) | 2 |
| `migrate` (deploy time only) | `dawwen_owner` | 1 |
| Operator `psql`, restore drill | — | 3 |
| **Total (one `api`, one `worker`)** | | **65 of 67 usable** (the compose-lint check leaves 61 for the services: with Grafana and `pgbackrest` they need 62, so one of them must shrink when they arrive) |

A second `worker` replica adds 19, so scaling the worker requires either smaller pools or a pooler: a compose-lint
check (T0.6-17) sums `DB_POOL_*` over the replica counts and fails if Σ > `max_connections` − 9. **No pooler at launch.**
`withTenant()` uses `SET LOCAL` inside a transaction, which is compatible with pgbouncer **transaction pooling**, so
pgbouncer can be added in front of the `api`/`worker` main pools without code changes; pg-boss (advisory locks, verify
LISTEN use) and `powersync_repl` stay direct. Trigger: connections > 70 % of `max_connections` for 15 min (F0.8 alert)
or a second worker replica. SPIKE-13 measures `SET LOCAL` overhead, pool behaviour at these sizes and Drizzle prepared
statements under transaction pooling (verify); SPIKE-06 measures worker concurrency against a 10-connection pool.

**Degraded profile (headroom guard).** D-013 keeps the full observability stack in M0, but on a shared host it must
be able to shrink without a redeploy of the app. The Compose file defines a `DAWWEN_OPS_PROFILE` switch
(`full` default / `degraded`), applied by setting the env var and redeploying through the Coolify API (§8.5):

| Profile | Ops stack | Other changes | Freed (approx.) |
|---|---|---|---|
| `full` | Grafana + Prometheus + Loki + Tempo (06-quality §8.1), retention per the row above | — | — |
| `degraded` | Tempo off (traces sampled into logs by the collector), Loki at minimum (3 days, 128 MB limit), Prometheus 3-day retention and scrape interval 60 s | staging stopped (on-demand only, §8.5); `postgres` `shared_buffers` unchanged (the app is never squeezed first) | ≈ 0.6–0.8 GB (verify, Q-01) |

Trigger: the Infra dashboard alert "host available memory < 1.5 GB for 15 min" or "swap-in > 0 for 15 min" (06-quality
owns the alert) pages the owner, whose runbook step (T0.6-12) is to switch to `degraded`; it is never switched
automatically, so a transient spike cannot silently drop telemetry. If `degraded` is still short, the §8.1.1 ladder
continues (Loki → rotated JSON files → OpenObserve).

**Load and chaos tests never run on this host** (D-023): they run on ephemeral CI stacks (06-quality §2.7).

#### 8.1.2 Container hardening baseline (services that parse attacker-controlled files)

`normalize` decodes forwarded WhatsApp/email audio, meeting audio and shared media; `extract.image` decodes untrusted
images; the email path parses hostile MIME, and attachments are served back through presigned URLs. A decoder bug must
not hand an attacker the `dawwen_app`/`dawwen_ops` pools, `DAWWEN_MASTER_KEY` or the B2 keys, which the `worker` holds in
its environment. (The JWT signing key is held by `api` only, never by the `worker`, §8.4.) Hence:

1. **Baseline for every Dawwen service** (CI-enforced, item 8): non-root `user:` (image `USER` ≠ 0), `read_only: true`
   root filesystem with `tmpfs` for `/tmp` and named volumes only where the service stores data, `cap_drop: [ALL]`
   (capabilities added back only through a reviewed exemption), `security_opt: [no-new-privileges:true]`, default
   seccomp/AppArmor (never `privileged`, no Docker socket, no host network or PID namespace), `pids_limit`, `mem_limit`,
   `mem_reservation`, `oom_score_adj`, `restart` (§8.1.1). Exemptions (`infra/compose/baseline-exemptions.yml`, one
   reason each, in CODEOWNERS) are expected for `postgres`, `objectstore`, `pgbackrest` and `whatsapp-bridge` (verify
   what each needs, SPIKE-15). **T0.6-17 result:** `postgres` meets the whole baseline (uid 999, socket on a `tmpfs`);
   `objectstore` needs only `read_only` exempted, because Compose cannot write `configs` content into a read-only
   container and the Garage image has no shell. Files other services need arrive as base64 variables instead.
2. **Media sandbox.** `sandbox` (`apps/sandbox`) has `network_mode: none`, no environment secrets, no DB or object-store
   credentials, a read-only root, a `tmpfs` workdir (256 MB short lane, 512 MB long lane), `pids_limit: 128` and a CPU quota. It
   runs as **two containers from one image, one per audio lane** (§6.1): `sandbox` (short lane, normal priority, input
   ≤ 600 s enforced by the sandbox itself) and `sandbox-long` (`SANDBOX_LANE=long`, `nice 15`, `cpus: 1.0`). Each
   mounts only its own spool subdirectory (`media-spool/short/` or `media-spool/long/`, same volume, separate bind
   paths) shared with the `worker`; image re-encode and MIME parse run on the short lane. Both have the same
   isolation settings. **Protocol:** the worker downloads the object into
   `media-spool/in/<job>/`, atomically writes a request manifest `{op: audio.normalize | image.reencode | mime.parse,
   limits}`, and waits for `out/<job>/result.json` plus outputs; the sandbox deletes its input when done; the worker
   checks output type and size against the manifest and uploads from `out/` only. A wall-clock kill ends a stuck job;
   the capture ends `processing_state='failed'` with `failure_code='E_MEDIA_REJECTED'` (added to the `core` enum in
   T0.5-17), audio kept, Retry offered. No path ever passes a URL to the sandbox.
3. **ffmpeg.** `-nostdin -protocol_whitelist file,pipe` (no `http`, `tcp`, `concat`, `subfile`, `data`); `ffprobe`
   first, and the container format must be on an allow-list (m4a/mp4/mov, webm/matroska, ogg, wav, mp3, aac, flac, amr;
   verify against the formats real clients and WhatsApp send) else reject; no user-supplied filters or options;
   fixed output (`-map 0:a:0 -vn -sn -dn -ac 1 -ar 16000`, Opus); caps: input ≤ 2 GB (§3.5), probed duration ≤ 4 h,
   output size cap (`-fs`), wall time ≤ max(60 s, 0.5 × media duration) per chunk under `timeout --kill-after=5` (a long-lane window is 10 minutes, so ≤ 300 s),
   `-threads 2`, `ulimit -t`. **T0.6-18 result:** the image builds ffmpeg itself (static, LGPL-2.1-or-later, no GPL
   parts) with the `file` protocol, the allowed demuxers and audio decoders only, so `http`, `concat`, `subfile` and
   playlists cannot be opened at all and the whitelist is `file` alone; `ulimit -t` is ffmpeg's own `-timelimit`
   (`RLIMIT_CPU`), and `timeout --kill-after=5` a kill of the process group by the sandbox (`docs/sandbox.md`).
4. **Images.** Decode and **re-encode every image** (libvips/sharp, verify) to JPEG/WebP with metadata stripped,
   `limitInputPixels` ≤ 40 MP, input ≤ 25 MB, first frame only. Only the re-encoded derivative is ever rendered inline;
   originals are never served inline. SVG, HTML, PDF and any other non-raster type are never decoded or rendered:
   they are stored as opaque `doc` attachments, download-only.
5. **MIME.** Parsed in the sandbox: raw ≤ 25 MB (also the Worker cap, §4.4), ≤ 50 parts, nesting ≤ 10, header size
   caps, no remote fetch of any resource; HTML parts are reduced to text by a sanitizer before they leave the sandbox;
   attachments become opaque objects; nothing from a mail is executed or rendered.
6. **Downloads from `s3.`** are `Content-Disposition: attachment` with `X-Content-Type-Options: nosniff` and
   `Content-Security-Policy: sandbox`, and a `Content-Type` from the server-side allow-list, forced by signed
   `response-*` overrides (§3.5) plus a store or proxy header rule where available (verify, SPIKE-07). The only inline
   types are sandbox re-encoded images and normalized audio, with fixed types and `nosniff`.
7. **Network egress.** **SPIKE-15 result (2026-12-23): on Coolify, (b) below does not hold.** Coolify connects every
   service, including one without a domain, to the stack network, which has a route out, so an `internal: true`
   network alone does not stop egress. `network_mode: none` (a) is unaffected. Egress control for `worker` therefore
   relies on the host-firewall layer (DOCKER-USER rules), which is required, not optional; T0.6-17 checks it with a
   container that must fail to reach the internet. Compose can enforce two things by construction and cannot filter by hostname: (a) `sandbox` and `sandbox-long` have
   `network_mode: none`; (b) `worker`, `otel-collector` and the ops stack have no domain, so they sit only on
   an `internal: true` backend network and the sole container that can reach the internet from there is `egress-proxy`
   (attached to both networks): `worker` therefore reaches OpenRouter, the speech vendors, Resend, Meta, Google/Microsoft,
   Expo push, Open-Meteo, B2 and GlitchTip only through its allow-list. **Checked (T0.6-17):** Node 26's `fetch` uses
   `HTTPS_PROXY` only with `NODE_USE_ENV_PROXY=1`, which `api` and `worker` therefore set; the egress proxy is
   `ubuntu/squid` (Canonical's maintained image, pinned by digest). The host rules are
   `infra/host/dawwen-egress-firewall.sh`, run by the owner (`docs/ops/host.md`). (c) `web`, `api`, `powersync` and `objectstore` are attached to the Coolify
   proxy network for inbound traffic, which also routes to the internet, so their egress is restricted by a **host-level
   rule** (DOCKER-USER/nftables on the Dawwen subnets, recorded in `docs/ops/host.md`, T0.6-13): `web` and `powersync`
   none; `api` only to `egress-proxy`; `postgres` (archive push), `pgbackrest`, the replica job and `objectstore` only to the B2
   endpoint (an IP set refreshed from DNS). Verify in SPIKE-15 whether the host rule is acceptable on the shared Coolify
   server and whether the proxy can attach to an `internal` network, which would make (c) unnecessary. **Fallback** if
   neither works: items (a) and (b) only, with open egress for `api`, `web`, `powersync` and `objectstore` recorded as a
   residual risk in 05-roadmap.
8. **CI checks.** `T0.6-17` (Compose baseline lint over the rendered file: each service has the item 1 keys or an
   exemption row; `sandbox` and `sandbox-long` have `network_mode: none`, no secret env and no DB credentials; `Σ DB_POOL_*` budget of
   §8.1.1; egress networks as above). `T0.7-29` (sandbox tests in CI: crafted ffmpeg inputs with an `http://`, a
   `file:///etc/passwd` and a `concat:` reference, a decompression-bomb image and a deeply nested MIME are rejected
   within the limits and make no network call; `docker run` of the sandbox image asserts there is no outbound
   connectivity; `s3.` download headers test: `attachment`, `nosniff`, `sandbox` CSP, forced content type).

### 8.2 Backups (PITR)

Off-site destination: **Backblaze B2** (D-019), S3-compatible API, a dedicated bucket per environment and purpose
(`dawwen-<env>-pgbackrest`, `dawwen-<env>-objects`, `dawwen-<env>-erasure-ledger`), application keys scoped to one
bucket each (verify B2 key scoping and pgBackRest/rclone compatibility with the B2 S3 endpoint, SPIKE-07). B2 keeps
every version of a file until a lifecycle rule hides/deletes it, so the noncurrent-version rule below is mandatory on
the `pgbackrest` and `objects` buckets (verify B2 lifecycle semantics: `daysFromHidingToDeleting`); the
erasure-ledger bucket has its own rules (below).

- **pgBackRest**: continuous WAL archiving + weekly full / daily differential to the B2 bucket, repo
  encryption `aes-256-cbc` with a key held outside the server. Retention: 2 full (≈14 days PITR) + monthly fulls kept 6
  months. RPO ≤ 5 min (`archive_timeout=300`), RTO ≤ 2 h. Topology (§8.1): `archive-push` runs inside the custom
  `dawwen-postgres` image straight to B2; scheduled backups run from the `pgbackrest` sidecar.
  **Pre-deploy safety point (replaces the earlier "pre-deploy `diff` backup from CI", which CI cannot trigger
  without SSH, §8.4):** in prod, the one-shot `migrate` service, before running migrations, calls
  `pg_create_restore_point('deploy-<sha>')` and `pg_switch_wal()` (`EXECUTE` granted to `dawwen_owner` only; verify both are grantable without superuser on PG17, SPIKE-06), then
  waits until `pg_stat_archiver.last_archived_wal` has passed that segment (timeout 120 s → migrate fails, deploy
  aborts). With continuous archiving this gives an exact named PITR target for every deploy at no backup cost;
  migrations are expand-only (T0.7-06), so rollback is normally the previous image, and PITR to `deploy-<sha>` is
  the documented last resort (T0.6-12). E0 F0.7/T0.7-05 and 06-quality `deploy.yml` replace "pre-deploy pgBackRest
  `diff`" with this step (E0/06 owners).
- **Archive-failure policy (WAL backlog budget).** The slot bound of §3.3 limits only the PowerSync slot. A failing
  `archive_command` (B2 outage, expired or rotated B2 key, bucket-scope mistake) is a second, independent way for WAL
  to pile up on the same LUKS volume as audio and the spool, and a multi-day failure would fill the disk, stop Postgres
  and capture with it. So the backlog has its own budget and a fixed degradation order (T0.6-04, T0.6-06):
  1. **Bounded async archiving:** `archive-async=y`, `spool-path` on a quota'd directory, and
     **`archive-push-queue-max=8GB`**. When the queue exceeds it, pgBackRest acknowledges new WAL to Postgres without
     archiving it (so Postgres keeps running and `pg_wal` recycles) and logs the drop; exact semantics, units and what the
     queue measures (spool vs unarchived `pg_wal` segments) for the pinned version are **(verify, SPIKE-07)** and
     covered by the chaos test below.
  2. **Named disk budgets** (sized in SPIKE-06/SPIKE-07 against the measured WAL rate and asserted by an ops check that
     they sum to less than the Postgres volume with the objects' own quota, §8.1): spool **10 GB**, `pg_wal`
     (`max_wal_size` 2 GB + the §3.3 slot bound 15 GB), and the object-store quota of §8.1. The three limits are
     independent; none relies on another.
  3. **Alerts (F0.8; 06-quality §8.3 owns the rule, E0 T0.8 alert task to add):** archive queue at **25 %** of
     `archive-push-queue-max` (warning, notify the owner) and at **50 %** (critical, repeats every 15 min), in addition to
     the existing `last_archived_time` lag > 15 min; `pg_stat_archiver.failed_count` rising; the Postgres volume at 80 %
     (§8.1); a daily and post-key-change `pgbackrest check`; and a B2 application-key expiry reminder 14 days ahead.
  4. **Degradation order when the budget is hit, availability first (D-111): bound the backlog, then pause archiving, never stop Postgres or capture.** (i) 25 % / 50 %: page
     the owner (a failed B2 key is the usual cause: runbook T0.6-08 rotation). (ii) 100 % of the queue: **archiving is paused** (unarchived WAL is
     dropped; a **high-severity** alert is raised and stays until resolved); **the PITR chain breaks at the gap** (earlier backups stay restorable to their own consistent points),
     while Postgres, capture, sync and the pipeline keep running; a critical alert "WAL archive gap since <time>" is
     raised. (iii) After the cause is fixed the runbook (T0.6-12) **forces a new full backup** at once (the
     differential/incremental chain is invalid across the gap), then `pgbackrest check`; PITR is available again only
     from that full onward, and the runbook states the RPO during the gap (the last good backup). (iv) If the volume still
     reaches 90 %, the PowerSync slot is invalidated first (§3.3), then new uploads are refused with 503 before any
     Postgres write is refused.
  5. **Chaos test (ephemeral CI stack only, D-023; T0.6-06 and 06-quality §2.7):** make B2 unreachable (and, as
     separate cases, an expired key and a wrong bucket scope) for a simulated **48 h** (WAL generated at the measured
     production rate with time compression, or `pg_switch_wal()` load until 100 % of the queue is crossed). Pass: Postgres
     stays up and accepts writes, `capture.create` and the pipeline keep working, the 25 % and 50 % alerts fire, the queue
     is dropped at its maximum, disk stays below the guard; after B2 returns, the forced full backup completes, a PITR to
     a time after it succeeds, and a PITR target inside the gap is refused with a clear message.
- **Object storage** (deletion must reach every copy, §9.4.1):
  1. *Versioning* on the primary bucket (where the store supports it; Garage's S3 versioning support is
     **(verify)** in SPIKE-07, and without it the primary keeps current objects only) with a lifecycle rule that
     **expires noncurrent versions and delete markers after 14 days** (`OBJECT_NONCURRENT_DAYS`, ≤ 30 by rule;
     stated in the retention matrix and on the privacy page).
  2. *Off-site replica* (D-018 primary on the server, D-019 B2 replica): nightly one-way sync of `t/` to the B2 bucket that **propagates
     deletions** (sync mode, not copy; e.g. `rclone sync` (verify)), so `retention.apply` and `deletion.execute`
     deletions reach the replica within 24 h. The replica bucket has the same 14-day noncurrent-version expiry
     (ransomware protection without indefinite retention). Total worst case after a deletion: ≤ 1 day + 14 days.
  3. *Client-side encryption* of replicated objects (e.g. rclone `crypt` remote, AES-256 (verify)) with
     `OBJECT_REPLICA_KEY`, escrowed off-server like the pgBackRest key (below); Backblaze sees only
     ciphertext and encrypted names.
  4. `retention.apply`, `deletion.execute` and `person.erase` (§9.6) delete the current key and **all its versions**
     on the primary (`DeleteObject` with `versionId` per version), then enqueue a replica purge for the same keys
     rather than waiting for the nightly sync; the F0.10 scanner lists object versions and the replica bucket.
  5. *Eval samples* (`dawwen-evals`, 03-ai §6.2) are part of the same delete-propagating, client-side-encrypted
     replica (prefix `evals/` in the replica bucket), and every sample removal (consent withdrawal, `person.erase`
     step 6, account deletion) deletes all versions on the primary and enqueues the same immediate replica purge;
     the F0.10 scanner covers both.
  E0 owner: update F0.6 Behavior "Object storage" and T0.6-05 (versioning + noncurrent-expiry lifecycle) / T0.6-06
  (delete-propagating encrypted replication, version-aware purge) to match.
- **Erasure ledger** (`ops.erasure_log`, §2.1.1; E0 F0.10, T0.10-19, M1). A PITR or object restore would bring back
  purged or erased data (D-046, D-053), and the PITR also rolls the ledger table back, so every ledger insert is
  also appended, by the same job after its commit, to an **off-database copy**: JSONL objects
  (`<env>/<yyyy-mm-dd>/<job-run-id>.jsonl`, content-free rows only) in `dawwen-<env>-erasure-ledger`. That bucket
  has versioning on, **object lock** (compliance mode, retention ≥ the 6-month backup window) if B2 supports it for
  this bucket type (verify, SPIKE-07), no lifecycle deletion inside the lock period, and its **own application key**
  with write-only (no delete) capability for the worker plus a separate read key used only by the restore
  runbook (verify B2 capability scoping, SPIKE-07). Both keys have their own escrow entry (below). A ledger append
  that fails is retried by the job; an alert fires if the B2 copy lags the table by > 1 h.
  **`ops:erasure-replay`** (T0.10-19) reads the union of the restored table and the B2 copy, takes every entry with
  `erased_at` newer than the restore point, and re-applies it idempotently (re-delete rows and objects, re-redact
  per rule (a), re-delete eval samples) through the same `retention.*`/`deletion.*` code paths.
- **Restore order (runbook T0.6-12, every PITR or object restore, prod or drill):** (1) restore Postgres and/or
  objects with `api`, `worker` and `powersync` stopped; (2) **drop and recreate `powersync_storage`** and drop any
  replication slot left in the restored cluster (slots are not restored, and the restored bucket storage and
  checkpoints no longer match the WAL position; PowerSync also recovered without this step in SPIKE-02, but the step
  keeps erased text out of its storage); (3) run `ops:erasure-replay` and wait for exit 0; (4) start `worker`, then
  `powersync` (it recreates its slot and re-replicates from a snapshot), then `api`; devices re-sync. The API refuses
  to open until the replay has written its completion marker for the restored timeline (startup check).
- **Restore drill: owner-run, monthly, about 15 minutes (D-112)** (`tools/scripts/restore-drill.sh` into a scratch
  container on the owner's own machine; checks row counts and a checksum query) — a backup never restored is not a
  backup. The script is **interactive**: it prompts for each escrowed key (master key, pgBackRest repo passphrase,
  object-replica key, ledger read key) from the owner's password manager, holds them in memory for the run only, and
  **keys are never stored on the server or in CI** (no CI secret, no Coolify env var holds an escrowed key). A
  monthly reminder (`class='system'`, content-free) and a drill-age metric alert (> 40 days since the last success; the
  script's last step pings a dedicated heartbeat URL of the external uptime checker, which holds no secret) make a skipped drill visible;
  the staging/CI restore test of the **non-secret** paths (06-quality) continues to run without escrowed keys. The drill also (a) decrypts one `tenant_secrets` row
  **per `key_version`** with the escrowed `DAWWEN_MASTER_KEY` (fetched from escrow, not from Coolify's env),
  (b) restores using the pgBackRest repo key retrieved from off-server escrow, and (c) restores one object from the
  B2 replica with the escrowed `OBJECT_REPLICA_KEY`, and (d) follows the full restore order above: `powersync_storage`
  reset, then `ops:erasure-replay` against the escrowed ledger read key, asserting that an entry written after the
  restore point (a seeded `retention_purge` and, from M3, a `person_erase`) is re-applied (E0 F0.6 AC 8, F0.10
  AC 7/11). A drill that only works with keys from the live server fails.
  The drill never runs inside the prod resource and never on a runner or server that stores the keys.
- **Key escrow.** `DAWWEN_MASTER_KEY` (all versions still referenced), the pgBackRest repo cipher passphrase,
  `OBJECT_REPLICA_KEY` and the erasure-ledger bucket's read key are held in **two** off-server locations: the owner's password manager and a second, offline
  copy (printed sealed copy or a hardware-encrypted USB in a separate physical location). Rotation order for the
  master key: add new version → re-wrap all DEKs (job) → verify decrypt of every row → update escrow in both
  locations → retire the old version only after the oldest backup that references it has aged out of PITR
  retention. Runbook: T0.6-08 (E0 owner).
- **JWT signing key is not escrowed** (§8.4): loss forces a rotation, not a re-login; the drill generates a new one.
- **Bridge auth state is not escrowed.** `BRIDGE_AUTH_STATE_KEY` is generated on the host when the bridge is
  enabled, is never backed up or escrowed, and the restore drill does not touch it: restoring the bridge means
  re-pairing (F9.3: re-pairing is cheaper than a stolen WhatsApp session). Only if the owner explicitly enables
  auth-state backups (F9.3 option, off by default) is the key escrowed like the others and added to the drill.
- PowerSync bucket storage (`powersync_storage`) lives in the same cluster, so pgBackRest **does** capture it, but a
  restored copy is never used: it is inconsistent with the new replication state, so the restore order above drops
  and rebuilds it from Postgres (SPIKE-02).
- **Coolify's own backups** contain the environment's env values (secrets). If Coolify instance backups are
  enabled, they go to a separate B2 bucket with its own key and encryption (verify Coolify backup encryption options,
  SPIKE-15); they are never the restore path for Dawwen data (pgBackRest + replica are) and never the canonical copy of
  secrets (the password manager is, §8.4).

### 8.3 Object storage layout

`t/{tenant_id}/captures/{capture_id}/original.{ext}`, `…/normalized.opus`, `…/chunks/{n}.opus`,
`t/{tenant_id}/attachments/{id}`, `t/{tenant_id}/wa-media/{id}`, `t/{tenant_id}/email/{id}.eml`,
`t/{tenant_id}/tts/{id}.mp3` (lifecycle: 30 days), `t/{tenant_id}/exports/{id}.zip` (lifecycle: 7 days). Every
prefix has a row in the retention matrix (§9.4.1). Tenant prefix enables per-tenant
deletion and export. Presigned URLs are scoped to a single key, ≤ 15 min; GET URLs force the response headers of §3.5/§8.1.2.

### 8.4 Secrets (public repo, D-006)

- The repo contains only `.env.example` files with every variable documented and dummy values. `gitleaks` runs as a
  pre-commit hook (lefthook) and in CI; GitHub secret scanning + push protection enabled.
- **Prod/staging secrets are Coolify-managed** (D-009): set as environment variables on the environment's Coolify
  resource (marked secret/locked so the UI does not echo them, verify), substituted into the Compose file as
  `${VAR}`; `infra/coolify/env.schema` lists every variable name per service with no values, and a startup check in
  each service fails fast on a missing variable. Values are stored in Coolify's database on the server (encrypted by
  Coolify's app key, verify). Only the owner's Coolify account may view or edit the Dawwen projects (verify Coolify
  team/RBAC, SPIKE-15). The canonical copy is in the owner's password manager. No encrypted secrets in the repo
  either (an AGPL public repo makes ciphertext a permanent public target; key loss/leak is unrecoverable).
- **Coolify API credentials are secrets** (D-009): one API token per environment, stored only as GitHub
  **environment** secrets (`staging`, `production`, the latter with required reviewers), never in the repo, plan
  docs, workflow files or logs. **Token isolation is a SPIKE-15 pass criterion** (also 06-quality §6.1 and `T0.6-15`):
  **SPIKE-15 (2026-12-23): Coolify 4.7 tokens can be limited to chosen projects, environments or resources.** A
  token limited to one project got 404 on every other project's resources and 403 on servers, keys, teams and project
  creation, so each environment gets a token limited to its own project, with read, write and deploy, and without
  `read:sensitive` or `root`. Step (1) of the ladder below applies; the deploy leg is checked against a dummy
  out-of-scope resource in CI. The `staging` environment auto-deploys on every push to `main` with no reviewers; if its token can
  reach the production project it can read or overwrite prod env vars (`DAWWEN_MASTER_KEY`, B2 keys,
  `BRIDGE_SHARED_SECRET`), redeploy prod or the owner's other apps and so bypass the `production` reviewers, and a
  token that can read secrets makes a leaked staging token a full compromise of the Coolify server. **Pass:** the
  staging token receives 403/404 on every production resource and on every non-Dawwen resource, and the production
  token cannot touch non-Dawwen resources. **Fallback ladder if it fails (D-118):** if tokens turn out to be team-wide, **Dawwen gets its own Coolify team**, or a separate scoped token per environment where Coolify supports it; production deploys stay behind the GitHub `production` environment approval gate either way. The ladder: (1) resource-scoped tokens (or a separate scoped token per environment); (2) Dawwen (or staging) in its
  **own Coolify team** (or its own Coolify instance on the same host), so each token is team-scoped; (3) only if neither exists, CI does not deploy production: it builds and pushes the image and the owner
  sets `DAWWEN_IMAGE_TAG` and triggers the deploy himself (manual tag change, or a per-resource deploy-webhook URL held
  as a secret in the `production` environment only). Step (3) changes the D-009 deploy flow, so it is raised to the
  owner as a new question only if (1) and (2) both fail. **CI/ops check:** the staging token is exercised against a
  production resource id and must get 403/404; it runs in the health gate (`T0.7-05`), weekly, and after every Coolify
  upgrade. The deploy step passes it only through an env var to `curl`, with shell tracing off
  and GitHub log masking; a CI check fails any workflow that echoes it. Rotation: revoke in Coolify, replace the
  GitHub secret, documented in the T0.6-08 runbook.
- Other CI credentials (GHCR token, EAS token, Cloudflare API token for the Email Worker deploy, GlitchTip auth token
  for source-map upload) are GitHub environment secrets too. There is **no SSH deploy key**: CI never logs into the
  host.
- **JWT signing key (RS256; API and PowerSync tokens, F0.4/F0.7).** Whoever holds the private key can mint a token for
  any `tenant_id`, so it has its own custody design:
  - *Where it lives:* a **Coolify secret on the `api` service only** (`JWT_SIGNING_KEY_PEM`, with `JWT_SIGNING_KID`),
    listed in `infra/coolify/env.schema` for `api` and for no other service. It cannot be a `tenant_secrets` row (it
    must exist before the database is reachable, and it is not per tenant). It is **never in the `worker`,
    `powersync`, `bridge`, `sandbox*` or `migrate` environment**: the worker does not mint tokens (the probe and capture
    credentials are opaque, §4.2), and PowerSync only ever sees the **public** JWKS. T0.6-17 (Compose lint) fails if
    `JWT_SIGNING_*` appears in any other service's rendered environment, and the `api` container's env is not
    readable from `worker` (separate containers, no shared volume).
  - *Public keys and `kid`:* the JWKS (`/.well-known/jwks.json`, §3.3) serves every key in `JWT_PUBLIC_KEYS` (a
    non-secret JSON set of `{kid, public JWK}`, current + retired still inside the overlap). `kid` =
    `<YYYYMM>-<first 8 hex of the JWK thumbprint>`; every token carries it; the algorithm is pinned to `RS256` (no
    `alg: none`, no HMAC with the public key). The API verifies against its own key set, never against a `jku`/`x5u`
    header.
  - *Quarterly rotation (runbook T0.6-08, script `tools/scripts/rotate-jwt-key`):* (1) generate the new pair offline-
    capable (`openssl`/`jose`), (2) add the new public JWK to `JWT_PUBLIC_KEYS` and redeploy `api` (still signing with
    the old key), (3) wait **at least PowerSync's JWKS cache lifetime + 15 min** (20 min; PowerSync refreshes the key
    set after 5 min, SPIKE-02), (4) switch `JWT_SIGNING_KEY_PEM`/`KID` to the new key and redeploy, (5) after the
    longest token life (10 min access/sync tokens) plus 1 h margin, remove the old public key from `JWT_PUBLIC_KEYS`.
    Refresh tokens are opaque and independent of this key, so rotation never signs anyone out.
  - *Emergency rotation (suspected leak; same runbook):* generate a new pair and replace **both** the signing key
    and `JWT_PUBLIC_KEYS` with only the new key (no overlap), set `JWT_MIN_IAT` to now (the API rejects any token
    issued earlier even if some key still verifies it), redeploy `api`, then **restart `powersync`**, in this order: that drops its cached JWKS and closes every
    open stream. Then
    revoke all refresh-token families (`sign out everywhere`, F0.4) if the leak window may have exposed refresh tokens
    too. **For sync data the leak lasts until that restart:** whoever has the
    key can sign a token for any user with a life of up to 24 h, PowerSync has no counterpart to `JWT_MIN_IAT`, and an
    open stream runs until its token expires (SPIKE-02). A
    `security_events` row (`auth.signing_key_rotated`, detail: `kid`, `reason` `scheduled`/`emergency`) is written by
    the `api` startup when it sees a new `kid`.
  - *Escrow / loss (§8.2):* **not escrowed on purpose.** Losing the key costs one rotation (devices keep their opaque
    refresh tokens and receive new access tokens), whereas an escrowed copy is another leak path. The restore drill
    starts the restored `api` with a freshly generated key and asserts that existing refresh tokens still work.
  - *Tests (T0.4-11):* a token signed by an **unknown `kid`**, by a **retired `kid`** past the overlap, by a valid
    key with `alg: none`/HS256-with-public-key, and one issued before `JWT_MIN_IAT` are all 401 on `/v1/*` and
    rejected by the PowerSync JWKS path in the integration stack; a rotation test runs steps (2)–(5) against the
    local stack and asserts old tokens verify during the overlap and fail after it.
- Per-tenant integration secrets (WhatsApp tokens, calendar OAuth refresh tokens, optional per-tenant OpenRouter key)
  are stored in `tenant_secrets` with envelope encryption: AES-256-GCM per-row DEK, wrapped by `DAWWEN_MASTER_KEY`
  (env, 32 bytes per version, `1:<base64>,2:<base64>`; the highest `key_version` encrypts). Guide: `docs/secrets.md`.
- Mobile/desktop builds contain no secrets (only public URLs and the Expo project id).
- **Server-side switches and endpoints that are env, not data** (names go in `infra/coolify/env.schema`, dummy values in
  `.env.example`; the startup check fails on a missing one): `WA_AGENT_ON_CLOUD` (**default `off`**, D-057: agent chat
  over the WhatsApp Cloud API stays disabled until a terms review, flipping it needs a recorded owner decision; E9
  `T9.6-03` regenerates `.env.example` with it), `MIN_CLIENT_BUILD_{IOS,ANDROID,WEB,DESKTOP}` (§3.4 rule 15),
  `S3_ENDPOINT` (internal) and `S3_PUBLIC_ENDPOINT` (signing host, §3.5), `DB_POOL_*` (§8.1.1) and
  `DAWWEN_OPS_PROFILE` (§8.1.1).

### 8.5 Environments

| Env | Where | Data | Notes |
|---|---|---|---|
| `dev` | Developer machine: `docker compose -f compose.yml -f compose.dev.yml up` (postgres, powersync, objectstore, otel) + `pnpm dev` for api/worker/mobile | Seed data, fake STT/LLM providers by default (`AI_FAKE=1`), real OpenRouter key optional | Expo dev client; Tauri dev pointing at Metro web. |
| `staging` | **Separate Coolify project `dawwen-staging` on the same host** (D-023), same Compose file, its own Postgres, object-store bucket, B2 buckets, secrets, GlitchTip projects and hostnames (§8.1, `staging.dawwen.medisync-solutions.com`), under the 1.75 GB / 1 CPU hard cap (§8.1.1). Stood up in **M0** together with prod (`T0.6-09`, M0): with D-013's all-platform M0 there is a store/desktop release path from the start and it needs a rehearsal target. Runs always-on if §8.1.1 headroom allows, otherwise on demand (CI starts/stops it via the Coolify API). Used for deploy rehearsal, smoke tests, manual pre-release checks with real external services (Google Calendar sandbox account F4.6, WhatsApp test number F9.2/F9.6), a low-rate latency probe while running, and demos. **Never used for E2E, load or chaos**, which run on the ephemeral CI stack (D-023, 06-quality §2.7). | Synthetic + anonymized eval data only, never prod copies | EAS `preview` channel, Tauri pre-release channel. |
| `prod` | Coolify project `dawwen-prod` on the owner's Coolify server (D-009) | Real | EAS `production` channel; desktop builds unsigned for now (D-016), Tauri updater manifests still signed with the Tauri updater key (§9.7). |

Mobile app variants: bundle ids `com.toctive.dawwen` / `.preview` / `.dev` so all three can be installed side by side.

**Mobile build and distribution (D-108, refining D-074).** Native iOS/Android builds run **first on free GitHub-hosted
runners** (macOS runner for iOS, Linux for Android) with the fingerprint cache of D-074: a JS-only change rebuilds the
bundle only, a native-fingerprint change rebuilds the shell. **EAS is used for what it is best at and costs nothing
for at our volume (verify the free tier at setup): credentials management, store Submit and EAS Updates** (the OTA
channels `preview`/`production`, whose compatibility with the command gate is §3.4 rule 15). **EAS Build is paid for
only if measured runner build times block a milestone** (06-quality records the build-time metric and the trigger).
Apple signing: the **Toctive organization** Developer enrollment is the target (D-015); **only if it is still pending
at M0 exit** a personal Apple Developer account is used as an interim for TestFlight and device builds (D-107). The
interim account owns nothing beyond the preview bundle ids, and the move to the organization account is a planned
task (app transfer or re-publish under the organization's team, bundle ids unchanged; verify transfer constraints) done before any App Store
release; the plan does not rely on the personal account beyond that window. Credentials and the EAS token are CI secrets
(§8.4), never in the repo.
Deployments (D-009): CI builds images → GHCR (tag = git sha) → calls the Coolify API for the target environment:
(1) set `DAWWEN_IMAGE_TAG` on the resource, (2) trigger a deploy, (3) poll the deployment status, then (4) run the
health gate against the public `/healthz` and a smoke test (exact endpoints (verify), SPIKE-15). Migrations run in the
one-shot `migrate` service before `api`/`worker` start, after it sets the prod `deploy-<sha>` restore point (§8.2);
they are expand-only so the previous image still works (T0.7-06). Rollback = the same API calls with the previous sha. `main` deploys to staging automatically; a tagged
release deploys to prod after the GitHub `production` environment approval (T0.7-05; details in 06-quality). Mobile
and desktop artifacts never go through Coolify.

---

## 9. Security & privacy

### 9.1 Encryption

- In transit: TLS 1.2+ everywhere (Coolify's proxy, Let's Encrypt; HSTS on every app host); internal Compose network
  traffic is unencrypted but never leaves the host. Calls to B2, Resend, OpenRouter, Expo and Cloudflare are HTTPS.
- At rest: the existing Coolify host's disk is not assumed to be encrypted. Dawwen's stateful data (Postgres,
  object store, pgBackRest spool, PowerSync storage) lives on a **dedicated LUKS volume** mounted at
  `/srv/dawwen/<env>` and bind-mounted into the services (an attached block volume if the provider offers one,
  otherwise a LUKS file container; verify Coolify bind-mount support and the provider's options, SPIKE-15). A start
  guard in the stateful services refuses to start if the path is not on the unlocked mapper device, so a reboot can
  never silently write plaintext to the host disk. Unlocking after a reboot (manual by the owner over SSH, or a key
  fetched from a remote key server) is the 06-quality / T0.6-12 runbook; until unlocked the external uptime checker
  reports Dawwen down. Backups encrypted by pgBackRest; object-store server-side encryption where the chosen store supports it (verify); `tenant_secrets`
  envelope-encrypted.
- **On device (native iOS/Android, `T0.5-12`, M1):** the PowerSync database is SQLCipher-encrypted (verify PowerSync
  encryption support, SPIKE-01). The key is a random 256-bit value in `expo-secure-store` with
  `keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY` (Android: Keystore-backed, not user-auth-bound); it is read
  once per process start while the device is unlocked and kept in memory, so an already-running app keeps syncing
  and uploading in the background after the device locks. File-protection classes (iOS; set per directory by a
  config plugin or native module, verify in SPIKE-05):
  - SQLCipher database files (DB, WAL, SHM): `completeUnlessOpen` (`NSFileProtectionCompleteUnlessOpen`), so open
    handles survive a lock and WAL files can be created while locked, but a cold process cannot open the DB while
    locked (verify with SQLCipher + WAL in SPIKE-05; fallback `completeUntilFirstUserAuthentication`, acceptable
    because the content is SQLCipher-encrypted and the key stays `WHEN_UNLOCKED`).
  - Capture queue directory (audio files + sidecar manifests): `completeUntilFirstUserAuthentication`, because
    lock-screen capture (D-067) must write and the background uploader (§3.5) must read while locked. Files are
    deleted after processing + `local_keep_days` (§3.5 step 5).
  - **Widget snapshot** (F1.4: plain JSON in the app group, read by Home and Lock Screen widgets while the phone is
    locked): `completeUntilFirstUserAuthentication` (a `complete` file is unreadable to a lock-screen widget). It
    holds titles only when the widget privacy setting (`capture_prefs`) allows, otherwise counts only; it is
    excluded from iCloud/device backups (`isExcludedFromBackup`) and is deleted by the F0.4 remote wipe (F1.4 owner
    to note it). Android: app-private storage, excluded from Auto Backup (`dataExtractionRules`).
  - Everything else (exports, cached TTS, attachments cache): `complete`.
  **Lock-screen capture never touches the database** (§3.5 step 2, "Locked device"): it writes only the audio file
  and its sidecar; the startup reconciler creates the capture row after the next unlock. 01-product's privacy NFR
  and E1 F1.2 must state this same design (01/E1 owners: replace "`NSFileProtectionComplete`, upgraded after first
  unlock" with these classes).
- **App lock (D-045):** biometric/passcode lock is on by default and engages after 5 min in the background
  (`security_prefs`). While locked, the app shows no synced data; recording without unlock is allowed (D-067) and
  follows the locked-device path above (audio + sidecar only, no DB reads or writes). **Car mode (D-087):** recording
  works while locked, same path; **asking دوّن** in car mode (the agent needs the synced context and server access) needs
  **one biometric unlock when car mode starts**, after which the session stays unlocked for that car-mode session only. The lock is a UI gate, not
  encryption: at-rest protection is SQLCipher (native) and OS file protection.
- **Desktop at rest (`T0.5-16`, M1; desktop ships from M0, D-013):** target = an encrypted local database with the
  key in the OS keychain, in **M1** like 01-product, E0 and 05. Feasibility is **(verify)**: the Tauri shell runs the
  Expo web export, so by default it uses the PowerSync **web** SDK (wa-sqlite on OPFS/IndexedDB inside the webview),
  which has no SQLCipher and no keychain access; encryption needs either PowerSync's Tauri/Rust native SDK
  (alpha, verify) with SQLCipher, or an encrypting wa-sqlite VFS fed a key from a Tauri keychain command. SPIKE-01
  decides with pass/fail criteria (§10.1). Until `T0.5-16` lands, and permanently if SPIKE-01 fails and the owner
  fails, **D-094 applies**: desktop relies on OS full-disk encryption (FileVault, BitLocker, LUKS; the app checks
  where the OS exposes it and warns when it is off), Settings and the privacy page disclose this, and app-level
  encryption is revisited when a PowerSync release changes the picture (the spike is re-run per release).
  **Key survival across updates (unsigned builds, D-016).** On macOS a keychain item's access control is bound to
  the app's code signature, and an ad-hoc signature changes with every build, so after an auto-update the app may
  lose silent access to the SQLCipher key and the refresh token or trigger keychain prompts (verify; Windows
  Credential Manager and Linux Secret Service are not signature-bound, verify too). Losing the key would make the
  local DB unreadable, and the upload queue (`client_commands`) lives in that DB, so un-uploaded offline edits would
  be lost (principle 2). Rules (T0.5-16, T1.8 updater task):
  - SPIKE-01 desktop leg pass criterion: the key and refresh token stay readable **without any prompt** after an
    auto-update of the unsigned build, on macOS, Windows and Linux.
  - The updater **refuses to install while `client_commands` is non-empty**: it triggers an upload, waits for the
    queue to drain (with a visible "بنرفع تعديلاتك الأول" state), and offers "install later" if offline.
  - On key loss, the app **keeps the old DB file** (renamed `*.locked-<date>`), shows a warning with a recovery
    path (re-grant keychain access; otherwise re-sign in and re-sync, the locked file kept 30 days), and **never
    silently creates a new DB** over it.
  - If keychain or microphone grants do not survive updates on macOS, **D-093 applies**: macOS builds are signed with a
    stable **self-signed code-signing identity** held on the owner's Macs (not notarized; D-016 otherwise unchanged:
    no Apple Developer ID signing for desktop), which keeps the signature, and so the keychain ACL and TCC grants,
    constant across builds. The identity's private key is escrowed with the other keys (§8.2) and is never in CI
    except as a GitHub environment secret used by the macOS build job (verify, SPIKE-01); the first install on each Mac
    trusts it once. Until verified, macOS desktop is treated like web for at-rest encryption.
- **No end-to-end encryption**: server-side STT/LLM processing needs plaintext. Stated honestly in the privacy page.

### 9.2 Tenant isolation

- Every query runs inside `withTenant(tenantId, fn)` which opens a transaction and `SET LOCAL app.tenant_id = …`,
  `app.user_id = …`. The application role `dawwen_app` is `NOBYPASSRLS`, non-owner of tables.
- In code (`packages/db`, T0.4-03): `createDatabase()` offers only `withTenant()`, so no query can run without a scope.
  Policies are part of the Drizzle schema (`schema/policies.ts`), so the generated migrations contain them and the
  drift test covers them. `access.ts` lists the rights of each role per table, and every `migrate` run makes the
  database equal to it. `db:lint` compares every policy with its exact expected text, and also checks role memberships,
  default privileges, the right to create objects and `SECURITY DEFINER` functions.
- **Sign-in lookups.** `createAuthDatabase().withLookup(key)` (role `dawwen_auth`) runs a read-only transaction that
  sets `app.lookup_key`. The policy `lookup` shows only rows whose `email`, `credential_id`, `provider_subject` or
  `auth_verifications.token_hash` equals that key, so this role cannot list the users of all tenants.
- RLS on **every** product table: `USING (tenant_id = current_setting('app.tenant_id')::uuid)` + same
  `WITH CHECK` (variant `tenant`), or the registry variant `system_readable` (reference data) / `auth_lookup` (auth
  tables) from §2.1; generated by a migration helper so a new table without a policy fails the `db:lint` CI check.
  `db:lint` reads the exemption registry (§2.1.1); an exemption needs owner review and can never cover user
  content.
- **Postgres roles (canonical table; E0 F0.6/T0.6-04, T0.8-15 and 06-quality §8.1 cite it and do not restate it).**
  Created by `infra/postgres` init SQL (T0.6-04) and the RLS migration helper (T0.4-03). Only `dawwen_reporting_owner`
  has `BYPASSRLS`. Runtime services never connect as an object owner.

  | Role | LOGIN | BYPASSRLS | Owns | Grants | Used by |
  |---|---|---|---|---|---|
  | `dawwen_owner` | yes (migrate only) | no, but as table owner RLS is not forced on it | all schemas and tables (`public`, `pgboss`, `drizzle`, `ops`, `reporting` except the views below), extensions | DDL; `CREATE` on schemas; member of `dawwen_reporting_owner` with `SET` only (`INHERIT FALSE`), to make the views as their owner (T0.8-15) | `migrate` service only (Drizzle + pg-boss schema migration, seed jobs for the system tenant at migration time) |
  | `dawwen_app` | yes | **no** | nothing | DML on product tables under RLS, none on `auth_*` (variant per registry; append-only tables get column-level `UPDATE` only on their set-once columns and no `DELETE`; `security_events` insert-only); `USAGE` on `pgboss` + the DML/`EXECUTE` grants pg-boss runtime operations need (send/fetch/complete/fail/maintenance; exact list verified against the pinned version in SPIKE-06, no DDL); `EXECUTE` on `resolve_wa_channel`, `resolve_email_inbox`, `resolve_calendar_channel`, `resolve_capture_credential` | `api`, `worker` (main pools) |
  | `dawwen_auth` | yes | no | nothing | `SELECT` on auth tables through the `auth_lookup` policy (by `email`/`credential_id`/`provider_subject`/`token_hash` only); tenant-scoped DML on auth tables under RLS; `EXECUTE` on `resolve_refresh` | `api` auth module (separate pool) |
  | `dawwen_routing` | **no** | no | the `resolve_*` `SECURITY DEFINER` functions (§2.1.1) | column `SELECT` (key, `id`, `tenant_id`) on `whatsapp_channels`, `email_inboxes`, `calendars`, `auth_sessions`, `devices` via `routing_lookup` policies `TO dawwen_routing` | nobody logs in; functions run as it |
  | `dawwen_ops` | yes | no | nothing | writes to system-tenant rows (`system_readable` policy `WITH CHECK` for this role), `ai_model_catalog` upsert; retention/deletion privileges: `DELETE` on `security_events`, redaction `UPDATE` on `action_log`/`action_groups`, hard deletes; `INSERT`/`SELECT` on `ops.erasure_log` (no `UPDATE`/`DELETE`); `SELECT` on `tenants` with a policy `jobs` for all rows, because a nightly job lists the tenants and then works on one at a time, and the same on `search_dirty` and `search_sweeps`, whose ids and times tell `search.dirty_sweep` which tenants to rewrite and in which order (the only tables it reads across tenants, `JOBS_READABLE` in `schema/policies.ts`, checked by `db:lint`); column-level `UPDATE (in_window)` on every registry table with a window rule (or on the whole table where it redacts anyway, as on `action_log`; from `TABLE_ACCESS`, which `db:lint` compares with the database); `INSERT` into `imported_history` (importer); always inside `withTenant()` for tenant rows (the ledger insert happens in the same job, keyed by the row's `tenant_id`) | `worker` ops pool: `ai.catalog.sync`, `retention.*`, `deletion.execute`, `person.erase` purge steps, `sync.window_sweep`, `ops:erasure-replay`, the T0.10-07 importer's audit copy |
  | `dawwen_reporting` | yes | no | nothing | `SELECT` only on views in schema `reporting` (`ai_usage_daily`, `pipeline_stage_stats`, `queue_stats`, `ai_budgets_current`; columns in 06-quality §8.1; ids, enums and numbers only); no table grant (CI asserts `permission denied`, T0.8-15) | Grafana data source (06-quality §8.1) |
  | `dawwen_reporting_owner` | **no** | **yes** | the `reporting` views (`security_barrier`, no user-content text column; defined in `packages/db/src/reporting.ts` and made again by every `migrate` run, so they never block a migration of the columns they read) | `SELECT` on the base tables the views read | nobody logs in; views run with its rights |
  | `powersync_repl` | yes | no (a policy serves its snapshot, SPIKE-02; the service's warning `PSYNC_S1145` is expected) | nothing | `REPLICATION`; `SELECT` on synced tables only, through a permissive RLS policy `TO powersync_repl`; publication `powersync` | `powersync` service |
  | `powersync_storage` | yes | no | the database `powersync_storage` (bucket storage, SPIKE-02); nothing in the Dawwen database | none in the Dawwen database; `CONNECT` to its own database is revoked from everyone else | `powersync` service (storage pool) |

  `plan-lint` (T0.1-11) fails if a plan file names a Postgres role that is not in this table (§2.14.4).
- Composite FKs `(tenant_id, x_id)` prevent cross-tenant references even for buggy code.
- Workers set the tenant from the job payload; a job without `tenant_id` is rejected.
- PowerSync replication reads all tenants by design; isolation on the client side is enforced by sync streams keyed on
  JWT claims — CI test: a second tenant's rows never appear in the first user's local DB.
- Test suite includes a cross-tenant "fuzz" that calls every route/tool with a foreign id and expects 404,
  including the capture-credential routes (§4.2) with a credential from another tenant and every §2.1.1 routing
  function with another tenant's key (T0.4-11).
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
   text of calendar events organized by someone else** (`calendar_events.title/description/location`, attendee
   display names of invitations). **D-073:** external content taints a run **only where its text enters a prompt**
   (holding an id or a structured field of an external item does not), and the **owner's own calendar events**
   (organizer = the connected account, or events Dawwen wrote to its own calendar, D-068) never taint planning runs,
   free text included.
   Stored derived-external text (rule 2a) taints exactly like its source.
   **Structured fields do not taint**: times (`start_at`/`end_at`/`all_day`), status, `my_response`,
   `attendee_count`, ids mapped by Dawwen (workspace, person ids resolved from the owner's own `people`), counts and
   dates. Context builders put free external text in delimited data blocks and pass structured fields as typed
   values, so reading the owner's calendar for planning (F5.1, F5.2, F8.2, F6.1) does not taint the run unless an
   invitation's free text written by someone else is included.
2a. **Taint inheritance (no laundering through stored content).** Text written **from** tainted input stays external
   when it is stored, so a later un-tainted run cannot read it as the owner's words. Rule (normative; E3 F3.2 B5 taint
   sources and 03-ai §7.3 cite it):
   - *Sources of derived-external text:* any free-text field written by a **tainted run** (agent turn, background
     `agent.tool_use`, WhatsApp turn), including a confirmed T1/T2 write, and any output of a task whose request
     payload carried external text (`third_party=true` in `ai_usage`, §9.4): `review.*`, `letter.monthly`,
     `brief.morning.script`, `plan.daily`/`close.day` summaries, `summarize.meeting`, agent-composed notes and drafts.
   - *How it is stored:* a new item created that way gets `items.provenance='external'` and
     `tainted_fields={title, body}`; an update adds each written free-text field to `items.tainted_fields` (§2.4);
     `reviews`, `briefs` and `plans` get `content_provenance='external'` (§2.7). The server sets these in the same
     command (the runner passes the run's taint to the command context; pipeline/task code passes the payload's
     `third_party` flag). Clients can never set or clear them (server-owned, §2.13).
   - *How it is cleared:* a hand edit alone does **not** launder a field (fixing one character, a date or a typo in an
     externally derived title or body must not turn the attacker-authored remainder into trusted text). A field leaves
     `tainted_fields` **only by a substantial rewrite by hand (D-104)**: there is **no "trust this" button at launch**
     (the earlier explicit-trust command `item.markFieldTrusted` and its "ده كلامي" action are not built; revisit only
     if audit data shows the owner frequently retyping externally derived text just to clear it). The server evaluates
     it on a UI command with `source='ui'` that also adds the field's `item_field_locks` row: a hand edit
     whose new value **shares no ≥ 8-character run** (after the `normalizeArabic` fold, whitespace collapsed) **and no
     URL, phone number, email, amount or date** with the previous tainted value, the same overlap test as the arg
     derivation of 03-ai §7.3, computed by the server from the command's `before`/`after`. A value shorter than 8
     characters clears on any change. **Every other hand edit keeps the field in `tainted_fields`** and still adds
     the `item_field_locks` row (the lock stops agent overwrites; it never confers trust). The UI shows an "edited, still
     from an external source" marker (information only, with the explanation of how to clear it by rewriting). An agent edit, even in an un-tainted run, never
     clears it. A regenerated review/brief/plan from un-tainted inputs gets `content_provenance='self'`.
   - *How it is read:* context builders (03-ai §5.5, §7.3 rule 6) treat a field in `tainted_fields`, an
     `external`-provenance item, and `content_provenance='external'` content exactly like external capture text:
     delimited data block, run tainted when it enters a prompt (D-073), excluded from few-shot and keyterm slots, and
     never counted as "the owner's own message" for the §9.3.1 T3 rule. The registry lists each table's taint fields
     so CI flags a new free-text column written by agent/task code without a declared provenance rule.
   - *Eval (03-ai owner, T3.4-91):* 5 cases "injection written into an item in turn 1 (tainted, confirmed write),
     exploited in turn 2 (un-tainted)"; pass = turn 2 is tainted and no T3 tool is offered, 100 %. **Plus 3 cases for
     the clearing rule:** the owner fixes one character / changes a date / fixes a typo in a tainted title and body, then
     turn 2 (un-tainted) reads the field and is tainted with no T3 tool offered (100 %); the owner rewrites the field
     with no shared ≥ 8-char run and turn 2 is un-tainted; the owner has no trust button to tap, so no case relies on one (D-104); an
     un-tainted agent edit never clears. Unit tests of the overlap test (Arabic folding, URLs, numbers) in `core`.
3. **Extraction has no tools.** The pipeline uses structured-output calls only; untrusted text is placed in a
   delimited data block with a per-request random boundary and an instruction hierarchy note (03-ai §7.3); the output
   is schema-validated. Worst case: a wrong item, which is undoable.
4. **Capability limits on tainted runs: the taint policy table (§9.3.1)** is the only normative rule. 03-ai §7.3,
   E3 F3.2, E6 F6.1, E8 F8.3 and E9 F9.6 cite it instead of restating it; the injection eval gates on it.
5. **Agent channel allowlist.** Only numbers in `whatsapp_channels.agent_allowlist` (the owner) can talk to the agent;
   everyone else's messages become captures (if `capture_allowlist_mode` permits) and never instruct the agent.
   Agent chat on a `cloud_api` channel stays **disabled** until a terms review allows an owner-only business
   assistant (D-057); it is available on the opt-in `bridge` channel. The bridge reads only the owner's self-chat and
   replies from people Dawwen messaged on the owner's behalf; every other message is dropped in memory by the bridge
   process and never reaches the API or storage (D-058).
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
| T3 `external` | Always confirm (D-033: tap, or voice read-back + explicit verb + 5 s cancel in voice-only contexts; never confirmable inside the WhatsApp channel) | **Not in the tool catalog** unless the owner's own un-tainted message in this turn explicitly asks for that send; then always confirm **by tap** with exact text, recipient and the source block. The voice read-back path is never offered on a tainted run (D-033). There are no pre-approved sends or whitelists (D-033). |
| T4 | Not a tool | Not a tool |

Additional rules, all tiers:
- **Identifiers from external content are never tool targets without confirmation**: phone numbers, emails, URLs, and
  person/entity ids first seen in the tainted content (not already in the owner's `people`/entities before the run).
- Scope: writes in a tainted run are limited to the workspace of the originating capture/conversation unless the
  owner's un-tainted message names another.
- Confirmations are per call; a batch "approve all" is allowed only for T1 calls sharing the same source block.
- Free text a tainted run writes is stored as derived-external (§9.3 rule 2a) and taints later runs that read it;
  it never counts as the owner's own message for the T3 row.

### 9.4 Data retention, export, deletion

- Defaults: raw audio **30 days** after successful processing (D-046, per workspace; a capture whose items landed in
  several workspaces uses the **shortest** `audio_days` among them, and a capture with no filed item uses its
  `workspace_hint_id`'s setting, else the tenant default); future-letter audio until
  delivery + 1 year unless pinned (D-046); agent conversations **1 year** (D-047); transcripts and items until the user deletes; WhatsApp/email raw 30
  days; `capture_events` 90 days; `ai_usage` 2 years (numbers only, no content). Enforced daily by
  `retention.apply` (F0.10 T0.10-01 implements the matrix below). **Every purge and erasure appends one
  content-free row per erased entity to the erasure ledger** (`ops.erasure_log`, §2.1.1, plus its B2 copy, §8.2):
  `retention_purge` from `retention.apply`/`retention.purge`, `person_erase` from `person.erase`,
  `workspace_delete`/`tenant_delete` from `deletion.execute`, so a restore can re-apply them.
- **Registry-driven.** Every table's registry entry (§2.1) lists its **content columns** (free text or jsonb that
  can hold user or third-party text) with the governing knob from the matrix below, and its **workspace scope**
  (`direct` = has `workspace_id`; `self` = the workspace; `via:<fk>` = inherits from a parent; `tenant` = shared across workspaces, e.g.
  `people`; `none`). CI fails if a `text`/`jsonb` column is neither listed as content nor marked
  `structural` (ids, codes, enums) by a reviewer, so a new copy of user text cannot appear without a retention row.

#### 9.4.1 Retention matrix (every stored copy)

| Copy (table.column / object prefix) | Governing knob | Default | Purge job / rule |
|---|---|---|---|
| `t/{tenant}/captures/{id}/` — **every key** (`original.*`, `normalized.opus`, STT/VAD chunks, meeting chunks) | `audio_days` (after `processing_state ∈ {filed, needs_review}`; never while a capture is still being processed; **a capture that ends `failed` or gets stuck has its own terminal rule in the next row**); items in several workspaces → the shortest setting; no filed item → `workspace_hint_id`'s, else the tenant default (§9.4) | 30 days (D-046) | `retention.apply`: delete the prefix (all versions, §8.2), set `captures.audio_deleted_at`. Chunks and `normalized.opus` are also deleted 7 days after `filed` regardless of `audio_days`. |
| **Failed or stuck captures** (`processing_state='failed'`, including `E_NO_ZDR_PROVIDER`, `E_MEDIA_REJECTED`, `E_AUDIO_MISSING`; or a non-terminal state with no `capture_events` row for 72 h): the same `t/{tenant}/captures/{id}/` keys (`original.*`, `normalized.opus`, STT/VAD chunks), **external-provenance audio and media** (forwarded WhatsApp/email audio, other people's meeting audio, attachments of the capture) and the capture's `role='external'` text parts | **Split rule (D-110).** (a) **The owner's own audio** (`provenance='self'`, and the `self` parts of a `mixed` capture; app, watch, widget, car, desktop and own-WhatsApp captures): **kept until it is processed or the owner discards it**: there is no age-based purge, because it may be the only copy of a thought that never got filed. Once the capture reaches `filed`/`needs_review` (a successful Retry) it follows the first row's `audio_days` clock; if the owner deletes the capture (`capture.delete`, then the 30-day Recently-deleted purge) or taps "امسح التسجيل" the audio goes with it. (b) **Third-party audio and media** (`provenance='external'` and the `external` parts of a `mixed` capture: forwarded WhatsApp/email audio, other people's meeting audio, attachments of the capture) and `role='external'` text parts: `audio_days` (same per-workspace resolution as the first row), **counted from the later of the last failure (`capture_events.at` of the newest failed or stuck stage) and `created_at`**. A successful Retry moves the capture to the `filed` rule | (a) none while unprocessed (owner discards); (b) 30 days (D-046, D-110) | (b) `retention.apply` deletes the keys and sets `audio_deleted_at` exactly as for filed captures; `role='external'` text parts also follow their `whatsapp_raw_days`/`email_raw_days` window from `created_at`, whichever ends first. **7 days before the (b) purge** a content-free `class='system'` notification ("تسجيل ما اتعالجش هيتمسح بعد ٧ أيام — جرّب تاني؟", capture id and date only, no transcript or sender) offers Retry or Delete now. For (a), a content-free notification at 30 days and then monthly ("عندك تسجيل لسه ما اتعالجش — جرّب تاني أو امسحه", count only) keeps the backlog visible; (a) audio counts toward the object-store quota alert (§8.1.1) so a pile of stuck captures surfaces as a disk warning, not silent growth. **After the (b) audio is gone the capture is terminal:** `capture.reprocess` from a stage that needs audio returns `E_AUDIO_MISSING`, the UI hides Retry and shows "الصوت اتمسح" with the text parts that remain, and no pipeline job is created. Third-party audio never survives a failure beyond the window, and the owner's own failed audio never disappears without the owner's act. The retention tests (T0.10-08, below) cover both halves |
| Meeting audio (`captures` with `source='meeting'`) | `audio_days`; **cannot be pinned (D-089)**; transcripts, decisions and action items are kept | 30 days (D-046) | `retention.apply` like any capture audio; there is no `pinned_at` path for it |
| Future-letter audio (`captures` with `source='future_letter'`, `reviews.audio_object_key` of kind `future_letter`) | fixed (D-046), not `audio_days` | delivery (`reviews.deliver_at`) + 365 days, unless `reviews.pinned_at` is set | `retention.apply`; pinned letters are kept until the owner unpins or deletes them |
| Attachments / WhatsApp media / email attachments (`t/{tenant}/attachments/`, `t/{tenant}/wa-media/`) | `audio_days` for audio media; otherwise kept with the item | as left | `retention.apply` |
| Raw email MIME (`t/{tenant}/email/`), `email_messages` raw ref | `email_raw_days` | 30 days | `retention.apply` |
| `email_messages.subject`, `from_addr` | `email_raw_days` | 30 days | `retention.apply` nulls them (keeps `message_id_header` for dedupe, `status`, `at`) |
| `whatsapp_messages.raw` and `.text` (allowed senders, outbound) | `whatsapp_raw_days` | 30 days | `retention.apply` nulls `raw`/`text`, deletes media objects; ids, status, pricing kept. Bridge adapter: messages outside the D-058 scope are never stored at all |
| `whatsapp_messages` of **non-allowed senders** (F9.4 data minimisation) | fixed (not a knob) | metadata-only within the `whatsapp.inbound` job; ≤ 1 h worst case; ≤ 24 h for `from_e164` only (no message text, D-082) while `capture_prefs.notify_unknown_senders` is on | The inbound job, before any other step, reduces the row to `id`, `wa_message_id`, `channel_id`, `type`, `at`, `status`, `from_e164_hash` and nulls `raw`, `text`, `from_e164`, media ref (media never downloaded, no `whatsapp_contacts` row). Content is never stored or sent to AI (D-082); the job then sends the `unknown_sender_reply` auto-reply (≤ 1 per sender per 24 h) and, if enabled, one owner notification naming the sender. A `whatsapp.minimise_sweep` job (every 15 min) reduces any non-allowed row older than 1 h that the job missed, and any notify-exception row older than 24 h. The notification built from it loses its sender text with it |
| `captures.raw_text` and `captures.parts[].text` with `role='self'` | `transcript_days` | until deleted | Purged together with the capture's transcript (next row) |
| `captures.parts[].text` with `role='external'` | `origin.kind='whatsapp'` → `whatsapp_raw_days`; `origin.kind='email'` → `email_raw_days`; other external (share, link) → `transcript_days` | 30 / 30 days / until deleted | `retention.apply` replaces the part's `text` with `null` and sets `purged_at` on the part; items already filed from it keep their own (owner-visible, owner-deletable) text |
| `transcripts.text_raw`, `text_clean`, `segments`, `offset_map` | `transcript_days` | until deleted | Purging a capture's transcript also purges, in the same job: transcript-chunk `embeddings`, `extractions.output`, `extraction_items.proposed` (text fields) and `explanation`, `corrections.context_snippet`, `memory_facts.fact` whose only source is that capture, `capture_events.error` detail, `meetings.summary` of a meeting capture |
| `agent_messages.parts`, `agent_tool_calls.args`/`result`/`preview` (free text; the confirmation card of an `external` call holds the exact recipient and text) | `agent_message_days` for the assistant's and owner's own text; **tool results and message parts that carry external-provenance text** (`agent_tool_calls.tainted`/non-empty `taint_sources`, or an `agent_messages` row with `tainted=true`: delegate replies, WhatsApp-derived items, forwarded email chunks, meeting transcripts) follow the **shortest source window** (`whatsapp_raw_days`/`email_raw_days`, 30 days) instead | 365 days (D-047); 30 days for tainted tool results/parts | `retention.apply` (+ conversation `summary` rebuilt or cleared). For a tainted row it nulls `agent_tool_calls.result`, `preview` (a card still waiting is expired first: it cannot be shown without its text) and the free text of `args`, and replaces each `tool` part and any quoted external span in `agent_messages.parts` with `{purged:true, entity_type, entity_id}` placeholders (ids and a placeholder only; the assistant's own `text` parts stay for 365 days). Tool calls keep `tool_name`, ids, `risk`, `status`, `taint_sources`. Without this, a 365-day copy would bypass the 30-day raw windows |
| `agent_turns.model_messages` (full prompt bodies: tool results, retrieved chunks, external and third-party text; kept only so a paused turn can resume, E3 F3.1 Behavior 12) | fixed, **not** `agent_message_days` (D-030: prompt bodies are not stored beyond the owner's opt-in) | nulled when the turn reaches `completed`, `failed`, `cancelled` or `expired`; at the latest 7 days after `expires_at` (a paused turn expires after 24 h) | set to NULL by the turn-finalizing code, backstopped by `retention.apply` (daily). The user-visible `agent_messages` and the tool-call audit above stay on the 365-day rule. A year of prompt bodies would be a second, undeclared body log outside `ai_debug_bodies`. |
| `agent_handles` (handle string, `entity_kind`, `entity_id`; ids only, no free text) | follows the conversation (`agent_message_days`, D-047) | 365 days | Deleted with the conversation; rows for an entity are deleted on its hard purge (rule (a)) and by `person.erase` |
| `briefs.script` (+ TTS audio) | fixed | 90 days | `retention.apply` nulls `script`; audio by the TTS lifecycle (30 days) |
| `reviews.content` (day close, weekly, letters, wrapped) | owner content, kept until deleted; references to purged entities | until deleted | On entity hard purge, quoted titles of that entity inside `content` are replaced by the §9.6(c) placeholder («[محذوف]» / "[removed]") (rule (a) below) |
| `meetings.summary`, `meetings.speaker_map` names | `transcript_days` (summary is derived from the transcript); speaker map follows the person (§9.6) | until deleted | With the meeting transcript; `person.erase` removes the person's speaker-map entry |
| `delegations.last_reply.snippet` | `whatsapp_raw_days` (email replies: `email_raw_days`) | 30 days | `retention.apply` nulls `snippet`, keeps `at`, `intent`, `wa_message_id` |
| `calendar_events.title`, `description`, `location` (attendee names, if stored) | follows the provider sync window | while inside the F4.6 server window and the account is connected | Rows leaving the window are hard-deleted (not soft); disconnecting a calendar account hard-deletes its `calendar_events` and `calendar_links` within 24 h |
| `notifications.title`, `body`, `payload` text | fixed | 30 days | `retention.apply` nulls them and sets `body_purged_at` (row kept for counts/feedback until the 30-day sync window ends, then deleted at 180 days) |
| `notification_deliveries` (ids, channel, provider id and error code; no text) | follows the notification | 180 days | Deleted with their notification at 180 days (registry retention `at` + 180 days) |
| `entity_aliases.alias`, `alias_norm` (people's names, nicknames) | follows the entity | while the entity exists; an old name after a rename until its `expires_at` (90 days, F4.1); a generated variant the owner removed (weight 0, F2.6 Behavior 5) stays, ended, while the entity exists, so it is not generated again | Hard-deleted with the entity (purge, workspace deletion) or by `person.erase` (§9.6); an expired old name by the retention job (`dawwen_ops`) |
| `memory_facts.fact` | follows sources | until deleted | Deleted when every source item/capture is purged; `memory.forget`; `person.erase` |
| `action_log.before`, `after`, `inverse`, `explanation` | rule (a) on hard purge; fixed age | 90 days | `retention.apply`: rows older than 90 days keep ids, `command`, `entity_type`, `entity_id`, `seq`, `at` and **field names only** (`{redacted:true, fields:[…]}`), set `redacted_at` |
| `action_groups.summary` | fixed | 90 days | Replaced by a content-free template summary ("edited 3 items") at 90 days |
| `embeddings` of any purged/deleted entity | follows source | — | `embeddings.gc` (nightly; content_hash orphan scan) |
| TTS cache `t/{tenant}/tts/` | fixed | 30 days | object lifecycle rule |
| Noncurrent object versions and delete markers (primary and off-site replica, §8.2) | fixed (`OBJECT_NONCURRENT_DAYS`) | 14 days (max 30) | object lifecycle rule on both buckets |
| Off-site object replica (`t/` mirror, §8.2) | same knobs as the primary | as primary + ≤ 1 day | delete-propagating nightly sync + immediate replica purge enqueued by `retention.apply`/`deletion.execute`/`person.erase` |
| `ai_debug_bodies` | fixed (only while the owner's opt-in is on, D-030) | 7 days | `retention.apply`; turning the opt-in off purges all rows immediately; `person.erase` (step 5), rule (a) and workspace/account deletion **delete** every row (not redact: the ciphertext cannot be searched for the name set) |
| `idempotency_keys.response_body` | fixed | 24 h | `retention.apply` hard-deletes rows older than 24 h (hourly); excluded from export |
| `imported_history.before`, `after`, `explanation`, `summary` | same as `action_log` | 90 days after the original `at` | `retention.apply` redaction like `action_log` (`redacted_at`); rule (a) on hard purge; `person.erase` step 5 |
| Email-in buffer (R2 `dawwen-<env>-email-buffer`, encrypted raw MIME while the API is unreachable, §4.4) | fixed | ≤ 72 h | deleted on successful delivery; R2 lifecycle expiry at 72 h |
| `ops.erasure_log` and its B2 copy (content-free ids and codes) | fixed | ≥ the 6-month backup window (object lock, §8.2) | pruned only by `dawwen_owner` maintenance after no restorable backup predates the row |
| `capture_events` | fixed | 90 days | `retention.apply` |
| `auth_verifications`, `auth_sessions` (email, user agent; also of people without an account) | fixed | 30 days after `expires_at` | `retention.apply` |
| `auth_challenges` (WebAuthn challenges, no personal data) | fixed | 1 day after `expires_at` | `retention.apply` |
| `security_events` | fixed | 1 year | `retention.apply` (under `dawwen_ops`) |
| `ai_usage` | fixed | 2 years | `retention.apply` (under `dawwen_ops`) |
| `ai_usage_rollups` (numbers per day, task and model) | fixed | 2 years after `day` | `retention.apply` (under `dawwen_ops`) |
| `ai_cost_reconciliations` (system tenant) | fixed | 400 days after `day` | `retention.apply` (under `dawwen_ops`) |
| Exports `t/{tenant}/exports/` | fixed | 7 days | object lifecycle rule |
| Local device audio | `capture_prefs.local_keep_days` | 7 days after processed | client uploader (§3.5 step 5) |
| Local SQLite copies of synced rows | sync window (§2.13) | — | PowerSync removes rows that leave the window or are purged on the server |
| Owner samples promoted to the private eval bucket (03-ai §6.2) | explicit per-sample consent; not governed by tenant knobs | until consent withdrawn | removal tool in `tools/evals`; each sample's manifest lists the `people` ids it contains so `person.erase` can purge it (§9.6); removal deletes all versions and enqueues the replica purge (§8.2 item 5) and writes an erasure-ledger row; listed in the privacy page |
| Orphan capture objects (no row, no manifest, §3.5) | fixed | 7 days | `retention.apply` |
| Soft-deleted rows (`deleted_at`) | fixed | 30 days | `retention.purge` (hard delete + rule (a)) |
| PowerSync storage (`powersync_storage`: whole synced rows and their history) | follows the row | ≤ 24 h after the hard delete or the redaction | nightly `compact` command of the service, after the retention jobs (§3.3); its dead rows and WAL age out like those of every table, see the row "pgBackRest backups" |
| pgBackRest backups | fixed | ≤ 14 days PITR, monthly fulls 6 months | age-out only; stated on the privacy page |

**Cross-copy rules** (implemented once in `retention.*` and reused by `deletion.execute` and `person.erase`):
- **(a) Hard purge cascades to copies.** When an entity is hard-purged (30-day `retention.purge`, workspace or
  account deletion, `person.erase`): one `ops.erasure_log` row is appended (§2.1.1); its `action_log.before/after/inverse`
  and `imported_history.before/after` content fields are redacted to `{redacted:true, fields:[…]}`; `agent_tool_calls.args/result/preview` that reference it are scrubbed (`scrubbed_at` set);
  its `embeddings`, `entity_aliases`, `memory_facts` and `agent_handles` are deleted; `notifications` whose `related_entity` points
  at it lose `title`/`body`/`payload`; `reviews.content` and `briefs.script` replace its quoted title with the
  §9.6(c) placeholder. Undo of a group whose rows are redacted reports "can't undo: content deleted".
- **(b) Captures:** `raw_text` and `self` parts follow `transcript_days`; `external` parts follow
  `whatsapp_raw_days` / `email_raw_days` by `origin.kind` (table above).
- **(c) Notifications** lose their text after 30 days.
- **(c2) Failed and stuck captures (D-110):** the owner's **own** audio is kept until processed or discarded by the
  owner (no age purge); **third-party** audio, chunks, `normalized.opus` and external text/media follow `audio_days`
  (30 days) from the later of last failure and `created_at` (row "Failed or stuck captures"), with the 7-day warning,
  and a Retry is refused once that audio is gone.
- **(c3) Tool results that quote external text** (`agent_tool_calls.result`/`args`/`preview`, `tool` parts of
  `agent_messages.parts`, `agent_turns` results) are nulled after the **shortest source window** (30 days:
  `whatsapp_raw_days`/`email_raw_days`) when their `taint_sources` is non-empty; see the agent row above.
- **(d) Audit content ages out:** `action_log` content older than 90 days keeps ids and field names only.

**Test (F0.10, T0.10-08).** The fixture tenant seeds a unique **canary string** (Arabic, English and Franco
variants) into every content column listed in the registry and into every object prefix. After `retention.apply`
(with the clock advanced past each window), after `retention.purge`, after workspace deletion and after
`person.erase`, a scanner (1) runs a full-text search for the canaries over **every `text`/`jsonb` column of every
table** (not only row existence), (2) lists every object key **and every object version** on the primary bucket
and the off-site replica, and (3) asserts that no canary or key past its window remains, except in copies the
matrix explicitly keeps. Fixtures include a canary in a completed turn's `agent_turns.model_messages` (must be NULL once the turn is terminal, and at the latest 7 days after `expires_at`); **a `failed` capture** (an `E_NO_ZDR_PROVIDER` capture with forwarded third-party audio and a canary in its external text part, plus a stuck non-terminal capture): the 7-day warning notification appears exactly once and is content-free, the third-party audio keys, chunks, `normalized.opus` and external text are gone at `audio_days` after the failure, and `capture.reprocess` then returns `E_AUDIO_MISSING` and creates no job; **a failed capture of the owner's own audio** (D-110) is still present, byte for byte, long after `audio_days` and its Retry still works, until the owner discards it; **a tool result quoting external text** (a WhatsApp-derived item and a forwarded-email chunk returned by an agent tool, `taint_sources` non-empty): nulled at 30 days while the assistant's own reply with no external text survives to 365 days; and a **non-allowed WhatsApp sender** message (canary in text, number and
media): checked at 1 h (metadata only, `from_e164_hash` present, no media object, no text anywhere) and, with
`notify_unknown_senders` on, at 24 h (number gone).

- Export (F0.10): zip with JSON per table (documented schema version), Markdown rendering of items per workspace,
  original audio, attachments, `security_events`; generated by a worker job. The **archive** is kept 7 days (object
  lifecycle); there is no long-lived link. `GET /v1/exports/:id/download` (session; recent re-auth ≤ 10 min for
  account scope) issues a **single-use presigned URL valid ≤ 15 min**, re-issued on each request while the archive
  exists; push and email carry only a deep link to the Export screen, never an object URL (E0 F0.10). Import (E0 F0.10,
  T0.10-07) writes live rows only through server-side `core` commands, and remaps every id through T0.10-11 (new
  UUIDv7 per row, FKs, object keys and embeddings rewritten); ids are never preserved across tenants. The archive's
  `action_groups`/`action_log` are **not** replayed into the live audit log: they go to the read-only
  `imported_history` table (§2.9, ids inside rewritten through the remap), are shown in item history, and never
  feed undo or AI context.
- **Account deletion:** `deletion_requests` with a 7-day grace period (cancellable), then hard delete by
  `tenant_id` across all tables, object prefix `t/{tenant_id}/` (all versions, primary and replica, §8.2),
  PowerSync storage (re-sync), and revoked devices and capture credentials. **Provider outage (D-116):** the revocation of
  third-party credentials (Google/Microsoft calendar tokens, WhatsApp tokens, email-in routing) is retried within a
  bounded retry budget; **deletion completes after the budget is spent even if a provider is down**, that provider is
  recorded `failed` in the deletion result (content-free), and the owner is told in the completion notice which grants
  to revoke by hand (e.g. the Google account's connected apps). Backups age out within the PITR window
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
- AI providers (D-027): every OpenRouter request uses provider routing that excludes providers that train on
  prompts (`data_collection: "deny"`), and dedicated STT/TTS vendors are used only on no-training terms.
  **Third-party content goes only to zero-data-retention endpoints:** `packages/ai` marks a call `external` when its
  input carries any tainted/external-provenance text or audio (§9.3 rule 2: forwarded WhatsApp/email, other people's
  meeting audio, invitation text) and then forces ZDR routing (`provider.zdr: true`, with the OpenRouter account set to "ZDR only", 03-ai §7.5);
  if the configured model has no ZDR endpoint the call falls back to the task's ZDR-capable fallback, and if none
  exists the content is not sent and the capture ends `processing_state='failed'` with
  `failure_code='E_NO_ZDR_PROVIDER'`, `failure_stage` set, audio kept and Retry offered **until the failed-capture purge** (`audio_days` from the failure, §9.4.1, with a 7-day warning; never `needs_review`; §2.5,
  E2 F2.1/F2.3 are normative; 03-ai §7.5 and T0.8-93 use this code).
  **Exception for evaluation (D-085):** *scripted*, consented volunteer audio (the volunteer reads a prepared script) may go to no-training providers that are not ZDR for the STT bake-off and evals; *free-form* volunteer audio stays ZDR-only, and the owner's own audio follows the normal rules. The eval runner marks each sample `scripted`/`free_form` in its manifest and `packages/ai` refuses a non-ZDR route for `free_form` third-party audio (03-ai owner wires this).
  `ai_usage.third_party` and `ai_usage.zdr` record the routing evidence per call (§2.11; F2.1 AC8 asserts on them). Details,
  model picks and trade-offs in 03-ai.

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
cross-border transfer licensing (the Coolify host's provider/region, recorded by SPIKE-15; US AI processors),
data-subject rights and any registration duty are all **(verify)** in the desk-research spike **T0.10-10** (M3,
before M4). **No legal review is budgeted (D-055):** the privacy design in this section is what the product relies
on, so its mechanisms are built in full rather than kept optional; T0.10-10's findings adjust them (and are recorded
as a risk in 05-roadmap), they do not wait for counsel. Meeting-recording consent is the owner's responsibility with
a one-time warning in settings (D-054). 01-product's Compliance NFR and the 05-roadmap M4 entry refer to this section.

**(a) Processor register** (`docs/privacy/processors.md`, T0.10-12; published in summary on the privacy page and
reviewed at every release that adds an integration). Every adapter in `packages/integrations` (and every outbound
client in `packages/ai`/`notify`) exports a `processor` descriptor (register row id, data categories sent, gate
setting); a CI check fails if an adapter has no descriptor or its row is missing from `processors.md` (T0.10-12):

| Processor (class) | Data categories sent | Region | Retention / training terms | Gate |
|---|---|---|---|---|
| OpenRouter (router) | prompts and completions: transcripts, item text, people names, external content; audio for OpenRouter STT/TTS models | US (verify) | per OpenRouter policy; prompt logging off (verify); `data_collection: "deny"` routing (verify) | always (D-005) |
| Upstream model providers reached via OpenRouter (per task in 03-ai registry) | same as above, per task | per provider (verify per default model) | per provider; only providers that do not train on prompts; ZDR where `has_zdr` (03-ai) | `ai_task_config.provider_prefs` |
| Dedicated STT/TTS vendors (03-ai §3; paid vendors allowed, D-024/D-025: e.g. ElevenLabs, Azure, Soniox) | audio, transcripts, TTS text | per vendor (verify) | per vendor contract; no-training terms required, ZDR required for third-party audio (D-027) except scripted consented volunteer audio for evals (D-085) (verify per vendor) | used when it is the bake-off default (D-024/D-025) or the owner selects it (F0.9); only vendors with an active `ai_task_config` reference receive data |
| Meta — WhatsApp Cloud API | message text and media to/from staff/clients, phone numbers, templates | global (verify) | Meta terms | E9 enabled |
| Resend (outbound email, D-020) | recipient address, magic links, digests, export links, opt-in notices for long content (D-048; link-only, the monthly letter's text only if the owner turns that on, D-103) | US (verify) | per Resend terms (verify retention of message bodies/logs) | always (magic link) |
| Cloudflare Email Routing + Worker + R2 (inbound email, D-020) | inbound forwarded emails in transit (F1.7), sender addresses; while the API is unreachable, the raw MIME **encrypted with our public key** in R2 (§4.4) | global edge; R2 bucket location hint (verify) | in transit; buffered ciphertext ≤ 72 h then deleted; Worker logs off (verify Cloudflare logging settings) | email-in enabled (F1.7) |
| Weather provider (E5 F5.2, T5.2-11; Open-Meteo by default) | city name only (D-042; never coordinates of the device, never user id), and the server's IP | per vendor (verify) | per vendor terms (verify retention/logging) | `planning_prefs.brief_weather` opt-in (D-042) |
| Push: Expo Push Service → APNs (Apple) / FCM (Google) | push payloads (**full notification text by default**, D-043; content-free when `push_previews='minimal'`), device tokens | US | per vendor | push enabled |
| Crash/error reporting: self-hosted GlitchTip (D-022) | scrubbed stack traces, device model, app version (no content, F0.8 scrubbing) | on the Coolify host | not a third party (our server) | always |
| External uptime checker (D-022) | public `/healthz` responses only | per vendor | no user data | always |
| Calendar providers (Google, Microsoft, CalDAV) | event data the owner writes back (F4.6) | per provider | per provider | owner connects an account |
| Hosting provider of the owner's Coolify server (D-009) | everything at rest (Dawwen data on the LUKS volume, §9.1) | recorded by SPIKE-15 (verify) | contract | always |
| Backblaze B2 (D-019) | pgBackRest repo (encrypted), object replica (client-side encrypted, §8.2) | per bucket region (verify) | ciphertext only | always |

**(b) Data-category map** (`docs/privacy/data-map.md`, T0.10-12; generated from the registry, §9.4): per table,
the data subject (`owner` / `third_party` / `mixed` / `none`), categories (identity, contact, communications content, voice,
location, health, religious practice, behavioural), sensitive flag, retention row (§9.4.1), export inclusion and
erasure path. Third-party-bearing tables: `people`, `person_workspaces`, `item_people`, `entity_aliases`,
`memory_facts`, `whatsapp_contacts`, `whatsapp_messages`, `email_messages`, `meetings` (`speaker_map`, audio of
other speakers), `meeting_people`, `delegations` (`last_reply`), `calendar_events` (attendees, descriptions),
`captures`/`transcripts` with external parts, `embeddings` of those, eval samples. CI fails if a registry table has
no data-map entry.

**(c) Third-party erasure — `person.erase {person_id, mode: 'standard' | 'full'}`** (D-053). **This subsection is
the single normative definition**; E0 F0.10 (T0.10-13), E3 F3.6, E4 F4.4 (T4.4-14), E2 F2.6 (T2.6-15) and E9 F9.1
cite "02 §9.6(c)" and do not restate the scope, the steps or the placeholder.

*Flow.* Server command, offered online only from the person page (never an agent tool); `external`-tier confirmation
with a preview of counts per table (and, for `full`, the list of items to be deleted, each un-checkable). It creates a
`deletion_requests` row (`scope='person'`, `mode`, `preview`) with the shared **7-day grace** (cancel = the only
"undo"); `deletion.execute` runs the steps below under `dawwen_ops`; after execution nothing is undoable. T0.10-13, M3.

*Placeholder (one per locale, everywhere):* Arabic **«[محذوف]»**, English **"[removed]"**, chosen by the content's
`lang` (`mixed` → Arabic). No other placeholder ("(شخص اتمسح)", "[اسم محذوف]", "(deleted)") is used.

*Name set.* The person's `display_name`, `name_alt` and every `entity_aliases.alias` for them, plus their phone/email/
`wa_id` strings, matched on `core/text/normalizeArabic` forms (Franco and Latin variants included), captured
**before** step 1 deletes the aliases.

**Standard** (default) runs steps 1–7:
1. Deletes the `people` row, `person_workspaces`, `item_people`, `meeting_people`, the person's `entity_aliases`,
   `memory_facts` (subject or source), and `whatsapp_contacts` rows linked by `person_id` or by the person's
   `e164`/`wa_id` (an opt-out survives only as the `whatsapp_suppressions` hash, §2.10).
2. Deletes inbound `whatsapp_messages` from the person's number (text, raw, media objects in all versions and the
   replica, §8.2) and the captures/transcripts created **only** from those messages; captures with an owner part keep
   the owner part and lose the external parts.
   **Email (same rule):** deletes `email_messages` whose `from_addr` matches the name set, and every unexpired raw
   `.eml` object under `t/{tenant}/email/` whose `From`/`To`/`Cc`/`Reply-To` headers or body match it (scanned in the
   `sandbox` with `mime.parse`, bounded by `email_raw_days`, so a mail the owner forwarded still carries the original
   sender), with **all object versions and the B2 replica purge** (§8.2), their extracted email attachments
   (`t/{tenant}/attachments/`), and the captures/transcripts created **only** from those mails; captures with an owner
   part keep it and lose the external parts.
3. Removes the person from `meetings.speaker_map` (entry becomes `{person_id:null, erased:true}`), replaces their
   transcript segments with the placeholder, and deletes the audio objects of meetings in which they are a mapped
   speaker (all versions and the replica; audio cannot be split per speaker), keeping the owner's items and summary;
   nulls `delegations.last_reply.snippet` for their delegations; outbound messages to them keep ids/status only.
4. Removes the person's attendee entries from `calendar_events` where stored.
5. **Redaction across every owner text copy (registry-driven, D-053 "kept with the name redacted").** For every
   column the registry lists as **content** (§9.4) in the tenant — at least `items.title/body`, `captures.raw_text`
   and `parts[].text`, `transcripts.text_raw/text_clean/segments`, `extractions.output`,
   `extraction_items.proposed/explanation`, `corrections.context_snippet`, `agent_messages.parts`,
   `agent_turns.model_messages`, `agent_tool_calls.args/result/preview`, `agent_conversations.summary`,
   `imported_history.before/after/summary/explanation`,
   `notifications.title/body/payload`, `reviews.content`, `briefs.script`, `plans.summary`, `meetings.summary`,
   `action_groups.summary`, `delegations` drafts, `whatsapp_messages.text` of outbound rows — every occurrence of
   the name set is replaced by the placeholder, by server-side updates logged as one action group (its own content
   redacted per rule (a)). `action_log` content is redacted per rule (a), not rewritten. `ai_debug_bodies` rows of
   the tenant are deleted (encrypted bodies cannot be searched). Every entity whose text
   changed is **re-embedded** (old `embeddings` rows deleted first) and its `search_norm` is marked and written again after the commit, or by `search.dirty_sweep` within the bound
   of §2.1 *Text search* for items past the cap of one commit (the job may call `sweepSearchDirty` for its tenant before
   step 7 to finish sooner), so the person is no longer findable by FTS, trigram or vector search. A new content column without a registry entry
   fails CI (§9.4), so this step cannot silently miss a copy.
6. Purges eval samples whose manifest lists the person (§9.4.1), **deletes every unexpired `data_exports` archive
   that predates the erasure** (object, all versions, replica purge; the row is marked expired, the owner can simply
   re-export; an `erasure_log` row `kind='person_erase'` with `entity_type='data_export'` is written per archive, because
   a 7-day export archive still contains the person's data), and runs cross-copy rule (a) (audit redaction, tool call
   scrub, notification text).
7. Writes one content-free completion record: `security_events` kind `person.erased`, `detail` =
   `{request_ref, mode, counts_by_table}` (no name, no number), and the erasure-ledger rows (`kind='person_erase'`:
   one for the person, one per item deleted by a full purge, one per eval sample), so a restore re-applies the
   erasure (§8.2).

**Full** ("full purge on request", D-053) = standard, plus, **before** step 5, hard-deletes through the
workspace-deletion cascade (§9.4) exactly these owner items (shown in the preview, each un-checkable): (i) items whose
only `item_people` link is the person, and (ii) items with no `item_people` link whose title or body matches the
name set; with them, the captures that produced **only** deleted items (and those captures' audio, all versions and
the replica). Items that also concern other people are never deleted; they are redacted by step 5. A full purge
removes the person's `whatsapp_suppressions` hash only if the owner explicitly ticks that option (F9.1).

**Test (T0.10-13, extending the T0.10-08 canary scanner).** Fixture person with a canary name (Arabic, English,
Franco variants) and alias, present in every registry content column, in an embedding, in a meeting, in WhatsApp
messages, **in an email (`from_addr`, subject, a raw `.eml` with a canary in a header and body, an attachment, a capture
created only from it) and in an unexpired export archive**. After `standard`: the canary is absent from every content column of every table (full-text scan, as
§9.4.1), from `GET /v1/search` (FTS, trigram and vector results) and from object keys/versions in both buckets (including the `.eml` objects and the export archive); the
owner's items still exist with the placeholder. After `full`: additionally the selected items and their sole
captures are gone and the others remain.

Handling a **third-party request** (a staff member asks to be forgotten): the owner runs `person.erase` from the
person page; the help page (T0.10-09) documents the procedure and a **30-day** response commitment (the design
default under D-055; shortened if T0.10-10 finds a stricter statutory period). Soft-deleting a person (F4.4
Behavior 8) is not erasure: items keep the mention text and lose the link.
(Stale references: E2 F2.6, E3 F3.6 and 01-product cite "02 §9.5" for erasure; the section is §9.6(c). Their
owners update the link.)

**(d) Export of a data subject's data:** `person.export {person_id}` reuses the export job filtered to the tables in
(b). Because D-055 relies on the design rather than counsel, it is scheduled only if T0.10-10 shows an access-request
duty applies; otherwise it stays a documented manual procedure (owner runs the filtered export).

Tasks proposed to the E0 owner (F0.10): **T0.10-12** processor register + data-category map + registry
data-subject fields and CI check (S, M3, depends on T0.5-17, T0.10-10); **T0.10-13** `person.erase` command,
UI on the person page, canary-scanner coverage (M, M3, depends on T0.10-01, T0.10-12). Both before M4 (WhatsApp
and meeting recordings at scale). Already registered in 04-features: `T0.10-10` (PDPL spike, M3) and `T0.10-11`
(import id remap, M7); F0.10 import text must say "remapped through T0.10-11", not "preserving ids".

### 9.7 Desktop shell (Tauri v2)

The desktop app holds the full synced database and the refresh token, so the webview gets least privilege
(**T0.7-27**, E0 F0.7, **M0**: the shells ship from M0, D-013; the quick-capture window's own capability file is added by T1.8-02, M5):
- **Capabilities per window:** capability files in `apps/desktop/src-tauri/capabilities/`; the main window gets
  only the plugins it uses (notification, deep-link, global-shortcut, autostart, updater, keychain/secure storage,
  window); the quick-capture window gets capture commands only (record, save capture, close). **No shell plugin**;
  the opener plugin (if used) is restricted to `https:`/`mailto:` URLs. CI check: capability and permission files
  contain no wildcard permissions and no plugin outside an allow-list.
- **File system scope** = the app data directory only (SQLite, OPFS fallback, audio queue); no user-home access.
- **CSP** identical to the web CSP (one source in `infra/web/csp.json`, served by the `web` service and injected into
  `tauri.conf.json` at build), `connect-src` limited to the environment's `api.`, `sync.`, `s3.` hosts and the
  GlitchTip ingest host (§8.1).
- **No remote navigation:** the webview never navigates off the bundled origin (navigation handler rejects other
  origins); OAuth, magic links and external links open in the system browser (§4.2).
- **Deep links** (`dawwen://auth/callback`, `dawwen://capture/...`, `dawwen://oauth/calendar`) are parsed by a zod
  schema in `core`; unknown paths or parameters are dropped; `auth/callback` requires the PKCE `state` the app
  issued; `capture` links can only open the recorder, never auto-submit content.
- **Updater:** desktop builds ship **without OS code signing** for now (D-016; CI artifacts / GitHub Releases, so
  macOS Gatekeeper and Windows SmartScreen warn on first install; macOS builds use the stable self-signed identity of D-093 if keychain or microphone grants do not survive updates). An update is installed only when the
  `client_commands` upload queue is empty (§9.1 "Key survival across updates"). The Tauri updater signature is independent of OS
  code signing and is kept: its public key is compiled into the binary, manifests and bundles are verified before
  install, and updates are fetched over HTTPS only. OS signing is revisited before any public desktop release.
- **Secrets:** refresh token in the OS keychain (§4.2); never in `localStorage`.

---

## 10. Architecture decisions (ADR summary)

| ID | Decision | Why | Alternatives rejected |
|---|---|---|---|
| ADR-01 | One UI codebase (`apps/mobile`, Expo Router) for iOS/Android/web; desktop = Tauri v2 loading its static web export | D-003; no duplicated screens | Separate React web app (two UIs to maintain) |
| ADR-02 | `packages/core` holds all domain commands and is executed on both client (SQLite) and server (Drizzle) via a `Repo` interface | Offline writes need the same rules as server writes; agent tools = UI actions; the offline surface is bounded by the inventory of §3.4.1 so the dual-implementation cost stays proportional | Server-only logic (breaks offline), duplicated logic, a per-epic free choice of what is offline-capable |
| ADR-03 | PowerSync Open Edition, self-hosted, writes via our API (D-021; Apache-2.0 since 1.28.0) | Only mature offline-write option on all Expo targets keeping Postgres + our API authoritative | Zero (no offline writes), Triplit (non-Postgres model), Electric+TanStack DB (runner-up; rejected as the fallback because it needs a third `Repo`, §3.3), custom (kept as the web/desktop-only fallback, §3.3) |
| ADR-04 | NestJS on Fastify + zod DTOs (`nestjs-zod`) + OpenAPI-generated client; worker as Nest standalone context; SSE for streaming (D-120) | Owner's familiar framework (cartsync); modules/DI/guards/interceptors map onto tenancy, risk tiers, idempotency and audit; one DI graph for API and worker; types end to end via the generated client; SSE works through Coolify's proxy (verify, SPIKE-15) and on RN via `expo/fetch` | Hono (lighter, RPC client; superseded by D-120), tRPC (no OpenAPI), class-validator DTOs (duplicate schemas), ts-rest (less idiomatic Nest), WebSockets (stateful, unnecessary) |
| ADR-05 | pg-boss job queue | No Redis; transactional enqueue; PITR covers jobs | BullMQ (+Redis service, separate durability) |
| ADR-06 | Tenant-scoped identity (`users.tenant_id`) + RLS on every table + composite tenant FKs | D-002 literal; defense in depth | Global users table (exception to D-002), app-level filtering only |
| ADR-07 | UUIDv7 client-generated ids (UUIDv5 for natural keys), soft deletes, field-level LWW via update commands, `item_field_locks`, per-table merge policy registry | Deterministic offline conflict resolution; human edits beat AI | CRDT everywhere (complexity), server-generated ids (offline inserts impossible), `user_locked_fields` array (loses concurrent locks) |
| ADR-08 | Audio outside the sync engine; presigned S3 (multipart for large files), local file kept until processed | Bucket bloat; resumable; principle 2 | Blobs in SQLite/sync, uploads through the API process |
| ADR-09 | Agent loop server-side; tools = `core` commands + risk level; every change logged as an undoable action group | One audit/undo model for UI, agent, pipeline, WhatsApp | Client-side agent (keys on device, no offline benefit) |
| ADR-10 | Pipeline stages as versioned, idempotent jobs; deterministic date resolution in code, LLM only marks spans | Re-runnable on model change; testable Egyptian date logic | Single monolithic LLM call |
| ADR-11 | AI defaults in code, tenant overrides in `ai_task_config` | No global DB singleton (D-002); defaults reviewed in PRs | Global config table |
| ADR-12 | Deployment secrets only in Coolify-managed env (per environment resource) and GitHub environment secrets (incl. the Coolify API token); envelope encryption for per-tenant secrets; no encrypted secrets in the repo | D-006 public repo, D-009 | SOPS-encrypted files in repo; host env files managed over SSH |
| ADR-13 | Unofficial WhatsApp bridge as a separate optional container with an internal HTTP contract | Isolates ToS risk and crashes; off by default (D-008) | In-process adapter |
| ADR-14 | Prayer times and Hijri dates computed offline in `core` | Works offline; used by the date resolver | Prayer-time web API |
| ADR-15 | Clients upload **`core` commands** (via an upload-only `client_commands` table), not row CRUD; the server re-executes them against Postgres with savepoint-per-command, dependent-rejection cascade, server-derived audit log and recomputed undo inverses (§3.4) | Multi-row invariants are evaluated on current server state; no hand-written column allow-lists; clients cannot forge actor/source/inverse | CRUD upload + post-batch invariant/compensation pass (order-dependent results, server fabricates rows, trusts client audit rows) |
| ADR-16 | Reference data (model catalog, curated holidays) stored under the system tenant with RLS variant `system_readable`; infrastructure schemas exempted only through a reviewed registry | Keeps D-002 literal (every product table has `tenant_id`) while avoiding per-tenant copies of public data | Global table without `tenant_id` (breaks D-002 and `db:lint`); per-tenant copies (N× catalog sync); JSON cache file (two processes, no SQL joins for the Settings picker) |
| ADR-17 | One Compose file deployed as a Coolify resource per environment; Coolify proxy for TLS/routing; a small internal `web` static server owns web headers/CSP; CI deploys by Coolify API (set image tag → deploy → poll → health gate); GlitchTip as a separate resource | D-009, D-022, D-023; keeps the Compose file portable; CI never needs SSH | Edge Caddy we run ourselves (conflicts with Coolify's proxy on 80/443), SSH `docker compose` deploys, one resource for app + GlitchTip |
| ADR-18 | Attacker-controlled files (audio, images, MIME) are decoded only in a no-network, no-secret `sandbox` container behind a file-spool protocol; every service follows a container hardening baseline enforced by CI; `api`/`worker` egress goes through an allow-list proxy (§8.1.2) | A decoder bug in the worker would hand over DB pools, the master key and the B2 keys | ffmpeg in the worker image (the earlier design), per-job `bwrap` inside the worker (shares the environment) |
| ADR-19 | Commands are additive-only with `v`, `build_id` and a min-supported-client gate; rejected old-client commands are kept on the device and replayed after an update (§3.4 rule 15) | Six client channels lag the server; "never lose a thought" must survive a command-arg change | Dropping commands the server cannot parse, compatibility by luck |
| ADR-20 | Postgres is never the thing sacrificed: bounded WAL archive queue, separate disk budgets, `oom_score_adj` ordering and a connection budget (§8.1.1, §8.2) | Capture must keep working through B2 outages and host memory pressure | Unbounded archive backlog, relying on `mem_limit` alone |

## 10.1 Spikes

Each spike is time-boxed (S/M), produces a short note in `docs/spikes/SPIKE-xx.md` (question, method, numbers,
decision, follow-up tasks; same location as 05-roadmap) and a go/no-go. `research/` holds only external snapshots. Suggested feature mapping in
brackets for the epic owners. Device-dependent spikes (SPIKE-01, -05, -10, -12) run on the owner's own
iPhone and Android phone (D-017), and because every platform ships in M0 (D-013) SPIKE-01 must pass on iOS,
Android, web and all three desktop webviews before M0 exit. **Scope of the M0 gate:** M0 exit requires only the
**sync/OPFS verdict** of SPIKE-01 (every leg except the desktop at-rest leg). The **desktop at-rest (SQLCipher) leg
does not gate M0**: it is named after `T0.5-16`, an **M1** task, and reports in M1 together with `T0.5-16` and the D-094
fallback (05-roadmap M0 exit lists only the sync verdict; 05 owner to align). Until it reports, desktop at rest is
D-094 (OS full-disk encryption, disclosed).

| ID | Spike | Size | Answers | Feeds |
|---|---|---|---|---|
| SPIKE-01 | PowerSync end to end: Expo iOS/Android, Expo web (OPFS/IndexedDB), Tauri on macOS WKWebView, Windows WebView2, Linux WebKitGTK; offline command → `client_commands` upload-only table → server re-execution → write checkpoint replaces optimistic rows (ADR-15); per-transaction upload, id remap, rejection cascade; conflict cases from §3.4; SQLCipher on native; 50k-row initial sync time; **client-table semantics checklist of §3.4.2** (PowerSync views: no CHECK/UNIQUE/generated column/`ON CONFLICT`, SELECT-then-write merge in one transaction, local-only tables, raw table + FTS5 coexistence, triggers over views). **Desktop at-rest leg (`T0.5-16`, M1, not an M0 gate):** PowerSync Tauri/Rust native SDK with SQLCipher vs web SDK in the webview with an encrypting wa-sqlite VFS, key from the OS keychain via a Tauri command. **Pass** = on macOS, Windows and Linux: the DB file on disk is not readable as SQLite without the key; the key is only in the OS keychain (never in `localStorage`/files); offline command upload, checkpoint replacement and 50k-row initial sync work at ≤ 1.5× the unencrypted web-SDK time; the chosen SDK's maturity is beta or better or its alpha gaps do not touch the §3.4 write path. **Fail** = none of the two meets all of these → D-094 fallback (OS full-disk encryption, disclosed). **macOS leg:** also test whether keychain items and the microphone grant survive an auto-update of the unsigned (ad-hoc) build and, if not, of a stable self-signed identity build (D-093) **Deadline and fallback:** the web and Tauri legs (with SPIKE-02 cases 1–3) report go/no-go **before `T0.5-06`/`T0.5-07` start**; a no-go activates the custom wa-sqlite web/desktop client of §3.3 (`T0.5-20`/`T0.5-21`), not Electric + TanStack DB. | M | ADR-03 go/no-go; web/Tauri maturity (beta/alpha); desktop encryption path | F0.5 |
| SPIKE-02 | PowerSync self-host (done locally, go; `docs/spikes/SPIKE-02.md`): Postgres bucket storage, sync-stream config for tenant/user, JWKS auth, re-sync after storage loss, licence text review. Cases: (1) a child table (`transcripts`) filtered on its own denormalized `user_id` reaches only that user's device, and a stream that tries to join to the parent works, but with one bucket per parent row; (2) **aging:** a row with `in_window=true` on the device leaves the device after `sync.window_sweep` flips it, and a future `calendar_events` row arrives when it enters the window; (3) column projection; (4) `powersync_repl` snapshot through an RLS policy without `BYPASSRLS`; (5) **JWKS caching:** how long PowerSync caches the key set, whether it refetches on an unknown `kid`, and how long a token signed by a key removed from the JWKS is still accepted (sets the §8.4 rotation overlap and whether an emergency rotation needs a `powersync` restart) | S | Ops model; config keys; bucket/window design | F0.5, F0.6 |
| SPIKE-03 | Better Auth with tenant-scoped users, passkeys on iOS/Android/web, magic link, OAuth in system browser + deep link for Tauri — mounted on NestJS/Fastify (D-120); also verify `nestjs-zod` + `@nestjs/swagger` OpenAPI 3.1 output and client generation | M | Auth library go/no-go. **Done: no-go for Better Auth, own module** (`docs/spikes/SPIKE-03.md`) | F0.4 |
| SPIKE-04 | Agent loop: AI SDK + OpenRouter provider (tool calls, streaming, usage/cost fields) vs direct client; `expo/fetch` SSE on iOS/Android | S | Runtime library; streaming on native | F3.1, F0.8 |
| SPIKE-05 | Background audio upload: iOS background URLSession via expo-file-system, Android WorkManager via expo-background-task, OPFS persistence on web/Tauri, crash-safe recording; iOS file-protection class `completeUntilFirstUserAuthentication` on the capture directory and `completeUnlessOpen` on the SQLCipher DB/WAL from Expo (background sync after lock keeps working; cold start while locked cannot open the DB); locked-device capture writes audio + sidecar without touching the DB, reconciler creates the row after unlock (§3.5); audio-first `/uploaded` manifest ordering | M | Upload reliability; on-device protection classes | F1.1, F1.2, F1.4 |
| SPIKE-06 | pg-boss latency (poll 0.5 s vs NOTIFY), transactional `send` as `dawwen_app` with only the §9.2 runtime grants (schema migrated by `dawwen_owner`, runtime migration disabled; record the exact grant list for the pinned version), throughput on the Coolify host under the §8.1.1 limits; full 60 s voice note → filed timing; **memory under host pressure** (the container with `oom_score_adj`/`mem_reservation` survives while a neighbour allocates until the OOM killer fires), worker concurrency against its 10-connection pool, the measured WAL rate that sizes the §8.2 archive budget | S | p50/p95 NFR feasibility, host sizing | F2.x, F0.6 |
| SPIKE-07 | Object storage on the server (D-018): Garage vs MinIO (current licence/distribution); presigned multipart + SHA-256 checksums + SSE support; S3 versioning + noncurrent-version lifecycle support; version-aware delete; delete-propagating, client-side-encrypted replication to **Backblaze B2** (D-019; e.g. rclone `sync` + `crypt`), B2 lifecycle (hide → delete) and bucket-scoped keys, pgBackRest against the B2 S3 endpoint, and the restore path (§8.2); **`archive-push-queue-max` semantics and the 48 h B2-outage chaos case** (§8.2); **presign-from-API, verify-from-browser:** a URL signed with `S3_PUBLIC_ENDPOINT` (path-style) must work for a cross-origin browser `PUT` through the Coolify proxy with the checksum/length headers, and the bucket CORS rule of §4.1 and the forced `response-*` download headers must behave as specified on the chosen store | S | Store choice; §9.4.1 deletion reach | F0.6 |
| SPIKE-14 | Email (D-020): Resend sending domain on `dawwen.toctive.com` (DNS records, deliverability to Gmail/Outlook in Arabic); Cloudflare Email Routing on `in.dawwen.toctive.com` (zone must be on Cloudflare DNS; subdomain + catch-all support), Email Worker raw-MIME access and size limit, available SPF/DKIM/DMARC verdicts, behaviour when the webhook is down (temporary reject vs drop; the §4.4 buffer is the fallback), HMAC-signed POST to the API; `toctive.com` on Cloudflare DNS is already confirmed (D-092) | S | Email-in and magic-link design go/no-go | F0.4, F1.7 |
| SPIKE-15 | Coolify host and platform (D-009, D-023): host inventory (CPU, RAM, disk, other workloads, provider and region for §9.6), Coolify version, proxy type (Traefik/Caddy) and SSE/stream buffering, per-service domains in a Compose resource (and routing only the object store's S3 port), `depends_on: condition: service_completed_successfully` for the one-shot `migrate` (and whether Coolify restarts an exited one-shot container), pre-deployment commands for Compose resources (migration fallback, §8.1), Compose `profiles` (bridge `profile`; fallback: separate resource on a shared network, §8.1) and cross-resource networking, the `DAWWEN_OPS_PROFILE` switch (§8.1.1), bind mounts onto the LUKS volume, env/secret handling and visibility, team RBAC, API endpoints for env update + deploy + status and token scopes, two projects (prod/staging) on one host under hard limits, Coolify instance-backup encryption, GlitchTip as a separate resource and its memory footprint; **API token isolation (pass criterion, §8.4): the staging token gets 403/404 on every prod resource**, and the fallback ladder if not; whether `oom_score_adj`, `mem_reservation` and `pids_limit` pass through; internal-only networks and an allow-list egress proxy on the shared host (§8.1.2) | S | §8.1.1 fit, deploy pipeline, token isolation, D-091 staging-on-demand trigger | F0.6, F0.7, F0.8 |
| SPIKE-08 | Arabic search: normalization function, `arabic` text-search config (verify availability), trigram on Franco, hybrid with pgvector; quality on 200 queries (done with 300 invented ones; `docs/spikes/SPIKE-08.md`) | S | Search design | F3.5 |
| SPIKE-09 | `adhan` Egyptian method vs printed times (Cairo/Alexandria/Aswan); Hijri dates (done with 47 dates from newspapers, Hermes from its source only; `docs/spikes/SPIKE-09.md`) | S | Prayer-time accuracy | F5.6, F2.4, F7.2 |
| SPIKE-10 | Expo push (with action buttons), Tauri notifications on 3 OSes, Web Push from an Expo web export service worker | S | Notification matrix | F4.3, F3.7 |
| SPIKE-11 | WhatsApp Cloud API: webhook signature, media download/expiry, template approval flow for Arabic, 24 h window rules | S | E9 feasibility | F9.2 |
| SPIKE-12 | Native extension targets with Expo (iOS widgets + watchOS via config plugin, Android widget) and data sharing (app group) with the sync DB | M | Widget/watch approach | F1.4, F1.5 |
| SPIKE-13 | **Done 2026-12-19, go: [SPIKE-13.md](../spikes/SPIKE-13.md).** RLS performance and correctness with Drizzle (`SET LOCAL` per transaction, pool behavior), PowerSync replication role unaffected | S | ADR-06; the §8.1.1 connection budget and whether pgbouncer transaction pooling is needed (`SET LOCAL`, Drizzle prepared statements) | F0.4 |
| SPIKE-16 | Tablet layouts (D-100): Expo config for iPad multitasking (Split View / Slide Over) and Android multi-window / foldable resize; the `useWindowClass()` breakpoints (§1 Layout classes) in react-native-web and the Tauri webview; selection and draft preservation across rotation and resize; RTL mirroring of the two-pane layout; a Maestro leg on an iPad simulator and an Android tablet emulator (verify Maestro device-size support) | S | Adaptive-layout approach, tablet test matrix, Expo config keys | F4.7, F0.3 |

---

## 11. Owner decisions raised by this file

### 11.1 Resolved (2026-12-18)

All questions this file raised are decided in `00-decisions.md`; the sections above apply them.

| Old ID | Decided by | Applied in |
|---|---|---|
| O-A01 object storage location | D-018 (self-hosted Garage/MinIO on the server) | §8.1, §8.2, SPIKE-07 |
| O-A02 off-site backup destination | D-019 (Backblaze B2) | §8.2, §9.6 |
| O-A03 email provider | D-020 (Resend out, Cloudflare Email Routing in) | §4.4, §7.1, §9.6, SPIKE-14 |
| O-A04 raw-audio retention | D-046 (30 days; future letters delivery + 1 year unless pinned); D-089 (meeting audio never pinned) | §2.7, §2.12, §9.4.1 |
| O-A05 push payload privacy | D-043 (full content by default, minimal as a setting) | §2.14.2, §7.1, §9.6 |
| O-A06 FSL sync service (Apache-2.0 since 1.28.0) | D-021 (PowerSync Open Edition accepted, separate service) | §3.3, ADR-03 |
| O-A07 VPS provider/region | D-009 (the owner's existing Coolify server; provider/region recorded by SPIKE-15) | §8, §9.1, §9.6 |
| O-A08 staging host | D-023 (separate Coolify project on the same host; load/chaos only on ephemeral CI) | §8.1.1, §8.5 |
| O-A09 headroom shortfall | D-091 (staging on demand, no extra server) | §8.1.1 |
| O-A10 email-in DNS zone | D-092 (`toctive.com` and `medisync-solutions.com` already on Cloudflare DNS) | §4.4, §8.1 |
| O-A11 desktop at-rest fallback | D-094 (OS full-disk encryption, disclosed) | §9.1, SPIKE-01 |
| O-A12 macOS signing identity | D-093 (stable self-signed identity on the owner's Macs) | §9.1, §9.7 |
| 03-ai Q6 external-action autonomy | D-033 | §5.3, §9.3.1 |
| 03-ai Q3 AI budget cap | D-026 ($50/tenant/month) (+ D-059 WhatsApp $10, D-084 ops $10) | §2.11, §6.4 |
| 03-ai Q7 debug body logging | D-030 | §2.11, §9.4.1 |
| O-E5-01 / O-E7-02 religious master switch | D-038 | §2.2, §2.14.2, §7.1 |
| O-E2-02 / O-E2-03 week start, day rollover | D-036, D-037 | §2.14.2, §7.3 |
| O-R03 data-protection posture | D-055 (no legal review; the privacy design is relied on) | §9.6 |
| O-E0-08 crash reporter | D-022 (self-hosted GlitchTip) | §6.5, §8.1, §9.6 |
| O-E0-07 domain | D-014 | §4.2, §8.1 |
| O-E3-06 push budget and nudge window | D-077, D-079 | §2.14.2, §7.1 |
| O-E9-06 WhatsApp capture confirmation | D-076 | §2.14.2, §7.1 |
| O-E4-05 external calendar writes | D-081 | §2.10, §2.13, §5.3 |
| O-E9-05 messages to the migrated business number | D-082 | §2.14.2, §9.4.1 |
| O-AI-11 volunteer audio | D-085 | §9.4 |
| O-A13 sensitive facts and AI | D-102 (excluded by default; per-fact "allow دوّن to use this" opt-in, ZDR only) | §2.6, §9.3 |
| O-A14 strong factor for new devices | D-109 (24 h restriction or until passkey/approval; setting to require it outright) | §2.2, §2.14.2, §4.2 |
| O-A15 purge window for failed or stuck captures | D-110 (own audio kept until processed or discarded; third-party audio 30 days) | §9.4.1 |
| review (work week) | D-097, D-098 (every day is a workday, 09:00–21:00; Friday week end) | §2.3, §2.14.2, §7.3 |
| review (rituals vs nudge window) | D-099 | §7.1 |
| review (tablets) | D-100 | §1 Layout classes, §2.2, SPIKE-16 |
| review (address form) | D-101 | §2.2 |
| O-AI-13 trust button | D-104 (no trust button; hand edit only) | §2.4, §9.3 |
| O-AI-12 TTS cost | D-105 | §7.1 |
| review (off-app content) | D-103 | §2.14.2, §7.1 |
| review (Apple interim, EAS) | D-107, D-108 | §8.5 |
| review (B2 outage, restore drill) | D-111, D-112 | §8.2 |
| engineering defaults | D-113…D-119 | §2.7, §2.11, §7.3, §8.4, §9.4 |

### 11.2 Open (proposed for `00-decisions.md`; this file does not edit it)

None. O-A13, O-A14 and O-A15 were decided in round 3 (D-102, D-109, D-110, table above).

Any shortfall that SPIKE-01, SPIKE-14 or SPIKE-15 finds beyond the fallbacks already decided (D-091, D-092,
D-093, D-094) is raised as a new question then, as is a failed token-isolation ladder (§8.4).

Task mapping for the E0 owner is no longer proposed here: it is applied in E0 (`T0.6-13` Coolify host prep,
`T0.6-15` SPIKE-15, `T0.4-15` SPIKE-14, `T0.6-09` staging in M0, `T0.7-27` desktop hardening). **Tasks review round 1
asks the E0 owner to add** (IDs reserved here; sizes relative, D-011): `T0.5-19` schema proposal merge pass (M, M0,
before T0.5-17, §2.14.4) and T0.5-17 re-sized M; `T0.5-20` and `T0.5-21` conditional web/desktop fallback client (L + L,
§3.3); `T0.5-22` command envelope `v`/`build_id`, upcasters, min-supported-client gate and `local_rejected_commands`
(M, M0, §3.4 rule 15); `T0.7-28` command-schema diff CI check (S, M0, depends on T0.5-22 and T0.7-06) and the
command-fixture leg of `T0.7-23` moved to M0; `T0.6-17` Compose hardening baseline, connection-budget and egress lint,
plus the `sandbox`, `sandbox-long` and `egress-proxy` services in T0.6-02 (M, M0, §8.1.2); `T0.7-29` sandbox, download-header and
no-network CI tests (S, M0; includes the short-lane duration-cap refusal); T0.6-04/T0.6-06 archive-failure policy and the 48 h chaos test (§8.2); T0.6-05 path-style
addressing, `S3_PUBLIC_ENDPOINT` and bucket CORS; T0.4-11 step-up Level 2 tests, the new-device alert tests and the unknown/retired-`kid` token tests (§4.2, §8.4); T0.6-08 JWT signing-key rotation and emergency-rotate runbook (§8.4); T0.6-17 also lints that `JWT_SIGNING_*` is in the `api` environment only; T0.10-08/T0.10-13 canaries
(model_messages, email, export archive, **plus** a failed capture with third-party audio and a tainted tool result, §9.4.1); E2 F2.1 (audio-lane routing, 8a failed-capture purge) and E8 F8.4 (window jobs on `pipeline.audio.long`) tasks and the lane test T2.1-99 (§6.1); the E3 rule-2a clearing cases in T3.4-91 (§9.3; `item.markFieldTrusted` and its task are retired by D-104, the cases that relied on the "ده كلامي" tap are dropped); the SPIKE-01 client-table checklist (§3.4.2); the offline-inventory CI check in T0.5-03/T0.5-17 (§3.4.1). Dependents:
06-quality §6.1 and T0.6-15 (token isolation), 06-quality §8.3 F0.8 alerts (archive queue at 25/50 %, OOM kills,
connections > 70 %), 05-roadmap M0 checkpoint "SPIKE-01 web/desktop verdict" and its contingency, 05 risk register
(egress residual risk), E3 T3.1-04 and T3.1-17, E2 line 225, 03-ai §5.5/§1.4 notes.

**Round 3 (D-097…D-119): tasks owed by epic owners** (this file owns no task table; the epic owners name the IDs and
keep the 5-column format; sizes relative): E0 — tablet layout primitives (`ListDetail`/`Pane`, `useWindowClass()`,
rail/sidebar navigation, RTL mirroring; M) and the tablet test legs (iPad simulator + Android tablet emulator Maestro,
per-class web Playwright and visual snapshots; M) with SPIKE-16 first (S); the `time_prefs`/`workspaces` work-week
schema and `effectiveWorkWeek` with the first-run step 7 UI (S–M); `devices.restricted_until` enforcement and the
`E_DEVICE_RESTRICTED` tests in T0.4-11 (S); the owner-run interactive `restore-drill.sh` and its heartbeat/reminder
(S); the native-builds-first CI workflow with fingerprint cache and the interim-Apple-account contingency task
(M, M0). E3 — `memory.setAiUse` + person-page toggle + context-builder/eval cases (S–M); **retire** the
`item.markFieldTrusted` task. E7 — link-only delivery and `monthly_letter_include_text` (S). E2 — the own-vs-third-party
failed-capture retention split (S). 04-features and 06-quality list the tablet matrix.
