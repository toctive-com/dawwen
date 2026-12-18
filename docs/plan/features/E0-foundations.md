# E0 Foundations

Everything the product features stand on: the monorepo, the design system with first-class RTL, Arabic/English
i18n, multi-tenant auth, local-first sync, the single-VPS infrastructure, CI/CD and releases for six platforms,
observability with AI cost tracking, the settings and model-configuration UI, and data export/deletion.

Binding inputs: D-002 (multi-tenant from day one, single user), D-003 (pnpm + Turborepo, Expo for iOS/Android/web,
Tauri for desktop), D-004 (Hono + Postgres + Drizzle + local-first sync + S3 audio), D-005 (OpenRouter + per-task
registry), D-006 (public AGPL repo, no secrets), D-007 (ar/en, RTL, runtime switch), D-009 (one VPS, Compose, Caddy).
Engineering decisions already made in [02-architecture](../02-architecture.md) (ADR-01…ADR-14) are not re-opened
here; these specs turn them into buildable work. Where 02-architecture and [03-ai](../03-ai.md) disagree on a
name, 02-architecture wins (03-ai §0 note) and the mismatch is called out.

Epic exit (M0): a signed-in owner can create a row offline on iOS, Android, web and desktop (dev build), see it
sync to Postgres and back to another device, with RLS enforced, traces visible, backups running, and every screen
rendering correctly in Arabic (RTL) and English (LTR).

Task-ID note: suffixes `-90`…`-99` are reserved for 03-ai (e.g. `T0.9-90`); this file uses `-01`…`-89`.
Provisional open-question IDs `O-E0-xx` are returned to the plan owner for `00-decisions.md`; `O-A0x` are the
items proposed in 02-architecture §11; "03-ai Q<n>" refers to 03-ai §10.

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
- Layout exactly as 02-architecture §1 (`apps/{mobile,wear,desktop,api,worker,whatsapp-bridge}`, `packages/*`,
  `tools/*`, `infra/*`). `apps/wear` and `apps/whatsapp-bridge` are created empty with a README until E1/E9 need them.
- Node: current LTS pinned in `.nvmrc` and `engines` (verify LTS line at setup time); pnpm pinned via
  `packageManager`. Turborepo tasks: `build`, `dev`, `lint`, `typecheck`, `test`, `test:integration`, `e2e`,
  `codegen`; remote cache off (public repo; no third-party cache) unless the owner enables a self-hosted one.
- TypeScript `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, project references.
- Dependency rules 1–6 of 02-architecture §1 enforced by ESLint `import/no-restricted-paths`, a custom rule that
  reads `"dawwen": {"serverOnly": true}` from `package.json`, and dependency-cruiser (`no-circular`, apps never
  import apps). A deliberately violating fixture proves each rule fails CI.
- Env: each app exports a zod env schema (`apps/*/src/env.ts`); boot fails fast with a list of missing/invalid
  vars. `.env.example` files are generated from the schemas; CI fails on drift. No real values ever.
- Every source file carries `SPDX-License-Identifier: AGPL-3.0-only`; CI checks headers. Dependency licences are
  checked against an allow-list compatible with AGPL-3.0 (MIT, BSD, Apache-2.0, ISC, MPL-2.0, LGPL, AGPL, GPL-3.0,
  OFL for fonts); PowerSync's service is a separate container, not a linked dependency (O-A06); its client SDK
  licence is checked like any other (verify).
- `AI_FAKE=1` (default in dev and CI) swaps OpenRouter/STT/TTS with deterministic fakes from `packages/testing`
  that return fixture outputs keyed by input hash, including Arabic fixtures.
- Seed: `pnpm db:seed` creates one tenant, the owner, three workspaces ("مطعم زايد", "Toctive", "شخصي"), people
  with Arabic/Franco names, and items with Egyptian date phrases, so every screen has realistic RTL content.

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
1. Given a fresh clone with Docker and Node installed, when `pnpm i && pnpm dev` runs, then API, worker, Postgres,
   PowerSync, object store and the Expo web app start and the seeded Arabic workspace list renders within 5 min.
2. Given a file in `apps/mobile` importing `@dawwen/db`, when CI runs, then lint fails with a message naming rule 3.
3. Given a commit containing a string matching an API-key pattern, when committing, then the pre-commit hook blocks
   it, and CI's gitleaks job also fails if the hook was skipped.
4. Given a missing required env var, when `apps/api` boots, then it exits non-zero listing the var name.
5. Given a new dependency with a licence outside the allow-list, when CI runs, then the licence job fails.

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
| T0.1-04 | Scaffold all apps (Expo Router mobile, Hono api, pg-boss worker, Tauri v2 desktop shell) and packages with empty public APIs and one smoke test each | M | T0.1-02 | M0 |
| T0.1-05 | Env schemas per app, `.env.example` generator + CI drift check, fail-fast boot | S | T0.1-04 | M0 |
| T0.1-06 | Test toolchain: Vitest workspace, `packages/testing` (Testcontainers Postgres with pgvector, factories, fake clock, `AI_FAKE` fake LLM/STT/TTS with Arabic fixtures), coverage thresholds | M | T0.1-04 | M0 |
| T0.1-07 | Git hooks with lefthook: format, lint-staged, gitleaks, commitlint (Conventional Commits) | S | T0.1-01 | M0 |
| T0.1-08 | `pnpm dev` orchestration (Compose dev profile + turbo dev), `pnpm db:seed` with Egyptian/Arabic seed data, `docs/dev-setup.md` | M | T0.1-06, T0.6-02 | M0 |
| T0.1-09 | Community files: CONTRIBUTING, SECURITY.md (disclosure address), CODE_OF_CONDUCT, issue/PR templates, CODEOWNERS | S | T0.1-01 | M0 |
| T0.1-10 | Renovate config (grouping, patch automerge for devDeps) and AGPL-compatible licence allow-list job | S | T0.1-01 | M0 |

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
- **Direction.** UI direction follows the UI language (D-007). Native: `I18nManager.allowRTL(true)`; switching
  language applies `forceRTL` and reloads the JS bundle (`expo-updates` `reloadAsync`, ~1 s) unless spike T0.2-01
  shows a per-root `direction` style works for navigation, gestures, lists and text inputs without reload (verify).
  Web/Tauri: `<html dir lang>` is switched live. Style code uses logical properties only (`start`/`end`,
  `marginStart`, `paddingEnd`, `borderStartWidth`); a lint rule bans `left`/`right`/`marginLeft`/… in `ui` and
  `apps/mobile` (escape hatch with a comment for physical cases such as audio scrubbers).
- **Content direction is independent of UI direction.** User content (`items.title/body`, transcripts, people
  names) sets `writingDirection` and alignment from the content's first strong character (Unicode bidi P2/P3),
  falling back to `items.lang`. Mixed runs ("عندي meeting مع الـ supplier") are wrapped with FSI/PDI isolates by the
  `<Bidi>` component; numbers, phone numbers (`+20 10…`), times and amounts are isolated LTR runs.
- **Icon mirroring.** A table in `packages/ui/icons/mirror.ts`: directional icons mirror (back/forward, chevrons,
  undo/redo arrows, reply, list indent, "send"); non-directional never mirror (play/pause, check, clock, mic,
  search, media timeline, brand logos). Progress bars and sliders fill from the start edge, except media/audio
  timelines which stay LTR (platform convention for time).
- **Typography.** One Arabic and one Latin family with matching x-height/weights (choice: O-E0-04), loaded with
  `expo-font`, subset and `font-display: swap` on web. Arabic text styles use +15–25 % line height vs Latin, no
  letter-spacing (breaks joining), no synthetic italic for Arabic (emphasis = weight or color), minimum 15 pt body
  for Arabic. Harakat (تشكيل) must not clip (line-height tests). Numerals follow `user_settings.numerals`
  (`arab` → ٠١٢٣, `latn` → 0123) via the i18n formatter, never hard-coded.
- **Tokens.** Semantic color tokens (surface, text, muted, border, accent, danger, warning, success, focus) for
  light, dark and high-contrast; spacing 4-pt scale; radii; elevation; motion durations with reduced-motion
  variants. Exported as TS objects for RN and CSS variables for web.
- **Workspace accent.** `workspaces.color` is one of 12 curated accent tokens (not free hex) each validated for
  WCAG AA (≥ 4.5:1 text, ≥ 3:1 UI) in light and dark; text-on-accent auto-chosen. Every color signal is paired with
  an icon or label (color-blind safety). Workspace `icon` from a curated icon set.
- **Theme.** Light / dark / system, persisted per user (proposed column `user_settings.theme`, see Data).
- **Components** (all RTL-aware, ar/en labels, accessibility props mandatory): Text, Button, IconButton, TextField,
  TextArea (auto-direction per paragraph), Sheet, Dialog, Toast (with an optional **Undo** action, 6 s default),
  Chip, Badge, Avatar (Arabic initials take the first letter of the first two words, e.g. "حسن علي" → "ح ع"),
  ListItem (swipe actions mirrored in RTL), Skeleton, EmptyState, Tabs, SegmentedControl, Menu, DateTimePicker
  (Gregorian primary with Hijri secondary label, week starting Saturday for `ar-EG` (verify CLDR) and configurable,
  weekend days shaded from `user_settings.weekend_days`), WorkspacePill, PriorityIcon (1–4), StatusIcon,
  ProgressRing, and capture primitives (RecordButton, Waveform, RecordingTimer, CaptureStatusBadge) used by E1.
- **Accessibility (NFR WCAG 2.2 AA).** Hit targets ≥ 44×44 pt (iOS) / 48×48 dp (Android) / 24×24 CSS px minimum
  with spacing on web; `accessibilityLabel` required by component types; dynamic type up to 200 % with layouts that
  wrap (not truncate) key text; visible focus ring on web/desktop; full keyboard navigation on web/desktop;
  reduced motion respected.
- **Platform fit.** Same components on all platforms (react-native-web on web/desktop). Desktop/web get hover
  states, right-click menus where the Menu component exists, and wider two-pane layouts via a breakpoint hook.

**Data.** `user_settings.numerals` (read). **Proposed addition to 02-architecture §2.2:** `user_settings.theme`
(`light`/`dark`/`system`, default `system`) and `user_settings.week_start` (smallint, default 6 = Saturday).
`workspaces.color`, `workspaces.icon` constrained to token names.

**AI.** None.

**Edge cases.**
- Arabic UI showing an English-only item list: each row aligns by its content, the list chrome stays RTL.
- Very long Arabic words without spaces (URLs, Franco strings) must wrap/ellipsize without breaking layout.
- Android devices with a system font override (Samsung) — custom fonts must still apply.
- Switching language mid-recording (F1.1): the reload is deferred until no recording or upload-in-progress screen
  is active; the user sees "هيتطبّق بعد ما التسجيل يخلص".
- Right-to-left swipe gestures: "swipe to complete" in LTR is "swipe from start edge"; same semantics, mirrored.
- Emoji and Arabic in one line on Android older WebView-less text engines — test on the lowest supported Android.

**Acceptance criteria.**
1. Given the UI in Arabic, when any Storybook story renders, then its visual snapshot matches the RTL baseline and
   no component uses physical left/right styles (lint clean).
2. Given the UI in Arabic and an item titled "Call the supplier about invoice 1500", when shown in a list, then the
   row is left-aligned with LTR direction while the list chrome remains RTL.
3. Given a mixed string "اجتماع مع Ahmed الساعة 3:30", when rendered, then the time and the Latin name appear in
   logical order (verified by an automated text-order assertion on web and a snapshot on native).
4. Given each of the 12 workspace accents in light and dark, when the contrast checker runs, then all pass AA.
5. Given the OS text size at 200 %, when Home, Inbox and capture screens render, then no primary text is truncated
   and no control overlaps (visual test).
6. Given the language is switched from English to Arabic, then direction, fonts and numerals update and the current
   route is restored after reload in < 2 s.

**Tests.** Unit: bidi helper (first-strong detection, isolate wrapping), mirror table, contrast calculator, token
export. Integration: Storybook interaction tests. E2E: Playwright visual regression for every story × {ar, en} ×
{light, dark}; Maestro screenshots of 5 key screens on iOS and Android in both directions; axe checks on web
stories. Eval: none.

**Dependencies.** F0.1, F0.3 (strings, numerals formatter).

**Milestone.** M0 (capture primitives and DateTimePicker M1).

**Open questions.** O-E0-04 (typeface). O-E0-05 (UI copy register) affects component default labels.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.2-01 | Spike: runtime RTL switching on iOS/Android (`forceRTL` + reload vs per-root `direction`), Expo web and Tauri; navigation, gestures, lists, inputs; note in `research/` | S | T0.1-04 | M0 |
| T0.2-02 | Typeface test page: candidates from O-E0-04 with dialect text, harakat, numerals, mixed bidi; line-height calibration; OFL check; font loading + subsetting | S | T0.1-04 | M0 |
| T0.2-03 | Design tokens (semantic colors light/dark/high-contrast, spacing, radii, per-script type scale, motion, elevation) exported to TS and CSS variables | M | T0.2-02 | M0 |
| T0.2-04 | 12 workspace accent tokens with automated AA contrast checks and text-on-accent selection; curated workspace icon set | S | T0.2-03 | M0 |
| T0.2-05 | RTL utilities: logical style helpers, `useDirection`, `<Bidi>` isolate component, content auto-direction, icon mirror map, lint rule banning physical styles | M | T0.2-01 | M0 |
| T0.2-06 | Components batch 1: Text, Button, IconButton, TextField, TextArea (auto-dir), Sheet, Dialog, Toast with Undo, Chip, Badge, Avatar (Arabic initials), ListItem (mirrored swipe), Skeleton, EmptyState | L | T0.2-03, T0.2-05 | M0 |
| T0.2-07 | Components batch 2: Tabs, SegmentedControl, Menu, WorkspacePill, PriorityIcon, StatusIcon, ProgressRing | M | T0.2-06 | M0 |
| T0.2-08 | DateTimePicker: Gregorian + Hijri secondary label, configurable week start (Sat default for ar-EG), weekend shading, 12 h with ص/م | M | T0.2-06, T0.3-05 | M1 |
| T0.2-09 | Capture primitives: RecordButton (hold/toggle/locked states, < 150 ms press feedback, haptics), Waveform (live level), RecordingTimer, CaptureStatusBadge | M | T0.2-06 | M1 |
| T0.2-10 | Theme runtime (light/dark/system), workspace accent context, persistence in `user_settings.theme` (migration with T0.4-02) | S | T0.2-04, T0.4-02 | M0 |
| T0.2-11 | Accessibility layer: required a11y props in component types, dynamic type with wrap-not-truncate layouts, focus rings, keyboard nav on web/desktop, reduced motion | M | T0.2-06 | M0 |
| T0.2-12 | Storybook for `packages/ui` (web) with ar/en × light/dark toolbar; Playwright visual regression + axe in CI | M | T0.2-06, T0.7-01 | M0 |
| T0.2-13 | Native screenshot tests (Maestro) of key screens in RTL and LTR on iOS and Android | S | T0.2-12, T0.7-03 | M1 |
| T0.2-14 | `docs/design-system.md`: RTL rules, bidi handling, icon mirroring table, typography rules, accent usage | S | T0.2-07 | M0 |

---

## F0.3 i18n (ar/en)

**Goal.** Arabic and English are both first-class (D-007): every user-visible string, date, number, plural and
error is localized on client and server, switchable at runtime, with Egyptian conventions as defaults.

**User stories.**
- As the owner, I switch between Arabic and English at any time and everything, including notifications and
  emails, follows, so that I can use whichever language fits the moment.
- As the owner, dates read the way Egyptians say them ("بكرة الساعة ٣ العصر", "الخميس ١٩ ديسمبر") and amounts show
  in جنيه, so that nothing feels foreign.

**Behavior.**
- **Library.** ICU MessageFormat via FormatJS (`@formatjs/intl`) in `packages/i18n`, shared by `apps/mobile`,
  `apps/api`, `apps/worker` (server-rendered notifications, emails, tool previews). Hermes `Intl` gaps
  (PluralRules for Arabic's six categories, `DateTimeFormat` with `islamic-umalqura`, `numberingSystem`) are filled
  by FormatJS polyfills loaded only when feature detection fails (verify Hermes coverage; shares SPIKE-09).
- **Catalogs.** `packages/i18n/catalogs/{ar,en}/<namespace>.json`; namespaces per feature area. Keys are typed
  (generated `.d.ts`), so `t('capture.saved')` with a wrong key fails typecheck. Arabic plurals must define
  `zero, one, two, few, many, other` (e.g. "مفيش حاجات", "حاجة واحدة", "حاجتين", "٣ حاجات", "١١ حاجة", "١٠٠ حاجة").
- **Locale resolution.** First run: device locale `ar-*` → `ar`, else `en`; the choice is stored in
  `user_settings.locale` (synced) and `devices.locale` (for server-side sends to that device). Formatting locale is
  `ar-EG` / `en-EG` (Egyptian region: EGP, Africa/Cairo, Sat week start) unless the user changes timezone/region.
- **Formatting module** (`packages/i18n/format`): dates with Egyptian month names (يناير…ديسمبر, as `ar-EG`
  produces), optional Hijri secondary date, 12 h time with ص/م by default (24 h toggle), relative day words
  ("النهارده", "بكرة", "بعد بكرة", "امبارح", "أول امبارح"), durations ("ساعة ونص", "ربع ساعة"), lists
  ("حسن ومحمد وسارة"), currency (`EGP` → "١٬٥٠٠ ج.م" or "EGP 1,500"), numerals per `user_settings.numerals`.
  Parsing of spoken expressions is F2.4, not this module; this module only formats.
- **Server-side.** Push titles/bodies, emails (magic links, export ready), WhatsApp template variables and agent
  tool previews are rendered with the recipient user's locale. API errors are RFC 9457 with a stable `code`;
  clients translate `code` (catalog `errors`), never display server English.
- **Copy register.** Arabic UI copy follows the tone guide (O-E0-05; recommended: light Egyptian colloquial for
  conversational microcopy — "اتسجلت ✓", "مفيش حاجة هنا لسه" — and neutral standard Arabic for settings/legal).
- **Guards.** Lint rule: no raw string literals in JSX in `apps/mobile` and `packages/ui` (allow-list for
  symbols). Pseudo-locales in dev: `en-XA` (accented, +40 % length) and `ar-XB` (mirrored Latin) to catch
  hard-coded strings and LTR assumptions.
- **Egyptian lexicon data.** `packages/i18n/lexicon/` holds data (not logic): colloquial weekday names ("الحد" for
  الأحد), time-of-day words, Franco digit map (2→ء/أ, 3→ع, 5→خ, 7→ح, 8→ق/غ, 9→ق/ص), prayer names. Consumed by
  `core/time` (F2.4) and `core/text/normalizeArabic` (SPIKE-08).

**Data.** `user_settings.locale`, `user_settings.numerals`, `user_settings.timezone`, `users.locale`,
`devices.locale`, `tenants.default_locale`.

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
1. Given a catalog key exists only in `en`, when CI runs, then the parity check fails naming the key.
2. Given an Arabic plural message missing the `two` category, when CI runs, then validation fails.
3. Given `numerals='arab'`, when 1500 EGP is formatted in Arabic, then the output is "١٬٥٠٠ ج.م" (exact separator
   per CLDR, verify); with `latn` it is "1,500 ج.م".
4. Given locale `ar` and the date 2026-12-19T15:30 Africa/Cairo viewed on 2026-12-18, when formatted relatively,
   then it reads "بكرة ٣:٣٠ م".
5. Given the user switches language, when a server push is sent afterwards, then its title is in the new language.
6. Given the pseudo-locale `ar-XB`, when the Home screen renders, then no untranslated string or LTR-only layout is
   found by the screenshot diff.

**Tests.** Unit: formatter table tests (≥ 100 cases ar/en: dates, relative days, durations, currency, plurals with
0/1/2/3/11/100), catalog validators. Integration: server-rendered notification in both locales. E2E: Playwright
language switch flow; Maestro switch on iOS/Android. Eval: none.

**Dependencies.** F0.1.

**Milestone.** M0

**Open questions.** O-E0-05 (UI copy register), O-E0-06 (default numerals).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.3-01 | Set up FormatJS in `packages/i18n` for client and server; Hermes `Intl` feature detection + conditional polyfills (PluralRules ar, DateTimeFormat islamic-umalqura, numberingSystem) | M | T0.1-04 | M0 |
| T0.3-02 | Catalog structure, namespaces, typed key generation, `t()` API for RN and server, dev missing-key warnings | M | T0.3-01 | M0 |
| T0.3-03 | CI validators: key parity, ICU syntax, placeholder parity, required Arabic plural categories, unused keys | S | T0.3-02 | M0 |
| T0.3-04 | Runtime language switch (persist to `user_settings.locale` + `devices.locale`, direction change per T0.2-01, route restore, deferral during recording) | M | T0.3-02, T0.2-01 | M0 |
| T0.3-05 | Formatting module: Egyptian dates, Hijri secondary, 12 h ص/م, relative day words, durations, lists, EGP currency, numerals setting | M | T0.3-01 | M0 |
| T0.3-06 | Server-side i18n: locale-aware rendering for push/email/templates/tool previews, `errors` catalog for RFC 9457 codes | S | T0.3-02 | M0 |
| T0.3-07 | Pseudo-locales `en-XA` and `ar-XB` + dev toggle | S | T0.3-02 | M0 |
| T0.3-08 | Lint rule: no raw JSX strings in `apps/mobile` and `packages/ui` | S | T0.1-02 | M0 |
| T0.3-09 | Egyptian lexicon data scaffold (weekday colloquialisms, time-of-day words, prayer names, Franco digit map) with schema and tests | S | T0.3-01 | M0 |
| T0.3-10 | Arabic tone guide + glossary (e.g. مهمة vs تاسك, ورشة/مشروع), translation review checklist in `docs/i18n.md` | S | O-E0-05 | M0 |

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
  magic link fallback and desktop, OAuth Google + Apple (Microsoft later); Better Auth if SPIKE-03 passes, else
  `@simplewebauthn/server` + own session module. Desktop signs in via the system browser + PKCE + deep link
  `dawwen://auth/callback`.
- Access token: 10-min RS256 JWT (`sub`, `tenant_id`, `device_id`, `aud` includes `powersync`), JWKS at
  `/.well-known/jwks.json`, signing keys rotated quarterly with overlap. Refresh: opaque, 60-day sliding, rotated on
  use, reuse → revoke the device's session family.
- **Offline-tolerant sessions.** Local data stays readable and writable when tokens expire or the device is
  offline; uploads and sync pause; on reconnect the app refreshes silently. Only an explicit sign-out or a
  server-side revoke ends local access, and sign-out with pending uploads requires confirmation (F1.2). The app
  never wipes local data because a refresh failed for network reasons.
- **Sign-up gate.** `DAWWEN_SIGNUP_MODE=closed|invite|open` (default `closed`). The owner's tenant is created by a
  CLI (`pnpm dawwen admin:bootstrap --email … --locale ar --timezone Africa/Cairo`); `invite` and `open` exist for
  SaaS-later and are covered by tests but disabled in prod.
- **Tenancy.** Tables per 02-architecture §2.2; tenant-scoped identity (ADR-06); reserved system tenant for
  pre-resolution magic links. `withTenant(tenantId, fn)` sets `app.tenant_id`/`app.user_id` with `SET LOCAL`; app
  role `dawwen_app` is `NOBYPASSRLS`; a migration helper generates RLS policies and composite FKs; `db:lint` fails CI
  for any table missing `tenant_id`, RLS, or tenant-composite FKs. Workers reject jobs without `tenant_id`.
- **Associated domains.** Passkeys and universal/app links need `apple-app-site-association` and `assetlinks.json`
  served by Caddy on the production domain (O-E0-07).
- **Devices.** Each login registers/updates a `devices` row (platform, app_version, locale, push token later). The
  Devices screen lists them with last-seen time in Cairo time; revoke ends the session family and disables push.
- **App lock (optional, M3).** Biometric/device-passcode lock with a timeout (immediately / 1 min / 5 min / 15 min);
  off by default. Capture surfaces (widget, watch, share, hotkey) still save captures while locked but show no data.
- Rate limits: magic-link requests 5/hour per email and 20/hour per IP; verify endpoints 10/min per IP.
- Emails (magic link) are bilingual by user locale; the link opens the app (universal link) or web.

**Data.** `tenants`, `users`, `auth_sessions`, `auth_passkeys`, `auth_identities`, `auth_verifications`,
`devices`, `user_settings`, `idempotency_keys`, `tenant_secrets` (02-architecture §2.2).

**AI.** None.

**Edge cases.**
- Magic link opened on a different device than requested: allowed, signs in that device (with a "was this you?"
  email to the requesting address when devices differ in platform).
- Clock skew on devices: JWT validation uses server time; client never decides expiry from its own clock alone.
- Two refreshes racing from the same device after resume (app + background task): rotation allows a 30 s grace for
  the immediately previous token before treating it as reuse.
- Passkey unavailable (old Android, no screen lock): fall back to magic link automatically.
- Owner changes email: `email_change` verification to both old and new addresses.
- Egyptian mobile carriers sometimes block/slow some email links: magic-link email must also show a 6-digit code
  entry option (same `auth_verifications` row).

**Acceptance criteria.**
1. Given a signed-in device that has been offline for 10 days, when it comes online, then it refreshes and syncs
   without showing a login screen and no local data was lost.
2. Given a refresh token is used twice outside the grace window, then all sessions of that device are revoked and
   the next request returns 401 `E_SESSION_REVOKED`.
3. Given a request authenticated as tenant A referencing an item id of tenant B, when any route or agent tool is
   called, then the response is 404 (cross-tenant fuzz suite).
4. Given a new table without an RLS policy, when CI runs `db:lint`, then it fails.
5. Given `DAWWEN_SIGNUP_MODE=closed`, when an unknown email requests a magic link, then no email is sent and the
   response is indistinguishable from success (no account enumeration).
6. Given the owner revokes a device in the Devices screen, when that device next contacts the API, then it is
   signed out and its push token is disabled.

**Tests.** Unit: token issuing/validation, rotation/reuse logic with fake clock, rate limiter. Integration: RLS
tests per table with two tenants on Testcontainers, cross-tenant fuzz across all routes, Better Auth adapter mapping.
E2E: Playwright magic-link sign-in (mail catcher), passkey with virtual authenticator (Chromium CDP), Maestro sign-in
on iOS/Android; manual desktop deep-link check on 3 OSes. Eval: none.

**Dependencies.** F0.1, F0.3, F0.6 (Postgres, Caddy, domain). Email provider O-A03 for production magic links.

**Milestone.** M0 (app lock M3).

**Open questions.** O-A03 (email provider), O-E0-07 (domain, for passkeys/universal links).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.4-01 | Run SPIKE-03 (Better Auth with tenant-scoped users, passkeys iOS/Android/web, magic link, OAuth system browser + Tauri deep link); go/no-go note | M | T0.1-04 | M0 |
| T0.4-02 | Drizzle schema + migrations for tenancy/identity tables, `user_settings` (incl. proposed `theme`, `week_start`), system tenant row | M | T0.1-04 | M0 |
| T0.4-03 | RLS foundation: roles, policy/composite-FK migration helper, `withTenant()`, `db:lint`; SPIKE-13 checks folded in | M | T0.4-02 | M0 |
| T0.4-04 | Auth API: magic link (+6-digit code), JWT RS256 + JWKS + key rotation, refresh rotation with reuse detection and grace, logout, device registration | L | T0.4-01, T0.4-03 | M0 |
| T0.4-05 | Passkeys register/authenticate; AASA + `assetlinks.json` served by Caddy | M | T0.4-04, T0.6-03 | M0 |
| T0.4-06 | OAuth Google + Apple, including desktop system-browser PKCE flow and `dawwen://auth/callback` handling in Tauri | M | T0.4-04 | M1 |
| T0.4-07 | Owner bootstrap CLI and `DAWWEN_SIGNUP_MODE` gate (closed/invite/open) without account enumeration | S | T0.4-04 | M0 |
| T0.4-08 | Client auth (mobile/web/desktop): sign-in screens ar/en, token storage (secure-store, HttpOnly cookie, OS keychain on desktop (verify plugin)), offline-tolerant auth state machine | L | T0.4-04, T0.2-06 | M0 |
| T0.4-09 | Devices screen: list, current-device badge, revoke; server revoke propagation | S | T0.4-08 | M1 |
| T0.4-10 | Envelope encryption service for `tenant_secrets` (per-row DEK, `DAWWEN_MASTER_KEY`, `key_version` rotation command) | M | T0.4-03 | M0 |
| T0.4-11 | Security test suites: RLS per table, cross-tenant route fuzz harness (extended by every later feature), auth rate limits, refresh reuse | M | T0.4-04 | M0 |
| T0.4-12 | Optional app lock (biometrics/passcode, timeout) on iOS/Android/desktop; capture surfaces stay usable | S | T0.4-08 | M3 |
| T0.4-13 | Docs: `docs/auth.md` (architecture, tokens, RLS rules for new tables) + owner bootstrap runbook | S | T0.4-07 | M0 |

---

## F0.5 Local-first sync

**Goal.** Every read and write works offline on iOS, Android, web and desktop, and converges deterministically with
Postgres through PowerSync (ADR-03), with all writes validated by our own API and `core` commands.

**User stories.**
- As the owner in a basement parking garage with no signal, I complete tasks and edit notes, and they sync later
  without conflicts or lost edits, so that the app is never "waiting for network".
- As the owner, I see whether everything is synced, and I can recover something I deleted by mistake, so that I
  trust the app with my work.

**Behavior.**
- Shape, write path and the 10 conflict rules are 02-architecture §3.3–§3.4; this feature implements them.
- **Commands.** All client writes go through `core` commands executed against a `Repo` (PowerSync SQLite on clients,
  Drizzle on the server; ADR-02). Each command writes its rows **and** one `action_groups` row + N `action_log` rows
  with `before/after/inverse`, so undo works offline. Clock and id generator (UUIDv7) are injected.
- **Codegen.** Drizzle tables carry a `synced` annotation (columns, stream, retention window from §2.13);
  `tools/scripts/codegen-sync` generates the PowerSync client schema, the sync-stream config, the publication SQL
  and the upload applier's column allow-lists. CI fails on drift; a synced table without a stream entry cannot exist.
- **Upload applier** (`POST /v1/sync/upload`): one transaction per batch inside `withTenant`; PUT→upsert,
  PATCH→changed columns only, DELETE→soft delete; allow-list violations dropped and logged; invariant violations
  rejected per op (batch continues) and the authoritative row flows back; `user_locked_fields` maintained when the
  user edits pipeline/agent-set fields; replay-safe by client op id.
- **Local-only tables** (never synced): `local_uploads` (F1.2), `local_drafts` (F1.3), UI state. Implemented with
  PowerSync local-only tables (verify) or a separate SQLite file.
- **Sync status UX.** A small status indicator: synced ✓ / syncing / offline (with count of pending changes) /
  error. Tapping opens details: last successful sync (Cairo time), pending ops, pending uploads (F1.2), "sync now".
  Never blocks interaction. A `sync_rejected` notification is raised only if user-visible data was lost (rule 4).
- **Recently deleted.** Soft-deleted items/projects/people within 30 days are listed and restorable (restore is a
  `core` command, undoable); `retention.purge` hard-deletes after 30 days.
- **On-device protection.** SQLCipher on iOS/Android if SPIKE-01 confirms PowerSync support (verify); key in
  `expo-secure-store`. Web: OPFS (not encrypted; stated in privacy docs); `navigator.storage.persist()` requested.
  Desktop: app data dir with OS file permissions.
- **Multi-workspace.** Streams are per user (all workspaces); workspace filtering is a local query concern, so
  switching business is instant and offline.
- **Web specifics.** Multiple tabs share one database via PowerSync's web worker setup (verify); Safari may evict
  script-written storage after 7 days without interaction for non-installed sites (verify current ITP rule) → the
  web app warns Safari users and recommends installing as an app or using desktop.
- **Fallback.** `sync/client` exposes only `useQuery`, `db.write(command)`, `status$` so the engine can be swapped
  to Electric + TanStack DB if SPIKE-01 fails on web/Tauri (02-architecture §3.3).

**Data.** All tables listed as synced in 02-architecture §2.13; `action_groups`, `action_log` (last 7 days synced);
`capture_events` (rejections logged). Server-side publication `powersync`, storage DB `powersync_storage`.

**AI.** None.

**Edge cases.**
- Same item edited on phone (title) and desktop (priority) offline: both changes survive (field-level LWW).
- Same field edited on both: server arrival order wins; the loser's value stays in `action_log.before` and is
  recoverable from item history.
- Delete on one device vs edit on another: delete wins; item restorable from Recently deleted with the edit.
- Client app version older than the server schema (store review lag): additive migrations only within a release
  window (F0.7); unknown columns are ignored by old clients; removed columns go through expand/contract.
- Initial sync of ~50k rows on a mid-range Android over 3G: progressive (workspaces and today first, via stream
  priorities (verify)); target < 60 s measured in SPIKE-01.
- Device clock wrong by hours (common after battery drain): ordering uses server arrival; `recorded_at` from the
  client is kept as provenance only.
- PowerSync storage lost: clients re-sync from Postgres (verify behavior, SPIKE-02); no data loss because Postgres is
  the source of truth and pending client ops are still in the client queue.

**Acceptance criteria.**
1. Given two clients offline, when client A edits `title` and client B edits `priority` of the same item and both
   reconnect, then the server row has both changes and both clients converge within 10 s.
2. Given a client uploads a PATCH to `captures.processing_state`, then the op is dropped, logged, and the client's
   value is overwritten by the server's.
3. Given an op violating a goal-level invariant, then only that op is rejected, the rest of the batch commits.
4. Given the same upload batch is replayed after a simulated crash between commit and ack, then no duplicate rows or
   double effects exist.
5. Given a second tenant's rows exist, when the first user's device syncs, then none appear in its local DB (CI).
6. Given a table is added to Drizzle with `synced` but codegen was not run, when CI runs, then the drift check fails.
7. Given an item deleted 29 days ago, when the user restores it from Recently deleted, then it returns with its
   tags, people and links, and the restore is undoable.

**Tests.** Unit: command framework (action log, inverse generation), applier allow-lists and invariants. Integration:
`core` command contract suite run against both Repo implementations; conflict matrix (rules 1–10) with two simulated
clients + a server writer; tenant isolation of sync streams; replay safety. E2E: Maestro airplane-mode edit → sync on
iOS/Android; Playwright offline (context.setOffline) edit → reconnect on web; desktop smoke via tauri-driver on
Linux/Windows. Performance: 50k-row initial sync benchmark. Eval: none.

**Dependencies.** F0.1, F0.4 (JWT/JWKS, RLS), F0.6 (Postgres logical replication, PowerSync service).

**Milestone.** M0

**Open questions.** O-A06 (accept FSL-licensed PowerSync service).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.5-01 | Run SPIKE-01 (PowerSync on Expo iOS/Android/web and Tauri macOS/Windows/Linux, offline writes, conflict cases, SQLCipher, 50k-row initial sync) | M | T0.1-04, T0.6-02 | M0 |
| T0.5-02 | Run SPIKE-02 (self-host config, Postgres bucket storage, sync streams keyed on JWT claims, JWKS, re-sync after storage loss, licence review) | S | T0.6-04 | M0 |
| T0.5-03 | `core` command framework: injected clock + UUIDv7, `defineCommand` writing `action_groups`/`action_log` with inverse, `Repo` interface, error codes | M | T0.1-04 | M0 |
| T0.5-04 | Sync codegen: Drizzle `synced` annotations → client schema, sync-stream config, publication SQL, applier allow-lists; CI drift check | M | T0.5-02, T0.4-02 | M0 |
| T0.5-05 | PowerSync service in Compose: replication role, publication, storage DB, JWKS wiring | S | T0.5-02, T0.6-04 | M0 |
| T0.5-06 | Upload applier `POST /v1/sync/upload`: per-batch txn with RLS, PUT/PATCH/DELETE semantics, allow-lists, `core` invariants, per-op rejection, `user_locked_fields`, replay safety | L | T0.5-03, T0.5-04, T0.4-03 | M0 |
| T0.5-07 | `sync/client`: connector (token fetch, upload), `useQuery`, `db.write(command)`, `status$`, Repo implementation on PowerSync SQLite, local-only tables | M | T0.5-03, T0.5-05 | M0 |
| T0.5-08 | Drizzle Repo implementation + shared command contract test suite against both Repos | M | T0.5-03 | M0 |
| T0.5-09 | Conflict matrix integration tests (rules 1–10 of 02-architecture §3.4) with two simulated clients and a server writer | M | T0.5-06, T0.5-07 | M0 |
| T0.5-10 | Sync status indicator + details sheet (pending ops, last sync, sync now) and `sync_rejected` notification, ar/en | S | T0.5-07, T0.2-06 | M0 |
| T0.5-11 | Recently deleted screen (restore command, undoable) + `retention.purge` job (30 days) | M | T0.5-07 | M1 |
| T0.5-12 | On-device protection: SQLCipher on native (per SPIKE-01), key in secure store; `navigator.storage.persist()` + Safari eviction warning on web | M | T0.5-01 | M1 |
| T0.5-13 | Web/Tauri persistence: OPFS VFS, multi-tab coordination, desktop app-data location | M | T0.5-01, T0.5-07 | M0 |
| T0.5-14 | Sync telemetry: rejection/conflict counters, initial-sync duration, pending-ops gauge (client events → F0.8) | S | T0.5-06, T0.8-03 | M1 |
| T0.5-15 | Docs: `docs/sync.md` (write path, conflict rules, "how to add a synced table", fallback plan) | S | T0.5-06 | M0 |

---

## F0.6 Infra (Docker Compose, Caddy, backups)

**Goal.** One hardened VPS runs prod and staging with Docker Compose behind Caddy (D-009), with point-in-time
recoverable Postgres, off-site encrypted backups, and restore drills that actually run.

**User stories.**
- As the owner, if the VPS dies I can restore everything (notes, audio, settings) to a new server within 2 hours
  losing at most 5 minutes, so that my second brain is safe.
- As the developer, deploying is one CI job and staging mirrors prod, so that releases are boring.

**Behavior.**
- Services, networks, hostnames and sizing per 02-architecture §8.1; environments per §8.5. Provisioning by an
  Ansible playbook in `infra/ansible/` (SSH keys only, root login off, `ufw` 22/80/443 only, `unattended-upgrades`,
  `fail2ban`, Docker, chrony, swap, LUKS data volume for Postgres and object store, log rotation).
- **Caddy:** automatic TLS, HSTS, CSP (no inline scripts except hashed), `X-Content-Type-Options`, Referrer-Policy,
  `flush_interval -1` on SSE routes, request body limits (API 2 MB; uploads go directly to object storage),
  immutable caching for hashed web assets and no-cache for `index.html`, `/.well-known/` files for passkeys and
  app links, `api.`/`sync.`/`app.`/`s3.` hostnames on the production domain (O-E0-07).
- **Postgres:** `pgvector/pgvector:pg17` (verify tag) with `vector`, `pg_trgm`, `citext`, `pgcrypto`; roles
  `dawwen_owner` (migrations), `dawwen_app` (NOBYPASSRLS), `powersync_repl`; `wal_level=logical`; config tuned for
  8 GB RAM; never exposed outside the `internal` network.
- **Object storage:** per O-A01 / SPIKE-07; bucket per env; versioning on; lifecycle (exports 7 days); CORS allows
  presigned `PUT` from the app/desktop origins (`app.<domain>`, `tauri://localhost`/`http://tauri.localhost`
  (verify Tauri v2 origins)).
- **Backups:** pgBackRest WAL archiving (`archive_timeout=300`) + weekly full / daily diff to an off-site bucket in
  a different provider (O-A02), encrypted with a key kept off the VPS; object-store nightly replication. RPO ≤ 5 min,
  RTO ≤ 2 h. Monthly restore drill (`tools/scripts/restore-drill.sh`) into a scratch container, checking row
  counts and checksums; result posted as an alert/report. Backup heartbeat monitored externally (F0.8).
- **Time:** containers run in UTC; images carry current `tzdata` and Node ICU tz data so Egypt DST rule changes
  (Egypt re-introduced DST in 2023 and has changed rules at short notice before) are picked up; a CI check compares
  the bundled tz data version to the latest IANA release and warns when behind.
- **Staging** runs on the same VPS as a separate Compose project with its own DB, bucket, hostnames and CPU/RAM
  limits so it cannot starve prod.
- **Secrets** per 02-architecture §8.4: `/etc/dawwen/<env>.env` (root, 0600); a runbook for generation and rotation
  (`DAWWEN_MASTER_KEY`, JWT signing keys, OpenRouter keys, storage keys).

**Data.** Infra only. Restore drill reads every table count; `retention.*`, `export.*` jobs depend on buckets.

**AI.** None.

**Edge cases.**
- VPS reboot with a LUKS volume: Postgres must not start on an empty mountpoint; a systemd guard blocks Compose
  until unlock; runbook covers unlock via provider console (verify provider support, O-A07).
- Disk full from audio: alerts at 80 %; uploads fail gracefully (clients keep files and retry, F1.2).
- ACME failure (DNS mistake): Caddy keeps the current cert; alert at 14 days before expiry.
- Off-site bucket unreachable: WAL archive queue grows; alert when archive lag > 15 min.
- Restore to a new VPS: PowerSync bucket storage is rebuilt from Postgres; clients re-sync (verify, SPIKE-02).

**Acceptance criteria.**
1. Given a fresh VPS, when the Ansible playbook and the deploy job run, then prod is reachable over HTTPS with an
   A+ grade on a TLS scanner (verify tool) and only ports 22/80/443 are open.
2. Given the restore drill runs, then a scratch instance restored to a point 10 minutes ago has matching row counts
   and the drill report is stored; RTO measured < 2 h.
3. Given an SSE agent route, when streamed through Caddy, then the first event reaches the client < 300 ms after
   the API emits it.
4. Given the staging stack under load, then prod p95 API latency is unaffected beyond 10 % (resource limits).
5. Given Postgres, then no port is published on the host and the `dawwen_app` role cannot bypass RLS.

**Tests.** Unit: none. Integration: Compose up in CI (smoke + healthchecks), Caddy config validation
(`caddy validate`), restore drill script tested on CI with a tiny dataset, Ansible lint + Molecule/container test
(verify tooling). E2E: post-deploy smoke (sign-in, sync, upload) on staging. Load: SPIKE-06 numbers recorded.

**Dependencies.** F0.1. Owner decisions O-A01, O-A02, O-A07, O-E0-07.

**Milestone.** M0

**Open questions.** O-A01 (object storage), O-A02 (off-site backup), O-A07 (VPS provider/region), O-E0-07
(production domain).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.6-01 | Ansible provisioning: users/SSH hardening, ufw, unattended-upgrades, fail2ban, Docker, chrony, swap, LUKS data volume with start guard | M | O-A07 | M0 |
| T0.6-02 | Compose files (base + dev/staging/prod overrides): networks, healthchecks, restart policies, resource limits, one-shot `migrate`, `bridge` profile | M | T0.1-04 | M0 |
| T0.6-03 | Caddyfile: TLS, hostnames, security headers/CSP, SSE flush, body limits, static web caching rules, `/.well-known/*` | M | T0.6-02, O-E0-07 | M0 |
| T0.6-04 | Postgres image/config: extensions, roles, `wal_level=logical`, tuning for 8 GB, init SQL | S | T0.6-02 | M0 |
| T0.6-05 | Run SPIKE-07 and deploy the chosen object store (O-A01): buckets per env, versioning, lifecycle, CORS for app/Tauri origins | M | T0.6-02, O-A01 | M0 |
| T0.6-06 | pgBackRest (WAL archive, full/diff schedules, encryption, off-site repo per O-A02) + object-store nightly replication | M | T0.6-04, O-A02 | M0 |
| T0.6-07 | Restore drill script + monthly scheduled run with stored report; measured RPO/RTO | M | T0.6-06 | M0 |
| T0.6-08 | Secrets layout `/etc/dawwen/<env>.env`, generation and rotation runbook | S | T0.6-02 | M0 |
| T0.6-09 | Staging Compose project with isolated DB/bucket/hostnames and resource caps | S | T0.6-02 | M0 |
| T0.6-10 | Run SPIKE-06 on the target VPS (pg-boss latency, 60 s note end-to-end with fake + real AI); confirm sizing | S | T0.6-02 | M1 |
| T0.6-11 | tz-data currency: base images with current tzdata/ICU, CI check against latest IANA release | S | T0.7-04 | M0 |
| T0.6-12 | Runbooks: deploy, rollback, restore, disk full, cert failure, LUKS unlock after reboot (`docs/ops/`) | S | T0.6-07 | M0 |

---

## F0.7 CI/CD & releases (web, stores, desktop)

**Goal.** Every change is verified automatically and shipped through repeatable pipelines to the server, the web,
the App Store, Google Play and signed desktop installers, without secrets in the public repo.

**User stories.**
- As the developer, a merged PR is on staging within 20 minutes and production is one approved click, so that I
  ship small and often.
- As the owner, my phone gets JS fixes over the air and my desktop app updates itself, so that I always run the
  latest version without hunting for installers.

**Behavior.**
- **CI (GitHub Actions):** install with pnpm cache; `turbo run lint typecheck test --affected`; integration tests
  with Testcontainers; web E2E (Playwright, ar + en, Chromium/WebKit/Firefox) against the Compose stack with
  `AI_FAKE=1`; mobile E2E (Maestro) on Android emulator per PR and on iOS simulator nightly (macOS runner cost;
  verify); eval gating jobs owned by 03-ai §6.5. Fork PRs run without secrets; evals and deploys need a maintainer
  label/approval. Required checks protect `main`.
- **Server images:** multi-stage Dockerfiles for `api`, `worker` (with ffmpeg), `whatsapp-bridge`; tagged with the
  git sha; SBOM (syft) + vulnerability scan (grype/trivy) — high-severity findings fail the build unless waived in
  a tracked file.
- **Deploy:** `main` → staging automatically; tag `vX.Y.Z` → production after environment approval; steps:
  `docker compose pull` → one-shot `migrate` → `up -d` → health gate (`/healthz`, sync token issuance, a synthetic
  text capture through the fake pipeline on staging) → auto-rollback to the previous tag on failure.
- **Migrations policy:** expand/contract; a release may only add columns/tables or relax constraints; removals
  happen ≥ 2 mobile releases later because store-installed clients lag. CI check flags destructive migrations
  without an approved `contract` label. Sync schema compatibility is part of the check.
- **Mobile (EAS):** three variants (`com.toctive.dawwen`, `.preview`, `.dev`) per 02-architecture §8.5; EAS Build
  profiles; EAS Submit to TestFlight and Play internal testing (accounts: O-E0-02). **EAS Update** for JS-only
  changes with `runtimeVersion` from the native fingerprint, staged rollout (10 % → 100 %), and one-click rollback.
  Native changes (new permissions, widgets, watch targets) always go through store builds.
- **Web:** static Expo web export built in CI, uploaded to a versioned directory on the VPS, switched atomically
  (symlink), old version kept for rollback; service worker shows "نسخة جديدة متاحة — حدّث" instead of force reload
  while the user is recording.
- **Desktop (Tauri):** `tauri-action` matrix: macOS universal (Developer ID signed + notarized), Windows (signed
  NSIS/MSI), Linux (AppImage, `.deb`, `.rpm`); Tauri updater with its own signing key, update manifest served by
  Caddy; `stable` and `beta` channels. Signing certificates per O-E0-03. Desktop releases start in M5.
- **Versioning & notes:** semver per app; bilingual release notes (ar/en) generated from Conventional Commits and
  edited by hand; store listing text ar/en kept in `apps/mobile/store/`.
- **Store compliance:** privacy labels (App Store) and Data safety form (Play) prepared from the actual data flows;
  microphone, notifications, location (prayer times) permission strings in ar and en; in-app account deletion
  (Apple requirement for apps with account creation (verify)) linked to F0.10 before any public listing.

**Data.** None (release metadata only).

**AI.** None (eval jobs are owned by 03-ai and run in this CI).

**Edge cases.**
- OTA update that needs a newer native runtime: fingerprint mismatch prevents delivery to old binaries.
- A production deploy whose migration succeeded but app health failed: rollback the app image only; migrations are
  backward compatible by policy, so the previous image runs on the new schema.
- Apple review delays (days): server must keep supporting the previous app version (API `/v1` stable, additive).
- macOS notarization outages: desktop release job retries and can be re-run without rebuilding.

**Acceptance criteria.**
1. Given a PR touching only `packages/ui`, when CI runs, then only affected packages' jobs run and the PR gets a
   visual-diff report.
2. Given a tag `v1.2.0`, when the production deploy runs and the health gate fails, then the previous version is
   restored automatically and the owner is alerted.
3. Given a migration that drops a column without the `contract` label, then CI fails.
4. Given a JS-only fix, when published via EAS Update to `production` at 10 %, then only matching-runtime binaries
   receive it and rollback restores the previous bundle.
5. Given a desktop beta release, when an installed beta app checks for updates, then it installs the signed update
   and refuses an update with an invalid signature.

**Tests.** Unit: migration-safety checker, release-notes generator. Integration: workflow dry-runs (`act` where
practical), deploy script against staging. E2E: post-deploy smoke on staging; updater test with a dummy signed
release. Eval: hosts 03-ai gates.

**Dependencies.** F0.1, F0.6. Owner decisions O-E0-02, O-E0-03.

**Milestone.** M0 (CI, images, server deploy, web); M1 (EAS builds, TestFlight/Play internal, OTA); M5 (desktop
releases); M7 (public store listings, compliance forms).

**Open questions.** O-E0-02 (store developer accounts), O-E0-03 (desktop code-signing certificates).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.7-01 | GitHub Actions CI: pnpm cache, turbo affected lint/typecheck/unit, Testcontainers integration, coverage, required checks, fork-PR no-secrets policy | M | T0.1-06 | M0 |
| T0.7-02 | Web E2E job: Playwright on Compose stack with `AI_FAKE=1`, ar + en, three browser engines | M | T0.7-01, T0.6-02 | M0 |
| T0.7-03 | Mobile E2E job: Maestro on Android emulator per PR, iOS simulator nightly; artifacts (screenshots/video) | M | T0.7-01 | M1 |
| T0.7-04 | Server images: multi-stage Dockerfiles (api, worker with ffmpeg), GHCR push by sha, SBOM + vulnerability scan gate | M | T0.1-04 | M0 |
| T0.7-05 | Deploy workflow: auto-staging on `main`, tagged prod with approval, migrate one-shot, health gate, auto-rollback, alert | M | T0.7-04, T0.6-02 | M0 |
| T0.7-06 | Migration safety: expand/contract checker with `contract` label, sync-schema compatibility check | M | T0.5-04 | M0 |
| T0.7-07 | EAS setup: variants and bundle ids, build profiles, credentials, EAS Submit to TestFlight + Play internal track | M | O-E0-02, T0.1-04 | M1 |
| T0.7-08 | EAS Update: channels, fingerprint `runtimeVersion`, staged rollout, rollback procedure | S | T0.7-07 | M1 |
| T0.7-09 | Web release: static export build, versioned upload, atomic symlink switch, SW update prompt (deferred while recording) | S | T0.7-05 | M0 |
| T0.7-10 | Desktop release pipeline: tauri-action matrix, macOS sign + notarize, Windows signing, Linux packages, updater keys + manifest, stable/beta channels | L | O-E0-03, T0.7-01 | M5 |
| T0.7-11 | Versioning + bilingual release-notes generation; store listing texts ar/en | S | T0.7-01 | M1 |
| T0.7-12 | Store compliance: App Store privacy labels, Play Data safety, permission strings ar/en, in-app account deletion link (F0.10) | S | T0.10-05 | M7 |
| T0.7-13 | Docs: `docs/release.md` (OTA vs store rules, deploy/rollback, desktop channels) | S | T0.7-05 | M0 |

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
- **Backend:** chosen in 06-quality (Compose reserves `otel-collector`); dashboards: capture pipeline, API, sync,
  queues, AI cost.
- **Alerts** to the owner (push + email, WhatsApp later): DLQ entries, error rate > 2 % over 10 min, pipeline p95 >
  25 s over 1 h, disk > 80 %, backup age > 26 h or WAL archive lag > 15 min, certificate expiry < 14 days, budget
  thresholds (50/80/100 %). Alerts are rate-limited and deduped.
- **Client errors/crashes** on iOS, Android, web and desktop via the service in O-E0-08 with source maps/dSYMs
  uploaded in CI and the same PII scrubbing.
- **External heartbeat:** uptime and backup/cron heartbeats checked from outside the VPS (so a dead VPS still
  alerts).
- **AI usage:** every `packages/ai` call writes one `ai_usage` row (02-architecture §2.11; 03-ai's `ai_call` field
  list — `config_hash`, `fallback_depth`, `cached_tokens`, `ttft_ms`, `override_source` — is merged into
  `ai_usage` as **proposed added columns**; 02-architecture is authoritative on the table name). Cost from
  OpenRouter `usage.cost` (`cost_source='provider_reported'`), else estimated from catalog prices.
- **Budget:** `ai_budgets` enforcement and the degradation ladder are built in T0.8-92 (03-ai §8.2); this feature
  provides rollups, alerts and the UI. Capture is never stopped by the budget (principle 2).
- **Cost UI** (Settings → AI → Usage): month-to-date vs cap (USD, with optional EGP display using a manually set
  rate — no FX API), per-task table (calls, cost, p50/p95, error and fallback rates), per-day chart, top captures by
  cost; capture detail shows its own cost. ar/en, RTL charts (time axis stays LTR).

**Data.** `ai_usage` (+ proposed columns above), `ai_budgets`, `capture_events`, `notifications` (alerts to owner),
`notification_deliveries`.

**AI.** None as consumer; instruments all task keys (03-ai §1.2).

**Edge cases.**
- Streams cancelled mid-response: usage fetched later via `GET /api/v1/generation?id=` (03-ai §1.5); row updated.
- OpenRouter does not report cost for a call: estimated cost flagged in UI with "≈".
- Clock/timezone in charts: days are Africa/Cairo calendar days (user zone), not UTC.
- Telemetry backend down: app keeps working; collector buffers then drops (never blocks requests).
- Debug body logging (03-ai Q7) is off by default; if enabled, bodies go encrypted to the DB with 7-day purge, never
  to logs.

**Acceptance criteria.**
1. Given a voice capture processed end to end, when its trace is opened, then upload confirm, each stage job and
   each provider call appear under one trace id with durations.
2. Given log output from a pipeline run on an Arabic note containing "01012345678", then no log line contains the
   transcript text or the phone number (automated scrub test).
3. Given 10 AI calls with provider-reported cost, then the Usage screen's month-to-date equals the sum of
   `ai_usage.cost_usd` and the daily reconciliation job reports < 1 % drift from OpenRouter activity (verify API).
4. Given spend crosses 80 % of the cap, then exactly one alert is delivered per channel and the Usage screen shows
   the degraded state.
5. Given the VPS is unreachable for 5 min, then the external heartbeat alerts the owner.

**Tests.** Unit: redactor (Arabic/English/Franco samples, phone/email/national-ID patterns), rollup math, alert
dedupe. Integration: trace propagation through pg-boss, `ai_usage` write on fake provider calls, reconciliation with
a mocked OpenRouter activity API. E2E: Usage screen in ar/en (Playwright). Eval: none.

**Dependencies.** F0.1, F0.6; T0.9-92 (OpenRouter client) for usage capture; 06-quality for backend choice.

**Milestone.** M0 (logs, traces, metrics, alerts); M1 (cost rollups, Usage UI, client crash reporting).

**Open questions.** O-E0-08 (client crash reporting service); 03-ai Q3 (monthly cap); 03-ai Q7 (debug body logging).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.8-01 | `packages/observability`: pino with PII redactor, request ids, OTel SDK setup for api/worker | M | T0.1-04 | M0 |
| T0.8-02 | Trace propagation through pg-boss jobs and provider calls; span attribute conventions doc | S | T0.8-01 | M0 |
| T0.8-03 | Metrics: HTTP RED, queue depth/age, stage latency histograms, STT seconds, sync rejections, client upload-queue gauge | M | T0.8-01 | M0 |
| T0.8-04 | Deploy telemetry backend per 06-quality + dashboards (pipeline, API, sync, queues, AI cost) | M | T0.8-03, T0.6-02 | M0 |
| T0.8-05 | Alert rules + owner delivery (push/email) with rate limiting and dedupe | M | T0.8-04 | M0 |
| T0.8-06 | Client crash/error reporting (O-E0-08) on iOS/Android/web/desktop with scrubbing; source maps/dSYMs upload in CI | M | O-E0-08, T0.7-07 | M1 |
| T0.8-07 | `ai_usage` write path in `packages/ai` (with proposed `config_hash`, `fallback_depth`, `cached_tokens`, `ttft_ms`, `override_source` columns); late usage fetch for cancelled streams | S | T0.9-92 | M0 |
| T0.8-08 | Daily cost rollups per task/day/workspace (Cairo days) + reconciliation against OpenRouter activity | M | T0.8-07 | M1 |
| T0.8-09 | Usage UI (mobile/web/desktop): MTD vs cap, per-task table, per-day chart, top captures, optional EGP display rate; ar/en | M | T0.8-08, T0.9-01 | M1 |
| T0.8-10 | External uptime + backup/cron heartbeat monitoring | S | T0.6-06 | M0 |
| T0.8-11 | Scrub tests: logs/spans/crash reports never contain transcript text or PII (Arabic, Franco, phone, email, national ID fixtures) | S | T0.8-01 | M0 |
| T0.8-12 | Docs: `docs/ops/observability.md` (dashboards, alert meanings, runbook links) | S | T0.8-05 | M0 |

---

## F0.9 Settings & AI model configuration UI

**Goal.** One settings area where the owner controls language, Egyptian time conventions, privacy, budget and —
per AI task — which model/provider runs it, with prices and eval scores in view (D-005).

**User stories.**
- As the owner, I set my city once and Dawwen knows prayer times, my Fri/Sat weekend and Ramadan, so that plans and
  date phrases fit my real week.
- As the owner, I switch the model behind "extract items" to a cheaper one and see its eval score and cost before
  saving, so that I control quality and spend.
- As the owner, I paste a speech-provider key once and it is stored encrypted and never shown again, so that keys
  can't leak from my phone.

**Behavior.**
- **Information architecture** (two-pane on tablet/web/desktop, stacked on phone, searchable): Account & devices
  (F0.4) · Language & region · Time & prayer · Workday & energy · Notifications (owned by F4.3/F3.7; linked) ·
  Workspaces (owned by F4.1; linked) · Capture (F1.x options: auto-stop, local audio retention days, car mode,
  widgets privacy, hotkeys on desktop, email-in addresses) · Privacy & data (strict ZDR, retention, export,
  deletion — F0.10) · AI models · AI usage & budget (F0.8) · About (version, licence AGPL, source link).
- **Language & region:** UI language (F0.3), numerals (`arab`/`latn`), theme, timezone (default `Africa/Cairo`;
  device-zone change prompts "إنت مسافر؟ نغيّر التوقيت؟" instead of silently switching), week start.
- **Time & prayer:** location by Egyptian governorate/city picker (offline list with coordinates) or GPS (opt-in,
  coarse); prayer method (default Egyptian General Authority of Survey), Asr juristic method (Shafi default),
  live preview of today's five prayer times from `core/time/prayer`; weekend days (default Fri+Sat, multi-select);
  Ramadan mode `auto`/`on`/`off`; quiet hours; brief time; close-day time.
- **Workday & energy:** work hours per weekday, energy profile per hour (high/med/low) used by F5.5.
- **AI models** (03-ai §1.7): one row per task key with a bilingual label and purpose; current chain with a badge
  per layer (code default / env / tenant override); model picker filtered by required capabilities, showing price,
  context length, ZDR/batch flags and the **last eval score for this task** or a "not evaluated" warning; drag to
  reorder fallbacks (≤ 3); params (temperature, reasoning, max tokens within the task budget); prompt version
  (read-only); last-30-days cost, p50/p95, error and fallback rates; "Try this model" on a stored synthetic sample;
  "Reset to default"; "a better default is available" hint. Saving an unevaluated model requires explicit
  confirmation. Speech tasks show provider-qualified ids (`openrouter:…`, `elevenlabs:…`).
- **Speech providers:** enable/disable dedicated providers; key fields are write-only (masked, "replace key"),
  stored in `tenant_secrets`, never synced; "Test connection" runs a 3-second Arabic sample.
- **Privacy & budget:** strict privacy (ZDR) toggle with a clear list of consequences (fewer models, no batch
  discount); monthly cap, alert thresholds, degrade policy summary; debug body logging opt-in (03-ai Q7).
- **Permissions:** AI config, keys, budget and privacy are owner-role only and **never exposed as agent tools**
  (03-ai §7.1 tier T4); all changes are written to `action_groups` with `source='ui'`.
- **Sync & side effects:** `user_settings` is synced and edited offline; AI config is server-only and requires a
  connection ("الإعدادات دي محتاجة إنترنت"). Changing timezone, location, weekend, prayer method, brief/close times
  or Ramadan mode emits a `settings.changed` event that recomputes `scheduled_runs` (02-architecture §7.2).

**Data.** `user_settings` (all columns incl. proposed `theme`, `week_start`), `ai_task_config`, `ai_budgets`,
`tenant_secrets`, `retention_policies` (link), `scheduled_runs` (recompute), `action_groups`/`action_log`.
**Proposed addition to 02-architecture §2.11:** `ai_model_catalog` (from 03-ai §1.4; global public reference data,
the one non-tenant table, justified as non-user data like the system tenant) — or, if D-002's "no global
singletons" is read strictly, a per-deployment JSON cache file refreshed by `ai.catalog.sync`; 02-architecture owner
to choose (engineering, not owner, decision).

**AI.** Reads the registry (`packages/ai` `resolveTask`) for all task keys; "Try this model" runs the selected task
with a per-request override (`override_source='settings_try'`, owner only). No new task keys.

**Edge cases.**
- A tenant override references a model that the daily catalog sync marks deprecated: row shows a red warning; runtime
  already falls back (03-ai §1.3 step 2).
- Owner picks a non-ZDR model while strict privacy is on: picker hides it; if strict mode is turned on later,
  conflicting overrides are listed for fixing.
- GPS denied: city picker is mandatory once (default Cairo 30.0444, 31.2357 until chosen).
- Weekend changed to Fri only (some businesses work Saturday): all "آخر الأسبوع"/planning logic follows; past plans
  unchanged.
- Settings edited on two devices offline: field-level LWW (F0.5).

**Acceptance criteria.**
1. Given the owner selects Alexandria, then today's prayer times shown match `core/time/prayer` for Alexandria's
   coordinates and the brief schedule is recomputed within 1 min (scheduled_runs updated).
2. Given the owner sets `extract.items` primary to a model lacking `structured`, then the picker does not offer it
   and the API rejects a crafted request with `E_MODEL_CAPABILITY`.
3. Given a model with no eval result, when saved, then a confirmation dialog appears and the save is audited.
4. Given an ElevenLabs key entered, then the API stores it in `tenant_secrets` encrypted, subsequent reads return
   only "set/not set", and the key never appears in synced tables or logs.
5. Given the agent is asked "غيّر الموديل بتاع الاستخراج", then it explains this can only be done in Settings and
   offers a deep link; no tool exists to do it.
6. Given the UI in Arabic, all settings screens pass RTL visual tests and axe checks.

**Tests.** Unit: settings zod schemas, config merge/validation, scheduled-run recompute trigger. Integration: `GET/PUT
/v1/ai/config` validation (catalog, capabilities, owner-only), secrets write-only, "Try this model" with fake
provider. E2E: Playwright settings flows ar/en (change city, change model, reset), Maestro on iOS/Android for
language/time sections. Eval: agent suite case asserting no T4 tool (03-ai §6.2 agent slice).

**Dependencies.** F0.2, F0.3, F0.4, F0.5, F0.8; T0.9-91 and T0.9-92 (registry, client); T0.9-90 (catalog).

**Milestone.** M1 (Language/region, Time & prayer, AI models, budget); later sections are added by their features.

**Open questions.** 03-ai Q1/Q2 (paid speech providers) affect which provider sections ship; 03-ai Q4 (privacy
default).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.9-01 | Settings shell: IA, two-pane/stacked layouts, settings search, deep links (`dawwen://settings/<section>`), ar/en | M | T0.2-07, T0.3-02 | M1 |
| T0.9-02 | Language & region section: language, numerals, theme, timezone with travel prompt, week start | S | T0.9-01, T0.3-04 | M1 |
| T0.9-03 | Time & prayer section: Egyptian city list with coordinates (offline), opt-in GPS, prayer method/Asr, live prayer preview, weekend days, Ramadan mode, quiet hours, brief/close times | M | T0.9-01 | M1 |
| T0.9-04 | Workday & energy section: work hours per weekday, hourly energy profile editor | S | T0.9-01 | M2 |
| T0.9-05 | `settings.changed` event → `scheduled_runs` recompute hook (worker), with tests across DST change dates for Africa/Cairo | S | T0.5-06 | M1 |
| T0.9-06 | AI config API: `GET /v1/ai/models` (catalog filtered by capability; proposed route), `GET/PUT /v1/ai/config` with validation, eval-score join, owner-only, audit | M | T0.9-91, T0.9-90 | M1 |
| T0.9-07 | AI models UI: task list, chain badges, capability-filtered picker with price/context/ZDR/batch/eval score, fallback reorder, params, reset, unevaluated-save confirm | L | T0.9-06, T0.9-01 | M1 |
| T0.9-08 | "Try this model" on stored synthetic samples: server run with per-request override, side-by-side output, cost/latency | M | T0.9-06, T0.9-92 | M1 |
| T0.9-09 | Speech providers section: enable toggles, write-only keys into `tenant_secrets`, connection test with a 3 s Arabic sample | M | T0.4-10, T0.9-06 | M1 |
| T0.9-10 | Privacy & budget section: strict ZDR toggle with consequence list and conflict report, cap/thresholds, debug-logging opt-in | S | T0.8-92, T0.9-01 | M1 |
| T0.9-11 | Tests: Playwright + Maestro settings flows ar/en; integration for owner-only and secret handling; agent-tool catalog excludes T4 | M | T0.9-07 | M1 |
| T0.9-12 | Docs: user help "اختيار الموديلات" / "Choosing models" and developer guide "adding a task key to Settings" | S | T0.9-07 | M1 |

---

## F0.10 Data export/import & account deletion

**Goal.** The owner can take all data out in an open format, bring it back into a fresh instance, control how long
audio and transcripts are kept, and delete a workspace or the whole account completely.

**User stories.**
- As the owner, I download everything (items, transcripts, audio, attachments) as a zip I can read without Dawwen,
  so that I'm never locked in.
- As the owner, I decide that raw audio is deleted 30 days after it was understood, so that I keep only what I need.
- As the owner, when I delete my account it's really gone (after a grace period I can cancel), so that I can trust
  a privacy promise.

**Behavior.**
- **Export** (02-architecture §9.4): worker job `export.build` produces `t/{tenant_id}/exports/{id}.zip` with
  `manifest.json` (format version, created_at, tenant, sha256 per file), `data/<table>.jsonl` for every
  user-data table (synced and server-only content tables; never secrets, sessions or `ai_usage` raw provider ids),
  `markdown/<workspace>/<project>/<item>.md` (human-readable, Arabic file names transliterated-safe and kept UTF-8),
  `audio/<capture_id>.<ext>`, `attachments/…`. Scope: whole tenant or one workspace. Link valid 7 days; push +
  email when ready. Large exports stream (multipart) to avoid worker memory spikes.
- **Import** (scope per O-E0-01; recommended: Dawwen export format only, into an **empty** tenant): validate
  manifest and checksums, dry-run report (counts per table, conflicts), then import preserving ids (UUIDv7 are
  globally unique) inside one job with resumable checkpoints; audio re-uploaded to object storage; embeddings and
  aliases rebuilt by jobs; no AI reprocessing unless requested.
- **Retention:** `retention_policies` per tenant and per workspace: `audio_days` (default per O-A04), `transcript_days`,
  `agent_message_days`, `whatsapp_raw_days` (30). Daily `retention.apply` deletes object-store audio and marks
  `captures.audio_object_key` null with a tombstone flag so the UI says "الصوت اتمسح بعد ٣٠ يوم حسب إعداداتك".
  Audio is never deleted before `processing_state ∈ {filed, needs_review}` (principle 2).
- **Account deletion:** requires recent re-authentication; creates `deletion_requests` (scope `account`,
  `execute_after` = +7 days), signs out other devices, emails and pushes a cancel link; reminder at T−24 h; then
  `deletion.execute` hard-deletes all rows by `tenant_id` in dependency order, deletes the object prefix
  `t/{tenant_id}/`, triggers PowerSync storage cleanup, revokes devices and push tokens, and writes a content-free
  completion record (id, timestamps, row counts) kept for audit. Backups age out within the PITR window (≤ 6 months
  for monthly fulls); the privacy page says so.
- **Workspace deletion:** archive is the default action (F4.1); "Delete permanently" creates a `scope='workspace'`
  request with the same 7-day grace and deletes that workspace's items, projects, captures, audio, aliases and
  embeddings; tenant-level people linked to other workspaces are kept.
- Export, import and deletion are UI-only actions (03-ai tier T4) available on mobile, web and desktop.

**Data.** `data_exports`, `deletion_requests`, `retention_policies`, `captures` (audio tombstone: **proposed column**
`captures.audio_deleted_at`), every tenant table (export/delete), object storage prefixes (02-architecture §8.3).

**AI.** None.

**Edge cases.**
- Export requested while captures are still uploading: manifest lists them as `pending_upload` (audio remains on the
  device); UI warns.
- Import into a non-empty tenant: refused with `E_IMPORT_TENANT_NOT_EMPTY` (v1).
- Export format version older than the importer: migrations of the format are versioned; unknown newer versions are
  refused with a clear message.
- Deletion requested while a device is offline: on next contact it receives revocation and wipes local data after
  showing a notice.
- Retention set shorter than an audio file's pending processing: deletion waits until processed.
- Arabic/emoji in Markdown file names: sanitize to safe characters, keep the original title inside the file.

**Acceptance criteria.**
1. Given a seeded tenant, when exported and imported into an empty instance, then all items, people, goals,
   transcripts and audio checksums match (round-trip test), and Markdown files open with correct Arabic text.
2. Given `audio_days=30`, when `retention.apply` runs on day 31 after filing, then the audio object is gone, the
   transcript remains, and the capture shows the retention notice.
3. Given an account deletion request, when cancelled on day 3, then nothing is deleted and devices can sign in again.
4. Given an account deletion executes, then a completeness check finds zero rows with that `tenant_id` in every
   table and zero objects under `t/{tenant_id}/`.
5. Given the agent is asked to export or delete data, then no tool is available and it points to Settings.

**Tests.** Unit: manifest builder/validator, Markdown renderer (RTL text, front-matter), retention date math in
Cairo days. Integration: export→import round trip on Testcontainers + object store; deletion completeness scanner over
all tables; retention job; workspace-scope deletion keeps shared people. E2E: Playwright request export → download
link; request deletion → cancel. Eval: none.

**Dependencies.** F0.4, F0.5, F0.6 (object storage, worker), F0.9 (settings UI). Owner decisions O-A04, O-E0-01.

**Milestone.** M1 (retention policies + `retention.apply`); M7 (export, import, account/workspace deletion, privacy
page).

**Open questions.** O-E0-01 (import scope), O-A04 (default audio retention).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T0.10-01 | Retention: `retention_policies` UI (tenant + per workspace), `retention.apply` daily job, audio tombstone (`captures.audio_deleted_at` proposal), never-before-processed guard | M | T0.9-01, T0.6-05 | M1 |
| T0.10-02 | Export format spec v1 (`docs/export-format.md`): manifest, JSONL per table, Markdown layout, audio/attachments, versioning | S | T0.5-04 | M7 |
| T0.10-03 | Export job + `POST /v1/exports` / `GET /v1/exports/:id`: streaming zip to object storage, tenant/workspace scope, notification + email, 7-day link | L | T0.10-02 | M7 |
| T0.10-04 | Export UI on mobile/web/desktop (request, progress, download, pending-upload warning) ar/en | S | T0.10-03 | M7 |
| T0.10-05 | Account deletion: re-auth, `deletion_requests` with 7-day grace, cancel, T−24 h reminder, `deletion.execute` across tables/objects/PowerSync/devices, completion record | L | T0.4-04, T0.6-05 | M7 |
| T0.10-06 | Workspace permanent deletion (scope `workspace`, shared-people preservation) | M | T0.10-05 | M7 |
| T0.10-07 | Import of Dawwen export into an empty tenant: validator, dry-run report, resumable importer, audio re-upload, rebuild jobs | L | T0.10-03, O-E0-01 | M7 |
| T0.10-08 | Tests: round-trip export/import, deletion completeness scanner, retention edge cases, E2E flows | M | T0.10-05, T0.10-07 | M7 |
| T0.10-09 | Privacy page + help (ar/en): what is stored, retention, no E2EE, backups age-out window, how to export/delete | S | T0.10-05 | M7 |
