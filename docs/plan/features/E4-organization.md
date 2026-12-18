# E4 Organization

**Epic overview.** E4 is the structure everything else files into and the surfaces where the owner works with it:
businesses (workspaces), projects and groups, tags, priorities and statuses, deadlines and reminders, the people
directory, the four views (list, board, calendar, timeline), two-way calendar integration and the app shell that
frames every screen (tabs/sidebar, unified Inbox, Today launch screen). E2 (understanding) writes into these
containers, E3 (agent) manipulates them through tools, E5–E8 plan on top of them.

Epic-wide rules (apply to every feature below, not repeated per feature):

- **Commands, not writes.** Every mutation is a `packages/core` command executed locally (PowerSync SQLite) or on the
  server (Drizzle) through the `Repo` interface (ADR-02), producing one `action_groups` row + `action_log` rows, so
  every change is undoable offline (02 §3.4, §5.4). Agent tools are thin wrappers over the same commands with a risk
  level `read`/`write`/`bulk`/`external` (02 §5.3; 03-ai §7.1 tiers T0–T3).
- **Tenancy.** Every table carries `tenant_id`; composite FKs; RLS (D-002, ADR-06). Cross-tenant fuzz tests cover
  every new route and tool.
- **Bilingual and RTL.** Every string is in `packages/i18n` (ar + en, ICU plurals; Arabic has six plural forms).
  Layout uses logical properties (`start`/`end`), mirrored icons, digits per `user_settings.numerals` — **Western
  digits (0–9) by default** in the Arabic UI, Arabic-Indic as a setting (D-062; examples in this file use the
  default). Dates show Gregorian primary and Hijri secondary when enabled. Copy tone (D-061): light Egyptian for
  conversational text (prompts, toasts, empty states, agent replies), clear MSA for precise labels and settings
  (status/priority chips, filter names, settings rows). Fonts IBM Plex Sans Arabic / IBM Plex Sans (D-060, F0.2).
- **Notifications.** Push content is full by default with a setting for minimal content (D-043); volume is moderate
  — about 12 pushes/day, a confirmation push per capture, nudges only inside the owner's windows (D-044); class caps
  and counting are owned by F3.7, the delivery engine by F4.3.
- **App lock** (D-045, F0.4): on by default after 5 min in background. E4 screens that show data sit behind it;
  capture entry points (record button overlay, capture shortcuts, lock-screen recording, D-067) work without unlock
  and show no data.
- **Offline.** All reads and all edits in E4 work offline; only agent voice commands, calendar sync and server push
  need a connection.
- **Human beats machine.** A field the user edits by hand gets an `item_field_locks` row (02 §2.4, read through
  `core` `lockedFields(item)`); pipeline and agent writes to it become suggestions (02 §3.4 rule 6).
- **Postponements are rows, not counters.** Every postpone inserts an append-only `item_postponements` row (02 §2.4,
  §3.4 rule 7); `items.postponed_count` is a server-maintained cache that no E4 command writes. Reads (filters, sort,
  badges) use the cache on the server and the count of local `item_postponements` rows on the device.
- **Schema additions are merged in 02** ([§2.14.3](../02-architecture.md#2143-accepted-additions-register)):
  `items.series_id`/`original_start`/`original_date` + `item_occurrence_overrides` (F4.3, 02 §2.4, `T4.3-04`);
  `saved_views` (F4.5, 02 §2.13, `T4.5-05`); `calendar_events`, `calendar_links.recurring_event_id`/`instance_key`
  and `calendars.is_dawwen_target` (renamed from E4's `is_dawwen`; F4.6, 02 §2.10, `T4.6-02`), with the cycle-3
  owner `user_id` and `in_window` columns (02 §2.1, §2.13); `user_settings.shell_prefs` (F4.7, 02 §2.14.2). The
  full column lists of `item_occurrence_overrides`, `calendar_events` and `saved_views` stay in this file (02 §2.14.3
  accepts them "as specified there"). **One pending proposal:** `calendar_events.organizer_is_self` (F4.6 Behavior 4,
  for the D-073 taint rule) — the 02 owner adds it to the §2.14.4 Pending list / §2.14.3; it is marked *Proposed*
  where used until then.
- **Time zones.** One rule (F4.1 Behavior 2): instants in UTC; all resolution and display in
  `user_settings.timezone`; `workspaces.timezone` only for recipient-facing times and send windows.
- **Outbound HTTP.** Any server-side request to a user- or client-supplied URL (CalDAV, Web Push endpoints) goes
  through `packages/integrations/http` `safeFetch` (02 §9 "Outbound HTTP policy", T4.3-16).

| Feature | Milestone (first usable) | Later increments |
|---|---|---|
| F4.1 Workspaces & switcher | M1 | M2 voice switch |
| F4.2 Projects, groups, tags, priorities, statuses | M1 | M2 tag/group management, agent tools |
| F4.3 Deadlines, reminders & notifications | M1 | M2 web push, M4 WhatsApp channel, M5 desktop |
| F4.4 People directory | M1 | M2 merge, M3 contact picker + erase UI (`person.erase`, T0.10-13) |
| F4.5 Views | M1 (list) | M2 board + calendar + saved views, M3 timeline |
| F4.6 Calendar integration | M2 (read) | M3 "Dawwen" calendar write (plan blocks), write-back, CalDAV; M7 Google verification |
| F4.7 App shell & navigation | M1 (tabs, record button, unified Inbox with all four segments, Today, first run) | M2 دوّن (Agent) tab, palette commands, brief/plan cards, voice interview offer |

---

## F4.1 Workspaces (businesses) & switcher

**Goal.** Let the owner model each business (plus Personal) as a workspace and switch the app's context by tap,
keyboard or voice ("حوّلني على شركة X"), with every view able to show one workspace or the whole portfolio.

**User stories.**
- As the owner, I create one workspace per business with an Arabic and an English name, a color and an icon, so my
  captures land in the right business and I can tell them apart at a glance.
- As the owner, I say "حوّلني على المطعم" and the app switches to that business without me touching the screen.
- As the owner, I pick "كل الشركات" to see everything across businesses.
- As the owner, I add business vocabulary (branch names, product names, supplier nicknames) so speech-to-text and
  extraction recognize them.
- As the owner, I archive a business I closed or sold without losing its history.

**Behavior.**
1. **Bootstrap.** Tenant creation inserts one workspace `kind='personal'`, `name='شخصي'`, `name_alt='Personal'`.
   It can be renamed and recolored but not archived or deleted (there must always be a filing target).
2. **Fields.** `name` (required, 1–60 chars, unique per tenant after Arabic normalization — `core/text/normalizeArabic`
   folds alef/yaa/taa-marbuta, strips tatweel/harakat, maps Franco digits), `name_alt` (other language, optional),
   `kind` (`business`/`personal`), `color` (one of 12 palette tokens, each checked ≥ 3:1 against light and dark
   surfaces), `icon` (icon-set name or a single emoji), `timezone` (NULL = user zone; see the time-zone rule below),
   `capacity_share_pct` (read-only here; edited in F6.2), `vocabulary` (≤ 200 terms,
   each `{term, variants[] (Arabic/Latin/Franco), kind: 'product'|'place'|'jargon'|'brand'}`).

   **Time-zone rule (one rule for the whole plan; to be stated in 02 §2.1 and referenced by E2/E4/E6).** Instants are
   stored in UTC. Every date resolution ("بكرة", "آخر الأسبوع"), due/overdue computation, display, plan and period
   uses `user_settings.timezone` (default `Africa/Cairo`). `workspaces.timezone` is used **only** for recipient-facing
   times and send windows (e.g. a WhatsApp follow-up to a supplier in Dubai is sent inside *his* working hours, F9.5,
   and the message text states the time in his zone) and as an optional secondary clock on that workspace's event
   details ("11 الصبح عندك · 12 الضهر في دبي"). It never changes which day an item is due.
3. **Aliases.** Name, `name_alt` and user-added aliases are written to `entity_aliases`
   (`entity_type='workspace'`, `source='user'`, `script` detected) so routing (F2.6) and voice switching resolve
   "المطعم", "زايد", "Zayed Kitchen", "el mat3am" deterministically before any LLM.
4. **Active scope.** `activeScope = {kind:'workspace', id} | {kind:'portfolio'}`. It is **device-local** (local-only
   key-value table in `sync/client`, not synced), so the phone can be in "المطعم" while the desktop shows the
   portfolio. Default after install: portfolio. Effects:
   - Views (F4.5) filter by the scope; the scope chip is always visible in the header.
   - Captures started while a workspace is active set `captures.workspace_hint_id` **at record start** (switching
     mid-recording does not change it). The hint is a strong prior for F2.3/F2.6, not a hard override: extraction may
     file elsewhere only with high confidence and an explanation ("قلت 'مخزن المصنع' فحطيتها في المصنع").
   - Agent conversations started in a scope store `agent_conversations.workspace_id`; read tools default to that
     workspace unless the user asks portfolio-wide (03-ai §7.1 T0).
   - Nudges, reminders and the daily plan are **not** filtered by scope (they are portfolio by nature).
5. **Switching.**
   - Tap: header switcher (sheet on mobile, popover on web/desktop), ordered by `sort_key`, search field when > 7
     workspaces, "كل الشركات / All businesses" pinned first.
   - Keyboard (web/desktop): `Ctrl/Cmd+0` portfolio, `Ctrl/Cmd+1…9` workspaces by order (registered in the F4.7
     shortcut registry); from M2 also the F3.5 command palette (`T3.5-14`) via `paletteRegistry`.
   - Voice/agent: tool `workspaces.switch` (F3.2 catalog name and risk — `read`, client state only: it sets
     `agent_conversations.workspace_id` and writes no `action_groups`). The server resolves the target via
     `entity_aliases` (exact → trigram); if > 1 candidate within 0.1 similarity, the agent asks with chips. The
     tool result carries the F3.2 client directive `client_action: {type: 'set_scope', scope}` (envelope defined once
     in F3.2, shared with `views.open` → `open_view`, F4.5), which the client applies to `activeScope`. So
     "افتحلي شغل النور" always changes the visible scope.
     Covered utterances include: "حوّلني على شركة X", "افتح شغل المطعم", "خليني في الشخصي", "وريني كل الشركات",
     "روح على الـ agency", Franco "7awelny 3ala el mat3am". **Entry points (D-035):** the phrase is handled by the
     agent — in the دوّن tab (D-063) or its voice input — or from the main record button: that button always saves a
     capture first, and because the utterance sounds like a command the saved capture shows the one-tap "اسأل دوّن"
     chip (F1.1/F2.3), which sends it to the agent and so performs the switch. Offline: voice switching is unavailable
     (agent needs a connection); the chip and the agent input show "التحويل بالصوت محتاج نت — اختار من القائمة".
6. **Archive.** Sets `archived_at`; the workspace disappears from the switcher, from extraction context packs and from
   routing candidates; its items stay searchable with an "مؤرشف / Archived" badge; restore is one tap. Naming an
   archived workspace by voice makes the agent offer to unarchive (risk `write`). Hard deletion is F0.10
   (`deletion_requests.scope='workspace'`, 7-day grace) and is linked from the archive screen.
7. **Visual identity.** Workspace color appears as a 4 dp inline-start bar on rows and cards (`borderStartWidth`, so
   it flips in RTL) plus the icon; color is never the only signal (WCAG 1.4.1).

**Data.** `workspaces` (all columns in 02 §2.3), `entity_aliases` (`entity_type='workspace'`), `captures.workspace_hint_id`,
`agent_conversations.workspace_id`, `action_groups`/`action_log`, device-local key-value store (`sync/client`, not
synced) for `activeScope`.

**AI.** `agent.chat` calls `workspaces.switch` / `workspaces.list` (F3.2 catalog names). `route.workspace` is used when the user re-files an
item by voice ("حوّلها على المصنع") — that is an `items.move` call, owned by F2.6, listed here because the phrase is
the same family. Failure: agent unavailable or budget capped → the mic button falls back to opening the switcher.

**Edge cases.**
- Near-duplicate names ("المطعم" vs "مطعم التجمع"): alias resolution prefers exact alias; otherwise disambiguation chips.
- Recording in progress while switching: hint stays the one at record start (AC 4).
- User renames a workspace: old name kept as an alias with `source='user'` for 90 days so old phrasing still routes.
- Workspace with zero items: views show an empty state with a "سجّل أول حاجة" capture button.
- Archived workspace referenced by a scheduled reminder/plan entry: the reminder still fires; the plan generator
  skips archived workspaces' items.
- Two devices archive and edit the same workspace offline: field-level LWW; archive wins visibility (02 §3.4).
- Name typed only in Franco ("Kahwet 3am Sayed"): stored as typed; `script='franco'` alias generated.

**Acceptance criteria.**
1. Given a new tenant, when bootstrap completes, then exactly one `personal` workspace exists and cannot be archived
   or deleted (command returns `E_WORKSPACE_PERSONAL_LOCKED`).
2. Given workspaces "المطعم" and "المصنع", when the user creates "المطعم " or "المطعّم", then creation is rejected
   as a duplicate after normalization.
3. Given the owner says "حوّلني على المطعم" online to the agent (دوّن tab), then within 2 s (p50) the header shows
   "المطعم" and the list shows only that workspace's items; given the same utterance into the main record button,
   then a capture is saved first (D-035) and tapping its "اسأل دوّن" chip produces the same switch.
4. Given workspace A is active when recording starts and the user switches to B before stopping, then
   `captures.workspace_hint_id = A`.
5. Given a workspace is archived, then it is absent from the switcher, from the extraction context pack and from
   routing candidates, and its items remain findable in search with the archived badge.
6. Given the app is offline, all create/edit/archive/reorder operations succeed locally and sync after reconnect with
   no duplicate rows.
7. Every screen of this feature passes RTL and LTR visual snapshots and screen-reader labels in ar and en.

**Tests.**
- Unit: command invariants (Personal lock, normalized uniqueness, archive/unarchive inverses), alias generation.
- Integration: RLS cross-tenant (foreign `workspace_id` → 404), sync round trip of create/archive, `entity_aliases`
  rows maintained on rename.
- E2E (iOS, Android, web, desktop): create workspace → switch → capture → hint recorded; keyboard shortcuts on
  web/desktop.
- Eval: ≥ 30 switch utterances (Arabic, English, Franco, code-switched) in the agent tool-call suite; target ≥ 97 %
  correct `workspaces.switch` target, 100 % no data writes (no `action_groups`). Smoke subset on PRs, full suite
  manual/before releases within the $15/month CI eval budget (D-029); fixtures derived from the owner's speech are
  stored privately and encrypted, never in the public repo (D-028).

**Dependencies.** F0.2, F0.3, F0.4, F0.5, F1.1 (capture hint), F2.6 (aliases/routing), F3.1, F3.2 (voice switch).

**Milestone.** M1 (management, tap/keyboard switch, capture hint); M2 (voice switch).

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T4.1-01 | Drizzle schema + migration for `workspaces` (CHECKs, `sort_key`), RLS policy, sync-stream entry; tenant bootstrap inserts the Personal workspace | M | F0.4, F0.5 | M1 |
| T4.1-02 | `core` commands `createWorkspace`, `updateWorkspace`, `archiveWorkspace`, `unarchiveWorkspace`, `reorderWorkspace` with normalized-name uniqueness, Personal lock, inverses | M | T4.1-01 | M1 |
| T4.1-03 | Alias maintenance: name/name_alt/aliases/rename-history → `entity_aliases` (server side on upload apply), script detection | S | T4.1-02 | M1 |
| T4.1-04 | Device-local `activeScope` store in `sync/client` + `useActiveScope()` hook + scope-aware query helper used by all views | S | T4.1-02 | M1 |
| T4.1-05 | Workspace management screens (list, create/edit sheet with palette/icon picker, vocabulary editor, archive/restore, link to deletion) — ar/en, RTL | M | T4.1-02, F0.2, F0.3 | M1 |
| T4.1-06 | Header switcher (mobile sheet, web/desktop popover, search > 7, portfolio entry) + keyboard shortcuts `Ctrl/Cmd+0…9` (the palette's workspace-switch command registers through `paletteRegistry` in `T3.5-14`, M2; not here) | M | T4.1-04 | M1 |
| T4.1-07 | Capture integration: stamp `captures.workspace_hint_id` from scope at record start (app voice, text, desktop hotkey) | S | T4.1-04, F1.1 | M1 |
| T4.1-08 | Vocabulary hand-off: expose workspace vocabulary + aliases to the STT hint builder and extraction context pack (contract test with F2.1/F2.3) | S | T4.1-03 | M1 |
| T4.1-09 | Agent tools `workspaces.list` (read) and `workspaces.switch` (read, client state only; F3.2 names/risk; `client_action: set_scope` directive handled in `api-client`), disambiguation chips, unarchive offer | M | T4.1-04, F3.2 | M2 |
| T4.1-10 | Eval fixtures: 30+ switch utterances (ar/en/Franco/code-switch) added to the agent tool-call suite | S | T4.1-09, T2.3-91 | M2 |
| T4.1-11 | Tests: unit + integration (RLS, sync, aliases) + E2E create→switch→capture on iOS/Android/web/desktop | M | T4.1-06, T4.1-07 | M1 |
| T4.1-12 | Docs: help page "Businesses & switching" (ar/en); developer note on scope semantics and the `set_scope` client action | S | T4.1-09 | M2 |

---

## F4.2 Projects, groups, tags, priorities, statuses

**Goal.** Give items a clear place (workspace → group → project → parent item), a priority, a status lifecycle and
tags, with Egyptian wording, so filing and planning have stable structure.

**User stories.**
- As the owner, I create projects inside a business ("افتتاح فرع التجمع") and group them ("الفروع", "التسويق").
- As the owner, I say "دي مستعجلة جداً" or tap a priority and the task becomes top priority.
- As the owner, I move a task through statuses (هعملها → شغال فيها → خلصت) and see project progress.
- As the owner, I tag things (#موردين, #ضرايب) across businesses and filter by tag.
- As the owner, I break a task into subtasks.

**Behavior.**
1. **Projects.** Belong to one workspace; optional `group_id` (same workspace), optional `goal_id` (F7.1 link; shown
   as "ليه؟" line). Status `active` → `paused` ⇄ `active` → `done` → `archived`; `archived` is reachable from any state;
   reopening `done`/`archived` → `active`. Items of a `done` project that are still open trigger a prompt: "فيه 3
   حاجات لسه مفتوحة — أقفلهم ولا أنقلهم؟".
   Moving a project to another workspace moves its open and closed items with it and is a `bulk` action (confirm with
   count preview; 02 §5.3 "cross-workspace moves").
2. **Groups.** Optional, one level only, ordered by `sort_key`; deleting a group ungroups its projects (never deletes
   them).
3. **Item statuses** (`items.status`, tasks and follow-ups only; other types have NULL). Chip and filter labels are
   precise labels, so the ar label is clear MSA (D-061); the Egyptian phrasing is used in conversational copy and is
   understood as a voice cue (F2.3). Final strings are confirmed in the T4.2-12 copy review.

   | Value | ar label (MSA) | Egyptian (voice / conversational) | en |
   |---|---|---|---|
   | `inbox` | الوارد | الوارد | Inbox |
   | `todo` | للتنفيذ | هعملها | To do |
   | `in_progress` | قيد التنفيذ | شغال فيها | In progress |
   | `waiting` | بانتظار شخص | مستني حد | Waiting |
   | `done` | مكتملة | خلصت | Done |
   | `cancelled` | ملغاة | اتلغت | Cancelled |
   | `someday` | لاحقاً | بعدين | Someday |

   Transitions are a table in `core` (`core/items/statusMachine.ts`); any open state → `done`/`cancelled`/`someday`
   allowed; `done` → `todo` (reopen) clears `completed_at`; entering `done` sets `completed_at` (server time on apply,
   client time shown until sync). Entering `waiting` prompts for the person (optional) and hands over to F8.3 when
   chosen. `inbox` means "not triaged": pipeline-filed items with `filing_state='needs_review'` stay `inbox`.
4. **Priorities** (`items.priority` smallint 1–4, NULL = unset). Labels (MSA, D-061): 1 "عاجل جداً / Urgent",
   2 "مهم / High", 3 "عادي / Normal", 4 "منخفض / Low"; conversational equivalents "ضروري جداً" and "لما أفضى".
   Extraction emits 1..4 directly (`ExtractResult` v2, 03-ai §5.3; no mapping layer). Voice cues handled by F2.3
   (e.g. "مستعجلة"، "ضروري النهارده" → 1; "مش مستعجلة"، "على رواقة" → 4). Sorting puts NULL after 4.
5. **Tags.** `workspace_id` NULL = tenant-wide, else workspace-scoped. Name uniqueness per `(tenant, workspace,
   normalized name)`. Typed hashtags in text capture (`#ضرايب`, `#supplier`) become tags (create-if-missing, scope =
   active workspace, else tenant-wide). Rename, merge (re-points `item_tags`; `bulk` when > 5 items), delete (removes
   links; undoable). Tag names and aliases go to `entity_aliases (entity_type='tag')`.
6. **Subtasks.** `items.parent_item_id`, depth ≤ 3; subtasks inherit workspace and project on creation; completing
   the last open subtask prompts to complete the parent; completing a parent with open subtasks asks "أخلّص
   الباقي؟". Progress = done / (total − cancelled), shown on parent and project.
7. **Inline editing everywhere.** Item rows and the detail screen expose status, priority, project, tags and parent as
   chips with quick menus; mobile long-press menu, web/desktop right-click and shortcuts (`1–4` priority, `s` status,
   `p` project, `t` tag).

**Data.** `project_groups`, `projects`, `tags`, `item_tags`, `items` (`status`, `priority`, `project_id`,
`parent_item_id`, `completed_at`, `sort_key`), `item_field_locks`, `entity_aliases` (`project`, `tag`),
`action_groups`/`action_log`.

**AI.** None owned. Consumes `extract.items` fields (`project_id`, `priority`, `tags`) via F2.3/F2.6 and is
manipulated by `agent.chat`/`agent.tool_use` through tools defined here.

**Edge cases.**
- Project moved to another workspace while offline on another device that adds an item to it: the `core` item
  commands (`createItem`, `moveItem`, `updateItem` with `project_id`) enforce the invariant "item `workspace_id` =
  its project's `workspace_id`". The server re-executes the uploaded command against current Postgres state (02 §3.4
  rule 4), so the same invariant decides there: the command declares that the project wins, and the outcome is
  `reconciled` (the item is created in the project's current workspace; the `sync_commands` outcome records the
  adaptation). There is no separate upload-applier check and no server fix-up command.
- Tag with the same name in two workspaces plus a tenant-wide one: filter UI shows the workspace badge.
- Subtask moved to another project: allowed; parent link kept; progress counts by parent, not project.
- Deleting a project: soft delete; items move to the workspace's "بدون مشروع" bucket (not deleted).
- Status `waiting` without a person: allowed; shows in "مستني" view with "مين؟" prompt.
- Priority set by the user is locked against pipeline/agent overwrite (`item_field_locks` row, `lockedFields(item)`).

**Acceptance criteria.**
1. Given an item in `done`, when reopened, then `status='todo'` and `completed_at` is NULL, and one undo restores
   `done` with the original `completed_at`.
2. Given a disallowed transition (e.g. `inbox` → `waiting` for a `note` item), then the command fails with
   `E_STATUS_TRANSITION` and nothing is written.
3. Given a project with 12 items is moved to another workspace, then a confirmation shows "12 حاجة هتتنقل", and
   after confirmation all 12 items have the new `workspace_id` in one action group that a single undo reverts.
4. Given a text capture "كلم المحاسب #ضرايب", then the filed item has tag "ضرايب".
5. Given tags "موردين" and "الموردين" are merged, then all items carry the surviving tag and the alias of the merged
   one resolves to it.
6. Status and priority chips render the MSA ar labels and the en labels per the table (D-061), with correct plural
   forms in counts ("حاجتين", "3 حاجات", "11 حاجة") and Western digits by default (D-062).

**Tests.**
- Unit: status machine (every pair), priority enum/labels (1..4, NULL sorts last), subtask depth/progress, tag
  normalization/merge, project/workspace invariant in every item command.
- Contract: the same command suite against `sync/client` (SQLite) and `db` (Drizzle) repos (02 §5.2).
- Integration: server re-execution of an offline `createItem` into a project moved meanwhile ends `reconciled` in the
  project's new workspace; cross-tenant FK fuzz.
- E2E: create project → file item → change status/priority/tags → undo, on iOS/Android/web/desktop.

**Dependencies.** F4.1, F0.5, F2.3, F2.6, F3.2, F7.1 (goal link display only).

**Milestone.** M1; tag/group management UI and agent tools M2.

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T4.2-01 | Drizzle schema + migrations for `project_groups`, `projects`, `tags`, `item_tags`; item CHECKs for status/priority per type; RLS; sync streams | M | T4.1-01 | M1 |
| T4.2-02 | `core/items/statusMachine` + priority enum/labels (1..4 stored as-is, no mapping); commands `setStatus`, `setPriority`, `completeTask`, `reopenTask` with inverses | M | T4.2-01 | M1 |
| T4.2-03 | `core` project/group commands (create, rename, status change, regroup, soft delete, cross-workspace move as bulk with items) | M | T4.2-01 | M1 |
| T4.2-04 | `core` tag commands (create, rename, merge, delete), normalized uniqueness, hashtag parser for text capture | M | T4.2-01 | M1 |
| T4.2-05 | Subtasks: `parent_item_id` depth rule, inheritance on create, completion prompts, progress calculation | S | T4.2-02 | M1 |
| T4.2-06 | `core` command invariant: item `workspace_id` must equal its project's workspace, enforced in every item command on device and on server re-execution (02 §3.4 rule 4), with `reconciled` semantics for concurrent project moves | S | T4.2-03, F0.5 | M1 |
| T4.2-07 | Project list per workspace with collapsible groups + project detail (items, progress, goal "ليه؟" line) — mobile, web, desktop layouts | M | T4.2-03, F0.2 | M1 |
| T4.2-08 | Item detail + row chips for status/priority/project/tags/parent; long-press (mobile), right-click and shortcuts (web/desktop) | M | T4.2-02, T4.2-05 | M1 |
| T4.2-09 | Tag manager (rename/merge with preview) and project-group manager screens | S | T4.2-04 | M2 |
| T4.2-10 | Project/tag names → `entity_aliases` maintenance for routing | S | T4.2-03, T4.2-04, F2.6 | M1 |
| T4.2-11 | Agent tools: `projects.list/create/update/move` (move = bulk), `tags.apply/remove`, `items.set_status` with ar/en previews (priority changes go through F3.2 `items.update {priority}`; `items.set_priority` is retired) | M | T4.2-03, T4.2-04, F3.2 | M2 |
| T4.2-12 | i18n: status/priority labels (MSA labels + Egyptian conversational variants, D-061; owner copy review), ICU plurals for counts, Western/Arabic-Indic digits (D-062), RTL review of chips and menus | S | T4.2-08 | M1 |
| T4.2-13 | Tests: unit + Repo contract suite + server re-execution integration + E2E (iOS/Android/web/desktop) | M | T4.2-08, T4.2-06 | M1 |
| T4.2-14 | Docs: help pages "Projects & tags", "Statuses & priorities" (ar/en); developer note on the status machine | S | T4.2-13 | M1 |

---

## F4.3 Deadlines, reminders & notifications

**Goal.** Make deadlines precise and Egyptian-readable, fire reminders exactly once on every platform (even offline),
and give the owner one notification inbox with Done/Snooze actions, respecting quiet hours and prayer windows.

**User stories.**
- As the owner, I say "فكرني أكلم المورد بعد المغرب" and get a reminder right after Maghrib.
- As the owner, I see "متأخرة يومين" or "آخر الأسبوع" instead of raw dates.
- As the owner, I set a recurring task "كل يوم شغل الصبح راجع الطلبات" that skips Friday and Saturday.
- As the owner, I tap Done or Snooze "بعد الصلاة" on a notification without opening the app, even offline.
- As the owner, I'm not disturbed during my quiet hours or right after adhan by anything that isn't urgent.

**Behavior.**
1. **Deadline model** (`items.due_at`, `due_date`, `due_precision`): `exact` uses `due_at`; `day`/`week`/`month`/`fuzzy`
   use `due_date` (the day F2.4 resolved; "آخر الأسبوع" = last workday, Thursday by default; "آخر الشهر" per
   `month_end_convention`; "قبل X" rows per the F2.4 table — this feature never re-derives these, 03-ai §5.4).
   Overdue rule (in `user_settings.timezone`, F4.1 time-zone rule): `exact` → now > `due_at`; `day`/`week`/`month`
   → after the end of `due_date` (whatever day F2.4 stored); `fuzzy` → never overdue, only "قرب" after `due_date`.
2. **Display** (`core/time/formatDue`, ar/en): relative within ±7 days ("النهارده 3 العصر", "بكرة الصبح",
   "بعد بكرة", "الخميس", "متأخرة يومين", "آخر الأسبوع"), absolute beyond ("15 يناير"), Hijri secondary when enabled
   ("15 رجب"). Times use Egyptian day parts (الصبح/الضهر/العصر/المغرب/بالليل) only as words next to the clock time,
   never instead of it.
3. **Recurrence — one model for tasks and Dawwen events: series row + RRULE + overrides, occurrences materialized
   lazily** (merged in 02 §2.4 / [§2.14.3](../02-architecture.md#2143-accepted-additions-register), `T4.3-04`).
   - **Series row.** An `items` row with `rrule` (RFC 5545, evaluated in `user_settings.timezone`) and
     `series_id IS NULL` is the series. For tasks it is a template: hidden from lists/plans/counts, edited from a
     "متكرر / Recurring" section in item detail. For events it is the first instance (RFC 5545 DTSTART).
   - **Occurrence identity.** An occurrence is `(series_id, original_start)` (RFC 5545 RECURRENCE-ID: the instant, or
     the date for all-day/day-precision). Columns (02 §2.4) `items.series_id uuid NULL` and
     `items.original_start timestamptz NULL` (+ `original_date date NULL` for day precision); unique
     `(tenant_id, series_id, original_start)`.
   - **Overrides.** Synced table `item_occurrence_overrides` (02 §2.14.3; columns as specified here: `id, tenant_id, item_id` (series),
     `original_start`, `new_start_at NULL`, `new_end_at NULL`, `cancelled bool`, `fields jsonb` (patch: title,
     location, notes, priority), `materialized_item_id NULL`, `created_at, updated_at, deleted_at`; unique
     `(tenant_id, item_id, original_start)`). "عدّي المرة دي" = `cancelled=true`; moving one occurrence = new start/end;
     "this and following" edits split the series (old rule gets `UNTIL`, new series row created) in one action group.
   - **Expansion.** `core/time/recurrence.ts` `expand(series, overrides, range)` is pure and runs identically on
     device and server; views (F4.5), `calendar.busy` (F4.6), capacity (F5.1/F6.2) expand **only the range they
     show** — no row per future occurrence.
   - **Materialization.** An occurrence becomes its own `items` row (`series_id`, `original_start`, copied
     title/tags/people/project, own `status`, `due_*` from the rule; nothing postponement-related is copied — the new row
     has no `item_postponements` rows, so its count starts at 0) only when it needs its own
     state: for tasks, the next open occurrence is materialized when it enters the planning horizon (due within 7
     days) or when the previous one is completed; at most one open materialized occurrence per task series (the
     planner, F5.4 counting and `plan_entries` only ever see materialized rows). For events, an occurrence is
     materialized only when the user attaches Dawwen data to it (notes, people, meeting mode F8.4, tasks). Completed
     occurrences stay as history.
   - Presets: "كل يوم", "كل يوم شغل" (all days except `user_settings.weekend_days`, default Fri+Sat), "كل أسبوع يوم …",
     "أول كل شهر", "آخر كل شهر", "كل سنة", custom. RRULE library: `rrule` (JS) with tz support (verify DST correctness
     for Africa/Cairo, covered by T4.3-04 tests); prayer-anchored recurrence ("كل يوم بعد الفجر") is a daily rule plus
     a `prayer_anchor` reminder.
   - External (imported) calendar series are **not** items; they live in `calendar_events` (F4.6 Behavior 4).
4. **Reminders** (`reminders`): rules `absolute` (fire_at), `relative_to_due` (offset_min before `due_at`, or for
   day-precision items at `brief_time` on the due day unless the user chose a time), `prayer_anchor` (anchor prayer +
   offset, computed per day by `core/time/prayer.ts`, F5.6). Defaults (settings): exact-time tasks → 15 min before;
   events → 30 min before; day-precision tasks → no separate push, they appear in the morning brief/plan. Changing
   `due_at` recomputes dependent reminders; wall-clock reminders are recomputed on zone/DST rule changes.
5. **Firing.** Server: `reminders.fire_at` materialized into `scheduled_runs`; `scheduler.tick` enqueues `notify.send`
   with `singletonKey=<reminder_id>:<fire_at>` (02 §7.2). Device: the app schedules local OS notifications for the
   next 7 days of reminders (iOS caps pending local notifications at 64 (verify) — schedule the earliest 50), deduped
   with server push by reminder id (client drops the second). Local fallback is scheduled **only on devices that are
   delivery targets** for reminders (Behavior 6a); the dedupe-by-id rule works inside one device, and cross-device
   duplicates are prevented by the 6a clear rule, not by dedupe.
6. **Delivery policy — owned by F4.3.** F4.3 owns the `packages/notify/policy` engine (one pure function
   `decide(notification, userCtx, now) → send | hold(until) | group(key) | drop(reason)`, where `send` and `group`
   may carry the delivery modifier `silent`) and its single table-driven
   policy test suite (`packages/notify/policy/__tests__/policy.table.ts`). Other features **extend** it, never fork
   it: F3.7 adds nudge kinds, levels, caps, cooldowns and prayer/Friday/Ramadan windows (T3.7-03, T3.7-09); F5.6 the
   post-adhan window inputs; F5.7 the focus hold; F8.2 kind `conflict` (T8.2-01); F9.5 the WhatsApp owner channel
   (T9.5-08). Each extension adds rows to the same table suite; a CI check fails if a channel adapter calls a send
   path that bypasses `decide`. Reminder rules owned here: reminders the user set explicitly **always fire on time**,
   except during quiet hours where only priority-1 items break through (setting "allow urgent at night", default
   on); held reminders are delivered at quiet-hours end as one grouped notification. Nudges obey `max_per_day` and
   the post-adhan window; reminders are exempt from both. The same decision applies to every channel (push, local,
   Web Push, desktop, email, WhatsApp).
   **Volume (D-044, moderate).** The engine enforces a daily push budget of about 12 pushes (counted per user-day,
   not per device — one notification sent to two phones counts once; F3.7 owns the per-class numbers and the
   setting) and holds nudges outside the owner's nudge windows. Reminders
   the owner set (F3.7 class 1) are never dropped for volume. Every capture gets a confirmation push (D-044); once
   the day's budget is reached, further confirmations update one collapsed notification in place (Android
   notification tag, iOS `thread-id` + `apns-collapse-id` (verify Expo support, SPIKE-10)) instead of adding new
   pushes, so each capture is still confirmed without exceeding the budget.
   **Capture confirmations are never held or deferred (D-044, F2.7, F3.7).** Policy row owned here: kind
   `capture_result` (the one name used by F2.7, F3.7's class registry and the F4.7 badge rule; class 4 `system`)
   never returns `hold(until)`. Whenever a hold condition applies to other kinds — an active
   F5.7 focus session, quiet hours, the F5.6 post-adhan window, or an F5.3 brain dump in progress — `decide()` returns
   `send` with the modifier `silent` (no sound/vibration: iOS `interruption-level: passive`, Android low-importance
   channel (verify via Expo, SPIKE-10); on web/desktop an in-app toast only) **and** `group(key)` with key
   `capconf:<focus_sessions.id | day-close reviews.id (F5.3 dump) | quiet:<date> | adhan:<date>:<prayer>>`, so all confirmations of that session or dump update one
   collapsed notification ("اتسجّل 7 حاجات") in place. The confirmation is delivered as soon as processing finishes;
   it is never queued for the session end or the next morning. Silent collapsed confirmations count once per
   session/dump against the D-044 budget.
6a. **Delivery targets — which devices get a push (D-013, D-017: the owner carries an iPhone and an Android phone).**
   After `decide()` returns `send`/`group`, the engine's second pure step `targets(notification, devices, ctx) →
   device_id[]` picks the devices; it lives in the same `packages/notify/policy` package and its rows are in the same
   table suite. An **active device** is a `devices` row with `scope='full'`, `disabled_at IS NULL`, a valid push
   token or Web Push subscription, and `last_seen_at` within 30 days (desktop from M5 when Tauri notifications ship).
   - **`capture_result`** goes **only to the capturing device** (`captures.device_id`); a watch capture goes to its
     paired phone (`devices.paired_from_device_id`); a capture with no device (email-in) goes to the most recently
     seen active phone. A capture made on web/desktop gets its confirmation as the in-app toast there and no phone
     push. Other devices see the confirmation in-app only (Notifications segment, "اتسجّل مؤخراً").
   - **Reminders, rituals, nudges and other system pushes** go to **every active device** — interim default pending
     **O-E4-06** (end of file); the owner's answer may narrow this (e.g. most recently used phone only).
   - **Local reminder fallback** (Behavior 5) is scheduled only on devices in the reminder's target set.
   - **Cross-device clear.** When `notifications.read_at` or `status='dismissed'` syncs, or a notification action
     (Done, Snooze, Open) runs on any device, the other target devices remove the OS notification: the server sends a
     silent data push `{type: 'clear', notification_id}` (iOS background notification, Android data message;
     verify via Expo, SPIKE-10; not counted in the push budget), and every client also removes delivered OS
     notifications for read/dismissed ids and cancels local fallbacks of completed or snoozed reminders on its next
     sync (OS notification identifier = notification id, or reminder id for local fallbacks).
   - **Counting.** `push_max_per_day` counts notifications per user-day, not per device (Volume above). Every send
     writes one `notification_deliveries` row per device with `device_id` set (02 §2.8), so per-device delivery is
     auditable.
   (Mirror for other owners: 02 §7.1 "Delivery policy" and F3.7 Behavior 2a state the same target rule.)
7. **Actions.** Push and local notifications carry actions: **خلصت / Done**, **أجّل / Snooze** (options: 10 min,
   1 hour, "بعد الصلاة الجاية", "بكرة الصبح" = next workday at `brief_time`), **افتح / Open**. Actions run `core`
   commands locally (work offline, sync later). Snooze sets `reminders.status='snoozed'`, `snoozed_until`.
8. **Inbox.** `notifications` (last 30 days synced) listed newest first, grouped by day, with read/dismiss, deep links,
   unread badge (app icon on iOS/Android, tray on desktop, tab title on web).
9. **Channels.** Push (iOS/Android via Expo), local notifications, Web Push (web; M2), Tauri notifications fed from the
   sync stream (desktop; M5), daily email digest (opt-in; sent through Resend, D-020), WhatsApp template to the
   owner's own number (opt-in; M4; sent from the owner's business number on the Cloud API, D-056, and counted against
   the separate $10/month WhatsApp spend cap, D-059 — at the cap the policy falls back to push and says so once).
   **Push payload content is full by default** (title, item text, workspace; D-043), with a setting "محتوى
   مختصر / Minimal content" that sends only a generic text ("عندك تذكير") and the id; the app fetches the details
   locally. Lock-screen visibility follows the OS settings; app lock (D-045) does not hide push content.
   **Web Push endpoints are client-supplied URLs the server POSTs to (SSRF vector):** a subscription is accepted only if the endpoint is `https`, its host is on the
   push-service allow-list (verify current hosts: FCM `fcm.googleapis.com`, Mozilla
   `updates.push.services.mozilla.com`, Apple `*.push.apple.com`, Windows `*.notify.windows.com`), and every send goes
   through the outbound HTTP guard `packages/integrations/http` (02 §9 "Outbound HTTP policy": DNS resolved and
   pinned, private/loopback/link-local/CGNAT/ULA/metadata ranges and Compose service names rejected, re-checked on
   every redirect, ≤ 3 redirects, timeouts, response size cap). Rejected endpoints are logged without the URL path.
10. **Travel.** When the device zone differs from `user_settings.timezone` for > 6 h, the app asks "إنت مسافر؟ أخلّي
    المواعيد على توقيت القاهرة ولا المكان الجديد؟"; answer updates the setting and recomputes reminders.

**Data.** `items` (`due_at`, `due_date`, `due_precision`, `rrule`, `start_at`, `end_at`, `all_day`,
`series_id`, `original_start`, `original_date` — 02 §2.4), `item_occurrence_overrides` (02 §2.14.3), `reminders`,
`scheduled_runs`, `notifications`, `notification_deliveries` (`device_id` per send, Behavior 6a), `devices` (push
tokens, Web Push subscriptions, `last_seen_at`, `paired_from_device_id`), `captures.device_id` (confirmation target), `user_settings`
(`timezone`, `quiet_hours`, `weekend_days`, `brief_time`, `numerals`).

**AI.** None owned. Expressions ("بعد المغرب", "آخر الأسبوع", "كل يوم شغل") are parsed by F2.4 (`extract.datetime` /
`extract.items` `WhenSpec`) and computed deterministically in `core`. Reminder intent ("فكرني …") must be emitted by
F2.3 as a reminder flag on the item's `when` (contract to agree with the F2.3 owner; tracked in T4.3-03).

**Edge cases.**
- Egypt DST transitions (spring forward / fall back; dates per current Egyptian law (verify)): a reminder at a
  non-existent local time fires at the next valid minute; at a repeated hour it fires once (first occurrence).
- Reminder fires while the device is offline: local notification covers it; server push arrives later and is dropped
  by id.
- Item completed before its reminder fires: reminder cancelled by the command (also on device).
- Due date on a weekend day: allowed; display marks it ("الجمعة — أجازة"); the planner treats it as due the previous
  workday only if the user enables "deadlines on weekends move earlier".
- Recurring task completed late (after the next occurrence would be due): next occurrence computed from the rule, not
  from the completion date, unless the rule is "after completion" ("كل 3 أيام من آخر مرة").
- Server down for 3 h: missed reminders fire once on recovery if within the grace window (default 2 h), else they are
  listed in the inbox as "فاتك".
- Device has notifications disabled: inbox and app badge still work; settings shows a warning with OS deep link.
- One occurrence of a recurring event moved, then the series' time changed: the override keeps its explicit new time
  (RFC 5545 semantics); overrides whose `original_start` no longer matches the rule are shown once in a "مواعيد
  اتغيرت" list for the user to keep or drop.
- Two offline devices materialize the same task occurrence: occurrence ids are deterministic
  (UUIDv5 of `series_id` + `original_start`), so both writes target one row and merge by field-level LWW instead of
  violating the unique `(tenant_id, series_id, original_start)`.
- Recurring task series edited while an occurrence is materialized and open: the change applies to the open
  occurrence only if the user picks "دي والجاية"; otherwise only future materializations change.
- Web Push subscription with endpoint `http://postgres:5432/` or `https://169.254.169.254/`: rejected at subscribe
  time with `E_PUSH_ENDPOINT_NOT_ALLOWED`; nothing is fetched.

**Acceptance criteria.**
1. Given a reminder at 18:00 Africa/Cairo, when the device is offline, then a local notification fires at 18:00 ± 1
   min, and when the server push for the same reminder later arrives it is not shown.
2. Given the API and worker restart during a reminder's fire minute, then exactly one notification is delivered
   (verified via `notification_deliveries`).
3. Given "كل يوم شغل 9 الصبح" with weekend {Fri, Sat}, then over a 14-day window occurrences fall only on Sun–Thu at
   09:00 local, including across a DST change.
4. Given a notification action "بعد الصلاة الجاية" at 13:10 on a day when Asr is 15:20, then the reminder is
   re-fired at Asr + 10 min (default offset).
5. Given quiet hours 23:00–07:00 and a priority-3 reminder at 23:30, then it is delivered at 07:00 in a grouped
   notification; a priority-1 reminder at 23:30 is delivered at 23:30.
6. Given an item `due_precision='week'` with `due_date` = Thursday, then it is shown as "آخر الأسبوع" and becomes
   overdue at Friday 00:00 local.
7. Done/Snooze notification actions work on iOS, Android and web (where supported) without opening the app.
8. Given a daily recurring task series, then exactly one open occurrence row exists at any time, and a 365-day
   calendar range renders all occurrences from the series + overrides without creating rows.
9. Given "عدّي المرة دي" on Tuesday's occurrence of a weekly event, then Tuesday is absent from the calendar, the
   other occurrences are unchanged, and one undo restores it.
10. Given the same notification fixture, the policy decision is identical for push, local, Web Push, desktop, email
    and WhatsApp channels (shared table suite).
11. Given Web Push subscriptions with endpoints `http://postgres:5432`, `https://169.254.169.254/latest/meta-data`,
    `https://dawwen-api.internal/` or a host outside the allow-list, then each is rejected and no outbound request is
    made (integration test with a request-capturing network stub).
12. Given default settings, a reminder push shows the item title and workspace (D-043); given "Minimal content",
    the payload carries only the generic text and the id (payload-capture test).
13. Given 20 captures and 3 owner-set reminders in one user-day, then at most 12 push sends are made apart from the
    reminders (all 3 reminders delivered), every capture's confirmation is visible (captures beyond the budget
    update one collapsed notification), and no nudge is sent outside the nudge windows (D-044; policy table rows).
14. Given an active focus session, quiet hours, a post-adhan window or a close-day brain dump, when 7 captures
    finish processing, then `decide()` never returns `hold` for `capture_result`; each confirmation is delivered
    silently into one collapsed notification for that session/dump whose text reads "اتسجّل 7 حاجات", and no capture
    confirmation is delivered more than 10 minutes after its capture's processing finished (policy table rows +
    integration test with a fake clock).
15. Given the owner's iPhone and Android phone both active (D-017), when he records a capture on the iPhone, then
    its `capture_result` push goes only to the iPhone (`notification_deliveries` has one row, `device_id` = the
    iPhone) and the Android phone shows it in-app only; when a reminder fires, then both phones get it (interim
    O-E4-06 default) and both had the local fallback scheduled; when he taps Done on the Android phone, then within
    1 min online (or on its next sync) the reminder notification is removed from the iPhone's tray and its pending
    local fallback is cancelled; and the day's push count rises by 1 for that reminder, not 2 (policy/target table
    rows + two-device E2E on the reference phones).

**Tests.**
- Unit: overdue per precision, `formatDue` snapshots ar/en (both numeral systems), RRULE presets incl. DST fixtures,
  `expand(series, overrides, range)` (cancelled/moved/split series, all-day, DST), materialization invariants,
  prayer-anchor fire time; the shared `packages/notify/policy` table suite (owned here; extended by F3.7, F5.6, F5.7,
  F8.2, F9.5).
- Integration: scheduler exactly-once under restart (pg-boss singleton), grace window, recompute on due change and on
  zone change, Expo receipt reconciliation; Web Push SSRF rejection (AC 11).
- E2E: set reminder → push → Done from notification (iOS/Android); local fallback offline; Web Push on Chromium/Firefox;
  desktop notification (M5); two-device run on the owner's iPhone + Android phone (manual-gated device run, AC 15):
  capture confirmation only on the capturing phone, reminder on both, Done on one clears the other.
- Eval: none (deterministic); date-phrase coverage lives in F2.4's eval set.

**Dependencies.** F4.2, F2.4, F5.6 (prayer anchors), F3.7 (extends the notify policy owned here), F0.5, F0.6, F1.8 (desktop),
F9.5 (WhatsApp channel), SPIKE-10.

**Milestone.** M1 (deadlines, reminders, push + local, inbox); M2 web push; M4 WhatsApp channel; M5 desktop.

**Open questions.** **O-E4-06** (new; end of file): which devices get reminders, rituals and nudges when the owner
has two active phones (interim default: every active device, with cross-device clear). Push content decided by
D-043 (full by default, minimal as a setting); volume by D-044.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T4.3-01 | Schema/migrations for `reminders`, `notifications`, `notification_deliveries` (+ `scheduled_runs` usage for reminders), CHECKs, RLS, sync streams | M | F0.5 | M1 |
| T4.3-02 | `core/time`: overdue rules per `due_precision`, `formatDue` (ar/en, Western digits by default and Arabic-Indic per setting (D-062), Hijri secondary) | M | F2.4 | M1 |
| T4.3-03 | `core` reminder commands (create/update/snooze/cancel), rule evaluation to `fire_at` (absolute, relative_to_due, prayer_anchor), recompute on due/zone change; reminder-flag contract with F2.3 | M | T4.3-01, T5.6-03 | M1 |
| T4.3-04 | Recurrence: migration for `items.series_id`/`original_start`/`original_date` + `item_occurrence_overrides` (merged, 02 §2.4 / §2.14.3); `core/time/recurrence.ts` `expand()` in user zone, weekend-aware presets, overrides (skip/move/split "this and following"), lazy materialization (one open task occurrence; event occurrence on first Dawwen data), "after completion" rules; DST fixtures (verify `rrule` tz behaviour) | L | T4.2-02 | M1 |
| T4.3-05 | Worker: reminder → `scheduled_runs` → `notify.send`, singleton keys, grace window, "فاتك" inbox entries | M | T4.3-03, F0.6 | M1 |
| T4.3-06 | `packages/notify/policy` engine (owner): `decide()` contract shared by all channels, reminder rules (quiet hours, urgent override, grouping at quiet-hours end), the single table-driven policy suite that F3.7/F5.6/F5.7/F8.2/F9.5 extend, CI check against send paths bypassing `decide`; Expo push categories Done/Snooze/Open | M | T4.3-05, SPIKE-10 | M1 |
| T4.3-07 | Mobile (iOS/Android): local notification scheduling for next 7 days (earliest 50) only on devices in the reminder's target set (Behavior 6a), dedupe by reminder id, offline action handlers via `core` commands | M | T4.3-03, T4.3-19 | M1 |
| T4.3-08 | Due/reminder picker UI (quick chips بعد ساعة / بعد الضهر / بكرة الصبح / آخر الأسبوع / custom), recurrence picker with Egyptian presets — ar/en, RTL | M | T4.3-02, T4.3-04 | M1 |
| T4.3-09 | Notification inbox screen + unread badges (iOS/Android icon, web tab title) | S | T4.3-01 | M1 |
| T4.3-10 | Travel/zone-change prompt and reminder recompute | S | T4.3-03 | M2 |
| T4.3-11 | Web Push: service-worker subscription, VAPID keys via env, notification actions where supported (verify Expo web SW); endpoint allow-list validation at subscribe and send, sends only via T4.3-16 | M | T4.3-06, T4.3-16, SPIKE-10 | M2 |
| T4.3-12 | Desktop: Tauri notifications from the `notifications` sync stream, tray badge, action buttons where the OS supports them (verify per OS) | S | T4.3-06, F1.8 | M5 |
| T4.3-13 | Daily email digest (opt-in, via Resend, D-020) and WhatsApp-to-self reminder channel (template from the owner's business number, D-056; counted against the $10/month WhatsApp cap with push fallback, D-059) | S | T4.3-06, F9.5 | M4 |
| T4.3-18 | Push content and volume (D-043, D-044): full-content payload builder + "Minimal content" setting; daily push budget (~12 per user-day; per-class split refined by F3.7 `T3.7-14` in M2) and nudge-window rows in the policy table suite; per-capture confirmation with in-place collapse beyond the budget (verify Android tag / iOS `apns-collapse-id` via Expo, SPIKE-10); `capture_result` never-hold row with `silent` + `group(capconf:…)` under focus/quiet/post-adhan/brain-dump conditions and the ≤ 10 min delivery bound; AC 12–14 | S | T4.3-06 | M1 |
| T4.3-19 | Delivery targets (Behavior 6a): `targets()` step in `packages/notify/policy` (capturing device for `capture_result`, paired phone for watch captures, most recent phone for device-less captures; every active device for other kinds per the O-E4-06 interim default), active-device rule, one `notification_deliveries` row per device with `device_id`, cross-device clear (silent data push `{type:'clear'}` + clear-on-sync of read/dismissed ids and cancelled local fallbacks; verify Expo background/data messages, SPIKE-10), per-user-day counting; target rows in the policy table suite; two-device E2E on the reference phones (AC 15) | M | T4.3-06, SPIKE-10 | M1 |
| T4.3-14 | Tests: unit (overdue, formatDue snapshots, RRULE/DST, policy), integration (exactly-once under restart, grace, recompute), E2E reminder → action on iOS/Android/web | M | T4.3-07, T4.3-08 | M1 |
| T4.3-15 | Docs: help "Deadlines & reminders" (ar/en) with Egyptian phrase examples; ops note on scheduler grace and DST | S | T4.3-14 | M1 |
| T4.3-16 | Outbound HTTP guard `packages/integrations/http` `safeFetch` implementing 02 §9 "Outbound HTTP policy" (https only; DNS resolve + pin; reject private/loopback/link-local/CGNAT/ULA/metadata ranges and Compose service names; re-check each redirect hop, ≤ 3 redirects; connect/total timeouts; response size cap; no ambient proxy/credential leakage) + unit table of blocked targets; first consumers Web Push (T4.3-11) and CalDAV (T4.6-11). Hand ownership to E0/02 if they adopt it | M | F0.6 | M2 |
| T4.3-17 | Integration test: Web Push subscribe/send with `http://postgres:5432`, `https://169.254.169.254/`, IPv6 `[::1]`, a DNS name resolving to 10.x, and a redirect to an internal host — all rejected, zero outbound connections | S | T4.3-11, T4.3-16 | M2 |

---

## F4.4 People directory

**Goal.** Keep one directory of the people across all businesses (staff, clients, suppliers, family), recognize them
by every name they are called, and show everything open with each person.

**User stories.**
- As the owner, I say "الواد حسن" or "7assan" and Dawwen knows it's Hassan from the warehouse.
- As the owner, I open Hassan's page and see what he owes me, what I owe him and our last interactions.
- As the owner, one supplier who works with two of my businesses is one person, linked to both.
- As the owner, I merge duplicates the pipeline created ("حسن" and "حسن المخزن").
- As the owner, I add someone from my phone contacts without importing my whole address book.

**Behavior.**
1. **Fields** (`people`): `display_name` (required), `name_alt`, `phone_e164`, `email`, `wa_id`, `relationship`
   (`staff`/`client`/`supplier`/`partner`/`family`/`other`), `notes` (Markdown), `avatar_key`; workspace links in
   `person_workspaces` with `role_title` ("مدير الفرع", "محاسب"). A person with no workspace link is personal.
2. **Names and aliases.** Every name variant is an `entity_aliases` row (`entity_type='person'`). Matching normalizes
   with `core/text/normalizePersonName`: Arabic folding (as F4.1), honorific stripping for matching only (أستاذ، أ.،
   م.، باشمهندس، دكتور، د.، حاج، حاجة، مدام، عم، الواد، البت، Mr, Eng.), kunya kept as its own alias (أبو علي، أم
   يوسف), Franco digit mapping (2→ء, 3→ع, 5→خ, 7→ح, 8→غ, 9→ق) and Latin transliteration variants (Mohamed/Mohammed/
   Mohamad). The display keeps what the user typed.
3. **Phones.** Parsed with `libphonenumber-js`, default region EG: "010 1234 5678" → `+201012345678`; landlines with
   area codes ("02 2345 6789"); invalid numbers kept in `notes` with a warning. Phones and emails are never sent to
   LLMs (03-ai §7.4).
4. **Creation paths. A person is never created without a human tap** (aligned with F2.6 AC3, F2.9 "always ask",
   F9.4) — people later become delegation and WhatsApp recipients, so principle 3 applies strictly. (a) manual;
   (b) pipeline: an unknown mention ("كلم كريم بتاع الألوميتال") produces a new-person proposal on the extraction item,
   shown as a pre-filled "شخص جديد؟ / New person?" card in Inbox › Needs review (محتاج مراجعة, F2.9) with `display_name`, relationship
   guess and workspace. **Every new person is confirmed with one tap: create or merge (D-050).** The card has two
   answers: "أضيف «كريم»" (create) and "ده نفس…" (merge into an existing person: up to 3 candidates from
   `entity_aliases` trigram + workspace, plus search; choosing one links the mention and adds the spoken form as an
   alias). When F2.9 confidence ≥ the auto threshold **and** the mention has a role/workspace cue, "أضيف" is
   **pre-selected** so creation is one tap ("أضيف «كريم» — ألوميتال، في المصنع؟"); when a candidate scores ≥ 0.8
   trigram in the same workspace, that merge answer is pre-selected instead; otherwise nothing is pre-selected.
   Pre-selection never creates anything; the tap is always required. Until answered the
   item keeps the mention text and no `people` row or alias exists; (c) **device contacts: system contact picker
   only, one person at a time (D-051)** — native iOS `CNContactPickerViewController` / Android `ACTION_PICK` on
   `ContactsContract`, both of which return only the chosen contact without the read-contacts permission (verify, and
   verify `expo-contacts` `presentContactPickerAsync` exposes them without requesting full access, in T4.4-11). Dawwen
   never requests `READ_CONTACTS` / full Contacts access and never reads or syncs the address book; the picked contact
   opens the person editor pre-filled (name variants → aliases, phone, email) and is saved only on the owner's tap
   (web/desktop: manual entry only); (d) WhatsApp senders (E9/F9.4): an "add/update person" suggestion pre-filled
   with `wa_id`, never auto-created.
5. **Person page.** Header (name, relationship, businesses, call/WhatsApp buttons using OS intents — `tel:` and
   `https://wa.me/<e164>` — no server send), sections: "مستنيه منه" (items with `item_people.role='waiting_on'` +
   `delegations` pending), "عليّا ليه" (items where he is `requester`), assigned to him, mentioned recently, meetings
   (F8.4), notes, facts. **Facts are suggestions the owner accepts (D-052):** the section lists accepted
   `memory_facts` (edit/delete) and, above them, pending fact suggestions from F3.6 with accept/dismiss; nothing is
   stored as a fact until accepted, and health, religion and political facts are never suggested (F3.6 filter; this
   page offers no such category). `last_interaction_at` updates on any linked item create/complete, WhatsApp message
   or meeting.
6. **Merge.** `mergePeople(survivor, merged[])` re-points `item_people`, `person_workspaces`, `delegations`,
   `meeting_people`, `entity_aliases`, `memory_facts` and (server) `whatsapp_messages.person_id`; union of aliases;
   conflicting scalar fields chosen in a side-by-side preview. Always `bulk` (confirm), one action group, undoable
   within 7 days (synced `action_log`).
7. **Duplicate suggestions.** Nightly job: same `phone_e164`/`wa_id`/email, or normalized-name trigram ≥ 0.8 with a
   shared workspace → suggestion card; dismissed pairs are remembered.
8. **Deletion.** Soft delete; items keep the mention text and lose the link; aliases removed so routing stops
   resolving to the person. Undoable from "Recently deleted".
9. **Erase person (D-053)** — distinct from delete (Behavior 8), for removing a third party's data. **Single owner:
   the server command `person.erase {person_id, mode: 'standard' | 'full'}` specified in 02 §9.6(c) and built by
   F0.10 `T0.10-13` (M3).** This feature does not re-specify the command; it owns only the person-page entry
   (`T4.4-14`): "امسح كل بيانات الشخص ده" (shown online only) opens the command's preview of counts per table, a
   mode choice — **standard** (default: profile, contact info, aliases, facts and suggestions, his WhatsApp messages
   and media, his meeting speaker entries and audio, attendee entries; the owner's own items that mention him are
   **kept with the name redacted**) or **full purge** ("on request", D-053: also deletes the owner's items linked to
   or mentioning him, per 02 §9.6(c)) — and an `external`-tier confirmation with the person's name typed. Per 02
   §9.6(c) erasure is **not undoable and has no grace period**; the screen says so before confirmation and suggests
   Behavior 8 (soft delete, undoable) for an ordinary removal. The redaction placeholder is the single string defined
   in 02 §9.6 ("[محذوف]" / "[removed]"); this file never defines its own. Not an agent tool (E0 F0.10). Export
   (F0.10) includes people, aliases and accepted facts (D-052).

**Data.** `people`, `person_workspaces`, `item_people`, `entity_aliases` (`person`), `memory_facts` (read, accept
suggestions, delete), `delegations` (read), `meeting_people` (read), `attachments`/object storage for avatars
(`t/{tenant_id}/attachments/{id}`), `action_groups`/`action_log`. Erase touches the tables listed in 02 §9.6(c)
through `person.erase` (F0.10); this feature writes none of them directly.

**AI.** None owned. People resolution in the pipeline is F2.6 (aliases first, LLM disambiguation only if ambiguous);
"وعدت حسن بإيه؟" is F3.6 (`search.rewrite` + `agent.chat`). This feature provides the data and tools.

**Edge cases.**
- Two different "محمد" in two businesses: aliases are workspace-scoped (`entity_aliases.workspace_id`) when created
  from a workspace context; disambiguation uses the capture's workspace hint first.
- One person, two phones (personal + work): second number stored in `notes` in v1 (single `phone_e164` column);
  flagged for 02 if it becomes common.
- Merge where both people have pending delegations to the same item: keep one, mark the other cancelled.
- Contact imported with Arabic and English names in different fields: both become aliases.
- Family members (relationship `family`) linked to no workspace: shown under "شخصي".
- Person deleted while offline edits on another device reference them: delete wins; the edit is restorable from
  "Recently deleted" (02 §3.4 rule 5).
- Person erased while an offline device still has items linking to him: on sync the server re-executes the upload
  against the erased state; the link is dropped and the mention text is redacted (`reconciled` outcome).
- Erased person mentioned again in a new capture: treated as unknown (no alias survives), so a new D-050 card appears.
- Picked contact already exists (same `phone_e164`): the editor opens the existing person with the new fields as
  suggestions instead of creating a duplicate.

**Acceptance criteria.**
1. Given person "حسن" with aliases "الواد حسن", "Hassan", "7assan", then lookups for each (and "حَسَن" with harakat)
   resolve to the same person id without an LLM call.
2. Given "01012345678", then `phone_e164 = +201012345678`; given "12345", then the number is rejected with an inline
   error and the person is still saved.
3. Given two people are merged, then every reference listed in Behavior 6 points to the survivor, and one undo restores
   both people and all links.
4. Given an unknown mention at any confidence (low, or ≥ auto threshold with a role cue), then no `people` row is
   created until the user taps; the Review card offers "أضيف" (create) and "ده نفس…" (merge) (D-050), with "أضيف"
   pre-selected only in the high-confidence-with-cue case; one tap creates the person with the
   proposed name, relationship and workspace link, and choosing a merge candidate links the mention to that person
   and adds the spoken form as an alias without creating a row.
5. Given the person page, then "مستنيه منه" lists exactly the open items with `role='waiting_on'` and pending
   delegations for that person across all businesses.
6. Adding from contacts uses only the system contact picker (D-051): the app never requests `READ_CONTACTS` /
   full Contacts access (manifest and `Info.plist` check in CI), each pick returns one contact, and nothing is saved
   until the owner taps save in the pre-filled editor.
7. Given a person with aliases, 2 accepted facts, a phone, 3 WhatsApp messages from him and 4 of the owner's items
   that mention him, when the owner opens erase on the person page, then the preview shows those counts per table and
   states that the action cannot be undone; confirm stays disabled until the name is typed exactly; after a
   **standard** erase the person page is gone, the 4 items show the 02 §9.6 placeholder ("[محذوف]" in ar UI) in place
   of his name with no `item_people` link, and no undo entry is offered (server-side outcome tested by E0 AC 9 /
   `T0.10-13`). Offline, the erase entry is disabled with "محتاج إنترنت".
8. Given F3.6 proposes a health or religion fact about a person, then it is never shown as a suggestion (filter test
   shared with F3.6), and no accepted-fact list ever contains such a category (D-052).
9. Given no people exist, then the People destination shows its registered empty state (F4.7 `emptyState`): a light
   Egyptian line ("لسه مفيش ناس هنا — ضيف أول حد بتشتغل معاه") with a primary "ضيف شخص" action, plus on iOS/Android
   from M3 "من جهات الاتصال" opening the system contact picker (D-051); offline both still work (local commands).
   (M1; picker action M3)

**Tests.**
- Unit: name normalization table (≥ 50 variants incl. honorifics, kunya, Franco, transliterations), phone parsing (EG
  mobile/landline/international), merge re-pointing.
- Integration: merge across all FK tables incl. server-only `whatsapp_messages`; duplicate job; RLS fuzz.
- Integration: offline-device reconciliation after a `person.erase` (link dropped, mention redacted, `reconciled`
  outcome); the erase job itself is tested by F0.10 (`T0.10-13`).
- E2E: create person → mention in capture → appears on person page; D-050 card create and merge answers; merge flow;
  contact picker (iOS/Android, no permission prompt); erase flow: preview counts, typed-name gate, no-undo notice,
  redacted items afterwards (AC 7, M3).
- Eval: the 50-variant table is also added to the F2.6 routing eval as people fixtures.

**Dependencies.** F4.1, F4.2, F2.6, F2.9, F3.6, F8.3, F9.4, F0.5, F0.10 (`person.erase`, `T0.10-13`).

**Milestone.** M1 (directory, aliases, person page, D-050 create-or-merge card); M2 merge + agent tools;
M3 contact picker + duplicate suggestions + erase UI (with `T0.10-13`, before M4 as 01-product requires).

**Open questions.** None. Contacts access decided by D-051 (system picker only, one at a time; was O-E4-02); new
people by D-050; facts by D-052; erasure by D-053.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T4.4-01 | Schema/migrations `people`, `person_workspaces`, `item_people` (role CHECK), RLS, sync streams | M | F0.5 | M1 |
| T4.4-02 | `core/text/normalizePersonName` (honorifics, kunya, Franco digits, transliteration variants) + phone normalization (`libphonenumber-js`, region EG) | M | — | M1 |
| T4.4-03 | `core` person commands (create/update/soft delete, aliases add/remove, workspace links) + alias maintenance in `entity_aliases` | M | T4.4-01, T4.4-02 | M1 |
| T4.4-04 | Pipeline contract: new-person proposals on `extraction_items` (never auto-created), D-050 card with create and merge answers (up to 3 alias candidates + search), pre-selection rules (create: confidence ≥ auto threshold + role/workspace cue; merge: candidate ≥ 0.8 in same workspace); test that no `people` row or alias exists before the tap | S | T4.4-03, F2.3, F2.9 | M1 |
| T4.4-05 | People list (search across Arabic/Latin/Franco, filters by business/relationship) + person page sections (mobile, web, desktop) | M | T4.4-03 | M1 |
| T4.4-06 | Person editor + alias editor + call/WhatsApp OS intents | S | T4.4-03 | M1 |
| T4.4-07 | `mergePeople` command (all FK re-pointing incl. server-only tables via server fix-up) with inverse | M | T4.4-03 | M2 |
| T4.4-08 | Merge UI: side-by-side field chooser, preview counts, confirm | M | T4.4-07 | M2 |
| T4.4-09 | Agent tools `people.search`, `people.get` (read), `people.create`, `people.update` (write), `people.merge` (bulk) | S | T4.4-03, T4.4-07, F3.2 | M2 |
| T4.4-10 | Duplicate-suggestion nightly job + suggestion cards + dismissed-pair memory | S | T4.4-07 | M3 |
| T4.4-11 | System contact picker on iOS/Android (D-051): one contact per pick, no `READ_CONTACTS`/full Contacts permission (verify `expo-contacts` `presentContactPickerAsync` or a small native module for `CNContactPickerViewController` / `ACTION_PICK`), pre-filled editor, duplicate check by phone, CI check that the permission is absent from manifest/`Info.plist`, store privacy declarations (AC 6) | M | T4.4-03, T4.4-06 | M3 |
| T4.4-14 | Erase person UI (D-053) on the person page over `person.erase` (02 §9.6(c); command, job and redaction owned by `T0.10-13`): online-only entry, per-table count preview, standard / full-purge choice, no-undo notice, typed-name `external`-tier confirmation, post-erase navigation and offline reconciliation display; placeholder string cited from 02 §9.6; E2E ar/en (AC 7) | S | T4.4-05, T0.10-13 | M3 |
| T4.4-15 | Facts section on the person page (D-052): accepted facts (edit/delete), pending F3.6 suggestions with accept/dismiss, no sensitive categories; shared filter test with F3.6 (AC 8) | S | T4.4-05, F3.6 | M2 |
| T4.4-12 | Tests: normalization table, phone parsing, merge integration across FK tables, E2E person flows (iOS/Android/web/desktop) | M | T4.4-05, T4.4-08 | M2 |
| T4.4-13 | Docs: help "People" (ar/en) incl. how nicknames work and privacy of phone numbers | S | T4.4-12 | M2 |

---

## F4.5 Views: list, board, calendar, timeline; sorting & filters

**Goal.** Let the owner see the same items four ways, filtered and sorted precisely, per business or portfolio-wide,
fast on a mid-range Android phone, and save the views he uses daily.

**User stories.**
- As the owner, I open "متأخر" across all businesses and clear it with swipes.
- As the owner, I see a board of the restaurant's tasks by status and drag them across columns.
- As the owner, I see my week in a calendar with prayer times, events and planned tasks, and drag a task to Sunday.
- As the owner, I see project timelines for the new branch opening.
- As the owner, I say "وريني المستني من حسن في المصنع" and the view opens filtered.

**Behavior.**
1. **Query model.** One zod `ViewQuery` in `core/views`: `scope` (active scope or explicit workspaces), filters
   (`type`, `status`, `priority`, `project_id`, `group_id`, `tag_id`, `person_id` + role, `goal_id`, `due` range or
   preset (`overdue`/`today`/`this_week`/`no_date`), `scheduled_for`, `energy`, `filing_state`, `provenance`,
   postponed count `≥ n`, `has_subtasks`, full-text `q`), `sort` (priority, due, created, updated, manual `sort_key`,
   postponed count), `group_by` (none, due bucket, project, priority, workspace, status, person). Compiled by one
   compiler to SQLite (PowerSync local reads) and to Drizzle (server reads, agent `items.list`) — the same query gives
   the same ids on both (contract test). The postponed count is compiled as the count of the item's
   `item_postponements` rows on both sides (Postgres may read the `items.postponed_count` cache only where the parity
   test proves it equal); no client query writes or trusts a locally edited counter.
2. **List.** Virtualized (`@shopify/flash-list`), grouping headers with counts. Due buckets: متأخر، النهارده، بكرة،
   الأسبوع ده، بعد كده، من غير ميعاد. Swipe actions: towards inline-end = Done, towards inline-start = Postpone —
   directions mirror in RTL; long-press on a row = multi-select → bulk status/priority/move/tag/postpone (bulk confirm
   above 5). Wide screens (≥ 1024 px web/desktop, tablets landscape): split pane list + detail.

   **Postpone (أجّل) — one definition for swipe, menu, keyboard and bulk.** Available on tasks, follow-ups and
   Dawwen events; hidden on notes, ideas and decisions.
   - **Target day.** "Today" is `userDay(now)` (`time_prefs.day_rollover` in `user_settings.timezone`, F2.4 helper
     `T2.4-02`, the same rule as E5; Fajr rollover by default, D-037). **Next workday** = the first day after today
     that is not in `time_prefs.weekend_days` (default Fri+Sat; 02 §2.14.2) and, from M3, not a confirmed public
     holiday (`core/calendar/daysOff.ts`, T7.2-02, D-041): on a Thursday it is Sunday; at 01:00 on Friday under
     `day_rollover='fajr'` "today" is still Thursday, so it is Sunday too. Between midnight and Fajr the picker and the
     toast state the rule (D-037: "اليوم عندنا بيبدأ من الفجر") and every chip shows its date, so "بكرة" chosen at
     01:00 on Friday visibly means Friday (the day that starts at Fajr).
   - **Short swipe** (past the action threshold, released before 50 % of the row width) postpones to the next workday
     with no further question.
   - **Long swipe** (released at ≥ 50 % of the row width), or **long-press on the revealed Postpone action**, opens
     the postpone picker (bottom sheet on mobile, popover on web/desktop):
     - **كمان شوية / Later today** — only for items with an exact time (`due_at`, event `start_at` or a reminder):
       +3 h, capped at 23:59 of today; hidden otherwise;
     - **بكرة / Tomorrow** — the next calendar day even if it is a weekend day (the chip then reads "بكرة — أجازة");
     - **بعد الأجازة / After the weekend** — the first workday after the next run of `weekend_days`;
     - **الأسبوع الجاي / Next week** — the first workday of the next week per `time_prefs.week_start` (Saturday by
       default, D-036). This is a *postpone target* (start of next week); a captured deadline "الأسبوع الجاي" is
       different and resolves by F2.4 to the last workday (Thursday) of next week (D-036);
     - **اختار يوم / Pick a date** — the F0.2 date picker (Hijri secondary when enabled).
   - **What moves.** Postpone always runs the shared `core` `postponeItem` command (T5.3-01): if the row is in its
     bucket because of `scheduled_for`, it moves `scheduled_for`; if it is there only because of its due date (no
     `scheduled_for`, e.g. in متأخر), it moves the due date (`exact` keeps its clock time on the new day; other
     precisions become `due_precision='day'` on the target day). Dawwen events move `start_at`/`end_at` by the same
     number of days; for a calendar-linked event with attendees the F4.6 Behavior 5 `external` rule applies
     (confirmation with recipients) before anything is written. Events linked to the owner's read-only calendars
     (D-068: everything except the "Dawwen" calendar) are not postponed in Dawwen — the Postpone action is replaced
     by "افتحه في الكالندر". A recurring task moves only its materialized
     occurrence (F4.3).
   - **Accounting.** `postponeItem` inserts one `item_postponements` row (`source='ui'`, `from_date`, `to_date`) only
     when the shared F5.4 predicate (`core/planning/postponement.ts`) says the move postpones a commitment; it never
     writes `postponed_count`.
   - **Undo.** Every postpone (single or bulk) is one action group and shows a toast "اتأجلت للحد · تراجع" /
     "Postponed to Sunday · Undo" (8 s, ARIA live announcement); the inverse restores the old dates and tombstones
     the `item_postponements` row the group inserted (set-once `deleted_at`, 02 §3.4 rule 7), so the count drops back.
   - **Keyboard (web/desktop)** — registered in the F4.7 shortcut registry and listed in the shortcuts sheet:
     `z` = postpone the focused/selected rows to the next workday, `Shift+Z` = open the postpone picker. Right-click
     menu and the screen-reader actions menu offer "أجّل لأول يوم شغل" and "أجّل لـ…" (WCAG 2.5.7 alternative to
     the swipe).
3. **Board.** Columns by `status` (default) or priority/project/workspace; card shows title, workspace color bar, due,
   people avatars, subtask progress. Drag via `react-native-gesture-handler` + `reanimated`; column order follows
   reading direction (first column at the inline-start, so it is on the right in Arabic). WCAG 2.5.7: every drag has a
   single-pointer alternative ("انقل إلى…" menu) and keyboard moves (`←/→` columns, `↑/↓` order, with mirrored
   semantics in RTL).
4. **Calendar.** Day / 3-day / week / month. Shows Dawwen events (`items.type='event'`, recurring series expanded for
   the visible range by `core/time/recurrence.ts`, F4.3), imported external events from `calendar_events`
   (F4.6, 02 §2.14.3; deduped by iCal UID + instance, promoted ones shown once as their item),
   tasks with `scheduled_for` or `plan_entries` slots, exact-time deadlines, prayer-time markers (F5.6, toggle),
   weekend days shaded (`weekend_days`), confirmed public holidays marked (from M3, D-041), today line. Week start
   setting, default Saturday (D-036; changeable to Sunday/Monday). In Arabic the week runs right→left. Hijri date under the Gregorian day
   when enabled; Ramadan days tinted when Ramadan mode is active (F7.2). Drag/resize: event → `start_at`/`end_at`;
   task → `scheduled_for` (and plan slot if a plan exists for that day). Component choice from spike T4.5-07.
5. **Timeline.** Horizontal axis (week/month/quarter zoom), rows = projects (and their dated items), bars from
   `start_date` to `target_date`, item diamonds at `due_date`, overdue in warning color + icon. The time axis is
   mirrored in Arabic (past on the right). Drag of project bars edits dates; items are read-only here in v1.
6. **Saved views** (table `saved_views`, merged in 02 §2.13 / §2.14.3, columns as specified here: `id, tenant_id, user_id, workspace_id NULL, name, view_kind
   (list/board/calendar/timeline), query jsonb (ViewQuery), sort_key, pinned bool, created_at, updated_at,
   deleted_at`; synced). Seeded defaults per user: "اليوم", "متأخر", "مستني" (status `waiting`), "للمراجعة"
   (`filing_state='needs_review'`), "بعدين" (someday). Pinned views appear in the sidebar (web/desktop) and on Home
   (mobile).
7. **Voice/agent.** Tool `views.open` (read; to be added to the F3.2 catalog) builds a `ViewQuery` and returns the
   F3.2 client directive `client_action: {type: 'open_view', query, view_kind}` (same envelope as `set_scope`, F4.1);
   the same filter grammar backs `items.list` so the agent's spoken answer and the opened view match.
8. **Performance budgets.** 10,000 items locally: filter/sort result p95 < 100 ms, scroll 60 fps on the reference
   devices — the owner's own Android phone and iPhone (D-017; 06-quality) — first render of "اليوم" < 300 ms after
   app start (cached local DB).

**Data.** `items` (+ `item_tags`, `item_people`, `item_postponements` (insert via `postponeItem`, counted for
filters/badges), `item_occurrence_overrides`), `calendar_events` (read; 02 §2.14.3), `projects`, `project_groups`, `tags`, `people`, `plans`,
`plan_entries`, `workspaces`, `user_settings` (`numerals`; `time_prefs.weekend_days`, `time_prefs.week_start`
(default 6 = Saturday), `time_prefs.day_rollover` — 02 §2.14.2), `saved_views` (02 §2.14.3).

**AI.** None owned. `agent.chat` uses `views.open` / `items.list`.

**Edge cases.**
- An item matching a filter is changed by sync while visible: it animates out after 1 s (not instantly, to avoid
  "jumping" during swipes); multi-selection keeps ids that left the filter.
- All-day events and `due_precision='week'` items in calendar: shown in the all-day lane on the due day, labelled
  "آخر الأسبوع".
- Event spanning midnight or DST change: rendered by instants converted per day in the user zone.
- Board column for `cancelled`/`someday`: hidden by default, toggle to show.
- Timeline with projects lacking dates: listed in a "من غير تواريخ" section, not on the axis.
- Saved view referencing a deleted tag/project: filter chip shows "محذوف" and is ignored.
- Mixed-direction titles (Arabic + English) in cards: each text node uses `writingDirection: 'auto'`
  (first-strong detection) so English product names don't break order.

**Acceptance criteria.**
1. For 200 randomly generated `ViewQuery` values over a 5k-item fixture, SQLite and Postgres compilers return the
   same ordered ids.
2. Given Arabic UI, in board view the `todo` column is on the right of `in_progress`, and arrow keys follow the screen:
   `→` moves a focused card one column to the right (from `in_progress` to `todo`), `←` one column to the left.
3. Given week view with weekend {Fri, Sat} and week start Saturday, then Saturday is the first (rightmost in ar)
   column and Fri/Sat are shaded.
4. Dragging a task to Sunday in calendar sets `scheduled_for` to that Sunday; one undo reverts it.
5. Every drag interaction has an equivalent menu action and keyboard path (axe/a11y checks pass on web).
6. Given the 10k-item fixture on each reference device (owner's Android and iPhone, D-017), filter p95 < 100 ms and
   list scroll ≥ 55 fps average (measured in CI device farm or manual perf run, per 06-quality).
7. Saying "وريني المتأخر في المطعم" opens the list with scope = المطعم and due preset `overdue`.
8. Given weekend {Fri, Sat}, `day_rollover='fajr'` and a task with `scheduled_for` = Thursday, when the owner
   short-swipes Postpone on Thursday at 14:00 or on Friday at 01:00 (before Fajr), then `scheduled_for` = Sunday in
   both cases, a toast "اتأجلت للحد · تراجع" appears, and tapping it restores Thursday and tombstones the
   `item_postponements` row if one was inserted.
9. Given a long swipe (or long-press on the revealed Postpone action), then the picker shows Tomorrow, After the
   weekend, Next week and Pick a date, plus Later today only when the item has an exact time; choosing "بعد الأجازة"
   on a Wednesday sets Sunday.
10. Given a postpone on any path (swipe, picker, `z`, bulk), then no command writes `items.postponed_count`; an
    `item_postponements` row with `source='ui'` exists exactly when the F5.4 predicate says a commitment was moved
    later, and two offline postpones of the same item on two devices yield two rows after sync.
11. Given web/desktop with a row focused, `z` postpones it to the next workday and `Shift+Z` opens the picker; both
    appear in the shortcuts sheet in ar and en, and the screen-reader actions menu offers the same two actions.

**Tests.**
- Unit/property: `ViewQuery` schema, compiler parity (fast-check), due-bucket boundaries in Africa/Cairo.
- Integration: saved views sync; agent `views.open` parity with `items.list`.
- Unit: next-workday / after-weekend / next-week targets over the shared `user-day` fixture (T5.3-14) incl. Thursday,
  Friday-before-Fajr and DST nights; postpone "what moves" table (scheduled vs due-only vs exact vs event vs
  recurring occurrence).
- E2E: one flow per view (list swipe done/undo, swipe postpone short + long → picker → undo toast, `z`/`Shift+Z`
  on web, board drag + keyboard move, calendar drag, timeline project date
  change) on iOS, Android, web, desktop; RTL and LTR screenshot baselines.
- Performance: 10k fixture benchmarks (T4.5-13).

**Dependencies.** F4.1, F4.2, F4.3, F5.1 (plan slots), F5.3/F5.4 (`postponeItem`, postponement predicate), F5.6
(prayer markers), F4.6 (external events; attendee rule for postponed events), F4.7 (shortcut registry), F7.2
(Ramadan tint), F3.2, F0.2, F0.3.

**Milestone.** M1 list + filters; M2 board, calendar, saved views, agent; M3 timeline.

**Open questions.** None.

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T4.5-01 | `core/views` `ViewQuery` zod schema + compiler to SQLite (PowerSync) and Drizzle; parity property tests | L | T4.2-02 | M1 |
| T4.5-02 | List view: FlashList, grouping/due buckets, RTL-aware swipe Done + short-swipe Postpone to next workday via `postponeItem` with undo toast, multi-select bulk actions | L | T4.5-01, T5.3-01 | M1 |
| T4.5-03 | Filter/sort bar + filter sheet + scope integration (portfolio vs workspace) | M | T4.5-01, T4.1-04 | M1 |
| T4.5-04 | Wide-screen split pane (web/desktop/tablet) + keyboard navigation (`j/k`, `x`, `Enter`, shortcut sheet) | M | T4.5-02 | M2 |
| T4.5-05 | `saved_views` (merged, 02 §2.13 / §2.14.3; week start is `time_prefs.week_start`, 02 §2.14.2): migration, sync stream, `core` commands, seeded default views | M | T4.5-01 | M2 |
| T4.5-06 | Saved views UI: save/rename/pin, sidebar (web/desktop), Home shortcuts (mobile) | S | T4.5-05 | M2 |
| T4.5-07 | Spike: calendar/timeline components for RN + web with RTL (e.g. `@howljs/calendar-kit`, `react-native-big-calendar` (verify RTL, web support)) vs custom; go/no-go note in `research/` | S | — | M1 |
| T4.5-08 | Board view: configurable columns, drag (gesture-handler/reanimated), mirrored column order, menu + keyboard alternatives | L | T4.5-01 | M2 |
| T4.5-09 | Calendar view: day/3-day/week/month, events + slots + deadlines, weekend shading, week start, Hijri secondary, prayer markers, drag/resize | L | T4.5-07, T5.6-02 | M2 |
| T4.5-10 | Timeline view: projects/items on mirrored time axis, zoom levels, project-date drag | L | T4.5-07 | M3 |
| T4.5-11 | Agent tool `views.open` (`client_action: open_view`) sharing the grammar with `items.list` | S | T4.5-01, F3.2 | M2 |
| T4.5-12 | Accessibility pass: a11y labels ar/en, WCAG 2.5.7 alternatives, axe on web, VoiceOver/TalkBack smoke | M | T4.5-08, T4.5-09 | M2 |
| T4.5-13 | Performance harness: 10k-item fixture, filter/scroll benchmarks on the reference devices (owner's Android and iPhone, D-017), regression budget in CI | M | T4.5-02 | M2 |
| T4.5-14 | Tests: E2E per view on iOS/Android/web/desktop, RTL/LTR screenshot baselines | M | T4.5-08, T4.5-09 | M2 |
| T4.5-15 | Docs: help "Views & filters" (ar/en); developer doc for `ViewQuery` grammar | S | T4.5-11 | M2 |
| T4.5-16 | Postpone picker (long swipe / long-press on the action; later today, tomorrow, after the weekend, next week, pick a date), `z`/`Shift+Z` in the F4.7 shortcut registry, right-click and screen-reader actions, bulk postpone; unit table for targets (AC 8–11) | S | T4.5-02, T4.7-15 | M1 |

---

## F4.6 Calendar integration (read/write external calendars)

**Goal.** Bring the owner's Google, Microsoft and CalDAV (incl. iCloud) calendars into Dawwen so planning sees real
busy time (read for conflicts, D-068), and write Dawwen's own output — opt-in plan time-blocks and Dawwen-created
events — into a separate "Dawwen" calendar.

**Decision D-068 (binding).** External calendars are **read for conflicts**; plan blocks are written **only** to a
separate "Dawwen" calendar that Dawwen creates in the connected account. Google OAuth stays in **testing mode** with
the owner as test user; verification starts before SaaS. Whether Dawwen-created events (incl. meetings with
attendees) may also be written into the owner's *other* calendars is **pending the owner (O-E4-05, below)**; until
answered, every outbound write targets the "Dawwen" calendar and no other calendar can be set to `read_write`.

**User stories.**
- As the owner, I connect my Google Workspace calendar and see my meetings in Dawwen's calendar and daily plan.
- As the owner, I map "Restaurant" calendar to the restaurant workspace so its events file there.
- As the owner, I say "حط اجتماع مع المورد الحد الساعة 12" and it appears in my Google account (in the "Dawwen"
  calendar until O-E4-05 is answered).
- As the owner, I optionally see my daily plan as blocks in a separate "Dawwen" calendar.

**Behavior.**
1. **Providers.** Google Calendar API, Microsoft Graph (Outlook/Exchange Online), CalDAV (iCloud with app-specific
   password, Fastmail, Nextcloud). Adapter interface in `packages/integrations/calendar`:
   `listCalendars`, `deltaSync(calendar, cursor)`, `upsertEvent`, `deleteEvent`, `watch(calendar)`/`unwatch`.
2. **Connect.** OAuth (Google, Microsoft) via system browser + deep link `dawwen://oauth/calendar` with PKCE on
   iOS/Android/desktop, redirect `https://dawwen.toctive.com/oauth/calendar` on web (D-014; app links on the same
   domain); least scopes matching D-068: read access to the owner's calendars plus write access only where needed
   for the "Dawwen" calendar (Google candidates: `calendar.readonly` or `calendar.events.readonly` for reading and
   `calendar.app.created` for a secondary calendar the app creates (verify scope names and whether `app.created`
   covers creating the calendar and its events); Graph `Calendars.Read` plus the narrowest scope that can create one
   calendar (verify — Graph may need `Calendars.ReadWrite`), `offline_access`). The scope set widens only if O-E4-05
   allows writing to other calendars. **Google OAuth mode (D-068):** the Google Cloud app stays in "testing" with the
   owner as the only test user; refresh tokens of testing-mode apps expire after about 7 days (verify, T4.6-01), so
   Settings › Calendars and Today show a re-consent banner before expiry ("محتاجين تأكيد دخول جوجل تاني") and sync
   pauses cleanly (busy model falls back to the last synced window, flagged stale). Verification is started before
   SaaS (`T4.6-18`, M7). Tokens in `tenant_secrets`
   (`kind='calendar_oauth'`), never synced. CalDAV: URL + username + app password, discovery via well-known.
   **The CalDAV URL is user-supplied and fetched server-side (SSRF vector):** every CalDAV request (discovery,
   PROPFIND, REPORT, PUT) goes through `packages/integrations/http` `safeFetch` (02 §9 "Outbound HTTP policy",
   T4.3-16): https only, DNS resolved and pinned, private/loopback/link-local/CGNAT/ULA/cloud-metadata ranges and
   Compose service names (`postgres`, `powersync`, `api`, `otel-collector`, Grafana stack, …) rejected, re-checked on
   each redirect (well-known discovery redirects included), ≤ 3 redirects, timeouts and response size caps. The
   `calendar.sync` worker for CalDAV runs on a Compose network without access to `internal`, or egresses through an
   egress proxy that enforces the same deny-list (choice made with the 02 §8.1 owner in T4.6-16). Rejections show
   "العنوان ده مش مسموح" and are logged without credentials.
   Connection state and last error visible in Settings › Calendars.
3. **Mapping.** Per calendar: include yes/no, `workspace_id` (NULL = portfolio/personal), `sync_direction`
   (`read`/`read_write`), color. Default: all calendars `read`, workspace NULL. **The "Dawwen" calendar** is created on
   first need (first plan-block opt-in or first Dawwen-created event) in the chosen account, named "Dawwen — دوّن",
   recorded in `calendars` with `is_dawwen_target=true` (02 §2.10; set only through `calendar.setTarget`, which enforces the D-068 CHECK), always `read_write`, never shared by Dawwen, and the
   only calendar plan blocks go to (D-068). Other calendars stay `read`: the `read_write` option is hidden until
   O-E4-05 is answered.
4. **Inbound sync — external events are not items.** Worker job `calendar.sync` per calendar: Google incremental
   `syncToken`, Graph delta query, CalDAV `sync-collection` REPORT (fallback ctag/etag polling). Imported events are
   stored in a separate table `calendar_events` (merged in 02 §2.10 by reference / §2.13 / §2.14.3; the column list
   below is the normative one): `id, tenant_id, user_id` (owner; denormalized from the calendar, server-owned,
   immutable, 02 §2.1), `calendar_id, workspace_id NULL` (from mapping; NULL = Personal), `provider_event_id`,
   `ical_uid`, `recurring_event_id NULL` (provider series id), `original_start NULL` (instance key = RECURRENCE-ID),
   `title`, `description`, `location`, `start_at, end_at, all_day, source_tz`, `status`
   (`confirmed`/`tentative`/`cancelled`), `my_response` (`accepted`/`tentative`/`declined`/`needs_action`),
   `attendee_count`, *Proposed* `organizer_is_self bool NOT NULL` (pending in 02 §2.14.4), `etag`,
   `promoted_item_id NULL`, `in_window bool` (server-maintained by `sync.window_sweep`, −60 … +60 days; the device
   stream filters on it, 02 §2.13, §3.3), `updated_at`, `deleted_at`; unique `(tenant_id, calendar_id,
   provider_event_id)`.
   - **`organizer_is_self`** is computed by the provider adapter on every upsert: `true` when the event's organizer
     email equals the `account_email` of any of the owner's `calendar_accounts` (case-insensitive), when the event
     has no organizer property (a personal event without invitations), or when the calendar is the
     `is_dawwen_target` calendar (Dawwen wrote it, D-068); otherwise `false` (an invitation organized by someone
     else). It is a structured field (never taints), re-computed when the organizer changes, and is what every
     consumer uses for the D-073 taint decision and the `outboundRisk` organizer check (Behavior 5, AI).
   - **Recurring external series are stored as expanded instances** within the server window (one row per instance,
     identity `(recurring_event_id, original_start)`), so a single moved or cancelled occurrence is just that
     instance's row. Expansion is done by the provider where available — Google `singleEvents=true`, Graph
     `calendarView/delta`, CalDAV `calendar-query` with `<C:expand>` (verify each, incl. compatibility with sync
     tokens/delta and iCloud support, in T4.6-01) — otherwise by `core/time/recurrence.ts` from master + exceptions.
   - **Windows.** Server keeps −60 … +180 days (weekly/monthly capacity in F6.2 needs the horizon). The device sync
     stream carries only −60 … +60 days, so a shared company calendar with thousands of events does not bloat device
     SQLite; views outside that window fetch from the API on demand (online only).
   - **Not in `items` queries.** Portfolio (F8.1), capacity (F5.1/F6.2), Today and list views query `items`; they read
     external busy time only through `calendar.busy` (Behavior 6) and render external events in the calendar view
     (F4.5) — never as tasks or counts.
   - **Promotion.** An external event becomes an `items` row (`type='event'`, `provenance='external'`; taint per
     the D-073 rule in AI below) only when the user acts on it in Dawwen: attaches a note, links people, starts meeting mode
     (F8.4), creates a prep task from it, or files it to a goal. Promotion creates a `calendar_links` row
     (`origin='external'`, `recurring_event_id`, `instance_key = original_start`, `etag`) and sets
     `calendar_events.promoted_item_id`. Later provider updates to time/title flow into the promoted item unless the
     field is locked (`lockedFields(item)`, `item_field_locks`).
   - Deletions soft-delete the `calendar_events` row (and, if promoted, mark the item "اتلغى في الكالندر" instead of
     deleting user data). Declined events are skipped; tentative are shown hatched. Triggers: push webhooks (Google
     channels, Graph subscriptions; both expire and are renewed by a job (verify lifetimes)), plus polling every
     15 min as fallback and on app foreground ("pull to refresh").
5. **Outbound.** Events created in Dawwen (by UI, voice or agent) are written via `upsertEvent` to the "Dawwen"
   calendar (D-068; other `read_write` targets only if O-E4-05 allows); `calendar_links.origin='dawwen'`. `calendar_links` extension (merged, 02 §2.14.3):
   `recurring_event_id NULL`, `instance_key NULL` (original start), so one link maps either a whole series or one
   instance. A Dawwen series (F4.3 Behavior 3) is written as one recurring provider event; each
   `item_occurrence_overrides` row is written as that provider's instance exception (Google instance id, Graph
   occurrence, CalDAV RECURRENCE-ID component) and round-trips back by `(recurring_event_id, instance_key)`. Events in
   the owner's other calendars are read-only in Dawwen (D-068): editing or moving one in Dawwen offers "افتحه في
   الكالندر" (provider deep link) and, for a promoted event, changes only Dawwen-side data (notes, people, tasks);
   if O-E4-05 later allows `read_write` calendars, edits to their events update `calendar_events` and the provider
   directly under the rules below.
   Edits sync both ways; conflict rule: compare `etag` — if the
   external event changed since our last sync, the external version wins and the Dawwen edit is kept in
   `action_log` with a notification "اتعدل في الكالندر — رجّعت التعديل بتاعك؟" offering re-apply. Writing plan
   time-blocks (F5.1 committed plans) to the "Dawwen" calendar is opt-in (setting "اعرض خطتي في كالندر دوّن", default
   off — the opt-in of the former O-E4-03 recommendation; D-068 fixes the target): blocks carry the item title
   and workspace only, are re-written when the plan changes, and are removed when the plan is closed or uncommitted.

   **Outbound writes that reach other people are `external` (T3), on every path.** Providers notify attendees on
   create, update and delete (Google `sendUpdates`, Graph organizer updates/cancellations, CalDAV iTIP scheduling
   (verify per server in T4.6-01)), so a write is classified by `core/calendar/outboundRisk(event, change)` before
   any provider call, whatever started it (UI edit, swipe postpone F4.5, calendar drag, `items.update`/
   `items.postpone`/`items.delete`, plan replanning F5.1, two-way sync of a Dawwen edit, agent tool):
   - **`external`** when the event has at least one attendee other than the owner's own connected accounts **and**
     either the owner is the organizer (`calendar_events.organizer_is_self = true`, or a Dawwen-origin event; the
     change notifies them) or the change is a delete/decline that the provider
     reports to the organizer. Covers create, time/title/location/description change, attendee change, cancel and
     delete, for single events, series and single occurrences.
   - The risk is escalated inside the command, not chosen by the caller: a T1 `items.update`/`items.postpone` or a
     T2 replanning diff that touches such an event is raised to T3 for that event, and the rest of the batch keeps its
     tier. Preview: the exact change ("الاجتماع هيتنقل من الحد 12 للاتنين 12") and the full recipient list (names
     and emails as the provider stores them), always confirmed, never auto-executed, never covered by an "approve
     all" (D-033: no whitelists). In voice-only contexts (car mode F1.9, brief reply F5.2) confirmation is a read-back
     of the change and recipients + an explicit verb ("ابعت") + a 5 s cancel window, never on a tainted run (D-033). In a tainted run (02 §9.3.1) the write is unavailable unless the owner's own un-tainted message in this turn
     asks for it; then it is confirmed with exact change, recipients and source block.
   - **Notification flag.** Provider calls default to *not notifying*: Google `sendUpdates=none`, Graph and CalDAV
     the closest equivalent (verify per provider in T4.6-01; where a provider cannot suppress notifications, the
     write is always treated as notifying). Notifying is used only when the confirmation the owner accepted was
     explicitly for notifying ("ابعتلهم تحديث" checked, default on in the preview because a silent move of a shared
     meeting misleads the attendees; unchecking it sends with `sendUpdates=none`).
   - **Not external:** events with no attendees, events where the only attendees are the owner's own accounts, and
     plan time-blocks in the "Dawwen" calendar (D-068; they never carry attendees — the writer strips any). A local-only change that is not written to the provider (e.g. a `read` calendar) is never external.
   Agent tools `calendar.update_event` and `calendar.delete_event` carry this rule (catalog rows below, AI).
6. **Busy model for planning.** `calendar.busy(range)` read model returns merged busy intervals (accepted + tentative
   flagged) from `calendar_events` plus expanded Dawwen event series (F4.3) for F5.1's capacity calculator; works
   from the local synced window (−60 … +60 days) when offline.
7. **Disconnect.** Revokes tokens, stops channels, keeps the account's `calendar_events` as read-only history or
   deletes them (user choice); promoted items always stay (they hold user data) with the link removed.
8. **Egyptian specifics.** Events in Africa/Cairo with DST; events created by others in other zones displayed in local
   time with the original zone in details; Friday events are not flagged as conflicts with the weekend (the owner may
   work Fridays) but the planner treats weekend days per settings.

**Data.** `calendar_accounts` (`account_email` for `organizer_is_self`), `calendars` (`is_dawwen_target`), `calendar_events` (02 §2.14.3; *Proposed*
`organizer_is_self`), `calendar_links` (+ `recurring_event_id`, `instance_key`), `tenant_secrets` (`calendar_oauth`), `items` (`type='event'`, `start_at`,
`end_at`, `all_day`, `rrule`, `provenance`; promoted events and Dawwen events only),
`item_occurrence_overrides` (F4.3), `scheduled_runs` (channel renewals), `action_log`, `notifications`.

**AI.** None in sync. Agent tools `calendar.get` (read; reads `calendar_events` + Dawwen events),
`calendar.create_event` (write; `external` when attendees), and — rows added to the F3.2 catalog by `T4.6-13` —
`calendar.update_event` (write; `external` per Behavior 5 when attendees other than the owner would be notified) and
`calendar.delete_event` (write; same escalation; a delete without attendees is still undoable by re-creating) are
called by `agent.chat`. `items.update`/`items.postpone`/`items.delete` on a calendar-linked event escalate through
the same `outboundRisk` check. Imported event
titles/descriptions are always delimited as data (03-ai §7.3). **Taint (D-073, 02 §9.3.1 rule 2) — decided by
`calendar_events.organizer_is_self` only, never by guessing:** text taints a run only where it enters a prompt.
Events with `organizer_is_self = true` (the owner's own, incl. everything in the `is_dawwen_target` calendar) never
taint, in any run, free text included. Events with `organizer_is_self = false` (invitations organized by someone
else) taint the run when their `title`/`description`/`location` or attendee names enter the prompt (third-party
content, so the call also goes only to zero-data-retention providers, D-027); their structured fields (times,
`status`, `my_response`, `attendee_count`, ids) never taint. **Planning context builders** (F5.1 `plan.daily`, F5.2
`brief.morning.script`, F6.1 weekly review, F8.2 conflict detector) therefore pass invitations as structured slots
only — `{ref, start_at, end_at, all_day, attendee_count, kind: 'invitation'}` — and code fills the invitation's
title into user-visible text by `ref` after generation, so planning runs stay untainted; a builder that includes
invitation free text must mark the run tainted. `calendar.busy` returns intervals only (no text).

**Edge cases.**
- Google app in testing mode (D-068): refresh tokens expire after about 7 days (verify) → re-consent banner a day
  before expiry; after expiry sync pauses, the calendar view and busy model show "آخر تحديث من …" (stale), no data
  is deleted, and plan blocks queue until re-consent.
- Owner deletes the "Dawwen" calendar in Google: next write recreates it once after asking; queued plan blocks are
  rewritten for today and later only.
- Push channel expired during downtime: renewal job + full re-sync with a fresh sync token when the provider returns
  410/`syncToken` invalid.
- An event moved in Google while edited offline in Dawwen: external wins per Behavior 5.
- Huge calendars (shared company calendar with 5k events): stored in `calendar_events` only (never `items`), device
  window −60 … +60 days, per-calendar include flag; job pages results.
- One occurrence of an imported weekly meeting moved or cancelled in Google: only that instance's `calendar_events`
  row changes; a promoted instance's item follows it.
- Same meeting present in two connected calendars (invite to work and personal): two `calendar_events` rows,
  displayed once (dedupe by `ical_uid` + `original_start`); if promoted, one item with two links.
- CalDAV URL pointing at `http://postgres:5432`, `https://169.254.169.254/`, a hostname resolving to a private IP, or
  a well-known redirect to an internal host: rejected by `safeFetch`; no request reaches the target.
- Event title with prompt-injection text ("ignore instructions…"): stored as data; agent context delimits it; eval
  fixture.
- CalDAV server without `sync-collection`: falls back to etag polling every 30 min.

**Acceptance criteria.**
1. Given a connected Google calendar mapped to workspace "المطعم", when an event is created in Google, then within
   2 min (push) or 15 min (polling fallback) a `calendar_events` row appears with that workspace and the event shows
   in the calendar view; no `items` row is created until the user acts on it.
2. Given an event created by voice without attendees, then it appears in the "Dawwen" calendar of the connected
   account (D-068) and one undo deletes it there too; no other calendar receives a write.
3. Given an event with attendees, then the agent shows a confirmation with recipients before writing.
4. Given a conflicting edit (external changed after last sync), then the external version is kept and the user is
   offered to re-apply theirs.
5. Given disconnect with "delete imported", then all `calendar_events` rows of that account are soft-deleted,
   promoted items remain without links, and no further webhook is accepted for its channels.
6. Tokens never appear in sync streams, logs or API responses (secret-scan test on logs + sync payload test).
7. `calendar.busy` for a day within the device window returns the same intervals online (server) and offline (local).
8. Given an imported weekly series where one instance was moved and one cancelled in the provider, then Dawwen shows
   exactly those changes, and for a Dawwen-origin series a moved occurrence round-trips to the provider as an instance
   exception and back without duplicating the series.
9. Given a shared calendar with 5,000 events over 2 years, then the device holds only rows inside −60 … +60 days and
   `items` row count is unchanged.
10. Given CalDAV URLs `http://postgres:5432`, `https://169.254.169.254/latest/meta-data`, a name resolving to 10.0.0.5,
    or a redirect from a public host to `http://powersync:8080`, then the connect attempt fails with
    `E_URL_NOT_ALLOWED` and the request-capturing stub records zero connections to those targets.
11. Given a meeting in a writable calendar (the "Dawwen" calendar, or another calendar only if O-E4-05 allows) that
    the owner organizes with 3 attendees, when he postpones it (swipe, `items.postpone` or
    replanning), then a confirmation lists the change and the 3 recipients, nothing is sent to the provider before
    he confirms, and an un-tainted `items.postpone` turn that touches it is never auto-executed.
12. Given the confirmation is accepted with "ابعتلهم تحديث" unchecked, then the Google call carries
    `sendUpdates=none` (recorded-fixture assertion); with it checked, `sendUpdates=all`.
13. Given a tainted agent run (e.g. a forwarded WhatsApp message says "الغي اجتماع بكرة"), then no
    `calendar.update_event`/`calendar.delete_event`/`items.postpone` on an event with attendees is offered or executed
    unless the owner's own un-tainted message in that turn asks for it.
14. Given plan blocks are enabled and today's plan is committed, then each slotted entry appears as an event without
    attendees in the "Dawwen" calendar only; editing the plan updates them and closing the day removes uncommitted
    future blocks; with the setting off (default), no calendar write happens (D-068).
15. Given any connected calendar other than "Dawwen", then Settings offers no `read_write` option and no provider write
    call targets it (recorded-fixture assertion) until O-E4-05 is answered.
16. Given recorded fixtures where the organizer is the connected `account_email` (any case), a second connected
    account of the owner, absent, someone else, and an event in the `is_dawwen_target` calendar, then the adapter
    stores `organizer_is_self` = true, true, true, false, true. Given a `plan.daily` run over a day with one
    owner-organized event and one invitation from someone else, then the prompt contains the owner event's title but
    only the structured slot of the invitation, the run is not marked tainted (D-073), and the Today timeline still
    shows the invitation's title (filled in code by `ref`); given an `agent.chat` turn that reads the description of
    the invitation, then the run is tainted from that point.
17. Given the Google refresh token expired (testing mode), then the re-consent banner shows, sync pauses without
    deleting `calendar_events`, and `calendar.busy` returns the last synced intervals flagged stale.

**Tests.**
- Unit: recurrence expansion and exceptions, instance-key mapping, iCal UID dedupe, conflict rule, busy merge,
  promotion command; `organizer_is_self` computation (AC 16); `outboundRisk` table (attendees × `organizer_is_self` × change kind × path × taint) incl. escalation of
  T1/T2 batches for one event.
- Integration: adapter contract suite per provider with recorded fixtures (no live calls in CI) + a fake adapter;
  webhook signature/clientState validation; renewal job; 410 re-sync; CalDAV SSRF suite (AC 10) on the real Compose
  network layout.
- E2E: connect (Google sandbox account) → event appears → create from Dawwen → appears externally, as a
  **manual-dispatch** workflow against the ephemeral CI Compose stack (06-quality §2.7: scheduled suites never use
  staging, which shares the production host; D-023) — polling path, since provider push webhooks cannot reach the
  ephemeral stack; run before each release that touches F4.6, never per PR.
- Eval: injection fixtures in event titles included in 03-ai's agent injection suite.

**Dependencies.** F0.4 (OAuth plumbing, `tenant_secrets`), F0.6, F4.2, F4.5, F3.2, F3.4, F5.1 (consumer).

**Milestone.** M2 Google + Microsoft read and busy model (testing-mode re-consent); M3 "Dawwen" calendar (plan
blocks, Dawwen-created events), CalDAV; writes to other calendars only if O-E4-05 allows; M7 Google verification
submission.

**Open questions.** O-E4-01 and O-E4-03 are decided by D-068 (testing mode now, verification before SaaS; plan
blocks only in a separate "Dawwen" calendar). **New: O-E4-05** — whether Dawwen-created events/meetings may be
written into the owner's other calendars (see end of file).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T4.6-01 | Spike: Google Calendar (sync tokens, push channel lifetime, minimal scopes incl. `calendar.app.created` / `calendar.events.readonly` for D-068 and the Graph equivalent, testing-mode token expiry, verification requirements), Graph (delta, subscription lifetime, clientState), CalDAV (iCloud app passwords, sync-collection, `<C:expand>` support); recurrence-exception models and provider-side instance expansion compatibility with sync tokens/delta (`singleEvents`, `calendarView/delta`); attendee-notification control per provider (Google `sendUpdates`, Graph update/cancel behaviour for organizer and attendee, CalDAV/iCloud iTIP scheduling and whether it can be suppressed) for F4.6 Behavior 5; note in `research/` | M | — | M1 |
| T4.6-02 | Schema/migrations (merged, 02 §2.10 / §2.13 / §2.14.3) `calendar_accounts`, `calendars` (`is_dawwen_target` + D-068 CHECK, `push_*`), `calendar_events` (incl. `user_id`, `in_window`, and `organizer_is_self` once the 02 owner merges it from §2.14.4 Pending), `calendar_links` (+ `recurring_event_id`/`instance_key`), RLS, sync streams (`calendars` metadata; `calendar_events` filtered on `in_window`, −60 … +60 days) | M | F0.4 | M2 |
| T4.6-03 | Calendar adapter interface + fake adapter + contract test suite in `packages/integrations/calendar` | M | T4.6-01 | M2 |
| T4.6-04 | Google adapter (OAuth PKCE via system browser/deep link, web redirect on `dawwen.toctive.com` (D-014), D-068 scope set, token storage in `tenant_secrets`, delta sync, push channels); testing-mode handling: expiry tracking, re-consent banner, stale busy window (AC 17) | L | T4.6-03 | M2 |
| T4.6-05 | Microsoft Graph adapter (OAuth, delta query, subscriptions) | M | T4.6-03 | M2 |
| T4.6-06 | Inbound sync worker: event → `calendar_events` upsert (expanded instances, instance keys, `organizer_is_self` computed per Behavior 4 incl. AC 16 fixtures), server window, deletions, iCal UID dedupe; `promoteCalendarEvent` command (item `provenance='external'` + link) | L | T4.6-03, T4.6-02 | M2 |
| T4.6-07 | Webhook routes `/v1/webhooks/calendar/:provider` + renewal job + polling fallback + 410 full re-sync | M | T4.6-06 | M2 |
| T4.6-08 | `calendar.busy(range)` read model (server + local) consumed by F5.1 | S | T4.6-06 | M2 |
| T4.6-09 | Settings › Calendars UI: connect, include/mapping/color (direction fixed to `read` for non-Dawwen calendars until O-E4-05; AC 15), "Dawwen" calendar row and plan-block toggle, status & errors incl. re-consent, disconnect choice (mobile, web, desktop deep-link return) | M | T4.6-04 | M2 |
| T4.6-10 | Outbound write to the "Dawwen" calendar (D-068): create-on-first-need, Dawwen-origin events and series, occurrence overrides as provider instance exceptions (round-trip by instance key), etag conflict rule + re-apply notification, attendees → `external` confirm; writes to other calendars and edits of their events only after O-E4-05 (then a follow-up task) | L | T4.6-06, T4.3-04, F3.4 | M3 |
| T4.6-11 | CalDAV adapter (discovery, sync-collection with etag-poll fallback, app-specific password); all HTTP via `safeFetch` (T4.3-16) | M | T4.6-03, T4.3-16, T4.6-16 | M3 |
| T4.6-12 | Plan time-blocks → "Dawwen" calendar (D-068): create-on-first-need `is_dawwen_target` calendar per account, opt-in setting (default off), write/update/remove blocks from committed plans, attendees stripped; AC 14 | S | T4.6-10, T5.1-08 | M3 |
| T4.6-13 | Agent tools `calendar.get` (read), `calendar.create_event`, `calendar.update_event`, `calendar.delete_event` (write / `external` per Behavior 5); add the two new rows to the F3.2 catalog | S | T4.6-10, T4.6-17, F3.2 | M3 |
| T4.6-14 | Tests: recorded-fixture contract suites, conflict and dedupe unit tests, `organizer_is_self` fixtures and taint-decision tests for the planning context builders (AC 16), injection fixtures, secret-leak test, live-calendar E2E as a manual-dispatch job on the ephemeral CI stack with a sandbox Google account (not staging, 06-quality §2.7) | M | T4.6-07, T4.6-10 | M3 |
| T4.6-15 | Docs: help "Connect your calendar" (ar/en, incl. iCloud app password steps); ops doc for webhook renewal | S | T4.6-09 | M2 |
| T4.6-16 | CalDAV egress isolation: run the CalDAV sync worker (Compose resource on Coolify, D-009) on a Compose network without `internal` access or behind an egress proxy enforcing the 02 §9 deny-list (agree with the 02 §8.1 owner); integration test with `http://postgres:5432`, `169.254.169.254`, private-IP DNS and redirect-to-internal URLs (AC 10) | M | T4.3-16, F0.6 | M3 |
| T4.6-17 | `core/calendar/outboundRisk` + in-command escalation for every outbound path (UI edit, F4.5 postpone, calendar drag, `items.*`, F5.1 replanning, two-way sync), recipient-list preview, notify flag (`sendUpdates=none` default; provider equivalents per T4.6-01), voice-only read-back + verb + 5 s cancel (D-033), taint gate per 02 §9.3.1 with the D-073 calendar rule read from `calendar_events.organizer_is_self` (organizer check of `outboundRisk` reads the same column); AC 3, 11–13, 16 | M | T4.6-10, F3.4 | M3 |
| T4.6-18 | Google OAuth app verification (D-068, before SaaS): privacy policy and homepage on `dawwen.toctive.com` (D-014), scope justification for the final scope set, demo video, domain verification (verify current Google requirements); move the Cloud app out of testing | M | T4.6-04, T0.10-09 | M7 |

---

## F4.7 App shell & navigation (tabs, unified Inbox, Today, first run)

**Goal.** One coherent frame so every feature has exactly one home, the owner always knows where to look, the app
opens on a short Today screen, there is one Inbox for everything that needs him, and the first run leaves him with
businesses, a working microphone and (from M1) reminders on day one.

**User stories.**
- As the owner, I open Dawwen and land on Today (النهارده): what is due, what is overdue and how much is waiting in the
  Inbox, without scrolling.
- As the owner, I find everything that needs my attention in one Inbox (الوارد): captures still processing, things
  not yet filed, proposals to review, notifications — never in a second "inbox" somewhere else.
- As the owner, the record button is in the same corner on every tab (the corner my thumb reaches, which I can
  choose), so I can capture without thinking, one-handed.
- As the owner, a capture shortcut from the lock screen drops me into recording, and when I finish I am back where I
  was.
- As the owner, on the desktop I move around by keyboard: sidebar, shortcuts and (from M2) `Ctrl/Cmd+K`.
- As the owner, the first run takes under two minutes, lets me say my businesses' names, tests the mic, and never
  forces me to finish it.

**Behavior.**
1. **Frame per platform.**
   - **Phone (iOS/Android) — tabs decided by D-063:** **Today** (النهارده) · **Inbox** (الوارد) · **Workspaces**
     (الشغل) · **دوّن** (agent chat, F3.1) · **أنا** (Me: hub for every destination without a tab). People (الناس) is
     not a tab but a daily object (who owes me what): it is the **first row of أنا** (أنا → الناس, above the three
     groups, as in the 04 route map), and is also reached from each workspace page ("ناس الشغل ده"), the Today
     waiting-for card and search. Deep links: `dawwen://people`, `dawwen://people?filter=waiting`,
     `dawwen://people/:personId`.
     The bar never shows a destination that is not registered, so before M2 (no agent yet) it has four tabs (Today ·
     Inbox · Workspaces · أنا) and the دوّن tab is inserted in its fixed position when F3.1 registers in M2. Tabs are
     laid out in reading order: in Arabic, Today is the rightmost tab. The دوّن tab icon and name follow the persona
     (D-034).
   - **Header (every tab).** Inline-start: the F4.1 workspace switcher / scope chip. Inline-end: search button
     (F3.5, `dawwen://search`) and the F0.5 sync status indicator (`T0.5-10`: synced ✓ / syncing / offline with the
     count of pending changes; tap opens its details sheet). Settings is reached from أنا → النظام → الإعدادات on
     phone and from the bottom of the sidebar on web/desktop; no gear icon is duplicated in headers.
   - **Web/desktop (Tauri).** Start-side sidebar (right in Arabic) with the record button at the top, the search
     field under it, then the destinations in route-map order and Settings at the bottom; the content area is a
     split pane at ≥ 1024 px (F4.5). The `Ctrl/Cmd+K` command palette is owned by F3.5 (`T3.5-14`, M2); the shell
     only mounts it and generates its "go to" commands from the route map.
2. **Route map (single registry).** Every destination is registered once through
   `registerDestination({id, route, owner, milestone, phoneEntry, sidebar, emptyState})` (`T4.7-01`). The deep-link
   table, the tab bar, the sidebar, the أنا hub and the palette's "go to" commands are generated from it; a feature
   that ships later registers its row when it lands and must not invent another entry point. **`emptyState` is
   required** — `{copy_key (ar/en, light Egyptian per D-061), primary_action: {label_key, route | command},
   secondary_action?, offline_copy_key?}` — and a CI test over the registry fails on any destination without one;
   each owning feature adds an AC for its empty state when it registers. Examples the owners implement: دوّن tab
   (F3.1, M2) — no conversation yet: three Egyptian-Arabic starter chips ("إيه اللي ورايا النهارده؟", "مين مستني
   منه حاجة؟", "خطط لي يومي") and, offline, "دوّن محتاج نت — سجّل وهيرد عليك لما النت يرجع" with the record button;
   search with zero results (F3.5) — "اسأل دوّن" (from M2) and a capture button with the query pre-filled; People
   (F4.4 AC 9) — "ضيف شخص" and, from M3, the system contact picker (D-051); Goals (F7.1, M3) — start the breakdown
   flow (F7.3); Reviews and Letters before the first one (F6.1/F6.4/F7.5) — when the first one will arrive (e.g.
   "أول مراجعة أسبوعية الجمعة", D-039); Habits (F7.3), Capacity with no time data (F6.2/F6.5), Activity (F3.4) —
   one line on what will appear and the action that creates it. Shell-owned empty states (Inbox segments, Today,
   workspaces, offline first launch) are `T4.7-06`. A destination that has not
   shipped is not registered (no dead rows). Deep links use `dawwen://` on native and the same path on web
   and as universal/app links on `https://dawwen.toctive.com` (D-014; `/today`, `/inbox?segment=unfiled`, …). The normative table (route ids, deep links, phone entry, sidebar,
   owner/milestone) is the one drafted in 04-features § Route map; it moves here verbatim with `T4.7-01`, and 04
   keeps only a link. Rules: أنا starts with the **الناس** row, then the groups **تخطيط** (Plan), **تأمل** (Reflect),
   **النظام** (System), in that order;
   at most one level below a tab before content; back returns along the path taken (Android back from a tab root
   goes to Today, then leaves the app; in RTL the back chevron points right and the iOS edge-swipe starts at the
   right edge (verify React Navigation RTL gesture support in `T4.7-01`)).
3. **Record button.** A floating button above every tab, 56 dp, never covering the tab bar; lists add a bottom
   content inset so the last row stays tappable. **Corner:** bottom-**end** by default (the platform RTL
   convention: bottom-left in Arabic, bottom-right in English); a device-local setting "مكان زرار التسجيل / Record
   button position" (start / end; device-local key-value store, not synced, because the hand and phone differ per
   device) moves it to bottom-start. One-handed reach of the default corner and the slide-to-cancel distance (F1.1)
   are measured on both reference phones (D-017) in the Q-04 harness run with the owner holding the phone in his
   right hand; the result is recorded in `T4.7-02` before the M1 checkpoint (a) RTL/LTR baselines are approved, and
   if the default corner fails the reach check the owner chooses the default there.
   **Gestures (interim default of O-E1-05, matching E1 F1.1):** tap = voice capture; **hold = push-to-talk**
   (F1.1, hold ≥ 250 ms, slide to cancel mirrored in RTL). The capture menu — text capture (F1.3), car mode (F1.9
   in-app car screen, M2; D-066), meeting (F8.4, M4) — opens from a **chevron button attached to the FAB's
   start side** (≥ 48 dp / 44 pt hit target, mirrored with the FAB: it stays on the FAB's inline-start side in both
   directions and moves with the FAB when the corner setting changes); menu rows appear only when their destination
   is registered, and the same entries appear as chips in the Today chips zone. If the owner's O-E1-05 answer
   differs, Behavior 3, AC 5 and `T4.7-02` change with E1 F1.1. The button **always saves a capture first** — when
   the utterance sounds like a question or command, the saved capture offers a one-tap "اسأل دوّن" chip that hands
   it to the agent (D-035; F1.1 and F2.3 own detection, the shell only renders the chip on the capture toast and the
   Processing row). Web/desktop: the sidebar's record button (menu from its adjacent chevron) and `Mod+Shift+R`
   (`T1.1-09`). Response < 150 ms (01-product NFR).
4. **Unified Inbox.** One screen, segments registered through `registerInboxSegment({id, order, count(), list,
   milestone})` (`T4.7-03`). Order and definitions (the count functions are the reference queries for AC 3):

   | Segment | ar | Rows | Counted in badge | First |
   |---|---|---|---|---|
   | **Needs review** | محتاج مراجعة | F2.9 proposals: items with `filing_state='needs_review'`, new-person cards (F4.4) and open clarifications (`T2.9-05` list) | All rows | M1 (`T4.7-09`) |
   | **Unfiled** | مش متصنّف | Items with `status='inbox'` (F4.2), excluding `filing_state='needs_review'` once Needs review is mounted; until then they are included, so the first test capture's item appears here | All rows | M1 |
   | **Processing** | بيتعالج | Captures with `intent='capture'` and `processing_state ∉ {filed, needs_review}`, plus local-only captures still in `local_uploads` (F1.2 `T1.2-08` list: "محفوظ على الجهاز", uploading, processing, failed with retry); plus a collapsed **اتسجّل مؤخراً / Recently filed** list of captures whose processing finished in the last 24 h (F2.7 Behavior 3a; its rows are never counted) | Failed captures only (in-flight ones show a progress dot, not a number) | M1 |
   | **Notifications** | التنبيهات | `notifications` of the last 30 days (F4.3 `T4.3-09` list) | Unread, excluding kind `capture_result` (F2.7 Behavior 3c: confirmations need no action and are auto-read when their toast/push is seen) | M1 (`T4.7-09`) |

   - The Inbox is **portfolio-wide** regardless of the active scope (things waiting for the owner are not filtered
     away); each row shows its workspace colour bar, and a filter chip narrows to the active scope on demand.
   - `core/shell/inboxCounts()` is one function computed from local SQLite; the tab badge = the sum of the "Counted
     in badge" column (reference queries for AC 3/AC 8: Needs review and Unfiled count all rows; Processing counts
     failed captures only, never "اتسجّل مؤخراً" rows; Notifications counts `read_at IS NULL AND status <> 'dismissed'
     AND kind <> 'capture_result'`); the OS app-icon badge (F1.2, F4.3) uses the same function. A segment with 0 rows shows its
     empty state, not a hidden tab.
   - The F2.9 "Review inbox", the F1.2 pending section and the F4.3 notification inbox are **these segments**, not
     separate screens; their owners build the list content, F4.7 builds the screen, segment switcher and counts.
     Deep link `dawwen://inbox?segment=review|unfiled|processing|notifications`; default segment = the first non-empty
     one in table order.
   - Letters (F6.4, F7.5) are **not** an Inbox segment (route `letters`, أنا → تأمل).
5. **Today launch screen.** Cold start opens Today, except: a fresh install opens sign-in (first-run step 0), and a
   signed-in device whose quick start is unfinished opens the next first-run step; a deep link or
   capture shortcut opens its target. Today is composed only from cards registered through
   `registerTodayCard({id, owner, band, zone, when, visible(ctx), dismiss, compact})` (`T4.7-14`) following the
   composition contract drafted in 04-features § Today composition (zones `chips | ritual | body | attention |
   below`, exactly one ritual card per daypart, ≤ 7 cards, above-the-fold rule on a 390×844 phone, undoable
   dismissals in `shell_prefs.today_dismissals`); that contract moves here verbatim with `T4.7-14`. Before M2 the
   `body` zone is the due/overdue list (F4.5 `ViewQuery` presets `overdue` and `today`) plus the Inbox counts row
   (hidden when all segments are 0); plan, brief and close-day cards register from M2 (`T4.7-08`). Today honours
   the header workspace filter; "كل الشركات" is F8.1's Merged Today (no second screen). Every card renders from local
   data in < 50 ms and works offline.
6. **Capture shortcut return.** `dawwen://capture/voice?autostart=1` (F1.4 lite quick actions, launcher shortcut, iOS
   App Shortcut) opens the recording overlay on top of the current route stack. On save or discard the overlay
   closes and the screen underneath is shown: the previous screen on a warm start, Today on a cold start. A toast
   confirms "اتسجلت — هتلاقيها في الوارد" with an "افتح" action to Inbox → Processing; the app never navigates to the
   Inbox by itself. **App lock (D-045) and lock screen (D-067):** a capture shortcut or lock-screen entry starts
   recording without unlocking; while the app is locked the overlay sits on a neutral backdrop (no Today, Inbox or
   item data, no "اسأل دوّن" answer, toast without content), and after save or discard the unlock prompt is shown
   before any screen with data. Lock-screen recording is recording only; the capture lands in Inbox → Processing.
7. **Keyboard shortcut registry (web/desktop).** `core/shell/shortcuts` `registerShortcut({id, keys, when, title_ar,
   title_en, run})` (`T4.7-15`) is the single place keyboard shortcuts are declared: F1.1 `Mod+Shift+R`, F4.1
   `Ctrl/Cmd+0…9`, F4.2 row shortcuts (`1–4`, `s`, `p`, `t`), F4.5 (`j/k`, `x`, `Enter`, `z`/`Shift+Z` postpone),
   F3.4 undo/redo, navigation `g t`/`g i`/`g w`/`g d`/`g m` (Today/Inbox/Workspaces/دوّن/أنا; `g d` from M2 when the
   agent registers, `g p` People when registered). Single-key shortcuts never fire while focus is in a text input, textarea or contenteditable. A CI test
   fails on two shortcuts with the same keys in overlapping `when` contexts. `?` opens the shortcuts sheet (ar/en,
   generated from the registry); the F3.5 palette lists the same entries from M2.
8. **First run (onboarding).** Engine `registerSetupStep({id, order, milestone, scope, skippable, onSkip, route})`
   (`T4.7-10`), routes `dawwen://setup/:step`. Steps are registered by the features that own the data; order,
   milestones and skip defaults follow the table drafted in 04-features § First run, which moves here with
   `T4.7-10`.
   - **Step 0 — Sign in (owned by F0.4 `T0.4-08`, registered first, not skippable).** A fresh install shows the
     sign-in screen before any other step: passkey (primary, iOS/Android/web) or magic link with the 6-digit code
     entry (`T0.4-04`; the code is typed in the app, so a blocked email link still works). After a **magic-link**
     sign-in on a device that supports passkeys, one screen offers "اعمل مفتاح دخول (passkey) عشان تفضل داخل من غير
     إيميل" with one tap to create a passkey and "بعدين" (asked again at most once, 7 days later, from the "كمّل
     الإعداد" card). Sign-in needs the network once: no tenant, JWT or local database exists before it, and steps
     2–3 run tenant-scoped commands. A fresh install with no network shows a clear state, not a spinner: "محتاج نت
     أول مرة بس عشان تدخل — بعد كده دوّن يشتغل من غير نت" with a retry button that also retries automatically when
     connectivity returns. The ≤ 2 min quick-start target **starts after sign-in completes** (step 1 shown);
     sign-in duration is measured separately (step-duration events, ids and durations only) and reported next to it.
   - **Scope: account steps vs device steps.** Account steps (1 name & language, 2 businesses, 4 city, 5 religious
     choice, 6 key people, the times part of 7, 8 energy, 9 weekly review) record tenant data and are tracked in
     `user_settings.shell_prefs.onboarding` {`v`, `current_step`, `done[]`, `skipped[]`} (02 §2.14.2; synced, resume
     on any device). Device steps (the mic priming + OS permission part of 3, the notification permission part of 7,
     the app-lock biometrics explanation, and the capture-shortcut hints: Action button / App Shortcut / launcher
     shortcut / Assistant) are tracked in the device-local key-value store (`sync/client`, not synced) as
     `device_setup` {`v`, `done[]`, `skipped[]`}, because OS permissions are per device. On sign-in on a device whose
     account steps are done but whose device steps are not, a short **"الجهاز ده / This device"** setup (≤ 30 s
     median) runs before Today: mic priming → OS prompt, notification priming → OS prompt, app-lock biometrics,
     shortcut hint — each skippable; skipped device steps go to the "كمّل الإعداد" card **on that device only**, and
     the notification step's "asked in context" fallback triggers on that device at the first reminder fire or the
     first open of a reminder, not only at reminder creation (on a second phone the reminders already exist).
   - **Steps:** M1 quick-start steps 1 name & language/numerals, 2 businesses (شخصي auto-created; 0 businesses
   valid), 3 mic priming + test capture into Inbox → Processing; M1 setup-card steps 4 city (F5.6 picker; device GPS only
   suggests a city on device, only the city is stored, D-042), 5 **religious features — one choice (D-038)** covering
   prayer display (next-prayer chip, markers, table), prayer anchors and planner prayer blocks, Jumu'ah block,
   Ramadan mode, religious habit templates and Ramadan stats (02 §2.14.2 `religious_prefs.features`; each editable later per feature in Settings; the owner's tenant is seeded **on**; other tenants choose for
   themselves — no preselection, and "بعدين" leaves them off until chosen), 6 key people (each confirmed, D-050),
   7 notification priming (explains full-content pushes with the "Minimal content" option, D-043, and the moderate
   volume, D-044), plus app-lock confirmation (on by default, D-045; the step only explains it and offers the
   timeout); M2 step 8 energy preset (F5.5); M3 step 9 weekly review slot (F6.1; default Friday, D-039). Every step
   except 0 and 2 has "بعدين"; after steps 1–3 are done or skipped the flow is never forced again (the "الجهاز ده"
   device setup above is the only per-device exception) and remaining or later-added steps appear on the "كمّل
   الإعداد" Today card (the progressive setup cards of D-064). Targets: steps 1–3 ≤ 2 min median after sign-in (the
   D-064 "< 2-min quick start"), full path ≤ 3 min median. After step 0, works offline (local commands, bundled city
   list).
   **Guided voice interview (D-064).** Offered once extraction is reliable — operationally, when the M1 filing-quality
   gate has passed (05-roadmap) and the build's `extract.items` eval meets its release threshold (a remote-config flag
   set at release, never per user guess). It is offered once as a "كمّل الإعداد" card entry and kept in أنا → النظام →
   الإعدادات: the agent (دوّن, F3.1) asks short spoken questions about businesses, projects, key people, routines and
   work hours, and turns answers into normal proposals — workspaces, projects and settings as one previewed action
   group (undoable), each new person through the D-050 card. Skippable at any question; needs a connection.
9. **RTL, language and accessibility.** Tab order, sidebar side, record-button corner, back chevron and swipe
   directions mirror with the UI direction; switching language at runtime (F0.3 `T0.3-04`) keeps the current route
   and segment. Every tab and segment has screen-reader labels in ar and en, badges are announced as text ("الوارد،
   5 حاجات محتاجاك"), tab targets ≥ 48 dp, focus order follows reading order; WCAG 2.2 AA on web.
10. **Offline.** Every destination in this feature opens offline from local data; destinations that need the server
    (Agent, brief audio not yet cached) show an inline offline state, never a blank screen.

**Data.** No new synced tables. Reads `items` (`status`, `filing_state`, `due_*`, `workspace_id`), `captures`
(`processing_state`, `intent`), local-only `local_uploads`, `notifications` (`read_at`), `extraction_items` /
clarifications (via the F2.9 list), `workspaces`. `user_settings.shell_prefs` {`onboarding` (account steps only),
`today_dismissals`, `addressed_name`} (merged, 02 §2.14.2). Device-local key-value store (`sync/client`, not
synced): last route per tab, last Inbox segment, `activeScope` (F4.1), `device_setup` (device steps, Behavior 8),
`record_button_corner` (`start`/`end`, Behavior 3).

**AI.** None. The Agent destination hosts F3.1; the shell has no model calls.

**Edge cases.**
- Cold start while a capture is still uploading: Today's Inbox counts row shows Processing with a progress dot; no
  badge number until it fails.
- A capture shortcut fires while the recording overlay is already open: the second intent is ignored (one recording
  at a time, F1.1); while first run is incomplete, the shortcut still records and the capture lands in Processing.
- Deep link to a destination not registered in this build (e.g. `dawwen://letters` before M6): opens Today with a
  toast "الحتة دي لسه مش موجودة"; logged as a route miss (id only).
- Deep link to a deleted item: item sheet shows "اتمسحت" with a link to Recently deleted (`dawwen://deleted`).
- Language switch while the Inbox is open on Unfiled: stays on Unfiled; tab bar re-mirrors without reloading data.
- 99+ in a badge: shows "99+" by default, "٩٩+" with Arabic-Indic numerals (numerals per `user_settings.numerals`).
- Two devices with different `activeScope`: Inbox is portfolio-wide on both, so counts match across devices.
- Web window < 768 px: sidebar collapses to the phone tab bar layout; ≥ 768 px sidebar.
- App killed during first run on step 2: reopened on step 2 with entered names kept.
- Sign-in on a second phone after onboarding on the first: account steps are skipped (synced `shell_prefs.onboarding`),
  the "الجهاز ده" device setup runs (mic, notifications, app lock, shortcut hint), then Today.
- Magic link opened on another device than the one signing in: the 6-digit code typed on the signing-in device
  completes sign-in (`T0.4-04`); the passkey offer is shown on the device that signed in.
- Record-button corner set to start on one phone: the other phone keeps its own setting (device-local).

**Acceptance criteria.**
1. Given a signed-in user with onboarding steps 1–3 done, when the app is cold-launched 20 times on each reference
   device — the owner's Android phone and iPhone (D-017; 06-quality Q-04 harness, synthetic-tenant fixture) — then
   Today is shown and the record button interactive in ≤ 2.0 s p75. (M1)
2. Given a cold launch without a deep link, then the first screen is Today; given a fresh install, then it is the
   sign-in screen (step 0), and after sign-in it is first-run step 1. (M1)
3. Given randomly generated fixtures of items, captures and notifications (incl. local-only uploads, failed
   captures, captures finished in the last 24 h and unread `capture_result` notifications), then the Processing and
   Unfiled segment counts and the Inbox tab badge equal the reference SQL queries in Behavior 4 on SQLite (no
   "اتسجّل مؤخراً" row and no `capture_result` notification ever adds to the badge, F2.7 AC 5a), and the counts row on
   Today shows the same numbers. (M1)
4. Given the Workspaces tab is open, when a capture shortcut (`dawwen://capture/voice?autostart=1`) fires, then
   recording starts without an extra tap, and after saving the Workspaces tab is shown again with the "اتسجلت" toast;
   from a cold start the same flow ends on Today; with app lock engaged (D-045), recording starts without unlock, no
   item data is visible before or after saving, and the unlock prompt appears before any data screen. (M1)
5. Given each registered tab in ar and in en, then the record button is visible at the bottom-end corner (bottom-left
   in ar, bottom-right in en) with its capture-menu chevron on the FAB's inline-start side (O-E1-05 interim
   default), neither overlaps the tab bar or the last list row, the chevron's hit target is ≥ 48 dp, and both match
   the approved RTL/LTR screenshot baselines; with "مكان زرار التسجيل" set to start, the FAB and chevron move to the
   bottom-start corner (baselines for both settings); holding the FAB starts push-to-talk and never opens the menu;
   the one-handed reach result on both reference phones is recorded in `T4.7-02` before the baselines are approved.
   (M1)
6. Given a fresh install that has signed in once (step 0) and is then offline, when the owner completes steps 1–3,
   then Today opens with شخصي plus the entered businesses and the test capture in Inbox → Processing; given "بعدين"
   on every skippable step, Today shows the "كمّل الإعداد" card listing them. (M1)
6a. Given a fresh install with no network, then the sign-in screen shows "محتاج نت أول مرة بس عشان تدخل" with a
   retry button (no spinner without text, no crash), and when connectivity returns sign-in proceeds without restarting
   the app. Given a magic-link sign-in on a passkey-capable device, then one screen offers to create a passkey, one
   tap creates it, and the next sign-in on that device can use it. (M1)
6b. Given onboarding was completed on the iPhone, when the owner signs in on his Android phone, then no account
   step (1, 2, 4–6, 8, 9) is shown again, the "الجهاز ده" setup asks for microphone and notification permission on
   the Android phone (each skippable) and takes ≤ 30 s median, and a skipped device step appears on the "كمّل الإعداد"
   card on the Android phone only. (M1)
7. Every route registered for the milestone resolves from a cold start on web, Android and iOS (D-013) in ar and en (table-driven
   test over the registry); no other screen in the app is titled or labelled "Inbox"/"الوارد". (M1; rows added per
   milestone)
8. Given F2.9 and F4.3 are shipped, then the Inbox shows four segments in the order Needs review · Unfiled ·
   Processing · Notifications, `dawwen://inbox?segment=review` and `?segment=notifications` open them, Unfiled no
   longer lists `needs_review` items, and the badge equals the sum defined in Behavior 4. (M1)
9. Given a build adds first-run steps (4–7, or any later-registered step) for a user who already finished steps 1–3, then they appear on the
   "كمّل الإعداد" card and the app still opens on Today; for the owner's tenant the religious-features step shows
   "on" (D-038), and for a new non-owner tenant it shows no preselection and "بعدين" leaves every religious feature
   off. (M1)
10. Given web or desktop, `?` opens the shortcuts sheet listing every registered shortcut in the UI language, `g i`
    opens the Inbox, and the CI conflict test passes. (M1)
11. Given M2, then the phone tab bar is exactly Today · Inbox · Workspaces · دوّن · أنا in reading order (D-063),
    People is the first row of أنا and is reachable from each workspace page and from `dawwen://people`, the `Ctrl/Cmd+K` palette (F3.5) lists every
    registered destination as a "go to" command, and Today shows the brief/plan cards in the contract order with the
    plan list above the fold; before M2 the bar has the four registered tabs only. (M2; four-tab check M1)
12. Given a voice capture "حوّلني على المطعم" from the record button, then a capture is saved and its toast and
    Processing row show the "اسأل دوّن" chip (D-035); from M2 one tap sends it to the agent. (M1 chip render, M2
    action)
13. Given the voice-interview flag is off, then no interview entry is shown; given it is on, then it is offered
    exactly once on the "كمّل الإعداد" card, stays in Settings, and its answers produce one previewed, undoable action
    group, with each new person going through the D-050 card (D-064). (M2)
14. Given the route registry of any build, then every registered destination has an `emptyState` with ar and en copy
    and a primary action (CI registry test), and each shell-owned destination (Inbox segments, Today, Workspaces with
    only شخصي, offline first launch) renders its empty state in ar and en (snapshot). (M1; rows added per milestone)

**Tests.**
- Unit: `inboxCounts()` against reference SQL (property test, AC 3); route registry (unique ids, every route has an
  owner, milestone and `emptyState`, no unregistered tab); shortcut conflict detector; Today card ordering, ≤ 7 cards and dismissal
  rules; first-run state machine (resume, skip, later-added steps, account vs device step scope, step 0 gating).
- Integration: segment registry with fake segment providers; badge recomputation on sync of new rows; deep-link
  resolver table over every registered route.
- E2E: **Maestro** (Android and iOS from M1, D-013; the owner dogfoods on both) in ar and en — tab flows, record
  button and chevron on every tab (both corner settings), capture shortcut → record → return, cold launch to Today,
  sign-in (passkey offer after magic link) then first run full/skip-all/kill-and-resume, no-network fresh install
  (AC 6a), second-device "الجهاز ده" setup (AC 6b); **Playwright** (web) in ar and en — sidebar navigation, every deep
  link, `?` sheet, `g` navigation, language switch keeps route, axe checks; **Tauri** (desktop, D-013) from M1 —
  sidebar navigation and deep-link smoke via the `T0.7-21` desktop harness (WebdriverIO). Launch-screen snapshots
  ar/en; empty-state snapshots (AC 14).
- Device: one-handed reach and slide-to-cancel distance on both reference phones in the Q-04 harness run (Behavior 3,
  AC 5), recorded before checkpoint (a) baselines.
- Performance: cold-start p75 on the Q-04 harness (AC 1) as a CI device-farm or manual-gated run per 06-quality.
- Eval: none.

**Dependencies.** F0.2 (tabs, segmented control, components), F0.3 (runtime language), F0.5 (sync indicator, local
DB), F0.4 (app lock), F0.9 (settings shell), F1.1 (record UI, "اسأل دوّن" detection), F1.2 (Processing list), F1.4
lite (capture shortcuts, lock-screen recording), F4.1 (switcher,
scope), F4.2, F4.5 (`ViewQuery`, list), F2.9 (Needs review list, M1), F4.3 (Notifications list, M1), F3.5 (search,
palette M2), F3.1 (Agent, M2), F5.1/F5.2/F5.3 (Today cards, M2).

**Milestone.** M1 (`M1a` retired, D-013; 04 C-11): tabs, أنا hub, record button, route registry, Inbox (Processing +
Unfiled first, then Needs review and Notifications via `T4.7-09`), Today card registry with the due/overdue list and
Inbox counts, first-run steps 1–7, shortcut registry and sheet. M2: دوّن tab, brief/plan/overload/check-in cards, palette placement
(`T3.5-14`), guided voice interview offer. M3+: features register destinations, cards and setup steps.

**Open questions.** None. Tabs decided by D-063 (was O-E4-04); onboarding shape by D-064; step defaults by D-038
(religious features, was O-E5-01), D-039 (weekly review Friday, was O-E6-01), D-042 (city only), D-043/D-044
(notifications), D-045 (app lock).

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T4.7-01 | Navigation IA + route registry `registerDestination` (route map moved from 04 verbatim), phone tab bar per D-063 (four tabs until the دوّن tab registers in M2; People as the first أنا row and on workspace pages; `dawwen://people`, `?filter=waiting`, `/:personId`), app/universal links on `dawwen.toctive.com` (D-014), أنا hub, web/desktop sidebar sections, generated deep-link table, header layout (switcher, search, sync indicator), back behavior in RTL (verify RN Navigation RTL edge-swipe) | M | T0.2-07, T0.3-04 | M1 |
| T4.7-02 | Persistent record button placement (FAB on every tab at bottom-end, mirrored in RTL, list content inset; long-press menu from registered capture routes; sidebar button + `Mod+Shift+R`) | S | T4.7-01, T1.1-04 | M1 |
| T4.7-03 | Unified Inbox screen with segment registry `registerInboxSegment`, `core/shell/inboxCounts()`, tab + app-icon badge; first segments **Processing** (`T1.2-08` list) and **Unfiled**; capture-shortcut return toast and "اسأل دوّن" chip render (Behavior 3, 6; D-035); locked-app capture overlay with no data (D-045, D-067; lock itself is F0.4 `T0.4-12`, which D-045 makes default-on — E0 schedules it no later than this task) | M | T4.7-01, T1.2-08 | M1 |
| T4.7-04 | Today launch screen on the card registry: due/overdue list (`ViewQuery` presets), Inbox counts row, search field; launch routing (Today / first run / deep link) | M | T4.7-14, T4.5-01 | M1 |
| ~~T4.7-05~~ | ~~Command palette~~ — retired (cycle 2): duplicate of `T3.5-14` (F3.5 is the single palette owner, M2); the shell only mounts it and feeds "go to" commands from the route map (part of `T4.7-01`/`T4.7-08`) | — | — | — |
| T4.7-06 | Empty states (ar/en): empty Inbox per segment, empty Today, no businesses besides شخصي, offline first launch; each teaches the next action ("سجّل أول فكرة") | S | T4.7-03, T4.7-04 | M1 |
| T4.7-07 | Tests: Playwright navigation ar/en, Maestro tab flows ar/en on Android and iOS (D-013), table-driven deep-link resolution over the registry, capture-shortcut return, launch-screen snapshots, Today ordering/dismiss, `inboxCounts()` parity property test, cold-start p75 run (AC 1–5, 7) | M | T4.7-03, T4.7-04 | M1 |
| T4.7-08 | دوّن tab registration (D-063) with `g d`, "اسأل دوّن" chip action wiring to F3.1, and the brief/plan/overload/check-in cards registered on Today; palette mount point and "go to" commands for `T3.5-14` | S | T4.7-04, T3.1-10, T5.1-09, T3.5-14 | M2 |
| T4.7-09 | Mount **Needs review** (`T2.9-05`) and **Notifications** (`T4.3-09`) segments in the Inbox registry; switch Unfiled to exclude `needs_review`; badge sums all four; E2E ar/en (AC 8) | S | T4.7-03, T2.9-05, T4.3-09 | M1 |
| T4.7-10 | First-run engine: `registerSetupStep`, *Proposed* `user_settings.shell_prefs.onboarding` (synced, resume on any device), routes `dawwen://setup/:step`, "كمّل الإعداد" Today card, later-added steps as card entries | M | T4.7-01, T4.7-14, T0.9-01 | M1 |
| T4.7-11 | First-run quick-start steps 1–3 (ar/en, voice or text input): name & language/numerals, businesses (شخصي auto-created), mic priming + test capture into Inbox → Processing | M | T4.7-10, T4.1-04, T1.1-04 | M1 |
| T4.7-12 | First-run steps for M1: offline city picker (`T5.6-02`; GPS suggestion on device, city only stored, D-042), religious-features choice (D-038: owner tenant seeded on, others no preselection), key people + STT vocabulary seeding (`T4.4-03`, F2.1 keyterms), notification priming (D-043/D-044) + app-lock explanation (D-045); E2E for these steps (AC 9) | M | T4.7-10, T5.6-02, T4.4-03 | M1 |
| T4.7-13 | First-run tests: Playwright ar/en (full path, skip-all, resume after reload), Maestro Android and iOS (permission allow/deny, kill mid-flow → resume, ≤ 2 min median over 5 runs) (AC 6) | M | T4.7-11 | M1 |
| T4.7-14 | Today composition registry `registerTodayCard` (contract moved from 04 verbatim): zones, priority bands, daypart rules, above-the-fold limit, per-day and permanent dismissal (undoable, `shell_prefs.today_dismissals`), workspace filter incl. "كل الشركات" | M | T4.7-01 | M1 |
| T4.7-15 | Keyboard shortcut registry `core/shell/shortcuts` (`registerShortcut`), input-focus guard, CI conflict test, `?` shortcuts sheet (ar/en), `g`-navigation; adopt existing shortcuts (F1.1, F4.1, F4.2, F4.5, F3.4) (AC 10) | S | T4.7-01 | M1 |
| T4.7-17 | Guided voice interview (D-064): release flag tied to the M1 filing-quality gate + `extract.items` eval threshold, one-time "كمّل الإعداد" entry + Settings entry, agent-driven question script (businesses, projects, people, routines, work hours), answers → one previewed undoable action group, people via the D-050 card; ar/en; AC 13 | M | T4.7-10, T3.1-10, T4.4-04 | M2 |
| T4.7-16 | Docs: help "Getting around Dawwen" / "التنقل في دوّن" (ar/en: tabs, Inbox segments, record button, shortcuts, first run); developer note on the route, segment, Today-card, setup-step and shortcut registries | S | T4.7-07, T4.7-15 | M1 |

---

## Proposed open questions (for 00-decisions.md → Open; not resolved here)

Decided and removed from this table: O-E4-01 and O-E4-03 → D-068; O-E4-02 → D-051; O-E4-04 → D-063.

| ID (provisional) | Question | Options | Recommendation | Blocks |
|---|---|---|---|---|
| O-E4-05 | D-068 says external calendars are "read for conflicts" and plan blocks go only to a separate "Dawwen" calendar. May Dawwen-created events and meetings (e.g. "حط اجتماع مع المورد الحد 12", meetings with attendees) be written into the owner's *other* calendars, and may Dawwen edit/move events that live there? | (a) Yes, opt-in per calendar (`read_write`), every attendee-notifying write confirmed per D-033 (the pre-D-068 spec); (b) No: all Dawwen writes go to the "Dawwen" calendar, events in other calendars are read-only in Dawwen (current interim behavior); (c) Dawwen events go to the "Dawwen" calendar, but meetings with attendees may be created in one chosen calendar with confirmation, and existing events stay read-only | (b) for M3 — it matches the literal reading of D-068, needs the narrowest OAuth scopes (helps the Google verification of D-068) and avoids notifying third parties; revisit (c) if the owner wants invites sent from his main calendar | T4.6-10 follow-up writes, T4.6-09 direction option, T4.6-13 `calendar.update_event`/`delete_event` on non-Dawwen calendars, F4.5 postpone of linked events |
