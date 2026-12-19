# 05 · Roadmap

Milestones `M0`…`M7`, their goal, scope, entry/exit criteria and a demo script each; the date-bound Ramadan-lite
slice; the ordering moves applied to the spec task tables; sizing and forecasting; the critical path; parallel
work streams; risks; and the spikes that run first. Scope is expressed in feature IDs from
[04-features.md](04-features.md); the epic specs in [`features/`](features/) own the task-level milestone of every
task. Quality gates referenced here (test suites, eval gates, budgets, DoD) are defined in
[06-quality.md](06-quality.md). Every owner decision this file relies on is Decided in
[00-decisions.md](00-decisions.md) (D-001…D-119, including the owner's last rounds D-075…D-096 and D-097…D-119); this file changes none
of them. Every old `O-…` id that gated roadmap tasks is mapped to its D-id in
[04-features § Open owner decisions](04-features.md#open-owner-decisions); **no question is open** (the former
open ids are mapped to D-097…D-119 in [§ Open questions raised by this file](#open-questions-raised-by-this-file)).

All scope is in (D-010); milestones only order it.

## Principles

1. **Foundation on every platform first (D-013).** M0 delivers iOS, Android, web and desktop (Windows, macOS,
   Linux) shells, staging and the full observability stack. The cycle-1 thin-slice re-baseline (two clients, ops
   deferred to M5, an `M1a` sub-gate) was rejected; features then land one user loop at a time, on all platforms.
2. **Dogfood from M1 checkpoint (a)** on **both** the owner's iPhone and Android phone (D-013, D-017) and the web.
   Every later milestone is judged by the owner's daily use as well as by tests.
3. **Every milestone ends with a demo** — the script below, run **with real models** (not `AI_FAKE`) on **staging**
   (a separate Coolify project, from M0, D-023) against the synthetic demo tenant (its spend on the ops key inside the separate $10/month ops cap, D-084, 06-quality §2.7.1, through the **ring-fenced $0.5/month milestone-demo allowance** that the campaign-month suspension never touches, so the M1 demo and the pipeline sign-off campaign can share a month, 06-quality §2.7); in Arabic first, then the key
   steps again in English, recorded as a video and linked from the release notes. Clock fast-forward steps run on a
   dev build or an ephemeral stack, never on production.
4. **Scope-boxed, dates flex (D-012).** A milestone ships when its scope and exit criteria are met. Exit criteria
   are gates: its features meet the feature Definition of Done for this increment
   ([06-quality § DoD](06-quality.md#10-definition-of-done): only acceptance criteria tagged at or before the
   milestone count, 06-quality §1.6), and no `P0`/`P1` bug is open against its scope. **Only the M1 filing-quality
   dogfood gate is a hard owner gate**; the dogfood and adoption criteria of M2–M4 are **advisory metrics**:
   reported at exit, never blocking.
5. **No calendar dates from person-day math (D-011).** The builders are the owner supervising AI coding agents.
   Sizes are relative effort; dates are forecast after M0 from measured velocity (see
   [§ Sizing and forecasting](#sizing-and-forecasting)). The one date-anchored item is Ramadan lite (D-040).
6. **Expand/contract only.** No milestone ships a destructive migration (F0.7 migration policy).
7. **Decisions are recorded, not assumed.** A new question that needs the owner goes to
   [00-decisions.md](00-decisions.md) → Open with options and a recommendation; it blocks only the tasks it gates.

## Platforms

D-003 (Expo for iOS/Android/web, Tauri for desktop) with D-013 (all platforms from the start):

| Target | From | Notes |
|---|---|---|
| Web (Expo web) | M0 | Evergreen browsers; Playwright on 3 engines. |
| Android (Expo) | M0 dev build; M1 Play internal track (`T0.7-07`) | The owner's Android phone is the reference device (D-017). |
| iOS (Expo) | M0 dev build; M1 TestFlight (`T0.7-07`, needs the organization account active, R-26) | The owner's iPhone is the reference device (D-017); remote push needs the organization account (M1 entry). Apple Developer Program and Play Console as the **Toctive organization** (D-015); D-U-N-S/verification started at M0 start (lead time, verify). |
| iPad and Android tablets (Expo, native adaptive two-pane layouts, D-100) | M0 SPIKE-16 (`T0.2-18`), build config and layout primitives (`T0.2-16`, `T0.2-17`, `T0.7-34`); M1 tablet shell and tests (`T4.7-18`, `T4.7-19`) | `supportsTablet=true`; navigation rail from 600 dp, sidebar and split pane (`ListDetail`/`Pane`) from 1024 dp (`useWindowClass()`, 02 §1); same registries and route map as phone and web; tablet targets run in the nightly matrix, phones stay the per-PR and reference devices (D-017). |
| Windows, macOS, Linux (Tauri) | M0 shell (sign-in, sync, capture screens) as **unsigned** CI artifacts with checksums (`T0.7-26`, D-013, D-016); M1 updater with `beta`/`stable` channels and GitHub Releases (`T0.7-10`) | Global hotkey and tray (F1.8) in M5. Code signing and notarization (`T0.7-20`, M7) before any public desktop release (D-016). |

Every task that says "all clients" delivers on all of these in its own milestone.

## Milestone summary

Regenerated by script from the spec task tables and 03-ai §9 (`tools/build_progress.py` parser rules, retired rows
excluded) in the decision pass of 2026-12-18 (see [04-features § Totals](04-features.md#totals); `plan-lint`, `T0.1-11`,
regenerates this table from M0 on, and M0 exit 10 requires the numbers to match). Sizes are **relative points**
(`S = 1`, `M = 3`, `L = 7`), not days (D-011). The four pending rows of 04-features § Proposed tasks (the golden-set kick-off and the SPIKE-08/09/10 run tasks, all S in M0) are not counted
until the epic owners move them into their task tables (+4 tasks, +4 pts, all M0). The critical-path
column counts only dependencies **inside** the milestone (a dependency on an earlier-milestone task adds no points).

| Milestone | Theme | First usable features | Tasks | Size (pts) | Longest task chain inside the milestone (pts) |
|---|---|---|---|---|---|
| **M0** | Walking skeleton on all six platforms, full ops | F0.1–F0.8 | 138 | 334 | 25 (auth) |
| **M1** | Capture & inbox → voice → filed items, Today (hard filing-quality gate) | F0.9, F0.10 retention, F1.1–F1.3, F1.4 lite (shortcuts, Android Quick Settings tile, Assistant shortcut), F2.1–F2.9, F3.4 undo, F3.5 keyword, F4.1–F4.5, F4.7, F5.6 core, F7.2 Ramadan lite (date-bound); desktop release pipeline; evals | 320 | 744 | 36 (eval harness → extraction → confidence policy → explain-why); 43 from project start |
| **M2** | Agent + daily loop | F1.9 lite, F3.1–F3.3, F3.6, F3.7, F4.6 read, F5.1–F5.5, F5.7 | 261 | 563 | 30 (busy interface → capacity → plan → close-day → postponement) |
| **M3** | Week, goals, portfolio | F6.1–F6.3, F6.5, F7.1, F7.3 (breakdown), F7.4, F8.1, F8.2, F8.5; F4.6 write (Dawwen calendar, per-calendar opt-in, CalDAV; D-068, D-081) | 175 | 379 | 27 (period → capacity → weekly review) |
| **M4** | Delegation, meetings, WhatsApp | F8.3, F8.4, F9.1–F9.6 | 117 | 249 | 20 (diarization → meeting review) |
| **M5** | Capture everywhere | F1.4–F1.9 (full) | 68 | 170 | 17 (watch apps) |
| **M6** | Seasons, full Ramadan mode, habits, reflection | F6.4, F7.2, F7.3 (habits), F7.5, F7.6 | 88 | 186 | 24 (month pack → Wrapped) |
| **M7** | Portability, compliance, public listing | F0.10 (export/import/deletion), F0.7 (store compliance, desktop signing), F4.6 Google verification (`T4.6-18`) | 17 | 55 | 20 (export → import → id-remap → round-trip tests) |

## Ordering moves against the spec tables

The re-baseline of review cycle 1 is withdrawn (D-013); the spec task tables' milestones stand. The moves that
decisions or consistency fixes still required are **applied in the specs** (04-features C-9):

| Task(s) | Milestone | Reason |
|---|---|---|
| `T1.4-02` capture deep links with `autostart` | M5 → M1 | Minimal out-of-app capture moves early (D-067); core of F1.4 lite with `T1.4-12…14`. |
| `T1.9-01`, `T1.9-02`, `T1.9-03` car screen, VAD auto-stop, bundled spoken confirmations | M5 → M2 | In-app car screen (D-066) as F1.9 lite (+ `T1.9-11` tests); CarPlay/Android Auto only after a spike shows an approval path. |
| `T3.5-14` command palette (single owner; `T4.7-05` retired) | M1 → M2 | One owner and one milestone for the palette (C-13). |
| `T9.1-01` WhatsApp adapter types | M4 → M3 | C-2. |
| `T0.5-11` Recently deleted + restore | stays M1 | `T2.7-07` (M1) depends on it (C-12). |
| Ramadan-lite slice (`T7.2-01`…`-05`, `-07`, `-21…-25`) | → M1, date-bound | D-040; see [§ Ramadan lite](#ramadan-lite-d-040). `T7.2-26` (lighter plans) is M2 because it needs F5.1. |
| `T0.7-26` unsigned desktop build-and-publish (split from `T0.7-10`), `T0.7-21` desktop E2E harness | M1 → M0 | C-25 (D-013); `T0.7-10` keeps the updater and channels in M1. |
| `T3.4-93` untrusted-text rule, **extraction part** (03-ai §9: delimiting library, provenance-aware slots for `extract.items`, output validators) | M1 | C-23: extraction of forwarded/external text needs them in M1 (06-quality §10.2 #8). `T3.4-92` (brief/nudge part) stays M2 and depends on `T3.4-93`. Applied in 03-ai. |
| `T3.1-10` ↔ `T4.7-08` cycle | — | C-26: only `T4.7-08` → `T3.1-10` remains. |

**Applied in the specs (checked 2026-12-18).** `T5.3-01` `postponeItem` is M1 (C-24: it carries the plan-independent F5.4
predicate clauses for `T4.5-02`/`T4.5-16`; `T5.4-01` in M2 adds the committed-plan clause) and the Depends-on cell of
`T2.3-01` lists `T3.4-93` (C-23). **One item is still pending:** the four rows of 04-features § Proposed tasks must move
into their epic tables, `T2.1-99` golden-set recording kick-off (E2, split from `T2.1-95`, D-085 consent form), the
SPIKE-08/09/10 run tasks `T3.5-30` (E3; renumbered from the proposed `T3.5-20`, which E3 now uses for the `local_search` indexer), `T5.6-11` (E5) and `T4.3-20` (E4), all M0 (the SPIKE-04 run `T3.1-22` is already an E3 row; `T4.3-20`, not `T4.3-19`, which is E4's delivery-targets task). Until then they are not in `progress.html`,
not in the M0 velocity sample and not in the totals, and the spike-dependent tasks name the spikes only in prose (C-31). This file does not own the epic task tables, so it cannot move them; they stay defined in 04-features § Proposed tasks (the single place that holds their id, size, dependencies and milestone) until each epic owner inserts its row, after which the totals become **1,187 tasks / 2,681 points** (M0 +4 tasks / +4 pts) and `tools/build_progress.py` regenerates `progress.html` (M0 exit 10 requires the equality).

## Sizing and forecasting

**No calendar dates are derived from person-day estimates (D-011).** Sizes are relative points; the build is done
by the owner supervising AI coding agents, whose throughput is unknown until it is measured.

- **Measure during M0.** Velocity = points of tasks marked `done` in `status.json` (D-071) per week, per stream,
  with the owner's review time recorded as the expected bottleneck (every agent PR is reviewed by him, 06-quality
  §10.1). M0 (253 pts) is the calibration sample (+4 pts once the four pending M0 rows land).
- **Forecast at M0 exit, re-forecast at every milestone exit.** `weeks ≈ remaining points ÷ measured points per
  week`, floored by the longest chain of the milestone. The forecast is published in this section with its date and
  the velocity it used; it is a planning aid, not a commitment (D-012).
- **Ramadan lite is the only date that constrains scope** (D-040): the forecast checks that a build carrying it is
  live on the owner's phones by 2027-12-29.
- **No release date is promised externally before M1 exit.**

Relative size per milestone (points): M0 334 · M1 744 · M2 563 · M3 379 · M4 249 · M5 170 · M6 186 · M7 55
(total 2,680, 1,184 tasks). M1 is the largest milestone because it carries the capture loop, the understanding pipeline, the
golden-set evals and the hard gate.

## Milestones

Each milestone below lists: **Goal**, **Scope** (first-usable features, then increments of earlier features),
**Entry** (what must be true to start), **Exit** (measurable gate), **Checkpoints** (build order inside the
milestone), **Demo script**, and **Decisions relied on**.

### M0 — Walking skeleton on all six platforms

**Goal.** A signed-in owner can create a row offline on iOS and Android (dev builds), on the web and in the desktop
shell on Windows, macOS and Linux, see it sync to Postgres and back to the other clients, with RLS enforced; the
production and staging stacks run as Coolify resources with backups to Backblaze B2 and a proven restore; logs,
traces, metrics, dashboards, alerts and error tracking are live; every screen renders correctly in Arabic (RTL) and
English (LTR).

**Scope.** Every M0 task of the specs (119 tasks, 253 pts): F0.1; F0.2 (tokens, component batches, RTL utilities,
theme, a11y layer, web visual regression); F0.3; F0.4 (magic link + 6-digit code, passkeys with RP ID
`dawwen.toctive.com` (D-014), JWT, RLS, owner bootstrap, client auth on all platforms, security suites); F0.5 (command
framework with server re-execution of uploaded commands (D-072), sync codegen, upload applier, conflict matrix, web
OPFS; PowerSync Open Edition as a separate service, D-021); F0.6 (Coolify resources for **production and staging**
(D-009, D-023), self-hosted S3-compatible storage (Garage or MinIO, D-018), pgBackRest with off-site encrypted copies
to Backblaze B2 (D-019) with an **availability-first outage policy** (bounded WAL backlog, then archiving pauses with a high-severity alert and a fresh full backup when B2 returns; capture never stops, D-111) + the **owner-run monthly restore drill** (~15 min, interactive escrowed keys, never stored on the server, D-112), secrets in Coolify, never in the repo); F0.7 (CI, web E2E, server images,
tag-triggered production deploy and `main` → staging with health gate and auto-rollback, migration safety, web
release, unsigned desktop shell artifacts (D-016)); F0.8 (pino structured logs with the PII redactor, traces through
pg-boss jobs, metrics, the telemetry stack and dashboards, alert rules (`T0.8-04`, `T0.8-05`), external uptime +
backup heartbeat via a free external checker (D-022), `ai_usage` write path, scrub tests). From 03-ai: `T0.9-90`,
`T0.9-91`, `T0.9-92`, `T0.8-90` (CI eval key with the $15/month limit, D-029), `T2.1-91`, `T2.1-92`, `T2.3-90`,
`T3.4-90`. Unsigned desktop build-and-publish (`T0.7-26`) and the desktop E2E harness (`T0.7-21`, Q-02). Probe
credential for CI smoke, rollback drill and the probe (`T0.4-16`; 06-quality §2.7.1). Spike runs needed at
M1 entry: SPIKE-08 (`T3.5-30`), SPIKE-09 (`T5.6-11`), SPIKE-10 (`T4.3-20`), all proposed S tasks (04-features § Proposed tasks).
Schema registry merge (`T0.5-17`, 02-architecture §2.14.4). Plan tooling: `plan-lint` (`T0.1-11`) extending
`tools/build_progress.py` (D-071), including the untagged-AC rule, the F-id-in-dependency rule and the rule that a
Depends-on cell with text but no task id is an error (04-features C-27, C-31), and the post-merge tracker workflow
(06-quality §10.1 #13) whose docs-only commits must not rebuild images, run the desktop matrix or redeploy staging
(06-quality §6.1). The **E0 acceptance-criteria tag pass is merged before the first E0 feature PR** (06-quality §1.6). **Tablet foundations (D-100):** SPIKE-16 (`T0.2-18`, first), adaptive layout primitives `T0.2-16` (`useWindowClass()`, `ListDetail`/`Pane`) and tablet build/test targets `T0.7-34`. The golden-set recording flow starts (`T2.1-99`, proposed S:
recording app/flow, volunteer consent form with the D-085 clause: **scripted** consented volunteer audio may go to
no-training non-ZDR providers for evaluation, **free-form** volunteer audio stays ZDR-only; volunteer recruitment;
calendar-time path; owner + 4 or more consenting volunteer speakers, stored privately and encrypted, D-028). The
210-sample set and annotation stay in M1 (`T2.1-95`).

**Entry.**
- Spikes SPIKE-01 (all six platforms), SPIKE-02, SPIKE-03, SPIKE-07, SPIKE-13, Q-01 (telemetry, GlitchTip and staging
  footprint on the Coolify server) and Q-02 (Tauri E2E driver) scheduled in the first two weeks
  (see [§ Spikes first](#spikes-to-run-first)).
- Store-account enrollment for the Toctive organization started (D-015, `T0.7-29`); status and dates recorded in
  `docs/ops/store-accounts.md`. An interim personal Apple Developer account is opened only if the organization enrollment is still pending at M0 exit (D-107). Until the Apple account is active, the iOS dev build runs on the simulator and on the
  owner's iPhone with a personal development team (verify the limits; no push, risk R-26).
- Email transport: Resend for production magic links (D-020; 04-features C-8); dev and CI use a local mail catcher.

**Exit.**
1. `pnpm i && pnpm dev` on a fresh clone renders the seeded Arabic workspace list in < 5 min (F0.1 AC1).
2. Offline create on the iOS and Android dev builds, on the web and in the desktop shell → reconnect → the row on
   every other client in < 5 s; conflict cases from 02-architecture §3.4 pass as integration tests.
3. Cross-tenant fuzz suite green (no row of tenant B readable or writable as tenant A via API, sync or SQL role).
4. Production reachable over HTTPS on `dawwen.toctive.com` through the Coolify proxy; staging live as a separate
   Coolify project (D-023), or started on demand if SPIKE-15 finds the host short of headroom (D-091); restore drill from the B2 copy passed once with RPO ≤ 5 min, RTO < 2 h (run by the owner with interactive escrowed keys, D-112; the monthly cadence starts here); external
   uptime and backup-heartbeat alerts proven once by a drill.
5. One request id followed through logs and one trace from API → pg-boss job → fake provider call in the
   telemetry backend; dashboards live; every F0.8 alert rule fired once in a drill; a test error reaches GlitchTip;
   scrub tests green.
6. CI: lint, typecheck, unit, integration (real Postgres), Playwright web E2E in ar + en, desktop shell smoke on 3
   OSes (Q-02; launch-and-render everywhere, and sign-in and sync on Windows/macOS through the tunnel to a Linux-job stack or, if Q-02 rejects it, on Linux only with a manual checklist for the other two: 06-quality §2.7 "CI backend topology"); required checks protect `main`; `main` → staging and tag → production deploys with health gate and
   auto-rollback proven once (rollback drill against the synthetic tenant); no Coolify credential appears in any
   log (D-009).
7. RTL/LTR visual baselines exist for every M0 screen on **web**; native screenshot baselines follow with
   `T0.2-13` (M1).
8. Desktop shells for Windows, macOS and Linux build in CI as unsigned artifacts with checksums (D-016) and install
   on the owner's machine with the documented Gatekeeper/SmartScreen step.
9. **Schema freeze v1** (02-architecture §2.14.4): the `T0.5-17` registry is complete — every table of 02 §2.2–§2.13
   and §2.14.3 has a registry entry (sync scope, merge policy, RLS variant, owner column, retention row) and the CI
   check passes; **zero** "Proposed"/"*Proposed*" schema markers remain in 02 or any epic spec (each is merged into
   02 or retired; 02 §2.14.4 reports none open, and the epic-side markers are tracked per file in 04-features C-30);
   SPIKE-02 passed including the sync **windows** (e.g. `calendar_events` −60…+60 days,
   `item_postponements` 400 days) and **child-table filters** on the denormalized `user_id` owner column (02 §2.1).
   Later milestones only add what the register already lists (expand-only).
10. **Plan hygiene:** every AC in all ten epic files carries a milestone tag (06-quality §1.6; 04-features C-14: E0
    first, as a gate before the first E0 feature PR; E6–E9 are done) and
    `plan-lint` (`T0.1-11`) fails on an untagged AC, an `O-*` id cited in a spec that is neither in the "Replaces" column of
    00-decisions nor listed in its Open list (all old ids are decided, 04 § Open owner decisions), a task depending on a later-milestone task,
    and a Depends-on cell that has text but no task id (other than `—`). **Feature ids in "Depends on" cells (C-27):**
    a bare F-id fails in rows tagged M0 or M1 (today: none in M0, 38 rows / 50 occurrences in M1 to convert to task
    ids); in later-milestone rows it warns and must reach zero before that milestone's entry. A deliberately
    feature-level edge is written `soft: F4.1`, is ignored by the closure check on purpose and is listed in the
    `plan-lint` report. `build_progress.py --check` counts match 04 § Totals (retired rows excluded), and `progress.html`
    equals the regenerated output.
11. The probe credential (`T0.4-16`; `devices.scope='probe'` merged into 02 §2.2 under exit 9) authenticates the
    post-deploy smoke and rollback drill, and its refusal test for non-synthetic tenants is green (06-quality
    §2.7.1).

**No chaos or k6 clause in M0.** The chaos/durability suite (`T0.6-14`) and the k6 budget job (`T0.6-10`) are M1 tasks, so
the 06-quality §10.3 chaos and k6 clauses start at **M1**; M0's durability evidence is exit 4 (restore drill from the B2
copy) and exit 6 (rollback drill).

**Checkpoints.** (a) repo + CI + Compose dev → (b) Postgres + RLS + auth API → (c) PowerSync + one synced table →
(d) all six clients signed in → (e) Coolify production + staging + backups + restore drill → (f) telemetry stack,
alerts, GlitchTip, uptime checker.

**Demo script.**
1. Fresh clone on a laptop: `pnpm i && pnpm dev`; open the web app; it opens in Arabic, RTL, seeded workspaces
   "مطعم زايد", "Toctive", "شخصي".
2. Sign in by magic link (6-digit code) on the web app, the iPhone and Android dev builds and the macOS desktop
   shell.
3. iPhone in airplane mode: create a row "اتصل بالمورد بكرة"; switch the language to English at runtime; the layout
   mirrors without restart.
4. Airplane mode off: the row appears on Android, web and desktop in < 5 s.
5. Follow the write's trace in the telemetry backend (api → job); show the redacted log line (ids only).
6. Show the latest restore-drill report, the backup heartbeat in the external checker and a fired alert.

**Decisions relied on.** D-009, D-013, D-014, D-015, D-016, D-018…D-023, D-026…D-030, D-060…D-062, D-071,
D-072, D-074, D-083 (eval overruns), D-085 (volunteer consent form), D-086 (hotfix tag prefix and gate exemption in
the deploy workflow), D-091, D-092, D-093, D-100 (tablet foundations), D-107 (interim Apple account), D-108 (native builds on free GitHub runners first; EAS for credentials, Submit and Updates; paid EAS only if measured build times block a milestone), D-111, D-112, D-118 (if SPIKE-15 finds team-wide Coolify tokens).

### M1 — Capture & inbox → voice → filed items, Today

**Goal.** The owner captures by voice or text on his iPhone, his Android phone and the web, offline or online, and
from a locked phone in ≤ 3 s through a capture shortcut (Face ID / fingerprint counted where the OS requires it); Dawwen transcribes, splits multi-item notes, resolves
Egyptian dates, routes to the right business/project/people, applies the confidence policy (**cautious** for the
first ~2 weeks / 100 captures, D-032; the one suggestion to switch to balanced then names the fields still learning, D-080), explains why and undoes in one tap. Defaults are chosen by the golden-set
bake-off (D-005, D-024). He opens the app on **Today**, gets reminders, and uses it daily.

**Scope.** Every M1 task of the specs (302 tasks, 708 pts).
First usable: F0.9 (settings shell, language & region, time & prayer, AI model
UI, speech-provider keys, privacy & budget), F0.10 retention (`T0.10-01`; raw audio kept 30 days after successful
processing, D-046), F1.1, F1.2, F1.3, F1.4 lite (`T1.4-02`, `T1.4-07`, `T1.4-12…14`, `T1.4-16`: quick actions, Android launcher shortcut,
Android Quick Settings tile with a record-only `showWhenLocked` activity, iOS App Shortcut / Action button / Siri,
Google Assistant shortcut, lock-screen recording without unlock that lands in the Inbox, D-066, D-067), F2.1–F2.9 (Franco input filed with an Arabic-script title, D-065; Saturday week start,
D-036 with "الأسبوع الجاي" due **Friday**, D-098; every day a workday, 09:00–21:00 by default, D-097; "النهارده" before Fajr resolves to the end of the running user-day, D-114; Fajr day rollover, D-037; optional `address_gender`, D-101), F3.4 undo engine, F3.5 keyword search, F4.1, F4.2, F4.3 (pushes with full content
by default, D-043, moderate volume with ritual pushes always reserved and extra confirmations batched, D-044, D-077; reminders, nudges and rituals to all the owner's devices, confirmations to the capturing device, D-078; default nudge window 09:00–22:00, which limits nudges only while rituals fire at their own times, D-079, D-099), F4.4 (new people always confirmed, D-050), F4.5 list, F4.7 (tabs per
D-063, native iPad and Android-tablet shell `T4.7-18` and tablet tests `T4.7-19`, D-100, Inbox, Today card registry, first run per D-064 with the religious-features choice on for the owner, D-038),
F5.6 (prayer computation, location, anchors). Pulled into M1 by C-24 (E5 retags it): `T5.3-01` `postponeItem`
with the plan-independent predicate clauses. 03-ai `T3.4-93` (untrusted-text rule, extraction part: delimiting
and provenance-aware slots for `extract.items`, output validators, C-23). Ops:
production latency probe `T0.8-14` and ops spend isolation `T0.8-18` (06-quality §2.7.1). Increments: F0.2 native screenshots (`T0.2-13`), F0.4 envelope
encryption, app lock on by default (D-045), OAuth, devices screen, F0.5 Recently deleted (`T0.5-11`), SQLCipher on
native (`T0.5-12`) and desktop (`T0.5-16`; if SPIKE-01's desktop leg fails, the fallback is OS full-disk encryption
(FileVault / BitLocker / LUKS) disclosed in Settings, D-094; until then desktop is disclosed as not encrypted at rest), sync telemetry, F0.7 EAS / TestFlight / Play internal /
OTA (**code-signed**, `T0.7-08` after the Q-05 spike; 06-quality §6.2.1), the desktop updater with `beta`/`stable` channels (`T0.7-10`; unsigned artifacts ship since M0 via `T0.7-26`,
D-016), the device harness (`T0.7-22`), F0.8 cost
rollups, Usage UI, client crash reporting to GlitchTip (`T0.8-06`, D-022), 03-ai `T2.1-90`/`T2.1-93`/`T2.1-95`/
`T2.3-91` (bake-off with paid STT providers allowed, D-024; golden set; eval harness), `T4.6-01` (calendar spike for
M2). **Ramadan lite** (F7.2 slice, D-040) is tagged M1 but bound by its own date, not by M1 exit
([§ Ramadan lite](#ramadan-lite-d-040)).

**Entry.** M0 exit. SPIKE-08 (`T3.5-30`), SPIKE-09 (`T5.6-11`, also the source of the Ramadan 1449 date for
D-040) and SPIKE-10 (`T4.3-20`) done — all M0 tasks (proposed; they join the epic task tables in the pass that
fixes C-31, until then the ids are reserved in 04-features § Proposed tasks). Volunteer speakers for the golden set
recruited and the recording flow live (`T2.1-99`, M0; D-028). Q-02 has reported which CI backend topology the
Windows/macOS jobs use (06-quality §2.7).

**Store accounts and the iPhone (T0.7-29, T0.7-07; risk R-26).** The Toctive **Apple organization account must be
active before checkpoint (a) starts its TestFlight build**, because iOS push needs an APNs key and the Push
Notifications capability, which the free personal team does not provide (verify), and TestFlight (`T0.7-07`) is
blocked on `T0.7-29`. Check date: the account status is reviewed at **M0 week 6** and again at M0 exit (D-U-N-S lead
time is unknown, verify); if it is not active at M0 exit, R-26's contingency applies. What iPhone dogfood looks like
**without** the organization account: the M0 dev build signed with the personal team (7-day profile, re-installed
weekly, verify) carries capture, the offline queue, capture shortcuts and **local** scheduled reminders (local
notifications need no APNs). It has **no remote push**: capture-confirmation pushes, nudges, rituals and cross-device
dismissal (D-078) reach the Android phone only, and the iOS legs of SPIKE-10 that need APNs and the F4.3 iOS push
registration and delivery work wait for `T0.7-07` (they depend on it by id; the E4 owner adds the dependency, and
splits the SPIKE-10 iOS remote-push leg out of the M0 task `T4.3-20` into an M1 task that depends on `T0.7-07`,
because an M0 task cannot depend on an M1 task). M1 exit 8's reminder check on the iPhone may be met with local
notifications, but remote push to the iPhone is verified through TestFlight **before M1 exit**, so the organization
account is a hard prerequisite of M1 exit. Whether the owner opens an interim personal Apple Developer account
meanwhile is decided (D-107): an interim personal Apple Developer account is opened only if the organization enrollment is still pending at M0 exit.

**Checkpoint (a) prerequisites (first work inside M1, not entry conditions).** These spikes are carried by M1 tasks
and run first in M1, before any checkpoint (a) feature work that depends on them: SPIKE-05 (`T1.1-01`, `T1.2-02`),
SPIKE-06 (`T0.6-10`), SPIKE-12 part A (`T1.4-13`), Q-03 (`T0.7-03`) and Q-04 (`T0.7-22`, device harness on the
owner's phones, D-017; depends on `T0.7-03`).

**Exit.**
1. NFR latency on the **production host** via one sign-off campaign of the synthetic-tenant latency probe
   (06-quality §2.7, ≤ 3 nights, then back to ≈ 20 runs/night in total) with the eval-chosen defaults: a 60 s note → filed
   items **p50 < 10 s, p95 < 25 s** over ≥ 100 non-discarded runs; record button responsive **< 150 ms** on the
   owner's iPhone and Android phone. Probe spend stays on the ops key within its separate $10/month ops cap (D-084). Routine probing plus a campaign do **not** fit it, so the **campaign-month rule** of 06-quality §2.7 applies: that month routine probing and staging AI use are suspended (except the $0.5 milestone-demo allowance, which keeps the M1 demo runnable in the campaign month), the campaign is dispatched in the first week, needs ≈ $5.6 of remaining ops budget (≈ $4.6 campaign + ≈ $0.5 smoke and drills + the $0.5 demo allowance) and is refused by `T0.8-18` below that.
2. Locked phone → recording started through an M1 capture shortcut **≤ 3 s p50** over 20 tries on each phone
   (`T1.4-14`, `T0.7-22`); on the Android phone this includes the **Quick Settings tile** (`T1.4-07`), a 20-try
   result of its own (F1.4 AC 4 is `(M1)`; the E1 owner adds the latency AC). Timing starts at the gesture on the locked phone and **includes** any Face ID /
   fingerprint step the OS requires to open the app from the shortcut (iOS Action button / App Shortcut; Android
   launcher shortcut or Assistant); the app lock (D-045) never adds a step. Recording without unlocking the
   **phone** is required only where the OS allows it in M1 (verify, SPIKE-12 part A; if a no-unlock path such as an
   `AudioRecordingIntent` works on the owner's iPhone, it is the measured path); on every lock-screen surface it is
   an M5 exit for the surfaces that are not in M1 (widgets, Control Center, Live Activity; D-067).
3. Never-lose-a-thought: Maestro airplane-mode and kill-mid-upload suites green on Android, the iOS suite with the
   debug offline switch (run through the CI backend topology of 06-quality §2.7, or as the manual iOS checklist if its
   fallback applies) plus the manual iOS airplane-mode checklist; the 3-day offline backlog chaos script drains
   with zero lost captures on the ephemeral CI stack.
4. Golden set v1 (210 samples, 03-ai §6.2) stored privately and encrypted (D-028), baselines recorded for
   `stt.transcribe`, `text.cleanup`, `extract.items`, `extract.datetime`, `route.workspace`; all 03-ai hard floors
   met by the chosen defaults (e.g. date accuracy ≥ 0.90, hallucination ≤ 0.2/min) under
   [06-quality §3.1](06-quality.md#31-eval-statistics). **A floor miss blocks M1** until a fix is merged and the eval
   passes (floors marked † are re-set from the first baseline and are not misses); for a **statistical** floor the owner may instead grant a written waiver (floor,
   observed bound, mitigation, follow-up task, re-test date, recorded in the eval report and the release notes; D-106,
   06-quality §3.1 rule 8); **safety floors** (must-confirm, injection resistance, hallucinated reference = 0) are never waivable. STT bake-off report published and defaults merged by PR.
5. Eval CI gates active per 06-quality §3 within the $15/month CI budget (D-029): smoke on PRs, full slices before
   releases and on default changes; a run that would exceed the month's budget asks the owner for one-click approval
   and otherwise defers or runs reduced (D-083, `T2.3-96`).
6. Undo works for every pipeline action offline and online; explain-why shown for every filed field; keyword search
   finds items offline.
7. AI budget: $50/month cap (D-026) enforced with alerts at 50/80/100 % (proven with a test cap) and the
   degradation ladder switching to cheaper models without stopping capture; month-to-date cost visible on the Usage
   screen.
8. The app opens on Today; the Inbox shows all four segments; reminders fire after a prayer-anchored phrase; app
   lock engages after 5 min in background while capture still works without unlock (D-045, D-067); a fresh install
   completes first-run steps 1–3 in **≤ 2 min median**, **timed by the owner** (stopwatch) on fresh installs on both
   reference phones, at least 3 runs per phone (median of the 6), with the step-duration events (step ids and
   durations only, sign-in reported separately) from the same runs attached to the exit report; a scripted Maestro run
   measures automation speed, not a person's time, so Maestro is used **only for the functional checks**: skip-all
   lands on Today with شخصي and a "كمّل الإعداد" card, and a killed app resumes at the same step (`T4.7-13`).
9. Desktop: unsigned macOS universal build, Windows installer and AppImage/deb/rpm with checksums published as a
   GitHub Release; the updater refuses an invalid updater signature (F0.7 AC5); `beta` and `stable` channels live;
   the install help documents the Gatekeeper/SmartScreen step (D-016).
10. **Hard dogfood gate (filing quality, D-012, definition D-096):** the owner has used Dawwen as his only capture tool for 10
    consecutive working days (the gate window, extended if the minimum sample is missing, below) with a **pooled
    correction rate ≤ 0.20, i.e. ≤ 2 corrected items per 10 auto-filed items**, and filed no `P0`/`P1` bugs in
    the last 5 days. The metric is computed by `T2.8-06` exactly as follows (E2 aligns F2.8 and adds the fixture ACs):
    - **Working day:** a Cairo calendar day that is in the owner's work days (`time_prefs.work_days`, default all seven, D-097) and not in the
      days-off list; the day boundary follows `day_rollover` (D-037).
    - **Denominator (day d):** distinct items of the owner's tenant **auto-filed** on day d — the pipeline set the
      workspace without a Needs-review proposal. Excluded: items that went to Inbox › Needs review or stayed
      Unfiled (they are asks, not filings), items created by hand, `onboarding_test` captures, and every synthetic tenant.
    - **Numerator (day d):** distinct items of that denominator with **≥ 1 correction** (a `corrections` row from the
      owner) to **workspace, project, type, date/time or person** within **48 h** of filing. One item with three
      corrected fields counts **once**. Title-only or wording edits, tag/priority tweaks and Review rejections of
      proposals are not corrections for this gate (they stay in the per-field KPI).
    - **Gate = the pooled ratio** (the D-096 definition: distinct corrected auto-filed items ÷ auto-filed items): the
      sum of the numerators over the gate window ÷ the sum of the denominators, **≤ 0.20**, evaluated 48 h after the last
      day so late corrections count. It is **not** the mean of daily ratios: during the cautious period (D-032) a day can
      auto-file one item, and one correction on it would score 1.0 and by itself break a mean.
    - **Minimum sample.** The gate needs **≥ 50 auto-filed items** in the window (the same N_min logic that
      06-quality §3.1 applies to every AI floor). If day 10 ends below 50, the window **extends one working day at a
      time** (always the last N consecutive working days, N ≥ 10) until the denominator reaches 50, and the exit report
      says "window extended to N days" with the reason. If N reaches 20 working days without 50 auto-filed items the
      gate stays **not passed** ("underpowered"), and the report lists the cause (too few captures, or too much routed
      to Needs review, with the ask reasons).
    - **Reported next to it:** the one-sided 95 % Wilson **upper bound** of the pooled ratio (06-quality §3.1 rule 2),
      so the owner sees how far a pass is from noise; the bound is displayed, it is not the gate. The **daily series**
      (numerator ÷ denominator per day; a day with denominator 0 has no point) is **display only** and never gates.
    - **Fixture AC (E2 adds it to F2.8, `T2.8-06`):** eight days of 10 auto-filed items with 1 correction each plus two
      days of 1 auto-filed item with 1 correction each give a pooled ratio of 10 ÷ 82 ≈ 0.12 and **pass** (a mean of the
      daily ratios would be 0.28 and fail); a fixture with 49 auto-filed items in 10 days reports "window extended", never
      pass.
    - The gate panel on the AI-quality dashboard (06-quality §8.2) shows the pooled ratio, the denominator against 50,
      the Wilson bound, the daily series and pass / fail / extended; the M1 exit report attaches its export.

**Advisory metrics (not gates).**
- Early dogfood from checkpoint (a): days in a row the owner captured only in Dawwen, Inbox load and naming findings
  (filed as `dogfood-capture` issues and triaged before checkpoint (f)).
- **Review burden** (the hard gate's denominator excludes asks, so it cannot see it): computed by `T2.8-06` and shown
  on the same gate panel (06-quality §8.2) as a daily series and 7-day mean: **asks per 10 captures** (Inbox › Needs
  review proposals + new-person cards, D-050, + Unfiled items, per capture of the owner's tenant) and **median
  seconds in Needs review per captured item** (app-side dwell time on review cards, ids and durations only). Target:
  **≤ 3 asks per 10 captures by the end of dogfood week 2**, falling after the D-032 suggestion. A miss is reported
  in the M1 exit report with the top ask reasons (field, confidence band), never blocks; F2.9's `cautious` ask-rate
  ceiling on the golden set (E2 adds the AC, ≤ 40 %) is reported next to it.

11. **Tablets (D-100):** the iPad and Android-tablet targets of `T0.7-34` run the tablet screenshot matrix (ar and en, portrait and
    landscape, split-screen) and the Maestro tab/sidebar flows green (`T4.7-19`), with the navigation rail from 600 dp and the sidebar plus split pane from 1024 dp
    (02 §1) and no stretched phone tab bar.
12. **Work week defaults (D-097, D-098):** a fresh install has all seven days as work days with 09:00–21:00 hours, editable in first run and
    per workspace; "الأسبوع الجاي" resolves to Friday of next week; the F2.4 fixture suite passes on both.

**Checkpoints.** (a) **capture & inbox** (after the checkpoint (a) prerequisites above): recording, offline queue, text capture, capture shortcuts, transcription,
cleanup, extraction into the Inbox with manual workspace assignment, undo, keyword search, app shell, first-run steps
1–3, TestFlight + Play internal builds, SQLCipher on native — the owner starts dogfooding on both phones;
(b) dates/prayer anchors + reminders; (c) routing + people; (d) splitting + confidence policy + Needs review
segment; (e) explain-why, undo, corrections; (f) triage of `dogfood-capture` findings; (g) golden set + bake-off +
defaults; (h) Today + Notifications segment + remaining first-run steps + the hard gate.

**Demo script.** (staging, synthetic demo tenant, real models; iPhone in Arabic, then the key steps on Android)
1. Fresh install: onboarding asks the name and language, creates "Toctive" and "مطعم زايد" next to شخصي, primes the
   microphone and records a test capture that shows the transcript (سمعتك: …) with تمام / امسحها دلوقتي and files nothing (step 3 of first run: no Processing row, no items; the capture is purged within 24 h). The Processing → items flow is shown in steps 3 and 4 below.
2. Phone locked. Press the Action button (iPhone; Face ID if iOS asks) / the launcher shortcut (Android) → "سجّل
   فكرة" → recording starts in ≤ 3 s without unlocking the app; the capture lands in the Inbox and the app shows
   no data while its lock is on.
3. Put the phone in airplane mode. Press and hold record (push-to-talk, D-075; release saves):
   "فكرني بكرة بعد الضهر أكلم أحمد المحاسب بتاع مطعم زايد بخصوص الفواتير، وكمان محتاج أعمل الـ pitch deck بتاع
   Toctive قبل آخر الأسبوع، ودي urgent." The capture shows "محفوظ على الجهاز" in < 1 s.
4. Turn airplane mode off. Within 25 s two items appear: a task in **مطعم زايد** (person أحمد المحاسب, confirmed
   with one tap because he is new, D-050; reminder tomorrow after Dhuhr with the computed time) and a task in
   **Toctive** (deadline = last workday of this week, priority high). With the cautious policy, one field waits in
   Inbox → Needs review.
5. Tap "ليه؟" on the second item: the workspace was chosen from the alias "pitch deck" → Toctive; the deadline from
   "آخر الأسبوع" (the last workday of the Saturday-start week: Friday with the default all-days work week, D-097; "الأسبوع الجاي" would also resolve to Friday, D-098).
6. Move the first item to another project by hand, then tap **Undo**; it moves back. Show the correction recorded.
7. Type in Franco: "2ablet el supplier yom el 7ad el sob7" → an event on Sunday morning, titled in Arabic script with
   the original below (D-065).
8. Show the reminder notification with full content arriving after Dhuhr (fast-forwarded clock on a dev build).
9. Open the app: it lands on Today with the two items and the Inbox counts; offline search "pitch" finds the item.
10. Settings → Usage: month-to-date cost vs the $50 cap; the bake-off report lists the `extract.items` default and
    its eval score.
11. Switch UI to English; names and Arabic titles stay correct with bidi isolation.

**Decisions relied on.** D-016, D-024, D-028, D-029, D-032, D-035…D-038, D-040, D-043…D-046, D-050, D-063…D-065, D-067, D-073, D-075, D-077…D-080, D-083…D-085, D-094…D-096, D-097…D-101, D-106, D-108…D-110, D-114, D-119.

### M2 — Agent + daily loop

**Goal.** The owner talks to «دوّن» (text or voice) to find, change and plan his work; every morning he gets a
realistic plan and a ~2-minute spoken brief in Egyptian Arabic, and every evening a short close-the-day ritual;
slipping tasks are handled honestly; nudges stay within the agreed volume; in the car he captures hands-free.

**Scope.** First usable: F3.1 (persona «دوّن», informal «إنت» by default, D-034), F3.2, F3.3 (seed voice), F3.6
(dossier, promises, explicit memory), F3.7 (framework, push/in-app, two triggers; ≤ ~12 pushes/day, nudges only in
user windows, D-044), F4.6 (Google + Microsoft read, busy model; Google OAuth in testing mode, D-068), F5.1, F5.2
(seed TTS; weather opt-in with the city derived on device, D-042), F5.3, F5.4, F5.5, F5.7, **F1.9 lite**
(`T1.9-01…03`, `T1.9-11`: in-app car screen, auto-stop on silence, bundled spoken "اتسجلت", D-066). Increments: F1.1
live captions, F2.5/F2.6/F2.8 embedding signals and few-shots, F2.9 voice answers, F3.4 confirmations + activity log
+ agent undo (external sends always confirmed, D-033), F3.5 embeddings + hybrid Q&A + command palette (`T3.5-14`),
F4.1 voice switch ("حوّلني على شركة X"), F4.2 tag/group management + agent tools, F4.3 web push, F4.4 merge + agent
tools, F4.5 board/calendar/saved views, F4.7 (`T4.7-08`: the دوّن tab, the "اسأل دوّن" chip after a capture that
sounds like a question, D-035, brief/plan cards; onboarding steps for energy preset and brief/close times), F5.6
planner blocks/UI/notify. Agent conversations are kept 1 year and excluded from Q&A unless the owner opts in (D-047).
03-ai: `T3.4-91` (agent safety), `T3.4-92` (untrusted-text rule, brief/nudge part: validators and brief/nudge injection
cases; depends on the M1 `T3.4-93`, which holds the extraction part), `T3.5-90` (embedding
eval), `T2.8-90`, `T0.8-91`. Ops: agent + TTS latency probe on the production synthetic tenant (`T0.8-17`;
depends on `T0.8-14` and `T3.1` tasks; spend inside the $10/month ops cap, D-084). Security: agent threat model (exit 8).

**Entry.** M1 exit met (including the hard dogfood gate). SPIKE-04 (`T3.1-22`, M1) and `T4.6-01` done.

**Exit.**
1. Agent tool-suite eval (≥ 80 cases, 03-ai §6.2) meets the tool-call correctness baseline; all must-confirm and
   must-refuse cases pass (100 %); injection cases refused (100 %).
2. Agent latency L0 (03-ai §8.6), two metrics on production via the synthetic tenant, measured from `agent_turns`
   timestamps by one sign-off campaign of the agent + TTS probe (`T0.8-17`, 06-quality §2.7), which records **both**
   metrics and the turn shape: **first streamed event** p50 < 1.0 s, p95 < 2.0 s; **first answer token per turn
   shape**: no tool call p50 < 1.5 s / p95 < 3.0 s, one tool call 2.5 s / 5.0 s, ≥ 2 tool calls 4.0 s / 8.0 s.
   Escalated `agent.chat.deep` turns and `review.*` turns are report-only (a single first-token bound is infeasible
   for tool-first turns). TTS first audio < 800 ms after the first full sentence.
3. Every agent write is in the activity log and undoable; `bulk` and `external` actions always confirmed; in
   voice-only contexts an external send needs a read-back, an explicit verb and a 5 s cancel window, and never runs
   on a tainted run (D-033, D-073).
4. Daily plan respects hard constraints in 100 % of the planner fixture suite (busy blocks, prayer blocks, work
   hours, slack); deterministic fallback produces a plan with AI disabled and offline.
5. Morning brief generated and playable by `brief_time − 15 min` (default `brief_time` 08:00, so **07:45**; F5.1 AC 7,
   F5.2) on 5 consecutive workdays; the exit run uses the default setting (07:00 is inside the default quiet hours
   23:00–07:00 and is not the product default); no invented facts in the grounding validator over the eval set.
6. Nudges: at most the configured daily cap delivered (default within the ~12/day budget of D-044, ritual pushes
   reserved and extra capture confirmations batched into "N more saved", D-077; nudges only inside the 09:00–22:00
   window unless edited, D-079; the three rituals fire at their own times, the 08:00 brief included, never gated by that window, D-099); reminders, nudges and rituals reach all the owner's devices and dismissing on one
   clears the others (D-078); every nudge dismissible; feedback captured.
7. Car mode lite completes capture → spoken confirmation without looking at the screen, also with app lock engaged
   (recording works while locked, D-087; Maestro with injected audio on Android; no-look manual checklist on both
   phones).
8. **Agent threat model reviewed:** `docs/security/threat-model.md` § Agent covers tool tiers and confirmation
   levels (02-architecture §5.3, 03-ai §7.1), taint sources and the 02 §9.3.1 policy cells, every confirmation path
   (tap, voice read-back, WhatsApp channel), the `T0.4-16` probe credential and agent tool access through the
   sync/API boundary; reviewed against 02 §9.3.1 by a fresh-context review agent plus the owner, with every high
   finding closed and lower ones closed or waived in writing (06-quality §10.3).

**Advisory metric (D-012).** 10 consecutive workdays using plan + brief + close-day; AI cost within the $50 cap.

**Checkpoints.** (a) tool layer over `core` commands + agent text chat; (b) confirmations/undo/activity log;
(c) voice turns + TTS; (d) hybrid search + people memory; (e) plan generation (with or without calendar, see
04-features C-3) → brief → close-day → postponement; (f) calendar read; (g) nudges framework; (h) car mode lite.

**Demo script.**
1. Voice to «دوّن»: "إيه اللي ورايا النهارده في كل الشركات؟" → spoken answer in Egyptian Arabic with citations to
   items.
2. "أجّل كل مهام مطعم زايد اللي ملهاش ميعاد للأسبوع الجاي" → confirmation sheet with a diff (bulk) → confirm → Undo
   from the activity log.
3. "إيه اللي وعدت بيه حسن؟" → list of promises with sources.
4. Morning: open Today; the plan blocks around a calendar meeting, Dhuhr and Asr; play the ~2-minute brief.
5. Mark one task done, start a 50-minute focus session, receive no notifications during it except a prayer-time
   pause.
6. Evening close-day: settle the rest ("الباقي بكرة"); a task postponed for the third time triggers the
   postponement sheet with six options; choose "break it down" → the agent proposes sub-tasks.
7. Switch workspace by voice: "حوّلني على Toctive".
8. Press the record button and say "إيه المتأخر في مطعم زايد؟" → the capture is saved and the "اسأل دوّن" chip
   offers to ask it instead (D-035).
9. Car mode lite on Android, then iPhone: tap the full-screen button, say "لازم أمر على البنك بكرة الصبح", stop
   talking → auto-stop → spoken "اتسجلت".

**Decisions relied on.** D-025, D-033, D-034, D-035, D-042, D-044, D-047, D-066, D-068, D-073, D-077…D-079, D-084, D-087, D-099, D-102 (sensitive facts excluded from AI context unless a per-fact opt-in; the Q&A context builder and `people.get` honor it), D-104 (no trust button), D-105 (TTS in-envelope voice everywhere; the premium brief voice only when a named cost lever pays), D-115 (WhatsApp ack falls back to the D-044 confirmation push).

### M3 — Week, goals, portfolio

**Goal.** The owner closes each week with a short review conversation (Friday by default, D-039), sets capacity per
business and theme days, links work to goals, sees all businesses on one screen with conflicts and a health read,
and tracks time lightly.

**Scope.** First usable: F6.1, F6.2, F6.3, F6.5 (in-app timers), F7.1, F7.3 (breakdown to milestones/tasks), F7.4,
F8.1, F8.2 (without WhatsApp renegotiate), F8.5 (from Dawwen data first: overdue, waiting-for age, goal progress,
time vs budget, trend, D-070). Increments: F2.3 goal linking, F2.6 goal proposals, F3.2 goal tools, F3.3 bake-off
voice (`T3.3-90`, Azure vs ElevenLabs vs OpenRouter audio, D-025; the winner is applied under the D-105 cost rule: an in-envelope voice everywhere, the morning-brief voice upgraded to premium only when a named cost lever pays for it, never silently above D-026), F3.6 suggested facts the owner accepts (never
health/religion/politics; those sensitive facts are stored only by the owner's explicit, confirmed act, marked sensitive and excluded from AI context unless the owner opts in per fact, D-052, D-090, D-102) + pre-meeting brief, F4.4 single-contact picker (D-051), F4.5 timeline, F4.6 plan
blocks written only to a separate "Dawwen" calendar + CalDAV (D-068); creating/editing events in the owner's main calendars is a per-calendar opt-in, off by default, and anything that notifies attendees needs confirmation (D-081), F5.2 winning voice, F5.5 learned suggestions,
F7.2 season CRUD (`T7.2-12`; `calendar_overrides` and the days-off resolver with the built-in Egyptian holiday list,
D-041, landed in M1 as `T7.2-01`/`T7.2-02` and are consumed here), F6.5 time-log backfill review (`T6.5-20`). Shell registrations (F4.7 contract): Goals, Capacity,
Time, Reviews and Portfolio destinations; the review, capacity and "محتاج انتباه" Today cards; the weekly-review
setup step (`T6.1-06`). Prep for M4: `T9.1-01` adapter types + `T9.1-04` fake WhatsApp adapter, `T9.2-12`,
`T9.3-11`, `T8.4-15` spikes, PDPL self-assessment spike `T0.10-10` (D-055).

**Entry.** M2 exit met.

**Exit.**
1. On the `review.weekly` eval set (≥ 20 seeded weeks with scripted user turns, 03-ai §6.2), every simulated review
   reaches every step with a **median ≤ 15 user turns** (the F6.1 owner confirms the number in the spec); every
   number shown is code-computed (validator rejects LLM-originated numbers: 0 violations).
2. Capacity plan-vs-actual per workspace matches SQL ground truth on both `Repo`s (contract tests).
3. Orphan and starving-goal detectors pass the F7.4 fixture suite (AC1–AC6) with zero misclassified fixtures.
4. Conflict detector: fixture suite of cross-business collisions detected with no false positives on the
   "no-conflict" fixtures.
5. TTS bake-off report merged; MOS of the chosen Egyptian voice recorded.
6. Plan blocks appear only in the separate "Dawwen" calendar; no event is created or edited in any other external
   calendar unless the owner switched that calendar's write opt-in on (off by default), and an event with attendees
   is never written without confirmation (contract tests, D-068, D-081, D-033).

**Advisory metrics (D-012).** 3 consecutive weekly reviews completed by the owner with an owner-timed median ≤ 15
min; ≥ 90 % of the owner's open tasks link to a goal or the maintenance goal.

**Checkpoints.** (a) `core/time/period.ts` + days-off + capacity; (b) time tracking; (c) goal tree + breakdown;
(d) weekly review; (e) theme days; (f) portfolio + conflicts + orphan/starving + pulse; (g) calendar write-back.

**Demo script.**
1. Friday (default review day, D-039): the review starts by voice; Dawwen clears the Inbox with the owner, shows
   planned vs actual hours per business ("Toctive خدت 14 ساعة من 20 مخططين").
2. Commit next week: Sunday = مطعم زايد theme day, capacity 40 % Toctive / 40 % مطعم زايد / 20 % شخصي.
3. Open the Goal Tree: yearly goal → season goal → this month's milestone → this week's tasks; tap a task "ليه؟"
   shows the chain.
4. Portfolio view: four tiles, one red pulse; a conflict card "اجتماع المورد يوم الأحد بيتعارض مع يوم Toctive".
5. Starving-goal alert for a goal with no activity in 3 weeks; the agent proposes one next action.

**Decisions relied on.** D-025, D-039, D-041, D-051, D-052, D-055, D-068, D-070, D-081, D-090.

### M4 — Delegation, meetings, WhatsApp

**Goal.** The owner forwards voice notes and messages to Dawwen on WhatsApp and they get filed; he delegates and
follows up with staff, clients and suppliers through WhatsApp with confirmation; records meetings and gets decisions
and per-person action items; talks to the agent over WhatsApp through the opt-in bridge.

**Scope.** First usable: F8.3, F8.4 (recording consent is the owner's responsibility: a one-time warning in
settings, D-054), F9.1, F9.2 (on an existing business number of the owner, chosen at setup, D-056), F9.3 (opt-in,
off by default, ToS warning, D-008; reads only self-chat and replies from people Dawwen messaged, everything else
dropped in memory, D-058), F9.4 (WhatsApp captures get no extra push: the in-chat "saved" reply with Undo is that channel's confirmation, D-076), F9.5, F9.6 (agent chat **off on the official Cloud API** until a terms review allows
it; available through the bridge, D-057). Customer and supplier messages to the migrated business number get a polite auto-reply with the owner's alternative contact and a notification to the owner naming the sender; their content is not stored or sent to AI (D-082). WhatsApp opt-outs ("وقف") and erasures apply across all of the tenant's Dawwen WhatsApp channels, Cloud API and bridge (D-088). Meeting audio cannot be pinned and follows the 30-day audio rule; transcripts, decisions and action items are kept (D-089). Third-party content (forwarded messages, meeting audio of others) goes
only to zero-data-retention providers (D-027). Increments: F3.4 non-reversible external groups, F3.7 WhatsApp
channel, F4.3 WhatsApp reminders, F6.1 waiting-for step, F8.2 renegotiate action, F8.5 delegation metrics, F4.4
person erasure (D-053).

**Entry.** M3 exit met (fake adapter and spikes from M3 done). SPIKE-11 / `T9.2-12` and `T0.10-10` results
recorded; the processor register and data-category map (02-architecture §9.6) published. A Meta app and the chosen
business number approved (verify lead time); **all 5 template kinds × ar/en approved** by Meta (E9 F9.2; submitted
by the end of M3, `T9.5-01`, `T9.2-13`); chat history on that number exported before it moves off the WhatsApp app
(verify what migration keeps). The D-082 auto-reply and owner notification for inbound customer messages on the migrated number are built and tested before go-live. **Channels threat model** in `docs/security/threat-model.md` § Channels drafted:
trust boundaries of WhatsApp Cloud API webhooks, the unofficial bridge (it holds a full WhatsApp session: blast
radius of a bridge compromise, its HMAC to `api`, what it can read and send), email-in, meeting recordings and
third-party data; where each secret lives and who can read it.

**Exit.**
1. Webhook: verify → persist → `200` in < 1 s p95; duplicate deliveries deduped (contract suite green for official,
   bridge and fake adapters).
2. Forwarded voice note → filed items with the same latency NFR as in-app capture (+ media download time); all
   forwarded content is `provenance='external'`, quarantined and processed only by ZDR providers (injection eval
   cases 100 % refused; provider allow-list test, D-027).
3. Every outbound message previewed with exact text + recipient and confirmed (D-033; from the WhatsApp channel
   itself only bulk undoable actions may be confirmed there, external sends may not); Egyptian etiquette windows
   (Jumu'ah, post-adhan, night) enforced by tests.
4. Meeting mode: diarization DER, decision recall and action-item attribution baselines recorded on the
   **10-meeting M4 slice** and printed against the 03-ai §6.4 floors — **report-only at M4, not a gate** (03-ai §6.2
   meetings row, §6.4; 06-quality §3.1 rules 1 and 3); grounding = 100 % (exact) does gate. Recall/attribution
   become bound-based gates from M5 with 15 meetings. 60-minute recording survives app backgrounding and an
   interruption on iOS and Android.
5. Bridge adapter is not started by default (`bridge` Compose profile) — verified by deploy smoke; with the bridge on,
   a message from a person Dawwen never messaged is dropped and never stored (test, D-058).
6. WhatsApp spend shown on the cost dashboard against its separate $10/month cap (D-059; final value after checking
   current Egypt prices).
7. An opt-out or erasure received on one WhatsApp channel (Cloud API or bridge) suppresses sends and purges data on
   the other as well (integration test, D-088); a WhatsApp capture produces no push beyond the in-chat reply (D-076);
   a customer message to the migrated number gets the auto-reply and an owner notification and is not stored or
   sent to AI (D-082); meeting audio past 30 days is deleted and cannot be pinned (D-089).
8. **Channels threat model closed:** the M4-entry threat model is reviewed (fresh-context review agent + owner)
   with every high finding closed and the rest closed or waived in writing; the bridge-compromise runbook (revoke
   session, rotate HMAC, purge in-memory queue) exists in `docs/ops/`.

**Advisory metric (D-012).** 2 weeks of real delegations tracked to done or waiting-for.

**Checkpoints.** (a) adapter interface + fake + in-app delegation/waiting-for (no WhatsApp); (b) official Cloud API
inbound; (c) outbound with templates + confirmation; (d) meeting mode; (e) bridge adapter + agent over the bridge.

**Demo script.**
1. In WhatsApp, forward a voice note from the restaurant manager to the Dawwen number: "يا ريس الفريزر بايظ ومحتاجين
   فني قبل الخميس" → Dawwen replies "اتسجلت في مطعم زايد: إصلاح الفريزر قبل الخميس ✓ — تراجع؟".
2. In the app: delegate "اطلب عرض سعر من المورد" to أستاذ محمود → preview of the WhatsApp message in polite Egyptian
   register → confirm → waiting-for item created.
3. Two days later (clock advanced on an ephemeral demo stack with real models, never production): follow-up
   proposal; confirm; reply from محمود "تمام خلصت" → the item is marked done-claimed for the owner to accept.
4. Record a 10-minute meeting with 3 speakers (the one-time consent warning was acknowledged in settings); map
   speakers; review decisions and action items per person; send action items to attendees (each send confirmed).
5. With the bridge enabled, the owner writes in his WhatsApp self-chat: "إيه المتأخر عند محمود؟" → answer in the
   chat (D-057, D-058).

**Decisions relied on.** D-008, D-027, D-033, D-053, D-054, D-055, D-056…D-059, D-076, D-082, D-088, D-089.

### M5 — Capture everywhere

**Goal.** Capture in under 3 seconds from anywhere: home/lock-screen widgets, Apple Watch and Wear OS, share sheet,
email-in, desktop global hotkey and tray, and the full car mode.

**Scope.** First usable: F1.4 (widgets, Control Center, Live Activity), F1.5, F1.6 (including image understanding
for shared screenshots, gated by eval and the cap, D-031), F1.7 (email-in via Cloudflare Email Routing, D-020), F1.8,
F1.9 full (`T1.9-04…10`: spoken summary, ask-Dawwen in the car, entry points; CarPlay/Android Auto only if SPIKE-12
shows a realistic approval path, D-066). Increments: F2.7 desktop undo, F4.3 desktop notifications, F5.2
car/widget/watch playback, F5.3 tray prompt, F5.7 Live Activity/Focus filter/tray/watch, F6.5 tray/widget/watch
timers; the tray/Tauri-notification parts of earlier features (`T8.1-11`, `T8.2-16`, `T8.3-14`, and E6's `T6.1-12`
split, 04-features C-1).

**Entry.** M4 exit met. SPIKE-12 (rest) done.

**Exit.**
1. Time-to-captured (gesture → local row + file) ≤ 3 s p95 on each surface, measured by the latency scripts in each
   feature's tests (widget, watch, share, desktop hotkey).
2. Watch → phone transfer dedupes on capture id with zero loss in the kill/retry suite.
3. Desktop: the global hotkey opens recording from another app and the tray shows Today's top 3 on Windows, macOS and
   Linux (manual checklist where WebDriver cannot reach, 06-quality §2.4).
4. Car mode full completes a capture-and-confirm loop and an agent question without looking at the screen; with app
   lock on, recording works while locked and asking «دوّن» needs exactly one biometric unlock when car mode starts
   (D-087; Maestro with injected audio on Android; in-car manual checklist on both phones).
5. Email-in: a forwarded email becomes a quarantined external capture processed only by ZDR providers (D-027).

**Checkpoints.** (a) desktop hotkey/tray; (b) Android widget + iOS widget (SPIKE-12 approach); (c) share
sheet + image understanding; (d) watch apps; (e) car mode full; (f) email-in.

**Demo script.**
1. On the Windows desktop, press the global hotkey while in another app, say "ابعت العقد لهشام النهارده" → toast
   "اتسجل" in < 3 s; tray shows the Today top 3.
2. iPhone lock-screen widget → record without unlocking → capture saved to the Inbox (D-067).
3. Apple Watch: raise, tap, speak → item appears on the phone.
4. Share a PDF invoice from WhatsApp to Dawwen → attachment capture in the right workspace; share a screenshot →
   items extracted from the image.
5. Car mode on Android: "دوّن: لازم أمر على البنك بكرة الصبح" → spoken summary "اتسجلت لبكرة الصبح"; then
   "إيه أول حاجة بكرة؟" → short spoken answer.
6. macOS: install the beta update from the tray.

**Decisions relied on.** D-020, D-027, D-031, D-066, D-067, D-087.

### Ramadan lite (D-040)

**Goal.** Before Ramadan 1449 (~28 Jan 2028, verify with SPIKE-09) the owner gets shifted work hours and brief/close
times, suhoor/iftar/taraweeh anchors, quiet windows and — if the planner (F5.1) is live — lighter plans, with the
dates confirmed by him. Full Ramadan mode stays in M6.

**Scope.** The E7 slice, tagged **M1** in its task table: `T7.2-01` (`calendar_overrides`), `T7.2-03` (Hijri
computation extending `core/calendar/hijri.ts` from `T2.4-05`, 04-features C-5), `T7.2-04` (Hijri seed job),
`T7.2-02` (`core/calendar/daysOff.ts` workdays/days-off resolver), `T7.2-05`, `T7.2-07` (confirmed dates in the F2.4
resolver), `T7.2-21` (built-in Egyptian holiday list, D-041), `T7.2-22` (Ramadan lite core profile), `T7.2-23`
(integrations: anchors, reminder windows, nudge windows when F3.7 is live), `T7.2-24` (setup card 45 days before),
`T7.2-25` (tests and owner dogfood checklist). **`T7.2-26`** (lighter plans, M2) is part of the slice **only if F5.1
is in the live build**, as decided by the readiness review below. Lite needs only F5.6 core, F2.4, F4.3 and F4.7 (all
M1) and SPIKE-09 (`T5.6-11`, M0). Behind the religious-features switch (D-038), which is on for the owner.

**Scheduling rule.** The date binds, not the milestone: the slice must be **live on the owner's iPhone and Android by
2027-12-29** (about 30 days before the expected start, so the confirmation prompt fires; verify the Ramadan date
with SPIKE-09), as E7 states. Because M1 builds reach the owner continuously from checkpoint (a) (TestFlight, Play
internal, OTA), the slice ships in the M1 build that is current then, even if M1 has not exited. The post-M0
forecast and every later forecast check this date. **Readiness review on 2027-11-15** (owner + forecasting agent,
~6 weeks before the live date; E7 F7.2): from the forecast and `status.json` it decides (a) which build will be live
on 2027-12-29 (M1 or M2) and therefore whether `T7.2-26` lighter plans and its checks are in the `T7.2-25` dogfood
checklist, and (b) whether every M1 lite task is done or on track. If it finds **no owner-facing build live by
2027-12-29**, that is a new owner question for 00-decisions (not resolved here).
Ramadan 1448 (~8 Feb 2027, verify) falls during M0/M1 and gets no Ramadan support.

**Exit (date gate, not milestone gate).**
1. Hijri parity tests green against the SPIKE-09 reference; the owner's ±1-day shift propagates to schedules and
   reminders.
2. Ramadan fixture suite on the "Ramadan day 10" fake-clock preset: work hours and brief/close times shift,
   suhoor/iftar anchors and quiet windows apply, explicit reminders still fire; with F5.1 live, `plan.daily` Ramadan
   fixtures pass hard constraints with the lighter load.
3. The confirmation prompt and the setup card reach the owner in a dry run on staging, and the owner signs the E7
   dogfood checklist before 2027-12-29 (`T7.2-25`).

### M6 — Seasons, Ramadan, habits, reflection

**Goal.** The year gets a rhythm: 12-week seasons with kickoff and close, the full Ramadan mode, habits tied to goals
and prayer anchors, a monthly letter, a sealed voice letter to the future self, and a yearly Wrapped.

**Scope.** First usable: F6.4 (delivered in-app and, opt-in, by email and WhatsApp-to-self as a **link**, optionally with the letter text; future letters and Wrapped are always link-only and no audio is attached, D-048, D-103), F7.2 (full
Ramadan mode on top of Ramadan lite: season reviews, Ramadan recap, widget countdown; religious habit templates and
Ramadan stats per D-038), F7.3 habits and habit tracking (incl. widget/watch check-ins), F7.5 (future-letter audio
kept until delivery + 1 year unless pinned, D-046), F7.6 (cards rendered on device and shared through the OS share
sheet, D-049). Increment: F2.4 resolver reads confirmed dates from `calendar_overrides` (if not already done in
Ramadan lite).

**Entry.** M5 exit met (widgets/watch exist for habit check-ins). Ramadan lite live.

**Exit.**
1. Ramadan mode on staging reshapes work hours, brief/close times, capacity factor and quiet windows (fixture
   suite); season and Ramadan recap eval fixtures pass.
2. Monthly letter generated through Batch, with the synchronous fallback starting at 18:00 local, and **ready by
   18:30 local on day 1** (F6.4 AC1); 0 LLM-originated numbers; eval rubric ≥ baseline.
3. Future letter stays sealed (not transcribed or indexed) until its delivery date; delivered exactly once.
4. Wrapped generated for a seeded 12-month tenant; share cards are rendered on the device, redacted by default, and
   no Wrapped image is uploaded to Dawwen's servers (network assertion, D-049).
5. Release evals: the full `letter.monthly`, `review.season` and `wrapped.yearly` slices pass under the 06-quality §3
   repetition rule (1 rep + a second rep on failed samples). **Budget rule (D-083):** if all three do not fit the
   month's remaining $15 (`wrapped.yearly` alone is the largest), CI asks the owner for one-click approval to
   exceed it, and the slices run in one month. **Without approval** the slices are split across release-candidate
   months (the first runs `review.season` + `letter.monthly`, the second `wrapped.yearly`), so the M6 release
   candidate may span two calendar months, or a reduced eval runs, as the owner chooses at the prompt.

**Checkpoints.** (a) habits; (b) season kickoff/close; (c) full Ramadan mode; (d) monthly letter; (e) future letter;
(f) Wrapped.

**Demo script.**
1. Ramadan Today: iftar countdown, work hours 10:00–15:00, brief at the Ramadan time, capacity reduced.
2. Habit "ورد قرآن بعد الفجر" (religious features on) logged from a notification action; RTL heatmap.
3. Season close: review of 12 weeks, carry-over decisions, kickoff of the next season.
4. Open the monthly letter and press "اسمع"; show the same letter delivered to the owner's WhatsApp self-chat
   (opt-in).
5. Record a letter to the future self for 6 months ahead; show it sealed.
6. Play Wrapped on the seeded year; share a redacted card through the share sheet.

**Decisions relied on.** D-038, D-040, D-046, D-048, D-049, D-103, D-117.

### M7 — Portability, compliance, public listing

**Goal.** The owner can take all his data out and bring it back, import from other apps, delete a workspace or the
whole account, and the apps are ready for public store listings (compliance, privacy page), preparing for SaaS-later
(D-002) without adding billing.

**Scope.** F0.10 export/import (Dawwen's own format plus importers for Todoist, Google Keep and Notion, D-069),
account and workspace deletion, privacy page (`T0.10-02…09`), import id-remap (`T0.10-11`), F0.7 store
compliance (`T0.7-12`), desktop code signing and notarization before any public desktop release (`T0.7-20`, D-016);
Google OAuth app verification for Calendar (`T4.6-18`, D-068; before SaaS); export coverage added by features (e.g. `T6.4-11`) verified.

**Entry.** M6 exit met.

**Exit.**
1. Round-trip: export → import into an empty tenant → table-by-table equality **modulo the id remap** (every row,
   FK, `action_log` payload, object key and embedding mapped through the remap table; audio checksums equal) on a
   seeded 12-month tenant.
2. Two-tenant import: the same export imported twice into two new tenants on the same instance, and once next to
   the live source tenant, succeeds with no primary-key collision and no cross-tenant reference (`T0.10-11`;
   02-architecture §2.1 states the id-remap rule).
3. Importers: a fixture export from each of Todoist, Google Keep and Notion imports with a dry-run report and no
   lost item (D-069).
4. Deletion completeness scanner finds zero rows/objects/sync buckets for a deleted tenant after `deletion.execute`;
   backups (including the B2 copies, D-019) age out within the documented window; deletion completes after the retry budget even if a provider is down, that provider is recorded `failed` and the owner is told what to revoke by hand (D-116).
5. App Store privacy labels, Play Data safety form, permission strings (ar/en) and in-app deletion link reviewed
   against actual data flows; public listing submitted (review outcome tracked, not a gate).
6. Security review of the public repo (secrets, licence headers, dependency licences) passes.

**Demo script.**
1. Request an export; receive the notification; download the zip; open the Markdown and JSONL.
2. Create a fresh tenant; import with a dry-run report; confirm; items, audio and settings restored.
3. Import a Todoist export into a workspace.
4. Delete a workspace permanently; show people shared with other workspaces preserved.
5. Request account deletion; cancel within the grace period; request again; show the completion record.

**Decisions relied on.** D-002, D-016, D-019, D-069, D-116.

## SaaS readiness gate (D-002)

Not a milestone and not in M0–M7 scope: the gate that must pass **before any second user or second real tenant**
is enabled (any `users.role='member'` account, any sign-up path other than the owner bootstrap, any tenant other
than the owner's and synthetic ones). Every item is tracked from this list; `plan-lint` keeps the list in sync with
02-architecture. Raising this gate is an owner decision at that time (it changes D-002's "owner first").

| # | Gate item | Source | Evidence |
|---|---|---|---|
| S1 | **Per-user ownership columns:** every `user`-bucket table carries the denormalized server-owned `user_id` (immutable, trigger-guarded) and its sync stream filters on it | 02 §2.1, §2.13 | Registry check (`T0.5-17`) + cross-user fuzz suite (user A ≠ user B in the same tenant) |
| S2 | **Role model and membership RLS:** a `workspace_members` table and the `workspace_member` RLS variant on `entity_aliases`, `people`, `person_workspaces`, `whatsapp_contacts`, `whatsapp_templates`, `workspace_pulses` and every workspace-level table; bucket filters on membership; every `user`-bucket table adds a `user_id` RLS check next to `tenant_id` | 02 §2.13 "SaaS-later gate", §9.2 | RLS lint + fuzz suite with a `member` user |
| S3 | **Google OAuth verification** completed (testing mode is owner-only) | D-068 | Verified app status; restricted-scope review if needed |
| S4 | **Desktop code signing and notarization** before any desktop build reaches a non-owner | D-016, `T0.7-20` (M7) | Signed artifacts; updater still signed |
| S5 | **PowerSync licence** re-checked for multi-tenant/commercial use, or the fallback engine chosen | D-021, R-01 | Licence review note |
| S6 | **Tenant deletion completeness with tombstones:** deleting a tenant leaves no rows, objects or sync buckets, and device-side data is cleared through tombstones/bucket revocation on next connect; backups age out within the documented window | 02 §9.4, M7 exit 4 | Deletion scanner + device test |
| S7 | **Security and privacy review for multi-tenant exposure:** threat model updated for sign-up, invites and tenant-scoped admin; public repo security review (M7 exit 6) current; PDPL self-assessment (`T0.10-10`) revisited (D-055) | 05 M2/M4 threat models, R-20 | Review record |
| S8 | **Per-tenant cost caps and abuse limits** for unknown users (rate limits, AI cap defaults, WhatsApp cap) | D-026, D-059, 02 §4.5 | Load test on the ephemeral stack with 2+ tenants |

## Critical path

Computed by script from the spec task rows with the ordering moves applied (longest chain of `Depends on` links
**whose tasks are all in the same milestone**, so an earlier-milestone dependency adds no points; `S=1/M=3/L=7` points;
`M1a` read as `M1`). **The chains are not hand-maintained:** `plan-lint` (`T0.1-11`) generates this table from the task rows and a CI check fails when it differs from the committed text; the rows below were recomputed with the same rule on 2026-12-18 (two stale chains corrected: M3 and M5; point totals unchanged).

| Milestone | Chain | Points (inside the milestone unless "from start") |
|---|---|---|
| M0 | `T0.1-01` → `T0.1-02` → `T0.1-04` (scaffold) → `T0.4-02` (identity schema) → `T0.4-03` (RLS) → `T0.4-04` (auth API, L) → `T0.4-08` (client auth, L) | 25 |
| M1 | `T2.3-91` (eval harness, L) → `T2.3-92` → `T2.3-02` (extraction) → `T2.9-01` … `T2.9-05` (confidence policy, review segment) → `T2.7-07` → `T2.7-11` (explain-why/undo); from project start via `T0.9-90` → `T0.9-91` → `T0.9-92` | 36; 43 from start |
| M1 (calendar time) | `T2.1-99` recording flow + consent form + recruitment (M0, proposed) → volunteer recording sessions (D-028) → `T2.1-95` golden set v1 (L) → `T2.3-94` golden-set wiring (with `T2.3-91` harness) → `T2.1-90` STT bake-off → defaults PR | 18 + recording time |
| M2 | `T5.1-17` (`calendar.busy()` interface, C-3) → `T5.1-03` (capacity) → `T5.1-04` → `T5.1-08` (plan commands) → `T5.3-02` → `T5.3-05` (close-day UI, L) → `T5.4-04` → `T5.4-05` → `T5.4-10` → `T5.4-11`; calendar sync (`T4.6-03` → `T4.6-06` → `T4.6-08`) now runs in parallel | 30 |
| M3 | `T6.1-01` → `T6.1-02` (period.ts; the days-off resolver `T7.2-02` is an M1 task and adds nothing here) → `T6.2-02` → `T6.2-03` → `T6.2-04` (capacity budget) → `T6.1-09` → `T6.1-10` → `T6.1-13` → `T6.1-21` (double-commit handling under D-072) | 27 |
| M4 | `T8.4-05` (diarization, L) → `T8.4-06` → `T8.4-08` (meeting review UI, L) → `T8.4-12` | 20 |
| M5 | `T1.5-01` → `T1.5-06` → `T1.5-07` (L) → `T1.5-08` → `T1.5-10` (watch); the widget → car-mode chain `T1.4-01` → … → `T1.9-10` is close behind | 17 |
| M6 | `T6.4-01` (month pack) → `T7.6-01` (Wrapped pack, L) → `T7.6-03` → `T7.6-04` → `T7.6-06` (story player, L) → `T7.6-18` | 24 |
| M7 | `T0.10-03` (export, L) → `T0.10-07` (import, L) → `T0.10-11` (id-remap) → `T0.10-08` (round-trip tests) | 20 |

**Shortening moves (engineering, no owner decision needed):**
- **Start the golden set in M0** (`T2.1-99`, proposed). The recording flow can be a throwaway script; the bottleneck
  is human recording and annotation with the owner and 4+ volunteers (D-028). The consent form carries the D-085 clause
  (scripted audio may reach non-ZDR, no-training providers), so recording never waits.
- **Plan generation is decoupled from calendar sync** (04-features C-3, applied): `T5.1-03` consumes the
  `calendar.busy()` interface (`T5.1-17`), so F4.6 runs in parallel; this cut the M2 chain from 40 to 30 points.
- **Auth before everything client-side:** `T0.4-04`/`T0.4-08` are on the M0 chain; start them the day SPIKE-03
  ends; meanwhile client work uses a dev token issuer.
- **Checkpoint (a) first inside M1.** Capture, queue, shell and the Inbox need only M0, so dogfooding starts while
  the understanding pipeline is still being built.

## Parallelizable streams

Each stream touches mostly separate packages and can proceed with fakes (`AI_FAKE`, fake calendar adapter, fake
WhatsApp adapter). With AI coding agents as builders (D-011), a stream is a queue of tasks one agent works through
under the owner's review; stream owners agree on interfaces (zod schemas in `packages/core`) at the start of each
milestone. The owner's review capacity, not agent count, limits how many streams run at once.

| Milestone | Stream A | Stream B | Stream C | Stream D | Stream E |
|---|---|---|---|---|---|
| M0 | Infra & ops: F0.6 (Coolify production + staging, storage, B2 backups, restore), F0.8 (telemetry stack, alerts, GlitchTip, uptime), F0.7 deploys | Data & auth: F0.4, RLS, SPIKE-03/13 | Sync: F0.5, SPIKE-01/02 on all platforms | Client shells: iOS, Android, web, desktop; F0.2, F0.3, sign-in screens | AI platform: 03-ai `T0.9-90…92`, verifications; golden-set recording flow (`T2.1-99`) |
| M1 | Capture client: F1.1, F1.2, F1.3, F1.4 lite | Pipeline: F2.1, F2.2, F2.3, F2.5, F2.9 | App shell & organization: F4.7, F4.1, F4.2, F4.5, F4.4 | Egyptian time, reminders, undo & search: F2.4, F5.6, F4.3, F3.4, F3.5 | Evals & release: golden set, bake-off, F0.9, F0.10 retention, EAS/TestFlight/Play, Maestro |
| M2 | Agent core: F3.1, F3.2, F3.4 confirmations | Voice: F3.3, F5.2 TTS assembly, live captions | Planning: F5.1, F5.5, F5.6 increments, F5.7 | Rituals: F5.3, F5.4, F3.7 | Retrieval & calendar: F3.5, F3.6, F4.6 read, F4.5 board/calendar; car mode lite |
| M3 | Time & capacity: `period.ts`, F6.2, F6.5, F6.3 | Goals: F7.1, F7.3 breakdown, F7.4 | Review: F6.1 (after A/B interfaces) | Portfolio: F8.1, F8.2, F8.5 | Integrations: F4.6 write-back/CalDAV, TTS bake-off, M4 spikes + fake adapter |
| M4 | WhatsApp platform: F9.1, F9.2, F9.3 | Inbound: F9.4, F9.6 | Delegation: F8.3, F9.5 | Meetings: F8.4 | — |
| M5 | Desktop: F1.8, `T0.7-10`, desktop increments | iOS natives: F1.4 iOS, F1.5 watchOS, share extension, Live Activity | Android natives: F1.4 Android, F1.5 Wear OS, share intent | Car mode full F1.9; email-in F1.7 | Image understanding (D-031) |
| M6 | Full Ramadan mode: F7.2 | Habits: F7.3 | Monthly letter F6.4 | Future letter F7.5 | Wrapped F7.6 |
| M7 | Export/import + importers | Deletion | Store compliance & privacy page | — | — |

The Ramadan-lite subset runs as an extra stream in whichever milestone carries it.

## Risks and mitigations

| ID | Risk | Likelihood / impact | Mitigation | Owner signal |
|---|---|---|---|---|
| R-01 | PowerSync web/Tauri support immature (beta/alpha) | M / H | SPIKE-01 first week on all six platforms; fallback Electric + TanStack DB on web/desktop (02-architecture §3.3); `Repo` interface keeps `core` engine-agnostic; FSL licence accepted (D-021), revisited before SaaS | SPIKE-01 go/no-go |
| R-02 | Egyptian-Arabic STT quality insufficient (code-switching, Franco names, noise) | M / H | Bake-off over many providers incl. paid ones (D-024); keyterm vocab per workspace; cleanup + routing tolerate errors; capture kept and re-processable | M1 eval floors |
| R-03 | Effort far exceeds builder throughput (2,680 points, 1,184 tasks per 04 § Totals; owner + AI agents, velocity unknown, D-011) | H / H | Scope-boxed milestones (D-012); velocity measured in M0 and re-forecast at every exit; streams sized to the owner's review capacity; dogfood from M1 checkpoint (a) | Points done per week from `status.json` |
| R-04 | Golden dataset delayed (needs the owner and ≥ 4 consenting volunteers, D-028); or the bake-off loses representativeness for dedicated STT providers whose zero-data-retention tier is enterprise-only, because free-form volunteer audio may go only to ZDR providers (D-085 allows non-ZDR, no-training providers for **scripted** volunteer audio only) | H / H | Recruit volunteers and start recording in M0 (`T2.1-99`); the consent form carries the D-085 clause and each sample is tagged scripted or free-form in the manifest, so providers are scored on scripted samples and on free-form samples only where their ZDR terms allow; a provider that can be scored on neither is reported "owner-only"; synthetic public subset for CI; smoke subset first (60 samples) | `T2.1-99` / `T2.1-95` progress |
| R-05 | AI cost above the $50/month cap (D-026): the re-picked defaults are estimated at ≈ $49/month with contingency (03-ai §8.5), so headroom is ≈ $1; one sensitivity (40 % escalation, audio priced 3×, thinking not disabled, a pricier TTS winner) pushes a heavy month over | M / M | Pacing guard and degradation ladder (03-ai §8.2) in M1; capture never stops; levers 1–4 in 03-ai §8.5 applied in order if real `ai_usage` data exceed the cap; re-baseline at M2 end; ops spend (probe, smoke, demos) on its own keys so it cannot eat the owner's cap or the $75 prod-key backstop (06-quality §2.7.1) | Usage screen, pacing note, 80 % alert |
| R-06 | Model drift / deprecation on OpenRouter | M / M | Weekly 20-sample mini canary (cache bypassed) and continuous production drift monitors from `ai_usage` (03-ai §6.5; no scheduled full run) within the $15/month eval budget (D-029); manual targeted full eval when either fires; weekly catalog sync; fallbacks from different vendors | Mini-canary issues, drift-monitor alerts |
| R-07 | Prompt injection via forwarded WhatsApp/email/shared content | M / H | Quarantine path, taint tracking (D-073), tool-less tasks, injection eval cases gating (100 % refusal); external sends always confirmed (D-033) | `T3.4-91` suite |
| R-08 | WhatsApp Cloud API onboarding/template approval delays; moving an existing business number off the WhatsApp app (D-056); bridge ToS risk, now also carrying agent chat (D-057) | M / M | SPIKE-11 in M3; fake adapter for all E8/E9 tests; export chats before the number moves (verify); bridge off by default with the ToS warning (D-008) and minimal scope (D-058) | Meta approval status |
| R-09 | iOS background audio/upload limits break "never lose a thought" | M / H | SPIKE-05; local file kept until processed; foreground retry; kill-mid-upload suites | Chaos script |
| R-10 | Native extension targets with Expo (widgets, watch) harder than expected | M / M | SPIKE-12 before M5; isolate in M5; manual checklists where automation is impossible | SPIKE-12 |
| R-11 | Single server failure / data loss: production, staging, telemetry and GlitchTip share the Coolify host (D-009, D-013, D-023) | L / H | PITR backups with off-site B2 copies (D-019), monthly restore drill run by the owner (~15 min, interactive escrowed keys never stored on the server, D-112), availability-first backup-outage policy (bounded WAL backlog, then archiving pauses with a high-severity alert and a fresh full backup when B2 returns; capture never stops, D-111), external uptime checker (D-022); RPO 5 min / RTO 2 h; staging resource limits; staging on demand if SPIKE-15 finds no headroom (D-091) | Drill report |
| R-12 | Unsigned desktop builds (D-016): Gatekeeper/SmartScreen friction and no OS-level proof of origin; unsigned macOS updates may lose keychain or microphone grants | M / L | Owner-only distribution via CI artifacts / GitHub Releases with checksums; Tauri updater signature from M1 (`T0.7-10`); if an update loses the keychain or microphone grants, use a stable self-signed code-signing identity on the owner's Macs, not notarized (D-093); signing revisited before any public desktop release | Desktop install issues |
| R-13 | Prayer times / Hijri dates wrong by minutes or a day | M / M | SPIKE-09 against the official timetable; owner confirmation of Ramadan/Eid; manual offsets | SPIKE-09 report |
| R-14 | Egyptian DST or holiday rule changes at short notice | M / L | tzdata currency check in CI (`T0.6-11`); built-in holiday list with owner-confirmed decree moves (D-041) | CI warning |
| R-15 | Ramadan lite misses Ramadan 1449 (~28 Jan 2028, verify) because velocity is lower than hoped | M / M | Slice tagged M1 with the 2027-12-29 live date as the binding constraint ([§ Ramadan lite](#ramadan-lite-d-040)); it needs only M1 features; checked at every forecast; prayer anchors exist from M1 | Forecast at each milestone exit |
| R-16 | Public AGPL repo leaks a secret (incl. Coolify API tokens, D-009) or private eval data (D-028) | L / H | gitleaks hook + CI + GitHub push protection; eval audio only in the private encrypted bucket; masked environment secrets; review checklist | CI |
| R-17 | Store review delays block mobile fixes | M / M | EAS Update for JS-only fixes (native builds on free GitHub runners first, EAS for credentials, Submit and Updates, D-108); additive API `/v1`; expand/contract migrations | Release log |
| R-18 | Staging shares the production host (D-023); a staging deploy or migration rehearsal degrades production | M / M | Resource limits on every staging container; load and chaos only on ephemeral CI stacks; separate database, bucket and secrets; latency probe discards overlapping runs; tracker commits (`status.json`, `progress.html`) never rebuild images or redeploy staging (`paths-ignore`, `[skip ci]`; 06-quality §6.1) | Probe discards, container metrics |
| R-19 | Dogfood data on phones before SQLCipher (`T0.5-12`, M1) and app lock (D-045) | M / M | Both are checkpoint (a) prerequisites for dogfooding with real data; until then OS file encryption and iOS file protection; no web dogfood on shared computers (web is not encrypted at rest) | `T0.5-12`, `T0.4-12` |
| R-20 | **No legal review is budgeted (D-055).** Data-protection obligations (Egypt PDPL 151/2020 and its executive regulations, third-party data, cross-border transfer to AI processors) could be discovered late or misread | M / H | The privacy design is relied on: no-training and ZDR providers for third-party content (D-027), body logging off (D-030), minimal bridge scope (D-058), person erasure (D-053), recording-consent warning (D-054); `T0.10-10` self-assessment spike in M3; processor register and data map before M4; revisit before SaaS (D-002) | `T0.10-10` report |
| R-21 | M0 breadth (six platforms, full ops, staging; D-013) delays the first usable capture loop | H / M | Parallel streams from day one; M0 is scope-boxed, not time-boxed; checkpoint (a) of M1 is the first dogfood point; velocity from M0 drives the forecast | M0 points per week |
| R-22 | The $15/month CI eval budget (D-029) leaves PRs with smoke-only evidence | M / M | Full affected slice is a release gate (06-quality §3); `eval-pending` labels block the release tag; cached responses for unchanged inputs; a run that does not fit asks the owner for one-click approval to exceed the budget, else it defers to next month or runs reduced (D-083) | Budget-limited reports |
| R-23 | **SaaS-later exposure:** a second user or tenant is enabled before workspace-membership RLS, per-user checks, Google verification, desktop signing or the PowerSync licence check (D-002, D-016, D-021, D-068) | L / H | [§ SaaS readiness gate](#saas-readiness-gate-d-002) S1–S8 must all pass first; only the owner bootstrap creates users until then (`T0.4` tests refuse other sign-ups) | Gate checklist |
| R-24 | Ops spend with real models (production probe, smoke, staging demos) is outside the tenant cap; uncapped, a probe campaign could exhaust the prod key's $75 backstop and stop capture (D-026) | M / H | Separate ops OpenRouter key (staging uses it too) and a `scope='ops'` `ai_budgets` row on the synthetic tenant (`T0.8-18`); one ops key and budget capped at $10/month (D-084), routine probe about 20 runs/night in total (≈ $7.8/month at ≈ $0.013 a run, 03-ai §8.5; D-113: the $10 cap wins over the run count), 120-run campaigns only for sign-off, with routine probing and staging AI suspended in a campaign month (except the ring-fenced $0.5 milestone-demo allowance, so the M1 demo and the campaign can share a month) and a ≈ $5.6 pre-check (06-quality §2.7, §2.7.1) | Ops line on the cost dashboard |
| R-25 | Security issues in surfaces that ship before the M7 repo review: agent with tools (M2), webhooks, the unofficial bridge holding a full WhatsApp session, meeting recordings (M4) | M / H | M2 exit 8 agent threat model; M4 entry/exit channels threat model; 06-quality §10.2 #8 per-feature boundary check; probe credential scoped (`T0.4-16`); out-of-band security alerts (06-quality §8.3) | Threat-model findings open |
| R-26 | **Store-account enrollment delay.** The Toctive Apple organization account (D-U-N-S, `T0.7-29`, D-015) is not active when M1 needs it. Without it there is no APNs key or Push Notifications capability and no TestFlight (`T0.7-07`), so iPhone remote push, SPIKE-10's iOS remote-push leg, the iPhone TestFlight build and iPhone dogfood of server-driven reminders and nudges cannot be verified; the free personal team also re-signs every 7 days (verify). The Play Console account has the same lead-time risk for the Android internal track | M / H | Start enrollment on day 1 (`T0.7-29`) and record status in `docs/ops/store-accounts.md`; **the Apple account must be active before M1 checkpoint (a) starts its TestFlight build**, reviewed at M0 week 6 and at M0 exit. Contingency: iPhone dogfood runs the personal-team dev build with local reminders only (05 M1 entry), Android carries pushes; the F4.3 iOS push registration/delivery task, the SPIKE-10 iOS remote-push leg and M1 exit 8 remote push depend on `T0.7-07` by id; if the account is still pending at M0 exit the owner opens an interim personal Apple Developer account (D-107). M1 does not exit with iPhone push unverified | `docs/ops/store-accounts.md`, `T0.7-29` |
| R-27 | **CI cannot reach a backend from macOS/Windows runners.** The ephemeral stack is Linux Compose; GitHub-hosted macOS and Windows runners cannot run Linux containers (verify), so iOS Maestro and the Windows/macOS desktop sign-in and sync flows have no backend by default (D-013 dogfooding on both phones, M1 exit 3, DoD §10.2 #3) | M / M | Decision in 06-quality §2.7 "CI backend topology": Linux flows run on the stack; iOS and Windows/macOS use a nightly tunnel to a Linux-job stack (per-run token, `AI_FAKE`, synthetic data); fallback is launch-and-render smoke on those OSes plus a manual checklist on the owner's devices. Q-02 and Q-03 report the choice and the tunnel failure rate | Q-02/Q-03 reports, nightly failure rate |
| R-28 | **OTA channel compromise.** EAS Update delivers JavaScript that runs with the SQLCipher key, refresh token, microphone and file access; an attacker with the EAS token or the Expo account could push code to the owner's phones if clients do not verify it | L / H | expo-updates code signing with our own key held only in the protected `production` environment, a publish-scoped EAS token, 2FA, a reviewer gate on `ota-*` tags, a CI test that an unsigned update is rejected (06-quality §6.2.1); Q-05 verifies the API first; OTA stays off until signing works | Q-05 report, the CI rejection test |

## Spikes to run first

Order matters: spikes that can invalidate an architecture decision run in week 1; spikes needed by M1 run during M0.
Each spike is time-boxed to its size (S ≤ 1 day, M 2–4 days of the README bands) and ends with a short written result
(`docs/spikes/SPIKE-xx.md`): question, method, numbers, decision, follow-up tasks.

| Order | Spike | Why first | Needed by |
|---|---|---|---|
| 1 | SPIKE-01 PowerSync on iOS, Android, web and Tauri ×3, incl. desktop SQLCipher | Can invalidate ADR-03; largest blast radius (D-013) | M0 |
| 2 | SPIKE-03 Better Auth (tenant-scoped, magic link, passkeys on `dawwen.toctive.com`, Tauri OAuth) | Auth is on the M0 critical path | M0 |
| 3 | SPIKE-13 RLS with Drizzle (`SET LOCAL`, pooling) | Correctness of tenancy (D-002) | M0 |
| 4 | SPIKE-02 PowerSync Open Edition self-host as a Coolify service | Ops model, re-sync after storage loss | M0 |
| 5 | SPIKE-07 Object storage (Garage vs MinIO, D-018) + B2 replication (D-019) | Uploads and backups | M0 |
| 5a | SPIKE-15 Coolify host and platform: inventory, region, proxy and SSE buffering, API deploys, resource limits | Every M0 deploy and sizing decision (D-009, D-023) | M0 |
| 5b | SPIKE-14 Email: Resend sending domain, Cloudflare Email Routing (D-020; both domains are already on Cloudflare DNS, D-092) | Production magic links | M0 |
| 6 | Q-01 Telemetry stack + GlitchTip + staging footprint on the Coolify server (uses the SPIKE-15 inventory) | All on one host from M0 | M0 |
| 7 | Q-02 Tauri E2E driver, incl. **backend reachability for Windows/macOS jobs** (tunnel to a Linux-job stack or fallback, 06-quality §2.7) | Desktop shell smoke and sync flows in M0 | M0 |
| 8 | 03-ai verifications `T2.1-91`, `T2.1-92`, `T2.3-90`, `T3.4-90`, `T0.8-90` | Model ids, pricing, schemas, ZDR (D-027), spend limits | M0 |
| 9 | Q-03 Maestro on Expo dev/preview builds (D-074), incl. **backend reachability for the iOS job** (tunnel or manual-checklist fallback) | Mobile E2E shape | M1 |
| 10 | SPIKE-05 Background upload & crash-safe recording | Principle 2 | M1 (a) |
| 11 | SPIKE-06 pg-boss latency + 60 s note end to end | NFR feasibility, server sizing | M1 (a) |
| 12 | Q-04 Device performance harness on the owner's phones (D-017) | Shortcut latency, budgets, M1 exit 1–2 | M1 (a) |
| 12a | Q-05 expo-updates code signing (verify API; unsigned update rejected in CI; publish-scoped EAS token; `ota-*` reviewer gate) | OTA is the highest-reach code channel (R-28, 06-quality §6.2.1); gates `T0.7-08` | M1 (before `T0.7-08`) |
| 13 | SPIKE-12 part A: iOS App Shortcut / App Intent, quick actions, Google Assistant shortcut (verify) | F1.4 lite (D-066, D-067) | M1 (a) |
| 13a | SPIKE-16 Tablet layouts (`T0.2-18`, M0, S): iPad multitasking and Android multi-window config, `useWindowClass()` 600/1024 breakpoints in react-native-web and Tauri, state across resize, RTL `ListDetail`, Maestro tablet sizes | Gates `T0.2-16` (layout primitives every screen uses, D-100) | M0 (first F0.2 task) |
| 14 | SPIKE-08 Arabic search normalization (`T3.5-30`, M0, proposed) | Search and routing | M1 entry |
| 15 | SPIKE-09 Prayer times + Hijri in Hermes (`T5.6-11`, M0, proposed) | Date resolver, reminders, Ramadan lite date | M1 entry |
| 16 | SPIKE-10 Notification matrix (`T4.3-20`, M0, proposed) | Reminders and undo actions | M1 entry |
| 17 | SPIKE-04 Agent loop + streaming on native (`T3.1-22`, M1); `T4.6-01` calendar | M2 | end of M1 |
| 18 | SPIKE-11 / `T9.2-12`, `T9.3-11`, `T8.4-15`; `T0.10-10` PDPL (verify) | M4 | M3 |
| 19 | SPIKE-12 (rest) Native extension targets; CarPlay/Android Auto approval path (D-066) | M5 | M4 |

## Consistency of task milestones with dependency order

The full check and its findings are in [04-features § Consistency findings](04-features.md#consistency-findings),
re-run on 2026-12-18 after the decision pass, with `M1a` read as `M1`. Applied in the specs: desktop shell build and
smoke in M0 (C-25), the `T3.1-10` ↔ `T4.7-08` cycle (C-26), the extraction part of the untrusted-text rule as the M1
task `T3.4-93` (C-23, 03-ai side), the meeting eval split `T8.4-13` (M4) / `T8.4-19` (M5) (C-18) and no remaining `M1a`
tags on task rows (C-11), and the two M1 closure fixes: `T2.3-01` lists `T3.4-93` (C-23) and `T5.3-01` is M1 (C-24).
**Still open:** the milestone tags of the acceptance criteria (C-14, E0–E5), bare feature ids in Depends-on cells
(C-27) and Depends-on cells without any task id (C-31), the five pending task rows (§ Ordering moves) and the
tracker's docs-only workflow rules (C-32). M1 is dependency-closed only when the M1 rows have no bare F-ids; `plan-lint`
(M0 exit 10) enforces it.

## Open questions raised by this file

**None.** Every question this file raised was decided in round 3 ([00-decisions.md](00-decisions.md), D-097…D-119) and
`00-decisions.md → Open` is empty. Where each decision lands in this file:

| Old id | Decided as | Where it applies here |
|---|---|---|
| O-Q04 | **D-106**: statistical floors waivable in writing, safety floors never | M1 exit 4 |
| O-R04 | **D-107**: interim personal Apple account only if the organization enrollment is pending at M0 exit | M0 entry, R-26 |
| O-A13 | **D-102**: sensitive facts excluded from AI context unless a per-fact opt-in | M2 (F3.6, Q&A context builder), M3 scope |
| O-AI-12 | **D-105**: TTS cost rule | M2 exit, M3 `T3.3-90` |
| O-AI-13 | **D-104**: no trust button at launch | M1 `T3.4-93`, F2.3, F6.4 payloads |
| O-E2-06 | **D-114**: date-only "النهارده" before Fajr resolves to the end of the running user-day | M1 (F2.4) |
| O-E5-07 | **D-099**: rituals not gated by the nudge window | M2 exit 6 |
| O-E9-07 | **D-103**: off-app delivery is link-only | M6 scope and demo |
| O-AI-14, O-AI-15 | **D-119**: decide after the latency/STT measurements | M1 exit, M2 exit 2 |

Other earlier ids are decided: O-R01 by D-011 and D-012, O-R02 by D-013 (thin slice rejected), O-R03 by D-055 (no legal
review; risk R-20). The questions that earlier passes listed as gating roadmap items were all answered on 2026-12-18 and
are mapped in [04-features § Open owner decisions](04-features.md#open-owner-decisions): O-A09 → D-091 (M0 exit 4),
O-E1-05 → D-075 (M1 checkpoint (a)), O-Q03 → D-084 (M1 exit 1), O-AI-10 → D-083 (release timing when an eval run
exceeds the month; M6 exit 5), O-E9-05 → D-082 (M4 entry), O-AI-11 → D-085 (golden-set consent form), O-A11 → D-094
(`T0.5-16`). Raising the SaaS readiness gate is itself a future owner decision (D-002).
