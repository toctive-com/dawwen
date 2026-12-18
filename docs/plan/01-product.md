# 01 · Product

## Vision

Dawwen is a voice-first second brain and planner for a person who runs **several businesses at once** and thinks
out loud in **Egyptian Arabic**. You speak; Dawwen transcribes, understands, files the thought into the right
business → project → goal with priority, deadline, tags and people, and then helps you plan and execute it,
from today to this year.

## Primary persona

**The multi-business owner (the owner himself first).** Runs 2–5 businesses in Egypt. Lives on WhatsApp, spends a lot
of time in Cairo traffic, thinks in Egyptian Arabic mixed with English business words, juggles staff,
suppliers and clients across businesses, and loses ideas and promises because capturing them is too slow.

Secondary personas (SaaS later, D-002): freelancers and agency owners; small-team managers who delegate a lot.

## Product principles

1. **Capture in under 3 seconds**, from anywhere (app, widget, watch, desktop hotkey, WhatsApp, share sheet).
   Phased (05-roadmap): from M1a via OS capture shortcuts (app-icon quick actions, Android launcher shortcut, iOS
   App Shortcut / Action button, `dawwen://capture/voice?autostart=1`); car mode lite from M2; widgets, watch,
   share sheet and desktop hotkey in M5.
2. **Never lose a thought.** Offline-first; audio is kept until processing succeeds.
3. **The agent proposes, the human disposes.** Every automatic decision is explained and undoable;
   risky actions ask first.
4. **Everything ladders up.** Each task links to a goal; the app always answers "why am I doing this?".
5. **Egyptian-first, not translated.** Dialect, Franco-Arabic, prayer times, Fri/Sat weekend, Ramadan, Egyptian
   date expressions ("بعد بكرة", "آخر الأسبوع", "بعد الضهر") are native features.
6. **Multi-business by design.** Every object belongs to a workspace (business); every view can be per-business or
   portfolio-wide.
7. **Honest, not naggy.** Nudges are few, specific and dismissible; the user controls frequency.
8. **Configurable intelligence.** Every AI task's model and provider are configurable, measured and cost-tracked.

## Glossary

| Term | Meaning |
|---|---|
| Tenant | Account boundary for SaaS-later (D-002). One tenant at launch. |
| Workspace | A business (or "Personal"). Has its own color, people, vocabulary and capacity share. |
| Project | A body of work inside a workspace. |
| Item | The atomic unit: note, task, idea, event, decision, or follow-up. Tasks have status, priority, deadline. |
| Capture | Raw input (audio, text, forwarded message, shared content) before understanding. |
| Goal Tree | Vision → yearly goal → season (12-week) goal → monthly milestone → weekly focus → daily tasks. |
| Season | A 12-week planning period, optionally themed (e.g. Ramadan season). |
| Person | A contact (staff, client, supplier, family) linked to workspaces and items. |
| Waiting-for | An item delegated to a person and awaiting their action. |
| Agent | The conversational AI that reads and changes Dawwen's data through typed tools. |
| App shell | The navigation frame every screen lives in (F4.7): tabs on mobile, sidebar + command palette on web/desktop, persistent record button. Every destination has one route id and deep link in the F4.7 route map (04-features). |
| Today (النهارده) | The launch screen, assembled from registered cards in a fixed order (F4.7 Today composition contract): status chips, one ritual card for the time of day (brief, check-in, close-day or weekly review), today's plan, Inbox counts, one merged "محتاج انتباه" card, then collapsed extras. Before M2 it shows due and overdue items and the Inbox counts. With the workspace filter set to "كل الشركات" it is the portfolio-wide Today (F8.1). |
| أنا (Me) | The mobile hub for destinations without a tab, in three groups: **تخطيط** (goals, habits, capacity, time), **تأمل** (reviews, letters), **النظام** (activity, settings). Sidebar sections on web/desktop. |
| First run | The onboarding flow (F4.7): name & language, businesses (Personal auto-created), microphone with a test capture, then city, prayer features, key people and notifications; every step skippable with a stated default, resumable, and finished later from a "كمّل الإعداد" card on Today. |
| Inbox (الوارد) | The **one** place where things that still need the owner's attention wait. Segments: **Needs review** (محتاج مراجعة: proposals from the confidence policy, F2.9), **Unfiled** (مش متصنّف: items with status `inbox`, F4.2), **Processing** (بيتعالج: captures not yet filed or failed, F1.2), **Notifications** (التنبيهات, F4.3). No other surface is called "Inbox". |
| Notifications (التنبيهات) | Reminders, nudges and system messages delivered in-app and by push; the fourth Inbox segment. |
| Letters (الرسائل) | Generated reading material: monthly letters (F6.4) and voice letters to the future self (F7.5). Not an Inbox. |
| Record button | The persistent capture control: a floating button on every mobile tab (mirrored in RTL), a sidebar button and `Mod+Shift+R` on web/desktop. |
| Command palette | `Ctrl/Cmd+K` on web/desktop: navigate, capture, switch workspace, search. Owned by F3.5 (`T3.5-14`, M2); the shell places it. |
| Capture shortcut | An OS entry point that opens Dawwen straight into recording (quick action, launcher shortcut, App Shortcut / Action button, deep link). |
| Synthetic tenant | A tenant flagged `synthetic=true` holding only generated data; used for demos, latency probes and fixture recording. |

## Feature catalog (all in scope, D-010)

Feature IDs are stable. Each epic has its own spec file in `features/`.

| Epic | File | Features |
|---|---|---|
| **E0 Foundations** | `features/E0-foundations.md` | F0.1 Monorepo & tooling · F0.2 Design system (RTL/LTR, theming, Arabic typography) · F0.3 i18n (ar/en) · F0.4 Auth & tenancy (multi-tenant ready, single user) · F0.5 Local-first sync · F0.6 Infra (Docker Compose, Caddy, backups) · F0.7 CI/CD & releases (web, stores, desktop) · F0.8 Observability & cost tracking · F0.9 Settings & AI model configuration UI · F0.10 Data export/import & account deletion |
| **E1 Capture** | `features/E1-capture.md` | F1.1 In-app voice recording (push-to-talk, hands-free) · F1.2 Offline capture queue · F1.3 Text & quick capture · F1.4 Home/lock-screen widgets (iOS, Android) — capture shortcuts "lite" first · F1.5 Watch capture (Apple Watch, Wear OS) · F1.6 Share sheet / share intent · F1.7 Email-in capture · F1.8 Desktop global hotkey & tray (Tauri) · F1.9 Car mode (hands-free, voice-only) — "lite" first, CarPlay/Android Auto later |
| **E2 Understanding** | `features/E2-understanding.md` | F2.1 Egyptian-Arabic speech-to-text (code-switching, Franco) · F2.2 Transcript cleanup & normalization · F2.3 Structured extraction (type, workspace, project, goal, priority, deadline, tags, people) · F2.4 Egyptian date/time expression resolution · F2.5 Multi-item splitting (one recording → many items) · F2.6 Context auto-routing (entity memory per workspace) · F2.7 Explain-why & one-tap undo · F2.8 Learn from corrections · F2.9 Confidence levels & confirmation policy |
| **E3 Agent** | `features/E3-agent.md` | F3.1 Conversational agent (text + voice, streaming) · F3.2 Tool layer (CRUD, sort, search, bulk edit, plan) · F3.3 Spoken replies (TTS, Egyptian voice) · F3.4 Action confirmation & audit/undo log · F3.5 Second-brain Q&A (semantic search over everything) · F3.6 People memory ("what did I promise Hassan?") · F3.7 Proactive nudges framework (rate-limited, user-controlled) |
| **E4 Organization** | `features/E4-organization.md` | F4.1 Workspaces (businesses) & switcher ("حوّلني على شركة X") · F4.2 Projects, groups, tags, priorities, statuses · F4.3 Deadlines, reminders & notifications · F4.4 People directory · F4.5 Views: list, board, calendar, timeline; sorting & filters · F4.6 Calendar integration (read/write external calendars) · F4.7 App shell & navigation (tabs, route map, unified Inbox, Today launch screen, first run) |
| **E5 Daily** | `features/E5-daily.md` | F5.1 Daily plan generation · F5.2 Voice morning brief (audio, ~2 min) · F5.3 Close-the-day ritual · F5.4 Postponement police · F5.5 Energy-aware scheduling · F5.6 Prayer-time anchors · F5.7 Focus mode |
| **E6 Week & month** | `features/E6-week-month.md` | F6.1 Weekly review conversation · F6.2 Capacity budget per workspace (plan vs actual) · F6.3 Theme days · F6.4 Monthly letter (recap & patterns) · F6.5 Time tracking (lightweight, inferred + manual) |
| **E7 Long term** | `features/E7-long-term.md` | F7.1 Goal Tree · F7.2 Seasons (12-week) & Ramadan mode · F7.3 Goal → milestones → habits breakdown & habit tracking · F7.4 Orphan-task detector & starving-goal alerts · F7.5 Voice letter to future self · F7.6 Dawwen Wrapped (yearly recap) |
| **E8 Multi-business** | `features/E8-multi-business.md` | F8.1 Portfolio view (all businesses) · F8.2 Cross-business conflict detector · F8.3 Delegation & waiting-for tracking · F8.4 Meeting mode (record → decisions, action items per person) · F8.5 Business health pulse |
| **E9 WhatsApp** | `features/E9-whatsapp.md` | F9.1 Adapter interface · F9.2 Official Cloud API adapter · F9.3 Unofficial bridge adapter (opt-in) · F9.4 Inbound capture (forwarded voice notes, text, media) · F9.5 Outbound delegation & follow-ups (templates) · F9.6 Talk to the agent over WhatsApp |

## Non-functional requirements (targets; reviewers may refine)

| Area | Target |
|---|---|
| Capture latency | Record button responsive < 150 ms; capture saved locally before any network call. |
| Processing latency | 60-second voice note → filed items in p50 < 10 s, p95 < 25 s when online. |
| Offline | All capture and reading works offline; sync resolves conflicts deterministically. |
| Accessibility | WCAG 2.2 AA on web; screen-reader labels in ar and en; dynamic type. |
| Privacy | Encryption at rest, scoped per surface: **server** always (LUKS volumes, encrypted backups, envelope-encrypted `tenant_secrets`; 02-architecture §9.1); **native mobile** SQLCipher database + OS file protection for audio (iOS `NSFileProtectionComplete`; `CompleteUntilFirstUserAuthentication` only for an in-progress lock-screen capture, upgraded to `Complete` after the first unlock); **desktop** SQLCipher with the key in the OS keychain (verify Tauri/PowerSync support, SPIKE-01; ships with the desktop release, M5); **web** not encrypted at rest — disclosed on the privacy page and in Settings. Per-workspace retention settings; no training on user data (provider settings enforced where available). |
| Compliance | Egypt's Personal Data Protection Law No. 151/2020 and its executive regulations (verify status, cross-border transfer licensing; spike `T0.10-10`, done before M4) are the baseline, because Dawwen stores third-party personal data (staff, clients, suppliers, family: names, phones, WhatsApp messages, meeting recordings, `memory_facts`) and sensitive categories (health and religious practice in `memory_facts` and habits, F7.3) and sends content to US-based AI processors and an EU VPS. Required before M4: a processor register, a data-category map, lawful basis and consent points (F8.4 recording consent, F9.5 opt-in, F3.6 third-party facts) and a third-party erasure procedure (02-architecture §9.5, pending). Owner decision O-R03. |
| Cost | AI cost per active day tracked and capped by a configurable monthly budget with alerts. |
| Platforms | iOS, Android, web (evergreen browsers), Windows, macOS, Linux. Phased (05-roadmap, pending O-R02): web + Android from M0, iOS when O-R02 adds it (recommended: M1a, by M1 exit at the latest), Windows/macOS/Linux packaging in M5. |
