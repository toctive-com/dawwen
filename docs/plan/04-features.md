# 04 · Features

Index of every epic and feature in [`features/`](features/), with the milestone each feature first becomes
usable, the milestones its later tasks land in, its relative size, and how features depend on each other. The specs
in `features/E*.md` are authoritative for behavior and tasks; this file is derived from them and must be regenerated
(or hand-patched) when a spec's **Milestone** line or task table changes. Milestones `M0`…`M7` are defined in
[05-roadmap.md](05-roadmap.md); testing and Definition of Done in [06-quality.md](06-quality.md). The task tracker
[progress.html](progress.html) is generated from the same task tables plus `status.json` by
`tools/build_progress.py` (D-071).

The counts and sizes below are **generated** by `tools/plan_lint.py` (`T0.1-11`) from the task rows of
`features/E*.md` and of the cross-cutting docs (03-ai §9 and the other `0*.md` files, filed under the feature their ID
names, e.g. `T2.1-95` under F2.1). Retired rows are not counted. After a change to a task table run
`python3 -I docs/plan/tools/plan_lint.py`; CI fails when a generated number is stale. Every old `O-*` id is mapped to
its D-id in [§ Open owner decisions](#open-owner-decisions); **no question is open**.

**No re-baseline.** The cycle-1 thin-slice re-baseline (two clients in M0, telemetry stack, Ansible-style
provisioning and staging deferred to M5, an `M1a` sub-gate) was **rejected by the owner (D-013)**: M0 delivers iOS,
Android, web and desktop (Windows/macOS/Linux) shells plus the full observability stack. The spec task tables'
milestones therefore stand (the few moves that other decisions require are already applied, C-9). The former
`M1a` sub-gate is retired as a milestone level: every task tagged `M1a` counts as **M1** (it is M1 checkpoint (a),
"capture & inbox", in 05-roadmap).

## How to read this file

- **First usable** = the feature's `**Milestone.**` line (first milestone named).
- **Other task milestones** = milestones of the feature's other tasks (from its task table, after the ordering
  moves). An earlier value is a spike or a primitive another feature needs first (e.g. `T4.6-01` calendar spike in
  M1); a later value is an increment (e.g. desktop tray variants in M5).
- **Size (pts)** = relative effort, summed with `S = 1`, `M = 3`, `L = 7` (the README size bands). It is a
  **relative sizing signal only (D-011)**: the builders are the owner supervising AI coding agents, so points are not
  converted into person-days or calendar dates; 05-roadmap re-forecasts dates from measured velocity after M0.
- **Hard deps** = the feature's declared dependencies whose own first milestone is the same or earlier. Declared
  dependencies on *later* features are **soft** (integration when present) and are listed separately in
  [§ Forward references](#forward-references-soft-dependencies).
- **Platforms (D-013).** Every task that says "all clients" delivers on iOS, Android, web and the desktop shell in
  its own milestone. What stays in M5 is the desktop-specific *native* surface (F1.8 global hotkey and tray, desktop
  notifications), because those tasks are M5 in the specs.

## Totals

| Epic | Spec | Features | Tasks | Size (pts) | Size by milestone (pts) |
|---|---|---|---|---|---|
| E0 Foundations | [E0-foundations.md](features/E0-foundations.md) | F0.1–F0.10 (10) | 207 | 513 | M0 330 · M1 120 · M2 9 · M3 5 · M7 49 |
| E1 Capture | [E1-capture.md](features/E1-capture.md) | F1.1–F1.9 (9) | 109 | 277 | M1 107 · M2 19 · M4 4 · M5 147 |
| E2 Understanding | [E2-understanding.md](features/E2-understanding.md) | F2.1–F2.9 (9) | 152 | 316 | M0 4 · M1 281 · M2 28 · M3 1 · M4 1 · M5 1 |
| E3 Agent | [E3-agent.md](features/E3-agent.md) | F3.1–F3.7 (7) | 136 | 292 | M0 2 · M1 24 · M2 249 · M3 14 · M4 2 · M5 1 |
| E4 Organization | [E4-organization.md](features/E4-organization.md) | F4.1–F4.7 (7) | 124 | 316 | M0 1 · M1 177 · M2 99 · M3 34 · M4 1 · M5 1 · M7 3 |
| E5 Daily | [E5-daily.md](features/E5-daily.md) | F5.1–F5.7 (7) | 92 | 180 | M0 1 · M1 10 · M2 158 · M3 5 · M5 6 |
| E6 Week & month | [E6-week-month.md](features/E6-week-month.md) | F6.1–F6.5 (5) | 91 | 181 | M3 140 · M4 1 · M5 7 · M6 33 |
| E7 Long term | [E7-long-term.md](features/E7-long-term.md) | F7.1–F7.6 (6) | 117 | 267 | M1 27 · M2 1 · M3 91 · M6 148 |
| E8 Multi-business | [E8-multi-business.md](features/E8-multi-business.md) | F8.1–F8.5 (5) | 78 | 186 | M3 80 · M4 95 · M5 7 · M6 1 · M7 3 |
| E9 WhatsApp | [E9-whatsapp.md](features/E9-whatsapp.md) | F9.1–F9.6 (6) | 84 | 158 | M3 9 · M4 145 · M6 4 |
| **Total** | | **71** | **1,190** | **2,686** | M0 338 · M1 746 · M2 563 · M3 379 · M4 249 · M5 170 · M6 186 · M7 55 |

Task counts per milestone: M0 142 · M1 322 · M2 261 · M3 175 · M4 117 · M5 68 · M6 88 · M7 17. Retired
(~~struck~~) rows are not counted. M1 includes the Ramadan-lite slice of F7.2 (27 points, D-040, C-20).

## Features by milestone (first usable)

| Milestone | Theme | Features first usable here |
|---|---|---|
| **M0** | Walking skeleton on all six platforms (D-013) | F0.1, F0.2, F0.3, F0.4, F0.5, F0.6 (Coolify resources for production and staging, backups to Backblaze B2, restore drill), F0.7 (CI, server deploy, web, iOS/Android dev builds, unsigned desktop shell artifacts), F0.8 (logs, traces, metrics, alerts, GlitchTip, external uptime check) |
| **M1** | Capture & inbox (checkpoint a), then voice → filed items and Today; **hard filing-quality gate (D-012)** | F0.9, F0.10 (retention, D-046), F0.7 unsigned desktop release pipeline (`T0.7-10`, D-016; see C-25), F7.2 Ramadan lite (date-bound, D-040), F1.1, F1.2, F1.3, F1.4 lite (capture shortcuts, the Android Quick Settings tile `T1.4-07`, the Assistant shortcut `T1.4-16`, D-067), F2.1–F2.9, F3.4 (undo engine), F3.5 (keyword search), F4.1, F4.2, F4.3, F4.4, F4.5 (list), F4.7, F5.6 (prayer-time core); golden set v1, bake-off, eval gates |
| **M2** | Agent + daily loop | F1.9 lite (in-app car screen, D-066), F3.1, F3.2, F3.3 (seed voice), F3.6, F3.7, F4.6 (read), F5.1, F5.2, F5.3, F5.4, F5.5, F5.7 |
| **M3** | Week, goals, portfolio | F6.1, F6.2, F6.3, F6.5, F7.1, F7.3 (breakdown), F7.4, F8.1, F8.2, F8.5; F4.6 write (Dawwen calendar, per-calendar opt-in, CalDAV; D-068, D-081) |
| **M4** | Delegation, meetings, WhatsApp | F8.3, F8.4, F9.1–F9.6 |
| **M5** | Capture everywhere | F1.4 (widgets, Control Center, Live Activity), F1.5, F1.6, F1.7, F1.8 (desktop hotkey and tray), F1.9 (full) |
| **M6** | Seasons, habits, reflection | F6.4, F7.2 (full Ramadan mode), F7.3 (habits), F7.5, F7.6 |
| **M7** | Portability, compliance, public listing | F0.10 (export, import incl. Todoist/Keep/Notion importers per D-069, id-remap, deletion), F0.7 (public store listings, compliance, desktop code signing `T0.7-20` before any public desktop release, D-016), F4.6 Google OAuth verification (`T4.6-18`, D-068) |

**Date-anchored increment.** **Ramadan lite** (shifted work hours, iftar/suhoor anchors, quiet windows; lighter plans
`T7.2-26` in M2 only if F5.1 is live then; D-040) is tagged M1 in E7 but bound by its date: live on the owner's phones by 2027-12-29, before Ramadan 1449 (~28 Jan 2028,
verify with SPIKE-09); see
[05-roadmap § Ramadan lite](05-roadmap.md#ramadan-lite-d-040). Full Ramadan mode stays in M6.

## Feature index

### E0 Foundations — [E0-foundations.md](features/E0-foundations.md)

| ID | Feature | First usable | Other task milestones | Tasks | Size (pts) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F0.1 | [Monorepo & tooling](features/E0-foundations.md#f01-monorepo--tooling) | M0 | — | 20 | 46 | — |
| F0.2 | [Design system (RTL/LTR, theming, Arabic typography)](features/E0-foundations.md#f02-design-system-rtlltr-theming-arabic-typography) | M0 | M1 | 18 | 40 | F0.1, F0.3 |
| F0.3 | [i18n (ar/en)](features/E0-foundations.md#f03-i18n-aren) | M0 | — | 10 | 18 | F0.1 |
| F0.4 | [Auth & tenancy (multi-tenant ready, single user)](features/E0-foundations.md#f04-auth--tenancy-multi-tenant-ready-single-user) | M0 | M1 | 18 | 54 | F0.1, F0.3, F0.6 |
| F0.5 | [Local-first sync](features/E0-foundations.md#f05-local-first-sync) | M0 | M1 | 24 | 70 | F0.1, F0.4, F0.6 |
| F0.6 | [Infra (Coolify, Docker Compose, backups)](features/E0-foundations.md#f06-infra-coolify-docker-compose-backups) | M0 | M1 | 17 | 51 | F0.1 |
| F0.7 | [CI/CD & releases (web, stores, desktop)](features/E0-foundations.md#f07-cicd--releases-web-stores-desktop) | M0 | M1 · M7 | 34 | 70 | F0.1, F0.6 |
| F0.8 | [Observability & cost tracking](features/E0-foundations.md#f08-observability--cost-tracking) | M0 | M1 · M2 | 23 | 53 | F0.1, F0.6 |
| F0.9 | [Settings & AI model configuration UI](features/E0-foundations.md#f09-settings--ai-model-configuration-ui) | M1 | M0 · M2 | 22 | 52 | F0.2, F0.3, F0.4, F0.5, F0.8 |
| F0.10 | [Data export/import & account deletion](features/E0-foundations.md#f010-data-exportimport--account-deletion) | M1 | M3 · M7 | 21 | 59 | F0.4, F0.5, F0.6, F0.9 |

### E1 Capture — [E1-capture.md](features/E1-capture.md)

| ID | Feature | First usable | Other task milestones | Tasks | Size (pts) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F1.1 | [In-app voice recording (push-to-talk, hands-free)](features/E1-capture.md#f11-in-app-voice-recording-push-to-talk-hands-free) | M1 | M2 | 14 | 36 | F0.2, F0.3, F0.5, F1.2, F2.1 |
| F1.2 | [Offline capture queue](features/E1-capture.md#f12-offline-capture-queue) | M1 | — | 14 | 38 | F0.4, F0.5, F0.6, F0.8, F2.1 |
| F1.3 | [Text & quick capture](features/E1-capture.md#f13-text--quick-capture) | M1 | M2 | 12 | 22 | F0.2, F0.3, F0.5, F1.2, F2.2, F2.3, F4.2, F4.4 |
| F1.4 | [Home/lock-screen widgets (iOS, Android)](features/E1-capture.md#f14-homelock-screen-widgets-ios-android) | M1 (lite) | M4 · M5 | 16 | 42 | F0.4, F0.7, F1.1, F1.2, F1.3 |
| F1.5 | [Watch capture (Apple Watch, Wear OS)](features/E1-capture.md#f15-watch-capture-apple-watch-wear-os) | M5 | — | 11 | 37 | F0.4, F1.1, F1.2, F2.1 |
| F1.6 | [Share sheet / share intent](features/E1-capture.md#f16-share-sheet--share-intent) | M5 | M1 · M2 | 14 | 36 | F0.4, F1.2, F1.3, F1.5, F2.1, F2.3 |
| F1.7 | [Email-in capture](features/E1-capture.md#f17-email-in-capture) | M5 | — | 8 | 22 | F0.4, F0.6, F1.2, F1.6, F2.2, F2.3, F4.3 |
| F1.8 | [Desktop global hotkey & tray (Tauri)](features/E1-capture.md#f18-desktop-global-hotkey--tray-tauri) | M5 | — | 8 | 18 | F0.2, F0.4, F0.7, F1.1, F1.2, F1.3 |
| F1.9 | [Car mode (hands-free, voice-only)](features/E1-capture.md#f19-car-mode-hands-free-voice-only) | M2 (lite) | M4 · M5 | 12 | 26 | F1.1, F1.2, F2.1, F3.1, F3.3, F3.4, F4.3 |

### E2 Understanding — [E2-understanding.md](features/E2-understanding.md)

| ID | Feature | First usable | Other task milestones | Tasks | Size (pts) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F2.1 | [Egyptian-Arabic speech-to-text (code-switching, Franco)](features/E2-understanding.md#f21-egyptian-arabic-speech-to-text-code-switching-franco) | M1 | M0 · M2 | 30 | 66 | F0.5, F0.6, F0.8, F0.9, F1.1, F1.2 |
| F2.2 | [Transcript cleanup & normalization](features/E2-understanding.md#f22-transcript-cleanup--normalization) | M1 | — | 12 | 24 | F0.3, F1.3, F2.1 |
| F2.3 | [Structured extraction (type, workspace, project, goal, priority, deadline, tags, people)](features/E2-understanding.md#f23-structured-extraction-type-workspace-project-goal-priority-deadline-tags-people) | M1 | M0 · M2 · M3 | 24 | 52 | F0.5, F2.2, F2.4, F2.6, F2.9, F4.1, F4.2, F4.4 |
| F2.4 | [Egyptian date/time expression resolution](features/E2-understanding.md#f24-egyptian-datetime-expression-resolution) | M1 | — | 17 | 31 | F0.3, F2.2, F5.6 |
| F2.5 | [Multi-item splitting (one recording → many items)](features/E2-understanding.md#f25-multi-item-splitting-one-recording--many-items) | M1 | M2 | 11 | 25 | F0.5, F2.3, F2.6, F3.5 |
| F2.6 | [Context auto-routing (entity memory per workspace)](features/E2-understanding.md#f26-context-auto-routing-entity-memory-per-workspace) | M1 | M2 · M4 | 16 | 28 | F2.3, F3.5, F4.1, F4.2, F4.4 |
| F2.7 | [Explain-why & one-tap undo](features/E2-understanding.md#f27-explain-why--one-tap-undo) | M1 | M5 | 13 | 27 | F0.5, F2.3, F2.4, F2.6, F3.4, F4.3 |
| F2.8 | [Learn from corrections](features/E2-understanding.md#f28-learn-from-corrections) | M1 | M2 | 14 | 26 | F0.5, F0.8, F2.3, F2.6, F2.7 |
| F2.9 | [Confidence levels & confirmation policy](features/E2-understanding.md#f29-confidence-levels--confirmation-policy) | M1 | M2 | 15 | 37 | F0.5, F0.9, F2.3, F2.4, F2.5, F2.6 |

### E3 Agent — [E3-agent.md](features/E3-agent.md)

| ID | Feature | First usable | Other task milestones | Tasks | Size (pts) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F3.1 | [Conversational agent (text + voice, streaming)](features/E3-agent.md#f31-conversational-agent-text--voice-streaming) | M2 | M5 | 27 | 61 | F0.4, F0.5, F0.8, F2.1, F2.6, F3.2, F3.3, F3.4, F4.1 |
| F3.2 | [Tool layer (CRUD, sort, search, bulk edit, plan)](features/E3-agent.md#f32-tool-layer-crud-sort-search-bulk-edit-plan) | M2 | — | 19 | 37 | F0.4, F0.5, F2.4, F3.4, F3.5, F4.2, F4.3, F4.4, F5.1 |
| F3.3 | [Spoken replies (TTS, Egyptian voice)](features/E3-agent.md#f33-spoken-replies-tts-egyptian-voice) | M2 | M3 | 15 | 25 | F3.1, F5.2 |
| F3.4 | [Action confirmation & audit/undo log](features/E3-agent.md#f34-action-confirmation--auditundo-log) | M1 | M0 · M2 · M4 | 19 | 47 | F0.5, F2.7, F4.3 |
| F3.5 | [Second-brain Q&A (semantic search over everything)](features/E3-agent.md#f35-second-brain-qa-semantic-search-over-everything) | M1 | M2 | 23 | 49 | F0.5, F2.1, F2.3 |
| F3.6 | [People memory ("what did I promise Hassan?")](features/E3-agent.md#f36-people-memory-what-did-i-promise-hassan) | M2 | M3 | 16 | 34 | F2.3, F2.6, F3.1, F3.2, F3.7, F4.4, F4.6 |
| F3.7 | [Proactive nudges framework (rate-limited, user-controlled)](features/E3-agent.md#f37-proactive-nudges-framework-rate-limited-user-controlled) | M2 | M4 | 17 | 39 | F0.9, F4.3, F5.6 |

### E4 Organization — [E4-organization.md](features/E4-organization.md)

| ID | Feature | First usable | Other task milestones | Tasks | Size (pts) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F4.1 | [Workspaces (businesses) & switcher](features/E4-organization.md#f41-workspaces-businesses--switcher) | M1 | M2 | 12 | 24 | F0.2, F0.3, F0.4, F0.5, F1.1, F2.6 |
| F4.2 | [Projects, groups, tags, priorities, statuses](features/E4-organization.md#f42-projects-groups-tags-priorities-statuses) | M1 | M2 | 21 | 47 | F0.5, F2.3, F2.6, F4.1 |
| F4.3 | [Deadlines, reminders & notifications](features/E4-organization.md#f43-deadlines-reminders--notifications) | M1 | M2 · M4 · M5 | 22 | 52 | F0.5, F0.6, F2.4, F4.2, F5.6 |
| F4.4 | [People directory](features/E4-organization.md#f44-people-directory) | M1 | M2 · M3 | 16 | 32 | F0.5, F2.6, F2.9, F4.1, F4.2 |
| F4.5 | [Views: list, board, calendar, timeline; sorting & filters](features/E4-organization.md#f45-views-list-board-calendar-timeline-sorting--filters) | M1 | M2 · M3 | 17 | 61 | F0.2, F0.3, F4.1, F4.2, F4.3, F5.6 |
| F4.6 | [Calendar integration (read/write external calendars)](features/E4-organization.md#f46-calendar-integration-readwrite-external-calendars) | M2 | M1 · M3 · M7 | 18 | 58 | F0.4, F0.6, F3.2, F3.4, F4.2, F4.5, F5.1 |
| F4.7 | [App shell & navigation (tabs, route map, unified Inbox, Today, first run)](features/E4-organization.md#f47-app-shell--navigation) | M1 | M2 | 18 | 42 | F0.2, F0.3, F1.1, F4.1, F4.5 |

### E5 Daily — [E5-daily.md](features/E5-daily.md)

| ID | Feature | First usable | Other task milestones | Tasks | Size (pts) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F5.1 | [Daily plan generation](features/E5-daily.md#f51-daily-plan-generation) | M2 | — | 18 | 46 | F0.9, F3.2, F4.2, F4.3, F4.5, F4.6, F5.5, F5.6 |
| F5.2 | [Voice morning brief (audio, ~2 min)](features/E5-daily.md#f52-voice-morning-brief-audio-2-min) | M2 | M3 · M5 | 17 | 31 | F3.1, F3.3, F4.3, F5.1, F5.4 |
| F5.3 | [Close-the-day ritual](features/E5-daily.md#f53-close-the-day-ritual) | M2 | M1 · M5 | 14 | 28 | F2.1, F2.4, F3.7, F4.3, F5.1, F5.4 |
| F5.4 | [Postponement police](features/E5-daily.md#f54-postponement-police) | M2 | — | 11 | 19 | F3.1, F3.7, F4.3, F4.5, F5.1, F5.3, F5.7 |
| F5.5 | [Energy-aware scheduling](features/E5-daily.md#f55-energy-aware-scheduling) | M2 | M3 | 9 | 17 | F0.9, F2.3, F5.1, F5.7 |
| F5.6 | [Prayer-time anchors](features/E5-daily.md#f56-prayer-time-anchors) | M1 | M2 | 11 | 17 | F2.4, F4.3, F4.5 |
| F5.7 | [Focus mode](features/E5-daily.md#f57-focus-mode) | M2 | M5 | 12 | 22 | F1.1, F3.2, F4.2, F4.3, F5.6 |

### E6 Week & month — [E6-week-month.md](features/E6-week-month.md)

| ID | Feature | First usable | Other task milestones | Tasks | Size (pts) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F6.1 | [Weekly review conversation](features/E6-week-month.md#f61-weekly-review-conversation) | M3 | M4 | 23 | 63 | F0.3, F0.5, F0.8, F3.1, F3.2, F3.3, F3.4, F3.7, F4.1, F4.2, F4.6, F5.1, F5.2, F5.3, F5.4, F5.6, F6.2, F6.3, F6.5, F7.1, F7.4 |
| F6.2 | [Capacity budget per workspace (plan vs actual)](features/E6-week-month.md#f62-capacity-budget-per-workspace-plan-vs-actual) | M3 | — | 16 | 28 | F0.5, F3.2, F3.7, F4.1, F4.6, F5.1, F5.6, F6.5, F8.1 |
| F6.3 | [Theme days](features/E6-week-month.md#f63-theme-days) | M3 | — | 12 | 18 | F2.4, F3.2, F4.1, F4.5, F4.6, F5.1, F5.6, F6.1 |
| F6.4 | [Monthly letter (recap & patterns)](features/E6-week-month.md#f64-monthly-letter-recap--patterns) | M6 | — | 19 | 33 | F0.10, F0.8, F1.1, F3.3, F3.7, F5.4, F6.1, F6.2, F6.5, F7.1, F7.3, F7.4, F8.3 |
| F6.5 | [Time tracking (lightweight, inferred + manual)](features/E6-week-month.md#f65-time-tracking-lightweight-inferred--manual) | M3 | M5 | 21 | 39 | F0.10, F0.5, F2.4, F3.2, F3.7, F4.6, F5.1, F5.3, F5.7, F7.1 |

### E7 Long term — [E7-long-term.md](features/E7-long-term.md)

| ID | Feature | First usable | Other task milestones | Tasks | Size (pts) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F7.1 | [Goal Tree](features/E7-long-term.md#f71-goal-tree) | M3 | — | 18 | 42 | F0.3, F0.5, F2.3, F3.1, F3.2, F3.4, F4.1, F4.2 |
| F7.2 | [Seasons (12-week) & Ramadan mode](features/E7-long-term.md#f72-seasons-12-week--ramadan-mode) | M6 (Ramadan lite M1, D-040) | M1 · M2 · M3 | 27 | 63 | F0.3, F1.4, F2.4, F3.7, F5.1, F5.2, F5.3, F5.5, F5.6, F6.1, F6.2, F7.1, F7.3 |
| F7.3 | [Goal → milestones → habits breakdown & habit tracking](features/E7-long-term.md#f73-goal--milestones--habits-breakdown--habit-tracking) | M3 | M6 | 23 | 53 | F2.3, F3.2, F3.7, F4.3, F5.1, F5.6, F6.2, F6.3, F7.1 |
| F7.4 | [Orphan-task detector & starving-goal alerts](features/E7-long-term.md#f74-orphan-task-detector--starving-goal-alerts) | M3 | — | 15 | 31 | F3.5, F3.7, F4.5, F6.1, F6.5, F7.1, F7.3, F8.1, F8.2 |
| F7.5 | [Voice letter to future self](features/E7-long-term.md#f75-voice-letter-to-future-self) | M6 | — | 14 | 28 | F0.10, F0.6, F1.1, F1.2, F2.1, F2.4, F3.5, F3.7, F7.1, F7.2 |
| F7.6 | [Dawwen Wrapped (yearly recap)](features/E7-long-term.md#f76-dawwen-wrapped-yearly-recap) | M6 | — | 20 | 50 | F0.10, F0.8, F3.3, F5.4, F6.4, F6.5, F7.1, F7.2, F7.3, F7.5, F8.3, F8.4 |

### E8 Multi-business — [E8-multi-business.md](features/E8-multi-business.md)

| ID | Feature | First usable | Other task milestones | Tasks | Size (pts) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F8.1 | [Portfolio view (all businesses)](features/E8-multi-business.md#f81-portfolio-view-all-businesses) | M3 | M5 | 12 | 26 | F0.2, F0.3, F0.5, F3.2, F4.1, F4.2, F4.5, F6.2, F6.5, F7.1, F8.2, F8.5 |
| F8.2 | [Cross-business conflict detector](features/E8-multi-business.md#f82-cross-business-conflict-detector) | M3 | M4 · M5 · M6 | 17 | 37 | F3.7, F4.1, F4.3, F4.5, F4.6, F5.1, F5.6, F6.2, F6.3, F7.4, F8.1 |
| F8.3 | [Delegation & waiting-for tracking](features/E8-multi-business.md#f83-delegation--waiting-for-tracking) | M4 | M5 | 14 | 36 | F2.3, F2.4, F3.2, F3.4, F3.6, F3.7, F4.3, F4.4, F6.1, F9.4, F9.5 |
| F8.4 | [Meeting mode (record → decisions, action items per person)](features/E8-multi-business.md#f84-meeting-mode-record--decisions-action-items-per-person) | M4 | M3 · M5 | 22 | 62 | F1.1, F1.2, F2.1, F2.2, F2.4, F2.6, F2.9, F3.5, F4.4, F4.6, F8.3, F9.5 |
| F8.5 | [Business health pulse](features/E8-multi-business.md#f85-business-health-pulse) | M3 | M4 · M5 · M7 | 13 | 25 | F0.8, F3.1, F5.4, F6.1, F6.2, F6.5, F7.1, F8.1, F8.2 |

### E9 WhatsApp — [E9-whatsapp.md](features/E9-whatsapp.md)

| ID | Feature | First usable | Other task milestones | Tasks | Size (pts) | Hard deps (same or earlier milestone) |
|---|---|---|---|---|---|---|
| F9.1 | [Adapter interface](features/E9-whatsapp.md#f91-adapter-interface) | M4 | M3 | 13 | 29 | F0.4, F0.6, F0.9, F4.4 |
| F9.2 | [Official Cloud API adapter](features/E9-whatsapp.md#f92-official-cloud-api-adapter) | M4 | M3 | 15 | 25 | F0.4, F0.6, F0.8, F9.1 |
| F9.3 | [Unofficial bridge adapter (opt-in)](features/E9-whatsapp.md#f93-unofficial-bridge-adapter-opt-in) | M4 | M3 | 13 | 25 | F0.6, F8.3, F9.1 |
| F9.4 | [Inbound capture (forwarded voice notes, text, media)](features/E9-whatsapp.md#f94-inbound-capture-forwarded-voice-notes-text-media) | M4 | — | 14 | 30 | F1.2, F2.1, F2.9, F3.4, F4.4, F9.1, F9.2, F9.3 |
| F9.5 | [Outbound delegation & follow-ups (templates)](features/E9-whatsapp.md#f95-outbound-delegation--follow-ups-templates) | M4 | M3 · M6 | 16 | 26 | F0.8, F3.4, F3.7, F4.4, F5.6, F8.2, F8.3, F8.4, F9.1, F9.2, F9.3 |
| F9.6 | [Talk to the agent over WhatsApp](features/E9-whatsapp.md#f96-talk-to-the-agent-over-whatsapp) | M4 | — | 13 | 23 | F0.8, F3.1, F3.2, F3.3, F3.4, F3.5, F9.1, F9.2, F9.3, F9.4 |

## Dependency overview

### Epic level

```mermaid
flowchart LR
  E0[E0 Foundations<br/>M0] --> E1[E1 Capture<br/>M1 · M5]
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

Reading: E0 is the only root. E1 (in-app capture + capture shortcuts) and E2 (understanding) form one loop inside
M1: capture and a plain Inbox come first (M1 checkpoint (a)), filing quality follows and is the M1 hard gate.
E3 needs E2's pipeline and E4's containers. E5 needs the agent's tool layer and the calendar busy model. E6/E7/E8
plan on top of E5. E8 and E9 are mutually dependent (delegation sends through WhatsApp, WhatsApp captures feed
delegation) and therefore ship together in M4. The cheap out-of-app capture paths are early (D-067; F1.4 lite in
M1: quick actions, launcher shortcut, Android Quick Settings tile (`T1.4-07`), iOS App Shortcut / Siri, Google Assistant
shortcut (`T1.4-16`), autostart deep link, lock-screen recording that lands in the Inbox; F1.9 lite in M2: in-app car screen, auto-stop, bundled spoken
confirmation, D-066). The native-extension surfaces of E1 (widgets, watch, share, email, desktop hotkey) stay in M5
because they need Swift/Kotlin/Rust work and reuse the queue, pipeline, agent and TTS; CarPlay/Android Auto come
only after a spike shows a realistic approval path (D-066).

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

The longest task chains per milestone (computed from the task tables; sizes S=1, M=3, L=7 points) are in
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
| F2.4 Dates (M1) | F7.2 full mode | M6 | Ramadan/Eid dates computed and owner-confirmed through the Ramadan-lite slice in M1 (`T7.2-03`, `T7.2-07`; D-040, C-5); season-aware phrases with full mode. |
| F2.9 Confidence (M1) | F3.7 | M2 | Review queue visible in Inbox; no review nudge until M2. |
| F2.3 Extraction (M1 checkpoint (a)) | F2.4, F2.6, F2.9 (full), F4.4 | later M1 checkpoints | Until those land, every item is filed into the Inbox (status `inbox`, "always ask" policy); the owner assigns the workspace by hand; no people resolution, no date resolution beyond the raw phrase. |
| F2.3 `kind_hint` (M1, `T2.3-14`) | F6.5, F7.3 habits | M3, M6 | Time-log and habit check-in captures are filed as notes tagged `kind_hint`; `T6.5-20` (M3) offers a one-time conversion of past time logs; the habits backfill is for the E7 owner to add with F7.3 habits (M6). |
| F1.4 lite (M1) | F5.1 | M2 | Shortcuts only open recording; no "today" data outside the app until widgets (M5). |
| F4.7 App shell (M1) | F3.1, F5.1, F5.2 | M2 | Inbox segments appear as their features land inside M1 (Processing + Unfiled at checkpoint (a); Needs review + Notifications mounted by `T4.7-09` in M1); Agent destination and brief/plan cards on Today from M2 (`T4.7-08`). Every later destination and Today card registers through the route map and `registerTodayCard`. |
| F4.7 First run (M1) | F5.5, F5.2, F5.3, F6.1 | M2, M2, M2, M3 | M1 steps: name, language/numerals and form of address, workspaces, mic + a transcript-only test capture that files nothing (checkpoint (a)); city, work week (all seven days are workdays by default, 09:00–21:00 from M2, D-097), the optional address-gender choice (D-101), religious-features choice (D-038), key people and notification priming (`T4.7-12`). Energy preset, brief/close times in M2; weekly review slot (default Friday, D-039) in M3. Existing users get each new step on the "كمّل الإعداد" card, never a forced re-run. |
| F1.9 lite (M2) | F3.1 agent turn, CarPlay/Android Auto | M2 / M5 | Lite is capture-only with a spoken confirmation; "ask Dawwen" and car platforms in M5. |
| F3.4 Undo log (M1) | F3.1, F3.2, F9.6 | M2, M2, M4 | M1 = undo engine + server route for pipeline actions; agent confirmations M2, WhatsApp M4. |
| F3.5 Search (M1) | F8.4 | M4 | Meeting summaries indexed when F8.4 lands. |
| F3.1 Agent (M2) | F1.8 | M5 | Desktop agent window via hotkey arrives with F1.8 (C-1). |
| F3.3 TTS (M2) | F1.9 | M2 lite / M5 | Car mode is a consumer, not a prerequisite; lite uses bundled phrases. |
| F3.6 People memory (M2) | F8.3, F9.4 | M4 | Promises from items only; delegations/WhatsApp history in M4. |
| F3.7 Nudges (M2) | F7.2 full mode | M6 | Ramadan quiet windows from the Ramadan-lite profile (M1, D-040); full Ramadan profile M6. |
| F4.1 Workspaces (M1) | F3.1, F3.2 | M2 | Tap/keyboard switch in M1; voice switch M2. |
| F4.2 Projects… (M1) | F3.2, F7.1 | M2, M3 | Agent tools M2; goal display M3. |
| F4.3 Reminders (M1) | F3.7, F9.5, F1.8 | M2, M4, M5 | Push + local in M1; web push M2; WhatsApp M4; desktop M5. |
| F4.4 People (M1) | F3.6, F8.3, F9.4 | M2, M4, M4 | Directory + aliases first. |
| F4.5 Views (M1) | F3.2, F4.6, F5.1, F7.2 | M2–M6 | List + filters M1; calendar/board M2; timeline M3. |
| F5.1 Daily plan (M2) | F6.2, F6.3, F7.1, F7.3, F7.2, F8.3 | M3–M6 | Plans without capacity shares, theme days, goals, habits, waiting-for; Ramadan lite (shifted hours; lighter plans via `T7.2-26`, M2, only if F5.1 is live in the build, D-040) before ~28 Jan 2028, full Ramadan profile M6. |
| F5.2 Brief (M2) | F1.4, F1.5, F1.9, F7.2, F8.2, F8.3 | M3–M6 | In-app playback only; no conflicts/waiting-for sections until M3/M4. |
| F5.3 Close day (M2) | F6.5, F8.3 | M3, M4 | No time summary / waiting-for until then. |
| F5.4 Postponement (M2) | F6.1, F8.3 | M3, M4 | "Delegate" option hands off to a plain item until F8.3. |
| F5.5 Energy (M2) | F6.1, F6.5, F7.2 | M3–M6 | Manual energy profile; learned suggestions M3. |
| F5.6 Prayer (M1) | F3.7, F5.1, F7.2, F7.3 | M2–M6 | M1 = computation + anchors only. |
| F5.7 Focus (M2) | F1.5, F1.8, F6.5, F7.3 | M3–M5 | In-app focus only. |
| F6.2 Capacity (M3) | F7.2 | M6 | `calendar_overrides` table lands in M1 (`T7.2-01`, Ramadan lite slice); capacity reads it from M3; Ramadan factor M6. |
| F6.1 Weekly review (M3) | F8.3 | M4 | Waiting-for step added M4 (T6.1-15). |
| F6.5 Time tracking (M3) | F1.4, F1.5, F1.8 | M5 | In-app timers; tray/widget/watch timers M5. |
| F7.1 Goal Tree (M3) | F7.2 | M6 | `calendar_overrides` and the days-off resolver land in M1 (`T7.2-01`, `T7.2-02`); season CRUD in M3 (`T7.2-12`). |
| F7.3 Breakdown (M3) | F1.4, F1.5, F7.2, F9.6 | M4–M6 | Habits and habit check-ins M6. |
| F8.1 Portfolio (M3) | F8.3 | M4 | Waiting-for tiles empty until M4. |
| F8.2 Conflicts (M3) | F7.2, F8.3, F9.5 | M4–M6 | Renegotiate-by-WhatsApp action M4. |
| F8.5 Pulse (M3) | F8.3 | M4 | Delegation metrics populate in M4. |
| F9.5 Outbound (M4) | F7.2 | M6 | Ramadan send windows from prayer anchors only. |

### Consistency findings

Mechanical check of the spec task rows, re-run on 2026-12-18 after the owner's decisions (every `T…` id in
"Depends on" resolved; level of a dependency must be ≤ the task's level; a task depending on a whole feature must
not precede that feature's first task level; cycle detection; size in `S`/`M`/`L`). **Levels are `M0 < M1 < … <
M7`**; `M1a` is retired (D-013) and read as `M1`. `tools/build_progress.py --check` (D-071) already resolves ids and
dependencies over `features/E*.md`; `plan-lint` (`T0.1-11`) extends it. These are fixes for the epic owners; this
file cannot edit the specs. Status is as of this re-run; epic owners were editing in the same pass.

| ID | Finding | Fix (owner of the epic file applies) | Status |
|---|---|---|---|
| C-1 | Tasks before M5 depended on **F1.8** (desktop tray/hotkey, M5). | Tray/hotkey parts split into M5 tasks (`T3.1-18`, `T8.1-11`, `T8.2-16`, `T8.3-14`; E6 `T6.1-12` no longer depends on F1.8). | Applied |
| C-2 | `T9.1-04` (fake WhatsApp adapter, M3) depended on `T9.1-01` (M4). | `T9.1-01` moved to M3. | Applied |
| C-3 | `T5.1-03` (capacity, M2) depended on `T4.6-08` (calendar busy model). | `T5.1-03` now depends on the `calendar.busy()` interface task `T5.1-17`; F4.6 runs in parallel. | Applied |
| C-4 | Week start: E8 defined "this week" as the Sunday-started week. | E8 uses `core/time/period.ts` and `week_start`; default **Saturday (D-036)**. | Applied |
| C-5 | Hijri computation was built twice (`T2.4-05`, M1 and `T7.2-03`, M6). | `T2.4-05` builds `core/calendar/hijri.ts` once (M1); `T7.2-03` extends it in M1 for Ramadan lite. | Applied |
| C-7 | SPIKE-13 missing from `T0.4-03`'s dependencies. | Added. | Applied |
| C-8 | Production magic links need an email transport at M0 exit. | Resend (D-020) for production mail; local mail catcher in dev/CI. | Applied in E0 |
| C-9 | The cycle-1 re-baseline's 33 task moves. | **Withdrawn**: the re-baseline was rejected (D-013) and the spec milestones stand. The four moves that decisions or fixes still require are applied in the specs: `T1.4-02` → M1 (D-067), `T1.9-01…03` → M2 (D-066), `T3.5-14` → M2 (C-13), `T9.1-01` → M3 (C-2). D-095 confirms that the early capture pulls (F1.4 lite in M1, F1.9 lite in M2) stay; only the deferrals were undone. | Applied |
| C-10 | Proposed tasks not yet in the specs. | All are now in the specs: `T0.1-11`, `T0.5-16`, `T0.10-10`, `T0.10-11` (E0); `T1.4-12…14`, `T1.9-11` (E1); `T2.3-14` (E2); `T4.7-01…16` (E4); `T6.5-20` (E6). | Applied |
| C-11 | `M1a` dependency closure. | Superseded: `M1a` is retired (D-013); no task row is tagged `M1a` any more (the remaining mentions in E4's F4.7 Milestone line and 03-ai `T2.3-91` only say it is retired). `plan-lint` still reads `M1a` as `M1`. | Applied |
| C-12 | `T0.5-11` must stay in M1 (`T2.7-07` depends on it). | Spec says M1. | Applied |
| C-13 | Two palette tasks (`T3.5-14`, `T4.7-05`). | `T4.7-05` retired; `T3.5-14` is the single owner at M2. | Applied |
| C-14 | Acceptance criteria without a milestone tag. By a whole-AC-block scan on 2026-12-18, **about 390 of 653 ACs carry no `(M#)` tag**: E0 81/91, E1 59/70, E2 69/73, E3 62/63, E4 64/79, E5 55/56 (a second scan variant counted 387, within ±3; `plan-lint` is authoritative). E6–E9 are fully tagged (the earlier text wrongly listed E8 and E9 as untagged). `ac-coverage` (`T0.7-14`, M0) fails on an untagged AC, so M0 cannot exit, and mixed ACs inside M0/M1 features (F0.7 AC 5 is the M1 updater next to M0 ACs; F0.4 and F0.5 mix M0 and M1; F4.5 AC 2–7; F4.6's M3 ACs) cannot be excluded as later increments. | Every epic owner appends `(M0)`…`(M7)` to **every** AC, **E0 first**, splitting mixed ACs with the milestone column of the task table (06-quality §1.6 gives F4.5 as the worked example). An untagged AC fails `ac-coverage` and `plan-lint` (`T0.1-11` adds the rule, E0 owner). **The E0 pass is merged before the first E0 feature PR**, because `ac-coverage` runs from M0; E1–E5 before their own first feature PR. Gated by 05-roadmap M0 exit 10. | **Done 2026-12-19** (`T0.1-13`…`T0.1-18`): every AC of E0–E9 has one tag; `plan-lint` fails on a new untagged AC |
| C-15 | Naming: F2.9's surface was called "Review inbox" in E2 and E4. The glossary allows one Inbox only. | E2, E4 now say **Inbox › Needs review** (محتاج مراجعة); the one remaining "Review inbox" in E4 is the quoted old name in a mapping sentence. | Applied |
| C-16 | First-run ownership for energy preset, weekly-review row and the religious-features choice. | Owner is **F4.7 First run** (`T4.7-10…13`); the religious-features choice is F4.7 step 5 (D-038), the weekly-review default Friday (D-039). | Applied in E5; E6 to verify `T6.1-06` |
| C-17 | Entry points must cite the F4.7 route map. | Each spec's entry-point sentence cites its row in [§ Route map](#route-map). | Open (verify E3, E7, E8) |
| C-18 | Meeting slice size and gating: E8 `T8.4-13` built "≥ 15 meetings" in M4; 03-ai §6.2/§6.4 size it 10 at M4 (**report-only**) → 15 at M5 (bound-based). | One rule: 03-ai's. 05-roadmap M4 exit 4 and 06-quality §3.1 rule 3 say report-only at M4 (no point-estimate exception). E8 `T8.4-13` is the 10-meeting M4 slice, report-only CI job; `T8.4-19` (M5) adds +5 meetings and the bound-based gate; F8.4 AC7 is tagged per milestone. | Applied |
| C-19 | `T0.5-16` meant two things (desktop SQLCipher vs settings schemas). | `T0.5-16` = desktop SQLCipher, `T0.5-17` = schema registry merge (E0); E6/E7 repointed. | Applied |
| C-20 | Ramadan lite (D-040) had no schedule. | E7 tags the lite slice (`T7.2-01`…`-05`, `-07`, `-21…-25`; includes `T7.2-02` days off and `T7.2-21` holiday list) **M1**, with the date as the binding constraint (live on both phones by 2027-12-29, verify); `T7.2-26` (lighter plans) is **M2** and belongs to the slice only if the **2027-11-15 readiness review** finds F5.1 in the live build; `T7.2-23` covers anchors/windows only. 05-roadmap [§ Ramadan lite](05-roadmap.md#ramadan-lite-d-040) re-assigns it at each forecast. | Applied in E7; 05 aligned |
| C-21 | Answered open-question ids (`O-…`) still appear in the specs, 02 and 03. D-075…D-096 answered the last ones (mapping in [§ Open owner decisions](#open-owner-decisions)). | Each spec replaces the id by its D-id and the decided behavior (per the "Replaces" column of [00-decisions.md](00-decisions.md)), or keeps it only as "O-… → D-…". `plan-lint` fails on any other citation. | Open (every spec owner; in progress in this pass) |
| C-22 | D-009 replaced "plain VPS + Docker Compose + Caddy" with **Coolify**. | E0: F0.6 retitled; Ansible task `T0.6-01` retired; `T0.6-13` is now a host audit of the existing Coolify server; well-known files served by the `web` container behind the Coolify proxy. | Applied in E0 |
| C-23 | `T2.3-01` (context-pack builder, M1) depended on `T3.4-92` (03-ai untrusted-text rule, M2), so M1 would ship extraction of forwarded/external text without the 03-ai §7.3 rule 6 protection that 06-quality §10.2 #8 requires. | **Fix applied in 03-ai:** `T3.4-93` (M1, depends only on `T0.9-92`) takes the extraction part (delimiting library, provenance-aware slots for `extract.items`, output validators, stored-injection extraction eval cases); `T3.4-92` keeps the brief/nudge part in M2. E2 prose points `T2.3-01` at `T3.4-93`; the Depends-on cell of `T2.3-01` lists `T3.4-93`, not `T3.4-92` (checked 2026-12-18). 05-roadmap M1 scope lists `T3.4-93`. | Applied |
| C-24 | `T4.5-02` (list view with short-swipe Postpone, M1) and `T4.5-16` (M1 postpone picker) depend on `T5.3-01` (`postponeItem`, E5), still tagged **M2**; F4.5 AC 8–11 need the F5.4 predicate and `item_postponements`. | **Fix applied:** E5 moved `T5.3-01` to **M1** (checked 2026-12-18) (S; depends only on `T4.2-02`, M1). In M1 it implements the plan-independent F5.4 predicate clauses — a locked `scheduled_for` moved later, or a due date pushed later — which are exact while no plans exist, inserts `item_postponements` rows (`source='ui'`), never writes `postponed_count` (server cache, 02 §2.4), and skips holidays once `T7.2-02` exists. `T5.4-01` (M2) adds the committed-plan clause and the commit-mode matrix. F4.5 AC 8–11 stay `(M1)`. 05-roadmap M1 scope lists it. | Applied |
| C-25 | D-013 puts desktop shells in **M0**, but E0 placed the unsigned desktop build pipeline (`T0.7-10`) and the desktop smoke harness (`T0.7-21`) in M1. | E0: `T0.7-26` (unsigned build-and-publish with checksums) and `T0.7-21` (harness) are **M0**; `T0.7-10` keeps the updater and channels in M1. Signing stays `T0.7-20` (M7, D-016); if unsigned macOS updates lose keychain or microphone grants, the answer is a stable self-signed identity on the owner's Macs (D-093). | Applied |
| C-26 | Dependency cycle: `T3.1-10` (E3, entry points) depended on `T4.7-08` (E4, دوّن tab registration), and `T4.7-08` on `T3.1-10`. | One direction only: `T4.7-08` depends on `T3.1-10`; `T3.1-10` no longer lists `T4.7-08`. | Applied |
| C-27 | Many "Depends on" cells name features instead of tasks (e.g. `T1.4-15` F5.2; `T1.9-04`/`-07` F3.3/F3.1/F3.4; `T2.1-01` F0.5, F0.6; `T2.3-01` F4.1, F4.4; `T2.8-06` F0.8; `T4.5-11` F3.2; `T4.6-10` F3.4; `T7.2-05` F4.3; `T7.2-23` F4.3, F5.6). `plan-lint` cannot check milestone closure on such edges, which is how C-23/C-24 hid. **Verified count (2026-12-18 parse, retired rows excluded): 215 task rows / 246 bare F-id occurrences**; rows by milestone: M0 0 · M1 38 · M2 45 · M3 61 · M4 32 · M5 11 · M6 27 · M7 1. | Each epic owner replaces the feature id with the providing task id (e.g. F3.2 → the `T3.2-…` task that adds the tool; F4.3 → the `T4.3-…` task that provides the reminder API). Where a feature-level edge is intended, it is written `soft: F4.1`, which `plan-lint` ignores on purpose and lists in its report. `T0.1-11` fails on a bare F-id in rows tagged M0 or M1 (M0 exit 10) and warns on later rows, which must reach zero before their milestone's entry. | M1 rows **done 2026-12-19** and enforced by `plan-lint`; M2–M7 rows open (listed as warnings, zero before the entry of their milestone) |
| C-28 | `tools/build_progress.py --check` counted the ~~retired~~ rows, so `progress.html` percentages differed from the plan totals `plan-lint` must reproduce. | The tool skips struck-through rows in counts and shows them as a separate "retired" number (D-071 tracker; E0 owner via `T0.1-11`). The totals above come from the same parser (retired rows excluded). | **Done** (`plan_lint.py` generates the totals; retired rows excluded) |
| C-29 | The FAB long-press was defined twice: E1 F1.1 hold ≥ 250 ms = push-to-talk; E4 `T4.7-02` long-press = capture menu. | **D-075:** hold = push-to-talk (release saves); text, meeting and car-mode entries live in a secondary button next to the record button. E1 `T1.1-04` already builds the chevron; E4 `T4.7-02` drops the long-press menu. | Applied (D-075); E4 to verify `T4.7-02` wording |
| C-30 | **Schema-proposal markers** (02 §2.14.4): the M0 exit needs zero *Proposed* markers in 02, 03-ai and every epic. 02 reports none open after round 2 (the probe credential `devices.scope='probe'` with its allow-list and `security_events` kinds, `imported_history`, the ops budget scope are merged into 02). A grep of the files for schema-style markers (`proposed route`, `*Proposed*`, `(proposed → 02`) on 2026-12-18 finds: E0 6, E1 3, E4 4, E5 1, 02-architecture 4 (mentions in its merge list; verify they are not open markers), and 0 in E2, E3, E6, E7, E8, E9 and 03-ai (down from E0 9, E1 6, E4 3, E9 3, 03-ai 2, E5 1, E6 1, E8 1). `GET /v1/ai/models` (`T0.9-06`) and `local_drafts` (`T1.3-06`) are in 02's merge list (§2.14.3), so their epic markers can cite it. | Each epic owner replaces its markers by the 02 section link (or retires the item). `plan-lint` counts markers and must report 0 at M0 exit (05-roadmap M0 exit 9). | Open; `plan-lint` lists the markers as warnings and fails on them once `SCHEMA_FROZEN` is set (`T0.5-17`, `T0.5-19`) |
| C-31 | **Depends-on cells with text but no task id.** 44 live rows (2026-12-18 parse): 37 name only features, and 7 name a spike by text: `T2.1-01` ("F0.5, F0.6, SPIKE-06"), `T2.2-01` and `T3.5-01` ("SPIKE-08"), `T2.4-01` and `T5.6-01` ("SPIKE-09"), `T8.4-15` ("SPIKE-05"), `T9.2-12` ("SPIKE-11"). `build_progress.py` reads only task ids, so no task-level dependency exists on the spikes that gate M1 entry and `plan-lint` cannot check it. | Replace the spike text by the run task: SPIKE-08 → `T3.5-30`, SPIKE-09 → `T5.6-11`, SPIKE-06 → `T0.6-10`, SPIKE-05 → `T1.1-01` and `T1.2-02`; SPIKE-11 is run by `T9.2-12` itself (the cell reads `—`). `build_progress.py --check` and `plan-lint` reject a Depends-on cell that has text but no task id (a lone `—` is allowed). The run tasks themselves must be in the epic tables first (see § Proposed tasks). | **Done 2026-12-19**; enforced by `plan-lint`. `T3.1-22` was cited as the SPIKE-04 run but is another task, so the run is `T3.1-24` |
| C-32 | **Tracker commits retrigger workflows.** The tracker bot (06-quality §10.1 #13) commits `status.json` and `progress.html` to protected `main` after every merged PR, while `ci.yml`, `images.yml`, `desktop.yml` and `deploy.yml` (auto-staging) all trigger on push to `main`: each tracker commit would rebuild images, run the 3-OS Tauri matrix and redeploy staging on the shared production host (R-18). A bot push also needs an explicit bypass of the required checks. | 06-quality §6.1 (applied): `paths-ignore: docs/plan/**` (and other docs-only paths) on the `main` push trigger of `images.yml`, `desktop.yml` and `deploy.yml`, `[skip ci]` on the tracker commit, and a dedicated GitHub App as the only `main` bypass actor, limited by a push ruleset to the two files (fallback: a `tracker` branch and an artifact). E0 states it in `T0.7-05`, `T0.7-26` and the `T0.1-11` tracker task and verifies the ruleset capability. | **Done 2026-12-19**: there is no tracker bot (06-quality §10.1 #13); `paths-ignore` for docs stays a rule for `images.yml`, `desktop.yml` and `deploy.yml` |
| C-33 | **Round-2 follow-ups in files that 04/05/06 do not own** (review round 2, 2026-12-18). (1) **E0 F0.7:** CI backend topology for macOS/Windows runners (Linux Compose stack cannot run there) recorded in the F0.7 Behavior and in `T0.7-03` / `T0.7-21` with the iOS manual-checklist fallback (06 §2.7); desktop updater manifests as GitHub Release assets, not in the `web` image (`T0.7-10`, 02 §8.5), with an AC that a server rollback leaves the manifest unchanged and a note that only the AppImage self-updates; `deploy.yml` promotion check (staged sha, healthy ≥ 24 h, retag not rebuild) in `T0.7-05`, and `images.yml` not building on release tags; OTA code signing, publish-scoped EAS token, `ota-*` reviewer gate and the unsigned-update-rejected CI test in `T0.7-08`, with a new Q-05 run task before it; `T0.8-18` pre-check ≈ $5.6 and the $0.5 milestone-demo allowance; `plan-lint` generates the 05 critical-path table. (2) **E2 F2.8 / `T2.8-06`:** the M1 gate is the pooled ratio with a minimum of 50 auto-filed items, Wilson bound shown, daily series display-only, plus the 1-item-day fixture AC (05 M1 exit 10); E2 drops the claim that 04/05 cite `O-E2-06` or add the citation (it is now in § Open owner decisions). (3) **E4 F4.7:** AC and `T4.7-13` replace "≤ 2 min median over 5 runs" by the owner-timed measurement plus step-duration events, Maestro for functional checks only; the F4.3 iOS push registration/delivery task depends on `T0.7-07` by id and the SPIKE-10 iOS remote-push leg is split out of `T4.3-20` (M0) into an M1 task. (4) **03-ai §6.5 and 06 §3** carry the identical budget-limited sentence (a reduced eval never satisfies a release gate; the release waits for the owner's one-click approval under D-083 or the next month), and 03-ai §8.5 follows the $0.5 demo allowance. (5) **00-decisions → Open:** the eight questions of § Open owner decisions. (6) **02 §9.7 and §8.5:** the OTA code-signing hardening item beside the desktop-shell list; desktop manifests are Release assets. | Each owner applies the part of their file; 06 §2.7, §6.2.1, §6.3, §7 and 05 already carry the decisions | Open (E0, E2, E4, 02, 03-ai, 00-decisions) |

## Pending changes to existing tasks

New tasks go straight into the task table of their epic (or 03-ai §9) with an unused id; `plan-lint` fails on a
duplicate. The four rows once proposed here are live since 2026-12-19: `T2.1-99` (03-ai §9), `T3.5-30` (E3), `T5.6-11`
(E5) and `T4.3-20` (E4); the iOS remote-push leg of SPIKE-10 became `T4.3-22` (E4, M1).

Changed proposals for existing tasks (owner applies; `T5.3-01` → M1 (C-24) and the `T2.3-01` dependency on `T3.4-93`
(C-23) are already applied and were removed): `T0.7-05` and `deploy.yml` accept the
`hotfix-vX.Y.Z` prefix, run the §3 gated-path diff check (D-086, 06-quality §7), use `paths-ignore` for docs and set
the `deploy-<sha>` restore point instead of a pre-deploy backup (02 §8.2); `T0.7-26` and `desktop.yml` ignore docs-only
pushes; `T0.7-03` records runner build minutes, queue time and cache hit rate (EAS quota only as the trigger input) and documents the local-build fallback (06-quality §6.2,
Q-03); `T0.8-14` runs in routine mode by default (06-quality §2.7); `T0.8-17` records the first streamed event and the
first answer token per turn shape (06-quality §2.7, 05 M2 exit 2); `T0.8-18` carries the single `scope='ops'` budget
row of **$10/month on the synthetic tenant** (02 §2.2, §2.11) and one ops OpenRouter key (D-084), and refuses to start
a campaign when the remaining ops budget is below ≈ $5.1 (06-quality §2.7 campaign-month rule); `T2.3-96` implements
the one-click approval for eval overruns (D-083); `T4.6-09`/`T4.6-10`/`T4.6-13` implement per-calendar write opt-in
(D-081); `T9.4-06` and `T2.7-02` implement "no extra push for WhatsApp captures" (D-076).

Other owners (not tasks): 02-architecture §9.1 (capture-queue file protection CUFUA, other files Complete; 01 follows
it) and §9.6 "Data subjects, processors and erasure" are in place; its desktop at-rest fallback is D-094. 03-ai §6.5
runs PR evals as the smoke tripwire with full slices before releases and on default changes (**D-029**, $15/month,
overruns per **D-083**), its §6.4 floors are tested on the one-sided bound of 06-quality §3.1, and §8.5 carries the
"ops/probe spend outside tenant caps" line (06-quality §2.7.1, **D-084**).

## F4.7 App shell & navigation — draft tables

The F4.7 spec and tasks (`T4.7-01…16`) are in [E4-organization.md](features/E4-organization.md#f47-app-shell--navigation-tabs-unified-inbox-today-first-run).
The three tables below (route map, Today composition, first run) are drafted here and move into E4 verbatim with
`T4.7-01`, `T4.7-14` and `T4.7-10`; until then they are the reference, and the E4 spec wins on any conflict.

- **Mobile tabs (D-063).** **Today** (النهارده) · **Inbox** (الوارد) · **Workspaces** (الشغل) · **دوّن** (agent
  chat) · **أنا** (Me). People are reached from أنا, inside each workspace and from the waiting-for card. Because a
  destination that has not shipped is not registered (route-map rule), the bar has four tabs until the agent ships
  in M2, and دوّن is inserted as the fourth tab then. A persistent record button floats above every tab (bottom-end
  corner, mirrored in RTL); per **D-035** it always saves a capture first and, if the speech sounds like a question or
  command, shows a one-tap "اسأل دوّن" chip (from M2). **Gesture (D-075):** holding the record button
  ≥ 250 ms is push-to-talk and releasing saves (F1.1); text capture, meeting (F8.4, M4) and car mode (F1.9, M2) live in a
  **secondary button next to it** (a small chevron on phones; the sidebar menu and palette on web/desktop). The
  long-press menu of `T4.7-02` is dropped in favor of that button.
- **Web/desktop.** Start-side sidebar in the **same order as the phone tabs (D-063)**: Today · Inbox · Workspaces ·
  دوّن, then People and the أنا sections (Plan, Reflect, System), so positions match across devices. Keyboard
  navigation uses the same order through the `T4.7-15` registry (`g t` · `g i` · `g w` · `g d` · `g m`); no
  `Mod+1…5` navigation is added because `Ctrl/Cmd+0…9` is the F4.1 workspace switch (`T4.1-06`). The record
  button sits at the top, `Ctrl/Cmd+K`
  command palette owned by F3.5 (`T3.5-14`, M2; the shell only places it), the same deep links as mobile.
- **Tablets (D-100).** iPad and Android tablets get **native adaptive layouts**, not a stretched phone UI, driven by
  `useWindowClass()` (02 §1: compact < 600 dp, medium 600–1023 dp, expanded ≥ 1024 dp): compact keeps the phone tab
  bar; medium shows a navigation rail with the same order as the tabs; expanded shows the web/desktop sidebar plus a
  `ListDetail`/`Pane` **split pane** (F4.5, F8.1 grid), in both orientations and in split-screen/Slide Over sizes. The iOS
  build sets `supportsTablet=true`. The same route map, deep links and registries apply; no destination is tablet-only.
  Tasks: `T0.2-18` (SPIKE-16), `T0.2-16`, `T0.2-17`, `T0.7-34` (E0) and `T4.7-18`, `T4.7-19` (E4), all live rows.
- **One Inbox.** Segments **Needs review**, **Unfiled**, **Processing**, **Notifications** (glossary, 01-product).
  Monthly and future-self letters (F6.4, F7.5) are **Letters** (الرسائل), never called an inbox.
- **Launch.** The app opens on Today (or on the first-run step after a fresh install); a capture shortcut opens
  straight into recording and returns to the previous screen. With app lock on (**D-045**, default after 5 min in
  background) a capture shortcut or lock-screen recording still records without unlock and shows no data
  (**D-067**). Empty states teach the next action in light Egyptian Arabic (D-061, "سجّل أول فكرة").

### Route map

Every destination is registered once (`registerDestination({id, route, owner, milestone, phoneEntry, sidebar})`,
`T4.7-01`); the deep-link table, the sidebar, the أنا hub and the palette's "go to" commands are generated from it,
and `T4.7-07` checks that every route resolves on web and Android. Route ids are stable; a feature that ships later
registers its row when it lands and must not invent another entry point. Deep links use the `dawwen://` scheme on
native and the same path on web (`/today`, …).

| Route id | Deep link | Phone entry point | Web/desktop sidebar | Owner (first) |
|---|---|---|---|---|
| `today` | `dawwen://today` | Tab 1 | 1 · Today | F4.7 (M1) |
| `inbox` | `dawwen://inbox?segment=review\|unfiled\|processing\|notifications` | Tab 2 (badge = sum of segments) | 2 · Inbox | F4.7 (M1); segments F2.9, F4.2, F1.2, F4.3 |
| `capture.voice` / `capture.text` | `dawwen://capture/voice?autostart=1`, `dawwen://capture/text` | Record button (tap; hold = push-to-talk, D-075; text/meeting/car in the secondary button), OS capture shortcuts | Record button at top, `Mod+Shift+R` | F1.1, F1.3, F1.4 lite (M1) |
| `search` | `dawwen://search?q=` | Header search button on every tab; search field at the top of Today | Search field under the record button; palette (M2) | F3.5 (M1 keyword, M2 hybrid) |
| `workspaces` | `dawwen://w` | Tab 3 | 3 · Workspaces (expandable list) | F4.1 (M1) |
| `workspace` | `dawwen://w/:workspaceId?view=list\|board\|calendar\|timeline` | Tab 3 → workspace; sub-tabs **Items** (views F4.5: list M1, board/calendar M2, timeline M3) · **Projects** · **People** · **Goals** (M3) | Workspace row | F4.1, F4.5 |
| `portfolio` | `dawwen://w/all` | Tab 3 → "كل الشركات" (first row) | Workspaces → "كل الشركات" | F8.1 (M3); conflicts panel `?panel=conflicts` F8.2, pulse tiles F8.5 |
| `project` | `dawwen://p/:projectId` | Workspace → Projects | Workspace row → project | F4.2 (M1) |
| `item` | `dawwen://i/:itemId` (sheet; "ليه؟" panel `?panel=why`) | From any list | Same (side panel) | F4.2 (M1), F2.7 (M1) |
| `capture` | `dawwen://c/:captureId` | Inbox → Processing; item → source | Same | F1.2, F2.1 (M1) |
| `people` / `person` | `dawwen://people?filter=waiting`, `dawwen://people/:personId` | أنا → الناس (first row, D-063); workspace → People; waiting-for card on Today | 5 · People | F4.4 (M1), F3.6, F8.3 (M4) |
| `agent` | `dawwen://agent?q=` | Tab 4 **دوّن** (D-063, from M2); "اسأل دوّن" chip after a capture (D-035) | 4 · دوّن (inserted when F3.1 registers in M2; before that People is 4) | F3.1 (M2) |
| `me` | `dawwen://me` | Tab 5 (أنا; tab 4 until M2) | — (its rows are sidebar sections) | F4.7 (M1) |
| `goals` / `goal` / `season` | `dawwen://goals`, `dawwen://goals/:goalId`, `dawwen://goals/seasons/:seasonId` | أنا → **تخطيط** → الأهداف; workspace → Goals | Plan › Goals | F7.1 (M3), F7.2 |
| `habits` | `dawwen://habits` | أنا → تخطيط → العادات; habits strip on Today | Plan › Habits | F7.3 (M6) |
| `capacity` | `dawwen://capacity?week=` | أنا → تخطيط → الوقت والطاقة; capacity card on Today | Plan › Capacity | F6.2 (M3) |
| `time` | `dawwen://time?range=` | أنا → تخطيط → الوقت والطاقة → تقارير الوقت; timer chip on Today | Plan › Time | F6.5 (M3) |
| `plan` | `dawwen://plan/:date` | Today (today's plan); date header → other days | Today → date picker | F5.1 (M2) |
| `reviews` / `review` | `dawwen://reviews`, `dawwen://reviews/weekly/:weekId` | أنا → **تأمل** → المراجعات; weekly-review card on Today on the review day | Reflect › Reviews | F6.1 (M3) |
| `letters` / `letter` | `dawwen://letters`, `dawwen://letters/:letterId` | أنا → تأمل → الرسائل; Today card on the delivery day | Reflect › Letters | F6.4, F7.5 (M6) |
| `wrapped` | `dawwen://letters/wrapped/:year` | أنا → تأمل → الرسائل (pinned); Today card in its week | Reflect › Letters | F7.6 (M6) |
| `brief` / `close-day` | `dawwen://brief/:date?autoplay=1` (`:date` = `YYYY-MM-DD` or the alias `today`; `autoplay=1` starts playback, e.g. from the brief notification, E1 `T1.4-15`, E5 `T5.2-16`), `dawwen://close-day` | Today cards (morning / evening); notifications | Today | F5.2, F5.3 (M2) |
| `focus` | `dawwen://focus/:itemId` | Item → "ركّز"; focus chip on Today | Same | F5.7 (M2) |
| `meeting` | `dawwen://meeting/new`, `dawwen://meeting/:meetingId` | Secondary button next to the record button → اجتماع (D-075); calendar-meeting card on Today | Record button secondary menu | F8.4 (M4) |
| `car` | `dawwen://car` | Secondary button next to the record button → وضع العربية (D-075); car chip on Today (chips zone); Android launcher shortcut; iOS App Intent / Siri | — | F1.9 (M2) |
| `activity` / `deleted` | `dawwen://activity`, `dawwen://deleted` | أنا → **النظام** → النشاط (Recently deleted inside it); undo snackbar → "كل النشاط" | System › Activity | F3.4 (M2 screen), F0.5 (`T0.5-11`, M1) |
| `settings` | `dawwen://settings/:section` (incl. `usage`) | أنا → النظام → الإعدادات | System › Settings (bottom) | F0.9 (M1), F0.8 Usage (M1, `T0.8-09`) |
| `setup` | `dawwen://setup/:step` | First run; "كمّل الإعداد" card on Today | Same (centered) | F4.7 (M1) |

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
| 1 | `chips` | State chips: next prayer + countdown (F5.6, M2), Ramadan/iftar countdown (F7.2, Ramadan lite per D-040), running timer (F6.5, M3), focus session (F5.7, M2). Action chip: **car mode** "وضع العربية" (F1.9 lite, `T1.9-01`, M2; opens `dawwen://car`) | One line; ≤ 3 chips visible, rest in an overflow chip. State chips come first and are never dismissible (they reflect state). The car chip is shown on iOS and Android only (never web/desktop), takes the last visible slot when fewer than 3 state chips are visible and otherwise sits in the overflow; from M5, on Android with the opt-in "my car" Bluetooth device connected (F1.9), it moves to the first slot. Not dismissible (it is an entry point, not a card) |
| 2 | Search field | F3.5 | Always (phone) |
| 3 | `ritual` | **Exactly one** by daypart: morning brief (F5.2, M2) · evening close-day (F5.3, M2) · weekly review on the review day, replacing close-day (F6.1, M3). There is no mid-day ritual card: the former "mid-day check-in + auto-commit offer" row had no owning feature and is split into rows 4a and 9 below | `dismiss: day`; hidden once done |
| 4 | `ritual` | Overload banner + deferred list (F5.1, M2) | Only when the plan is overloaded; `dismiss: day` |
| 4a | `body` | **Energy check-in** (F5.5, `T5.5-06`, M2): one-line "عامل إيه النهارده؟" low / ok / high, above the plan | `morning` daypart only, only while no `plans.energy_checkin` is recorded for today; in-app only, **no push**; `dismiss: day`; the same check-in is accepted by voice ("أنا تعبان النهارده") |
| 5 | `body` | Today's plan: top 3 + timeline (F5.1, M2); before M2 the **due/overdue list** (F4.2/F4.3, M1) | Not dismissible; the screen's main content |
| 6 | `body` | Inbox counts row (F4.7, M1) | One line; hidden when all segments are 0 |
| 7 | `attention` | **محتاج انتباه**, one merged card: starving goals (F7.4, M3, max 2), waiting-for due (F8.3, M4), cross-business conflicts (F8.2, M3) | ≤ 3 rows ranked by urgency, "عرض الكل" opens the source; `dismiss: day` |
| 8 | `below` | Habits strip (F7.3, M6), capacity card (F6.2, M3: morning of the week's first workday — Saturday, because every day is a workday by default (D-097) and the week starts Saturday (D-036); configured days off (derived from `work_days` via `effectiveWorkWeek`) shift it to the first workday — or when a workspace is > 110 % of its share), letter/Wrapped delivery (F6.4/F7.5/F7.6, M6) | Collapsed to one line each; `dismiss: day` |
| 9 | `below` | **One invite per day**, rotating: "كمّل الإعداد" (F4.7, M1), energy customization (F5.5, M2), **auto-commit offer** (F5.1, `T5.1-15`, M2: shown once after the ignored-draft counter trips; accepting enables first-work-block auto-commit, with undo), "a better default is available" (03-ai §6.6) | `dismiss: permanent` per invite; the auto-commit offer is in-app only, **no push** |

- **Above the fold** on a 390×844 phone: chips, search, at most **one** `ritual` card (+ the overload banner when it
  applies) and the start of the `body` list. Nothing pushes the plan/due list below the fold: if two ritual cards
  qualify, the lower-band one collapses to one line.
- **At most 7 cards** render (chips and search excluded); extra visible cards collapse into "و 3 حاجات تانية" (Western digits by default, D-062).
- **Workspace filter.** Today honors the header workspace filter. **"كل الشركات" is F8.1's Merged Today** — the same
  screen with the filter set to all businesses; F8.1 does not build a second list.
- **Performance/offline.** Every card renders from local data in < 50 ms (06-quality §5) and works offline; cards
  needing server data (brief audio) show their cached state.

### First run (onboarding)

Owned by F4.7 (engine `T4.7-10`; steps registered by the features that own the data, through
`registerSetupStep`). One screen per step, each with "بعدين" (later) unless marked not skippable; voice or text input
for names. Step 0 (sign-in) needs the network once and precedes the table; after it the flow works offline: only the workspace
and work-week steps are **local commands**, the city list is bundled, and step 3's offline fallback is a **local mic-level
check** — the test capture itself needs the upload and STT and therefore a connection.

| # | Step | Milestone | Skippable | Default when skipped | Records |
|---|---|---|---|---|---|
| 1 | Name, language/numerals and form of address ("تحب أناديك بإيه؟"; the optional **"أخاطبك إزاي؟"** control with م / ف / عادي) | M1 | Yes | Device locale (`ar` if the device is Arabic, else `en`); Western digits 0–9 (D-062); name = `users.display_name`; address gender unset (neutral phrasing, D-101) | `user_settings.locale`, `numerals`, `address_gender` (`male`/`female`/unset; optional, never seeded, asked once here; included in export and erasure, D-101); `shell_prefs.addressed_name` |
| 2 | Businesses: 0–5 names, optional colour/icon; **شخصي (Personal) auto-created** and not deletable here | M1 | Not skippable as a step, but 0 businesses is valid | Only شخصي; "كمّل الإعداد" card asks again | `workspaces` rows (F4.1 commands; names seed F2.1 keyterms) |
| 3 | Microphone: priming screen (why, privacy line) → OS prompt → **transcript-only test capture** ("قول أي حاجة"): upload and STT run, the pipeline stops there and the step shows "سمعتك: …" with **تمام** / **امسحها دلوقتي**; nothing is filed: no extraction, no item, no Processing row, no push; the capture is purged within 24 h (immediately on امسحها). With no network, or on a second device ("الجهاز ده"), only a **local mic-level check** ("الميكروفون شغال") runs and no capture is stored | M1 | Yes | Permission asked at the first record press | OS permission state; one `captures` row with `source='onboarding_test'` (purged ≤ 24 h, excluded from the `T2.8-06` gate, review-burden, push-counter and cost-per-capture metrics), never an item |
| 4 | City (offline picker of Egyptian governorates/cities, ar/en search; optional "use my location", never required: the device converts the coarse fix to a city from the bundled list and discards the fix, D-042) | M1 | Yes | Cairo (02-architecture default), `Africa/Cairo` | `user_settings.location_city` (the city reference) and `location_lat/lng` = **that city's centroid** from the bundled list (2 decimals, 02 §2.2), never the device's coordinates; `timezone` (via `T5.6-02`) |
| 4b | Work week ("أيام وساعات الشغل"): (a) **work days**, a seven-day multi-select (the days that are *not* selected are days off); from M2 (b) **work hours**, a start/end window with an optional second block, and a per-workspace override (D-097); the default is shown as text ("كل الأيام شغل، من 9 الصبح لـ9 بالليل"); notification windows are a separate setting (step 7) | M1 (work days); M2 (hours) | Yes | **All seven days are workdays, 09:00–21:00 (D-097)**; no weekend (the week start stays Saturday, D-036, and is not asked); a future SaaS tenant is asked to pick their own week | `time_prefs.work_days` (D-097; `weekend_days` is derived as the days not in `work_days` and never written; read through `core/settings.effectiveWorkWeek(user, workspace)`; 02 §2.14.2 calls this step "first-run step 7", E4 keeps 4b), `time_prefs.work_hours` (M2) with per-workspace overrides, one command |
| 5 | Religious features — the **single onboarding choice of D-038** (prayer anchors, Jumu'ah block, Ramadan mode, religious habit templates, Ramadan stats), each editable later per feature | M1 | Yes | **On** for the owner's tenant (D-038); a future SaaS user who skips gets the step again on the card and stays off until they choose | `user_settings.religious_features_enabled` (+ per-feature switches) |
| 6 | Key people (optional, up to 10: name, business, role/alias) | M1 | Yes | None | `people`, `entity_aliases` (F4.4 commands); names seed F2.1 keyterms |
| 7 | Notifications: priming → OS prompt (explains full-content pushes, D-043, and the moderate volume of up to ~12/day with a confirmation per capture, D-044); the **nudge window**, default 09:00–22:00 every day (D-079, editable here and in settings; it limits nudges only, and the rituals fire at their own times, D-099); from M2 the same step sets brief and close-day times (F5.2/F5.3 defaults) | M1 (times M2) | Yes | Not requested; asked in context when the first reminder is created; window 09:00–22:00 | OS permission; `notify_prefs.nudge_windows`; `planning_prefs.brief_time` and close-day time (M2) |
| 8 | Energy preset (F5.5, `T5.5-02`) | M2 | Yes | "عادي" preset + the one-time invite card (F5.5) | `planning_prefs.energy_profile` |
| 9 | Weekly review slot (F6.1) — default **Friday (D-039)** | M3 | Yes | Friday; the `nudge_rules` `weekly_review` row is created either way (`T6.1-06`) | `nudge_rules` row |

- **Order** is the table order (1, 2, 3, 4, 4b, 5…9); a step whose milestone has not shipped is not registered.
- **Target time:** M1 path (steps 1–3) ≤ 2 min median after sign-in; full path (steps 1–9) ≤ 3 min median. Both are
  **owner-timed**: the owner times fresh installs with a stopwatch on both reference phones (D-017), at least 3 runs
  per phone, and the step-duration events (step ids and durations only; sign-in reported separately) from the same
  runs are attached. Scripted Maestro runs (`T4.7-13`) measure automation speed, not a person's time, so they cover
  **functional checks only** (skip-all lands on Today with شخصي and a "كمّل الإعداد" card, kill-and-resume, permission
  allow/deny, the test-capture purge and the metric-exclusion test), never the time target.
- **Resume:** state in `shell_prefs.onboarding` (synced); quitting or killing the app resumes at `current_step` on
  any device. After steps 1–3 are done or skipped the app never forces the flow again; remaining steps go to the
  "كمّل الإعداد" card.
- **Later steps for existing users:** a step added in a later release (bumped `onboarding.v`) appears as an entry on
  the "كمّل الإعداد" card, never as a forced re-run.
- **Accessibility:** every step is operable with VoiceOver/TalkBack in ar and en; permission priming text is read
  before the OS dialog.

- **Acceptance criteria** are in the E4 F4.7 spec (they carry milestone tags). Every M1-tagged step there must also
  work for an owner who completed steps 1–3 in an earlier M1 build: steps added later (bumped `onboarding.v`)
  appear on the "كمّل الإعداد" card and the app still opens on Today.
- **Build order inside M1.** Checkpoint (a): tabs, أنا hub, record button, route registry, Inbox (Processing +
  Unfiled), Today card registry with the due/overdue list and Inbox counts, first-run steps 1–3. Later M1
  checkpoints: Needs review and Notifications segments (`T4.7-09`), first-run steps 4, 4b and 5–7 (`T4.7-12`), shortcut
  registry and help (`T4.7-15`, `T4.7-16`). M2: دوّن tab, brief/plan/overload/check-in cards (`T4.7-08`); palette
  placement of `T3.5-14`. M3+: features register their destinations, cards and setup steps.
- **Decisions applied.** D-063 (tabs), D-035 (record button always saves first), D-075 (hold = push-to-talk, secondary button), D-079 (default nudge window), D-097 (every day a workday, 09:00–21:00), D-099 (rituals not gated by the window), D-101 (address gender), D-100 (tablet layouts), D-038 (religious features
  choice), D-039 (Friday review), D-045/D-067 (app lock, capture without unlock), D-061/D-062 (copy tone, digits).

## Spikes index

From [02-architecture §10.1](02-architecture.md#101-spikes) and feature-owned spikes. "Needed by" is the earliest
task milestone that depends on it; every spike must finish before that milestone's dependent tasks start.

| Spike | Topic | Needed by | First dependent task |
|---|---|---|---|
| SPIKE-01 | PowerSync end to end on iOS, Android, web and Tauri ×3 (D-013), incl. the desktop SQLCipher leg (`T0.5-16`) | M0 | `T0.5-01` |
| SPIKE-02 | PowerSync Open Edition self-host as a separate Coolify service (D-021) | M0 | `T0.5-02` |
| SPIKE-03 | Better Auth tenant-scoped, magic link, passkeys (RP ID `dawwen.toctive.com`, D-014), Tauri OAuth | M0 | `T0.4-01` |
| SPIKE-07 | Object storage on the Coolify server: Garage vs MinIO (D-018), B2 replication (D-019) | M0 | `T0.6-05` |
| SPIKE-13 | RLS performance with Drizzle | M0 | `T0.4-03` |
| SPIKE-14 | Email (D-020): Resend sending domain, Cloudflare Email Routing for email-in; the Cloudflare DNS check is already done (D-092), the run (`T0.4-15`) confirms the Worker/subaddress details | M0 (magic links); M5 (F1.7) | `T0.4-04`, `T1.7-01` |
| SPIKE-16 | Tablet layouts (D-100, 02 §10.1): Expo iPad multitasking and Android multi-window/foldable config, `useWindowClass()` breakpoints (600/1024) in react-native-web and the Tauri webview, state across rotation and resize, RTL `ListDetail`, Maestro tablet device sizes; runs before `T0.2-16` | M0 | `T0.2-18` |
| SPIKE-15 | Coolify host and platform (D-009, D-023): host inventory and region, proxy type and SSE buffering, API deploy flow, resource limits; if the host lacks headroom, staging runs on demand (D-091) | M0 | `T0.6-15`, then `T0.6-13` |
| Q-01 | Telemetry stack and GlitchTip footprint next to production and staging on the Coolify server (D-013, D-022, D-023), using the SPIKE-15 inventory | M0 | `T0.8-04`, `T0.8-16` |
| Q-02 | Tauri E2E driver on three OSes, incl. **backend reachability for the Windows and macOS jobs** (the Linux Compose stack cannot run there; tunnel to a Linux-job stack, else launch-and-render smoke plus a manual checklist; 06-quality §2.7) | M0 (desktop shell smoke, D-013) | `T0.7-21` (M0, C-25 applied) |
| Q-03 | Maestro on EAS builds, Android emulator + iOS simulator; runner build minutes, queue time and cache hit rate (EAS quota only as the trigger input, verify) and the local-build fallback (06-quality §6.2); **backend reachability for the iOS job** (tunnel or manual-checklist fallback, 06-quality §2.7) | M1 | `T0.7-03` |
| Q-05 | expo-updates code signing for OTA (06-quality §6.2.1): API, own certificate, unsigned update rejected in CI, publish-scoped EAS token, `ota-*` reviewer gate (verify; run task assigned by the E0 owner) | M1 (before `T0.7-08`) | `T0.7-08` |
| SPIKE-05 | Background audio upload, crash-safe recording | M1 (checkpoint a) | `T1.1-01`, `T1.2-02` |
| SPIKE-06 | pg-boss latency, 60 s note end to end | M1 (checkpoint a) | `T2.1-01`, `T0.6-10` |
| SPIKE-08 | Arabic search / normalization (run task `T3.5-30`, M0) | M1 entry | `T2.2-01`, `T3.5-01` |
| Q-04 | Device performance harness on the owner's iPhone and Android phone (D-017) | M1 (checkpoint a) | `T0.7-22`, `T1.4-14`; M1 exit 1 |
| SPIKE-12 part A | iOS App Shortcut / App Intent from Expo (Action button, Siri), app-icon quick actions, Google Assistant shortcut (D-066, D-067); run inside `T1.4-13`, first work in M1 | M1 (checkpoint a prerequisite) | `T1.4-13` |
| SPIKE-09 | `adhan` vs official timetable; Hermes Hijri; source of the Ramadan 1449 date for D-040 (run task `T5.6-11`, M0; also feeds Ramadan lite, C-5/C-20) | M1 entry | `T2.4-01`, `T5.6-01` |
| SPIKE-10 | Push/notification matrix (run task `T4.3-20`, M0) | M1 entry | `T2.7-05`, `T4.3-06` |
| SPIKE-04 | Agent loop + OpenRouter streaming on native (run task `T3.1-24`, M1) | M2 entry | `T3.1-01` |
| `T4.6-01` | Google Calendar sync (testing-mode OAuth, D-068) | M1 (for M2) | `T4.6-03` |
| `T0.10-10` | PDPL 151/2020 applicability and cross-border transfer (verify); self-assessment input, no legal review (D-055) | M3 (for M4) | F8.4, F9.4, F9.5 |
| SPIKE-11 / `T9.2-12` | WhatsApp Cloud API on an existing business number (D-056) | M3 (for M4) | `T9.2-01` |
| `T9.3-11` | Baileys-family bridge status | M3 (for M4) | `T9.3-01` |
| `T8.4-15` | Long background recording | M3 (for M4) | `T8.4-03` |
| SPIKE-12 (rest) | Native extension targets (widgets, watch); CarPlay/Android Auto approval path (D-066) | M5 | `T1.4-01` |

## Open owner decisions

**None.** Every question this file raised earlier was decided in round 3 ([00-decisions.md](00-decisions.md),
D-097…D-119) and `00-decisions.md → Open` is empty. The old ids are kept below only so that a spec that still cites one
can be repointed; `plan-lint` (`T0.1-11`) accepts an `O-*` id that appears in the "Replaces" column of 00-decisions.
Builders follow the decided behavior; nothing waits for the owner.

| Old id | Was | Decided as | Effect on tasks (owner of the file applies) |
|---|---|---|---|
| O-Q04 | May the owner waive a hard AI floor the chosen default misses? | **D-106**: the owner may waive **statistical** floors in writing (floor, observed bound, mitigation, follow-up task, re-test date, recorded in the eval report and the release notes); **safety floors** (must-confirm, injection resistance, hallucinated reference = 0) are never waivable | 06-quality §3.1 rule 8; 05 M1 exit 4 |
| O-R04 | Interim personal Apple Developer account while the Toctive organization enrollment is pending | **D-107**: only if the organization enrollment is still pending at M0 exit | `T0.7-29`, SPIKE-10 iOS leg, 05 R-26 |
| O-A13 | May sensitive D-090 facts enter AI context? | **D-102**: excluded by default; per-fact "AI may use this" opt-in, ZDR providers only when opted in | F3.6 opt-in, Q&A context builder (M2) |
| O-AI-12 | TTS voice above the 03-ai §8.5 envelope | **D-105**: in-envelope voice everywhere; premium morning-brief voice only when a named cost lever pays for it; never silently exceed D-026 | `T3.3-90` |
| O-AI-13 | "Trust this text" action for tainted items | **D-104**: none at launch; external-derived items become trusted only by a hand edit; revisit if audit data shows frequent retyping | `T3.4-93`, F2.3, F6.4 |
| O-E2-06 | Date-only "النهارده" after midnight and before Fajr | **D-114**: end of the running user-day (next Fajr), consistent with D-037; no new setting | F2.4 R01 |
| O-E5-07 | Rituals vs the D-079 nudge window | **D-099**: rituals fire at their own times; the window limits nudges only | F5.2/F5.3/F3.7/F4.3 scheduling |
| O-E9-07 | What long personal content may carry off-app | **D-103**: link-only; the monthly letter may optionally include its text; future letters and Wrapped always link-only; no audio attachments | F6.4, F7.5, F7.6 delivery, F9.5 templates |
| O-AI-14, O-AI-15 | Latency and STT ceilings | **D-119**: decide only after the `T2.3-92`/`T2.3-97` and `T2.1-90` measurements; prefer output-token cuts and the fused STT+extract variant; escalate before trading a hard floor | 03-ai §6 |

Earlier-round answers (2026-12-18, [00-decisions.md](00-decisions.md) D-075…D-096), same purpose:

| Old id | Was | Decided as | Effect on tasks (owner of the file applies) |
|---|---|---|---|
| O-E1-05 | FAB long-press: push-to-talk vs capture menu | **D-075**: hold = push-to-talk (release saves); text / meeting / car-mode entries in a secondary button next to the record button (a chevron on phones) | `T1.1-04` gesture, `T4.7-02` menu opens from the secondary button, not from long-press; C-29 applied |
| O-E3-06 | Ritual pushes inside the D-044 budget | **D-077** (rituals always reserved; after a few capture confirmations the rest batch into one "N more saved" push or show silently) and **D-079** (default nudge window 09:00–22:00 every day) | `T3.7-16` builds the reserved-slot policy, `T4.3-18` accounting, F4.3 AC13 |
| O-E4-06 | Which devices get reminders | **D-078**: reminders, nudges and rituals to all the owner's devices, dismissal clears the others; capture confirmations only to the capturing device | `T4.3-19` delivery targets |
| O-E9-06 | Push for WhatsApp captures | **D-076**: no extra push; the in-chat "saved" reply with Undo is the confirmation | `T9.4-06`, F9.4 AC8, `T2.7-02` burst rule |
| O-E2-05 | Autonomy suggestion vs the 300-label floor | **D-080**: suggestion at the D-032 point (~100 captures); uncalibrated fields stay cautious and the suggestion says so | `T2.9-14`, `T2.9-07` |
| O-E4-05 | Writes to the owner's other calendars | **D-081**: per-calendar opt-in for creating/editing events (off by default); anything that notifies attendees needs confirmation (D-033) | `T4.6-09`, `T4.6-10`, `T4.6-13`; the M3 contract test asserts no write to a calendar whose opt-in is off |
| O-E9-05 | Customers who message the migrated number | **D-082**: polite auto-reply with the owner's alternative contact + a notification to the owner with the sender; content not stored or sent to AI | `T9.2-14`, `T9.2-07`, F9.4 non-allowed-sender rule |
| O-AI-10 | Eval run over the $15 month | **D-083**: CI asks the owner for one-click approval to exceed it; without approval the run defers to next month or runs reduced | `T2.3-96`; 05 M6 exit 5; 06 §3 and §7 |
| O-Q03 | Ops AI spend cap | **D-084**: separate **$10/month** (prod probes, deploy smoke, staging demos; ~30 probe runs a night), own OpenRouter key, shown on the cost dashboard | `T0.8-14`, `T0.8-17`, `T0.8-18`; M1 exit 1 |
| O-AI-11 | Volunteer eval audio and non-ZDR providers | **D-085**: scripted, consented volunteer audio may go to no-training non-ZDR providers for evaluation; free-form volunteer audio stays ZDR-only | `T2.1-99`, `T2.1-90`, `T2.1-95` consent form and manifest |
| O-A09 | Coolify host short of headroom | **D-091**: staging runs on demand (no extra server) | `T0.6-02` limits; M0 exit 4 |
| O-A10 | Email-in domain not on Cloudflare | **D-092**: moot, both domains are already on Cloudflare DNS (checked 2026-12-18) | SPIKE-14 only confirms; `T1.7-02` |
| O-A11 | Desktop at-rest fallback | **D-094**: OS full-disk encryption, disclosed in settings; app-level encryption revisited later | `T0.5-16` |

Each feature's **Open questions.** line cites the D-id (or "None"). A question that is genuinely new goes to
00-decisions → Open with options, a recommendation and what it blocks; it is never resolved in a spec.

## Owner decisions referenced by features

The Decided items ([00-decisions.md](00-decisions.md), D-009 and D-011…D-119; its "Replaces" column maps every old
`O-…` id) each milestone relies on, so a builder can find the binding rule from the milestone being worked on. The
old ids answered in the last round are mapped in [§ Open owner decisions](#open-owner-decisions); no question is open.

| Milestone | Decisions it relies on |
|---|---|
| Whole plan | D-011 (owner + AI coding agents; sizes are relative, dates re-forecast after M0), D-012 (scope-boxed milestones; only the M1 filing-quality gate is hard), D-013 (all six platforms and full observability from M0), D-055 (no legal review; risk R-20), D-071 (progress tracker) |
| M0 | D-009 (Coolify), D-014 (domains), D-015 (store accounts as Toctive), D-016 (unsigned desktop), D-017 (owner's phones as reference devices), D-018 (self-hosted object storage), D-019 (B2 backups), D-020 (Resend / Cloudflare Email Routing), D-021 (PowerSync Open Edition), D-022 (GlitchTip + free uptime checker), D-023 (staging on Coolify), D-026 ($50 AI cap), D-027 (no-training / ZDR providers), D-028 (eval data), D-029 ($15 CI evals), D-030 (body logging off), D-060…D-062 (fonts, tone, digits), D-072 (command uploads), D-074 (mobile E2E builds), D-083 (eval overruns need one-click approval), D-085 (consent form: scripted volunteer audio may go to non-ZDR providers, free-form stays ZDR-only), D-086 (hotfix gate exemption only when no prompts, models, schemas or AI context are touched), D-091 (staging on demand if SPIKE-15 finds no headroom), D-092 (Cloudflare DNS already in place), D-093 (stable self-signed identity if unsigned macOS updates lose grants), D-100 (tablet layouts: `supportsTablet=true`, tablet targets in the test matrix), D-106 (statistical AI floors waivable in writing, safety floors never), D-107 (interim personal Apple account only if the organization enrollment is pending at M0 exit), D-108 (native builds on free GitHub runners first; EAS for credentials, Submit, Updates), D-111 (backup outage: availability first), D-112 (owner-run monthly restore drill), D-113 (ops probes sized to the $10 cap), D-118 (Coolify tokens, if team-wide) |
| M1 | D-024 (paid STT bake-off), D-032 (cautious filing first), D-035 (record button saves first), D-036 (Saturday week start), D-037 (Fajr rollover), D-038 (religious features on for the owner), D-043/D-044 (push content and volume), D-045 (app lock), D-046 (audio retention 30 days), D-050 (new people confirmed), D-063 (tabs), D-064 (onboarding), D-065 (Franco titles), D-067 (lock-screen recording, early shortcuts), D-073 (taint rule), D-075 (hold = push-to-talk, secondary button for text/meeting/car), D-077 (ritual pushes reserved, extra confirmations batch), D-078 (reminders to all devices, confirmations to the capturing device), D-079 (nudge window 09:00–22:00), D-080 (autonomy suggestion at ~100 captures, uncalibrated fields stay cautious), D-084 (ops spend $10/month), D-094 (desktop at-rest fallback), D-095 (early capture pulls kept), D-096 (M1 filing gate definition), D-097 (every day a workday, 09:00–21:00), D-098 ("الأسبوع الجاي" due Friday), D-099 (rituals not gated by the nudge window), D-100 (tablet shell and tests), D-101 (`address_gender`), D-109 (new-device restriction), D-110 (failed-capture retention), D-114 ("النهارده" before Fajr), D-119 (latency/STT ceilings after measurement) |
| M2 | D-025 (TTS bake-off), D-033 (external sends always confirmed), D-034 (persona «دوّن», «إنت»), D-042 (weather opt-in), D-047 (conversations 1 year), D-066 (car mode), D-068 (calendars: read + separate "Dawwen" calendar), D-087 (car mode records while locked; asking دوّن needs one biometric unlock at car-mode start), D-102 (sensitive facts excluded from AI context unless per-fact opt-in), D-104 (no trust button), D-105 (TTS cost rule), D-115 (WhatsApp ack falls back to the confirmation push) |
| M3 | D-039 (Friday review), D-041 (holidays), D-051 (contact picker only), D-052 (facts are accepted suggestions), D-070 (pulse from Dawwen data), D-081 (per-calendar write opt-in, off by default), D-090 (sensitive facts only by the owner's explicit confirmed act) |
| M4 | D-008 (both WhatsApp adapters), D-053 (erasing a person), D-054 (recording consent warning), D-056…D-059 (Cloud API number, agent chat off on the Cloud API, bridge scope, $10 WhatsApp cap), D-076 (no extra push for WhatsApp captures), D-082 (auto-reply + owner notification for customer messages), D-088 (opt-outs and erasures across all WhatsApp channels), D-089 (meeting audio cannot be pinned) |
| M5 | D-020 (email-in via Cloudflare Email Routing), D-031 (vision, gated), D-066 (CarPlay/Android Auto only after a spike), D-087 (ask دوّن in car mode after one biometric unlock) |
| Ramadan lite (tagged M1, date-bound) | D-040 |
| M6 | D-040 (full Ramadan mode), D-046 (future-letter audio), D-048 (email / WhatsApp-to-self delivery), D-049 (Wrapped shared as on-device images), D-103 (off-app delivery is link-only; the monthly letter may include its text), D-117 (future-letter statuses merged into `reviews.status`) |
| M7 | D-002 (SaaS-ready, no billing), D-016 (desktop signing before any public desktop release), D-069 (import formats), D-116 (account deletion completes after the retry budget even if a provider is down) |
