# E6 Week & month

**Epic overview.** The daily loop (E5) keeps the owner moving; E6 makes sure he is moving the *right* businesses by the
*right* amount. Each week ends with a short voice-able review conversation that clears the inbox, looks back per
business, compares planned vs actual hours, and commits next week's focus, capacity budgets and theme days. Each
month ends with a letter that names patterns with evidence. Lightweight time tracking (manual, focus sessions,
inferred from plans and calendar) supplies the "actual" side of every comparison.

Cross-cutting rules for every feature in this epic:

- **Week definition.** A week is 7 calendar days starting on `time_prefs.week_start` (02-architecture §2.14.2, one
  field shared with E0/E2; default Saturday = `6`, weekday numbering 0 = Sunday as in `time_prefs.weekend_days {5,6}`;
  owner decision O-E2-02).
  The default Egyptian
  work week Sun–Thu is the week minus `weekend_days`. All period boundaries are computed in the user's IANA zone
  (default `Africa/Cairo`, DST-aware) by `packages/core/src/time/period.ts`.
- **Day boundary.** Activity between midnight and the rollover set by `time_prefs.day_rollover` (E2 F2.4:
  `midnight`/`fajr`, default `fajr`, owner decision O-E2-03) counts toward the previous day (late nights and
  Ramadan suhoor). The same rule is used by E2 date resolution, E5 and E7 (habits).
- **Workdays and days off.** Weekend days, confirmed public holidays and Ramadan/Eid adjustments come from the
  `calendar_overrides` table (02 §2.2 register; behavior specified in E7 F7.2) and reduce available capacity.
- **Numbers never come from the LLM.** Every count, hour or percentage shown in a review or letter is computed by code;
  generative tasks reference metrics by key and code renders them (validated, see F6.1/F6.4 AI sections).
- **ar/en, RTL.** All screens are built in `apps/mobile` (iOS, Android, web, desktop via Tauri) with `packages/ui`
  logical-direction styles; charts mirror in RTL (time axis runs right-to-left in `ar`), numerals follow
  `user_settings.numerals`.
- **Multi-business.** Every view is per-workspace or portfolio-wide; workspace color is the series color.
- **Settings live in typed groups.** Every `user_settings` field used here is either a 02 §2.2 scalar (`timezone`,
  `numerals`, `religious_features_enabled`) or a field of a 02 §2.14.2 group, validated by the group's zod schema in
  `core/settings/<group>.ts` and written only via `settings.update {group, patch}`; never a new column. Fields used by
  E6: `time_prefs.{week_start, day_rollover, weekend_days, work_hours, prayer_method}`,
  `planning_prefs.{weekly_review_slot, default_estimate_min, focus_pause_at_prayer}`,
  `religious_prefs.{prayer_buffer_min, ramadan_mode, ramadan_profile}`, `notify_prefs.quiet_hours`. A missing field
  is added to the group schema (`v` bump, upgrade-on-read) through 02 §2.14.3/§2.14.4, not by a migration.
- **Prayer deductions follow the master switch.** Capacity prayer deductions (F6.2), the review's prayer pause (F6.1)
  and timer prayer pauses (F6.5) apply only when `religious_features_enabled` is true (02 §2.2 master switch, which
  gates planner prayer blocks); with the switch off no prayer time is deducted.

### Proposed data-model additions (for the 02-architecture owner)

These are needed by E6 and are not in 02-architecture §2 yet. They are additive and follow §2.1 conventions.

| Table | Change | Used by |
|---|---|---|
| `user_settings` groups (**merged** in 02 §2.14.2; no columns) | `planning_prefs.weekly_review_slot` (`{weekday, anchor: 'time'|'isha'|'maghrib'|'asr', offset_min, time?}`), `planning_prefs.default_estimate_min` (30, the E5 field). E6's former `prayer_break_min` is retired in favour of `religious_prefs.prayer_buffer_min {fajr…isha}` (15 each), shared with the planner. | F6.1, F6.2, F6.5 |
| `theme_days` | `date date NULL` (one-off override for a specific date; NULL = recurring weekday rule), `part` enum `day`/`am`/`pm` DEFAULT `day`, `deleted_at` | F6.3 |
| `time_entries` | `ended_at` nullable (running timer), `plan_entry_id uuid NULL`, `calendar_link_id uuid NULL`, `confirmed_at timestamptz NULL` (for `inferred`), partial unique index `(tenant_id, user_id) WHERE ended_at IS NULL AND deleted_at IS NULL` | F6.5 |
| `reviews` | `status` values `scheduled`/`preparing`/`ready`/`in_progress`/`committed`/`skipped`/`failed`; `content` jsonb typed per `kind` by zod in `core`; for period kinds (`weekly`, `monthly_letter`, `yearly_wrapped`, `season_*`) id = UUIDv5 of (tenant, user, kind, `period_start`), merge policy `deterministic_id`, so an offline checklist review and the server-prepared review are one row | F6.1, F6.4 |
| `plan_entries` | for entries of a `kind='weekly'` plan (unslotted, unique per item): id = UUIDv5 of (tenant, `plan_id`, `item_id`), merge policy `deterministic_id`; daily-plan entries keep client UUIDv7 ids | F6.1 (concurrent commit) |
| `action_groups` | `source_ref` may carry `{kind:'weekly_commit', plan_id}` (checklist and agent commits alike) | F6.1 (double-commit detection) |
| `nudge_rules.kind` | add `capacity_drift`, `monthly_letter`, `timer_forgotten` | F6.2, F6.4, F6.5 |

### Eval slices requested in 03-ai §6.2 / §6.5 (for the 03-ai owner)

06-quality §3 makes eval cases + a committed baseline part of each AI feature's DoD, so every slice lands in its
feature's milestone. Cost is rough, at seed defaults and the §5.5 budgets, before the pairwise judge (verify in
T2.3-91), for 03-ai §6.5.

| Slice | N | Milestone | Owner task | Rough cost per full run (3 reps) | 03 §6.2 status |
|---|---|---|---|---|---|
| `review.weekly` (simulated multi-turn) | ≥ 20 seeded weeks | M3 | T6.1-19 | already inside the 03 §6.5 generative line | listed (owner "F6.1 owner" → T6.1-19) |
| `letter.monthly` | ≥ 12 seeded months | M6 | T6.4-15 | ≈ $4 (`anthropic/claude-sonnet-5.5`, `MonthPack` ≤ 40k in / ≈ 3k out), ≈ $2 via Batch | **add** |
| Agent tool-suite cases: capacity (T6.2-14, ≥ 8), themes (T6.3-10, ≥ 8), time phrases (T6.5-05, ≥ 15) | ≥ 31 | M3 | T6.2-14, T6.3-10, T6.5-05 | ≈ $1.5 (inside the agent suite) | **add** to the agent-suite count (T3.4-91) |

---

## F6.1 Weekly review conversation

**Goal.** Once a week, a 15–25 minute guided conversation (voice or text) clears the inbox, reviews the week per
business, and commits next week's focus, budgets and theme days, as one undoable change set.

**User stories.**
- As the owner, I get a reminder Thursday evening and can do the whole review by talking while driving or on the
  sofa, so that the week ends clean without opening five screens.
- As the owner, I see per business what got done, what moved and what died, so that I notice the business I'm
  neglecting.
- As the owner, I say "شيل دي من الأسبوع الجاي" or "خلي المصنع ١٠ ساعات بس" and the plan changes, and I approve all
  changes in one diff, so that nothing changes behind my back.
- As the owner, when I'm short on time I can do a 5-minute quick review, so that skipping is not all-or-nothing.
- As the owner, I can do the review offline as a checklist, so that a bad connection does not kill the habit.

**Behavior.**
1. **Schedule.** A `nudge_rules` row of kind `weekly_review` (created at onboarding, editable) fires at
   `planning_prefs.weekly_review_slot`. Default: last workday of the week (Thursday with Fri/Sat weekend) at Isha + 45
   min (computed via `core/time/prayer.ts`); alternatives offered in Settings: Friday after Jumu'ah (Dhuhr + 90 min),
   Saturday morning, any fixed time. Reminder push at slot; if not started, one follow-up the next day at the same
   anchor; after that the review is marked `skipped` and the next week's review opens with a 2-minute "catch-up"
   step. Max 2 reminders per week (principle 7). Quiet hours and the post-adhan window (02-architecture §7.1) apply.
2. **Preparation.** At slot − 2 h the worker job `review.weekly.prepare` builds a deterministic `WeekPack` (see Data)
   and stores it in `reviews.content.pack` (`status='ready'`). The opening message is generated at that time by
   `review.weekly` so the first turn is instant. If preparation fails the review still opens in checklist mode.
3. **Steps** (state machine in `core/reviews/weekly.ts`; the current step is persisted in `reviews.content.step` so the
   review can be paused and resumed on any device):
   1. **Clear** — counts of `captures.processing_state='needs_review'`, unconfirmed `extraction_items`, items with
      `status='inbox'`, failed captures. The agent proposes filings in batches of ≤ 10 ("دي ٧ حاجات من الواتساب، أحطها
      كلها في المطعم؟"). The user can defer the rest ("سيبهم للأسبوع الجاي").
   2. **Look back** (per workspace, ordered by `capacity_share_pct` desc): done / moved / dropped counts, top 3 wins,
      items postponed ≥ 3 times (F5.4), decisions taken (items `type='decision'`). One question per workspace max
      ("ليه عرض الأسعار بتاع المصنع اتأجل ٤ مرات؟"); the answer is stored as a review note, never forced.
   3. **Waiting-for** (F8.3): overdue `delegations`; the agent proposes follow-ups. Sending any message is an
      `external` tool call and always needs explicit confirmation (02-architecture §5.3); follow-up proposals derived
      from tainted (WhatsApp/email) content show the source text.
   4. **Goals** (F7.1/F7.4): season and monthly goal progress vs pace, starving goals and orphan ratio from the latest
      `goals.health` run. Actions: link orphans, pause/drop a goal, pick a weekly focus for a starving goal.
   5. **Capacity** (F6.2): planned vs budget vs actual per workspace for the closing week; proposed budgets for next
      week (default = shares × available hours, adjusted for holidays/Ramadan).
   6. **Look ahead**: next week's calendar events (F4.6), deadlines in the next 14 days, holidays and Ramadan/Eid
      days from `calendar_overrides`, theme days (F6.3) for next week.
   7. **Commit**: weekly focus per workspace (`goals` with `level='weekly'`, soft cap 3 per workspace and 7 total; a
      warning, not a block), next-week `capacity_budgets` (`period_kind='week'`), theme-day changes, items scheduled
      into the week (`plans` `kind='weekly'` + `plan_entries` without slots), items dropped (`status='cancelled'`) or
      moved to `someday`. All changes are shown as **one diff** (ar/en) and executed as **one `action_groups` row**
      (`source='agent'`), so "رجّع اللي عملته" undoes the whole commit. Risk level: `bulk` → confirmation required.
   8. **Close**: a 3–5 line summary (stored in `reviews.content.summary`), optional spoken summary (F3.3), and the
      morning brief (F5.2) of the first workday of the new week leads with the weekly focus.
4. **Quick review (5 min).** Steps 1 (counts only, no filing), 5 and 7 with defaults pre-filled ("نفس ميزانية الأسبوع
   اللي فات؟ وأهم ٣ حاجات دول؟"). Entry: "مراجعة سريعة" button or the user saying "معنديش وقت".
5. **Voice.** The conversation runs on the agent runtime (`agent_conversations.channel='voice'` or `'app'`, linked via
   `reviews.conversation_id`). Push-to-talk and hands-free (F1.1, F1.9) both work; replies can be spoken (F3.3).
   Understood phrases include: "الأسبوع ده كان زحمة", "عدّي على دي", "أجّلها للأسبوع اللي بعده", "خليها someday",
   "إيه اللي اتأخر في المطعم؟", "الحد للمصنع والاتنين للمطعم", "خلّص", "كمّل بعدين". Date phrases go through F2.4.
6. **Checklist mode (offline / no AI / budget capped).** The same steps rendered as deterministic screens computed on
   device from synced data (`items`, `plans`, `time_entries`, `goals`, `capacity_budgets`); writes go through local
   `core` commands and sync later. No LLM calls. Reachable from the review screen at any time.
7. **Scope.** Default portfolio-wide; the user can limit a review to one workspace ("راجع المطعم بس"). The `plans`
   weekly row is per user (not per workspace); per-workspace focus is expressed by `goals.workspace_id`.
8. **Platforms.** Phone: full-screen conversation with a collapsible data sheet per step. Web/desktop: two panes
   (conversation + live data panel; panes swap sides in RTL). Desktop tray shows "Weekly review due". Watch/widgets:
   reminder only (no review UI).
9. **Past reviews** are listed under Reviews (search, open read-only, compare two weeks).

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
  compact projections (id, title, workspace, priority, dates) capped at 40 per list with "and N more".

**AI.**
- `review.weekly` (03-ai §1.2, L0 per turn, $$$): input `WeekPack` + conversation; output streamed messages plus, at
  Commit, a structured `WeeklyReviewProposal` = `{focus[] {workspace_id, goal_id|null, title}, budgets[]
  {workspace_id, minutes}, theme_changes[] {weekday|date, workspace_id, part}, schedule[] {item_id, date|null},
  drop[] {item_id, to: 'cancelled'|'someday'}, follow_ups[] {delegation_id, draft_text}, insights[] (≤ 3, each with
  metric_keys[])}`. Strict structured output; on schema failure one repair retry, then next model in chain, then the
  proposal step falls back to checklist mode for Commit.
- Writes happen only through agent tools (`plans.*`, `goals.*`, `capacity.set_budget`, `themes.set`, `items.*`,
  `delegations.follow_up`), never directly from model output; the Commit diff is generated from the tool previews.
- **Numbers.** Free text may only contain numbers via `{{metric_key}}` placeholders that exist in `WeekPack.metrics`;
  the renderer substitutes localized values. A post-check rejects free digits (Latin `0-9` and Arabic-Indic `٠-٩`)
  outside placeholders except in quoted item titles → repair retry.
- Taint: if the pack contains `provenance='external'` items, the turn is tainted (02-architecture §9.3): bulk and
  external tools need confirmation showing the originating content; auto-whitelists never apply.
- Opening message: generated in `review.weekly.prepare` with the same task key.
- Budget state `capped` (03-ai §8.2): AI steps disabled, checklist mode offered with an explanation.

**Edge cases.**
- Week with zero activity (travel, illness): skip look-back questions, offer "أسبوع راحة؟" which marks the review
  `committed` with only next-week budgets.
- User starts the review on Saturday (after week end): the pack still covers the closed week; "next week" means the
  current week.
- Review resumed on another device mid-step: step state comes from `reviews.content.step` via sync; an in-flight
  agent turn is re-fetched from `agent_messages`.
- Two devices commit concurrently (typically one offline in checklist mode). Each device runs the Commit as a local
  `core` command; the server sees only row-level CRUD ops (02-architecture §3.4), so there is **no amend diff** and
  no command-level merge. Actual behavior:
  - `plans` (`kind='weekly'`) has a deterministic UUIDv5 id per (tenant, user, kind, `period_start`) → both commits
    write the same row; field-level LWW by server arrival order, so the **later-arriving commit wins per field**
    (`status`, `summary`).
  - `capacity_budgets` (deterministic id per user/workspace/period) and `items` fields (`status`, `scheduled_for`)
    converge the same way: later arrival wins per field. A drop on one device vs a schedule on the other of the same
    item resolves per field; a soft delete beats a concurrent edit (§3.4 rule 5).
  - Weekly `plan_entries` use the proposed deterministic id per (plan, item) (see data-model additions) → the same
    item scheduled on both devices is one row, not two. Weekly focus `goals` and `theme_days` overrides have
    client ids → both devices' rows survive (possible duplicate focus).
  - After sync, a deterministic client check (`core/reviews/weekly.ts` `detectDoubleCommit`) sees two non-undone
    commit `action_groups` (`source_ref = {kind:'weekly_commit', plan_id}`) for the same deterministic weekly plan
    id and raises an in-app **conflict note** ("الأسبوع اتقفل من جهازين — راجع الفرق") listing per-field winners
    and duplicate focus goals, with a one-tap dedupe proposal applied as one undoable action group. Nothing is merged silently beyond LWW.
  - Open question pending (engineering, 02-architecture §3.4 owner): if §3.4 adopts command upload or a server
    invariant pass for `plans`, the second commit can instead be turned into a server-side amend diff; until then
    the behavior above is normative.
- Items edited during the review by the pipeline (new capture filed): the Commit diff is recomputed before confirm.
- A user-locked field (`items.user_locked_fields`) is in a proposal: shown as a suggestion, not applied silently.
- Holiday-heavy week (Eid): available hours may be ~0; budgets default to 0 and focus is optional.
- Ramadan active: pack and budgets use the Ramadan profile (F7.2).
- Prayer time falls inside the review: the app offers "نكمّل بعد الصلاة؟" pause at adhan if `religious_features_enabled`
  and `planning_prefs.focus_pause_at_prayer` (the E5 focus preference, reused; no separate review key); resume restores
  the step.
- Very large inbox (> 200): Clear step offers "file all at suggested places" as a single bulk confirm, or defer.
- Model invents an item id: tool input validation rejects unknown ids; the turn continues with an error part.

**Acceptance criteria.**
1. Given default settings in `Africa/Cairo` with weekend Fri/Sat, when Isha is at 19:05 on Thursday, then the
   weekly-review reminder fires at 19:50 local, and at most one follow-up is sent.
2. Given a prepared review, when the user opens it, then the first assistant message is visible in < 1 s (served from
   `reviews.content`) and the step indicator shows 8 steps (3 in quick mode).
3. Given a week where Workspace A has 3 done and 2 postponed-3+ items, when step 2 runs, then the numbers shown equal
   the SQL counts in `WeekPack.metrics` exactly in both `ar` (Arabic-Indic numerals if configured) and `en`.
4. Given the user approves the Commit diff with 4 focus goals, 3 budgets and 9 rescheduled items, then exactly one
   `action_groups` row exists for it, and undo restores all previous values (verified per field).
5. Given the user rejects the Commit diff, then no domain rows change and the review stays `in_progress`.
6. Given no network and no concurrent commit from another device, when the user opens the review, then checklist
   mode loads from local data and its commit syncs once online, producing the same rows as an AI-led commit with the
   same choices.
7. Given a follow-up WhatsApp proposal, then nothing is sent until the user confirms that specific message.
8. Given a model reply containing a free number not from `WeekPack.metrics`, then the reply is repaired or the number
   is not displayed (eval-asserted).
9. Given a review paused at step 4 on the phone, when it is opened on desktop, then it resumes at step 4.
10. All review screens pass the RTL snapshot suite and screen-reader labels exist in `ar` and `en`.
11. Given device A (offline, checklist) and device B (online) both commit the same week with different budgets for
   Workspace A and the same item scheduled on both, when A syncs after B, then: one `plans` row and one
   `plan_entries` row for that item exist, each conflicting field holds A's value (later arrival), and both devices
   show the double-commit conflict note within one sync cycle; no amend diff is generated.

**Tests.**
- Unit: step state machine; `WeekPack` builder (fixtures for empty week, holiday week, Ramadan week, 5 workspaces);
  placeholder renderer and free-digit detector (Latin + Arabic-Indic); slot computation from prayer anchors incl. DST
  change weeks; diff builder.
- Integration (Testcontainers Postgres + fake AI provider): prepare job idempotency (`singletonKey`), commit as one
  action group, undo, taint propagation, concurrent commit →
  per-field LWW + conflict note (no amend), budget `capped` → checklist.
- E2E: web (Playwright) full review with fake AI incl. RTL; iOS/Android (mobile E2E runner per 06-quality) quick
  review by text and by voice with recorded audio fixture; desktop (Tauri) smoke: open from tray notification.
- Eval: `review.weekly` set of ≥ 20 seeded weeks (Arabic + English, code-switching, tainted content): tool-call
  correctness on Commit, no-invented-numbers check (automatic), LLM-judge rubric for Egyptian tone and brevity
  (03-ai §6.3); must-confirm cases for follow-ups.

**Dependencies.** F3.1, F3.2, F3.3, F3.4, F3.7, F4.1, F4.2, F4.6, F5.1, F5.2, F5.3, F5.4, F5.6, F6.2, F6.3, F6.5,
F7.1, F7.4, F8.3, F0.3, F0.5, F0.8.

**Milestone.** M3.

**Open questions.** O-E6-01 (default weekly review slot); week start itself is O-E2-02.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T6.1-01 | Migration: `reviews.status` values; sync stream + client schema regen. Settings: confirm/extend the `planning_prefs` zod schema with `weekly_review_slot` (shape above, default computed from `weekend_days`) — no `user_settings` column (`time_prefs.week_start`/`day_rollover` come from T0.4-02/T0.5-16) | S | F0.5, T0.5-16 | M3 |
| T6.1-02 | `core/time/period.ts`: week/month/season boundaries with `week_start`, `day_rollover`, zone, DST; table tests (reuses F2.4 rollover helper) | M | T6.1-01, T2.4-02 | M3 |
| T6.1-03 | `core/reviews/weekPack.ts` zod schema + builder (pure, over a `Repo`), metric-key map, 40-item caps | M | T6.1-02, T6.2-03 | M3 |
| T6.1-04 | `core/reviews/weekly.ts` step state machine (full + quick), resume semantics | S | T6.1-03 | M3 |
| T6.1-05 | Worker job `review.weekly.prepare` (scheduled at slot − 2 h via `scheduled_runs`), stores pack + opening message, idempotent | M | T6.1-03, T0.9-92 | M3 |
| T6.1-06 | `nudge_rules` `weekly_review` default rule, slot resolution from prayer anchors, reminder + single follow-up, skip handling | S | T6.1-02, F3.7 | M3 |
| T6.1-07 | Prompt `review.weekly` v1 (English instructions, Egyptian examples), `WeeklyReviewProposal` schema, placeholder contract | M | T6.1-03 | M3 |
| T6.1-08 | Placeholder renderer + free-digit post-check (Latin and Arabic-Indic) shared by E6/E7 generative outputs (`packages/ai/src/render/metrics.ts`) | S | T0.9-92 | M3 |
| T6.1-09 | Agent tools for review: `plans.commit_week`, `capacity.set_budget`, `themes.set`, `goals.set_weekly_focus`; risk levels; previews ar/en | M | F3.2, T6.2-04, T6.3-03 | M3 |
| T6.1-10 | Commit diff builder + single action group execution + undo; recompute-before-confirm; user-locked fields as suggestions | M | T6.1-09, F3.4 | M3 |
| T6.1-11 | Review conversation screen (`apps/mobile`): step indicator, data sheet per step, voice PTT/hands-free, spoken replies, pause/resume | L | T6.1-04, F3.1, F3.3 | M3 |
| T6.1-12 | Web/desktop two-pane layout + RTL pane swap; desktop tray "review due" entry | M | T6.1-11, F1.8 | M3 |
| T6.1-13 | Checklist mode (offline, no AI): deterministic step screens + local commit via `core` commands | L | T6.1-04, T6.1-10 | M3 |
| T6.1-14 | Reviews history list, read-only view, compare two weeks | M | T6.1-11 | M3 |
| T6.1-15 | Waiting-for step: follow-up proposals through F8.3/F9.5 tools with external confirmation and taint display | S | T6.1-09, F8.3 | M4 |
| T6.1-16 | i18n: all review strings ar/en (ICU plurals for Arabic dual/few/many), RTL snapshots, a11y labels | M | T6.1-11, F0.3 | M3 |
| T6.1-17 | Integration tests: prepare idempotency, commit/undo, concurrent commit (deterministic plan/entry ids, per-field LWW, conflict note; AC 11), taint, budget-capped fallback | M | T6.1-10, T6.1-13 | M3 |
| T6.1-18 | E2E: Playwright full review (ar + en), mobile quick review by voice fixture, Tauri smoke | M | T6.1-12, T6.1-13 | M3 |
| T6.1-19 | Eval set `review.weekly` (≥ 20 seeded weeks) + rubric + auto no-invented-numbers metric; add to nightly | M | T6.1-07, T2.3-91 | M3 |
| T6.1-20 | Docs: user help "The weekly review" (ar/en); dev doc for `WeekPack`, placeholders, review states | S | T6.1-11 | M3 |
| T6.1-21 | Double-commit handling: deterministic ids for weekly `plans`/`plan_entries`/`reviews` (with the 02 owner), `weekly_commit` `source_ref`, `detectDoubleCommit` + conflict note + dedupe proposal; revisit if 02 §3.4 adds command upload (server amend) | M | T6.1-10, T6.1-13, F0.5 | M3 |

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
   `religious_prefs.prayer_buffer_min[prayer]` for each prayer falling inside it (only when `religious_features_enabled`)
   − fixed personal blocks marked `busy` on calendars without a workspace),
   excluding `time_prefs.weekend_days` and confirmed days off in `calendar_overrides`; multiplied by the Ramadan capacity factor on
   Ramadan days (F7.2). Computed by `core/capacity/available.ts`; deterministic and offline.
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
   actual — with the workspace color; (b) capacity screen with week/month/season switch and trend over the last 8
   weeks; (c) inside each workspace header: "12 / 16 h this week". All charts mirror in RTL and have a table
   alternative for screen readers.
7. **Over-commit guard.** When F5.1 plan generation, F6.1 commit or a manual schedule would push planned load above
   budget × 1.1 for a workspace, the UI shows a non-blocking warning with options: move lowest-priority items to next
   week, raise the budget, ignore. `plan.daily` receives budgets as a soft constraint.
8. **Drift alert** (`nudge_rules.kind='capacity_drift'`, max 1 per week): on the middle workday (default Tuesday with
   Sun–Thu) after 12:00, if a workspace's confirmed actual ≥ 125 % of its prorated budget or ≤ 50 % with ≥ 4 h
   budget. Text via `nudge.compose` ("المطعم واكل ١٤ ساعة من ١٠، والمصنع لسه ٣ من ١٢").
9. **Multi-tenant/per-user.** Budgets are per user (`capacity_budgets.user_id`) so SaaS-later teams each have their own.
10. **Offline.** All computation is local over synced tables; budget edits are `core` commands.

**Data.** `workspaces.capacity_share_pct`, `capacity_budgets` (`period_kind` `week`/`month`/`season`, `period_start`,
`planned_hours`, `share_pct`), `time_entries`, `items` (`estimate_min`, `scheduled_for`, `status`), `plan_entries`,
`calendar_links`, `user_settings` (`time_prefs.work_hours`, `time_prefs.weekend_days`, `religious_prefs.prayer_buffer_min`,
`planning_prefs.default_estimate_min`, `religious_prefs.ramadan_mode`/`ramadan_profile.capacity_factor`,
`religious_features_enabled`), `calendar_overrides` (02 §2.2; behavior in E7 F7.2), `nudge_rules`, `notifications`.

**AI.** None for the math. `nudge.compose` writes drift nudges (input: workspace names and pre-rendered numbers;
numbers via placeholders, T6.1-08). `agent.chat` answers questions through read tools `capacity.get {period,
workspace_id?}` and write tool `capacity.set_budget` / `capacity.set_share` (`write` risk; changing all shares at once
is `bulk`). `review.weekly` narrates plan-vs-actual using `WeekPack` metrics.

**Edge cases.**
- Shares sum > 100 % (e.g. new workspace added at 20 %): the edit is rejected by the `core` invariant with a message
  suggesting proportional reduction; sync applier enforces the same invariant.
- Archived workspace with time entries: appears in history, not in current budgets.
- Week fully off (Eid): H = 0 → budgets 0, alerts suppressed.
- Work hours crossing midnight (restaurant shift 18:00–02:00): window split at day boundary correctly.
- Time zone change while travelling: periods stay in the home zone unless the user changes `user_settings.timezone`
  (then recomputed from the change date forward).
- Estimates in the future far exceed budget for a project with a fixed deadline: warning links to F8.2 conflicts.
- Personal workspace: has a share like any other (time with family is capacity too); can be excluded from alerts.

**Acceptance criteria.**
1. Given work hours Sun–Thu 09:00–17:00, weekend Fri/Sat, `religious_features_enabled=true`,
   `prayer_buffer_min` 15 for each prayer, Dhuhr and Asr inside work hours, and no holidays, then `H(week)` =
   5 × (8 h − 30 min) = 37.5 h; with `religious_features_enabled=false`, `H(week)` = 40 h.
2. Given a confirmed Eid holiday on Sunday–Tuesday in that week, then `H(week)` = 2 × 7.5 h = 15 h.
3. Given shares 40/30/20 and no override row, then the restaurant's weekly budget = 0.30 × H.
4. Given an override row of 10 h for the restaurant this week, then the budget is 10 h and other weeks are unaffected.
5. Given three unestimated scheduled tasks, then planned load includes 3 × `planning_prefs.default_estimate_min` and the UI shows
   "3 unestimated".
6. Given Tuesday 12:30 and restaurant actual 9 h vs a prorated budget of 6 h, then one `capacity_drift` notification is
   created and no second one that week.
7. Given an edit that would make shares sum to 110 %, then the local command fails with error code
   `E_CAPACITY_SHARE_OVER_100` and nothing syncs.
8. Charts render correctly in `ar` (mirrored) and `en`, and the table alternative is announced by VoiceOver/TalkBack.

**Tests.**
- Unit: `available.ts` (prayer overlap, Ramadan factor, holidays, overnight windows, DST weeks), budget resolution,
  planned load, share invariant; property test: Σ budgets ≤ H when shares ≤ 100 %.
- Integration: sync applier rejects over-100 % shares; drift rule scheduling and rate limit; `capacity.get` tool
  numbers equal SQL aggregates.
- E2E: web + mobile: set shares by slider and by voice, see bars update; RTL snapshot.
- Eval: agent tool suite cases for "إدي المصنع ١٥ ساعة الأسبوع ده" and capacity questions (args correctness).

**Dependencies.** F4.1, F4.6, F5.1, F5.6, F6.5, F7.2 (Ramadan factor, `calendar_overrides`), F3.2, F3.7, F8.1, F0.5.

**Milestone.** M3.

**Open questions.** O-E6-02 (public-holiday data source; shared with F7.2).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T6.2-01 | Migration: `capacity_budgets` unique `(tenant_id, user_id, workspace_id, period_kind, period_start)`. No `user_settings` columns: `planning_prefs.default_estimate_min` and `religious_prefs.prayer_buffer_min` come from the M0 group schemas (T0.5-16); this task adds capacity-specific zod refinements only if needed | S | T6.1-01, T0.5-16 | M3 |
| T6.2-02 | `core/capacity/available.ts` (work hours, prayer breaks, weekend, `calendar_overrides`, Ramadan factor, overnight windows) | M | T6.1-02, T7.2-02 | M3 |
| T6.2-03 | `core/capacity/budget.ts`: budget resolution, planned load, actual split (confirmed/unconfirmed), share invariant + error codes | M | T6.2-02, T6.5-02 | M3 |
| T6.2-04 | `core` commands `capacity.setShare`, `capacity.setBudget`; agent tools `capacity.get/set_budget/set_share` with previews | S | T6.2-03, F3.2 | M3 |
| T6.2-05 | Sync applier invariant: shares ≤ 100 %, budget period alignment | S | T6.2-03, F0.5 | M3 |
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
2. **Editing.** Week grid (7 columns, starting at `week_start`, RTL order in `ar`) with workspace chips; weekend
   days are dimmed and assigning a business there shows a soft warning. Voice/agent: "خلي الحد والتلات للمصنع",
   "الخميس الصبح للمطعم وبعد الضهر للشخصي", "بكرة خليه للمطعم", "شيل يوم الأربع". Weekly review (F6.1) step 6
   confirms next week's themes and records overrides.
3. **Effects.**
   - `plan.daily` (F5.1) receives the theme for the day; soft constraint: ≥ 60 % of planned task minutes go to the
     themed workspace, except priority-1 items and items due within 1 day from other workspaces, which are always
     allowed. The code-side plan validator reports the theme ratio; it does not reject plans.
   - Agent scheduling: when creating events for a workspace without a fixed time (F4.6), the agent proposes slots on
     that workspace's theme days first.
   - Today screen header shows the theme chip ("النهارده: المصنع") in the workspace color; the workspace switcher
     (F4.1) can optionally pre-select the themed workspace on app open (setting, default off).
   - Calendar views (F4.5) shade theme days in the workspace color (low-alpha).
   - Theme days are **not** used as a routing prior in the capture pipeline (F2.6) so filing stays content-based.
4. **Holidays and Ramadan.** Themes stay defined; on days off they are shown but inert. In Ramadan the same rules
   apply to the Ramadan work window.
5. **Offline.** Rules are synced rows edited through `core` commands.

**Data.** `theme_days` (with proposed `date`, `part`, `deleted_at`), `workspaces`, `plans`/`plan_entries` (theme ratio
in `plans.summary` metadata), `user_settings` (`time_prefs.week_start`, `time_prefs.weekend_days`).

**AI.** No dedicated task key. `plan.daily` consumes `theme {workspace_id, part}` in its input; `agent.chat` /
`agent.tool_use` use tools `themes.list`, `themes.set {weekday, workspace_id, part}`, `themes.override {date,
workspace_id|null, part}` (`write` risk; replacing the whole week is `bulk`). Date phrases ("بكرة", "الحد الجاي")
are resolved by F2.4.

**Edge cases.**
- Archived workspace still referenced: rule shown as "archived" and ignored by planning; prompt to reassign.
- Two overrides for the same date and part from two devices: field-level LWW; the later write wins and both are in
  `action_log`.
- `week_start` changed: grid reorders; rules are weekday-based so nothing migrates.
- Theme on a weekend day for the Personal workspace: allowed without warning.
- User in a different zone temporarily: the date of "بكرة" follows `user_settings.timezone`.

**Acceptance criteria.**
1. Given a Sunday rule for the factory, when the Sunday daily plan is generated with 6 h of candidate work across
   workspaces, then ≥ 60 % of planned minutes are factory tasks unless P1/due-tomorrow items from others exceed 40 %.
2. Given an override "tomorrow = restaurant" said on Saturday, then a `theme_days` row with `date` = Sunday exists and
   Sunday's header shows the restaurant; the following Sunday shows the factory.
3. Given am = restaurant and pm = personal on Thursday, then the header changes from restaurant to personal at Dhuhr.
4. Given a weekend assignment for a business, then a warning is shown and the rule is still saved when confirmed.
5. Week grid is correct and navigable by keyboard and screen reader in ar (RTL) and en.

**Tests.**
- Unit: theme resolution for a date (rule vs override vs part, Dhuhr split), plan theme-ratio validator.
- Integration: tools `themes.set/override` with action log and undo; `plan.daily` input contains the theme.
- E2E: web + mobile set rules in the grid and by voice; Today header and calendar shading; RTL snapshots.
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
| T6.3-05 | Week grid editor (`apps/mobile`), weekend warning, RTL order, keyboard/screen-reader support | M | T6.3-02 | M3 |
| T6.3-06 | Today header theme chip, calendar shading (F4.5 views), optional switcher pre-select setting | S | T6.3-02, F4.5 | M3 |
| T6.3-07 | Agent scheduling hint: prefer theme days when proposing event slots | S | T6.3-03, F4.6 | M3 |
| T6.3-08 | i18n strings ar/en, weekday names per locale, RTL snapshots | S | T6.3-05, F0.3 | M3 |
| T6.3-09 | Tests: unit (resolution), integration (tools/undo/plan input), E2E (grid, voice, header) | M | T6.3-04, T6.3-06 | M3 |
| T6.3-10 | Eval: theme phrasing cases in agent suite; theme-ratio metric in `plan.daily` eval | S | T6.3-03, T2.3-91 | M3 |
| T6.3-11 | Docs: help "Theme days" (ar/en) | S | T6.3-05 | M3 |

---

## F6.4 Monthly letter (recap & patterns)

**Goal.** At the start of each month, deliver a short, warm letter in Egyptian Arabic (or English) that recaps the
previous month per business and names at most three patterns, each backed by numbers computed in code, with one
concrete suggestion.

**User stories.**
- As the owner, I get "جواب شهر نوفمبر" on the 1st and read it in 2 minutes, so that I see the month from above.
- As the owner, I trust every number in it, so that I act on it.
- As the owner, I can listen to it in the car, and reply by voice with what I want to change.
- As the owner, I can turn the suggestion into a task with one tap.

**Behavior.**
1. **Period.** Gregorian calendar month in the user's zone, closed at the end of the last day (with the day boundary
   rule). The header shows both Gregorian and Hijri month names (`Intl` `islamic-umalqura`, e.g. "نوفمبر ٢٠٢٦ ·
   جمادى الأولى ١٤٤٨" — exact Hijri label computed, not hard-coded).
2. **Aggregation.** At 00:15 on day 1 the worker job `letter.monthly.aggregate` builds a deterministic `MonthPack`:
   per workspace items created/done/cancelled, captures count and recorded minutes, time per workspace vs budget
   (F6.2), top postponed items (F5.4), goal progress deltas and starving goals (F7.4), habit adherence (F7.3),
   waiting-for opened/closed/overdue (F8.3), weekly reviews done vs skipped (F6.1), most-mentioned people (counts
   only), capture time-of-day histogram, busiest and quietest week. `metrics{}` holds every number by key.
3. **Writing.** Batch timing follows 03-ai §8.4 (single source of truth): submitted to `letter.monthly` via the
   OpenRouter Batch API after month close (right after aggregation, so the data is complete) when allowed; if no
   result by 18:00 local on day 1 (or Batch unavailable/strict-ZDR), the job cancels the batch and runs
   synchronously. The result is validated, rendered and stored in `reviews` (`kind='monthly_letter'`).
   _(Cross-file: 03-ai §8.4 must state "post-close submission, synchronous fallback at 18:00 local on day 1" for
   `letter.monthly`; it still says "last day − 1" until its owner applies review cycle 1 finding #1.)_
4. **Structure** (`MonthlyLetter` schema): greeting; 1 paragraph per active workspace (≤ 3 sentences); "patterns"
   (≤ 3; each with `metric_keys[]` evidence and a plain-language observation, e.g. "أغلب أفكارك بتيجي بين ١١ و١ بالليل
   — والتأجيل بيزيد يوم الحد"); one suggestion (`{text, as_item: {title, workspace_id, type}}`); sign-off. Length
   ≤ 350 words. Tone setting `masri` (default) or `fusha_light` (03-ai §5.3).
5. **Delivery.** In-app Letters inbox (Reviews → Letters) + push "جواب الشهر وصل" at the first allowed time after
   ready (quiet hours, prayer windows). Optional email copy (O-E6-03). "Listen" button generates audio on demand via
   `tts.speak` (cached by text hash, 03-ai §8.3). The suggestion has "اعملها تاسك" (creates an item through a `core`
   command; undoable).
6. **Reply.** "رد بصوتك" records a normal capture (F1.1) linked to the letter (`captures.workspace_hint_id` NULL,
   `external_ref {review_id}`) that goes through the standard pipeline, or "كلّم Dawwen عن الجواب" opens an agent
   conversation seeded with the letter.
7. **Quiet month.** If the month has < 5 active days (days with ≥ 1 capture or completion), no LLM call: a short
   templated note with the few numbers that exist.
8. **Budget.** At ≥ 80 % the cheapest chain is used (03-ai §8.2); at `capped` the letter waits; the Letters inbox
   shows "paused for budget" with an owner-only "generate now" action.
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
- `tts.speak` for the optional audio.
- Taint: titles from `provenance='external'` items are passed in a delimited data block; the letter task has no tools.

**Edge cases.**
- New user with data for only part of the month: pack covers from first activity; letter mentions "أول شهر".
- Workspace created or archived mid-month: included if it had activity.
- DST transition inside the month: durations computed from instants, not wall clock.
- User changed locale during the month: letter written in the locale at generation time; "translate" re-renders the
  other language via a second call on demand.
- Batch returns after the synchronous fallback already stored a letter: late result discarded (idempotent by
  `reviews` unique period + `status`).
- Month contains Ramadan: the letter includes a Ramadan line only if the user opted in to religious stats (O-E7-02).

**Acceptance criteria.**
1. Given a month with activity, then exactly one `reviews` row with `kind='monthly_letter'` exists for that period,
   created by 18:30 local on day 1 at the latest.
2. Every number displayed equals the corresponding `MonthPack.metrics` value (automated check over the eval set and
   in integration tests).
3. Given < 5 active days, then no `ai_usage` row is written for `letter.monthly` and a templated note is delivered.
4. Given "اعملها تاسك", then one item is created with the suggested title and workspace and is undoable.
5. Given "Listen", then audio starts within the L0 TTS target (first audio < 800 ms when cached; generation
   otherwise) and is reused on second play.
6. Given budget state `capped`, then no letter call is made and the inbox shows the paused state.
7. Letter renders correctly in ar (RTL, Arabic-Indic numerals if set) and en on all four client families.

**Tests.**
- Unit: `MonthPack` builder (fixtures: empty, partial, 5 workspaces, DST month, Ramadan month); schema + placeholder
  validation; templated fallback.
- Integration: aggregate → batch (fake) → fallback at deadline → stored once; budget degrade/capped; suggestion →
  item command; reply capture link.
- E2E: web and mobile open letter from push deep link, listen (fake TTS), make task, RTL snapshot; Tauri smoke.
- Eval: `letter.monthly` set ≥ 12 seeded months; auto metrics (placeholder validity, no invented numbers, length);
  LLM-judge rubric (accuracy, Egyptian naturalness, pattern usefulness); 10 % owner-rated monthly (03-ai §6.3).

**Dependencies.** F6.1, F6.2, F6.5, F7.1, F7.3, F7.4, F5.4, F8.3, F3.3, F1.1, F0.8, F0.10, F3.7.

**Milestone.** M6.

**Open questions.** O-E6-03 (off-app delivery channels for reflective content); O-E7-02 (religious stats opt-in).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T6.4-01 | `core/reviews/monthPack.ts` zod schema + builder (server SQL implementation in worker), metric keys | M | T6.1-02, T6.2-03 | M6 |
| T6.4-02 | Worker job `letter.monthly.aggregate` + scheduler entry (00:15 day 1), idempotent per period | S | T6.4-01 | M6 |
| T6.4-03 | Batch submit/poll/cancel + synchronous fallback at 18:00 local; late-result discard | M | T6.4-02, T0.8-91 | M6 |
| T6.4-04 | Prompt `letter.monthly` v1 + `MonthlyLetter` schema, placeholder validation, templated fallback letter | M | T6.4-01, T6.1-08 | M6 |
| T6.4-05 | Quiet-month templated note (no LLM) | S | T6.4-01 | M6 |
| T6.4-06 | Letters inbox + letter screen (`apps/mobile`): safe Markdown, Gregorian/Hijri header, print layout on web/desktop | M | T6.4-04 | M6 |
| T6.4-07 | "Listen" via `tts.speak` with caching; car-friendly playback controls | S | T6.4-06, F3.3 | M6 |
| T6.4-08 | Suggestion → item, reply-by-voice capture link, "talk about it" agent seed | S | T6.4-06, F1.1, F3.1 | M6 |
| T6.4-09 | Notification + `nudge_rules` `monthly_letter`; optional email copy behind O-E6-03 | S | T6.4-02, F3.7 | M6 |
| T6.4-10 | Budget states: degrade, paused UI, owner "generate now" | S | T6.4-03, T0.8-92 | M6 |
| T6.4-11 | Include letters in export (F0.10) | S | T6.4-06, F0.10 | M6 |
| T6.4-12 | i18n ar/en, tone setting, RTL snapshots | S | T6.4-06, F0.3 | M6 |
| T6.4-13 | Unit + integration tests (pack, batch fallback, idempotency, budget) | M | T6.4-03, T6.4-10 | M6 |
| T6.4-14 | E2E (Playwright, mobile runner, Tauri smoke) | S | T6.4-08 | M6 |
| T6.4-15 | Eval set `letter.monthly` (≥ 12 months) + rubric + auto checks; nightly | M | T6.4-04, T2.3-91 | M6 |
| T6.4-16 | Docs: help "Monthly letter" (ar/en); dev doc on MonthPack and batch fallback (links 03-ai §8.4 for timing) | S | T6.4-06 | M6 |

---

## F6.5 Time tracking (lightweight, inferred + manual)

**Goal.** Know roughly where the hours went per business with almost no effort: timers and voice for manual entries,
focus sessions automatically, and suggestions inferred from plans and calendar that the user confirms in one tap.

**User stories.**
- As the owner, I say "ابدأ تايمر على عرض أسعار المصنع" and "وقّف", so that I track without touching the phone.
- As the owner, I say "اشتغلت ساعتين الصبح على المطعم" after the fact, so that I don't need to remember to start a timer.
- As the owner, at close of day I see "يبدو إنك اشتغلت ٣ ساعات على المصنع — مظبوط؟" and confirm with one tap.
- As the owner, if I forget a timer running overnight I'm asked to fix it, not silently credited 14 hours.

**Behavior.**
1. **Sources** (`time_entries.source`): `manual` (timer or retroactive), `focus` (F5.7 sessions create entries at
   session end with the session's item/workspace), `calendar` (events linked to a workspace and marked attended
   or in the past with the user as organizer/accepted, F4.6), `inferred` (see 4).
2. **Timer.** One running timer per user (`ended_at IS NULL`). Start from: item detail, workspace header, Today,
   focus mode, voice/agent, desktop tray menu (M5), widgets (M5), watch complication/tile (M5, optional). Starting a
   new timer stops the running one at the same instant. Timer state is a synced row, so it shows on all devices.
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
   `time_entries` is append-only (02-architecture §3.4 item 7), an edit or trim = soft-delete (`deleted_at`) + insert
   of the corrected row, in one action group (undoable).
6. **Sync conflicts.** Two devices start timers offline: the server applier keeps the later `started_at` as running
   and closes the earlier at that instant (soft-delete + insert), and raises an in-app note. Overlapping manual
   entries from two devices: later server arrival is trimmed; user notified.
7. **Forgotten timer** (`nudge_rules.kind='timer_forgotten'`): a timer running past `work_hours.end` + 2 h, or > 8 h,
   triggers one notification ("التايمر لسه شغال على المطعم من ٩ ساعات — أوقفه إمتى؟") with actions: stop now, stop at
   work end, stop at last activity (last item change in that workspace). Hard auto-stop at 16 h, marked
   `needs_review` in the entry note.
8. **Reports.** Per day/week/month/season by workspace → project → goal (effective goal, F7.1); simple stacked bars
   and a list; CSV export (and included in F0.10 export). Feeds F6.2 actuals, F6.1, F6.4, F7.4 starvation, F7.6.
9. **Day boundary.** Entries crossing the `day_rollover` point are split for daily reports only (one row stays one row).
10. **Offline.** Fully offline: commands on local SQLite; inference runs server-side and syncs down.

**Data.** `time_entries` (with proposed `ended_at` nullable, `plan_entry_id`, `calendar_link_id`, `confirmed_at`;
`source`, `confidence`, `note`, `item_id`, `workspace_id`), `plan_entries`, `items`, `calendar_links`, `projects`,
`goals`, `user_settings` (`time_prefs.work_hours`, `time_prefs.day_rollover`, `planning_prefs.focus_pause_at_prayer`, `religious_prefs.prayer_buffer_min`), `nudge_rules`, `notifications`, `action_groups`/
`action_log`.

**AI.**
- No model in `time.infer` (deterministic).
- Voice: in the agent, `agent.chat` calls tools `time.start {item_id|workspace_id}`, `time.stop`, `time.log {span
  WhenSpec, workspace_id, item_id?}`, `time.report {period, group_by}`; `extract.datetime` (03-ai) parses spans when
  needed, `core/time` resolves them.
- Capture pipeline: a voice note that is only a time log ("اشتغلت ساعتين على المطعم") should create a time entry, not
  a task. This needs a `time_log` output in `ExtractResult` (proposed schema extension for the 03-ai owner; until
  then, such captures are filed as notes and the agent path is the supported route).

**Edge cases.**
- Timer started on an item later moved to another workspace: entry keeps its own `workspace_id` (history is history);
  a one-tap "move my time too" is offered.
- Item deleted: entries remain with `item_id` pointing at a soft-deleted item until purge, then `item_id` NULL.
- Entry spanning DST change: duration from instants.
- Retroactive span in the future ("هشتغل ساعتين بكرة"): rejected for time log; agent offers to plan it instead.
- Prayer during a timer: not deducted automatically (user choice); when `religious_features_enabled` and
  `planning_prefs.focus_pause_at_prayer` (the E5 field, reused for timers; no new key), the span is reduced at stop
  time by `religious_prefs.prayer_buffer_min[prayer]` for each prayer inside it.
- Clock skew on device: `started_at` from device clock; server rejects spans > 5 min in the future relative to server
  time and clamps.
- Desktop tray timer while app window closed: tray reads local DB; works offline.

**Acceptance criteria.**
1. Given a running timer on device A, when a timer is started on device B (both online), then A shows B's timer
   within sync latency and A's entry is closed at B's start.
2. Given both offline, after both sync, then exactly one running timer exists and no confirmed entries overlap.
3. Given "اشتغلت ساعتين الصبح على المطعم" at 13:30 with Dhuhr 11:50 and work start 09:00, then a preview shows a 2 h
   span ending at or before 11:50 for the restaurant, saved on confirm as `manual`.
4. Given a completed plan slot 10:00–11:00 and no confirmed entry, then after `time.infer` an `inferred` entry of
   60 min exists, unconfirmed, excluded from confirmed actuals, and "تمام كده" sets `confirmed_at`.
5. Given a manual entry overlapping an inferred one, then the inferred entry is trimmed via soft-delete + insert in one
   action group; undo restores it.
6. Given a timer running at work end + 2 h, then exactly one `timer_forgotten` notification is sent; at 16 h the timer
   auto-stops.
7. CSV export of a month equals the report totals.
8. Timer controls are reachable by screen reader and work in RTL; durations are localized ("٢ س ١٥ د" / "2h 15m").

**Tests.**
- Unit: overlap resolver and precedence, retroactive span resolution (Egyptian phrases, prayer anchors), forgotten
  timer rules, report aggregation (DST, day boundary).
- Integration: sync applier running-timer conflict and overlap trimming; `time.infer` idempotency
  (`singletonKey` per user/day) and no-duplicate with calendar import; notifications rate limit.
- E2E: web + mobile start/stop timer, retroactive voice log (fixture), confirm inferred in close-day; Tauri tray timer
  (M5); widget and watch timer smoke (M5).
- Eval: agent tool-suite cases for time phrases (≥ 15, incl. Franco "eshtaghalt sa3teen 3al mat3am" and code-switch).

**Dependencies.** F5.3, F5.7, F5.1, F4.6, F2.4, F3.2, F3.7, F1.4, F1.5, F1.8, F7.1, F0.5, F0.10.

**Milestone.** M3 (tray, widget and watch timers in M5).

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T6.5-01 | Migration: `time_entries.ended_at` nullable, `plan_entry_id`, `calendar_link_id`, `confirmed_at`, `deleted_at`; partial unique running-timer index | S | T6.1-01 | M3 |
| T6.5-02 | `core/time/entries.ts`: start/stop/log/edit commands (soft-delete + insert), overlap resolver with precedence | M | T6.5-01 | M3 |
| T6.5-03 | Sync applier rules: single running timer, overlap trimming, future-span clamp, conflict note | M | T6.5-02, F0.5 | M3 |
| T6.5-04 | Retroactive span resolution ("الصبح", "بعد الضهر", "امبارح من ٣ لـ٥") using F2.4 resolver + prayer anchors | S | T6.5-02, F2.4 | M3 |
| T6.5-05 | Agent tools `time.start/stop/log/report` with previews; eval cases | S | T6.5-02, F3.2 | M3 |
| T6.5-06 | Worker job `time.infer` (plan slots + calendar), idempotent per user/day; confirmation semantics | M | T6.5-02, F5.1, F4.6 | M3 |
| T6.5-07 | Focus-mode integration: F5.7 session end writes `focus` entry | S | T6.5-02, F5.7 | M3 |
| T6.5-08 | Timer UI: item detail, workspace header, Today chip, running-timer bar on all clients | M | T6.5-02 | M3 |
| T6.5-09 | Confirm-inferred list component used by close-day (F5.3) and weekly review (F6.1) | S | T6.5-06, F5.3 | M3 |
| T6.5-10 | Forgotten-timer rule + notification actions + 16 h auto-stop | S | T6.5-02, F3.7, F4.3 | M3 |
| T6.5-11 | Reports screen (period × workspace/project/goal), CSV export, include in F0.10 export | M | T6.5-02, F0.10 | M3 |
| T6.5-12 | Desktop tray timer menu (start recent, stop, current duration) via Tauri tray | S | T6.5-08, F1.8 | M5 |
| T6.5-13 | iOS + Android widget timer (start/stop for last 3 items) | M | T6.5-08, F1.4 | M5 |
| T6.5-14 | Watch timer (Apple Watch + Wear OS) start/stop, optional | M | T6.5-08, F1.5 | M5 |
| T6.5-15 | Proposal to 03-ai: `time_log` in `ExtractResult` (schema diff + eval cases); pipeline filing to `time_entries` once accepted | S | F2.3 | M3 |
| T6.5-16 | i18n ar/en duration formats, RTL snapshots, a11y | S | T6.5-08, F0.3 | M3 |
| T6.5-17 | Unit + integration tests (overlaps, sync conflicts, infer idempotency, forgotten timer) | M | T6.5-03, T6.5-06 | M3 |
| T6.5-18 | E2E: web + mobile timer, voice retro log, confirm inferred | S | T6.5-09 | M3 |
| T6.5-19 | Docs: help "Time tracking" (ar/en) incl. privacy statement (no OS activity tracking); dev doc for precedence | S | T6.5-11 | M3 |

---

## Epic open questions (to add to 00-decisions.md → Open)

| ID | Question | Options | Recommendation | Blocks |
|---|---|---|---|---|
| O-E6-01 | When is the default weekly review? (Week start itself is O-E2-02.) | (a) Last workday (Thursday) after Isha; (b) Friday after Jumu'ah; (c) Saturday morning before the work week | (a): closes the Sun–Thu work week while it is fresh and leaves the weekend free; the slot is a setting | T6.1-06 default rule, onboarding copy |
| O-E6-02 | Source of Egyptian public holidays (moved by government decree, often shifted to Thursday/Sunday) | (a) Curated yearly list in the repo, user confirms each; (b) user-entered only; (c) third-party holiday API | (a) with user confirmation and Islamic dates computed then confirmed | F6.2 available hours, F7.2 |
| O-E6-03 | May reflective long-form content (monthly letter, Wrapped, delivered future letters) leave the app by email or WhatsApp-to-self? | (a) In-app + push only; (b) + email opt-in; (c) + email and WhatsApp template opt-in | (b): email opt-in, minimal push payload (aligns with O-A05) | T6.4-09, T7.5-09, T7.6-12 |
