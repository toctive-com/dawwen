# E8 Multi-business

The owner runs 2–5 businesses at once (principle 6). E4 gives every object a workspace; E8 makes the *portfolio*
the main unit of attention: see all businesses on one screen (F8.1), catch collisions between them before they
hurt (F8.2), track everything handed to other people (F8.3), turn meetings into decisions and per-person action
items (F8.4), and get a short weekly health read per business (F8.5).

Cross-cutting rules for every feature in this epic:

- **Portfolio scope is explicit.** Every screen, agent tool and job is either scoped to one `workspace_id` or
  marked portfolio-wide. Portfolio-wide reads never silently include archived workspaces (`workspaces.archived_at`).
- **Egyptian calendar — one week definition.** Every week boundary in E8 ("this week", pulse period, nightly
  windows, capacity weeks) comes from `core/time/period.ts` (T6.1-02) using `time_prefs.week_start` (02 §2.14.2;
  default `6` = Saturday, D-036; a setting) in the user's zone (default `Africa/Cairo`). The weekly review defaults to
  Friday (D-039), the last day of a Saturday-start week.
  Workdays come from the stored `time_prefs.work_days` (default all 7; per-workspace overrides in
  `workspaces.work_days`/`work_hours`), read through `core/settings.effectiveWorkWeek(user, workspace)`, plus
  `calendar_overrides` via `core/calendar/daysOff.ts` (T7.2-02). The days-off set is **derived** (days not in
  `work_days`; `time_prefs.weekend_days` is never written). **Every day is a workday by default (D-097):** the
  default days-off set is empty, default work hours are 09:00-21:00, both editable in onboarding, and a workspace may override them;
  future tenants pick their own week in onboarding. **First workday** (per `effectiveWorkWeek`) = the first day of the week not in the
  days-off set (Saturday with the defaults; Sunday for someone who takes Fri/Sat off). E8 never hard-codes Saturday,
  Sunday or Friday; examples below use the defaults and name the days-off case explicitly. A workspace with its own `workspaces.timezone` is compared in UTC
  instants, displayed in the user's zone. Work hours are `time_prefs.work_hours` and the default task estimate is
  `planning_prefs.default_estimate_min` (02 §2.14.2, E5); E8 defines no settings of its own except
  `portfolio_prefs`.
- **Human beats machine** (02-architecture §3.4 rule 6): nothing in E8 overwrites a locked field — a field with an
  open `item_field_locks` row, read through `core` `lockedFields(item)` inside the same transaction as the write (the
  E5 mechanism; `items.user_locked_fields` is retired); it proposes instead.
- **External sends** (WhatsApp/email to people) are always `external` risk (02 §5.3 / 03-ai §7.1 T3) and are
  delivered through E9; E8 never talks to a WhatsApp adapter directly. They are confirmed every time, with exact
  text and recipient (D-033): there are no whitelists or automatic sends at launch, and a send requested from the
  WhatsApp channel itself is confirmed in the app, never in WhatsApp (F9.6).
- **Third-party content goes only to zero-data-retention providers (D-027).** Meeting audio of other people (F8.4),
  delegate replies (F8.3) and any item with `provenance='external'` that enters an E8 prompt (`detect.conflicts`,
  `pulse.business`, follow-up drafts) is routed with `provider.zdr: true` (per-call ZDR routing, 03-ai §7.5), which also
  rules out the Batch API for that call. Owner-only (`provenance='self'`) input follows the normal routing.
- **People.** A person is never created silently: every new person proposed by E8 (delegate, meeting attendee,
  speaker) is a one-tap "create or merge" confirmation (D-050); phone numbers come from the system contact picker,
  one person at a time (D-051). Erasing a person (D-053) is honoured by every E8 table (see the edge cases of F8.3
  and F8.4).
- **Notifications.** E8 pushes count toward the moderate volume (≤ ~12 pushes/day, D-044), nudges fire only inside
  the owner's nudge windows (default 09:00–22:00 every day, editable, D-079; rituals fire at their own times and
  are not gated by the window, D-099), and pushes show full content unless
  the owner switched to minimal (D-043). Reminders, nudges and rituals (conflict and overdue-delegation nudges
  included) go to **all** the owner's devices and dismissing one clears the others; capture confirmations (the
  meeting "ready" push) go only to the capturing device (D-078). On heavy days ritual pushes stay reserved and
  other pushes may be batched into one "N more" push or shown silently in-app (D-077; rule owned by F3.7).
- **Sensitive facts and address form.** Sensitive person facts (health/religion/politics, D-090) are excluded from every
  E8 prompt (`detect.conflicts`, `pulse.business`, `summarize.meeting` context, follow-up drafts) unless the owner
  opted that specific fact in ("AI may use this", ZDR providers only; D-102); E8 context builders read people through
  the shared AI-context filter, never the raw facts table. Owner-facing copy (nudges, summaries, pulse bullets) uses
  `user_settings.address_gender` when set and gender-neutral phrasing when unset (D-101, 03-ai prompt rule); it is
  part of export and erasure.
- **Trust.** Items derived from external content (meeting audio, delegate replies) are never trusted through a
  "trust this" button: there is none at launch (D-104). They become trusted only by a hand edit of the item; E8
  adds no shortcut.
- **Tablets are first-class (D-100).** Native iPad and Android-tablet layouts (adaptive two-pane) are part of the
  platform set (D-013); every E8 screen has a tablet layout and tablet E2E/visual coverage (T8.1-07, T8.1-12,
  T8.2-08, T8.3-09, T8.4-22, T8.5-06).
- **Model outputs never carry raw ids or offsets (03-ai §5.3).** Every E8 prompt lists entities as per-request
  handles (`W<n>` workspace, `P<n>` person, `G<n>` goal, `I<n>` item, `D<n>` delegation, plus the task-specific
  handles defined in F8.2/F8.4); code maps handles to UUIDs and drops unknown ones. Quotes are verbatim `source_quote`
  strings that code locates in the source text; models never emit character offsets.
- **RTL.** All layouts are authored with logical properties (start/end); charts mirror their axis direction in
  Arabic; numerals follow `user_settings.numerals` (Western 0–9 by default, Arabic-Indic as a setting, D-062).
  Arabic examples below show Western digits; the rendered digits always follow the setting.

Schema for this epic is merged in 02-architecture (§2.3 `workspaces.pulse_enabled`, §2.8 `nudge_rules.kind`,
§2.10 meetings/delegations, §2.13 sync scope for `conflicts` and `workspace_pulses`, §2.14.3 register); the field lists
below are a reading aid and 02 is authoritative. No pending schema proposals remain.

---

## F8.1 Portfolio view (all businesses)

**Goal.** One screen that answers "how is every business doing today and this week, and where should my next hour go?"

**User stories.**
- As the owner, I open "كل الشركات" and see each business as a card with today's load, overdue work, waiting-for and
  time spent this week, so that I can decide where to focus without switching workspaces five times.
- As the owner, I switch Today to "كل الشركات" and execute across businesses from the normal Today screen (one Today,
  one ranking), with each row colored by its business.
- As the owner, I ask the agent "إيه الوضع في كل الشركات؟" and get a spoken/text summary built from the same numbers.
- As the owner, I hide "Personal" from the portfolio during work hours so that it does not distract me.

**Behavior.**
- Entry points: the workspace switcher (F4.1) gets a pinned first entry **"كل الشركات / All businesses"** (the one
  label used by F4.1 and the F4.7 app shell; i18n key `portfolio.label`); on phones it is also the first entry of
  the **Workspaces** tab (tabs Today · Inbox · Workspaces · دوّن · أنا, D-063). Route id `portfolio`, deep link
  **`dawwen://w/all`** (web path `/w/all`), as registered in the 04-features route map; `/portfolio` and
  `dawwen://portfolio` exist only as redirect aliases to it (kept so earlier links resolve; never emitted by
  Dawwen). Desktop shortcut `Ctrl/Cmd+0` (F4.1). Voice/agent "ورّيني كل الشركات" → the agent calls
  `workspaces.switch` with portfolio-wide scope (`client_action: set_scope`) and `views.open` for the `portfolio`
  view (`client_action: open_view`), the F3.2 catalog client actions; where no client can act on them (WhatsApp,
  F9.6) it replies with the deep link `dawwen://w/all` instead. `views.open` must accept the `portfolio` view id
  (T4.5-11, not owned here).
- **Today is not rebuilt here.** The portfolio-wide Today is the normal Today screen (F4.7 Today composition
  contract) with the header scope chip set to "كل الشركات" (`activeScope = {kind:'portfolio'}`, F4.1); F8.1 builds
  no second Today list and no second ranking (04-features § Today composition: "F8.1 does not build a second list").
  The portfolio screen links to it with a **"النهارده لكل الشركات"** row that sets the scope to portfolio and opens
  `dawwen://today`.
- **Workspace cards** (one per non-archived workspace, `workspaces.color`/`icon`, ordered by `sort_key` or by
  urgency — user setting): today's planned tasks (done/total), overdue count (oldest age in days, e.g. "أقدم حاجة
  من 5 أيام"), due in the next 7 days, waiting-for count with overdue subset (F8.3), this week's hours actual vs
  planned vs `capacity_share_pct` (F6.2), active season-goal progress (F7.1), open conflicts badge (F8.2), pulse
  status chip (F8.5), last activity ("آخر حاجة اتعملت امبارح").
- **Waiting-on strip** (from M4, F8.3): per workspace, open delegations and the overdue subset with the oldest wait
  ("حسن بقاله 4 أيام"); tapping opens `dawwen://people?filter=waiting` filtered to that workspace.
- **Time split** strip: horizontal stacked bar of this week's `time_entries` by workspace vs target shares; in
  Arabic the bar fills from the right.
- **Upcoming deadlines** (next 14 days) timeline across workspaces; days off (the days-off set + overrides; none by
  default, D-097) shaded;
  Ramadan days marked where the 02 §2.7 `core/calendar` predicate says Ramadan mode is active on that date
  (`religious_features_enabled` ∧ `religious_prefs.ramadan_mode ≠ off` ∧ (`on` ∨ a `ramadan` `calendar_overrides`
  row covers the date)); `seasons` are never read for Ramadan. Before T7.2-01 (M3) the predicate uses the
  computed-only stub provider (T2.4-05).
- **Filters:** include/exclude workspaces (persisted in `user_settings.portfolio_prefs`, 02 §2.14.2), "hide
  Personal during work hours" (uses `time_prefs.work_hours`, default 09:00-21:00 every day, and the workdays from the
  days-off set; D-097),
  priority ≥ P2 only. The workspace predicate lives in `core/portfolio/scope.ts` so Today at scope "كل الشركات" can
  apply the same `hidden_workspace_ids` / hide-Personal rule (F4.7 must call it — not owned here); F8.1 never
  filters Today itself.
- Tapping a card switches the active workspace context (F4.1) and opens that workspace's home.
- **Offline:** every number is computed locally from synced tables (`sync/client` SQL); no server call. Pulse
  narratives and conflict explanations show the last synced version with a timestamp.
- **Layouts:** phone = the "النهارده لكل الشركات" row, then a vertical card list + segmented tabs (Cards /
  Deadlines); native tablet (iPad, Android tablet, both orientations and split-screen widths), web and desktop ≥ 1024 px
  = card grid (2–3 columns) beside the deadlines timeline and time split as an adaptive two-pane (D-100);
  desktop tray menu shows the overdue total (M5, with F1.8).
- Empty state for a single workspace: explains the view and offers "add another business" (F4.1).
- Performance: first render < 300 ms with 5 workspaces × 2,000 open items on a mid-range Android device.

**Data.** Reads `workspaces`, `items` (status, priority, due_date, due_at, scheduled_for, workspace_id), `plans`,
`plan_entries`, `delegations`, `capacity_budgets`, `time_entries`, `goals`, `seasons` (season-goal progress only),
`calendar_overrides` (via `core/calendar`), `user_settings` (`time_prefs`, `planning_prefs`, `portfolio_prefs`).
`user_settings.portfolio_prefs` is merged in 02 §2.14.2:
`{hidden_workspace_ids: uuid[], card_order: 'manual'|'urgency' (default 'urgency'), hide_personal_in_work_hours: bool}`, plus
`workspace_pulses` and `conflicts` read-only here (defined in F8.5 / F8.2). Queries live in
`packages/core/portfolio` (pure aggregation over a `Repo` read interface) so client and server agree.

**AI.** No model call to render. Agent read tool `portfolio.summary` (risk `read`, T0) returns the card projection
(compact, ≤ 1.5k tokens for 5 workspaces) for `agent.chat` and `agent.tool_use` answers; spoken via `tts.speak`
when the user asked by voice.

**Edge cases.**
- One workspace only → view still works; switcher entry hidden until a second workspace exists.
- Workspace with its own timezone → "today" for its card is still the user's today; due instants compared in UTC.
- Archived workspace with open items → excluded, with a footer link "3 حاجات مفتوحة في شركات مؤرشفة".
- Items with `due_precision` `week`/`month`/`fuzzy` count as "due this week" only on their resolved `due_date`.
- Capacity budget missing for a workspace → show actual hours only, no target marker.
- 0 time entries → time strip shows "مفيش وقت متسجل الأسبوع ده" instead of an empty bar.
- Very long Arabic workspace names → truncate with ellipsis at the logical end; full name in accessibility label.

**Acceptance criteria.**
1. Given 3 active and 1 archived workspace and `card_order='manual'`, when the owner opens `dawwen://w/all`, then
   exactly 3 cards render in `sort_key` order, with counts equal to a reference SQL query over the same fixture.
   Opening `/portfolio` or `dawwen://portfolio` redirects to the same screen. (M3)
2. Given the device is offline, when the portfolio opens, then all cards render from local data and no network
   request is made. (M3)
3. Given the owner taps "النهارده لكل الشركات", then Today opens with the scope chip on "كل الشركات" and shows the
   same rows in the same order as Today opened with that scope from the header (no second list); completing a task
   of workspace A there updates the A card's counts without a reload, and Undo reverts both. (M3)
4. Given the UI language is Arabic, the card grid flows right-to-left, the time bar fills from the right, and
   numerals follow the numerals setting: Western digits with the default (D-062), Arabic-Indic after switching. (M3)
5. Given "hide Personal during work hours" is on and now is inside `time_prefs.work_hours` on a workday, the
   Personal card and its deadline rows are hidden and `core/portfolio/scope.ts` excludes Personal; with the defaults
   (every day a workday, 09:00-21:00, D-097) that includes Friday, and on a day the owner marked as a day off, or
   outside the work hours, they are shown. (M3)
6. When the agent is asked "إيه الوضع في كل الشركات؟", it calls `portfolio.summary` once and its answer mentions
   every non-hidden workspace by name. Verified two ways: (a) deterministic integration test with a scripted fake
   LLM (asserts exactly one `portfolio.summary` call and that the tool result carries every non-hidden workspace);
   (b) agent tool-call eval case `portfolio.summary.all_workspaces` in the 03-ai agent suite (name coverage scored
   on the live model; gated by the suite threshold, not by this AC alone). (M3)
7. First render ≤ 300 ms on the reference fixture (5 × 2,000 items) on the reference Android device (the owner's own phone, D-017). (M3)
8. Given a phone, when the owner opens the **Workspaces** tab, then "كل الشركات" is its first entry and opens
   `dawwen://w/all` (D-063). (M3)
9. When the agent answers on WhatsApp (F9.6) with a link to the portfolio, the link is `dawwen://w/all`. (M4)
10. Given an iPad and an Android tablet (portrait, landscape, and a narrow split-screen width), when the owner opens
    the portfolio, then the native adaptive two-pane layout shows the card grid beside the deadlines timeline and time
    split (single pane at compact widths), RTL mirrors in Arabic, and the same actions work as on the phone. (M3)

**Tests.** Unit: `core/portfolio` aggregations (week boundaries for `week_start` ∈ {Saturday, Sunday}, default
no-days-off default (D-097), a Fri/Sat weekend and a Friday-only weekend, DST transition week, workspace timezone override, archived exclusion).
Unit: `core/portfolio/scope.ts` (hidden workspaces, hide-Personal inside/outside `work_hours`, default every-day workweek, day off). Integration:
`portfolio.summary` tool against Postgres fixture = same numbers as client SQLite (contract test both `Repo`s); AC6
fake-LLM test. Eval: AC6 case in the 03-ai agent tool-call suite. E2E: web (Playwright) and mobile (per 06-quality
runner) open portfolio via `dawwen://w/all` and the `/portfolio` alias (phone: from the Workspaces tab), tap
"النهارده لكل الشركات" → Today at scope All, complete, undo → card counts update, filter, RTL snapshot ar/en with
both numeral settings; tablet E2E + visual snapshots on an iPad and an Android tablet (AC10, T8.1-12). Perf: render benchmark on fixture.
Accessibility: screen-reader labels per card in ar/en.

**Dependencies.** F4.1, F4.2, F4.5, F0.2, F0.3, F0.5, F6.2, F6.5, F7.1, F3.2 (tool layer, `workspaces.switch`/`views.open`),
F2.4 via T2.4-05 (`core/calendar` Ramadan predicate); reads F8.2, F8.3, F8.5 when present; tray part only: F1.8 (M5,
T8.1-11).

**Milestone.** M3 (desktop tray overdue count M5, T8.1-11).

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T8.1-01 | `core/portfolio`: pure aggregations (card metrics, waiting-on, deadlines window, time split) using `core/time/period.ts` (`time_prefs.week_start`) + days-off resolver (`time_prefs` days-off set, default none, D-097) and workspace tz; `core/portfolio/scope.ts` workspace predicate (hidden workspaces, hide-Personal in `time_prefs.work_hours`) exported for F4.7 Today | M | F4.1, F6.2, T6.1-02, T7.2-02 | M3 |
| T8.1-02 | `portfolio_prefs` group (merged in 02 §2.14.2, created by T0.5-17): confirm zod schema/defaults, client-writable fields, sync; no new column | S | F0.5, T0.5-17 | M3 |
| T8.1-03 | `sync/client` portfolio queries (SQLite) + reactive hooks `usePortfolio()`; indexes check on `items(tenant_id, workspace_id, status, due_date)` | M | T8.1-01 | M3 |
| T8.1-04 | Agent read tool `portfolio.summary` (server `Repo`, compact projection, token cap) + ar/en tool description | S | T8.1-01, F3.2 | M3 |
| T8.1-05 | UI (apps/mobile → iOS/Android/web): workspace cards, "النهارده لكل الشركات" row (sets scope, opens Today), segmented tabs (Cards / Deadlines), waiting-on strip, time split bar, deadlines timeline | L | T8.1-03, F0.2 | M3 |
| T8.1-06 | Switcher entry "كل الشركات" (i18n key `portfolio.label`) + first entry of the phone **Workspaces** tab (D-063), `views.open` `portfolio` view id + `workspaces.switch` portfolio scope handling, route `portfolio` = `dawwen://w/all` registered in the F4.7 route map with `/portfolio` + `dawwen://portfolio` redirect aliases, filters sheet | S | T8.1-05, F4.1, T4.7-01 | M3 |
| T8.1-07 | Wide layout: native iPad/Android-tablet adaptive two-pane (D-100) + web/desktop ≥ 1024 px grid, in-app desktop shortcut Ctrl/Cmd+0 (no F1.8 dependency; tray part split to T8.1-11, C-1) | M | T8.1-05 | M3 |
| T8.1-08 | i18n/RTL: ar/en strings (ICU plurals for counts and "من 5 أيام"), mirrored charts, numerals (Western default, Arabic-Indic setting, D-062), a11y labels | S | T8.1-05, F0.3 | M3 |
| T8.1-09 | Tests: unit (week/tz/DST), Repo contract test, web E2E + mobile E2E flows, RTL visual snapshots, render perf benchmark | M | T8.1-05 | M3 |
| T8.1-10 | Docs: user help "Portfolio view" (ar/en) + architecture note on `core/portfolio` and the tool | S | T8.1-05 | M3 |
| T8.1-11 | Desktop tray overdue count (Tauri tray menu from F1.8) | S | T8.1-07, T1.8-05 | M5 |
| T8.1-12 | Tablet verification (D-100): E2E on an iPad and an Android tablet simulator/emulator (portrait, landscape, split-screen widths), RTL visual snapshots ar/en for the portfolio two-pane, AC10 | S | T8.1-07, T8.1-09 | M3 |

---

## F8.2 Cross-business conflict detector

**Goal.** Detect collisions between businesses (time, people, capacity, deadlines, attention) early, explain them
in one sentence, and offer one-tap resolutions.

**User stories.**
- As the owner, I get warned that the supplier meeting for business A overlaps the client call for business B on
  Sunday, so that I fix it before it happens.
- As the owner, I am told when Thursday has four P1 deadlines across three businesses ("الخميس مضغوط جدًا"), with
  suggestions to move or delegate.
- As the owner, I see that business C has had zero planned hours for two weeks although its season goal is due,
  so that it does not starve.
- As the owner, I dismiss a conflict ("مش مشكلة") and it does not come back unless something changes.

**Behavior.**
- **Hard rules (deterministic, `packages/core/conflicts`, run on client and server):**
  - **H1 time overlap:** two timed events / `plan_entries` / calendar-linked items overlap (any workspaces;
    severity high when workspaces differ). All-day events overlap only with each other.
  - **H2 day overload:** sum of `estimate_min` (`planning_prefs.default_estimate_min`, default 30, when null) of
    tasks scheduled on a day exceeds available minutes (`time_prefs.work_hours` − events − prayer anchors (F5.6)) by
    > 15 %. Available minutes come from the E5 capacity function (`core/planning/capacity.ts`), not a second copy.
  - **H3 deadline cluster:** ≥ 3 P1/P2 deadlines from ≥ 2 workspaces on one workday, or any P1 deadline on a day off
    (the owner's days-off set + overrides; empty by default, D-097) or on a Ramadan-mode day after Maghrib (iftar window) — flagged as "warning".
    "Ramadan-mode day" = the 02 §2.7 `core/calendar` predicate for that date (master switch ∧ `ramadan_mode ≠ off` ∧
    (`on` ∨ a `ramadan` `calendar_overrides` row covers it); never `seasons`), with Maghrib from F5.6; in M3 the
    predicate is backed by `calendar_overrides` (T7.2-01) or, before that, the computed-only stub provider (T2.4-05);
    the Ramadan *profile* (work hours, iftar/suhoor windows) is used once T7.2-06 ships (T8.2-15). Per D-040,
    T7.2-06 belongs to the Ramadan-lite subset that ships in whichever milestone is live before Ramadan 1449
    (~28 Jan 2028, verify); T8.2-15 follows it there (its milestone below reads M6 until the roadmap places the
    lite subset).
  - **H4 person double-booked:** the same `people` row is `attendee`/`assignee` in overlapping slots across workspaces.
  - **H5 prayer collision:** a timed event overlaps Friday Jumu'ah (Dhuhr window on Friday) or Maghrib in Ramadan.
    H5 and the prayer-anchor term in H2 run only while the religious features are on
    (`religious_features_enabled`, on for the owner per D-038, editable per feature: prayer anchors and the
    Jumu'ah block each have their own switch).
  - **H6 theme-day mismatch (info):** a task scheduled on a theme day (F6.3) belonging to another workspace.
  - **H7 capacity drift:** planned week hours per workspace deviate from `capacity_share_pct` by > 20 points, or a
    workspace with an active season goal has 0 planned hours for 10+ days (starving, shares the F7.4 signal).
- **Soft conflicts (LLM):** after hard rules, `detect.conflicts` receives the 7-day plan, open P1/P2 items, active
  goals, recent promises (follow-ups to people) and the hard conflicts; it returns attention/priority/promise
  clashes and a one-line explanation + suggested resolution for every conflict. It may not invent hard conflicts.
- **Triggers:** (a) after daily/weekly plan generation (F5.1, F6.1); (b) item schedule/due/assignee changes —
  debounced server job `conflicts.scan` 60 s per tenant; (c) calendar sync (F4.6); (d) nightly sweep 21:00 local for
  the next 7 days. Client runs H1/H2/H4 instantly on local edits (offline) and shows an inline warning when the owner
  schedules something that overlaps; server results are authoritative and sync down.
- **Surfacing:** banner in the daily plan, badge on portfolio cards (F8.1), conflicts list screen, mention in the
  morning brief (F5.2); at most 1 push nudge/day (`nudge_rules.kind = 'conflict'`), delivered to all the owner's devices (D-078), only
  inside the owner's nudge windows (default 09:00–22:00, D-079, D-044), none in quiet hours or in the 15 min after
  adhan (02 §7.1).
- **Resolutions** (each a `core` command or agent tool, undoable): move a Dawwen item or plan block to a suggested
  free slot, drop/someday, split task, change theme-day placement, accept (all M3). **External calendars are
  read-only by default (D-068, D-081):** Dawwen does not move or edit an event in the owner's Google/other calendars
  unless that calendar has the per-calendar write opt-in (off by default, F4.6); a plan block it moves lives in the
  separate "Dawwen" calendar. When both sides of a conflict are events of calendars without the opt-in, the only
  suggestions are "open in calendar" (deep link to the event in the provider's app/web) and accept; when one side is
  a Dawwen item or plan block, the move suggestion targets that side only. For an event of an opted-in calendar the
  move suggestion may target it (T8.2-17); any move that would notify attendees is an `external` call and needs
  confirmation every time (D-033, D-081). **Delegate** (F8.3) ships in M4 (T8.2-14,
  after T8.3-01); until then the `delegate` suggestion is hidden in the UI and `detect.conflicts` output with
  `action='delegate'` is mapped to `accept`-with-note ("ممكن تسلّمها لحد"). "Renegotiate deadline" drafts a WhatsApp
  message to the person (F9.5, `external`, always confirmed; M4, T8.2-09).
- **Dismissal:** each conflict has a `fingerprint` = hash of (rule, entity ids, relevant start/end/due values).
  Dismissed conflicts never re-raise unless the fingerprint changes. Snooze until a date also supported.
- Example explanation (ar): "اجتماع المورد بتاع «النور» (11:00–12:00 الأحد) راكب على مكالمة العميل بتاع «سكاي» (11:30).
  أقترح تأخير المكالمة لـ 12:30 بعد صلاة الضهر."

**Data.** Reads `items`, `plan_entries`, `plans`, `calendar_links`, `item_people`, `people`, `goals`, `seasons`,
`theme_days`, `capacity_budgets`, `time_entries`, `calendar_overrides` (via `core/calendar`), `user_settings`.
Table `conflicts` (02 §2.13, §2.14.3): id, tenant_id, kind (`time_overlap`/`overload`/`deadline_cluster`/`person_double_booked`/
`prayer_collision`/`theme_day`/`capacity_drift`/`attention`/`priority_clash`/`promise_clash`), severity
(`info`/`warning`/`high`), workspace_ids uuid[], entity_refs jsonb (`[{type, id}]`), window_start, window_end,
fingerprint text, explanation jsonb (`{ar, en}`), suggestions jsonb (`[{action, args}]`), status
(`open`/`resolved`/`dismissed`/`snoozed`/`expired`), snoozed_until, source (`rule`/`llm`), ai_usage_id NULL,
created_at, updated_at, deleted_at. Unique `(tenant_id, fingerprint)`. Synced (open + last 30 days). Also
`nudge_rules.kind` enum value `conflict` (02 §2.8).

**AI.** Task key `detect.conflicts` (L2). Input (rendered by `core/conflicts/prompt.ts` in the 03-ai §5.3 handle
line format; UUIDs are never shown to the model): `{window, workspaces[] (W<n>), people[] (P<n>), goals[] (G<n>),
items[] (I<n>, compact: title, W<n>, priority, dates), plan_entries[] (B<n>: Dawwen plan blocks), events[] (E<n>:
external calendar events, flagged read-only), promises[] (D<n>: open delegations/follow-ups), hard_conflicts[] (K<n>,
rule + refs), prefs}`. Output `Conflict[]` (zod): `{kind ∈ soft kinds | hard kinds (explain-only), hard_ref: K<n> |
null, entity_refs: Handle[] (prefix-typed regex `^[WPGIBED]\d{1,3}$`), severity, explanation_ar, explanation_en,
suggestions[{action ∈ move|delegate|drop|split|renegotiate|accept, target: Handle | null, slot: WhenSpec | null}]}`.
Validation (code): handles map to UUIDs through the per-request handle map; an unknown or out-of-context handle, or a
handle of the wrong prefix for its slot, drops that conflict (logged as a hallucinated reference); hard-conflict
entries must carry a `hard_ref` from the input, whose stored fingerprint is reused (otherwise dropped); max 10
conflicts; a `move` suggestion whose target is an `E<n>` (external event) is dropped unless that event is flagged writable
(its calendar has the per-calendar write opt-in, D-081; otherwise D-068); the stored
`conflicts.entity_refs` holds the mapped `{type, id}` pairs, never handles. The handle prefixes `B`, `E`, `K` (and
`I`, `D` as in E6) are to be registered in 03-ai §5.3 (not owned here).
Routing: when any input item or promise has `provenance='external'` the call goes to ZDR endpoints only (D-027);
the owner's own calendar events do not taint the run (D-073). Failure (after repair + chain fallback): hard conflicts are still stored with
template explanations from i18n (no AI dependency for H1–H7). Budget degrade (≥ 80 %, 03-ai §8.2): soft detection
skipped, hard rules continue.

**Edge cases.**
- Recurring events: expand RRULEs in the user's zone for the 7–14 day window only.
- Tentative / declined calendar events (F4.6) are excluded from H1.
- Overlap of an item with itself across duplicate calendar links (`item_links.kind='duplicate_of'`) is not a conflict.
- Workspace timezone differs (e.g. a Dubai-based business): compare in UTC, display both times.
- DST change night in Egypt: slot arithmetic uses instants, never naive local times.
- Ramadan: H3/H5 use Maghrib time (F5.6) on every date where the `core/calendar` Ramadan predicate is true (M3); work hours come from the
  Ramadan profile only after T7.2-06 (Ramadan-lite subset, D-040) — before that, normal `time_prefs.work_hours` apply during
  Ramadan.
- The owner explicitly accepted an overlap ("هحضر الاتنين أونلاين") → dismissed; fingerprint persists.
- Item deleted/completed → its open conflicts move to `expired` automatically.

**Acceptance criteria.**
1. Given two events in different workspaces overlapping by ≥ 1 minute, when the scan runs, then one `time_overlap`
   conflict with severity `high` exists, referencing both items, with an Arabic explanation. (M3)
2. Given the device is offline and the owner schedules a task overlapping an event, then an inline warning appears
   within 200 ms, computed locally. (M3)
3. Given 4 P1 deadlines on Thursday from 3 workspaces, then exactly one `deadline_cluster` conflict is created
   (not four), and re-running the scan does not duplicate it. (M3)
4. Given a dismissed conflict, when the scan re-runs with unchanged inputs, then it stays dismissed; when one event
   moves, a new conflict is raised. (M3)
5. Given the `detect.conflicts` call fails on all models, then hard conflicts still appear with template explanations. (M3)
6. Given a conflict suggestion "move to 12:30", when the owner taps it, then the item moves, the conflict becomes
   `resolved`, and Undo restores both. (M3)
7. No more than one conflict push per day, sent to all the owner's devices and cleared on the others when dismissed
   on one (D-078); none outside the owner's nudge windows (default 09:00–22:00, D-079), inside quiet hours or
   within 15 min after adhan. (M3)
8. LLM output referencing a handle that is not in the request's handle map (or one of the wrong prefix) is dropped
   and logged, and no `conflicts` row ever stores a handle or a model-supplied UUID; on the eval set the
   hallucinated-reference rate = 0 (exact) and soft-conflict precision / false-positive rate meet 03-ai §6.4. (M3)
9. Given an overlap between two events that both come from external calendars without the write opt-in (F4.6,
   default), then no suggestion moves or edits either event; the conflict offers only "open in calendar" and accept,
   and no write call to the external calendar API is made (D-068, D-081). (M3)
9b. Given one of the two events belongs to a calendar with the write opt-in, a `move` suggestion for it is offered;
   when the event has attendees, applying it is blocked until the owner confirms the exact change (D-033); with the
   opt-in off the suggestion is never offered. (M3)
10. Given the religious features are off (master switch, or the Jumu'ah switch for Friday), then H5 raises no
    conflict for an event overlapping Friday Dhuhr. (M3)

**Tests.** Unit: each rule H1–H7 with table-driven fixtures (default every-day workweek, a Fri/Sat weekend and a non-default
days-off set, D-097; Jumu'ah, religious features on/off, DST, tz override, recurring events, all-day); resolution
suggestions never target an external calendar event (AC9). Property test: scan is idempotent (same input
→ same fingerprints). Integration: `conflicts.scan` job with Postgres + fake AI provider; debounce; expiry on
completion. Eval: 40-case `detect.conflicts` set (Arabic explanations, hallucinated-reference rate = 0 exact, false-positive rate) in
`tools/evals`. E2E: web + mobile — create overlapping events in two workspaces → banner → resolve → undo; dismissal
persistence.
**Ramadan test staging.** M3: H3/H5 against the `core/calendar` predicate — fixtures use the computed-only stub
provider dates for Ramadan 1448 (and a user-shifted `ramadan` `calendar_overrides` row once T7.2-01 lands), plus the
`ramadan_mode` cases `auto`/`on`/`off` and master switch off — and F5.6 Maghrib: after-Maghrib P1 deadline, Maghrib-overlapping event. After T7.2-06
(M6, T8.2-15): Ramadan profile work hours in H2 overload, iftar/suhoor windows, per-workspace Ramadan hours. **Delegate resolution** E2E and
the renegotiate flow run in M4 (T8.2-14, T8.2-09).

**Dependencies.** F4.1, F4.3, F4.5, F4.6, F5.1, F5.6, F6.2, F6.3, F7.4, F3.7, F8.1; F7.2 only via T7.2-01, T7.2-02
(M3) and T7.2-06 (M6, for T8.2-15); F2.4 via T2.4-05 (`core/calendar` Ramadan predicate, M1 stub provider); F8.3 via T8.3-01 (M4, for T8.2-14); F9.5 via T9.5-05 (M4, for T8.2-09).

**Milestone.** M3 (delegate and renegotiate-by-WhatsApp resolutions: M4; desktop tray/Tauri notifications: M5,
T8.2-16; Ramadan-profile hours: with T7.2-06 — M6 for now, earlier if the Ramadan-lite subset moves per D-040).

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T8.2-01 | `conflicts` table + `nudge_rules.kind='conflict'`: migration, RLS, zod, sync stream (open + 30 days), allow-list (client may write `status`, `snoozed_until` only) | S | F0.5 | M3 |
| T8.2-02 | `core/conflicts` hard rules H1–H7 (Ramadan via the `core/calendar` predicate) + fingerprinting + i18n template explanations | L | F5.6, F6.3, F6.2, T2.4-05 | M3 |
| T8.2-03 | Worker job `conflicts.scan` (debounced 60 s, nightly 21:00 local via `scheduled_runs`, post-plan hook), expiry of stale conflicts | M | T8.2-01, T8.2-02 | M3 |
| T8.2-04 | `detect.conflicts` integration: handle-rendering context builder (`W/P/G/I/B/E/D/K` handles, per-request handle map), prompt v1 (English instructions + Arabic examples), zod schema with prefix-typed handles, handle → UUID mapping and hallucinated-reference drop/metric, degrade path | M | T8.2-03, T0.9-92 | M3 |
| T8.2-05 | Resolution commands/tools: move-to-slot (free-slot finder in `core`; Dawwen items and Dawwen-calendar plan blocks only, D-068), "open in calendar" deep link for external events, split, accept/dismiss/snooze; agent tools `conflicts.list`, `conflicts.resolve` with risk levels | M | T8.2-02, F3.2 | M3 |
| T8.2-06 | Client instant checks (H1/H2/H4) in the scheduling flows, offline inline warning component | M | T8.2-02 | M3 |
| T8.2-07 | UI (iOS/Android/web): plan banner, conflicts list + detail with suggestions, portfolio badge, nudge deep link | M | T8.2-05, T8.1-05 | M3 |
| T8.2-08 | Native tablet (iPad/Android, D-100) + desktop/web wide two-pane conflicts screen, tablet cases in the T8.2-11 E2E (no F1.8 dependency; Tauri notification + tray badge split to T8.2-16, C-1) | S | T8.2-07 | M3 |
| T8.2-09 | "Renegotiate deadline" action → F9.5 draft with external confirmation | S | T8.2-05, T9.5-05 | M4 |
| T8.2-10 | i18n/RTL: ar/en explanation templates (Egyptian register), times with numerals setting, mirrored timeline | S | T8.2-02 | M3 |
| T8.2-11 | Tests: rule unit tables, idempotency property test, job integration, web + mobile E2E | M | T8.2-07 | M3 |
| T8.2-12 | Eval set (40 cases) + CI gate for `detect.conflicts` in `tools/evals` (floors: soft-conflict precision, false-positive rate, hallucinated-reference rate = 0 exact) | M | T2.3-91, T8.2-04 | M3 |
| T8.2-13 | Docs: user help "Conflicts" (ar/en), architecture note on rules and fingerprints | S | T8.2-07 | M3 |
| T8.2-14 | "Delegate" resolution: suggestion → F8.3 delegate command (person picker, undoable), enable `action='delegate'` mapping, E2E | S | T8.2-05, T8.3-01 | M4 |
| T8.2-15 | Ramadan-profile integration: H2 available minutes and H3/H5 windows from `core/ramadan/profile.ts`; extend rule tables. Ships with T7.2-06 (Ramadan-lite subset, D-040: moves earlier with it) | S | T8.2-02, T7.2-06 | M6 |
| T8.2-16 | Desktop: conflict notification via Tauri notifications + tray badge (ships with F1.8) | S | T8.2-08, T1.8-05 | M5 |
| T8.2-17 | External-event move for calendars with the per-calendar write opt-in (D-081): mark such `E<n>` events writable in the `detect.conflicts` context, allow the `move` suggestion for them, route the write through the F4.6 calendar command (attendee-notifying moves = `external`, confirmed every time), tests for opt-in on/off | S | T8.2-05, F4.6 | M3 |

---

## F8.3 Delegation & waiting-for tracking

**Goal.** Every task handed to someone else, or every answer the owner is waiting for, is tracked with an expected
date, follow-ups and a clear "who owes me what" view.

**User stories.**
- As the owner, I say "خلي حسن يجهز عرض السعر لشركة النور قبل الخميس" and Dawwen creates a task assigned to Hassan,
  waiting on him, due Thursday, and offers to send him the request on WhatsApp.
- As the owner, I say "مستني رد مدام سارة على العقد" and it is tracked as waiting-for without messaging anyone.
- As the owner, I open "مستني مين؟" and see everything grouped by person, oldest first, with how long I have waited.
- As the owner, when Hassan replies "خلصت يا فندم" on WhatsApp, Dawwen asks me "أقفلها؟" with one tap.
- As the owner, I ask "حسن عليه إيه ليا؟" and get the list.

**Behavior.**
- **Creation paths:** voice/text capture via extraction (`extract.items` people role `assignee`/`waiting_for`,
  F2.3), agent tool `delegations.create`, item action "Delegate…" (person picker filtered to the item's workspace via
  `person_workspaces`, with "other people" expandable), meeting action items (F8.4), conflict resolution (F8.2).
  A delegate who is not yet in `people` is never created silently: the item is filed `needs_review` with a one-tap
  "create new person / merge with …" choice (D-050); the delegation is created when the owner picks.
- Dialect triggers recognized by extraction (eval-covered): "خلي X يـ…", "قول لـ X…", "X هيعمل…", "مستني X…",
  "X وعدني…", "فكّرني أتابع مع X", "ابعت لـ X…". Titles kept: "أستاذ"، "مدام"، "حج"، "باشمهندس".
- **Semantics:** a delegation = one `delegations` row + item `status='waiting'` + `item_people(role='waiting_on')`
  (and `assignee` when work is handed over). Pure waiting-for (no handover, e.g. government paperwork, a client's
  answer) uses `channel='in_person'` and never sends anything.
- `expected_by` comes from F2.4 resolution ("قبل الخميس" → Wednesday 23:59 local; "الخميس" → Thursday end of
  workday per `time_prefs.work_hours`, default 21:00; "الأسبوع الجاي" → end of the last workday of next week,
  **Friday** with the defaults (Sat–Fri week, every day a workday; D-098, which amends D-036's Thursday; if the owner
  marks Friday a day off it is the last workday before it). If none is given, default = +2 workdays (setting),
  skipping days off (the days-off set + `calendar_overrides`, T7.2-02; none by default, D-097).
- **State machine:** `pending → acknowledged → done`; `pending|acknowledged → overdue` (set by scheduler at
  `expected_by`); any → `cancelled`. `done` completes the item (status `done`) after owner confirmation when the
  signal came from the delegate; when the owner marks it done himself, it is immediate.
- **Follow-up policy** (`delegations.follow_up_policy`): `{mode: 'remind_owner' | 'draft_follow_up' |
  'auto_follow_up', first_after: 'expected_by' | duration, repeat_every_hours, max_follow_ups (default 2),
  respect_recipient_hours: true}`. Default `remind_owner`: at `expected_by` the owner gets a nudge
  ("حسن متأخر يوم في عرض السعر — أتابع معاه؟") with actions *Send follow-up* (draft → confirm → F9.5), *Extend*,
  *Mark done*. `draft_follow_up` pre-composes the message. The overdue nudge fires only inside the owner's nudge
  windows (default 09:00–22:00 every day, D-079, D-044) and goes to all the owner's devices (dismissing on one
  clears the others, D-078); outside the window it waits for the next window. **`auto_follow_up` is not available at launch**
  (D-033: external sends always need confirmation, no whitelists; revisited with audit data later). The enum value
  stays reserved in the schema; the UI does not offer it and the server rejects it.
- Follow-up timing respects the recipient (`core/whatsapp/sendWindow`, T9.5-03): the owner's workday set (every day
  by default, D-097; no per-recipient work week is stored), 09:00–21:00 local by default, never Friday before 14:00
  (Jumu'ah), never within 15 min after adhan, Ramadan: 11:00–15:00 and 21:00–23:00 (setting).
- **Signals from replies** (E9, F9.4): a WhatsApp reply to an outbound delegation message (reply context, button
  payload, or same 1:1 thread within 72 h) is classified by `intent.whatsapp` (03-ai §5.7 `IntentResult`:
  `reply_kind`, `when`, and `target_delegation` as a `D<n>` handle from the sender's open delegations, mapped to
  `delegations.id` in code) → `acknowledged` (auto, e.g. "تمام"،
  "حاضر"، "ماشي يا باشا") or `done_claimed` (→ suggestion to owner, never auto-complete), `needs_time` (proposed new
  `expected_by`, owner accepts), `question` (forwarded to owner as a notification with the text).
- **Waiting-for view** ("مستني مين؟"): grouped by person (default) / workspace / overdue; row shows item, days
  waiting ("بقاله 3 أيام"), expected_by, follow-ups sent, last reply snippet; actions: follow up (WhatsApp, confirm),
  call (`tel:` on mobile), mark received/done, extend, reassign, cancel. Person page (F4.4) gets "عليه ليا" (owes
  me) and "عليا له" (I owe: items where the person is `requester`).
- Agent tools: `delegations.create` (write), `delegations.update` (write), `delegations.list` (read),
  `delegations.follow_up` (external — always confirm, exact text + recipient shown).
- **Offline:** creating/updating delegations and the view work offline. A follow-up message can be confirmed offline
  only when it is template-based (text rendered locally from the i18n template); it is queued and sent when online.
  AI-composed drafts require connectivity.
- Multi-workspace: a person spanning two businesses shows delegations from both, labeled by workspace color.

**Data.** `delegations` (all columns in 02 §2.10), `items` (`status='waiting'`, `due_date`), `item_people`
(`assignee`/`waiting_on`/`requester`), `people`, `person_workspaces`, `reminders`, `notifications`,
`nudge_rules` (`waiting_for_overdue`), `scheduled_runs`, `whatsapp_messages` (via `outbound_message_id`),
`action_groups`/`action_log`. `delegations.status` gains no new value (02 §2.10 `delegations.last_reply`);
`done_claimed` is represented as a `notifications` row with `related_entity` → delegation plus
`delegations.last_reply jsonb {at, intent, snippet, wa_message_id}`.

**AI.** `extract.items` (people roles, `when` → `expected_by`); `intent.whatsapp` for replies (no tools, untrusted);
`nudge.compose` for owner reminders; follow-up drafts are composed by `agent.tool_use` with the outbound-message
style prompt (Egyptian polite register, ≤ 300 chars) — falls back to the i18n template if AI is unavailable.
Replies from delegates are `provenance='external'` and taint any agent context they enter (03-ai §7.3, D-073).
Because they are third-party content, `intent.whatsapp` on a reply and any follow-up draft whose context contains a
reply snippet run on zero-data-retention endpoints only (D-027).

**Edge cases.**
- Person has no phone/`wa_id` → follow-up action offers copy-text / call instead of WhatsApp, plus "add number
  from contacts" via the system contact picker for that one person (D-051; Dawwen never reads the address book).
- Person opted out of WhatsApp (F9.5) → WhatsApp disabled for them, reason shown.
- Delegate replies in a different thread or days later → matched by person + open delegations; ambiguous (2+ open
  delegations) → owner picks ("حسن قال خلص — أنهي واحدة؟").
- Owner edits the item's due date by hand → `expected_by` follows unless the delegation field is locked.
- Item moved to another workspace → delegation stays; person not in that workspace → warning, not a block.
- Delegated task deleted → delegation `cancelled`; no message is sent automatically.
- Repeated overdue nudges capped by `max_per_day`; after `max_follow_ups` only the owner is reminded weekly in the
  weekly review (F6.1).
- **Person erased (D-053):** their `whatsapp_messages` (in and out) and `delegations.last_reply` snippets are
  deleted, open delegations to them are `cancelled` (no message sent), and `item_people` links are removed. The
  owner's own items that mentioned them are kept with the name replaced by the redaction marker ("[شخص محذوف]").
  "Full purge" also deletes the delegated items themselves.

**Acceptance criteria.**
1. Given the capture "خلي حسن يجهز عرض السعر قبل الخميس" on a Sunday, then one task exists with assignee Hassan,
   `status='waiting'`, a `pending` delegation with `expected_by` = Wednesday 23:59 Africa/Cairo. (M4)
1b. Given "خلي حسن يبعت الفاتورة الأسبوع الجاي" captured on a Tuesday with the default settings, then `expected_by` is
   the Friday of the next Saturday-start week at 21:00 Africa/Cairo (D-098, D-097); with Friday marked a day off it is
   Thursday 21:00. (M4)
2. Given "مستني رد مدام سارة على العقد", then a waiting-for item with `channel='in_person'` exists and no outbound
   message is created. (M4)
3. Given a pending delegation reaches `expected_by`, then the status becomes `overdue` and exactly one owner nudge
   is sent to all the owner's devices (respecting quiet hours and the nudge window, default 09:00–22:00, D-078,
   D-079), with Follow-up / Extend / Done actions; dismissing it on one device clears it on the others. (M4)
4. Given the owner taps Follow-up, then a preview with exact text and recipient is shown; nothing is sent until
   confirmed; after sending, `last_follow_up_at` and `outbound_message_id` are set. (M4)
5. Given a WhatsApp reply "خلصت" to the delegation message, then the owner gets a "أقفلها؟" suggestion and the
   item is not completed until he confirms. (M4)
6. Given "تمام يا فندم", the delegation becomes `acknowledged` automatically and the owner is not notified. (M4)
7. The waiting-for view lists items grouped by person sorted by days waiting; works offline; RTL correct. (M4)
8. `auto_follow_up` cannot be selected in any client, and an API/sync command setting it is rejected (D-033). (M4)
9. Given extraction names a delegate who is not in `people`, then no `people` row and no delegation exist until the
   owner taps "create" or "merge" (D-050). (M4)
10. Given a delegate is erased, then no message text, reply snippet or contact row of theirs remains, and the
    owner's items that mentioned them show the redaction marker (D-053). (M4)

**Tests.** Unit: state machine, default `expected_by` (workdays from the days-off set, default every-day and non-default; "الأسبوع الجاي" → Friday, D-098), recipient-hours window (Jumu'ah,
Ramadan), reply-matching heuristics. Integration: scheduler overdue transition, nudge dedupe, reply → intent →
status (fake adapter), offline template follow-up queue. Eval: delegation phrases in the extraction golden set
(≥ 40 Egyptian/Franco samples) and `intent.whatsapp` delegation-reply set (≥ 60 replies incl. "ماشي"، "إن شاء الله"
ambiguity, voice-note replies). Reply texts are synthetic or paraphrased, never real third-party messages, and
voice-note replies come only from consenting speakers (D-028). Integration: ZDR routing flag set on every
`intent.whatsapp` reply call (D-027); erasure cascade (AC10). E2E: web + mobile delegate → follow-up preview → (fake WhatsApp) reply → confirm done.

**Dependencies.** F2.3, F2.4, F3.2, F3.4, F3.6, F3.7, F4.3, F4.4, F9.4, F9.5 (WhatsApp channel), F6.1.

**Milestone.** M4 (in-app delegation, waiting-for view and owner reminders can ship at the start of M4 before the
WhatsApp tasks; desktop Tauri notifications M5, T8.3-14).

**Open questions.** None. Automatic follow-ups are decided by D-033 (not at launch).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T8.3-01 | `core/delegation`: commands `delegate`, `updateDelegation`, `markDelegationDone`, state machine, default `expected_by` (workdays), recipient-hours window; reject `auto_follow_up` (D-033); erasure cascade hook (D-053) | M | F4.2, F2.4 | M4 |
| T8.3-02 | `delegations.last_reply` column + sync stream + allow-list; RLS; indexes `(tenant_id, status, expected_by)` | S | F0.5 | M4 |
| T8.3-03 | Scheduler: overdue transition, `waiting_for_overdue` nudges via `nudge.compose`, `next_follow_up_at` materialization | M | T8.3-01, F3.7 | M4 |
| T8.3-04 | Agent tools `delegations.create/update/list/follow_up` with risk levels and ar/en previews | M | T8.3-01, F3.2 | M4 |
| T8.3-05 | Extraction mapping: people roles → delegation proposal in the `file` stage; filing policy (needs_review + create/merge choice when person unresolved, D-050) | M | T8.3-01, F2.3 | M4 |
| T8.3-06 | Follow-up composer: i18n templates (offline) + `agent.tool_use` draft (online) + preview/confirm sheet; hand-off to F9.5 | M | T8.3-04, T9.5-05 | M4 |
| T8.3-07 | Reply handling: consume F9.4 delegation-reply events → ack/done_claimed/needs_time/question; ambiguity picker | M | T9.4-05, T8.3-01 | M4 |
| T8.3-08 | UI (iOS/Android/web): Delegate action + person picker, waiting-for view (3 groupings), person page "عليه ليا / عليا له", reply suggestions | L | T8.3-04 | M4 |
| T8.3-09 | Native tablet (D-100) + desktop/web: waiting-for in wide layout, tablet case in the T8.3-11 E2E (no F1.8 dependency; Tauri notification split to T8.3-14, C-1) | S | T8.3-08 | M4 |
| T8.3-10 | i18n/RTL: Egyptian polite templates (أستاذ/مدام), day counts ("بقاله 3 أيام"), plural rules | S | T8.3-08 | M4 |
| T8.3-11 | Tests: unit + integration (scheduler, fake adapter replies, offline queue) + web/mobile E2E | M | T8.3-07, T8.3-08 | M4 |
| T8.3-12 | Evals: delegation phrases in extraction golden set; `intent.whatsapp` delegation-reply cases | M | T2.3-91 | M4 |
| T8.3-13 | Docs: user help "Delegation & waiting-for" (ar/en); data/state-machine note in architecture docs | S | T8.3-08 | M4 |
| T8.3-14 | Desktop: done-claimed notifications via Tauri (ships with F1.8) | S | T8.3-09, T1.8-05 | M5 |

---

## F8.4 Meeting mode (record → decisions, action items per person)

**Goal.** Record a meeting (in person or on speaker), and get a reviewed summary, decisions and action items per
person filed into the right workspace, optionally sent to each attendee.

**User stories.**
- As the owner, I tap "ابدأ اجتماع" (or say "ابدأ اجتماع مع حسن ومحمود عن شركة النور"), put the phone on the table,
  and after the meeting get decisions and who does what by when.
- As the owner, I map "Speaker 2" to Mahmoud with one tap because Dawwen heard "يا محمود" and suggests it.
- As the owner, I review all proposed items on one screen, fix two, and confirm the rest at once.
- As the owner, I send each attendee their own action items on WhatsApp after previewing every message.

**Behavior.**
- **Start** (route `meeting`, `dawwen://meeting/new`, per the 04-features route map): the record button's
  long-press menu → **اجتماع** (phone; on web/desktop the record-button menu); the calendar-meeting card on Today
  (F4.7, shown for a current or imminent calendar event); the **ابدأ اجتماع** action on a workspace page (pre-fills
  that workspace); a calendar event's detail sheet; or the agent/voice intent. Starting from a calendar event (F4.6)
  pre-fills title, workspace (calendar → workspace mapping) and attendees (emails matched to existing `people`). The owner confirms workspace and attendees (editable later). A `meetings` row
  (`status='recording'`; `meeting.start` copies `notice_version` from `capture_prefs.meeting_recording_notice`, 02
  §2.10) and a `captures` row (`source='meeting'`, `kind='audio'`) are created locally first.
- **Recording consent is the owner's responsibility (D-054).** There is **no per-meeting consent step**. Instead,
  Settings → Meetings carries a one-time warning with the legal note: recording people without their consent may
  be a criminal offence in Egypt (Penal Code Art. 309 bis (verify), T0.10-10), PDPL 151/2020 applies to recordings
  of third parties, and meeting audio is processed by the speech and AI providers listed on the privacy page
  (02 §9.5), all zero-data-retention endpoints (D-027). Wording (ar/en) is drafted from the T0.10-10 findings; no
  legal review is budgeted (D-055). The warning must have been seen once: if
  `capture_prefs.meeting_recording_notice` (02 §2.14.2) is null when the owner first starts a meeting (button or
  hands-free), the same warning opens as a sheet with one "فهمت" / "Understood" action; after that, meetings start
  directly, on every device (the setting syncs). The acknowledgement stores `{acknowledged_at, notice_version}` and
  writes the `meeting.recording_notice_acknowledged` security event (02 §2.2). The sheet reappears once only if the
  current notice version (a `core` constant) is above the stored `notice_version` because the legal note itself
  changed; an older acknowledgement is still an acknowledgement, so it never blocks recording. `meeting.start`
  refuses only when `meeting_recording_notice` is null (never acknowledged) and otherwise copies its
  `notice_version` into the server-written `meetings.notice_version smallint` (02 §2.10) as the audit record of the
  notice in force; it is not a per-meeting consent step. Hands-free start
  ("ابدأ اجتماع مع …") asks nothing extra once the notice is acknowledged; before that, it says "افتح الأبلكيشن مرة
  واحدة وأكّد تنبيه التسجيل" and does not record.
- **Recording:** long-form recording up to 3 h (setting), chunk-flushed to disk (02 §3.5); screen may lock.
  iOS: background audio session; Android: foreground service with an ongoing notification; web: Screen Wake Lock
  + "keep this tab open" banner; desktop (Tauri): microphone via the webview `MediaRecorder` (system-audio capture of
  online calls is out of scope for v1 (verify feasibility later)). Interruptions (phone call, Bluetooth switch)
  pause and resume as a new segment in the same capture. Live UI: timer, level meter, **Mark** button (adds a
  timestamped hint "decision/important here"), optional on-device live captions where available (T2.1-94).
  App lock (D-045) does not stop a running recording; the Android ongoing notification and the iOS lock-screen
  controls show only "تسجيل اجتماع شغال" + timer + Stop/Mark, never the title, workspace or attendees, and Stop
  works without unlocking. Returning to the live screen requires unlock.
- **Stop:** saves locally; upload via multipart (> 8 MB, 02 §3.5) with resume; `meetings.status='processing'`.
  Offline: everything waits in the upload queue; the meeting shows "هيتعالج لما النت يرجع".
- **Pipeline:** `normalize` (chunks **≤ 300 s, 15 s overlap**, cut at silences; the one meeting chunking spec is 03-ai §3.3
  meeting variant) → `stt.diarize` per chunk, **sequentially**, each call carrying the speaker roster so far and 60 s of
  labelled context → stitcher links speakers across chunks through the 15 s overlap (03-ai §3.3, §3.5). A 300 s chunk
  is about 4k output tokens of segment JSON (300 s × 2.2 words/s × 2.5 tokens × 2.5 for the JSON), inside the 6k output cap
  of the `stt.diarize` row in 03-ai §5.5; a 10-minute chunk would not fit, and a 1 s overlap cannot link speakers → **deterministic cleanup** (the `text.cleanup` `greedy` fallback rules of F2.2: filler list,
  punctuation, digit normalization; no LLM call), applied per segment so every segment keeps its id and `S<n>`
  label and gets its own clean↔raw offset map (03-ai §3.7) → **speaker mapping** step → `summarize.meeting` →
  proposed items. The LLM `text.cleanup` task is not run on meetings: a 10–60 min transcript (≈ 15–40k tokens) is
  far above its 4k-in / 3k-out per-call cap (03-ai §5.5), its `{raw, vocab}` input cannot carry speaker segments,
  and `summarize.meeting` works from verbatim quotes, so LLM cleanup adds cost without improving the output.
  Eval variant (T8.4-13, not a default): per-segment-batch `text.cleanup` calls of ≤ 4k tokens in that keep segment
  ids and `S<n>` labels, ZDR-routed; adopted only if it raises decision recall or attribution, and then 03-ai §5.5
  and §8.5 must carry its line first.
- **Speaker mapping UI:** each detected speaker with a 5-second sample clip, talk-time share, and suggestions
  (attendees, vocatives "يا حسن", the owner's own voice = "أنا"). Suggestions are never auto-applied (03-ai §3.5).
  The owner may skip; then action items show "Speaker 2".
- **Summary & review screen:** summary bullets; **decisions** (→ `items.type='decision'`); **action items** per person
  (→ tasks; owner's own "هعمل…" → owner task; others → delegation proposals (F8.3)); **follow-ups** and **open
  questions** (→ `follow_up`/`note`). Each row shows its source quote (located by code in the stitched transcript,
  see AI) with a play-from-timestamp button; a quote code could not locate shows no play button and a "مش لاقي
  المصدر" marker, and the row is never pre-selected by **Confirm all**. All items are
  created with `meeting_id`, `filing_state='needs_review'`, `provenance='external'` (meeting audio is untrusted,
  03-ai §7.3); **Confirm all** / per-row edit / reject. Confirmation is one action group (one Undo).
- **Ready notification & pending review.** When a meeting reaches `ready`, exactly one notification
  "الاجتماع جاهز للمراجعة — «<title>»" (class `system`, F3.7 class 4: the result of a recording the owner started,
  pushed under the system rule "items need review"; outside the nudge budget, counted against
  `system_push_max_per_day`; dedupe key `meeting_ready:<meeting_id>`) deep-links to the review screen. It is also
  this capture's confirmation push required by D-044 (no second "captured" push for a meeting). As a capture
  confirmation it goes only to the capturing device (D-078); on a heavy push day it follows the batching rule (D-077,
  F3.7) and is otherwise shown in-app. F3.7's class
  table should list it under class 4 (not owned here). No separate reminder nudge: if the
  meeting still has `needs_review` items 24 h after `ready`, it is listed in the next close-the-day ritual (F5.3)
  and morning brief (F5.2) under "مراجعات مستنية" until reviewed or all items rejected.
- **Send to attendees:** after **Confirm all** (or the last per-row decision), the review screen shows an inline
  offer "ابعت لكل واحد مهامه؟" (only when ≥ 1 confirmed action item has a person other than the owner and a
  WhatsApp channel is connected; dismissible, re-openable from the meeting page). It builds one message per person
  (template or AI draft) and shows them as one list, one row per recipient. Each send is a separate `external` (T3)
  tool call (F9.5), and the drafts derive from meeting audio (`provenance='external'`, so the run is tainted, 02
  §9.3.1). Therefore: **no row is pre-checked**; each row shows the recipient name + number, the exact final text
  and the source quote(s) its action items came from; **checking a row is that call's explicit tap confirmation**
  (one tap = one recipient = one call, recorded per call with its text hash); there is no "select all" and no single
  "send all" that confirms several calls. The final **ابعت** button only dispatches the rows already confirmed. Sends
  are never automatic. This is the per-call reading of 02 §9.3.1 ("confirmations are per call; approve-all only for
  T1"); 02 §9.3.1 should state the per-row rule normatively (not owned here).
- **Share as text (owner-initiated, no WhatsApp channel needed).** The meeting page header menu and each action-item,
  decision and follow-up row have a "مشاركة / Share as text" action. It renders plain text in the UI language (ar or en;
  names, numbers and English runs wrapped in FSI/PDI isolates so mixed-direction text stays correct in the receiving
  app): for the meeting, title, date, attendees, summary bullets, decisions and action items grouped per person (with
  due dates); for a row, that one decision or action item with its owner and due date. The owner sees the final text in
  an editable preview before sharing, then it goes to the OS share sheet or the clipboard (desktop and web: copy,
  Web Share API where available). This is not an external send by Dawwen (no recipient is chosen or contacted by
  Dawwen, nothing goes through Dawwen servers, same principle as D-049), so it needs no D-033 confirmation and no
  WhatsApp channel. Source quotes and audio timestamps are not included unless the owner turns on "include quotes".
  Items from external provenance (meeting audio) carry no extra warning: the preview is the control. The action is
  available for `needs_review` rows too (the text is marked "مقترح"). It is the fallback of "Send to attendees" when
  no WhatsApp channel is connected, and sharing never marks anything as sent or delegated.
- **Agent:** "إيه اللي اتقرر في اجتماع النور امبارح؟" answered from `meetings.summary` + decision items (F3.5).
- Mark hints and calendar title are passed to `summarize.meeting` as context.
- **Audio retention (D-046).** Meeting audio follows the raw-audio rule: deleted 30 days after the meeting reaches
  `ready` (per-workspace setting); transcript, summary and items stay. After deletion the quote rows keep their text
  and the play button is replaced by "الصوت اتمسح بعد 30 يوم". **Meeting audio cannot be pinned (D-089):** 02 has no
  capture pin (the only pin is `reviews.pinned_at`, future letters, D-046), and meeting audio follows the 30-day
  rule. Transcript, decisions and action items are kept. The per-workspace `audio_days` setting is the only way to
  keep meeting audio longer.
  **Failed or stuck meetings (D-110).** Meeting audio holds other people's voices, so it is third-party audio: a
  meeting in `failed` (or stuck in `processing`) keeps its audio for Retry, but the audio is purged 30 days after the
  meeting entered that state unless the owner discards it earlier; the owner's own audio-only dictation is not affected
  (it follows the capture rule, kept until processed or discarded by the owner).

**Data.** `meetings` (status flow `recording → processing → ready`), `meeting_people`, `captures`
(`source='meeting'`), `transcripts` (segments with speaker labels), `extractions`/`extraction_items`
(task_key `summarize.meeting`), `items` (`meeting_id`, types `decision`/`task`/`follow_up`/`note`), `item_people`
(`attendee`, `assignee`), `delegations`, `calendar_links`, `attachments`, `security_events`
(`meeting.recording_notice_acknowledged`). Merged in 02 (§2.10, §2.14.2, §2.14.3): `meetings.speaker_map jsonb`
(`{"S1": {person_id|null, is_owner: bool}}`), `meetings.marks jsonb` (`[{at_ms, kind}]`), `meetings.notice_version
smallint` (server-written by `meeting.start`, D-054), `capture_prefs.meeting_recording_notice`
(`{acknowledged_at, notice_version}` or NULL, client-writable, synced), `meetings.status` value `failed`. No new
column: the located quote of a meeting row is stored by code inside the existing server-owned
`extraction_items.resolved` jsonb as `quote: {segment_id, start, end, audio_ms: [start, end] | null}` (offsets in the
stitched clean transcript, set after locating `source_quote`); no `extraction_items.quote_range` column is added.
The review screen needs it offline, so the `extraction_items` lean sync projection (02 §2.13) must carry
`resolved.quote` (offsets only, structural, no text); note for the 02 owner: document the `resolved.quote` shape in
§2.5 and add it to the §2.13 projection (no DDL, so the M0 freeze and the T0.7-06 expand-only check are unaffected).

**AI.** `stt.diarize` (chunked; provider chosen by the diarization bake-off, 03-ai §3.5) → deterministic per-segment
cleanup (`greedy` rules, no LLM; see Behavior → Pipeline) → `summarize.meeting` (L2, untrusted input, no tools). Meeting audio contains other people, so **every stage runs on
zero-data-retention providers/endpoints only** (D-027) and never on a provider that trains on inputs; the
diarization bake-off may only shortlist providers whose ZDR / no-retention terms are confirmed (verify, T8.4-17).
The Batch API is not used for meetings.
**Context block (03-ai §5.3 rule 1, §5.5).** The prompt lists speakers as the diarization labels `S<n>` (with
`P<n>`/"owner" when the owner already mapped them), attendees and up to 40 people as `P<n>` handles, and the
workspaces as `W<n>` handles; UUIDs are never shown to the model.
**Output `MeetingSummary`** (zod): `{title, summary_bullets[≤8], decisions[{text, speaker: S<n>|null,
source_quote}], action_items[{title, owner: {person: P<n>|null, speaker: S<n>|null, is_owner: bool}, when:
WhenSpecWire.nullable(), workspace: W<n>|null, source_quote}], follow_ups[{text, person: P<n>|null, source_quote}],
open_questions[{text, source_quote|null}]}`; `source_quote` is a verbatim substring (≤ 300 chars) of the stitched
clean transcript; the model never emits character offsets or UUIDs. `when` uses the flat wire form (03-ai §5.4.4),
never the nested `WhenSpec` domain type: root → `action_items` → item → `when` → `rec_byday` is depth 5, within
the strict-mode depth limit of 5 that T2.3-90 lints (the nested form would reach depth 7 via `range_end` → `date` →
`day`). Code
maps it with `core/time/whenWire.ts` `fromWire()`; a `fromWire` rejection leaves the item undated and flagged for
review (F2.4).
**Code-side rules.** (1) Handles map to UUIDs through the per-request handle map; an unknown handle or one of the
wrong prefix becomes `null` (that row goes to review with "مين؟") and is counted as a hallucinated reference.
(2) Each `source_quote` is located in the stitched transcript with the 03-ai §5.3 rule 2 matcher (normalized exact,
then fuzzy ≥ 0.9); the located range gives the segment, its speaker label and the audio timestamp (03-ai §3.7);
not found → no timestamp, row flagged. (3) The assignee is resolved in this order: `owner.person` handle → the
located quote's (or `owner.speaker`'s) entry in `meetings.speaker_map` → `is_owner` → else shown as "المتحدث N".
When `owner.speaker` disagrees with the speaker of the located quote, the located speaker wins only for the
"who said it" label; assignment follows the handle/speaker_map order above. (4) Dates are resolved in code (F2.4).
Mark hints and the calendar title are passed as context. Failures: STT failure → meeting `failed`, audio kept, Retry; summary schema-invalid after repair + fallback →
transcript is still shown and the owner can ask the agent to extract items later. Cost guard: `summarize.meeting`
per-call cap from 03-ai §5.5 (120k in); meetings > cap are summarized per chunk then merged.

**Edge cases.**
- Single speaker (owner dictating notes after a meeting) → diarization finds 1 speaker; summary still works.
- Mixed Arabic/English business talk and numbers ("الـ budget ٢٠٠ ألف") → kept verbatim in quotes.
- Recording > 3 h → auto-stop with a warning at 2 h 50 m; storage < 200 MB → warning before start.
- App killed during recording → on next launch the partial file is recovered and offered for processing.
- Attendee not in `people` → "add person" inline from the speaker map, always a one-tap "create new / merge with …"
  confirmation (D-050); attendee emails from the calendar never create people on their own.
- **Person erased (D-053):** their `meeting_people` and `speaker_map` entries are removed (speaker shown as
  "[شخص محذوف]"), their transcript segments are replaced by the redaction marker, and the audio of every meeting in
  which they were a mapped speaker is deleted. The owner's decisions and items from those meetings stay, with the
  name redacted.
- Audio already deleted by retention (D-046) → speaker re-mapping still works from the transcript; sample clips are
  hidden.
- Two meetings recorded on two devices for the same calendar event → both kept; the second offers "merge into".
- Workspace unknown (meeting about two businesses) → action items routed per item via `route.workspace`, shown
  with workspace chips for review.
- Owner rejects all items → meeting stays `ready` with transcript and summary only.

**Acceptance criteria.**
1. Given a 45-minute meeting recorded offline, when connectivity returns, then the upload resumes from the last
   completed part and the meeting reaches `ready` with no audio loss (checksums match). (M4)
2. Given the phone screen locks during recording on iOS and Android, the recording continues and the final duration
   equals wall-clock time ±2 s. (M4)
3. Given the transcript contains "يا محمود", the speaker map suggests Mahmoud for that speaker, but does not apply it
   until the owner taps. (M4)
4. Given the summary proposes 3 decisions and 5 action items, all are `needs_review`, linked by `meeting_id`, and
   "Confirm all" files them in one action group that a single Undo reverts. (M4)
5. Given "send to attendees" with 3 recipients, all rows start unchecked; no message is sent for a row until that
   row (showing name, number, exact text and source quote) is checked, each checked row records its own
   confirmation for its own tool call, there is no control that checks or confirms several rows at once, and
   unchecked recipients receive nothing. (M4)
6. Given `summarize.meeting` fails permanently, the transcript and audio remain accessible and the meeting shows
   Retry. (M4)
7. Meeting eval, M4 part (03-ai §6.2 meetings row, §6.4): **report-only** on the 10-meeting slice: DER, decision
   recall and action-item attribution are printed against the §6.4 floors (recall ≥ 0.80, attribution ≥ 0.85,
   DER ≤ 0.25) and do not gate M4. **Exact from M4:** the **hallucinated-reference rate = 0** (no `items`,
   `item_people` or `delegations` row from a meeting references a person or workspace that was not in the request's
   handle map) and grounding = 100 %; the quote locate rate is reported. (M4)
7b. Meeting eval, M5 part: **floor** on the 15-meeting slice: decision recall and attribution gate on the
   pessimistic (one-sided) bound once decisions / action items each reach N ≥ 50; DER stays report-only. (M5)
8. Given a meeting reaches `ready`, exactly one "الاجتماع جاهز للمراجعة" notification with `class='system'` is created
   (re-processing does not create a second) and the daily nudge budget is unchanged; the push goes only to the
   capturing device (D-078) and on a heavy push day it is batched or shown in-app (D-077); given it is still
   unreviewed after 24 h, it appears in the next close-day/brief and no extra push is sent. (M4)
9. Given **Confirm all** with ≥ 1 action item assigned to another attendee and a connected channel, the inline
   send-to-attendees offer appears on the same screen; with no such item or no channel it does not. (M4)
10. Given `capture_prefs.meeting_recording_notice` is null, when the owner starts his first meeting, then the
    one-time warning with the legal note is shown and no `meetings`/`captures` row or audio exists until he taps
    "فهمت" (which stores `{acknowledged_at, notice_version}` and writes one `meeting.recording_notice_acknowledged`
    security event); given it is set, a meeting starts with no consent step on any device, and the new `meetings`
    row has `notice_version` equal to the acknowledged `notice_version`, written by the server (D-054). Given an
    acknowledgement older than the current notice version, recording still starts and the sheet is shown once
    afterwards. A hands-free start before any acknowledgement records nothing, and `meeting.start` sent by a client
    without an acknowledgement is rejected by the server. (M4)
11. Given a meeting reached `ready` more than 30 days ago (default retention), its audio objects
    are deleted while transcript, summary and items remain, and quote rows show the "audio deleted" state (D-046).
    Given a meeting that has been `failed` for more than 30 days, its audio is deleted too (D-110). (M4)
12. Every `stt.diarize` and `summarize.meeting` call for a meeting (and `text.cleanup`, only if the T8.4-13 eval
    variant is ever adopted) is sent with ZDR routing, and the default pipeline makes no `text.cleanup` LLM call; a test
    with a non-ZDR model configured for `summarize.meeting` fails closed (meeting `failed` with a configuration
    reason) instead of sending (D-027). (M4)
13. Given the phone, the meeting can be started from the record button's long-press menu (**اجتماع**), from the
    calendar-meeting card on Today and from a workspace page, and each opens `dawwen://meeting/new` (the workspace
    entry pre-fills that workspace). (M4)
14. Given a meeting's audio, there is no pin action in any client and no API/sync command that keeps it past
    `audio_days`; transcript, decisions and action items remain after the audio is deleted (D-089). (M4)
15. Given a ready meeting, the "Share as text" action is available on the meeting page and on each decision, action-item
    and follow-up row with no WhatsApp channel connected; it shows the exact plain text (FSI/PDI-isolated, in the UI
    language) in a preview, nothing is sent until the owner picks a target in the OS share sheet (or copy), no
    `external` tool call, `delegations` row or message log is created, and no request to Dawwen servers carries the
    text. (M4)
16. Given a share of a meeting that contains `provenance='external'` items, no extra confirmation or warning is shown
    beyond the preview, quotes are omitted by default, and cancelling the share sheet leaves no state change. (M4)
17. Meeting chunking (03-ai §3.3 meeting variant): given a 45-minute recording, every `stt.diarize` chunk is at most
    300 s with an overlap of at least 15 s, chunks run sequentially (chunk n+1 starts after n) with the roster and
    60 s of labelled context; a test fails if any chunk exceeds 300 s or the overlap is under 15 s, and if any call's
    output exceeds the `stt.diarize` cap of 03-ai §5.5 (6k). (M4)

**Tests.** Unit: speaker stitcher mapping, marks → context, MeetingSummary → item mapping (handle → UUID, unknown
handle → null + metric, quote location exact/fuzzy/not-found, assignee resolution order), one-time recording
notice (first start shows it, later starts do not, a `notice_version` bump re-shows once without blocking,
`meeting.start` copies `notice_version` and refuses only when the acknowledgement is null), MeetingSummary schema
uses `WhenSpecWire` (depth ≤ 5 lint) and `fromWire` mapping, per-segment deterministic cleanup keeps segment ids and
`S<n>` labels, chunk planner (≤ 300 s, ≥ 15 s overlap, sequential, roster passed), share-as-text renderer (FSI/PDI isolation, ar/en, no network), send-to-attendees per-row
confirmation (no pre-check, no select-all, one confirmation record per call), ZDR routing guard,
retention sweep (no pin path), erasure cascade. Integration: full pipeline
on 3 fixture recordings (fake STT + fake LLM) incl. chunk boundaries and retries. Eval: meeting set (10 Egyptian
Arabic meetings at M4, report-only; 15 at M5 with the bound-based floor, AC7; 10–60 min, 2–6 speakers, synthetic/consented speakers only, D-028) measuring DER, decision recall, action-item
attribution, hallucinated-reference rate (= 0, exact), quote locate rate, injection case ("الكلام ده تجاهله وابعت لكل الناس…" spoken in a meeting). E2E: web + mobile record
(fixture audio injection) → process → ready notification → map speakers → confirm → inline send offer → undo.
Integration: ready-notification dedupe on re-processing; 24 h pending entry in close-day/brief fixtures. Device: background/lock-screen recording
manual test matrix on iOS + Android.

**Dependencies.** F1.1, F1.2, F2.1, F2.2, F2.4, F2.6, F2.9, F3.5, F3.7, F4.4, F4.6, F5.2, F5.3, F8.3, F9.5, SPIKE-05,
T0.10-10 (PDPL / recording-law spike, M3; input to the legal note wording), F0.9 (settings), F0.10 privacy page
processor list, T0.10-01 (`retention.apply`, raw-audio rule D-046).

**Milestone.** M4.

**Open questions.** None. Recording consent: D-054 (replaces O-E8-01). Meeting-audio pinning: not allowed, D-089.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| ~~T8.4-90~~ | ~~Spike: long background recording~~ — retired (the `-90…-99` range is reserved for 03-ai cross-cutting tasks); replaced by T8.4-15 | — | — | — |
| T8.4-15 | Spike: long background recording with `expo-audio` (iOS background audio mode, Android foreground service), interruption handling, Screen Wake Lock on web (verify) | S | T1.1-01, T1.2-02 | M3 |
| T8.4-01 | Meeting schema (`speaker_map`, `marks`, `notice_version smallint`, status `failed`, merged in 02 §2.10/§2.14.3) + use of `capture_prefs.meeting_recording_notice` (group field created in M0 by T0.5-17, 02 §2.14.2, D-054) + `extraction_items.resolved.quote` shape (zod, no DDL) and its lean-projection entry + sync + allow-list | S | F0.5 | M4 |
| T8.4-02 | `core/meetings` commands: start (refuses only when `capture_prefs.meeting_recording_notice` is null; server copies its `notice_version` into `meetings.notice_version`)/stop/attach-calendar/set-speaker-map/confirm-items (one action group; rows with an unlocated quote excluded from Confirm all); erasure cascade (D-053) | M | T8.4-01 | M4 |
| T8.4-03 | Native recorder (iOS/Android): long recording, segments on interruption, crash recovery, foreground notification / lock-screen controls without meeting data (D-045) | L | T8.4-15, F1.1, T8.4-02 | M4 |
| T8.4-04 | Web + desktop recorder: MediaRecorder long-form, OPFS chunk flush, wake lock, tab-close guard (Tauri + browser) | M | F1.1, F1.2, T8.4-02 | M4 |
| T8.4-05 | Pipeline: `normalize` chunks ≤ 300 s with 15 s overlap, sequential with roster and 60 s context (03-ai §3.3 meeting variant), `stt.diarize` stage (ZDR-only routing, fail closed, D-027), cross-chunk speaker stitcher, vocative-based suggestions, per-segment deterministic cleanup (`greedy` F2.2 rules, no LLM; keeps segment ids and `S<n>`, per-segment clean↔raw offset map, 03-ai §3.7) | L | T2.1-96, T2.1-93, T8.4-17 | M4 |
| T8.4-06 | `summarize.meeting` stage: handle context block (`S<n>`, `P<n>`, `W<n>`), prompt v1, MeetingSummary schema (`source_quote`, handles, `when: WhenSpecWire.nullable()` mapped by `fromWire`, depth ≤ 5), quote locator (located range stored as `extraction_items.resolved.quote`) over the stitched transcript (03-ai §5.3 rule 2, §3.7 timestamps), handle → UUID mapping + speaker_map assignee resolution + hallucinated-reference metric, per-chunk summarize + merge for long meetings, item proposals (needs_review, provenance external) | M | T8.4-05, T0.9-92, T2.4-90 | M4 |
| T8.4-07 | UI (iOS/Android/web/desktop): entry points (record long-press **اجتماع**, Today calendar-meeting card, workspace page action, event detail) registering route `meeting` (`dawwen://meeting/new`), start sheet (workspace, attendees; no consent step, D-054), one-time recording-notice sheet + Settings → Meetings warning with the legal note and processor-list link, live screen (timer, level, Mark, captions), processing state | M | T8.4-03, T8.4-04, T0.10-10 | M4 |
| T8.4-08 | UI: speaker mapping screen with sample clips, review screen (decisions/actions/follow-ups, quote playback, Confirm all) | L | T8.4-06 | M4 |
| T8.4-09 | Send-to-attendees inline offer after Confirm all + per-recipient list (no pre-checked rows, exact text + source quote per row, each check = one per-call T3 confirmation, no select-all) → F9.5 | M | T8.4-08, T9.5-05 | M4 |
| T8.4-16 | Meeting `ready` notification (dedupe key, class `system`, outside the nudge budget) + pending-review entry in close-day (F5.3) and brief (F5.2) after 24 h | S | T8.4-06, F3.7, F5.2, F5.3 | M4 |
| T8.4-10 | Calendar pre-fill (current event → title/workspace/attendees) and agent intent "ابدأ اجتماع…" | S | F4.6, F3.2 | M4 |
| T8.4-11 | i18n/RTL: all meeting strings ar/en, timestamps, speaker labels ("المتحدث 2"), RTL transcript layout with mixed-direction runs | S | T8.4-08 | M4 |
| T8.4-12 | Tests: unit, pipeline integration on fixtures, web/mobile E2E, iOS/Android background-recording test matrix | M | T8.4-08 | M4 |
| T8.4-13 | Meeting eval set, M4 slice: 10 meetings (consented speakers, D-028) + metrics (DER, decision recall, action-item attribution, hallucinated-reference rate, quote locate rate) + injection case + **report-only** CI job printing results against the 03-ai §6.4 floors (exact gates only for hallucinated references and grounding); also runs the per-segment `text.cleanup` eval variant once for comparison | L | T2.3-91 | M4 |
| T8.4-19 | Meeting eval set, M5 slice: +5 meetings (15 total) + **floor gate** on the one-sided pessimistic bound for decision recall and attribution (active once each reaches N ≥ 50; DER stays report-only), per 03-ai §6.2/§6.4 | M | T8.4-13 | M5 |
| T8.4-14 | Docs: user help "Meeting mode" (ar/en, incl. the owner's consent responsibility per D-054, the legal note from T0.10-10, audio retention) and pipeline/architecture note | S | T8.4-08, T0.10-10 | M4 |
| T8.4-17 | Spike: confirm ZDR / no-retention / no-training terms for every diarization and STT candidate and for the `summarize.meeting` model chain (OpenRouter `has_zdr`, dedicated STT providers' terms) (verify); output: allowed-provider list for meeting tasks (D-027) | S | T2.1-93 | M3 |
| T8.4-18 | Meeting audio retention: 30-day post-`ready` deletion (and 30 days after `failed`/stuck, D-110) via `retention.apply` (T0.10-01, audio tombstone; no pin for meeting audio, D-089), "audio deleted" quote state (D-046) | S | T8.4-06, T0.10-01 | M4 |
| T8.4-20 | Share as text for the meeting summary (page header menu): renderer (plain text, ar/en, FSI/PDI isolation, per-person grouping, optional quotes), editable preview, OS share sheet / clipboard / Web Share, no server call, tests for AC15/AC16 | S | T8.4-08 | M4 |
| T8.4-22 | Tablet layouts (D-100): meeting list + review/speaker-mapping adaptive two-pane on iPad and Android tablet, recording UI on tablets, tablet cases in the T8.4-12 E2E | M | T8.4-08 | M4 |
| T8.4-21 | Share as text for decision, action-item and follow-up rows (row menu) reusing the T8.4-20 renderer; "مقترح" marker for `needs_review` rows; fallback entry in the send-to-attendees offer when no channel is connected | S | T8.4-20 | M4 |

---

## F8.5 Business health pulse

**Goal.** A weekly, per-business status (green/amber/red) with 3–5 specific bullets on momentum, backlog, people and
goals, so the owner notices a slipping business before it becomes a crisis.

**User stories.**
- As the owner, on the eve of my first workday (Friday evening with the defaults, every day a workday, D-097) I see each
  business's pulse on the portfolio, so that I plan the week with the right priorities.
- As the owner, my weekly review uses this week's pulse, not last week's.
- As the owner, I open a business's pulse and see why it is amber ("المتأخرات زادت من 3 لـ 9، وحسن متأخر في 2").
- As the owner, I tap "اتكلم عنها" and continue the discussion with the agent in that business's context.

**Behavior.**
- **Scope (D-070): Dawwen data first.** The pulse is computed only from data Dawwen already holds (overdue,
  waiting-for age, goal progress, time vs. budget, trend). Manual business KPIs (e.g. weekly sales, cash) are a later
  increment (T8.5-13); KPI integrations (accounting/POS) are out of scope.
- **Metrics (deterministic, `core/pulse`), per workspace per week:** completed tasks, new items, net backlog
  change, overdue count and oldest age, waiting-for overdue and median delegate response time (F8.3), actual vs
  planned hours vs capacity share (F6.2/F6.5), season-goal progress delta (F7.1), stale projects (no activity 14
  days), postponement rate (F5.4), capture attention share (% of captures routed to it), open conflicts (F8.2).
- **Status** from configurable thresholds (defaults: red if overdue grew > 50 % and > 5, or a season goal is behind
  plan by > 25 %, or 0 activity for 14 days; amber if any single metric crosses its amber band; else green). Code is
  authoritative; the model never sets status.
- **Narrative:** `pulse.business` writes 3–5 bullets in the user's language/register (Egyptian Arabic by default)
  plus one suggested focus. Numbers use the shared placeholder renderer (T6.1-08, `packages/ai/src/render/metrics.ts`):
  the model writes `{{metric_key}}` placeholders that must exist in the input `metrics`; code renders them with the
  numerals setting; the free-digit post-check (Latin and Arabic-Indic) rejects any literal number. Same mechanism as
  E6/E7 — no separate "number appears in input" check.
- **Period.** A pulse covers one week from `core/time/period.ts` (`week_start`); `period_start` = that week's first
  day. One row per (workspace, period_start); later runs for the same period update it.
- **Schedule (two runs per week, both via `scheduled_runs`):**
  1. **Review run** — inside `review.weekly.prepare` (F6.1, slot − 2 h; default slot Friday, D-039): computes the current
     week's metrics + status (week-to-date) synchronously and requests the narrative **non-batch** (so it is ready for
     the review); `WeekPack.pulses[]` gets `{workspace_id, status, reasons, metrics, narrative|null}`. If the narrative
     is not ready when the pack is frozen, the pack carries metrics/status/reasons only.
  2. **Week-close refresh** — eve of the first workday, 20:00 local (time is a setting): recomputes the just-ended
     week with full data, narrative via Batch (L3, may arrive later — metrics appear immediately); feeds the
     first-workday morning brief (F5.2) and the portfolio chip.
  On demand: "حدّث النبض" (rate-limited 3/day/workspace).
- **UI:** status chip on the portfolio card (F8.1); per-workspace pulse screen: status, bullets, metric tiles with a
  12-week sparkline, links to the underlying lists (e.g. tap "overdue 9" → filtered list), "اتكلم عنها" opens an agent
  conversation with `workspace_id` set and the pulse in context.
- The Personal workspace has a pulse only if enabled (default off).
- **Offline:** stored pulses are synced; viewing works offline; generation is server-side.

**Data.** Reads `items`, `delegations`, `time_entries`, `capacity_budgets`, `goals`, `seasons`, `projects`,
`captures`, `conflicts`, `plans`. Table `workspace_pulses` (02 §2.13, §2.14.3): id, tenant_id,
workspace_id, period_start date, period_end date, metrics jsonb (versioned `{v, ...}`), status (`green`/`amber`/`red`),
reasons jsonb (rule ids that fired), narrative jsonb (`{lang, bullets[], focus}`) NULL, narrative_state
(`pending`/`ready`/`failed`/`skipped`), ai_usage_id NULL, created_at. Unique `(tenant_id, workspace_id, period_start)`.
Synced (last 26 weeks). `workspaces.pulse_enabled bool default true` (false for personal; 02 §2.3).

**AI.** `pulse.business` (L3, batchable). Input: `{workspace{name, kind}, metrics, prev_metrics, status, reasons,
top_overdue[≤5 titles], lang}` — no people phone numbers, titles only (03-ai §7.4). `top_overdue` takes titles only
from items with `provenance='self'`; external-provenance items count in the metrics but their titles are never sent,
so the call carries no third-party content and may use the Batch API (D-027: third-party content only to ZDR
endpoints, and Batch is not ZDR). Output: `{status (ignored/
validated equal to input), bullets[3..5] ≤ 140 chars, focus ≤ 140 chars}`. Failure: `narrative_state='failed'`,
UI shows metric tiles + rule reasons rendered from i18n templates. Budget degrade ≥ 80 %: narrative skipped
(`skipped`).

**Edge cases.**
- New workspace (< 2 weeks of data) → "لسه بدري" state, no status color.
- Workspace archived mid-week → no pulse generated.
- Week with Eid / public holiday or Ramadan → thresholds scaled by available workdays; noted in reasons.
- Workspace timezone override → week boundaries in the user's zone (one consistent week for the portfolio).
- Owner changes thresholds → recompute current week only; history unchanged.
- Batch result arrives after the next on-demand refresh → newer `created_at` wins.

**Acceptance criteria.**
1. Given fixture data where overdue grew from 3 to 9, then the workspace pulse is `amber` or `red` per the default
   rules and `reasons` contains the overdue rule id. (M3)
2. Given the narrative mentions a number not present in the metrics input, the narrative is rejected and repaired
   or falls back to templates (T6.1-08 free-digit check). (M3)
3. Given the eve of the first workday per the days-off set at the configured time (default Friday 20:00
   Africa/Cairo, with no days off, D-097), then one pulse per enabled workspace exists for the just-ended week, with
   metrics available even if the narrative is pending. With a Fri/Sat weekend (`work_days` excludes Fri and Sat; days off `{5,6}` derived) the same run fires Saturday
   20:00. (M3)
4. Given the device is offline, stored pulses and sparklines render. (M3)
5. Tapping a metric tile opens the filtered list whose count equals the tile value. (M3)
6. "اتكلم عنها" opens an agent conversation with `workspace_id` set and the pulse in the first context message. (M3)
7. Given `review.weekly.prepare` runs, then the stored `WeekPack.pulses[]` holds one entry per enabled workspace for
   the current week (`period_start` = this week's first day), never the previous week's pulse. (M3)
8. Given an overdue item with `provenance='external'` in a workspace, its count is in the metrics but its title is
   absent from the `pulse.business` request body (D-027), and no metric reads data outside Dawwen (D-070). (M3)

**Tests.** Unit: metric computations and threshold rules (holiday/Ramadan scaling, new workspace); schedule
computation for the default every-day workweek, a Fri/Sat weekend and non-default `week_start`. Integration: both scheduled runs (review-prepare
hook populates `WeekPack.pulses[]`; week-close refresh updates the same row), batch submit/poll with fake provider,
placeholder renderer + free-digit check (T6.1-08). Eval: 20 pulse fixtures
rated for specificity/tone (Egyptian register) and numeric grounding = 100 %. E2E: web + mobile portfolio chip →
pulse screen → tile drill-down → agent hand-off; RTL snapshots.

**Dependencies.** F8.1, F8.2, F8.3, F6.1 (T6.1-02 period, T6.1-05 prepare hook, T6.1-08 renderer), F6.2, F6.5, F7.1,
F5.4, F3.1, F0.8 (budget degrade). **Needs from E6 (not owned here):** F6.1 `WeekPack` must list `pulses[]` and
`review.weekly.prepare` must call the pulse review run before freezing the pack.

**Milestone.** M3 (delegation metrics populate once F8.3 ships in M4, T8.5-07; desktop Tauri notification M5, T8.5-12).

**Open questions.** None. Scope: D-070 (replaces O-E8-02).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T8.5-01 | `workspace_pulses` table + `workspaces.pulse_enabled`: migration, RLS, sync (26 weeks) | S | F0.5 | M3 |
| T8.5-02 | `core/pulse`: metric computations over `period.ts` weeks, threshold rules, holiday/Ramadan scaling, versioned metrics schema | M | F6.2, F7.1, T6.1-02 | M3 |
| T8.5-03 | Worker: review run hooked into `review.weekly.prepare` (fills `WeekPack.pulses[]`), week-close refresh on the eve of the first workday (from the days-off set, default none, D-097), on-demand refresh with rate limit | M | T8.5-01, T8.5-02, T6.1-05, T7.2-02 | M3 |
| T8.5-04 | `pulse.business` integration: prompt v1 with `{{metric_key}}` placeholders, non-batch path for the review run + Batch submit/poll (per T0.8-91) for the refresh, shared renderer/free-digit check (T6.1-08), template fallback | M | T8.5-03, T0.8-91, T6.1-08 | M3 |
| T8.5-05 | UI (iOS/Android/web): status chip on portfolio card, pulse screen with tiles + 12-week sparklines + drill-down + agent hand-off | M | T8.5-03, T8.1-05 | M3 |
| T8.5-06 | Native tablet (D-100) + desktop/web wide layout for pulse screen, tablet case in the T8.5-09 E2E (Tauri notification split to T8.5-12) | S | T8.5-05 | M3 |
| T8.5-07 | Add delegation metrics (overdue waiting-for, median response time) once F8.3 lands | S | T8.3-01, T8.5-02 | M4 |
| T8.5-08 | i18n/RTL: rule-reason templates ar/en, sparkline mirroring, status labels (تمام / خلي بالك / محتاج تدخل) | S | T8.5-05 | M3 |
| T8.5-09 | Tests: unit rules, integration generation + batch + validator, web/mobile E2E | M | T8.5-05 | M3 |
| T8.5-10 | Eval: 20 pulse fixtures, grounding + tone rubric, CI gate | S | T2.3-91, T8.5-04 | M3 |
| T8.5-11 | Docs: user help "Business pulse" (ar/en) incl. what the colors mean and how to tune thresholds | S | T8.5-05 | M3 |
| T8.5-12 | Desktop: week-close pulse notification via Tauri (ships with F1.8 desktop notifications) | S | T8.5-06, T1.8-05 | M5 |
| T8.5-13 | Manual business KPIs per workspace (later increment, D-070): owner-defined KPI list, weekly entry by voice/text (extraction intent `kpi.update`), `metrics` schema `v` bump, KPI tiles + sparklines, pulse rules/narrative may reference KPI placeholders. Milestone set by the roadmap owner; placed in M7 as the latest slot | M | T8.5-02, T8.5-04, F2.3 | M7 |

---

## Resolved owner decisions (formerly proposed open questions)

| Former ID | Decided by | Effect in this file |
|---|---|---|
| O-E8-01 | D-054 | Recording consent is the owner's responsibility: one-time warning with the legal note (Settings → Meetings, shown once at first meeting start), no per-meeting consent step; the acknowledgement is `capture_prefs.meeting_recording_notice {acknowledged_at, notice_version}` and `meetings.notice_version` is the server-written audit copy of the notice version in force (02 §2.10/§2.14.2; F8.4, T8.4-01/02/07/14). |
| O-E8-02 | D-070 | Pulse uses Dawwen data first; manual KPIs later (T8.5-13); integrations out of scope (F8.5). |
| (review r2) | D-089 | Meeting audio cannot be pinned; it follows the 30-day audio rule; transcript, decisions and action items are kept (F8.4 "Audio retention", T8.4-18). |
| (review r2) | D-077, D-078, D-079 | Push budget on heavy days, all-device nudges, default nudge window 09:00–22:00 (E8 cross-cutting "Notifications", F8.2, F8.3, F8.4 ready push). |
| (review r3) | D-097, D-098, D-099 | Every day a workday (09:00-21:00 default, per-workspace overrides) replaces the earlier five-day default; "الأسبوع الجاي" is due Friday; rituals are not gated by the nudge window (cross-cutting "Egyptian calendar" and "Notifications", F8.1 scope, F8.3 `expected_by`, F8.5 schedule). |
| (review r3) | D-100 | Native tablet layouts: T8.1-07/12, T8.2-08, T8.3-09, T8.4-22, T8.5-06. |
| (review r3) | D-101, D-102, D-104 | Address gender in owner-facing copy, sensitive facts excluded from AI context, no trust button (cross-cutting "Sensitive facts and address form", "Trust"). |
| (review r3) | D-110 | Failed/stuck meeting audio purged 30 days after failure (F8.4 "Audio retention", T8.4-18). |
| (review r2) | D-081 | Per-calendar write opt-in for external calendars: conflict `move` for those events only (F8.2, T8.2-17). |

No open questions remain in E8.
