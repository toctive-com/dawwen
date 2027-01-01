# E0 Foundations

Everything the product features stand on: the monorepo, the design system with first-class RTL, Arabic/English
i18n, multi-tenant auth, local-first sync, the infrastructure on the owner's Coolify server, CI/CD and releases
for six platforms, observability with AI cost tracking, the settings and model-configuration UI, and data
export/import/deletion.

Binding inputs: D-002 (multi-tenant from day one, single user), D-003 (pnpm + Turborepo, Expo for iOS/Android/web,
Tauri for desktop), D-004/D-120 (NestJS on Fastify + Postgres + Drizzle + local-first sync + S3 audio), D-005 (OpenRouter + per-task
registry), D-006 (public AGPL repo, no secrets), D-007 (ar/en, RTL, runtime switch), D-009 (owner's existing
**Coolify** server; services in one Docker Compose file deployed as a Coolify resource; Coolify's proxy terminates
TLS; Coolify API credentials are secrets and never appear in the repo, docs or CI logs). Owner decisions of
2026-12-18 applied in this file: D-011 (owner + AI coding agents build; sizes are relative), D-012 (scope-boxed
milestones), **D-013 (all platforms and the full observability stack from M0; the cycle-1 thin-slice re-baseline
is rejected, so E0 keeps its spec milestones)**, D-014 (domain `dawwen.toctive.com`), D-015 (store accounts as the
Toctive organization), D-016 (desktop builds unsigned for now), D-017 (owner's iPhone and Android phone are the
reference devices), D-018 (self-hosted S3-compatible storage), D-019 (Backblaze B2 off-site backups), D-020 (Resend
out, Cloudflare Email Routing in), D-021 (PowerSync Open Edition), D-022 (self-hosted GlitchTip + external uptime),
D-023 (staging = separate Coolify project on the same server; load/chaos only on ephemeral CI stacks), D-026 ($50
monthly AI cap), D-027 (no-training providers; third-party content only to ZDR providers), D-030 (body logging
off by default), D-036…D-038 (Saturday week start, Fajr day rollover, religious features on for the owner),
D-043…D-047 (notification content and volume, app lock on, retention defaults), D-052/D-053 (people facts and
erasure), D-055 (no legal review), D-060…D-062 (fonts, tone, Western digits), D-064 (onboarding owned by F4.7),
D-069 (import formats), D-071 (progress tracker), D-072 (sync uploads are commands), D-074 (mobile E2E builds).
Round-2 decisions applied here: D-077/D-078/D-079 (push budget, all-device reminders, default nudge window 09:00-22:00),
D-083 (eval-budget overrun needs one-click owner approval), D-084 (ops AI spend: separate $10/month cap and key),
D-086 (hotfix gate rule), D-088/D-089/D-090 (opt-outs across WhatsApp channels, meeting audio not pinnable, sensitive
facts only by explicit act), D-091 (staging on demand if headroom is short), D-092 (`toctive.com` already on Cloudflare
DNS), D-093 (stable self-signed macOS identity if unsigned updates lose grants), D-094 (OS full-disk encryption
fallback if desktop SQLCipher is not feasible), D-096 (M1 filing gate definition).
Round-3 decisions applied here: D-097 (every day is a workday: default `work_days` all 7, 09:00-21:00, per-workspace
overrides), D-099 (rituals fire at their own times; the nudge window limits nudges only), D-100 (native iPad and
Android-tablet layouts in scope), D-101 (optional `address_gender`, in export and erasure), D-102 (sensitive facts out of
AI context unless opted in per fact), D-103 (off-app delivery is link-only), D-105 (TTS cost rule), D-107 (interim
personal Apple account only if the organization enrollment is pending at M0 exit), D-108 (native builds on free GitHub
runners first; EAS for credentials, Submit and Updates), D-109 (new-device restriction), D-110 (failed-capture audio
retention), D-111 (backup outage: availability first), D-112 (owner-run monthly restore drill), D-113 (ops probes fit
the $10 cap), D-116 (account deletion completes when a provider is down). D-098 (Friday "next week"), D-104 and D-106
do not touch E0 behavior.
Engineering decisions already made in [02-architecture](../02-architecture.md) (ADR-01…ADR-15) are not re-opened
here; these specs turn them into buildable work. Where 02-architecture and [03-ai](../03-ai.md) disagree on a
name, 02-architecture wins (03-ai §0 note) and the mismatch is called out.

Epic exit (M0, D-013): a signed-in owner can create a row offline on iOS, Android, web and desktop (Windows, macOS,
Linux dev/unsigned builds), see it sync to Postgres and back to another device, with RLS enforced, traces, metrics,
logs and error reports visible in the self-hosted stack (D-022), production and staging deployed as Coolify
projects (D-023), backups to B2 running (D-019), and every screen rendering correctly in Arabic (RTL) and English
(LTR), on phone and on tablet layouts (iPad and Android tablets, D-100).

First run (onboarding) is owned by **F4.7** (D-064); E0 features register their settings steps there
(`registerSetupStep`) and never build their own onboarding screens.

Task-ID note: suffixes `-90`…`-99` are reserved for 03-ai (e.g. `T0.9-90`); this file uses `-01`…`-89`.
Ids added in review round 2 (new, never reused): `T0.1-19`, `T0.4-17`, `T0.5-23`…`T0.5-26`, `T0.6-17`…`T0.6-19`,
`T0.7-31`…`T0.7-33`, `T0.8-19`, `T0.8-20`, `T0.10-20`. The ids 02-architecture first reserved for work E0 never
listed are replaced by these: schema merge pass `T0.5-19` → `T0.5-26`; conditional fallback client `T0.5-20`/`T0.5-21`
→ `T0.5-23`/`T0.5-24`; command envelope `T0.5-22` → `T0.5-25`; Compose hardening `T0.6-16` → `T0.6-17` (+ sandbox app
`T0.6-18`); command-schema diff `T0.7-28` → `T0.7-31`; sandbox CI tests `T0.7-29` → `T0.7-32`. `T0.5-19` (Delete
forever), `T0.7-28` (CSP conformance) and `T0.7-29` (store-account ops) keep their E0 meaning. Former
provisional ids (`O-E0-xx`, `O-A0x`, "03-ai Q<n>") are now answered; each is cited by its `D-xxx` id below.

---

## F0.1 Monorepo & tooling

**Goal.** One pnpm + Turborepo TypeScript monorepo with enforced package boundaries, reproducible tooling and a
one-command dev environment, ready for public AGPL contribution.

**User stories.**
- As the developer, I run one command and get API, worker, sync service, database, object store and the Expo web
  app running locally with seed data and fake AI providers, so that I can work offline and without spending money.
- As a contributor to the public repo, I can't accidentally import server code into the app or commit a secret,
  so that the architecture and D-006 stay intact.

**Behavior.**
- Layout exactly as 02-architecture §1 (`apps/{mobile,wear,desktop,api,worker,sandbox,whatsapp-bridge}`, `packages/*`,
  `tools/*`, `infra/*`). `apps/wear` and `apps/whatsapp-bridge` are created empty with a README until E1/E9 need them.
  `apps/sandbox` is the no-network media sandbox (02 §8.1.2): scaffolded in `T0.1-04`, built in M0 by `T0.6-18`; it is
  the only place ffmpeg, image decoders and MIME parsers run, and the `worker` image contains none of them.
- Node: current LTS pinned in `.nvmrc` and `engines` (verify LTS line at setup time); pnpm pinned via
  `packageManager`. Turborepo tasks: `build`, `dev`, `lint`, `typecheck`, `test`, `test:integration`, `e2e`,
  `codegen`; remote cache off (public repo; no third-party cache) unless the owner enables a self-hosted one.
- TypeScript `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, project references.
- Dependency rules 1–6 of 02-architecture §1 enforced by the ESLint rule `dawwen/boundaries`, which
  reads `"dawwen": {"serverOnly": true}` from `package.json`, and dependency-cruiser (`no-circular`, apps never
  import apps). A deliberately violating fixture proves each rule fails CI.
- Env: each app exports a zod env schema (`apps/*/src/env.ts`); boot fails fast with a list of missing/invalid
  vars. `.env.example` files are generated from the schemas; CI fails on drift. No real values ever.
- Every source file carries `SPDX-License-Identifier: AGPL-3.0-only`; CI checks headers. Dependency licences are
  checked against an allow-list compatible with AGPL-3.0 (MIT, BSD, Apache-2.0, ISC, MPL-2.0, LGPL, AGPL, GPL-3.0,
  OFL for fonts, and equally permissive ones such as 0BSD, Zlib and Unlicense; the lists are
  `tools/scripts/check-licences.ts` for npm and `apps/desktop/src-tauri/deny.toml` for Rust); PowerSync Open Edition (Apache-2.0 since 1.28.0) runs as a separate container, not a linked
  dependency; its client SDK licence is checked like any other (verify).
- `AI_FAKE=1` (default in dev and CI) swaps OpenRouter/STT/TTS with deterministic fakes from `packages/testing`
  that return fixture outputs keyed by input hash, including Arabic fixtures.
- Seed: `pnpm db:seed` creates one tenant, the owner, three workspaces ("مطعم زايد", "Toctive", "شخصي"), people
  with Arabic/Franco names, and items with Egyptian date phrases, so every screen has realistic RTL content. The
  seed tenant and the demo tenant are flagged `tenants.synthetic=true` (`T0.4-14`).
- **Built by the owner with AI coding agents (D-011).** The repo carries an `AGENTS.md` (conventions, boundaries,
  test commands, "never commit secrets", how to tick tasks) and the plan's task IDs are used in branch names and PR
  titles. Progress is tracked per D-071: `docs/plan/status.json` (tracked) holds task statuses, `progress.html` is
  generated from the plan files + `status.json`. The PR that finishes a task sets it to `done`
  (`docs/plan/tools/tracker.py done T…`) and lists it as a `Closes T…` line in its description; CI fails when the two
  differ (`tracker.py check-pr`, 06-quality §10.1 item 13). No bot writes to `main`, so the `main` ruleset keeps zero
  bypass actors. CI also runs `plan-lint` (`T0.1-11`: parsing, id/size/dependency checks, totals regeneration and
  drift; `T0.1-19`: the rule set of ACs 8-9). Docs-only pushes do not rebuild or redeploy (C-32, 06-quality §6.1).

**Data.** None beyond tooling; seeds write `tenants`, `users`, `user_settings`, `workspaces`, `people`,
`person_workspaces`, `projects`, `items`.

**AI.** None (provides the `AI_FAKE` fake providers used by all AI features in tests).

**Edge cases.**
- Contributors on Windows: scripts must be cross-platform (no bash-only `package.json` scripts; use `tsx` scripts
  in `tools/scripts`).
- Fork PRs have no secrets: every check except live evals and deploys must pass without them.
- Expo and Tauri native toolchains are heavy: `pnpm dev` must work for API/worker/web without Xcode/Android SDK/Rust.
- Hermes vs Node differences in `packages/core` (no Node built-ins in `core`, `i18n`, `ui`, `sync/client`).

**Acceptance criteria.**
1. (M0) Given a fresh clone with Docker and Node installed, when `pnpm i && pnpm dev` runs, then API, worker, Postgres,
   PowerSync, object store and the Expo web app start and the seeded Arabic workspace list renders within 5 min.
2. (M0) Given a file in `apps/mobile` importing `@dawwen/db`, when CI runs, then lint fails with a message
   naming rule 3.
3. (M0) Given a commit containing a string matching an API-key pattern, when committing, then the pre-commit hook blocks
   it, and CI's gitleaks job also fails if the hook was skipped.
4. (M0) Given a missing required env var, when `apps/api` boots, then it exits non-zero listing the var name.
5. (M0) Given a new dependency with a licence outside the allow-list, when CI runs, then the licence job fails.
6. (M0) Given a PR whose description has a `Closes T…` line with an id that no task table defines, when CI runs, then
   the progress check fails naming the id; given a valid change, `progress.html` regenerates without drift (D-071).
7. (M0) Given a PR whose description says `Closes T0.1-05` while `status.json` does not mark that task `done`, or a PR
   that marks a task `done` without the matching `Closes` line, when CI runs, then the tracker check fails naming the
   task (D-071).
8. (M0) Given an acceptance criterion without an `(M#)` tag in any `features/E*.md`, when `plan-lint` runs after
   `T0.1-13`…`T0.1-18` have landed, then it fails naming the AC (before that it only reports, so the required check never
   turns every PR red while the tag passes are open; 06-quality §1.6).
9. (M0) Given a spec that cites an `O-*` id that is neither in 00-decisions Open nor in a Replaces column, a task whose
   Depends-on cell has free text instead of task ids or (M0 and M1 rows; later rows warn) a feature id (`F…`), or a
   'Proposed' marker, or a Postgres role absent from 02 §9.2, when `plan-lint` runs, then it
   fails naming the line; each rule has a violating fixture that must fail.

**Tests.** Unit: env schema parsing, licence/header checkers. Integration: boundary-rule fixtures (expected
failures), `pnpm dev` smoke in CI (API `/healthz`, web build loads). E2E: none. Eval: none.

**Dependencies.** None (root of the graph).

**Milestone.** M0

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.1-01 | Initialise repo: pnpm workspace, Turborepo pipeline, Node/pnpm pins, root README, `LICENSE` (AGPL-3.0-only), SPDX header checker | S | — | M0 |
| T0.1-02 | `packages/config`: tsconfig bases (strict + project refs), ESLint flat config, Prettier preset | S | T0.1-01 | M0 |
| T0.1-03 | Boundary enforcement: restricted-paths rules, `serverOnly` marker rule, dependency-cruiser (`no-circular`, app→app); violating fixtures | M | T0.1-02 | M0 |
| T0.1-04 | Scaffold all apps (Expo Router mobile, NestJS/Fastify api with zod DTOs and OpenAPI generation, NestJS standalone pg-boss worker, `sandbox` stub, Tauri v2 desktop shell) and packages with empty public APIs and one smoke test each | M | T0.1-02 | M0 |
| T0.1-05 | Env schemas per app, `.env.example` generator + CI drift check, fail-fast boot | S | T0.1-04 | M0 |
| T0.1-06 | Test toolchain: Vitest workspace, `packages/testing` (Testcontainers Postgres with pgvector, factories, fake clock, `AI_FAKE` fake LLM/STT/TTS with Arabic fixtures), coverage thresholds | M | T0.1-04 | M0 |
| T0.1-07 | Git hooks with lefthook: format, lint-staged, gitleaks, commitlint (Conventional Commits) | S | T0.1-01 | M0 |
| T0.1-08 | `pnpm dev` orchestration (Compose dev profile + turbo dev), `pnpm db:seed` with Egyptian/Arabic seed data, `docs/dev-setup.md` | M | T0.1-06, T0.6-02 | M0 |
| T0.1-09 | Community files: CONTRIBUTING, SECURITY.md (GitHub private vulnerability reporting, D-121), CODE_OF_CONDUCT, issue/PR templates, CODEOWNERS | S | T0.1-01 | M0 |
| T0.1-10 | Renovate config (grouping, patch automerge for devDeps) and AGPL-compatible licence allow-list job | S | T0.1-01 | M0 |
| T0.1-11 | `plan-lint` core (04-features § Proposed tasks; the rule set is `T0.1-19`): parse every task table (features/*.md + 03-ai §9), check ids (unique, retired rows ignored), size bands, unresolved deps, cycles and cross-milestone dependencies; regenerate the 04 totals, 05 milestone summary and `progress.html`; CI fails on drift for changes under `docs/plan/**`; warns on any `S` task whose title exceeds ~400 characters (README: S ≤ 1 day; the median title is ~126) | M | T0.1-01 | M0 |
| T0.1-13 | Milestone-tag every AC of **E0** (`(M0)`…`(M7)` prefix per 06-quality §1.6; split mixed-milestone ACs along the task table so each carries one tag); `plan-lint` reports untagged ACs. **Gate (06-quality §1.6):** the first task of each E0 feature (`T0.2-02`, `T0.3-01`, `T0.4-02`, `T0.5-03`, `T0.6-02`, `T0.8-01`) depends on this task, so no E0 feature PR merges before the E0 pass | M | T0.1-11 | M0 |
| T0.1-14 | Milestone-tag every AC of **E1** (same rules as `T0.1-13`) | M | T0.1-11 | M0 |
| T0.1-15 | Milestone-tag every AC of **E2** (same rules as `T0.1-13`) | M | T0.1-11 | M0 |
| T0.1-16 | Milestone-tag every AC of **E3** (same rules as `T0.1-13`) | M | T0.1-11 | M0 |
| T0.1-17 | Milestone-tag every AC of **E4** (same rules as `T0.1-13`) | M | T0.1-11 | M0 |
| T0.1-18 | Milestone-tag every AC of **E5** (same rules as `T0.1-13`); E6–E9 and the untagged part of E7 are already tagged or covered by their owners; `ac-coverage` (`T0.7-14`) must pass on all of E0–E9 before M0 exit 10 | M | T0.1-11 | M0 |
| T0.1-12 | Progress tracker wiring (D-071): `build_progress.py --check` in CI, `AGENTS.md`, `tracker.py` (a PR marks its own tasks `done` and lists them as `Closes T…`; CI checks that both agree), PR-template `Closes` field; no bot and no bypass actor (06-quality §10.1 item 13) | M | T0.1-11, T0.1-09 | M0 |
| T0.1-19 | `plan-lint` rules (06-quality §1.6, 02 §2.14.4, C-27, C-30): untagged AC fails naming it (report-only until `T0.1-13`…`T0.1-18` land, then failing), `O-*` registry check, Depends-on cells with free text or (M0 and M1 rows; later rows warn) a feature id fail, 'Proposed' marker count and Postgres role-name check after the M0 schema freeze; one violating fixture per rule | S | T0.1-11 | M0 |
| T0.1-20 | API contract pipeline (D-120): `nestjs-zod` DTO base + global zod validation pipe and problem+json filter, OpenAPI 3.1 generation from the Nest app (`@nestjs/swagger`), `packages/api-client` codegen (`openapi-typescript` + fetch wrapper), CI drift check failing on an outdated committed client | M | T0.1-04, T0.4-01 | M0 |

---

## F0.2 Design system (RTL/LTR, theming, Arabic typography)

**Goal.** A shared component library (`packages/ui`) that renders natively in Arabic RTL and English LTR, light and
dark, with per-workspace accent colors and Arabic typography that is comfortable to read, on iOS, Android, web and
desktop.

**User stories.**
- As the owner reading in Arabic, I see right-to-left layouts, Arabic-first typography and correctly mirrored icons,
  so that the app feels made for Arabic, not translated.
- As the owner, a note I wrote in English inside the Arabic UI (or Arabic inside the English UI) still aligns and
  reads correctly, so that mixed-language content never scrambles.
- As the owner, each business has its own color, so that I can tell at a glance which business a task belongs to.

**Behavior.**
- **Direction.** UI direction follows the UI language (D-007). It changes live, without a reload (T0.2-01, `docs/spikes/RTL.md`; the desktop app is checked with T0.3-04):
  `DirectionRoot` in `apps/mobile` sets the style `direction` and the `LocaleProvider` of Expo Router, and on web/Tauri also
  `dir` on the root and `<html dir lang>`. `I18nManager` is not used (lint rule). Style code uses logical properties only (`start`/`end`,
  `marginStart`, `paddingEnd`, `borderStartWidth`); a lint rule bans `left`/`right`/`marginLeft`/… in `ui` and
  `apps/mobile` (escape hatch with a comment for physical cases such as audio scrubbers).
- **Content direction is independent of UI direction.** User content (`items.title/body`, transcripts, people
  names) sets `writingDirection` and alignment from the content's first strong character (Unicode bidi P2/P3),
  falling back to `items.lang`. Values inside a sentence (names, titles, times, amounts, phone numbers) are wrapped in FSI…PDI by the `<Bidi>` component or `isolate()`
  of `packages/i18n`: without letters they go from left to right (`+20 10…`), and `3:30 م` from right to left.
- **Icon mirroring.** A table in `packages/ui/icons/mirror.ts`: directional icons mirror (back/forward, chevrons,
  undo/redo arrows, reply, list indent, "send"); non-directional never mirror (play/pause, check, clock, mic,
  search, media timeline, brand logos). Progress bars and sliders fill from the start edge, except media/audio
  timelines which stay LTR (platform convention for time).
- **Typography (D-060).** **IBM Plex Sans Arabic** for Arabic and **IBM Plex Sans** for Latin (both OFL), loaded
  with `expo-font`, subset and `font-display: swap` on web, with a system fallback stack (`system-ui`, `Segoe UI`,
  `Noto Sans Arabic`) so text renders before the fonts arrive. Weights shipped: 400, 500, 600, 700. Arabic text styles use +15–25 % line height vs Latin, no
  letter-spacing (breaks joining), no synthetic italic for Arabic (emphasis = weight or color), minimum 15 pt body
  for Arabic. Harakat (تشكيل) must not clip (line-height tests). Numerals follow `user_settings.numerals`
  (default **`latn` → 0123 in the Arabic UI too, D-062**; `arab` → ٠١٢٣ is the opt-in) via the i18n formatter, never
  hard-coded.
- **Tokens.** Semantic color tokens (surface, text, muted, border, accent, danger, warning, success, focus) for
  light, dark and high-contrast; spacing 4-pt scale; radii; elevation; motion durations with reduced-motion
  variants. Exported as TS objects for RN and CSS variables for web.
- **Workspace accent.** `workspaces.color` is one of 12 curated accent tokens (not free hex) each validated for
  WCAG AA (≥ 4.5:1 text, ≥ 3:1 UI) in light and dark; text-on-accent auto-chosen. Every color signal is paired with
  an icon or label (color-blind safety). Workspace `icon` from a curated icon set.
- **Theme.** Light / dark / system, persisted per user (`user_settings.theme`, 02 §2.2).
- **Components** (all RTL-aware, ar/en labels, accessibility props mandatory): Text, Button, IconButton, TextField,
  TextArea (auto-direction per paragraph), Sheet, Dialog, Toast (with optional actions, see **Toast rules** below),
  Chip, Badge, Avatar (Arabic initials take the first letter of the first two words, e.g. "حسن علي" → "ح ع"),
  ListItem (swipe actions mirrored in RTL), Skeleton, EmptyState, Tabs, SegmentedControl, Menu, DateTimePicker
  (Gregorian primary with Hijri secondary label, week starting on `time_prefs.week_start`, default Saturday for every
  locale (D-036, not taken from CLDR), days off (derived `weekend_days`, empty by default) shaded, WorkspacePill, PriorityIcon (1–4), StatusIcon,
  ProgressRing, and capture primitives (RecordButton, Waveform, RecordingTimer, CaptureStatusBadge) used by E1.
  Default component labels follow the D-061 tone (light Egyptian for conversational microcopy, clear MSA for precise
  labels and settings).
- **Toast rules (one implementation for every feature; F1.1 save toast, F2.7 result toast, undo toasts).**
  (1) *Timing:* visible **8 s** by default (same as F2.7 Behavior 3b); the timer pauses while the toast is hovered,
  focused or touched and restarts on leave; with VoiceOver/TalkBack active it does not
  auto-dismiss (closed by its close button or navigation; WCAG 2.2.1), and Esc closes it when it has the focus. No browser tells a page that a
  screen reader runs, so on web/desktop only hover and focus hold it, and everything in it must also be reachable elsewhere; announced once as a polite live region,
  never steals focus. (2) *Queue:* one toast at a time, per window; a newer toast replaces the visible one at once
  (no stacking, no backlog replay). Replaced or expired capture toasts stay reachable through "اتسجّل مؤخراً"
  (F2.7 Behavior 3a), so a replaced action is never lost. (3) *Placement:* bottom, above the tab bar, and offset
  above the FAB inset that the F4.7 shell exposes (`T4.7-02`) so a toast never covers the record button or its capture-menu
  chevron; mirrored in RTL; on web/desktop bottom-end of the content pane, clear of the sidebar record button.
  (4) *Labels:* an action label says what it does; a destructive action is never labelled "تراجع / Undo" (F1.1
  uses "احذف التسجيل / Delete recording"; "تراجع" is reserved for non-destructive reversal).
- **Accessibility (NFR WCAG 2.2 AA).** Hit targets ≥ 44×44 pt (iOS) / 48×48 dp (Android) / 24×24 CSS px minimum
  with spacing on web; `accessibilityLabel` required by component types; dynamic type up to 200 % with layouts that
  wrap (not truncate) key text; visible focus ring on web/desktop; full keyboard navigation on web/desktop;
  reduced motion respected.
- **Platform fit.** Same components on all platforms (react-native-web on web/desktop). Desktop/web get hover
  states, right-click menus where the Menu component exists, and wider two-pane layouts via the `useWindowClass()` hook.
- **Tablet layouts (D-100).** Native iPad and Android-tablet layouts are first-class platform scope next to the phone,
  web and desktop shells (D-013). `packages/ui` exposes `useWindowClass()` (02 §1 Layout classes) returning `compact` (phone, < 600 dp wide),
  `medium` (600-1023 dp) or `expanded` (>= 1024 dp) from the **window** size, not the device type (Material window size
  classes; verify the thresholds), so iPad Split View / Slide Over, Android multi-window and resizable web/desktop
  windows re-layout live. `ListDetail`/`Pane` primitives (list pane + detail pane, mirrored in RTL: the list sits at the start
  edge) is the one adaptive layout every feature uses; `compact` stacks it as a push navigation. The tab bar becomes a
  navigation rail from `medium` and a persistent sidebar from `expanded` (02 §1). Tablets keep the same components and tokens, support both orientations (rotation keeps the
  route, selection and any in-progress recording), enable the iOS `supportsTablet` setting and the Android large-screen
  resizability flags (verify) and honor the same a11y rules (hit targets, 200 % dynamic type). Screens are specified by
  the owning features (F4.7 shell, F0.9 settings, F1.x capture, F2.x Today/Inbox); this feature provides the primitives
  and the test harness.
- **Keyboard shortcuts** are declared only through the F4.7 registry (`core/shell/shortcuts`, `T4.7-15`); no
  component binds keys itself. `packages/ui` provides the key-matching helper the registry uses: bindings match
  `KeyboardEvent.code` (physical key), not `key`, so letter shortcuts work with the Arabic layout active, and each
  binding declares its platform scope (`web` / `desktop`). Web bindings must avoid browser-reserved combinations
  (e.g. `Ctrl+Shift+N` new incognito window; a page in Chromium and Firefox gets `Ctrl+Shift+R` and `Ctrl+1…9` first, so
  those can be used); the helper ships the reserved list that the registry's CI conflict test
  checks (`T0.2-15`).

**Data.** `user_settings.numerals` (scalar, default `latn`, D-062), `user_settings.theme` (scalar, default
`system`), `user_settings.time_prefs.week_start` (default 6 = Saturday, D-036) and `time_prefs.work_days` (02
§2.14.2, stored; default all 7, D-097; `weekend_days` is derived as `{0..6} − work_days`, never written, and only drives
calendar shading and days-off phrases, never availability). `workspaces.color`, `workspaces.icon` constrained to token names.

**AI.** None.

**Edge cases.**
- Arabic UI showing an English-only item list: each row aligns by its content, the list chrome stays RTL.
- Very long Arabic words without spaces (URLs, Franco strings) must wrap/ellipsize without breaking layout.
- Android devices with a system font override (Samsung) — custom fonts must still apply.
- Switching language mid-recording (F1.1): the switch is deferred until no recording or upload-in-progress screen
  is active; the user sees "هيتطبّق بعد ما التسجيل يخلص".
- Right-to-left swipe gestures: "swipe to complete" in LTR is "swipe from start edge"; same semantics, mirrored.
- Emoji and Arabic in one line on Android older WebView-less text engines — test on the lowest supported Android.
- Tablet: window resized across a layout-class boundary during a recording or a form edit (Split View, foldable,
  desktop window drag): the layout switches without remounting the recording or losing the draft (D-100).

**Acceptance criteria.**
1. (M0) Given the UI in Arabic, when any Storybook story renders, then its visual snapshot matches the RTL baseline and
   no component uses physical left/right styles (lint clean).
2. (M0) Given the UI in Arabic and an item titled "Call the supplier about invoice 1500", when shown in a list, then the
   row is left-aligned with LTR direction while the list chrome remains RTL.
3. (M0) Given a mixed string "اجتماع مع Ahmed الساعة 3:30", when rendered, then the time and the Latin name appear in
   logical order (verified by an automated text-order assertion on web and a snapshot on native).
4. (M0) Given each of the 12 workspace accents in light and dark, when the contrast checker runs, then all pass AA.
5. (M1) Given the OS text size at 200 %, when Today, Inbox and capture screens render, then no primary text is truncated
   and no control overlaps (visual test).
6. (M0) Given the language is switched from English to Arabic, then direction, fonts and numerals update and the current
   route is restored after reload in < 2 s.
7. (M0) Given a fresh install with the UI in Arabic, when a date and an amount render, then they use Western digits
   (0–9) and IBM Plex Sans Arabic; after switching `numerals` to `arab` they render ٠–٩ (D-060, D-062).
8. (M1) Given three captures saved within 3 s (save toast, then a result toast arriving between them), in ar and in en,
   then exactly one toast is visible at any time, the newest one, positioned above the FAB inset with the FAB and its
   chevron fully visible and tappable (visual snapshot per locale); the toast stays 8 s, pauses while touched, does not
   auto-dismiss with a screen reader on, and the replaced captures are listed in "اتسجّل مؤخراً".
9. (M1) Given an iPad simulator and an Android tablet emulator (portrait and landscape) in ar and en, when the list +
   detail `ListDetail` story and the settings shell render, then both panes show side by side from the `medium` class
   with the list at the start edge (right in Arabic), rotation keeps the selection, and a window resized from
   `expanded` to `compact` collapses to stacked navigation without losing state; the toast and the FAB inset rules
   of AC 8 still hold (D-100).

**Tests.** Unit: bidi helper (first-strong detection, isolate wrapping), mirror table, contrast calculator, token
export. Integration: Storybook interaction tests. E2E: Playwright visual regression for every story × {ar, en} ×
{light, dark} at the compact class, and at all three layout classes (viewport widths 390 / 720 / 1024) for stories that
depend on the width; Maestro screenshots of 5 key screens on
iOS and Android phones **and on an iPad simulator and an Android tablet emulator** in both directions (D-100); axe checks on web
stories. Eval: none.

**Dependencies.** F0.1, F0.3 (strings, numerals formatter).

**Milestone.** M0 (capture primitives and DateTimePicker M1).

**Open questions.** None. Typeface decided by D-060, copy tone by D-061, numerals by D-062.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.2-01 | Spike: runtime RTL switching on iOS/Android (`forceRTL` + reload vs per-root `direction`), Expo web and Tauri; navigation, gestures, lists, inputs; note in `docs/spikes/RTL.md` | S | T0.1-04 | M0 |
| T0.2-02 | IBM Plex Sans Arabic + IBM Plex Sans integration (D-060): test page with dialect text, harakat, both digit sets, mixed bidi; line-height calibration; OFL notice; font loading, subsetting and fallback stack | S | T0.1-04, T0.1-13 | M0 |
| T0.2-03 | Design tokens (semantic colors light/dark/high-contrast, spacing, radii, per-script type scale, motion, elevation) exported to TS and CSS variables | M | T0.2-02 | M0 |
| T0.2-04 | 12 workspace accent tokens with automated AA contrast checks and text-on-accent selection; curated workspace icon set | S | T0.2-03 | M0 |
| T0.2-05 | RTL utilities: logical style helpers, `useDirection`, `<Bidi>` isolate component, content auto-direction (on iOS also the placeholder of an input, `docs/spikes/RTL.md`), icon mirror map, lint rule banning physical styles | M | T0.2-01 | M0 |
| T0.2-06 | Components batch 1: Icon (Lucide; draws `workspaceIconSchema` and the interface icons), Text, Button, IconButton, TextField, TextArea (auto-dir), Sheet, Dialog, a horizontal list that starts again after a change of direction (`docs/spikes/RTL.md`), Toast (Toast rules: 8 s with pause and screen-reader no-auto-dismiss, one-at-a-time queue where newer replaces older, placement above the FAB inset; AC 8 snapshot with 3 rapid captures in ar/en), Chip, Badge, Avatar (Arabic initials), ListItem (mirrored swipe by the direction of the language: `ReanimatedSwipeable` uses that of the phone, `docs/spikes/RTL.md`), Skeleton, EmptyState | L | T0.2-03, T0.2-05 | M0 |
| T0.2-07 | Components batch 2: Tabs, SegmentedControl, Menu, WorkspacePill, PriorityIcon, StatusIcon, ProgressRing | M | T0.2-06 | M0 |
| T0.2-08 | DateTimePicker: Gregorian + Hijri secondary label, configurable week start (Sat default for ar-EG), weekend shading (display only, D-097), 12 h with ص/م | M | T0.2-06, T0.3-05 | M1 |
| T0.2-09 | Capture primitives: RecordButton (hold/toggle/locked states, < 150 ms press feedback, haptics), Waveform (live level), RecordingTimer, CaptureStatusBadge | M | T0.2-06 | M1 |
| T0.2-10 | Theme runtime (light/dark/system), workspace accent context, persistence in `user_settings.theme` (migration with T0.4-02) | S | T0.2-04, T0.4-02 | M0 |
| T0.2-11 | Accessibility layer: required a11y props in component types, dynamic type with wrap-not-truncate layouts, focus rings, keyboard nav on web/desktop, reduced motion | M | T0.2-06 | M0 |
| T0.2-12 | Storybook for `packages/ui` (web) with ar/en × light/dark toolbar and viewport presets for the three layout classes (D-100); Playwright visual regression + axe in CI | M | T0.2-06, T0.2-16, T0.7-01 | M0 |
| T0.2-13 | Native screenshot tests (Maestro) of key screens in RTL and LTR on iOS and Android | S | T0.2-12, T0.7-03 | M1 |
| T0.2-14 | `docs/design-system.md`: RTL rules, bidi handling, icon mirroring table, typography rules, accent usage | S | T0.2-07 | M0 |
| T0.2-15 | Key-matching helper for the F4.7 shortcut registry: `KeyboardEvent.code` matching under Arabic/English layouts, platform scope (web/desktop), browser-reserved combination list (from the source of Chromium and Firefox, `docs/design-system.md`) + unit tests | S | T0.2-11 | M0 |
| T0.2-16 | Adaptive layout primitives (D-100): `useWindowClass()` (compact/medium/expanded from window size, 600/1024), `ListDetail`/`Pane` (RTL-mirrored, stacked fallback, state kept across class changes), sidebar-vs-tab-bar switch hook, iOS `supportsTablet` + Android large-screen config in the app config | M | T0.2-07, T0.2-18 | M0 |
| T0.2-17 | Tablet test coverage (D-100): Playwright layout-class snapshots, Maestro on an iPad simulator and an Android tablet emulator (portrait/landscape, ar/en, Split View resize), AC 9; added to the nightly device matrix | S | T0.2-16, T0.2-13 | M1 |
| T0.2-18 | **Run SPIKE-16** (02 §10.1, D-100; runs before T0.2-16): Expo config keys for iPad multitasking and Android multi-window/foldable resize, the `useWindowClass()` breakpoints in react-native-web and the Tauri webview, selection/draft preservation across rotation and resize, RTL mirroring of the two-pane layout, Maestro device-size support on an iPad simulator and Android tablet emulator (verify each; Split View and folding need a person: `docs/qa/checklists/F0.2-tablets.md`; the desktop window comes with `T4.7-18`); note in `docs/spikes/SPIKE-16.md` | S | — | M0 |

---

## F0.3 i18n (ar/en)

**Goal.** Arabic and English are both first-class (D-007): every user-visible string, date, number, plural and
error is localized on client and server, switchable at runtime, with Egyptian conventions as defaults.

**User stories.**
- As the owner, I switch between Arabic and English at any time and everything, including notifications and
  emails, follows, so that I can use whichever language fits the moment.
- As the owner, dates read the way Egyptians say them ("بكرة الساعة 3 العصر", "الخميس 19 ديسمبر") and amounts show
  in جنيه, so that nothing feels foreign.

**Behavior.**
- **Library.** ICU MessageFormat via FormatJS (`@formatjs/intl`) in `packages/i18n`, shared by `apps/mobile`,
  `apps/api`, `apps/worker` (server-rendered notifications, emails, tool previews). Hermes `Intl` gaps
  (PluralRules for Arabic's six categories, `DateTimeFormat` with `islamic-umalqura`, `numberingSystem`) are filled
  by FormatJS polyfills loaded only when feature detection fails (Hermes coverage still to verify
  on a phone: the on-device parity screen of 06-quality).
  FormatJS has no Hijri calendar: `supportsHijri()` tells whether the engine has its own, and without it the
  secondary Hijri date is not shown.
- **Catalogs.** `packages/i18n/catalogs/{ar,en}/<namespace>.json`; namespaces per feature area. Keys are typed
  (generated `.d.ts`), so `t('capture.saved')` with a wrong key fails typecheck. Arabic plurals must define
  `zero, one, two, few, many, other` (e.g. "مفيش حاجات", "حاجة واحدة", "حاجتين", "3 حاجات", "11 حاجة", "100 حاجة").
- **Locale resolution.** First run: device locale `ar-*` → `ar`, else `en`; the choice is stored in
  `user_settings.locale` (synced) and `devices.locale` (for server-side sends to that device). Formatting locale is
  `ar-EG` / `en-EG` (Egyptian region: EGP, Africa/Cairo, Saturday week start per D-036) unless the user changes
  timezone/region. Digits default to Western (`numerals='latn'`) in both languages (D-062); FormatJS is always
  called with an explicit `numberingSystem` so `ar-EG`'s CLDR default (Arabic-Indic) never leaks through.
- **Formatting module** (`packages/i18n/format`): dates with Egyptian month names (يناير…ديسمبر, as `ar-EG`
  produces), optional Hijri secondary date, 12 h time with ص/م by default (24 h toggle), relative day words
  ("النهارده", "بكرة", "بعد بكرة", "امبارح", "أول امبارح"), durations ("ساعة ونص", "ربع ساعة"), lists
  ("حسن ومحمد وسارة"), currency (`EGP` → "1,500 ج.م", or "١٬٥٠٠ ج.م" with `arab`, or "EGP 1,500"), numerals per
  `user_settings.numerals`. Relative day words use the same logical-day boundary as parsing
  (`time_prefs.day_rollover`, default **Fajr**, D-037, computed by `core/time`): between midnight and Fajr, a task due
  on the coming calendar day still reads "بكرة", matching what the owner meant when saying "بكرة" at that hour.
  Parsing of spoken expressions is F2.4, not this module; this module only formats.
- **Server-side.** Push titles/bodies, emails (magic links, export ready), WhatsApp template variables and agent
  tool previews are rendered with the recipient user's locale. API errors are RFC 9457 with a stable `code`;
  clients translate `code` (catalog `errors`), never display server English.
- **Copy register (D-061).** Arabic UI copy is light Egyptian for conversational text ("اتسجلت ✓", "مفيش حاجة هنا
  لسه") and clear MSA for precise labels, settings and legal text. The agent persona is «دوّن» and addresses the owner
  with informal «إنت» by default (D-034); server-rendered agent text reads the form-of-address setting
  (`ai_prefs.address_form`, F0.9) instead of hard-coding it.
- **Grammatical gender of the addressee.** Egyptian second-person copy is gendered ("عامل إيه النهارده؟" /
  "عاملة إيه؟", "تحب أناديك بإيه؟" / "تحبي…"). Every Arabic catalog message that addresses the user in the second
  person takes a `gender` argument and uses ICU `select` with the branches `m`, `f` and `other`; `other` is a
  **neutral rephrasing** that avoids gendered verbs and pronouns (e.g. "إزّي يومك؟", "الاسم اللي تحب نناديك بيه")
  and is used when the setting is unset. The value comes from `user_settings.address_gender` (F0.9; optional, never seeded, unset by default (D-101); 02
  §2.14.2). English messages accept the argument and ignore it. Catalog keys carry a `second_person: true` marker in
  their metadata; the CI validator (`T0.3-03`) fails a marked Arabic message without all three `select` branches and
  an Arabic message containing a second-person pattern list (إنت/إنتي/عندك/تحب/عامل…) that is not marked.
  Server-rendered text (push, email, agent tool previews) passes the recipient's value the same way.
- **Guards.** Lint rule: no raw string literals in JSX in `apps/mobile` and `packages/ui` (allow-list for
  symbols). Pseudo-locales in dev: `en-XA` (accented, +40 % length) and `ar-XB` (mirrored Latin) to catch
  hard-coded strings and LTR assumptions.
- **Egyptian lexicon data.** `packages/core/src/lexicon/` (not `packages/i18n`: `core` imports no other package,
  02 rule 1; this holds for every word list that `core` reads, also where E2-E7 and 03-ai still name `packages/i18n`) holds data (not logic): colloquial weekday names ("الحد" for
  الأحد), time-of-day words, Franco digit map (2→ء/أ, 3→ع, 5→خ, 7→ح, 8→ق/غ, 9→ص/ق), prayer names. Consumed by
  `core/time` (F2.4) and `core/text/normalizeArabic` (SPIKE-08).

**Data.** `user_settings.locale`, `user_settings.numerals` (default `latn`), `user_settings.timezone`,
`user_settings.address_gender` (read, F0.9), `user_settings.time_prefs.day_rollover` (read),
`users.locale`, `devices.locale`, `tenants.default_locale`.

**AI.** None. (AI outputs carry their own language rules in 03-ai §5.3.)

**Edge cases.**
- A notification queued in English, then the user switches to Arabic before it is sent: render at send time, not
  enqueue time.
- Two devices with different UI languages: device-level override is allowed (`devices.locale`), the synced default
  is `user_settings.locale`.
- Western digits inside Arabic text typed by the user are preserved as typed (only app-generated numbers follow the
  numerals setting).
- Hijri date can differ by a day from Egyptian official sighting: display-only, labelled approximate where it
  matters (Ramadan is F7.2).
- Missing translation at runtime: fall back to the other language and report a dev-only warning; CI prevents it.

**Acceptance criteria.**
1. (M0) Given a catalog key exists only in `en`, when CI runs, then the parity check fails naming the key.
2. (M0) Given an Arabic plural message missing the `two` category, when CI runs, then validation fails.
3. (M0) Given default settings (`numerals='latn'`, D-062), when 1500 EGP is formatted in Arabic, then the output is
   "1,500 ج.م"; with `numerals='arab'` it is "١٬٥٠٠ ج.م" (exact separator per CLDR, verify).
4. (M0) Given locale `ar`, default numerals and the date 2026-12-19T15:30 Africa/Cairo viewed on 2026-12-18, when
   formatted relatively, then it reads "بكرة 3:30 م".
5. (M0) Given the user switches language, when a server push is sent afterwards, then its title is in the new language.
6. (M1) Given the pseudo-locale `ar-XB`, when the Today screen renders, then no untranslated string or LTR-only layout
   is found by the screenshot diff.
7. (M0) Given `day_rollover='fajr'` and the time 2026-12-19T01:30 Africa/Cairo (before Fajr), when an item due
   2026-12-19 is formatted relatively, then it reads "بكرة"; with `day_rollover='midnight'` it reads "النهارده"
   (D-037).
8. (M0) Given an Arabic catalog message marked `second_person` without an `f` or `other` branch, or an unmarked Arabic
   message containing "عامل إيه", when CI runs, then the catalog validator fails naming the key.
9. (M2) Given `address_gender` `male`, `female` and unset, then the check-in greeting renders the masculine, feminine
   and neutral variants respectively.

**Tests.** Unit: formatter table tests (≥ 100 cases ar/en: dates, relative days, durations, currency, plurals with
0/1/2/3/11/100), catalog validators. Integration: server-rendered notification in both locales. E2E: Playwright
language switch flow; Maestro switch on iOS/Android. Eval: none.

**Dependencies.** F0.1.

**Milestone.** M0

**Open questions.** None. Copy register decided by D-061, default numerals by D-062, day boundary by D-037.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.3-01 | Set up FormatJS in `packages/i18n` for client and server; Hermes `Intl` feature detection + conditional polyfills (PluralRules ar, DateTimeFormat islamic-umalqura, numberingSystem) | M | T0.1-04, T0.1-13 | M0 |
| T0.3-02 | Catalog structure, namespaces, typed key generation, `t()` API for RN and server, dev missing-key warnings | M | T0.3-01 | M0 |
| T0.3-03 | CI validators: key parity, ICU syntax, placeholder parity, required Arabic plural categories, unused keys, second-person gender rule (marked Arabic messages need `select` on `gender` with `m`/`f`/`other`; unmarked messages matching the second-person pattern list fail; AC 8) | S | T0.3-02 | M0 |
| T0.3-04 | Runtime language switch (kept on the device; `user_settings.locale` + `devices.locale` come with the sync of `T0.5-07`, direction change per T0.2-01 and its test in the desktop app, `<html lang dir>` before the first paint like `public/first-paint.js`, deferral during recording) | M | T0.3-02, T0.2-01 | M0 |
| T0.3-05 | Formatting module: Egyptian dates, Hijri secondary, 12 h ص/م, relative day words on the `day_rollover` boundary (D-037), durations, lists, EGP currency, numerals setting with `latn` default and explicit `numberingSystem` (D-062) | M | T0.3-01 | M0 |
| T0.3-06 | Server-side i18n: locale-aware rendering for push/email/templates/tool previews, `errors` catalog for RFC 9457 codes | S | T0.3-02 | M0 |
| T0.3-07 | Pseudo-locales `en-XA` and `ar-XB` + dev toggle | S | T0.3-02 | M0 |
| T0.3-08 | Lint rule: no raw JSX strings in `apps/mobile` and `packages/ui` | S | T0.1-02 | M0 |
| T0.3-09 | Egyptian lexicon data scaffold (weekday colloquialisms, time-of-day words, prayer names, Franco digit map) with schema and tests | S | T0.3-01 | M0 |
| T0.3-10 | Arabic tone guide per D-061 (light Egyptian conversational, MSA for labels/settings/legal; «دوّن» persona and «إنت» default per D-034) + glossary (e.g. مهمة vs تاسك, ورشة/مشروع), translation review checklist in `docs/i18n.md` | S | T0.3-02 | M0 |

---

## F0.4 Auth & tenancy (multi-tenant ready, single user)

**Goal.** Passwordless sign-in on every platform with device-bound sessions, and tenant isolation enforced by the
database (RLS + composite FKs) from the first migration, while only the owner's tenant exists.

**User stories.**
- As the owner, I sign in with a passkey (or a magic link on desktop) and stay signed in for weeks on each device,
  so that capture is never blocked by a login screen.
- As the owner, I see all my signed-in devices and revoke a lost phone, so that my notes stay private.
- As the future SaaS operator, a bug in one query can't leak another tenant's data, so that going multi-tenant is
  a configuration change, not a rewrite (D-002).

**Behavior.**
- Methods, library, tokens and storage exactly as 02-architecture §4.2: passkeys primary (iOS/Android/web), email
  magic link fallback and desktop, OAuth Google + Apple (Microsoft later);
  `@simplewebauthn/server` + own session module (SPIKE-03). Desktop signs in with the emailed code in M0, and via the
  system browser + PKCE + deep link `dawwen://auth/callback` for OAuth in M1. Passkey RP ID, universal/app links and OAuth redirect URIs use the production domain
  **`dawwen.toctive.com`** (D-014); `dawwen.medisync-solutions.com` only redirects and never serves auth. The Google
  OAuth client stays in **testing mode** with the owner as the only test user; Google verification starts before
  SaaS (D-068). Apple sign-in uses the Toctive organization's Apple Developer account (D-015).
- **Two separate 10-min RS256 JWTs (02 §3.3, §4.2).** The **API access token** has `aud=api` only (`sub`,
  `tenant_id`, `device_id`); the API rejects any token whose `aud` is not exactly `api`. A **PowerSync token**
  with `aud=powersync` only (`sub` = user id, `tenant_id`, `device_id`, no API scope) is issued by
  `GET /v1/sync/token` and is accepted only by PowerSync. A token leaked from the third-party-licensed PowerSync
  service therefore cannot call any API route, and an API token cannot open a sync stream. JWKS at
  `/.well-known/jwks.json`, signing keys rotated quarterly with overlap. Refresh: opaque, 60-day sliding, rotated on
  use, reuse → revoke the device's session family and answer `401 E_SESSION_REVOKED` with **`wipe: false`**: the device
  must sign in again but keeps its local database, queue and audio (see *Revoke = remote wipe* below).
- **Offline-tolerant sessions.** Local data stays readable and writable when tokens expire or the device is
  offline; uploads and sync pause; on reconnect the app refreshes silently. Only an explicit sign-out or an
  owner-initiated wipe (*Revoke = remote wipe* below) ends local access, and sign-out with pending uploads requires
  confirmation (F1.2). The app never wipes local data because a refresh failed, a refresh token was reused
  (`wipe: false`) or the network was down.
- **Magic link and code rules.** Production mail is sent through **Resend** (D-020) with the API key in the Coolify
  environment; dev and CI use a local mail catcher. A link and its 6-digit code share one `auth_verifications` row:
  TTL **15 min**, single use, code stored only as a hash (like the link token) and compared in constant time; **5
  wrong codes consume the row** whatever the source IP; at most one active row per email (a new request invalidates
  the previous one); a per-email limit of 10 failed verifications per hour applies independently of IP.
  **Code-guessing ceiling.** Hourly limits alone allow ~87,600 guesses a year against a 10^6 code space (≈ 8 %
  takeover chance per year for an attacker who knows the owner's email), so: (1) **daily cap** — after **20 failed
  code verifications per email in a rolling 24 h**, code entry for that email is locked for 24 h (the emailed
  **link** keeps working, because it carries a 256-bit token); the locked response is identical to a wrong code (no
  oracle). (2) **Request binding** — the request sets an HttpOnly, `SameSite=Strict` pre-auth nonce cookie (native
  apps and desktop keep the nonce in memory for the sign-in screen); `auth_verifications` stores its hash, and a code
  is accepted only together with the matching nonce, so a code can only be typed on the browser/device that asked for
  it (the link is bound only through the landing-page nonce below, when opened on the requesting device). (3) **Alerts** — the lock, and bursts of magic-link requests (≥ 5 per email in 1 h, the
  request limit) raise `security_events` (`auth.magic_link_verify_failed`, `rate_limit.exceeded`) and an owner alert by
  email and push (F0.8), content-free ("حد بيحاول يدخل حسابك بكود — الكود اتقفل 24 ساعة").
- **Non-consuming landing (mail scanners, prefetch).** Corporate and consumer mail scanners (Outlook Safe Links, Gmail
  and antivirus prefetch) issue a GET before the owner clicks, so a link that signs in or burns its token on GET would
  expire or sign the scanner in. The emailed URL (`https://dawwen.toctive.com/auth/verify#t=<token>`, a universal link
  on mobile; the token sits in the fragment so it is not sent to the server or logged; `Referrer-Policy: no-referrer`,
  `Cache-Control: no-store`) opens a **landing page or app screen that makes no state change on GET**. Sign-in completes
  only with `POST /v1/auth/magic-link/verify` after an explicit tap on «تسجيل الدخول», and the `auth_verifications`
  row is consumed only by that POST. When the link is opened on the device that requested it, the POST also carries
  the request nonce and a mismatching nonce is refused (login-fixation guard); opened elsewhere it works without the
  nonce, with the "was this you?" mail. The 6-digit code stays the fallback.
- **Step-up and new-device tripwire (02 §4.2; `T0.4-17`).** Security-sensitive changes need a fresh proof of presence
  (≤ 5 min): Level 1 (passkey/biometric, or an email code on web/desktop) for all covered actions, Level 2 (no email
  code: passkey, device-bound biometric or push-approve with number match on another `full` device) for the highest-risk
  ones and, when the account has a passkey or a second `full` device, for account-scope export download, account
  deletion and `security_prefs`; each covered change writes `security_events` and sends an out-of-band notice; a
  sign-in on a new device by an email-only method pushes a "not you? revoke" alert to every existing `full` device.
- **New-device restriction (D-109).** A device signed in by **email magic link or code alone** (no passkey assertion,
  no push-approve from another `full` device) is registered as `restricted` for **24 h** or until it completes a
  passkey assertion or an approval from an existing `full` device, whichever comes first (`devices.restricted_until`,
  02 §2.2). While restricted it can capture, sync and read, but the server refuses (`403
  E_DEVICE_RESTRICTED`, a distinct code from step-up) **account export, account deletion and WhatsApp credential
  changes** (Cloud API token, bridge pairing); the app shows what is locked and a one-tap "approve from another device /
  use passkey" action. The owner's first-ever device (bootstrap) and a device that signs in with a passkey are never
  restricted. A security setting (`security_prefs.new_device_strong_factor`, default off) removes the 24 h path:
  new devices stay restricted until a passkey or approval. Restriction expiry and every refusal are written to
  `security_events`.
- **OAuth account linking.** An OAuth identity is linked to an existing user only (a) from an already
  authenticated session ("ربط حساب جوجل"), or (b) at sign-in when the provider asserts `email_verified=true` for the
  user's verified email. No user is ever auto-created by OAuth while the sign-up mode is `closed`.
- **Sign-up gate.** `DAWWEN_SIGNUP_MODE=closed|invite|open` (default `closed`). The owner's tenant is created by a
  CLI (`pnpm dawwen admin:bootstrap --email … --locale ar --timezone Africa/Cairo`; no address-gender flag: the owner answers that in the app, D-101); `invite` and `open` exist for
  SaaS-later and are covered by tests but disabled in prod.
- **Tenancy.** Tables per 02-architecture §2.2; tenant-scoped identity (ADR-06); reserved system tenant for
  pre-resolution magic links. `withTenant(tenantId, fn)` sets `app.tenant_id`/`app.user_id` with `SET LOCAL`; app
  role `dawwen_app` is `NOBYPASSRLS`; the Drizzle schema declares the RLS policies and composite FKs; `db:lint` fails CI
  for any table missing `tenant_id`, RLS, or tenant-composite FKs. Workers reject jobs without `tenant_id`.
- **Associated domains.** Passkeys and universal/app links need `apple-app-site-association` and `assetlinks.json`
  under `https://dawwen.toctive.com/.well-known/` (D-014), served by the in-stack `web` container behind the Coolify
  proxy (F0.6) with `Content-Type: application/json` and no redirect.
- **Devices.** Each login registers/updates a `devices` row (platform, app_version, locale, push token later). The
  Devices screen lists them with last-seen time in Cairo time; an **owner revoke** ends the session family,
  sets `devices.disabled_at`, disables push and marks the device's next response `wipe: true`.
- **Revoke = remote wipe, and only then.** `401 E_SESSION_REVOKED` carries an explicit server-set flag `wipe`, which
  is `true` **only** for (a) an owner revoke of that device from the Devices screen, (b) sign out everywhere / device
  compromise (02 §4.2) and (c) account deletion (F0.10). The client then deletes the local database, its SQLCipher
  key, local audio and drafts, the widget/app-group snapshot and any paired watch/share capture credential, and shows
  "الجهاز ده اتفصل من حسابك". Pending uploads are **not** offered for export on these wipes (the revoker may be the
  owner reporting theft); they are offered only on a normal sign-out or an expired session (F1.2). **Refresh-token
  reuse is not a wipe:** it revokes the session family and returns `E_SESSION_REVOKED` with `wipe: false`;
  `devices.disabled_at` stays unset and push stays on. The client keeps its local database, SQLCipher key, queue, audio
  and drafts, shows "لازم تسجّل دخول تاني — ملفاتك محفوظة" and uploads every pending capture and command after
  re-sign-in (F1.2). A benign reuse (the server rotated, the response was lost, the app was killed, the retry came
  after the 30 s grace) is indistinguishable from theft, so it forces re-authentication but must never destroy
  un-uploaded captures (principle 2); it raises an immediate `auth.refresh_reuse_revoked` alert (06-quality §8.3), so a
  real theft is still noticed. If the owner signs in as a different account on that device, the F1.2 sign-out guard
  (upload or export first) applies before anything is wiped. `/v1/sync/token` refuses a device with `disabled_at` set,
  so PowerSync stops streaming within one access-token lifetime (≤ 10 min): the service closes an open stream when its
  token expires, and has no command to close it earlier (SPIKE-02).
- **App lock (on by default, D-045).** Biometric/device-passcode lock, **on by default**, triggered after **5 min**
  in the background (choices: immediately / 1 / 5 / 15 min / off). Capture without unlocking stays possible (record
  button overlay, capture shortcuts, widgets, watch, share, hotkey, car mode) and shows no data: no Inbox, no titles,
  no agent replies until unlock. Web has no app lock (no OS biometric API); it relies on the session and the
  browser profile, stated on the privacy page. **Where the setting lives:** the synced default is
  `user_settings.security_prefs.app_lock` / `app_lock_after_min` (02 §2.14.2; D-045 defaults `true` / 5); a device may
  override the timeout in a device-local preference ("على الجهاز ده بس"), because a desk-bound desktop and a phone
  legitimately differ. Effective value = device override ?? synced default; turning the lock **off** on one device is
  always device-local and never propagates.
- Rate limits: magic-link requests 5/hour per email and 20/hour per IP; verify endpoints 10/min per IP; failed code
  verifications 10/hour and 20/24 h per email (code-guessing ceiling above).
- **Probe machine credential (`T0.4-16`, M0; normative text 06-quality §2.7.1).** CI's post-deploy smoke, the
  rollback drill and the in-worker latency probes authenticate as the synthetic tenant (`T0.4-14`) with an opaque
  hashed token on a `devices` row with `scope='probe'`, bound to the synthetic tenant and user; route allow-list
  (health, sync-token issuance, capture create/upload/status, agent turn for `T0.8-17`), 90-day rotation, stored only
  as a GitHub `production`/`staging` environment secret and in Coolify's env; issue/use/rotate write
  `security_events`; refused for any `synthetic=false` tenant. Never a static API key, test login or auth bypass.
- Emails (magic link) are bilingual by user locale; the link opens the app (universal link) or the web landing screen
  above, and never signs in by itself.

**Data.** `tenants` (incl. `synthetic`, `T0.4-14`; 06-quality §2.2 and 01 glossary
rely on it), `users`, `auth_sessions`, `auth_passkeys`, `auth_identities`, `auth_verifications` (with
`code_hash`, `attempts`, `consumed_at`, `request_nonce_hash` for the code rules above; 02 §2.2), a per-email code-lock counter (rate-limiter state, 24 h window), `devices` (`disabled_at`;
`scope='probe'` for the synthetic-tenant machine credential, `T0.4-16`, 06-quality §2.7.1), `user_settings.security_prefs` (`app_lock`, `app_lock_after_min`: synced defaults, 02 §2.14.2)
plus a device-local override of the timeout/off switch (not synced), `idempotency_keys`, `tenant_secrets`
(02-architecture §2.2).

**AI.** None.

**Edge cases.**
- Magic link opened on a different device than requested: allowed, signs in that device after the explicit tap (with
  a "was this you?" email to the requesting address when devices differ in platform).
- Clock skew on devices: JWT validation uses server time; client never decides expiry from its own clock alone.
- Two refreshes racing from the same device after resume (app + background task): rotation allows a 30 s grace for
  the immediately previous token before treating it as reuse. A reuse outside the grace (lost response, killed
  app, late retry) revokes the session family with `wipe: false`; the owner signs in again and the queue uploads.
- Passkey unavailable (old Android, no screen lock): fall back to magic link automatically.
- Owner changes email: `email_change` verification to both old and new addresses.
- Egyptian mobile carriers sometimes block/slow some email links: magic-link email must also show a 6-digit code
  entry option (same `auth_verifications` row).

**Acceptance criteria.**
1. (M0) Given a signed-in device that has been offline for 10 days, when it comes online, then it refreshes and syncs
   without showing a login screen and no local data was lost.
2. (M0) Given a refresh token is used twice outside the grace window, then all sessions of that device are revoked and
   the next request returns 401 `E_SESSION_REVOKED` with `wipe: false`, `devices.disabled_at` stays unset and an
   `auth.refresh_reuse_revoked` alert is raised.
3. (M0) Given a request authenticated as tenant A referencing an item id of tenant B, when any route or agent tool is
   called, then the response is 404 (cross-tenant fuzz suite).
4. (M0) Given a new table without an RLS policy, when CI runs `db:lint`, then it fails.
5. (M0) Given `DAWWEN_SIGNUP_MODE=closed`, when an unknown email requests a magic link, then no email is sent and the
   response is indistinguishable from success (no account enumeration).
6. (M1) Given the owner revokes a device in the Devices screen, when that device next contacts the API (401
   `E_SESSION_REVOKED`, `wipe: true`), then it is signed out, its push token is disabled, and its local database, audio
   files, drafts and widget snapshot are gone within that one request cycle; `/v1/sync/token` refuses it (PowerSync
   stops streaming ≤ 10 min).
7. (M0) Given a magic-link row, when 5 wrong codes are submitted from 5 different IPs, then the row is consumed and the
   correct code no longer works; a code older than 15 min is refused. Given 20 failed code verifications for one
   email within 24 h (spread over new rows, under the hourly limits), then the next correct code is refused with the
   same response as a wrong one for 24 h while that row's link still signs in, a `security_events` row is written
   and the owner gets one email and one push alert. Given a correct code submitted without the request's nonce
   (another browser or device), then it is refused. Given 5 magic-link requests for the owner's email within 1 h,
   then one burst alert is delivered.
8. (M1) Given the signup mode is `closed` and a Google sign-in for an unknown email, then no user is created; given a
   Google identity whose `email_verified=false` matches the owner's email, then it is not linked.
9. (M1) Given a fresh install on iOS or Android, when the app has been in the background for 5 min, then reopening it
   asks for biometrics/passcode, while the record button overlay and capture shortcuts still record without unlocking
   and show no data (D-045).
10. (M0) Given a valid PowerSync token (`aud=powersync`), when it is sent to any `/v1/*` route, then the response is
    401; given a valid API token (`aud=api`), when it is presented to PowerSync, then PowerSync refuses it; given
    `GET /v1/sync/token`, then the issued token's `aud` is exactly `powersync` and carries no API scope (02 §4.2).
11. (M0) Given a device with 3 captures not yet uploaded whose refresh response was lost (the server rotated, the app
    was killed, the retry came after the 30 s grace), when the retry is answered `E_SESSION_REVOKED` with
    `wipe: false`, then the local database, SQLCipher key, queue and audio are untouched, the app shows the re-sign-in
    screen with the "files are saved" notice, and after re-sign-in as the same user all 3 captures upload and process;
    given the same device signing in as another account, then the F1.2 sign-out guard appears before anything is
    wiped. `wipe` is read only from the server flag (static check), and owner revoke, sign out everywhere and account
    deletion are the only server paths that set it `true`.
12. (M0) Given a magic-link email, when a scanner issues a bare GET to the link any number of times, then the
    `auth_verifications` row is unconsumed and no session exists; given the owner's tap on «تسجيل الدخول» (POST), then
    exactly one session is created and a second POST fails; given the link opened on the requesting device, then the
    POST carries the nonce and a mismatching nonce is refused.
13. (M0) Given a covered action (02 §4.2 list), when it is requested without a step-up proof from the last 5 minutes,
    then it returns `403 E_STEP_UP_REQUIRED`; given a Level 2 action (e.g. enabling the WhatsApp bridge) with only an
    email code, then it is refused; given a passkey assertion or a push-approve with the right number on another `full`
    device, then it succeeds, `auth.step_up_verified` is written and the out-of-band notice is sent.
14. (M1) Given a device that signed in with an email magic link only, when it requests an account export download,
    account deletion or a WhatsApp credential change within 24 h, then it is refused with `E_DEVICE_RESTRICTED` while
    capture and sync work; given a passkey assertion or an approval from another `full` device, or the 24 h elapsing,
    then the same calls pass their normal step-up checks; given `security_prefs.new_device_strong_factor=true`, then
    the restriction does not expire by time; given a device that signed in with a passkey, then it is never restricted
    (D-109).

**Tests.** Unit: token issuing/validation, rotation/reuse logic with fake clock, rate limiter. Integration: RLS
tests per table with two tenants on Testcontainers, cross-tenant fuzz across all routes.
E2E: Playwright magic-link sign-in (mail catcher), passkey with virtual authenticator (Chromium CDP), Maestro sign-in
on iOS/Android; manual desktop deep-link check on 3 OSes. Eval: none.

**Dependencies.** F0.1, F0.3, F0.6 (Postgres, Coolify proxy, `web` container, domain per D-014). Resend (D-020)
for production magic links, after SPIKE-14 (`T0.4-15`, M0), which also checks whether `toctive.com` is on Cloudflare
DNS (already confirmed on 2026-12-18, D-092; the spike re-checks the `in.` subdomain routing, not the zone).

**Milestone.** M0 (OAuth, devices screen and app lock M1).

**Open questions.** None. Email provider decided by D-020, domain by D-014, app-lock default by D-045, new-device
restriction by D-109.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.4-01 | Run SPIKE-03 (Better Auth with tenant-scoped users, passkeys iOS/Android/web, magic link, OAuth system browser + Tauri deep link); go/no-go note | M | T0.1-04 | M0 |
| T0.4-02 | Drizzle schema + migrations for tenancy/identity tables, `user_settings` (incl. `theme`; `week_start` is in `time_prefs`), `devices.form_factor` (`phone`/`tablet`/`desktop`/`web`, D-100) and `devices.restricted_until` (D-109), `workspaces.work_days smallint[] NULL` and `workspaces.work_hours jsonb NULL` (per-workspace work-week override, D-097), system tenant row | M | T0.1-04, T0.1-13 | M0 |
| T0.4-03 | RLS foundation: roles, policy/composite-FK migration helper, `withTenant()`, `db:lint`; SPIKE-13 (RLS performance with Drizzle) run inside this task | M | T0.4-02 | M0 |
| T0.4-04 | Auth API: magic link + 6-digit code (15 min TTL, single use, hashed code, 5-attempt consume, per-email failure limits 10/h and 20/24 h with a 24 h code lock that leaves the link working, request-nonce binding of code entry, lock and request-burst `security_events` + owner alert, one active row), non-consuming magic-link landing with the explicit-tap `POST /v1/auth/magic-link/verify` and nonce binding on the requesting device (bare GET leaves the row unconsumed, AC 12), production transport via Resend (D-020; mail catcher in dev/CI), JWT RS256 + JWKS + key rotation, refresh rotation with reuse detection (session family revoked, `E_SESSION_REVOKED` with `wipe:false`, no `disabled_at`, AC 2) and grace, logout, device registration | L | T0.4-01, T0.4-03, T0.4-15 | M0 |
| T0.4-05 | Passkeys register/authenticate with RP ID `dawwen.toctive.com` (D-014); AASA + `assetlinks.json` served by the `web` container | M | T0.4-04, T0.6-03 | M0 |
| T0.4-06 | OAuth Google (client in testing mode, owner as test user, D-068) + Apple (Toctive account, D-015), linking rules (authenticated session or `email_verified`), desktop system-browser PKCE flow and `dawwen://auth/callback` handling in Tauri | M | T0.4-04 | M1 |
| T0.4-07 | Owner bootstrap CLI (`--email`, `--locale`, `--timezone`; no address-gender flag, D-101) and `DAWWEN_SIGNUP_MODE` gate (closed/invite/open) without account enumeration | S | T0.4-04 | M0 |
| T0.4-08 | Client auth (mobile/web/desktop): sign-in screens ar/en, token storage (secure-store, HttpOnly cookie, OS keychain on desktop (verify plugin)), offline-tolerant auth state machine (a `wipe:false` `E_SESSION_REVOKED` goes to re-sign-in with local data, queue and audio intact; the wipe itself is `T0.4-09`) | L | T0.4-04, T0.2-06 | M0 |
| T0.4-09 | Devices screen: list, current-device badge, revoke; owner-revoke propagation (`disabled_at`, sync-token refusal) and client remote wipe only when `E_SESSION_REVOKED` carries `wipe:true` (owner revoke, sign out everywhere, account deletion: DB, SQLCipher key, audio, drafts, widget snapshot, capture credentials); `wipe:false` (refresh reuse) wipes nothing and routes to re-sign-in with the queue intact; tests: reuse causes no wipe and pending captures upload after re-sign-in (AC 11) | M | T0.4-08 | M1 |
| T0.4-10 | Envelope encryption service for `tenant_secrets` (per-row DEK, `DAWWEN_MASTER_KEY`, `key_version` rotation command) | M | T0.4-03 | M0 |
| T0.4-11 | Security test suites: RLS per table, cross-tenant route fuzz harness (extended by every later feature), auth rate limits incl. the 20/24 h code lock, nonce-less code refusal and burst alert (AC 7), refresh reuse (AC 2: `wipe:false`, no `disabled_at`; reuse then re-sign-in uploads the pending captures with no wipe, AC 11), bare-GET magic link leaves the row unconsumed (AC 12), step-up Level 1 and Level 2 (an email code is refused on every Level 2 route, push-approve number match, 5-min expiry, Level 2 for account-scope export download, account deletion and `security_prefs` when a passkey or second `full` device exists, new-device tripwire push; 02 §4.2, AC 13), audience separation (AC 10: `aud=powersync` on every `/v1/*` route → 401, `aud=api` refused by PowerSync), `E_DEVICE_RESTRICTED` gate tests (02's change table assigns them here; the full restriction flow, release paths and AC 14 stay with `T0.4-18`) | M | T0.4-04, T0.4-17 | M0 |
| T0.4-12 | App lock on by default (D-045): biometrics/passcode after 5 min in background (setting), on iOS/Android/desktop; capture surfaces record without unlock and show no data | M | T0.4-08 | M1 |
| T0.4-13 | Docs: `docs/auth.md` (architecture, tokens, RLS rules for new tables) + owner bootstrap runbook | S | T0.4-07 | M0 |
| T0.4-14 | Synthetic tenant: `tenants.synthetic` column (02 §2.2), seed/demo synthetic tenant, usage/cost/budget queries exclude synthetic tenants, `fixtures:record` guard reads the flag (06-quality §2.2) | S | T0.4-02 | M0 |
| T0.4-15 | Run SPIKE-14 (02 §10.1, D-020): Resend sending domain on `dawwen.toctive.com` (SPF/DKIM/DMARC records, deliverability of an Arabic magic-link mail to Gmail/Outlook), Cloudflare routing for `in.dawwen.toctive.com` (the `toctive.com` zone is already on Cloudflare DNS, D-092; subdomain catch-all/subaddressing, Email Worker raw-MIME access, size limit, exposed SPF/DKIM/DMARC verdicts, `setReject` semantics (understood to be permanent) and the encrypted R2 buffer + cron retry that keeps mail from bouncing while the webhook is down, 02 §4.4) (verify each); note in `research/` | M | — | M0 |
| T0.4-16 | Probe machine credential (06-quality §2.7.1; was proposed in 04 as "T0.4-15", renumbered because `T0.4-15` is SPIKE-14): `devices.scope='probe'` (02 §2.2) opaque hashed token bound to the synthetic tenant and user, route allow-list (health, sync token, capture create/upload/status, agent turn), 90-day rotation, GitHub environment secret + Coolify env, `security_events` on issue/use/rotate; refusal test for any `synthetic=false` tenant; joins the cross-tenant fuzz suite | S | T0.4-02, T0.4-04, T0.4-14 | M0 |
| T0.4-17 | Step-up re-authentication middleware (02 §4.2): `stepUp: true` flag in the command registry and on settings routes, Level 1 (passkey/biometric; email code on web/desktop) and Level 2 (no email code: passkey, device-bound biometric or push-approve with number match on another `full` device; Level 2 for account-scope export download, account deletion and `security_prefs` when a passkey or second `full` device exists), 5-min freshness, `403 E_STEP_UP_REQUIRED`, out-of-band notice (Resend email + push through the notification interface, push delivery arrives with F4.3), `auth.step_up_*` and `auth.new_device_sign_in` `security_events`, new-device tripwire with one-tap revoke | M | T0.4-04, T0.5-03 | M0 |
| T0.4-18 | New-device restriction (D-109): `devices.restricted_until` (02 §2.2), `E_DEVICE_RESTRICTED` gate on account export download, account deletion and WhatsApp credential routes, release on passkey/approval or after 24 h, `security_prefs.new_device_strong_factor` setting, locked-state UI with the one-tap approve action, `security_events`, tests for AC 14 | M | T0.4-17, T0.4-09 | M1 |
| T0.4-19 | Account recovery after a lost passkey (owner decision 2026-12-24, from T0.4-05): removing a passkey stays Level 2, so a web-only user whose only passkey is lost can neither remove it nor pass Level 2. Add a recovery path that a stolen mailbox alone cannot use: approval from a second full device, or a delayed email-based reset (waiting period, owner alerts on every channel, cancel link, `security_events`) that ends with the lost passkeys removed and a new one registered; tests for both paths and for a recovery cancelled from the alert | M | T0.4-05, T0.4-17, T0.8-05 | M1 |

---

## F0.5 Local-first sync

**Goal.** Every read and write works offline on iOS, Android, web and desktop, and converges deterministically with
Postgres through PowerSync Open Edition (ADR-03, D-021), with every client write uploaded as a `core` command that
the server re-executes (ADR-15, D-072).

**User stories.**
- As the owner in a basement parking garage with no signal, I complete tasks and edit notes, and they sync later
  without conflicts or lost edits, so that the app is never "waiting for network".
- As the owner, I see whether everything is synced, and I can recover something I deleted by mistake, so that I
  trust the app with my work.

**Behavior.**
- Shape, write path and the **14 rules** are 02-architecture §3.3–§3.4 (ADR-15, D-072: clients upload commands, not
  row CRUD); this feature implements them.
- **Commands.** All client writes go through `core` commands executed against a `Repo` (PowerSync SQLite on clients,
  Drizzle on the server; ADR-02). On the client a command applies its optimistic row changes **and** inserts one row
  into the upload-only table `client_commands(id, name, args, client_seq, issued_at, device_id)` in the same local
  transaction. For offline undo the client keeps its own copy of what it changed in the local-only
  `local_action_log`; it never writes `action_groups`/`action_log` (rule 13). Clock and id generator (UUIDv7) are
  injected; every entity a command creates gets its client-generated id, so later commands can reference it.
- **Command registry = allow-list.** Commands live in `core` with a zod args schema, the tables/columns they may
  touch and a `clientCallable` flag. Server-owned columns (02 §2.13, e.g. `captures.upload_state`,
  `captures.processing_state`) are never settable from args. Natural-key tables declare their merge policy in
  `packages/db/src/registry.ts` (`deterministic_id` / `upsert_remap` / `reject`, rule 11).
- **Command compatibility (02 §3.4 rule 15, ADR-19; `T0.5-25`).** A device may upload commands queued by an old
  build days after the server moved on, so every uploaded command carries `name`, `v` and the client `build_id`
  (`client_commands`, recorded in `sync_commands`). Command args change additively only; a breaking change bumps `v`
  with an `upcast(args_v_n) → args_v_n+1` and the server keeps each `v` published in the last 3 store releases and ≥ 90
  days. The server holds `MIN_CLIENT_BUILD_{IOS,ANDROID,WEB,DESKTOP}` and answers a batch from an older build
  `426 E_CLIENT_TOO_OLD` **before any command executes** (as it does the sync-token response); the shells show a
  capture-safe "update required" banner (recording and local edits keep working). A command rejected with
  `E_CLIENT_TOO_OLD`, `E_UNKNOWN_COMMAND` or `E_INVALID_ARGS` is never dropped: the client moves it to the local-only
  `local_rejected_commands` ("N تعديلات مستنية تحديث"), raises `sync_rejected`, and replays it through the upcast
  path after the next update (changed `build_id`). A command the server never saw (`E_CLIENT_TOO_OLD`, and the later
  commands held behind it) is kept until it is replayed, under its original id so that rule 10 stops a second run; a
  refusal the server recorded (`E_UNKNOWN_COMMAND`, `E_INVALID_ARGS` and its cascade) is kept 30 days. The CI diff of
  the command schemas is `T0.7-31`.
- **Offline-write inventory (02 §3.4.1; `T0.5-03`, `T0.5-17`).** A command is `clientCallable` only if listed in
  `packages/core/commands/offline-inventory.ts` (name, `v`, first milestone, owning task); CI fails if a
  `clientCallable` command is not listed, a listed name does not exist, or its milestone differs from its owning
  task's. The default is online-only.
- **Codegen.** The table registry says what syncs (stream, window, §2.13); `pnpm sync:config`
  (`tools/scripts/sync-config.ts`) generates the synced tables of the client and the sync-stream config from it. The
  upload-only `client_commands` and the local-only tables are written by hand next to them, checked against the types of
  `core`. The publication, its policies and rights follow from the registry at every migration. CI fails on drift; a
  synced table without a stream entry or registry entry cannot exist.
- **Command executor** (`POST /v1/sync/upload`, `sync/server/apply.ts`): the connector sends only the
  `client_commands` op of each local transaction (batches ≤ 50, in `client_seq` order) and discards the row ops,
  which were the optimistic local effect. The server runs the batch in one transaction inside `withTenant`, each
  command in its own **savepoint**: it checks `clientCallable` and the args schema, re-executes the same `core`
  command against Postgres, runs invariants on current state, applies `item_field_locks` (rule 6) and writes
  `action_groups`/`action_log` itself (`source='ui'`, user and device from the session). Each command gets a
  `sync_commands` outcome — `applied`, `reconciled` or `rejected` with an `error_code` — plus an `id_remap` for
  `upsert_remap` merges; later commands in the batch are rewritten through the remap. A command that references an
  id created by a rejected command is rejected with `E_DEPENDENCY_REJECTED` (rule 14). Replay of a command id returns
  the stored outcome (rule 10). Outcomes sync down; the client rewrites pending commands and local references from
  `id_remap` and rolls back optimistic state of rejected commands.
- **Local-only tables** (never synced): `local_uploads` (F1.2), `local_drafts` (F1.3), `local_action_log`, UI
  state. Implemented with PowerSync local-only tables (verify) or a separate SQLite file.
- **Sync status UX.** A small status indicator: synced ✓ / syncing / offline (with count of pending changes) /
  error. Tapping opens details: last successful sync (Cairo time), pending ops, pending uploads (F1.2), "sync now".
  Never blocks interaction. A `sync_rejected` notification is raised only if user-visible data was lost (rule 4) or a command waits for an update (rule 15).
- **Recently deleted.** Soft-deleted items/projects/people **and captures** within 30 days are listed and
  restorable (restore is a `core` command, undoable); `retention.purge` hard-deletes after 30 days and writes an
  `item_purge` row to the erasure ledger (F0.10). A deleted capture (F1.1 "احذف التسجيل", `capture.delete`,
  02 §3.4, with `captures.deleted_at`, 02 §2.5) keeps its audio (local file and server object) until that purge;
  `capture.restore` brings it back and re-enqueues processing from the first unfinished stage (F1.1 AC 11).
- **Delete forever (from M1, `T0.5-19`).** Every row in Recently deleted (items, projects, people, captures) has
  «امسح نهائياً / Delete forever» (single row and "فضّي الكل"), and capture detail has «امسح الصوت دلوقتي»
  (audio-only purge, F1.1 `T1.1-13`): the transcript, items and attachments stay, `captures.audio_deleted_at` is set
  and the UI says "الصوت اتمسح". Both run the existing `retention.purge` path **immediately** (not at day 30): the
  local file on every device (via the synced `audio_deleted_at`), the server object with **all versions**, and the
  B2 object-replica copy through the version-aware purge helper (`T0.6-06`) in the same job (if B2 is unreachable,
  the next nightly replica run removes it, ≤ 24 h, verify). A capture purge also purges its transcript, attachments
  and the items soft-deleted in the same action group, after a confirmation that lists the counts. Each purge
  writes its `ops.erasure_log` row (F0.10, reason `owner_request`). Confirmation copy states the lag honestly:
  "الصوت هيتمسح من السيرفر دلوقتي. نسخة الباك أب (Backblaze) بتتمسح خلال ٢٤ ساعة، وباك أب قاعدة البيانات بيفضل لحد ٦
  شهور لكن مبيرجعش حاجة اتمسحت (سجل المسح بيتطبّق بعد أي استرجاع)" (ar) and the English equivalent. Not undoable.
- **On-device protection.** SQLCipher on iOS/Android if SPIKE-01 confirms PowerSync support (verify); key in
  `expo-secure-store`. Desktop (shipped from M0 per D-013): SQLCipher with the key in the OS keychain (`T0.5-16`,
  verify Tauri + PowerSync support in SPIKE-01). Web: OPFS (not encrypted; stated in privacy docs);
  `navigator.storage.persist()` requested. If SQLCipher proves infeasible on Tauri desktop early (SPIKE-01 desktop leg), desktop relies on OS full-disk encryption
  (FileVault/BitLocker/LUKS), disclosed in Settings → Privacy, and app-level encryption is revisited later (D-094).
  Together with the app lock on by default (D-045) this protects a lost device; a revoked device wipes itself (F0.4).
- **Multi-workspace.** Streams are per user (all workspaces); workspace filtering is a local query concern, so
  switching business is instant and offline.
- **Web specifics.** Multiple tabs share one database via PowerSync's web worker setup (verify); Safari may evict
  script-written storage after 7 days without interaction for non-installed sites (verify current ITP rule) → the
  web app warns Safari users and recommends installing as an app or using desktop.
- **Fallback (conditional, 02 §3.3).** `sync/client` exposes only `useQuery`, `db.write(command)`, `status$`. If
  SPIKE-01's web or Tauri leg is a no-go, web and desktop keep the same `Repo`, `client_commands` outbox and local
  tables on a wa-sqlite `SqlDriver` and replace only the replication half with a checkpointed `GET /v1/sync/pull`
  endpoint generated from the registry (`T0.5-23` + `T0.5-24`, L + L, started only on that no-go; Electric + TanStack DB
  is rejected because it would be a third `Repo`). The SPIKE-01 web/Tauri verdict and SPIKE-02 cases 1-3 are due
  **before `T0.5-06` and `T0.5-07` start** (both depend on `T0.5-01`); a no-go on native PowerSync reopens ADR-03.

**Data.** All tables listed as synced in 02-architecture §2.13; upload-only `client_commands`; `sync_commands`
(outcomes, `id_remap`, `offline_delay_ms`; synced down to the issuing device); `action_groups`, `action_log`
(server-written only; last 7 days synced down read-only); local-only `local_action_log`; `item_field_locks`;
`packages/db/src/registry.ts` (sync scope, merge policy, RLS variant, retention per table, `T0.5-17`). Server-side
publication `powersync`, storage DB `powersync_storage`.

**AI.** None.

**Edge cases.**
- Same item edited on phone (title) and desktop (priority) offline: both changes survive (field-level LWW).
- Same field edited on both: server arrival order wins; the loser's value stays in the server's
  `action_log.before` and is recoverable from item history.
- Client creates tag "مورّدين" offline on two devices: the second `tags.create` meets the natural key, the server
  keeps the first row and returns `id_remap`; the second device rewrites its local references (rule 11).
- A command uploaded with args setting a server-owned column (old or tampered client): rejected as a whole with
  `E_SERVER_OWNED`, nothing written; the authoritative row flows back.
- Delete on one device vs edit on another: delete wins; item restorable from Recently deleted with the edit.
- Client app version older than the server schema (store review lag): additive migrations only within a release
  window (F0.7); unknown columns are ignored by old clients; removed columns go through expand/contract.
- Initial sync of ~50k rows on a mid-range Android over 3G: progressive (workspaces and today first, via stream
  priorities (verify)); target < 60 s measured in SPIKE-01.
- Device clock wrong by hours (common after battery drain): ordering uses server arrival; `recorded_at` from the
  client is kept as provenance only.
- PowerSync storage lost: clients re-sync from Postgres (SPIKE-02); no data loss because Postgres is
  the source of truth and pending client ops are still in the client queue.

**Acceptance criteria.**
1. (M0) Given two clients offline, when client A edits `title` and client B edits `priority` of the same item and both
   reconnect, then the server row has both changes and both clients converge within 10 s.
2. (M0) Given a client uploads a command `captures.setProcessingState` (not `clientCallable`), or a `clientCallable`
   command whose args set the server-owned `captures.processing_state`, then the command is `rejected`
   (`E_NOT_CLIENT_CALLABLE` / `E_SERVER_OWNED`), nothing is written, the outcome is in `sync_commands` and the
   client's optimistic value is replaced by the server's.
3. (M0) Given a batch of 5 commands where the 2nd violates a goal-level invariant and the 4th updates the entity the 2nd
   created, then the 2nd is rolled back to its savepoint (`rejected`), the 4th is `rejected` with
   `E_DEPENDENCY_REJECTED`, the 1st, 3rd and 5th commit, and the UI groups the cascade under the root rejection.
4. (M0) Given the same upload batch is replayed after a simulated crash between commit and ack, then every command id
   returns its stored `sync_commands` outcome and no duplicate rows or double effects exist.
5. (M0) Given a second tenant's rows exist, when the first user's device syncs, then none appear in its local DB (CI).
6. (M0) Given a table is added to the registry with `sync` but codegen was not run, when CI runs, then the drift check
   fails.
7. (M1) Given an item deleted 29 days ago, when the user restores it from Recently deleted, then it returns with its
   tags, people and links, and the restore is undoable.
8. (M0) Given two offline devices each create tag "مورّدين" in the same workspace and then tag an item with it, when
   both sync, then one tag row exists, the second device's command outcome carries `id_remap`, and both items reference
   the surviving tag.
9. (M0) Given a client, then no code path inserts into `action_groups`/`action_log` locally (static check + test), and
   every server `action_groups` row for an uploaded command has `source='ui'` and the session's user and device.
10. (M1) Given a capture deleted 1 day ago, when the owner taps «امسح نهائياً» and confirms, then within 60 s the
    capture, transcript, attachments and same-group items are gone from the server and every synced device, the
    audio object and all its versions are gone from the object store, an `ops.erasure_log` row with reason
    `owner_request` exists, and the confirmation text stated the B2 backup lag; the action is not undoable.
11. (M1) Given a live capture with a transcript, when the owner taps «امسح الصوت دلوقتي» in capture detail, then the
    audio is deleted on all devices and on the server (all versions) at once, `captures.audio_deleted_at` is set,
    the transcript and items remain, and a ledger row is written; the replica copy is removed by the same job or the
    next nightly run.
12. (M0) Given an app build older than `MIN_CLIENT_BUILD_<channel>`, when it uploads a batch of commands, then
    the response is `426 E_CLIENT_TOO_OLD` before any command executes, the command moves to the local-only
    `local_rejected_commands` (shown as "N تعديلات مستنية تحديث", kept until it is replayed, a `sync_rejected`
    notification raised), and after an update (changed `build_id`) it is replayed through its `upcast` under its
    original id and applied once; a command of an unknown name or with invalid args takes the same path
    (`E_UNKNOWN_COMMAND` / `E_INVALID_ARGS`, kept 30 days) and nothing is dropped.
13. (M0) Given a `clientCallable: true` command that is not listed in `offline-inventory.ts` (or a listed name that
    does not exist, or a milestone that differs from its owning task's), when CI runs, then it fails naming the command.
14. (M0, conditional on a SPIKE-01 web/Tauri no-go) Given `T0.5-23`/`T0.5-24` have landed, then the `core` command
    contract suite and the §3.4 conflict matrix pass on the wa-sqlite driver with `GET /v1/sync/pull` replication.

**Tests.** Unit: command framework (registry, args schemas, server-owned column guard, `local_action_log`), merge
policies, id-remap rewriting of pending commands. Integration: `core` command contract suite run against both Repo
implementations; conflict matrix (rules 1–14, incl. savepoint isolation, dependent cascade, `upsert_remap`,
`deterministic_id` and replay) with two simulated clients + a server writer; tenant isolation of sync streams;
security fuzz over every `clientCallable` command (06-quality §2.1). E2E: Maestro airplane-mode edit → sync on
iOS/Android; Playwright offline (context.setOffline) edit → reconnect on web; desktop smoke with WebdriverIO
(06-quality runner, `T0.7-21`). Performance: 50k-row initial sync benchmark. Eval: none.

**Dependencies.** F0.1, F0.4 (JWT/JWKS, RLS), F0.6 (Postgres logical replication, PowerSync service).

**Milestone.** M0 (Recently deleted, on-device SQLCipher incl. desktop, sync telemetry M1).

**Open questions.** None. PowerSync Open Edition accepted by D-021; command uploads by D-072.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.5-01 | Run SPIKE-01 (PowerSync on Expo iOS/Android/web and Tauri macOS/Windows/Linux, offline writes, conflict cases, SQLCipher, 50k-row initial sync) | M | T0.1-04, T0.6-02 | M0 |
| T0.5-02 | Run SPIKE-02 (self-host config, Postgres bucket storage, sync streams keyed on JWT claims, JWKS, re-sync after storage loss, licence review) | S | T0.6-04 | M0 |
| T0.5-03 | `core` command framework: injected clock + UUIDv7, `defineCommand` (zod args, declared tables/columns, `clientCallable`), client `client_commands` insert + local-only `local_action_log`, server-side `action_groups`/`action_log` writer (only on the server), `Repo` interface, error codes, `offline-inventory.ts` + the CI check that every `clientCallable` command is listed with the right milestone and owning task (02 §3.4.1) | M | T0.1-04, T0.1-13 | M0 |
| T0.5-04 | Command registry + sync codegen: Drizzle `synced` annotations → client schema (incl. upload-only `client_commands` and local-only tables), sync-stream config, publication SQL with the policy for `powersync_repl` and a test that this role can read every published table (SPIKE-02); server-owned column list; the window helper `core/sync/window.ts` and the nightly `sync.window_sweep` job (02 §3.3); CI drift check | M | T0.5-02, T0.4-02 | M0 |
| T0.5-05 | PowerSync service in Compose: replication role, publication, storage DB, JWKS wiring, usage reports off, pool sizes of 02 §8.1, nightly `compact` in its own container (SPIKE-02) | S | T0.5-02, T0.6-04 | M0 |
| T0.5-06 | Command executor `POST /v1/sync/upload`: per-batch txn with RLS, savepoint per command, `clientCallable` + args check, server-owned column guard, `core` invariants on current state, `item_field_locks`, `sync_commands` outcomes, merge policies + `id_remap`, `E_DEPENDENCY_REJECTED` cascade with the code of the root in the outcome, a `sync_rejected` notification for every kept rejection (rule 15), replay safety, envelope `v`/`build_id` recorded in `sync_commands`, upcast dispatch and the min-build gate on this route and on the sync-token response (helpers of `T0.5-25`); client side: id-remap rewrite and rollback of rejected optimistic state | L | T0.5-03, T0.5-04, T0.5-25, T0.5-01, T0.4-03 | M0 |
| T0.5-07 | `sync/client`: connector (token fetch, upload), `useQuery`, `db.write(command)`, `status$`, Repo implementation on PowerSync SQLite, local-only tables; refused commands move to `local_rejected_commands` and are replayed after an update (helpers of `T0.5-25`); it passes `@dawwen/core/contract` on the real PowerSync schema; `user_settings.theme` and `user_settings.locale` replace the choice that each device keeps (`apps/mobile/src/device-theme.ts`, `device-locale.ts`), and a change of the language also writes `devices.locale` | M | T0.5-03, T0.5-05, T0.5-25, T0.5-01 | M0 |
| T0.5-08 | Drizzle Repo implementation + shared command contract test suite against both Repos | M | T0.5-03 | M0 |
| T0.5-09 | Conflict matrix integration tests (rules 1–14 of 02-architecture §3.4, incl. id remap and dependent cascade) with two simulated clients and a server writer; security fuzz over every `clientCallable` command | M | T0.5-06, T0.5-07 | M0 |
| T0.5-10 | Sync status indicator + details sheet (pending ops, last sync, sync now) and `sync_rejected` notification, the "update required" banner and the "N تعديلات مستنية تحديث" row (AC 12), ar/en | S | T0.5-07, T0.2-06 | M0 |
| T0.5-11 | Recently deleted screen (items, projects, people and captures; restore command, undoable; capture restore re-enqueues processing with its kept audio) + `retention.purge` job (30 days; deletes capture audio objects and local files, writes `item_purge` ledger rows via `T0.10-19`) | M | T0.5-07, T0.10-19 | M1 |
| T0.5-12 | On-device protection: SQLCipher on native (per SPIKE-01), key in secure store; `navigator.storage.persist()` + Safari eviction warning on web | M | T0.5-01 | M1 |
| T0.5-13 | Web/Tauri persistence: OPFS VFS, multi-tab coordination, desktop app-data location | M | T0.5-01, T0.5-07 | M0 |
| T0.5-14 | Sync telemetry: rejection/conflict counters, initial-sync duration, pending-ops gauge (client events → F0.8) | S | T0.5-06, T0.8-03 | M1 |
| T0.5-15 | Docs: `docs/sync.md` (command write path, the 14 rules, "how to add a synced table / a command", fallback plan) | S | T0.5-06 | M0 |
| T0.5-16 | Desktop SQLCipher with the key in the OS keychain (verify Tauri + PowerSync support; desktop leg of SPIKE-01) | M | T0.5-12, T0.5-01 | M1 |
| T0.5-17 | Schema registry merge (02 §2.14.4, after the merge pass `T0.5-26`): `packages/db/src/registry.ts` (sync scope, merge policy, RLS variant, retention row, bucket/owner column/window rule per table), `core/settings/*` zod schemas for the scalar `address_gender` (stored `m`/`f`/NULL, API values `male`/`female`/unset; never seeded, D-101) and the groups (`time_prefs` incl. stored `work_days` default all 7 and `work_hours`, with `weekend_days` derived and never written (D-097); `security_prefs` incl. `new_device_strong_factor`; `notify_prefs` incl. `monthly_letter_include_text`; `planning_prefs`, `religious_prefs`, `ai_prefs`, `capture_prefs`, …; `devices.form_factor` enum) with D-036/D-037/D-038/D-062 defaults, the enums of the tables that exist (later ones, such as `captures.failure_code` `E_MEDIA_REJECTED`, arrive with their table; the rule-15 error codes with `T0.5-25`), CI checks that every Drizzle table has a registry entry that agrees with 02 §2.13 and that the offline inventory matches the command registry (02 §3.4.1) | M | T0.4-02, T0.5-26 | M0 |
| T0.5-18 | Per-tenant feature-flag helper (06-quality §7): flags in a `user_settings` group, read through `core`, default-off for unfinished features, test override | S | T0.5-17 | M0 |
| T0.5-19 | Delete forever + audio-only purge (F0.5, M1): `item.purge`/`capture.purge`/`capture.purge_audio` commands (full session, re-auth not required, confirmation with counts), immediate `retention.purge` path (primary object all versions + B2 replica via the purge helper, local file removal through synced `audio_deleted_at`), bilingual confirmation copy with the backup-lag statement, ledger rows (`owner_request`), "فضّي الكل", ACs 10–11; capture-detail entry is `T1.1-13` | M | T0.5-11, T0.10-19, T0.6-06 | M1 |
| T0.5-23 | **Conditional** (starts only on a SPIKE-01 web/Tauri no-go; 02 §3.3): checkpointed delta endpoint `GET /v1/sync/pull` on `apps/api` (checkpoint format, bucket/window/projection rules generated from the registry, `withTenant` RLS, write-checkpoint that covers uploaded commands) and tests against the generated rules | L | T0.5-04, T0.5-06, T0.5-01 | M0 |
| T0.5-24 | **Conditional** (same trigger): wa-sqlite `SqlDriver` (OPFS/IndexedDB, encryption path of 02 §9.1 where feasible) under the same client `Repo`, pull applier that replaces optimistic rows when the covering checkpoint arrives, local FTS and local-only tables, the `core` contract suite and the §3.4 conflict matrix run on this driver (AC 14) | L | T0.5-23, T0.5-07 | M0 |
| T0.5-25 | Command envelope and compatibility (02 §3.4 rule 15, ADR-19), the parts without a server or a screen: `v` and `build_id` on `client_commands`, `upcast` chain in the command registry, `MIN_CLIENT_BUILD_*` guard (`426 E_CLIENT_TOO_OLD` before any command runs), `E_UNKNOWN_COMMAND`/`E_INVALID_ARGS`, local-only `local_rejected_commands` with the replay logic. Wired in T0.5-06 (server, sync token), T0.5-07 (device) and T0.5-10 (banner, row), where AC 12 is tested end to end | M | T0.5-03, T0.5-04 | M0 |
| T0.5-26 | Schema proposal merge pass (02 §2.14.4): resolve every remaining 'Proposed' marker in 02, 03-ai and E0-E9 (about 68 at review r2): already merged → replace by the §2.14.3 link; new → the 02 owner merges into §2.2-§2.13 first; or retire with a 'Cite instead' row; the `plan-lint` marker count (`T0.1-19`) must report 0; one checklist line per epic owner in 04 § Consistency (C-30) | M | — | M0 |
| T0.5-27 | `core/settings.effectiveWorkWeek(user, workspace)` (02 §2.14.2): returns the workspace override (`workspaces.work_days`/`work_hours`) or the user-level `time_prefs.work_days`/`work_hours`; `weekend_days` helper = `{0..6} − work_days` (derived, never written, writes rejected by the zod schema); `week_end_convention` helper (last `work_days` day of the Sat-Fri week, Friday by default, D-098); unit tests for default all 7, a per-workspace override and a days-off configuration; consumed by the planner, capacity (F5.1, F6.2) and F3.7. The first-run step 7 UI is `T4.7-12` | S | T0.5-17 | M0 |

---

## F0.6 Infra (Coolify, Docker Compose, backups)

**Goal.** The owner's existing Coolify server runs production and staging as separate Coolify projects, each one
Docker Compose resource behind Coolify's proxy (D-009, D-023), with point-in-time recoverable Postgres, encrypted
off-site backups to Backblaze B2 (D-019), and restore drills that actually run.

**User stories.**
- As the owner, if the server dies I can restore everything (notes, audio, settings) to a new server within 2 hours
  losing at most 5 minutes, so that my second brain is safe.
- As the developer, deploying is one CI job and staging mirrors prod, so that releases are boring.

**Behavior.**
- **Host (D-009).** No provisioning of a new VPS: the stack runs on the owner's existing Coolify server. The former
  Ansible playbook (`T0.6-01`) is retired. `T0.6-13` audits the host once and records the result in `docs/ops/host.md`
  (no secrets): Coolify version, proxy type (Traefik or Caddy, verify), CPU/RAM/disk and other workloads already
  there, SSH key-only login, firewall exposing only 22/80/443, unattended security upgrades, time sync, swap, and the
  free-RAM headroom required by 02 §8.1.1 (≈ 11 GB for prod + GlitchTip + staging + Coolify + OS, verify). Coolify
  behaviour this plan relies on (Compose `depends_on` conditions, per-service domains, env injection, API endpoints,
  token scopes, RBAC) is checked in **SPIKE-15** (02 §8). If SPIKE-15 finds the headroom short, **staging runs on demand** (started for a release or a test session, stopped
  afterwards) and no extra server is bought (D-091).
- **Services, networks, hostnames and limits** per 02-architecture §8.1/§8.1.1: one Compose file
  `infra/compose/docker-compose.yml`, deployed as a Coolify Docker Compose resource per environment; every container
  has a hard `mem_limit` and `cpu_shares`; only `web`, `api`, `powersync` and `objectstore` get a Coolify domain;
  Postgres, worker and the ops stack stay on the internal network with no published port. **Hardening baseline
  (02 §8.1.2, `T0.6-17`):** every service runs non-root with a read-only root filesystem, `cap_drop: ALL`,
  `no-new-privileges`, `pids_limit`, `mem_reservation`, `oom_score_adj` (Postgres −500 … ops stack +700, staging +800)
  and `restart: unless-stopped`, enforced by a CI lint over the rendered Compose file (exemptions only through the
  reviewed `infra/compose/baseline-exemptions.yml`); the same lint sums `DB_POOL_*` against `max_connections` − 9 and
  checks the egress networks (`api`/`worker` reach the internet only through `egress-proxy`; `sandbox` has no network).
  **Media sandbox (`T0.6-18`):** `sandbox` and `sandbox-long` (one image, `network_mode: none`, no secrets, a spool
  volume shared with the `worker`) are the only place ffmpeg, image decoders and MIME parsers run; the `worker` image
  contains none of them. A refused file ends the capture `failed` with `E_MEDIA_REJECTED`, audio kept, Retry offered.
- **Edge (Coolify proxy + `web` container).** Coolify's proxy terminates TLS (Let's Encrypt), sets HSTS and routes
  the hostnames of D-014: `dawwen.toctive.com` (web), `api.`, `sync.`, `s3.dawwen.toctive.com`; staging on
  `staging.dawwen.medisync-solutions.com` and its `api.`/`sync.`/`s3.` subdomains (02 §8.1);
  `dawwen.medisync-solutions.com` itself permanently redirects to `https://dawwen.toctive.com`. The in-stack `web`
  container (Caddy in file-server mode, no TLS) serves the static Expo web export with the CSP and security headers
  from `infra/web/csp.json` (no inline scripts except hashed; **PowerSync web and audio needs, verify in SPIKE-01:**
  `script-src 'self' 'wasm-unsafe-eval'` for the wa-sqlite WASM, `worker-src 'self' blob:` for the PowerSync
  web/shared workers, `connect-src` = the environment's `api.`, `sync.`, `s3.` hosts + the GlitchTip ingest host,
  where `{sync}` names both `https://sync.` and `wss://sync.` (`infra/web/csp.ts`, for the web and the desktop): the
  sync transport is a WebSocket (SPIKE-01) and WebKit does not let an `https:` source cover `wss:`, `media-src 'self' blob:` and the presigned
  `s3.` host for audio playback and `MediaRecorder` output, `img-src 'self' data: blob:`), `X-Content-Type-Options`,
  Referrer-Policy, immutable caching for hashed assets and no-cache for `index.html`, and
  `/.well-known/apple-app-site-association` + `assetlinks.json`. The API sets its own headers (`@fastify/helmet`) and
  body limits (2 MB; uploads go straight to object storage). SSE and PowerSync streams must pass the proxy unbuffered:
  SPIKE-15 measures first-byte and per-event latency through it (verify). App-host DNS records are DNS-only (not
  CDN-proxied).
- **Postgres:** `pgvector/pgvector:pg17` (verify tag) with `vector`, `pg_trgm`, `citext`, `pgcrypto`; roles
  `dawwen_owner` (migrations), `dawwen_app` (NOBYPASSRLS), `powersync_repl`, `dawwen_reporting` (dashboard views,
  06-quality §8); `wal_level=logical`; tuned to its 2.5 GB limit (02 §8.1.1); `max_slot_wal_keep_size` (start 15 GB) so a
  stuck PowerSync slot is invalidated instead of filling the volume (02 §3.3); never exposed outside the internal
  network.
- **Encrypted data volume.** The host disk is not assumed encrypted: Postgres, object store, pgBackRest spool and
  PowerSync storage live on a dedicated LUKS volume at `/srv/dawwen/<env>` (attached block volume, else a LUKS file
  container; verify provider options and Coolify bind mounts in SPIKE-15). A start guard refuses to start stateful
  services if the path is not on the unlocked mapper device (02 §9.1).
- **Object storage (D-018):** self-hosted **Garage or MinIO** in the stack, chosen by SPIKE-07 (Garage is the leading
  candidate; MinIO community distribution changes verified there). Bucket per environment; versioning where the
  store supports it (verify for Garage) with a lifecycle rule that expires noncurrent versions and delete markers
  after 14 days; lifecycle for exports (7 days) and TTS cache (30 days); CORS allows presigned `PUT` from the app and
  desktop origins (`https://dawwen.toctive.com`, Tauri origins `tauri://localhost` / `http://tauri.localhost`
  (verify Tauri v2 origins)). Presigned URLs use **path-style** addressing and are signed against
  `S3_PUBLIC_ENDPOINT` (`https://s3.<env host>`), never the internal `S3_ENDPOINT` (02 §3.5, verify per store).
- **Backups (D-019):** pgBackRest WAL archiving (`archive_timeout=300`) + weekly full / daily diff to a Backblaze B2
  bucket per environment, repo-encrypted with a key held off the server; nightly **delete-propagating**, client-side
  encrypted replication of `t/` to a second B2 bucket (e.g. `rclone sync` + `crypt` (verify)), with the same 14-day
  noncurrent-version expiry; `retention.apply`, `deletion.execute` and `person.erase` also purge all versions of a
  key and enqueue a replica purge (02 §8.2). RPO ≤ 5 min, RTO ≤ 2 h. **Archive-failure policy (02 §8.2,
  `T0.6-04`/`T0.6-06`):** `archive-async=y`, a quota'd 10 GB spool and `archive-push-queue-max=8GB`; when B2 is down the
  queue is dropped at its maximum, i.e. **availability first (D-111)**: the WAL backlog is bounded, then archiving is
  **paused** with a high-severity alert (the PITR chain breaks at the gap, Postgres and capture keep running and never
  block on B2), alerts fire at 25 % and 50 % of the queue, and the runbook takes a **fresh full backup as soon as B2
  returns** (forced by the archive-recovery check, then confirmed by the next `pgbackrest check`).
  **Monthly restore drill with production data** (`tools/scripts/restore-drill.sh --prod`) runs **only in a scratch
  container on the Coolify host** (capped at 1 GB RAM / 1 CPU, `nice`, off-peak, never during a deploy, removed with
  its tmpfs afterwards), **owner-run monthly, about 15 minutes, with interactively entered escrowed keys (D-112)**; a scheduled Coolify job on the host may only remind him and check the
  heartbeat. The escrowed keys (`DAWWEN_MASTER_KEY`, pgBackRest passphrase, `OBJECT_REPLICA_KEY`, B2 read credentials)
  are entered interactively or read from a tmpfs from the password manager; they are **never** GitHub secrets and never
  on a GitHub-hosted runner or the shared staging resource, because the drill pulls production rows, third-party
  personal data and `tenant_secrets` (02 §8.5, D-027, D-055). The drill reports **only counts, checksums and timings**:
  row counts per table, one `tenant_secrets` row decrypted per `key_version`, one object from the B2 replica checked by
  hash, the erasure-ledger replay step, measured RPO/RTO; the report and an external heartbeat prove the month's drill
  (06-quality §10.3), and a missing heartbeat for more than 35 days alerts. The **CI drill** (`infra.yml`) runs the same
  script on a tiny **synthetic** dataset with throwaway keys and a disposable bucket. **Erasure replay after any restore:** a PITR or object restore would
  bring back erased or purged data, so the restore runbook replays the content-free **erasure ledger** (`ops.erasure_log`,
  F0.10, `T0.10-19`, from M1) before the restored API, worker or PowerSync accept traffic. Because a PITR also rolls
  the ledger table back, replay reads the union of the restored table and its append-only off-database copy in B2
  (written at each erasure). Until `T0.10-19` lands the runbook step is a documented no-op; the drill asserts it ran.
  Backup heartbeat monitored externally (F0.8). Coolify's own instance backups (which contain env values) go to a
  separate encrypted B2 bucket and are never the restore path for Dawwen data.
- **Time:** containers run in UTC; images carry current `tzdata` and Node ICU tz data so Egypt DST rule changes
  (Egypt re-introduced DST in 2023 and has changed rules at short notice before) are picked up; a CI check compares
  the bundled tz data version to the latest IANA release weekly, warns when behind, and fails when a newer release changes
  future times in Egypt (`pnpm check:tzdata`, `docs/images.md`).
- **Staging (D-023)** is a separate Coolify project `dawwen-staging` on the same server from **M0**, using the same
  Compose file with its own Postgres, buckets (object store and B2), secrets, GlitchTip projects and hostnames,
  under a 1.75 GB / 1 CPU hard cap. Always-on if the host headroom allows, otherwise started and stopped by CI through
  the Coolify API. Used for deploy rehearsal, smoke tests, manual checks against real external services, demos and a
  low-rate latency probe. **Never** used for E2E, load or chaos: those run only on ephemeral CI Compose stacks
  (06-quality §2.7).
- **Secrets (02 §8.4):** prod/staging secrets are Coolify environment variables on the resource (marked secret,
  verify), listed by name only in `infra/coolify/env.schema`; each service fails fast on a missing variable. The
  canonical copy lives in the owner's password manager; `DAWWEN_MASTER_KEY`, the pgBackRest passphrase and the
  replica key are escrowed in two off-server places. **Coolify API tokens** (one per environment, narrowest scope)
  live only as GitHub environment secrets and are never written to the repo, plan docs, workflow files or logs
  (D-009). CI never logs into the host by SSH.

**Data.** Infra only. Restore drill reads every table count; `retention.*`, `export.*` jobs depend on buckets.

**AI.** None.

**Edge cases.**
- Host reboot with the LUKS volume locked: stateful services stay down (start guard); the external uptime check
  alerts; the owner unlocks per runbook (`T0.6-12`).
- Disk full from audio: alerts at 80 %; uploads fail gracefully (clients keep files and retry, F1.2).
- ACME failure (DNS mistake): Coolify's proxy keeps the current cert; alert at 14 days before expiry.
- B2 unreachable (D-111, availability first): WAL archive queue grows (bounded); alert when archive lag > 15 min; at
  the bound archiving pauses with a high-severity alert, capture and Postgres never stop, and a fresh full backup runs
  once B2 is back.
- Another workload on the shared host spikes CPU/RAM: Dawwen containers keep their reserved limits; the alert on
  host free RAM < 10 % fires (F0.8).
- A Coolify upgrade changes proxy or API behaviour: deploys go through the T0.7-05 health gate and auto-rollback;
  SPIKE-15 notes are re-checked after each Coolify major upgrade.
- Restore to a new server: install Coolify, recreate the projects from `infra/` and the env schema, restore from B2;
  PowerSync bucket storage is rebuilt from Postgres; clients re-sync (SPIKE-02).

**Acceptance criteria.**
1. (M0) Given the production Coolify project deployed, then `https://dawwen.toctive.com` and the `api.`/`sync.`/`s3.`
   hosts answer over HTTPS with HSTS and an A grade or better on a TLS scanner (verify tool), only ports 22/80/443 are
   open on the host, and `dawwen.medisync-solutions.com` answers with a permanent redirect to `dawwen.toctive.com`.
2. (M0) Given the owner runs the production-data restore drill on the Coolify host, then a scratch container restored
   to a point 10 minutes ago has matching row counts, decrypts one `tenant_secrets` row per key version with the
   escrowed keys and checks one replica object by hash; the stored report holds only counts, checksums and timings (no
   row content), RTO is measured < 2 h, and a workflow scan finds no escrow key among GitHub secrets and no production
   data on any runner or the staging resource. Given `infra.yml` runs on a PR, then the drill uses only a synthetic
   dataset and throwaway keys.
3. (M0) Given an SSE agent route, when streamed through the Coolify proxy, then the first event reaches the client
   < 300 ms after the API emits it.
4. (M0) Given the staging project running at its resource cap while a deploy rehearsal runs, then production p95 API
   latency over the same 15 min is within 10 % of the previous day's same-hour p95 (no load tests on the host, D-023).
5. (M0) Given Postgres, then no port is published on the host and the `dawwen_app` role cannot bypass RLS.
6. (M0) Given a stateful service is started while `/srv/dawwen/<env>` is not on the unlocked LUKS mapper, then it
   refuses to start.
7. (M0) Given the repo, plan docs and the last 30 days of CI logs, then a scan finds no Coolify API token or other
   secret (gitleaks + log-masking check).
8. (M1) Given a restore drill (the CI drill with a synthetic ledger and the monthly production-data drill on the host) to a point before a `retention.apply` purge (and, from M3, a `person.erase`), when the
   restore completes, then the erasure-ledger replay has re-applied every entry newer than the restore point,
   including entries present only in the off-database B2 copy, before the restored API answers its first request
   (F0.10 AC 7, AC 11).
9. (M0) Given a Compose service missing a baseline key (non-root user, `read_only`, `cap_drop: ALL`,
   `no-new-privileges`, `pids_limit`, `mem_limit`/`mem_reservation`, `oom_score_adj`, `restart`) without a reviewed
   exemption, or `DB_POOL_*` summed over replicas above `max_connections` − 9, or `api`/`worker` attached to a network
   that reaches the internet other than through `egress-proxy`, when `infra.yml` runs, then it fails naming the service.
10. (M0) Given a crafted media file (an ffmpeg input referencing `http://`, `concat:` or `subfile:`, an image over
    40 MP, a container outside the allow-list), when its capture is processed, then the `sandbox` refuses it with no
    network attempt, the capture ends `failed`/`E_MEDIA_REJECTED` with audio kept and Retry offered, and the `worker`
    image contains no ffmpeg, image decoder or MIME parser.
11. (M1) Given B2 is unreachable (and, as separate cases, an expired key and a wrong bucket scope) for a simulated 48 h
    on the ephemeral CI stack, then Postgres stays up and accepts writes, `capture.create` and the pipeline keep
    working, the 25 % and 50 % archive-queue alerts fire, the queue is dropped at its maximum, and after B2 returns the
    forced full backup completes and a PITR after it succeeds while a PITR target inside the gap is refused (02 §8.2).
12. (M0) Given a presigned `PUT` for a capture from the web origin and from a Tauri origin, then the URL is path-style
    on `S3_PUBLIC_ENDPOINT` and the bucket CORS allows the request.

**Tests.** Unit: none. Integration: Compose up in CI (smoke + healthchecks), `caddy validate` for the `web`
container config, restore drill script tested on CI with a tiny synthetic dataset and throwaway keys, start-guard test, env-schema drift check.
E2E: post-deploy smoke (sign-in, sync, upload) on staging and, against the synthetic tenant, on production. Load:
SPIKE-06 numbers recorded on the ephemeral CI stack and a one-off low-rate run on staging (never prod).

**Dependencies.** F0.1. Decisions D-009, D-014, D-018, D-019, D-023; SPIKE-07, SPIKE-15.

**Milestone.** M0 (SPIKE-06 sizing run M1).

**Open questions.** None. Host headroom shortfall is decided by D-091 (staging on demand).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| ~~T0.6-01~~ | ~~Ansible provisioning~~ — retired by D-009 (existing Coolify server, no new VPS); host checks moved to `T0.6-13` | — | — | — |
| T0.6-02 | Compose file `infra/compose/docker-compose.yml` (+ dev override): services per 02 §8.1 (`postgres`, `powersync`, `api`, `worker`, `web`, `objectstore`, one-shot `migrate` with `depends_on` condition, `bridge` profile; telemetry services are `T0.8-04`), internal network, healthchecks, restart policies, `mem_limit`/`cpu_shares`; Coolify resource definitions for `dawwen-prod` and `dawwen-staging`. The hardening keys, `egress-proxy` and lints are `T0.6-17`; the `sandbox` services are `T0.6-18` | L | T0.1-04, T0.6-15, T0.1-13 | M0 |
| T0.6-03 | Edge config: Coolify domains/proxy settings per service (D-014 hostnames, HSTS, redirect from `dawwen.medisync-solutions.com`), `web` container (Caddy file-server) with CSP/security headers (incl. `wasm-unsafe-eval`, `worker-src blob:`, `media-src blob:`; `{sync}` resolved to `https://sync.` and `wss://sync.` by `infra/web/csp.ts`, SPIKE-01), only the three device paths on `sync.` (02 §8.1), where the proxy replaces `Access-Control-Allow-Origin: *` according to 02 §4.1, cache rules and `/.well-known/*`; SSE/stream pass-through verified | M | T0.6-02, T0.6-15 | M0 |
| T0.6-04 | Postgres image/config: extensions, roles (incl. `dawwen_reporting`), `wal_level=logical`, tuning to the 2.5 GB limit, `max_slot_wal_keep_size` (start 15 GB, sized in SPIKE-06) and the WAL-archive budget settings (`archive-async`, spool quota, `archive-push-queue-max=8GB`; 02 §8.2), init SQL | S | T0.6-02 | M0 |
| T0.6-05 | Run SPIKE-07 and deploy the chosen self-hosted object store (Garage or MinIO, D-018): buckets per env, versioning + 14-day noncurrent/delete-marker expiry (where supported), exports/TTS lifecycle, CORS for app/Tauri origins, path-style addressing and the `S3_PUBLIC_ENDPOINT` presign host (AC 12) | M | T0.6-02 | M0 |
| T0.6-06 | Backups to Backblaze B2 (D-019): pgBackRest (WAL archive, full/diff schedules, repo encryption, per-env bucket and scoped keys) + nightly delete-propagating client-side-encrypted object replica + version-aware purge helper; the archive-failure policy of 02 §8.2 (bounded async queue, named disk budgets, 25/50 % alerts, forced full backup after a gap, daily and post-key-change `pgbackrest check`) | L | T0.6-04, T0.6-05 | M0 |
| T0.6-07 | Restore drill `tools/scripts/restore-drill.sh`: `--prod` mode for the monthly owner-run drill in a capped scratch container on the Coolify host with interactively entered escrow keys, reporting only counts, checksums and timings, monthly heartbeat and a > 35-day alert; CI mode on a tiny synthetic dataset with throwaway keys and a disposable bucket in `infra.yml`; both check per-`key_version` decrypt, one replica object by hash, the erasure-ledger replay step and measured RPO/RTO; a workflow scan proves no escrow key is a GitHub secret (AC 2) | M | T0.6-06 | M0 |
| T0.6-08 | Secrets: `infra/coolify/env.schema`, Coolify env setup per environment, key escrow (two off-server copies), generation/rotation runbook incl. Coolify API token rotation; CI check that no workflow echoes secrets | S | T0.6-02 | M0 |
| T0.6-09 | Staging Coolify project `dawwen-staging` (D-023): same Compose file, isolated DB/buckets/secrets/hostnames, 1.75 GB / 1 CPU cap, on-demand start/stop via Coolify API if headroom is short | S | T0.6-02, T0.6-13 | M0 |
| T0.6-10 | Run SPIKE-06 on the ephemeral CI stack and a one-off low-rate check on staging (pg-boss latency, 60 s note end-to-end with fake + real AI); confirm per-service limits | S | T0.6-02 | M1 |
| T0.6-11 | tz-data currency: base images with current tzdata/ICU, CI check against latest IANA release | S | T0.7-04 | M0 |
| T0.6-12 | Runbooks (`docs/ops/`): deploy/rollback via Coolify API, restore, disk full, cert failure, LUKS unlock after reboot, Coolify upgrade checklist, erasure-ledger replay step after any restore (no-op until `T0.10-19`, M1; the restored API stays closed until it has run), invalidated PowerSync slot, WAL archive gap (forced full backup) | S | T0.6-07 | M0 |
| T0.6-13 | Host audit of the existing Coolify server (replaces Ansible): inventory (CPU/RAM/disk, other workloads, Coolify version, proxy), SSH/firewall (DOCKER-USER/nftables rules per 02 §8.1.2)/upgrades/time-sync checklist, other workloads' memory over a week, headroom vs 02 §8.1.1; `docs/ops/host.md` without secrets (the LUKS volume is `T0.6-19`) | M | T0.6-15 | M0 |
| T0.6-14 | Chaos script suite in `tools/scripts/chaos/` (Postgres restart, object-store outage, worker crash mid-stage, duplicate webhook delivery, network flapping, 48 h B2/archive outage incl. expired key and wrong bucket scope per 02 §8.2, AC 11) against the ephemeral CI stack only; wired into `nightly.yml` (`T0.7-18`) and the milestone-exit checklist | M | T0.7-18 | M1 |
| T0.6-15 | Run SPIKE-15 (Coolify): proxy type and SSE/stream buffering, Compose `depends_on` conditions, per-service domains, env/secret handling, API deploy/status endpoints and token scopes (token isolation pass criterion, 06-quality §6.1), RBAC, bind mounts for the LUKS volume, instance-backup encryption, passthrough of `oom_score_adj`/`mem_reservation`/`pids_limit`, egress-network enforcement (verify each) | M | — | M0 |
| T0.6-17 | Compose hardening baseline and lints (02 §8.1.2 items 1 and 8): baseline keys on every service, `infra/compose/baseline-exemptions.yml` (CODEOWNERS-reviewed), the `egress-proxy` service with `infra/egress/allowlist.txt` and the `internal: true` backend network layout, `infra.yml` lint over the rendered Compose file (baseline keys, connection budget Σ `DB_POOL_*` ≤ `max_connections` − 9, egress networks, no published Postgres port) with violating fixtures that must fail (AC 9); Coolify passthrough of `oom_score_adj`/`mem_reservation`/`pids_limit` per SPIKE-15 (host start-hook fallback recorded in `docs/ops/host.md`) | M | T0.6-02, T0.6-15 | M0 |
| T0.6-18 | `apps/sandbox` and the `sandbox` (short lane, input ≤ 600 s) / `sandbox-long` services (02 §8.1.2): `network_mode: none`, no secrets, read-only root, tmpfs workdir, `pids_limit`, CPU quota; file-spool protocol (`media-spool/{in,out}/<job>/`, request manifest `{op: audio.normalize \| image.reencode \| mime.parse, limits}`, atomic `result.json`, input deleted after use, wall-clock kill); ffmpeg flags, container/format allow-list and duration/size caps, image re-encode (≤ 40 MP, ≤ 25 MB, metadata stripped), MIME parse; the worker-side spool client checks output type and size and uploads only from `out/`; a refusal ends the capture `failed`/`E_MEDIA_REJECTED` (audio kept, Retry offered; AC 10) | L | T0.6-17, T0.1-04 | M0 |
| T0.6-19 | Encrypted data volume and start guard (02 §9.1): dedicated LUKS volume at `/srv/dawwen/<env>` (attached block volume, else a LUKS file container; Coolify bind mounts per SPIKE-15) for Postgres, object store, pgBackRest spool and PowerSync storage; the start guard refuses stateful services off the unlocked mapper device (AC 6); unlock-after-reboot step in the runbook | M | T0.6-13, T0.6-15 | M0 |

---

## F0.7 CI/CD & releases (web, stores, desktop)

**Goal.** Every change is verified automatically and shipped through repeatable pipelines to the server, the web,
the App Store, Google Play and desktop installers (unsigned for now, D-016), without secrets in the public repo.

**User stories.**
- As the developer, a merged PR is on staging within 20 minutes and production is one approved click, so that I
  ship small and often.
- As the owner, my phone gets JS fixes over the air and my desktop app updates itself, so that I always run the
  latest version without hunting for installers.

**Behavior.**
- **CI (GitHub Actions), workflows per 06-quality §6.1:** `ci.yml` — install with pnpm cache; `turbo run lint
  typecheck test --affected`; integration tests with Testcontainers; security suites; the command-schema diff against `main`
  (`T0.7-31`, 02 §3.4 rule 15) and the sandbox, download-header and no-network tests (`T0.7-32`); web E2E (Playwright, ar + en,
  Chromium/WebKit/Firefox) against the ephemeral Compose stack with `AI_FAKE=1`; Android Maestro smoke when mobile
  paths change; size-limit + Lighthouse CI on the web build; the `ac-coverage` report. `desktop.yml` (from **M0**,
  `T0.7-26`) — unsigned 3-OS desktop artifacts with a checksums file and the desktop launch-and-render smoke
  (`T0.7-21`). `nightly.yml` (from **M0**, `T0.7-18`) — full web E2E, desktop E2E with WebdriverIO
  on three systems, pseudo-locale screenshots and dependency audit,
  on the ephemeral stack only (D-023); jobs join it as their tasks land: Android and iOS Maestro (iOS on macOS
  runners) with `T0.7-03` (M1), k6 with `T0.6-10` (M1), chaos with `T0.6-14` (M1), on-device core parity with
  `T0.7-22` (M1). In M0 the mobile shells are covered by the dev-build checklist (`T0.7-25`), not by Maestro. `security.yml` — CodeQL, gitleaks full
  history, fixture PII detectors, licence allow-list, `cargo-deny`, workflow linting. `evals.yml` — owned by 03-ai
  §6.5, within the **$15/month CI eval budget** (D-029: smoke eval on PRs, full eval manual/before releases and on
  model-default changes). **Eval overruns (D-083):** when a run would exceed the $15 budget, CI posts a one-click
  owner approval request; without approval the run defers to next month or runs a reduced eval. **Hotfixes (D-086)**
  skip AI eval gates only when the diff touches no prompts, models, schemas or AI context; AI-touching hotfixes still
  run the smoke eval. Fork PRs run without secrets; evals and deploys need maintainer approval. Required checks
  protect `main`. **Docs-only pushes (C-32; normative text 06-quality §6.1):** `images.yml`, `desktop.yml` and
  `deploy.yml` set `paths-ignore: ['docs/**', '**/*.md']` on their `push` to `main` trigger (tag pushes are
  unaffected, as path filters do not apply to tags), so a docs-only push never
  builds images, runs the 3-OS Tauri matrix or redeploys staging; `ci.yml` still runs `plan-lint` for changes
  under `docs/plan/**`. `ac-coverage` becomes a **required** check only after the six AC tag passes `T0.1-13`…
  `T0.1-18` have landed (06-quality §1.6), so enabling it never turns every PR red.
- **Mobile E2E builds (D-074, D-108): fingerprint-cached hybrid, native builds on free GitHub runners first.** The
  native shell (dev/preview build) is built **on GitHub-hosted runners** (Linux for Android, macOS for the iOS
  simulator build; free for the public repo, verify minutes and macOS availability) only when the Expo native
  fingerprint changes and cached by fingerprint (GitHub cache/artifact); JS-only PRs embed the PR's JS bundle into the
  cached shell on the runner (`expo export:embed` or equivalent, verify). **EAS is used for credentials, Submit and
  Updates only; paid EAS Build is adopted only if measured runner build times block a milestone (D-108).** Budget:
  Android PR smoke ≤ 20 min p90 on a standard Linux runner with KVM (verify); measured by Q-03 (run time, flakiness,
  **runner build minutes per month, queue time and cache hit rate**) and revisited; if the budget fails, PRs run a
  smoke subset and the full suite stays nightly. The nightly device matrix includes an iPad simulator and an Android
  tablet emulator (D-100, `T0.2-17`).
- **Server images:** multi-stage Dockerfiles for `api`, `worker` (no ffmpeg, image decoder or MIME parser), `sandbox`
  (ffmpeg, image libraries and the MIME parser; built from `apps/sandbox`, one image for both lanes), `web`,
  `whatsapp-bridge`; tagged with the git sha; SBOM (syft) + vulnerability scan (grype/trivy) — high-severity findings **with a published fix** fail the build unless waived
  in `security/waivers.json` (id, reason, end date); those without a fix are only counted, because a Debian base
  always has some and there is nothing to install. The `whatsapp-bridge` image is added with its first code (E9).
- **Deploy (D-009, D-023):** `main` → staging automatically (from M0); tag `vX.Y.Z` → production after GitHub
  `production` environment approval. A **hotfix** tag `hotfix-vX.Y.Z` (a normal semver patch behind a prefix that
  `deploy.yml` matches next to `vX.Y.Z`) deploys through the same approval; a **gated-path diff check** compares the
  hotfix diff with the eval-trigger path globs of `T0.7-16` (prompts, model registry/defaults, schemas, AI context): no
  gated path → the AI eval gates are skipped; any gated path → the smoke eval runs first (D-086). Steps through the **Coolify API** (02 §8.5; endpoints verified in SPIKE-15):
  set `DAWWEN_IMAGE_TAG` on the resource → trigger deploy (the one-shot `migrate` service runs before
  `api`/`worker`; in prod it first creates the **deploy restore point**, 02 §8.2: `pg_create_restore_point('deploy-<sha>')`
  + `pg_switch_wal()`, then waits until `pg_stat_archiver` has archived past that segment; **abort on archive
  timeout (120 s)** so no container is replaced; CI has no SSH, so no host-side backup step exists) → poll deployment status → health gate → on failure, redeploy the
  previous sha and alert. The **health gate is staged** by what exists, always on the synthetic tenant (`T0.4-14`)
  and authenticated with the probe credential (`T0.4-16`): **M0** — `/healthz`, sync-token issuance, one
  `POST /v1/sync/upload` command round trip (create + read back the outcome) and a presigned PUT/GET of a test object;
  no AI. **From M1, stage 1** (after `T1.2-03`) — adds a synthetic text capture through create/upload/status, still
  with no AI call. **From M1, stage 2** (after `T0.8-18` ops spend isolation and `T2.3-02`) — the synthetic capture
  runs through the real pipeline on the production synthetic tenant on the **ops key**; staging always uses the fake
  pipeline. The Coolify API token is a GitHub environment secret,
  passed only via an env var, never echoed; CI never logs into the host by SSH.
- **Migrations policy:** expand/contract; a release may only add columns/tables or relax constraints; removals
  happen ≥ 2 mobile releases later because store-installed clients lag. CI check flags destructive migrations
  without an approved `contract` label. Sync schema compatibility is part of the check.
- **Mobile dev builds in M0 (D-013, D-017).** The iOS and Android shells run on the owner's phones from M0, before
  the Toctive store accounts (D-015) are active: `expo prebuild` + a development client. Android: a debug/preview APK
  built locally or on a GitHub runner (no store credentials, D-108) and sideloaded. iOS: the simulator build on a
  runner or locally, and a device build from Xcode signed with a free **personal team** (checked 2026-12-20 in Apple's account help:
  profiles, app ids and devices expire after 7 days, at most 10 app ids, 3 devices and 3 apps per device; App Groups, Keychain
  sharing, Background modes and Data protection work; push, Time Sensitive Notifications, Associated Domains and Siri do not) until the Toctive Apple account is
  active, then the same build with the organization team. **Interim account rule (D-107):** a paid *personal* Apple
  Developer account is enrolled only if the Toctive organization enrollment is still pending at **M0 exit**; it
  exists solely to unblock device builds with push and TestFlight, is never used for the production bundle
  id's store listing, and is dropped (apps transferred or rebuilt under the organization team) once the organization
  account is active. No store submission, no OTA in M0. The `T0.7-25` checklist proves M0 exit 2 (offline
  create → reconnect → sync) on both phones.
- **Mobile (EAS for credentials, Submit and Updates, D-108):** three variants (`com.toctive.dawwen`, `.preview`,
  `.dev`) per 02-architecture §8.5; build profiles and credentials managed in EAS, with the binaries built on GitHub
  runners first (EAS Build only if measured runner times block a milestone); iPhone, iPad (`supportsTablet`) and
  Android phone/tablet are one binary per store (D-100); EAS Submit to TestFlight and Play internal testing on the **Toctive organization** Apple Developer and
  Google Play Console accounts (D-015; D-U-N-S/verification started now, verify lead time). The owner dogfoods on
  both iPhone and Android (D-013), so iOS and Android builds ship together. **EAS Update** for JS-only
  changes with `runtimeVersion` from the native fingerprint, staged rollout (10 % → 100 %), and one-click rollback.
  Native changes (new permissions, widgets, watch targets) always go through store builds.
- **Web:** static Expo web export built in CI into the `web` container image (tagged with the git sha) and deployed
  with the rest of the stack; rollback = previous sha. The service worker shows "نسخة جديدة متاحة — حدّث" instead of
  force reload while the user is recording.
- **Desktop (Tauri), unsigned for now (D-016):** a matrix of `tauri build` (our own steps instead of `tauri-action`, so the jobs that run dependency code need no rights): macOS universal, Windows (NSIS/MSI), Linux
  (AppImage, `.deb`, `.rpm`), published as CI artifacts and GitHub Releases **without OS code signing or
  notarization**. Consequences documented in the install help: macOS Gatekeeper requires System Settings → Privacy & Security → Open Anyway (or
  `xattr` removal; the app has an ad-hoc signature, without which Apple silicon refuses it) and Windows SmartScreen shows "unknown publisher" (verify current OS behaviour). The Tauri updater
  still verifies its own update signature (Tauri updater key, not an OS certificate), with the manifest served by
  the `web` container; `stable` and `beta` channels. Code signing and notarization are revisited before any public
  desktop release (`T0.7-20`, M7). If unsigned macOS updates lose keychain or microphone grants (spike `T1.1-12`), the
  owner's Macs use a **stable self-signed code-signing identity** (not notarized, D-093). **Split by milestone (D-013):** from **M0**, every push to `main` builds the
  unsigned matrix as CI artifacts with a SHA-256 checksums file and a tag `desktop-vX.Y.Z` publishes a GitHub Release
  (`T0.7-26`), and a launch-and-render smoke runs on the built binaries (`T0.7-21`); from **M1**, the Tauri updater
  key, manifest and `beta`/`stable` channels (`T0.7-10`).
- **Desktop shell hardening (02 §9.7, from M0, `T0.7-27`).** The desktop shells hold the full synced database and
  the refresh token from M0 (D-013), so least privilege ships with the first build, not with the M5 desktop
  features: per-window capability files in `apps/desktop/src-tauri/capabilities/` (main window: only the plugins it
  uses); **no shell plugin**; opener (if used) limited to `https:`/`mailto:`; file-system scope = the app data
  directory only; the CSP injected into `tauri.conf.json` at build from `infra/web/csp.json`; navigation handler
  rejecting any origin other than the bundled one; deep links parsed by the `core` zod schema. A CI check in
  `security.yml` fails on wildcard permissions or a plugin outside the allow-list. The quick-capture window's own
  capability file is added with it in M5 (E1 `T1.8-02`).
- **Versioning & notes:** semver per app; bilingual release notes (ar/en) generated from Conventional Commits and
  edited by hand; store listing text ar/en kept in `apps/mobile/store/`.
- **Store compliance:** privacy labels (App Store) and Data safety form (Play) prepared from the actual data flows;
  microphone, notifications, location (coarse, converted to a city on device for prayer times and opt-in weather,
  D-042) permission strings in ar and en; in-app account deletion (Apple requirement for apps with account creation
  (verify)) linked to F0.10 before any public listing.
- **Quality infrastructure (06-quality, owned here):** `ac-coverage` job (parses AC milestone tags `(M0)`…`(M7)` and
  `[F…-AC…]` test tags, plus `docs/qa/checklists/`, per-milestone report; PR-template checkbox "fixture inputs are
  synthetic"), fixture PII detectors (Egyptian phones `+20`/`01x`, 14-digit national IDs, emails) in `security.yml`,
  `evals-paths-selftest`, flaky-test quarantine (auto-label after 3 flaky runs in 7 days, issue opened, quarantine
  list reviewed weekly), old-client compatibility tests (a recorded command-fixture set from the previous release tag replayed against the
  new server from M0, `T0.7-23`; the previous store and desktop builds from M1, `T0.7-33`), a
  rollback drill against the synthetic tenant, the production latency probe (`T0.8-14`), the device performance
  harness (Q-04) on the owner's iPhone and Android phone as reference devices (D-017), and `docs/qa/checklists/` for
  manual release checks.

**Data.** None (release metadata only).

**AI.** None (eval jobs are owned by 03-ai and run in this CI).

**Edge cases.**
- OTA update that needs a newer native runtime: fingerprint mismatch prevents delivery to old binaries.
- A production deploy whose migration succeeded but app health failed: rollback the app image only; migrations are
  backward compatible by policy, so the previous image runs on the new schema.
- Apple review delays (days): server must keep supporting the previous app version (API `/v1` stable, additive).
- GitHub Release upload failure for a `desktop-v*` tag: the publish step can be re-run from the stored CI artifacts
  without rebuilding (no notarization step exists until `T0.7-20`, M7, D-016).

**Acceptance criteria.**
1. (M0) Given a PR touching only `packages/ui`, when CI runs, then only affected packages' jobs run and the PR gets a
   visual-diff report.
2. (M0) Given a tag `v1.2.0`, when the production deploy runs and the health gate fails, then the previous version is
   restored automatically and the owner is alerted.
3. (M0) Given a migration that drops a column without the `contract` label, then CI fails.
4. (M1) Given a JS-only fix, when published via EAS Update to `production` at 10 %, then only matching-runtime binaries
   receive it and rollback restores the previous bundle.
5. (M1) Given an unsigned desktop beta release (D-016), when an installed beta app checks for updates, then it installs
   the update whose Tauri updater signature is valid and refuses one with an invalid signature.
6. (M1) Given a JS-only PR, when the Android Maestro smoke runs, then it reuses the cached native shell for the
   unchanged fingerprint (no native rebuild is queued on the runner) and finishes within the D-074 budget (measured over
   20 PRs).
7. (M0) Given a `main` merge, when the staging deploy runs through the Coolify API, then the CI log contains no Coolify
   token (masked) and the staging health gate passes or the previous sha is redeployed.
8. (M0) Given an AC without a milestone tag, or an AC tagged ≤ the milestone being closed without a linked test or
   checklist entry, when `ac-coverage` runs for that milestone, then it fails naming the AC.
9. (M0) Given a push to `main`, when `desktop.yml` runs, then unsigned macOS universal, Windows NSIS/MSI and Linux
   AppImage/deb/rpm artifacts and a `SHA256SUMS` file are attached to the run, and the smoke launches each Windows
   and Linux binary (macOS per Q-02, else a checklist entry) and finds the sign-in screen rendered in Arabic RTL.
10. (M0) Given the dev-client builds on the owner's iPhone and Android phone (D-017), when the
    `F0.5-offline-devbuild` checklist runs, then a row created offline on each phone reaches the other clients
    within 5 s of reconnecting (05 M0 exit 2).
11. (M0) Given a capability file with a wildcard permission or a plugin outside the allow-list (e.g. `shell`), when
    `security.yml` runs, then it fails naming the file; given the built desktop app, then navigating the webview to
    another origin is refused and reading a file outside the app data directory through any exposed command fails
    (02 §9.7).
12. (M0) Given a production deploy in M0, when the health gate runs, then it authenticates with the probe credential,
    makes no AI call, and fails the deploy (redeploying the previous sha) if the sync-upload round trip or the object
    PUT/GET fails.
13. (M0) Given the production CSP build of the web app, when a Playwright check (Chromium, WebKit, Firefox) loads it, then
    the PowerSync database opens (wasm + worker run), a row written offline syncs, and the browser console has no CSP
    violation.
14. (M0) Given a production deploy whose pre-migration restore point (`pg_create_restore_point('deploy-<sha>')`,
    `pg_switch_wal`) is not archived within 120 s, when the deploy runs, then the `migrate` service fails and the deploy
    aborts before any container is replaced, the previous sha keeps serving and the owner is alerted (02 §8.2).
15. (M0) Given a docs-only push to `main`, when the workflows evaluate their triggers, then `images.yml`, `desktop.yml` and `deploy.yml`
    do not start (no image build, no desktop matrix, no staging redeploy); a `vX.Y.Z` or `desktop-vX.Y.Z` tag still
    triggers them.
16. (M0) Given a tag `hotfix-v1.2.1` whose diff touches no eval-trigger path (prompts, models, schemas, AI context),
    when `deploy.yml` runs, then the AI eval gates are skipped and the production deploy proceeds after approval; given
    a hotfix whose diff touches a gated path, then the smoke eval runs first and a failure blocks the deploy (D-086).
17. (M0) Given `T0.1-13`…`T0.1-18` have not all landed, then `ac-coverage` is not a required check; given they have,
    then an untagged AC fails it naming the AC (06-quality §1.6).
18. (M0) Given a breaking change to a `clientCallable` command (renamed or removed command, new required arg, narrowed
    type) without a `v` bump, an `upcast` and a fixture, when `ci.yml` runs the command-schema diff against `main`, then it fails naming the command; given the recorded command-fixture set of the previous tag, then it
    replays against the new server in CI and every command is applied or upcast.
19. (M0) Given the built images, then `worker` contains no ffmpeg, ffprobe, image decoder or MIME parser and `sandbox`
    does; given a crafted ffmpeg input with an `http://`, `concat:` or `subfile:` reference, then the sandbox CI test
    sees no network attempt and the capture ends `E_MEDIA_REJECTED`; given a presigned attachment download, then it
    carries `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` and a restrictive `Content-Type`.
20. (M1) Given the production CSP build of the web app and a recorded capture, when the Playwright check of AC 13 plays
    it back, then its audio plays from a `blob:` or presigned `s3.` URL and the browser console has no CSP violation.

**Tests.** Unit: migration-safety checker, release-notes generator, `ac-coverage` parser, PII detectors. Integration:
workflow dry-runs (`act` where practical), deploy script against staging (Coolify API), `actionlint`/`zizmor`.
E2E: post-deploy smoke on staging and on the production synthetic tenant; updater test with a dummy release signed
by the Tauri updater key. Eval: hosts 03-ai gates.

**Dependencies.** F0.1, F0.6, F0.4 (`T0.4-14` synthetic tenant, `T0.4-16` probe credential), F0.1 `T0.1-13`…`T0.1-18` (AC tag passes, before `ac-coverage` is required); F0.8 `T0.8-18` and F2.3 `T2.3-02` for the M1 real-pipeline health-gate stage. Decisions D-009, D-013, D-015, D-016, D-017, D-023,
D-029, D-074.

**Milestone.** M0 (CI, security and coverage jobs, images, Coolify deploys to staging and prod, web; iOS/Android
dev-client builds on the owner's phones; unsigned desktop artifacts with checksums, desktop shell hardening and the 3-OS desktop smoke;
`nightly.yml` with web and desktop suites); M1 (EAS store-account builds, TestFlight/Play internal, OTA, Maestro
mobile E2E, desktop updater and channels, latency probe); M7 (public store listings, compliance forms, desktop code
signing).

**Open questions.** None. Store accounts decided by D-015 (interim account rule D-107), unsigned desktop by D-016, E2E
build strategy by D-074, runner-first mobile builds by D-108.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.7-01 | GitHub Actions CI: pnpm cache, turbo affected lint/typecheck/unit, Testcontainers integration, coverage, required checks, fork-PR no-secrets policy | M | T0.1-06 | M0 |
| T0.7-02 | Web E2E job: Playwright on Compose stack with `AI_FAKE=1`, ar + en, three browser engines | M | T0.7-01, T0.6-02 | M0 |
| T0.7-03 | Mobile E2E job (D-074, D-108): native shell built on GitHub runners (Linux Android, macOS iOS simulator) only on fingerprint change and cached by fingerprint, JS-only PRs embed the bundle on the runner; Maestro Android smoke per PR (≤ 20 min p90 budget), Android + iOS full nightly incl. an iPad simulator and Android tablet emulator (D-100); iOS offline via `dawwen://debug/network` (dev/preview builds only); artifacts (screenshots/video); Q-03 measurements incl. runner build minutes per month, queue time and cache hit rate, with the smoke-subset fallback when the budget fails and the paid-EAS-Build trigger criterion of D-108. Uses the store-credential-free simulator/emulator profiles of `T0.7-25`, so it never waits for the D-015 account lead time | M | T0.7-01, T0.7-25 | M1 |
| T0.7-04 | Server images (`images.yml`, docs-only `paths-ignore`): multi-stage Dockerfiles for api, worker (no ffmpeg/decoders/MIME parser), `sandbox` (ffmpeg, image libraries, MIME parser), web and whatsapp-bridge, GHCR push by sha, SBOM + vulnerability scan gate (AC 19) | M | T0.1-04 | M0 |
| T0.7-05 | Deploy workflow via the Coolify API (D-009): auto-staging on `main` (docs-only `paths-ignore`; AC 15), tagged prod with approval, `hotfix-vX.Y.Z` tags matched next to `vX.Y.Z` with the gated-path diff check against the eval-trigger globs of `T0.7-16` (no gated path → eval gates skipped, gated → smoke eval, D-086; AC 16), set image tag + trigger + poll (the `migrate` service writes the deploy restore point and aborts the deploy on a 120 s archive timeout, 02 §8.2; AC 14), staged health gate on the synthetic tenant with the probe credential (M0: `/healthz`, sync token, sync-upload round trip, object PUT/GET, no AI; M1 stages added by `T1.2-03` and by `T0.8-18` + `T2.3-02`, see Behavior), redeploy-previous on failure, alert; token only as a masked environment secret; one deploy at a time per environment (workflow `concurrency` lock, wait for `running:healthy` before any next call: two overlapping Coolify deploys left the stack stopped in SPIKE-15) | L | T0.7-04, T0.6-02, T0.6-09, T0.6-15, T0.4-14, T0.4-16, T0.7-16 | M0 |
| T0.7-06 | Migration safety: expand/contract checker with `contract` label, sync-schema compatibility check | M | T0.5-04 | M0 |
| T0.7-07 | EAS setup on the Toctive organization accounts (D-015, D-108): variants and bundle ids, credentials, EAS Submit to TestFlight + Play internal track for iOS and Android; blocked until `T0.7-29` reports the organization accounts active | M | T0.1-04, T0.7-29 | M1 |
| T0.7-08 | EAS Update: channels, fingerprint `runtimeVersion`, staged rollout, rollback procedure | S | T0.7-07 | M1 |
| T0.7-09 | Web release: static export baked into the `web` image per sha, deployed with the stack, rollback by sha, SW update prompt (deferred while recording); the web app learns the API address **at run time** (today it is built in, so the same image cannot serve staging and production) | S | T0.7-05, T0.6-03 | M0 |
| T0.7-10 | Desktop updater and channels (D-016; the unsigned build-and-publish part moved to `T0.7-26`, M0): Tauri updater key (GitHub environment `desktop-release`), signed `latest.json` manifest on the `web` container, `beta`/`stable` channels, updater-signature test (AC 5) | M | T0.7-26 | M1 |
| T0.7-11 | Versioning + bilingual release-notes generation; store listing texts ar/en | S | T0.7-01 | M1 |
| T0.7-12 | Store compliance: App Store privacy labels, Play Data safety, permission strings ar/en, in-app account deletion link (F0.10) | S | T0.10-05 | M7 |
| T0.7-13 | Docs: `docs/release.md` (OTA vs store rules, Coolify deploy/rollback, desktop channels, unsigned install steps) | S | T0.7-05 | M0 |
| T0.7-14 | `ac-coverage` job: AC milestone tags + `[F…-AC…]` test tags + `docs/qa/checklists/`, per-feature-per-milestone report, PR-template "synthetic fixtures" checkbox gate; registered as a **required** check only after the six AC tag passes have landed (AC 17) | M | T0.7-01, T0.1-13, T0.1-14, T0.1-15, T0.1-16, T0.1-17, T0.1-18 | M0 |
| T0.7-15 | `security.yml`: CodeQL, gitleaks full history, fixture PII detectors (Egyptian phones, 14-digit IDs, emails), licence job, `cargo-deny`, `actionlint` + `zizmor` (verify) | S | T0.7-01 | M0 |
| T0.7-16 | `evals-paths-selftest`: the eval-trigger path globs match the files 03-ai §6.5 lists (fails on drift) | S | T0.7-01 | M0 |
| T0.7-17 | Rollback drill script against the production synthetic tenant (deploy previous sha via Coolify API, health gate with the probe credential, report); run once for M0 exit | S | T0.7-05, T0.4-16 | M0 |
| T0.7-18 | `nightly.yml` on the ephemeral CI stack only (D-023), M0 content: full web E2E, desktop smoke/E2E on 3 OSes (`T0.7-21`), pseudo-locale screenshots, dependency audit; one issue per failing area; flaky-test quarantine automation. Later jobs plug in when their tasks land: Maestro Android + iOS (`T0.7-03`), k6 load 10× single user (`T0.6-10`), chaos (`T0.6-14`), on-device core parity (`T0.7-22`), all M1 | M | T0.7-02, T0.7-21 | M0 |
| T0.7-19 | Web performance budgets: size-limit on the Expo web export and Lighthouse CI (06-quality §5) in `ci.yml` | S | T0.7-02 | M1 |
| T0.7-20 | Desktop code signing + notarization (Developer ID, Windows certificate) before any public desktop release (D-016 revisit) | M | T0.7-10 | M7 |
| T0.7-21 | Run Q-02 and build the desktop E2E harness: WebdriverIO + `tauri-plugin-wdio-webdriver` on three systems, WebDriver plugin compiled only into `e2e` builds; launch-and-render smoke (sign-in screen, ar RTL) in `desktop.yml` on every `main` build and the fuller desktop suite in `nightly.yml` | M | T0.7-26 | M0 |
| T0.7-22 | Device harness (Q-04) on the reference devices (D-017: owner's iPhone + Android phone): cold start, frame metrics, record-button and locked-phone → recording latency scripts, on-device core-parity screen, a11y "record 5 s fixture" action; emulator runs only as regression baseline | M | T0.7-03 | M1 |
| T0.7-23 | Old-client compatibility, command leg (02 §3.4 rule 15, from M0): a recorded command-fixture set from the previous release tag replayed against the new API/sync schema in nightly and on `main` (no store build needed); the previous store-build and desktop-build legs are `T0.7-33` | S | T0.7-18, T0.7-06, T0.5-25 | M0 |
| T0.7-24 | `docs/qa/checklists/` (manual release checks: widgets, watch, in-car, desktop per OS) + template; first entry `F0.5-offline-devbuild.md` (M0 exit 2 on the iOS and Android dev builds: airplane-mode create, reconnect, row on the other clients < 5 s, language switch) | S | T0.7-14 | M0 |
| T0.7-25 | Mobile dev builds without store credentials (D-013, D-015, D-017, D-108): `expo prebuild`, GitHub-runner build workflows (EAS profiles kept only for credentials) with `development`/`preview` variants for iOS simulator and Android emulator/APK, tablet-capable app config (`supportsTablet`, D-100), Android debug APK sideloaded on the owner's phone, iOS device build via Xcode with a free personal team until the Toctive Apple account is active (its limits: the list in **Mobile dev builds in M0**), dev-build runbook in `docs/dev-setup.md`; acceptance = `F0.5-offline-devbuild` checklist passed on both phones | M | T0.1-04, T0.7-24 | M0 |
| T0.7-26 | Desktop build-and-publish, unsigned (D-013, D-016): `desktop.yml` with a `tauri build` matrix (macOS universal, Windows NSIS/MSI, Linux AppImage/deb/rpm) on push to `main` → CI artifacts + `SHA256SUMS`; docs-only `paths-ignore` (AC 15); tag `desktop-vX.Y.Z` → GitHub Release; install help for the Gatekeeper/SmartScreen step (verify current OS behaviour) | M | T0.7-01, T0.1-04 | M0 |
| T0.7-27 | Desktop shell hardening per 02 §9.7 (D-013: shells ship from M0): per-window capability files (main window only), no shell plugin, opener restricted to `https:`/`mailto:`, FS scope = app data dir, CSP from `infra/web/csp.json` injected at build (same directives, incl. wasm/worker/blob; Tauri origins checked), off-origin navigation rejected, deep-link zod parsing; `security.yml` check against wildcard permissions and plugins outside the allow-list (fixture that must fail) | S | T0.7-26, T0.1-04, T0.7-15 | M0 |
| T0.7-28 | CSP conformance check: Playwright job (`ci.yml`, production web build with the real `infra/web/csp.json`) opens the PowerSync database (wasm + workers), syncs an offline-written row, fails on any CSP violation in the console; from M1 also plays a recorded capture's audio; same check in the desktop launch smoke (`T0.7-21`); the sync transport is a WebSocket (SPIKE-01), so `{sync}` resolves to `https://sync.` and `wss://sync.` (`infra/web/csp.ts`) | M | T0.7-02, T0.6-03, T0.5-02 | M0 |
| T0.7-29 | Human ops (D-015): start Apple Developer Program, Google Play Console and D-U-N-S enrollment for the Toctive organization now (lead time unknown, verify); record status, dates and blockers in `docs/ops/store-accounts.md` (no credentials); until active, M0 iOS device builds use the free personal-team path (T0.7-25; M0 exit 2 is proven that way, 7-day profile, no push); if the organization enrollment is still pending at M0 exit, enroll the interim paid personal Apple Developer account per D-107 and record the switch-back plan | S | — | M0 |
| T0.7-30 | Human ops (D-001): trademark/name check for "Dawwen"/"دوّن" (Egypt and EUIPO/USPTO databases, app-store name availability, `dawwen.toctive.com` already decided by D-014); record result and any rename risk in `docs/ops/trademark-check.md` | S | — | M0 |
| T0.7-31 | Command-schema diff CI check (02 §3.4 rule 15, like `T0.7-06`): export the zod args of every `clientCallable` command as JSON Schema and diff against `main` (which every release comes from); removed/renamed commands, new required args and narrowed types fail unless `v` is bumped with an `upcast` and a fixture; a violating fixture must fail (AC 18) | S | T0.5-25, T0.7-06 | M0 |
| T0.7-32 | Sandbox CI tests (02 §8.1.2 item 8): crafted ffmpeg inputs with `http://`, `concat:`, `subfile:` (no network attempt), non-allow-listed container, over-cap image, short-lane duration-cap refusal, download-header test (`Content-Disposition: attachment`, `nosniff`), worker-image content check (no ffmpeg, decoder or MIME parser) (AC 19) | S | T0.6-18, T0.7-04, T0.7-02 | M0 |
| T0.7-33 | Old-client compatibility, build leg: the previous store build (iOS/Android) and the previous desktop build run against the new API/sync schema in nightly | S | T0.7-23, T0.7-03, T0.7-10 | M1 |
| T0.7-34 | Tablet build targets (D-100; the tablet simulators of the nightly run are part of `T0.7-03`, M1): `supportsTablet=true` for iOS, Android tablet and large-screen manifest settings, tablet entries in the device-test list (06-quality §2.3) | S | T0.2-16 | M0 |

---

## F0.8 Observability & cost tracking

**Goal.** Every request, job, pipeline stage and AI call is traceable and measured, PII never leaks into telemetry,
and AI spend is visible per task and capped by the monthly budget.

**User stories.**
- As the owner, I see how much Dawwen's AI cost me this month and what it went on, and I get warned before the cap,
  so that costs never surprise me.
- As the developer, when a capture is slow or fails I follow one trace from upload to filed items, so that I can
  fix the cause quickly.

**Behavior.**
- **Logging:** pino JSON with `trace_id`, `tenant_id`, `capture_id`, `job_id`; a redactor removes transcript text,
  item titles/bodies, tokens, emails and Egyptian phone numbers (`01[0125]\d{8}`, `+20…`) — same patterns as 03-ai
  §7.4. Only ids and hashes appear in logs/spans.
- **Tracing:** OpenTelemetry in `api` and `worker`; `traceparent` carried in pg-boss job data; spans per pipeline
  stage and per provider call with attributes `task_key`, `model_id`, `attempt`, `fallback_depth`.
- **Metrics:** HTTP RED metrics; queue depth and oldest-job age per queue; stage latency histograms (NFR p50/p95 for
  a 60 s note); STT audio seconds; sync upload rejections; client-reported upload queue length (F1.2); cost per day.
- **Backend (D-013, D-022): the full self-hosted metrics/logs/traces stack ships in M0**, inside the prod Coolify
  resource on the internal network (`otel-collector` + the stack chosen in 06-quality §8.1, within the ≤ 1.0 GB
  budget of 02 §8.1.1; Q-01 measures the footprint and applies the 02 fallback ladder if it does not fit).
  Dashboards (capture pipeline, API, sync, queues, AI cost, host headroom) are reachable only through an
  authenticated proxied host or an SSH tunnel; AI-cost panels read Postgres through the `dawwen_reporting` role
  (`T0.8-15`).
- **Alerts** to the owner (email via Resend, D-020, and push; WhatsApp-to-self later): DLQ entries, error rate > 2 %
  over 10 min, pipeline p95 > 25 s over 1 h, disk > 80 %, host free RAM < 10 %, backup age > 26 h or WAL archive
  lag > 15 min, certificate expiry < 14 days, a magic-link code lock or request burst for an email (from
  `auth.magic_link_verify_failed` / `rate_limit.exceeded` security events, F0.4; content-free), AI budget thresholds
  (50/80/100 % of the cap, D-026), ops spend thresholds (80/100 % of the ops and staging keys, `T0.8-18`), WhatsApp
  spend thresholds (D-059), and the rules added by 02/06: WAL archive queue at 25 % (warning) and 50 % (critical,
  repeats every 15 min) of `archive-push-queue-max`, rising `pg_stat_archiver.failed_count`, B2 key expiry 14 days
  ahead, retained PowerSync slot WAL > 2 GB / slot inactive > 30 min / `wal_status` `unreserved` or `lost`, any
  container OOM-kill and any Postgres restart, connections > 70 % of `max_connections` for 15 min, host available
  memory < 1.5 GB or swap-in for 15 min (the `degraded` profile trigger, 02 §8.1.1), and the **security alert class**
  of 06-quality §8.3 (`auth.refresh_reuse_revoked`, grant events, magic-link and sign-in failure bursts, probe
  credential misuse) by email plus push from a minute-by-minute worker rule over `security_events`. Rules live in
  `infra/alerts/*.yaml` (`T0.8-05`). **Alert drills (M0 exit 4-5):** every rule is fired once on staging and the
  uptime and backup-heartbeat alerts are proven by stopping the staging server and withholding a heartbeat
  (`T0.8-19`, report stored); the thresholds in `infra/alerts/security.yaml` have replay tests over fixture event
  streams (`T0.8-20`). Alerts are rate-limited and deduped; ops alerts are system notifications and count against
  the push limits of D-044 like any other class (02 §7.1), so repeats collapse into one push and the rest go by email.
- **Client errors/crashes (D-022):** a self-hosted **GlitchTip** (Sentry SDK compatible) runs as a separate Coolify
  resource on `errors.dawwen.toctive.com` with one project per app per environment; iOS, Android, web, desktop, api
  and worker report to it with source maps/dSYMs uploaded in CI (auth token as a GitHub environment secret) and the
  same PII scrubbing (`beforeSend` redactor). Server and web report from M0; native mobile with dSYMs from the first
  store-bound mobile builds (M1).
- **External heartbeat (D-022):** a **free external uptime checker** (verify the service and its free-tier limits;
  it receives only URLs and timings) polls `/healthz` of prod and staging, and backup/cron jobs ping it as
  heartbeats, so a dead server still alerts.
- **AI usage:** every `packages/ai` call writes one `ai_usage` row (02-architecture §2.11; 03-ai's `ai_call` field
  list — `config_hash`, `fallback_depth`, `cached_tokens`, `ttft_ms`, `override_source` — is merged into
  `ai_usage`; 02-architecture is authoritative on the table name). Cost from
  OpenRouter `usage.cost` (`cost_source='provider_reported'`), else estimated from catalog prices.
- **Budget (D-026):** default monthly cap **$50 per tenant**, alerts at 50/80/100 %, then degrade to cheaper models
  per the 03-ai §8.2 ladder; **capture never stops** (principle 2). `ai_budgets` enforcement is built in T0.8-92;
  this feature provides rollups, alerts and the UI. Synthetic tenants (`T0.4-14`) are excluded from rollups and
  views.
- **Ops spend (06-quality §2.7.1, `T0.8-18`, M1).** Real-model traffic on the production synthetic tenant (latency
  probes, the M1 health-gate stage, rollback drills) runs on a dedicated **ops** OpenRouter key and staging demos on the same ops allowance, with a key-level limit of **$10/month** (D-084; probes are sized to fit the cap, about 20 runs a night in total, and the cap wins over the run count, D-113) and its own `ai_budgets` row, shown as the "ops" line on the cost dashboard, so it can never consume the prod
  key's $75 backstop (03-ai §8.2, R-24). The probe (`T0.8-14`) cannot go live before this isolation exists.
- **WhatsApp spend (D-059):** a separate **$10/month** cap (final value set after checking current Egypt prices,
  verify), tracked from the WhatsApp adapter's per-message cost and shown as its own line on the Usage screen; it
  never shares the AI cap.
- **Cost UI** (Settings → AI → Usage, reached from أنا → النظام per D-063): month-to-date vs the $50 cap (USD, with
  optional EGP display using a manually set rate — no FX API), WhatsApp spend vs its $10 cap, per-task table (calls,
  cost, p50/p95, error and fallback rates), per-day chart, top captures by cost; capture detail shows its own cost.
  ar/en, RTL charts (time axis stays LTR), Western digits by default (D-062).

**Data.** `ai_usage`, `ai_budgets` (default cap 50 USD), WhatsApp spend from
`whatsapp_messages` cost fields (F9.x), `capture_events`, `notifications` (alerts to owner),
`notification_deliveries`, `tenants.synthetic` (exclusion).

**AI.** None as consumer; instruments all task keys (03-ai §1.2).

**Edge cases.**
- Streams cancelled mid-response: usage fetched later via `GET /api/v1/generation?id=` (03-ai §1.5); row updated.
- OpenRouter does not report cost for a call: estimated cost flagged in UI with "≈".
- Clock/timezone in charts: days are Africa/Cairo calendar days (user zone), not UTC.
- Telemetry backend down: app keeps working; collector buffers then drops (never blocks requests).
- Debug body logging is off by default (D-030); if the owner opts in, bodies go encrypted to the DB with a 7-day
  purge, never to logs or GlitchTip; metadata is always recorded.

**Acceptance criteria.**
1. (M1) Given a voice capture processed end to end, when its trace is opened, then upload confirm, each stage job and
   each provider call appear under one trace id with durations.
2. (M0) Given log output from a pipeline run on an Arabic note containing "01012345678", then no log line contains the
   transcript text or the phone number (automated scrub test).
3. (M1) Given 10 AI calls with provider-reported cost, then the Usage screen's month-to-date equals the sum of
   `ai_usage.cost_usd` and the daily reconciliation job reports < 1 % drift from OpenRouter activity (verify API).
4. (M1) Given the default $50 cap and spend crossing $40 (80 %), then exactly one alert is delivered per channel; at
   100 % the Usage screen shows the degraded state and a voice capture recorded afterwards is still saved,
   uploaded and transcribed with the degraded model chain (D-026).
5. (M0) Given the server is unreachable for 5 min, then the external uptime checker alerts the owner.
6. (M0) Given an unhandled exception in the web app with an Arabic transcript in scope, then a GlitchTip event arrives
   in the web project with a resolved stack trace and without the transcript text (D-022).
7. (M4) Given WhatsApp sends costing $8 this month, then the Usage screen shows the WhatsApp line at 80 % of its $10
   cap, separate from the AI total (D-059).
8. (M1) Given the production latency probe ran overnight, then its runs are recorded on the synthetic tenant and are
   absent from the owner's Usage screen and cost rollups.
9. (M0) Given staging, when the alert drill (`T0.8-19`) runs, then every F0.8 rule (DLQ entry, error rate > 2 %,
   pipeline p95 > 25 s, disk > 80 %, host free RAM, backup age and WAL archive lag, archive queue 25/50 %, certificate
   expiry, AI/ops/WhatsApp budget thresholds, OOM kill, connections, the security kinds) fires exactly once with its
   runbook link on the owner's channels and dedupes on repeat; the uptime alert fires when the staging server is
   stopped and the backup-heartbeat alert when a heartbeat is withheld; the stored drill report lists each rule with
   fired-at and delivery status.
10. (M0) Given `infra/alerts/*.yaml` and fixture event streams (`T0.8-20`), then each security row fires once, dedupe
    holds for 1 h per kind and device, and below-threshold streams stay silent; a rule-file edit that breaks a replay
    fails CI.
11. (M0) Given a deliberately thrown test error in `api`, `worker` and the web app on staging, then each reaches its
    GlitchTip project with a resolved stack trace and no content (M0 exit 5; AC 6 covers the scrub).

**Tests.** Unit: redactor (Arabic/English/Franco samples, phone/email/national-ID patterns), rollup math, alert
dedupe. Integration: trace propagation through pg-boss, `ai_usage` write on fake provider calls, reconciliation with
a mocked OpenRouter activity API. E2E: Usage screen in ar/en (Playwright). Eval: none.

**Dependencies.** F0.1, F0.6; T0.9-92 (OpenRouter client) for usage capture; 06-quality §8 for the stack choice.

**Milestone.** M0 (logs, traces, metrics, dashboards, alerts, GlitchTip for server/web, external uptime); M1 (cost
rollups, Usage UI, native crash reporting, ops spend isolation `T0.8-18`, then the latency probe `T0.8-14`); M2 (agent
+ TTS probe `T0.8-17`); M4 (WhatsApp spend line, with E9).

**Open questions.** None. Crash reporting decided by D-022, cap by D-026, body logging by D-030, WhatsApp cap by D-059.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.8-01 | `packages/observability`: pino with PII redactor, request ids, OTel SDK setup for api/worker | M | T0.1-04, T0.1-13 | M0 |
| T0.8-02 | Trace propagation through pg-boss jobs and provider calls; span attribute conventions doc | S | T0.8-01 | M0 |
| T0.8-03 | Metrics: HTTP RED, queue depth/age, stage latency histograms, STT seconds, sync rejections, client upload-queue gauge | M | T0.8-01 | M0 |
| T0.8-04 | Deploy the self-hosted telemetry stack per 06-quality §8.1 inside the 02 §8.1.1 budget (Q-01 footprint check) + dashboards (pipeline, API, sync, queues, AI cost, host headroom); authenticated access only | M | T0.8-03, T0.6-02 | M0 |
| T0.8-05 | Alert rules in `infra/alerts/*.yaml` (every F0.8 rule incl. archive queue 25/50 %, `failed_count`, B2 key expiry, PowerSync slot WAL, container OOM and Postgres restart, connections > 70 %, host memory < 1.5 GB / swap-in, certificate, budgets, probe-credential misuse) + the security alert class (worker rule over `security_events`, always email plus push, dedupe per kind and device for 1 h) + owner delivery (push/email) with rate limiting, dedupe and a runbook link per alert | L | T0.8-04 | M0 |
| T0.8-06 | Native crash/error reporting to GlitchTip (D-022) on iOS/Android/desktop with scrubbing; dSYM/source-map upload in mobile (runner)/desktop CI | M | T0.8-16, T0.7-07 | M1 |
| T0.8-07 | `ai_usage` write path in `packages/ai` (with the `config_hash`, `fallback_depth`, `cached_tokens`, `ttft_ms`, `override_source` columns); late usage fetch for cancelled streams | S | T0.9-92 | M0 |
| T0.8-08 | Daily cost rollups per task/day/workspace (Cairo days) + reconciliation against OpenRouter activity | M | T0.8-07 | M1 |
| T0.8-09 | Usage UI (mobile/web/desktop): MTD vs the $50 cap (D-026), per-task table, per-day chart, top captures, optional EGP display rate; WhatsApp spend line vs $10 cap (D-059) shown once E9 records costs; ar/en | M | T0.8-08, T0.9-01 | M1 |
| T0.8-10 | Free external uptime checker (D-022) for prod + staging `/healthz` + backup/cron heartbeats (verify service and free-tier limits) | S | T0.6-06 | M0 |
| T0.8-11 | Scrub tests: logs/spans/crash reports never contain transcript text or PII (Arabic, Franco, phone, email, national ID fixtures) | S | T0.8-01 | M0 |
| T0.8-12 | Docs: `docs/ops/observability.md` (dashboards, alert meanings, GlitchTip projects, runbook links) | S | T0.8-05 | M0 |
| T0.8-14 | Production latency probe (06-quality §2.7), routine ≤ 10 runs/night of its own (all ops probes together ~20 runs/night, sized to fit the D-084 $10 cap, which wins over the run count, D-113); campaign by dispatch (reason + end date) ≤ 3 nights: worker cron 01:00–05:00 Cairo on the synthetic tenant with the probe credential (`T0.4-16`) and on the ops key only (`T0.8-18`), 60 s synthetic Egyptian-Arabic note through the real pipeline, discards runs overlapping deploys or real captures, nightly report; excluded from owner usage | M | T0.4-14, T0.4-16, T0.8-03, T0.8-18, T2.1-06 | M1 |
| T0.8-15 | `dawwen_reporting` role + `security_barrier` views for dashboards, CI test asserting `permission denied` on base tables | S | T0.6-04 | M0 |
| T0.8-16 | GlitchTip as a separate Coolify resource (D-022) on `errors.dawwen.toctive.com` (own Postgres, verify current requirements), projects per app × environment, Sentry SDK + PII `beforeSend` scrubbing in api/worker/web, source maps uploaded in CI | M | T0.6-02, T0.8-01 | M0 |
| T0.8-17 | Agent + TTS latency probe on the production synthetic tenant (06-quality §2.7): ≤ 5 scripted `agent.chat` turns per night in the routine slots (one spoken), TTFT and TTS first-audio in `ai_usage`, ≤ 3-night sign-off campaign (≈ 60 turns/night) by dispatch for 05 M2 exit 2; probe credential and ops key only | S | T0.8-14, T3.1-01, T3.3-01 | M2 |
| T0.8-18 | Ops spend isolation (06-quality §2.7.1, R-24): `ai_budgets` row for the production synthetic tenant with a hard cap (at 100 % probes/smoke skip AI and alert; never budget fallbacks), dedicated ops OpenRouter key selected by `tenants.synthetic` and a staging key, each with a key-level limit (one **$10/month ops cap** covering prod probes, deploy smoke and staging demos, D-084; the ops key's key-level limit enforces it, and staging draws on the same ops key/cap), key-selection unit test (owner tenant never on the ops key, synthetic tenant never on the prod key), routine vs campaign mode switch (dispatch with reason and end date, auto-return to routine), "ops" line on the cost dashboard, 80/100 % alerts (re-sized S → M in review r3; split into a key/budget half and a campaign-mode/dashboard/alerts half if it slips) | M | T0.4-14, T0.8-92 | M1 |
| T0.8-19 | Alert drill on staging (M0 exit 4-5): fire each rule once (DLQ, error rate, pipeline p95, disk, host free RAM, backup age and WAL lag, archive queue 25/50 %, certificate, budget thresholds, OOM kill, connections, each security kind), prove the uptime-checker and backup-heartbeat alerts by stopping the staging server and withholding a heartbeat, throw a test error in `api`, `worker` and web to GlitchTip; store the drill report (rule, fired-at, channel, dedupe result) in `docs/ops/drills/`; rerun after any rule change (AC 9, AC 11) | M | T0.8-05, T0.8-10, T0.8-16, T0.6-09 | M0 |
| T0.8-20 | Replay tests for `infra/alerts/*.yaml` (06-quality §8.3): fixture `security_events` streams per row of `infra/alerts/security.yaml` (each row fires once, dedupe 1 h per kind and device, below-threshold streams stay silent) and rule-file unit tests for the metric alerts; wired into `ci.yml` (AC 10) | S | T0.8-05, T0.4-11 | M0 |

---

## F0.9 Settings & AI model configuration UI

**Goal.** One settings area where the owner controls language, Egyptian time conventions, privacy, budget and —
per AI task — which model/provider runs it, with prices and eval scores in view (D-005).

**User stories.**
- As the owner, I set my city once and Dawwen knows prayer times, my work days and hours (every day by default) and
  Ramadan, so that plans and date phrases fit my real week.
- As the owner, I switch the model behind "extract items" to a cheaper one and see its eval score and cost before
  saving, so that I control quality and spend.
- As the owner, I paste a speech-provider key once and it is stored encrypted and never shown again, so that keys
  can't leak from my phone.

**Behavior.**
- **Entry and first run.** Settings is reached from the أنا tab → النظام (phone tabs Today · Inbox · Workspaces ·
  دوّن · أنا, D-063) and the sidebar on web/desktop. First-run setup is owned by **F4.7** (D-064: a < 2-min quick start,
  progressive "كمّل الإعداد" setup cards, and later a guided voice interview); every setup step writes through the
  same `settings.update` commands and deep-links into the section below, so a skipped step is finished here.
- **Information architecture** (two-pane on tablet/web/desktop via `ListDetail`/`Pane`, D-100; stacked on phone; searchable): Account, devices &
  app lock (F0.4) · Language & region · Time & prayer · Workday & energy · Notifications (owned by F4.3/F3.7; linked;
  **the single home of quiet hours**) · Workspaces (owned by F4.1; linked) · Capture (F1.x options: auto-stop, local
  audio keep-days, car mode, widget privacy, hotkeys on desktop, email-in addresses, meeting-recording notice F8.4) ·
  Accessibility & feedback · Privacy & data (AI data policy, retention, agent history, export, deletion — F0.10) ·
  Agent (persona form of address) · AI models · AI usage & budget (F0.8) · About (version, licence AGPL, source link).
- **Language & region:** UI language (F0.3), numerals (default **Western `latn`**, Arabic-Indic as the option,
  D-062), theme, timezone (default `Africa/Cairo`; device-zone change prompts "إنت مسافر؟ نغيّر التوقيت؟" instead of
  silently switching), week start (default **Saturday**, D-036), day boundary for "بكرة" (default **Fajr**, option
  midnight, D-037; the explanation chip in F2.4 states which rule applied).
- **Time & prayer:** city from the offline Egyptian governorate/city picker, or derived from device location
  (coarse, opt-in) **converted to a city on the device; only the city is stored or sent** (D-042) — the same city
  feeds prayer times and the opt-in brief weather; prayer method (default Egyptian General Authority of Survey), Asr
  juristic method (Shafi default), live preview of today's five prayer times from `core/time/prayer`; weekend days
  (default Fri+Sat, multi-select; display and phrase-only, never limits availability or planning, D-097); Egyptian holidays (built-in list, Hijri-computed Islamic holidays, pending decree
  moves to confirm, D-041; owned by F2.4/F7.2, shown here); brief time; close-day time; weekly review slot (default
  **Friday**, D-039; owned by F6.1, linked). Quiet hours are a link to Notifications.
- **Religious features (D-038):** one master switch `religious_features_enabled`, **on for the owner's tenant** (set
  by the single F4.7 onboarding choice for future users, who choose for themselves), plus per-feature toggles in
  `religious_prefs.features`: prayer anchors (F5.6), Jumu'ah block, Ramadan mode `auto`/`on`/`off` (F7.2; Ramadan lite
  per D-040), religious habit templates (F7.3) and Ramadan stats (F7.6). Turning the master switch off hides all of
  them without deleting their settings.
- **Workday & energy (D-097):** `time_prefs.work_days` (**default all 7 days**, multi-select) and work hours per
  weekday (**default 09:00-21:00**, editable here and in onboarding), with **per-workspace overrides** (a workspace
  may use its own days/hours, e.g. a restaurant's opening hours); future tenants pick their own week in onboarding
  (F4.7). Replaces the former five-day 09:00-17:00 engineering default. Energy profile per hour (high/med/low) used by
  F5.5.
- **Notifications (summary; owned by F4.3/F3.7):** push previews **full content by default** with a switch to minimal
  (D-043); volume **moderate** — up to ~12 pushes/day, one confirmation push per capture to the capturing device only (none for WhatsApp captures,
  whose in-chat reply is the confirmation, D-076), nudges only in the owner's window (default **09:00–22:00 every day**,
  editable here and in onboarding, D-079; **rituals are not gated by this window: the morning brief (08:00), close-the-day
  and weekly review fire at their own configured times, D-099**); reminders, nudges and rituals go to **all** the owner's devices and dismissing
  on one clears the others (D-078); ritual pushes (morning brief, close the day, weekly review) are always reserved and
  heavy days batch the remaining confirmations into one "N more saved" push (D-077) (D-044); long personal content (monthly letter, Wrapped, future letters) by email and/or WhatsApp-to-self,
  both opt-in (D-048) and **link-only (D-103)**: the message carries a link into the app, never the content; the
  monthly letter has one extra opt-in to include its text; future letters and Wrapped are always link-only; no audio
  attachments. The summary also says why some confirmations look different (F4.3 Behavior and AC 12–14):
  past the daily budget they update one collapsed notification ("اتسجّل 7 حاجات") instead of adding new ones, and
  during focus, quiet hours, the post-adhan window or a close-day brain dump they arrive silently, collapsed per
  session; the line links to F4.3's help page.
- **Accessibility & feedback:** in-app text scale (on top of OS dynamic type), reduced motion (default: follow OS),
  haptics on/off, earcons for record start/stop/saved, spoken confirmations ("تمام، اتسجّلت") outside car mode,
  high-contrast theme. Stored in a device-local preference (per device), except spoken confirmations, which sync.
- **«بلّغ عن مشكلة» / Report a problem (M1, `T0.9-16`).** An action in capture detail (F1.1 `T1.1-13`; wrong
  transcript, wrong filing) and in Settings → About, so a bad capture reaches the tracker with context during the M1
  dogfood gate without leaving the app. The sheet offers two destinations. (1) **GitHub issue draft** (opened in the
  system browser; the repo is public, D-006): template `dogfood-capture` pre-filled with **ids only** (capture id,
  app version and build, platform/OS, device model, locale, sync state, pipeline stage/state) and **never any
  content**, with no tick to add it. (2) **Private note in Dawwen:** a plain note item tagged `dogfood-capture` in the
  Inbox (no workspace), same ids; here the owner may tick «ضيف النص / include transcript» (default
  off) because it stays in his own data. Free text from the owner is added in either case. No telemetry is sent
  silently.
- **Agent (المساعد):** form of address for «دوّن» (default informal «إنت», D-034), **grammatical gender of address**
  (`user_settings.address_gender`: `male` / `female` / unset, optional, D-101; scalar next to `locale`, because UI catalogs
  need it as much as the agent), reply voice and speed (`ai_prefs`, owned by F3.3; linked). The field is **never seeded** (not for the owner either; the bootstrap CLI has no flag for it) and is **asked once in onboarding** (F4.7 `T4.7-11`,
  next to the name, skippable) and stays editable here; unset selects the neutral rephrasings of F0.3. It is part of
  the account export and is erased with the account (D-101). It drives every gendered
  second-person string: F0.3 catalog `select`, server-rendered pushes/emails, and the agent and other generative
  prompts' verb/pronoun agreement (E3 F3.1 Behavior 4, `T3.1-20`, 03-ai §5.3 read this field).
- **AI models** (03-ai §1.7): one row per task key with a bilingual label and purpose; current chain with a badge
  per layer (code default / env / tenant override); model picker filtered by required capabilities, showing price,
  context length, ZDR/batch flags and the **last eval score for this task** or a "not evaluated" warning; drag to
  reorder fallbacks (≤ 3); params (temperature, reasoning, max tokens within the task budget); prompt version
  (read-only); last-30-days cost, p50/p95, error and fallback rates; "Try this model" on a stored synthetic sample;
  "Reset to default"; "a better default is available" hint. Saving an unevaluated model requires explicit
  confirmation. Speech tasks show provider-qualified ids (`openrouter:…`, `elevenlabs:…`).
- **Speech providers:** enable/disable dedicated providers; key fields are write-only (masked, "replace key"),
  stored in `tenant_secrets`, never synced; "Test connection" runs a 3-second Arabic sample.
- **Privacy & budget:** the AI data policy (D-027) is shown, not optional: providers that train on prompts are never
  offered for any task, and third-party content (forwarded WhatsApp/email, shared files, meeting audio of others)
  always goes to zero-data-retention providers only. An optional "strict privacy" toggle extends ZDR-only routing to
  the owner's own content too, with a clear list of consequences (fewer models, no batch discount). Monthly cap
  (default **$50**, D-026), alert thresholds 50/80/100 %, degrade policy summary ("التسجيل عمره ما يقف"); WhatsApp
  spend cap (default **$10**, D-059); debug body logging opt-in, encrypted, 7-day purge (D-030); agent conversation
  history kept **1 year** (setting) and **excluded from Q&A search unless the owner opts in** (D-047); raw audio
  retention (default 30 days per workspace, D-046; F0.10).
  **Sensitive facts (D-102):** a list of the owner's sensitive facts (D-090) with a per-fact switch «دوّن يقدر يستخدمها»
  / "AI may use this" (**off by default**); sensitive facts are excluded from every AI context (extraction, agent,
  planning, brief, Q&A) unless the switch is on, and a fact with the switch on is sent **only to ZDR providers**
  (D-027). Turning it on shows what it will be used for and is audited; turning it off takes effect on the next run.
- **App lock (D-045):** on by default, after 5 min in the background; capture without unlock stays possible (F0.4).
  The section edits the synced default (`security_prefs`) and offers "على الجهاز ده بس" for a device-local override
  (F0.4).
- **Permissions:** AI config, keys, budget and privacy are owner-role only and **never exposed as agent tools**
  (03-ai §7.1 tier T4); all changes are written to `action_groups` with `source='ui'`.
- **Sync & side effects:** `user_settings` is synced and edited offline; AI config is server-only and requires a
  connection ("الإعدادات دي محتاجة إنترنت"). Changing timezone, location, weekend, work days/hours, prayer method, brief/close times
  or Ramadan mode emits a `settings.changed` event that recomputes `scheduled_runs` (02-architecture §7.2).

**Data.** `user_settings` scalars (`locale`, `timezone`, `numerals`, `theme`, `religious_features_enabled`, and
`address_gender`, stored `m`/`f`/NULL and exposed as `male`/`female`/unset) and groups
`time_prefs`, `planning_prefs`, `notify_prefs`, `religious_prefs`, `ai_prefs`, `capture_prefs`, `security_prefs` (02 §2.14.2, written
only by `settings.update {group, patch}`), `ai_task_config`, `ai_budgets`,
`tenant_secrets`, `retention_policies` (link), `scheduled_runs` (recompute), `action_groups`/`action_log`, and
`ai_model_catalog` (02 §2.11, ADR-16: reference data under the system tenant with RLS variant `system_readable`;
columns `model_id`, `kind`, `capabilities`, `price`, `context_length`, `has_batch`, `has_zdr`, `first_seen`,
`last_seen`, `deprecated_at`; written only by the `ai.catalog.sync` job), read by the model picker and by the
`GET /v1/ai/models` filter.

**AI.** Reads the registry (`packages/ai` `resolveTask`) for all task keys; "Try this model" runs the selected task
with a per-request override (`override_source='settings_try'`, owner only). No new task keys.

**Edge cases.**
- A tenant override references a model that the daily catalog sync marks deprecated: row shows a red warning; runtime
  already falls back (03-ai §1.3 step 2).
- Owner picks a non-ZDR model while strict privacy is on: picker hides it; if strict mode is turned on later,
  conflicting overrides are listed for fixing.
- Location denied: the city picker is shown once (default Cairo 30.0444, 31.2357 until chosen); coordinates from the
  device are never stored or sent, only the chosen/derived city (D-042).
- Owner turns the religious master switch off: prayer anchors, Jumu'ah block, Ramadan mode, religious habit
  templates and Ramadan stats stop affecting plans and nudges immediately; per-feature values are kept for when it is
  turned on again (D-038).
- Days off changed (e.g. `work_days` without Friday, so Friday is derived as a day off): shading and day-off phrasing follow;
  planning availability follows `work_days` via `effectiveWorkWeek(user, workspace)` (D-097); "آخر الأسبوع" stays the last
  day of the Sat-Fri week (Friday, D-098); past plans unchanged.
- Settings edited on two devices offline: field-level LWW (F0.5).

**Acceptance criteria.**
1. (M1) Given the owner selects Alexandria, then today's prayer times shown match `core/time/prayer` for Alexandria's
   coordinates and the brief schedule is recomputed within 1 min (scheduled_runs updated).
2. (M1) Given the owner sets `extract.items` primary to a model lacking `structured`, then the picker does not offer it
   and the API rejects a crafted request with `E_MODEL_CAPABILITY`.
3. (M1) Given a model with no eval result, when saved, then a confirmation dialog appears and the save is audited.
4. (M1) Given an ElevenLabs key entered, then the API stores it in `tenant_secrets` encrypted, subsequent reads return
   only "set/not set", and the key never appears in synced tables or logs.
5. (M2) Given the agent is asked "غيّر الموديل بتاع الاستخراج", then it explains this can only be done in Settings and
   offers a deep link; no tool exists to do it.
6. (M1) Given the UI in Arabic, all settings screens pass RTL visual tests and axe checks.
7. (M1) Given a fresh owner tenant, then `numerals='latn'`, `week_start=6` (Saturday), `day_rollover='fajr'`,
   `religious_features_enabled=true` with every religious feature on, `address_gender` unset (never seeded, D-101),
   `work_days` = all 7 with work hours 09:00–21:00 (D-097), nudge window 09:00–22:00, app lock on at 5 min, AI cap $50,
   WhatsApp cap $10, push previews full, audio retention 30 days, agent history 365 days and agent-history Q&A opt-in
   off (D-026, D-036…D-038, D-043, D-045…D-047, D-059, D-062, D-079, D-097).
8. (M1) Given the model picker for a task that processes third-party content (e.g. `parse.email`, extraction in
   quarantine mode), then only ZDR providers are listed and the API rejects a crafted non-ZDR choice with
   `E_MODEL_POLICY`; given any task, a provider flagged as training on prompts is never listed (D-027).
9. (M1) Given device location allowed, when the city is derived, then the request log and synced `user_settings` contain
   only the city id/name, never coordinates finer than the city (D-042).
10. (M1) Given capture detail of a wrongly transcribed capture, when the owner taps «بلّغ عن مشكلة» and chooses the
    GitHub draft, then the system browser opens a `dogfood-capture` issue draft containing the capture id, app
    version, device and pipeline state and **no transcript or text of the capture**, even if the transcript tick is on
    for the private-note destination; given the private note, then an item tagged `dogfood-capture` exists with the
    ids and, only when ticked, the transcript.
11. (M2) Given a fresh owner tenant, then Workday & energy shows all 7 days at 09:00-21:00; given a workspace override
    (Sun-Thu 10:00-18:00), then planning and nudges for that workspace's items follow the override while other
    workspaces keep the default; given an onboarding for a future tenant, then the week is chosen explicitly (D-097).
12. (M1) Given a ritual time (morning brief 08:00) outside the 09:00-22:00 nudge window, then the brief still fires at
    08:00 and a nudge scheduled at 08:30 does not (D-099).
13. (M2) Given a sensitive fact with "AI may use this" off, when extraction, the agent, planning and Q&A run, then the
    fact appears in none of their prompts (context-capture assertion); given the switch on, then it appears only in a
    ZDR-routed call; given the switch turned off again, then the next run excludes it (D-102).
14. (M1) Given `address_gender` unset, then every gendered string renders its neutral form, and given an export of the
    account, then the field is present; given account deletion, then it is erased (D-101).

**Tests.** Unit: settings zod schemas, config merge/validation, scheduled-run recompute trigger. Integration: `GET/PUT
/v1/ai/config` validation (catalog, capabilities, owner-only), secrets write-only, "Try this model" with fake
provider. E2E: Playwright settings flows ar/en (change city, change model, reset), Maestro on iOS/Android for
language/time sections. Eval: agent suite case asserting no T4 tool (03-ai §6.2 agent slice).

**Dependencies.** F0.2, F0.3, F0.4, F0.5, F0.8; T0.9-91 and T0.9-92 (registry, client); T0.9-90 (catalog).

**Milestone.** M1 (Language/region, Time & prayer incl. religious toggles, Accessibility & feedback, Privacy &
budget, AI models); M2 (Workday & energy); later sections are added by their features.

**Open questions.** None. Paid speech providers allowed (D-024, D-025; TTS cost rule D-105); AI data policy D-027
(sensitive facts D-102); defaults per D-026, D-030, D-034, D-036…D-039, D-042…D-047, D-059, D-062, D-097, D-099,
D-101, D-103.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.9-01 | Settings shell: IA, two-pane/stacked layouts, settings search, deep links (`dawwen://settings/<section>`), ar/en | M | T0.2-07, T0.3-02 | M1 |
| T0.9-02 | Language & region section: language, numerals (`latn` default, D-062), theme, timezone with travel prompt, week start (Saturday, D-036), day boundary (Fajr, D-037) | S | T0.9-01, T0.3-04 | M1 |
| T0.9-03 | Time & prayer section: offline Egyptian city list, on-device location → city (only the city stored/sent, D-042), prayer method/Asr, live prayer preview, weekend days, holidays view (D-041), brief/close times, weekly-review slot link (Friday, D-039), quiet-hours link to Notifications | M | T0.9-01 | M1 |
| T0.9-04 | Workday & energy section (D-097): `time_prefs.work_days` (default all 7) + work hours per weekday (default 09:00-21:00), per-workspace overrides, hourly energy profile editor; AC 11 | M | T0.9-01 | M2 |
| T0.9-05 | `settings.changed` event → `scheduled_runs` recompute hook (worker), with tests across DST change dates for Africa/Cairo | S | T0.5-06 | M1 |
| T0.9-06 | AI config API: `GET /v1/ai/models` (catalog filtered by capability; 02 §4.1), `GET/PUT /v1/ai/config` with validation, eval-score join, owner-only, audit; schedule `syncCatalog()` daily in the worker as `ai.catalog.sync` with the alert of 03-ai §1.6 | M | T0.9-91, T0.9-90 | M1 |
| T0.9-07 | AI models UI: task list, chain badges, capability-filtered picker with price/context/ZDR/batch/eval score, fallback reorder, params, reset, unevaluated-save confirm | L | T0.9-06, T0.9-01 | M1 |
| T0.9-08 | "Try this model" on stored synthetic samples: server run with per-request override, side-by-side output, cost/latency | M | T0.9-06, T0.9-92 | M1 |
| T0.9-09 | Speech providers section: enable toggles, write-only keys into `tenant_secrets`, connection test with a 3 s Arabic sample; picker notes the TTS cost rule (D-105: in-envelope voice everywhere, premium morning-brief voice only when a named cost lever pays for it, never silently above the D-026 cap) | M | T0.4-10, T0.9-06 | M1 |
| T0.9-10 | Privacy & budget section: AI data policy display (D-027: no training providers; third-party content ZDR-only) + optional strict-ZDR toggle with conflict report, $50 cap/thresholds (D-026), $10 WhatsApp cap (D-059), debug-logging opt-in (D-030), agent history retention + Q&A opt-in (D-047), app-lock summary (D-045); server-side `E_MODEL_POLICY` check in the config API | M | T0.8-92, T0.9-01, T0.9-06 | M1 |
| T0.9-11 | Tests: Playwright + Maestro settings flows ar/en; integration for owner-only and secret handling; agent-tool catalog excludes T4 | M | T0.9-07 | M1 |
| T0.9-12 | Docs: user help "اختيار الموديلات" / "Choosing models" and developer guide "adding a task key to Settings" | S | T0.9-07 | M1 |
| T0.9-13 | Religious features section (D-038): master switch (on for the owner tenant) + per-feature toggles (prayer anchors, Jumu'ah block, Ramadan mode, religious habit templates, Ramadan stats) in `religious_prefs`; F4.7 onboarding choice writes the same fields | S | T0.9-03, T0.5-17 | M1 |
| T0.9-14 | Accessibility & feedback section: text scale, reduced motion, haptics, earcons, spoken confirmations, high contrast (device-local vs synced split) | S | T0.9-01, T0.2-11 | M1 |
| T0.9-15 | Agent section (المساعد): form of address (default «إنت», D-034), address gender (`male`/`female`/unset → neutral; never seeded, asked once in F4.7) + links to reply voice/speed (F3.3); the field itself, its zod schema lands in M0 with `T0.5-17` so F0.3 catalogs and F4.7 step 1 can use it from M1 | S | T0.9-01 | M2 |
| T0.9-16 | «بلّغ عن مشكلة» sheet (capture detail + Settings → About): ids-only GitHub issue draft via `dogfood-capture` issue template (added to `T0.1-09` templates; no content, public repo) and private in-app note tagged `dogfood-capture` with optional transcript tick; AC 10 | S | T0.9-01, T0.1-09 | M1 |
| T0.9-17 | Sensitive-facts AI switch (D-102): per-fact "AI may use this" list in Privacy & data (default off, audited), the AI-context exclusion filter shared by extraction/agent/planning/brief/Q&A (context-capture test, AC 13), ZDR-only routing for opted-in facts; the fact-side column is the F3.6 migration (02 owner) | M | T0.9-10, T0.5-17 | M2 |

---

## F0.10 Data export/import & account deletion

**Goal.** The owner can take all data out in an open format, bring it back into a fresh instance or import from
Todoist, Google Keep and Notion (D-069), control how long audio, transcripts and agent conversations are kept, and
delete a person, a workspace or the whole account completely.

**User stories.**
- As the owner, I download everything (items, transcripts, audio, attachments, people facts) as a zip I can read
  without Dawwen, so that I'm never locked in.
- As the owner, I bring my old Todoist tasks, Google Keep notes and Notion pages into Dawwen, so that I can start
  with what I already have.
- As the owner, raw audio is deleted 30 days after it was understood unless I change it per business, so that I keep
  only what I need.
- As the owner, when I delete my account it's really gone (after a grace period I can cancel), so that I can trust
  a privacy promise.

**Behavior.**
- **Export coverage from M1 (DoD §10.2 #7).** Every table's registry entry (`packages/db/src/registry.ts`, `T0.5-17`)
  carries its export mapping (JSONL file, Markdown renderer if any, object-key columns) from the milestone the table
  ships in. `T0.10-14` (M1) builds the export **serializer** (`packages/db/export`, the library the M7 job reuses)
  and an executable coverage harness that runs in CI on whatever tables exist: (1) a registry check fails if a
  user-data table has no export mapping; (2) the seeded tenant is exported and every JSONL file is validated against
  the JSON Schema generated from the registry; (3) per-table row counts and a content hash match the source tenant;
  (4) a **test-only restore** (`packages/testing`) loads the export into an empty database with the **same ids** (no
  remap) and the compare passes. Features prove "included in export" by passing this harness. The production importer
  with id remap (`T0.10-07`, `T0.10-11`) and the full remapped round trip (`T0.10-08`) are M7, together with the
  export UI and archive packaging.
- **Export** (02-architecture §9.4): worker job `export.build` produces `t/{tenant_id}/exports/{id}.zip` with
  `manifest.json` (format version, created_at, tenant, sha256 per file), `data/<table>.jsonl` for every
  user-data table (synced and server-only content tables incl. `memory_facts` and people, D-052, with sensitive facts marked with their per-fact AI-use flag, D-090/D-102; `address_gender` included, D-101; never secrets,
  sessions or `ai_usage` raw provider ids), `markdown/<workspace>/<project>/<item>.md` (human-readable, Arabic file
  names transliterated-safe and kept UTF-8), `audio/<capture_id>.<ext>`, `attachments/…`. Scope: whole tenant or one
  workspace. Large exports stream (multipart) to avoid worker memory spikes.
- **Export download.** The **archive** lives 7 days (object lifecycle); there is no 7-day link. Download goes through
  `GET /v1/exports/:id/download`, which requires a signed-in session plus recent re-authentication (≤ 10 min) for
  account-scope exports, and returns a single-use presigned URL valid ≤ 15 min (02 §8.3). The push and the email
  (Resend, D-020) contain only a deep link to the Export screen, never the object URL. Each download is recorded in
  `data_exports` (count, `device_id`, at) and shown in the activity log.
- **Import of Dawwen's format** (D-069) into an **empty** tenant. The archive is untrusted input even when it is the
  owner's own export. **Archive hardening before any write:** entries with absolute paths, `..` segments, symlinks or
  names outside the manifest are rejected (zip-slip); limits per archive (tunable server-side): ≤ 20 GB uncompressed,
  ≤ 100:1 compression ratio per entry, ≤ 200,000 entries, ≤ 2 GB per entry, per-table row limits from the registry;
  the manifest and every sha256 are verified first. Then a dry-run report (counts per table, conflicts), then import
  with **every id remapped** to a new UUIDv7 through `T0.10-11` (FKs, object keys, embeddings rewritten), inside one
  job with resumable checkpoints. **Live rows are created only through `core` commands** executed server-side
  (`source='system'`, actor = the importing user), so args schemas, invariants and server-owned column rules apply as
  for any write; `created_by` is forced to the importing user with a `ref` to the import job. The archive's
  `action_groups`/`action_log` are **not** replayed: they go to a read-only `imported_history` table shown in item
  history and never used by undo (02 §3.4 rule 13 stays intact). Audio is re-uploaded to object storage; embeddings
  and aliases are rebuilt by jobs; no AI reprocessing unless requested.
- **Importers for common apps (D-069):** Todoist (export/API backup format: projects, sections, tasks with due
  dates, priorities, labels, comments), Google Keep (Google Takeout JSON: notes, checklists, labels, attachments) and
  Notion (Markdown/CSV export: pages → notes, database rows → items when a status/date column is mapped) (verify each
  format at build time). Imports run into an existing tenant: the owner maps each source project/label/page tree to a
  workspace (or "شخصي"), sees a dry-run preview, and the import creates items through `core` commands in one
  undoable action group per import, with the source traced through `import_jobs`. **Trust:** imported text was
  written in another app, possibly by other people (shared Notion pages, Todoist comments). Provenance uses the 02
  §2.4 enum: by default items are created with `provenance='external'` and `tainted_fields={title, body}`, so they
  taint per 02 §9.3 rule 2 / §9.3.1 and any model call on them is ZDR-only (D-027). On the preview the owner may tick
  "دي ملاحظاتي أنا" per source; that source's items are created with `provenance='import'` (02 §2.4: the owner's own
  data from another app, trusted like `user`; used **only** for owner-attested sources), no tainted fields, and
  normal routing. The choice is stored per source in `import_jobs` and shown in item history. Nothing is sent to AI
  unless the owner taps "فهّمهم" afterwards (then normal extraction with budget; ZDR-only for `external` rows). Priorities map Todoist p1…p4 →
  Dawwen 1…4; dates map to Africa/Cairo; unknown fields go into the item body.
- **Retention:** `retention_policies` per tenant and per workspace per 02 §9.4.1: `audio_days` (**default 30, D-046**),
  `transcript_days` (until deleted), `agent_message_days` (**365, D-047**), `whatsapp_raw_days` (30),
  `email_raw_days` (30). **Failed or stuck captures (D-110):** the owner's own audio of a capture that is `failed` or
  stuck is **kept until it is processed or the owner discards it** (the 30-day clock starts only after successful
  processing, D-046), shown in a "تسجيلات محتاجة تتعالج" list with Retry and Discard; **third-party audio** (meeting
  audio of others, forwarded voice notes) is purged **30 days after receipt** even if unprocessed, and the capture
  keeps its failed state without audio. Future-letter audio is kept until delivery + 1 year unless pinned (D-046); **meeting audio cannot be pinned** and follows
  the 30-day audio rule, while its transcript, decisions and action items are kept (D-089). Daily
  `retention.apply` deletes object-store audio (all versions, plus a replica purge, 02 §8.2) and sets
  `captures.audio_deleted_at` so the UI says "الصوت اتمسح بعد 30 يوم حسب إعداداتك". Audio is never deleted before
  `processing_state ∈ {filed, needs_review}` (principle 2). Every purge also writes an `ops.erasure_log` entry (below).
- **Erasure ledger (`ops.erasure_log`, from M1, `T0.10-19`).** A restore must never bring erased or purged data back
  (D-053, D-046). **02 §2.1.1 is the single authoritative definition** of the table (columns, kinds, grants,
  retention); this file does not restate its columns. Every erasing path appends one content-free row per erased
  entity: `retention.apply`/`retention.purge` and the owner's immediate purges (`T0.5-19`, reason `owner_request`)
  (M1), `person.erase` (M3), workspace and account deletion (M7). The kind `item_purge` covers the
  Recently-deleted purge and items removed by a person full purge. The table is in
  schema `ops`, outside tenant RLS, `dawwen_ops` `INSERT`/`SELECT` only, and is **not** removed by `deletion.execute`.
  Each write is also appended to an off-database JSONL copy (separate B2 bucket per environment, versioned, object
  lock where B2 supports it (verify)), because a PITR rolls the table back too. After any PITR or object restore,
  `ops:erasure-replay` re-applies every entry newer than the restore point from the union of both copies,
  idempotently, before the API opens (F0.6, `T0.6-12`). **Schema parity:** one shared zod schema generated from the
  02 §2.1.1 definition is used by the writer, the JSONL appender and the replay reader; a CI test fails when the
  table, the JSONL line shape or the reader diverge (`T0.10-19`).
- **Person erasure (D-053):** scope, steps, grace period and placeholder are defined only in **02 §9.6(c)**
  (`T0.10-13`); sensitive facts stored by the owner's explicit act (D-090) are included in export and erasure like any
  other fact (their AI-use flags go with them, D-102; `address_gender` is erased with the account, D-101), and a WhatsApp opt-out or erasure applies across all of the tenant's Dawwen WhatsApp channels (D-088);
  E0 adds only the ledger write: one `person_erase` row, plus one `item_purge` row per item removed
  by a `full` purge, to `ops.erasure_log`.
- **Provider teardown (before any hard delete; `T0.10-20`).** Deleting `tenant_secrets` removes Dawwen's ability to
  revoke access the tenant created, so `deletion.execute` (account scope), workspace deletion (providers linked only
  to that workspace) and the calendar and bridge disconnect actions (F4.6, F9.3) share one idempotent teardown runner;
  each integration registers a handler: **Google and Microsoft OAuth** (calendar and sign-in grants): revoke the
  tokens at the provider; **Google watch channels and Microsoft Graph subscriptions**: stop/delete them, so providers
  stop pushing webhooks; **Sign in with Apple**: revoke the token (required on account deletion, verify); **WhatsApp
  Cloud API**: delete/de-register the app's webhook subscription for the number; **WhatsApp bridge**: log the linked
  device out and wipe the session volume (otherwise the owner's WhatsApp stays linked); **Expo push tokens and capture
  credentials**: revoked. Credentials only the owner can revoke are listed to him in the deletion email and on the
  completion screen: the **CalDAV app password**, the **Meta system-user token**, the Cloudflare Email Routing address
  for `in.dawwen…` and any grant that could not be revoked. Each handler retries with backoff for up to 6 h before the
  hard delete starts; the result per provider (`revoked` / `failed` with an error class / `owner_action_required`) goes
  into the content-free completion record. A provider that is still down after the retry budget does not block the
  deletion (D-116: the privacy promise outranks a third party's outage): it is recorded `failed` and the owner is told
  what to revoke by hand, listed as "revoke it yourself", because the only copy of the credential is destroyed with the
  account.
- **Account deletion:** requires recent re-authentication; creates `deletion_requests` (scope `account`,
  `execute_after` = +7 days), signs out other devices, emails and pushes a cancel deep link; reminder at T−24 h; then
  `deletion.execute` runs the provider teardown above and only afterwards hard-deletes all rows by `tenant_id` in dependency order, deletes the object prefix
  `t/{tenant_id}/` **including noncurrent versions** and the B2 replica copies, triggers PowerSync storage cleanup,
  revokes devices and push tokens, removes the tenant's samples from the private eval bucket `dawwen-evals` (by the
  sample manifest's `tenant_id`), optionally deletes the Dawwen-created external calendar events (the separate
  "Dawwen" calendar, D-068) when the owner ticks that box, and writes a content-free completion record (id,
  timestamps, row counts, per-provider teardown result) kept for audit. A `tenant_delete` row goes into `ops.erasure_log`; the restore runbook replays
  the ledger after any PITR or object restore so a restored backup never brings a deleted tenant back. Backups age out within the PITR window (≤ 6 months for monthly fulls); the privacy page says so and
  lists processors and their retention (OpenRouter and its upstream providers, STT/TTS vendors, Meta WhatsApp, Expo
  push/APNs/FCM, Resend, Cloudflare Email Routing, Backblaze B2, GlitchTip self-hosted; 02 §9.6).
- **Workspace deletion:** archive is the default action (F4.1); "Delete permanently" creates a `scope='workspace'`
  request with the same 7-day grace, runs the provider teardown for providers linked only to that workspace, and
  deletes that workspace's items, projects, captures, audio, aliases and embeddings; tenant-level people linked to other workspaces are kept. Writes a `workspace_delete` row to
  `ops.erasure_log`.
- **Data protection (D-055: no legal review budgeted).** The PDPL 151/2020 spike (`T0.10-10`) is desk research
  recorded with "(verify)" marks, not legal advice; the processor register and data-category map (`T0.10-12`) are
  built from it before M4.
- Export, import, erasure and deletion are UI-only actions (03-ai tier T4) available on mobile, web and desktop.

**Data.** `data_exports` (+ download log), `deletion_requests`, `retention_policies`, `captures.audio_deleted_at`
(merged in 02 §2.5), `ops.erasure_log` (02 §2.1.1, replacing `ops.deleted_tenants`; shape defined there only; `dawwen_ops`
INSERT/SELECT only, §9.2 grants; register row `T0.10-19`, M1; plus its off-database B2 copy; the 02 merge is
requested by review r2 #13), `imported_history` (read-only per-tenant copy of an imported archive's audit rows,
never used by undo; 02 §2.9), `import_jobs` (02 §2.12; each `mapping` entry also
carries the source's trust choice `external`/`import`), `items.provenance` (`import`/`external` for app imports,
02 §2.4), `captures.deleted_at` (02 §2.5, F0.5 Recently deleted),
every tenant table (export/delete via the registry), object storage prefixes (02-architecture §8.3), eval bucket
sample manifests.

**AI.** None for export/deletion. App imports call no AI unless the owner asks for understanding afterwards (normal
`extract.items` path, budget applies).

**Edge cases.**
- Export requested while captures are still uploading: manifest lists them as `pending_upload` (audio remains on the
  device); UI warns.
- Import of a Dawwen export into a non-empty tenant: refused with `E_IMPORT_TENANT_NOT_EMPTY` (v1); app importers
  always target an existing tenant.
- The same Dawwen export imported twice into two tenants on one instance: no primary-key collision (id remap).
- Re-running a Todoist import: items already imported (matched by the source id kept in `import_jobs.source_ids`)
  are skipped, not duplicated.
- Export format version older than the importer: migrations of the format are versioned; unknown newer versions are
  refused with a clear message.
- Deletion requested while a device is offline: on next contact it receives revocation and wipes local data after
  showing a notice (F0.4 remote wipe).
- Retention set shorter than an audio file's pending processing: deletion waits until processed. A failed capture of
  the owner's own audio is never auto-deleted (D-110); third-party audio is purged at 30 days regardless.
- Arabic/emoji in Markdown file names: sanitize to safe characters, keep the original title inside the file.
- A backup restored after an account deletion: the erasure-ledger replay deletes the tenant again before the API
  opens; the same holds for a person erased or audio purged after the restore point.
- A Dawwen archive edited by hand to carry `action_log` rows or server-owned values (e.g. `processing_state='filed'`
  for a capture without a transcript): audit rows land only in `imported_history`; live rows pass the `core` command
  checks or the import stops with a per-row error report.

**Acceptance criteria.**
1. (M7) Given a seeded tenant, when exported and imported into an empty instance, then all items, people, facts, goals,
   transcripts and audio checksums match **modulo the id remap**, and Markdown files open with correct Arabic text.
2. (M1) Given `audio_days=30` (default, D-046), when `retention.apply` runs on day 31 after filing, then the audio
   object and its noncurrent versions are gone, the transcript remains, and the capture shows the retention notice.
3. (M7) Given an account deletion request, when cancelled on day 3, then nothing is deleted and devices can sign in
   again.
4. (M7) Given an account deletion executes, then a completeness check finds zero rows with that `tenant_id` in every
   table, zero objects or object versions under `t/{tenant_id}/`, zero replica objects, and zero eval samples with
   that tenant id.
5. (M7) Given the agent is asked to export, import, erase a person or delete data, then no tool is available and it
   points to Settings.
6. (M7) Given an export is ready, then the email and push contain no object URL; a download without recent
   re-authentication is refused; the presigned URL expires ≤ 15 min after issue and works once.
7. (M7) Given a restore drill from a backup taken before an account deletion, when the erasure-ledger replay runs, then
   the tenant is removed again before the restored API accepts traffic.
8. (M7) Given a Todoist export with 3 projects and 50 tasks (p1…p4, due dates, labels), when imported with a project →
   workspace mapping, then 50 items exist with mapped priorities, Cairo-dated due dates and tags, all in one undoable
   action group, and no AI call was made; re-running the import creates no duplicates.
9. (M3) Given a person with facts, WhatsApp messages and mentions in 4 owner items, when `person.erase` runs, then the
   profile, contacts, facts and messages are gone and the 4 items remain with the name redacted (D-053).
10. (M1) Given a feature table added in M2 without an export mapping, when CI runs, then the registry export check
    fails.
11. (M3) Given `person.erase` ran after the last backup, when a drill restores that backup and the `ops.erasure_log`
    table row was lost with the PITR, then replay finds the entry in the off-database copy and the person's profile,
    facts and messages are gone again before the API opens (D-053).
12. (M7) Given a Dawwen archive containing a `../../etc/x` entry, a symlink, or an entry with a 1,000:1 compression
    ratio, then the import is refused before any write, naming the rule.
13. (M1) Given the seeded tenant, when the `T0.10-14` harness runs, then every user-data table's JSONL validates
    against its schema, row counts and content hashes match the source, and the test-only restore into an empty
    database compares equal.
14. (M7) Given a Todoist import with two sources, one ticked "دي ملاحظاتي أنا" and one not, then the ticked source's
    items have `provenance='import'` and no `tainted_fields`, and a later "فهّمهم" extraction on them is routed by the
    normal (non-ZDR-forced) chain; the unticked source's items have `provenance='external'`,
    `tainted_fields={title, body}`, their extraction goes only to ZDR providers, and an agent run that reads them is
    tainted (02 §9.3.1).
15. (M7) Given an account deletion executes for a tenant with a Google calendar account (token, watch channel), a
    Microsoft Graph subscription, a CalDAV account, a linked bridge device and a Cloud API number (fake providers), then
    before any row is deleted the OAuth tokens are revoked, the watch channel and subscription are stopped (no further
    webhook arrives), the bridge session is logged out and wiped and the webhook subscription is deleted; the completion
    record lists each provider as `revoked`, `failed` or `owner_action_required` (CalDAV app password, Meta token), and
    the deletion email lists the owner-only items. Given one provider is down, then the deletion still completes after
    the retry budget with that provider recorded `failed` (D-116). Workspace deletion and calendar disconnect run the same
    handlers for their own providers.
16. (M1) Given a capture of the owner's own audio stuck `failed` for 45 days, when `retention.apply` runs, then the
    audio is still there and the Retry/Discard list shows it; given a forwarded third-party voice note stuck unprocessed
    for 31 days, then its audio is purged and the capture shows the failed state without audio; given the owner taps
    Discard, then the audio is purged at once with a ledger row (D-110).

**Tests.** Unit: manifest builder/validator, archive limits and path sanitiser, Markdown renderer (RTL text,
front-matter), retention date math in Cairo days, importer mappers (Todoist, Keep, Notion fixtures), id-remap
rewriter. Integration: export-coverage harness (schema validation, row-count/hash parity, test-only same-id restore)
on Testcontainers + object store from M1; full export → remapped import round trip from M7 (`T0.10-08`); deletion
completeness scanner over all tables, object versions, replica and eval bucket; erasure-ledger replay after restore
(table and off-database copy); retention job; workspace-scope deletion keeps shared people; `person.erase`. E2E: Playwright request export → download via re-auth; request deletion →
cancel; Todoist import preview → import → undo. Eval: none.

**Dependencies.** F0.4, F0.5 (registry, commands), F0.6 (object storage, backups, worker), F0.9 (settings UI); F4.4
(person page) for erasure UI; F4.6 for Dawwen-calendar cleanup; F4.6, F9.2 and F9.3 register provider-teardown handlers (`T0.10-20`). Decisions D-046, D-047, D-052, D-053, D-055, D-068,
D-069.

**Milestone.** M1 (retention policies + `retention.apply`, erasure ledger, export registry + coverage harness); M3
(PDPL spike, processor register, person erasure — before M4); M7 (export UI, imports with id remap and full round
trip, provider teardown, account/workspace deletion, privacy page).

**Open questions.** None. Import scope decided by D-069, audio retention by D-046, agent history by D-047, erasure by
D-053.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.10-01 | Retention: `retention_policies` UI (tenant + per workspace; defaults audio 30 d, agent messages 365 d, future-letter audio delivery + 1 y unless pinned), `retention.apply` daily job over the 02 §9.4.1 matrix (all object versions + replica purge), `captures.audio_deleted_at`, never-before-processed guard, one `ops.erasure_log` row per purge | M | T0.9-01, T0.6-05, T0.10-19 | M1 |
| T0.10-02 | Export format spec v1 (`docs/export-format.md`): manifest, JSONL per table, Markdown layout, audio/attachments, versioning, id-remap rules | S | T0.5-04 | M1 |
| T0.10-03 | Export job + `POST /v1/exports` / `GET /v1/exports/:id` / `GET /v1/exports/:id/download` (session + recent re-auth, single-use ≤ 15 min presigned URL, download log): streaming zip to object storage, tenant/workspace scope, 7-day archive lifecycle, push + email with deep link only | L | T0.10-02, T0.10-14 | M7 |
| T0.10-04 | Export UI on mobile/web/desktop (request, progress, re-auth, download, pending-upload warning, download history) ar/en | S | T0.10-03 | M7 |
| T0.10-05 | Account deletion: re-auth, `deletion_requests` with 7-day grace, cancel, T−24 h reminder, `deletion.execute` (provider teardown first, `T0.10-20`) across tables/objects (incl. noncurrent versions and B2 replica)/PowerSync/devices/eval bucket samples, optional Dawwen-calendar cleanup, completion record with per-provider teardown results | L | T0.4-04, T0.6-05, T0.10-20 | M7 |
| T0.10-06 | Workspace permanent deletion (scope `workspace`, shared-people preservation) | M | T0.10-05 | M7 |
| T0.10-07 | Import of a Dawwen export into an empty tenant: archive hardening (zip-slip/symlink/absolute-path rejection, uncompressed-size, ratio, entry-count and per-table row limits), manifest + checksum validator, dry-run report, resumable importer writing live rows only through server-side `core` commands, archive audit rows into read-only `imported_history`, audio re-upload, rebuild jobs | L | T0.10-03 | M7 |
| T0.10-08 | Tests: full export → remapped import round trip (compare modulo the id remap, AC 1), deletion completeness scanner (tables, object versions, replica, eval bucket) with the 02 §9.4.1 canaries (a completed turn's `agent_turns.model_messages`, an email incl. `from_addr`/subject/raw `.eml`, an unexpired export archive), provider-teardown cases (AC 15), archive-hardening cases (AC 12), retention edge cases, E2E flows | M | T0.10-05, T0.10-07, T0.10-11 | M7 |
| T0.10-09 | Privacy page + help (ar/en): what is stored, retention defaults, no E2EE, web not encrypted at rest, backups age-out window, processor list with retention windows, how to export/import/erase/delete | S | T0.10-05, T0.10-12 | M7 |
| T0.10-10 | Spike: PDPL 151/2020 + executive regulations applicability, cross-border transfer requirements, third-party data-subject rights; desk research only, no legal review (D-055) (verify) | S | — | M3 |
| T0.10-11 | Import id-remap: new UUIDv7 per row, remap table, rewrite FKs, object keys, embeddings and the ids inside `imported_history`; test imports the same export twice into two tenants on one instance | M | T0.10-07 | M7 |
| T0.10-12 | Processor register + data-category map + registry data-subject fields and CI check (02 §9.6) | S | T0.5-17, T0.10-10 | M3 |
| T0.10-13 | `person.erase` command exactly as 02 §9.6(c) (scope, steps, 7-day grace, «[محذوف]»/"[removed]" placeholder; standard and full modes), `ops.erasure_log` rows (`person_erase`, `item_purge` per fully purged item), UI on the person page, canary-scanner coverage, restore-replay test (AC 11), canaries for a person's name in an email (`from_addr`, subject, raw `.eml`, attachment, email-only capture) and in an unexpired export archive (02 §9.6(c)); step 1 calls `erasePersonMemory` (`packages/db`, T3.6-09) and deletes `person_workspaces` and `people` **in the same transaction** (its lock on the person's row keeps racing alias writers out), so this task grants `dawwen_ops` DELETE on `people` and `person_workspaces` (or runs as a role that has it) | M | T0.10-01, T0.10-12, T0.10-19 | M3 |
| T0.10-14 | Export coverage (M1): per-table export mapping in `packages/db/src/registry.ts` + CI check that every user-data table has one; export serializer `packages/db/export` (JSONL per registry mapping, reused by `T0.10-03`); JSON Schemas generated from the registry; harness = export seeded tenant → schema validation → per-table row-count and content-hash parity → test-only same-id restore into an empty database (`packages/testing`, no remap) → compare (AC 13). The remapped round trip is `T0.10-08` (M7) | M | T0.5-17, T0.10-02 | M1 |
| T0.10-15 | App-import framework: `import_jobs`, source → workspace mapping UI with the per-source "دي ملاحظاتي أنا" trust tick (`provenance='import'` when ticked, else `external` + `tainted_fields`; AC 14), dry-run preview, `core` command writes in one undoable action group, source-id dedupe, optional "فهّمهم" hand-off to extraction | M | T0.5-06, T0.9-01 | M7 |
| T0.10-16 | Todoist importer (export/backup format: projects, sections, tasks, priorities, due dates, labels, comments) with fixtures (verify format) | M | T0.10-15 | M7 |
| T0.10-17 | Google Keep (Takeout JSON: notes, checklists, labels, attachments) and Notion (Markdown/CSV export: pages, database rows with status/date mapping) importers with fixtures (verify formats) | M | T0.10-15 | M7 |
| T0.10-18 | Account deletion on the erasure ledger: `deletion.execute` writes `tenant_delete` (and the workspace path `workspace_delete`), replay handler for whole-tenant and workspace entries, drill case for AC 7 (the generic ledger is `T0.10-19`) | S | T0.10-05, T0.10-19 | M7 |
| T0.10-19 | Erasure ledger per 02 §2.1.1 (schema, columns, kinds and grants are defined there only; E0 adds `item_purge` as a requested kind), shared zod schema for writer/JSONL/replay reader and a schema-parity CI test (table ↔ JSONL ↔ reader), append to an off-database versioned B2 copy (verify object lock), `ops:erasure-replay` (idempotent, union of table and B2 copy, entries newer than the restore point) wired into the restore runbook and drill (`T0.6-07`, `T0.6-12`; F0.6 AC 8) with a retention-purge case | S | T0.5-17, T0.6-06, T0.6-07 | M1 |
| T0.10-20 | Provider teardown runner for `deletion.execute`, workspace deletion and the calendar/bridge disconnect actions: idempotent per-provider handler interface with retry/backoff (≤ 6 h), result per provider (`revoked`/`failed`/`owner_action_required`) in the completion record, owner-only list (CalDAV app password, Meta system-user token, Cloudflare Email Routing address) in the deletion email and completion screen; handlers for Google/Microsoft OAuth tokens, Google watch channels, Graph subscriptions, Sign in with Apple, Cloud API webhook subscription and the bridge session registered by F4.6, F9.2 and F9.3 (their tasks cite this interface); fake-provider tests (AC 15) | M | T0.10-19, T0.4-10 | M7 |
| T0.10-21 | Failed/stuck-capture audio retention (D-110): `retention.apply` rule (own audio kept until processed or discarded; third-party audio 30 days from receipt), "تسجيلات محتاجة تتعالج" list with Retry/Discard in Privacy & data, ledger rows, AC 16 | S | T0.10-01 | M1 |
