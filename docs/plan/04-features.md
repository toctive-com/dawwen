# 04 · Features

Index of every epic and feature in [`features/`](features/), with the milestone each feature first becomes
usable, the milestones its later tasks land in, its size, and how features depend on each other. The specs in
`features/E*.md` are authoritative for behavior and tasks; this file is derived from them and must be regenerated
(or hand-patched) when a spec's **Milestone** line or task table changes. Milestones `M0`…`M7` (and the `M1a`
sub-gate) are defined in [05-roadmap.md](05-roadmap.md); testing and Definition of Done in
[06-quality.md](06-quality.md).

Snapshot date: 2026-12-18 (review cycle 2; every count, effort and milestone column below was **regenerated** from
the 951 spec task rows with a script that parses the task tables, applies the re-baseline moves and adds the
proposed tasks — the cycle-1 numbers had drifted, e.g. E3 96 → 110 and E2 119 → 124 rows; `T0.1-11` `plan-lint`
makes this a CI job). Counts include the `-90`…`-99` tasks owned by
[03-ai §9](03-ai.md#9-spikes-and-build-tasks-owned-by-this-file), which are filed under the feature their ID names
(e.g. `T2.1-95` under F2.1).

**Re-baseline (cycle 1).** Milestones and totals below are **target** values after the thin-slice re-baseline in
[05-roadmap § Re-baseline](05-roadmap.md#re-baseline-cycle-1): 33 task moves and 25 proposed tasks. The epic specs
have not been updated yet; until they are, a feature row marked **†** (in its Effort cell) contains at least one
moved or proposed task, so its milestones, task count or effort differ from its spec task table, and
the [§ Proposed tasks](#proposed-tasks-not-yet-in-the-epic-specs) and [§ Consistency findings](#consistency-findings)
list what each epic owner must change. The owner still has to accept the re-baseline (O-R02).

## How to read this file

- **First usable** = the feature's `**Milestone.**` line (first milestone named), or the re-baselined target (†).
- **Other task milestones** = milestones of the feature's other tasks (from its task table, after the re-baseline).
  An earlier value is a spike or a primitive another feature needs first (e.g. `T4.6-01` calendar spike in M1); a
  later value is an increment (e.g. desktop tray variants in M5).
- **Effort** = ideal engineer-days, summed with `S = 1`, `M = 3`, `L = 7` (upper-bound-ish mid points of the
  README size bands). It is a planning signal, not a commitment; see [05-roadmap §Capacity](05-roadmap.md#capacity-and-calendar).
  Sizes are those of the spec tables; they assume every platform, so platform phasing (05-roadmap) lowers real
  effort without changing these numbers.
- **Hard deps** = the feature's declared dependencies whose own first milestone is the same or earlier. Declared
  dependencies on *later* features are **soft** (integration when present) and are listed separately in
  [§ Forward references](#forward-references-soft-dependencies).
- **Platform rule (until O-R02 is answered).** Wherever a task says "all clients", "four clients" or lists Tauri
  desktop, its Tauri/desktop part is delivered with the desktop release in M5, and its iOS part when O-R02 adds iOS.
  The task keeps its milestone for web and Android.

## Totals

| Epic | Spec | Features | Tasks | Effort (d) | Effort by milestone (d), re-baselined |
|---|---|---|---|---|---|
| E0 Foundations | [E0-foundations.md](features/E0-foundations.md) | F0.1–F0.10 (10) | 134 (6 proposed) | 320 | M0 177 · M1 48 · M2 38 · M3 2 · M5 21 · M7 34 |
| E1 Capture | [E1-capture.md](features/E1-capture.md) | F1.1–F1.9 (9) | 96 (4 proposed) | 250 | M1 82 · M2 18 · M5 150 |
| E2 Understanding | [E2-understanding.md](features/E2-understanding.md) | F2.1–F2.9 (9) | 124 (1 proposed) | 272 | M0 3 · M1 234 · M2 33 · M3 1 · M5 1 |
| E3 Agent | [E3-agent.md](features/E3-agent.md) | F3.1–F3.7 (7) | 110 | 236 | M0 1 · M1 16 · M2 206 · M3 10 · M4 2 · M5 1 |
| E4 Organization | [E4-organization.md](features/E4-organization.md) | F4.1–F4.7 (7) | 100 (13 proposed) | 266 | M1 142 · M2 93 · M3 29 · M4 1 · M5 1 |
| E5 Daily | [E5-daily.md](features/E5-daily.md) | F5.1–F5.7 (7) | 85 | 171 | M1 8 · M2 152 · M3 5 · M5 6 |
| E6 Week & month | [E6-week-month.md](features/E6-week-month.md) | F6.1–F6.5 (5) | 83 (1 proposed) | 169 | M3 133 · M4 1 · M5 7 · M6 28 |
| E7 Long term | [E7-long-term.md](features/E7-long-term.md) | F7.1–F7.6 (6) | 102 | 240 | M3 88 · M6 152 |
| E8 Multi-business | [E8-multi-business.md](features/E8-multi-business.md) | F8.1–F8.5 (5) | 65 | 167 | M3 77 · M4 89 · M6 1 |
| E9 WhatsApp | [E9-whatsapp.md](features/E9-whatsapp.md) | F9.1–F9.6 (6) | 77 | 145 | M3 8 · M4 136 · M6 1 |
| **Total** | | **71** | **976** (25 proposed) | **2,236** | M0 181 · M1 530 · M2 540 · M3 353 · M4 229 · M5 187 · M6 182 · M7 34 |

Of M1, the **M1a** sub-gate (capture & inbox, 05-roadmap) is 95 tasks / 249 d; the rest of M1 is 127 tasks / 281 d.
Task counts per milestone: M0 83 · M1 222 (M1a 95) · M2 244 · M3 159 · M4 105 · M5 71 · M6 82 · M7 10. Retired
(~~struck~~) rows are not counted.

Spec snapshot without the re-baseline (current task tables, 70 features, cycle-2 count): 951 tasks, 2,185 d — M0
199 · M1 534 · M2 476 · M3 346 · M4 232 · M5 185 · M6 182 · M7 31. F4.7 makes the feature count 71.

## Features by milestone (first usable)

| Milestone | Theme | Features first usable here |
|---|---|---|
| **M0** | Thin walking skeleton (web + Android) | F0.1, F0.2, F0.3, F0.4, F0.5 (core tables), F0.6 (single prod stack, backups, restore), F0.7 (CI, server deploy, web), F0.8 (structured logs, `ai_usage`, uptime/heartbeat) |
| **M1a** | Capture & inbox (soft dogfood gate) | F1.1, F1.2, F1.3, F1.4 lite (capture shortcuts), F2.1, F2.2, F2.3 (into the Inbox, manual workspace), F3.4 (undo engine), F3.5 (keyword search), F4.1, F4.2, F4.5 (list), F4.7 (shell, Inbox, Today card registry, first run core steps); F4.4 schema only (`T4.4-01/02`) |
| **M1** | Voice → filed items, Today | F0.9, F2.4–F2.9, F4.3, F4.4, F5.6 (prayer-time core); golden set v1, bake-off, eval gates |
| **M2** | Agent + daily loop | F0.10 (retention), F1.9 lite (car mode), F3.1, F3.2, F3.3 (seed voice), F3.6, F3.7, F4.6 (read), F5.1, F5.2, F5.3, F5.4, F5.5, F5.7 |
| **M3** | Week, goals, portfolio | F6.1, F6.2, F6.3, F6.5, F7.1, F7.3 (breakdown), F7.4, F8.1, F8.2, F8.5 |
| **M4** | Delegation, meetings, WhatsApp | F8.3, F8.4, F9.1–F9.6 |
| **M5** | Capture everywhere, desktop release, ops | F1.4 (widgets), F1.5, F1.6, F1.7, F1.8, F1.9 (full); F0.7 desktop releases; F0.8 telemetry stack; F0.6 Ansible + staging |
| **M6** | Seasons, habits, reflection | F6.4, F7.2 (Ramadan mode), F7.3 (habits), F7.5, F7.6 |
| **M7** | Portability, compliance, public listing | F0.10 (export/import with id-remap, deletion), F0.7 (public store listings, compliance) |

## Feature index

### E0 Foundations — [E0-foundations.md](features/E0-foundations.md)

| ID | Feature | First usable | Other task milestones | Tasks | Effort (d) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F0.1 | [Monorepo & tooling](features/E0-foundations.md#f01-monorepo--tooling) | M0 | — | 11 | 19 † | — |
| F0.2 | [Design system (RTL/LTR, theming, Arabic typography)](features/E0-foundations.md#f02-design-system-rtlltr-theming-arabic-typography) | M0 | M1 | 14 | 34 | F0.1, F0.3 |
| F0.3 | [i18n (ar/en)](features/E0-foundations.md#f03-i18n-aren) | M0 | — | 10 | 18 | F0.1 |
| F0.4 | [Auth & tenancy (multi-tenant ready, single user)](features/E0-foundations.md#f04-auth--tenancy-multi-tenant-ready-single-user) | M0 | M1 · M2 · M3 | 13 | 39 † | F0.1, F0.3, F0.6 |
| F0.5 | [Local-first sync](features/E0-foundations.md#f05-local-first-sync) | M0 | M1 · M5 | 16 | 42 † | F0.1, F0.4, F0.6 |
| F0.6 | [Infra (Docker Compose, Caddy, backups)](features/E0-foundations.md#f06-infra-docker-compose-caddy-backups) | M0 | M1 · M5 | 13 | 25 † | F0.1 |
| F0.7 | [CI/CD & releases (web, stores, desktop)](features/E0-foundations.md#f07-cicd--releases-web-stores-desktop) | M0 | M1 · M5 · M7 | 13 | 33 | F0.1, F0.6 |
| F0.8 | [Observability & cost tracking](features/E0-foundations.md#f08-observability--cost-tracking) | M0 | M1 · M2 · M5 | 16 | 32 † | F0.1, F0.6 |
| F0.9 | [Settings & AI model configuration UI](features/E0-foundations.md#f09-settings--ai-model-configuration-ui) | M1 | M0 · M2 | 17 | 41 † | F0.2, F0.3, F0.4, F0.5, F0.8 |
| F0.10 | [Data export/import & account deletion](features/E0-foundations.md#f010-data-exportimport--account-deletion) | M2 | M3 · M7 | 11 | 37 † | F0.4, F0.5, F0.6, F0.9 |

### E1 Capture — [E1-capture.md](features/E1-capture.md)

| ID | Feature | First usable | Other task milestones | Tasks | Effort (d) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F1.1 | [In-app voice recording (push-to-talk, hands-free)](features/E1-capture.md#f11-in-app-voice-recording-push-to-talk-hands-free) | M1 | M2 | 11 | 29 | F0.2, F0.3, F0.5, F1.2, F2.1 |
| F1.2 | [Offline capture queue](features/E1-capture.md#f12-offline-capture-queue) | M1 | — | 13 | 35 | F0.4, F0.5, F0.6, F0.8, F2.1 |
| F1.3 | [Text & quick capture](features/E1-capture.md#f13-text--quick-capture) | M1 | M2 | 10 | 18 † | F0.2, F0.3, F0.5, F1.2, F2.2, F2.3, F4.2, F4.4 |
| F1.4 | [Home/lock-screen widgets (iOS, Android)](features/E1-capture.md#f14-homelock-screen-widgets-ios-android) | M1 (lite) | M5 | 14 | 40 † | F0.4, F0.7, F1.1, F1.2, F1.3 |
| F1.5 | [Watch capture (Apple Watch, Wear OS)](features/E1-capture.md#f15-watch-capture-apple-watch-wear-os) | M5 | — | 11 | 37 | F0.4, F1.1, F1.2, F2.1 |
| F1.6 | [Share sheet / share intent](features/E1-capture.md#f16-share-sheet--share-intent) | M5 | — | 10 | 26 | F0.4, F1.2, F1.3, F1.5, F2.1, F2.3 |
| F1.7 | [Email-in capture](features/E1-capture.md#f17-email-in-capture) | M5 | — | 8 | 22 | F0.4, F0.6, F1.2, F1.6, F2.2, F2.3, F4.3 |
| F1.8 | [Desktop global hotkey & tray (Tauri)](features/E1-capture.md#f18-desktop-global-hotkey--tray-tauri) | M5 | — | 8 | 18 | F0.2, F0.4, F0.7, F1.1, F1.2, F1.3 |
| F1.9 | [Car mode (hands-free, voice-only)](features/E1-capture.md#f19-car-mode-hands-free-voice-only) | M2 (lite) | M5 | 11 | 25 † | F1.1, F1.2, F2.1, F3.1, F3.3, F3.4, F4.3 |

### E2 Understanding — [E2-understanding.md](features/E2-understanding.md)

| ID | Feature | First usable | Other task milestones | Tasks | Effort (d) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F2.1 | [Egyptian-Arabic speech-to-text (code-switching, Franco)](features/E2-understanding.md#f21-egyptian-arabic-speech-to-text-code-switching-franco) | M1 | M0 · M2 | 25 | 59 † | F0.5, F0.6, F0.8, F0.9, F1.1, F1.2 |
| F2.2 | [Transcript cleanup & normalization](features/E2-understanding.md#f22-transcript-cleanup--normalization) | M1 | M2 | 10 | 20 † | F0.3, F1.3, F2.1 |
| F2.3 | [Structured extraction (type, workspace, project, goal, priority, deadline, tags, people)](features/E2-understanding.md#f23-structured-extraction-type-workspace-project-goal-priority-deadline-tags-people) | M1 | M0 · M2 · M3 | 18 | 40 † | F0.5, F2.2, F2.4, F2.6, F2.9, F4.1, F4.2, F4.4 |
| F2.4 | [Egyptian date/time expression resolution](features/E2-understanding.md#f24-egyptian-datetime-expression-resolution) | M1 | — | 15 | 29 | F0.3, F2.2, F5.6 |
| F2.5 | [Multi-item splitting (one recording → many items)](features/E2-understanding.md#f25-multi-item-splitting-one-recording--many-items) | M1 | M2 | 10 | 24 † | F0.5, F2.3, F2.6, F3.5 |
| F2.6 | [Context auto-routing (entity memory per workspace)](features/E2-understanding.md#f26-context-auto-routing-entity-memory-per-workspace) | M1 | M2 | 13 | 25 | F2.3, F3.5, F4.1, F4.2, F4.4 |
| F2.7 | [Explain-why & one-tap undo](features/E2-understanding.md#f27-explain-why--one-tap-undo) | M1 | M5 | 10 | 22 | F0.5, F2.3, F2.4, F2.6, F3.4, F4.3 |
| F2.8 | [Learn from corrections](features/E2-understanding.md#f28-learn-from-corrections) | M1 | M2 | 11 | 21 † | F0.5, F0.8, F2.3, F2.6, F2.7 |
| F2.9 | [Confidence levels & confirmation policy](features/E2-understanding.md#f29-confidence-levels--confirmation-policy) | M1 | M2 | 12 | 32 | F0.5, F0.9, F2.3, F2.4, F2.5, F2.6 |

### E3 Agent — [E3-agent.md](features/E3-agent.md)

| ID | Feature | First usable | Other task milestones | Tasks | Effort (d) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F3.1 | [Conversational agent (text + voice, streaming)](features/E3-agent.md#f31-conversational-agent-text--voice-streaming) | M2 | M5 | 19 | 47 | F0.4, F0.5, F0.8, F2.1, F2.6, F3.2, F3.3, F3.4, F4.1 |
| F3.2 | [Tool layer (CRUD, sort, search, bulk edit, plan)](features/E3-agent.md#f32-tool-layer-crud-sort-search-bulk-edit-plan) | M2 | — | 16 | 30 | F0.4, F0.5, F2.4, F3.4, F3.5, F4.2, F4.3, F4.4, F5.1 |
| F3.3 | [Spoken replies (TTS, Egyptian voice)](features/E3-agent.md#f33-spoken-replies-tts-egyptian-voice) | M2 | M3 | 13 | 23 | F3.1, F5.2 |
| F3.4 | [Action confirmation & audit/undo log](features/E3-agent.md#f34-action-confirmation--auditundo-log) | M1 | M0 · M2 · M4 | 17 | 39 | F0.5, F2.7, F4.3 |
| F3.5 | [Second-brain Q&A (semantic search over everything)](features/E3-agent.md#f35-second-brain-qa-semantic-search-over-everything) | M1 | M2 | 18 | 40 † | F0.5, F2.1, F2.3 |
| F3.6 | [People memory ("what did I promise Hassan?")](features/E3-agent.md#f36-people-memory-what-did-i-promise-hassan) | M2 | M3 | 12 | 22 | F2.3, F2.6, F3.1, F3.2, F3.7, F4.4, F4.6 |
| F3.7 | [Proactive nudges framework (rate-limited, user-controlled)](features/E3-agent.md#f37-proactive-nudges-framework-rate-limited-user-controlled) | M2 | M4 | 15 | 35 | F0.9, F4.3, F5.6 |

### E4 Organization — [E4-organization.md](features/E4-organization.md)

| ID | Feature | First usable | Other task milestones | Tasks | Effort (d) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F4.1 | [Workspaces (businesses) & switcher](features/E4-organization.md#f41-workspaces-businesses--switcher) | M1 | M2 | 12 | 24 | F0.2, F0.3, F0.4, F0.5, F1.1, F2.6 |
| F4.2 | [Projects, groups, tags, priorities, statuses](features/E4-organization.md#f42-projects-groups-tags-priorities-statuses) | M1 | M2 | 14 | 30 | F0.5, F2.3, F2.6, F4.1 |
| F4.3 | [Deadlines, reminders & notifications](features/E4-organization.md#f43-deadlines-reminders--notifications) | M1 | M2 · M4 · M5 | 17 | 43 | F0.5, F0.6, F2.4, F4.2, F5.6 |
| F4.4 | [People directory](features/E4-organization.md#f44-people-directory) | M1 | M2 · M3 | 13 | 29 | F0.5, F2.6, F2.9, F4.1, F4.2 |
| F4.5 | [Views: list, board, calendar, timeline; sorting & filters](features/E4-organization.md#f45-views-list-board-calendar-timeline-sorting--filters) | M1 | M2 · M3 | 15 | 57 † | F0.2, F0.3, F4.1, F4.2, F4.3, F5.6 |
| F4.6 | [Calendar integration (read/write external calendars)](features/E4-organization.md#f46-calendar-integration-readwrite-external-calendars) | M2 | M1 · M3 | 16 | 52 | F0.4, F0.6, F3.2, F3.4, F4.2, F4.5, F5.1 |
| F4.7 | [App shell & navigation (tabs, route map, unified Inbox, Today, first run)](#proposed-feature-f47-app-shell--navigation) — spec pending in E4 | M1 † | M2 | 13 | 31 † | F0.2, F0.3, F1.1, F4.1, F4.5 |

### E5 Daily — [E5-daily.md](features/E5-daily.md)

| ID | Feature | First usable | Other task milestones | Tasks | Effort (d) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F5.1 | [Daily plan generation](features/E5-daily.md#f51-daily-plan-generation) | M2 | — | 16 | 42 | F0.9, F3.2, F4.2, F4.3, F4.5, F4.6, F5.5, F5.6 |
| F5.2 | [Voice morning brief (audio, ~2 min)](features/E5-daily.md#f52-voice-morning-brief-audio-2-min) | M2 | M3 · M5 | 15 | 29 | F3.1, F3.3, F4.3, F5.1, F5.4 |
| F5.3 | [Close-the-day ritual](features/E5-daily.md#f53-close-the-day-ritual) | M2 | M5 | 14 | 28 | F2.1, F2.4, F3.7, F4.3, F5.1, F5.4 |
| F5.4 | [Postponement police](features/E5-daily.md#f54-postponement-police) | M2 | — | 11 | 19 | F3.1, F3.7, F4.3, F4.5, F5.1, F5.3, F5.7 |
| F5.5 | [Energy-aware scheduling](features/E5-daily.md#f55-energy-aware-scheduling) | M2 | M3 | 9 | 17 | F0.9, F2.3, F5.1, F5.7 |
| F5.6 | [Prayer-time anchors](features/E5-daily.md#f56-prayer-time-anchors) | M1 | M2 | 9 | 15 | F2.4, F4.3, F4.5 |
| F5.7 | [Focus mode](features/E5-daily.md#f57-focus-mode) | M2 | M5 | 11 | 21 | F1.1, F3.2, F4.2, F4.3, F5.6 |

### E6 Week & month — [E6-week-month.md](features/E6-week-month.md)

| ID | Feature | First usable | Other task milestones | Tasks | Effort (d) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F6.1 | [Weekly review conversation](features/E6-week-month.md#f61-weekly-review-conversation) | M3 | M4 | 21 | 59 | F0.3, F0.5, F0.8, F3.1, F3.2, F3.3, F3.4, F3.7, F4.1, F4.2, F4.6, F5.1, F5.2, F5.3, F5.4, F5.6, F6.2, F6.3, F6.5, F7.1, F7.4 |
| F6.2 | [Capacity budget per workspace (plan vs actual)](features/E6-week-month.md#f62-capacity-budget-per-workspace-plan-vs-actual) | M3 | — | 15 | 27 | F0.5, F3.2, F3.7, F4.1, F4.6, F5.1, F5.6, F6.5, F8.1 |
| F6.3 | [Theme days](features/E6-week-month.md#f63-theme-days) | M3 | — | 11 | 17 | F2.4, F3.2, F4.1, F4.5, F4.6, F5.1, F5.6, F6.1 |
| F6.4 | [Monthly letter (recap & patterns)](features/E6-week-month.md#f64-monthly-letter-recap--patterns) | M6 | — | 16 | 28 | F0.10, F0.8, F1.1, F3.3, F3.7, F5.4, F6.1, F6.2, F6.5, F7.1, F7.3, F7.4, F8.3 |
| F6.5 | [Time tracking (lightweight, inferred + manual)](features/E6-week-month.md#f65-time-tracking-lightweight-inferred--manual) | M3 | M5 | 20 | 38 † | F0.10, F0.5, F2.4, F3.2, F3.7, F4.6, F5.1, F5.3, F5.7, F7.1 |

### E7 Long term — [E7-long-term.md](features/E7-long-term.md)

| ID | Feature | First usable | Other task milestones | Tasks | Effort (d) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F7.1 | [Goal Tree](features/E7-long-term.md#f71-goal-tree) | M3 | — | 17 | 39 | F0.3, F0.5, F2.3, F3.1, F3.2, F3.4, F4.1, F4.2 |
| F7.2 | [Seasons (12-week) & Ramadan mode](features/E7-long-term.md#f72-seasons-12-week--ramadan-mode) | M6 | M3 | 20 | 48 | F0.3, F1.4, F2.4, F3.7, F5.1, F5.2, F5.3, F5.5, F5.6, F6.1, F6.2, F7.1, F7.3 |
| F7.3 | [Goal → milestones → habits breakdown & habit tracking](features/E7-long-term.md#f73-goal--milestones--habits-breakdown--habit-tracking) | M3 | M6 | 20 | 48 | F2.3, F3.2, F3.7, F4.3, F5.1, F5.6, F6.2, F6.3, F7.1 |
| F7.4 | [Orphan-task detector & starving-goal alerts](features/E7-long-term.md#f74-orphan-task-detector--starving-goal-alerts) | M3 | — | 14 | 30 | F3.5, F3.7, F4.5, F6.1, F6.5, F7.1, F7.3, F8.1, F8.2 |
| F7.5 | [Voice letter to future self](features/E7-long-term.md#f75-voice-letter-to-future-self) | M6 | — | 13 | 27 | F0.10, F0.6, F1.1, F1.2, F2.1, F2.4, F3.5, F3.7, F7.1, F7.2 |
| F7.6 | [Dawwen Wrapped (yearly recap)](features/E7-long-term.md#f76-dawwen-wrapped-yearly-recap) | M6 | — | 18 | 48 | F0.10, F0.8, F3.3, F5.4, F6.4, F6.5, F7.1, F7.2, F7.3, F7.5, F8.3, F8.4 |

### E8 Multi-business — [E8-multi-business.md](features/E8-multi-business.md)

| ID | Feature | First usable | Other task milestones | Tasks | Effort (d) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F8.1 | [Portfolio view (all businesses)](features/E8-multi-business.md#f81-portfolio-view-all-businesses) | M3 | — | 10 | 24 | F0.2, F0.3, F0.5, F3.2, F4.1, F4.2, F4.5, F6.2, F6.5, F7.1, F8.2, F8.5 |
| F8.2 | [Cross-business conflict detector](features/E8-multi-business.md#f82-cross-business-conflict-detector) | M3 | M4 · M6 | 15 | 35 | F3.7, F4.1, F4.3, F4.5, F4.6, F5.1, F5.6, F6.2, F6.3, F7.4, F8.1 |
| F8.3 | [Delegation & waiting-for tracking](features/E8-multi-business.md#f83-delegation--waiting-for-tracking) | M4 | — | 13 | 35 | F2.3, F2.4, F3.2, F3.4, F3.6, F3.7, F4.3, F4.4, F6.1, F9.4, F9.5 |
| F8.4 | [Meeting mode (record → decisions, action items per person)](features/E8-multi-business.md#f84-meeting-mode-record--decisions-action-items-per-person) | M4 | M3 | 16 | 52 | F1.1, F1.2, F2.1, F2.2, F2.4, F2.6, F2.9, F3.5, F4.4, F4.6, F8.3, F9.5 |
| F8.5 | [Business health pulse](features/E8-multi-business.md#f85-business-health-pulse) | M3 | M4 | 11 | 21 | F0.8, F3.1, F5.4, F6.1, F6.2, F6.5, F7.1, F8.1, F8.2 |

### E9 WhatsApp — [E9-whatsapp.md](features/E9-whatsapp.md)

| ID | Feature | First usable | Other task milestones | Tasks | Effort (d) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F9.1 | [Adapter interface](features/E9-whatsapp.md#f91-adapter-interface) | M4 | M3 | 12 | 26 † | F0.4, F0.6, F0.9, F4.4 |
| F9.2 | [Official Cloud API adapter](features/E9-whatsapp.md#f92-official-cloud-api-adapter) | M4 | M3 | 13 | 23 | F0.4, F0.6, F0.8, F9.1 |
| F9.3 | [Unofficial bridge adapter (opt-in)](features/E9-whatsapp.md#f93-unofficial-bridge-adapter-opt-in) | M4 | M3 | 12 | 24 | F0.6, F8.3, F9.1 |
| F9.4 | [Inbound capture (forwarded voice notes, text, media)](features/E9-whatsapp.md#f94-inbound-capture-forwarded-voice-notes-text-media) | M4 | — | 13 | 27 | F1.2, F2.1, F2.9, F3.4, F4.4, F9.1, F9.2, F9.3 |
| F9.5 | [Outbound delegation & follow-ups (templates)](features/E9-whatsapp.md#f95-outbound-delegation--follow-ups-templates) | M4 | M3 · M6 | 15 | 23 | F0.8, F3.4, F3.7, F4.4, F5.6, F8.2, F8.3, F8.4, F9.1, F9.2, F9.3 |
| F9.6 | [Talk to the agent over WhatsApp](features/E9-whatsapp.md#f96-talk-to-the-agent-over-whatsapp) | M4 | — | 12 | 22 | F0.8, F3.1, F3.2, F3.3, F3.4, F3.5, F9.1, F9.2, F9.3, F9.4 |
## Dependency overview

### Epic level

```mermaid
flowchart LR
  E0[E0 Foundations<br/>M0] --> E1[E1 Capture<br/>M1a · M5]
  E0 --> E2[E2 Understanding<br/>M1]
  E0 --> E4[E4 Organization<br/>M1–M3]
  E1 --> E2
  E4 --> E2
  E2 --> E3[E3 Agent<br/>M2]
  E4 --> E3
  E3 --> E5[E5 Daily<br/>M2]
  E4 --> E5
  E5 --> E6[E6 Week & month<br/>M3 · M6]
  E5 --> E7[E7 Long term<br/>M3 · M6]
  E6 --> E8[E8 Multi-business<br/>M3 · M4]
  E7 --> E8
  E3 --> E9[E9 WhatsApp<br/>M4]
  E8 <--> E9
  E3 --> E1b[E1 surfaces<br/>car mode lite M2; watch, widgets, full car mode M5]
```

Reading: E0 is the only root. E1 (in-app capture + capture shortcuts) and E2 (understanding) form one loop: capture
and a plain Inbox ship first (M1a), filing quality follows (M1).
E3 needs E2's pipeline and E4's containers. E5 needs the agent's tool layer and the calendar busy model. E6/E7/E8
plan on top of E5. E8 and E9 are mutually dependent (delegation sends through WhatsApp, WhatsApp captures feed
delegation) and therefore ship together in M4. The cheap out-of-app capture paths are early (F1.4 lite in M1a:
quick actions, launcher shortcut, iOS App Shortcut, autostart deep link; F1.9 lite in M2: big button, auto-stop,
bundled spoken confirmation). The native-extension surfaces of E1 (widgets, watch, share, email, desktop hotkey,
CarPlay/Android Auto) stay in M5 because they need Swift/Kotlin/Rust work and reuse the queue, pipeline, agent and TTS.

### Feature-level backbone (hard dependencies only)

```mermaid
flowchart LR
  F01[F0.1] --> F06[F0.6] --> F04[F0.4] --> F05[F0.5]
  F01 --> F03[F0.3] --> F02[F0.2]
  F06 --> F08[F0.8] --> F09[F0.9]
  F05 --> F12[F1.2] --> F11[F1.1] --> F21[F2.1] --> F22[F2.2] --> F23[F2.3]
  F24[F2.4] --> F23
  F56[F5.6] --> F24
  F41[F4.1] --> F42[F4.2] --> F23
  F44[F4.4] --> F26[F2.6] --> F23
  F23 --> F25[F2.5] --> F29[F2.9]
  F23 --> F27[F2.7] --> F28[F2.8]
  F34[F3.4 undo] --> F27
  F23 --> F35[F3.5] --> F32[F3.2] --> F31[F3.1] --> F33[F3.3]
  F46[F4.6 read] --> F51[F5.1] --> F52[F5.2]
  F32 --> F51 --> F53[F5.3] --> F54[F5.4]
  F51 --> F61[F6.1]
  F71[F7.1] --> F61
  F65[F6.5] --> F62[F6.2] --> F81[F8.1]
  F91[F9.1] --> F92[F9.2] --> F94[F9.4] --> F83[F8.3]
  F95[F9.5] --> F83
  F83 --> F84[F8.4]
```

The longest task chains per milestone (computed from the task tables; sizes S=1, M=3, L=7 days) are in
[05-roadmap § Critical path](05-roadmap.md#critical-path).

### Forward references (soft dependencies)

These features declare a dependency on a feature that first ships **later**. Each is acceptable only because the
earlier feature works without it and integrates when it lands; none blocks a task (the task-level check below
found no task depending on a later task except those listed in [§ Consistency findings](#consistency-findings)).
Builders must keep the "until then" behavior in mind and must not wait for the later feature.

| Feature (first usable) | Declares | Later feature first usable | Until then |
|---|---|---|---|
| F2.3 Extraction (M1) | F7.1 | M3 | No goal linking; `goal_id` stays null (spec: "goal linking M3"). |
| F2.6 Routing (M1) | F7.1 | M3 | Goal proposals M3; workspace/project/people routing only. |
| F2.4 Dates (M1) | F7.2 | M6 | Ramadan/Eid from computed dates; user confirmation M6 (see consistency finding C-5). |
| F2.9 Confidence (M1) | F3.7 | M2 | Review queue visible in Inbox; no review nudge until M2. |
| F2.3 Extraction (M1a) | F2.4, F2.6, F2.9 (full), F4.4 | M1 | M1a files every item into the Inbox (status `inbox`, "always ask" policy); the owner assigns the workspace by hand; no people resolution, no date resolution beyond the raw phrase. |
| F2.3 `kind_hint` (M1, `T2.3-14`) | F6.5, F7.3 habits | M3, M6 | Time-log and habit check-in captures are filed as notes tagged `kind_hint`; `T6.5-20` (M3) offers a one-time conversion of past time logs; the habits backfill is for the E7 owner to add with F7.3 habits (M6). |
| F1.4 lite (M1a) | F5.1 | M2 | Shortcuts only open recording; no "today" data outside the app until widgets (M5). |
| F4.7 App shell (M1a) | F2.9 UI, F4.3, F3.1, F5.1, F5.2 | M1, M1, M2, M2, M2 | Inbox segments appear as their features land (Processing + Unfiled in M1a; Needs review + Notifications mounted by `T4.7-09` in M1); Agent destination and brief/plan cards on Today from M2 (`T4.7-08`). Every later destination and Today card registers through the route map and `registerTodayCard`. |
| F4.7 First run (M1a) | F5.6, F4.4, F4.3, F5.5, F5.2, F5.3, F6.1 | M1, M1, M1, M2, M2, M2, M3 | M1a steps: name & language, workspaces, mic + test capture. City, prayer choice, key people and notification priming arrive in M1 (`T4.7-12`); energy preset, brief/close times in M2; weekly review slot in M3. Existing users get each new step on the "كمّل الإعداد" card, never a forced re-run. |
| F1.9 lite (M2) | F3.1 agent turn, CarPlay/Android Auto | M2 / M5 | Lite is capture-only with a spoken confirmation; "ask Dawwen" and car platforms in M5. |
| F3.4 Undo log (M1) | F3.1, F3.2, F9.6 | M2, M2, M4 | M1 = undo engine + server route for pipeline actions; agent confirmations M2, WhatsApp M4. |
| F3.5 Search (M1) | F8.4 | M4 | Meeting summaries indexed when F8.4 lands. |
| F3.1 Agent (M2) | F1.8 | M5 | Desktop agent window via hotkey arrives with F1.8 (C-1). |
| F3.3 TTS (M2) | F1.9 | M2 lite / M5 | Car mode is a consumer, not a prerequisite; lite uses bundled phrases. |
| F3.6 People memory (M2) | F8.3, F9.4 | M4 | Promises from items only; delegations/WhatsApp history in M4. |
| F3.7 Nudges (M2) | F7.2 | M6 | Ramadan quiet windows from prayer anchors only until M6. |
| F4.1 Workspaces (M1) | F3.1, F3.2 | M2 | Tap/keyboard switch in M1; voice switch M2. |
| F4.2 Projects… (M1) | F3.2, F7.1 | M2, M3 | Agent tools M2; goal display M3. |
| F4.3 Reminders (M1) | F3.7, F9.5, F1.8 | M2, M4, M5 | Push + local in M1; web push M2; WhatsApp M4; desktop M5. |
| F4.4 People (M1) | F3.6, F8.3, F9.4 | M2, M4, M4 | Directory + aliases first. |
| F4.5 Views (M1) | F3.2, F4.6, F5.1, F7.2 | M2–M6 | List + filters M1; calendar/board M2; timeline M3. |
| F5.1 Daily plan (M2) | F6.2, F6.3, F7.1, F7.3, F7.2, F8.3 | M3–M6 | Plans without capacity shares, theme days, goals, habits, Ramadan profile, waiting-for. |
| F5.2 Brief (M2) | F1.4, F1.5, F1.9, F7.2, F8.2, F8.3 | M3–M6 | In-app playback only; no conflicts/waiting-for sections until M3/M4. |
| F5.3 Close day (M2) | F6.5, F8.3 | M3, M4 | No time summary / waiting-for until then. |
| F5.4 Postponement (M2) | F6.1, F8.3 | M3, M4 | "Delegate" option hands off to a plain item until F8.3. |
| F5.5 Energy (M2) | F6.1, F6.5, F7.2 | M3–M6 | Manual energy profile; learned suggestions M3. |
| F5.6 Prayer (M1) | F3.7, F5.1, F7.2, F7.3 | M2–M6 | M1 = computation + anchors only. |
| F5.7 Focus (M2) | F1.5, F1.8, F6.5, F7.3 | M3–M5 | In-app focus only. |
| F6.2 Capacity (M3) | F7.2 | M6 | `calendar_overrides` table lands M3 (T7.2-01); Ramadan factor M6. |
| F6.1 Weekly review (M3) | F8.3 | M4 | Waiting-for step added M4 (T6.1-15). |
| F6.5 Time tracking (M3) | F1.4, F1.5, F1.8 | M5 | In-app timers; tray/widget/watch timers M5. |
| F7.1 Goal Tree (M3) | F7.2 | M6 | Season CRUD lands M3 (T7.2-01/02/12). |
| F7.3 Breakdown (M3) | F1.4, F1.5, F7.2, F9.6 | M4–M6 | Habits and habit check-ins M6. |
| F8.1 Portfolio (M3) | F8.3 | M4 | Waiting-for tiles empty until M4. |
| F8.2 Conflicts (M3) | F7.2, F8.3, F9.5 | M4–M6 | Renegotiate-by-WhatsApp action M4. |
| F8.5 Pulse (M3) | F8.3 | M4 | Delegation metrics populate in M4. |
| F9.5 Outbound (M4) | F7.2 | M6 | Ramadan send windows from prayer anchors only. |

### Consistency findings

Mechanical check of all 951 spec task rows, re-run on 2026-12-18 for review cycle 2 (every `T…` id in "Depends on"
resolved; level of a dependency must be ≤ the task's level; a task depending on a whole feature must not precede
that feature's first task level; cycle detection; size in `S`/`M`/`L`). **Levels are ordinal: `M0 < M1a < M1 < M2 <
… < M7`**, where `M1a` = the tasks listed in the 05-roadmap M1a scope; so an M1a task may not depend on an M1-only
task (cycle 1 compared only `M0…M7` and missed this). **No cycles, no unresolved ids, no duplicate ids.** Over the
re-baselined milestones with the 25 proposed tasks the check finds C-1 (four remaining rows) and, before the cycle-2
fixes, the M1a edges in C-11 and the `T0.5-11` edge in C-12; with those fixes applied only C-1 remains. These are
fixes for the epic owners; this file cannot edit the specs. Status is as of the re-run. From M0 the check runs in CI
as `plan-lint` (`T0.1-11`).

| ID | Finding | Fix (owner of the epic file applies) | Status |
|---|---|---|---|
| C-1 | `T6.1-12` (M3), `T8.1-07` (M3), `T8.2-08` (M3), `T8.3-09` (M4) depend on **F1.8** (desktop tray/hotkey), whose tasks are all **M5**. (`T3.1-10` is fixed: E3 split the hotkey into `T3.1-18`.) | Drop the `F1.8` dependency from each task and add a sentence "tray/hotkey/Tauri-notification part ships with F1.8 in M5" (the platform rule in [§ How to read](#how-to-read-this-file) already schedules it there). E6, E8. | Open for E6, E8; fixed in E3 |
| C-2 | `T9.1-04` (fake WhatsApp adapter, M3) depends on `T9.1-01` (adapter types, M4). | Move `T9.1-01` to M3. E9. | Applied in the re-baseline; spec still says M4 |
| C-3 | `T5.1-03` (capacity, M2) depends on `T4.6-08` (calendar busy model), putting Google/Microsoft calendar sync on the M2 critical path. | Replace the dependency by "`calendar.busy()` interface (empty implementation until `T4.6-08`)". E5. | Open (still in specs) |
| C-4 | Week start: E6/E7 use `week_start` default **Saturday** (O-E2-02), while E8 defines "this week" as the **Sunday**-started week. | E8 uses `core/time/period.ts` (`T6.1-02`) and `week_start`. E8. | Open; value pending O-E2-02 |
| C-5 | `T2.4-05` (M1) computes Hijri events and reads `seasons`; `T7.2-03` (M6) builds the Hijri computation again and `T7.2-07` moves overrides to `calendar_overrides`. | `T2.4-05` builds `core/calendar/hijri.ts` once (M1); `T7.2-03` extends it; `T2.4-05` switches to `calendar_overrides` when `T7.2-01` lands (M3). E2, E7. | Open (still in specs) |
| C-6 | Feature Milestone lines omit task milestones. After the re-baseline: F0.4 (M1 `T0.4-10`; M2 `T0.4-05/06/09`), F0.5 (M1 `T0.5-11/12/14`; M5 `T0.5-16`), F0.6 (M1 `T0.6-10`; M5 `T0.6-01/09`), F0.8 (M1 `T0.8-03/13`; M5 `T0.8-04/05/12`), F0.9 (M2 `T0.9-04/06…09/11/12`), F0.10 (M2 `T0.10-01`; M3 `T0.10-10`), F1.1 (`T1.1-07` M2), F1.3 (M2 `T1.3-03/06/08`), F2.7 (`T2.7-06` M5), F3.4 (`T3.4-09` M4), F4.6 (`T4.6-01` M1), F6.1 (`T6.1-15` M4). | Add the increments to each `**Milestone.**` line. E0–E4, E6. | Open (still in specs) |
| C-7 | SPIKE-13 (RLS performance with Drizzle) is named in the text of `T0.4-03` ("SPIKE-13 checks folded in") but not in its Depends-on column, so the spike has no scheduled dependent. | Add `SPIKE-13` to `T0.4-03` Depends on. E0. | Partly fixed (text only) |
| C-8 | F0.4 production magic links need an email provider (O-A03) at M0 exit (prod reachable), but the only task gated on O-A03 is `T1.7-01` (M5). | Gate `T0.4-04`'s production mail transport on O-A03; dev and CI use the local mail catcher. E0. | Open (still in specs) |
| C-9 | 33 task moves of the re-baseline are not yet in the spec task tables (list in [05-roadmap § Re-baseline](05-roadmap.md#re-baseline-cycle-1); cycle 2 removed the `T0.5-11` move and added `T3.5-14` M1 → M2). | Change the Milestone column of each moved task and the feature's Milestone line. E0, E1, E2, E3, E4, E9. | Open |
| C-10 | 25 proposed tasks ([§ Proposed tasks](#proposed-tasks-not-yet-in-the-epic-specs)) are not yet in the specs, and F4.7 has no spec. | Add the rows with the ids given; write the F4.7 spec from [§ Proposed feature F4.7](#proposed-feature-f47-app-shell--navigation). E0, E1, E2, E4, E6. | Open |
| C-11 | M1a was not dependency-closed: `T2.2-05` (M1a) → `T2.2-02` (M1); `T2.3-01` (M1a) → F4.4 (no M1a task); the cycle-1 `T4.7-03` (M1a) composed `T2.9-05` and `T4.3-09` (M1); `T4.1-06` (M1a) contains a command-palette entry while the palette is M2. | Applied here and in 05: `T2.2-02`, `T4.4-01`, `T4.4-02` join the M1a scope; `T4.7-03` covers Processing + Unfiled only and `T4.7-09` (M1) mounts the other two segments. E2: `T2.3-01` states that the people block is empty (not an error) while `people` has no rows. E4: drop "and command-palette entry" from `T4.1-06`; the workspace-switch command registers through `paletteRegistry` in `T3.5-14`. | Applied in 04/05; E2, E4 wording open |
| C-12 | The cycle-1 re-baseline moved `T0.5-11` (Recently deleted + restore) to M2, but `T2.7-07` (M1) depends on it and F2.7 AC2's default undo outcome needs it (M1 exit 5). | Move withdrawn: `T0.5-11` stays M1 (spec already says M1; no E0 change). | Applied |
| C-13 | Two palette tasks: `T3.5-14` (E3, M1) and the proposed `T4.7-05` (M2). | `T4.7-05` retired; `T3.5-14` is the single owner, re-baselined to **M2**. E3: change `T3.5-14`'s milestone to M2, the F3.5 Milestone line, and tag F3.5 AC5a `(M2)`; `T3.5-17` (M2) is unchanged. | Applied here; E3 open |
| C-14 | No AC carries a milestone tag, so DoD §10.2 #2 (100 % `ac-coverage`) cannot be met by M0/M1 features whose ACs need later tasks: F0.6 AC1 (Ansible, M5) and AC4 (staging, M5); F0.7 AC5 (desktop updater, M5); F0.8 AC1 (trace view, M5), AC3/AC4 (Usage screen, M2); F0.9 AC2–AC5 (AI model UI, M2); F3.5 AC1–AC3 (embeddings, M2); F2.8 AC3–AC4 (M2); F4.3 AC7 (web push, M2). Only F7.3 tags its ACs. | 06-quality §1.6/§10.2 rule: every AC ends with `(M0)`…`(M7)` / `(M1a)`; `ac-coverage` counts only ACs tagged ≤ the milestone being closed. Every epic owner tags all ACs (F7.3 is the model). E0: split F0.8 AC1 into "(M0) one request id followed through structured logs" and "(M5) trace view in the telemetry backend". | Open (all epics) |
| C-15 | Naming: F2.9's surface is still called "Review inbox" (E2 `T2.9-05`/`T2.9-09`/`T2.8-03`, E4 F4.4); F6.4 says "Letters inbox (Reviews → Letters)". The glossary allows one Inbox only. | E2, E4: rename to **Inbox › Needs review** (محتاج مراجعة). E6: "Letters" (الرسائل), reached per the F4.7 route map (`dawwen://letters`). | Open |
| C-16 | First run had no owner: F5.5 (`T5.5-02` "presets in onboarding", dependency "F0.9 (onboarding/settings surface)"), F6.1 ("`nudge_rules` row created at onboarding"), 02-architecture (prayer switch "set by the single onboarding choice", O-E5-01). | Owner is now **F4.7 First run** (`T4.7-10…13`). E5: repoint F5.5's dependency to F4.7 and register the energy step via `registerSetupStep` in `T5.5-02`. E6: `T6.1-06` creates the `weekly_review` row from the F4.7 setup step (or from the default when skipped). 02: cite F4.7 for the onboarding choice and add `user_settings.onboarding` (below). | Open |
| C-17 | Entry points disagree with the F4.7 route map: F6.1 "Reviews → Letters", F6.4 "Letters inbox", F7.1/F7.3/F7.5 own entry assumptions, F3.4 activity log, F6.2 capacity screen, F6.5 time reports. | Each spec's entry-point sentence cites its row in [§ F4.7 route map](#route-map). E3 (F3.4, F3.5), E6, E7, E8 (F8.1 "Merged Today" = Today with the workspace filter "كل الشركات"). | Open |
| C-18 | Meeting slice size: E8 `T8.4-13` builds "≥ 15 meetings" in M4, 03-ai §6.2/§6.4 size it 10 (M4) → 15 (M5). | 05-roadmap M4 exit 4 follows 03-ai (10 at M4). E8 aligns `T8.4-13` with 03-ai, or 03-ai raises M4 to 15. | Open (E8 / 03-ai) |

## Proposed tasks (not yet in the epic specs)

Ids were checked as unused on 2026-12-18 (cycle 2 re-check included). The epic owner writes the final wording and
dependencies; sizes and milestones are counted in the totals above. "M1 (M1a)" = milestone M1, inside the M1a
sub-gate scope.

| ID | Task | Size | Depends on (proposed) | Milestone | Review finding |
|---|---|---|---|---|---|
| `T0.1-11` | `tools/scripts/plan-lint`: parse every task table (features/*.md + 03-ai §9), apply 05 § Re-baseline moves and the proposed tasks, check ids (unique, unused, retired rows ignored), size bands, unresolved deps, cycles and cross-level dependencies with **M1a as an ordinal level** between M0 and M1; regenerate 04 § Totals, § Features by milestone, the feature-index count/effort/milestone columns, the 05 milestone summary, capacity and target-date tables, and `progress.html`; runs in CI on changes under `docs/plan/**` and fails on drift | S | `T0.1-01` | M0 | cycle 2 #9 |
| `T0.5-16` | Desktop SQLCipher with the key in the OS keychain (verify Tauri + PowerSync support; desktop item added to SPIKE-01) | M | `T0.5-12`, SPIKE-01 | M5 | cycle 1 #9 |
| `T0.6-13` | Manual provisioning + hardening checklist (SSH, firewall, unattended upgrades, LUKS volume) as the stand-in for Ansible (`T0.6-01`, M5) | S | O-A07 | M0 | cycle 1 #0 |
| `T0.8-13` | Minimal ops alerts without the telemetry stack: worker cron checks disk %, DLQ count, backup age, cert expiry and pushes/emails the owner | S | `T0.8-03` | M1 (M1a) | cycle 1 #0 |
| `T0.10-10` | Spike: PDPL 151/2020 + executive regulations applicability, cross-border transfer requirements, third-party data-subject rights (verify) | S | — | M3 (before M4) | cycle 1 #8 |
| `T0.10-11` | Import id-remap: new UUIDv7 per row, remap table, rewrite FKs, `action_log` payloads, object keys, embeddings; test imports the same export twice into two tenants on one instance | M | `T0.10-07` | M7 | cycle 1 #1 |
| `T1.4-12` | App-icon quick actions (iOS/Android, e.g. `expo-quick-actions` (verify)) + Android static launcher shortcut, both opening `dawwen://capture/voice?autostart=1` | S | `T1.4-02` | M1 (M1a) | cycle 1 #3 |
| `T1.4-13` | iOS App Shortcut / App Intent "سجّل فكرة" that the Action button and Siri can bind to, via an Expo config plugin (SPIKE-12 part A, verify) | M | `T1.4-02` | M1 (M1a) | cycle 1 #3 |
| `T1.4-14` | Latency script: locked phone → recording started via each shortcut; gate ≤ 3 s p50 | S | `T1.4-12`, `T1.4-13` | M1 (M1a) | cycle 1 #3 |
| `T1.9-11` | Car mode lite tests: VAD fixtures, Maestro flow with injected audio, no-look manual checklist | S | `T1.9-01`…`T1.9-03` | M2 | cycle 1 #4 |
| `T2.3-14` | Extractor tags notes with `kind_hint` (`time_log`, `habit_checkin`) so they can be found and converted later (03-ai schema change) | S | `T2.3-02` | M1 | cycle 1 #6 |
| `T4.7-01` | Navigation IA + route map ([§ Route map](#route-map)): route registry (`registerDestination`), phone tab bar per O-E4-04, أنا hub, web/desktop sidebar sections, deep-link table, back behavior in RTL | M | `T0.2-07`, `T0.3-04` | M1 (M1a) | cycle 1 #2, cycle 2 #1 |
| `T4.7-02` | Persistent record button placement rules (mobile FAB on every tab, mirrored in RTL; sidebar button + `Mod+Shift+R`) | S | `T4.7-01`, `T1.1-04` | M1 (M1a) | cycle 1 #2 |
| `T4.7-03` | Unified Inbox screen with a segment registry; M1a segments **Processing** (`T1.2-08`) and **Unfiled**; counts badge | M | `T4.7-01`, `T1.2-08` | M1 (M1a) | cycle 1 #2, cycle 2 #7 |
| `T4.7-04` | Today launch screen on the card registry (`T4.7-14`): due/overdue list, Inbox counts row, processing captures, search field | M | `T4.7-14`, `T4.5-01` | M1 (M1a) | cycle 1 #2 |
| ~~`T4.7-05`~~ | ~~Command palette~~ — retired (cycle 2 #3/#8): duplicate of `T3.5-14` (E3), the single palette owner, re-baselined to M2 | — | — | — | — |
| `T4.7-06` | Empty states (ar/en): empty Inbox, empty Today, no businesses besides شخصي, offline first launch; each teaches the next action ("سجّل أول فكرة") | S | `T4.7-03`, `T4.7-04` | M1 (M1a) | cycle 1 #2 |
| `T4.7-07` | Tests: navigation E2E ar/en (Playwright), Maestro tab flows, every deep link in the route map resolves (table-driven), launch-screen snapshot, Today ordering/dismiss tests | M | `T4.7-03`, `T4.7-04` | M1 (M1a) | cycle 1 #2 |
| `T4.7-08` | Agent destination (per O-E4-04) and the brief/plan/overload/check-in cards registered on Today | S | `T4.7-04`, F3.1, F5.1 | M2 | cycle 1 #2 |
| `T4.7-09` | Mount the **Needs review** (`T2.9-05`) and **Notifications** (`T4.3-09`) segments in the Inbox registry; badge sums all four | S | `T4.7-03`, `T2.9-05`, `T4.3-09` | M1 | cycle 2 #7 |
| `T4.7-10` | First-run engine: `registerSetupStep({id, order, milestone, skippable, onSkip, route})`, `user_settings.onboarding` state (synced; resume on any device), routes `dawwen://setup/:step`, the "كمّل الإعداد" Today card, delivery of steps added in later releases as card entries | M | `T4.7-01`, `T4.7-14`, `T0.9-01` | M1 (M1a) | cycle 2 #0 |
| `T4.7-11` | First-run steps for M1a (ar/en, voice or text input): name & language/numerals, businesses (شخصي auto-created; names, optional colour/icon), mic priming + test capture into the Inbox | M | `T4.7-10`, `T4.1-04`, `T1.1-04` | M1 (M1a) | cycle 2 #0 |
| `T4.7-12` | First-run steps for M1: offline city picker (reuses `T5.6-02`), prayer-features choice (O-E5-01), key people + STT vocabulary seeding (`T4.4-03`, F2.1 keyterms), notification priming; E2E for these steps | M | `T4.7-10`, `T5.6-02`, `T4.4-03` | M1 | cycle 2 #0 |
| `T4.7-13` | First-run tests: Playwright ar/en (full path, skip-all, resume after reload), Maestro Android (permission allow/deny, kill mid-flow → resume, ≤ 2 min median over 5 runs) | M | `T4.7-11` | M1 (M1a) | cycle 2 #0 |
| `T4.7-14` | Today composition registry `registerTodayCard` ([§ Today composition](#today-composition-contract)): zones, priority bands, daypart rules, above-the-fold limit, per-day and permanent dismissal (undoable), workspace filter incl. "كل الشركات" | M | `T4.7-01` | M1 (M1a) | cycle 2 #2 |
| `T6.5-20` | One-time backfill review of past notes tagged `kind_hint='time_log'` ("لقيت ١٢ ملاحظة شكلها تسجيل وقت — أحولها؟"), each conversion undoable | M | `T6.5-15`, `T2.3-14` | M3 | cycle 1 #6 |

Other owners (not tasks): 02-architecture §9.1 (lock-screen capture file protection, finding #9), §9.5 "Data
protection & processors" (finding #8), §2.1 import id-remap rule (finding #1), §8.5 staging deferred to M5
(finding #0/#13); 03-ai §6.5 eval path glob (finding #16) and `kind_hint` in `ExtractResult` (finding #6).
Cycle 2: 02-architecture §2.14.2 adds a `user_settings` group **`shell_prefs`** {`onboarding` {`v`, `current_step`,
`done[]`, `skipped[]`}, `today_dismissals` {card id → `day:<date>` or `permanent`}, `addressed_name` (name used in
the brief; default `users.display_name`)} and cites F4.7 for the onboarding choice of
`religious_features_enabled`; 03-ai §6.4 states that its floors are tested on the one-sided bound of 06-quality §3.1
with the required N, §6.5 "Secrets" replaces "a maintainer label triggers the eval job" with the 06-quality §6.1
rule-2 flow (a maintainer pushes the reviewed SHA to `evals/pr-<n>`), and §10 Q8 gets the id **O-AI-08**.

## Proposed feature F4.7 App shell & navigation

Spec to be written in [E4-organization.md](features/E4-organization.md) by its owner; this is the brief, detailed
enough to build from. ACs carry milestone tags (06-quality §1.6).

- **Goal.** One coherent frame so every feature has a defined home, the launch screen stays short, and the first
  run leaves the owner with businesses, a working microphone and reminders on day one.
- **Mobile (iOS/Android).** Five bottom tabs. Fixed: **Today** (النهارده) · **Inbox** (الوارد) · **Workspaces**
  (الشغل) · **أنا** (Me: the hub for everything without a tab, see the route map). The fifth tab is **People**
  (الناس) or **Agent** (دوّن, from M2) — **Open question pending: O-E4-04**; the other one is reached from أنا and
  from a header button (People also from each workspace, Agent also from the floating "اسأل دوّن" button of
  `T3.1-10`). Until M2 there is no Agent destination, so the bar is Today · Inbox · Workspaces · People · أنا under
  either answer. A persistent record button floats above every tab (bottom-end corner, mirrored in RTL); long-press
  opens a menu: text capture, meeting (F8.4, M4), car mode (F1.9, M2). The workspace switcher (F4.1) and a search
  button sit in every tab's header.
- **Web/desktop.** Start-side sidebar (order in the route map), the record button at the top, `Ctrl/Cmd+K`
  command palette owned by F3.5 (`T3.5-14`, M2; the shell only places it), the same deep links as mobile.
- **One Inbox.** Segments **Needs review** (F2.9 proposals), **Unfiled** (items with status `inbox`, F4.2),
  **Processing** (captures not yet filed or failed, F1.2), **Notifications** (التنبيهات, F4.3). The F2.9
  "Review inbox", F1.2 "pending" section and F4.3 "notification inbox" are segments of this screen, not separate
  screens (`T4.7-03` registry, M1a segments; `T4.7-09` mounts the M1 segments). Monthly and future-self letters
  (F6.4, F7.5) are **Letters** (الرسائل), never called an inbox.
- **Launch.** The app opens on Today (or on the first-run step after a fresh install); a capture shortcut opens
  straight into recording and returns to the previous screen. Empty states teach the next action in Egyptian Arabic
  ("سجّل أول فكرة").

### Route map

Every destination is registered once (`registerDestination({id, route, owner, milestone, phoneEntry, sidebar})`,
`T4.7-01`); the deep-link table, the sidebar, the أنا hub and the palette's "go to" commands are generated from it,
and `T4.7-07` checks that every route resolves on web and Android. Route ids are stable; a feature that ships later
registers its row when it lands and must not invent another entry point. Deep links use the `dawwen://` scheme on
native and the same path on web (`/today`, …).

| Route id | Deep link | Phone entry point | Web/desktop sidebar | Owner (first) |
|---|---|---|---|---|
| `today` | `dawwen://today` | Tab 1 | 1 · Today | F4.7 (M1a) |
| `inbox` | `dawwen://inbox?segment=review\|unfiled\|processing\|notifications` | Tab 2 (badge = sum of segments) | 2 · Inbox | F4.7 (M1a); segments F2.9, F4.2, F1.2, F4.3 |
| `capture.voice` / `capture.text` | `dawwen://capture/voice?autostart=1`, `dawwen://capture/text` | Record button (tap / long-press menu), OS capture shortcuts | Record button at top, `Mod+Shift+R` | F1.1, F1.3, F1.4 lite (M1a) |
| `search` | `dawwen://search?q=` | Header search button on every tab; search field at the top of Today | Search field under the record button; palette (M2) | F3.5 (M1a keyword, M2 hybrid) |
| `workspaces` | `dawwen://w` | Tab 3 | 4 · Workspaces (expandable list) | F4.1 (M1a) |
| `workspace` | `dawwen://w/:workspaceId?view=list\|board\|calendar\|timeline` | Tab 3 → workspace; sub-tabs **Items** (views F4.5: list M1a, board/calendar M2, timeline M3) · **Projects** · **People** · **Goals** (M3) | Workspace row | F4.1, F4.5 |
| `portfolio` | `dawwen://w/all` | Tab 3 → "كل الشركات" (first row) | Workspaces → "كل الشركات" | F8.1 (M3); conflicts panel `?panel=conflicts` F8.2, pulse tiles F8.5 |
| `project` | `dawwen://p/:projectId` | Workspace → Projects | Workspace row → project | F4.2 (M1a) |
| `item` | `dawwen://i/:itemId` (sheet; "ليه؟" panel `?panel=why`) | From any list | Same (side panel) | F4.2 (M1a), F2.7 (M1) |
| `capture` | `dawwen://c/:captureId` | Inbox → Processing; item → source | Same | F1.2, F2.1 (M1a) |
| `people` / `person` | `dawwen://people?filter=waiting`, `dawwen://people/:personId` | Tab 5 or أنا (O-E4-04); workspace → People; waiting-for card on Today | 5 · People | F4.4 (M1), F3.6, F8.3 (M4) |
| `agent` | `dawwen://agent?q=` | Tab 5 or header button (O-E4-04); floating "اسأل دوّن" | 3 · Agent | F3.1 (M2) |
| `me` | `dawwen://me` | Tab 4 (أنا) | — (its rows are sidebar sections) | F4.7 (M1a) |
| `goals` / `goal` / `season` | `dawwen://goals`, `dawwen://goals/:goalId`, `dawwen://goals/seasons/:seasonId` | أنا → **تخطيط** → الأهداف; workspace → Goals | Plan › Goals | F7.1 (M3), F7.2 |
| `habits` | `dawwen://habits` | أنا → تخطيط → العادات; habits strip on Today | Plan › Habits | F7.3 (M6) |
| `capacity` | `dawwen://capacity?week=` | أنا → تخطيط → الوقت والطاقة; capacity card on Today | Plan › Capacity | F6.2 (M3) |
| `time` | `dawwen://time?range=` | أنا → تخطيط → الوقت والطاقة → تقارير الوقت; timer chip on Today | Plan › Time | F6.5 (M3) |
| `plan` | `dawwen://plan/:date` | Today (today's plan); date header → other days | Today → date picker | F5.1 (M2) |
| `reviews` / `review` | `dawwen://reviews`, `dawwen://reviews/weekly/:weekId` | أنا → **تأمل** → المراجعات; weekly-review card on Today on the review day | Reflect › Reviews | F6.1 (M3) |
| `letters` / `letter` | `dawwen://letters`, `dawwen://letters/:letterId` | أنا → تأمل → الرسائل; Today card on the delivery day | Reflect › Letters | F6.4, F7.5 (M6) |
| `wrapped` | `dawwen://letters/wrapped/:year` | أنا → تأمل → الرسائل (pinned); Today card in its week | Reflect › Letters | F7.6 (M6) |
| `brief` / `close-day` | `dawwen://brief/:date`, `dawwen://close-day` | Today cards (morning / evening); notifications | Today | F5.2, F5.3 (M2) |
| `focus` | `dawwen://focus/:itemId` | Item → "ركّز"; focus chip on Today | Same | F5.7 (M2) |
| `meeting` | `dawwen://meeting/new`, `dawwen://meeting/:meetingId` | Record long-press → اجتماع; calendar-meeting card on Today | Record button menu | F8.4 (M4) |
| `car` | `dawwen://car` | Record long-press → وضع العربية; Android launcher shortcut | — | F1.9 (M2) |
| `activity` / `deleted` | `dawwen://activity`, `dawwen://deleted` | أنا → **النظام** → النشاط (Recently deleted inside it); undo snackbar → "كل النشاط" | System › Activity | F3.4 (M2 screen), F0.5 (`T0.5-11`, M1) |
| `settings` | `dawwen://settings/:section` (incl. `usage`) | أنا → النظام → الإعدادات | System › Settings (bottom) | F0.9 (M1a), F0.8 Usage (M2) |
| `setup` | `dawwen://setup/:step` | First run; "كمّل الإعداد" card on Today | Same (centered) | F4.7 (M1a) |

Rules: a destination that has not shipped is not registered (no dead rows in أنا); أنا groups are **تخطيط** (Plan),
**تأمل** (Reflect) and **النظام** (System), in that order; at most one level below a tab before content; the back
action returns along the path taken (RTL: the back chevron points right).

### Today composition contract

Today is assembled from registered cards; no feature adds its own block.
`registerTodayCard({id, owner, band, zone, when, visible(ctx), dismiss, compact})` (`T4.7-14`), where `zone` ∈
`chips | ritual | body | attention | below`, `when` = dayparts (`morning` until `planning_prefs.brief_time` + 3 h,
`day`, `evening` from 2 h before the close-day time) plus optional days (review day, delivery day), and `dismiss` ∈
`none | day | permanent` (every dismissal is undoable from the snackbar; state in `shell_prefs.today_dismissals`).

| Order | Zone | Cards (owner, first milestone) | Rule |
|---|---|---|---|
| 1 | `chips` | Next prayer + countdown (F5.6, M2), Ramadan/iftar countdown (F7.2, M6), running timer (F6.5, M3), focus session (F5.7, M2) | One line; ≤ 3 chips visible, rest in an overflow chip; never dismissible (they reflect state) |
| 2 | Search field | F3.5 | Always (phone) |
| 3 | `ritual` | **Exactly one** by daypart: morning brief (F5.2, M2) · mid-day check-in + auto-commit offer (F5.x, M2) · evening close-day (F5.3, M2) · weekly review on the review day, replacing close-day (F6.1, M3) | `dismiss: day`; hidden once done |
| 4 | `ritual` | Overload banner + deferred list (F5.1, M2) | Only when the plan is overloaded; `dismiss: day` |
| 5 | `body` | Today's plan: top 3 + timeline (F5.1, M2); before M2 the **due/overdue list** (F4.2/F4.3, M1a) | Not dismissible; the screen's main content |
| 6 | `body` | Inbox counts row (F4.7, M1a) | One line; hidden when all segments are 0 |
| 7 | `attention` | **محتاج انتباه**, one merged card: starving goals (F7.4, M3, max 2), waiting-for due (F8.3, M4), cross-business conflicts (F8.2, M3) | ≤ 3 rows ranked by urgency, "عرض الكل" opens the source; `dismiss: day` |
| 8 | `below` | Habits strip (F7.3, M6), capacity card (F6.2, M3: Sunday morning, or when a workspace is > 110 % of its share), letter/Wrapped delivery (F6.4/F7.5/F7.6, M6) | Collapsed to one line each; `dismiss: day` |
| 9 | `below` | **One invite per day**, rotating: "كمّل الإعداد" (F4.7, M1a), energy customization (F5.5, M2), "a better default is available" (03-ai §6.6) | `dismiss: permanent` per invite |

- **Above the fold** on a 390×844 phone: chips, search, at most **one** `ritual` card (+ the overload banner when it
  applies) and the start of the `body` list. Nothing pushes the plan/due list below the fold: if two ritual cards
  qualify, the lower-band one collapses to one line.
- **At most 7 cards** render (chips and search excluded); extra visible cards collapse into "و ٣ حاجات تانية".
- **Workspace filter.** Today honors the header workspace filter. **"كل الشركات" is F8.1's Merged Today** — the same
  screen with the filter set to all businesses; F8.1 does not build a second list.
- **Performance/offline.** Every card renders from local data in < 50 ms (06-quality §5) and works offline; cards
  needing server data (brief audio) show their cached state.

### First run (onboarding)

Owned by F4.7 (engine `T4.7-10`; steps registered by the features that own the data, through
`registerSetupStep`). One screen per step, each with "بعدين" (later) unless marked not skippable; voice or text input
for names; works offline (workspaces and the test capture are local commands; the city list is bundled).

| # | Step | Milestone | Skippable | Default when skipped | Records |
|---|---|---|---|---|---|
| 1 | Name & language/numerals ("تحب أناديك بإيه؟") | M1a | Yes | Device locale (`ar` if the device is Arabic, else `en`); numerals per O-E0-06's answer; name = `users.display_name` | `user_settings.locale`, `numerals`; `shell_prefs.addressed_name` |
| 2 | Businesses: 0–5 names, optional colour/icon; **شخصي (Personal) auto-created** and not deletable here | M1a | Not skippable as a step, but 0 businesses is valid | Only شخصي; "كمّل الإعداد" card asks again | `workspaces` rows (F4.1 commands; names seed F2.1 keyterms) |
| 3 | Microphone: priming screen (why, privacy line) → OS prompt → **test capture** ("قول أي حاجة") that lands in Inbox → Processing as the first real capture | M1a | Yes | Permission asked at the first record press | OS permission state; first `captures` row |
| 4 | City (offline picker of Egyptian governorates/cities, ar/en search; optional "use my location", never required) | M1 | Yes | Cairo (02-architecture default), `Africa/Cairo` | `user_settings.location_lat/lng`, `timezone` (via `T5.6-02`) |
| 5 | Prayer features — **Open question pending: O-E5-01** (recommended (c): asked here, "on" preselected for `ar`) | M1 | Yes | The seed value until O-E5-01 is answered (`false`, 02-architecture) | `user_settings.religious_features_enabled` |
| 6 | Key people (optional, up to 10: name, business, role/alias) | M1 | Yes | None | `people`, `entity_aliases` (F4.4 commands); names seed F2.1 keyterms |
| 7 | Notifications: priming → OS prompt; from M2 the same step sets brief and close-day times (F5.2/F5.3 defaults) | M1 (times M2) | Yes | Not requested; asked in context when the first reminder is created | OS permission; `planning_prefs.brief_time` and close-day time (M2) |
| 8 | Energy preset (F5.5, `T5.5-02`) | M2 | Yes | "عادي" preset + the one-time invite card (F5.5) | `planning_prefs.energy_profile` |
| 9 | Weekly review slot (F6.1) — default pending **O-E6-01** | M3 | Yes | The O-E6-01 default slot; the `nudge_rules` `weekly_review` row is created either way (`T6.1-06`) | `nudge_rules` row |

- **Order** is the table order; a step whose milestone has not shipped is not registered.
- **Target time:** M1a path (steps 1–3) ≤ 2 min median; full path (steps 1–9) ≤ 3 min median, measured by scripted
  Maestro runs (`T4.7-13`) and by step-duration events (ids and durations only).
- **Resume:** state in `shell_prefs.onboarding` (synced); quitting or killing the app resumes at `current_step` on
  any device. After steps 1–3 are done or skipped the app never forces the flow again; remaining steps go to the
  "كمّل الإعداد" card.
- **Later steps for existing users:** a step added in a later release (bumped `onboarding.v`) appears as an entry on
  the "كمّل الإعداد" card, never as a forced re-run.
- **Accessibility:** every step is operable with VoiceOver/TalkBack in ar and en; permission priming text is read
  before the OS dialog.

**Acceptance criteria (brief; the E4 owner finalizes).**
1. Given a fresh install offline, when the owner completes steps 1–3, then Today opens with شخصي plus the entered
   businesses and the test capture in Inbox → Processing. (M1a)
2. Given "بعدين" on every step, then Today opens with شخصي only and a "كمّل الإعداد" card listing the skipped steps,
   each opening its `dawwen://setup/:step` route. (M1a)
3. Given the app is killed on step 2, when it is reopened, then step 2 is shown with the entered names kept. (M1a)
4. Given city skipped, then prayer times use Cairo and the card offers the city step. (M1)
5. Given a user who finished onboarding in M1a, when the M1 release adds steps 4–7, then they appear on the card and
   the app opens on Today. (M1)
6. Given a busy morning with every M2 card eligible, then above the fold shows chips, search, the brief card and the
   first plan entries only, in the contract order. (M2)
7. Given the workspace filter "كل الشركات", then Today lists items of every business with workspace colour chips, and
   no separate Merged Today screen exists. (M3)
8. Every route in the route map resolves from a cold start on web and Android, in ar and en. (M1a; rows added per
   milestone)

- **Milestones.** M1a: tabs, أنا hub, record button, route registry, Inbox (Processing + Unfiled), Today card
  registry with the due/overdue list and Inbox counts, first-run steps 1–3. M1: Needs review and Notifications
  segments (`T4.7-09`), first-run steps 4–7 (`T4.7-12`). M2: Agent destination, brief/plan/overload/check-in cards
  (`T4.7-08`); palette placement of `T3.5-14`. M3+: features register their destinations, cards and setup steps.
- **Tasks.** `T4.7-01`…`T4.7-04`, `T4.7-06`…`T4.7-14` above (13 tasks, 31 d; `T4.7-05` retired).
- **Open questions.** O-E4-04 (phone tab set); O-E5-01 and O-E6-01 (step defaults, already open).

## Spikes index

From [02-architecture §10.1](02-architecture.md#101-spikes) and feature-owned spikes. "Needed by" is the earliest
re-baselined task milestone that depends on it; every spike must finish before that milestone's dependent tasks start.

| Spike | Topic | Needed by | First dependent task |
|---|---|---|---|
| SPIKE-01 | PowerSync end to end: Android + web first (M0), iOS when O-R02 adds it, Tauri ×3 + desktop SQLCipher before M5 | M0 | `T0.5-01` |
| SPIKE-02 | PowerSync self-host | M0 | `T0.5-02` |
| SPIKE-03 | Better Auth tenant-scoped, magic link (passkeys and Tauri OAuth parts before M2/M5) | M0 | `T0.4-01` |
| SPIKE-07 | Object storage choice | M0 | `T0.6-05` |
| SPIKE-13 | RLS performance with Drizzle | M0 | `T0.4-03` (after C-7) |
| SPIKE-05 | Background audio upload, crash-safe recording | M1a | `T1.1-01`, `T1.2-02` |
| SPIKE-06 | pg-boss latency, 60 s note end to end | M1a | `T2.1-01`, `T0.6-10` |
| SPIKE-08 | Arabic search / normalization | M1a | `T2.2-01`, `T3.5-01` |
| Q-04 | Device performance harness (reference devices, O-Q02) | M1a | `T1.4-14` (M1a exit 2–3); M1 exit 1 |
| SPIKE-12 part A | iOS App Shortcut / App Intent from Expo (Action button), app-icon quick actions | M1a | `T1.4-13` |
| SPIKE-09 | `adhan` vs official timetable; Hermes Hijri | M1 | `T2.4-01`, `T5.6-01` |
| SPIKE-10 | Push/notification matrix | M1 | `T2.7-05`, `T4.3-06` |
| SPIKE-04 | Agent loop + OpenRouter streaming on native | M2 | `T3.1-01` |
| `T4.6-01` | Google Calendar sync | M1 (for M2) | `T4.6-03` |
| `T0.10-10` | PDPL 151/2020 applicability and cross-border transfer (verify) | M3 (for M4) | F8.4, F9.4, F9.5 |
| SPIKE-11 / `T9.2-90` | WhatsApp Cloud API | M3 (for M4) | `T9.2-01` |
| `T9.3-90` | Baileys-family bridge status | M3 (for M4) | `T9.3-01` |
| `T8.4-90` | Long background recording | M3 (for M4) | `T8.4-03` |
| SPIKE-12 (rest) | Native extension targets (widgets, watch) | M5 | `T1.4-01` |
| Q-01…Q-03 | Quality-tooling spikes | M1a–M5 | see [06-quality § Spikes](06-quality.md#spikes-owned-by-this-file) |

## Owner decisions referenced by features

**These belong in [00-decisions.md](00-decisions.md) → Open** (README process). They are proposed in the epic
files, 02, 03-ai and 05/06 and are not there yet; the orchestrator moves every row into one table there (id,
question, options, recommendation, blocks, needed-by milestone), **M0-entry rows first** (O-R01, O-R02, O-AI-05,
O-A06, O-A07, O-A01, O-A02, O-A03, O-E0-07, O-E0-04/05/06, O-Q01), and each epic file and each 05-roadmap Entry line
then links to its row instead of keeping a local "proposed" table. Until then M0 entry cannot be verified against
the binding log. The 03-ai questions are referred to by their proposed ids `O-AI-01`…`O-AI-08` (= 03-ai Q1…Q8;
`O-AI-06` = external autonomy, `O-AI-08` = eval spend budget). "Blocks" is the earliest re-baselined milestone with
a gated task or feature.

| Decision | Topic | Blocks (earliest) |
|---|---|---|
| O-R01, O-R02 | Build capacity and time-box; acceptance of the thin-slice re-baseline and platform phasing | Every calendar date (05); M0 scope |
| O-A01, O-A02, O-A07, O-E0-07 | Object storage, off-site backup, VPS/region, domain | M0 (F0.6) |
| O-A03 | Email provider | M0 exit (prod magic links, C-8), M5 (F1.7) |
| O-A06 | Accept PowerSync (FSL) | M0 (F0.5) |
| O-E0-04, O-E0-05, O-E0-06 | Typeface, copy register, default numerals | M0 (F0.2, F0.3) |
| O-Q01 | External uptime/heartbeat monitor | M0 (`T0.8-10`) |
| O-AI-08 (03-ai Q8) | Eval spend budget for the CI-evals key | M1 (`T2.3-91` CI schedules, nightly canary, PR full-slice gates); key limit set in M0 with `T0.8-90` |
| O-AI-03, O-AI-04, O-AI-07 (03-ai Q3, Q4, Q7) | AI budget cap, privacy level, prompt/response body logging | M0–M1a (`T3.4-90`, `T0.8-92`, F0.8) |
| O-E0-02 | Store developer accounts: Google Play Console for M1a; Apple Developer account when O-R02 adds iOS | M1a (`T0.7-07`) |
| O-Q02 | Reference test devices | M1a exit 2–3 (`T1.4-14`, Q-04); M1 exit 1 |
| O-E4-04 | Phone tab set: which of People or Agent takes the fifth tab next to Today · Inbox · Workspaces · أنا (proposed in this file, [§ F4.7](#proposed-feature-f47-app-shell--navigation)). Options: (a) People tab, Agent as a header button + floating "اسأل دوّن"; (b) Agent tab from M2, People under أنا and inside each workspace; (c) six tabs (rejected by platform guidance, listed for completeness). Recommendation: (b) — talking to Dawwen is the core loop from M2, people are reached in context (workspace, item, waiting-for card); until M2 both options show People | M1a (`T4.7-01` tab bar; route map works with either) |
| O-AI-01, O-AI-05 (03-ai Q1, Q5) | Paid STT, golden dataset | M1 (`T2.1-93`, `T2.1-95`); start in M0 (calendar-time path) |
| O-E0-08 | Client crash reporting service | M1 (`T0.8-06`) |
| O-A04 | Default audio retention | M1 (F1.2 local), M2 (F0.10 server) |
| O-A05 | Push payload privacy | M1 (F4.3) |
| O-E2-01…04 | Franco title script, week start, day rollover, filing autonomy | M1 (F2.2, F2.4, F2.9) |
| O-E5-01 | Prayer features default | M1 (F5.6) |
| O-AI-02, O-E3-01…05 | Paid TTS, voice confirmation, third-party facts, persona, nudge defaults, conversation retention | M2 (F3.x); O-AI-02 by M3 (`T3.3-90`) |
| O-E4-01, O-E4-03 | Google OAuth verification, plan blocks in external calendars | M2 / M3 (F4.6) |
| O-E5-02 | Weather in brief | M2 (F5.2) |
| O-E6-01, O-E6-02 | Weekly review slot, holiday source | M3 (F6.1, F6.2) |
| O-E4-02 | Address-book access | M3 (`T4.4-11`) |
| O-E8-01, O-E8-02 | Recording consent, pulse scope | M3–M4 (F8.4, F8.5) |
| O-R03 | Data-protection compliance posture (PDPL) | M4 (third-party data at scale: F8.4, F9.x) |
| O-E9-01…04, O-AI-06 | WhatsApp number, tokens, bridge, spend cap, external autonomy | M4 (E9) |
| O-E1-01, O-E1-02, O-E1-04 | CarPlay/Android Auto, lock-screen recording, image understanding | M5 (E1 surfaces) |
| O-E0-03 | Desktop code-signing certificates | M5 (`T0.7-10`) |
| O-A08 (02 §11) | Staging host: on demand on the prod VPS, a second small VPS, or a 16 GB VPS | M5 (`T0.6-09` staging; 02 recommends on-demand until M4, then re-measure) |
| O-E7-01…04, O-E6-03 | Ramadan timing, religious features, future-letter retention, Wrapped sharing, long-form outside app | M6 (E7) — O-E7-01 may pull work earlier |
| O-E0-01 | Import scope | M7 (`T0.10-07`) |
