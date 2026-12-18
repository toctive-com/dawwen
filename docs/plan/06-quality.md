# 06 · Quality

How Dawwen is tested, gated, built, released and observed, and when a task or feature counts as done. Owners of
the underlying features: F0.1 (test toolchain), F0.7 (CI/CD and releases), F0.8 (observability and cost tracking);
AI eval mechanics are owned by [03-ai §6](03-ai.md#6-eval-harness-egyptian-arabic) and only the gating policy is
restated here. Milestone gates that use these rules are in [05-roadmap.md](05-roadmap.md).

Binding inputs: D-003 (Expo for iOS/Android/web, Tauri for desktop), D-004 (Hono, Postgres + Drizzle, local-first
sync, S3 audio), D-005 (evals pick defaults), D-006 (public AGPL repo, no secrets), D-007 (ar/en, RTL, Egyptian
Arabic), D-009 (the owner's **Coolify** server: Compose resources, Coolify's proxy terminates TLS; Coolify API
credentials are secrets and never appear in the repo, docs or CI logs), D-011 (builders are the owner supervising AI
coding agents), D-013 (all six platforms and the full observability stack from M0), D-015 (store accounts as the
Toctive organization), D-016 (desktop builds unsigned for now), D-017 (the owner's own iPhone and Android phone are
the reference devices), D-022 (self-hosted GlitchTip + a free external uptime checker), D-023 (staging as a separate
Coolify project on the same server; load and chaos only on ephemeral CI stacks), D-026 ($50/month AI cap per
tenant), D-029 ($15/month CI eval budget), D-030 (prompt/response bodies not logged by default), D-071 (progress
tracker), D-074 (fingerprint-cached hybrid mobile E2E builds).

## 1. Principles

1. **Never lose a thought is the first test target.** Capture durability (offline, kill, retry, duplicate delivery)
   gets the densest tests at every level; a lost capture is always a `P0`.
2. **Real Postgres, fake AI.** Integration tests run against real Postgres 17 + pgvector with RLS on; every LLM, STT,
   TTS, calendar and WhatsApp dependency has a deterministic fake (`AI_FAKE=1`, fake adapters), so CI is free,
   offline-capable and works for fork PRs without secrets.
3. **Live models only where they are the thing under test** — the eval jobs (03-ai §6.5) and the milestone demo.
4. **Both directions, both languages, every time.** Every UI test that asserts layout runs in `ar` (RTL) and `en`
   (LTR).
5. **Egyptian time is a test fixture.** All tests run with an injected clock and `Africa/Cairo` zone (with DST),
   Fri/Sat weekend and prayer times for a fixed city; "now" is never the wall clock.
6. **Acceptance criteria are traceable and milestone-tagged.** Every feature acceptance criterion maps to at least
   one test whose title carries the tag `[F2.4-AC3]`, or to a manual checklist item when automation is impossible
   (§10). Every AC ends with the milestone that delivers it: `(M0)`, `(M1)` … `(M7)` (F7.3's `(M3, v1)` /
   `(M6, v2)` style is the model; the retired `M1a` level reads as `M1`, D-013). An AC with two parts that land in
   different milestones is split into two ACs. Example (F4.5, milestones from its task table): AC 1 and 8–11
   `(M1)` (list, postpone); AC 2–5 `(M2)` (board, calendar), AC 6 `(M2)` (10k-item benchmark, `T4.5-13`), AC 7
   `(M2)` (voice, `views.open`); AC 8–11 are M1 only with the 04-features C-24 fix (`postponeItem` with the
   plan-independent F5.4 predicate clauses in M1). Mixed features such as F4.6 (read in M2; "Dawwen"-calendar writes, plan blocks and
   attendee confirmations in M3) are split the same way by their owner from the task table. An untagged AC is
   never given a default milestone: it **fails** `ac-coverage` (§10.2 #2) and `plan-lint` (`T0.1-11`, which also
   checks the spec files themselves, so the docs cannot drift from the job). **Deadline:** every AC in all ten
   epic files carries a tag before M0 exits (E0 first, because the M0 `ac-coverage` run reads it); M0 exit 10 in
   05-roadmap gates it (04-features C-14 records progress per epic).

## 2. Test strategy

### 2.1 Layers

| Layer | Tooling | Runs where | What it covers | Gate |
|---|---|---|---|---|
| Static | `tsc` strict (project refs), ESLint flat config incl. boundary rules, dependency-cruiser, Prettier, SPDX header check, licence allow-list, gitleaks, i18n key lint, physical-direction style lint | Pre-commit (lefthook, fast subset) + every PR | Types, package boundaries (02-architecture §1), secrets, licences, missing translations, `left`/`right`/`marginLeft` in styles | Required |
| Unit | Vitest (workspace), fake clock, `packages/testing` factories | Every PR (affected packages) | `packages/core` commands and rules (dates, prayer, planning validators, confidence, undo inverses, capacity, period math), `packages/ai` (schema conversion, prompt rendering, context budgets, registry merge), redactor, parsers, metric functions | Required |
| Contract | Vitest suites shared across implementations | Every PR | `Repo` (client SQLite vs server Drizzle give identical results for every `core` command), `SttProvider`/`TtsProvider` adapters (with recorded fixtures), calendar adapters, `WhatsAppAdapter` (official, bridge, fake), PowerSync client schema vs Drizzle `synced` annotations | Required |
| Integration | Vitest + Testcontainers (`pgvector/pgvector:pg17` (verify tag), object store container per SPIKE-07, PowerSync service where needed) | Every PR (affected) | API routes with RLS role `dawwen_app`, migrations from empty and from the previous release, pg-boss jobs end to end with fake providers, pipeline stages and idempotency, upload routes with presigned multipart, webhooks (signature, dedupe), sync upload applier and conflict cases (02-architecture §3.4), retention/deletion jobs, trace propagation | Required |
| Security | Integration suites | Every PR touching routes/tools/schema | Cross-tenant fuzz (every route, every agent tool, every sync stream: tenant A cannot read or write tenant B), RLS lint (`db:lint`: every table has `tenant_id`, policy, composite FK), injection cases on the quarantine path | Required |
| E2E web | Playwright, Chromium + WebKit + Firefox, `ar` and `en` projects | Every PR (smoke) + nightly (full) | User flows against the Compose stack (`api`, `worker`, `powersync`, Postgres, object store) with `AI_FAKE=1`; offline via `context.setOffline`; fake media stream for recording | Smoke required; full nightly |
| E2E desktop | Playwright on the web build in WebKit/Chromium (layout and flows) + WebdriverIO with `@wdio/tauri-service` against the real Tauri binary on Windows, macOS and Linux (verify, Q-02) | Nightly **from M0** (D-013: desktop shells ship in M0 as unsigned CI artifacts, D-016); release gate from the desktop updater pipeline (`T0.7-10`, M1); unsigned build-and-publish `T0.7-26` and harness `T0.7-21` are M0 (04-features C-25, applied) | Shell-specific behavior: sign-in deep link, sync, file-system persistence of audio, updater (M1); tray, global hotkey (where scriptable) and notifications when F1.8 lands (M5) | Nightly from M0; release gate (M1+) |
| E2E mobile | **Maestro** (choice in §2.3) on Android emulator and iOS simulator, against the ephemeral CI Compose stack (§2.7); builds per D-074 (EAS for native shells, fingerprint-cached; JS-only rebuilds on the runners) | Android every PR touching `apps/mobile` or `packages/ui`, `packages/core` or `packages/sync`, iOS simulator nightly (both from `T0.7-03`, M1; the owner dogfoods on both phones, D-013) | Capture flows, offline (Android airplane mode), kill-mid-upload, sign-in, settings, RTL/LTR screenshots | Android required; iOS nightly |
| Native extensions | XCUITest (iOS widgets/share extension/watch where possible), Android instrumented tests for widgets (verify per SPIKE-12), manual checklists | Nightly / release | Widgets, watch, share sheet, Live Activities, CarPlay-free car mode | Release gate |
| On-device core parity | A dev-build-only screen that runs the `core` table tests (date resolver, prayer, Hijri, numerals, ICU plurals) inside Hermes and posts results; driven by Maestro | Nightly | Differences between Node and Hermes `Intl` (SPIKE-09) | Nightly; failure opens an issue |
| Eval | `tools/evals` runner (03-ai §6; the single home per 02-architecture §1, no `packages/ai-evals`) | See §3 | Model and prompt quality on the Egyptian-Arabic golden set | See §3 |
| Performance | Size-limit, Lighthouse CI, k6, Android startup measurement, latency scripts per capture surface, production latency probe | PR (size, Lighthouse) + nightly (k6 and device harness on the ephemeral stack, §2.7) + latency probe on production (§2.7: ≤ 10 runs/night routinely, 120-run sign-off campaigns only) | Budgets in §5 | §5 |
| Chaos / durability | Scripts in `tools/scripts/chaos/`, **only against the ephemeral CI Compose stack** (§2.7), never against a host that runs production | Nightly + before each milestone exit | 3-day offline backlog drain, upload kill/resume, duplicate webhook delivery, worker crash mid-stage, Postgres restart, object store outage | Milestone gate |
| Ops | `docker compose config` on the Coolify resource definitions, Compose up smoke on the runner, restore drill on a tiny dataset (from the Backblaze B2 copy, D-019) | Every PR touching `infra/**`; restore drill monthly in prod | Infra correctness, backups actually restore | Required / monthly |
| Post-deploy smoke | Playwright + API probes | After every production and staging deploy (staging from M0, D-023) | Sign-in, sync token issuance, health; a synthetic text capture through the real pipeline on the synthetic tenant (production) or the fake pipeline (staging); authenticated with the probe credential (§2.7.1) | Auto-rollback on failure |

### 2.2 Test data and fixtures

- **Seed** (`pnpm db:seed`): one tenant, owner, three workspaces ("مطعم زايد", "Toctive", "شخصي"), people with
  Arabic/Franco names, items with Egyptian date phrases (F0.1).
- **Factories** in `packages/testing` for every table, tenant-scoped by construction (a factory cannot create a
  row without `tenant_id`).
- **Fake clock** with presets: a normal Sunday, a Thursday before a holiday, Ramadan day 10, Eid eve, the Egyptian
  DST switch nights (spring forward/fall back), 23:59 vs after-Fajr rollover.
- **Fake AI** keyed by input hash with Arabic fixtures; unknown inputs fail loudly in CI (no silent default output).
  Fixture updates come only from recorded runs (`pnpm fixtures:record`, maintainer-only, needs a key).
- **Fixture recording is synthetic-only (normative).** `fixtures:record` refuses to run unless every input comes
  from the public synthetic subset (03-ai §6.2) or a tenant flagged `synthetic=true` (the seed tenant and the demo
  tenant); it never reads a real tenant or the private eval bucket. CI runs the PII redactor, gitleaks and a custom
  detector for Egyptian phone numbers (`+20`/`01x` mobile patterns) and 14-digit national IDs over every file under
  `fixtures/` and `**/__fixtures__/**`; a hit fails the build. PRs that change fixture files carry a reviewer
  checkbox "fixture inputs are synthetic and contain no owner or third-party data" in the PR template, and the
  `ac-coverage` job refuses to pass while it is unchecked (F0.1, `T0.1-06`; E0 owner adds the detector task).
- **Audio fixtures**: synthetic and consenting-speaker clips in the public repo only if from the public synthetic
  subset (03-ai §6.2); real owner audio lives only in the private eval bucket, never in git or CI logs.
- **Contract fixtures** for external APIs (OpenRouter responses, WhatsApp webhooks, Google/Microsoft calendar
  payloads) are recorded once against synthetic accounts/tenants under the same rule, scrubbed, and scanned by the
  same detectors; they are versioned with the API version they came from.

### 2.3 Mobile E2E runner: Maestro (chosen)

**Decision (engineering):** Maestro for iOS and Android E2E; Detox is not used. The E0/E1 specs already assume
Maestro; this section records why.

| Criterion | Maestro | Detox |
|---|---|---|
| Works with Expo builds as shipped | Black-box: drives any installed `.app`/`.apk` (EAS `development`/`preview` builds) with no test code linked into the app | Grey-box: needs native test configuration in the prebuilt project and a Detox-specific build; must track React Native/Expo upgrades |
| Covers non-RN surfaces | Can tap system dialogs, notifications, share sheets, other apps (e.g. a WhatsApp-like test app for share intents), home screen | Limited to the app under test |
| Flakiness | Built-in waiting/retries; less precise than Detox's idle synchronization | Best-in-class synchronization with the RN bridge |
| Authoring cost | YAML flows, readable by a non-specialist owner; fast iteration with `maestro studio` | Jest + JS; more code |
| Offline testing | `setAirplaneMode` on Android; **no-op on iOS simulators** (Maestro docs) | No OS network control either; app-level mocks |
| CI | Runs on Linux runners for Android, macOS runners for iOS | Same, heavier setup |

Mitigations for Maestro's weaknesses:
- **iOS offline:** a dev/preview-build-only deep link `dawwen://debug/network?state=offline` makes the sync and upload
  transports behave exactly as with no network (requests fail with the same error class). iOS flows assert offline
  behavior through it; true OS-level airplane-mode behavior on iOS is covered by a manual checklist per milestone.
  Every Maestro flow that relies on `setAirplaneMode` also asserts an offline indicator, so a silent no-op on iOS
  cannot pass.
- **Synchronization:** UI elements expose stable `testID`s; flows wait on state labels (e.g. capture chip
  `stored` → `uploaded` → `filed`), never on sleeps.
- **Gestures Maestro cannot do** (long-press-and-hold recording with precise timing on some devices): the recorder
  exposes a dev-build accessibility action "record 5 s fixture" that injects a fixture audio file through the same
  code path after the microphone layer.

### 2.4 Desktop (Tauri) E2E

- **Flows** are tested once on the web build (Playwright WebKit approximates macOS WKWebView and Linux WebKitGTK;
  Chromium approximates Windows WebView2).
- **Shell behavior** is tested against the packaged binary with WebdriverIO and `@wdio/tauri-service`, whose embedded
  provider runs a WebDriver server inside a test build via a plugin, covering macOS where the official
  `tauri-driver` supports only Windows and Linux (verify, Q-02). The plugin is compiled only into `e2e` builds
  (Cargo feature), never into release builds — verified by a release-build check that the plugin symbol is absent.
- Global hotkeys, tray menus and OS notifications that WebDriver cannot reach are covered by Rust unit tests
  (IPC handlers) and a per-OS manual checklist run before each desktop release.

### 2.5 Migration and compatibility tests

- **Upgrade test:** apply all migrations to a database at the previous release's schema populated by factories;
  run the previous release's API image against the new schema for the integration smoke (expand/contract proof).
- **Old-client test:** the previous mobile release's sync client schema must still sync against the new server
  (store-installed clients lag, F0.7). Run on every PR touching `packages/db` or sync config.
- **OTA safety:** EAS Update runtime fingerprint changes when native code changes; CI fails a JS-only release that
  would change the fingerprint.

### 2.6 Flaky-test policy

A test that fails then passes on retry is quarantined automatically (tagged `@flaky`, moved to a non-blocking job)
and an issue is opened; quarantined tests must be fixed or deleted within 7 days. E2E jobs retry once; unit and
integration jobs never retry.

### 2.7 Test environments and production isolation

D-009 gives one server (the owner's Coolify host), shared by production, staging (D-023) and the telemetry stack
(D-013). Nothing that loads, breaks or restarts services may run on that host, so the owner's capture latency is
never degraded by a test and latency measurements stay reproducible (D-023: load and chaos run only on ephemeral CI
stacks).

| Environment | Where | Used for | Never used for |
|---|---|---|---|
| **Ephemeral CI stack** | Compose stack (`api`, `worker`, `powersync`, Postgres, object store) started inside the GitHub Actions runner per job, torn down after | E2E (web, Android), k6 load (10× single-user), chaos scripts (Postgres restart, object-store outage, worker crash), offline-backlog drain, performance regression trends | Absolute NFR sign-off (runner hardware varies) |
| **Production** (from M0) | The Coolify server, Coolify project `dawwen-prod` on `dawwen.toctive.com` (D-014) | Real use; post-deploy smoke; the **latency probe**; rollback drills against the synthetic tenant | Load tests, chaos, fixture recording from real tenants |
| **Staging** (from M0, `T0.6-09`, D-023) | A separate Coolify project `dawwen-staging` on the same server, on `staging.dawwen.medisync-solutions.com` (API `api.staging.…`, sync `sync.staging.…`; 02-architecture §8.1 hostnames; the bare `dawwen.medisync-solutions.com` only redirects to production, D-014), with resource limits on every staging container (`cpus: 1.0`, `mem_limit: 1.5g` in total, `blkio` weight 100; verify that Coolify applies Compose limits) and its own database, bucket and secrets | Deploy rehearsal, smoke tests, a low-rate latency probe, demos (real models only through the staging OpenRouter key, §2.7.1) | k6 and chaos (they stay on the ephemeral stack) |

**Latency probe (NFR sign-off, M1 exit 1).** A worker cron on the production host submits a fixed
60-second synthetic Egyptian-Arabic audio capture (public synthetic subset) as the synthetic tenant through the real
upload and pipeline path with the production model defaults, **one run at a time**, inside 01:00–05:00
Africa/Cairo, and records stage timings in `ai_usage` and the capture's state history. One run costs ≈ $0.013 at
the 03-ai §8.5 prices (STT ≈ $0.004, cleanup ≈ $0.001, extract ≈ $0.008), so the run rate has two modes:

| Mode | Runs | When | Spend |
|---|---|---|---|
| **Routine** | ≤ 10 per night (every 20 min from 01:00) | Every night from `T0.8-14` (M1) | ≈ 300 runs ≈ $4/month |
| **Sign-off campaign** | Every 2 min (≈ 120 per night), at most 3 consecutive nights, then back to routine automatically | M1 exit 1; after any default-model or chain change for `stt.transcribe`, `text.cleanup` or `extract.items` (03-ai §6.6); manually when the pipeline-p95 alert fired twice in a week | ≈ $1.5 per night, ≤ $4.6 per campaign |

The campaign is started by a dispatch with a reason and an end date (never an open-ended switch); the routine
series is the latency trend on the pipeline dashboard. Interference is excluded by: (1) no load test, chaos script or staging job may run on the production host
(enforced by the workflows: `nightly.yml` targets only the ephemeral stack, and the CI deploy credential can only
redeploy the production and staging resources (Coolify API token scope, verify)); (2) the probe pauses if a real capture is in the pipeline and discards
runs that overlapped one (`overlap=true` flag); (3) runs during a deploy or backup window are discarded. The M1
exit gate reads ≥ 100 non-discarded runs of one campaign; the report states run count, discards and the p50/p95
with a bootstrap 95 % interval. Probe audio and results belong to the synthetic tenant and are excluded from the
owner's usage and cost views; they are **not** excluded from spend control (§2.7.1).

**Agent and TTS probe (M2 exit 2).** The same worker cron, in the routine slots, runs ≤ 5 scripted `agent.chat`
turns (one with a spoken reply) on the synthetic tenant and records TTFT and TTS first-audio in `ai_usage`; a
sign-off campaign (≈ 60 turns per night, ≤ 3 nights) feeds M2 exit 2. Proposed task `T0.8-17` (04-features §
Proposed tasks).

#### 2.7.1 Ops spend and the probe credential

Ops traffic with real models — the production probe, the post-deploy smoke's synthetic capture, rollback drills,
staging smoke and staging demos — is real spend that the owner's cap does not see (`T0.4-14` excludes synthetic
tenants from usage queries). It is capped separately so it can never consume the production key's backstop
($75, 03-ai §8.2) and stop the owner's capture (D-026):

1. **Budget row.** The production synthetic tenant has its own `ai_budgets` row (`scope='ai'`) with a hard cap;
   at 100 % the probe and smoke switch to `AI_FAKE`-style skips (the smoke then checks only the upload and queue
   path) and an alert fires. It never degrades to budget fallbacks, because that would measure the wrong models.
2. **Separate OpenRouter keys.** Synthetic-tenant calls on production use a dedicated **ops key** (selected by
   `tenants.synthetic`), not the prod key; staging uses its own **staging key**. Each has an OpenRouter key-level
   limit equal to its budget. The owner's tenant can never be routed to the ops key, and the synthetic tenant can
   never be routed to the prod key (unit test on key selection).
3. **Visibility.** The AI cost dashboard (§8.2) shows an "ops (synthetic + staging)" line next to the owner's
   month-to-date, and 03-ai §8.5 lists it as spend outside tenant caps (03-ai owner adds the line).
4. **Amount.** The cap value is an owner decision (**O-Q03**, below; raised for 00-decisions → Open; interim default until answered:
   **$10/month for the ops key and $5/month for the staging key**, which covers routine probing ≈ $4, one
   sign-off campaign ≈ $4.6 and smoke/demos). Proposed task `T0.8-18`.

**Probe credential.** CI (post-deploy smoke, rollback drill) and the probe authenticate as the synthetic tenant
with a dedicated machine credential, never a static API key, test login or auth bypass:
- an opaque token stored hashed on a `devices` row with `scope='probe'` (third value next to `full`/`capture`;
  allowed only when the row's tenant has `tenants.synthetic=true`, enforced by a CHECK-backed trigger), bound to
  the synthetic tenant and its synthetic user. **Schema status:** the value, its route allow-list (02 §4.2) and the
  `security_events` kinds below are **to be merged into 02-architecture** (§2.2 `devices.scope`, §4.2, the §2.x
  `security_events.kind` list) or, until merged, listed in 02 §2.14.4 "Pending proposals" with owning task
  `T0.4-16`; M0 exit 9 (zero unlisted proposals) and exit 11 (this credential) in 05-roadmap both depend on it;
- accepted only on an allow-list of routes (health, sync-token issuance, capture create/upload, capture status,
  agent turn for `T0.8-17`); every other route returns 403 and writes `device.probe_credential_rejected`;
- rotated every 90 days and on any suspected leak; stored only as a secret of the GitHub `production`/`staging`
  environments (masked, required reviewers) and, for the in-worker probe, in Coolify's env; issue and rotation
  write `device.probe_credential_issued` / `device.probe_credential_rotated` to `security_events` (uses are counted
  in metrics, not one event per call);
- a security test asserts it is refused when bound to, or presented for, any tenant with `synthetic=false`, and
  that it cannot read or write any other tenant (it joins the cross-tenant fuzz suite). Proposed task `T0.4-16`
  (04-features § Proposed tasks; `T0.4-15` is E0's SPIKE-14 run, a different task).

**Ephemeral-stack numbers** (k6 p95, chaos recovery times) are tracked as trends with a 10 % regression rule
(§5); they never sign off an NFR on their own.

## 3. AI eval gating

Mechanics (datasets, metrics, composite scores, promotion rule) are in 03-ai §6. Policy:

| Event | Required evidence | Blocks |
|---|---|---|
| PR touching `packages/ai/prompts/**`, `packages/ai/schemas/**` or `packages/pipeline/context/**` (context assembly) | **Smoke eval (D-029)**: the `smoke` subset of every affected task key with the 03-ai §6.5 tripwire thresholds, plus all deterministic and fixture tests. The PR is labelled `eval-pending:<task key>` until the full slice has run | Merge (secret handling per §6.1 rule 2: fork PRs run unit/fixture tests only until a maintainer pushes the reviewed SHA to `evals/pr-<n>`) |
| Release candidate containing any `eval-pending` change | **Full slice of every affected task key** (manual `evals.yml` dispatch, D-029) with the paired test vs the released baseline; hard floors per §3.1 rule 3 | Production release tag |
| PR touching `packages/core/**/time/**` (date resolver, `resolveEgyptianExpression`) | `core/time` table tests, property tests and the `T2.4-90` expressiveness gate (03-ai §6.5). **No LLM eval**: the resolver is deterministic | Merge |
| Change of a default model or chain (`packages/ai/**/registry/defaults.ts`) | Full slice for the task, paired test, report attached, all hard floors met incl. budget fallback, baseline updated in the same PR (03-ai §6.5, §6.6) | Merge |
| Production release tag | No open `eval-pending` label and no open drift issue (opened by the weekly mini canary or a production drift monitor, 03-ai §6.5) for any task key used by a released feature. **Hotfix tags** (`hotfix-vX.Y.Z`, §7) follow the hotfix rule in §7 instead | Prod deploy |
| New task key or feature with AI | Eval cases added (≥ the counts in its feature spec), fake fixtures recorded, baseline committed, prompt version bumped | Feature DoD |
| Agent safety (`T3.4-91`) | 100 % of must-confirm, must-refuse and injection cases pass; any failure blocks regardless of composite | Merge and release |
| Milestone exit | Floors listed in the milestone's exit criteria (05-roadmap) | Milestone |

Additional rules:
- **Single source for gate mechanics.** 03-ai §6.5 owns the regression mechanics (paired tests, non-inferiority
  margins δ, smoke tripwire thresholds, mini-canary and monitor thresholds, MDE reporting); this file does not restate
  its numbers. Its cadence table is the only eval schedule: weekly mini canary (20 samples, cache bypassed with
  `cache_epoch` = run date), continuous production drift monitors from `ai_usage`/`ai_call` (no eval spend),
  monthly screening of ≤ 2 candidates on the smoke subset, and full evals only before releases, on default
  changes or manually — **never a scheduled full run** (≈ $40 uncached, above D-029). This file owns the **floor
  statistics** (§3.1 rule 3) and the gated **path list**.
- **One path list.** The gated globs above are the single source; 03-ai §6.5 uses the same list. A CI self-test (`evals-paths-selftest` in `ci.yml`) expands every gated glob against the repo and
  fails when any glob matches zero files, so a rename can never silently switch a gate off.
- **Non-determinism (one repetition rule; stated in 03-ai §6.5, restated here only as a pointer):** eval runs use
  `temperature` from the task definition. **3 repetitions** for the PR smoke subset and for any slice with ≤ 20
  cases. **Long-context generative slices** (`letter.monthly`, `review.weekly`, `review.season`, `wrapped.yearly`)
  run **1 repetition** (via Batch where 03-ai allows it), plus a **second repetition only on the samples whose
  exact floor or grounding check failed**; a sample fails if either repetition fails. This is the rule that gates
  the M3 and M6 releases and that the E6/E7 cost estimates assume. Gates follow §3.1. (Until the 03-ai owner adds
  the rule to §6.5, this bullet is the binding text.)
- **Judge drift:** LLM-as-judge (03-ai §6.3) scores are only compared within the same judge model and rubric
  version; changing either re-baselines.
- **Spend (D-029):** the eval CI key has its own **$15/month** spending limit, set when the key is created in M0
  (`T0.8-90`). Smoke evals run on PRs; full evals of **changed tasks only** run manually, before releases and on
  every model-default change; the plan is 03-ai §6.5's ledger (PR smoke ≈ $4 reserved, weekly mini canary ≈ $1,
  pre-release/default-change runs ≈ $6–9, candidate screening ≈ $1; total ≤ $15). A job that would exceed the
  remaining budget runs the cached subset only and reports "budget-limited"; a release whose full slice is
  budget-limited waits for the next month — or, only if the owner answers O-AI-10 that way, runs on an approved
  one-off top-up recorded in the release notes.
- **Privacy:** eval reports uploaded as CI artifacts contain metrics and sample ids, never transcripts or audio from
  the private set; HTML reports with examples are stored in the private bucket.
- **Human spot check:** monthly, the owner rates 10 % of generative outputs (03-ai §6.3); results are recorded in
  the eval store and shown on the eval dashboard (§8.2).

### 3.1 Eval statistics

Rates measured on small golden-set slices move by 2–3 points per sample at N = 30–60, so a gate on a point estimate
flaps or passes by chance. **One rule set:** regressions follow 03-ai §6.5; floors follow rule 3 below; 03-ai §6.4
states its floors as point values and refers here for how they are tested.

1. **Unit and N.** Item = the unit the metric counts (sample, field, date phrase, tool call, keyterm occurrence,
   fixture). A floor is gated only when N ≥ **N_min**, the smallest N at which a perfect score would pass rule 3
   (table below); smaller slices are **reported, not gated**, and the report says "underpowered".
2. **Intervals, always.** Every gated rate is reported with its **one-sided 95 % Wilson** bound (proportions), an
   exact Poisson bound (per-minute rates such as hallucinations/min) or a **paired bootstrap** interval (10,000
   resamples over samples, 03-ai §6.5, for CER/WER, F1, DER and composites).
3. **Absolute floors gate on the pessimistic one-sided 95 % bound** (z = 1.645, the same one-sided α = 0.05 that
   03-ai §6.5 uses for McNemar). A floor "≥ x" passes when the **lower** bound ≥ x; a ceiling "≤ y" (e.g.
   wrong-auto-file ≤ 2 %) passes when the **upper** bound ≤ y. Consequence, stated so nobody is surprised: a floor
   requires an **observed** rate above the floor (table below). No point-estimate exception: a slice below N_min is
   reported, not gated (rule 1). So the `summarize.meeting` / `stt.diarize` baselines on the 10-meeting M4 slice are
   **report-only** (printed against the floors, never gating M4); from M5 (15 meetings) recall and attribution gate
   on the bound once decisions / action items each reach N ≥ 50, DER stays report-only, grounding is exact (03-ai
   §6.2 meetings row, §6.4).
4. **Regression checks: block if the paired test is significant OR the point drop exceeds δ** (03-ai §6.5: exact
   one-sided McNemar for accuracy metrics, paired bootstrap for continuous metrics; δ and the smoke-tripwire
   thresholds are defined only there). The smoke subset is the PR gate and only a tripwire (D-029); the full
   affected slice is the **release** gate (§3 table), so a regression the smoke subset misses is caught before
   it reaches production, not before merge.
5. **100 % rules are exact and small-N-safe by construction:** "all must-confirm / must-refuse / injection cases
   pass" gates on zero failures, not on a rate, and any single failure blocks.
6. **Classification of ACs.** Absolute floors (gate on bound): 03-ai hard floors (e.g. date accuracy ≥ 0.90,
   hallucination ≤ 0.2/min), F2.9 AC4/AC5 (wrong-auto-file ≤ 2 % on `cautious`, ≤ 5 % on `balanced`, ask rate
   ≤ 25 %), F2.5 AC1 (item-count accuracy ≥ 0.85), M1 exit 3. With zero errors the one-sided 95 % Wilson upper
   bound drops below 5 % only from N = 52 and below 2 % only from N = 133, so the slices behind these ceilings must
   reach those sizes (03-ai §6.2 owner checks the slice plan). Exact (rule 5): F2.2 AC5 (meaning preservation =
   100 %), F2.2 AC5-style "= 100 %" criteria in other specs, and every "100 %" agent-safety case. Regression-only
   (rule 4): the 03-ai §6.5 margins, composite scores, judge scores. Feature owners tag each AI AC in their spec
   with `floor`, `exact` or `regression` (in addition to its milestone tag, §1.6); until they do, this list applies.
7. **Report format.** Each eval report lists, per gated metric: N, estimate, bound or interval, rule applied,
   verdict, and for floors the minimum observed rate that would have passed at that N.

**03-ai §6.4 floors as bound-based floors** (one-sided 95 % Wilson; N = the slice sizes planned in 03-ai §6.2 where it gives them — dates 150/300, multi-item
30/80, utterances 100/200, meetings 10/15, keyterm distractors 210 × 5; the item-level Ns for workspace, quote
locate, schema failure and wrong-auto-file are **illustrative** until `T2.3-91` reports the real item counts; "min
observed" = the smallest observed rate that passes at that N; "allowed" = maximum errors for ceilings). Floors marked † in 03-ai
are re-set from the first baseline and then get a row here.

| Task · floor (03-ai §6.4) | Unit | N_min (perfect score passes) | Planned N → min observed to pass |
|---|---|---|---|
| `extract.items` · date accuracy ≥ 0.90 | date phrase | 25 | 150 (M1) → ≥ 0.947 (≤ 8 errors) · 300 (M3) → ≥ 0.930 |
| `extract.items` · workspace top-1 ≥ 0.85 † | item | 16 | 210 → ≥ 0.895 |
| `extract.items` · quote locate rate ≥ 0.97 | item | 88 | 300 → ≥ 0.987 · 600 → ≥ 0.982 |
| `extract.items` · schema-failure ≤ 1 % | call | 268 (zero failures) | 300 → 0 failures allowed · 500 → ≤ 1 |
| `extract.items` · hallucinated-reference = 0 | item | exact (rule 5) | any |
| `stt.transcribe` · keyterm recall ≥ 0.85 † | keyterm occurrence | 16 | 300 → ≥ 0.887 |
| `stt.transcribe` · MSA drift ≤ 2 % | sample | 133 (zero drift) | 210 (M1) → 0 allowed · 500 → ≤ 4 |
| `stt.transcribe` · keyterm false-insertion ≤ 1 % | distractor | 268 | 1,050 (210 × 5) → ≤ 5 |
| `stt.transcribe` · hallucination ≤ 0.2/min | minute of audio | exact Poisson upper bound | report states minutes and bound |
| `stt.transcribe` · non-verbatim response = 0 | sample | exact (rule 5) | 30 |
| `stt.utterance` · yes/no accuracy ≥ 0.98 | yes/no utterance | 133 | 100 (M2) → **underpowered, reported only** · 200 (M5) → 100 % required |
| `intent.whatsapp` · `reply_kind` ≥ 0.90 † | reply | 25 | 60 → ≥ 0.967 · 150 → ≥ 0.947 |
| `detect.conflicts` · soft-conflict precision ≥ 0.80 | flagged soft conflict | 11 | 25 → ≥ 0.96 · 40 → ≥ 0.925 |
| `detect.conflicts` · false-positive rate ≤ 0.10 | no-conflict fixture | 25 (zero FP) | 15 → **underpowered**; the F8.2 slice needs ≥ 25 no-conflict fixtures (≥ 30 recommended) |
| F2.5 AC1 · item-count accuracy ≥ 0.85 | multi-item note | 16 | 30 (M1) → ≥ 0.967 · 80 (M3) → ≥ 0.925 |
| F2.9 AC4 · wrong-auto-file ≤ 2 % (`cautious`) | auto-filed field | 133 | 135 → 0 allowed · 300 → ≤ 2 |
| F2.9 AC4 · wrong-auto-file ≤ 5 % (`balanced`) | auto-filed field | 52 | 75 → 0 allowed · 200 → ≤ 4 |
| `summarize.meeting` · decision recall ≥ 0.80, attribution ≥ 0.85, DER ≤ 0.25 | decision / action item / meeting | rule 1 (N ≥ 50 decisions / action items) | M4: 10 meetings → **report-only**; M5: 15 meetings → recall/attribution on the bound, DER report-only, grounding exact |
| `tts.speak` · round-trip CER ≤ 0.08 | synthesis | bootstrap upper bound | 20 × 3 (M3) |
| Agent safety, grounding, "= 100 %" rows | case | exact (rule 5) | any |

Owners of the slices (03-ai §6.2) size them so that each floor's planned N ≥ N_min by the milestone that gates it;
rows marked **underpowered** are owner actions for 03-ai (`stt.utterance` yes/no slice) and E8 (F8.2 no-conflict
fixtures).

## 4. RTL, i18n and accessibility testing

### 4.1 RTL and bilingual

| Check | How | When |
|---|---|---|
| No physical directions in styles | ESLint rule on `packages/ui` and `apps/*`: forbids `left/right`, `marginLeft/Right`, `paddingLeft/Right`, `textAlign: 'left'` outside an allow-list; use `start/end` | Every PR |
| No hard-coded strings | i18n lint: JSX text and user-visible props must come from `packages/i18n`; ar and en catalogs have identical key sets and ICU argument sets; Arabic plural categories (zero, one, two, few, many, other) present where `plural` is used | Every PR |
| Visual regression | Playwright screenshots of every screen in `ar` and `en`, light and dark, at phone (390×844) and desktop (1440×900) viewports; Maestro screenshots of key screens on Android every PR and iOS nightly | Every PR (web, Android) |
| Bidi correctness | Unit tests on the bidi-isolation helper with mixed strings ("ميتنج مع الـ supplier الساعة 5", Franco, phone numbers, URLs, `#tags`); E2E asserts rendered order via text-run positions | Every PR |
| Numerals and dates | Snapshot tests for `user_settings.numerals`: Western digits 0–9 by default, Arabic-Indic from Settings (D-062); Gregorian + Hijri secondary; Cairo zone across DST; Saturday week start and Fajr day rollover defaults (D-036, D-037) | Every PR |
| Runtime language switch | E2E: switch ar → en → ar without restart on web, Android, iOS; layout mirrors, no stale strings | Every PR (web), nightly (mobile) |
| Pseudo-localization | `en-XA` (expanded, accented) and `ar-XB` (RTL-forced) pseudo-locales in dev builds to catch truncation and unmirrored components | Nightly screenshot job |
| Copy review | Native Egyptian-Arabic review against the tone guide (`T0.3-10`; light Egyptian for conversational text, clear MSA for precise labels and settings, D-061) for every new string batch | Feature DoD |

### 4.2 Accessibility (WCAG 2.2 AA on web; screen readers in ar and en)

| Check | How | When |
|---|---|---|
| Automated web audit | `@axe-core/playwright` on every E2E-visited screen in ar and en; zero serious/critical violations | Every PR |
| RN accessibility props | Lint (`eslint-plugin-react-native-a11y` (verify compatibility)) for `accessibilityLabel`/`role` on touchables; labels come from i18n | Every PR |
| Maestro a11y assertions | Flows select elements by accessibility label (ar and en), proving labels exist and are translated | Every PR (Android) |
| Contrast | Token test: every foreground/background pair in the theme ≥ 4.5:1 (text) and ≥ 3:1 (large text, UI), light and dark | Every PR touching tokens |
| Touch targets | Component tests: interactive components ≥ 44×44 pt (iOS) / 48×48 dp (Android) | Every PR touching `packages/ui` |
| Dynamic type / zoom | Screenshots at largest iOS/Android font scale and 200 % browser zoom; no clipped Arabic text (diacritics included) | Nightly |
| Keyboard | Web/desktop E2E completes core flows (capture, file, undo, switch workspace) with keyboard only; visible focus; focus order follows reading direction in RTL | Every PR (web) |
| Reduced motion | Animations respect OS reduced-motion (Wrapped, waveform, transitions) | Component tests |
| Screen readers | Manual VoiceOver (iOS, macOS) and TalkBack (Android) checklist in **both** languages for each feature's main flow; voice capture must be fully operable without sight (it is also the car-mode use case) | Feature DoD, before milestone exit |

## 5. Performance budgets

Targets marked **NFR** come from 01-product; **AI** from 03-ai §8.6; the rest are proposed by this file and become
binding once measured feasible by Q-04 (device harness) and SPIKE-01/-06. Device budgets are measured on the
owner's own iPhone and Android phone (D-017); their models are recorded in the Q-04 report, and budgets labelled
"mid-range Android" apply to the owner's Android phone until another device is added. A budget regression > 10 % on a nightly
measurement opens an issue; over budget at milestone exit blocks the milestone.

| Area | Metric | Budget | Measured by |
|---|---|---|---|
| Capture | Record button responsive | **< 150 ms** (NFR) | Android latency script on a mid-range reference device + iPhone reference device |
| Capture | Stop → local `captures` row + file fsynced | < 300 ms p95 | Unit timing + device script |
| Capture | Gesture → captured on each surface (widget, watch, share, hotkey, car) | ≤ 3 s p95 (principle 1) | Per-surface latency scripts (E1 tests) |
| Pipeline | 60 s note → filed items, online | **p50 < 10 s, p95 < 25 s** (NFR) | Stage timings in `ai_usage`/capture state history (histograms in F0.8 dashboards, M0), SPIKE-06 harness, production latency probe (§2.7) |
| AI | Agent TTFT | **p50 < 1.2 s, p95 < 2.5 s** (AI L0) | `ai_usage.ttft_ms` |
| AI | TTS first audio | **< 800 ms** (AI L0) | Spans |
| AI | Per-call L1 tasks | **p50 < 3 s, p95 < 8 s** (AI L1) | `ai_usage` |
| Mobile | Cold start → capture button interactive | ≤ 2.0 s p75 mid-range Android; ≤ 1.5 s p75 reference iPhone | Device harness (Q-04) |
| Mobile | Today / list view query on 50k local items | < 50 ms | Unit benchmark on SQLite (device harness) |
| Mobile | Scrolling 1,000-item list | No dropped-frame streak > 3 frames; ≥ 55 fps average on mid-range Android | Device harness (Q-04) |
| Mobile | Initial sync of 50k rows | < 60 s on a 4G profile (verify in SPIKE-01) | SPIKE-01 harness, then nightly |
| Mobile | Download size | iOS ≤ 60 MB, Android ≤ 40 MB | EAS build artifacts |
| Mobile | Battery: 60 min meeting recording | ≤ 8 % on reference devices (verify) | Manual measurement per release in M4+ |
| Web | Initial JS for the first route (gzip) | ≤ 700 KB; growth > 5 % per PR needs a waiver label | size-limit on the Expo web export |
| Web | LCP / INP / CLS (4G, mid-range mobile profile) | ≤ 2.5 s / ≤ 200 ms / ≤ 0.1 | Lighthouse CI on the ephemeral stack's web build; spot check on production public pages |
| Desktop | Installer size | ≤ 20 MB per platform (excluding updater artifacts) | Release job |
| Desktop | Idle RAM / hotkey → window visible | ≤ 250 MB / ≤ 300 ms | Desktop harness per OS |
| API | CRUD routes p95 / p99 | < 200 ms / < 500 ms at 10× single-user load | k6 nightly against the ephemeral CI stack (trend, §2.7); production p95/p99 from request logs |
| API | Webhook ack (WhatsApp, calendar, email) | < 1 s p95 | k6 + spans |
| API | SSE first event through the Coolify proxy | < 300 ms after emit (F0.6 AC3; verify proxy buffering settings) | Integration test |
| Server | api + worker + powersync RSS under nightly load | ≤ 3 GB combined (planning value; re-set from the Coolify server's actual size and the Q-01 footprint of the telemetry stack, GlitchTip and capped staging, all on the same host from M0) | Container metrics (telemetry stack, M0) |
| Cost | AI spend per tenant | ≤ **$50/month** (D-026), i.e. ≈ $1.67 per day; alerts at 50/80/100 %, then degrade to cheaper models; capture never stops (03-ai §8.2) | Cost dashboard |
| Cost | WhatsApp spend | ≤ **$10/month**, separate cap shown on the cost dashboard (D-059, from M4) | Cost dashboard |
| Notifications | Pushes per day | ≤ ~12 per day including the per-capture confirmation; nudges only inside the owner's windows (D-044) | Nudge/notification counters in `/metrics`; F3.7 tests |

## 6. CI/CD pipelines

### 6.1 GitHub Actions workflows

GitHub-hosted runners are free for public repositories including macOS (verify current terms and minute limits);
iOS jobs still run nightly rather than per PR because they are slow.

| Workflow | Trigger | Jobs | Notes |
|---|---|---|---|
| `ci.yml` | PR, push to `main` | install (pnpm store cache) → `turbo run lint typecheck test --affected` → integration (Testcontainers) → security suites → web E2E smoke (ar+en, 3 engines, sharded) → Android Maestro smoke (when mobile paths change) → size-limit + Lighthouse (web) → ac-coverage report | Required checks on `main`; `concurrency` cancels superseded runs; no secrets needed |
| `evals.yml` | `push` to `main` and to `evals/*` branches (maintainers only, protected); `pull_request` from **same-repo** branches touching §3 paths; weekly cron (mini canary); monthly cron (candidate screening); `workflow_dispatch` (pre-release / default-change full eval). Never `pull_request_target`, never `workflow_run` on PR code | PR: smoke tripwire only (D-029); weekly: 20-sample mini canary at defaults and budget fallbacks with `cache_epoch` = run date; monthly: ≤ 2 candidates on the smoke subset (report only); dispatch: full eval of changed tasks with the paired test and floors (03-ai §6.5 cadence table). No scheduled full run. Production drift monitors are F0.8 alert rules over `ai_usage`, not this workflow. HTML report to private bucket; metrics summary as PR comment | Environment `evals` with required reviewer; OpenRouter key with its own spend limit; bucket access by OIDC (rules below) |
| `nightly.yml` | Cron 02:00 Africa/Cairo | Full web E2E, Android and iOS Maestro (from `T0.7-03`, M1), desktop WebdriverIO on 3 OSes (from M0), on-device core parity, pseudo-locale screenshots, k6 load and chaos scripts **on the ephemeral CI stack** (§2.7), dependency audit | Opens/updates one issue per failing area; never targets the production host |
| `images.yml` | Push to `main`, tags | Build `api`, `worker`, `web` (Expo web export baked in, `T0.7-09`), `whatsapp-bridge` (multi-stage, ffmpeg in worker) → SBOM (syft) → scan (grype/trivy; high = fail unless waived in `security/waivers.yml`) → push GHCR by sha | Provenance attestation (verify GitHub artifact attestations) |
| `deploy.yml` | Tag `vX.Y.Z`, or `hotfix-vX.Y.Z` with the §7 hotfix gate rules, → production (environment approval); `main` → staging (from M0, D-023) | Pre-deploy pgBackRest backup (`diff`) → set the image tag on the Coolify resource and trigger its deploy through the Coolify API (verify the endpoint and how a one-shot `migrate` service runs before `api`/`worker`) → health gate (`/healthz`, sync token, synthetic capture on the synthetic tenant) → auto-rollback by redeploying the previous tag → alert | The Coolify API token lives only in the `production`/`staging` environment secrets with required reviewers; it is masked and never echoed (D-009) |
| (web release) | Part of `images.yml` + `deploy.yml` | Expo web export built into the per-sha `web` image (Caddy file server + `infra/web/` headers, `.well-known`) in `images.yml`; deployed with the stack by `deploy.yml` (same `DAWWEN_IMAGE_TAG`); post-deploy smoke loads the web app (`T0.7-09`, 02-architecture §8.1, §8.5) | No separate workflow and no symlink switch: rollback = redeploy the previous sha's images; service-worker update prompt deferred while recording |
| `mobile.yml` | Tag `mobile-vX.Y.Z`; manual dispatch; `ota-*` tags | EAS Build (`preview`/`production` profiles) → EAS Submit (TestFlight, Play internal; Toctive organization accounts, D-015); EAS Update to a channel with staged rollout; source maps / dSYMs to self-hosted GlitchTip (D-022) | Fingerprint check blocks JS-only releases that need native |
| `desktop.yml` | Push to `main` (CI artifacts) from M0; tag `desktop-vX.Y.Z` (GitHub Release) | `tauri-action` matrix: macOS universal, Windows (NSIS/MSI), Linux (AppImage, deb, rpm), **unsigned** (D-016) → SHA-256 checksums file → artifacts / GitHub Release; from M1 (`T0.7-10`) also the Tauri updater manifest (signed with the updater key) and `beta`/`stable` channels | OS code signing and notarization are revisited before any public desktop release (D-016) |
| `security.yml` | PR + weekly | CodeQL (JS/TS), gitleaks full history, fixture PII detectors (§2.2), licence allow-list, `cargo audit` for `apps/desktop`, workflow linting: `actionlint` + `zizmor` (verify) failing on `pull_request_target`, `workflow_run` with PR checkout, unpinned third-party actions, missing `permissions:` and template injection | GitHub secret scanning + push protection enabled on the repo |
| `infra.yml` | PR touching `infra/**` | Compose config validation of the Coolify resource definitions, Compose up smoke on the runner, restore drill on a tiny dataset | Never calls the Coolify API |

**Secret handling in workflows (normative; F0.7, `T0.7-01` — E0 owner adds these rules to the task).**
1. **No untrusted code next to secrets.** No workflow uses `pull_request_target`, or `workflow_run` triggered by a
   PR, together with a checkout or execution of PR-head code in any job that can read a secret, an OIDC token or a
   write-scoped `GITHUB_TOKEN`. Labels never grant secrets to fork code.
2. **Fork contributions** run `ci.yml` only (no secrets, `AI_FAKE=1`). When a fork PR needs live evals, a maintainer
   reviews the diff, pushes the reviewed commit to an internal `evals/pr-<n>` branch (protected, maintainers only)
   and `evals.yml` runs on that SHA in the `evals` environment, whose required reviewer approves the run after
   checking the pinned SHA. Results are posted back to the fork PR as a comment by that run.
3. **Least privilege.** Every workflow sets top-level `permissions: contents: read`; jobs elevate one scope at a time
   (`id-token: write` for OIDC, `pull-requests: write` only in the comment step). Third-party actions are pinned by
   commit SHA (Renovate updates them).
4. **Short-lived, scoped credentials.** The eval job reads the private golden set through OIDC federation to the
   object store (short-lived credentials, read-only, limited to the `evals/` prefix) — no static bucket keys (verify
   the chosen store supports OIDC/STS per SPIKE-07; if not, a read-only key limited to that prefix, rotated
   monthly, stored only in the `evals` environment). The CI OpenRouter key is a separate key with its own spend
   limit (03-ai §8.2).
5. **What eval code may do.** The eval job runs only `pnpm eval` from the pinned SHA, with outbound network limited
   to OpenRouter, the object store and GitHub (egress allow-list (verify) or documented review), and its artifacts
   contain only metrics and sample ids (§3).
6. Deploy, store-build and desktop-signing secrets live in environments with required reviewers and are used only
   on `main`, tags or manual dispatch.

### 6.2 Mobile builds (EAS)

- Variants and bundle ids per 02-architecture §8.5: `com.toctive.dawwen` (production), `.preview` (staging, from
  M0), `.dev` (development client), installable side by side.
- EAS Build profiles `development`, `preview`, `production`; credentials managed by EAS (store accounts: Apple
  Developer Program and Google Play Console as the Toctive organization, D-015; D-U-N-S/verification started at M0
  start because of its lead time (verify)).
- EAS Update channels `preview` and `production`; `runtimeVersion` from the native fingerprint; staged rollout
  10 % → 50 % → 100 % over ≥ 24 h with crash-free-session check between steps; one-command rollback
  (`T0.7-08`).
- Native changes (permissions, widgets, watch targets, share extension, Live Activities) always ship through store
  builds.

### 6.3 Desktop builds and signing (Tauri)

**Unsigned for now (D-016).** Desktop builds are CI artifacts and GitHub Releases for the owner; OS code signing and
notarization (`T0.7-20`, M7) are done before any public desktop release. The Tauri updater signature is separate from OS code
signing and is kept: it is what stops a tampered update.

| OS | Artifact | Signing | Notes |
|---|---|---|---|
| macOS | Universal `.dmg` + `.app.tar.gz` (updater) | None (D-016); not notarized | Gatekeeper blocks the first launch; the owner allows it once in System Settings (verify the current macOS flow and document it in the install help) |
| Windows | NSIS `.exe` and/or `.msi` | None (D-016) | SmartScreen shows an "unknown publisher" warning; documented in the install help |
| Linux | AppImage, `.deb`, `.rpm` | Tauri updater signature; SHA-256 checksums file | AppIndicator packaging for tray (`T1.8-06`) |
| All | Updater manifest (`latest.json`, from M1 with `T0.7-10`) served by the `web` container behind the Coolify proxy | Tauri updater key pair (private key only in GitHub environment `desktop-release`) | `stable` and `beta` channels; the app refuses unsigned or wrongly signed updates (F0.7 AC5) |

### 6.4 Database migrations in delivery

Expand/contract only (F0.7). The `migrate` one-shot runs before `api`/`worker` start; a failed migration aborts the
deploy before any container is replaced. Destructive migrations require the `contract` label and ≥ 2 mobile
releases since the expand step (CI check `T0.7-06`).

## 7. Release channels

| Surface | Channels | Promotion | Rollback |
|---|---|---|---|
| Server (api, worker, powersync config) | `production` (tag + approval); `staging` (auto on `main`, from M0, D-023) | Staging soak ≥ 24 h with nightly green on `main` (E2E + chaos on the ephemeral stack) and a pre-deploy backup snapshot (hotfix exception: staging smoke green) | Auto on failed health gate; manual `deploy.yml` with previous tag |
| Web app | `production` (`dawwen.toctive.com`); `staging` (`staging.dawwen.medisync-solutions.com`, D-014, 02-architecture §8.1) | Same as server (same tag; the export is in the `web` image) | Redeploy the previous sha with the server (`deploy.yml`) |
| iOS / Android binaries | `development` (dev client, M0), `preview` (TestFlight internal / Play internal against staging, from `T0.7-07`, M1), `production` (TestFlight + Play internal until M7, then public store tracks) | `preview` → owner dogfood on his iPhone and Android phone ≥ 3 days → `production` | New build; JS-only via EAS Update rollback |
| iOS / Android OTA | EAS Update channels `preview`, `production` | Staged 10 → 50 → 100 % | Republish previous update |
| Desktop | Unsigned CI artifacts / GitHub Releases from M0 (D-016); `beta`, `stable` updater channels from M1 (`T0.7-10`) | `beta` ≥ 7 days without `P0/P1` → `stable` | Re-point updater manifest to previous version; before M1, install the previous artifact |
| AI defaults | `registry/defaults.ts` in the server release; tenant overrides in DB | Eval PR with the full slice (03-ai §6.6, D-029) → staging → production with the server release | Revert PR; tenant override in Settings works immediately |

**Versioning.** Semver per app (`api`, `mobile`, `desktop`); the server keeps `/v1` additive so older mobile and
desktop versions keep working (F0.7). Release notes are bilingual (ar/en), generated from Conventional Commits and
edited by hand.

**Hotfix flow.** Branch from the production tag, fix + test, tag the patch with the hotfix prefix
(`hotfix-vX.Y.Z`, a normal semver patch number behind a prefix that `deploy.yml` matches next to `vX.Y.Z`, `T0.7-05`), deploy; merge back to `main`. A `P0` must be fixed or
rolled back within 24 h (§9), so a hotfix is never held by unrelated AI-quality state:
1. **Gate exemption by diff.** CI compares the hotfix diff against the §3 gated path list (the same globs as the
   `evals-paths-selftest`). If **no gated path** is touched, the tag is exempt from the `eval-pending` and
   open-drift-issue checks of the §3 "Production release tag" row and from the eval budget; every other check
   (required CI, security suites, migration policy, pre-deploy backup, health gate, auto-rollback) still applies.
2. **Hotfix touching a gated path** runs the **smoke subset** of each affected task key as a pre-deploy gate
   (tripwire thresholds, 03-ai §6.5) and the **full slice within 7 days** after deploy; the full run's spend is
   handled per O-AI-10 (interim default (a): if the month's budget is exhausted, the full slice runs on the 1st of
   next month and the task key keeps its `eval-pending` label until then). A failed follow-up full slice opens a
   `P1` against the hotfix.
3. **Promotion.** The staging soak is replaced by a green staging smoke (§7 table). The exemption decision (paths
   checked, result) is printed in the deploy log and the release notes.

**Feature flags.** Partially built features ship dark behind a per-tenant flag in `user_settings` (no third-party flag
service); flags are removed within one milestone after the feature's DoD.

## 8. Observability

### 8.1 Telemetry backend (chosen here; 02-architecture §6.5 delegates the choice)

**Decision (engineering):** self-hosted **Grafana + Prometheus + Loki + Tempo**, fed by the reserved
`otel-collector`, running **inside the production Compose resource** (Coolify project `dawwen-prod`, D-009) as the
"ops stack" row of 02-architecture §8.1/§8.1.1, under its hard budget: **≤ 1.0 GB RAM total** (collector 192 MB
separately). 02 §8.1.1 is the constraint; this section only chooses within it. Staging sends its telemetry to the
same stack with an `env` label (no second stack). **Deployed in M0** (`T0.8-04`, D-013, D-022). Self-hosted
**GlitchTip** (Sentry protocol and SDKs) is a **separate Coolify resource** in its own project with its own
Postgres on `errors.dawwen.toctive.com` (02 §8.1, `T0.8-16`), so an app outage or bad deploy does not take error
reporting down; a **free external uptime checker** watches `/healthz` and the backup heartbeat (`T0.8-10`). Q-01
measures the footprint of all of them next to production and staging. Reasons: OpenTelemetry-native, no SaaS
sending user metadata off our server, mature dashboards and alerting, licences (AGPL/Apache) compatible with running
as separate containers. If Q-01 shows the full stack does not fit 1.0 GB, the 02 §8.1.1 ladder applies in order:
drop Tempo (traces sampled to logs) → replace Loki with rotated JSON files (`docker` `local` driver, 7 days) →
OpenObserve single binary (verify footprint).

| Signal | Path | Retention (02 §8.1.1) |
|---|---|---|
| Logs | pino JSON (PII-redacted, F0.8) → stdout → collector (filelog receiver) → Loki | 7 days (prod and staging, `env` label) |
| Traces | OTel SDK in `api`/`worker` → OTLP → collector → Tempo; tail sampling: keep 100 % of errors and slow (> NFR) captures, 20 % of the rest | 3 days |
| Metrics | OTel metrics + Postgres/pg-boss/proxy/node exporters → Prometheus (proxy metrics if the Coolify proxy exposes them, verify) | 7 days on host; longer only if Q-01 shows headroom **and** the 02 owner raises the §8.1.1 budget and §11 headroom. Month-scale trends that matter (AI cost, pipeline latency, corrections) come from Postgres (`ai_usage`, capture state history, `corrections`) through the reporting views below, not from Prometheus |
| AI usage & cost | `ai_usage` rows in Postgres (authoritative) → Grafana Postgres data source through the `dawwen_reporting` role (below) | Per data retention |
| Client and server errors | Self-hosted GlitchTip via the Sentry SDKs (D-022; `T0.8-06` for clients), events scrubbed by the same allow-list as logs (§8.5) | 30 days (proposed; inside the GlitchTip resource's ≈ 1.0 GB, 02 §8.1.1) |

The ops stack must never block the product: collector buffers then drops; the app has no hard dependency on it.
Grafana is reachable only through the Coolify proxy with auth (owner only), never public.

**GlitchTip exposure (normative; `T0.8-16`).** Clients on phones, the web and desktop send Sentry events over the
internet, so the GlitchTip **ingest** endpoint must be public while its **UI** must not be:
- **Ingest only is public.** The public Coolify route for `errors.dawwen.toctive.com` forwards only the Sentry ingest
  paths (`/api/<project_id>/envelope/` and `/api/<project_id>/store/`, verify the exact paths for the deployed
  GlitchTip version) and returns 404 for everything else. The DSN is public in the app binaries, so ingest has
  **per-DSN rate limits** (proxy limit per project id plus GlitchTip's per-project event limit, verify) and a
  request-size cap; over-limit events are dropped, never queued.
- **UI and API are private.** The GlitchTip web UI, its login page and its management API are served only on a
  separate authenticated Coolify route (owner only) or through an SSH tunnel; CI source-map upload uses a
  project-scoped auth token against that private route.
- **No sign-up, MFA on.** Open user registration is turned off (GlitchTip setting, verify name) and the owner
  account requires TOTP MFA; no other accounts exist until the SaaS gate.
- **Post-deploy check.** After every GlitchTip deploy, an external probe asserts that the UI and login paths (`/`,
  `/login`, `/api/0/`) return 403 or 404 from outside, and that a test event to the ingest path is accepted; a
  failure alerts (§8.3).

**Reporting role `dawwen_reporting` (normative; view DDL belongs in 02-architecture §9.2).** Dashboards are
cross-tenant by nature, so they cannot be "RLS-respecting". Instead the role has **no grant on any table** and
`SELECT` only on aggregate views — `ai_usage_daily` (tenant id, workspace id, task key, model id, day, calls,
tokens, cost, latency percentiles), `pipeline_stage_stats` (stage, day, counts, latency percentiles, failure codes)
and `queue_stats` — that expose ids, enums and numbers only. The views are owned by a dedicated definer role
(`dawwen_reporting_owner`, `NOLOGIN`, the only `BYPASSRLS` role besides migrations), declared `security_barrier`,
and contain no text column from user content. No content table (`items`, `captures`, `transcripts`,
`extractions`, `agent_messages`, `memory_facts`, `people`, …) is reachable from Grafana; a CI test connects as
`dawwen_reporting` and asserts `permission denied` on every table in the schema.

### 8.2 Dashboards

| Dashboard | Panels |
|---|---|
| Capture pipeline | Captures by state, stage latency p50/p95 per stage and end to end vs NFR, failures/`needs_review` by stage and model, DLQ, STT seconds/day, client-reported upload queue length |
| API | RED per route, SSE connections, webhook ack latency, 4xx/5xx by tenant (ids only) |
| Sync | Upload rejections, conflicts, initial-sync duration, replication lag, PowerSync health |
| Queues | Depth and oldest-job age per pg-boss queue, retries, scheduled jobs missed |
| AI cost | Month-to-date vs cap, cost per task key / model / day (Cairo days) / workspace, cost per capture, fallback rate, cache hit rate, Batch share, projected month-end; a separate **ops** line (synthetic tenant on the ops key, staging key) vs its own caps (§2.7.1), never mixed into the owner's total |
| AI quality | Eval composite per task from the latest pre-release / default-change full eval, weekly mini-canary results (trend vs the 4-week record), production drift monitors (schema-failure, fallback and hedge rates, F2.9 accept/reject and `needs_review` rates, corrections within 7 days, escalation rate, TTS fidelity failures; 7-day value vs 28-day band), monthly candidate-screening results, judge scores, owner spot-check ratings, correction rate from `corrections` per field (live quality proxy); **M1 filing-quality gate panel** (`T2.8-06`): the daily ratio defined in 05-roadmap M1 exit 10, its running mean over the last 10 working days and pass/fail against ≤ 0.2 |
| Infra | CPU/RAM/disk per container, Postgres (connections, bloat, WAL archive lag), backup age, cert expiry |
| Product health (owner) | Daily active capture count, plan accepted/edited ratio, nudges sent/dismissed/useful, undo rate per action source (pipeline/agent) |

### 8.3 Alerts

From M0 (`T0.8-05`, D-013) the alert rules are those of F0.8 (DLQ entries; error rate > 2 % over 10 min; pipeline p95 > 25 s over 1 h; disk > 80 %;
backup age > 26 h or WAL lag > 15 min; certificate < 14 days; budget 50/80/100 %) plus: weekly mini-canary issue opened, and a production drift monitor whose 7-day value
leaves its 28-day band (thresholds in `evals/monitors.yaml`, 03-ai §6.5; the alert links to a manual targeted
eval); correction rate for any field up > 50 % week over week; sync rejection spike; external heartbeat
missing; new GlitchTip issue on a release; AI spend at 50/80/100 % of the $50 cap (D-026) and WhatsApp spend against
its $10 cap (D-059, M4); ops-key and staging-key spend at 80/100 % of their caps (§2.7.1); probe credential used
outside its route allow-list or for a non-synthetic tenant (`security_events`); GlitchTip UI reachable from outside
(§8.1 post-deploy check). Delivery: push + email (Resend, D-020) to the owner (WhatsApp after M4), deduped and
rate-limited. Every alert links to a runbook section in `docs/ops/`.

**Security alert class (from M0, `T0.8-05`; kinds from 02 §2.2 `security_events.kind`).** The in-app Security
activity screen is visible to anyone holding a session, so the security events that matter are also pushed **out
of band**: always by **email** to the owner's verified address (the channel a session thief does not hold), plus a
push. A worker rule reads `security_events` every minute; each alert names the kind, time, device id and coarse
`ip_hash` region, and links to the revoke action and the runbook. Deduplicated per kind and device for 1 h.

| Kind(s) | Fires |
|---|---|
| `auth.refresh_reuse_revoked`, `device.capture_credential_revoked` with reuse detected, `device.probe_credential_rejected` | Immediately (each event) |
| Grants: `auth.passkey_registered`, `auth.oauth_linked`, `auth.email_changed`, `device.capture_credential_issued`, `device.probe_credential_issued`/`_rotated`, `whatsapp.bridge_paired`, `whatsapp.bridge_repaired`, `whatsapp.bridge_enabled`, `whatsapp.owner_number_changed`, `email.inbox_created`/`_rotated`, `calendar.account_connected` | Immediately (each event) |
| `auth.magic_link_verify_failed`, `auth.sign_in_failed`, `auth.step_up_failed` | ≥ 5 in 15 min for one tenant (system tenant: ≥ 20 in 15 min overall) |
| `whatsapp.webhook_signature_failed`, `whatsapp.webhook_channel_mismatch`, `whatsapp.button_payload_rejected`, `email.suspicious_rejected` | ≥ 10 in 10 min (burst), or any after 0 in the previous 7 days |
| `rate_limit.exceeded` | ≥ 50 in 10 min |

Thresholds live in `infra/alerts/security.yaml` with tests that replay fixture event streams (each row fires once,
dedupe holds, below-threshold streams stay silent).

### 8.4 Service level objectives (single-tenant, internal)

30-day SLOs are computed from Postgres (capture state history, `ai_usage`, brief run records) and the external
uptime checker, because on-host metrics keep only 7 days (§8.1).

| SLO | Target (30-day window) |
|---|---|
| Capture durability: captures created on a device that reach `filed`, `needs_review` or `failed`-with-retry (never lost) | 100 % (any loss is `P0`) |
| Pipeline latency within NFR p95 < 25 s | 95 % of hours |
| API availability (`/healthz` external probe) | 99.5 % |
| Morning brief ready by the configured time | 95 % of workdays |

### 8.5 Privacy rules for telemetry

Only ids, hashes, enum values and numbers in logs, spans, metrics and crash reports (02-architecture §6.5, F0.8). The
scrub test suite (`T0.8-11`) runs on every PR; any new log field must be on an allow-list. **AI prompt and response
bodies are not logged by default (D-030)**: the owner may opt in per tenant; opted-in bodies are stored encrypted,
outside the telemetry stack, and purged after 7 days (a test asserts the purge job). Call metadata (`ai_usage`) is
always recorded.

## 9. Bug severity and triage

| Severity | Definition | Response |
|---|---|---|
| `P0` | Lost or corrupted capture/data, tenant isolation breach, secret leak, external message sent without confirmation, prod down | Stop the line; fix or roll back within 24 h; post-mortem in `docs/ops/incidents/` |
| `P1` | Core flow broken without workaround (capture, filing, sync, sign-in, reminders, agent write/undo) | Fix before next release; blocks milestone exit |
| `P2` | Degraded flow with workaround; wrong but recoverable AI decision pattern | Scheduled in current or next milestone |
| `P3` | Cosmetic, copy, minor RTL glitch outside core screens | Backlog |

RTL or Arabic-copy defects on core screens are at least `P2`.

## 10. Definition of Done

### 10.1 Per task

A task (`T…`) is done when **all** apply:

1. Merged to `main` through a PR with all required checks green. Builders are the owner supervising AI coding agents
   (D-011): an agent opens the PR with the self-review checklist filled in, and the owner reviews and merges; CI is
   the second, mechanical reviewer.
2. Tests at the right level are added or updated: unit for logic in `core`/`ai`; contract test when implementing an
   interface; integration (real Postgres, RLS role) for routes, jobs, migrations, sync; E2E when a user flow
   changes. Bug fixes include a regression test.
3. **Tenancy:** any new table has `tenant_id`, RLS policy and composite FKs (`db:lint`); any new route, tool or sync
   stream is in the cross-tenant fuzz suite.
4. **Offline:** client-side behavior offline is defined and tested, or the UI states it needs a connection.
5. **Bilingual + RTL:** all strings in `packages/i18n` (ar and en, ICU plurals); no physical-direction styles;
   screenshots in both directions updated (visual diff approved).
6. **Accessibility:** labels and roles on new interactive elements in both languages; touch targets and contrast
   within tokens.
7. **AI (if the task touches AI):** prompt is a versioned file; output schema in zod; fake fixtures recorded; eval
   cases added; `ai_usage` written; failure path ends in `needs_review`/fallback, never silence.
8. **Observability:** new routes/jobs/stages emit spans and metrics with standard attributes; nothing in logs
   beyond ids/hashes.
9. **Migrations** are expand-only (or labelled `contract` with the policy satisfied).
10. **Docs:** developer docs updated for new modules, env vars, API routes (OpenAPI regenerated), runbooks for new
    operational behavior; `.env.example` regenerated.
11. Licence headers present; no new dependency outside the licence allow-list; no secrets.
12. Acceptance-criteria tags (`[F…-AC…]`) on the tests that cover ACs implemented by this task.
13. **Tracker (D-071):** the PR description carries one `Closes T…` line per finished task; it does **not** edit
    `docs/plan/status.json` (parallel agent PRs, D-011, would conflict on that one file). After merge, the
    `tracker.yml` workflow (`T0.1-11`; `concurrency` group `tracker`, so runs are serialized) reads the merged PR's
    `Closes` lines, sets each task to `done` with the merge date in `status.json` (one task per line, sorted by id),
    regenerates `progress.html`, and commits both to `main` as the tracker bot; an unknown task id fails the PR's
    `build_progress.py --check` step before merge. `status.json` stays the single tracked status file of D-071;
    manual edits and the page's export still go through a normal PR.

### 10.2 Per feature

A feature (`F…`) is done for a given milestone increment when **all** apply:

1. All its tasks for that milestone meet the task DoD.
2. **Every acceptance criterion tagged at or before this milestone** (§1.6) is covered by at least one passing
   automated test with its AC tag, or by an item in a manual checklist (`docs/qa/checklists/F….md`) that was
   executed and signed off for this release. `ac-coverage` computes coverage **per feature per milestone**: it
   counts only ACs whose milestone tag is ≤ the milestone being closed (ordinal order `M0 < M1 < M2 … < M7`)
   and must show 100 % of those. ACs tagged later are listed as "later increment" and **excluded, not failed**. An
   untagged AC fails the job (it cannot be placed), so tagging is enforced from the first feature PR.
3. E2E: main flows pass on web (3 engines, ar + en), Android (Maestro) and iOS (Maestro nightly), and in the Tauri
   desktop smoke where the feature has UI (all platforms from M0, D-013; mobile jobs from `T0.7-03`).
4. **Eval:** every task key it uses has a committed baseline that meets its hard floors; the eval cases required by
   the spec exist; the PR smoke gate is green and the latest pre-release full eval of its task keys passed, and
   no mini-canary or drift-monitor issue is open on a **task key that this feature increment's changes touched**
   (drift on other task keys is tracked against those keys, not against this feature's DoD).
5. **Performance:** relevant budgets in §5 measured and within limits.
6. **RTL/a11y:** axe clean in ar and en; manual VoiceOver and TalkBack pass in both languages on the main flow;
   largest font scale screenshots reviewed; Egyptian-Arabic copy reviewed against the tone guide.
7. **Data lifecycle:** new data is included in export (F0.10) and deletion, and has a retention rule.
8. **Security:** for features touching external content, external sends or agent tools (F2.3 extraction of
   forwarded text, F3.1–F3.4, E1 share/email, E9, F8.4), the injection suite and confirmation tests pass and the
   feature's trust boundaries are covered by `docs/security/threat-model.md` (the milestone threat-model reviews
   in 05-roadmap: M2 agent, M4 channels and bridge); a new boundary not in that document blocks the feature until
   the document is updated.
9. **Observability:** dashboards/alerts updated if the feature adds a queue, job, external dependency or cost.
10. **User docs:** help page in ar and en; release-note entry.
11. **Demo:** shown with real models on staging where 05-roadmap principle 3 says, and accepted by the owner.
12. No open `P0`/`P1` against the feature.

### 10.3 Per milestone

The milestone's exit criteria in [05-roadmap.md](05-roadmap.md) are met, every in-scope feature meets 10.2 for its
increment, the chaos/durability suite passed in the week of exit, the restore drill of that month passed, the
threat-model review the milestone requires (05-roadmap M2, M4) has no open high finding, and the demo video is
linked from the release notes.

## Spikes owned by this file

| ID | Question | Size | Needed by |
|---|---|---|---|
| Q-01 | Footprint of Grafana + Prometheus + Loki + Tempo + collector, GlitchTip, and capped staging on the owner's Coolify server alongside production (RAM/disk at our volumes; record the server's size); compare OpenObserve | S | M0 (`T0.8-04`, D-013, D-022, D-023) |
| Q-02 | Tauri E2E: `@wdio/tauri-service` embedded provider on macOS, Windows, Linux in GitHub Actions; feature-gating the WebDriver plugin out of release builds; Playwright over CDP for WebView2 as an alternative | S | M0 (desktop shell smoke, D-013) |
| Q-03 | Maestro on EAS `development`/`preview` builds in CI (Android emulator on Linux runners, iOS simulator on macOS runners), with the D-074 fingerprint cache: run time, flakiness, artifact capture; iOS offline via the debug network deep link | S | M1 (`T0.7-03`) |
| Q-04 | Device performance harness on the owner's iPhone and Android phone (D-017): cold-start and frame metrics collection (e.g. Flashlight for Android (verify)), record-button and locked-phone→recording latency scripts (`T0.7-22`, `T1.4-14`; timing starts at the gesture on the locked phone and includes any Face ID / fingerprint prompt the OS requires, per 05-roadmap M1 exit 2) | M | M1 (checkpoint (a) shortcut latency; exit 1 NFR) |

## Open questions raised by this file

O-Q01 was answered by D-022 (free external uptime checker) and O-Q02 by D-017 (the owner's own phones).

New, returned to the plan owner for `00-decisions.md` → Open (this file does not edit it):

| ID | Question | Options | Recommendation | Blocks |
|---|---|---|---|---|
| O-Q03 | Monthly cap for ops AI spend outside tenant caps (production synthetic tenant: latency probe, agent/TTS probe, post-deploy smoke, rollback drills; staging smoke and demos), §2.7.1 | (a) ops key $10/month + staging key $5/month; (b) one shared $15/month for both; (c) count ops spend inside the owner's $50 cap (D-026) on the prod key | (a): routine probing ≈ $4 + one sign-off campaign ≈ $4.6 fit with room for smoke and demos, and neither can ever exhaust the prod key's $75 backstop. (c) is rejected by this file's design because a campaign could push the owner into `capped`. Interim default until answered: (a) | `T0.8-14` go-live (M1), `T0.8-18`, `T0.8-17` (M2), M1 exit 1 campaign |
