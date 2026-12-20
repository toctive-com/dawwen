# E5 Daily

**Epic overview.** E5 turns the organized backlog (E4) into a realistic day and closes the loop each evening: a
generated daily plan that respects capacity, calendar, energy and prayer times; a ~2-minute spoken morning brief in
Egyptian Arabic; a short close-the-day ritual; an honest "postponement police" for tasks that keep slipping; and a
focus mode for doing the work. It is the core of milestone M2 ("agent + daily planning").

Epic-wide rules (apply to every feature below):

- **The agent proposes, the human disposes** (principle 3). Generated plans are drafts until the owner accepts;
  `scheduled_for` on items changes only on commit or explicit edits. Regenerating over a committed plan is `bulk`
  (confirm with diff, 02 §5.3).
- **Code enforces hard constraints, models suggest.** Every LLM output (plan, close-day moves) is validated and repaired
  by deterministic `core/planning` code; a deterministic fallback exists for every AI step, so the day still works
  offline or when the AI budget is capped (03-ai §8.2).
- **Time is Egyptian by default.** User zone `Africa/Cairo` with DST, work week `time_prefs.work_days` (D-097: default **all
  seven days are workdays**; `work_days` is the stored field and days off = `{0..6}` minus `work_days`, derived by
  `core/settings` (`weekend_days` is never written, empty by default); a tenant or workspace may mark days off, and
  planner and capacity read `effectiveWorkWeek(user, workspace)` so a workspace override on `workspaces.work_days`/`work_hours` applies), week start Saturday (D-036), "بكرة" rolling over at Fajr (D-037), confirmed public holidays from the
  built-in Egyptian list with decree moves confirmed by the owner (D-041; `core/calendar/daysOff.ts`, T7.2-02, from
  M3), prayer times from `core/time/prayer.ts` (adhan, Egyptian General Authority of Survey method), Ramadan mode
  from F7.2 (`religious_prefs.ramadan_mode` + active `seasons.kind='ramadan'`). "Next workday" everywhere in E5 skips
  days off (days not in `work_days`, via `effectiveWorkWeek`) and, once T7.2-02 lands, confirmed holidays.
  `work_days` and `work_hours` are asked in the F4.7 work-week step (step 4b in F4.7 numbering; 02 §2.14.2 calls it "first-run step 7": days off from M1, hours from M2;
  D-097 defaults when skipped: all 7 days are workdays, 09:00–21:00 every day, with per-workspace overrides), so an
  owner who takes a day off or works a split day is not planned against the wrong capacity; E5 only reads them and
  never assumes the defaults without the setting. With the all-days default "next workday" is simply tomorrow, and
  `plan_weekends` / days-off skipping apply only to days the owner has marked off (i.e. absent from `work_days`).
- **Religious features (D-038).** One onboarding choice (F4.7 step 5) switches them all: prayer anchors/chips,
  planner prayer blocks, the Jumu'ah block, Ramadan mode, religious habit templates (F7.3) and Ramadan stats (F7.6).
  It is **on for the owner** and editable per feature in Settings; other (future) tenants choose for themselves.
  Stored as the scalar `user_settings.religious_features_enabled` (master switch, 02 §2.2) plus the per-feature
  switches `religious_prefs.features.{prayer_anchors, prayer_display, jumuah_block, ramadan_mode, habit_templates,
  ramadan_stats}` (02 §2.14.2; the same set F0.9 `T0.9-13` shows). A feature is active only when the master switch
  **and** its own flag are on. E5 reads three of them: `features.prayer_display` gates the next-prayer chip, calendar
  markers and the prayer table; `features.prayer_anchors` gates planner prayer blocks, the post-adhan
  window; `features.jumuah_block` gates the Friday Jumu'ah block.
  E5 defines no religious toggles of its own.
- **Ramadan lite (D-040).** Ramadan lite (shifted hours, iftar/suhoor anchors, lighter plans) ships in whichever
  milestone is live before **Ramadan 1449 (28 Jan 2028, SPIKE-09)**; full mode stays in M6. E5's share is whatever of
  it exists in that milestone: in M1, iftar (Maghrib) and suhoor (imsak/Fajr) anchors and Ramadan prayer times
  (F5.6, T5.6-01); in M2, the planner's Ramadan work hours, iftar block and capacity factor, the Ramadan brief time,
  energy profile and close-day time. The F7.2 lite slice (season detection, `ramadan_mode`) is the switch these read;
  05-roadmap decides which milestone carries it.
- **Persona and copy (D-034, D-061, D-062).** Spoken and conversational text (brief, close-day prompts, police sheet,
  nudges) is light Egyptian, from «دوّن», addressing the owner with informal «إنت» by default (form-of-address
  setting). Grammatical gender follows the optional `user_settings.address_gender` (D-101: `m`/`f`/unset, asked once in
  F4.7 step 1, editable, in export and erasure): unset → neutral phrasing (the F0.3/F0.9 rephrasings) in every
  generated text, brief script and TTS line, never a guessed gender; settings and precise labels are clear MSA; digits are Western (0–9) by default, Arabic-Indic as a
  setting. Examples below use the defaults.
- **Platforms (D-013, D-100).** Every E5 screen (Today plan timeline, brief player, close-the-day ritual, police sheet,
  focus screen, prayer settings) ships on phone, **iPad and Android-tablet (adaptive two-pane)**, web and desktop. On
  tablets Today shows the timeline beside the entry/rationale detail pane, and the focus screen and brief player
  use the readable-width centered layout (F4.7 Behavior 1 `useWindowClass()`); no E5 logic differs by platform.
- **AI budget (D-026).** $50/month per tenant with alerts at 50/80/100 %; `degraded` switches E5 tasks to their
  cheaper chain (03-ai §8.2), `capped` to their deterministic fallbacks (greedy plan, template brief, text-only
  brief, tap-only close-day, template nudges). E5 never blocks capture.
- **Evals (D-028, D-029).** E5 eval fixtures are synthetic or derived from the owner's sanitized data; anything
  derived from real speech or third-party text is stored privately and encrypted, never in the public repo
  (third-party text only paraphrased). Smoke subsets run on PRs, full sets manually/before releases, within the
  $15/month CI eval budget. Statistical eval floors named in E5 may be waived by the owner only in writing with a
  follow-up task (D-106); safety floors (must-confirm, injection resistance, hallucinated-reference rate = 0) are
  never waivable.
- **Sensitive facts (D-102).** Facts marked sensitive (D-090) never enter any E5 prompt (plan, brief, close-day,
  nudges) unless the owner opted that fact in ("AI may use this", F4.4), and then only on a zero-data-retention route;
  E5 context builders take person data only through the shared people slot, which enforces this in code.
- **Honest, not naggy** (principle 7). Every prompt in E5 is dismissible, rate-limited by `nudge_rules`, never shames
  ("ما فيش مشكلة، نشوف نعمل فيها إيه" — not "إنت أجلتها تاني!").
- **Bilingual, RTL, offline** as in E4: ar/en strings in `packages/i18n`, mirrored timelines, all reading/editing of
  plans works offline.
- **The user's day.** There is no fixed 04:00 boundary in E5. "Which day is it" is always
  `time_prefs.day_rollover` (F2.4: `midnight`/`fajr`, default `fajr`, D-037) in `user_settings.timezone` (E4 F4.1
  time-zone rule), computed by the F2.4 rollover helper in `core/time` (T2.4-02) that `core/time/period.ts`
  (T6.1-02) re-exports — referred to below as `userDay(instant)`. E5 tests use the shared table fixture
  `packages/testing/fixtures/time/user-day.ts` (T5.3-14: e.g. 03:30 and 05:10 on a day with Fajr 04:52 → previous /
  current day under `fajr`; both current day under `midnight`; DST and Ramadan rows), which E2, E6 and E8 unit tests
  reuse.
- **Commitment.** A plan counts as the owner's commitment only when `plans.committed_at` is set (with
  `plans.commit_mode` `manual`/`edited`/`auto`, F5.1 Behavior 7; accepted in 02 §2.14.3). Postponement accounting (F5.4) depends on it.
- **Postponements are rows, not counters.** Every postpone that counts inserts an append-only `item_postponements`
  row (`source` `close_day`/`plan`/`ui`/`agent`, `from_date`, `to_date`; 02 §2.4, §3.4 rule 7); `items.postponed_count`
  is a server-maintained cache that no E5 command writes. Reads use the cache on the server and the count of local
  `item_postponements` rows on the device. Human-set fields are locked through `item_field_locks`
  (`lockedFields(item)` in `core`); there is no `items.user_locked_fields` column.
- **Schema.** All E5 tables and columns are in 02: `briefs`, `focus_sessions`, `plans.energy_checkin`,
  `plans.committed_at`, `plans.commit_mode` (02 §2.7, sync scope §2.13, accepted-additions register §2.14.3);
  `planning_prefs` and `religious_prefs` (02 §2.14.2). E5 cites 02 and does not restate column lists. The only
  `planning_prefs.plan_auto_commit` (F5.1 Behavior 7) is merged as well (02 §2.14.3 "Cycle 3 merges").

E5 settings live in the `user_settings` groups of 02 §2.14.2 (zod in `core/settings/*`; E5 readers in
`core/planning/prefs.ts`):

```ts
// planning_prefs (merged in 02)
{
  slack_pct: number,                 // default 20 — capacity kept free
  default_estimate_min: number,      // default 30 — single source; E6 F6.2 reads this
  plan_auto_commit: 'off' | 'offer' | 'on',  // default 'offer' (F5.1 Behavior 7); merged in 02 §2.14.2
  plan_weekends: 'off' | 'personal_only' | 'full',   // default 'personal_only'
  brief_days: number[],              // default = workdays (D-097: all 7 days unless days off are set)
  brief_weather: boolean,            // default false — opt-in (D-042)
  postpone_threshold: number,        // default 3
  postpone_police: boolean,          // default true
  focus_default_min: number,         // default 50
  focus_pause_at_prayer: boolean,    // default true; effective only when master switch ∧ features.prayer_anchors
  energy_profile, brief_time /* 08:00 */, close_day_time /* 21:30 */, weekly_review_slot /* Friday, D-039 (E6) */
}
// scalar columns: religious_features_enabled — master switch (D-038; on for the owner's tenant);
//                 location_city (+ location_lat/lng = city centroid, D-042) — the one city setting (02 §2.2)
// religious_prefs (02 §2.14.2; E5 reads, F0.9 T0.9-13 edits)
{
  features: { prayer_anchors, prayer_display, jumuah_block, ramadan_mode, habit_templates, ramadan_stats },  // all true;
                                     // E5 reads prayer_display (chip, markers, table), prayer_anchors (planner
                                     // blocks, post-adhan window) and jumuah_block (Friday block)
  prayer_buffer_min: { fajr, dhuhr, asr, maghrib, isha },   // default 15 each — THE prayer-buffer setting, read by
                                     // F5.1, E6 capacity/time tracking and E8 available minutes
  prayer_quiet_min: number,          // default 15 — post-adhan nudge silence, owned by F3.7
  jumuah_block_min: number,          // default 60 (block on/off is features.jumuah_block)
  ramadan_mode: 'auto' | 'on' | 'off',   // default 'auto' (F7.2)
  ramadan_profile: {                 // F7.2 structure; E5 reads work_hours, energy_profile, brief_time (10:00),
    ...                              // close_day_time (after Taraweeh / 23:30), taraweeh, capacity_factor
  },
}
```

Former E5 names map as follows: `prayer_features` → `religious_features_enabled`; `prayer_display` →
`religious_prefs.features.prayer_display` (02 §2.14.2); `prayer_blocks` (retired E5 proposal) →
`religious_prefs.features.prayer_anchors`; `jumuah_block_min = null` →
`features.jumuah_block = false`; `time_prefs.city_id` (retired) → `user_settings.location_city`;
`taraweeh_block_min`/`ramadan_work_hours`/`ramadan_energy_profile` → `religious_prefs.ramadan_profile`.

| Feature | Milestone (first usable) | Later increments |
|---|---|---|
| F5.1 Daily plan generation | M2 | M3 theme days/capacity shares (via F6.2/F6.3) |
| F5.2 Voice morning brief | M2 (seed TTS, car-mode lite entry) | M3 bake-off voice + weather, M5 widget/watch playback |
| F5.3 Close-the-day ritual | M2 | M5 desktop tray prompt |
| F5.4 Postponement police | M2 | — |
| F5.5 Energy-aware scheduling | M2 | M3 learned profile suggestions |
| F5.6 Prayer-time anchors | M1 (core times + anchors) | M2 planner/UI/notify integration |
| F5.7 Focus mode | M2 | M5 Live Activity, desktop tray, watch |

---

## F5.1 Daily plan generation

**Goal.** Every workday morning (and on demand), produce a realistic, explainable plan for today across all
businesses — what to do, in what order, roughly when — that fits real capacity and never violates hard constraints.

**User stories.**
- As the owner, I wake up to a plan that already accounts for my meetings, prayer times and deadlines.
- As the owner, I say "خطط لي يومي" at 11 AM after a chaotic morning and get a plan for the rest of the day.
- As the owner, I see the top 3 things that matter today and why each is there ("عشان هدف الافتتاح").
- As the owner, I'm warned when I've planned more than the day can hold, and told what was left out and why.
- As the owner, I drag, drop, remove and add tasks, then accept the plan with one tap.

**Behavior.**
1. **When.** (a) Scheduled: `scheduled_runs` kind `plan_daily` at `brief_time − 30 min` on days in `brief_days`
   (weekend handling per `plan_weekends`: `personal_only` plans only Personal-workspace items and habits); (b) on
   demand from the Today screen, or by voice to the agent ("خطط لي يومي", "رتّب لي باقي اليوم" — in the دوّن tab, or
   from the main record button, which saves a capture first and offers the "اسأل دوّن" chip, D-035) via agent tool
   `plan.generate` (F3.2 canonical name; it enqueues the `plan.generate` worker job);
   (c) "replan the rest of the day" keeps done entries and past slots, replans from now.
2. **Candidate selection (code, `core/planning/candidates.ts`).** Open tasks/follow-ups (`todo`, `in_progress`,
   `waiting` with a follow-up due) that are: overdue, due within 7 days, `scheduled_for ≤ today`, priority 1–2,
   carried over (yesterday `outcome='moved'`), or linked to an active weekly focus goal (F7.1); plus habits due today
   (F7.3) and delegation follow-ups due today (F8.3). Score = weighted sum (deadline proximity, priority, goal link,
   postponement count (`item_postponements` rows), age, theme-day match F6.3, workspace capacity share F6.2) — weights in code, unit-tested. Top 60
   go to the model; the rest are counted in "مش داخلين النهارده".
3. **Capacity (code, `core/planning/capacity.ts`).** Available minutes = `work_hours` window for today, read per workspace through `effectiveWorkWeek(user, workspace)` (02 §2.14.2; a workspace override on `workspaces.work_days`/`work_hours` wins over the user-level value, and the portfolio total is the sum of the per-workspace results) (Ramadan:
   `ramadan_profile.work_hours`, scaled by `ramadan_profile.capacity_factor` for lighter plans, D-040) − busy
   intervals − prayer blocks (F5.6 `prayerBlocks`, only when the religious master switch and
   `religious_prefs.features.prayer_anchors` are on: per-prayer buffer, iftar block in Ramadan; the Jumu'ah block on
   Friday additionally needs `features.jumuah_block`) − `slack_pct`. Days off (days not in `work_days`, confirmed
   holidays, D-041) are not planned except per `plan_weekends`. **Busy intervals come through a `core` interface,
   not from F4.6 directly:** `CalendarBusySource.busy(range) → Interval[]` (`core/planning/busy.ts`, T5.1-17) whose
   default implementation returns only expanded Dawwen events (F4.3 series); F4.6 plugs its `calendar.busy` read
   model in when an account is connected (T4.6-08). With no calendar connected, plans use work hours, Dawwen events
   and prayer blocks only, and Today shows "مفيش كالندر متوصل — الخطة مش شايفة اجتماعاتك" with a link to Settings ›
   Calendars. External calendars are read for conflicts only (D-068); the planner never writes to them (opt-in plan
   blocks go to the separate "Dawwen" calendar, F4.6 T4.6-12). Tasks without
   `estimate_min` use `default_estimate_min`. Per-workspace budget from `capacity_budgets` (F6.2) when present.
4. **Generation (AI).** `plan.daily` receives candidates (**handles**, titles, estimates, energy, due, priority,
   workspace, goal), fixed blocks, energy profile (F5.5), theme day, capacity, now; returns `DailyPlan` (schema
   below). The prompt asks for Egyptian-Arabic one-line rationales and a top 3. **Handles, not UUIDs (03-ai §5.3
   rule 1).** `core/planning/planPrompt.ts` renders candidates in the 03 §5.3 line format with per-request handles:
   items `I<n>` (e.g. `I14|عرض أسعار المصنع|W2|p1|due 2027-03-04|45m`), habits `H<n>`, workspaces `W<n>`, goals
   `G<n>`; no 36-character id ever reaches the model (saves roughly 40 candidates × 25 tokens per call). Code maps
   handles back to ids after validation (Behavior 5).
5. **Validation & repair (code, `core/planning/validate.ts`).** Reject entries whose handle is not in the request's
   handle map (a hallucinated reference: counted in the plan's `summary` metadata and scored by the eval, 03-ai §6.4); remove overlaps with
   fixed blocks and each other; clamp to work hours; ensure total ≤ capacity (drop lowest-score entries into
   `deferred` with reason `capacity`); ensure every item due today is either scheduled or in `deferred` with a reason;
   ensure anchors are respected (F5.6). Repairs are logged in the plan's `summary` metadata. If the repaired plan
   loses > 30 % of the model's entries, or the call fails after the model chain, the **deterministic greedy planner**
   (`core/planning/greedy.ts`: sort by score, pack by energy fit into free slots) produces the plan instead, labelled
   "خطة سريعة / Quick plan".
6. **Persistence.** `plans` row (`kind='daily'`, `period_start=today`, `status='draft'`, `generated_by_run_id`,
   `summary`) + `plan_entries` (`item_id`/`habit_id`, `workspace_id`, `slot_start`/`slot_end` or NULL for
   unslotted-but-ordered, `anchor`, `energy`, `sort_key`). The request's **handle map** (`I<n>`/`H<n>`/`L<n>` → ids)
   is persisted in `plans.summary.handle_map` (E6 does the same with `reviews.content.handle_map`), so the brief,
   the F5.3 `close.day` turn and a resume on another device reuse the same handles. One action group (source
   `agent` or `system`).
7. **Review & commit.** Today screen shows the timeline (fixed blocks, prayer markers, planned slots), the top 3, an
   overload banner ("الخطة فيها 9 ساعات وإنت عندك 6 — شلت 4 حاجات"), deferred list with reasons, per-entry rationale.
   Edits: drag reorder/resize, remove, add from candidates, "خفّفها" (drop lowest-scored until ≤ 80 % capacity).
   **Accept** ("تمام" button or saying "ماشي") sets `status='committed'`, `committed_at=now`,
   `commit_mode='manual'` (`'edited'` if the owner changed any entry before accepting) and writes
   `items.scheduled_for=today` for entries. An uncommitted draft is still shown and used by the brief; it never
   changes items. **One-turn accept from the brief:** replying "تمام ماشي" / "ماشي كده" to the brief's closing
   question (F5.2) commits the plan in the same agent turn (`plan.apply`, undoable), so listening + accepting is one
   voice turn.
   **Auto-commit (lightens the ritual, principle 3 kept by setting + undo).** `planning_prefs.plan_auto_commit`:
   `off`; `offer` (default) — after 3 ignored drafts within 7 workdays, one dismissible card offers "أخلي الخطة
   تتأكد لوحدها أول ما يومك يبدأ؟"; `on` — at the start of the first work block of the day (first `work_hours`
   slot), a still-draft plan is committed silently with `commit_mode='auto'`, one quiet inbox entry "أكّدت خطة
   النهارده — رجّعها؟" with undo. Auto-committed plans write `scheduled_for` but **do not count toward postponement**
   (F5.4 rule 1) unless the owner later edits an entry (then `commit_mode='edited'`).
8. **Offline.** The greedy planner runs on-device (same `core` code) when offline; when online again the app offers
   "أعمل خطة أذكى؟" (does not replace silently).
9. **Multi-business.** One plan per user per day (portfolio); entries carry `workspace_id`; per-workspace filter on
   Today; the top 3 are chosen across businesses.

`DailyPlan` (zod, `core/planning/schema.ts`; strict-mode compatible per 03-ai §5.3; code maps handles to ids
before persistence):

```ts
const DailyPlan = z.object({
  entries: z.array(z.object({
    ref: z.discriminatedUnion('kind', [   // handles from the request's handle map, never UUIDs
      z.object({ kind: z.literal('item'),  handle: z.string().regex(/^I\d{1,3}$/) }),
      z.object({ kind: z.literal('habit'), handle: z.string().regex(/^H\d{1,3}$/) }),
    ]),
    slot_start: z.string().nullable(),   // 'HH:mm' local; null = unslotted, ordered
    slot_end: z.string().nullable(),
    anchor: z.enum(['none','fajr','dhuhr','asr','maghrib','isha']),
    energy: z.enum(['low','medium','high']),
    rationale: z.string().max(100),       // Egyptian Arabic, user-visible
  })).max(40),
  top3: z.array(z.string().regex(/^I\d{1,3}$/)).max(3),   // item handles
  deferred: z.array(z.object({ handle: z.string().regex(/^[IH]\d{1,3}$/), reason: z.enum(['capacity','energy','blocked','waiting','weekend','low_priority']) })),
  overload_minutes: z.number(),
  note: z.string().max(200).nullable(),   // one-line message for the brief
});
```

**Data.** `plans`, `plan_entries`, `items` (`status`, `priority`, `due_*`, `scheduled_for`, `estimate_min`, `energy`,
`goal_id`, `workspace_id`), `item_postponements` (read: count), `habits`, `delegations`, `theme_days`,
`capacity_budgets`, `calendar_overrides` (days off, read), `user_settings` (`time_prefs`, `planning_prefs`,
`religious_features_enabled`, `religious_prefs`), `scheduled_runs`, `action_groups`/`action_log`, `ai_usage`.

**AI.** `plan.daily` (L2, structured output). Input: `{tasks[] (handles I<n>/H<n>), calendar[], capacity, anchors,
prefs}` (03-ai §1.2, §5.3 rule 1), ≤ 25k tokens (handles instead of UUIDs shrink the input; 03-ai §8.5 estimate to be
noted), PII-redacted (no phone/email). Calendar input is titles and times only (no descriptions or attendee
lists); per D-073 the owner's own calendar events do **not** taint a planning run. Output: `DailyPlan`. Failure
handling: schema-invalid → one repair retry → model chain → greedy fallback; budget `degraded` → cheaper chain,
`capped` → greedy only (D-026); every call logged in `ai_usage`. `agent.chat` exposes `plan.get` (read),
`plan.generate` (write on draft, `bulk` when overwriting a committed plan), `plan.apply` (bulk; also the one-turn
"تمام ماشي" accept). Replanning that would move a meeting with attendees in a writable calendar escalates that
event to `external` (F4.6 Behavior 5).

**Edge cases.**
- No candidates (empty backlog): plan with habits/events only and a note "يومك فاضي — تحب تراجع أهدافك؟".
- Calendar full all day: plan has 0 task slots; top 3 still chosen as "لو لقيت وقت".
- Generation triggered twice (scheduled + manual) concurrently: unique `(tenant_id, user_id, kind, period_start)` +
  singleton job key; second request returns the existing draft (or replaces it if it is still a draft and the user
  asked explicitly).
- Owner edits the draft while a regeneration is running: regeneration result is offered as a diff, not applied.
- Day spanning DST change: slots computed in local time and stored as instants; validator uses instants.
- Owner-marked day off (not a default; D-097 makes every day a workday) with `plan_weekends='off'`: no scheduled run; manual request still works with a "النهارده أجازة" note.
- Ramadan: iftar block at Maghrib (default 45 min, hard), no slots between Maghrib and iftar end; Fajr-time work
  allowed only if `ramadan_profile.work_hours` includes it.
- Religious features off (master switch or `features.prayer_anchors`): no prayer blocks in capacity (with only
  `features.jumuah_block` off, prayer blocks stay and Friday Dhuhr gets its normal buffer); anchored entries still
  resolve to computed prayer times (F5.6 Behavior 7).
- Calendar account connected but token expired (Google testing mode, D-068): busy source returns the last synced
  intervals flagged stale; the plan shows "الكالندر مش متحدث" in the overload banner area.
- Confirmed public holiday on a workday (D-041, from M3): treated like a weekend day per `plan_weekends`.
- Items in archived workspaces or paused projects: excluded from candidates.

**Acceptance criteria.**
1. (M2) For every plan saved (AI or greedy), no slot overlaps a fixed block, another slot or a prayer block, and all
   slots are within work hours (property test over 1,000 generated days + 40 eval scenarios).
2. (M2) Given 9 h of candidate work and 6 h capacity, then total planned ≤ 6 h × (1 − slack), `overload_minutes > 0` is
   shown, and every dropped item due today appears in `deferred` with a reason.
3. (M2) Given the model call fails on all chain models, then a greedy plan labelled "خطة سريعة" is saved within 2 s.
4. (M2) Given a draft plan, then no `items.scheduled_for` changes until the user accepts; after accepting, all entries'
   items have `scheduled_for = today`, and one undo reverts the commit.
5. (M2) Given a committed plan and "خطط لي يومي" again, then the agent shows a diff and waits for confirmation.
6. (M2) Given airplane mode, the "خطط لي يومي" button on Today produces a greedy plan on-device.
7. (M2) Scheduler timing (integration test with the fake clock / clock-advance harness, fake AI): for a simulated
   60-day run that includes both Egyptian DST switch nights, a Ramadan period with its own brief time, a Friday with
   `plan_weekends='personal_only'`, a 3-hour worker outage inside the 2 h grace window and one outside it, the
   `plan_daily` run fires exactly once per eligible day, a plan exists by `brief_time − 15 min` on every eligible day
   whose outage was within grace, and no plan is generated on `plan_weekends='off'` days. The 30-day production
   target ("plan ready by `brief_time − 15 min`") is an SLO monitor in 06-quality §8.4, checked after release — not a
   feature-DoD criterion.
8. (M2) Given `plan_auto_commit='on'` and a draft at the start of the first work block, then the plan is committed with
   `commit_mode='auto'`, one undo reverts it, and an auto-close of that plan inserts no `item_postponements` row.
10. (M2) Given no calendar account is connected, then plans are generated with only work-hour, Dawwen-event and prayer
    blocks, no F4.6 code path is called (fake `CalendarBusySource` assertion), and Today says no calendar is
    connected; connecting an account later adds its busy intervals without code changes in F5.1.
11. (M2) Given the owner's tenant with religious features on, then Friday plans have the Jumu'ah block and every prayer
    block; given `religious_prefs.features.jumuah_block=false`, Friday has the normal Dhuhr buffer instead of the
    Jumu'ah block; given `religious_features_enabled=false` or `features.prayer_anchors=false`, no prayer blocks
    appear (D-038).
12. (M2) Given a plan entry on iOS or Android with VoiceOver/TalkBack on, then the actions move up, move down, longer,
    shorter and remove are available and change the plan exactly as the drag gestures do (one action group each),
    and on web/desktop the same operations work from keyboard and menu (mirrors F4.5 AC 5).
13. (M2) Given a `plan.daily` response (fake provider) containing a handle absent from the request's handle map, or a
    36-character id, then the entry is dropped by validation, the hallucinated-reference count in the plan metadata
    is 1, and no UUID appears in any rendered `plan.daily` prompt (snapshot test); the eval requires
    hallucinated-reference rate = 0 (exact, 03-ai §6.4).
14. (M2) Given an iPad or Android tablet in expanded width (D-100), then Today shows the timeline beside the selected
    entry's rationale/detail pane, editing in either pane updates the other, and rotating or resizing to compact
    keeps the selection and any unsaved draft edit (ar and en screenshot baselines).
15. (M2) Given user-level `work_hours` 09:00–21:00 and a workspace override of 10:00–14:00 on Saturday only
    (`workspaces.work_days`/`work_hours`), then the Saturday capacity for that workspace's budget is 240 min minus
    busy/prayer/slack, the other workspaces still use 09:00–21:00, the portfolio total is their sum, and a day absent
    from the override's `work_days` gets zero capacity for that workspace; the planner and F6.2 read the same
    `effectiveWorkWeek` result (unit test on `capacity.ts`).
9. (M2) Given the brief is playing and the owner replies "تمام ماشي", then the plan is committed in that turn
   (`commit_mode='manual'`) and the reply confirms it in one sentence.

**Tests.**
- Unit/property: candidate scoring, capacity math (Ramadan profile + capacity factor, Jumu'ah, DST, religious
  features off, holidays, no-calendar fake busy source), validator/repair, greedy planner (fast-check:
  no overlaps, capacity respected).
- Integration: `plan.generate` job with fake AI provider (valid, invalid, timeout), unique constraint/concurrency,
  scheduled run timing over the clock-advance harness (DST nights, Ramadan, grace window; AC 7), auto-commit job.
- E2E: Today screen generate → edit → accept → undo (iOS, Android, web, desktop; the tablet two-pane flow on an iPad
  simulator and an Android tablet emulator, AC 14); offline greedy.
- Eval: 40 synthetic Egyptian day scenarios (multi-business overload, Ramadan day, Friday with Jumu'ah, heavy-meeting
  day, deadline cluster before Eid) scored on: 0 hard violations after validation, due-today coverage, top-3
  agreement with owner labels, LLM-judge rubric (03-ai §6).

**Dependencies.** F4.2, F4.3, F4.5, F4.6 (busy; optional, through `CalendarBusySource`), F5.5, F5.6, F6.2, F6.3, F7.1, F7.2, F7.3, F8.3, F3.2, F0.9 (AI
registry).

**Milestone.** M2.

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T5.1-01 | `core/planning/prefs.ts` readers over the 02 groups (`planning_prefs`, `religious_prefs` incl. `features.prayer_anchors`/`features.jumuah_block`, scalar `religious_features_enabled`, `location_city`) — no E5-specific religious fields; migration for `plans.energy_checkin`/`committed_at`/`commit_mode` per 02 §2.7; `planning_prefs.plan_auto_commit` is already merged in 02 §2.14.2 | S | F0.5 | M2 |
| T5.1-02 | `core/planning/candidates.ts`: selection + scoring weights with unit tests | M | T4.2-02, T4.3-02 | M2 |
| T5.1-03 | `core/planning/capacity.ts`: work hours (Ramadan profile + capacity factor), busy merge via `CalendarBusySource`, prayer/Jumu'ah/iftar blocks, days off, slack, per-workspace budgets; work hours and days read via `core/settings` `effectiveWorkWeek(user, workspace)` (workspace override applies; AC 15) | M | T5.6-01, T5.1-17 | M2 |
| T5.1-04 | `DailyPlan` schema + validator/repair (`core/planning/validate.ts`) | M | T5.1-03 | M2 |
| T5.1-05 | Deterministic greedy planner (`core/planning/greedy.ts`) usable on device and server | M | T5.1-02, T5.1-04 | M2 |
| T5.1-06 | `plan.daily` prompt v1 + context builder with I/H/L/W/G handle renderer and persisted `plans.summary.handle_map` (03-ai §5.3 rule 1; AC 13) + TaskDef wiring (schema, budget 25k/4k) | M | T0.9-92, T5.1-04 | M2 |
| T5.1-07 | Worker job `plan.generate` (scheduled + on demand + "rest of day"), persistence, action group, fallback chain to greedy | M | T5.1-05, T5.1-06 | M2 |
| T5.1-08 | `core` commands `commitPlan` (sets `committed_at`/`commit_mode`), `editPlanEntry` (add/remove/reorder/resize), `lightenPlan`, `regeneratePlan` (bulk when committed) | M | T5.1-04 | M2 |
| T5.1-09 | Today screen: timeline with fixed blocks + prayer markers, top 3, overload banner, deferred list, rationale popovers; mirrored timeline in ar | L | T5.1-08, F0.2 | M2 |
| T5.1-10 | Plan editing interactions: drag reorder/resize (gesture-handler), add-from-candidates sheet, keyboard/menu alternatives on web/desktop, and native accessibility actions on iOS/Android (VoiceOver custom actions / TalkBack actions: "انقل لفوق", "انقل لتحت", "أطول", "أقصر", "شيل") plus an equivalent menu on mobile (WCAG 2.5.7; AC 12) | M | T5.1-09 | M2 |
| T5.1-11 | Agent tools `plan.get`, `plan.generate`, `plan.apply` (F3.2 canonical names) with ar/en diff previews; one-turn "تمام ماشي" accept after the brief | S | T5.1-07, F3.2 | M2 |
| T5.1-12 | Eval set: 40 Egyptian day scenarios + metrics + LLM-judge rubric hookup | M | T2.3-91, T5.1-06 | M2 |
| T5.1-13 | Tests: property suites (validator, greedy), job integration with fake AI, E2E generate→edit→accept→undo on iOS/Android/web/desktop, offline greedy | M | T5.1-09 | M2 |
| T5.1-14 | Docs: help "Your daily plan" (ar/en); developer doc on planning pipeline and constraint rules | S | T5.1-13 | M2 |
| T5.1-15 | `plan_auto_commit`: ignored-draft counter + one-time offer card, first-work-block auto-commit job (`scheduled_runs`), quiet inbox entry with undo, settings toggle | S | T5.1-08, T4.3-06 | M2 |
| T5.1-17 | `CalendarBusySource` interface in `core/planning/busy.ts` + default implementation (Dawwen events only) + test fake; F4.6 `T4.6-08` registers the real source later; "no calendar connected" Today note; AC 10 | S | T4.3-04 | M2 |
| T5.1-16 | Clock-advance scheduler harness scenarios for `plan_daily` (60 days incl. DST nights, Ramadan, weekends, outages in/out of grace) — AC 7 | S | T5.1-07, T0.1-06 | M2 |
| T5.1-18 | Tablet Today (D-100): timeline + entry/rationale detail two-pane on iPad and Android tablets via `useWindowClass()` and the `ListDetail`/`Pane` primitives (F4.7 `T4.7-18`), drag/resize and accessibility actions unchanged, rotation keeps selection and an open draft; simulator/emulator screenshot baselines ar/en | M | T5.1-09, T4.7-18 | M2 |

---

## F5.2 Voice morning brief (audio, ~2 min)

**Goal.** Each workday morning, have a natural ~2-minute Egyptian-Arabic audio brief ready before the owner wakes:
today's plan, fixed points, deadlines, who he's waiting on and one risk — playable offline, in the car or on the lock
screen.

**User stories.**
- As the owner, I tap the notification "صباح الخير — البريف جاهز (2 دقيقة)" and listen while getting ready.
- As the owner, I hear it in a warm Egyptian voice that pronounces English business words correctly.
- As the owner, I reply by voice right after the brief ("أجّل اجتماع المورد لبكرة") and the agent acts.
- As the owner, I read the brief as text when I can't listen.

**Behavior.**
1. **Schedule.** `nudge_rules.kind='morning_brief'` at `planning_prefs.brief_time` (default 08:00) on `brief_days`.
   Pipeline: plan at T−30 (F5.1) → script + TTS at T−15 (02 §7.1) → push at T. Ramadan (part of Ramadan lite,
   D-040): separate default time 10:00 (`religious_prefs.ramadan_profile.brief_time`), suhoor-aware (never before Fajr + 2 h unless set). Missed runs within the 2 h grace
   window generate late; beyond it, the brief is generated on first app open.
2. **Content** (assembled in code, `worker/brief/assemble.ts`; written by the model), ≤ 1,900 chars ≈ 2 min:
   1. Greeting from «دوّن» with weekday, Gregorian + Hijri date ("صباح الخير يا [اسم]، النهارده الحد 12 يناير،
      23 رجب"; name from `shell_prefs.addressed_name`, informal «إنت» unless the form-of-address setting says
      otherwise, D-034), optional weather (opt-in, D-042): one sentence ("الجو النهارده 31 وشمس في القاهرة") for
      the owner's **city**. The city is derived on device from coarse GPS (matched against the bundled city list of
      F5.6, no network geocoder), and only the city is stored (`user_settings.location_city` + its centroid in
      `location_lat/lng`, 02 §2.2) and sent to the server and the
      weather provider — never device coordinates. Provider: Open-Meteo forecast API by default (free, no key; verify
      terms — non-commercial for the owner, commercial plan or a swap behind the `WeatherProvider` interface before
      SaaS), queried with the city's dataset coordinates; failure → section omitted.
   2. Top 3 with the "why" (goal link).
   3. Fixed points: meetings and anchored blocks in time order ("عندك اجتماع 11، وبعد الضهر المورد").
   4. Deadlines today and overdue count.
   5. Waiting-for due today (F8.3): "مستني من حسن عرض السعر من امبارح".
   6. One risk: most-postponed item (F5.4), cross-business conflict (F8.2) or overload.
   7. Close with one question inviting a voice reply. If today's plan is still a draft, the question is the accept
      prompt ("الخطة دي تمام؟ قول «ماشي» وأثبتها"), and "تمام ماشي" commits it in the same turn (F5.1 Behavior 7);
      otherwise "تحب نبدأ بإيه؟". (Played from car mode in M2–M4, the closing section is not played; see Behavior 8.)
3. **Grounding.** The script output has `sections[{kind, text, refs[]}]`; every section that states a fact must
   reference ids from the input. A validator rejects scripts whose `refs` include unknown ids or whose text contains
   times/numbers not present in the input (number/time extraction check); one repair retry, then a **template brief**
   (deterministic ar/en sentences from the same data) is used.
4. **Speech.** `tts.speak` per section in parallel; pre-processing in code (numbers, times, currency to Egyptian
   spoken form: "3:30" → "تلاتة ونص", "EGP 1,500" → "ألف وخمسمية جنيه"; 03-ai §4.1); sections concatenated (ffmpeg),
   stored at `t/{tenant_id}/tts/{brief_id}.mp3`, cached by `(script_hash, voice)`. TTS failure or budget `capped` →
   text-only brief (status `text_only`) + push says "البريف مكتوب النهارده".
5. **Delivery.** Push with deep link `dawwen://brief/<YYYY-MM-DD>?autoplay=1` (the F4.7 route map's `dawwen://brief/:date`, date or `today`); `briefs` row syncs; the app prefetches audio via presigned
   URL as soon as the row arrives (mobile: on any network; desktop: always) so playback works offline. The push shows
   full content by default ("صباح الخير — البريف جاهز (2 دقيقة): 3 حاجات مهمة النهارده"), minimal per the setting
   (D-043). The brief is a **ritual push**: always reserved against the day's push budget (D-077, F4.3), sent to **all
   of the owner's devices**, and dismissing or opening it on one clears it from the others (D-078); it is not
   a nudge, so the nudge window (D-079) does not gate it — its time is `brief_time` (D-099).
6. **Player.** Section chapters with live transcript highlight, speed 1×/1.25×/1.5×, skip section, background playback
   with lock-screen/notification controls (iOS/Android via `expo-audio` background mode (verify); web Media Session
   API; desktop via webview audio), resume position, "رد" mic button opening an agent conversation seeded with the
   brief context (`agent_conversations.channel='voice'`).
7. **Language.** `ar` (Egyptian, default) or `en` per `user_settings.locale`; tone setting `masri`/`fusha_light`
   (03-ai §5.3).
8. **Car mode** (M2, with F1.9 car mode lite, D-066): the in-app car screen offers "شغّل البريف" first, and a
   Siri / Google Assistant shortcut ("شغّل البريف" / "Play my Dawwen brief"; App Intent on iOS, App Actions or a
   launcher shortcut on Android (verify)) opens `dawwen://brief/today?autoplay=1`. **In M2–M4 the car-mode brief is
   listen-only:** F1.9's "اسأل دوّن" voice turn and spoken replies ship in M5, so the car player skips the
   script's closing question (the accept prompt of Behavior 2.7) and ends with a bundled F1.9 clip "رد لما توصل — الخطة
   مستنية موافقتك" (or, when no draft plan is pending, a plain "يوم موفق"); a draft plan stays a draft (it is never
   committed by a car-mode brief, never auto-accepted by silence) and keeps its accept card on Today and the in-app
   "رد" button for when the owner arrives. From M5 the closing question is played in car mode and replies follow the
   voice-only confirmation rule (D-033). With app lock on (D-045), playing the brief needs the one biometric unlock
   done when car mode starts (D-087; an assistant shortcut fired while locked asks for it first, verify), and so
   will the M5 reply. CarPlay/Android Auto playback only after the F1.9 spike (D-066).
   **Widget/watch** (M5): home-screen widget (F1.4) has a play button; watch (F1.5) plays through the phone.

Table `briefs`: columns, unique key, write rules (server-written except `played_at`/`listened_ms` via
`brief.markPlayed`) per 02 §2.7; sync scope (down, last 30 days) per 02 §2.13; retention per 02 §9.4.1.

**Data.** `briefs` (02 §2.7), `plans`/`plan_entries`, `items`, `delegations`, `nudge_rules`, `scheduled_runs`,
`notifications`, `user_settings` (`locale`, `location_city` + `location_lat/lng` for weather, `planning_prefs`,
`religious_prefs` (`ramadan_mode`, `ramadan_profile`)), object
storage `t/{tenant_id}/tts/`, `ai_usage`.

**AI.** `brief.morning.script` (L2): input `{plan, waiting_for[], risks[], weather?, tone, form_of_address}` →
`{script, sections[]}` (≤ 1,900 chars), PII-redacted; the owner's calendar event titles in the plan do not taint the
run (D-073); failure → repair → chain → template brief; budget `degraded` → cheaper chain, `capped` → template brief
(D-026). `tts.speak` (L2 for the brief): seed `google/gemini-3.8-flash-lite-tts`, replaced by the winner of the T3.3-90 TTS
bake-off (Azure, ElevenLabs and OpenRouter audio models, best Egyptian voice within budget; voice gender chosen
there, D-025/D-034); failure or `capped` → text-only. **Cost rule (D-105):** the brief uses an in-envelope voice (one
that fits the D-026 cap together with every other task); it moves to a premium voice only when a named cost lever
(caching, batching, shorter scripts, a cheaper chain elsewhere) pays for the difference, recorded in 03-ai, and
never silently exceeds D-026.

**Edge cases.**
- No plan yet (generation failed): brief uses the greedy plan (F5.1 fallback).
- Nothing scheduled and nothing due: 30-second brief with goals reminder; never padded to 2 min.
- Owner opens the app before the brief time: Today shows "البريف هيكون جاهز 8:00" with "اعمله دلوقتي" button.
- English UI user with Arabic content titles: script in English, titles kept as written; TTS voice must handle
  mixed script (measured in T3.3-90).
- Brief exceeds 2:15 after synthesis: next day's prompt gets a shorter target; validator warns at > 2,000 chars.
- Phone storage low: audio prefetch skipped; streams on play.
- Device clock in another zone (travel): brief schedule follows `user_settings.timezone` (F4.3 travel prompt).

**Acceptance criteria.**
1. (M2) Scheduler timing (integration test, clock-advance harness, fake AI/TTS): over a simulated 60-day run including
   both DST switch nights, a Ramadan period (10:00 brief time, never before Fajr + 2 h), weekends per `brief_days`,
   a TTS timeout, an AI budget `capped` day and worker outages inside/outside the 2 h grace window, the brief is
   `ready` or `text_only` at `brief_time` on every eligible day whose outage was within grace, exactly one push is
   sent per brief day, and a beyond-grace day generates on first app open. The 30-day production reliability target
   is an SLO monitor in 06-quality §8.4 (window + error budget), checked after release — not a feature-DoD criterion.
2. (M2) Every fact-bearing section references valid input ids; injected test inputs with a fake id are rejected and the
   template brief is used.
3. (M2) Audio duration for the 30-fixture eval set: median 1:30–2:15, none > 2:30.
4. (M2) With the phone in airplane mode after the push, the brief plays fully (audio prefetched).
5. (M2) Lock-screen play/pause/skip works on iOS and Android; Media Session controls work on Chromium web.
6. (M2) "رد" after the brief (the in-app button, not car mode) opens an agent turn whose context includes the brief's
   plan id; replying "تمام ماشي" to a draft plan commits it in that turn (F5.1 AC 9).
7. (M2) When AI budget is `capped`, a text-only brief is delivered and no TTS call is made.
8. (M3) Given weather is enabled, then the brief contains one weather sentence for the owner's city, and request
   captures show that only the city (id/name and its dataset coordinates) left the device — no device coordinates
   (D-042); given it is disabled (default), no weather request is made.
9. (M2) Given car mode lite (M2–M4), then "شغّل البريف" on the car screen and the assistant shortcut start playback of
   today's brief without further taps (D-066) after the one D-087 unlock when app lock is on; the brief is listen-only:
   the closing accept question is skipped, the bundled "رد لما توصل" clip plays when a draft plan is pending, no voice
   reply is requested or accepted, and the draft plan is still a draft afterwards with its accept card on Today.
10. (M5) Given the listen-only car-mode brief of AC 9, then the closing question is played and "تمام ماشي"
    commits the plan after the D-033 voice-only read-back.

**Tests.**
- Unit: assembler (sections from fixtures), grounding validator, number/time spoken-form expansion (shared with F3.3),
  template brief snapshots ar/en.
- Integration: scheduled pipeline timing with fake AI/TTS over the clock-advance harness (AC 1), cache hit on
  identical script, text-only fallback, `capped` budget path.
- E2E: push → open → play offline → reply (iOS/Android); web player; desktop player.
- Eval: 30 brief fixtures judged on grounding (no invented facts), Egyptian naturalness, brevity (03-ai §6 generative
  rubric) + monthly owner listening check.

**Dependencies.** F5.1, F3.3 (TTS provider + text pre-processing), F3.1 (reply), F8.3, F5.4, F8.2, F7.2, F1.4, F1.5,
F1.9, F4.3 (push).

**Milestone.** M2 (seed TTS, car-mode lite entry); M3 winning voice, weather; M5 widget/watch playback.

**Open questions.** None. Weather decided by D-042 (opt-in, city from device GPS, only the city stored/sent; was
O-E5-02; provider is an engineering default, verified in T5.2-11); TTS providers by D-025.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T5.2-01 | `briefs` migration + RLS + sync per 02 §2.7/§2.13 (down, 30 days; `brief.markPlayed` command) | S | F0.5 | M2 |
| T5.2-02 | Brief assembler: plan, fixed points, deadlines, waiting-for, one risk, Hijri date, greeting name | M | T5.1-07 | M2 |
| T5.2-03 | `brief.morning.script` prompt v1 + sections/refs schema + grounding validator + template brief (ar/en) | M | T0.9-92, T5.2-02 | M2 |
| T5.2-04 | TTS assembly: per-section synthesis via `TtsProvider`, ffmpeg concat, upload, `(script_hash, voice)` cache, text-only fallback | M | F3.3, T5.2-03 | M2 |
| T5.2-05 | Scheduling: `morning_brief` rule, T−15 generation, push at T with deep link, grace window, Ramadan time, `brief_days` | S | T5.2-04, T4.3-06 | M2 |
| T5.2-06 | Player UI: chapters, transcript highlight, speed, resume, reply mic; ar/en; RTL transcript | M | T5.2-01 | M2 |
| T5.2-07 | Background playback + lock-screen controls on iOS/Android (verify `expo-audio` background config), Media Session on web, desktop playback | M | T5.2-06 | M2 |
| T5.2-08 | Offline prefetch of brief audio on mobile/desktop + 7-day local cleanup | S | T5.2-06 | M2 |
| T5.2-09 | "Reply to brief": seed agent conversation with brief/plan context | S | T5.2-06, F3.1 | M2 |
| T5.2-10 | Switch to bake-off TTS voice + voice picker in settings | S | T3.3-90, T5.2-04 | M3 |
| T5.2-11 | Weather section (D-042): opt-in toggle (default off), on-device GPS → city from the F5.6 dataset (coarse location permission, no network geocoder), only the city stored (`user_settings.location_city`) and sent; `WeatherProvider` interface + Open-Meteo adapter (verify terms, rate limits) + fake; omitted on failure; AC 8 | S | T5.2-02, T5.6-02 | M3 |
| T5.2-12 | Widget / watch "play brief" entry points | S | F1.4, F1.5 | M5 |
| T5.2-16 | Car-mode lite "شغّل البريف" entry + Siri / Google Assistant shortcut opening `dawwen://brief/today?autoplay=1` (D-066; verify App Intents / App Actions from Expo); listen-only car playback that skips the closing question and plays the bundled "رد لما توصل" clip (clip owned by `T1.9-03`; M5 enables the reply turn); AC 9 | S | T5.2-07, F1.9 | M2 |
| T5.2-17 | Tablet brief player and Today brief card (D-100): readable-width player, transcript beside controls in expanded width, background playback unchanged; tablet screenshots ar/en; gender-neutral script check when `address_gender` is unset (D-101) | S | T5.2-07, T4.7-18 | M2 |
| T5.2-13 | Eval: 30 brief fixtures + judge rubric + duration checks | M | T2.3-91, T5.2-03 | M2 |
| T5.2-14 | Tests: unit (assembler, validator, template), integration (pipeline, cache, capped), E2E (push → offline play → reply) on iOS/Android/web/desktop | M | T5.2-07 | M2 |
| T5.2-15 | Docs: help "Morning brief" (ar/en); ops note on brief timing metrics | S | T5.2-14 | M2 |

---

## F5.3 Close-the-day ritual

**Goal.** In under 3 minutes each evening, settle every planned item (done, moved, dropped, delegated), empty the
head into a capture, and see an honest one-line summary of the day.

**User stories.**
- As the owner, I get "نقفل اليوم؟" in the evening and close the day in a few taps or one sentence.
- As the owner, I say "التقرير خلص، والباقي كله على الحد" and Dawwen applies it after showing me what it will do.
- As the owner, I dump whatever is on my mind before sleeping, and it gets filed.
- As the owner, I see what I actually did today per business, without guilt trips.

**Behavior.**
1. **Trigger.** `nudge_rules.kind='day_close'` at `planning_prefs.close_day_time` (default 21:30) on days with a
   committed or draft plan; manual from Today ("اقفل اليوم") or by voice. Skipped on owner-marked days off without a plan.
2. **Steps.**
   1. **Wins:** items completed today (`userDay(completed_at)` = the plan's day, from any source) listed first
      ("خلصت 6 حاجات النهارده").
   2. **Settle:** each unfinished plan entry with quick actions — خلصت (done) · بكرة (next workday) · يوم تاني
      (date picker) · مش هعملها (cancel or someday) · أديها لحد (F8.3 delegation). Swipe gestures mirror F4.5.
      "الباقي كله بكرة" bulk button.
   3. **Voice option:** one free-form answer is transcribed (F2.1) and parsed by `close.day` into `moves[]`
      referencing plan-entry **handles** (`L<n>`, from the plan's persisted `handle_map`, 03-ai §5.3 rule 1); dates are `WhenSpec` resolved in code (F2.4). A diff preview is shown; applying is
      one action group (bulk confirm when > 5 moves, 02 §5.3).
   4. **Brain dump:** "في حاجة في دماغك؟" opens a normal capture (`captures.source='app_voice'`), processed by the
      standard pipeline. Capture confirmations (D-044) are **not deferred**: per the F4.3 `capture_result`
      policy row they are delivered silently (no sound/vibration) as soon as processing finishes, collapsed into one
      notification per dump keyed by the day-close `reviews.id` ("اتسجّل 7 حاجات"), and the open ritual screen shows
      them as an in-app toast. Needs-review proposals from the dump wait in Inbox › محتاج مراجعة without a push;
      reminders the owner set in the dump follow normal F4.3 reminder rules (quiet hours included).
   5. **Summary card:** done / moved / dropped counts, time per business when F6.5 data exists, one insight from
      `close.day` (e.g. "أغلب المتأجل النهارده كان مكالمات") — omitted when there is nothing meaningful.
3. **Effects.** `plan_entries.outcome` set (`done`/`moved`/`dropped`); `plans.status='closed'`, `closed_at`; moves use
   the shared `postponeItem` command (sets `scheduled_for` to the target workday, skipping days off (days not in `effectiveWorkWeek(...).work_days`) and, from
   M3, confirmed holidays (D-041), and inserts one `item_postponements` row with `source='close_day'` **only when the
   F5.4 counting rule says the item was a commitment**: plan `commit_mode` `manual`/`edited`, or a locked
   `scheduled_for` (`'scheduled_for' ∈ lockedFields(item)`, `item_field_locks`); pushing a due date later always
   counts; it never writes `postponed_count` or `last_postponed_at` — both are server-maintained from the rows); a
   `reviews` row `kind='day_close'` with `content` (counts, moves, insight, `mode: 'manual'|'voice'|'auto'`).
4. **Auto-close.** If not closed before the next day's plan generation, a job closes it with `mode='auto'`: completed
   entries `done`; unfinished ones `moved` and carried as candidates. Counting depends on the plan:
   - **Committed by the owner** (`commit_mode` `manual`/`edited`): carried items count as postponed — one
     `item_postponements` row each, `source='close_day'` (the brief mentions it neutrally).
   - **Draft never accepted, or `commit_mode='auto'`:** entries are **released** — `outcome='moved'` for history,
     items carried as candidates, `scheduled_for` cleared if only the plan commit had set it (not when it is locked
     in `item_field_locks` — those items are commitments and count), and **no** `item_postponements` row is inserted
     for the released ones (the owner never committed to them).
5. **Tone.** No streaks, no red counters; copy reviewed against the principle-7 checklist (T5.3-09).

**Data.** `plans` (`status`, `closed_at`), `plan_entries.outcome`, `items` (`status`, `scheduled_for`,
`completed_at`; `postponed_count`/`last_postponed_at` read-only caches), `item_postponements` (insert),
`item_field_locks` (read), `reviews` (`kind='day_close'`), `captures`, `delegations`,
`time_entries` (read), `nudge_rules`, `notifications`, `action_groups`/`action_log`.

**AI.** `close.day` (L1): input `{day_log (entries as L<n>|title|status lines, items I<n>), user_answers}` →
`{summary, moves[{entry: /^L\d{1,3}$/, action: 'done'|'move'|
'drop'|'someday'|'delegate', when: WhenSpec|null, person_mention: string|null}], insights[]}`. Handles are
mapped to `plan_entry_id`s in code from `plans.summary.handle_map`; unknown handles are dropped by validation and
counted (hallucinated-reference rate = 0 in the eval, 03-ai §6.4); unparseable answer → show the tap UI with a toast "مفهمتش كله — كمّل بإيدك". Tap-only flow
needs no AI.

**Edge cases.**
- A date-only "النهارده" said after midnight and before Fajr (e.g. in the close-day voice answer or a check-in) resolves
  to the end of the running user-day (the next Fajr), not to the new calendar date (D-114, consistent with D-037).
- Owner closes the day at 01:00 (after midnight): the ritual closes the plan whose `period_start` =
  `userDay(now)`; under `day_rollover='fajr'` 01:00 still belongs to the previous day, so that plan is closed. Under
  `midnight`, if today's plan does not exist yet and yesterday's is still open, yesterday's is closed. No fixed
  04:00 boundary.
- Ramadan (Ramadan lite, D-040): default `close_day_time` shifts to after Taraweeh/23:30
  (`religious_prefs.ramadan_profile.close_day_time`).
- Voice answer mentions an item not in the plan ("وكمان الفاتورة خلصت"): matched against today's open items by
  title similarity; shown as an extra move needing confirmation.
- Item completed on another device during the ritual: entry turns to done live (sync); its pending move is discarded.
- "مش هعملها" on a task with a delegation pending: asks whether to cancel the delegation (external follow-up never
  sent automatically).
- Plan has zero unfinished entries: ritual shows wins + brain dump only.

**Acceptance criteria.**
1. (M2) Given 5 unfinished entries of a plan the owner accepted and "الباقي كله بكرة" on a Thursday with the owner
   having set days off {Fri, Sat} (under the D-097 all-days default the target is Friday), then all 5 have
   `scheduled_for` = Sunday, each has exactly one new `item_postponements` row (`source='close_day'`), no command
   wrote `postponed_count`, and one undo reverts all (the rows tombstoned, the count back to its old value).
2. (M2) Given the voice answer "التقرير خلص والباقي على الحد ما عدا مكالمة البنك الغيها", then the preview shows: report
   → done, bank call → cancelled, others → Sunday; nothing changes before the user confirms.
3. (M2) Given no close by the next plan generation, then the previous plan is `closed` with `mode='auto'` and its
   unfinished items appear as carried-over candidates.
4. (M2) Closing the day works fully offline via tap flow; voice flow shows "محتاج نت" offline.
5. (M2) The flow takes ≤ 3 taps for a day where everything planned is done (wins → summary → close).
6. (M2) Given a draft plan the owner never opened or accepted, with 4 unfinished entries, when the next day's generation
   auto-closes it, then all 4 are carried as candidates, no `item_postponements` row is inserted, and none appears as a
   postponement offender or in the F8.5 postponement rate because of that day.
7. (M2) Given `day_rollover='fajr'` and Fajr at 04:52, closing at 03:30 closes the previous day's plan and closing at
   05:10 closes today's (rows from the shared `user-day` fixture).
8. (M2) Given a brain dump at 22:40 that yields 7 items, then exactly one silent collapsed confirmation reading "اتسجّل
   7 حاجات" is delivered within 10 minutes of processing finishing, no confirmation is sent the next morning, and the
   dump counts once against the D-044 push budget (F4.3 AC 14).

**Tests.**
- Unit: `postponeItem` weekend/holiday skipping and `item_postponements` insertion (commitment rule per F5.4; two
  offline devices → two rows), closeDay outcomes, auto-close for
  manual/edited/auto/draft plans, `userDay` cases from the shared `user-day` fixture.
- Integration: voice answer → STT (fake) → `close.day` (fake) → preview → apply; scheduler rule.
- E2E: close the day via taps and via voice on iOS/Android; keyboard flow on web/desktop.
- Eval: 30 Egyptian free-form close answers (incl. code-switch "الـ meeting اتأجل للـ Sunday", Franco) → moves
  accuracy ≥ 90 % exact, 0 actions on items not referenced.

**Dependencies.** F5.1, F5.4, F2.1, F2.4, F4.3, F8.3, F6.5 (optional summary data), F3.7.

**Milestone.** M2; `postponeItem` (T5.3-01) ships in M1 for the F4.5 list swipe/picker; desktop tray prompt M5.

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T5.3-01 | `core` `postponeItem` command (target workday with weekend skip, and holiday skip via `daysOff` once T7.2-02 exists (D-041, M3); `item_postponements` insert with `source='ui'`/`close_day`/`agent` for the **plan-independent F5.4 predicate clauses** only — a locked `scheduled_for` moved later and a due date pushed later; the committed-plan clause (a) is added by `T5.4-01` in M2; inverse tombstones the row; never writes `postponed_count`) — shared with F5.4 and the F4.5 swipe, so M1's `T4.5-02`/`T4.5-16` depend only on M1 tasks (C-24) | S | T4.2-02 | M1 |
| T5.3-02 | `core` `closeDay` command (outcomes, plan closed, `reviews` day_close row) using `userDay()` (F2.4 rollover helper) | M | T5.1-08, T5.3-01, T2.4-02 | M2 |
| T5.3-03 | Auto-close job before next plan generation: count only for `manual`/`edited` plans, release draft/auto-committed entries without incrementing | S | T5.3-02, T5.1-07 | M2 |
| T5.3-04 | `close.day` prompt v1 + output schema with `L<n>` handle regex + validation (unknown handles, WhenSpec resolution in code, persisted handle map reuse) | M | T0.9-92, F2.4 | M2 |
| T5.3-05 | Close-the-day UI flow: wins, settle list with quick actions/swipes, bulk "الباقي بكرة", summary card — ar/en, RTL | L | T5.3-02 | M2 |
| T5.3-06 | Voice answer path: record → STT → `close.day` → diff preview → apply | M | T5.3-04, T5.3-05, F2.1 | M2 |
| T5.3-07 | Brain-dump capture step: silent collapsed capture confirmations per dump (rows in the F4.3 policy table suite, key = day-close `reviews.id`), in-app toast while the ritual is open, no deferral; AC 8 | S | T5.3-05, F1.1, T4.3-18 | M2 |
| T5.3-08 | `day_close` nudge rule + notification with deep link (full content by default, D-043; a ritual push, reserved in the D-044 budget and sent to all devices with cross-device clear, D-077/D-078) + Ramadan default time | S | T4.3-06 | M2 |
| T5.3-09 | Tone/copy checklist (principle 7) applied to all E5 strings; reviewed by owner | S | T5.3-05 | M2 |
| T5.3-10 | Desktop tray "close the day" prompt and keyboard flow | S | T5.3-05, F1.8 | M5 |
| T5.3-11 | Eval: 30 free-form close answers + metrics | S | T2.3-91, T5.3-04 | M2 |
| T5.3-12 | Tests: unit, integration (voice path with fakes), E2E taps + voice on iOS/Android/web/desktop | M | T5.3-06 | M2 |
| T5.3-13 | Docs: help "Close the day" (ar/en) | S | T5.3-12 | M2 |
| T5.3-14 | Shared table fixture `packages/testing/fixtures/time/user-day.ts` ("which user-day is instant X": 03:30 / 05:10 around Fajr, 23:59/00:01, DST switch nights, Ramadan suhoor, both `day_rollover` values); used by E5 tests and offered to E2 (T2.4-08), E6 (T6.1-02) and E8 unit tests — moves to F2.4 if it lands there first | S | T2.4-02, T0.1-06 | M2 |

---

## F5.4 Postponement police

**Goal.** Catch tasks that keep slipping and help the owner make a real decision about each one — do a tiny step now,
split it, delegate it, pin it to a time, or let it go — without nagging.

**User stories.**
- As the owner, when something has been postponed 3 times, Dawwen asks me once what we do about it.
- As the owner, I can say "قسّمها" and get 2–4 concrete subtasks.
- As the owner, I can let it go to "بعدين" without guilt.
- As the owner, I control how strict the police is, or turn it off.

**Behavior.**
1. **Counting — only commitments are postponed.** An item is a *commitment for day D* when any of: (a) it is an
   entry of D's plan with `plans.committed_at` set and `commit_mode` `manual` or `edited`; (b) its `scheduled_for = D`
   is locked (`'scheduled_for' ∈ lockedFields(item)`, an `item_field_locks` row: the owner or an agent acting on his
   explicit request set the day — "اعملها الحد", calendar drag). One `item_postponements` row is inserted
   (`source` `close_day`/`plan`/`ui`/`agent`, `from_date`, `to_date`; the server then refreshes the
   `postponed_count`/`last_postponed_at` caches) when a commitment is moved later: `postponeItem` from close-day
   moves, swipe postpone, agent `items.postpone` ("أجّلها"), or an auto-close carry of a commitment; and on any user/agent change that pushes `due_date`/`due_at`
   later (a due date is the owner's own commitment, whatever the plan state). **Not counted:** entries of drafts the
   owner never accepted, entries of `commit_mode='auto'` plans not covered by (b), and moving an uncommitted item
   (it just gets a day). Moving earlier never counts. Completing resets nothing (history); a new recurring
   occurrence has no rows, so it starts at 0 (F4.3 materialization). No E5 command writes `postponed_count`; offline
   postpones on two devices produce two rows, never an LWW conflict. The same rule feeds the F8.5 postponement rate
   (one shared `core/planning/postponement.ts` predicate).
2. **Offender rule.** postponement count (rows; the cache on the server) `≥ postpone_threshold` (default 3) **or** an entry of **committed**
   (`manual`/`edited`) plans on ≥ 3 distinct days without status change, and not `someday`/`waiting`, and not
   intervened on in the last 7 days. Draft and auto-committed plans never contribute.
3. **Where it appears.** (a) Inline in close-the-day (F5.3) on the entry being moved again — highest priority surface;
   (b) the daily planner marks offenders with a badge and may put one in the brief's "risk" section; (c) a nudge
   (`nudge_rules.kind='postponement'`, `max_per_day` default 1, only inside the owner's nudge window (default 09:00–22:00 every day, D-079; D-044), quiet
   hours and post-adhan window respected; sent to all devices with cross-device clear, D-078) only when neither (a) nor (b) happened that day. Dedupe key `postpone:<item_id>:<iso_week>`.
4. **Intervention sheet** (same on all surfaces): "الحاجة دي اتأجلت 4 مرات — نعمل فيها إيه؟"
   - **اعمل أول خطوة دلوقتي (5 دقايق)** → starts F5.7 focus for 5 min on the item, with "إيه أول خطوة؟" field.
   - **قسّمها** → opens an agent turn seeded with the item ("قسّم المهمة دي لخطوات صغيرة"); the agent proposes 2–4
     subtasks via `items.create` (write, undoable).
   - **أديها لحد** → F8.3 delegation flow.
   - **حدد ميعاد ثابت** → pick a slot today/tomorrow; creates a plan entry + reminder (F4.3) and marks it "pinned"
     (planner must keep it).
   - **سيبها لبعدين / الغيها** → `someday` or `cancelled`, with "تمام، شلناها من دماغك" confirmation.
   - **سيبني** → snooze the police for this item for 7 days.
5. **Badges.** Items with a postponement count ≥ 2 show "اتأجلت ×n" in lists (filterable, F4.5; device counts local
   `item_postponements` rows).
6. **Weekly hand-off.** Top postponed items of the week are passed to F6.1 weekly review.

**Data.** `item_postponements` (insert, count), `item_field_locks` (read), `items` (`status`, `parent_item_id`;
`postponed_count`/`last_postponed_at` read-only caches), `plan_entries` (history),
`nudge_rules`, `notifications` (`dedupe_key`), `reminders`, `delegations`, `action_groups`/`action_log`.
Police snooze is recorded as a `notifications` row with `kind='postponement_snooze'` and `dedupe_key` for 7 days (no
new column).

**AI.** `nudge.compose` (trigger `postponement`, ≤ 140 chars, Egyptian, non-shaming) for the nudge surface; template
fallback strings ar/en if the call fails or budget is capped. Breaking down uses `agent.chat` (interactive) with the
standard tool tiers.

**Edge cases.**
- Item carried by auto-close from a plan the owner committed but never closed: counts, and the nudge text
  acknowledges it neutrally ("الحاجة دي بتترحّل من يوم ليوم"). Carried from an ignored draft or an auto-committed
  plan: does not count (rule 1).
- Recurring task occurrences: each occurrence counted separately.
- Item waiting on someone (`waiting`): excluded (it's not the owner's to do); F8.3 handles follow-ups.
- Offender in an archived workspace: excluded.
- Owner turns police off: no nudges/sheets; badges still show (information, not nagging) unless "hide badges" is set.

**Acceptance criteria.**
1. (M2) Given threshold 3 and a task moved for the 3rd time in close-the-day, then the intervention sheet appears inline
   for that task and no nudge is sent for it that day.
2. (M2) Given 5 offenders, then at most `max_per_day` postponement nudges are sent per day.
3. (M2) Choosing "سيبني" suppresses police for that item for 7 days (no sheet, nudge or brief risk mention).
4. (M2) "قسّمها" produces 2–4 subtasks under the item, undoable as one group.
5. (M1) Moving a due date earlier never inserts an `item_postponements` row.
6. (M2) All police copy passes the tone checklist (T5.3-09) and the eval rubric for non-shaming tone.
7. (M2) Given an item that sat in 5 consecutive auto-closed drafts the owner never accepted (no due date, no locked
   `scheduled_for`), then it has no `item_postponements` rows, it is never an offender, no police sheet/nudge/brief risk
   mentions it, and it does not raise the F8.5 postponement rate.
8. (M2) Given the same item in a plan the owner accepted, then the auto-close carry inserts exactly one
   `item_postponements` row (`source='close_day'`).
9. (M2) Given the same committed item postponed offline on two devices, then after sync it has two rows and a count of 2
   (no LWW loss), and no client ever uploaded a `postponed_count` write (sync command audit).

**Tests.**
- Unit: counting rules (each path × plan `commit_mode` manual/edited/auto/draft × locked `scheduled_for` × due
  date), offender selection, dedupe and snooze windows.
- Integration: detector job + nudge rate limits + quiet hours; agent break-down with fake AI.
- E2E: postpone a task 3 times → sheet → each option (iOS/Android/web/desktop).
- Eval: 20 nudge fixtures judged on tone (non-shaming, specific, Egyptian) via 03-ai generative rubric.

**Dependencies.** F5.1, F5.3, F5.7, F3.7, F3.1, F4.3, F4.5, F8.3, F6.1.

**Milestone.** M2.

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T5.4-01 | Commitment predicate `core/planning/postponement.ts` (shared with F8.5; locks via `lockedFields(item)`), adding the committed-plan clause (a) on top of the M1 clauses already used by `T5.3-01`, + `item_postponements` insertion on all paths (postponeItem, due pushes later, auto-close carry, agent `items.postpone`) with `source`, the commit-mode test matrix and the two-device offline test (AC 9) | S | T5.3-01, T5.1-08 | M2 |
| T5.4-02 | Offender detector (daily job + inline check API for close-day/planner) and snooze/dedupe handling | M | T5.4-01 | M2 |
| T5.4-03 | `nudge.compose` postponement variant (prompt trigger kind) + ar/en template fallbacks | S | T0.9-92, F3.7 | M2 |
| T5.4-04 | Intervention sheet UI (6 options) on mobile/web/desktop + inline embedding in close-the-day | M | T5.4-02, T5.3-05 | M2 |
| T5.4-05 | Option wiring: 5-min focus (F5.7), agent break-down seed, delegation hand-off (F8.3), pinned slot + reminder, someday/cancel | M | T5.4-04, T5.7-02, T4.3-03 | M2 |
| T5.4-06 | "اتأجلت ×n" badges + postponement-count filter preset in views (row count on device, cache on server, F4.5 parity) | S | T4.5-03 | M2 |
| T5.4-07 | Settings: police on/off, threshold, max per day, hide badges | S | T5.1-01 | M2 |
| T5.4-08 | Planner/brief integration: offender badge + risk candidate | S | T5.4-02, T5.2-02 | M2 |
| T5.4-09 | Eval: 20 tone fixtures | S | T2.3-91, T5.4-03 | M2 |
| T5.4-10 | Tests: unit, integration (rate limits), E2E each option | M | T5.4-05 | M2 |
| T5.4-11 | Docs: help "Postponement police" (ar/en) | S | T5.4-10 | M2 |

---

## F5.5 Energy-aware scheduling

**Goal.** Put demanding work in the owner's high-energy hours and light work (calls, WhatsApp replies, admin) in the
low ones, using a profile he sets, a quick morning check-in, and suggestions learned from when he actually gets
things done.

**User stories.**
- As the owner, I tell Dawwen I'm sharpest 9–12 and slow after lunch, and deep work goes in the morning.
- As the owner, on a bad morning I tap "طاقتي قليلة" and the plan shifts hard stuff later or to tomorrow.
- As the owner, in Ramadan my energy pattern is different and the plan respects it.
- As the owner, Dawwen suggests "إنت بتخلّص الحاجات التقيلة بالليل أكتر — نعدل البروفايل؟" and I decide.

**Behavior.**
1. **Profile** (`planning_prefs.energy_profile`): per hour 0–23 a level `high`/`medium`/`low`/`off`. Onboarding presets:
   "صباحي" (high 08–12, medium 12–14, low 14–16, medium 16–19, low 19–22), "بالليل" (low 09–12, medium 12–17, high
   20–24), "عادي" (high 10–13, low 14–16, medium otherwise in work hours), or custom grid. Ramadan variant in
   `religious_prefs.ramadan_profile.energy_profile` (preset: medium 10–13, low 13–Maghrib, off iftar, medium after
   Taraweeh); part of Ramadan lite (D-040), used only when Ramadan mode is active.
2. **Task energy** (`items.energy`): set by the user (chip) or by voice in capture ("دي محتاجة تركيز" → high,
   "مكالمة سريعة" → low — emitted by F2.3 when present; coordination item for the F2.3 schema). When NULL, the
   planner estimates it per entry and stores the guess only in `plan_entries.energy` (never on the item, human beats
   machine); heuristics in code first (type/keywords: calls, WhatsApp, "رد على" → low; "اكتب", "خطة", "عرض" → high),
   model guess second.
3. **Fit scoring.** In greedy and validator: penalty when entry energy > slot energy; `high` entries never placed in
   `low`/`off` slots unless nothing else fits (then flagged "مش أحسن وقت"). The LLM receives the profile and fit rules.
4. **Morning check-in** (`plans.energy_checkin`, 02 §2.7, enum `low`/`ok`/`high` NULL): optional one-tap card on
   Today or a voice phrase ("أنا تعبان النهارده"); `low` downgrades today's profile by one level and re-packs the plan
   (draft: silently; committed: as a suggested diff); `high` upgrades medium → high.
5. **Learning (suggestions only).** Weekly job computes completion-by-hour for items by energy using `completed_at` and
   `time_entries` (F6.5, focus sessions F5.7); if a pattern differs from the profile with enough data (≥ 30
   completions, ≥ 2 weeks), propose a specific profile edit in the weekly review (F6.1) or settings; never auto-apply.

**Data.** `planning_prefs.energy_profile`, `religious_prefs.ramadan_profile.energy_profile`, `items.energy`,
`items.estimate_min`, `plan_entries.energy`, `plans.energy_checkin`, `time_entries`, `items.completed_at`.

**AI.** Inside `plan.daily` (energy per entry in `DailyPlan`). No separate task key. Check-in by voice is handled by
`agent.chat` with tool `plan.energy_checkin` (write).

**Edge cases.**
- Profile missing (skipped onboarding): "عادي" preset applied and a one-time card invites customization.
- All high-energy hours are taken by meetings: high tasks deferred with reason `energy` rather than squeezed in low
  slots, unless due today.
- Night-shift style profile crossing midnight: hours 22–02 belong to the user-day given by `userDay()`
  (`day_rollover`, default Fajr; same rule as F5.3), not a fixed 04:00.
- Check-in after the plan is committed and half done: only future slots re-packed.

**Acceptance criteria.**
1. (M2) Given profile "صباحي" and 2 high + 4 low tasks fitting the day, then both high tasks are placed in 08–12 slots
   when free.
2. (M2) Given check-in `low` on a draft plan, then no high-energy entry remains in a slot whose adjusted level is below
   `medium`, unless due today (flagged).
3. (M2) Planner-guessed energy is stored in `plan_entries.energy` and `items.energy` remains NULL.
4. (M3) Learned suggestions are never applied without explicit acceptance.
5. (M2) The energy grid editor is operable with screen readers (levels announced as text, not color) in ar and en.

**Tests.**
- Unit: presets, fit penalty, check-in adjustment, heuristic classifier (keyword table ar/en/Franco).
- Integration: learning job on synthetic completion histories.
- E2E: set profile in onboarding → plan respects it; check-in re-pack (iOS/Android/web/desktop).
- Eval: energy placement metric in the F5.1 scenario set (share of high tasks in high slots).

**Dependencies.** F5.1, F2.3 (energy cue), F6.1, F6.5, F5.7, F7.2, F0.9 (onboarding/settings surface).

**Milestone.** M2; learned suggestions M3.

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T5.5-01 | `EnergyProfile` zod + presets (incl. Ramadan) in `core/planning/energy.ts` | S | T5.1-01 | M2 |
| T5.5-02 | Energy grid editor + presets in onboarding and settings (accessible, RTL hour axis) | M | T5.5-01 | M2 |
| T5.5-03 | Fit scoring in greedy planner + validator penalty + "مش أحسن وقت" flag | S | T5.1-05, T5.5-01 | M2 |
| T5.5-04 | Energy heuristic classifier (keywords ar/en/Franco) + planner guess path to `plan_entries.energy` | S | T5.1-07 | M2 |
| T5.5-05 | Item energy chip in item detail; coordinate energy cue field with F2.3 extraction schema | S | T4.2-08, F2.3 | M2 |
| T5.5-06 | Implement `plans.energy_checkin` (merged, 02 §2.7); check-in card + agent tool `plan.energy_checkin` + re-pack/diff | M | T5.1-08 | M2 |
| T5.5-07 | Weekly learning job + suggestion surface in settings/weekly review | M | F6.5, F6.1 | M3 |
| T5.5-08 | Tests: unit (presets, fit, classifier), integration (learning job), E2E (onboarding → plan, check-in) | M | T5.5-06 | M2 |
| T5.5-09 | Docs: help "Energy & your plan" (ar/en) | S | T5.5-08 | M2 |

---

## F5.6 Prayer-time anchors

**Goal.** Compute accurate Egyptian prayer times offline and let tasks, habits, reminders and plans anchor to them
("بعد الضهر", "قبل المغرب"), while the planner and notifications respect prayer windows — all optional.

**User stories.**
- As the owner, I say "بعد العصر كلم المورد" and the task is scheduled right after Asr, whatever the clock time.
- As the owner, my plan leaves room for prayers and for Friday prayer.
- As the owner, Dawwen never buzzes me with a nudge right after the adhan.
- As the owner, in Ramadan the plan knows iftar is at Maghrib.
- As the owner (or a SaaS user who doesn't want it), I can turn prayer features off entirely, or only some of them.

**Behavior.**
1. **Computation** (`core/time/prayer.ts`, wraps `adhan`): method Egyptian General Authority of Survey (Fajr 19.5°,
   Isha 17.5°, no extra minute at Dhuhr; SPIKE-09), Shafi Asr, high-latitude rule irrelevant for Egypt but defaulted; returns Fajr,
   Sunrise, Dhuhr, Asr, Maghrib, Isha instants for a date + location; per-date memo cache. Runs identically on device
   and server (no network).
2. **Location — city only (D-042).** City picker with Egypt's governorate capitals and the towns far from them (27 capitals plus at
   least Shalatin, Siwa, Farafra, Abu Simbel and Sharm El Sheikh; coordinates in `packages/i18n` data) plus a world-city fallback list; default Cairo (30.0444, 31.2357). Optional device location
   (`expo-location`, foreground only, coarse) is used **on device only** to pick the nearest city from that dataset and
   suggest a change when > 50 km away; raw device coordinates are never stored or sent. Settings store the chosen
   city: `user_settings.location_lat/lng` hold **the city's dataset coordinates** (the server needs them for
   scheduling prayer-anchored runs) and `user_settings.location_city` (02 §2.2, the single city setting) names the
   city for display and for the brief's weather (F5.2). A capital alone is up to 18 min off in the large governorates
   (SPIKE-09), hence the extra towns.
3. **Anchors.** `AnchorSpec = {prayer, relation: 'after'|'before', offset_min}`; `anchorToInstant(date, spec)`.
   Used by: `reminders.rule='prayer_anchor'` (F4.3), `plan_entries.anchor`, `habits.anchor` (F7.3), F2.4 resolver
   for part-of-day phrases (`after_dhuhr`, `before_maghrib`, …). Default offsets: "بعد X" = X + buffer; "قبل X" =
   X − 30 min.
4. **Planner blocks.** F5.6 owns the single prayer-buffer setting `religious_prefs.prayer_buffer_min` (per prayer);
   F5.1 capacity, E6 capacity/time tracking (instead of a separate `prayer_break_min`) and E8 available minutes all
   read it through `core/time/prayer.ts` `prayerBlocks(date, prefs)`. With `religious_features_enabled` and
   `religious_prefs.features.prayer_anchors` on: a block of `prayer_buffer_min[prayer]` (default 15) at each prayer
   within work hours; with `features.jumuah_block` also on, Friday Dhuhr is replaced by a Jumu'ah block of
   `jumuah_block_min` (default 60, starting 15 min before Dhuhr); Ramadan: Maghrib → iftar block (default 45 min, hard), optional Taraweeh block after Isha. Blocks
   are "soft" for meetings imported from calendars (shown as overlap warning, not moved) and "hard" for task slots.
5. **Notifications.** When the master switch and `features.prayer_anchors` are on, `packages/notify/policy` (owned
   by F4.3) suppresses nudges (not user reminders, and never capture confirmations, which are sent silently per the
   F4.3 `capture_result` row) from adhan time to + `prayer_quiet_min` (F3.7 setting, default 15) (02 §7.1); this feature supplies the prayer instants via
   `core/time/prayer.ts` and adds its rows to the shared policy table suite.
6. **Display.** Today header: next prayer + countdown chip; calendar markers (F4.5); settings page shows today's
   table, method name, location. Dawwen does **not** play adhan sounds or act as a prayer app.
7. **Defaults and switches (D-038).** Religious features are one onboarding choice (F4.7 step 5), **on for the
   owner's tenant**; other tenants choose for themselves (no preselection; skipped = off until chosen). Per feature,
   the switches are exactly the 02 §2.14.2 set `religious_prefs.features.{prayer_anchors, prayer_display, jumuah_block,
   ramadan_mode, habit_templates, ramadan_stats}`, edited in F0.9's religious section (`T0.9-13`); this feature's Settings page
   (الصلاة والمواسم) links there and adds only its values: `prayer_buffer_min`, `jumuah_block_min`, `prayer_quiet_min`
   (F3.7; 0 = off), city, method. `features.prayer_display` gates the next-prayer chip, calendar markers and the prayer table;
   `features.prayer_anchors` gates planner prayer blocks and the post-adhan window; `features.jumuah_block` gates
   the Jumu'ah block. The master switch
   `religious_features_enabled=false` turns all of them off; anchors and dialect phrases ("بعد الضهر") still resolve
   using computed times, because they are time-of-day expressions.
8. **Hijri.** `Intl` `islamic-umalqura` for display, where the device has it (SPIKE-09); Ramadan season dates come from
   F7.2 (user-confirmed).

**Data.** `user_settings` (`location_city`, `location_lat`/`location_lng` = city centroid (02 §2.2),
`time_prefs.prayer_method`, `religious_features_enabled`, `religious_prefs` (`features.prayer_anchors`,
`features.prayer_display`, `features.jumuah_block`, `prayer_buffer_min`, `prayer_quiet_min`, `jumuah_block_min`)), `reminders` (`rule`, `anchor`, `offset_min`), `plan_entries.anchor`, `habits.anchor`,
`scheduled_runs` (recomputed on location change).

**AI.** None (deterministic, ADR-14). LLMs only emit part-of-day spans (F2.4); times are computed here.

**Edge cases.**
- Location changed (travel to Aswan): all anchored reminders for upcoming days recomputed; already-fired ones untouched.
- DST change day: instants computed in UTC and displayed in Africa/Cairo; anchors stay correct.
- "بعد الضهر" said after Asr: resolver rolls to tomorrow's Dhuhr (F2.4 rule), shown in preview.
- Jumu'ah block overlaps an imported meeting: warning, meeting not moved.
- User outside Egypt with Egyptian method: allowed; settings shows a hint to pick a local method (methods list from
  `adhan`).
- Prayer features off but a habit anchored to Fajr exists: habit still fires (explicit user choice).

**Acceptance criteria.**
1. (M1) For Cairo, Alexandria and Aswan, computed times are within ±1 min of the times printed in Egypt on the reference
   dates of SPIKE-09, one in each season. (The official year table may not be copied.)
2. (M1) Times compute offline on iOS, Android, web and desktop with identical results to the server for the same inputs.
3. (M1) Given a reminder "بعد العصر" today, it fires at Asr + buffer (default 15 min) ± 1 min.
4. (M2) Given Friday with Jumu'ah block 60 min, no task slot overlaps Dhuhr − 15 … Dhuhr + 45.
5. (M2) Given `religious_features_enabled=false`, no prayer chips, markers, blocks or post-adhan suppression appear;
   given the master switch on and only `features.prayer_display=false`, the chip, markers and table are hidden but
   planner blocks and post-adhan suppression stay; given only `features.prayer_anchors=false`, blocks and post-adhan
   suppression are gone but the chip, markers and table stay; in every case "بعد الضهر" still resolves; given only
   `features.jumuah_block=false`, all of those show but Friday has the normal Dhuhr buffer instead of the Jumu'ah block
   (D-038). A `settings.update` from E5 code with any field outside the 02 §2.14.2 `religious_prefs` schema is rejected
   (zod allow-list test).
6. (M2) Nudges scheduled within 15 min after any adhan are delayed to the end of the window; user reminders are not.
7. (M1) Given the owner's tenant after onboarding, then all religious features are on; given a new non-owner tenant that
   skipped step 5, then all are off and the "كمّل الإعداد" card still offers the choice (D-038).
8. (M1) Given device location is used to suggest a city, then the only location values in `user_settings`, sync payloads
   and server logs are `location_city` and the city's centroid in `location_lat/lng` (payload-capture test, D-042).

**Tests.**
- Unit: golden comparison with the SPIKE-09 reference in several process time zones; ordering property (Fajr < Sunrise < Dhuhr < Asr < Maghrib <
  Isha); DST boundary days; anchor math; Friday/Ramadan blocks.
- Integration: location change → reminder recompute; notify suppression window.
- E2E: settings city change → Today chip updates (iOS/Android/web/desktop); anchored reminder fires.
- Eval: none (deterministic); F2.4 eval covers phrase → anchor parsing.

**Dependencies.** SPIKE-09, F2.4, F4.3, F4.5, F5.1, F7.2, F7.3, F3.7.

**Milestone.** M1 (core computation, location, anchors — needed by F2.4 and F4.3); M2 planner blocks, UI, notify.

**Open questions.** None. Defaults decided by D-038 (one onboarding choice, on for the owner, editable per feature;
was O-E5-01); location storage follows D-042 (city only).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T5.6-01 | `core/time/prayer.ts`: adhan wrapper (Egyptian method with `dhuhr` adjustment 0, Shafi Asr), memo cache, Ramadan iftar/imsak helpers; incorporate SPIKE-09 results | M | T5.6-11 | M1 |
| T5.6-02 | Location (D-042): dataset of governorate capitals and far towns in `packages/i18n`, city picker, optional coarse device location used on device only to suggest the nearest city; store `user_settings.location_city` + city centroid in `location_lat/lng`, never device coordinates; AC 8 | S | T5.6-01 | M1 |
| T5.6-03 | `AnchorSpec` + `anchorToInstant` helpers used by reminders, plan entries, habits and the F2.4 resolver | S | T5.6-01 | M1 |
| T5.6-04 | `prayerBlocks(date, prefs)` (single source for F5.1, E6 and E8 capacity): per-prayer buffers, Jumu'ah, iftar, optional Taraweeh, soft vs hard handling | S | T5.1-03 | M2 |
| T5.6-05 | UI: next-prayer chip + countdown and calendar markers (gated by `features.prayer_display`), "الصلاة والمواسم" settings page (buffers, Jumu'ah minutes, post-adhan minutes, city, method, today's table; links to the F0.9 `T0.9-13` religious switches instead of duplicating them) | M | T5.6-02 | M2 |
| T5.6-10 | Religious-features consumers (D-038): E5 readers gate on `religious_features_enabled` ∧ `religious_prefs.features.prayer_display` / `.prayer_anchors` / `.jumuah_block` (02 §2.14.2; switches and seeding owned by F0.9 `T0.9-13`, onboarding step 5 by F4.7 `T4.7-12`); no E5-specific religious fields; zod allow-list test; AC 5, 7 | S | T4.7-10, T0.9-13 | M1 |
| T5.6-11 | Run SPIKE-09 (`adhan` vs times printed in Egypt; Hijri dates, Hermes from its source only; also the Ramadan 1449 date that binds D-040) | S | T0.1-04 | M0 |
| T5.6-06 | Post-adhan nudge suppression inputs for the F4.3-owned `packages/notify/policy` (server-side prayer instants per user) + rows in the shared policy table suite | S | T4.3-06, T5.6-01 | M2 |
| T5.6-07 | Recompute pipeline on location/method change (reminders, `scheduled_runs`) | S | T5.6-03, T4.3-05 | M2 |
| T5.6-08 | Tests: timetable golden fixtures (Cairo/Alexandria/Aswan), ordering property, DST days, anchors; cross-platform parity test (Hermes vs Node vs webview) | M | T5.6-01 | M1 |
| T5.6-09 | Docs: help "Prayer times in Dawwen" (ar/en) explaining method, accuracy and off switch | S | T5.6-05 | M2 |

---

## F5.7 Focus mode

**Goal.** Let the owner work on one task for a set time with interruptions held back, capture stray thoughts without
leaving, and record the time spent.

**User stories.**
- As the owner, I say "ركّز معايا على العرض ساعة" and get a timer with only that task on screen.
- As the owner, a thought about another business pops up and I capture it in one tap without losing focus.
- As the owner, Dawwen doesn't notify me about non-urgent things until I finish.
- As the owner, when the session ends I mark done, extend or stop, and the time is logged to the right business.

**Behavior.**
1. **Start.** From an item row/plan entry ("ركّز"), the Today top-3, postponement police (5-min first step), or voice
   to the agent via tool `focus.start` (write; from the دوّن tab or the "اسأل دوّن" chip on a saved capture, D-035). Durations: 25 / 50 / 90 min presets, custom, or "open-ended"; default
   `planning_prefs.focus_default_min`.
2. **Screen.** Task title, "next step" line (editable), timer (count-down or count-up), subtask checklist, quick capture
   button (voice/text → normal capture with `workspace_hint_id` = task's workspace; its confirmation is shown as a
   silent in-app toast, never held — Behavior 3).
   Keep-awake optional. The progress ring runs clockwise in both languages (clocks are not mirrored); only the
   layout mirrors in RTL.
3. **Interruptions.** While a session is active, `packages/notify/policy` (F4.3-owned; this feature adds a `focus`
   input and table rows) holds Dawwen nudges and non-urgent reminders (priority ≥ 2) and delivers them as one
   summary at session end; priority-1 reminders and explicit user-set "exact" reminders still fire. **Capture
   confirmations (D-044) are not held:** per the F4.3 `capture_result` row they are delivered silently as soon
   as processing finishes (in-app toast on the focus screen; on other devices one silent notification per session
   keyed by `focus_sessions.id`, updated in place: "اتسجّل 3 حاجات"). Server knows the session from the synced
   `focus_sessions` row (02 §2.7).
4. **OS integration (best effort).** Android: ongoing notification with timer and Stop; optional DND toggle if the user
   grants notification-policy access (verify permission flow and Play policy). iOS: no programmatic Focus control;
   offer a Shortcuts/Focus Filter integration (verify feasibility in Expo, M5) and a Live Activity timer (verify, M5).
   Desktop: tray timer + global shortcut to start/stop (M5). Web: timer in tab title.
5. **Prayer during focus.** If a prayer time falls inside the session, the master switch and `features.prayer_anchors` are on (D-038) and
   `focus_pause_at_prayer`, a gentle banner
   at adhan offers "وقف مؤقت للصلاة"; paused time is excluded from the logged duration.
6. **End.** Dialog: خلصت (completes item) · كمّل 15 دقيقة · وقف (partial; optional note "وقفت عند…" appended to the
   item body). Writes `time_entries` (`source='focus'`, `workspace_id`, `item_id`, `started_at`, `ended_at` excluding
   pauses as separate entries) and closes the session.
7. **One active session per user.** Starting on another device shows "فيه focus شغال على الكمبيوتر — أكمله هنا؟";
   moving it ends the old one and starts a continuation (same session id chain).

Table `focus_sessions`: columns (incl. `mode` `focus`/`timer` shared with F6.5, `state`, `outcome`,
`continued_from_id`), the one-open-session rule (`timer.start` ends any open session; partial unique index as DB
backstop) and sync scope per 02 §2.7 and §2.13; this feature writes `mode='focus'`. `time_entries` stays
insert-only (02 §3.4 rule 7) — the open session lives in `focus_sessions`, not in `time_entries`.

**Data.** `focus_sessions` (02 §2.7), `time_entries`, `items` (`status`, `body`, `completed_at`), `captures`,
`notifications`, `reminders`, `user_settings` (`planning_prefs`).

**AI.** None for the session itself. `agent.chat` exposes `focus.start` / `focus.stop` (write).

**Edge cases.**
- App killed or phone restarted mid-session: the session survives (synced row); on reopen the timer resumes from
  `started_at`; if past `planned_end_at` by > 2 h, it is auto-ended as `abandoned` and time is logged only up to
  `planned_end_at` (`time_entries.confidence` = 0.5).
- Two devices start a session offline simultaneously: on sync, the server re-executes the later `timer.start`
  against current state (02 §2.7), which ends the earlier session at the later start time in the same action group;
  both devices show the result and the ended session's time is kept in `time_entries`.
- Focus started on an item that gets completed elsewhere: session prompts "اتعلمت خلصت — تقفل الـ focus؟".
- Open-ended session forgotten overnight: auto-end when `userDay()` rolls over (`day_rollover`, default Fajr),
  logging up to the last interaction.
- Focus on a habit: allowed; logs a `habit_logs` value on "خلصت".

**Acceptance criteria.**
1. (M2) Given an active session, then nudges and priority ≥ 2 reminders are not delivered during it and arrive as one
   summary within 1 min of ending; a priority-1 reminder is delivered on time; capture confirmations are not part of
   that summary (AC 4).
2. (M2) Given a 50-min session with a 10-min prayer pause, then `time_entries` totals 50 min of work time and excludes
   the pause.
3. (M2) Given an active session on desktop, then starting one on the phone offers to move it, and only one session is
   active after confirming.
4. (M2) Quick capture inside focus creates a capture with the task's workspace as hint; its confirmation appears as a
   silent in-app toast (and, across devices, one silent collapsed notification per session) within 10 minutes of
   processing finishing, never held until the session ends (F4.3 AC 14).
5. (M2) The session timer stays correct after the app is killed and reopened (iOS/Android).

**Tests.**
- Unit: session state machine, pause accounting, auto-end rules, notify hold/flush.
- Integration: partial unique index conflict via sync; time entry creation; server-side suppression.
- E2E: start by tap and by voice → capture inside → end done (iOS/Android/web/desktop); Android ongoing notification.

**Dependencies.** F4.2, F4.3, F1.1, F3.2, F6.5, F5.6, F1.8 (desktop tray), F1.5 (watch timer, M5), F7.3.

**Milestone.** M2 (in-app focus, notify hold, Android ongoing notification); M5 iOS Live Activity/Focus filter,
desktop tray, watch.

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T5.7-01 | `focus_sessions` migration + partial unique index + RLS + sync per 02 §2.7/§2.13 (`mode='focus'` here; `timer` mode shared with F6.5) | S | F0.5 | M2 |
| T5.7-02 | `core` focus commands (start/pause/resume/end/continue), state machine, `time_entries` insertion, auto-end rules | M | T5.7-01 | M2 |
| T5.7-03 | Focus hold as an extension of the F4.3 `packages/notify/policy` engine (+ rows in its table suite): hold nudges and priority ≥ 2 reminders, end-of-session summary, priority-1 passthrough; capture confirmations excluded from the hold (silent, collapsed per `focus_sessions.id`, F4.3 `T4.3-18`); AC 1, 4 | S | T5.7-02, T4.3-06, T4.3-18 | M2 |
| T5.7-04 | Focus screen (timer, next step, subtasks, quick capture, end dialog) on mobile/web/desktop; ar/en | M | T5.7-02 | M2 |
| T5.7-05 | Prayer-in-session banner + pause accounting | S | T5.7-04, T5.6-01 | M2 |
| T5.7-06 | Android ongoing notification timer + optional DND access flow (verify permission/Play policy) | M | T5.7-04 | M2 |
| T5.7-07 | Agent tools `focus.start`, `focus.stop` + voice phrases fixtures ("ركّز معايا على … ساعة") | S | T5.7-02, F3.2 | M2 |
| T5.7-08 | Spike + build: iOS Live Activity timer and Focus Filter/Shortcuts integration from Expo (verify feasibility) | M | T5.7-04, T1.4-01 | M5 |
| T5.7-09 | Desktop: tray timer + global shortcut start/stop (Tauri) | S | T5.7-04, F1.8 | M5 |
| T5.7-10 | Tests: unit (state machine, pauses), integration (sync conflict, suppression), E2E on iOS/Android/web/desktop | M | T5.7-06 | M2 |
| T5.7-11 | Docs: help "Focus mode" (ar/en) | S | T5.7-10 | M2 |
| T5.7-12 | Tablet focus screen and ritual/police sheets (D-100): centered readable-width layouts, sheets as popovers/dialogs on medium/expanded widths; tablet screenshots ar/en for close-the-day, police sheet and focus | S | T5.7-04, T5.3-05, T5.4-04, T4.7-18 | M2 |

---

## Open questions

None open. Decided and removed: O-E5-01 → D-038 (religious features: one onboarding choice, on for the owner,
editable per feature); O-E5-02 → D-042 (weather opt-in, city from device GPS, only the city stored/sent). Rituals
and the nudge window: **D-099** — the three rituals (morning brief 08:00, close-the-day, weekly review) fire at their
own times (`brief_time`, `close_day_time`, weekly slot) and are never gated by the D-079 nudge window, which limits
nudges only; they stay reserved against the push budget (D-077). Work week: **D-097** (all seven days are workdays,
09:00–21:00 default, per-workspace overrides).
