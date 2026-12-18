# E6 Week & month

**Epic overview.** The daily loop (E5) keeps the owner moving; E6 makes sure he is moving the *right* businesses by the
*right* amount. Each week ends with a short voice-able review conversation that clears the inbox, looks back per
business, compares planned vs actual hours, and commits next week's focus, capacity budgets and theme days. Each
month ends with a letter that names patterns with evidence. Lightweight time tracking (manual, focus sessions,
inferred from plans and calendar) supplies the "actual" side of every comparison.

Cross-cutting rules for every feature in this epic:

- **Week definition.** A week is 7 calendar days starting on `time_prefs.week_start` (02-architecture §2.14.2, one
  field shared with E0/E2; default Saturday = `6`, weekday numbering 0 = Sunday;
  **D-036**, a setting). The owner works flexibly every day: default `time_prefs.work_days` = all 7 days, default
  work hours 09:00–21:00 (editable in onboarding; per-workspace overrides allowed; future tenants pick their own week
  in onboarding, **D-097**). Days off are derived as the complement of `work_days` (`weekend_days` is computed, never stored or written; empty by default) plus
  `calendar_overrides`. Planner and capacity read the effective week through `core/settings.effectiveWorkWeek(user, workspace)`. The default week is Sat–Fri and "الأسبوع الجاي" means "due by Friday, the end of next week"
  (**D-098**, amending D-036's Thursday rule; resolved by F2.4). All period
  boundaries are computed in the user's IANA zone (default `Africa/Cairo`, DST-aware) by
  `packages/core/src/time/period.ts`.
- **Day boundary.** Activity between midnight and the rollover set by `time_prefs.day_rollover` (E2 F2.4:
  `midnight`/`fajr`, default `fajr`, **D-037**) counts toward the previous day (late nights and Ramadan suhoor); any
  screen that dates something by this rule says so ("لسه محسوبة على امبارح لحد الفجر"). The same rule is used by E2
  date resolution, E5 and E7 (habits).
- **Workdays and days off.** Days off (the complement of `work_days`, none by default, D-097), public holidays and Ramadan/Eid adjustments come from the
  `calendar_overrides` table (02 §2.2; behavior specified in E7 F7.2) and reduce available capacity. Holidays come
  from the **built-in maintained Egyptian list** (system-tenant `curated` rows) plus Islamic holidays computed from
  the Hijri calendar; the owner confirms decree moves (**D-041**, T7.2-21).
- **Navigation (D-063).** Phone tabs are Today · Inbox · Workspaces · دوّن · أنا. E6 destinations live under أنا per
  the 04-features F4.7 route map: capacity and time reports under **تخطيط**, reviews and letters under **تأمل**
  (`dawwen://reviews`, `dawwen://letters`); Today cards (weekly-review card on review day, capacity card) are the
  shortcuts. "Letters" (الرسائل) is never called an inbox.
- **Notifications.** E6 pushes (weekly-review reminder, drift, forgotten timer, monthly letter) count toward the
  moderate volume budget (~12 pushes/day, nudges only inside the user's windows, **D-044**) and show full content by
  default with the minimal-content setting honoured (**D-043**). The default nudge window is 09:00–22:00 every day,
  editable in onboarding/settings (**D-079**). The weekly-review reminder is a **ritual push**: it fires at its own slot
  time and is **not** gated by the nudge window (the D-079 window limits nudges only, **D-099**), and it is always
  reserved in the budget; on heavy days capture confirmations batch into "N more saved" so they cannot crowd it out (**D-077**).
  Reminders, nudges and ritual pushes (weekly review, drift, forgotten timer, monthly letter) go to **all the owner's
  devices** and dismissing or acting on one clears the others; only capture confirmations stay on the capturing device
  (**D-078**).
- **AI data policy.** Packs that contain third-party text (items with `provenance` `external`/`mixed`: forwarded
  WhatsApp, email) are routed only to zero-data-retention providers (**D-027**); if a task's chain has no ZDR model
  available, those titles are dropped from the pack and only their counts remain. Review conversations are
  `agent_conversations` and follow **D-047** (kept 1 year by default, excluded from Q&A unless opted in); the
  `reviews` row (pack, summary, committed proposal) is kept with the user's data.
- **Numbers never come from the LLM.** Every count, hour or percentage shown in a review or letter is computed by code;
  generative tasks reference metrics by key and code renders them (validated, see F6.1/F6.4 AI sections).
- **ar/en, RTL.** All screens are built in `apps/mobile` (iOS, Android, web, desktop via Tauri) with `packages/ui`
  logical-direction styles; charts mirror in RTL (time axis runs right-to-left in `ar`), numerals follow
  `user_settings.numerals` (default Western 0–9, Arabic-Indic as a setting, **D-062**). Fonts are IBM Plex Sans
  Arabic + IBM Plex Sans (**D-060**).
  **Digit examples:** app-generated Arabic strings in this file (UI copy, agent and nudge examples) are written with Western digits; they
  render per `user_settings.numerals` (D-062). Spoken owner quotes keep Arabic-Indic digits because they are user speech. The T0.3 string
  linter fails on Arabic-Indic digits in non-quoted `*.ar.json` values. Conversational copy (review turns, letters, nudges) is light Egyptian; labels and
  settings are clear MSA (**D-061**). The agent is «دوّن» and uses «إنت» (**D-034**). Where `user_settings.address_gender`
  (`male`/`female`/unset, **D-101**) is set, addressed copy (review turns, letter text, nudges) uses the matching
  grammatical form; unset → neutral phrasing; it is included in export and erasure.
- **Tablets (D-100).** Every E6 screen (weekly review, capacity, theme days, letters, time reports) has a native iPad / Android-tablet
  adaptive two-pane layout (list/detail, review steps + data sheet) in addition to phone and desktop/web, and is covered by tablet
  E2E/screenshot tests (tasks below).
- **Multi-business.** Every view is per-workspace or portfolio-wide; workspace color is the series color.
- **Settings live in typed groups.** Every `user_settings` field used here is either a 02 §2.2 scalar (`timezone`,
  `numerals`, `religious_features_enabled`) or a field of a 02 §2.14.2 group, validated by the group's zod schema in
  `core/settings/<group>.ts` and written only via `settings.update {group, patch}`; never a new column. Fields used by
  E6: `time_prefs.{week_start, day_rollover, work_days, work_hours, prayer_method}`,
  `planning_prefs.{weekly_review_slot, default_estimate_min, focus_pause_at_prayer}`,
  `religious_prefs.{prayer_buffer_min, ramadan_mode, ramadan_profile, features}`, `notify_prefs.quiet_hours`, and
  `notify_prefs.long_content_channels` (02 §8 email row, D-048, D-103; plus `monthly_letter_include_text`), and the scalar `user_settings.address_gender` (D-101). A missing field
  is added to the group schema (`v` bump, upgrade-on-read) through 02 §2.14.3/§2.14.4, not by a migration.
- **Prayer deductions follow the religious switches (D-038).** Capacity prayer deductions (F6.2), the review's prayer
  pause (F6.1) and timer prayer pauses (F6.5) apply only when `religious_features_enabled` **and**
  `religious_prefs.features.prayer_anchors` are true (02 §2.2: one onboarding choice, on for the owner's tenant,
  each feature editable on its own); with either off no prayer time is deducted. The Jumu'ah block follows
  `features.jumuah_block`.

### Data-model dependencies (all merged in 02; no open proposals)

Every schema item E6 needs is merged in 02 (§2.7, §2.9, §2.14.2/§2.14.3; the §2.14.4 "Pending proposals" list has no
E6 entry). The table cites the 02 owner of each, so E6 tasks only implement against it.

| Table / group | What E6 relies on (02 section) | Used by |
|---|---|---|
| `user_settings` groups (02 §2.14.2; no columns) | `planning_prefs.weekly_review_slot` (`{weekday, anchor: 'time'\|'dhuhr'\|'asr'\|'maghrib'\|'isha', offset_min, time?, fallback_time}`, incl. the `dhuhr` anchor and `fallback_time` that implement the D-039 default "Friday after Jumu'ah"), `planning_prefs.default_estimate_min` (30, the E5 field). E6's former `prayer_break_min` is retired in favour of `religious_prefs.prayer_buffer_min {fajr…isha}` (15 each), shared with the planner. | F6.1, F6.2, F6.5 |
| `notify_prefs.long_content_channels` (02 §2.14.2, Email/WhatsApp rows of §8) | set of `email`/`whatsapp_self`, default empty: opt-in off-app delivery of long personal content (monthly letter, future letters, Wrapped), **D-048**, link-only (**D-103**); plus bool `monthly_letter_include_text` (default off) that lets the monthly letter alone include its text. | F6.4, F7.5, F7.6 |
| `theme_days` (02 §2.7, deterministic id) | `date date NULL` (one-off override for a specific date; NULL = recurring weekday rule), `part` enum `day`/`am`/`pm` DEFAULT `day`, `deleted_at` | F6.3 |
| `time_entries` (02 §2.7) | Immutable rows with set-once `confirmed_at`/`deleted_at`; `ended_at` NOT NULL; `plan_entry_id`, `calendar_link_id`, `focus_session_id`, `voids_entry_id` (edit/trim = insert a replacement that voids the old row). The running timer is **not** a time entry: it is a `focus_sessions` row with `mode='timer'` (02 §2.7, T5.7-01). | F6.5 |
| `reviews` (02 §2.7, kinds/status created in M0 by T0.5-17) | `content` jsonb typed per `kind` by zod in `core`; period kinds (`weekly`, `monthly_letter`, `yearly_wrapped`, `season_*`) have id = UUIDv5 of (tenant, user, kind, `period_start`), merge policy `deterministic_id`, so an offline checklist review and the server-prepared review are one row | F6.1, F6.4 |
| `plan_entries` (02 §2.7) | for entries of a `kind='weekly'` plan (unslotted, unique per item): id = UUIDv5 of (tenant, `plan_id`, `item_id`), merge policy `deterministic_id`; daily-plan entries keep client UUIDv7 ids | F6.1 (concurrent commit) |
| `action_groups` (02 §2.9) | `source_ref` may carry `{kind:'weekly_commit', plan_id, amends?: action_group_id}` (checklist and agent commits alike) | F6.1 (double-commit amend) |
| `nudge_rules.kind` (02 §2.7, T0.5-17) | `capacity_drift`, `monthly_letter`, `timer_forgotten` (plus `weekly_review`) | F6.1, F6.2, F6.4, F6.5 |

### Eval slices requested in 03-ai §6.2 / §6.5 (for the 03-ai owner)

06-quality §3 makes eval cases + a committed baseline part of each AI feature's DoD, so every slice lands in its
feature's milestone. Cost is rough, at seed defaults and the §5.5 budgets, before the pairwise judge (verify in
T2.3-91), for 03-ai §6.5.

**Cadence and budget (D-029, $15/month for CI evals).** PRs that touch a slice's prompt, schema or model run a smoke
subset (≤ 3 cases, 1 rep); the full slice runs manually before the release that ships or changes it and on a
model-default change, never nightly. Generative slices run their full set with **1 rep via Batch** where the
provider allows it (≈ $0.7 for `letter.monthly`), so no single E6 run exceeds ≈ $2. Seeded "tainted" cases use
synthetic or paraphrased third-party text only (**D-028**).

| Slice | N | Milestone | Owner task | Rough cost per full run (3 reps) | 03 §6.2 status |
|---|---|---|---|---|---|
| `review.weekly` (simulated multi-turn) | ≥ 20 seeded weeks | M3 | T6.1-19 | already inside the 03 §6.5 generative line | listed (owner "F6.1 owner" → T6.1-19) |
| `letter.monthly` | ≥ 12 synthetic months | M6 | T6.4-15 | ≈ $4 (`anthropic/claude-sonnet-5.5`, `MonthPack` ≤ 40k in / ≈ 3k out), ≈ $2 via Batch | **add** |
| Agent tool-suite cases: capacity (T6.2-14, ≥ 8), themes (T6.3-10, ≥ 8), time phrases (T6.5-05, ≥ 15) | ≥ 31 | M3 | T6.2-14, T6.3-10, T6.5-05 | ≈ $1.5 (inside the agent suite) | **add** to the agent-suite count (T3.4-91) |

---

## F6.1 Weekly review conversation

**Goal.** Once a week, a guided conversation of about 15 minutes (voice or text; a 5-minute quick review when short
on time) clears the inbox, reviews the week per business, and commits next week's focus, budgets and theme days, as
one undoable change set. Target: median ≤ 15 user turns for the full review (AC 14) and an owner-timed median
≤ 15 min (05-roadmap M3 advisory metric).

**User stories.**
- As the owner, I get a reminder on Friday after Jumu'ah (D-039) and can do the whole review by talking on the sofa,
  or the 5-minute quick review by voice while driving, so that the week ends clean without opening five screens.
- As the owner, I see per business what got done, what moved and what died, so that I notice the business I'm
  neglecting.
- As the owner, I say "شيل دي من الأسبوع الجاي" or "خلي المصنع ١٠ ساعات بس" and the plan changes, and I approve all
  changes in one diff, so that nothing changes behind my back.
- As the owner, when I'm short on time I can do a 5-minute quick review, so that skipping is not all-or-nothing.
- As the owner, I can do the review offline as a checklist, so that a bad connection does not kill the habit.

**Behavior.**
1. **Schedule.** A `nudge_rules` row of kind `weekly_review` fires at `planning_prefs.weekly_review_slot`. The row
   is created by the F4.7 first-run "weekly review" setup step (D-064; `registerSetupStep`, M3) or, if that step is
   skipped, from the default; it is always editable. **Default (D-039): Friday**, after Jumu'ah = Dhuhr + 90 min
   (computed via `core/time/prayer.ts`, after the `jumuah_block_min` window) when the religious switches allow prayer
   anchors (D-038); otherwise Friday at `fallback_time` 14:00. Friday is the last day of the default Sat–Fri week
   (D-036), so the review closes the week that is ending and plans the one starting Saturday. Alternatives offered in
   Settings: Thursday after Isha (Isha + 45 min), Saturday morning, any fixed time. Reminder push at slot; if not
   started, one follow-up the next day at the same anchor; after that the review is marked `skipped` and the next
   week's review opens with a 2-minute "catch-up" step. Max 2 reminders per week (principle 7), inside the D-044
   volume budget. Quiet hours and the post-adhan window (02-architecture §7.1) apply; the nudge window (D-079, default 09:00–22:00)
   does **not**: rituals fire at their own times and the window limits nudges only (**D-099**), so a slot outside the
   window is still delivered at the slot (deferred only past quiet hours/post-adhan). The reminder is delivered to
   all devices and cleared everywhere once the review is opened or dismissed on one (D-078); it is a ritual push, always
   reserved in the daily budget (D-077).
2. **Preparation.** At slot − 2 h the worker job `review.weekly.prepare` builds a deterministic `WeekPack` (see Data)
   and stores it in `reviews.content.pack` (`status='ready'`). The opening message is generated at that time by
   `review.weekly` so the first turn is instant. If preparation fails the review still opens in checklist mode.
3. **Steps** (state machine in `core/reviews/weekly.ts`; the current step is persisted in `reviews.content.step` so the
   review can be paused and resumed on any device):
   1. **Clear** — counts of `captures.processing_state='needs_review'`, unconfirmed `extraction_items`, items with
      `status='inbox'`, failed captures. The agent proposes filings in batches of ≤ 10 ("دي 7 حاجات من الواتساب، أحطها
      كلها في المطعم؟"). The user can defer the rest ("سيبهم للأسبوع الجاي").
   2. **Look back** (per workspace, ordered by `capacity_share_pct` desc): done / moved / dropped counts, top 3 wins,
      items postponed ≥ 3 times (F5.4), decisions taken (items `type='decision'`). One question per workspace max
      ("ليه عرض الأسعار بتاع المصنع اتأجل 4 مرات؟"); the answer is stored as a review note, never forced.
   3. **Waiting-for** (F8.3): overdue `delegations`; the agent proposes follow-ups. Sending any message is an
      `external` tool call and always needs explicit per-message confirmation (**D-033**, 02-architecture §5.3; no
      whitelists); follow-up proposals derived
      from tainted (WhatsApp/email) content show the source text.
   4. **Goals** (F7.1/F7.4): season and monthly goal progress vs pace, starving goals and orphan ratio from the latest
      `goals.health` run. Actions: link orphans, pause/drop a goal, pick a weekly focus for a starving goal.
   5. **Capacity** (F6.2): planned vs budget vs actual per workspace for the closing week; proposed budgets for next
      week (default = shares × available hours, adjusted for holidays/Ramadan).
   6. **Look ahead**: next week's calendar events (F4.6; external calendars are read for conflicts only, D-068),
      deadlines in the next 14 days, holidays and Ramadan/Eid days from `calendar_overrides`, theme days (F6.3) for
      next week.
   7. **Commit**: weekly focus per workspace (`goals` with `level='weekly'`, soft cap 3 per workspace and 7 total; a
      warning, not a block), next-week `capacity_budgets` (`period_kind='week'`), theme-day changes, items scheduled
      into the week (`plans` `kind='weekly'` + `plan_entries` without slots), items dropped (`status='cancelled'`) or
      moved to `someday`. All changes are shown as **one diff** (ar/en) and executed as **one `action_groups` row**
      (`source='agent'`), so "رجّع اللي عملته" undoes the whole commit. Risk level: `bulk` → confirmation required.
   8. **Close**: a 3–5 line summary (stored in `reviews.content.summary`), optional spoken summary (F3.3), and the
      morning brief (F5.2) of the first workday of the new week leads with the weekly focus.
4. **Quick review (5 min).** Steps 1 (counts only, no filing), 5 and 7 with defaults pre-filled ("نفس ميزانية الأسبوع
   اللي فات؟ وأهم 3 حاجات دول؟"). Entry: "مراجعة سريعة" button or the user saying "معنديش وقت".
5. **Voice.** The conversation runs on the agent runtime (`agent_conversations.channel='voice'` or `'app'`, linked via
   `reviews.conversation_id`). Push-to-talk and hands-free (F1.1, F1.9) both work; replies can be spoken (F3.3).
   **Car-mode subset.** The in-app car screen (F1.9, D-066; scoped to capture and short replies) offers **only the
   quick review** (Behavior 4: step 1 as counts, steps 5 and 7). Clear-step batch filing, Look back, Waiting-for,
   Goals and Look ahead are not run in the car: they are deferred with "كمّلها لما توصل", which leaves the review
   `in_progress` at the first skipped step with a Today card to finish it on screen. A full review already in
   progress on another device is not resumed from the car screen; the car screen offers the quick review for the
   remaining Commit only.
   **Voice-only contexts** (the in-app car screen and assistant shortcuts, D-066): the bulk Commit is confirmed by a
   spoken read-back of the diff summary (counts per change kind + the focus titles) followed by an explicit verb
   ("أكّد" / "confirm") and a 5 s cancel window, the D-033 voice pattern; follow-up **sends** (step 3) are never
   confirmed by voice when the turn is tainted and are otherwise held as drafts until the owner confirms on screen or
   by the D-033 voice pattern. The Commit stays one undoable action group either way. **App lock (D-087):** recording
   works while locked, but starting the quick review in car mode (it is a conversation with «دوّن») needs one biometric
   unlock when car mode starts; it is not asked again per turn, and without it the car screen offers capture only.
   Understood phrases include: "الأسبوع ده كان زحمة", "عدّي على دي", "أجّلها للأسبوع اللي بعده", "خليها someday",
   "إيه اللي اتأخر في المطعم؟", "الحد للمصنع والاتنين للمطعم", "خلّص", "كمّل بعدين". Date phrases go through F2.4.
6. **Checklist mode (offline / no AI / budget capped).** The same steps rendered as deterministic screens computed on
   device from synced data (`items`, `plans`, `time_entries`, `goals`, `capacity_budgets`); writes go through local
   `core` commands and sync later. No LLM calls. Reachable from the review screen at any time.
7. **Scope.** Default portfolio-wide; the user can limit a review to one workspace ("راجع المطعم بس"). The `plans`
   weekly row is per user (not per workspace); per-workspace focus is expressed by `goals.workspace_id`.
8. **Platforms.** Phone: full-screen conversation with a collapsible data sheet per step. Web/desktop: two panes
   (conversation + live data panel; panes swap sides in RTL). The desktop tray "Weekly review due" entry ships with
   F1.8 (tray, M5); until then desktop gets the OS notification. Watch/widgets: reminder only (no review UI).
9. **Past reviews** are listed under أنا → تأمل → المراجعات (`dawwen://reviews`, D-063; Reflect › Reviews on
   web/desktop) with search, read-only view and compare two weeks. On review day Today shows the weekly-review card.

**Data.**
- Reads: `items`, `item_people`, `captures`, `extraction_items`, `plans`, `plan_entries`, `time_entries`,
  `capacity_budgets`, `workspaces`, `goals`, `seasons`, `delegations`, `calendars`/`calendar_links` (via F4.6),
  `theme_days`, `calendar_overrides` (02 §2.2; behavior in E7 F7.2), `user_settings` (`time_prefs`,
  `planning_prefs.weekly_review_slot`, `religious_prefs` for Ramadan).
- Writes: `reviews` (`kind='weekly'`, `period_start`/`period_end`, `status`, `content` = `{pack, step, notes[],
  proposals, committed: WeeklyReview, summary}`, `conversation_id`), `plans` (`kind='weekly'`, `status`
  `draft`→`committed`), `plan_entries`, `goals` (`level='weekly'`), `capacity_budgets`, `theme_days`, `items`
  (status/scheduled_for), `action_groups`/`action_log`, `agent_conversations`/`agent_messages`/`agent_tool_calls`,
  `nudge_rules`, `scheduled_runs`, `notifications`.
- `WeekPack` (zod in `core/reviews/weekPack.ts`, ≤ 60k tokens when serialized): per workspace `{done[], moved[],
  dropped[], postponed_3plus[], decisions[], planned_min, budget_min, actual_min, inferred_unconfirmed_min}`,
  `inbox_counts`, `waiting_for[]`, `goals[] {id, level, progress, pace_gap, starving}`, `next_week {events[],
  deadlines[], days_off[], theme_days[]}`, `metrics{}` (flat map of keyed numbers used by placeholders). Items are
  compact projections (handle, title, workspace handle, priority, dates) capped at 40 per list with "and N more".
- **Handles, not UUIDs (03-ai §5.3 rule 1).** `WeekPack` stores UUIDs, but the prompt renderer
  (`core/reviews/weekPackPrompt.ts`) never shows them to the model: it emits per-request handles in the 03 §5.3 line
  format — workspaces `W<n>`, goals `G<n>`, items `I<n>`, delegations `D<n>` (e.g. `I14|عرض أسعار المصنع|W2|p1|due
  2027-03-04`) — and keeps the handle map in `reviews.content.handle_map` so every turn of the same review (and a
  resume on another device) uses the same handles. Code maps handles back to UUIDs before any tool call, as
  `extract.items` does.

**AI.**
- `review.weekly` (03-ai §1.2, L0 per turn, $$$): input the handle-rendered `WeekPack` + conversation; output streamed
  messages plus, at Commit, a structured `WeeklyReviewProposal` = `{focus[] {workspace: W<n>, goal: G<n>|null,
  title}, budgets[] {workspace: W<n>, minutes}, theme_changes[] {weekday|date, workspace: W<n>, part}, schedule[]
  {item: I<n>, item_title, date|null}, drop[] {item: I<n>, item_title, to: 'cancelled'|'someday'}, follow_ups[]
  {delegation: D<n>, draft_text}, insights[] (≤ 3, each with metric_keys[])}`. Handle fields are typed by prefix
  regex (`^W\d{1,3}$`, `^G\d{1,3}$`, `^I\d{1,3}$`, `^D\d{1,3}$`), so a goal handle in an item slot fails the
  schema. Strict structured output; on schema failure one repair retry, then next model in chain, then the proposal
  step falls back to checklist mode for Commit.
- **Reference checks (code, before any tool preview).** (a) Unknown or out-of-pack handle → that proposal row is
  dropped and listed in a repair retry; never mapped to a UUID. (b) **Mismatch guard:** each `schedule`/`drop` row
  echoes `item_title`; code compares it with the mapped item's title (`core/text/normalizeArabic`, token similarity
  ≥ 0.8); a mismatch (typically a neighbouring item in the pack) rejects the row → repair retry, then the row is shown
  in the diff as an unresolved suggestion the user must pick, never applied. (c) **Scope guard:** `drop`/`schedule`
  handles must come from the pack lists the Commit can act on (`moved[]`, `postponed_3plus[]`, `next_week.deadlines[]`,
  Clear-step items, or items a read tool returned earlier in this review, which get handles in the same map),
  `focus.goal` from `goals[]`, `follow_ups.delegation` from `waiting_for[]`. The diff always shows
  titles resolved from the DB, never model text, so the owner sees the real target.
- Writes happen only through agent tools (`plan.*`, `goals.*`, `capacity.set_budget`, `themes.set`, `items.*`,
  `delegations.follow_up`), never directly from model output; the Commit diff is generated from the tool previews.
  Tool namespace is the canonical `plan.*` (E3 F3.2 catalog): the weekly commit tool is `plan.commit_week`.
- **Numbers.** Free text may only contain numbers via `{{metric_key}}` placeholders that exist in `WeekPack.metrics`;
  the renderer substitutes localized values. A post-check rejects free digits (Latin `0-9` and Arabic-Indic `٠-٩`)
  outside placeholders except in quoted item titles → repair retry.
- Taint (**D-073**): the turn is tainted only if text from an external channel enters the prompt, i.e. the pack
  contains titles/snippets of `provenance` `external`/`mixed` items (02-architecture §9.3); the owner's own calendar
  events in `next_week.events` do not taint. Tainted turns: bulk and external tools need confirmation showing the
  originating content, voice-only confirmation of external sends is disabled (D-033); there are no whitelists.
- Data policy (**D-027**): a pack with third-party text is sent only to zero-data-retention providers in the
  `review.weekly` chain; if none is available the pack is rebuilt with those titles replaced by counts.
- Opening message: generated in `review.weekly.prepare` with the same task key.
- Budget state `capped` (03-ai §8.2): AI steps disabled, checklist mode offered with an explanation.

**Edge cases.**
- Week with zero activity (travel, illness): skip look-back questions, offer "أسبوع راحة؟" which marks the review
  `committed` with only next-week budgets.
- User starts the review on Saturday (the first day of the new week under D-036's default): the pack still covers
  the closed Sat–Fri week; "next week" means the current week.
- Review resumed on another device mid-step: step state comes from `reviews.content.step` via sync; an in-flight
  agent turn is re-fetched from `agent_messages`.
- Two devices commit concurrently (typically one offline in checklist mode). Under **D-072** (02 §3.4, ADR-15) both
  Commits upload as the **same `plan.commit_week` command**, which the server re-executes against current state:
  - The first command to arrive applies normally (`applied`). Its action group carries `source_ref =
    {kind:'weekly_commit', plan_id}` (the weekly `plans` id is deterministic per (tenant, user, kind,
    `period_start`), so both devices name the same plan).
  - When the second command arrives, the server finds a non-undone `weekly_commit` group for that `plan_id` and runs
    the command's declared **amend** semantics (outcome `reconciled`, §3.4 rule 4): it computes the diff between the
    second device's choices and the current server state, applies it field by field (the later confirmation wins
    per field, the same result as LWW), **dedupes** focus goals by (workspace, `goal_id` or normalized title) and
    weekly `plan_entries` by (plan, item) instead of creating duplicates, and writes one new action group with
    `source_ref.amends = <first group id>`. A drop on one device vs a schedule on the other of the same item
    resolves per field; a delete beats a concurrent edit (§3.4 rule 5).
  - Both devices then show an in-app **conflict note** ("الأسبوع اتقفل من جهازين — اتطبّق آخر واحد") listing each
    field the amend overwrote (old → new). "خلّي الأول" undoes the amend group and restores the first commit
    exactly; nothing else is merged silently.
  - Offline-local view: until the server outcome syncs down, each device shows its own optimistic commit; the note
    appears once `sync_commands.status='reconciled'` arrives.
- Items edited during the review by the pipeline (new capture filed): the Commit diff is recomputed before confirm.
- A user-locked field (`item_field_locks`, 02 §3.4 rule 6) is in a proposal: shown as a suggestion, not applied
  silently.
- Holiday-heavy week (Eid): available hours may be ~0; budgets default to 0 and focus is optional.
- Ramadan active: pack and budgets use the Ramadan profile (F7.2).
- Prayer time falls inside the review: the app offers "نكمّل بعد الصلاة؟" pause at adhan if the religious switches
  allow prayer anchors (D-038) and `planning_prefs.focus_pause_at_prayer` (the E5 focus preference, reused; no
  separate review key); resume restores the step. A review started before Jumu'ah on Friday is offered a pause for
  the `jumuah_block_min` window.
- Car mode started while the app is locked and no biometric unlock is given (D-087): the quick review is not offered
  (capture only); the Today card "كمّل المراجعة" remains for later.
- Review started from the car screen (D-066): only the quick review runs (Behavior 5, car-mode subset); Clear filing
  and Look back are deferred with "كمّلها لما توصل"; Commit uses the voice read-back confirmation (D-033).
- Very large inbox (> 200): Clear step offers "file all at suggested places" as a single bulk confirm, or defer.
- Model invents a handle or uses a valid handle of the wrong entity: unknown/out-of-scope handles are rejected
  before mapping, title mismatches are caught by the mismatch guard (AI › Reference checks); the turn continues with
  a repair retry, and anything still unresolved is shown as a suggestion, never applied. UUIDs never reach the model,
  so a hallucinated UUID cannot exist.

**Acceptance criteria.**
1. (M3) Given default settings in `Africa/Cairo` (week Sat–Fri, `work_days` = all 7 so no weekend days, D-097, religious switches on per D-038), when
   Dhuhr is at 11:55 on Friday, then the weekly-review reminder fires at 13:25 local (Dhuhr + 90 min, D-039), at most
   one follow-up is sent (Saturday at that day's Dhuhr + 90 min), and with `religious_features_enabled=false` the
   reminder fires Friday at 14:00.
2. (M3) Given a prepared review, when the user opens it, then the first assistant message is visible in < 1 s (served from
   `reviews.content`) and the step indicator shows 8 steps (3 in quick mode).
3. (M3) Given a week where Workspace A has 3 done and 2 postponed-3+ items, when step 2 runs, then the numbers shown equal
   the SQL counts in `WeekPack.metrics` exactly in both `ar` (Western digits by default, Arabic-Indic if configured,
   D-062) and `en`.
4. (M3) Given the user approves the Commit diff with 4 focus goals, 3 budgets and 9 rescheduled items, then exactly one
   `action_groups` row exists for it, and undo restores all previous values (verified per field).
5. (M3) Given the user rejects the Commit diff, then no domain rows change and the review stays `in_progress`.
6. (M3) Given no network and no concurrent commit from another device, when the user opens the review, then checklist
   mode loads from local data and its commit syncs once online, producing the same rows as an AI-led commit with the
   same choices.
7. (M4) Given a follow-up WhatsApp proposal, then nothing is sent until the user confirms that specific message.
8. (M3) Given a model reply containing a free number not from `WeekPack.metrics`, then the reply is repaired or the number
   is not displayed (eval-asserted).
9. (M3) Given a review paused at step 4 on the phone, when it is opened on desktop, then it resumes at step 4.
10. (M3) All review screens pass the RTL snapshot suite and screen-reader labels exist in `ar` and `en`.
11. (M3) Given device A (offline, checklist) and device B (online) both commit the same week with different budgets for
   Workspace A, the same item scheduled on both and the same focus goal title, when A syncs after B, then: A's
   command is `reconciled` as an amend; one `plans` row, one `plan_entries` row for that item and one focus goal
   exist; each conflicting field holds A's value; the amend action group references B's group; both devices show the
   conflict note listing the overwritten fields within one sync cycle; and "خلّي الأول" restores B's values exactly.
12. (M3) Given the quick review is run from the car screen, when the owner says "أكّد" after the read-back, then the Commit
   executes after the 5 s cancel window as one action group; when the turn is tainted, no follow-up message is sent
   from the car screen.
13. (M3) Given a `review.weekly` Commit proposal that (a) names a handle not in the pack, or (b) uses handle `I7` with
   `item_title` matching `I8`, or (c) puts a `G<n>` handle in an item slot, then no domain row changes for that
   proposal row, the repair retry is issued, and if still wrong the row appears only as an unresolved suggestion
   (integration test with the fake provider + eval cases).
14. (M3, floor) Given the ≥ 20 seeded `review.weekly` simulations (scripted user turns, T6.1-19), every run reaches
   every step and the median user-turn count is ≤ 15; 0 LLM-originated numbers (free-digit validator violations)
   across all runs. This is 05-roadmap M3 exit 1.
15. (M3) Given the car screen is active, when the owner starts the weekly review, then only the quick-review steps (1 as
   counts, 5, 7) are offered; no Clear-step filing batch or Look-back question is spoken; after Commit (D-033
   read-back, "أكّد", 5 s cancel) the review stays `in_progress` with the deferred steps, and the Today card
   "كمّل المراجعة" opens them on screen.
16. (M3) Given the owner has two phones, when the weekly-review reminder fires, then it is delivered to both devices
   at its own slot time even if the slot falls outside the nudge window (default 09:00–22:00; rituals are not gated by it, D-099, D-079), opening or dismissing it on one clears it on the other
   (D-078), and on a day with the push budget nearly spent by capture confirmations the reminder is still delivered
   while the confirmations batch into one "N more saved" push (D-077).
17. (M3) Given the app is locked, when car mode starts, then recording works without unlock, the quick review is
   offered only after one biometric unlock at car-mode start and is not re-prompted per turn; if the unlock is declined
   the car screen offers capture only (D-087).
18. (M3) Given an iPad and an Android tablet (D-100), when the owner opens the weekly review, then the adaptive two-pane
   layout shows the conversation beside the step data sheet, the same step state resumes from a phone, and layout
   switches correctly on rotation/split-view resize (RTL mirrored in `ar`).

**Tests.**
- Unit: step state machine; `WeekPack` builder (fixtures for empty week, holiday week, Ramadan week, 5 workspaces);
  placeholder renderer and free-digit detector (Latin + Arabic-Indic); slot computation from prayer anchors incl. DST
  change weeks; diff builder.
- Integration (Testcontainers Postgres + fake AI provider): prepare job idempotency (`singletonKey`), commit as one
  action group, undo, taint propagation (external items taint, own calendar events do not, D-073), ZDR-only routing
  of tainted packs (D-027), concurrent commit → server amend (`reconciled`, dedupe, conflict note, "keep first"
  undo), budget `capped` → checklist.
- E2E: web (Playwright) full review with fake AI incl. RTL; iOS/Android (mobile E2E runner per 06-quality) quick
  review by text and by voice with recorded audio fixture, car-screen quick-review subset + voice Commit with read-back and deferred steps (AC 15); desktop (Tauri)
  smoke: open from the OS notification (tray entry from M5); tablet (iPad + Android-tablet device-class runs, D-100): two-pane review layout, rotation and split-view (AC 18).
- Eval: `review.weekly` set of ≥ 20 seeded weeks (Arabic + English, code-switching, tainted content written as
  synthetic or paraphrased third-party text, D-028): tool-call
  correctness on Commit, step coverage and user-turn count per run (AC 14: every step reached, median ≤ 15),
  no-invented-numbers check (automatic), **hallucinated/mismatched-reference rate** (exact,
  automatic; target 0 after code checks: ≥ 4 cases with near-duplicate neighbouring item titles and ≥ 2 with
  cross-type handle traps), LLM-judge rubric for Egyptian tone and brevity (03-ai §6.3); must-confirm cases for
  follow-ups.

**Dependencies.** F3.1, F3.2, F3.3, F3.4, F3.7, F4.1, F4.2, F4.6, F4.7 (first run, route map), F1.9 (car screen),
F5.1, F5.2, F5.3, F5.4, F5.6, F6.2, F6.3, F6.5, F7.1, F7.4, F8.3, F0.3, F0.5, F0.8.

**Milestone.** M3; waiting-for step (`T6.1-15`) M4; desktop tray entry with F1.8 in M5.

**Open questions.** None. Default slot decided by D-039 (Friday, after Jumu'ah); week start by D-036 (Saturday);
day boundary by D-037 (Fajr); rituals not gated by the nudge window by D-099; tablet layouts by D-100.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T6.1-01 | Sync stream + client schema regen for weekly `reviews` (kinds/status already created in M0 by T0.5-17). Settings: extend the `planning_prefs` zod schema with `weekly_review_slot` (shape above incl. the `dhuhr` anchor and `fallback_time`; default **Friday, Dhuhr + 90 min, fallback 14:00**, D-039) via 02 §2.14.3 — no `user_settings` column (`time_prefs.week_start`/`day_rollover` come from T0.4-02/T0.5-17) | S | F0.5, T0.5-17 | M3 |
| T6.1-02 | `core/time/period.ts`: week/month/season boundaries with `week_start`, `day_rollover`, zone, DST; table tests (reuses F2.4 rollover helper) | M | T6.1-01, T2.4-02 | M3 |
| T6.1-03 | `core/reviews/weekPack.ts` zod schema + builder (pure, over a `Repo`), metric-key map, 40-item caps; `weekPackPrompt.ts` handle renderer (W/G/I/D per 03 §5.3 rule 1) + persisted `handle_map` | M | T6.1-02, T6.2-03 | M3 |
| T6.1-04 | `core/reviews/weekly.ts` step state machine (full + quick, car-mode subset with deferred steps), resume semantics | S | T6.1-03 | M3 |
| T6.1-05 | Worker job `review.weekly.prepare` (scheduled at slot − 2 h via `scheduled_runs`), stores pack + opening message, idempotent | M | T6.1-03, T0.9-92 | M3 |
| T6.1-06 | `nudge_rules` `weekly_review` rule created from the F4.7 setup step (`registerSetupStep`, D-064) or the D-039 default when skipped; slot resolution from prayer anchors with the D-038 switch fallback; reminder + single follow-up, skip handling; delivery to all devices with cross-device clearing (D-078), ritual-push budget reservation (D-077); fires at its own slot, not gated by the D-079 nudge window (D-099, AC 16) | S | T6.1-02, F3.7, F4.7 | M3 |
| T6.1-07 | Prompt `review.weekly` v1 (English instructions, Egyptian examples), `WeeklyReviewProposal` schema with prefix-typed handles + `item_title` echo, handle→UUID mapping with unknown/mismatch/scope guards, placeholder contract | M | T6.1-03 | M3 |
| T6.1-08 | Placeholder renderer + free-digit post-check (Latin and Arabic-Indic) shared by E6/E7 generative outputs (`packages/ai/src/render/metrics.ts`) | S | T0.9-92 | M3 |
| T6.1-09 | Agent tools for review: `plan.commit_week`, `capacity.set_budget`, `themes.set`, `goals.set_weekly_focus`; risk levels; previews ar/en | M | F3.2, T6.2-04, T6.3-03 | M3 |
| T6.1-10 | Commit diff builder + single action group execution + undo; recompute-before-confirm; user-locked fields as suggestions | M | T6.1-09, F3.4 | M3 |
| T6.1-11 | Review conversation screen (`apps/mobile`): step indicator, data sheet per step, voice PTT/hands-free, spoken replies, pause/resume | L | T6.1-04, F3.1, F3.3 | M3 |
| T6.1-12 | Web/desktop two-pane layout + RTL pane swap (the desktop tray "review due" entry ships with F1.8 in M5, not here) | M | T6.1-11 | M3 |
| T6.1-23 | Native iPad / Android-tablet adaptive two-pane layout for the review (conversation + step data sheet; rotation, split-view; shared breakpoint hook from the E0 tablet task) and tablet E2E/screenshot tests (D-100, AC 18) | M | T6.1-11, T6.1-12 | M3 |
| T6.1-13 | Checklist mode (offline, no AI): deterministic step screens + local commit via `core` commands | L | T6.1-04, T6.1-10 | M3 |
| T6.1-14 | Reviews history list (أنا → تأمل → المراجعات, route `reviews`, D-063), read-only view, compare two weeks; weekly-review Today card on review day | M | T6.1-11 | M3 |
| T6.1-15 | Waiting-for step: follow-up proposals through F8.3/F9.5 tools with external confirmation and taint display | S | T6.1-09, F8.3 | M4 |
| T6.1-16 | i18n: all review strings ar/en (ICU plurals for Arabic dual/few/many), RTL snapshots, a11y labels | M | T6.1-11, F0.3 | M3 |
| T6.1-17 | Integration tests: prepare idempotency, commit/undo, concurrent commit (server amend, dedupe, conflict note, keep-first undo; AC 11), taint per D-073 and ZDR routing per D-027, budget-capped fallback | M | T6.1-10, T6.1-13 | M3 |
| T6.1-18 | E2E: Playwright full review (ar + en), mobile quick review by voice fixture, car-screen quick-review subset + voice Commit + deferred steps (T6.1-22, AC 15), Tauri smoke | M | T6.1-12, T6.1-13, T6.1-22 | M3 |
| T6.1-19 | Eval set `review.weekly` (≥ 20 seeded weeks with scripted user turns, synthetic/paraphrased third-party text per D-028) + rubric + auto no-invented-numbers metric + step-coverage and user-turn-count metrics (AC 14, M3 exit 1) + exact hallucinated/mismatched-reference cases; PR smoke subset + full run before release / on model change (D-029), not nightly | M | T6.1-07, T2.3-91 | M3 |
| T6.1-20 | Docs: user help "The weekly review" (ar/en); dev doc for `WeekPack`, placeholders, review states | S | T6.1-11 | M3 |
| T6.1-21 | Double-commit handling under D-072: deterministic ids for weekly `plans`/`plan_entries`/`reviews` (with the 02 owner), `weekly_commit` `source_ref` with `amends`, server-side amend semantics of `plan.commit_week` (`reconciled`, per-field apply, focus/entry dedupe), conflict note + "keep first" undo. Replaces the earlier client-side `detectDoubleCommit` design | M | T6.1-10, T6.1-13, F0.5 | M3 |
| T6.1-22 | Car-mode review subset + voice-only Commit (D-033/D-066): car-screen entry offers only the quick review (steps 1 counts, 5, 7), "كمّلها لما توصل" deferral of the other steps to a Today card, read-back summary of the Commit diff, explicit verb + 5 s cancel, tainted-turn block for sends, one biometric unlock at car-mode start with capture-only fallback under app lock (D-087) (AC 12, AC 15, AC 17) | S | T6.1-10, T6.1-11, F1.9 | M3 |

---

## F6.2 Capacity budget per workspace (plan vs actual)

**Goal.** Give each business an explicit share of the week's available hours, and show planned load, budget and
actual time side by side so over- and under-investment is visible before it hurts.

**User stories.**
- As the owner, I say "المصنع ياخد ٤٠٪ والمطعم ٣٠٪" once, so that every plan respects it by default.
- As the owner, I see on Wednesday that the restaurant already ate 120 % of its budget, so that I can rebalance before
  Thursday.
- As the owner, I get warned when I schedule more than a business's budget, so that I stop over-promising.
- As the owner, I ask "اشتغلت كام ساعة على المطعم الشهر ده؟" and get a correct answer.

**Behavior.**
1. **Available hours** `H(period)` = Σ over workdays in the period of (`time_prefs.work_hours` window length − Σ
   `religious_prefs.prayer_buffer_min[prayer]` for each prayer falling inside it (only when the master switch and
   `features.prayer_anchors` are on, D-038) − fixed personal blocks marked `busy` on calendars without a workspace),
   counting only days in `time_prefs.work_days` (default all 7, D-097; the work window defaults to 09:00–21:00) and excluding days off in `calendar_overrides` (curated national holidays and computed
   Islamic holidays count as off unless the owner moved or removed them, D-041); multiplied by the Ramadan capacity factor on
   Ramadan days (F7.2). Computed by `core/capacity/available.ts`; deterministic and offline. `H` for a workspace is computed from `core/settings.effectiveWorkWeek(user, workspace)`, i.e. the user-level `time_prefs.work_days`/`work_hours`
   overridden by `workspaces.work_days`/`work_hours` when set (D-097); the portfolio `H` is the sum of the per-workspace values over each workspace's own effective week.
2. **Shares.** `workspaces.capacity_share_pct` is the standing share. Shares across non-archived workspaces must sum to
   ≤ 100 %; the remainder is shown as "unallocated / buffer" (recommended 10–20 %). Editing UI: one slider per
   workspace with a live sum; voice: "خلي المصنع ٤٠٪".
3. **Budgets.** For a period, budget(ws) = `capacity_budgets.planned_hours` if a row exists for `(user, ws,
   period_kind, period_start)`, else `share_pct × H`. Weekly rows are created at weekly-review Commit (F6.1) or by
   explicit edit ("الأسبوع ده إدي المطعم ١٠ ساعات بس"). Month and season budgets default to the sum of their weeks.
4. **Planned load** for a period = Σ `estimate_min` of open tasks with `scheduled_for` in the period or with
   `plan_entries` slots in it, + linked calendar events (F4.6) with a workspace. Missing estimates use
   `planning_prefs.default_estimate_min` and are counted separately as "unestimated" (shown, not hidden).
5. **Actual** = Σ duration of `time_entries` (F6.5) per workspace in the period, split into confirmed (manual, focus,
   calendar, confirmed inferred) and unconfirmed inferred (hatched in charts, excluded from drift alerts).
6. **Views.** (a) Capacity card on Today and on the portfolio view (F8.1): per workspace three bars — planned, budget,
   actual — with the workspace color; (b) capacity screen (أنا → تخطيط → الوقت والطاقة, route `capacity`, D-063)
   with week/month/season switch and trend over the last 8 weeks; (c) inside each workspace header: "12 / 16 h this week". All charts mirror in RTL and have a table
   alternative for screen readers.
7. **Over-commit guard.** When F5.1 plan generation, F6.1 commit or a manual schedule would push planned load above
   budget × 1.1 for a workspace, the UI shows a non-blocking warning with options: move lowest-priority items to next
   week, raise the budget, ignore. `plan.daily` receives budgets as a soft constraint.
8. **Drift alert** (`nudge_rules.kind='capacity_drift'`, max 1 per week): on the middle workday (the 4th day of the Sat–Fri week = Tuesday by default, with all 7 days
   as workdays, D-097) after 12:00, if a workspace's confirmed actual ≥ 125 % of its prorated budget or ≤ 50 % with ≥ 4 h
   budget. Text via `nudge.compose` ("المطعم واكل 14 ساعة من 10، والمصنع لسه 3 من 12"; digits rendered per
   `numerals`, Western by default, D-062). A nudge (not a ritual), so it is delivered only inside the user's nudge window (D-079, D-099) and within the D-044 budget.
9. **Multi-tenant/per-user.** Budgets are per user (`capacity_budgets.user_id`) so SaaS-later teams each have their own.
10. **Offline.** All computation is local over synced tables; budget edits are `core` commands.

**Data.** `workspaces.capacity_share_pct`, `capacity_budgets` (`period_kind` `week`/`month`/`season`, `period_start`,
`planned_hours`, `share_pct`), `time_entries`, `items` (`estimate_min`, `scheduled_for`, `status`), `plan_entries`,
`calendar_links`, `user_settings` (`time_prefs.work_hours`, `time_prefs.work_days`, `religious_prefs.prayer_buffer_min`,
`planning_prefs.default_estimate_min`, `religious_prefs.ramadan_mode`/`ramadan_profile.capacity_factor`,
`religious_features_enabled`), `calendar_overrides` (02 §2.2; behavior in E7 F7.2), `nudge_rules`, `notifications`.

**AI.** None for the math. `nudge.compose` writes drift nudges (input: workspace names and pre-rendered numbers;
numbers via placeholders, T6.1-08). `agent.chat` answers questions through read tools `capacity.get {period,
workspace_id?}` and write tool `capacity.set_budget` / `capacity.set_share` (`write` risk; changing all shares at once
is `bulk`). `review.weekly` narrates plan-vs-actual using `WeekPack` metrics.

**Edge cases.**
- Shares sum > 100 % (e.g. new workspace added at 20 %): the edit is rejected by the `core` invariant with a message
  suggesting proportional reduction. Two offline devices whose edits are each valid but together exceed 100 %: the
  server re-executes both `capacity.set_share` commands against current state (D-072); the later one is
  `reconciled` (clamped to the remaining share) and raises a conflict note.
- Decree moves a public holiday (D-041): the owner confirms the move; `H` and budgets without an override row for
  affected weeks are recomputed; existing override rows are kept and flagged "holiday moved — راجع الميزانية".
- Archived workspace with time entries: appears in history, not in current budgets.
- Week fully off (Eid): H = 0 → budgets 0, alerts suppressed.
- Work hours crossing midnight (restaurant shift 18:00–02:00): window split at day boundary correctly.
- Time zone change while travelling: periods stay in the home zone unless the user changes `user_settings.timezone`
  (then recomputed from the change date forward).
- Estimates in the future far exceed budget for a project with a fixed deadline: warning links to F8.2 conflicts.
- Personal workspace: has a share like any other (time with family is capacity too); can be excluded from alerts.

**Acceptance criteria.**
1. (M3) Given the defaults (`work_days` = all 7, work hours 09:00–21:00, D-097), `religious_features_enabled=true` (the
   owner's default, D-038), `prayer_buffer_min` 15 for each prayer, Dhuhr, Asr and Maghrib inside work hours (Isha outside),
   and no holidays, then `H(week)` = 7 × (12 h − 45 min) = 78.75 h; with `religious_features_enabled=false` or
   `features.prayer_anchors=false`, `H(week)` = 84 h. Given a configured fixture week (`work_days` = Sun, Mon, Tue, Wed, Thu, 09:00–17:00,
   Dhuhr and Asr inside), `H(week)` = 5 × (8 h − 30 min) = 37.5 h (40 h without prayer deductions).
2. (M3) Given that five-day 09:00–17:00 fixture and a confirmed Eid holiday on Sunday–Tuesday in that week, then
   `H(week)` = 2 × 7.5 h = 15 h; under the defaults the same holiday gives 4 × 11.25 h = 45 h.
3. (M3) Given shares 40/30/20 and no override row, then the restaurant's weekly budget = 0.30 × H.
4. (M3) Given an override row of 10 h for the restaurant this week, then the budget is 10 h and other weeks are unaffected.
5. (M3) Given three unestimated scheduled tasks, then planned load includes 3 × `planning_prefs.default_estimate_min` and the UI shows
   "3 unestimated".
6. (M3) Given Tuesday 12:30 and restaurant actual 9 h vs a prorated budget of 6 h, then one `capacity_drift` notification is
   created and no second one that week.
7a. (M3) Given a workspace override `workspaces.work_days` = Sat–Wed and `work_hours` 10:00–14:00 for the restaurant only, then the restaurant's `H(week)` uses `effectiveWorkWeek(user, restaurant)` (5 × its window less prayer deductions), the other workspaces use the user-level week, and the portfolio `H` equals the sum of the per-workspace values.
7. (M3) Given an edit that would make shares sum to 110 %, then the local command fails with error code
   `E_CAPACITY_SHARE_OVER_100` and nothing syncs. Given two offline edits that are valid alone but sum to 110 % after
   sync, then the later command is `reconciled` to 100 % total and a conflict note is shown.
9. (M3) Given a curated public holiday on Wednesday of a week, then `H(week)` excludes Wednesday without any owner action;
   after the owner confirms a decree move to Thursday, `H(week)` excludes Thursday instead.
8. (M3) Charts render correctly in `ar` (mirrored) and `en`, and the table alternative is announced by VoiceOver/TalkBack.
10. (M3) Given an iPad and an Android tablet (D-100), then the capacity screen shows the week list beside the three-bar
   detail and trend (adaptive two-pane), reflowing on rotation/split-view, with charts mirrored in `ar`.

**Tests.**
- Unit: `available.ts` (prayer overlap, Ramadan factor, holidays, overnight windows, DST weeks), budget resolution,
  planned load, share invariant; property test: Σ budgets ≤ H when shares ≤ 100 %.
- Integration: server command executor rejects/reconciles over-100 % shares (D-072); drift rule scheduling and rate
  limit; holiday decree-move recompute; `capacity.get` tool numbers equal SQL aggregates.
- E2E: web + mobile + tablet (iPad / Android-tablet device classes, D-100): set shares by slider and by voice, see bars update; RTL snapshot.
- Eval: agent tool suite cases for "إدي المصنع ١٥ ساعة الأسبوع ده" and capacity questions (args correctness).

**Dependencies.** F4.1, F4.6, F5.1, F5.6, F6.5, F7.2 (Ramadan factor, `calendar_overrides`, holiday list T7.2-21),
F3.2, F3.7, F8.1, F0.5.

**Milestone.** M3.

**Open questions.** None. Holiday source decided by D-041 (built-in maintained list + Hijri-computed Islamic
holidays, owner confirms decree moves).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T6.2-01 | Migration: `capacity_budgets` deterministic id + unique `(tenant_id, user_id, workspace_id, period_kind, period_start)`. No `user_settings` columns: `planning_prefs.default_estimate_min` and `religious_prefs.prayer_buffer_min`/`features` come from the M0 group schemas (T0.5-17); this task adds capacity-specific zod refinements only if needed | S | T6.1-01, T0.5-17 | M3 |
| T6.2-02 | `core/capacity/available.ts` (`work_days`/work hours per D-097, prayer breaks behind the D-038 switches, days off, `calendar_overrides` incl. curated holidays, Ramadan factor, overnight windows) | M | T6.1-02, T7.2-02, T7.2-21 | M3 |
| T6.2-03 | `core/capacity/budget.ts`: budget resolution, planned load, actual split (confirmed/unconfirmed), share invariant + error codes | M | T6.2-02, T6.5-02 | M3 |
| T6.2-04 | `core` commands `capacity.setShare`, `capacity.setBudget`; agent tools `capacity.get/set_budget/set_share` with previews | S | T6.2-03, F3.2 | M3 |
| T6.2-05 | Server command semantics (D-072, 02 §3.4 rule 4): `capacity.set_share` invariant ≤ 100 % with `reconciled` clamp + conflict note, budget period alignment | S | T6.2-03, F0.5 | M3 |
| T6.2-06 | Capacity card (Today + portfolio) and workspace header chip (`apps/mobile`, all platforms) | M | T6.2-03, F8.1 | M3 |
| T6.2-07 | Capacity screen: week/month/season switch, 8-week trend, RTL-mirrored charts, accessible table alternative | M | T6.2-06 | M3 |
| T6.2-08 | Share editor (sliders with live sum, buffer indicator) + voice entry via agent | S | T6.2-04 | M3 |
| T6.2-09 | Over-commit guard hooks in F5.1 plan generation, F6.1 commit and manual scheduling | M | T6.2-03, F5.1 | M3 |
| T6.2-10 | `capacity_drift` nudge rule: schedule, thresholds, rate limit, `nudge.compose` with placeholders | S | T6.2-03, F3.7, T6.1-08 | M3 |
| T6.2-11 | i18n ar/en strings, numeral formatting, hour/minute plural rules | S | T6.2-07, F0.3 | M3 |
| T6.2-12 | Unit + property tests for capacity math; integration tests for invariant and drift | M | T6.2-05, T6.2-10 | M3 |
| T6.2-13 | E2E (Playwright + mobile runner): share edit, budget override, over-commit warning | S | T6.2-09 | M3 |
| T6.2-14 | Agent eval cases for capacity commands and questions (≥ 8, incl. Franco/code-switch) | S | T6.2-04, T2.3-91 | M3 |
| T6.2-15 | Docs: help "Capacity budgets" (ar/en); dev doc for the capacity formulas | S | T6.2-07 | M3 |
| T6.2-16 | Native iPad / Android-tablet adaptive two-pane layout for the capacity screen and share editor, plus tablet E2E/screenshot tests (D-100, AC 10) | S | T6.2-07, T6.2-08 | M3 |

---

## F6.3 Theme days

**Goal.** Let the owner dedicate weekdays (or half-days) to specific businesses ("الحد للمصنع، الاتنين للمطعم") and
have planning, scheduling and the UI honor it.

**User stories.**
- As the owner, I set Sunday as factory day and Monday as restaurant day, so that I stop context-switching all week.
- As the owner, I say "بكرة خليه للمطعم بدل المصنع" and only tomorrow changes.
- As the owner, when someone asks for a meeting about the factory, the agent suggests factory days first.

**Behavior.**
1. **Rules.** A recurring rule = `theme_days` row with `weekday` (0 = Sunday), `workspace_id`, `label` (optional,
   e.g. "يوم المبيعات"), `part` `day`/`am`/`pm` (am/pm split at the user's midday = Dhuhr by default), `date` NULL.
   Up to 2 rows per weekday (one per part). A one-off override = same columns with `date` set; overrides win over the
   weekday rule for that date.
2. **Editing.** Week grid (7 columns, starting at `week_start` = Saturday by default (D-036), RTL order in `ar`) with workspace chips; days off
   (none by default since every day is a workday, D-097) are dimmed and assigning a business there shows a soft warning. Voice/agent: "خلي الحد والتلات للمصنع",
   "الخميس الصبح للمطعم وبعد الضهر للشخصي", "بكرة خليه للمطعم", "شيل يوم الأربع". Weekly review (F6.1) step 6
   confirms next week's themes and records overrides.
3. **Effects.**
   - `plan.daily` (F5.1) receives the theme for the day; soft constraint: ≥ 60 % of planned task minutes go to the
     themed workspace, except priority-1 items and items due within 1 day from other workspaces, which are always
     allowed. The code-side plan validator reports the theme ratio; it does not reject plans.
   - Agent scheduling: when creating events for a workspace without a fixed time (F4.6), the agent proposes slots on
     that workspace's theme days first. Events and plan blocks Dawwen creates are written only to the separate
     "Dawwen" calendar; the owner's other calendars are read for conflicts only (D-068).
   - Today screen header shows the theme chip ("النهارده: المصنع") in the workspace color; the workspace switcher
     (F4.1) can optionally pre-select the themed workspace on app open (setting, default off).
   - Calendar views (F4.5) shade theme days in the workspace color (low-alpha).
   - Theme days are **not** used as a routing prior in the capture pipeline (F2.6) so filing stays content-based.
4. **Holidays and Ramadan.** Themes stay defined; on days off they are shown but inert. In Ramadan the same rules
   apply to the Ramadan work window.
5. **Offline.** Rules are synced rows edited through `core` commands.

**Data.** `theme_days` (`date`, `part`, `deleted_at`, merged in 02 §2.7), `workspaces`, `plans`/`plan_entries` (theme ratio
in `plans.summary` metadata), `user_settings` (`time_prefs.week_start`, `time_prefs.work_days`).

**AI.** No dedicated task key. `plan.daily` consumes `theme {workspace_id, part}` in its input; `agent.chat` /
`agent.tool_use` use tools `themes.list`, `themes.set {weekday, workspace_id, part}`, `themes.override {date,
workspace_id|null, part}` (`write` risk; replacing the whole week is `bulk`). Date phrases ("بكرة", "الحد الجاي")
are resolved by F2.4.

**Edge cases.**
- Archived workspace still referenced: rule shown as "archived" and ignored by planning; prompt to reassign.
- Two overrides for the same date and part from two devices: field-level LWW; the later write wins and both are in
  `action_log`.
- `week_start` changed: grid reorders; rules are weekday-based so nothing migrates.
- Theme on a day off (only when the owner has set one, D-097) for the Personal workspace: allowed without warning.
- User in a different zone temporarily: the date of "بكرة" follows `user_settings.timezone`.

**Acceptance criteria.**
1. (M3) Given a Sunday rule for the factory, when the Sunday daily plan is generated with 6 h of candidate work across
   workspaces, then ≥ 60 % of planned minutes are factory tasks unless P1/due-tomorrow items from others exceed 40 %.
2. (M3) Given an override "tomorrow = restaurant" said on Saturday, then a `theme_days` row with `date` = Sunday exists and
   Sunday's header shows the restaurant; the following Sunday shows the factory.
3. (M3) Given am = restaurant and pm = personal on Thursday, then the header changes from restaurant to personal at Dhuhr.
4. (M3) Given a business assigned to a day off (the owner set `work_days` without that day; with the defaults no day is off, D-097), then a warning is shown and the rule is still saved when confirmed.
5. (M3) Week grid is correct and navigable by keyboard and screen reader in ar (RTL) and en.
6. (M3) Given an iPad and an Android tablet (D-100), then the week grid and rule list use the adaptive two-pane layout and survive rotation/split-view.

**Tests.**
- Unit: theme resolution for a date (rule vs override vs part, Dhuhr split), plan theme-ratio validator.
- Integration: tools `themes.set/override` with action log and undo; `plan.daily` input contains the theme.
- E2E: web + mobile + tablet (D-100) set rules in the grid and by voice; Today header and calendar shading; RTL snapshots.
- Eval: agent tool cases (8+ phrasings incl. "الحد" / "Sunday" / "el 7ad" Franco); `plan.daily` eval fixtures with
  themes (theme ratio metric added to its suite).

**Dependencies.** F4.1, F4.5, F4.6, F5.1, F5.6, F2.4, F3.2, F6.1.

**Milestone.** M3.

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T6.3-01 | Migration: `theme_days.date`, `part`, `deleted_at`; unique `(tenant_id, user_id, weekday, part) WHERE date IS NULL` and `(tenant_id, user_id, date, part)` | S | T6.1-01 | M3 |
| T6.3-02 | `core/themes/resolve.ts`: theme for date/part with overrides and Dhuhr split; commands set/override/remove | S | T6.3-01, F5.6 | M3 |
| T6.3-03 | Agent tools `themes.list/set/override` with ar/en previews | S | T6.3-02, F3.2 | M3 |
| T6.3-04 | `plan.daily` integration: theme in input, theme-ratio validator in code, ratio stored in plan summary | M | T6.3-02, F5.1 | M3 |
| T6.3-05 | Week grid editor (`apps/mobile`, phone + native tablet two-pane layout per D-100), day-off warning, RTL order, keyboard/screen-reader support | M | T6.3-02 | M3 |
| T6.3-06 | Today header theme chip, calendar shading (F4.5 views), optional switcher pre-select setting | S | T6.3-02, F4.5 | M3 |
| T6.3-07 | Agent scheduling hint: prefer theme days when proposing event slots | S | T6.3-03, F4.6 | M3 |
| T6.3-08 | i18n strings ar/en, weekday names per locale, RTL snapshots | S | T6.3-05, F0.3 | M3 |
| T6.3-09 | Tests: unit (resolution), integration (tools/undo/plan input), E2E (grid, voice, header) | M | T6.3-04, T6.3-06 | M3 |
| T6.3-10 | Eval: theme phrasing cases in agent suite; theme-ratio metric in `plan.daily` eval | S | T6.3-03, T2.3-91 | M3 |
| T6.3-11 | Docs: help "Theme days" (ar/en) | S | T6.3-05 | M3 |
| T6.3-12 | Tablet E2E/screenshot tests for the week grid (iPad + Android tablet, rotation, RTL; D-100, AC 6) | S | T6.3-05 | M3 |

---

## F6.4 Monthly letter (recap & patterns)

**Goal.** At the start of each month, deliver a short, warm letter in Egyptian Arabic (or English) that recaps the
previous month per business and names at most three patterns, each backed by numbers computed in code, with one
concrete suggestion.

**User stories.**
- As the owner, I get "جواب شهر نوفمبر" on the 1st and read it in 2 minutes, so that I see the month from above.
- As the owner, I trust every number in it, so that I act on it.
- As the owner, I can listen to it in the car, and reply by voice with what I want to change.
- As the owner, I can opt in to get it by email or on WhatsApp (to myself), so that I can read it where I already
  read long things (D-048).
- As the owner, I can turn the suggestion into a task with one tap.

**Behavior.**
1. **Period.** Gregorian calendar month in the user's zone, closed at the end of the last day (with the day boundary
   rule). The header shows both Gregorian and Hijri month names (`Intl` `islamic-umalqura`, e.g. "نوفمبر 2026 ·
   جمادى الأولى 1448" with the default Western digits, D-062 — exact Hijri label computed, not hard-coded).
2. **Aggregation.** At 00:15 on day 1 the worker job `letter.monthly.aggregate` builds a deterministic `MonthPack`:
   per workspace items created/done/cancelled, captures count and recorded minutes, time per workspace vs budget
   (F6.2), top postponed items (F5.4), goal progress deltas and starving goals (F7.4), habit adherence (F7.3),
   waiting-for opened/closed/overdue (F8.3), weekly reviews done vs skipped (F6.1), most-mentioned people (counts
   only), capture time-of-day histogram, busiest and quietest week. `metrics{}` holds every number by key.
3. **Writing.** Batch timing is the **complete-period exception** to the 03-ai §8.4 "submit ≥ 24 h before the
   deadline" rule: a letter needs the whole month's data, so it is submitted to `letter.monthly` via the OpenRouter
   Batch API after month close (right after aggregation) when allowed; if no
   result by 18:00 local on day 1 (or Batch unavailable/strict-ZDR), the job cancels the batch and runs
   synchronously. The result is validated, rendered and stored in `reviews` (`kind='monthly_letter'`). If the pack
   holds third-party titles (`provenance` `external`/`mixed`), only zero-data-retention routes are used (D-027);
   when the Batch route is not ZDR the job runs synchronously on a ZDR model, or drops those titles.
   _(Cross-file: 03-ai §8.4 must document this as its exception for jobs that need complete-period data — submit
   after close, synchronous fallback at a fixed local time (18:00 day 1 for `letter.monthly`) — and drop the
   "monthly letter submitted on the last day − 1" example.)_
4. **Structure** (`MonthlyLetter` schema): greeting; 1 paragraph per active workspace (≤ 3 sentences); "patterns"
   (≤ 3; each with `metric_keys[]` evidence and a plain-language observation, e.g. "أغلب أفكارك بتيجي بين 11 و1 بالليل
   — والتأجيل بيزيد يوم الحد"); one suggestion (`{text, as_item: {title, workspace_id, type}}`); sign-off from «دوّن»
   (D-034, «إنت»). Length ≤ 350 words. Tone setting `masri` (default, light Egyptian per D-061) or `fusha_light`
   (03-ai §5.3).
5. **Delivery.** In-app **Letters** (الرسائل) under أنا → تأمل (`dawwen://letters/:letterId`, D-063; a Today card
   on delivery day) + push "جواب الشهر وصل" at the first allowed time after ready (quiet hours, prayer windows,
   D-044 budget); the push carries the first line of the letter unless the minimal-content setting is on (D-043).
   **Off-app copies (D-048), both opt-in, default off, link-only (D-103)** (`notify_prefs.long_content_channels`): the
   message carries a generic line ("جواب الشهر وصل") and a deep link, never the letter text, by default. The monthly
   letter alone has a further opt-in `notify_prefs.monthly_letter_include_text` (default off): when on, the rendered letter
   text is included as described below. No audio is ever attached (D-103).
   - **Email** via Resend (D-020) from `dawwen.toctive.com` (D-014): the deep link plus the generic line (HTML + plain
     text, the owner's locale, no remote images, no audio); with `monthly_letter_include_text` the rendered letter is included
     too. Sent to the account's verified email only.
   - **WhatsApp-to-self** through the F9.5 outbound adapter / WhatsApp-to-self channel (T4.3-13, T3.7-08), recipient locked
     to the owner's verified number. Link-only by default on both adapters (bridge self-chat, D-058; Cloud API, D-056:
     an approved utility template with a short line and the deep link). With `monthly_letter_include_text`, the bridge sends the
     letter text in full (split at paragraph boundaries) and the Cloud API sends it only inside an open
     customer-service window (verify template rules, T6.4-17). Counts against the WhatsApp cap (D-059); when the cap is reached, WhatsApp delivery is skipped with a
     note in the Letters screen. An owner opt-out ("وقف") on any Dawwen WhatsApp channel applies to every channel of the
     tenant (Cloud API and bridge, D-088), so WhatsApp delivery stops everywhere until re-enabled in Settings. A self-addressed opt-in delivery is not an `external` send (no third-party
     recipient), so D-033's per-message confirmation does not apply.
   "Listen" button generates audio on demand via `tts.speak` with the in-envelope voice (D-105; cached by text hash,
   03-ai §8.3; never silently exceeds D-026). The suggestion has
   "اعملها تاسك" (creates an item through a `core` command; undoable).
6. **Reply.** "رد بصوتك" records a normal capture (F1.1) linked to the letter (`captures.workspace_hint_id` NULL,
   `external_ref {review_id}`) that goes through the standard pipeline, or "كلّم دوّن عن الجواب" opens an agent
   conversation seeded with the letter (kept per D-047).
7. **Quiet month.** If the month has < 5 active days (days with ≥ 1 capture or completion), no LLM call: a short
   templated note with the few numbers that exist.
8. **Budget.** Within the $50/month tenant cap (D-026, alerts at 50/80/100 %): at ≥ 80 % the cheapest chain is used
   (03-ai §8.2); at `capped` the letter waits; the Letters screen shows "paused for budget" with an owner-only
   "generate now" action.
9. **Platforms.** All clients render Markdown with the safe renderer (no remote images, 02-architecture §9.3 item 5);
   web/desktop print-friendly layout; the letter is included in exports (F0.10).

**Data.** Reads: `items`, `captures`, `time_entries`, `capacity_budgets`, `goals`, `habits`/`habit_logs`,
`delegations`, `reviews` (weekly), `people`/`item_people` (counts), `workspaces`, `user_settings`. Writes: `reviews`
(`kind='monthly_letter'`, `period_start`, `period_end`, `status`, `content` = `{pack_ref, letter_md_template,
rendered_md_ar|en, patterns[], suggestion, model, prompt_version}`, `audio_object_key` when listened),
`notifications`, `scheduled_runs`, `ai_usage`. `MonthPack` is stored in `reviews.content.pack` (server copy) and is
not re-derived on device.

**AI.**
- `letter.monthly` (03-ai §1.2, L3, batchable): input `MonthPack` (≤ 40k tokens; item titles only, no bodies);
  output `MonthlyLetter` strict schema with `{{metric_key}}` placeholders. Validation: placeholders must exist in
  `MonthPack.metrics`; free-digit check (T6.1-08); each pattern must cite ≥ 1 metric key; length caps. Failure → one
  repair → next model → templated fallback letter (numbers + headings only, flagged "simple version").
- `tts.speak` for the optional audio, with the in-envelope voice (D-105).
- Taint: titles from `provenance='external'` items are passed in a delimited data block; the letter task has no tools.
  There is no "trust this" button: external-derived items stay `external` until the owner edits them by hand (D-104).
- The `MonthPack` holds counts of people only, never person facts; sensitive facts (D-090) are excluded from AI context
  unless the owner opted that fact in (D-102), and then only on ZDR routes.

**Edge cases.**
- New user with data for only part of the month: pack covers from first activity; letter mentions "أول شهر".
- Workspace created or archived mid-month: included if it had activity.
- DST transition inside the month: durations computed from instants, not wall clock.
- User changed locale during the month: letter written in the locale at generation time; "translate" re-renders the
  other language via a second call on demand.
- Batch returns after the synchronous fallback already stored a letter: late result discarded (idempotent by
  `reviews` unique period + `status`).
- Month contains Ramadan: the letter includes a Ramadan line only when `religious_features_enabled` and
  `religious_prefs.features.ramadan_stats` are on (D-038: on for the owner, editable per feature).
- A person erased under D-053 appears in no count or name; items mentioning them carry the redacted name.
- Email or WhatsApp delivery fails (bounce, template rejected, channel down): the in-app letter is unaffected; one
  retry, then a note in the Letters screen; no fallback to another off-app channel the owner did not enable.

**Acceptance criteria.**
1. (M6) Given a month with activity, then exactly one `reviews` row with `kind='monthly_letter'` exists for that period,
   created by 18:30 local on day 1 at the latest.
2. (M6) Every number displayed equals the corresponding `MonthPack.metrics` value (automated check over the eval set and
   in integration tests).
3. (M6) Given < 5 active days, then no `ai_usage` row is written for `letter.monthly` and a templated note is delivered.
4. (M6) Given "اعملها تاسك", then one item is created with the suggested title and workspace and is undoable.
5. (M6) Given "Listen", then audio starts within the L0 TTS target (first audio < 800 ms when cached; generation
   otherwise) and is reused on second play.
6. (M6) Given budget state `capped`, then no letter call is made and the Letters screen shows the paused state.
7. (M6) Letter renders correctly in ar (RTL, Western digits by default, Arabic-Indic if set) and en on all four client
   families.
8. (M6) Given `long_content_channels` empty (default), then no email or WhatsApp message is sent for the letter. Given it
   includes `email` (and `monthly_letter_include_text` off), then exactly one Resend email with the generic line and the deep
   link, and no letter text, is sent to the verified address. Given it includes `whatsapp_self`, then on the bridge one
   self-chat message with the deep link only, and on the Cloud API one template message with the deep link, is sent
   (cost in the WhatsApp spend, D-059). Given `monthly_letter_include_text` on, then the email contains the rendered letter and
   the bridge self-chat contains the full text. No delivery ever carries audio (D-103); T6.4-17's payload-shape test asserts this on every adapter.
9. (M6) Given a `MonthPack` with forwarded-WhatsApp item titles, then the `letter.monthly` call is routed to a ZDR
   provider or the titles are absent from the request (asserted on the recorded request).

**Tests.**
- Unit: `MonthPack` builder (fixtures: empty, partial, 5 workspaces, DST month, Ramadan month); schema + placeholder
  validation; templated fallback.
- Integration: aggregate → batch (fake) → fallback at deadline → stored once; budget degrade/capped; suggestion →
  item command; reply capture link.
- Integration (delivery): fake Resend and fake WhatsApp adapter (bridge + Cloud API modes) for opt-in on/off,
  template path, cap reached, failure retry; ZDR routing assertion.
- E2E: web, mobile and tablet (iPad / Android tablet, D-100: letters list beside the letter) open letter from push deep link, listen (fake TTS), make task, RTL snapshot; Tauri smoke.
- Eval: `letter.monthly` set ≥ 12 synthetic months; auto metrics (placeholder validity, no invented numbers, length);
  LLM-judge rubric (accuracy, Egyptian naturalness, pattern usefulness); 10 % owner-rated monthly (03-ai §6.3).
  Cadence per D-029: PR smoke subset, full set (1 rep, Batch) before release / on model change.

**Dependencies.** F6.1, F6.2, F6.5, F7.1, F7.3, F7.4, F5.4, F8.3, F3.3, F1.1, F0.8, F0.10, F3.7, F9.5 (WhatsApp-to-self),
F4.3 (email digest + WhatsApp-to-self channels, T4.3-13).

**Milestone.** M6.

**Open questions.** None. Off-app delivery decided by D-048 (email and WhatsApp-to-self, both opt-in) and D-103 (link-only; the monthly letter may optionally include its text); religious
stats by D-038 (on for the owner, editable per feature).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T6.4-01 | `core/reviews/monthPack.ts` zod schema + builder (server SQL implementation in worker), metric keys | M | T6.1-02, T6.2-03 | M6 |
| T6.4-02 | Worker job `letter.monthly.aggregate` + scheduler entry (00:15 day 1), idempotent per period | S | T6.4-01 | M6 |
| T6.4-03 | Batch submit/poll/cancel + synchronous fallback at 18:00 local; late-result discard | M | T6.4-02, T0.8-91 | M6 |
| T6.4-04 | Prompt `letter.monthly` v1 + `MonthlyLetter` schema, placeholder validation, templated fallback letter | M | T6.4-01, T6.1-08 | M6 |
| T6.4-05 | Quiet-month templated note (no LLM) | S | T6.4-01 | M6 |
| T6.4-06 | Letters list (أنا → تأمل → الرسائل, routes `letters`/`letter`, D-063) + letter screen (`apps/mobile`): safe Markdown, Gregorian/Hijri header, print layout on web/desktop, Today delivery card | M | T6.4-04 | M6 |
| T6.4-07 | "Listen" via `tts.speak` with caching; car-friendly playback controls | S | T6.4-06, F3.3 | M6 |
| T6.4-08 | Suggestion → item, reply-by-voice capture link, "talk about it" agent seed | S | T6.4-06, F1.1, F3.1 | M6 |
| T6.4-09 | Notification + `nudge_rules` `monthly_letter` (D-043 content, D-044 budget); off-app delivery of the letter (link-only, D-103) through T6.4-17 when opted in (D-048) | S | T6.4-02, F3.7, T6.4-17 | M6 |
| T6.4-10 | Budget states: degrade, paused UI, owner "generate now" | S | T6.4-03, T0.8-92 | M6 |
| T6.4-11 | Include letters in export (F0.10) | S | T6.4-06, F0.10 | M6 |
| T6.4-12 | i18n ar/en, tone setting, RTL snapshots | S | T6.4-06, F0.3 | M6 |
| T6.4-13 | Unit + integration tests (pack, batch fallback, idempotency, budget) | M | T6.4-03, T6.4-10 | M6 |
| T6.4-14 | E2E (Playwright, mobile runner, Tauri smoke) | S | T6.4-08 | M6 |
| T6.4-15 | Eval set `letter.monthly` (≥ 12 months) + rubric + auto checks; PR smoke subset + full run (1 rep, Batch) before release / on model change (D-029), not nightly | M | T6.4-04, T2.3-91 | M6 |
| T6.4-16 | Docs: help "Monthly letter" (ar/en) incl. what leaves the app when email/WhatsApp delivery is on; dev doc on MonthPack and batch fallback (links 03-ai §8.4 for timing) | S | T6.4-06 | M6 |
| T6.4-17 | Shared off-app delivery for long personal content (D-048), used by F6.4, F7.5 (T7.5-09) and F7.6 (T7.6-19): `notify_prefs.long_content_channels` (`email`/`whatsapp_self`, default empty) and the monthly-letter-only `notify_prefs.monthly_letter_include_text` (default off); link-only by default, never audio (D-103); added to the 02 §2.14.2 group schema via §2.14.3 if not yet there) + Settings toggles with a plain statement of what leaves the app; `delivery.letter` service with Resend email template (ar/en, RTL, no remote images) and WhatsApp-to-self sender (link-only on both adapters; text only for the monthly letter with `monthly_letter_include_text`: bridge full text / Cloud API in-window; Cloud API utility template + deep link; template approval and service-window rules verified here (verify)); D-059 cap check; retry once; delivery log in `notifications`; **payload-shape unit test** (D-103): every adapter's outbound payload for letter/future-letter/Wrapped contains only the deep link and the generic line (plus rendered letter text only for the monthly letter with `monthly_letter_include_text`), and never audio, audio URLs, transcript, card text or images | M | T6.4-02, T4.3-13, T3.7-08, F9.5 | M6 |
| T6.4-19 | Tablet adaptive two-pane layout for Letters (list beside letter; rotation/split-view) + tablet E2E/screenshot tests (D-100) | S | T6.4-06 | M6 |
| T6.4-18 | ZDR routing for packs with third-party titles (D-027): provenance scan of `MonthPack`, ZDR-only route selection (Batch only if ZDR), title-drop fallback; recorded-request test (AC 9) | S | T6.4-03, T0.9-92 | M6 |

---

## F6.5 Time tracking (lightweight, inferred + manual)

**Goal.** Know roughly where the hours went per business with almost no effort: timers and voice for manual entries,
focus sessions automatically, and suggestions inferred from plans and calendar that the user confirms in one tap.

**User stories.**
- As the owner, I say "ابدأ تايمر على عرض أسعار المصنع" and "وقّف", so that I track without touching the phone.
- As the owner, I say "اشتغلت ساعتين الصبح على المطعم" after the fact, so that I don't need to remember to start a timer.
- As the owner, at close of day I see "يبدو إنك اشتغلت 3 ساعات على المصنع — مظبوط؟" and confirm with one tap.
- As the owner, if I forget a timer running overnight I'm asked to fix it, not silently credited 14 hours.

**Behavior.**
1. **Sources** (`time_entries.source`): `manual` (timer or retroactive), `focus` (F5.7 sessions create entries at
   session end with the session's item/workspace), `calendar` (events linked to a workspace and marked attended
   or in the past with the user as organizer/accepted, F4.6; external calendars are read-only inputs, D-068),
   `inferred` (see 4).
2. **Timer.** One running timer per user. The running timer is a `focus_sessions` row with `mode='timer'` (02 §2.7,
   shared with F5.7 focus); `time_entries` only ever hold finished spans. Start from: item detail, workspace header,
   Today, focus mode, voice/agent, desktop tray menu (M5), widgets (M5), watch complication/tile (M5, optional).
   Starting a new timer is the `timer.start` command, which ends any open session at the same instant and inserts
   its `time_entries` row in the same action group. The session is a synced row, so it shows on all devices.
3. **Retroactive.** Voice or form: "اشتغلت ساعتين الصبح على المطعم" → span resolved by F2.4 ("الصبح" = from
   `work_hours.start` or 08:00 to Dhuhr; duration fixes the length; anchored to the end of the phrase window unless an
   explicit time is given) → preview → saved as `manual`. "امبارح من ٣ لـ٥ في المصنع" → exact span.
4. **Inferred** (job `time.infer`, at close-of-day time F5.3, or at day boundary if close-day is skipped): for each
   `plan_entries` slot whose item was completed that day and which has no overlapping confirmed entry → entry with
   `confidence=0.6`, `plan_entry_id`; for calendar events not already imported → `calendar` source. Inferred entries
   are suggestions: shown hatched, excluded from capacity "confirmed actual" until `confirmed_at` is set. Confirmation
   UI: in close-the-day (F5.3) and weekly review (F6.1) as a list with "تمام كده" (confirm all), edit, or discard.
   Nothing is inferred from OS activity, screen time, location or other apps (privacy).
5. **No overlaps (confirmed).** `core` invariant: confirmed entries of a user must not overlap. Precedence on
   overlap: `manual` > `focus` > `calendar` > `inferred`; lower-precedence entries are trimmed. Because
   `time_entries` is append-only (02-architecture §3.4 rule 7), an edit or trim = insert a replacement row with
   `voids_entry_id` → the old row, in one command and one action group (undoable); reports ignore voided rows.
6. **Sync conflicts (D-072).** Commands are re-executed by `core` on the server against current state. Two devices
   start timers offline: the server executes both `timer.start` commands in arrival order; whichever session has
   the later `started_at` stays running and the other is ended at that instant (outcome `reconciled` for the second
   command, in-app note). Overlapping manual entries from two devices: the later-arriving
   `time.log` is `reconciled` by trimming (replacement row with `voids_entry_id`); user notified.
7. **Forgotten timer** (`nudge_rules.kind='timer_forgotten'`): a timer running past `work_hours.end` + 2 h, or > 8 h,
   triggers one notification ("التايمر لسه شغال على المطعم من 9 ساعات — أوقفه إمتى؟") with actions: stop now, stop at
   work end, stop at last activity (last item change in that workspace). Hard auto-stop at 16 h (server
   `timer.stop` with `reason='auto'`), the resulting entry marked `needs_review` in its note.
8. **Reports.** Under أنا → تخطيط → الوقت والطاقة → تقارير الوقت (route `time`, D-063), with a timer chip on Today.
   Per day/week/month/season by workspace → project → goal (effective goal, F7.1); simple stacked bars
   and a list; durations use `numerals` (Western by default, D-062); CSV export (and included in F0.10 export). Feeds F6.2 actuals, F6.1, F6.4, F7.4 starvation, F7.6.
9. **Day boundary.** Entries crossing the `day_rollover` point are split for daily reports only (one row stays one row).
10. **Offline.** Fully offline: commands on local SQLite; inference runs server-side and syncs down.

**Data.** `time_entries` (02 §2.7: immutable, set-once `confirmed_at`/`deleted_at`, `plan_entry_id`,
`calendar_link_id`, `focus_session_id`, `voids_entry_id`, `source`, `confidence`, `note`, `item_id`, `workspace_id`),
`focus_sessions` (`mode='timer'`, the running timer), `plan_entries`, `items`, `calendar_links`, `projects`,
`goals`, `user_settings` (`time_prefs.work_hours`, `time_prefs.day_rollover`, `planning_prefs.focus_pause_at_prayer`, `religious_prefs.prayer_buffer_min`/`features`), `nudge_rules`, `notifications`, `action_groups`/
`action_log`.

**AI.**
- No model in `time.infer` (deterministic).
- Voice: in the agent, `agent.chat` calls tools `time.start {item_id|workspace_id}`, `time.stop`, `time.log {span
  WhenSpec, workspace_id, item_id?}`, `time.report {period, group_by}`; `extract.datetime` (03-ai) parses spans when
  needed, `core/time` resolves them.
- Capture pipeline: a voice note that is only a time log ("اشتغلت ساعتين على المطعم") should create a time entry, not
  a task. This uses the `time_logs` output of `ExtractResult` (03-ai §5, behind flag `extract.time_logs`, merged;
  T6.5-15, M3); until the flag is on, such captures are filed as notes tagged `kind_hint='time_log'` (T2.3-14, M1) and the agent path is the
  supported route; T6.5-20 offers a one-time conversion of those notes). The main mic still saves the capture first
  (D-035).

**Edge cases.**
- Timer started on an item later moved to another workspace: entry keeps its own `workspace_id` (history is history);
  a one-tap "move my time too" is offered.
- Item deleted: entries remain with `item_id` pointing at a soft-deleted item until purge, then `item_id` NULL.
- Entry spanning DST change: duration from instants.
- Retroactive span in the future ("هشتغل ساعتين بكرة"): rejected for time log; agent offers to plan it instead.
- Prayer during a timer: not deducted automatically (user choice); when the D-038 switches allow prayer anchors and
  `planning_prefs.focus_pause_at_prayer` (the E5 field, reused for timers; no new key), the span is reduced at stop
  time by `religious_prefs.prayer_buffer_min[prayer]` for each prayer inside it.
- Clock skew on device: `started_at` from device clock; server rejects spans > 5 min in the future relative to server
  time and clamps.
- Desktop tray timer while app window closed: tray reads local DB; works offline.
- App lock on (D-045): the running-timer bar and notification actions (stop now) work from the notification without
  unlocking; they reveal only what the notification already shows (D-043 setting).

**Acceptance criteria.**
1. (M3) Given a running timer on device A, when a timer is started on device B (both online), then A shows B's timer
   within sync latency and A's session is ended at B's start, with its `time_entries` row inserted by the same
   command.
2. (M3) Given both offline, after both sync, then exactly one running timer exists and no confirmed entries overlap.
3. (M3) Given "اشتغلت ساعتين الصبح على المطعم" at 13:30 with Dhuhr 11:50 and work start 09:00, then a preview shows a 2 h
   span ending at or before 11:50 for the restaurant, saved on confirm as `manual`.
4. (M3) Given a completed plan slot 10:00–11:00 and no confirmed entry, then after `time.infer` an `inferred` entry of
   60 min exists, unconfirmed, excluded from confirmed actuals, and "تمام كده" sets `confirmed_at`.
5. (M3) Given a manual entry overlapping an inferred one, then the inferred entry is trimmed by inserting a replacement row
   with `voids_entry_id` in one action group; undo restores the original span.
6. (M3) Given a timer running at work end + 2 h, then exactly one `timer_forgotten` notification is sent; at 16 h the timer
   auto-stops.
7. (M3) CSV export of a month equals the report totals.
8. (M3) Timer controls are reachable by screen reader and work in RTL; durations are localized ("2 س 15 د" by default,
   "٢ س ١٥ د" with Arabic-Indic digits, D-062 / "2h 15m").
9. (M3) Given an iPad and an Android tablet (D-100), then the time-reports screen uses the adaptive two-pane layout (period/workspace
   list beside the chart and entries) and the running-timer bar stays reachable in both orientations.

**Tests.**
- Unit: overlap resolver and precedence, retroactive span resolution (Egyptian phrases, prayer anchors), forgotten
  timer rules, report aggregation (DST, day boundary).
- Integration: server command execution (D-072) for running-timer conflict (`reconciled`) and overlap trimming via
  `voids_entry_id`; `time.infer` idempotency
  (`singletonKey` per user/day) and no-duplicate with calendar import; notifications rate limit.
- E2E: web + mobile + tablet (D-100) start/stop timer, retroactive voice log (fixture), confirm inferred in close-day; Tauri tray timer
  (M5); widget and watch timer smoke (M5).
- Eval: agent tool-suite cases for time phrases (≥ 15, incl. Franco "eshtaghalt sa3teen 3al mat3am" and code-switch).

**Dependencies.** F5.3, F5.7 (`focus_sessions`), F5.1, F4.6, F2.4, F2.3 (`kind_hint`), F3.2, F3.7, F1.4, F1.5, F1.8,
F7.1, F0.5, F0.10.

**Milestone.** M3 (tray, widget and watch timers in M5).

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T6.5-01 | Migration per 02 §2.7: `time_entries` immutable columns + set-once `confirmed_at`/`deleted_at`, `plan_entry_id`, `calendar_link_id`, `focus_session_id`, `voids_entry_id` (`ended_at` NOT NULL; no running-timer index — the running timer is `focus_sessions.mode='timer'` from T5.7-01) | S | T6.1-01, T5.7-01 | M3 |
| T6.5-02 | `core/time/entries.ts`: `timer.start`/`timer.stop` (over `focus_sessions` `mode='timer'`), `time.log`/`time.edit` (replacement row with `voids_entry_id`), overlap resolver with precedence | M | T6.5-01 | M3 |
| T6.5-03 | Server command semantics (D-072, 02 §3.4 rule 4): single open session (`reconciled`), overlap trimming, future-span clamp, conflict note | M | T6.5-02, F0.5 | M3 |
| T6.5-04 | Retroactive span resolution ("الصبح", "بعد الضهر", "امبارح من ٣ لـ٥") using F2.4 resolver + prayer anchors | S | T6.5-02, F2.4 | M3 |
| T6.5-05 | Agent tools `time.start/stop/log/report` with previews; eval cases | S | T6.5-02, F3.2 | M3 |
| T6.5-06 | Worker job `time.infer` (plan slots + calendar), idempotent per user/day; confirmation semantics | M | T6.5-02, F5.1, F4.6 | M3 |
| T6.5-07 | Focus-mode integration: F5.7 session end writes `focus` entry | S | T6.5-02, F5.7 | M3 |
| T6.5-08 | Timer UI: item detail, workspace header, Today chip, running-timer bar on all clients | M | T6.5-02 | M3 |
| T6.5-09 | Confirm-inferred list component used by close-day (F5.3) and weekly review (F6.1) | S | T6.5-06, F5.3 | M3 |
| T6.5-10 | Forgotten-timer rule + notification actions + 16 h auto-stop | S | T6.5-02, F3.7, F4.3 | M3 |
| T6.5-11 | Reports screen (route `time`, أنا → تخطيط, D-063; period × workspace/project/goal), CSV export, include in F0.10 export | M | T6.5-02, F0.10 | M3 |
| T6.5-12 | Desktop tray timer menu (start recent, stop, current duration) via Tauri tray | S | T6.5-08, F1.8 | M5 |
| T6.5-13 | iOS + Android widget timer (start/stop for last 3 items) | M | T6.5-08, F1.4 | M5 |
| T6.5-14 | Watch timer (Apple Watch + Wear OS) start/stop, optional | M | T6.5-08, F1.5 | M5 |
| T6.5-15 | Proposal to 03-ai: `time_log` in `ExtractResult` (schema diff + eval cases); pipeline filing to `time_entries` once accepted | S | F2.3 | M3 |
| T6.5-16 | i18n ar/en duration formats, RTL snapshots, a11y | S | T6.5-08, F0.3 | M3 |
| T6.5-17 | Unit + integration tests (overlaps, sync conflicts, infer idempotency, forgotten timer) | M | T6.5-03, T6.5-06 | M3 |
| T6.5-18 | E2E: web + mobile timer, voice retro log, confirm inferred | S | T6.5-09 | M3 |
| T6.5-19 | Docs: help "Time tracking" (ar/en) incl. privacy statement (no OS activity tracking); dev doc for precedence | S | T6.5-11 | M3 |
| T6.5-21 | Tablet adaptive two-pane layout for time reports + running-timer bar (iPad / Android tablet, rotation/split-view) and tablet E2E/screenshot tests (D-100, AC 9) | S | T6.5-08, T6.5-11 | M3 |
| T6.5-20 | One-time backfill review of past notes tagged `kind_hint='time_log'` ("لقيت 12 ملاحظة شكلها تسجيل وقت — أحولها؟"), each conversion undoable (proposed in 04-features from review cycle 1 #6) | M | T6.5-15, T2.3-14 | M3 |

---

## Epic open questions

All E6 questions were answered by the owner on 2026-12-18; none are open.

| Former ID | Decision | Applied in |
|---|---|---|
| O-E6-01 (default weekly review slot) | **D-039**: Friday (after Jumu'ah = Dhuhr + 90 min; 14:00 when prayer anchors are off) | F6.1 Behavior 1, AC 1, T6.1-01, T6.1-06 |
| O-E6-02 (public-holiday source) | **D-041**: built-in maintained list; Islamic holidays from the Hijri calendar; owner confirms decree moves | Header, F6.2, T6.2-02, E7 T7.2-21 |
| O-E6-03 (off-app delivery of long content) | **D-048**: email and WhatsApp-to-self, both opt-in; **D-103**: link-only (monthly letter may optionally include its text), never audio | F6.4 Behavior 5, AC 8, T6.4-09, T6.4-17; E7 T7.5-09, T7.6-19 |
| O-E2-02 / O-E2-03 (week start, day boundary; used here) | **D-036** Saturday week start; **D-098** "الأسبوع الجاي" due Friday (amends D-036's Thursday rule); **D-037** Fajr rollover | Header |
| D-097, D-099, D-100, D-101, D-102, D-104, D-105 (round 3, used here) | All 7 days workdays, 09:00–21:00 default; rituals not gated by the nudge window; native tablet layouts; optional `address_gender`; sensitive facts excluded from AI by default; no trust button; TTS in-envelope voice | Header, F6.1 Behavior 1, AC 1/16/18, F6.2, F6.3, F6.4 (Behavior 5, AI), F6.5, T6.1-23, T6.2-16, T6.3-12, T6.4-19, T6.5-21 |
| D-077, D-078, D-079, D-087, D-088 (round 2, used here) | Ritual push reserved in the budget; all-device reminders with cross-device clearing; nudge window 09:00–22:00; car-mode review needs one biometric unlock at car-mode start; WhatsApp opt-out applies tenant-wide | Header (Notifications), F6.1 Behavior 1 and 5, AC 16/17, T6.1-06, T6.1-22, F6.4 Behavior 5 |
