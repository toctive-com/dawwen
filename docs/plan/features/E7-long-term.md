# E7 Long term

**Epic overview.** E7 answers "why am I doing this?" (principle 4) and "am I getting anywhere?". The Goal Tree links
every task to a chain vision → yearly → season → monthly → weekly; 12-week seasons give the year a rhythm, with a
first-class Ramadan mode that reshapes hours, anchors and capacity; goals break down into milestones and habits that
are tracked with Egyptian realities in mind (prayer anchors, late nights, Ramadan). Detectors catch tasks that ladder
up to nothing and goals that get no attention. Two reflective features close the loop: a sealed voice letter to your
future self and a yearly "Dawwen Wrapped".

Cross-cutting rules for every feature in this epic:

- **Periods and days** use `core/time/period.ts` (T6.1-02): user zone (`user_settings.timezone`, default
  `Africa/Cairo`), `time_prefs.week_start` (Saturday, **D-036**), `time_prefs.day_rollover` (Fajr, **D-037**),
  `time_prefs.work_days` (default all 7 days, work hours 09:00–21:00, stored; days off derived as its complement, `weekend_days` never written; per-workspace overrides via `core/settings.effectiveWorkWeek(user, workspace)`, **D-097**;
  02-architecture §2.14.2), and days off from `calendar_overrides` (02 §2.2; behavior in
  F7.2), which holds the built-in maintained Egyptian holiday list and Hijri-computed Islamic holidays, with decree
  moves confirmed by the owner (**D-041**).
- **Settings live in typed groups.** Every `user_settings` field this epic reads or proposes is either a 02 §2.2
  scalar or a field of a 02 §2.14.2 group (zod schema in `core/settings/groups.ts`, written only via
  `settings.update {group, patch}`); never a new column. Scalars used here: `timezone`, `location_lat`, `location_lng`, `numerals`, `religious_features_enabled` (master
  switch). Group fields: `time_prefs.{week_start, day_rollover, work_days, work_hours, prayer_method}`,
  `planning_prefs.{brief_time, close_day_time, energy_profile}`, `religious_prefs.{ramadan_mode, ramadan_profile,
  prayer_buffer_min, features}`, `notify_prefs.{quiet_hours, nudge_level, long_content_channels}`, and the scalar `address_gender` (**D-101**: where set, addressed copy such as nudges and letters uses the matching grammatical form; unset → neutral). A new field is added to the group's zod schema (`v` bump, upgrade-on-read) through 02
  §2.14.3/§2.14.4, not by a migration.
- **Hijri dates** come from the Umm al-Qura month table in `core/calendar/hijri.ts` (SPIKE-09; `Intl` only displays them); any Hijri
  event that drives behavior (Ramadan, Eid) is **computed, then confirmed by the user** because the official Egyptian
  sighting may differ by a day (02-architecture §2.7).
- **Numbers never come from the LLM**: generative outputs reference metric keys rendered by code (T6.1-08).
- **Religious features (D-038).** One onboarding choice sets `religious_features_enabled`; it is **on for the
  owner's tenant**, and each feature can be switched off on its own in `religious_prefs.features`
  (`prayer_anchors`, `jumuah_block`, `ramadan_mode`, `habit_templates`, `ramadan_stats`, all default `true`, 02
  §2.2). A feature is active only when the master switch **and** its flag are on; future users choose for themselves
  at onboarding. Religious data stays private: it never appears in shared images unless toggled per share (D-049,
  F7.6), and it is never suggested as a person fact (D-052).
- **Numerals, fonts, copy.** Digits follow `numerals` (Western 0–9 by default, **D-062**); IBM Plex Sans Arabic + IBM
  Plex Sans (**D-060**, also in rendered share images); conversational copy light Egyptian, labels/settings clear MSA
  (**D-061**); the agent is «دوّن» with «إنت» (**D-034**).
- **Tablets (D-100).** Every E7 screen (goal tree and board, season, habits, orphans/starving, letters, Wrapped) has a native iPad /
  Android-tablet adaptive two-pane layout (tree/list beside detail) and tablet E2E/screenshot coverage (tasks below).
- **Navigation (D-063).** Goals, habits and seasons live under أنا → **تخطيط**; letters and Wrapped under أنا →
  **تأمل** (04-features F4.7 route map: `goals`, `season`, `habits`, `letters`, `wrapped`).
- **Notifications.** E7 pushes count toward the moderate budget (~12/day, nudges only in user windows, **D-044**) and
  show full content by default with the minimal setting honoured (**D-043**); sealed future letters never reveal
  content in any push. The default nudge window is 09:00–22:00 every day, editable (**D-079**); it limits nudges only,
  rituals fire at their own times (**D-099**). E7 pushes are nudges, not
  ritual pushes: on heavy days, after the capture confirmations have used their share, non-urgent E7 nudges batch or
  show silently in-app (Today card) instead of pushing (**D-077**); a future-letter delivery is also a Today card, so a
  deferred push never loses the letter. Reminders and nudges (habit check-ins, starving goal, Ramadan confirm, letter
  delivery, Wrapped ready) go to **all the owner's devices** and acting on or dismissing one clears the others
  (**D-078**).
- **AI data policy (D-027).** Packs with third-party text (`provenance` `external`/`mixed` titles) go only to
  zero-data-retention providers; otherwise those titles are dropped and only counts remain. Sensitive facts (D-090)
  are excluded from every E7 AI input unless the owner opted that fact in (**D-102**; then ZDR routes only). There is
  no "trust this" button: external-derived items become trusted only by a hand edit (**D-104**).
- **ar/en + RTL** in `apps/mobile` for iOS, Android, web and desktop (Tauri); trees indent from the right in `ar`,
  progress bars fill right-to-left, swipe directions mirror.
- **Multi-business.** Goals and habits are per workspace or portfolio-wide (`workspace_id` NULL).

### Data-model dependencies (02-architecture)

All rows below are **merged** into 02-architecture (§2.2, §2.5, §2.7, §2.14.2, §2.14.3) and are cited, not
re-proposed; enum values were created in M0 by T0.5-17.

| Table | Change (as merged) | Used by |
|---|---|---|
| `calendar_overrides` (merged, 02 §2.7) | id, tenant_id (system tenant for curated national rows), user_id NULL (NULL = tenant-wide), workspace_id NULL, kind (`ramadan`/`eid_fitr`/`eid_adha`/`public_holiday`/`company_day_off`/`personal_day_off`), holiday_key NULL (built-in holiday, `core/calendar`), name, name_alt, start_date, end_date, hijri_year NULL, source (`computed`/`curated`/`user`), confirmed_at NULL, created_by, timestamps, deleted_at; the single source of Ramadan/Eid dates and days off | F7.2, F6.2, F2.4 ("بعد العيد"), F7.5 presets |
| `user_settings.religious_prefs` (merged, 02 §2.14.2; no column) | `ramadan_profile` object: `work_hours`, `energy_profile`, `brief_time`, `close_day_time`, `capacity_factor` default 0.75, `iftar_quiet {before_min: 45, after_min: 60}`, `taraweeh {enabled, duration_min}`, `suhoor_offset_min` default 60 (matches F2.4 "السحور" = Fajr − 60), `last_ten_capacity_factor` (default off), `per_workspace {workspace_id: work_hours}`; `ramadan_mode`; `features {prayer_anchors, jumuah_block, ramadan_mode, habit_templates, ramadan_stats}` (D-038, all default `true`). The master switch `religious_features_enabled` is a scalar column (02 §2.2, T0.4-02), seeded **on** for the owner's tenant (D-038). | F7.2, F7.3, F7.6 |
| `goals` (merged) | `is_maintenance bool DEFAULT false` (one per workspace: "تشغيل / Operations"); `metric.kind` adds `tasks` and `metric.source` (`manual`/`habit`/`children`); `achieved_at`, `dropped_reason` | F7.1, F7.4 |
| `habits` (merged) | `kind` (`check`/`count`/`minutes`), `unit` text NULL, `anchor_offset_min int DEFAULT 0`, `ramadan_behavior` (`normal`/`pause`/`only`), `grace_per_week smallint DEFAULT 1`, `status` (`active`/`paused`/`archived`), `sort_key`, `deleted_at` | F7.3 |
| `habit_logs` (merged) | set-once `deleted_at` (undo of an append-only log), `source` (`app`/`notification`/`widget`/`watch`/`voice`/`whatsapp`) | F7.3 |
| `seasons` (merged) | CHECK `end_date = start_date + 83` (12 weeks); `status` (`planned`/`active`/`closed`); `review_id` NULL; not a source of Ramadan dates | F7.2 |
| `reviews` (merged) | kinds `season_kickoff`, `season_close`, `future_letter`; `deliver_at`; `pinned_at` (future letters, D-046) | F7.2, F7.5 |
| `captures.source` (merged, 02 §2.5) | `future_letter`; pipeline routes it to normalize-only (no STT/extract until delivery) | F7.5 |
| `nudge_rules.kind` (merged) | `habit_checkin`, `season_review`, `ramadan_confirm`, `future_letter_delivery`, `wrapped_ready` (`starving_goal`, `orphan_tasks` already exist) | F7.2–F7.6 |
| `notify_prefs.long_content_channels` (merged, 02 §2.14.2 `notify_prefs`) | set of `email`/`whatsapp_self`, default empty (D-048); link-only (D-103) | F7.5, F7.6 |

**Resolved conflict.** The earlier `seasons` vs Ramadan-dates conflict is closed: 02 §2.7 now makes
`calendar_overrides` the single source of Ramadan/Eid dates and days off, and `seasons.kind='ramadan'` only means "a
12-week season themed around Ramadan". F2.4's T2.4-05 already reads `calendar_overrides` through `core/calendar`
(computed-only stub until T7.2-01/-03/-04, M1, Ramadan lite); T7.2-07 adds the confirmed rows and Ramadan-profile offsets.

### AI task keys (adopted in 03-ai §1.2)

`review.season` (F7.2) and `goal.match` (F7.4) are registered in 03-ai §1.2 (class, chain, budgets, thinking level and
degrade rung are defined there, not here). E7 no longer proposes them and has no fallback path for a missing key:
F7.2 kickoff/close conversations run under `review.season` with their own prompt version, and F7.4 calls `goal.match`
on ambiguous similarity with goal **handles** (03 §5.3 rule 1). T7.2-15 and T7.4-04 are wiring tasks, not proposals.

### Eval slices requested in 03-ai §6.2 / §6.5 (for the 03-ai owner)

06-quality §3 makes eval cases + a committed baseline part of the DoD of every AI feature, so each slice lands in the
same milestone as the feature that ships it. Rows missing from 03-ai §6.2 today are marked **add**; cost estimates
are rough, at seed defaults and §5.5 budgets, before the pairwise judge (verify in T2.3-91) and are for §6.5.

| Slice | N | Milestone | Owner task | Rough cost per full run (3 reps) | 03 §6.2 status |
|---|---|---|---|---|---|
| Agent tool-suite goal cases (create, link, ambiguity → question, bulk confirm, Franco/code-switch) | ≥ 20 | M3 | T7.1-16 | ≈ $1 (inside the agent suite) | **add** to the agent-suite count (T3.4-91) |
| `goal.breakdown` v1 (milestones + first tasks) | ≥ 15 goals across workspaces | M3 | T7.3-18a | ≈ $3.5 (`openai/gpt-6.2-sol`, ≈ 15k in / 4.5k out incl. reasoning) | **add** |
| `goal.breakdown` v2 (+ `habits[]`) | ≥ 15 (v1 set re-labelled + ≥ 5 habit-heavy goals) | M6 | T7.3-18b | ≈ $3.5 | **add** |
| Habit logging (agent tool suite + `ExtractResult.habit_logs`) | ≥ 15 agent cases; extraction 30 already listed (T2.3-92) | M6 | T7.3-18b | ≈ $1 (inside agent suite) | **add** agent cases |
| Orphan→goal suggestion (embedding suggester + `goal.match`) | ≥ 100 items × goals; the existing `goal.match` row (≥ 40, ≥ 10 `null`) is its LLM-ambiguous subset | M3 | T7.4-13 (whole set), T7.4-04 (`goal.match` subset) | ≈ $0.5 (embeddings + `anthropic/claude-haiku-5.5` on the ambiguous share) | **add** parent slice; keep `goal.match` row |
| `review.season` (simulated kickoff/close) | ≥ 10 seeded seasons | M6 | **T7.2-19** (T7.2-15 is only registry wiring; 03 §6.2 lists T7.2-15 as owner, should be T7.2-19) | ≈ $25–55 uncached (≈ 6 turns × ≤ $0.30); run with prefix caching and **1 rep** ≈ $5–10 | listed; fix owner |
| `wrapped.yearly` | ≥ 6 synthetic years | M6 | T7.6-17 | ≈ $36 at 3 reps and the $2.00/call cap; run **1 rep via Batch** ≈ $6 | **add** |
| `plan.daily` Ramadan fixtures (Ramadan lite, D-040) | ≥ 10 Ramadan days (quiet windows, lighter load) | M2 (with F5.1) | T7.2-26 | inside the `plan.daily` suite | **add** fixtures |

F6.4 `letter.monthly` (≥ 12 months, T6.4-15, M6) is requested in the E6 epic header.

**Cadence and budget (D-029, $15/month for all CI evals).** PRs touching a slice's prompt, schema or model run a smoke
subset (≤ 3 cases, 1 rep); full slices run manually before the release that ships or changes them and on a
model-default change, never nightly. The two expensive slices (`review.season` ≈ $5–10, `wrapped.yearly` ≈ $6) are
never run in the same calendar month, so the M6 release needs two release-candidate months or one slice runs on its
smoke subset only (reported "budget-limited", 06-quality §3). Seeded third-party text is synthetic or paraphrased
(**D-028**).

---

## F7.1 Goal Tree

**Goal.** A navigable tree vision → yearly → season → monthly → weekly goals, per business or portfolio-wide, where
every task shows its "why" chain and every goal shows honest progress and pace.

**User stories.**
- As the owner, I say "هدفي السنة دي أفتح فرع تاني للمطعم" and it becomes a yearly goal under the restaurant.
- As the owner, I open any task and see "← عشان: افتتاح الفرع ← هدف ٢٠٢٧ ← رؤية المطعم", so that I know why.
- As the owner, I see each goal's progress vs where it should be by now, so that I notice slippage early.
- As the owner, I can ask "إيه أهدافي في المصنع الموسم ده؟" and get the subtree.

**Behavior.**
1. **Levels and periods.** `vision` (no period; ≤ 1 per workspace + 1 portfolio-wide, soft), `yearly` (default Jan 1 –
   Dec 31, custom allowed), `season` (`season_id` required, period = season dates), `monthly` (calendar month),
   `weekly` (week from `week_start`). A child's level is strictly lower than its parent's (DB CHECK; skipping
   levels is allowed, e.g. yearly → monthly). A child's period must lie within the parent's period (`core`
   invariant). A child's `workspace_id` equals its parent's unless the parent is portfolio-wide (NULL).
2. **Soft caps** (warnings only): ≤ 3 active yearly, ≤ 3 active season and ≤ 3 weekly goals per workspace.
3. **Linking work.** Effective goal of an item = `items.goal_id` ?? `projects.goal_id` of its project. Linking: picker
   on item/project detail (mobile), drag onto a goal in the tree (web/desktop), agent/voice ("اربط دي بهدف الفرع
   الجديد"), and pipeline routing (F2.3 already proposes `goal_id`). Each workspace has one `is_maintenance` goal
   ("تشغيل يومي / Operations", level `yearly`, created with the workspace) for keep-the-lights-on work, so it is
   linked rather than orphaned (F7.4).
4. **Progress** (`core/goals/progress.ts`, written to `goals.progress` 0–1 by the command that changes inputs, and
   recomputed nightly by the server for drift):
   - `number`: current / target (current from manual updates — "بعنا ٤٠ اشتراك" — or `source='habit'` sum of logs).
   - `boolean`: 0 or 1.
   - `milestones`: achieved children / non-dropped children.
   - `tasks`: done / (done + open) effective-linked items, excluding cancelled.
   - No metric: mean of non-dropped children's progress; leaf without metric: `tasks`.
   **Pace**: expected = elapsed workdays / total workdays in period; `pace_gap` = expected − progress. Status chip:
   on track (gap ≤ 0.15), at risk (≤ 0.30), off track (> 0.30). Vision has no pace. Progress and `pace_gap` are
   also inputs of the F8.5 business health pulse, which uses Dawwen data first (D-070).
5. **Why chain.** Item detail, plan entries and the morning brief show the breadcrumb item → project → goal → … →
   vision (truncated to 3 levels on phone with "…" expandable). Agent answers "ليه بعمل ده؟" via `goals.tree`.
6. **Views** (أنا → تخطيط → الأهداف and the workspace **Goals** sub-tab, routes `goals`/`goal`/`season`, D-063).
   (a) Tree outline (collapsible, per workspace or portfolio, filter by level/status/season); (b) "This
   season" board (columns = workspaces, cards = season goals with progress/pace and linked-task counts); (c) Goal
   detail (why, metric, history of progress, linked projects/items/habits, children). Web/desktop support drag to
   re-parent; mobile uses a "Move under…" picker.
7. **Status changes.** `achieved` (sets `achieved_at`, confetti-free celebration line), `dropped` (asks for an
   optional reason, voice allowed), `paused`. Dropping/pausing a goal with children prompts: apply to children / keep
   children (re-parent to grandparent) / choose individually. Linked open items keep `goal_id`; they become orphans
   only if the goal is dropped (F7.4 then suggests relinking).
8. **Agent/voice.** Creating goals is only through the agent or UI (the pipeline does not create goals; a capture like
   "عايز أفتح فرع" becomes an `idea` with a "make it a goal?" suggestion chip).
9. **Offline.** All CRUD and progress via `core` commands on local SQLite; server recompute converges.

**Data.** `goals` (all columns incl. the merged `is_maintenance`, `achieved_at`, `dropped_reason`, metric kinds), `seasons`,
`items` (`goal_id`, `project_id`, `status`), `projects` (`goal_id`), `habits` (`goal_id`), `habit_logs`,
`action_groups`/`action_log`, `workspaces`.

**AI.** No dedicated key for the tree itself. `agent.chat` tools: `goals.tree {workspace_id?, level?, season_id?}`
(read), `goals.create`, `goals.update`, `goals.set_status`, `goals.link {item_ids|project_id, goal_id}`,
`goals.record_progress {goal_id, value}` (`write`); `goals.move` (re-parent/level change) and any change touching
> 5 goals are `bulk` (confirm with diff). `extract.items` already proposes `goal_id` for captures (F2.3).
`goal.breakdown` is F7.3.

**Edge cases.**
- Re-parenting would violate level or period rules: command fails with `E_GOAL_LEVEL_ORDER` / `E_GOAL_PERIOD_OUTSIDE`.
- Season moved (dates edited): season goals' periods follow; monthly children outside the new range are flagged.
- Item linked to a goal in a different workspace (cross-business task): allowed only if the goal is portfolio-wide.
- Yearly goal spanning a custom fiscal year (e.g. Jul–Jun): pace uses its own period.
- A goal with 0 linked tasks and no metric: progress 0, pace hidden until something is linked (avoids false alarms).
- Workspace archived: its goals become read-only, excluded from detectors.
- Deep trees on small phones: max visible depth 4 with horizontal scroll disabled; breadcrumb navigation instead.

**Acceptance criteria.**
1. (M3) Given a yearly goal and a monthly child in the same workspace, then creating a season goal as a child of the
   monthly goal fails with `E_GOAL_LEVEL_ORDER` offline and online (same validator).
2. (M3) Given a task linked through its project to a season goal, then the task detail shows a breadcrumb up to the vision.
3. (M3) Given a `tasks` metric with 3 done and 5 open linked items, then progress = 0.375 on device and on server.
4. (M3) Given 50 % of workdays elapsed and progress 0.15, then the chip shows "off track" (gap 0.35).
5. (M3) Given "اربط دي بهدف الفرع الجديد" in the agent with one matching goal, then the item's `goal_id` is set as a `write`
   action with undo; with two plausible goals, the agent asks which.
6. (M3) Given a drop of a goal with 3 children and "keep children", then children are re-parented to the grandparent in
   one action group, and undo restores the original structure.
7. (M3) Tree, board and detail are usable with VoiceOver/TalkBack and keyboard (web/desktop), in ar (RTL) and en.
8. (M3) Given an iPad and an Android tablet (D-100), then the goal tree, season board and goal detail use the adaptive two-pane layout (list/tree beside detail, adaptive on rotation and split-view, RTL mirrored in `ar`).

**Tests.**
- Unit: level/period/workspace invariants; progress for each metric kind; pace with days off/holidays (all-7-day default and a configured work week); breadcrumb
  builder; maintenance goal creation on workspace create.
- Integration: the server re-executes goal commands and enforces invariants against current state (D-072, 02 §3.4
  rule 4); nightly recompute converges with client values; `goals.*` tools with
  risk levels and undo; cross-tenant fuzz on goal ids.
- E2E: web + tablet (iPad / Android tablet, D-100) drag re-parent, mobile picker re-parent, create by voice (fixture), breadcrumb on task detail; RTL
  snapshots of tree and board; Tauri smoke.
- Eval: agent tool suite ≥ 20 goal cases (create, link, ambiguity → question, bulk confirm, Franco/code-switch).

**Dependencies.** F4.1, F4.2, F2.3, F3.1, F3.2, F3.4, F7.2 (seasons), F0.3, F0.5.

**Milestone.** M3.

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T7.1-01 | Migration: `goals.is_maintenance`, `achieved_at`, `dropped_reason`; metric jsonb zod (kinds `number`/`boolean`/`milestones`/`tasks`, `source`); level-order CHECK | S | F0.5 | M3 |
| T7.1-02 | `core/goals/invariants.ts` (level, period containment, workspace match) + error codes; same validators run in the server command executor (D-072) | M | T7.1-01, T6.1-02 | M3 |
| T7.1-03 | `core/goals/progress.ts` (all metric kinds, roll-up, pace with workdays) | M | T7.1-02 | M3 |
| T7.1-04 | `core` commands: create/update/setStatus (with children policy)/move/link/recordProgress; action log + inverses | M | T7.1-02 | M3 |
| T7.1-05 | Maintenance goal auto-created per workspace (command hook + backfill migration) | S | T7.1-04, F4.1 | M3 |
| T7.1-06 | Server nightly progress recompute job (`goals.recompute`), drift log | S | T7.1-03 | M3 |
| T7.1-07 | Agent tools `goals.tree/create/update/set_status/link/record_progress/move` with risk levels and ar/en previews | M | T7.1-04, F3.2 | M3 |
| T7.1-08 | Tree outline screen (`apps/mobile`): collapsible, filters, RTL indentation, a11y tree semantics | L | T7.1-03 | M3 |
| T7.1-09 | "This season" board + goal detail screen (progress history, linked work) | M | T7.1-08 | M3 |
| T7.1-10 | Drag-to-re-parent on web/desktop; "Move under…" picker on mobile | M | T7.1-08 | M3 |
| T7.1-11 | Why-chain breadcrumb component on item detail, plan entries, and brief payload (F5.2) | S | T7.1-03, F5.2 | M3 |
| T7.1-12 | Idea → "make it a goal?" suggestion chip for pipeline-created ideas | S | T7.1-04, F2.3 | M3 |
| T7.1-13 | i18n ar/en (level names, pace chips, errors), RTL snapshots | S | T7.1-09, F0.3 | M3 |
| T7.1-14 | Unit + integration tests (invariants, progress, recompute, tools, undo, tenant fuzz) | M | T7.1-06, T7.1-07 | M3 |
| T7.1-15 | E2E: web drag, mobile picker, voice create, breadcrumb; Tauri smoke | M | T7.1-10, T7.1-11 | M3 |
| T7.1-16 | Agent eval cases for goals (≥ 20) | S | T7.1-07, T2.3-91 | M3 |
| T7.1-17 | Docs: help "Goal Tree" (ar/en); dev doc on invariants and progress math | S | T7.1-09 | M3 |
| T7.1-18 | Native iPad / Android-tablet adaptive two-pane layout for the Goal Tree, season board and goal detail, plus tablet E2E/screenshot tests (D-100, AC 8) | M | T7.1-09, T7.1-10 | M3 |

---

## F7.2 Seasons (12-week) & Ramadan mode

**Goal.** Split the year into 12-week seasons with explicit kickoff and close rituals, and provide a Ramadan mode that
automatically reshapes work hours, energy, anchors, capacity and nudges during Ramadan and Eid.

**User stories.**
- As the owner, I start a season by choosing at most 3 goals per business and their hours, so that 12 weeks feel
  urgent but doable.
- As the owner, at the end of a season I get a retro of what moved, so that the next season is better.
- As the owner, Dawwen asks me a month before Ramadan to confirm its start date and my Ramadan hours, so that my plans
  stop scheduling meetings at iftar.
- As the owner, my restaurant's Ramadan hours (iftar/suhoor rush) differ from my factory's, and plans respect both.
- As the owner, "بعد الفطار", "بعد التراويح" and "بعد العيد" just work.

**Behavior.**
*Seasons*
1. A season is exactly 12 weeks (84 days) starting on `week_start` (validated in `core`; the DB CHECK covers the length). Suggested calendar: four seasons a
   year, each followed by a 1-week buffer ("أسبوع مراجعة") that belongs to no season; the user can place seasons
   anywhere. Only one season is `active` at a time per tenant user.
2. **Kickoff** (`reviews.kind='season_kickoff'`, conversation like F6.1): show last season's results, available hours
   for 12 weeks (F6.2 math incl. holidays and Ramadan), pick ≤ 3 season goals per workspace (create or promote from
   yearly children), set metrics, set season `capacity_budgets` (`period_kind='season'`), optionally run
   `goal.breakdown` (F7.3), choose a theme (free text: "موسم التوسع"). Commit = one action group (`bulk`, confirm).
3. **During**: Today shows "Week 5 of 12"; the weekly review (F6.1) includes season progress; the week-6 review adds a
   "mid-season check".
4. **Close** (`reviews.kind='season_close'`, scheduled on the last workday of week 12, `nudge_rules.kind=
   'season_review'`): achieved/dropped per goal, hours per workspace vs season budget, top lessons (≤ 3, metric-backed),
   which goals roll over. Then season `status='closed'`.
5. **Ramadan season** (optional): a regular 12-week season positioned so that Ramadan and Eid fall inside it, with
   `kind='ramadan'` and `hijri_year`; its kickoff pre-fills Ramadan-appropriate defaults (lower capacity, optional
   spiritual goals if `features.habit_templates` is on). Ramadan *mode* (below) works with or without a Ramadan
   season. Seasons live under أنا → تخطيط → الأهداف (route `season`, D-063).

*Ramadan mode*

**Ramadan lite (D-040).** A subset ships in whichever milestone is live before **Ramadan 1449 (28 Jan 2028,
SPIKE-09)**: confirmed dates (6), activation (7), **shifted hours** (Ramadan work hours and brief/close times),
**iftar/suhoor (and taraweeh) anchors** with their notification quiet windows, the Ramadan date phrases of F2.4, and
**lighter plans** (the capacity factor applied to the planner's available minutes plus the quiet-window validator)
**if F5.1 is live in that build**; otherwise lighter plans arrive with F5.1. Everything else in this section
(per-workspace hours, energy profile switch, F6.2 capacity factor, countdown and accent, Eid brief, Ramadan recap,
habit templates, widget) is **full mode, M6**. Lite tasks are T7.2-01, -02, -03, -04, -05, -07, -21, -22, -23,
-24, -25 (M1) plus T7.2-26 (lighter plans, tagged with F5.1's milestone, M2; see Milestone). T7.2-02 (days-off
resolver) and T7.2-21 (built-in holiday list) are in M1 because F2.4 R21 (holiday phrases, M1) and the M1 postpone
logic read them (D-041).

6. **Dates.** For the current and next Hijri year, `calendar_overrides` rows of kind `ramadan` (1 Ramadan → last day),
   `eid_fitr` (default 3 days, editable), `eid_adha` (default 4 days, editable) are computed (`source='computed'`).
   30 days before Ramadan a `ramadan_confirm` nudge asks to confirm; on the evening of 29 Sha'ban (computed) a second
   prompt offers "رمضان بكرة؟ / بعد بكرة؟" to shift by ±1 day. Official public-holiday lengths in Egypt are set by
   decree each year: the built-in maintained holiday list (T7.2-21) carries the expected Eid holiday lengths and the
   owner confirms decree moves (D-041). No web scraping of sighting announcements.
7. **Activation.** `religious_prefs.ramadan_mode` is effective only when `religious_features_enabled` and
   `religious_prefs.features.ramadan_mode` are on (D-038: on for the owner, editable per feature; 02 §2.2):
   `auto` (default; active on confirmed Ramadan days; unconfirmed computed dates also activate, with a banner "dates
   not confirmed"), `on`, `off`. 45 days before the computed 1 Ramadan, Today shows a "كمّل الإعداد" card (D-064
   progressive setup) that opens the Ramadan setup.
8. **Effects when active** (all from `religious_prefs.ramadan_profile`, which the user sets up in a guided screen with
   suggested defaults clearly labelled as suggestions):
   - Work hours, energy profile (F5.5), brief time (F5.2) and close-day time (F5.3) switch to the Ramadan profile;
     per-workspace hours override (e.g. restaurant 17:00–02:00, factory 10:00–15:00).
   - Anchors (F5.6) add `suhoor` (Fajr − `suhoor_offset_min`), `iftar` (= Maghrib) and `taraweeh` (Isha → + duration).
   - Planning (F5.1) avoids slots in [Maghrib − 45 min, Maghrib + 60 min] and the taraweeh window unless the user
     schedules explicitly; meetings proposed by the agent avoid them too.
   - Notifications (02-architecture §7.1): no nudges in the iftar quiet window and during taraweeh; reminders the user
     set explicitly still fire.
   - Capacity (F6.2): available hours × `capacity_factor` (default 0.75); last ten nights optional factor
     (`last_ten_capacity_factor`, default off).
   - Date resolver (F2.4) understands "على الفطار" (Maghrib), "بعد الفطار", "قبل الفطار بساعة", "على السحور", "بعد
     التراويح", "أول يوم العيد", "بعد العيد" (end of `eid_fitr` + 1 day), "قبل رمضان بأسبوع".
   - Today screen shows a countdown to iftar (and suhoor after midnight); widget variant in M5 (F1.4).
   - Subtle Ramadan accent in the UI (crescent icon in the header; no forced theme change).
   - If `features.habit_templates` is on (D-038): Ramadan habit templates in F7.3 (e.g. Quran khatma: 604 pages / 30
     days ≈ 20 pages/day; taraweeh; daily sadaqa).
9. **Eid.** Eid days are days off (capacity 0, no nudges except explicit reminders); the first workday after Eid gets
   a "back to work" brief.
10. **End of Ramadan.** A short Ramadan recap is added to the next weekly review (and to the season close if it is a
    Ramadan season): hours by workspace vs non-Ramadan average, goals touched, habit adherence (only when
    `features.ramadan_stats` is on, D-038).
11. **Offline.** Dates, anchors and profile are local (computed in `core`); confirmation prompts are local
    notifications as a fallback.

**Data.** `seasons` (CHECK/status/review_id, 02 §2.7), `goals` (`level='season'`, `season_id`), `capacity_budgets`
(`period_kind='season'`), `reviews` (`season_kickoff`, `season_close`), `calendar_overrides` (02 §2.7; curated
holiday rows under the system tenant), `user_settings`
(scalars `religious_features_enabled`, `location_lat/lng`, `timezone`; `religious_prefs.ramadan_mode`,
`religious_prefs.ramadan_profile`, `religious_prefs.prayer_buffer_min`, `religious_prefs.features`; `time_prefs.prayer_method`, `time_prefs.work_hours`;
`planning_prefs.brief_time`/`close_day_time`/`energy_profile` as the non-Ramadan baseline),
`plans`/`plan_entries` (anchors), `nudge_rules`, `scheduled_runs`, `notifications`.

**AI.**
- Season kickoff/close conversations: `review.season` (03-ai §1.2) with a `SeasonPack`
  (12-week aggregate, ≤ 80k tokens) and a structured `SeasonProposal` / `SeasonRetro` output; numbers via placeholders.
- `goal.breakdown` (F7.3) optional during kickoff.
- `plan.daily` receives `ramadan {active, anchors, quiet_windows, capacity_factor}` in its input.
- `extract.datetime` / `extract.items` must mark Ramadan spans; resolution is deterministic in `core/time`
  (phrases already specified in F2.4/T2.4-03; T7.2-07 switches their Hijri source to `calendar_overrides` and their
  offsets to `religious_prefs.ramadan_profile`).
- Ramadan mode itself uses no model.

**Edge cases.**
- Ramadan spans two seasons: allowed; Ramadan mode is independent of seasons.
- User outside Egypt (travel/Umrah): prayer times follow `location`; Ramadan dates stay as confirmed for the tenant
  unless edited.
- Unconfirmed computed date is off by one: the 29 Sha'ban prompt shifts all Ramadan/Eid rows and dependent
  `scheduled_runs`; plans already generated for the shifted day are regenerated as `draft` (never overwriting a
  committed plan without confirmation).
- DST: Egypt's DST period and Ramadan can overlap (verify current DST rules); anchors are computed from instants.
- Hermes may lack `islamic-umalqura`: the month table in `core` does not need it; only the displayed Hijri date is missing.
- The moon sets less than 30 min after the sun in Cairo on the evening before the computed date: the table marks it, and the
  confirmation offers the next day first (SPIKE-09; expected for Eid al-Fitr 1449).
- Season edited after kickoff (start moved): goals' periods move; budgets re-prorated; warn if goals fall outside.
- No location set: default Cairo (30.0444, 31.2357) with a banner prompting to set location.
- Non-Muslim users / owner disables: master switch off, `features.ramadan_mode=false` or `ramadan_mode='off'`
  removes all Ramadan effects; Eid as a public holiday stays a day off because it is on the national holiday list
  (D-041), unless the owner removes it.
- Lite build without F5.1 (planner not yet shipped): no plan to lighten; Ramadan lite still shifts work hours,
  brief/close times, anchors, quiet windows and resolver phrases. When F5.1 lands it consumes the same
  `core/ramadan/profile.ts` output; no migration.
- A decree moves an Eid holiday day (D-041): the owner confirms in a prompt; `calendar_overrides` rows, capacity
  and draft plans recompute as for the ±1-day shift.

**Acceptance criteria.**
1. (M3) Given a season starting on a Saturday, then `end_date` = start + 83 days and the DB rejects any other length.
2. (M6) Given kickoff commit with 2 goals per workspace and budgets, then one action group exists and undo removes all.
3. (M1) Given computed Ramadan 1 at date D, then a `ramadan_confirm` notification is created at D − 30 at the brief time,
   and a ±1-day prompt on the computed 29 Sha'ban evening (lite: delivered through F4.3 notifications if F3.7 is not
   live yet).
4. (M1) Given Ramadan mode active and Maghrib at 17:40, then (a) (lite, M1, T7.2-23) no nudge falls in 16:55–18:40 and an
   explicit user reminder at 18:00 still fires; (b) (M2, T7.2-26 with F5.1) no daily-plan slot falls in 16:55–18:40.
5. (M6) Given capacity factor 0.75 and a normal 37.5 h week fully inside Ramadan, then available hours = 28.1 h (rounded
   to 0.1 h in UI, exact in data).
6. (M1) Given "قابلني بعد التراويح" on a Ramadan day with Isha at 19:00 and taraweeh duration 90 min, then the resolved
   time is 20:30 local the same day.
7. (M1) Given "بعد العيد" said during Ramadan with Eid al-Fitr confirmed for 3 days, then the resolved date is the day after
   the third Eid day.
8. (M6) Given the restaurant's Ramadan hours 17:00–02:00, then its plan slots fall inside that window and cross midnight
   correctly with the day boundary.
9. (M1, lite settings screens; the countdown and per-workspace screens are M6) Ramadan countdown and all Ramadan settings screens are correct in ar/en and RTL; with `ramadan_mode='off'`,
   `features.ramadan_mode=false` or the master switch off, no Ramadan UI is visible.
10. (M1) (Lite, D-040) Given the Ramadan-lite build on the owner's phone and a fake clock on Ramadan day 10 with a confirmed
   Ramadan row, then work hours and brief/close times come from `ramadan_profile`, iftar/suhoor/taraweeh anchors exist,
   no nudge falls in the iftar quiet window, and "بعد الفطار" resolves to Maghrib + offset (lite, M1: T7.2-22/-23/-07).
   (M2, T7.2-26 with F5.1) The plan's available minutes are × `capacity_factor` with no slot in the quiet windows.
   This second part is in the dogfood checklist only if the readiness review (Milestone) found F5.1 in the build
   that is live on 2027-12-29; otherwise it is covered at F5.1's milestone. AC coverage of the date-bound M1 slice
   is AC 3, 4(a), 6, 7, 9 (Ramadan settings screens only; the countdown is full mode), 10 (first part), 11, 12.
11. (M1) (Lite) Given the lite build is installed, then the D − 30 confirmation prompt for Ramadan 1449 fires on the
   owner's devices (dogfood check, 05-roadmap).
12. (M1) (Lite, T7.2-02/-21) Given the curated holiday rows are seeded and the owner has confirmed a decree move of one
   holiday, then the days-off resolver returns that holiday on its confirmed date, Eid al-Fitr days are days off, and
   F2.4 R21 "بعد الإجازة" resolves against these rows (shared fixture with E2 AC 12).
13. (M6) Given an iPad and an Android tablet (D-100), then the season kickoff/close screens and the Ramadan setup screen use the adaptive two-pane layout (list/tree beside detail, adaptive on rotation and split-view, RTL mirrored in `ar`).

**Tests.**
- Unit: season length/alignment; Hijri→Gregorian Ramadan/Eid computation (≥ 10 years table; parity between the month
  table and Node's ICU); anchor windows; quiet windows; capacity factor; resolver phrases (≥ 30 Ramadan cases) incl. Franco
  ("ba3d el fetar") and code-switch ("after iftar").
- Integration: date shift ±1 propagates to `calendar_overrides`, `scheduled_runs`, draft plans; kickoff/close jobs
  and commit/undo; notification suppression in windows.
- E2E (lite): mobile + web Ramadan setup card, confirm prompt, shifted brief/close time, quiet-window suppression on
  the 06-quality "Ramadan day 10" fake-clock preset.
- E2E (full): web + mobile + tablet (D-100) full Ramadan setup flow, Today countdown, kickoff conversation with fake AI; RTL
  snapshots; Tauri smoke.
- Eval: `review.season` set ≥ 10 seeded seasons (no-invented-numbers, tool-call
  correctness at commit); `plan.daily` eval fixtures for Ramadan days (no slots in quiet windows, checked in code).

**Dependencies.** F7.1, F7.3, F6.1, F6.2, F5.1, F5.2, F5.3, F5.5, F5.6, F2.4, F3.7, F4.3, F4.7 (setup cards), F1.4
(widget), F0.3. Lite (M1 tasks) needs only F5.6 core, F2.4, F4.3, F4.7 (all M1) and SPIKE-09; F3.7 integrates if
live; F5.1 is needed only by T7.2-26.

**Milestone.** Full mode M6. Earlier slices:
- **Ramadan lite (D-040)** — T7.2-01, -02, -03, -04, -05, -07, -21, -22, -23, -24, -25 carry milestone **M1** in
  the task table; T7.2-26 (lighter plans) carries F5.1's milestone, **M2**. The binding constraint is the date, not
  the milestone: the slice must be **live on the owner's iPhone and Android by 2027-12-29** (D − 30 of Ramadan 1449
  = 2028-01-28, SPIKE-09) so the confirmation prompt fires. No calendar dates are forecast before M0 exits (D-011,
  D-012): the slice ships in the build live on 2027-12-29 per the post-M0 re-forecast (05 §Ramadan lite), which is
  an M1 build unless M2 is live by then.
- **Readiness review, 2027-11-15** (a 05-roadmap checkpoint; run by the owner with the forecasting agent, ~6 weeks
  before the live date). Inputs: the current forecast and `status.json`. It decides (a) which build will be live on
  2027-12-29 (M1 or M2) and therefore whether T7.2-26 and the second part of AC 10 are in the dogfood checklist
  (T7.2-25); (b) whether every M1 lite task is done or on track. If no owner-facing build carrying the M1 lite tasks
  will be live by 2027-12-29, the agent running the review adds a new **Open** item to 00-decisions (options and a
  recommendation, blocks T7.2-25) for the owner; it is not resolved here. Every earlier forecast also checks the date.
- **M3** — season CRUD and planner (T7.2-12), needed by F7.1 season goals; F6.2 capacity consumes the M1 days-off
  resolver (T7.2-02) and holiday list (T7.2-21).
- D-040 targets Ramadan 1449; Ramadan 1448 (8 Feb 2027) precedes any owner-facing build, so no Ramadan
  behavior is planned for it.

**Open questions.** None. Ramadan timing decided by D-040; religious features by D-038; holiday source by D-041.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T7.2-01 | Migration: `calendar_overrides` table (RLS variant `system_readable`, sync stream), `seasons` CHECK/status/review_id (kinds/status enums already from T0.5-17). Settings: **extend the `religious_prefs` zod schema** (`core/settings/religious_prefs.ts`) with the full `ramadan_profile` field set, defaults and validation (`v` bump + upgrade-on-read if the M0 shape from T0.5-17 differs); `features` flags per D-038; no `user_settings` column migration (master switch from T0.4-02, seeded on for the owner). Moved M3 → M1 for Ramadan lite (D-040); still to update to M1 elsewhere: 02 §2.7 "Until T7.2-01 lands (M3)", the 02 §2.14.3 register row, 04 forward-reference rows (F6.2/F7.1), E2 header/F2.4 Milestone/T2.4-05 stub end date, E8 and E9 dependency notes | M | T0.5-04, T0.4-02, T0.5-17 | M1 |
| T7.2-02 | `core/calendar/daysOff.ts`: pure workdays/days-off resolver over `work_days` (D-097; default all 7) + `calendar_overrides` (computed, curated, owner-confirmed rows; `user` rows win); used by F2.4 R21 "بعد الإجازة", the `postponeItem` holiday skip (T5.3-01) and later F6.2 capacity and E8/E9. Moved M3 → M1 (Ramadan lite, D-041); depends on the F2.4 rollover/week helpers (T2.4-02), not on `period.ts` (T6.1-02 now consumes it) | S | T7.2-01, T2.4-02 | M1 |
| T7.2-03 | Extend `core/calendar/hijri.ts` (built once by T2.4-05 in M1, C-5): Ramadan/Eid dates for N years from its month table, with the mark for a probable day later; parity tests with Node's ICU (SPIKE-09 result) (lite) | S | T7.2-01, T2.4-05, T5.6-11 | M1 |
| T7.2-04 | Worker job `calendar.hijri.seed`: create/refresh `computed` rows for current + next Hijri year; ±1-day shift command propagating to `scheduled_runs` and (when F5.1 exists) draft plans (lite) | M | T7.2-03 | M1 |
| T7.2-05 | `ramadan_confirm` prompts (D − 30, 29 Sha'ban evening) via F4.3 notifications + local-notification fallback; moves onto the F3.7 nudge rule when F3.7 is live (lite) | S | T7.2-04, T4.3-05, T4.3-07 | M1 |
| T7.2-06 | Full-mode extension of `core/ramadan/profile.ts` (T7.2-22): energy profile switch, per-workspace hours, last-ten factor, F6.2 capacity factor | M | T7.2-22, F5.5 | M6 |
| T7.2-07 | F2.4 resolver alignment: confirmed Ramadan/Eid dates from `calendar_overrides` (T2.4-05 already reads it through `core/calendar`), offsets from `religious_prefs.ramadan_profile`; extend T2.4-03/T2.4-05 tables to ≥ 30 Ramadan cases (Franco + code-switch) (lite) | M | T7.2-22, T2.4-03, T2.4-05 | M1 |
| T7.2-08 | Full-mode integrations: F6.2 capacity factor, agent meeting proposals avoid quiet windows, per-workspace windows in `plan.daily` (lite planner hook is T7.2-26) | M | T7.2-06, T7.2-26, F6.2 | M6 |
| T7.2-09 | Full Ramadan setup screen (extends the lite card T7.2-24): per-workspace hours, energy profile, last-ten factor, labelled suggestions | M | T7.2-06, T7.2-24 | M6 |
| T7.2-10 | Today iftar/suhoor countdown + Ramadan accent; Eid "back to work" brief hook | S | T7.2-06, F5.2 | M6 |
| T7.2-11 | Ramadan countdown widget variants (iOS, Android) | S | T7.2-10, F1.4 | M6 |
| T7.2-12 | Season planner: create/edit seasons, suggested calendar with buffer weeks, "Week n of 12" indicator (needed by season goals in F7.1) | M | T7.2-01, T7.1-03 | M3 |
| T7.2-13 | `SeasonPack` builder + `review.season` prompt/schema (key registered in 03-ai §1.2) + kickoff/close conversations reusing F6.1 UI | L | T7.2-12, T6.1-11, T6.1-08 | M6 |
| T7.2-14 | `season_review` scheduling, mid-season check in week-6 weekly review, Ramadan recap in next weekly review | S | T7.2-13, T6.1-05 | M6 |
| T7.2-15 | `review.season` registry wiring: prompt version, ai_usage/cost tagging under its own key (adopted in 03-ai §1.2); eval tasks file | S | T7.2-13 | M6 |
| T7.2-16 | i18n ar/en (Hijri month names, Ramadan strings, season strings; settings labels in clear MSA, D-061), RTL snapshots | S | T7.2-09, T7.2-12, F0.3 | M6 |
| T7.2-17 | Unit + integration tests (Hijri parity, shift propagation, windows, kickoff/close commit/undo) | M | T7.2-04, T7.2-08, T7.2-13 | M6 |
| T7.2-18 | E2E: Ramadan setup + confirm + countdown; season kickoff with fake AI (web, mobile); Tauri smoke | M | T7.2-10, T7.2-13 | M6 |
| T7.2-19 | Eval: season conversation set (≥ 10, 1 rep, D-029 cadence) and Ramadan `plan.daily` fixtures (the Ramadan fixtures land earlier with T7.2-26, M2) | M | T7.2-13, T2.3-91 | M6 |
| T7.2-20 | Docs: help "Seasons" and "Ramadan mode" (ar/en); dev doc on Hijri computation and confirmation flow (lite part ships with T7.2-24) | S | T7.2-09, T7.2-12 | M6 |
| T7.2-21 | Built-in Egyptian holiday list (D-041): system-tenant `curated` `calendar_overrides` rows for fixed national holidays + expected Eid lengths, seeded by migration and refreshed by a yearly maintenance PR checklist; Islamic holidays generated from T7.2-03; "decree moved this holiday" owner prompt and `confirm/move` command; source note per row (verify each year's decree); moved M3 → M1 so F2.4 R21 (M1) has data | M | T7.2-01, T7.2-03 | M1 |
| T7.2-22 | Ramadan lite core (D-040): `core/ramadan/profile.ts` activation (master switch ∧ `features.ramadan_mode` ∧ `ramadan_mode`), effective work hours and brief/close times, anchors suhoor/iftar/taraweeh, quiet windows, `capacity_factor` exposed for the planner | M | T7.2-03, T5.6-03 | M1 |
| T7.2-23 | Ramadan lite integrations: F5.6 anchor registry, F4.3 reminders/notification delivery windows (explicit reminders still fire), F3.7 policy windows when live. Lighter plans are split out to T7.2-26 | M | T7.2-22, T4.3-03, T4.3-06, T5.6-03 | M1 |
| T7.2-24 | Ramadan lite setup: "كمّل الإعداد" Today card 45 days before computed Ramadan (D-064, `registerSetupStep`), screen for Ramadan work hours, brief/close times, iftar quiet and taraweeh duration with labelled suggestions; settings rows; ar/en RTL | M | T7.2-22, T4.7-10, T4.7-14 | M1 |
| T7.2-25 | Ramadan lite tests + dogfood: unit (activation, windows, anchors, days off), integration (confirm/shift propagation, decree move), E2E on the "Ramadan day 10" fake-clock preset (AC 4(a), 10 first part, 12), owner dogfood checklist signed before 2027-12-29 (AC 11); includes T7.2-26's checks only if the 2027-11-15 readiness review found F5.1 in the live build | M | T7.2-02, T7.2-05, T7.2-07, T7.2-21, T7.2-23, T7.2-24 | M1 |
| T7.2-26 | Ramadan lighter plans (D-040 lite part tied to F5.1): `plan.daily`/greedy planner input `ramadan {active, anchors, quiet_windows, capacity_factor}` from `core/ramadan/profile.ts`, quiet-window rule in the code validator, Ramadan `plan.daily` eval fixtures (≥ 10 days, with T7.2-19's lite part); AC 4(b), AC 10 second part | S | T7.2-22, T5.1-03, T5.1-04, T5.1-05, T5.1-06 | M2 |
| T7.2-27 | Native iPad / Android-tablet adaptive two-pane layouts for season kickoff/close and Ramadan setup screens + tablet E2E/screenshot tests (D-100, AC 13) | S | T7.2-04, T7.1-18 | M6 |

---

## F7.3 Goal → milestones → habits breakdown & habit tracking

**Goal.** Turn a big goal into dated milestones, recurring habits and first tasks with one proposal the owner edits
and approves, then make habits trivially easy to check in (including by voice and from notifications) with forgiving
streaks.

**User stories.**
- As the owner, I say "قسّملي هدف الفرع الجديد" and get monthly milestones, 2 habits (from M6) and the first 3 tasks,
  which I edit before accepting.
- As the owner, I tap "تم" on the notification after Fajr for my "ورد قرآن" habit, so that logging takes one second.
- As the owner, I say "مشيت نص ساعة" and the walking habit is logged.
- As the owner, one missed day does not reset my streak, so that I don't quit after a bad day.

**Behavior.**
*Breakdown*
1. Trigger: goal detail "قسّمه" button, agent/voice, or season kickoff (F7.2). Applicable to `vision`, `yearly`,
   `season`, `monthly` goals.
2. Input context (built in code): goal (+ why, metric, period), parent chain, existing children/habits/linked
   projects, season dates, capacity budget for the goal's workspace, theme days, days off and Ramadan periods within
   the period.
3. Output `GoalBreakdown` (schema below) shown as an **editable preview**: each milestone/habit/task row can be edited,
   removed or regenerated individually ("غيّر دي"); "accept all" or "accept selected". Commit creates `goals`
   (children), `items` (`type='task'`, `goal_id`) and, from M6, `habits` in **one action group** (`bulk` → confirm).
   **Staging.** M3 ships breakdown to **milestones and first tasks only**: it uses `GoalBreakdown` v1 (no `habits`
   key in the schema, prompt `goal.breakdown` v1 never asks for habits), so nothing writes `habits` before the
   habits engine exists. In M3, a goal whose natural shape is a habit gets an `assumptions[]` line ("ده محتاج عادة
   يومية — هتتضاف لما العادات تنزل") instead. M6 (T7.3-20) switches to `GoalBreakdown` v2 with `habits[]`, created
   through the `core` command `habits.create` (T7.3-06) inside the same action group.
4. Code validation before preview: milestone periods within the parent; levels lower than the parent; estimated
   weekly task load (plus habit load from M6) ≤ the workspace's weekly budget × 0.5 (else warning + "خففها"
   regenerate with a lower load). v2 only (M6): habit RRULEs valid (RFC 5545) and evaluated in the user zone; no
   business habits on days off (none by default since every day is a workday, D-097) unless the workspace is Personal; Ramadan behavior set for habits crossing
   Ramadan.

*Habit tracking*
5. **Habit fields**: title, `kind` (`check`/`count`/`minutes`), `unit` ("صفحة"), `schedule_rrule` (daily, weekdays,
   `BYDAY=SU,TU,TH`, n-per-week via `target_per_period` + weekly freq), `anchor` (`fajr`/`dhuhr`/`asr`/`maghrib`/
   `isha`/time) with `anchor_offset_min`, `goal_id`, `workspace_id` (NULL = personal/portfolio), `ramadan_behavior`,
   `grace_per_week`.
6. **Daily surface**: due habits appear in the daily plan (F5.1) as `plan_entries.habit_id` near their anchor and in a
   "Habits" strip on Today; tap to log (count/minutes open a quick number pad, defaulting to the target).
7. **Check-in channels**: app; notification action at anchor + offset (`reminders.rule='prayer_anchor'`, `channel`
   push; actions "تم" / "بعدين" / "مش النهارده"; they log without unlocking the app — a write that reveals nothing
   beyond the notification itself, consistent with the D-045 app lock); widgets and watch (M5); voice via the agent
   (`habits.log`) and the capture pipeline once the `extract.habit_logs` flag is on (`ExtractResult.habit_logs[]`, merged in 03-ai §5, T7.3-14, M6; until then
   such captures are notes tagged `kind_hint`, T2.3-14, and T7.3-21 offers a backfill); WhatsApp to the agent (F9.6)
   **only over the opt-in unofficial bridge's self-chat** — agent chat over the official Cloud API is off (D-057,
   D-058).
8. **Logs** are append-only `habit_logs` (`date` = the user's day per `day_rollover`, default Fajr; "صليت الفجر" right after Fajr logs
   today; "قريت ١٠ صفحات" at 01:30 logs yesterday). Undo = soft delete. Multiple logs per day sum for count/minutes.
9. **Streaks** (`core/habits/streak.ts`): consecutive scheduled periods met; a scheduled day counts as met if logged
   value ≥ target. Grace: up to `grace_per_week` misses per week don't break the streak ("never miss twice": two
   consecutive scheduled misses always break). Days off (`calendar_overrides`) and paused ranges are skipped, not
   missed. Ramadan: `pause` habits skip Ramadan days; `only` habits exist only in Ramadan.
10. **Goal link**: a goal with `metric.source='habit'` takes progress from the habit's log sum vs target (e.g. 604
    pages for khatma); otherwise habit adherence is shown on the goal detail.
11. **Habit screen** (أنا → تخطيط → العادات, route `habits`, D-063; habits strip on Today): list (sorted by anchor), detail with a calendar heatmap (Hijri overlay optional), adherence %
    (30/90 days), current and best streak. Heatmap mirrors in RTL.
12. **Religious habits** (prayer on time, Quran, adhkar, sadaqa) are available as templates when
    `religious_features_enabled` and `religious_prefs.features.habit_templates` are on (D-038: on for the owner,
    editable per feature); their logs are excluded from Wrapped share cards unless toggled per share (D-049), and
    habit content is never turned into a person fact (D-052, D-090: sensitive facts are stored only by the owner's
    explicit, confirmed act and never come from habit logs).
13. **Offline**: logging and streaks fully offline.

**Data.** `goals`, `habits` (+ the merged 02 §2.7 columns), `habit_logs` (+ `deleted_at`, `source`), `items`, `reminders`
(`rule='prayer_anchor'`), `plans`/`plan_entries` (`habit_id`), `capacity_budgets`, `theme_days`, `calendar_overrides`,
`seasons`, `action_groups`/`action_log`.

**AI.**
- `goal.breakdown` (03-ai §1.2, L1, $$): input `{goal, parents[], existing_children[], season, capacity, days_off[],
  ramadan[], theme_days[], locale}` → `GoalBreakdown` v1 (M3) = `{milestones[] {title, level, period_start,
  period_end, metric}, first_tasks[] {title, estimate_min, due: WhenSpec|null}, assumptions[], risks[]}`; v2 (M6) adds
  `habits[] {title, kind, unit|null, rrule, target_per_period, anchor|null, anchor_offset_min, ramadan_behavior,
  why}` (all strings in the user's language/style). The schema version and prompt version move together; the eval set
  is versioned the same way. Strict schema; repair once; next model; on failure show "مقدرتش أقسّمه دلوقتي" with
  retry — no partial writes. Dates: the model gives periods only as month/week offsets; code computes exact dates.
- Voice logging: `agent.chat` tool `habits.log {habit_id, value, date?}` (`write`), `habits.list`, `habits.create`,
  `habits.pause`. Matching "مشيت نص ساعة" to the walking habit uses `entity_aliases` (entity_type value `habit`, merged in 02 §2.6, T7.3-05)
  then the agent asks if ambiguous.
- `ExtractResult.habit_logs[]` for the capture pipeline: merged in 03-ai §5 behind flag `extract.habit_logs` (≥ 30 eval cases, M6; T7.3-14).

**Edge cases.**
- Habit created mid-week with weekly target 3: first week prorated.
- Logging for a past day ("امبارح مشيت") allowed up to 7 days back; older needs the habit detail screen.
- Duplicate check-in from notification and widget: both rows kept for `count/minutes` (sum) — for `check`, a second
  log the same day is ignored by streak math and shown once.
- Anchor at Fajr while traveling across zones: anchor recomputed for the current location setting.
- RRULE with BYDAY on a day off (only if the owner has set one, D-097) for a business habit: allowed after warning.
- Breakdown proposes a milestone that duplicates an existing child: flagged "similar to existing" with merge option.
- Goal dropped: linked habits prompt "pause habits too?".

**Acceptance criteria.**
1. (M3) Given a yearly goal with period Jan–Dec and a season, when breakdown runs, then all proposed milestones lie within
   the period (code-validated) and nothing is written before the user confirms.
2. (M3, v1) Given "accept selected" with 3 milestones and 2 tasks, then exactly one action group creates them, undo
   removes all five, and no `habits` row is written. (M6, v2) Given 3 milestones, 1 habit and 2 tasks, then one
   action group creates all six and undo removes all six.
3. (M6) Given a habit anchored to Fajr + 10 min, then the reminder fires 10 min after the computed Fajr each scheduled day
   and its "تم" action creates a `habit_logs` row with `source='notification'` without opening the app.
4. (M6) Given a daily habit with `grace_per_week=1`: logs Sun ✓ Mon ✗ Tue ✓ Wed ✓ keep the streak; Sun ✓ Mon ✗ Tue ✗
   break it on Tue (two consecutive misses); Sun ✓ Mon ✗ Tue ✓ Wed ✗ (same week) break it on Wed (grace used up).
5. (M6) Given `day_rollover='fajr'` and Fajr at 05:05, then a log at 01:30 on Tuesday is dated Monday.
6. (M6) Given a `pause` habit, then Ramadan days are neither scheduled nor counted as misses.
7. (M6) Given "قريت ٢٠ صفحة" to the agent with one Quran habit, then a `count` log of 20 is written (religious features on,
   the owner's default per D-038); with the master switch or `features.habit_templates` off, no religious template is
   offered and the phrase is handled as a normal note (an existing user-created habit still logs).
9. (M6) Given the app is locked (D-045), when "تم" is tapped on a habit notification, then a `habit_logs` row with
   `source='notification'` is written without unlocking and no other data is shown.
8. (M6) Habit list, number pad and heatmap work with screen readers in ar/en and mirror in RTL.
10. (M6) Given two owner devices, when a habit check-in notification is acted on ("تم") on one, then the notification is cleared on the other and exactly one `habit_logs` row exists (D-078). Explicit habit reminders the owner set fire at their anchor; only system-composed nudges are held to the nudge window (D-079).
11. (M6) Given an iPad and an Android tablet (D-100), then the habits list, habit detail and breakdown preview use the adaptive two-pane layout (list/tree beside detail, adaptive on rotation and split-view, RTL mirrored in `ar`).

**Tests.**
- Unit: breakdown validator v1 (periods, levels, task load cap) and v2 (+ RRULE, habit load, days off/Ramadan); a v1
  output containing a `habits` key fails strict parsing; streak math (grace, days off, pause,
  only, day boundary, DST), proration, check duplicates.
- Integration: breakdown commit/undo as one group; notification action → log via API without app open; reminder
  scheduling from anchors; agent `habits.*` tools.
- E2E: web + mobile + tablet (D-100) breakdown preview edit/accept; habit log from Today, notification action (mobile), voice fixture;
  widget + watch logging (M5); RTL snapshots.
- Eval (M3, T7.3-18a, required for the v1 DoD per 06 §3): `goal.breakdown` v1 set ≥ 15 goals across workspaces
  (validator pass rate, load-cap compliance, LLM-judge for usefulness and Egyptian phrasing) + committed baseline.
- Eval (M6, T7.3-18b): `goal.breakdown` v2 cases (habit rules) and agent cases for habit logging (≥ 15 incl. Franco
  "mashet nos sa3a").

**Dependencies.** F7.1, F7.2, F5.1, F5.6, F4.3, F3.2, F3.7, F6.2, F6.3, F1.4, F1.5, F9.6, F2.3.

**Milestone.** M3 for breakdown to milestones and first tasks only (`GoalBreakdown` v1, no habit writes); M6 for the
habits engine, habit tracking and habit proposals in breakdown (v2, T7.3-20); feature complete in M6.

**Open questions.** None. Religious templates decided by D-038; WhatsApp agent channel by D-057.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T7.3-01 | `GoalBreakdown` v1 zod schema (milestones + first tasks, no `habits`) + context builder (`core` types, server builder) | S | T7.1-03 | M3 |
| T7.3-02 | Prompt `goal.breakdown` v1 + code validator (periods, levels, task load cap) | M | T7.3-01, T0.9-92 | M3 |
| T7.3-03 | Breakdown preview UI for milestones and tasks: editable rows, per-row regenerate, accept all/selected; commit (`goals` + `items` only) as one action group; row component generic so T7.3-20 adds habit rows | L | T7.3-02, T7.1-04 | M3 |
| T7.3-04 | Agent tool `goals.breakdown` (bulk risk, diff preview) | S | T7.3-02, F3.2 | M3 |
| T7.3-05 | Migration: the merged `habits` and `habit_logs` columns (02 §2.7); `entity_aliases.entity_type` adds `habit` | S | F0.5 | M6 |
| T7.3-06 | `core/habits`: schedule evaluation (RRULE in zone, anchors), logging commands, day-boundary dating, streak + grace + adherence | M | T7.3-05, T6.1-02, F5.6 | M6 |
| T7.3-07 | Habit reminders via `reminders.rule='prayer_anchor'` + notification actions (log without opening app); delivery to all devices with cross-device clearing (D-078); explicit reminders fire at their anchor, system nudges stay inside the D-079 window | M | T7.3-06, F4.3 | M6 |
| T7.3-08 | Habits list, Today strip, quick number pad, detail with RTL heatmap and Hijri overlay | L | T7.3-06 | M6 |
| T7.3-09 | Daily plan integration: habits as `plan_entries.habit_id` near anchors | S | T7.3-06, F5.1 | M6 |
| T7.3-10 | Agent tools `habits.list/create/log/pause` + alias matching | S | T7.3-06, F3.2 | M6 |
| T7.3-11 | Goal metric `source='habit'` progress + goal detail adherence | S | T7.3-06, T7.1-03 | M6 |
| T7.3-12 | Habit templates (general + religious behind the master switch ∧ `features.habit_templates`, D-038), Ramadan behaviors | S | T7.3-06, T7.2-06 | M6 |
| T7.3-13 | Widgets (iOS/Android) and watch (Apple Watch/Wear OS) habit check-in | M | T7.3-08, F1.4, F1.5 | M6 |
| T7.3-14 | Implement `ExtractResult.habit_logs[]` (merged in 03-ai §5, flag `extract.habit_logs`, ≥ 30 eval cases per T2.3-92); pipeline filing to `habit_logs` | S | F2.3 | M6 |
| T7.3-15 | i18n ar/en (units, plurals, streak copy), RTL snapshots, a11y | S | T7.3-08, F0.3 | M6 |
| T7.3-16 | Unit + integration tests (validator, streaks, notification action path, commit/undo); M3 part: v1 validator + commit/undo with no habit writes lands with T7.3-03 | M | T7.3-03, T7.3-07 | M6 |
| T7.3-17 | E2E: breakdown flow (M3); habit logging via Today, notification, voice; widget/watch smoke | M | T7.3-03, T7.3-13 | M6 |
| ~~T7.3-18~~ | ~~Eval: `goal.breakdown` set (≥ 15) + habit-logging agent cases~~ Retired (cycle 2): split into T7.3-18a (M3, v1 set + baseline) and T7.3-18b (M6) so v1 meets 06 §3 DoD | — | — | — |
| T7.3-18a | Eval (M3): `goal.breakdown` v1 set (≥ 15 goals across workspaces; validator pass rate, load-cap compliance, judge rubric) + committed baseline + recorded fake fixtures; registered in 03-ai §6.2 | M | T7.3-02, T2.3-91 | M3 |
| T7.3-18b | Eval (M6): habit-logging agent cases (≥ 15, Franco/code-switch) + `goal.breakdown` v2 cases (≥ 15, habit rules) + baseline update for prompt v2 | M | T7.3-18a, T7.3-10, T7.3-20 | M6 |
| T7.3-19 | Docs: help "Breaking down goals" (M3) and "Habits" (ar/en); dev doc on streak rules | S | T7.3-03, T7.3-08 | M6 |
| T7.3-20 | Breakdown v2: `GoalBreakdown` v2 schema with `habits[]`, prompt `goal.breakdown` v2, validator habit rules (RRULE, habit load, days off, Ramadan), habit preview rows, commit via `habits.create` in the same action group; eval set v2 in T7.3-18b | M | T7.3-03, T7.3-06, T7.3-12, T7.3-18a | M6 |
| T7.3-21 | Habits backfill (04-features `kind_hint` row): one-time review of past notes tagged `kind_hint='habit_log'` ("لقيت 9 ملاحظات شكلها تسجيل عادة — أحولها؟"), each conversion undoable | S | T7.3-10, T2.3-14 | M6 |
| T7.3-22 | Native iPad / Android-tablet adaptive two-pane layout for habits and breakdown preview + tablet E2E/screenshot tests (D-100, AC 11) | S | T7.3-20, T7.1-18 | M6 |

---

## F7.4 Orphan-task detector & starving-goal alerts

**Goal.** Catch work that ladders up to nothing and goals that get no attention, and turn each finding into a one-tap
fix instead of guilt.

**User stories.**
- As the owner, I see which of my open tasks serve no goal and link them in one tap, so that the tree stays honest.
- As the owner, I get told "الفرع الجديد مخدش ولا ساعة من أسبوعين" with a button to plan one task tomorrow, so that
  important-not-urgent goals don't die quietly.
- As the owner, I can say "دي تشغيل عادي" so that routine work stops being flagged.

**Behavior.**
1. **Job** `goals.health` runs nightly at the user's rollover (`day_rollover`) + 30 min (per user, `scheduled_runs`), and on demand
   when the weekly review prepares (F6.1). Results are stored in `notifications` (when alerting) and in a per-user
   cached report (`reviews.content` of the current weekly review, and an API read model `GET /v1/goals/health`).
2. **Orphan** = item with `type in (task, follow_up)`, `status in (inbox, todo, in_progress, waiting)`, no effective
   goal (F7.1), not linked to a maintenance goal, older than 3 days, not `someday`. Per-workspace orphan ratio =
   orphans / open tasks.
3. **Orphan actions**: badge on the item; "Orphans" filter in list views (F4.5); a suggestion per orphan computed by
   (a) embedding similarity of the item vs goals (titles + why + linked item titles) — accept when top-1 ≥ threshold
   and margin over top-2 ≥ 0.1; (b) else `goal.match` (03-ai §1.2); (c) else no suggestion (also when `goal.match` returns `null` or fails). One-tap
   "link", "تشغيل" (link to the workspace maintenance goal), "مش محتاجة" (archive/cancel), or "make it a goal".
4. **Orphan alert** (`nudge_rules.kind='orphan_tasks'`, max 1 per week): when a workspace has ratio > 40 % and ≥ 5
   orphans. Opens a batch-linking sheet (suggestions pre-selected; confirm as one action group, `bulk`).
5. **Starving goal** = active `yearly`/`season`/`monthly` goal (not maintenance, not paused, period started) with no
   *activity* in its window — no effective-linked item completed, no `time_entries` on linked items/projects, no
   `habit_logs` of linked habits — where window = 7 workdays (monthly), 14 workdays (season), 30 workdays (yearly);
   **or** `pace_gap` > 0.30 with ≥ 25 % of the period elapsed. Days off (the complement of `work_days`, none by default, D-097) and holidays don't count toward windows.
6. **Starving alert** (`nudge_rules.kind='starving_goal'`): ≤ 1 per day, ≤ 3 per week, never the same goal twice in
   7 days; respects quiet hours, prayer windows, Ramadan quiet windows, `nudge_level` and the D-044 daily push budget
   (nudges only inside user windows). Content from `nudge.compose`
   with an explanation produced by `detect.conflicts` when another workspace absorbed the time ("المطعم أخد ٧٠٪ من
   وقتك الأسبوعين دول"). Actions: "حط حاجة بكرة" (agent picks the next open linked task or proposes a first task and
   schedules it tomorrow, `write` + undo), "أجّل الهدف" (adjust period, confirm), "وقّفه" (pause), "سيبني أسبوع"
   (snooze 7 days).
7. **Surfaces**: Today card "محتاج انتباه" (max 2 goals), goal tree badges, weekly review step 4, monthly letter
   patterns, portfolio view (F8.1), and the F8.5 business health pulse (goal progress and starving count are
   Dawwen-data inputs, D-070).
8. **Offline**: orphan detection (2–4) is pure `core` logic and runs on device for badges/filters; starving detection
   runs on the server (needs time and history) and syncs as notifications.

**Data.** `items`, `projects`, `goals`, `habits`, `habit_logs`, `time_entries`, `embeddings` (goal + item vectors),
`nudge_rules`, `scheduled_runs`, `notifications`, `reviews`, `action_groups`/`action_log`, `calendar_overrides`.

**AI.**
- Deterministic detection; no model decides whether something is orphaned or starving.
- `embed.text` for goal/item similarity (goals become an embedded `entity_type`).
- `goal.match` (03-ai §1.2, L2 $) only when similarity is ambiguous: input `{item {title, workspace: W<n>},
  candidates[≤ 5] {goal: G<n>, title, why}}` → `{goal: G<n>|null, confidence, reason}`; handles per 03 §5.3 rule 1,
  mapped back to UUIDs in code; a handle not among the candidates is rejected (no suggestion). Reason shown as explain-why.
- `nudge.compose` (03-ai) for alert text; `detect.conflicts` (03-ai) for the soft explanation of where the attention
  went. Numbers via placeholders (T6.1-08).

**Edge cases.**
- New goal created yesterday: not starving until its first window passes.
- Goal with only future-scheduled tasks: not starving if a linked task is scheduled within the next 3 workdays
  (shown as "scheduled", no alert).
- Many orphans after a big import (Dawwen export or the Todoist / Google Keep / Notion importers, D-069) or the
  first week of use: orphan alerts suppressed for the first 14 days of a workspace and for 14 days after an import
  into it; the weekly review handles them.
- Item linked to a dropped goal: counted as orphan, suggestion prefers the dropped goal's parent.
- All goals starving during Eid/vacation: days off don't count, so no alert.
- `nudge_level='off'`: no alerts; badges and review step still show findings.
- Embeddings not yet computed for a new goal: suggestions fall back to (b)/(c).

**Acceptance criteria.**
1. (M3) Given an open task with no goal created 4 days ago in a workspace without maintenance link, then it appears in the
   Orphans filter on device offline.
2. (M3) Given 6 orphans of 10 open tasks in a workspace older than 14 days, then one `orphan_tasks` notification is created
   that week and no second.
3. (M3) Given batch linking 6 orphans, then one action group sets all `goal_id`s and undo reverts them.
4. (M3) Given a season goal with no linked completions, time or habit logs for 14 workdays (every day counts by default, D-097), then one
   `starving_goal` notification is created; the same goal is not alerted again within 7 days.
5. (M3) Given "حط حاجة بكرة", then exactly one linked task gets `scheduled_for` = next workday and the change is undoable.
6. (M3) Given an Eid week marked as days off, then that week doesn't count toward starvation windows.
7. (M3) No alert text contains a number not present in the detector's metrics (auto-check).
8. (M3) Given 40 tasks imported into a workspace from Todoist (D-069), then no `orphan_tasks` notification is created for
   that workspace in the next 14 days, while the Orphans filter shows them.
9. (M3) Given an iPad and an Android tablet (D-100), then the orphans list and batch-link sheet use the adaptive two-pane layout (list/tree beside detail, adaptive on rotation and split-view, RTL mirrored in `ar`).

**Tests.**
- Unit: orphan predicate; window computation over workdays/days off; pace rule; suppression rules; suggestion
  thresholding.
- Integration: `goals.health` job idempotency per user/day; rate limits across days; action buttons via API; embedding
  fallback chain; cross-tenant isolation.
- E2E: web + mobile + tablet (D-100) Orphans filter, batch link sheet, starving card actions; notification deep link; RTL snapshots.
- Eval: suggestion accuracy on a seeded set (≥ 100 items × goals; top-1 accuracy and abstain correctness);
  `nudge.compose` rubric cases for starving alerts.

**Dependencies.** F7.1, F7.3, F6.5, F6.1, F3.5 (embeddings), F3.7, F4.5, F8.1, F8.2.

**Milestone.** M3.

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T7.4-01 | `core/goals/health.ts`: orphan predicate, starving windows (workdays/days off), pace rule, suppression (new workspace, post-import window per D-069) | M | T7.1-03, T7.2-02 | M3 |
| T7.4-02 | Worker job `goals.health` per user (scheduled + on-demand for review prepare), read model `GET /v1/goals/health` | M | T7.4-01 | M3 |
| T7.4-03 | Goal embeddings (`entity_type='goal'`) + similarity suggester with thresholds/margin | M | T7.4-01, T3.5-90 | M3 |
| T7.4-04 | `goal.match` call on ambiguous similarity (key adopted in 03-ai §1.2): handle rendering/mapping, out-of-candidate rejection, explain-why text | S | T7.4-03, T0.9-92 | M3 |
| T7.4-05 | `orphan_tasks` and `starving_goal` nudge rules with rate limits; `nudge.compose` + `detect.conflicts` explanation | M | T7.4-02, F3.7, T6.1-08 | M3 |
| T7.4-06 | Alert actions: plan-one-tomorrow (agent tool), adjust period, pause, snooze; deep links | M | T7.4-05, F3.2 | M3 |
| T7.4-07 | Orphan badge + Orphans filter in list views; batch-link sheet (one action group) | M | T7.4-01, F4.5 | M3 |
| T7.4-08 | Today "needs attention" card; tree badges; portfolio view hook (F8.1) | S | T7.4-02, T7.1-08 | M3 |
| T7.4-09 | Weekly review step 4 integration (uses `goals.health` output) | S | T7.4-02, T6.1-03 | M3 |
| T7.4-10 | i18n ar/en, RTL snapshots, a11y | S | T7.4-07, F0.3 | M3 |
| T7.4-11 | Unit + integration tests (predicates, windows, rate limits, job idempotency, actions) | M | T7.4-06 | M3 |
| T7.4-12 | E2E: filter, batch link, starving card actions (web + mobile) | S | T7.4-07, T7.4-08 | M3 |
| T7.4-13 | Eval: orphan→goal suggestion set (≥ 100) + starving nudge rubric cases | M | T7.4-03, T2.3-91 | M3 |
| T7.4-14 | Docs: help "Orphan tasks & starving goals" (ar/en); dev doc on detection rules | S | T7.4-07 | M3 |
| T7.4-15 | Native iPad / Android-tablet adaptive layout for the Orphans filter, batch-link sheet and starving-goal cards + tablet E2E/screenshot tests (D-100, AC 9) | S | T7.4-07, T7.1-18 | M3 |

---

## F7.5 Voice letter to future self

**Goal.** Record a sealed voice (or text) letter that Dawwen delivers on a chosen future date, with a snapshot of the
goals at the time of writing so the owner can compare then vs now.

**User stories.**
- As the owner, at the start of a season I record "جواب لنفسي آخر الموسم" and forget about it until it arrives.
- As the owner, I pick "رمضان الجاي" or "بعد سنة" without doing date math.
- As the owner, when it arrives I hear my own voice and see what my goals were back then.
- As the owner, I trust that the agent can't read or leak the letter before delivery.

**Behavior.**
1. **Create**: entry points — أنا → تأمل → الرسائل → "جواب للمستقبل" (route `letters`, D-063), season kickoff/close (F7.2), end of Wrapped
   (F7.6), agent ("عايز أسجل جواب لنفسي"). Voice (up to 10 min, the F1.1 recorder in hands-free mode, crash-safe; started from the Letters screen or the F1.1
   capture menu, not by holding the main mic, which is push-to-talk and saves an ordinary capture, D-075/D-035) or
   typed text.
2. **Delivery date** presets: end of current season, in 3 months, in 1 year, next Ramadan (1 Ramadan from
   `calendar_overrides`, computed if not yet confirmed and re-pinned on confirmation), next New Year (Jan 1), custom
   via date picker or Egyptian expression (F2.4: "بعد سنة من النهارده", "أول رمضان الجاي"). Min 7 days ahead, max 10
   years. Delivered at `brief_time` on that date (Ramadan profile if active).
3. **Storage (never lose it)**: audio goes through the offline capture upload path (02-architecture §3.5) as a
   `captures` row with `source='future_letter'` (merged enum value, 02 §2.5) so it is persisted locally first and uploaded
   resumably; the pipeline only normalizes (no STT, no extraction, no embedding). A `reviews` row
   (`kind='future_letter'`, `deliver_at`, `audio_object_key`, `status='scheduled'` (= sealed), `content = {text?, goals_snapshot,
   created_context {season, workspaces}}`) holds the letter. **No new `reviews.status` values**: the letter lifecycle is mapped onto the
   M0-frozen 02 §2.7 enum (T0.5-17): sealed = `scheduled`, delivered = `ready`, opened early = `ready` plus
   `content.opened_early_at`, deleted = the generic `deleted_at` tombstone (02 §2.1). "Sealed" in this feature always means
   `status='scheduled' AND deleted_at IS NULL`; the exclusion predicate used by search, agent tools, embeddings and
   letters/Wrapped is exactly that. The local file follows the 02-architecture §3.5 rule
   (deleted only after server processing — here: normalization — succeeded and 7 days passed).
4. **Sealed**: before delivery the letter shows only creation date, delivery date and duration. It is excluded from
   search (F3.5), agent tools and context, embeddings, monthly letters and Wrapped content. "Open early" exists behind
   a confirm ("متأكد؟ الجواب معمول عشان يتفتح يوم …"). Delete is always possible (sets `deleted_at`; undoable for 30 days until `retention.purge`).
   Honest note in the UI: the letter is stored on our server and is not end-to-end encrypted (02-architecture §9.1).
5. **Delivery**: job `letter.future.deliver` at `deliver_at − 24 h` runs STT (`letter.future_self.transcribe`) so a
   transcript is ready; at `deliver_at` a `future_letter_delivery` notification ("جالك جواب من نفسك من 3 شهور"; digits per `numerals`, D-062; the push never contains letter content, whatever the D-043 setting)
   opens a delivery screen: play original audio, transcript, and "then vs now" (goals snapshot vs current state:
   achieved/dropped/progress deltas, computed in code). Status → `ready` (server job; 02 §2.7 lets jobs own `ready`); from then it is searchable.
6. **Reply**: "سجّل رد" creates a new future letter (chain via `content.reply_to`), or "اعملها هدف" opens goal creation.
7. **Off-app copy** (D-048, opt-in via `notify_prefs.long_content_channels`, default off; shared service T6.4-17):
   at delivery only (never while sealed), an email via Resend and/or a WhatsApp-to-self message carrying a short line
   and the deep link `https://dawwen.toctive.com/letters/:id` (D-014); future letters are always link-only (D-103). Never the audio and never the transcript: the
   letter is opened in the app (behind the D-045 app lock). WhatsApp counts against the D-059 cap, and an owner opt-out ("وقف") on any Dawwen WhatsApp channel stops this
   delivery on every channel of the tenant (D-088); the in-app delivery is unaffected.
8. **Retention (D-046)**: future-letter audio (the `future_letter` capture and `reviews.audio_object_key`) is exempt
   from the 30-day raw-audio retention until `deliver_at` + 1 year, then purged **unless pinned**
   (`reviews.pinned_at`, 02 §2.7). "ثبّت الصوت" / "Keep the recording" on the delivery screen (and on a sealed
   letter) sets `pinned_at`; unpinning restarts the clock from now (purge at max(`deliver_at` + 1 year, unpin + 30
   days)). A Today notice 30 days before purge offers pinning. Transcript and text follow the normal transcript
   retention. Account deletion, workspace deletion and the delete action still delete it.
9. **Platforms**: record on iOS/Android/web/desktop; delivery screen on all. Watch: not supported.

**Data.** `captures` (`source='future_letter'`, merged enum value), `reviews` (`kind='future_letter'`, `deliver_at`,
`audio_object_key`, `status` `scheduled`/`ready` per the mapping in Behavior 3, `content.opened_early_at`, `deleted_at`), `transcripts` (created at
delivery − 24 h), `goals` (snapshot), `calendar_overrides`, `scheduled_runs`, `notifications`,
`retention_policies` (exemption rule, D-046), `reviews.pinned_at`.

**AI.**
- `letter.future_self.transcribe` (alias of `stt.transcribe`, 03-ai §1.2) at delivery − 24 h. If STT fails, delivery
  still happens with audio only and "transcript unavailable — retry".
- No LLM summarization (the letter is the user's own words; nothing to infer).

**Edge cases.**
- Upload still pending at delivery time (device offline for months): the letter is delivered on the device that holds
  the audio (local notification fallback); other devices show "waiting for upload".
- Delivery date falls on a day off/Eid: still delivered (it's personal), at the brief time.
- Ramadan preset chosen but dates later confirmed ±1 day: `deliver_at` re-pins automatically.
- Timezone change: delivery at brief time in the zone current at delivery.
- STT model ids change over years: alias resolves to whatever `stt.transcribe` is then; format of stored audio is
  original + normalized Opus for longevity.
- Tenant deletion before delivery: letter deleted with everything else (stated at creation).
- Letter recorded during an agent conversation: agent never receives its content (sealed path bypasses
  `agent_messages`).

**Acceptance criteria.**
1. (M6) Given a recorded letter with "in 1 year" while offline, then the audio is saved locally, a sealed letter is listed,
   and after reconnect the upload completes with `upload_state='stored'` and no transcript exists.
2. (M6) Given a sealed letter, then search, agent Q&A ("قلت إيه في الجواب؟"), and monthly letter inputs return nothing
   from it (integration test asserts exclusion at query level).
3. (M6) Given `deliver_at` tomorrow, then a transcript exists by delivery time and the notification fires at the brief
   time; opening shows audio, transcript and goals then-vs-now.
4. (M6) Given "open early" confirmed, then (server command `letter.openEarly`) `status='ready'` and `content.opened_early_at` is set, the pending `letter.future.deliver` run is cancelled (no later notification or off-app copy), STT is run immediately, and the letter becomes searchable.
5. (M6) Given raw-audio retention of 30 days (D-046), then a sealed letter's audio is not deleted before delivery; given
   an unpinned delivered letter, its audio is purged at `deliver_at` + 1 year (± one retention-job cycle); given a
   pinned letter, it is never purged by retention.
6. (M6) Recording and delivery screens are accessible and correct in ar/en RTL on all four client families.
7. (M6) Given `long_content_channels` includes `email`, then at delivery exactly one email with the deep link (no audio, no
   transcript) is sent; nothing is sent while the letter is sealed; with the default (empty), nothing leaves the app.
8. (M6) Given an iPad and an Android tablet (D-100), then the recording and delivery screens (audio, transcript, then-vs-now) use the adaptive two-pane layout (list/tree beside detail, adaptive on rotation and split-view, RTL mirrored in `ar`).

**Tests.**
- Unit: preset date resolution (season end, next Ramadan, +1 year with Feb 29), min/max bounds, snapshot diff.
- Integration: pipeline routes `future_letter` to normalize-only; exclusion from search/embeddings/agent context;
  retention exemption; deliver job timing and STT failure path; re-pin on Ramadan confirmation.
- E2E: record offline → upload → sealed list; time-travel test clock → delivery screen (web + mobile + tablet, D-100); Tauri smoke.
- Eval: none (no LLM); STT quality covered by `stt.transcribe` eval.

**Dependencies.** F1.1, F1.2, F2.1, F2.4, F3.5, F3.7, F7.1, F7.2, F0.10, F0.6.

**Milestone.** M6.

**Open questions.** None. Audio retention decided by D-046 (delivery + 1 year unless pinned); off-app delivery by
D-048 (email and WhatsApp-to-self, opt-in).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T7.5-01 | Letter lifecycle on the existing `reviews.status` enum (sealed=`scheduled`, delivered/opened early=`ready`, `content.opened_early_at`, `deleted_at`; no enum change, T0.5-17 untouched) and zod `content` schema for `future_letter`; `letter.openEarly` command; `captures.source='future_letter'` and `reviews.pinned_at` are already merged; retention matrix rule "future-letter audio until `deliver_at` + 365 d unless `pinned_at`" in `retention.apply` (D-046) | S | F0.5, T0.10-01 | M6 |
| T7.5-02 | Pipeline routing: `future_letter` → normalize only; exclusion flags for search, embeddings, agent context, letters/Wrapped | M | T7.5-01, F2.1, F3.5 | M6 |
| T7.5-03 | `core/letters/future.ts`: presets (season end, next Ramadan, +1y, Jan 1, custom/F2.4), bounds, re-pin on Ramadan confirm, goals snapshot + then-vs-now diff | M | T7.2-04, T7.1-03 | M6 |
| T7.5-04 | Recorder flow (reuses F1.1 recorder) + typed option + preset picker; sealed list | M | T7.5-03, F1.1 | M6 |
| T7.5-05 | Worker job `letter.future.deliver` (STT at −24 h, notification at brief time), STT failure fallback | M | T7.5-02, T7.5-03 | M6 |
| T7.5-06 | Delivery screen: playback, transcript, then-vs-now, reply / make-goal actions | M | T7.5-05 | M6 |
| T7.5-07 | Open-early, delete and pin/unpin flows with confirmations; pre-purge notice 30 days before; honest privacy note | S | T7.5-04, T7.5-01 | M6 |
| T7.5-08 | Offline delivery fallback: local notification on the device holding un-uploaded audio | S | T7.5-04, F1.2 | M6 |
| T7.5-09 | Off-app delivery at `deliver_at` through T6.4-17 (D-048, link-only per D-103): email and/or WhatsApp-to-self with deep link only, never audio/transcript, never while sealed | S | T7.5-05, T6.4-17 | M6 |
| T7.5-10 | i18n ar/en, RTL snapshots, a11y | S | T7.5-06, F0.3 | M6 |
| T7.5-11 | Unit + integration tests (presets, exclusion, retention + pin per D-046, off-app delivery content incl. a payload-shape assertion that only the deep link is sent, with no text, audio or transcript (D-103), delivery timing, Ramadan re-pin) | M | T7.5-05, T7.5-07, T7.5-09 | M6 |
| T7.5-12 | E2E: offline record → upload → sealed → test-clock delivery (web + mobile); Tauri smoke | M | T7.5-06, T7.5-08 | M6 |
| T7.5-13 | Docs: help "Letter to your future self" (ar/en) incl. privacy statement | S | T7.5-06 | M6 |
| T7.5-14 | Native iPad / Android-tablet adaptive layout for future-letter recording/list/delivery screens + tablet E2E/screenshot tests (D-100, AC 8) | S | T7.5-06, T7.1-18 | M6 |

---

## F7.6 Dawwen Wrapped (yearly recap)

**Goal.** Once a year, a short, fun, story-style recap of the owner's year across businesses — built from exact
numbers, narrated in Egyptian Arabic, optionally spoken, and shareable as privacy-safe image cards.

**User stories.**
- As the owner, on Jan 1 I swipe through my year: how many thoughts I captured, which business ate my time, my
  most-postponed task, my longest streak.
- As the owner, I laugh at "أكتر كلمة قلتها: «بكرة» — 312 مرة" (digits per `numerals`, D-062).
- As the owner, I share a card on Instagram without leaking client or business names.
- As the owner, the last card invites me to set next year's goals and record a letter to myself.

**Behavior.**
1. **Period**: Gregorian year in the user's zone. Final Wrapped is generated on Jan 1 (aggregate at 00:30, narrative
   via Batch; synchronous fallback if not ready by 12:00 local); notification `wrapped_ready` at the first allowed
   time. A "so far" preview is available from Dec 15 (aggregates only, no narrative) — optional setting.
2. **Eligibility**: ≥ 60 active days in the year → full Wrapped; 14–59 → "mini Wrapped" (5 cards, no narrative call);
   < 14 → none.
3. **Aggregates** (`wrapped.aggregate` job, server SQL over full history, not limited by sync windows), stored as
   `WrappedPack.metrics{}`: captures count and recorded minutes; items created/done per type and workspace; hours per
   workspace (F6.5) vs budget; busiest month/weekday/hour; capture time-of-day ("you think best at 23:00"); most
   postponed task (title + count, from F5.4); goals achieved/dropped, seasons completed; longest habit streak
   (religious habits only when the master switch and `features.habit_templates` are on); weekly reviews done; letters
   written; waiting-for closed and average days to close (F8.3); meetings recorded (F8.4); top 5 people by interaction
   count (people erased under D-053 are excluded; sensitive facts stored under D-090 never appear in any card); Ramadan chapter (only when the master switch and
   `features.ramadan_stats` are on, D-038); top words/phrases from transcripts still within transcript retention
   (Arabic-normalized, Egyptian stopword lexicon in `packages/i18n`, names excluded unless in people list and the
   people toggle is on). Sealed future letters are never read (F7.5).
4. **Narrative**: `wrapped.yearly` produces `WrappedStory = {cards[] {kind, title, body_template, metric_keys[],
   tone}, closing_letter_template, next_year_prompt}` with 8–14 cards from a fixed card-kind catalog (code decides
   which kinds are eligible from the pack; the model orders and words them). All numbers via placeholders.
5. **Player**: full-screen story cards with auto-advance (pause on hold), swipe direction mirrored in RTL, progress
   segments, workspace colors; reduced-motion and a static list view (accessibility); optional per-card narration via
   `tts.speak` with the in-envelope voice (D-105; generated on first play, cached; never silently exceeds D-026). Works on iOS, Android, web, desktop.
6. **Share**: per-card "share" renders a 1080×1920 PNG from the card view (client-side capture; RN library and Tauri
   path to verify, T7.6-11), **rendered on device** with the bundled IBM Plex Sans Arabic / IBM Plex Sans fonts
   (D-060). **Redaction on by default**: business names → "شركة 1/2" (digits per `numerals`), people → hidden, item
   titles → hidden, religious stats never included unless toggled per share. Shared only through the **OS share
   sheet** (iOS/Android), download (web) or save dialog (desktop); **nothing goes through Dawwen's servers** (D-049):
   no upload, no share link, no server-side rendering.
7. **End**: closing letter, then CTAs: "حط أهداف السنة الجديدة" (F7.1 yearly goals flow), "سجّل جواب لنفسك
   السنة الجاية" (F7.5 preset +1 year).
8. **Archive**: past Wrappeds under أنا → تأمل → الرسائل (pinned; route `wrapped`, `dawwen://letters/wrapped/:year`,
   D-063) with a Today card in its week; stored in `reviews` (`kind='yearly_wrapped'`); included in export.
9. **Off-app notice (D-048)**: if `notify_prefs.long_content_channels` includes `email` or `whatsapp_self`, the
   `wrapped_ready` event also sends a short message with the deep link through T6.4-17; Wrapped is always link-only (D-103), with no card text or audio. Cards and images are never
   attached or sent by Dawwen (D-049); they exist only on the device that renders them.
10. **Budget**: `wrapped.yearly` up to $2.00 per call (03-ai §5.5); at `capped`, mini Wrapped (no narrative) is shown
   with "full story when budget allows". The call counts toward the $50/month tenant cap (D-026); the Jan 1 run is
   allowed to degrade to the cheaper chain at ≥ 80 % like every generative task.

**Data.** Reads: `captures`, `transcripts` (`text_clean`), `items`, `time_entries`, `capacity_budgets`, `goals`,
`seasons`, `habits`/`habit_logs`, `reviews`, `delegations`, `meetings`, `people`/`item_people`, `workspaces`,
`calendar_overrides`, `user_settings`. Writes: `reviews` (`kind='yearly_wrapped'`, `period_start`, `period_end`,
`status`, `content = {pack, story, rendered_ar|en}`), `notifications`, `scheduled_runs`, `ai_usage`, TTS objects
(`t/{tenant_id}/tts/…`).

**AI.**
- `wrapped.yearly` (03-ai §1.2, L3, Batch): input `WrappedPack` (metrics + eligible card kinds + up to 200 short item
  titles for color, ≤ 500k tokens, typically far less); output `WrappedStory` strict schema; validation: card kinds
  from the eligible set, placeholders exist, free-digit check (T6.1-08), length caps per card (≤ 160 chars body).
  Failure → repair → fallback model → templated cards (deterministic copy per kind, still fun, no LLM).
- `tts.speak` for optional narration.
- Taint: titles from external-provenance items are in a delimited data block; no tools. `wrapped.yearly` runs on the Batch
  API, which is never allowed with ZDR (03-ai §1.5), so Batch payloads drop every `tainted_fields` title (replaced by a neutral
  placeholder such as "a task") as in 03-ai §8.4. If those titles are wanted, the job runs synchronously on a ZDR chain
  instead (no Batch discount), priced in 03-ai §8.5 (needs a 03-ai note; spike T7.6-17 for cost).

**Edge cases.**
- Year with a big data gap (app unused for months): cards adapt ("غبت عننا 3 شهور").
- A person erased mid-year (D-053): excluded from people cards and counts; items mentioning them keep the redacted
  name, which never appears on a card.
- Workspace archived during the year: included in history; redaction numbering stable within a Wrapped.
- Top word is a profanity or a person's name: filtered by lexicon; names require the people toggle.
- User changed locale: Wrapped generated in current locale; "other language" re-render on demand.
- Dec 31 late-night activity after 00:00 but before the rollover: counts to Dec 31.
- Batch result arrives after fallback: discarded (idempotent per period).
- First production Wrapped happens only after a full year of use (Jan 2028 at the earliest for 2027 data): QA uses
  seeded synthetic years and an owner-only "generate for range" debug action in staging.

**Acceptance criteria.**
1. (M6) Given ≥ 60 active days, then on Jan 1 exactly one `yearly_wrapped` review exists with 8–14 cards, delivered by
   12:30 local.
2. (M6) Every number on every card equals its `WrappedPack.metrics` value (automated check).
3. (M6) Given default share settings, then the exported PNG contains no workspace names, people names, item titles or
   religious stats (verified by rendering test that inspects the card's text nodes before capture).
4. (M6) Given the master switch off or `features.ramadan_stats` off, then no Ramadan/religious card is eligible; with both
   on (the owner's default, D-038), the Ramadan card is eligible but excluded from shared PNGs unless toggled for
   that share.
8. (M6) Given a share, then no network request to a Dawwen server carries the image or card content (asserted in E2E by
   network capture, D-049); the OS share sheet / download / save dialog receives the PNG.
9. (M6) Given `long_content_channels` includes `email`, then `wrapped_ready` sends one email with the deep link and no
   images.
5. (M6) Given 30 active days, then a 5-card mini Wrapped is shown and no `wrapped.yearly` call is made.
6. (M6) Story player works with reduced motion and a screen-reader list view; swipe direction is mirrored in ar.
7. (M6) The last card's CTAs open the yearly-goal flow and the future-letter recorder with the +1 year preset.
10. (M6) Given an iPad and an Android tablet (D-100), then the Wrapped story player scales cards to the tablet (full-screen card with a side list view) and share-card export still renders the 1080×1920 PNG on device.

**Tests.**
- Unit: `WrappedPack` builder over a synthetic year (5 workspaces, Ramadan, DST); top-words extraction with Arabic
  normalization and stopwords; eligibility rules; redaction transformer; templated fallback.
- Integration: aggregate + batch + fallback timing; idempotency; budget capped path; export inclusion.
- E2E: web + mobile + tablet (D-100) story playback, narration (fake TTS), share-card export with redaction and no server upload
  (network capture); Tauri save dialog; RTL; Plex Arabic glyph shaping snapshot of the PNG.
- Eval: `wrapped.yearly` set ≥ 6 synthetic years (no invented numbers, card-kind validity, LLM-judge for fun +
  Egyptian naturalness), owner-rated; 1 rep via Batch, before release / on model change only (D-029).

**Dependencies.** F6.4, F6.5, F7.1, F7.2, F7.3, F7.5, F5.4, F8.3, F8.4, F3.3, F0.10, F0.8.

**Milestone.** M6.

**Open questions.** None. Sharing decided by D-049 (device-rendered images via the OS share sheet); religious stats
by D-038; off-app delivery by D-048.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T7.6-01 | `WrappedPack` schema + server SQL aggregates (all metrics in Behavior 3), eligibility rules | L | T6.4-01, T6.5-02, T7.1-03 | M6 |
| T7.6-02 | Top words/phrases: Arabic normalization, Egyptian stopword + profanity lexicon in `packages/i18n`, name filtering | M | T7.6-01 | M6 |
| T7.6-03 | Card-kind catalog (code) + templated fallback copy (ar/en) for every kind | M | T7.6-01 | M6 |
| T7.6-04 | Prompt `wrapped.yearly` v1 + `WrappedStory` schema + validation (eligible kinds, placeholders, lengths) | M | T7.6-03, T6.1-08 | M6 |
| T7.6-05 | Jobs `wrapped.aggregate` (Jan 1 00:30) + batch submit/fallback at 12:00 (ZDR-only if the pack has third-party titles, D-027) + `wrapped_ready` notification; "so far" preview | M | T7.6-01, T6.4-03, T6.4-18 | M6 |
| T7.6-06 | Story player (`apps/mobile`): segments, auto-advance, hold-to-pause, RTL swipe, reduced motion, list view | L | T7.6-04 | M6 |
| T7.6-07 | Narration per card via `tts.speak` with caching | S | T7.6-06, F3.3 | M6 |
| T7.6-08 | Redaction transformer + share settings (per-share toggles) | S | T7.6-03 | M6 |
| T7.6-09 | Mini Wrapped (5 cards, no LLM) and budget-capped path | S | T7.6-03, T0.8-92 | M6 |
| T7.6-10 | End CTAs → yearly-goal flow (F7.1) and future letter (+1y preset, F7.5); archive list; export inclusion | S | T7.6-06, T7.5-04, F0.10 | M6 |
| T7.6-11 | Spike: client-side card → PNG capture on Expo native, Expo web and Tauri (library choice, Arabic shaping fidelity with bundled IBM Plex Sans Arabic, D-060; no server rendering, D-049) (verify) | S | — | M6 |
| T7.6-12 | Share-card export per platform: OS share sheet (iOS/Android), web download, Tauri save dialog; no upload path exists (D-049) | M | T7.6-11, T7.6-08 | M6 |
| T7.6-13 | Staging-only "generate for range" debug action + synthetic-year seed generator in `packages/testing` | M | T7.6-05 | M6 |
| T7.6-14 | i18n ar/en, RTL snapshots, a11y | S | T7.6-06, F0.3 | M6 |
| T7.6-15 | Unit + integration tests (pack, words, eligibility, redaction, fallback, idempotency) | M | T7.6-05, T7.6-08 | M6 |
| T7.6-16 | E2E: playback, narration, share export with redaction (web + mobile + Tauri) | M | T7.6-12 | M6 |
| T7.6-17 | Eval: `wrapped.yearly` set (≥ 6 synthetic years) + rubric + auto number check; 1 rep via Batch, PR smoke subset, full run before release / on model change, not in the same month as the `review.season` full run (D-029) | M | T7.6-04, T7.6-13, T2.3-91 | M6 |
| T7.6-18 | Docs: help "Dawwen Wrapped" (ar/en) incl. what is shared; dev doc on card catalog and placeholders | S | T7.6-06 | M6 |
| T7.6-19 | Off-app `wrapped_ready` notice through T6.4-17 (D-048, link-only per D-103): email / WhatsApp-to-self with the deep link only, never images or card text; payload-shape unit test asserts no text, image or audio in any adapter payload | S | T7.6-05, T6.4-17 | M6 |
| T7.6-20 | Native iPad / Android-tablet player layout (card + side list) and share-card export check on tablets, with tablet E2E/screenshot tests (D-100, AC 10) | S | T7.6-06, T7.6-12 | M6 |

---

## Epic open questions

All E7 questions were answered by the owner on 2026-12-18; none are open.

| Former ID | Decision | Applied in |
|---|---|---|
| O-E7-01 (Ramadan timing) | **D-040**: Ramadan lite ships in whichever milestone is live before Ramadan 1449 (28 Jan 2028, SPIKE-09); full mode M6 | F7.2 "Ramadan lite", Milestone (readiness review 2027-11-15), AC 4/10–12, T7.2-01/02/03/04/05/07/21–26 |
| O-E7-02 (religious features) | **D-038**: one onboarding choice, on for the owner, editable per feature (`religious_prefs.features`) | Header, F7.2, F7.3, F7.6; E6 F6.2/F6.4 |
| O-E7-03 (future-letter audio) | **D-046**: kept until delivery + 1 year unless pinned | F7.5 Behavior 8, AC 5, T7.5-01, T7.5-07 |
| O-E7-04 (sharing Wrapped) | **D-049**: images rendered on device, shared via the OS share sheet; nothing through Dawwen's servers | F7.6 Behavior 6, AC 8, T7.6-11/12 |
| O-E6-02, O-E6-03 (used here) | **D-041** holiday list; **D-048** email/WhatsApp-to-self opt-in, link-only per **D-103** | F7.2, T7.2-21; F7.5, F7.6 |
| D-097, D-099, D-100, D-101, D-102, D-103, D-104, D-105 (round 3, used here) | All 7 days workdays (09:00–21:00 default); rituals not gated by the nudge window; native tablet layouts; optional `address_gender`; sensitive facts excluded from AI unless per-fact opt-in; off-app delivery link-only; no trust button; TTS in-envelope voice | Header, F7.1 pace/AC, F7.2, F7.3, F7.4, F7.5 Behavior 7, F7.6 Behavior 5 and 9, T7.1-18, T7.2-27, T7.3-22, T7.4-15, T7.5-14, T7.6-20 |
| D-075, D-077, D-078, D-079, D-088, D-090 (round 2, used here) | Hold = push-to-talk (letters recorded hands-free from the capture menu); push budget with ritual reservation; all-device reminders with cross-device clearing; nudge window 09:00–22:00; WhatsApp opt-out applies tenant-wide; sensitive facts only by explicit owner act | Header (Notifications), F7.3 Behavior 12 + AC 10, F7.5 Behavior 1 and 7, F7.6 Behavior 3, T7.3-07 |
