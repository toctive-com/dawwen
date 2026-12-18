# E7 Long term

**Epic overview.** E7 answers "why am I doing this?" (principle 4) and "am I getting anywhere?". The Goal Tree links
every task to a chain vision → yearly → season → monthly → weekly; 12-week seasons give the year a rhythm, with a
first-class Ramadan mode that reshapes hours, anchors and capacity; goals break down into milestones and habits that
are tracked with Egyptian realities in mind (prayer anchors, late nights, Ramadan). Detectors catch tasks that ladder
up to nothing and goals that get no attention. Two reflective features close the loop: a sealed voice letter to your
future self and a yearly "Dawwen Wrapped".

Cross-cutting rules for every feature in this epic:

- **Periods and days** use `core/time/period.ts` (T6.1-02): user zone (`user_settings.timezone`, default
  `Africa/Cairo`), `time_prefs.week_start`, `time_prefs.day_rollover`, `time_prefs.weekend_days` (02-architecture
  §2.14.2), and days off from `calendar_overrides` (02 §2.2 register; behavior in F7.2).
- **Settings live in typed groups.** Every `user_settings` field this epic reads or proposes is either a 02 §2.2
  scalar or a field of a 02 §2.14.2 group (zod schema in `core/settings/<group>.ts`, written only via
  `settings.update {group, patch}`); never a new column. Scalars used here: `timezone`, `location_lat`, `location_lng`, `religious_features_enabled` (master
  switch). Group fields: `time_prefs.{week_start, day_rollover, weekend_days, work_hours, prayer_method}`,
  `planning_prefs.{brief_time, close_day_time, energy_profile}`, `religious_prefs.{ramadan_mode, ramadan_profile,
  prayer_buffer_min}`. A new field is added to the group's zod schema (`v` bump, upgrade-on-read) through 02
  §2.14.3/§2.14.4, not by a migration.
- **Hijri dates** come from `Intl.DateTimeFormat` `islamic-umalqura` (Hermes support: SPIKE-09 (verify)); any Hijri
  event that drives behavior (Ramadan, Eid) is **computed, then confirmed by the user** because the official Egyptian
  sighting may differ by a day (02-architecture §2.7).
- **Numbers never come from the LLM**: generative outputs reference metric keys rendered by code (T6.1-08).
- **Religious features are opt-in, private by default** and never appear in shared images unless explicitly toggled
  (O-E7-02).
- **ar/en + RTL** in `apps/mobile` for iOS, Android, web and desktop (Tauri); trees indent from the right in `ar`,
  progress bars fill right-to-left, swipe directions mirror.
- **Multi-business.** Goals and habits are per workspace or portfolio-wide (`workspace_id` NULL).

### Proposed data-model additions (for the 02-architecture owner)

| Table | Change | Used by |
|---|---|---|
| `calendar_overrides` (new, synced) | id, tenant_id, user_id NULL (NULL = tenant-wide), workspace_id NULL, kind (`ramadan`/`eid_fitr`/`eid_adha`/`public_holiday`/`company_day_off`/`personal_day_off`), name, name_alt, start_date, end_date, hijri_year NULL, source (`computed`/`curated`/`user`), confirmed_at NULL, created_by, timestamps, deleted_at | F7.2, F6.2, F2.4 ("بعد العيد"), F7.5 presets |
| `user_settings.religious_prefs` (group, **merged** in 02 §2.14.2; no column) | `ramadan_profile` object: `work_hours`, `energy_profile`, `brief_time`, `close_day_time`, `capacity_factor` default 0.75, `iftar_quiet {before_min: 45, after_min: 60}`, `taraweeh {enabled, duration_min}`, `suhoor_offset_min` default 60 (matches F2.4 "السحور" = Fajr − 60), `last_ten_capacity_factor` (default off), `per_workspace {workspace_id: work_hours}`. `ramadan_mode` is already a `religious_prefs` field. The master switch `religious_features_enabled` is an accepted scalar column (02 §2.2, created by T0.4-02), not an E7 addition. | F7.2, F7.3, F7.6 |
| `goals` | `is_maintenance bool DEFAULT false` (one per workspace: "تشغيل / Operations"); `metric.kind` adds `tasks` (done/total linked items) and `metric.source` (`manual`/`habit`/`children`) inside the existing jsonb; `achieved_at`, `dropped_reason` | F7.1, F7.4 |
| `habits` | `kind` (`check`/`count`/`minutes`), `unit` text NULL, `anchor_offset_min int DEFAULT 0`, `ramadan_behavior` (`normal`/`pause`/`only`), `grace_per_week smallint DEFAULT 1`, `status` (`active`/`paused`/`archived`), `sort_key`, `deleted_at` | F7.3 |
| `habit_logs` | `deleted_at` (undo of an append-only log = soft delete), `source` (`app`/`notification`/`widget`/`watch`/`voice`/`whatsapp`) | F7.3 |
| `seasons` | CHECK `end_date = start_date + 83` (12 weeks); `status` (`planned`/`active`/`closed`); `review_id` NULL | F7.2 |
| `reviews.kind` | add `season_kickoff`, `season_close` | F7.2 |
| `captures.source` | add `future_letter`; pipeline routes it to normalize-only (no STT/extract until delivery) | F7.5 |
| `nudge_rules.kind` | add `habit_checkin`, `season_review`, `ramadan_confirm`, `future_letter_delivery`, `wrapped_ready` (`starving_goal`, `orphan_tasks` already exist) | F7.2–F7.6 |

**Conflict to resolve (engineering, not an owner decision).** 02-architecture §2.7 constrains `seasons` to 12 weeks
yet also says "Ramadan dates computed … then user-confirmed" on `seasons`, and E2 F2.4 (T2.4-05) reads confirmed
Ramadan dates from `seasons` rows of kind `ramadan`. A ~30-day Ramadan cannot be a 12-week season row. This epic
proposes `calendar_overrides` as the single source of confirmed Hijri events and days off; `seasons.kind='ramadan'`
then only means "a 12-week season themed around Ramadan". T7.2-07 moves F2.4's lookup accordingly. The 02 and E2
owners should adopt or counter-propose.

### Proposed AI task keys (for the 03-ai owner)

| Key | Purpose | Suggested class / chain | Used by |
|---|---|---|---|
| `review.season` | Season kickoff and close conversation over a 12-week pack | L0 per turn · $$$; same chain as `review.weekly` until evaluated | F7.2 |
| `goal.match` | Suggest the best goal for an orphan task when embedding similarity is ambiguous | L2 · $; same chain as `nudge.compose` | F7.4 |

Until 03-ai adopts them, F7.2 uses `review.weekly` and F7.4 uses embeddings only (no LLM) — both are workable
fallbacks, not blockers.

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
| `review.season` (simulated kickoff/close) | ≥ 10 seeded seasons | M6 | **T7.2-19** (T7.2-15 is only the registry proposal; 03 §6.2 lists T7.2-15 as owner, should be T7.2-19) | ≈ $25–55 uncached (≈ 6 turns × ≤ $0.30); with prefix caching and 1 rep, excluded from nightly, ≈ $5–10 | listed; fix owner |
| `wrapped.yearly` | ≥ 6 synthetic years | M6 | T7.6-17 | ≈ $36 at the $2.00/call cap, ≈ $18 via Batch; recommend 1 rep and monthly-only (not nightly) | **add** |

F6.4 `letter.monthly` (≥ 12 months, T6.4-15, M6) is requested in the E6 epic header.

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
   on track (gap ≤ 0.15), at risk (≤ 0.30), off track (> 0.30). Vision has no pace.
5. **Why chain.** Item detail, plan entries and the morning brief show the breadcrumb item → project → goal → … →
   vision (truncated to 3 levels on phone with "…" expandable). Agent answers "ليه بعمل ده؟" via `goals.tree`.
6. **Views.** (a) Tree outline (collapsible, per workspace or portfolio, filter by level/status/season); (b) "This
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

**Data.** `goals` (all columns + proposed `is_maintenance`, `achieved_at`, `dropped_reason`, metric kinds), `seasons`,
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
1. Given a yearly goal and a monthly child in the same workspace, then creating a season goal as a child of the
   monthly goal fails with `E_GOAL_LEVEL_ORDER` offline and online (same validator).
2. Given a task linked through its project to a season goal, then the task detail shows a breadcrumb up to the vision.
3. Given a `tasks` metric with 3 done and 5 open linked items, then progress = 0.375 on device and on server.
4. Given 50 % of workdays elapsed and progress 0.15, then the chip shows "off track" (gap 0.35).
5. Given "اربط دي بهدف الفرع الجديد" in the agent with one matching goal, then the item's `goal_id` is set as a `write`
   action with undo; with two plausible goals, the agent asks which.
6. Given a drop of a goal with 3 children and "keep children", then children are re-parented to the grandparent in
   one action group, and undo restores the original structure.
7. Tree, board and detail are usable with VoiceOver/TalkBack and keyboard (web/desktop), in ar (RTL) and en.

**Tests.**
- Unit: level/period/workspace invariants; progress for each metric kind; pace with weekends/holidays; breadcrumb
  builder; maintenance goal creation on workspace create.
- Integration: sync applier enforces invariants; nightly recompute converges with client values; `goals.*` tools with
  risk levels and undo; cross-tenant fuzz on goal ids.
- E2E: web drag re-parent, mobile picker re-parent, create by voice (fixture), breadcrumb on task detail; RTL
  snapshots of tree and board; Tauri smoke.
- Eval: agent tool suite ≥ 20 goal cases (create, link, ambiguity → question, bulk confirm, Franco/code-switch).

**Dependencies.** F4.1, F4.2, F2.3, F3.1, F3.2, F3.4, F7.2 (seasons), F0.3, F0.5.

**Milestone.** M3.

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T7.1-01 | Migration: `goals.is_maintenance`, `achieved_at`, `dropped_reason`; metric jsonb zod (kinds `number`/`boolean`/`milestones`/`tasks`, `source`); level-order CHECK | S | F0.5 | M3 |
| T7.1-02 | `core/goals/invariants.ts` (level, period containment, workspace match) + error codes; sync applier hook | M | T7.1-01, T6.1-02 | M3 |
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
   spiritual goals if enabled). Ramadan *mode* (below) works with or without a Ramadan season.

*Ramadan mode*
6. **Dates.** For the current and next Hijri year, `calendar_overrides` rows of kind `ramadan` (1 Ramadan → last day),
   `eid_fitr` (default 3 days, editable), `eid_adha` (default 4 days, editable) are computed (`source='computed'`).
   30 days before Ramadan a `ramadan_confirm` nudge asks to confirm; on the evening of 29 Sha'ban (computed) a second
   prompt offers "رمضان بكرة؟ / بعد بكرة؟" to shift by ±1 day. Official public-holiday lengths in Egypt are set by
   decree each year (verify yearly; O-E6-02). No web scraping of sighting announcements.
7. **Activation.** `religious_prefs.ramadan_mode` (effective only when `religious_features_enabled`, 02 §2.2):
   `auto` (active on confirmed Ramadan days; unconfirmed computed dates also activate, with a banner "dates not
   confirmed"), `on`, `off`.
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
   - If religious features are enabled (O-E7-02): Ramadan habit templates in F7.3 (e.g. Quran khatma: 604 pages / 30
     days ≈ 20 pages/day; taraweeh; daily sadaqa).
9. **Eid.** Eid days are days off (capacity 0, no nudges except explicit reminders); the first workday after Eid gets
   a "back to work" brief.
10. **End of Ramadan.** A short Ramadan recap is added to the next weekly review (and to the season close if it is a
    Ramadan season): hours by workspace vs non-Ramadan average, goals touched, habit adherence (if enabled).
11. **Offline.** Dates, anchors and profile are local (computed in `core`); confirmation prompts are local
    notifications as a fallback.

**Data.** `seasons` (proposed CHECK/status/review_id), `goals` (`level='season'`, `season_id`), `capacity_budgets`
(`period_kind='season'`), `reviews` (`season_kickoff`, `season_close`), `calendar_overrides` (new), `user_settings`
(scalars `religious_features_enabled`, `location_lat/lng`, `timezone`; `religious_prefs.ramadan_mode`,
`religious_prefs.ramadan_profile`, `religious_prefs.prayer_buffer_min`; `time_prefs.prayer_method`, `time_prefs.work_hours`;
`planning_prefs.brief_time`/`close_day_time`/`energy_profile` as the non-Ramadan baseline),
`plans`/`plan_entries` (anchors), `nudge_rules`, `scheduled_runs`, `notifications`.

**AI.**
- Season kickoff/close conversations: proposed `review.season` (fallback `review.weekly`) with a `SeasonPack`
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
- Hermes lacks `islamic-umalqura` (SPIKE-09): fallback library computes the same dates; parity test.
- Season edited after kickoff (start moved): goals' periods move; budgets re-prorated; warn if goals fall outside.
- No location set: default Cairo (30.0444, 31.2357) with a banner prompting to set location.
- Non-Muslim users / owner disables: `ramadan_mode='off'` removes all Ramadan effects; Eid as public holiday remains a
  day off only if confirmed in `calendar_overrides`.

**Acceptance criteria.**
1. Given a season starting on a Saturday, then `end_date` = start + 83 days and the DB rejects any other length.
2. Given kickoff commit with 2 goals per workspace and budgets, then one action group exists and undo removes all.
3. Given computed Ramadan 1 at date D, then a `ramadan_confirm` notification is created at D − 30 at the brief time,
   and a ±1-day prompt on the computed 29 Sha'ban evening.
4. Given Ramadan mode active and Maghrib at 17:40, then no daily-plan slot and no nudge falls in 16:55–18:40, and an
   explicit user reminder at 18:00 still fires.
5. Given capacity factor 0.75 and a normal 37.5 h week fully inside Ramadan, then available hours = 28.1 h (rounded
   to 0.1 h in UI, exact in data).
6. Given "قابلني بعد التراويح" on a Ramadan day with Isha at 19:00 and taraweeh duration 90 min, then the resolved
   time is 20:30 local the same day.
7. Given "بعد العيد" said during Ramadan with Eid al-Fitr confirmed for 3 days, then the resolved date is the day after
   the third Eid day.
8. Given the restaurant's Ramadan hours 17:00–02:00, then its plan slots fall inside that window and cross midnight
   correctly with the day boundary.
9. Ramadan countdown and all Ramadan settings screens are correct in ar/en and RTL; with `ramadan_mode='off'` no
   Ramadan UI is visible.

**Tests.**
- Unit: season length/alignment; Hijri→Gregorian Ramadan/Eid computation (≥ 10 years table; parity between `Intl` and
  fallback); anchor windows; quiet windows; capacity factor; resolver phrases (≥ 30 Ramadan cases) incl. Franco
  ("ba3d el fetar") and code-switch ("after iftar").
- Integration: date shift ±1 propagates to `calendar_overrides`, `scheduled_runs`, draft plans; kickoff/close jobs
  and commit/undo; notification suppression in windows.
- E2E: web + mobile Ramadan setup flow, confirm prompt, Today countdown, kickoff conversation with fake AI; RTL
  snapshots; Tauri smoke.
- Eval: `review.season` (or `review.weekly` fallback) set ≥ 10 seeded seasons (no-invented-numbers, tool-call
  correctness at commit); `plan.daily` eval fixtures for Ramadan days (no slots in quiet windows, checked in code).

**Dependencies.** F7.1, F7.3, F6.1, F6.2, F5.1, F5.2, F5.3, F5.5, F5.6, F2.4, F3.7, F1.4 (widget), F0.3.

**Milestone.** M6. Season CRUD and the `calendar_overrides` table/days-off resolver land in M3 (T7.2-01, T7.2-02,
T7.2-12) because F7.1 season goals and F6.2 capacity need them; O-E7-01 asks whether a Ramadan-mode subset ships
earlier.

**Open questions.** O-E7-01 (Ramadan timing vs M6), O-E7-02 (religious features), O-E6-02 (holiday source).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T7.2-01 | Migration: `calendar_overrides` table (RLS, sync stream), `seasons` CHECK/status/review_id, `reviews.kind` values. Settings: **extend the `religious_prefs` zod schema** (`core/settings/religious_prefs.ts`) with the full `ramadan_profile` field set, defaults and validation (`v` bump + upgrade-on-read if the M0 shape from T0.5-16 differs); no `user_settings` column migration (master switch already exists from T0.4-02) | M | F0.5, T0.4-02, T0.5-16 | M3 |
| T7.2-02 | `core/calendar/daysOff.ts`: workdays/days-off resolver over `weekend_days` + `calendar_overrides` (used by F6.2 capacity) | S | T7.2-01, T6.1-02 | M3 |
| T7.2-03 | `core/calendar/hijri.ts`: Ramadan/Eid computation for N years via `Intl` `islamic-umalqura` + fallback library; parity tests (SPIKE-09 result) | M | T7.2-01 | M6 |
| T7.2-04 | Worker job `calendar.hijri.seed`: create/refresh `computed` rows for current + next Hijri year; ±1-day shift command propagating to `scheduled_runs` and draft plans | M | T7.2-03 | M6 |
| T7.2-05 | `ramadan_confirm` nudges (D − 30, 29 Sha'ban evening) + local-notification fallback | S | T7.2-04, F3.7 | M6 |
| T7.2-06 | `core/ramadan/profile.ts`: activation rules, effective work hours/energy/brief/close times, per-workspace hours, anchors (suhoor/iftar/taraweeh), quiet windows, capacity factor | M | T7.2-03, F5.6 | M6 |
| T7.2-07 | F2.4 resolver alignment: read confirmed Ramadan/Eid dates from `calendar_overrides` instead of `seasons` rows, offsets from `religious_prefs.ramadan_profile`; extend T2.4-03/T2.4-05 tables to ≥ 30 Ramadan cases (Franco + code-switch) | M | T7.2-06, T2.4-03, T2.4-05 | M6 |
| T7.2-08 | Integrations: `plan.daily` input + code validator for quiet windows; notify delivery policy windows; F6.2 capacity factor | M | T7.2-06, F5.1 | M6 |
| T7.2-09 | Ramadan setup screen (guided profile with labelled suggestions, per-workspace hours) + settings | M | T7.2-06 | M6 |
| T7.2-10 | Today iftar/suhoor countdown + Ramadan accent; Eid "back to work" brief hook | S | T7.2-06, F5.2 | M6 |
| T7.2-11 | Ramadan countdown widget variants (iOS, Android) | S | T7.2-10, F1.4 | M6 |
| T7.2-12 | Season planner: create/edit seasons, suggested calendar with buffer weeks, "Week n of 12" indicator (needed by season goals in F7.1) | M | T7.2-01, T7.1-03 | M3 |
| T7.2-13 | `SeasonPack` builder + `review.season` prompt/schema (fallback to `review.weekly` key) + kickoff/close conversations reusing F6.1 UI | L | T7.2-12, T6.1-11, T6.1-08 | M6 |
| T7.2-14 | `season_review` scheduling, mid-season check in week-6 weekly review, Ramadan recap in next weekly review | S | T7.2-13, T6.1-05 | M6 |
| T7.2-15 | Proposal to 03-ai: register `review.season`; eval tasks file | S | T7.2-13 | M6 |
| T7.2-16 | i18n ar/en (Hijri month names, Ramadan strings, season strings), RTL snapshots | S | T7.2-09, T7.2-12, F0.3 | M6 |
| T7.2-17 | Unit + integration tests (Hijri parity, shift propagation, windows, kickoff/close commit/undo) | M | T7.2-04, T7.2-08, T7.2-13 | M6 |
| T7.2-18 | E2E: Ramadan setup + confirm + countdown; season kickoff with fake AI (web, mobile); Tauri smoke | M | T7.2-10, T7.2-13 | M6 |
| T7.2-19 | Eval: season conversation set (≥ 10) and Ramadan `plan.daily` fixtures | M | T7.2-13, T2.3-91 | M6 |
| T7.2-20 | Docs: help "Seasons" and "Ramadan mode" (ar/en); dev doc on Hijri computation and confirmation flow | S | T7.2-09, T7.2-12 | M6 |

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
   business habits on weekend days unless the workspace is Personal; Ramadan behavior set for habits crossing
   Ramadan.

*Habit tracking*
5. **Habit fields**: title, `kind` (`check`/`count`/`minutes`), `unit` ("صفحة"), `schedule_rrule` (daily, weekdays,
   `BYDAY=SU,TU,TH`, n-per-week via `target_per_period` + weekly freq), `anchor` (`fajr`/`dhuhr`/`asr`/`maghrib`/
   `isha`/time) with `anchor_offset_min`, `goal_id`, `workspace_id` (NULL = personal/portfolio), `ramadan_behavior`,
   `grace_per_week`.
6. **Daily surface**: due habits appear in the daily plan (F5.1) as `plan_entries.habit_id` near their anchor and in a
   "Habits" strip on Today; tap to log (count/minutes open a quick number pad, defaulting to the target).
7. **Check-in channels**: app; notification action at anchor + offset (`reminders.rule='prayer_anchor'`, `channel`
   push; actions "تم" / "بعدين" / "مش النهارده"); widgets and watch (M5); voice via the agent (`habits.log`) and the
   capture pipeline once `ExtractResult` supports `habit_log` (proposed, T7.3-14); WhatsApp to the agent (F9.6).
8. **Logs** are append-only `habit_logs` (`date` = the user's day per `day_rollover`, default Fajr; "صليت الفجر" right after Fajr logs
   today; "قريت ١٠ صفحات" at 01:30 logs yesterday). Undo = soft delete. Multiple logs per day sum for count/minutes.
9. **Streaks** (`core/habits/streak.ts`): consecutive scheduled periods met; a scheduled day counts as met if logged
   value ≥ target. Grace: up to `grace_per_week` misses per week don't break the streak ("never miss twice": two
   consecutive scheduled misses always break). Days off (`calendar_overrides`) and paused ranges are skipped, not
   missed. Ramadan: `pause` habits skip Ramadan days; `only` habits exist only in Ramadan.
10. **Goal link**: a goal with `metric.source='habit'` takes progress from the habit's log sum vs target (e.g. 604
    pages for khatma); otherwise habit adherence is shown on the goal detail.
11. **Habit screen**: list (sorted by anchor), detail with a calendar heatmap (Hijri overlay optional), adherence %
    (30/90 days), current and best streak. Heatmap mirrors in RTL.
12. **Religious habits** (prayer on time, Quran, adhkar, sadaqa) are available as templates only when
    `religious_features_enabled` (O-E7-02), and their logs are excluded from Wrapped share cards by default.
13. **Offline**: logging and streaks fully offline.

**Data.** `goals`, `habits` (+ proposed columns), `habit_logs` (+ `deleted_at`, `source`), `items`, `reminders`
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
  `habits.pause`. Matching "مشيت نص ساعة" to the walking habit uses `entity_aliases` (entity_type proposal `habit`)
  then the agent asks if ambiguous.
- Proposed `ExtractResult.habit_logs[]` extension for the capture pipeline (03-ai owner).

**Edge cases.**
- Habit created mid-week with weekly target 3: first week prorated.
- Logging for a past day ("امبارح مشيت") allowed up to 7 days back; older needs the habit detail screen.
- Duplicate check-in from notification and widget: both rows kept for `count/minutes` (sum) — for `check`, a second
  log the same day is ignored by streak math and shown once.
- Anchor at Fajr while traveling across zones: anchor recomputed for the current location setting.
- RRULE with BYDAY on a weekend day for a business habit: allowed after warning.
- Breakdown proposes a milestone that duplicates an existing child: flagged "similar to existing" with merge option.
- Goal dropped: linked habits prompt "pause habits too?".

**Acceptance criteria.**
1. Given a yearly goal with period Jan–Dec and a season, when breakdown runs, then all proposed milestones lie within
   the period (code-validated) and nothing is written before the user confirms.
2. (M3, v1) Given "accept selected" with 3 milestones and 2 tasks, then exactly one action group creates them, undo
   removes all five, and no `habits` row is written. (M6, v2) Given 3 milestones, 1 habit and 2 tasks, then one
   action group creates all six and undo removes all six.
3. Given a habit anchored to Fajr + 10 min, then the reminder fires 10 min after the computed Fajr each scheduled day
   and its "تم" action creates a `habit_logs` row with `source='notification'` without opening the app.
4. Given a daily habit with `grace_per_week=1`: logs Sun ✓ Mon ✗ Tue ✓ Wed ✓ keep the streak; Sun ✓ Mon ✗ Tue ✗
   break it on Tue (two consecutive misses); Sun ✓ Mon ✗ Tue ✓ Wed ✗ (same week) break it on Wed (grace used up).
5. Given `day_rollover='fajr'` and Fajr at 05:05, then a log at 01:30 on Tuesday is dated Monday.
6. Given a `pause` habit, then Ramadan days are neither scheduled nor counted as misses.
7. Given "قريت ٢٠ صفحة" to the agent with one Quran habit, then a `count` log of 20 is written (with religious features
   enabled); with the feature disabled, no religious template is offered and the phrase is handled as a normal note.
8. Habit list, number pad and heatmap work with screen readers in ar/en and mirror in RTL.

**Tests.**
- Unit: breakdown validator v1 (periods, levels, task load cap) and v2 (+ RRULE, habit load, weekend/Ramadan); a v1
  output containing a `habits` key fails strict parsing; streak math (grace, days off, pause,
  only, day boundary, DST), proration, check duplicates.
- Integration: breakdown commit/undo as one group; notification action → log via API without app open; reminder
  scheduling from anchors; agent `habits.*` tools.
- E2E: web + mobile breakdown preview edit/accept; habit log from Today, notification action (mobile), voice fixture;
  widget + watch logging (M5); RTL snapshots.
- Eval (M3, T7.3-18a, required for the v1 DoD per 06 §3): `goal.breakdown` v1 set ≥ 15 goals across workspaces
  (validator pass rate, load-cap compliance, LLM-judge for usefulness and Egyptian phrasing) + committed baseline.
- Eval (M6, T7.3-18b): `goal.breakdown` v2 cases (habit rules) and agent cases for habit logging (≥ 15 incl. Franco
  "mashet nos sa3a").

**Dependencies.** F7.1, F7.2, F5.1, F5.6, F4.3, F3.2, F3.7, F6.2, F6.3, F1.4, F1.5, F9.6, F2.3.

**Milestone.** M3 for breakdown to milestones and first tasks only (`GoalBreakdown` v1, no habit writes); M6 for the
habits engine, habit tracking and habit proposals in breakdown (v2, T7.3-20); feature complete in M6.

**Open questions.** O-E7-02 (religious features).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T7.3-01 | `GoalBreakdown` v1 zod schema (milestones + first tasks, no `habits`) + context builder (`core` types, server builder) | S | T7.1-03 | M3 |
| T7.3-02 | Prompt `goal.breakdown` v1 + code validator (periods, levels, task load cap) | M | T7.3-01, T0.9-92 | M3 |
| T7.3-03 | Breakdown preview UI for milestones and tasks: editable rows, per-row regenerate, accept all/selected; commit (`goals` + `items` only) as one action group; row component generic so T7.3-20 adds habit rows | L | T7.3-02, T7.1-04 | M3 |
| T7.3-04 | Agent tool `goals.breakdown` (bulk risk, diff preview) | S | T7.3-02, F3.2 | M3 |
| T7.3-05 | Migration: proposed `habits` and `habit_logs` columns; `entity_aliases.entity_type` adds `habit` | S | F0.5 | M6 |
| T7.3-06 | `core/habits`: schedule evaluation (RRULE in zone, anchors), logging commands, day-boundary dating, streak + grace + adherence | M | T7.3-05, T6.1-02, F5.6 | M6 |
| T7.3-07 | Habit reminders via `reminders.rule='prayer_anchor'` + notification actions (log without opening app) | M | T7.3-06, F4.3 | M6 |
| T7.3-08 | Habits list, Today strip, quick number pad, detail with RTL heatmap and Hijri overlay | L | T7.3-06 | M6 |
| T7.3-09 | Daily plan integration: habits as `plan_entries.habit_id` near anchors | S | T7.3-06, F5.1 | M6 |
| T7.3-10 | Agent tools `habits.list/create/log/pause` + alias matching | S | T7.3-06, F3.2 | M6 |
| T7.3-11 | Goal metric `source='habit'` progress + goal detail adherence | S | T7.3-06, T7.1-03 | M6 |
| T7.3-12 | Habit templates (general + religious behind `religious_features_enabled`), Ramadan behaviors | S | T7.3-06, T7.2-06 | M6 |
| T7.3-13 | Widgets (iOS/Android) and watch (Apple Watch/Wear OS) habit check-in | M | T7.3-08, F1.4, F1.5 | M6 |
| T7.3-14 | Proposal to 03-ai: `ExtractResult.habit_logs[]` + eval cases; pipeline filing to `habit_logs` once accepted | S | F2.3 | M6 |
| T7.3-15 | i18n ar/en (units, plurals, streak copy), RTL snapshots, a11y | S | T7.3-08, F0.3 | M6 |
| T7.3-16 | Unit + integration tests (validator, streaks, notification action path, commit/undo); M3 part: v1 validator + commit/undo with no habit writes lands with T7.3-03 | M | T7.3-03, T7.3-07 | M6 |
| T7.3-17 | E2E: breakdown flow (M3); habit logging via Today, notification, voice; widget/watch smoke | M | T7.3-03, T7.3-13 | M6 |
| ~~T7.3-18~~ | ~~Eval: `goal.breakdown` set (≥ 15) + habit-logging agent cases~~ Retired (cycle 2): split into T7.3-18a (M3, v1 set + baseline) and T7.3-18b (M6) so v1 meets 06 §3 DoD | — | — | — |
| T7.3-18a | Eval (M3): `goal.breakdown` v1 set (≥ 15 goals across workspaces; validator pass rate, load-cap compliance, judge rubric) + committed baseline + recorded fake fixtures; registered in 03-ai §6.2 | M | T7.3-02, T2.3-91 | M3 |
| T7.3-18b | Eval (M6): habit-logging agent cases (≥ 15, Franco/code-switch) + `goal.breakdown` v2 cases (≥ 15, habit rules) + baseline update for prompt v2 | M | T7.3-18a, T7.3-10, T7.3-20 | M6 |
| T7.3-19 | Docs: help "Breaking down goals" (M3) and "Habits" (ar/en); dev doc on streak rules | S | T7.3-03, T7.3-08 | M6 |
| T7.3-20 | Breakdown v2: `GoalBreakdown` v2 schema with `habits[]`, prompt `goal.breakdown` v2, validator habit rules (RRULE, habit load, weekend, Ramadan), habit preview rows, commit via `habits.create` in the same action group; eval set v2 in T7.3-18b | M | T7.3-03, T7.3-06, T7.3-12, T7.3-18a | M6 |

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
   and margin over top-2 ≥ 0.1; (b) else `goal.match` (proposed key) when available; (c) else no suggestion. One-tap
   "link", "تشغيل" (link to the workspace maintenance goal), "مش محتاجة" (archive/cancel), or "make it a goal".
4. **Orphan alert** (`nudge_rules.kind='orphan_tasks'`, max 1 per week): when a workspace has ratio > 40 % and ≥ 5
   orphans. Opens a batch-linking sheet (suggestions pre-selected; confirm as one action group, `bulk`).
5. **Starving goal** = active `yearly`/`season`/`monthly` goal (not maintenance, not paused, period started) with no
   *activity* in its window — no effective-linked item completed, no `time_entries` on linked items/projects, no
   `habit_logs` of linked habits — where window = 7 workdays (monthly), 14 workdays (season), 30 workdays (yearly);
   **or** `pace_gap` > 0.30 with ≥ 25 % of the period elapsed. Weekend days and days off don't count toward windows.
6. **Starving alert** (`nudge_rules.kind='starving_goal'`): ≤ 1 per day, ≤ 3 per week, never the same goal twice in
   7 days; respects quiet hours, prayer windows, Ramadan quiet windows, `nudge_level`. Content from `nudge.compose`
   with an explanation produced by `detect.conflicts` when another workspace absorbed the time ("المطعم أخد ٧٠٪ من
   وقتك الأسبوعين دول"). Actions: "حط حاجة بكرة" (agent picks the next open linked task or proposes a first task and
   schedules it tomorrow, `write` + undo), "أجّل الهدف" (adjust period, confirm), "وقّفه" (pause), "سيبني أسبوع"
   (snooze 7 days).
7. **Surfaces**: Today card "محتاج انتباه" (max 2 goals), goal tree badges, weekly review step 4, monthly letter
   patterns, portfolio view (F8.1).
8. **Offline**: orphan detection (2–4) is pure `core` logic and runs on device for badges/filters; starving detection
   runs on the server (needs time and history) and syncs as notifications.

**Data.** `items`, `projects`, `goals`, `habits`, `habit_logs`, `time_entries`, `embeddings` (goal + item vectors),
`nudge_rules`, `scheduled_runs`, `notifications`, `reviews`, `action_groups`/`action_log`, `calendar_overrides`.

**AI.**
- Deterministic detection; no model decides whether something is orphaned or starving.
- `embed.text` for goal/item similarity (goals become an embedded `entity_type`).
- `goal.match` (proposed, L2 $) only when similarity is ambiguous: input `{item {title, workspace}, candidates[≤5]
  {goal_id, title, why}}` → `{goal_id|null, confidence, reason}`; reason shown as explain-why.
- `nudge.compose` (03-ai) for alert text; `detect.conflicts` (03-ai) for the soft explanation of where the attention
  went. Numbers via placeholders (T6.1-08).

**Edge cases.**
- New goal created yesterday: not starving until its first window passes.
- Goal with only future-scheduled tasks: not starving if a linked task is scheduled within the next 3 workdays
  (shown as "scheduled", no alert).
- Many orphans after a big import or first week of use: orphan alerts suppressed for the first 14 days of a
  workspace; the weekly review handles them.
- Item linked to a dropped goal: counted as orphan, suggestion prefers the dropped goal's parent.
- All goals starving during Eid/vacation: days off don't count, so no alert.
- `nudge_level='off'`: no alerts; badges and review step still show findings.
- Embeddings not yet computed for a new goal: suggestions fall back to (b)/(c).

**Acceptance criteria.**
1. Given an open task with no goal created 4 days ago in a workspace without maintenance link, then it appears in the
   Orphans filter on device offline.
2. Given 6 orphans of 10 open tasks in a workspace older than 14 days, then one `orphan_tasks` notification is created
   that week and no second.
3. Given batch linking 6 orphans, then one action group sets all `goal_id`s and undo reverts them.
4. Given a season goal with no linked completions, time or habit logs for 14 workdays (Fri/Sat excluded), then one
   `starving_goal` notification is created; the same goal is not alerted again within 7 days.
5. Given "حط حاجة بكرة", then exactly one linked task gets `scheduled_for` = next workday and the change is undoable.
6. Given an Eid week marked as days off, then that week doesn't count toward starvation windows.
7. No alert text contains a number not present in the detector's metrics (auto-check).

**Tests.**
- Unit: orphan predicate; window computation over workdays/days off; pace rule; suppression rules; suggestion
  thresholding.
- Integration: `goals.health` job idempotency per user/day; rate limits across days; action buttons via API; embedding
  fallback chain; cross-tenant isolation.
- E2E: web + mobile Orphans filter, batch link sheet, starving card actions; notification deep link; RTL snapshots.
- Eval: suggestion accuracy on a seeded set (≥ 100 items × goals; top-1 accuracy and abstain correctness);
  `nudge.compose` rubric cases for starving alerts.

**Dependencies.** F7.1, F7.3, F6.5, F6.1, F3.5 (embeddings), F3.7, F4.5, F8.1, F8.2.

**Milestone.** M3.

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T7.4-01 | `core/goals/health.ts`: orphan predicate, starving windows (workdays/days off), pace rule, suppression | M | T7.1-03, T7.2-02 | M3 |
| T7.4-02 | Worker job `goals.health` per user (scheduled + on-demand for review prepare), read model `GET /v1/goals/health` | M | T7.4-01 | M3 |
| T7.4-03 | Goal embeddings (`entity_type='goal'`) + similarity suggester with thresholds/margin | M | T7.4-01, T3.5-90 | M3 |
| T7.4-04 | `goal.match` fallback (behind registry presence) + proposal to 03-ai; explain-why text | S | T7.4-03, T0.9-92 | M3 |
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
1. **Create**: entry points — Reviews → Letters → "جواب للمستقبل", season kickoff/close (F7.2), end of Wrapped
   (F7.6), agent ("عايز أسجل جواب لنفسي"). Voice (up to 10 min, same recorder as F1.1, crash-safe) or typed text.
2. **Delivery date** presets: end of current season, in 3 months, in 1 year, next Ramadan (1 Ramadan from
   `calendar_overrides`, computed if not yet confirmed and re-pinned on confirmation), next New Year (Jan 1), custom
   via date picker or Egyptian expression (F2.4: "بعد سنة من النهارده", "أول رمضان الجاي"). Min 7 days ahead, max 10
   years. Delivered at `brief_time` on that date (Ramadan profile if active).
3. **Storage (never lose it)**: audio goes through the offline capture upload path (02-architecture §3.5) as a
   `captures` row with `source='future_letter'` (proposed enum value) so it is persisted locally first and uploaded
   resumably; the pipeline only normalizes (no STT, no extraction, no embedding). A `reviews` row
   (`kind='future_letter'`, `deliver_at`, `audio_object_key`, `status='sealed'`, `content = {text?, goals_snapshot,
   created_context {season, workspaces}}`) holds the letter. The local file follows the 02-architecture §3.5 rule
   (deleted only after server processing — here: normalization — succeeded and 7 days passed).
4. **Sealed**: before delivery the letter shows only creation date, delivery date and duration. It is excluded from
   search (F3.5), agent tools and context, embeddings, monthly letters and Wrapped content. "Open early" exists behind
   a confirm ("متأكد؟ الجواب معمول عشان يتفتح يوم …"). Delete is always possible (undoable for 30 days via soft delete).
   Honest note in the UI: the letter is stored on our server and is not end-to-end encrypted (02-architecture §9.1).
5. **Delivery**: job `letter.future.deliver` at `deliver_at − 24 h` runs STT (`letter.future_self.transcribe`) so a
   transcript is ready; at `deliver_at` a `future_letter_delivery` notification ("جالك جواب من نفسك من ٣ شهور")
   opens a delivery screen: play original audio, transcript, and "then vs now" (goals snapshot vs current state:
   achieved/dropped/progress deltas, computed in code). Status → `delivered`; from then it is searchable.
6. **Reply**: "سجّل رد" creates a new future letter (chain via `content.reply_to`), or "اعملها هدف" opens goal creation.
7. **Off-app copy** (optional, O-E6-03): delivery email with a link, never the audio attached.
8. **Retention**: future-letter audio is exempt from automatic audio retention deletion until delivery + 1 year
   (or forever, per O-E7-03); account deletion and workspace deletion still delete it.
9. **Platforms**: record on iOS/Android/web/desktop; delivery screen on all. Watch: not supported.

**Data.** `captures` (`source='future_letter'`, proposed), `reviews` (`kind='future_letter'`, `deliver_at`,
`audio_object_key`, `status` `sealed`/`delivered`/`opened_early`/`deleted`, `content`), `transcripts` (created at
delivery − 24 h), `goals` (snapshot), `calendar_overrides`, `scheduled_runs`, `notifications`,
`retention_policies` (exemption rule).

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
1. Given a recorded letter with "in 1 year" while offline, then the audio is saved locally, a sealed letter is listed,
   and after reconnect the upload completes with `upload_state='stored'` and no transcript exists.
2. Given a sealed letter, then search, agent Q&A ("قلت إيه في الجواب؟"), and monthly letter inputs return nothing
   from it (integration test asserts exclusion at query level).
3. Given `deliver_at` tomorrow, then a transcript exists by delivery time and the notification fires at the brief
   time; opening shows audio, transcript and goals then-vs-now.
4. Given "open early" confirmed, then status is `opened_early` and the letter becomes searchable.
5. Given audio retention of 30 days (O-A04), then a sealed letter's audio is not deleted before delivery.
6. Recording and delivery screens are accessible and correct in ar/en RTL on all four client families.

**Tests.**
- Unit: preset date resolution (season end, next Ramadan, +1 year with Feb 29), min/max bounds, snapshot diff.
- Integration: pipeline routes `future_letter` to normalize-only; exclusion from search/embeddings/agent context;
  retention exemption; deliver job timing and STT failure path; re-pin on Ramadan confirmation.
- E2E: record offline → upload → sealed list; time-travel test clock → delivery screen (web + mobile); Tauri smoke.
- Eval: none (no LLM); STT quality covered by `stt.transcribe` eval.

**Dependencies.** F1.1, F1.2, F2.1, F2.4, F3.5, F3.7, F7.1, F7.2, F0.10, F0.6.

**Milestone.** M6.

**Open questions.** O-E7-03 (future-letter audio retention), O-E6-03 (off-app delivery).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T7.5-01 | Migration: `captures.source` adds `future_letter`; `reviews.status` values for letters; retention exemption rule | S | F0.5 | M6 |
| T7.5-02 | Pipeline routing: `future_letter` → normalize only; exclusion flags for search, embeddings, agent context, letters/Wrapped | M | T7.5-01, F2.1, F3.5 | M6 |
| T7.5-03 | `core/letters/future.ts`: presets (season end, next Ramadan, +1y, Jan 1, custom/F2.4), bounds, re-pin on Ramadan confirm, goals snapshot + then-vs-now diff | M | T7.2-04, T7.1-03 | M6 |
| T7.5-04 | Recorder flow (reuses F1.1 recorder) + typed option + preset picker; sealed list | M | T7.5-03, F1.1 | M6 |
| T7.5-05 | Worker job `letter.future.deliver` (STT at −24 h, notification at brief time), STT failure fallback | M | T7.5-02, T7.5-03 | M6 |
| T7.5-06 | Delivery screen: playback, transcript, then-vs-now, reply / make-goal actions | M | T7.5-05 | M6 |
| T7.5-07 | Open-early and delete flows with confirmations; honest privacy note | S | T7.5-04 | M6 |
| T7.5-08 | Offline delivery fallback: local notification on the device holding un-uploaded audio | S | T7.5-04, F1.2 | M6 |
| T7.5-09 | Optional email delivery link behind O-E6-03 | S | T7.5-05 | M6 |
| T7.5-10 | i18n ar/en, RTL snapshots, a11y | S | T7.5-06, F0.3 | M6 |
| T7.5-11 | Unit + integration tests (presets, exclusion, retention, delivery timing, re-pin) | M | T7.5-05 | M6 |
| T7.5-12 | E2E: offline record → upload → sealed → test-clock delivery (web + mobile); Tauri smoke | M | T7.5-06, T7.5-08 | M6 |
| T7.5-13 | Docs: help "Letter to your future self" (ar/en) incl. privacy statement | S | T7.5-06 | M6 |

---

## F7.6 Dawwen Wrapped (yearly recap)

**Goal.** Once a year, a short, fun, story-style recap of the owner's year across businesses — built from exact
numbers, narrated in Egyptian Arabic, optionally spoken, and shareable as privacy-safe image cards.

**User stories.**
- As the owner, on Jan 1 I swipe through my year: how many thoughts I captured, which business ate my time, my
  most-postponed task, my longest streak.
- As the owner, I laugh at "أكتر كلمة قلتها: «بكرة» — ٣١٢ مرة".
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
   (non-religious unless enabled); weekly reviews done; letters written; waiting-for closed and average days to close
   (F8.3); meetings recorded (F8.4); top 5 people by interaction count; Ramadan chapter (only if religious features
   enabled); top words/phrases from transcripts (Arabic-normalized, Egyptian stopword lexicon in `packages/i18n`,
   names excluded unless in people list and the people toggle is on).
4. **Narrative**: `wrapped.yearly` produces `WrappedStory = {cards[] {kind, title, body_template, metric_keys[],
   tone}, closing_letter_template, next_year_prompt}` with 8–14 cards from a fixed card-kind catalog (code decides
   which kinds are eligible from the pack; the model orders and words them). All numbers via placeholders.
5. **Player**: full-screen story cards with auto-advance (pause on hold), swipe direction mirrored in RTL, progress
   segments, workspace colors; reduced-motion and a static list view (accessibility); optional per-card narration via
   `tts.speak` (generated on first play, cached). Works on iOS, Android, web, desktop.
6. **Share**: per-card "share" renders a 1080×1920 PNG from the card view (client-side capture; RN library and Tauri
   path to verify, T7.6-11). **Redaction on by default**: business names → "شركة ١/٢", people → hidden, item titles →
   hidden, religious stats never included unless toggled per share. Native share sheet (iOS/Android), download (web),
   save dialog (desktop). Nothing is uploaded to a public server by Dawwen.
7. **End**: closing letter, then CTAs: "حط أهداف السنة الجديدة" (F7.1 yearly goals flow), "سجّل جواب لنفسك
   السنة الجاية" (F7.5 preset +1 year).
8. **Archive**: past Wrappeds under Reviews; stored in `reviews` (`kind='yearly_wrapped'`); included in export.
9. **Budget**: `wrapped.yearly` up to $2.00 per call (03-ai §5.5); at `capped`, mini Wrapped (no narrative) is shown
   with "full story when budget allows".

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
- Taint: titles from external-provenance items are in a delimited data block; no tools.

**Edge cases.**
- Year with a big data gap (app unused for months): cards adapt ("غبت عننا ٣ شهور").
- Workspace archived during the year: included in history; redaction numbering stable within a Wrapped.
- Top word is a profanity or a person's name: filtered by lexicon; names require the people toggle.
- User changed locale: Wrapped generated in current locale; "other language" re-render on demand.
- Dec 31 late-night activity after 00:00 but before the rollover: counts to Dec 31.
- Batch result arrives after fallback: discarded (idempotent per period).
- First production Wrapped happens only after a full year of use (Jan 2028 at the earliest for 2027 data): QA uses
  seeded synthetic years and an owner-only "generate for range" debug action in staging.

**Acceptance criteria.**
1. Given ≥ 60 active days, then on Jan 1 exactly one `yearly_wrapped` review exists with 8–14 cards, delivered by
   12:30 local.
2. Every number on every card equals its `WrappedPack.metrics` value (automated check).
3. Given default share settings, then the exported PNG contains no workspace names, people names, item titles or
   religious stats (verified by rendering test that inspects the card's text nodes before capture).
4. Given religious features disabled, then no Ramadan/religious card is eligible.
5. Given 30 active days, then a 5-card mini Wrapped is shown and no `wrapped.yearly` call is made.
6. Story player works with reduced motion and a screen-reader list view; swipe direction is mirrored in ar.
7. The last card's CTAs open the yearly-goal flow and the future-letter recorder with the +1 year preset.

**Tests.**
- Unit: `WrappedPack` builder over a synthetic year (5 workspaces, Ramadan, DST); top-words extraction with Arabic
  normalization and stopwords; eligibility rules; redaction transformer; templated fallback.
- Integration: aggregate + batch + fallback timing; idempotency; budget capped path; export inclusion.
- E2E: web + mobile story playback, narration (fake TTS), share-card export with redaction; Tauri save dialog; RTL.
- Eval: `wrapped.yearly` set ≥ 6 synthetic years (no invented numbers, card-kind validity, LLM-judge for fun +
  Egyptian naturalness), owner-rated.

**Dependencies.** F6.4, F6.5, F7.1, F7.2, F7.3, F7.5, F5.4, F8.3, F8.4, F3.3, F0.10, F0.8.

**Milestone.** M6.

**Open questions.** O-E7-04 (sharing outside the app), O-E7-02 (religious stats), O-E6-03 (off-app delivery).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T7.6-01 | `WrappedPack` schema + server SQL aggregates (all metrics in Behavior 3), eligibility rules | L | T6.4-01, T6.5-02, T7.1-03 | M6 |
| T7.6-02 | Top words/phrases: Arabic normalization, Egyptian stopword + profanity lexicon in `packages/i18n`, name filtering | M | T7.6-01 | M6 |
| T7.6-03 | Card-kind catalog (code) + templated fallback copy (ar/en) for every kind | M | T7.6-01 | M6 |
| T7.6-04 | Prompt `wrapped.yearly` v1 + `WrappedStory` schema + validation (eligible kinds, placeholders, lengths) | M | T7.6-03, T6.1-08 | M6 |
| T7.6-05 | Jobs `wrapped.aggregate` (Jan 1 00:30) + batch submit/fallback at 12:00 + `wrapped_ready` notification; "so far" preview | M | T7.6-01, T6.4-03 | M6 |
| T7.6-06 | Story player (`apps/mobile`): segments, auto-advance, hold-to-pause, RTL swipe, reduced motion, list view | L | T7.6-04 | M6 |
| T7.6-07 | Narration per card via `tts.speak` with caching | S | T7.6-06, F3.3 | M6 |
| T7.6-08 | Redaction transformer + share settings (per-share toggles) | S | T7.6-03 | M6 |
| T7.6-09 | Mini Wrapped (5 cards, no LLM) and budget-capped path | S | T7.6-03, T0.8-92 | M6 |
| T7.6-10 | End CTAs → yearly-goal flow (F7.1) and future letter (+1y preset, F7.5); archive list; export inclusion | S | T7.6-06, T7.5-04, F0.10 | M6 |
| T7.6-11 | Spike: client-side card → PNG capture on Expo native, Expo web and Tauri (library choice, Arabic shaping fidelity) (verify) | S | — | M6 |
| T7.6-12 | Share-card export per platform: native share sheet (iOS/Android), web download, Tauri save dialog | M | T7.6-11, T7.6-08 | M6 |
| T7.6-13 | Staging-only "generate for range" debug action + synthetic-year seed generator in `packages/testing` | M | T7.6-05 | M6 |
| T7.6-14 | i18n ar/en, RTL snapshots, a11y | S | T7.6-06, F0.3 | M6 |
| T7.6-15 | Unit + integration tests (pack, words, eligibility, redaction, fallback, idempotency) | M | T7.6-05, T7.6-08 | M6 |
| T7.6-16 | E2E: playback, narration, share export with redaction (web + mobile + Tauri) | M | T7.6-12 | M6 |
| T7.6-17 | Eval: `wrapped.yearly` set (≥ 6 synthetic years) + rubric + auto number check | M | T7.6-04, T7.6-13, T2.3-91 | M6 |
| T7.6-18 | Docs: help "Dawwen Wrapped" (ar/en) incl. what is shared; dev doc on card catalog and placeholders | S | T7.6-06 | M6 |

---

## Epic open questions (to add to 00-decisions.md → Open)

| ID | Question | Options | Recommendation | Blocks |
|---|---|---|---|---|
| O-E7-01 | Ramadan 1448 starts around 8 Feb 2027 (verify) — about 7 weeks from today — and Ramadan 1449 around 28 Jan 2028 (verify). Ramadan mode is planned for M6. Ship a subset earlier? | (a) Keep M6 (first Ramadan mode in 2028); (b) "Ramadan lite" (confirmed dates, Ramadan work hours, iftar/taraweeh quiet windows, resolver phrases) pulled into the earliest milestone that ships before the next Ramadan; (c) skip Ramadan mode until after M6 entirely | (b): small, high-value, Egyptian-first; the lite subset is T7.2-01/03/04/06/07/08/09 | F7.2 scheduling, 05-roadmap |
| O-E7-02 | Religious features (prayer-anchored religious habits, Quran/adhkar templates, Ramadan stats in letters and Wrapped) | (a) Off by default, opt-in in Settings, never in share cards unless toggled per share; (b) on by default; (c) not offered (prayer times only as scheduling anchors) | (a) — respectful of privacy and SaaS-later users of any faith; prayer-time anchors stay on regardless (they are scheduling facts) | F7.3 templates, F7.2 habit templates, F6.4 Ramadan line, F7.6 Ramadan card |
| O-E7-03 | Retention of future-letter audio (relates to O-A04) | (a) Exempt from audio retention until delivery, then follow normal policy; (b) exempt until delivery + 1 year; (c) keep forever unless the user deletes | (c) — the user explicitly asked to keep it; the policy page states it | F7.5 (T7.5-01, T7.5-11) |
| O-E7-04 | Sharing Wrapped cards outside the app | (a) Allowed as locally generated images with redaction on by default; (b) allowed without redaction defaults; (c) no sharing | (a) — no data leaves through Dawwen's servers; the user chooses what to post | T7.6-08, T7.6-12 |
