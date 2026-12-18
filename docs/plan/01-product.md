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
   Phased (05-roadmap): from M1 via OS capture shortcuts (app-icon quick actions, Android launcher shortcut, iOS
   App Shortcut / Action button / Siri, Google Assistant shortcut `T1.4-16`, the Android Quick Settings tile with its
   record-only `showWhenLocked` activity `T1.4-07`, `dawwen://capture/voice?autostart=1`), which
   record without unlocking the **app** (D-045) and land in the Inbox (D-067); the OS may still ask for Face ID /
   fingerprint to open the app from a locked **phone** in M1 (verify, SPIKE-12 part A). Recording without unlocking
   the phone on the remaining lock-screen surfaces (widgets, Control Center, Live Activity / `AudioRecordingIntent`)
   arrives in M5 (D-067); the in-app car screen from M2 (D-066); widgets, watch, share sheet
   and desktop hotkey in M5; CarPlay/Android Auto only after a spike shows a realistic
   approval path (D-066). The main record button always saves a capture first (D-035); holding it is push-to-talk and
   releasing saves, while text, meeting and car-mode entries live in a secondary button next to it (D-075). With app
   lock on, recording works while locked; asking «دوّن» in car mode needs one biometric unlock when car mode starts
   (D-087).
2. **Never lose a thought.** Offline-first; audio is kept until processing succeeds.
3. **The agent proposes, the human disposes.** Every automatic decision is explained and undoable;
   risky actions ask first, and anything sent to another person always needs the owner's confirmation (D-033).
   Filing starts cautious and suggests a more autonomous mode only after ~2 weeks / 100 captures (D-032); fields not
   yet calibrated (~300 labels) stay cautious after the switch, and the suggestion says so (D-080).
4. **Everything ladders up.** Each task links to a goal; the app always answers "why am I doing this?".
5. **Egyptian-first, not translated.** Dialect, Franco-Arabic, prayer times, a Saturday week start (D-036) with every day a workday
   by default, 09:00–21:00 (D-097), "بكرة" rolling over at Fajr (D-037), Ramadan, Egyptian holidays (D-041), Egyptian date expressions
   ("بعد بكرة", "آخر الأسبوع", "بعد الضهر") are native features. Religious features are one onboarding choice, on for
   the owner and editable per feature (D-038).
6. **Multi-business by design.** Every object belongs to a workspace (business); every view can be per-business or
   portfolio-wide.
7. **Honest, not naggy.** Nudges are specific and dismissible and arrive only inside the user's windows; the
   default volume is moderate — up to ~12 pushes a day including a confirmation for every capture (D-044) — the
   default nudge window is 09:00–22:00 every day (D-079) and limits nudges only: rituals fire at their own times
   (D-099). The user controls frequency.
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
| Agent («دوّن») | The conversational AI that reads and changes Dawwen's data through typed tools. Named «دوّن», addresses the user with informal «إنت» by default (setting) (D-034); uses the owner's optional `address_gender` for gendered forms, neutral phrasing when unset (D-101). |
| App shell | The navigation frame every screen lives in (F4.7): tabs on mobile (**Today · Inbox · Workspaces · دوّن · أنا**, D-063; the دوّن tab appears when the agent ships in M2), sidebar + command palette on web/desktop, persistent record button. Every destination has one route id and deep link in the F4.7 route map (04-features). |
| Today (النهارده) | The launch screen, assembled from registered cards in a fixed order (F4.7 Today composition contract): status chips, one ritual card for the time of day (brief, check-in, close-day or weekly review), today's plan, Inbox counts, one merged "محتاج انتباه" card, then collapsed extras. Before M2 it shows due and overdue items and the Inbox counts. With the workspace filter set to "كل الشركات" it is the portfolio-wide Today (F8.1). |
| أنا (Me) | The mobile hub for destinations without a tab: **الناس** (people) first, then three groups: **تخطيط** (goals, habits, capacity, time), **تأمل** (reviews, letters), **النظام** (activity, settings). Sidebar sections on web/desktop. |
| First run | The onboarding flow (F4.7, D-064): a < 2-min quick start — name, language and form of address, businesses (Personal auto-created), microphone with a transcript-only test capture that files nothing — then city, work week (default: all seven days are workdays, 09:00–21:00, editable, per-workspace overrides; future tenants pick their own week, D-097), the optional grammatical-gender choice for address (`address_gender` male/female/unset, unset → neutral phrasing, D-101), the religious-features choice (D-038), key people and notifications as progressive setup cards; every step skippable with a stated default, resumable, and finished later from a "كمّل الإعداد" card on Today. A guided voice interview is offered once extraction is reliable. |
| Inbox (الوارد) | The **one** place where things that still need the owner's attention wait. Segments: **Needs review** (محتاج مراجعة: proposals from the confidence policy, F2.9), **Unfiled** (مش متصنّف: items with status `inbox`, F4.2), **Processing** (بيتعالج: captures not yet filed or failed, F1.2), **Notifications** (التنبيهات, F4.3). No other surface is called "Inbox". |
| Notifications (التنبيهات) | Reminders, nudges and system messages delivered in-app and by push; the fourth Inbox segment. |
| Letters (الرسائل) | Generated reading material: monthly letters (F6.4) and voice letters to the future self (F7.5). Not an Inbox. |
| Record button | The persistent capture control: a floating button on every mobile tab (mirrored in RTL), a sidebar button and `Mod+Shift+R` on web/desktop. Tap starts hands-free recording; **holding it is push-to-talk** and releasing saves (D-075). Text, meeting and car-mode entries live in a **secondary button** next to it (a chevron on phones; the sidebar and palette on web/desktop), never behind the hold gesture (D-075). It always saves a capture first; if the speech sounds like a question or command, a one-tap "اسأل دوّن" chip follows (D-035). |
| Command palette | `Ctrl/Cmd+K` on web/desktop: navigate, capture, switch workspace, search. Owned by F3.5 (`T3.5-14`, M2); the shell places it. |
| Capture shortcut | An OS entry point that opens Dawwen straight into recording (quick action, launcher shortcut, App Shortcut / Action button, deep link). |
| Synthetic tenant | A tenant flagged `synthetic=true` holding only generated data; used for demos, latency probes, post-deploy smoke and fixture recording. Its AI spend is capped by its own `scope='ops'` `ai_budgets` row (held **on the synthetic tenant**, so its usage and budget stay in one RLS scope) and its own OpenRouter key, never by the owner's $50 cap or the $75 prod-key backstop; ops spend has its own $10/month cap and OpenRouter key (D-084, 06-quality §2.7.1). |

## Feature catalog (all in scope, D-010)

Feature IDs are stable. Each epic has its own spec file in `features/`.

| Epic | File | Features |
|---|---|---|
| **E0 Foundations** | `features/E0-foundations.md` | F0.1 Monorepo & tooling · F0.2 Design system (RTL/LTR, theming, Arabic typography) · F0.3 i18n (ar/en) · F0.4 Auth & tenancy (multi-tenant ready, single user) · F0.5 Local-first sync · F0.6 Infra (Coolify, Docker Compose, backups; D-009) · F0.7 CI/CD & releases (web, stores, desktop) · F0.8 Observability & cost tracking · F0.9 Settings & AI model configuration UI · F0.10 Data export/import & account deletion |
| **E1 Capture** | `features/E1-capture.md` | F1.1 In-app voice recording (push-to-talk, hands-free) · F1.2 Offline capture queue · F1.3 Text & quick capture · F1.4 Home/lock-screen widgets (iOS, Android) — capture shortcuts and lock-screen recording "lite" first (D-067) · F1.5 Watch capture (Apple Watch, Wear OS) · F1.6 Share sheet / share intent · F1.7 Email-in capture · F1.8 Desktop global hotkey & tray (Tauri) · F1.9 Car mode (hands-free, voice-only) — in-app car screen + Siri/Google Assistant shortcuts first, CarPlay/Android Auto only after a spike (D-066) |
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
| Privacy | Encryption at rest, scoped per surface: **server** always (LUKS volumes, encrypted backups, envelope-encrypted `tenant_secrets`; 02-architecture §9.1); **native mobile** SQLCipher database + OS file protection for audio per 02-architecture §9.1: the capture queue directory uses iOS `NSFileProtectionCompleteUntilFirstUserAuthentication`, because lock-screen capture and background upload must read and write it while the phone is locked (so queued audio is readable by the OS after the first unlock since boot until it is uploaded and deleted); files not needed in the background (exports, cached TTS) use `NSFileProtectionComplete` (per-directory class set by a config plugin, verify in SPIKE-05); the privacy page states this distinction; **desktop** SQLCipher with the key in the OS keychain (verify Tauri/PowerSync support, SPIKE-01; `T0.5-16`, M1, because desktop shells ship from M0, D-013) — until `T0.5-16` passes, desktop is **disclosed as not encrypted at rest** (privacy page and Settings), and if SPIKE-01's desktop leg fails the fallback is OS full-disk encryption (FileVault / BitLocker / LUKS), disclosed in Settings, with app-level encryption revisited later (D-094); **web** not encrypted at rest — disclosed on the privacy page and in Settings. **App lock** (biometric/passcode) on by default after 5 min in background; capture without unlock stays possible and shows no data (D-045, D-067). **Retention:** raw audio 30 days after successful processing (per-workspace setting), future-letter audio until delivery + 1 year unless pinned (D-046); agent conversations 1 year (D-047); **meeting audio cannot be pinned** and follows the 30-day audio rule, while transcripts, decisions and action items are kept (D-089). **AI providers:** never providers that train on prompts; third-party content (forwarded WhatsApp/email, others' meeting audio) only to zero-data-retention providers (D-027). Prompt/response bodies are not logged by default; owner opt-in, encrypted, purged after 7 days (D-030). Push notifications show full content by default, with a minimal-content setting (D-043). **Sensitive facts** (D-090) are excluded from AI context by default, with a per-fact "AI may use this" opt-in that routes only to zero-data-retention providers (D-102). **Off-app delivery** (email / WhatsApp-to-self, D-048) is link-only; the monthly letter may optionally include its text, while future letters and Wrapped are always link-only and never carry audio (D-103). **New devices:** a device signed in by email magic link alone is restricted for 24 h or until a passkey/approval (no account export, deletion or WhatsApp credentials), and a setting can require passkey/approval outright (D-109). **Failed or stuck captures:** the owner's own audio is kept until processed or discarded by the owner; third-party audio is purged after 30 days (D-110). **Backup outage:** availability first, capture never stops (D-111); the owner runs a monthly restore drill (~15 min, D-112). |
| Compliance | Egypt's Personal Data Protection Law No. 151/2020 and its executive regulations (verify status, cross-border transfer licensing; spike `T0.10-10`, done before M4) are the baseline, because Dawwen stores third-party personal data (staff, clients, suppliers, family: names, phones, WhatsApp messages, meeting recordings, `memory_facts`) and sensitive categories (health and religious practice in `memory_facts` and habits, F7.3) and sends content to US-based AI processors and stores it on the owner's self-hosted Coolify server (location recorded in 02-architecture, verify) with encrypted off-site backups in Backblaze B2 (D-019). Required before M4: a processor register, a data-category map, lawful basis and consent points (F8.4: a one-time recording-consent warning in settings, the owner's responsibility, D-054; F9.5 opt-in; F3.6 facts only as suggestions the owner accepts, never health/religion/politics, D-052; such sensitive facts are stored only by the owner's explicit, confirmed act, marked sensitive and never suggested, D-090) and a third-party erasure procedure (D-053; 02-architecture §9.6) whose WhatsApp opt-outs and erasures apply across all of the tenant's Dawwen WhatsApp channels, Cloud API and bridge (D-088). **No legal review is budgeted (D-055):** compliance rests on this privacy design and the `T0.10-10` self-assessment; the risk is tracked as R-20 in 05-roadmap. |
| Cost | AI cost tracked per task and day and capped at **$50 per tenant per month** (alerts at 50/80/100 %), then degraded to cheaper models; capture never stops (D-026); TTS uses an in-envelope voice everywhere, and the morning-brief voice is upgraded to premium only when a named cost lever pays for it (D-105). WhatsApp spend has a separate $10/month cap (D-059). CI evals have their own $15/month budget (D-029); a run that would exceed it asks the owner for one-click approval, otherwise it defers to next month or runs a reduced eval (D-083). Ops spend (production latency probe, post-deploy smoke, staging demos) has a separate **$10/month cap** on its own OpenRouter key and a `scope='ops'` `ai_budgets` row on the synthetic tenant, outside the owner's cap and never on the prod key (D-084, 06-quality §2.7.1); probe counts are sized to fit that cap (D-113). |
| Notifications | Moderate by default: up to ~12 pushes/day, a confirmation for every capture, nudges only inside the user's windows, default **09:00–22:00 every day** (D-044, D-079); this window limits nudges only, and rituals fire at their own times (morning brief 08:00, close-the-day, weekly review; D-099); full content by default (D-043). **Ritual pushes** (morning brief, close-the-day, weekly review) are always reserved; after a few capture confirmations the rest batch into one "N more saved" push or show silently in-app (D-077). Reminders, nudges and rituals go to **all the owner's devices** and dismissing on one clears the others; capture confirmations go only to the capturing device (D-078). **WhatsApp captures get no extra push**: the in-chat "saved" reply with Undo is that channel's confirmation (D-076). |
| Platforms | iOS, Android, web (evergreen browsers), Windows, macOS, Linux — **all from M0** (D-013) — with **native iPad and Android-tablet layouts** (adaptive two-pane) in scope and tested (D-100); the owner dogfoods on both iPhone and Android, which are the reference devices (D-017). Desktop builds ship unsigned for now (D-016); desktop-native surfaces (global hotkey, tray, auto-update channels) arrive in M5. |
| Observability | Logs, traces, metrics, dashboards and alerts from M0 (D-013); errors and crashes in self-hosted GlitchTip; a free external uptime checker (D-022). |
