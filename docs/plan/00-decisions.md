# 00 · Decision log

Every decision that needs a human is recorded here. **Decided** items are binding for the whole plan.
**Open** items must be answered by the owner before the dependent work starts. Agents and reviewers
must never resolve an Open item on their own; they add it to the Open list with options and a recommendation.

## Decided

| ID | Decision | Date | Notes |
|---|---|---|---|
| D-001 | Product name: **Dawwen (دوّن)**, "write it down". | 2026-12-18 | Chosen after a web check; Hader/Mofakra/Fakkarni had conflicts. Trademark check still to do; domain decided in D-014. |
| D-002 | Audience: **owner first, SaaS later.** Single user at launch, but the data model, auth and APIs are multi-tenant from day one. No billing in scope. | 2026-12-18 | Every table carries `tenant_id`; no global singletons. |
| D-003 | App stack: **TypeScript monorepo** (pnpm + Turborepo). **Expo / React Native** for iOS, Android and web. **Tauri** wraps the web build for Windows, macOS and Linux. | 2026-12-18 | Matches owner's other projects (cartsync, aether-council). |
| D-004 | Backend: **self-hosted**. API on Node (framework: **NestJS on Fastify**, D-120; was Hono), **Postgres + Drizzle**, a **local-first sync engine** (engine choice is an engineering decision, see 02-architecture), **S3-compatible object storage** for audio. | 2026-12-18 | |
| D-005 | AI: **OpenRouter** for all LLM / agent tasks, with a **per-task, configurable model registry**. Speech-to-text and text-to-speech go through a **pluggable provider interface**: OpenRouter audio-capable models where good enough, dedicated speech providers as configurable alternatives. Defaults are picked by an Egyptian-Arabic eval set, not by guesswork. | 2026-12-18 | |
| D-006 | Repository: **public**, `github.com/toctive-com/dawwen`, license **AGPL-3.0-only**. | 2026-12-18 | No secrets in the repo, ever. |
| D-007 | UI languages: **Arabic (RTL) + English (LTR)**, switchable at runtime, both first-class from day one. Voice input is Egyptian Arabic, with code-switching (English words) and Franco-Arabic understood. | 2026-12-18 | |
| D-008 | WhatsApp: **both adapters, configurable.** Official **WhatsApp Business Cloud API** is the default; an optional **unofficial bridge (Baileys-style)** adapter exists for personal self-hosting, off by default, with a clear terms-of-service warning. | 2026-12-18 | |
| D-009 | Hosting: **the owner's existing Coolify server** (self-hosted PaaS). Services are defined in a Docker Compose file deployed as a Coolify resource; Coolify's proxy handles TLS. Designed so services can be split later. | 2026-12-18 | Amended 2026-12-18 (was: plain VPS + Docker Compose + Caddy). Coolify API credentials are secrets: never in the repo, docs or CI logs., settles O-A07 |
| D-010 | Scope: **all features** from the ideas list are in the plan (see 04-features). Delivery is phased by milestones. | 2026-12-18 | |

### Delivery & scope (2026-12-18)

| ID | Decision | Replaces |
|---|---|---|
| D-011 | **Builders: the owner supervising AI coding agents.** Human-day estimates are kept only as relative sizing; calendar dates are re-forecast from measured velocity after M0. | O-R01 |
| D-012 | **Milestones are scope-boxed: dates flex.** A milestone ships when its scope and exit criteria are met. Only the M1 filing-quality gate is a hard dogfood gate; later dogfood/adoption gates are advisory metrics. | O-R01, review-c2 Q87 |
| D-013 | **All platforms from the start.** The thin-slice re-baseline (O-R02) is **rejected**: M0 delivers iOS, Android, web and desktop (Windows/macOS/Linux) shells plus the full observability stack. The owner dogfoods on **both iPhone and Android**. | O-R02, review-c1 Q55/56/65 |
| D-014 | **Domains:** production on **`dawwen.toctive.com`** (passkey RP ID, app links, OAuth redirects, email-in). `dawwen.medisync-solutions.com` redirects to it (and may host staging). | O-E0-07 |
| D-015 | **App store accounts:** Apple Developer Program and Google Play Console as the **Toctive organization**; start D-U-N-S/verification now. | O-E0-02 |
| D-016 | **Desktop builds ship unsigned for now** (CI artifacts / GitHub Releases). Code signing is revisited before any public desktop release. | O-E0-03 |
| D-017 | **Reference devices:** the owner's own iPhone and Android phone; no device purchase now. | O-Q02 |

### Infrastructure & vendors (2026-12-18)

| ID | Decision | Replaces |
|---|---|---|
| D-018 | **File/audio storage self-hosted on the server** (S3-compatible: Garage or MinIO, engineering choice). | O-A01 |
| D-019 | **Off-site encrypted backups to Backblaze B2** (Postgres PITR + object storage copies). | O-A02 |
| D-020 | **Email: Resend for sending, Cloudflare Email Routing for receiving** (email-in capture via a routing Worker/webhook). | O-A03 |
| D-021 | **Sync engine: PowerSync Open Edition (FSL) accepted**, run as a separate service; revisit before SaaS. _Note 2026-12-20: Apache-2.0 since 1.28.0 (SPIKE-02)._ | O-A06 |
| D-022 | **Monitoring: self-hosted GlitchTip** (Sentry SDK) for errors/crashes + a **free external uptime checker**. Combined with D-013, the full metrics/logs/traces stack is also in M0. | O-E0-08, O-Q01 |
| D-023 | **Staging** runs as a separate Coolify project on the same server (on `dawwen.medisync-solutions.com` or a subdomain); load and chaos tests run only on ephemeral CI stacks, never on the production host. | O-A08, review Q66/89 |

### AI (2026-12-18)

| ID | Decision | Replaces |
|---|---|---|
| D-024 | **Dedicated paid STT providers allowed**; an Egyptian-Arabic bake-off (OpenRouter audio models vs. ElevenLabs Scribe, Azure ar-EG, Soniox, etc.) picks the default. All stay configurable. | O-AI Q1, O-AI-01 |
| D-025 | **TTS bake-off: Azure + ElevenLabs + OpenRouter audio models**; pick the best Egyptian voice within budget. | O-AI Q2, O-AI-02 |
| D-026 | **Monthly AI cap: $50 per tenant** (alerts at 50/80/100 %), then degrade to cheaper models; **capture never stops**. The seed estimate (~$96–107/mo) is over this cap, so 03-ai must re-pick defaults/caching/batching to fit ~$50 for one heavy user. | O-AI Q3, Q72, O-AI-03 |
| D-027 | **AI data policy:** never use providers that train on prompts; **third-party content** (forwarded WhatsApp/email, meeting audio of others) goes only to **zero-data-retention** providers. | O-AI Q4, review-c1 Q58, O-AI-04 |
| D-028 | **Eval set:** owner's sanitized voice notes + 4+ consenting volunteer speakers; stored privately and encrypted, never in the public repo. Third-party text enters only **paraphrased**; third-party audio only from consenting speakers. | O-AI Q5, Q85, Q91, O-AI-05, O-AI-09 |
| D-029 | **CI eval budget: $15/month.** Smoke eval on PRs; full eval manual/before releases (and on model-default changes). | O-AI Q8, O-AI-08 |
| D-030 | **Prompt/response body logging off by default**; owner opt-in, encrypted, purged after 7 days. Metadata always. | O-AI Q7, O-AI-07 |
| D-031 | **Image understanding (vision) in scope**, gated by eval and the monthly cap. | O-E1-04 |

### Agent behavior (2026-12-18)

| ID | Decision | Replaces |
|---|---|---|
| D-032 | **Filing autonomy:** cautious for the first ~2 weeks / 100 captures, then one suggestion to switch to balanced. | O-E2-04 |
| D-033 | **External sends always need confirmation** (tap; in voice-only contexts a read-back + explicit verb + 5 s cancel, never on tainted runs). No whitelists at launch; revisit with audit data. From the WhatsApp channel itself, bulk (undoable) actions may be confirmed there, external sends may not. | O-E3-01, Q12/63/74, O-AI-06 |
| D-034 | **Persona:** the agent is named **«دوّن»** and uses informal **«إنت»** by default (form of address is a setting); voice gender chosen in the TTS bake-off. | O-E3-03 |
| D-035 | **Main mic button always saves a capture first**; if it sounds like a question/command, show a one-tap "ask دوّن" chip. | review-c2 Q80 |

### Time & culture (2026-12-18)

| ID | Decision | Replaces |
|---|---|---|
| D-036 | **Week starts Saturday** by default (setting). "الأسبوع الجاي" tasks are due by the last workday (Thursday) of next week. | O-E2-02, Q67 |
| D-037 | **"بكرة" day boundary rolls over at Fajr** by default (setting), and the explanation shows it. | O-E2-03 |
| D-038 | **Religious features:** one onboarding choice, **on for the owner**, editable per feature; future users choose for themselves. Includes prayer anchors, Jumu'ah block, Ramadan mode, religious habit templates and Ramadan stats. | O-E5-01, O-E7-02, Q59 |
| D-039 | **Weekly review default: Friday.** | O-E6-01 |
| D-040 | **Ramadan lite** (shifted hours, iftar/suhoor anchors, lighter plans) ships in whichever milestone is live before **Ramadan 1449 (28 Jan 2028, SPIKE-09)**; full mode stays in M6. | O-E7-01, Q68 |
| D-041 | **Egyptian holidays:** built-in maintained list; Islamic holidays from the Hijri calendar; the owner confirms decree moves. | O-E6-02 |
| D-042 | **Weather in the morning brief: opt-in; city derived from device GPS** (coarse location, converted to a city on device; only the city is stored/sent). | O-E5-02 |

### Notifications & privacy (2026-12-18)

| ID | Decision | Replaces |
|---|---|---|
| D-043 | **Push notifications show full content** by default (setting to switch to minimal). | O-A05 |
| D-044 | **Notification volume: moderate** — up to ~12 pushes/day, every capture gets a confirmation push, nudges only in user windows. | O-E3-04, Q60, Q78 |
| D-045 | **App lock (biometric/passcode) on by default**, after 5 min in background; capture without unlock stays possible and shows no data. | review-c1 Q64 |
| D-046 | **Raw audio retention: 30 days** after successful processing (per-workspace setting). **Future-letter audio** is kept until delivery + 1 year unless pinned. | O-A04, O-E7-03 |
| D-047 | **Agent conversations kept 1 year** (setting); excluded from Q&A corpus unless the owner opts in. | O-E3-05 |
| D-048 | **Long personal content (monthly letter, Wrapped, future letters) may be delivered by email and by WhatsApp-to-self**, both opt-in. | O-E6-03 |
| D-049 | **Wrapped cards are shared as images rendered on device** via the OS share sheet; nothing goes through Dawwen's servers. | O-E7-04 |

### People & third parties (2026-12-18)

| ID | Decision | Replaces |
|---|---|---|
| D-050 | **New people are always confirmed** (one tap: create or merge). | Q69 |
| D-051 | **Contacts: system contact picker only**, one person at a time; never read the whole address book. | O-E4-02 |
| D-052 | **Facts about people: suggestions the owner accepts**; health/religion/political facts are never suggested; all included in export and deletion. | O-E3-02, Q84 |
| D-053 | **Erasing a person** removes their profile, contact info, facts and their audio/messages; the owner's own items that mention them are kept with the name redacted. Full purge on request. | Q86 |
| D-054 | **Meeting recording consent is the owner's responsibility:** a one-time warning in settings (with the legal note), no per-meeting step. | O-E8-01, Q81, Q93 |
| D-055 | **No legal review** is budgeted; the plan's privacy design is relied on. (Risk recorded in 05-roadmap.) | O-R03, Q62, Q90 |

### WhatsApp (2026-12-18)

| ID | Decision | Replaces |
|---|---|---|
| D-056 | **Cloud API number: an existing business number** of the owner (which one is chosen at setup; it moves off the WhatsApp app). | O-E9-01, Q95 |
| D-057 | **Agent chat over the official Cloud API is off** until a terms review confirms an owner-only business assistant is allowed; agent chat remains available via the opt-in unofficial bridge. | O-E9-02, Q82, Q96 |
| D-058 | **Unofficial bridge reads only self-chat + replies from people Dawwen messaged** on the owner's behalf; everything else is dropped in memory, never stored. | O-E9-03, Q83, Q97 |
| D-059 | **WhatsApp spend: separate $10/month cap**, shown on the cost dashboard; final value after checking current Egypt prices. | O-E9-04, Q98 |

### Product & UX (2026-12-18)

| ID | Decision | Replaces |
|---|---|---|
| D-060 | **Fonts: IBM Plex Sans Arabic + IBM Plex Sans.** | O-E0-04 |
| D-061 | **Arabic copy tone: light Egyptian** for conversational text, clear MSA for precise labels/settings. | O-E0-05 |
| D-062 | **Western digits (0–9) by default** in the Arabic UI; Arabic-Indic in settings. | O-E0-06 |
| D-063 | **Phone tabs: Today · Inbox · Workspaces · دوّن (agent chat) · أنا.** | O-E4-04 |
| D-064 | **Onboarding: both** — a <2-min quick start + progressive setup cards, and a guided voice interview offered once extraction is reliable. | Q79 |
| D-065 | **Franco-Arabic input is filed with an Arabic-script title**, the original shown below. | O-E2-01 |
| D-066 | **Car mode:** in-app car screen + Siri/Google Assistant shortcuts; CarPlay/Android Auto only after a spike shows a realistic approval path. | O-E1-01 |
| D-067 | **Lock-screen recording without unlock allowed** (recording only; captures land in Inbox). Minimal out-of-app capture (quick actions, shortcuts, deep links) moves early, not M5. | O-E1-02, Q61 |
| D-068 | **External calendars:** read for conflicts; plan blocks are written only to a **separate "Dawwen" calendar**. Google OAuth stays in testing mode for the owner; verification starts before SaaS. | O-E4-01, O-E4-03 |
| D-069 | **Import: Dawwen's own export format plus importers for common apps** (Todoist, Google Keep, Notion). | O-E0-01 |
| D-070 | **Business health pulse uses Dawwen data first** (overdue, waiting-for age, goal progress, time vs. budget, trend); manual KPIs later. | O-E8-02, Q94 |
| D-071 | **Progress tracker:** `docs/plan/progress.html` is generated from the plan files + a tracked status file; tasks can be ticked in the page (saved in the browser) and exported back to the status file; coding agents update the status file as they finish tasks. | — |

### Engineering defaults accepted from reviews (owner may override)

| ID | Decision | Source |
|---|---|---|
| D-072 | Sync uploads are **commands re-executed by core on the server** (not raw row CRUD). | review-c1 Q57 |
| D-073 | **Taint rule:** content from external channels taints a run only where its text enters a prompt; owner's own calendar events don't taint planning runs. | review-c1 Q70 |
| D-074 | **Mobile E2E builds:** fingerprint-cached hybrid (EAS for native shells, JS-only rebuilds on runners), measured and revisited. | review-c2 Q88 |

### Round 2 decisions (2026-12-18, after review rounds 3–4)

| ID | Decision | Replaces |
|---|---|---|
| D-075 | **Holding the record button = push-to-talk** (release saves). Text / meeting / car-mode entries live in a secondary button next to it. | O-E1-05 (F1.1 vs T4.7-02) |
| D-076 | **WhatsApp captures get no extra push**; the in-chat "saved" reply with Undo is the confirmation for that channel. | O-E9-06 |
| D-077 | **Push budget on heavy days:** ritual pushes (morning brief, close-the-day, weekly review) are always reserved; after a few capture confirmations the rest batch into one "N more saved" push or show silently in-app. | O-E3-06 (budget) |
| D-078 | **Reminders, nudges and rituals go to all the owner's devices**; dismissing on one clears the others. Capture confirmations go only to the capturing device. | review-r2 (two phones), O-E4-06 |
| D-079 | **Default nudge window: 09:00–22:00 every day** (editable in onboarding/settings). | O-E3-06 (window) |
| D-080 | **Autonomy suggestion appears at the D-032 point (~100 captures)**; fields not yet calibrated (~300 labels) stay cautious, and the suggestion says so. | O-E2-05 |
| D-081 | **Main external calendars: per-calendar opt-in** for creating/editing events (off by default); anything that notifies attendees needs confirmation (D-033). | O-E4-05 |
| D-082 | **Customer/supplier messages to the migrated business number:** polite auto-reply with the owner's alternative contact + a notification to the owner with the sender; their content is not stored or sent to AI. | O-E9-05 |
| D-083 | **Eval overruns:** CI asks the owner for one-click approval to exceed the $15 eval budget; without approval the run defers to next month or runs a reduced eval. | O-AI-10 |
| D-084 | **Ops AI spend (prod probes, deploy smoke, staging demos): separate $10/month cap** (~30 probe runs/night), shown on the cost dashboard; uses its own OpenRouter key. | O-Q03 |
| D-085 | **Scripted, consented volunteer audio may go to no-training non-ZDR providers** for evaluation; free-form volunteer audio stays ZDR-only. | O-AI-11 |
| D-086 | **Hotfixes skip AI eval gates only when they touch no prompts, models, schemas or AI context**; AI-touching hotfixes still run the smoke eval. | review-r2 (hotfix) |
| D-087 | **Car mode + app lock:** recording works while locked; asking دوّن in car mode needs one biometric unlock when car mode starts. | review-r1 (car mode lock) |
| D-088 | **WhatsApp opt-outs ("وقف") and erasures apply across all of the tenant's Dawwen WhatsApp channels** (Cloud API + bridge). | review-r2 (opt-out scope) |
| D-089 | **Meeting audio cannot be pinned**; it follows the 30-day audio rule. Transcripts, decisions and action items are kept. | review-r2 (pin meeting audio) |
| D-090 | **Sensitive facts (health/religion/politics) may be stored only by the owner's explicit, confirmed act** (e.g. "افتكر إن …" + tap, or typed on the person page); marked sensitive, never suggested, included in export/erase. | review-r2 (D-052 scope), O-E3-07 |
| D-091 | **If SPIKE-15 finds the Coolify server short of headroom: staging runs on demand** (no extra server). | O-A09 |
| D-092 | **Email-in:** `toctive.com` and `medisync-solutions.com` are already on Cloudflare DNS (checked 2026-12-18), so Cloudflare Email Routing (D-020) works as planned. | O-A10 (resolved by check) |
| D-093 | **If unsigned macOS updates lose keychain or microphone grants: use a stable self-signed code-signing identity** on the owner's Macs (not notarized). | review-r2 (macOS), O-A12 |
| D-094 | **If SQLCipher isn't feasible on Tauri desktop early: rely on OS full-disk encryption (FileVault/BitLocker/LUKS), disclosed in settings**; revisit app-level encryption later. | O-A11 |
| D-095 | **Keep the early capture pulls** from the first re-baseline (F1.4 lite in M1, car-mode lite in M2); only the deferrals are undone (D-013). | propagate-E0-E1 |
| D-096 | **Engineering default:** the M1 hard filing gate (D-012) is measured as in 05-roadmap M1 exit 10 (distinct auto-filed items corrected within 48 h ÷ auto-filed items, excluding Needs-review/Unfiled/hand-made items). | fix-r1-delivery |

### Round 3 decisions (2026-12-18, after review rounds 5–6)

| ID | Decision | Replaces |
|---|---|---|
| D-097 | **Owner works flexibly every day.** Default `work_days` = all 7 days; default work hours 09:00–21:00 (editable in onboarding); per-workspace overrides allowed. Future tenants pick their week in onboarding. Supersedes the Sun–Thu 09:00–17:00 engineering default. `time_prefs.work_days` is stored; `weekend_days` is derived (empty by default); the Jumu'ah block comes from D-038, not from the weekend. | review-r1 (work week) |
| D-098 | **"الأسبوع الجاي" is due at the end of next week = Friday** (Sat–Fri week, D-036). Amends D-036's "Thursday" rule. | review-r1 (work week) |
| D-099 | **Rituals (morning brief 08:00, close-the-day, weekly review) fire at their own times**; the D-079 window limits nudges only. | O-E5-07, review-r2 (rituals vs window) |
| D-100 | **Tablet layouts in scope:** native iPad and Android-tablet layouts (adaptive two-pane), added to the D-013 platform set and tested. | review-r1 (tablets) |
| D-101 | **Optional grammatical gender** (`address_gender`: male/female/unset) asked once in onboarding, editable; unset → neutral phrasing; included in export and erasure. | review-r1 (address form) |
| D-102 | **Sensitive facts (D-090) are excluded from AI context by default**, with a per-fact "AI may use this" opt-in (ZDR providers only when opted in). | O-A13 |
| D-103 | **Off-app delivery (D-048) is link-only**; the monthly letter can optionally include its text. Future letters and Wrapped are always link-only; no audio attachments. | O-E9-07, review-r2 (off-app content) |
| D-104 | **No "trust this" button at launch:** external-derived items become trusted only by a hand edit; revisit if audit data shows frequent retyping. | O-AI-13 |
| D-105 | **TTS cost rule:** use an in-envelope voice everywhere; upgrade the morning-brief voice to premium only when a named cost lever pays for it. Never silently exceed D-026. | O-AI-12 |
| D-106 | **AI floor waivers:** the owner may waive **statistical** floors in writing with a follow-up task; **safety floors** (must-confirm, injection resistance, hallucinated reference = 0) are never waivable. | O-Q04, review (AI floors) |
| D-107 | **Interim personal Apple Developer account** only if the Toctive organization enrollment is still pending at M0 exit. | O-R04, review-r2 (Apple interim) |
| D-108 | **Mobile builds:** native builds on free GitHub runners first; EAS for credentials, Submit and Updates; pay for EAS only if measured build times block a milestone. | review-r1 (EAS) |
| D-109 | **New-device restriction:** a device signed in by email magic link alone is restricted for 24 h or until a passkey/approval (no account export, deletion or WhatsApp credentials); a setting can require passkey/approval outright. | review-r2 (new device), O-A14 |
| D-110 | **Failed/stuck captures:** the owner's own audio is kept until processed or discarded by the owner; third-party audio is purged after 30 days. | review-r2 (failed retention), O-A15 |
| D-111 | **Backup outage:** availability first — bounded WAL backlog, then pause archiving with a high-severity alert, fresh full backup when B2 returns; capture never stops. | review-r1 (B2 outage) |
| D-112 | **Restore drill: owner-run monthly** (~15 min) with interactive escrowed keys; keys never stored on the server. | fix-r2-E0-E1 |

### Engineering defaults (round 3; owner may override)

| ID | Decision | Source |
|---|---|---|
| D-113 | Ops probes are sized to fit D-084's $10 cap (fewer routine runs, e.g. ~20/night); the cap wins over the run count. | propagate-delivery |
| D-114 | A date-only "النهارده" said after midnight and before Fajr resolves to the end of the running user-day (next Fajr), consistent with D-037. | O-E2-06 |
| D-115 | If the WhatsApp in-chat ack is off or fails, the capture falls back to the D-044 confirmation push. | propagate-E8-E9 |
| D-116 | Account deletion completes after the retry budget even if a provider is down; that provider is recorded `failed` and the owner is told what to revoke by hand. | fix-r2-E0-E1 |
| D-117 | Future-letter statuses are merged into `reviews.status` (02 owner). | propagate-E6-E7 |
| D-118 | If SPIKE-15 finds Coolify API tokens are team-wide: put Dawwen in its own Coolify team (or a separate scoped token per environment if supported); production deploys stay behind the GitHub environment approval gate. | review-r1 (Coolify tokens) |
| D-119 | Latency/STT ceilings (O-AI-14, O-AI-15): decide only after the T2.3-92/T2.3-97 and T2.1-90 measurements; prefer output-token cuts and the fused STT+extract variant; never silently trade a hard floor for speed or cost — escalate to the owner. | O-AI-14, O-AI-15 |

### Round 4 decisions (2026-12-18)

| ID | Decision | Replaces |
|---|---|---|
| D-120 | **API framework: NestJS on the Fastify adapter** (replaces Hono in D-004). Validation with **zod DTOs via `nestjs-zod`** (zod stays the single schema source shared with `core` and agent tools); the **OpenAPI document is generated** from the zod DTOs and the typed **`packages/api-client` is generated from it in CI** (drift check). The **worker is a NestJS standalone application context** (`NestFactory.createApplicationContext`) reusing the same modules/providers as the API; it serves no public HTTP. | D-004 (Hono) |
| D-121 | **Security and conduct reports go through GitHub's private vulnerability reporting**; no email address is published. The contact in `SECURITY.md` and `CODE_OF_CONDUCT.md` is the private advisory form of the repository. (2026-12-19) | — |

## Open (needs the owner)

| O-xxx | Question | Options | Recommendation | Blocks |
|---|---|---|---|---|
| O-INF-01 | **The Coolify host has no room for Dawwen** (SPIKE-15, 2026-12-23). The host has 16.4 GB RAM, 3.8 GB available, and 14.5 GB of 16 GB swap in use. Prod alone needs ≈ 8.2 GB and the plan ≈ 12.75 GB (02 §8.1.1). D-091 (staging on demand, ops ladder) cannot close the gap. | (a) A separate server for Dawwen, still under the same Coolify as a second server: isolated memory, plan unchanged, monthly cost. (b) Upgrade this host to ≥ 32 GB RAM: one machine for everything, the other projects keep their swap pressure risk. (c) Shrink the other workloads on this host first: no cost, but needs the host audit (T0.6-13) and touches other projects. | (a): Dawwen's isolation and backups (02 §8–9) were designed for a host it does not share with unbounded workloads, and the current swap use already puts every project on the host at risk. | T0.6-02 deploy targets, T0.6-09, T0.6-13, T0.6-19, T0.7-05, T0.8-04, T0.8-16, M0 exit 4 |
