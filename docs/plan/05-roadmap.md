# 05 · Roadmap

Milestones `M0`…`M7` (plus the `M1a` sub-gate), their goal, scope, entry/exit criteria and a demo script each; the
re-baseline of review cycle 1; the critical path; parallel work streams; risks; and the spikes that run first.
Scope is expressed in feature IDs from [04-features.md](04-features.md); the epic specs in [`features/`](features/)
own the task-level milestone of every task (the re-baseline below lists the changes they must make). Quality gates
referenced here (test suites, eval gates, budgets, DoD) are defined in [06-quality.md](06-quality.md).

All scope is in (D-010); milestones only order it. D-010 does not require every feature before the first usable
release, so this file delivers a thin vertical slice first. Nothing here changes a Decided item in
[00-decisions.md](00-decisions.md).

## Principles

1. **Thin vertical slice first.** The first usable loop (capture → transcribe → extract → Inbox) ships before any
   breadth: two clients (web + Android), one production Compose stack, core tables only. Breadth (iOS when O-R02
   says so, desktop packaging, native extensions, the telemetry stack, staging) comes later.
2. **Dogfood from M1a.** From the M1a sub-gate the owner captures only in Dawwen on his phone (Play internal track;
   TestFlight when iOS is in scope) and the web. Every later milestone is judged by the owner's daily use, not only
   by tests.
3. **Every milestone ends with a demo** — the script below, run **with real models** (not `AI_FAKE`) on the
   production instance against the synthetic demo tenant until staging exists (M5), then on staging; in Arabic
   first, then the key steps again in English, recorded as a video and linked from the release notes. Clock
   fast-forward steps run on a dev build, never on the production server.
4. **Exit criteria are gates, not wishes.** A milestone closes only when every exit criterion is met, its features
   meet the feature Definition of Done for this increment ([06-quality § DoD](06-quality.md#10-definition-of-done):
   only acceptance criteria tagged at or before the milestone count, 06-quality §1.6), and no `P0`/`P1`
   bug is open against its scope. The `M1a` sub-gate is soft: it starts dogfooding and never blocks M1 work.
5. **Time-boxed, scope flexes (proposed, pending O-R01/O-R02).** Each milestone has a target date (below). When a
   date approaches, tasks that no exit criterion needs move to the next milestone; exit criteria do not move.
6. **Expand/contract only.** No milestone ships a destructive migration (F0.7 migration policy).
7. **Owner decisions are sequenced, not assumed.** Each milestone lists the decisions that must be made before its
   dependent tasks start ("Entry"). An undecided item blocks only the tasks it gates. Every id named in an Entry
   line is indexed in [04-features § Owner decisions](04-features.md#owner-decisions-referenced-by-features) until
   the orchestrator moves it into [00-decisions.md](00-decisions.md) → Open (with options, recommendation, blocks
   and needed-by milestone); M0 entry is verifiable only once the M0-entry rows (O-R01, O-R02, O-AI-05, O-A06,
   O-A07, O-A01, O-A02, O-A03, O-E0-07, O-E0-04/05/06, O-Q01) are there.

## Platform phasing

Proposed in the re-baseline; the owner accepts or changes it through O-R02. D-003 (Expo for iOS/Android/web, Tauri
for desktop) is unchanged; only the order in which targets are built and gated changes.

| Target | Built and gated from | Notes |
|---|---|---|
| Web (Expo web) | M0 | Evergreen browsers; Playwright on 3 engines. |
| Android (Expo) | M0 (dev build), M1a (Play internal track) | Reference mid-range device (O-Q02). |
| iOS (Expo) | When O-R02 adds it — recommended at M1a via EAS if SPIKE-01 shows ≤ 2 extra days, otherwise by M1 exit | Needs the Apple Developer account (O-E0-02) and associated domains. |
| Windows, macOS, Linux (Tauri) | M5 | The Tauri shell scaffold (`T0.1-04`) keeps compiling in CI from M0; no packaging, signing or desktop exit criterion before M5. |

**Platform rule.** Where a task says "all clients", "four clients" or names Tauri desktop, its desktop part ships in
M5 and its iOS part when iOS is in scope; the task keeps its milestone for web and Android.

## Milestone summary

Re-baselined numbers (regenerated in review cycle 2 from the 951 spec task rows + the 25 proposed tasks, with the
re-baseline moves applied; see [04-features § Totals](04-features.md#totals)). `plan-lint` (`T0.1-11`, proposed)
regenerates this table from M0 on.

| Milestone | Theme | First usable features | Tasks | Effort (ideal days) | Longest task chain inside the milestone |
|---|---|---|---|---|---|
| **M0** | Thin walking skeleton (web + Android) | F0.1–F0.8 (thin) | 83 | 181 | 25 d (auth) |
| **M1a** | Capture & inbox (soft dogfood gate) | F1.1–F1.3, F1.4 lite, F2.1–F2.3 (into Inbox), F3.4 undo, F3.5 keyword, F4.1, F4.2, F4.5 list, F4.7 (shell, Inbox, Today, first run) | 95 | 249 | 38 d from project start (auth → upload) |
| **M1** | Voice → filed items, Today | F0.9, F2.4–F2.9, F4.3, F4.4, F5.6 core; evals | 127 | 281 | 24 d (extraction → confidence policy → explain-why); golden set is the calendar-time path |
| **M2** | Agent + daily loop | F0.10 retention, F1.9 lite, F3.1–F3.3, F3.6, F3.7, F4.6 read, F5.1–F5.5, F5.7 | 244 | 540 | 40 d (calendar → plan → close-day → postponement) |
| **M3** | Week, goals, portfolio | F6.1–F6.3, F6.5, F7.1, F7.3 (breakdown), F7.4, F8.1, F8.2, F8.5 | 159 | 353 | 28 d (period → days-off → capacity → weekly review) |
| **M4** | Delegation, meetings, WhatsApp | F8.3, F8.4, F9.1–F9.6 | 105 | 229 | 20 d (diarization → meeting review → send) |
| **M5** | Capture everywhere, desktop release, ops | F1.4–F1.9 (full), desktop releases, telemetry stack, staging | 71 | 187 | 20 d (widgets → car mode) |
| **M6** | Seasons, Ramadan, habits, reflection | F6.4, F7.2, F7.3 (habits), F7.5, F7.6 | 82 | 182 | 24 d (month pack → Wrapped) |
| **M7** | Portability, compliance, public listing | F0.10 (export/import/deletion), F0.7 (store compliance) | 10 | 34 | 18 d (export → import → tests) |

Effort uses `S = 1`, `M = 3`, `L = 7` ideal engineer-days (see [04-features](04-features.md#how-to-read-this-file)).
The sizes assume every platform; platform phasing lowers real effort for M0–M4 without changing these numbers.

## Re-baseline (cycle 1)

Why: the spec snapshot put 198 ideal days in M0 (six client targets, the full Grafana/Prometheus/Loki/Tempo stack,
Ansible, staging) and 502 in M1 before the owner could use anything, so the first owner loop arrived only after
≈ 700 ideal days. The re-baseline keeps every feature (D-010) and changes only order and gates. The spec task
tables still show the old milestones until their owners apply these moves (04-features C-9).

| Task(s) | From → to | Reason |
|---|---|---|
| `T0.6-01` Ansible provisioning; `T0.6-09` staging project | M0 → M5 | Single production Compose stack first; a manual hardening checklist (`T0.6-13`, proposed) stands in. Staging returns with the ops work (06-quality §2.7). |
| `T0.8-04` telemetry stack, `T0.8-05` alert rules, `T0.8-12` observability docs | M0 → M5 | M0–M4 run on structured logs, `/metrics`, an external uptime/heartbeat check and minimal worker alerts (`T0.8-13`, proposed, M1a). |
| `T0.8-03` metrics instrumentation | M0 → M1 (M1a) | Needed for pipeline latency and the queue alert, not for the skeleton. |
| `T0.4-10` envelope encryption | M0 → M1 | First consumer is speech-provider keys. |
| `T0.4-05` passkeys; `T0.4-06` OAuth; `T0.4-09` devices screen | M0/M1 → M2 | Magic link + code is enough for one owner; passkeys need the Apple account and associated domains. |
| `T0.9-06…09`, `T0.9-11`, `T0.9-12` AI model settings UI, try-model, speech-provider keys UI, their tests/docs | M1 → M2 | Defaults come from the bake-off PR; keys are env vars until M2. M1 keeps the settings shell, language/region, time & prayer, privacy & budget. |
| `T0.8-08`, `T0.8-09` cost rollups and Usage UI | M1 → M2 | The budget service (`T0.8-92`) and its alerts stay in M1a. |
| `T0.10-01` retention policies | M1 → M2 | No data ages past a retention window before M2. |
| `T1.3-03` autocomplete, `T1.3-06` drafts, `T1.3-08` keyboard shortcuts | M1 → M2 | Not needed for the capture loop. |
| `T2.2-07` Franco display, `T2.5-03` duplicate matcher, `T2.8-02` alias reinforcement | M1 → M2 | Quality refinements after the first filing loop; ship with their embedding-based M2 siblings. |
| `T2.1-94` on-device captions check, `T4.5-07` calendar component spike | M1 → M2 | Only M2 features use them. |
| `T1.4-02` capture deep links with `autostart` | M5 → M1 (M1a) | Core of F1.4 lite (finding #3). |
| `T1.9-01`, `T1.9-02`, `T1.9-03` car screen, VAD auto-stop, bundled spoken confirmations | M5 → M2 | F1.9 lite (finding #4); CarPlay/Android Auto, agent turn and TTS summary stay M5. |
| `T9.1-01` WhatsApp adapter types | M4 → M3 | 04-features C-2. |
| `T3.5-14` command palette (single owner; replaces the duplicate proposed `T4.7-05`) | M1 → M2 | One owner and one milestone for the palette (cycle 2 #3/#8). The M1 web build uses the sidebar, the header workspace switcher and its `Ctrl/Cmd+0…9` shortcuts; the palette's workspace-switch command (removed from `T4.1-06`) registers through `paletteRegistry` in M2. |

**Corrected in cycle 2.** `T0.5-11` (Recently deleted + restore command) is **not** moved: it stays in M1 because
`T2.7-07` (M1) depends on it and F2.7 AC2's default "تراجع وارمي" outcome lists the capture in Recently deleted and
restores it to `needs_review` (M1 exit 5). **M1a sub-gate pulls** (M1 tasks assigned to the M1a scope so it is
dependency-closed with M1a treated as an ordinal level between M0 and M1): `T2.2-02` (Franco detector, needed by
`T2.2-05`), `T4.4-01`/`T4.4-02` (people schema and name normalization, needed by `T2.3-01`'s context pack; the
people block is empty until people exist).

Proposed new tasks (ids, sizes, milestones) are listed in
[04-features § Proposed tasks](04-features.md#proposed-tasks-not-yet-in-the-epic-specs): F1.4 lite (`T1.4-12…14`),
car mode lite tests (`T1.9-11`), app shell F4.7 (`T4.7-01…04`, `T4.7-06…14`; `T4.7-05` retired as a duplicate of
`T3.5-14`), `kind_hint` (`T2.3-14`), time-log backfill (`T6.5-20`), PDPL spike (`T0.10-10`), import id-remap
(`T0.10-11`), desktop SQLCipher (`T0.5-16`), manual provisioning (`T0.6-13`), minimal ops alerts (`T0.8-13`),
`plan-lint` (`T0.1-11`).

## Capacity and calendar

Every milestone is **throughput-bound, not dependency-bound** — the longest chains are 18–40 days against hundreds
of ideal days. Calendar time scales with the number of people (or supervised coding agents) working in parallel,
and the streams below are designed to be independent.

`weeks ≈ effort ÷ (builders × 4 productive ideal days per week)`, floored by the longest chain:

| Milestone | Effort (d) | 1 builder | 3 builders | Floor (chain) |
|---|---|---|---|---|
| M0 | 181 | ≈ 45 wk | ≈ 15 wk | 6 wk |
| M1a | 249 | ≈ 62 wk | ≈ 21 wk | 4 wk after M0 + store setup |
| M1 (rest) | 281 | ≈ 70 wk | ≈ 23 wk | 6 wk + golden-set recording time |
| M2 | 540 | ≈ 135 wk | ≈ 45 wk | 10 wk |
| M3–M7 | 985 | ≈ 246 wk total | ≈ 82 wk total | — |

**Target dates (proposed; binding once O-R01 and O-R02 are answered).** Planning assumption P: three builders
(people, or one developer supervising coding agents at the same measured output), 12 ideal days per week, +15 %
buffer, start Sunday 2027-01-03. Under P:

| Gate | Target date (Thursday) | Rule |
|---|---|---|
| M0 exit | 2027-04-29 | Time-boxed: scope not needed by an M0 exit criterion moves to M1a. |
| M1a soft dogfood gate | 2027-10-14 | Owner starts capturing only in Dawwen; findings feed M1. |
| **M1 exit (hard date)** | **2028-04-20** | Time-boxed: M1 tasks that no M1 exit criterion needs move to M2 from 6 weeks before the date. Exit criteria do not move. |

With one builder the same scope roughly triples the calendar (M1 exit ≈ 2030), which is why O-R01 and O-R02 are
the first owner decisions. M2 and later get dates when M1a has produced a measured velocity (re-forecast at the
M1a gate). Release dates must never be promised externally before M1 exit. Dates were recomputed in review cycle 2
from the regenerated effort (cycle 1: M1a 2027-09-30, M1 2028-03-23); `plan-lint` (`T0.1-11`) recomputes them on
every plan change so they cannot drift silently again.

## Milestones

Each milestone below lists: **Goal**, **Scope** (first-usable features, then increments of earlier features),
**Entry** (what must be true to start), **Exit** (measurable gate), **Checkpoints** (build order inside the
milestone), **Demo script**, and **Decisions needed**.

### M0 — Thin walking skeleton

**Goal.** A signed-in owner can create a row offline on Android (dev build) and on the web, see it sync to Postgres
and back to the other client, with RLS enforced, structured logs that follow a request through a job, backups
running and a restore proven, and every screen rendering correctly in Arabic (RTL) and English (LTR).

**Scope.** F0.1; F0.2 (tokens, components batches 1–2, RTL utilities, theme, a11y layer, web visual regression);
F0.3; F0.4 (magic link + 6-digit code, JWT, RLS, owner bootstrap, client auth on web + Android, security suites);
F0.5 for the **core tables only** (identity, `user_settings`, `workspaces` and the demo row's table: command
framework, sync codegen, upload applier, conflict matrix, web OPFS); F0.6 (**one production Compose stack, no
staging**: Caddy, Postgres, object store, pgBackRest + restore drill, secrets, manual hardening checklist
`T0.6-13`); F0.7 (CI, web E2E, server images, tag-triggered production deploy with health gate and auto-rollback,
migration safety, web release); F0.8 (pino structured logs with the PII redactor, request/trace ids through pg-boss
jobs, `ai_usage` write path, scrub tests, external uptime + backup heartbeat `T0.8-10`). From 03-ai: `T0.9-90`,
`T0.9-91`, `T0.9-92`, `T0.8-90`, `T2.1-91`, `T2.1-92`, `T2.3-90`, `T3.4-90`. From 06-quality: CI skeleton, Q-03 if
Maestro starts early. Plan tooling: `plan-lint` (`T0.1-11`, proposed) so 04/05 derived tables and `progress.html`
are regenerated, not hand-patched. The golden-set recording flow may start (calendar-time path, needs O-AI-05).
**Not in M0:** iOS (unless O-R02 includes it cheaply), Tauri builds, the telemetry stack, Ansible, staging,
passkeys, OAuth.

**Entry.**
- Spikes SPIKE-01 (Android + web legs; iOS leg only if O-R02 includes iOS), SPIKE-02, SPIKE-03 (magic link,
  tenant-scoped users), SPIKE-07, SPIKE-13 scheduled in the first two weeks (see [§ Spikes first](#spikes-to-run-first)).
- Owner decisions answered or explicitly deferred with a dev-only stand-in: O-R01 and O-R02 (capacity, re-baseline),
  O-A01 (object storage), O-A02 (off-site backup), O-A06 (PowerSync licence), O-A07 (VPS/region), O-E0-07 (domain),
  O-E0-04/05/06 (typeface, copy register, numerals), O-Q01 (external monitor), O-A03 (email provider: dev uses a
  local mail catcher; production magic links need it by M0 exit, 04-features C-8). No store account is needed:
  the Android dev build is installed directly (EAS `development` profile or a local build (verify EAS free-tier
  limits)).

**Exit.**
1. `pnpm i && pnpm dev` on a fresh clone renders the seeded Arabic workspace list in < 5 min (F0.1 AC1).
2. Offline create on the Android dev build and on the web → reconnect → row on the other client in < 5 s; conflict
   cases from 02-architecture §3.4 pass as integration tests.
3. Cross-tenant fuzz suite green (no row of tenant B readable or writable as tenant A via API, sync or SQL role).
4. Production reachable over HTTPS; restore drill passed once with RPO ≤ 5 min, RTO < 2 h; external uptime and
   backup-heartbeat alerts proven once by a drill.
5. One request id followed in the structured logs from API → pg-boss job → fake provider call; scrub tests green.
6. CI: lint, typecheck, unit, integration (real Postgres), Playwright web E2E in ar + en; required checks protect
   `main`; tag-triggered production deploy with health gate and auto-rollback proven once (rollback drill against
   the synthetic tenant).
7. RTL/LTR visual baselines exist for every M0 screen on **web**. (Android baselines need the Maestro job
   `T0.7-03`, M1a, and `T0.2-13`, M1; they are not an M0 criterion.)

**Checkpoints.** (a) repo + CI + Compose dev → (b) Postgres + RLS + auth API → (c) PowerSync + one synced table →
(d) web and Android signed in → (e) production stack + backups + restore drill + heartbeat.

**Demo script.**
1. Fresh clone on a laptop: `pnpm i && pnpm dev`; open the web app; it opens in Arabic, RTL, seeded workspaces
   "مطعم زايد", "Toctive", "شخصي".
2. Sign in by magic link (6-digit code) on the web app and on the Android dev build.
3. Phone in airplane mode: create a row "اتصل بالمورد بكرة"; switch the language to English at runtime; the layout
   mirrors without restart.
4. Airplane mode off: the row appears on the web in < 5 s.
5. Follow the write's request id through the structured logs (api → job); show the redacted line (no text, only ids).
6. Show the latest restore-drill report and the backup heartbeat in the external monitor.

**Decisions needed.** See Entry.

### M1a — Capture & inbox (soft dogfood gate inside M1)

**Goal.** The owner captures by voice or text on his Android phone and the web, offline or online, and from a locked
phone in ≤ 3 s through a capture shortcut; Dawwen transcribes, cleans and extracts items into the **Inbox**; he
assigns the workspace by hand, finds anything by keyword offline, and undoes any step. This is the first thing he
uses daily.

**Scope** (95 tasks, 249 d; task ids per feature): F0.2 (`09`) · F0.6 (`10` SPIKE-06) · F0.7 (`03` Maestro, `07`
EAS, `08` OTA) · F0.8 (`03` metrics, `13` minimal alerts, `92` budget service) · F0.9 (`01` shell, `02` language &
region) · F1.1 (`01`–`06`, `09`, `10`) · F1.2 (`01`–`05`, `07`–`09`, `11`, `12`) · F1.3 (`01`, `02`, `04`, `05`, `09`,
`10`) · F1.4 lite (`02`, `12`–`14`) · F2.1 (`01`, `02`, `04`–`07`, `09`, `12`, `13`, `96`) · F2.2 (`01`–`05`,
`08`) · F2.3 (`01`–`06`, `09`, `10`) · F2.9 (`01`, `02`: policy engine fixed to "always ask") · F3.4 (`01` undo
engine) · F3.5 (`01`, `06`, `07` keyword search) · F4.1 (`01`, `02`, `04`–`07`, `11`; `06` without the palette
entry, which moves to `T3.5-14`) · F4.2 (`01`, `02`, `05`, `08`, `12`) · F4.4 (`01`, `02`: people schema and name
normalization only, so `T2.3-01`'s context pack resolves; no people UI) · F4.5 (`01`–`03` list view) · F4.7
(`01`–`04`, `06`, `07`, `10`, `11`, `13`, `14`: shell, Inbox with Processing + Unfiled, Today card registry, first
run core steps).
**Dependency closure.** With M1a treated as an ordinal level between M0 and M1, no task in this list depends on an
M1-only task (04-features § Consistency findings, cycle 2 re-run).
Models: 03-ai seed defaults, shown as **provisional** in Settings (their `ai_usage.config_hash` separates M1a data
from later runs); D-005 is met at M1 exit when the bake-off picks the defaults.

**Entry.** M0 exit. SPIKE-05, SPIKE-06, SPIKE-08, Q-04 (device performance harness, for exit 2–3) and SPIKE-12
part A (iOS App Shortcut from Expo, if iOS is in scope) done. Decisions: O-E0-02 (Google Play Console; Apple
Developer account if iOS), O-AI-03 (budget cap), O-AI-04 (privacy level), O-Q02 (reference devices, for exit 2–3),
O-E4-04 (phone tab set; the route map works with either answer).

**Exit (soft gate).**
1. Play internal-track build (and TestFlight if iOS is in scope) on the owner's phone; web on production; one OTA
   update delivered.
2. Locked phone → recording started through a capture shortcut (quick action, launcher shortcut, or iOS Action
   button) **≤ 3 s p50** over 20 tries on the reference device (`T1.4-14`).
3. Record button responsive < 150 ms; capture saved locally before any network call; Maestro airplane-mode and
   kill-mid-upload suites green on Android; the Maestro job (`T0.7-03`) captures ar and en screenshots (approved
   native baselines, `T0.2-13`, by M1 exit).
4. 60 s note → items in the Inbox: p50 and p95 reported over ≥ 30 runs of the latency probe (06-quality §2.7) with
   provisional defaults (indicative; the NFR gate is M1 exit 1).
5. Keyword search finds items offline; undo works for every M1a action offline and online.
6. Budget cap enforced with alerts at 50/80/100 % (test cap); minimal ops alerts (`T0.8-13`) fire in a drill.
7. **Soft dogfood gate:** the owner captured only in Dawwen for **5 consecutive working days**. Findings on naming,
   Inbox layout and review load are filed as `dogfood-m1a` issues and triaged before M1 checkpoint (e). Missing the
   gate does not stop M1 work; it is re-run.
8. **First run:** a fresh install completes the M1a onboarding steps (name & language, workspaces with شخصي
   auto-created, mic priming + test capture into the Inbox) in **≤ 2 min median** over 5 scripted Maestro runs;
   skip-all lands on Today with شخصي and a "كمّل الإعداد" card; killing the app mid-flow resumes at the same step
   (`T4.7-13`).

**Demo script.** (production, synthetic demo tenant, real provisional models, phone in Arabic)
0. Fresh install: onboarding asks the name and language, creates "Toctive" and "مطعم زايد" next to شخصي, primes the
   microphone and records a test capture that lands in Inbox → Processing.
1. Phone locked. Press the Action button / long-press the app icon → "سجّل فكرة" → recording starts in ≤ 3 s.
2. In airplane mode, say "محتاج أعمل الـ pitch deck بتاع Toctive قبل آخر الأسبوع" → "محفوظ على الجهاز" in < 1 s.
3. Airplane mode off: the item appears in Inbox → Unfiled with its transcript; assign it to Toctive by hand.
4. Undo the assignment; it returns to Unfiled.
5. Offline, search "pitch" and find it.

### M1 — Voice → filed items, Today

**Goal.** Dawwen files what the owner says: it splits multi-item notes, resolves Egyptian dates, routes to the
right business/project/people, applies the confidence policy, explains why and undoes in one tap. Defaults are
chosen by the golden-set bake-off (D-005). He opens the app on **Today** (due and overdue items, Inbox counts),
gets reminders, and uses it daily.

**Scope.** Every M1 task not in M1a (127 tasks, 281 d). First usable: F0.9 (time & prayer, privacy & budget
sections; AI model UI is M2), F2.4, F2.5, F2.6, F2.7, F2.8 (correction capture), F2.9 (full policy, review UI,
clarifications), F4.3 (deadlines, reminders, push + local, Notifications segment), F4.4 (directory, aliases,
person page), F5.6 (prayer computation, location, anchors). Increments: F0.2 (`T0.2-08` DateTimePicker, `T0.2-13`
native screenshots), F0.4 (`T0.4-10`), F0.5 (`T0.5-11` Recently deleted + restore, kept in M1 for F2.7's default
undo; `T0.5-12` SQLCipher on native, `T0.5-14` sync telemetry), F0.7
(`T0.7-11`), F0.8 (`T0.8-06` crash reporting), F1.1/F1.2/F1.3 remaining (playback, local deletion policy, sign-out
guard, paste handling, help), F2.1 (keyterms, reprocess, timeline, E2E, eval wiring), F2.2 (Franco detector,
transcript edit, eval), F2.3 (recent linking, E2E, eval, `T2.3-14` `kind_hint`), F4.1 (aliases, vocabulary
hand-off), F4.2 (projects, tags, invariant, tests), F4.7 (`T4.7-09` Needs review + Notifications segments mounted;
`T4.7-12` onboarding steps city, prayer-features choice, key people + STT vocabulary, notification priming), 03-ai
`T2.1-90`/`T2.1-93`/`T2.1-95`/`T2.3-91` (bake-off, adapters, golden set, eval harness), `T4.6-01` (calendar spike
for M2).

**Entry.** M0 exit (M1 tasks run in parallel with M1a; the soft gate is not a prerequisite). SPIKE-09, SPIKE-10.
Decisions: O-AI-05 (golden dataset content) — **decide during M0**, it blocks the eval harness and every default
model choice; O-AI-01 (paid STT for the bake-off); O-A04 (audio retention); O-A05 (push payload privacy); O-E0-08
(crash reporting); O-E2-01…04; O-E5-01; O-Q02 (reference devices); O-E7-01 (whether a Ramadan subset is pulled
forward) before M1 planning closes.

**Exit.**
1. NFR latency on the **production host** via the synthetic-tenant latency probe (06-quality §2.7) with the
   eval-chosen defaults: a 60 s note → filed items **p50 < 10 s, p95 < 25 s** over ≥ 100 runs; record button
   responsive **< 150 ms** on the reference mid-range Android device (and the reference iPhone if iOS is in scope).
2. Never-lose-a-thought: Maestro airplane-mode and kill-mid-upload suites green on Android (iOS per O-R02, plus the
   manual iOS checklist); the 3-day offline backlog chaos script drains with zero lost captures on the ephemeral
   CI stack.
3. Golden set v1 (210 samples, 03-ai §6.2) stored, baselines recorded for `stt.transcribe`, `text.cleanup`,
   `extract.items`, `extract.datetime`, `route.workspace`; all 03-ai hard floors met by the chosen defaults (e.g.
   date accuracy ≥ 0.90, hallucination ≤ 0.2/min) under the eval-statistics rules of
   [06-quality §3.1](06-quality.md#31-eval-statistics). STT bake-off report published and defaults merged by PR.
4. Eval CI gates active as defined in 03-ai §6.5 (PR smoke tripwire + full affected slice as the merge gate,
   nightly drift canary, monthly full drift run) with the floor statistics of
   [06-quality §3.1](06-quality.md#31-eval-statistics).
5. Undo works for every pipeline action offline and online; explain-why shown for every filed field.
6. Budget alerts at 50/80/100 % proven with a test cap; month-to-date AI cost visible in Settings → Privacy &
   budget (the full Usage screen is M2).
7. The app opens on Today; the Inbox shows all four segments; reminders fire after a prayer-anchored phrase; the
   onboarding includes city, prayer-features choice (per O-E5-01), key people and notification permission, and a
   skipped step appears on the "كمّل الإعداد" card.
8. **Dogfood gate (filing quality):** the owner has used Dawwen as his only capture tool for 10 consecutive working
   days with ≤ 2 corrections per 10 filed items on average (from `corrections`), and filed no `P0`/`P1` bugs in the
   last 5 days.

**Checkpoints.** (a) dates/prayer anchors + reminders; (b) routing + people; (c) splitting + confidence policy +
review segment; (d) explain-why, undo, corrections; (e) triage of `dogfood-m1a` findings; (f) golden set + bake-off
+ defaults; (g) Today + Notifications segment + store builds + dogfood.

**Demo script.** (production, synthetic demo tenant, real models, phone in Arabic)
1. Put the phone in airplane mode. Press and hold record:
   "فكرني بكرة بعد الضهر أكلم أحمد المحاسب بتاع مطعم زايد بخصوص الفواتير، وكمان محتاج أعمل الـ pitch deck بتاع
   Toctive قبل آخر الأسبوع، ودي urgent." The capture shows "محفوظ على الجهاز" in < 1 s.
2. Turn airplane mode off. Within 25 s two items appear: a task in **مطعم زايد** (person أحمد المحاسب, reminder
   tomorrow after Dhuhr with the computed time) and a task in **Toctive** (deadline = last workday of this week,
   priority high).
3. Tap "ليه؟" on the second item: the workspace was chosen from the alias "pitch deck" → Toctive; the deadline from
   "آخر الأسبوع" with the Fri/Sat weekend rule.
4. Move the first item to another project by hand, then tap **Undo**; it moves back. Show the correction recorded.
5. Type in Franco: "2ablet el supplier yom el 7ad el sob7" → an event on Sunday morning.
6. Show the reminder notification arriving after Dhuhr (fast-forwarded clock on a dev-build device or a real wait).
7. Open the app: it lands on Today with the two items and the Inbox counts; an ambiguous capture waits in Inbox →
   Needs review.
8. Settings → Privacy & budget: month-to-date cost vs cap; the bake-off report lists the `extract.items` default
   and its eval score.
9. Switch UI to English; repeat step 2's view; names and Arabic titles stay correct with bidi isolation.

**Decisions needed.** See Entry.

### M2 — Agent + daily loop

**Goal.** The owner talks to Dawwen (text or voice) to find, change and plan his work; every morning he gets a
realistic plan and a ~2-minute spoken brief in Egyptian Arabic, and every evening a short close-the-day ritual;
slipping tasks are handled honestly; nudges are rare and controllable; in the car he captures hands-free.

**Scope.** First usable: F3.1, F3.2, F3.3 (seed voice), F3.6 (dossier, promises, explicit memory), F3.7
(framework, push/in-app, two triggers), F4.6 (Google + Microsoft read, busy model), F5.1, F5.2 (seed TTS), F5.3,
F5.4, F5.5, F5.7 (in-app focus, Android ongoing notification), **F1.9 lite** (`T1.9-01…03`, `T1.9-11`: full-screen
record target, auto-stop on silence, bundled spoken "اتسجلت" confirmation, no reading required), **F0.10**
retention (`T0.10-01`). Increments: F1.1 live captions, F2.5 embedding duplicates (+ `T2.5-03`), F2.6 embedding
signals, F2.8 few-shots/proposals (+ `T2.8-02`), F2.9 voice answers, F3.4 confirmations + activity log + agent
undo, F3.5 embeddings + hybrid Q&A, F4.1 voice switch ("حوّلني على شركة X"), F4.2 tag/group management + agent
tools, F4.3 web push, F4.4 merge + agent tools, F4.5 board/calendar/saved views, F4.7 (`T4.7-08` Agent
destination and brief/plan cards through the Today card registry; onboarding steps registered by F5.5 energy preset
`T5.5-02` and F5.2/F5.3 brief and close times), F3.5 command palette (`T3.5-14`, moved from M1, single owner), F5.6 planner blocks/UI/notify, F0.9 workday & energy section and the AI model UI
moved from M1 (`T0.9-06…09`, `T0.9-11`, `T0.9-12`), F0.8 cost rollups + Usage UI (`T0.8-08`, `T0.8-09`), F0.4
passkeys/OAuth/devices (`T0.4-05`, `T0.4-06`, `T0.4-09`), F1.3 autocomplete,
drafts, shortcuts, F2.2 Franco display, `T2.1-94`, `T4.5-07`. 03-ai: `T3.4-91` (agent safety), `T3.5-90`
(embedding eval), `T2.8-90`, `T0.8-91`.

**Entry.** M1 exit met (including the dogfood gate). SPIKE-04 and `T4.6-01` done. Decisions: O-E3-01…05, O-E4-01,
O-E5-02; O-AI-02 (paid TTS) needed by M3 at the latest.

**Exit.**
1. Agent tool-suite eval (≥ 80 cases, 03-ai §6.2) meets tool-call correctness baseline; all must-confirm and
   must-refuse cases pass (100 %); injection cases refused (100 %).
2. Agent latency L0: TTFT p50 < 1.2 s, p95 < 2.5 s; TTS first audio < 800 ms (03-ai §8.6) on production via the
   synthetic tenant.
3. Every agent write is in the activity log and undoable; `bulk` and `external` always confirmed.
4. Daily plan respects hard constraints in 100 % of the planner fixture suite (busy blocks, prayer blocks, work
   hours, slack); deterministic fallback produces a plan with AI disabled and offline.
5. Morning brief generated and playable by 07:00 local on 5 consecutive workdays; no invented facts in the
   grounding validator over the eval set.
6. Nudges: at most the configured daily cap delivered; every nudge dismissible; feedback captured.
7. Car mode lite completes capture → spoken confirmation without looking at the screen (Maestro with injected audio
   on Android; no-look manual checklist).
8. Dogfood gate: 10 consecutive workdays using plan + brief + close-day; AI cost within the cap.

**Checkpoints.** (a) tool layer over `core` commands + agent text chat; (b) confirmations/undo/activity log;
(c) voice turns + TTS; (d) hybrid search + people memory; (e) plan generation (with or without calendar, see C-3)
→ brief → close-day → postponement; (f) calendar read; (g) nudges framework; (h) car mode lite; (i) settings/usage
items moved from M1.

**Demo script.**
1. Voice to the agent: "إيه اللي ورايا النهارده في كل الشركات؟" → spoken answer in Egyptian Arabic with citations
   to items.
2. "أجّل كل مهام مطعم زايد اللي ملهاش ميعاد للأسبوع الجاي" → confirmation sheet with a diff (bulk) → confirm →
   Undo from the activity log.
3. "إيه اللي وعدت بيه حسن؟" → list of promises with sources.
4. Morning: open Today; the plan blocks around a calendar meeting, Dhuhr and Asr; play the ~2-minute brief.
5. Mark one task done, start a 50-minute focus session, receive no notifications during it except a prayer-time
   pause.
6. Evening close-day: settle the rest ("الباقي بكرة"); a task postponed for the third time triggers the
   postponement sheet with six options; choose "break it down" → the agent proposes sub-tasks.
7. Switch workspace by voice: "حوّلني على Toctive".
8. Car mode lite on Android: tap the full-screen button, say "لازم أمر على البنك بكرة الصبح", stop talking → auto-stop
   → spoken "اتسجلت".

**Decisions needed.** See Entry.

### M3 — Week, goals, portfolio

**Goal.** The owner closes each week with a short review conversation, sets capacity per business and theme days,
links work to goals, sees all businesses on one screen with conflicts and a health read, and tracks time lightly.

**Scope.** First usable: F6.1, F6.2, F6.3, F6.5 (in-app timers), F7.1, F7.3 (breakdown to milestones/tasks), F7.4,
F8.1, F8.2 (without WhatsApp renegotiate), F8.5. Increments: F0.4 app lock, F2.3 goal linking, F2.6 goal proposals,
F3.2 goal tools, F3.3 bake-off voice (`T3.3-90`), F3.6 suggested facts + pre-meeting brief, F4.4 contacts import,
F4.5 timeline, F4.6 write-back + CalDAV + plan blocks, F5.2 winning voice, F5.5 learned suggestions, F7.2 season
CRUD + `calendar_overrides` + days-off resolver (`T7.2-01/02/12`), F6.5 time-log backfill review (`T6.5-20`,
proposed; uses the `kind_hint` tags written since M1). Shell registrations (F4.7 contract): Goals, Capacity, Time,
Reviews and Portfolio destinations in the route map; the review, capacity and "محتاج انتباه" Today cards; the
weekly-review setup step (`T6.1-06` creates the `nudge_rules` row from it). Prep for M4: `T9.1-01` adapter types (moved from M4, C-2) +
`T9.1-04` fake WhatsApp adapter, `T9.2-90`, `T9.3-90`, `T8.4-90` spikes, PDPL spike `T0.10-10` (proposed).

**Entry.** M2 exit met. Decisions: O-AI-02 (paid TTS), O-E4-02, O-E4-03, O-E6-01, O-E6-02, O-E8-02.

**Exit.**
1. On the `review.weekly` eval set (≥ 20 seeded weeks with scripted user turns, 03-ai §6.2), every simulated review
   reaches every step with a **median ≤ 15 user turns** (proposed; the F6.1 owner confirms the number in the spec);
   every number shown is code-computed (validator rejects LLM-originated numbers: 0 violations). Wall-clock time is
   measured only on real reviews (exit 6).
2. Capacity plan-vs-actual per workspace matches SQL ground truth on both `Repo`s (contract tests).
3. Orphan and starving-goal detectors pass the F7.4 fixture suite (AC1–AC6) with zero misclassified fixtures
   (deterministic rules, so the check is exact).
4. Conflict detector: fixture suite of cross-business collisions detected with no false positives on the
   "no-conflict" fixtures.
5. TTS bake-off report merged; MOS of the chosen Egyptian voice recorded.
6. Dogfood gate: 3 consecutive weekly reviews completed by the owner, owner-timed **median ≤ 15 min**; measured
   target (reported, owner-behavior, not a build gate): ≥ 90 % of the owner's open tasks link to a goal or the
   maintenance goal.

**Checkpoints.** (a) `core/time/period.ts` + days-off + capacity; (b) time tracking; (c) goal tree + breakdown;
(d) weekly review; (e) theme days; (f) portfolio + conflicts + orphan/starving + pulse; (g) calendar write-back.

**Demo script.**
1. Thursday after Isha (default slot pending O-E6-01): the review starts by voice; Dawwen clears the inbox with the
   owner, shows planned vs actual hours per business ("Toctive خدت 14 ساعة من 20 مخططين").
2. Commit next week: Sunday = مطعم زايد theme day, capacity 40 % Toctive / 40 % مطعم زايد / 20 % شخصي.
3. Open the Goal Tree: yearly goal → season goal → this month's milestone → this week's tasks; tap a task "ليه؟"
   shows the chain.
4. Portfolio view: four tiles, one red pulse; a conflict card "اجتماع المورد يوم الأحد بيتعارض مع يوم Toctive".
5. Starving-goal alert for a goal with no activity in 3 weeks; the agent proposes one next action.

**Decisions needed.** See Entry.

### M4 — Delegation, meetings, WhatsApp

**Goal.** The owner forwards voice notes and messages to Dawwen on WhatsApp and they get filed; he delegates and
follows up with staff, clients and suppliers through WhatsApp with confirmation; records meetings and gets
decisions and per-person action items; talks to the agent over WhatsApp.

**Scope.** First usable: F8.3, F8.4, F9.1, F9.2, F9.3 (opt-in, off by default, ToS warning — D-008), F9.4, F9.5,
F9.6. Increments: F3.4 non-reversible external groups, F3.7 WhatsApp channel, F4.3 WhatsApp reminders, F6.1
waiting-for step, F8.2 renegotiate action, F8.5 delegation metrics.

**Entry.** M3 exit met (fake adapter and spikes from M3 done). SPIKE-11 and `T0.10-10` (PDPL) results recorded;
the processor register and data-category map (02-architecture §9.5, pending) published. Decisions: O-E9-01…04,
O-E8-01 (recording consent), O-AI-06 (= 03-ai open question 6, external autonomy; until answered every external send
is confirmed), O-R03 (data-protection posture).
A WhatsApp Business number and Meta app approved (verify lead time; template approval can take days).

**Exit.**
1. Webhook: verify → persist → `200` in < 1 s p95; duplicate deliveries deduped (contract suite green for official,
   bridge and fake adapters).
2. Forwarded voice note → filed items with the same latency NFR as in-app capture (+ media download time); all
   forwarded content is `provenance='external'` and quarantined (injection eval cases 100 % refused).
3. Every outbound message previewed with exact text + recipient and confirmed; Egyptian etiquette windows
   (Jumu'ah, post-adhan, night) enforced by tests.
4. Meeting mode: diarization DER, decision recall and action-item attribution baselines recorded on the
   **10-meeting M4 slice** (03-ai §6.2; point-estimate floors at M4, bound-based from M5 with 15 meetings, 03-ai
   §6.4 and 06-quality §3.1 rule 3); 60-minute recording survives app backgrounding and an interruption on iOS and Android.
5. Bridge adapter is not started by default (`bridge` Compose profile) — verified by deploy smoke.
6. Dogfood gate: 2 weeks of real delegations tracked to done or waiting-for.

**Checkpoints.** (a) adapter interface + fake + in-app delegation/waiting-for (no WhatsApp); (b) official Cloud API
inbound; (c) outbound with templates + confirmation; (d) agent over WhatsApp; (e) meeting mode; (f) bridge adapter.

**Demo script.**
1. In WhatsApp, forward a voice note from the restaurant manager to the Dawwen number: "يا ريس الفريزر بايظ ومحتاجين
   فني قبل الخميس" → Dawwen replies "اتسجلت في مطعم زايد: إصلاح الفريزر قبل الخميس ✓ — تراجع؟".
2. In the app: delegate "اطلب عرض سعر من المورد" to أستاذ محمود → preview of the WhatsApp message in polite Egyptian
   register → confirm → waiting-for item created.
3. Two days later (clock advanced on an ephemeral Compose demo stack with real models; staging arrives in M5):
   follow-up proposal; confirm; reply from محمود "تمام خلصت" → the item is marked done-claimed for the owner to
   accept.
4. Record a 10-minute meeting with 3 speakers; map speakers; review decisions and action items per person; send
   action items to attendees (each send confirmed).
5. Owner messages the Dawwen number: "إيه المتأخر عند محمود؟" → answer in the chat.

**Decisions needed.** See Entry.
### M5 — Capture everywhere, desktop release, ops

**Goal.** Capture in under 3 seconds from anywhere: home/lock-screen widgets, Apple Watch and Wear OS, share
sheet, email-in, desktop global hotkey and tray, and the full car mode; signed desktop releases on Windows, macOS
and Linux with auto-update; and the operations layer deferred from M0 (telemetry stack, provisioning automation,
staging).

**Scope.** First usable: F1.4 (widgets, Control Center, Live Activity), F1.5, F1.6, F1.7, F1.8, F1.9 full
(`T1.9-04…10`: spoken summary, ask-Dawwen in the car, entry points, CarPlay/Android Auto per O-E1-01); F0.7 desktop
release pipeline (`T0.7-10`). Ops: F0.8 telemetry stack, dashboards and alert rules (`T0.8-04`, `T0.8-05`,
`T0.8-12`, after Q-01); F0.6 Ansible provisioning (`T0.6-01`) and staging (`T0.6-09`, placed per 06-quality §2.7);
desktop E2E (Q-02). Increments: F0.5 desktop SQLCipher with the key in the OS keychain (`T0.5-16`, proposed), F2.7
desktop undo, F4.3 desktop notifications, F5.2 car/widget/watch playback, F5.3 tray prompt, F5.7 Live
Activity/Focus filter/tray/watch, F6.5 tray/widget/watch timers; the desktop parts of every earlier "all clients"
task (platform rule) and of `T3.1-10`, `T6.1-12`, `T8.1-07`, `T8.2-08`, `T8.3-09` (04-features C-1).

**Entry.** M4 exit met. SPIKE-12 (rest) and Q-01, Q-02 done. Decisions: O-E0-03 (code-signing certificates —
Apple Developer ID and a Windows signing certificate; lead time (verify)), O-E1-01, O-E1-02, O-E1-04, O-A03
(inbound email).

**Exit.**
1. Time-to-captured (gesture → local row + file) ≤ 3 s p95 on each surface, measured by the latency scripts in each
   feature's tests (widget, watch, share, desktop hotkey).
2. Watch → phone transfer dedupes on capture id with zero loss in the kill/retry suite.
3. Desktop: signed + notarized macOS universal build, signed Windows installer, AppImage/deb/rpm; updater refuses an
   invalid signature (F0.7 AC5); stable and beta channels live; the desktop database is SQLCipher-encrypted with
   its key in the OS keychain.
4. Car mode full completes a capture-and-confirm loop and an agent question without looking at the screen (Maestro
   with injected audio on Android; in-car manual checklist on both platforms).
5. Email-in: a forwarded email becomes a quarantined external capture.
6. Ops: telemetry stack running within the Q-01 footprint and its memory limits; F0.8 dashboards and alert rules
   live; the provisioning playbook rebuilds a fresh VPS to a passing deploy smoke; staging live under the
   06-quality §2.7 rules (smoke and latency probe only).

**Checkpoints.** (a) desktop pipeline + hotkey/tray; (b) Android widget + iOS widget (SPIKE-12 approach); (c) share
sheet; (d) watch apps; (e) car mode full; (f) email-in; (g) telemetry stack, Ansible, staging.

**Demo script.**
1. On the Windows desktop, press the global hotkey while in another app, say "ابعت العقد لهشام النهارده" → toast
   "اتسجل" in < 3 s; tray shows the Today top 3.
2. iPhone lock screen widget → record → capture saved (lock-screen policy per O-E1-02).
3. Apple Watch: raise, tap, speak → item appears on the phone.
4. Share a PDF invoice from WhatsApp to Dawwen → attachment capture in the right workspace.
5. Car mode on Android: "دوّن: لازم أمر على البنك بكرة الصبح" → spoken summary "اتسجلت لبكرة الصبح"; then
   "إيه أول حاجة بكرة؟" → short spoken answer.
6. macOS: install the beta update from the tray.
7. Open the pipeline dashboard in Grafana and the alert history.

**Decisions needed.** See Entry.

### M6 — Seasons, Ramadan, habits, reflection

**Goal.** The year gets a rhythm: 12-week seasons with kickoff and close, a first-class Ramadan mode, habits tied to
goals and prayer anchors, a monthly letter, a sealed voice letter to the future self, and a yearly Wrapped.

**Scope.** First usable: F6.4, F7.2 (Hijri computation + user confirmation, Ramadan profile, season reviews), F7.3
habits and habit tracking (incl. widget/watch check-ins), F7.5, F7.6. Increment: F2.4 resolver reads confirmed
dates from `calendar_overrides` (`T7.2-07`).

**Entry.** M5 exit met (widgets/watch exist for habit check-ins). Decisions: O-E7-01…04, O-E6-03. Ramadan dates
for the coming Hijri year computed and awaiting confirmation.

**Exit.**
1. Hijri parity tests green against the SPIKE-09 reference; ±1-day shift propagates to schedules and draft plans.
2. Ramadan mode on staging reshapes work hours, brief/close times, capacity factor and quiet windows (fixture
   suite); `plan.daily` Ramadan eval fixtures pass hard constraints.
3. Monthly letter generated through Batch, with the synchronous fallback starting at 18:00 local, and **ready by
   18:30 local on day 1** (F6.4 AC1); 0 LLM-originated numbers; eval rubric ≥ baseline.
4. Future letter stays sealed (not transcribed or indexed) until its delivery date; delivered exactly once.
5. Wrapped generated for a seeded 12-month tenant; share cards redact by default (per O-E7-04).

**Checkpoints.** (a) Hijri + `calendar_overrides` confirmation; (b) Ramadan profile + integrations; (c) habits;
(d) season kickoff/close; (e) monthly letter; (f) future letter; (g) Wrapped.

**Demo script.**
1. A `ramadan_confirm` nudge: "رمضان متوقع يبدأ يوم …، أأكده؟" → confirm; shift by one day; plans update.
2. Ramadan Today: iftar countdown, work hours 10:00–15:00, brief at the Ramadan time, capacity reduced.
3. Habit "ورد قرآن بعد الفجر" (if religious features enabled) logged from a notification action; RTL heatmap.
4. Season close: review of 12 weeks, carry-over decisions, kickoff of the next season.
5. Open the monthly letter and press "اسمع".
6. Record a letter to the future self for 6 months ahead; show it sealed.
7. Play Wrapped on the seeded year; share a redacted card.

**Decisions needed.** See Entry. O-E7-01 may move part of this scope earlier.

### M7 — Portability, compliance, public listing

**Goal.** The owner can take all his data out and bring it back, delete a workspace or the whole account, and the
apps are ready for public store listings (compliance, privacy page), preparing for SaaS-later (D-002) without
adding billing.

**Scope.** F0.10 export/import/account and workspace deletion/privacy page (`T0.10-02…09`), import id-remap
(`T0.10-11`, proposed), F0.7 store compliance (`T0.7-12`); export coverage added by features (e.g. `T6.4-11`)
verified.

**Entry.** M6 exit met. Decision O-E0-01 (import scope).

**Exit.**
1. Round-trip: export → import into an empty tenant → table-by-table equality **modulo the id remap** (every row,
   FK, `action_log` payload, object key and embedding mapped through the remap table; audio checksums equal) on a
   seeded 12-month tenant.
2. Two-tenant import: the same export imported twice into two new tenants on the same instance, and once next to
   the live source tenant, succeeds with no primary-key collision and no cross-tenant reference (`T0.10-11`;
   02-architecture §2.1 must state the id-remap rule, finding cycle 1 #1).
3. Deletion completeness scanner finds zero rows/objects/sync buckets for a deleted tenant after `deletion.execute`;
   backups age out within the documented window.
4. App Store privacy labels, Play Data safety form, permission strings (ar/en) and in-app deletion link reviewed
   against actual data flows; public listing submitted (review outcome tracked, not a gate).
5. Security review of the public repo (secrets, licence headers, dependency licences) passes.

**Demo script.**
1. Request an export; receive the notification; download the zip; open the Markdown and JSONL.
2. Create a fresh tenant; import with a dry-run report; confirm; items, audio and settings restored.
3. Delete a workspace permanently; show people shared with other workspaces preserved.
4. Request account deletion; cancel within the grace period; request again; show the completion record.

**Decisions needed.** O-E0-01.

## Critical path

Computed from the spec task rows with the re-baselined milestones (longest chain of `Depends on` links,
`S=1/M=3/L=7`). The overall critical path runs through these milestone chains:

| Milestone | Chain | Days (from project start unless "in Mx") |
|---|---|---|
| M0 | `T0.1-01` → `T0.1-02` → `T0.1-04` (scaffold) → `T0.4-02` (identity schema) → `T0.4-03` (RLS) → `T0.4-04` (auth API, L) → `T0.4-08` (client auth, L) | 25 |
| M1a | … `T0.4-04` → `T1.2-03` (upload API) → `T1.2-04` (uploader state machine, L) → `T1.2-05` (upload triggers) → `T1.2-12` (upload tests, L) | 38 |
| M1 (calendar time) | O-AI-05 decision → `T2.1-95` golden set v1 (L + recording sessions with ≥ 5 speakers) → `T2.3-91` eval harness (L) → `T2.1-90` STT bake-off → defaults PR | 17 + recording time |
| M2 | `T4.6-01` (calendar spike, M1) → `T4.6-03` → `T4.6-06` (inbound calendar sync, L) → `T4.6-08` (busy model) → `T5.1-03` (capacity) → `T5.1-04` → `T5.1-08` (plan commands) → `T5.3-02` → `T5.3-05` (close-day UI, L) → `T5.4-04` → `T5.4-05` → `T5.4-10` → `T5.4-11` | 43 |
| M1 (inside M1) | `T2.3-02` → `T2.9-01` … `T2.9-05` (confidence policy) → `T2.7-07` → `T2.7-09` (explain-why/undo) | 24 in M1 |
| M3 | `T6.1-01` → `T6.1-02` (period.ts) → `T7.2-02` (days off) → `T6.2-02` → `T6.2-03` → `T6.2-04` (capacity budget) → `T6.1-09` → `T6.1-10` → `T6.1-13` → `T6.1-17` (weekly review) | 28 in M3 |
| M4 | `T2.1-96` (chunker, M1) → `T8.4-05` (diarization, L) → `T8.4-06` → `T8.4-08` (meeting review UI, L) → `T8.4-09` (send via F9.5) | 20 in M4 |
| M5 | `T1.4-01` (SPIKE-12) → `T1.4-03` → `T1.4-04` → `T1.4-05` (widgets) → `T1.9-06` → `T1.9-10` (car mode); the watch chain `T1.5-01` → `T1.5-03` → `T1.5-04` (watchOS app, L) → `T1.5-05` → `T1.5-10` is 17 | 20 in M5 |
| M6 | `T6.4-01` (month pack) → `T7.6-01` (Wrapped pack, L) → `T7.6-03` → `T7.6-04` → `T7.6-06` (story player, L) → `T7.6-07` | 24 in M6 |
| M7 | `T0.10-02` → `T0.10-03` (export, L) → `T0.10-07` (import, L) → `T0.10-08` | 18 |

**Shortening moves (engineering, no owner decision needed):**
- **Start the golden set in M0.** The recording app/flow can be a throwaway script; the bottleneck is human
  recording and annotation, which needs only the O-AI-05 decision.
- **Decouple plan generation from calendar sync** (04-features C-3): `T5.1-03` consumes `calendar.busy()` via an
  interface with an empty implementation; F4.6 then runs in parallel. Saves ≈ 13 days on the M2 chain.
- **Auth before everything client-side:** `T0.4-04`/`T0.4-08` are on the M0 chain; start them the day SPIKE-03 ends;
  meanwhile client work uses a dev token issuer.
- **Pull `T9.1-01` into M3** (C-2, part of the re-baseline) so E8 tests run on the fake adapter before M4 starts.
- **M1 runs beside M1a.** M1 pipeline work (dates, routing, policy) needs only M0 and starts while M1a is built;
  only checkpoint (e) waits for the M1a dogfood findings.

## Parallelizable streams

Streams are chosen so that each touches mostly separate packages and can proceed with fakes (`AI_FAKE`, fake
calendar adapter, fake WhatsApp adapter). Stream owners agree on interfaces (zod schemas in `packages/core`) at the
start of each milestone.

| Milestone | Stream A | Stream B | Stream C | Stream D | Stream E |
|---|---|---|---|---|---|
| M0 | Infra: F0.6 (single stack, backups, restore), F0.7 (CI, deploy), F0.8 (logs, heartbeat) | Data & auth: F0.4, RLS, SPIKE-03/13 | Sync: F0.5 core tables, SPIKE-01/02 | Client shell (web + Android): F0.2, F0.3, sign-in screens | AI platform: 03-ai `T0.9-90…92`, verifications; golden-set recording flow |
| M1a | Capture client: F1.1, F1.2, F1.3, F1.4 lite | Pipeline: F2.1, F2.2, F2.3 into Inbox | App shell & organization: F4.7, F4.1, F4.2, F4.5 list | Undo & search: F3.4 undo, F3.5 keyword | Release & ops: EAS, Maestro, budget service, minimal alerts |
| M1 | Routing & people: F2.6, F4.4 | Policy & review: F2.5, F2.9, F2.7, F2.8 | Egyptian time: F2.4, F5.6, F4.3 | Today & Inbox segments: F4.7, F4.2 projects/tags | Evals: `T2.1-95`, `T2.3-91`, bake-off, F0.9 sections |
| M2 | Agent core: F3.1, F3.2, F3.4 confirmations | Voice: F3.3, F5.2 TTS assembly, live captions | Planning: F5.1, F5.5, F5.6 increments, F5.7 | Rituals: F5.3, F5.4, F3.7 | Retrieval & calendar: F3.5, F3.6, F4.6 read, F4.5 board/calendar |
| M3 | Time & capacity: `period.ts`, F6.2, F6.5, F6.3 | Goals: F7.1, F7.3 breakdown, F7.4 | Review: F6.1 (after A/B interfaces) | Portfolio: F8.1, F8.2, F8.5 | Integrations: F4.6 write-back/CalDAV, TTS bake-off, M4 spikes + fake adapter |
| M4 | WhatsApp platform: F9.1, F9.2, F9.3 | Inbound: F9.4, F9.6 | Delegation: F8.3, F9.5 | Meetings: F8.4 | — |
| M5 | Desktop: F1.8, `T0.7-10`, desktop increments, desktop SQLCipher | iOS natives: F1.4 iOS, F1.5 watchOS, share extension, Live Activity | Android natives: F1.4 Android, F1.5 Wear OS, share intent | Car mode full F1.9; email-in F1.7 | Ops: telemetry stack, Ansible, staging |
| M6 | Hijri & Ramadan: F7.2 | Habits: F7.3 | Monthly letter F6.4 | Future letter F7.5 | Wrapped F7.6 |
| M7 | Export/import | Deletion | Store compliance & privacy page | — | — |

The three native-heavy areas (iOS extensions/watchOS in Swift, Android widgets/Wear OS in Kotlin, Tauri in Rust)
need different skills; they are concentrated in M5 on purpose.

## Risks and mitigations

| ID | Risk | Likelihood / impact | Mitigation | Owner signal |
|---|---|---|---|---|
| R-01 | PowerSync web/Tauri support immature (beta/alpha) or licence unacceptable (O-A06) | M / H | SPIKE-01 first week; fallback Electric + TanStack DB on web/desktop (02-architecture §3.3); `Repo` interface keeps `core` engine-agnostic | SPIKE-01 go/no-go |
| R-02 | Egyptian-Arabic STT quality insufficient (code-switching, Franco names, noise) | M / H | Bake-off over many providers (D-005); keyterm vocab per workspace; cleanup + routing tolerate errors; capture kept and re-processable | M1 eval floors |
| R-03 | Effort far exceeds capacity (2,236 ideal days; M1 exit ≈ 2028 even with three builders) | H / H | Thin-slice re-baseline; dogfood from M1a; time-boxed milestones with scope flex; capacity and re-baseline decisions (O-R01, O-R02); re-forecast at the M1a gate from measured velocity | Burn-up per milestone |
| R-04 | Golden dataset delayed (needs owner and ≥ 4 speakers) | H / H | Start in M0; synthetic public subset for CI; smoke subset first (60 samples) | `T2.1-95` progress |
| R-05 | AI cost above cap (agent ≈ 55 % of spend, 03-ai §8.5) | M / M | Budget service + degradation ladder in M1; per-task cost in CI eval reports; cheaper agent chain evaluated | Usage screen |
| R-06 | Model drift / deprecation on OpenRouter | M / M | Nightly drift canary and monthly full drift run (03-ai §6.5); weekly catalog sync; fallbacks from different vendors | Canary / drift-run issues |
| R-07 | Prompt injection via forwarded WhatsApp/email/shared content | M / H | Quarantine path, taint tracking, tool-less tasks, injection eval cases gating (100 % refusal) | `T3.4-91` suite |
| R-08 | WhatsApp Cloud API onboarding/template approval delays; bridge ToS risk | M / M | SPIKE-11 in M3; fake adapter for all E8/E9 tests; bridge off by default (D-008) | Meta approval status |
| R-09 | iOS background audio/upload limits break "never lose a thought" | M / H | SPIKE-05; local file kept until processed; foreground retry; kill-mid-upload suites | Chaos script |
| R-10 | Native extension targets with Expo (widgets, watch) harder than expected | M / M | SPIKE-12 before M5; isolate in M5; manual checklists where automation is impossible | SPIKE-12 |
| R-11 | Single VPS failure / data loss | L / H | PITR backups, monthly restore drill, external heartbeat; RPO 5 min / RTO 2 h | Drill report |
| R-12 | Desktop signing certificates and notarization lead time | M / L | Decide O-E0-03 by M4; build unsigned beta for the owner earlier | O-E0-03 |
| R-18 | No staging before M5: a bad deploy or migration hits the owner's real data | M / H | Tag-only production deploys with approval; expand/contract migrations with CI checks; pre-deploy backup snapshot + PITR; health gate and auto-rollback; E2E, chaos and load on ephemeral CI stacks (06-quality §2.7) | Rollback drill (M0 exit 6) |
| R-19 | Dogfood data on devices before SQLCipher (M1a uses the plaintext PowerSync DB; SQLCipher lands in M1) | M / M | Android file-based encryption is on by default on supported devices; iOS file protection; no web dogfood on shared computers; SQLCipher (`T0.5-12`) before M1 exit | `T0.5-12` |
| R-20 | Data-protection obligations (PDPL 151/2020, third-party data, cross-border transfer) discovered late | M / H | `T0.10-10` spike in M3; processor register and data map before M4; O-R03 | `T0.10-10` report |
| R-21 | Thin slice teaches wrong UX lessons (Inbox load, naming) because filing is manual in M1a | M / M | Soft gate only; findings triaged before M1 checkpoint (e); the M1 dogfood gate measures filing quality separately | `dogfood-m1a` issues |
| R-13 | Prayer times / Hijri dates wrong by minutes or a day | M / M | SPIKE-09 against the official timetable; user confirmation of Ramadan/Eid; manual offsets | SPIKE-09 report |
| R-14 | Egyptian DST or holiday rule changes at short notice | M / L | tzdata currency check in CI (`T0.6-11`); curated holiday list confirmed by user (O-E6-02) | CI warning |
| R-15 | Ramadan 1448 (~8 Feb 2027, verify) arrives long before M6 | H / M | O-E7-01 decides whether a subset ships earlier; prayer anchors exist from M1 | O-E7-01 |
| R-16 | Public AGPL repo leaks a secret or private eval data | L / H | gitleaks hook + CI + GitHub push protection; eval audio only in private bucket; review checklist | CI |
| R-17 | Store review delays block mobile fixes | M / M | EAS Update for JS-only fixes; additive API `/v1`; expand/contract migrations | Release log |

## Spikes to run first

Order matters: spikes that can invalidate an architecture decision run in week 1; spikes needed by M1 run during M0.
Each spike is time-boxed to its size (S ≤ 1 day, M 2–4 days) and ends with a short written result
(`docs/spikes/SPIKE-xx.md`): question, method, numbers, decision, follow-up tasks.

| Order | Spike | Why first | Needed by |
|---|---|---|---|
| 1 | SPIKE-01 PowerSync on Android + web (iOS leg if O-R02 includes it; Tauri ×3 + desktop SQLCipher before M5) | Can invalidate ADR-03; largest blast radius | M0 |
| 2 | SPIKE-03 Better Auth (tenant-scoped, magic link; passkeys before M2, Tauri OAuth before M5) | Auth is on the M0 critical path | M0 |
| 3 | SPIKE-13 RLS with Drizzle (`SET LOCAL`, pooling) | Correctness of tenancy (D-002) | M0 |
| 4 | SPIKE-02 PowerSync self-host | Ops model, re-sync after storage loss | M0 |
| 5 | SPIKE-07 Object storage | Unblocks O-A01 and uploads | M0 |
| 6 | 03-ai verifications `T2.1-91`, `T2.1-92`, `T2.3-90`, `T3.4-90`, `T0.8-90` | Model ids, pricing, schemas, ZDR, spend limits | M0 |
| 7 | Q-03 Maestro on Expo dev/preview builds | Android E2E shape | M1a |
| 8 | SPIKE-05 Background upload & crash-safe recording | Principle 2 | M1a |
| 9 | SPIKE-06 pg-boss latency + 60 s note end to end | NFR feasibility, VPS sizing | M1a |
| 9a | Q-04 Device performance measurement harness (reference devices per O-Q02) | M1a exit 2–3 (`T1.4-14`), then the budgets in 06-quality and M1 exit 1 | M1a |
| 9b | SPIKE-12 part A: iOS App Shortcut / App Intent and app-icon quick actions from Expo (verify) | F1.4 lite | M1a |
| 10 | SPIKE-09 Prayer times + Hijri in Hermes | Date resolver and reminders | M1 |
| 11 | SPIKE-08 Arabic search normalization | Search and routing | M1a |
| 12 | SPIKE-10 Notification matrix | Reminders and undo actions | M1 |
| 13 | SPIKE-04 Agent loop + streaming on native; `T4.6-01` calendar | M2 | end of M1 |
| 14 | SPIKE-11 / `T9.2-90`, `T9.3-90`, `T8.4-90`; `T0.10-10` PDPL (verify) | M4 | M3 |
| 15 | SPIKE-12 (rest) Native extension targets; Q-01 telemetry footprint; Q-02 Tauri E2E driver | M5 | M4 |

## Consistency of task milestones with dependency order

The full check and its findings (C-1…C-10: desktop-tray dependencies in M2–M4 tasks, `T9.1-01`/`T9.1-04` ordering,
calendar on the M2 plan path, week-start mismatch, duplicated Hijri computation, incomplete Milestone lines,
SPIKE-13 missing from `T0.4-03`'s dependencies, email provider for M0 magic links, re-baseline moves and proposed
tasks not yet in the specs) and C-11…C-18 from cycle 2 (M1a closure, the `T0.5-11` correction, the single palette
owner, AC milestone tags, naming, onboarding and entry-point repoints, the meeting slice size) are in
[04-features § Consistency findings](04-features.md#consistency-findings), re-run for review cycle 2 with M1a as
an ordinal level between M0 and M1. The roadmap above assumes the fixes for C-1, C-2, C-3, C-11, C-13 and the
re-baseline (C-9, C-10); the re-baselined task set has no dependency that points to a later level except C-1
(`T6.1-12`, `T8.1-07`, `T8.2-08`, `T8.3-09` → F1.8), whose desktop parts are demoed in M5.

## Open questions raised by this file

Returned to the plan owner for [00-decisions.md](00-decisions.md) → Open (not edited here):

| ID | Question | Options | Recommendation | Blocks |
|---|---|---|---|---|
| O-R01 | Build capacity: how many builders (people and/or supervised coding agents), and are milestone dates time-boxed (scope flexes) or scope-boxed (dates flex)? | (a) Solo owner + coding agents, scope-boxed; (b) 2–3 developers, time-boxed per milestone with scope moved to the next milestone; (c) solo, time-boxed | (b) if budget allows; otherwise (a) with the dogfood gates as the only commitments | The target dates in [§ Capacity](#capacity-and-calendar); stream staffing |
| O-R02 | Accept the thin-slice re-baseline: M0 = web + Android, single production stack, no staging, logs + uptime instead of the telemetry stack; M1a capture & inbox soft gate; iOS timing; Tauri packaging, telemetry stack, Ansible and staging in M5; hard M1 date 2028-04-20 under planning assumption P (recomputed in cycle 2) | (a) Accept as written; (b) accept, but iOS from M0 (adds the Apple account and associated domains to M0 entry, ≈ +10–15 % client work in M0–M1); (c) accept, and cut further to reach M1 sooner (e.g. Android-only until M2, web read-only); (d) keep the spec snapshot ordering (all six targets and full ops in M0) | (a), with iOS added at M1a via EAS if SPIKE-01's iOS leg costs ≤ 2 extra days | M0 scope and entry; every date; the epic owners' milestone edits (04-features C-9, C-10) |
| O-R03 | Data-protection posture for third-party personal data and cross-border AI processing (Egypt PDPL 151/2020, executive regulations (verify)) | (a) Commission a short legal review after the `T0.10-10` spike, before M4; (b) owner self-assessment from the spike, legal review only before SaaS (D-002); (c) defer everything to SaaS | (a): M4 brings staff/client WhatsApp messages and meeting recordings at scale, and sensitive categories (health, religion) arrive with F3.6/F7.3 | M4 entry (F8.4, F9.4, F9.5); SaaS-later readiness |
