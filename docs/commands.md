# Commands

Every change of data is a command in `packages/core`: from a screen, the assistant, the pipeline or an integration.
The same code runs on the device, for an instant and offline change, and again on the server, which decides
([02-architecture](plan/02-architecture.md) §3.4).

## Add a command

```ts
export const renameTag = defineCommand({
  name: 'tags.rename',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: z.uuid(), name: z.string().min(1) }),
  touches: { tags: ['name'] },
  run: async ({ update }, { id, name }) => {
    await update('tags', id, { name });
  },
});
```

1. Add it to `COMMANDS` in `commands/registry.ts`.
2. If somebody needs it offline, set `clientCallable` and add it to `commands/offline-inventory.ts` with its task. If
   not, leave it online-only. `pnpm check:commands` compares the two lists and the plan.
3. Test it, and test what it refuses. A refusal of the current state has its own code, such as `E_STATUS_TRANSITION`
   when the status machine of items (`packages/core/src/items/status-machine.ts`) does not allow a step.

Rules for `run`:

- Write only through `insert` and `update`, and only columns in `touches`. `update` skips values that stay the same.
- Every id of a new row comes from `args`. An id made inside `run` would differ between the device and the server.
- Use the `now` of the context, never the clock.
- Read a row with `lock` when the decision depends on it, so that it cannot change in between.
- Use `instantSchema` for a moment in `args`. The server refuses to store any other form.
- Refuse with a `CommandError`. It names fields, never values: errors reach the logs.
- A command that creates a row in a table that merges with `upsert_remap` (registry.ts, such as `workspaces`) creates only
  that row. When the name exists already, the server keeps its row, rolls the command back and answers with `id_remap`;
  anything else the command did would be lost. Such a table also needs its entry in `NATURAL_KEYS` of `packages/db`.
- A natural key on a name compares it after `normalizeArabic` of core, so "المطعّم" meets "المطعم". The server keeps the
  folded value in a server-only `*_norm` column (`NORMALIZED_COLUMNS`) that its Repo writes; a command never declares it.
- A person's name compares after `normalizePersonName` of core instead: the same fold, titles stripped ("أستاذ"، "د."،
  "Eng."), the kunya kept ("أبو علي", which `kunyaOf` returns for its own alias), Franco digits as letters and Latin
  spellings joined ("Mohammed" meets "Muhammad"). The display keeps what the user typed.
- A person *mentioned* in a capture ("يا أستاذ حسن"، "الواد حسن بتاع المخزن"، "ya 3am Sayed") goes through
  `normalizeMention` of core (F2.6 Behavior 3): `key` is `normalizePersonName` of the name part, so it looks up
  `alias_norm` directly; `bareKey` drops a leading article («السيد» → «سيد», "el Sayed" → "sayed"); `titles`,
  `vocative` and `qualifier` ("المخزن") are the signals the fold throws away, for the resolver to tell two "حسن" apart.
  The titles of both live in `core/src/text/titles.ts`: its `forms` are part of `alias_norm` (changing one needs a
  backfill), its `mentionForms` only of mentions.
- A phone the user typed goes through `normalizePhone` of core (region EG by default) before it reaches `phone_e164`;
  `{ ok: false }` means the person is saved without it and the number goes to `notes` with a warning (F4.4).
  `phoneFields(typed, notes)` of core gives the editor both fields and the flag for the warning.
- Lower-case every uuid of the arguments before it becomes part of a deterministic id: the id hashes the text, and a
  device keeps ids as text. The person commands (`packages/core/src/people/commands.ts`) take their ids through a
  schema that does it, so `people.linkWorkspace` with "ABC…" and with "abc…" is one link.
- Declare `invert(change)` when the change can be undone: the command and arguments that give back `change.before` (02
  §5.4). The undo engine checks the result like an upload, so name the command and `v` as a device would. The workspace
  commands (`packages/core/src/workspace-commands.ts`) show the usual shapes: an update inverts to an update with the
  old values, archive to unarchive, and a create to whatever hides the row again. The item commands
  (`packages/core/src/items/commands.ts`) invert every status change to `items.setStatus` with the old status and
  `completed_at`, so one undo of a reopen brings back the first moment of completion. A command that also locks a field
  (§3.4 rule 6) writes the lock first: the undo runs backwards, so the old value comes back under the lock, and only
  then does `items.unlockField` take the lock away.
- A link of a link table (§2.3) has the id `deterministicId(tenant, table, …key)`: adding it inserts the row or clears its
  `deleted_at`, removing it sets `deleted_at`. A change holds only the columns that changed, so the inverse of a link
  change names the link by its id: `tags.apply {link_id}` and `tags.remove {link_id}` (`packages/core/src/tags/commands.ts`),
  next to the `{item_id, tag_id}` that screens send. `tags.merge` and `tags.delete` change the links first and the tag
  last, so that the undo brings the tag back before it puts its links back, all in one action group.
- `items.split` and `items.merge` (`packages/core/src/items/split-merge.ts`, F2.5) are one command each, so one undo
  reverts the whole action (F2.5-AC5). A split changes the text of the item, makes the new item (its id from the device)
  and copies its tags and its people in their roles; a merge copies the tags that fit and the people, deletes the merged
  items softly and appends their title and body to the body of the item that stays (`mergedBody`). Their changes invert
  to `items.update` (the old title and body), `items.delete` (the new item), `items.restore` (a merged item),
  `tags.remove`/`tags.apply` and `people.removeItemLinks`. The undo gives the text back, but not `tainted_fields`: a
  field that held text from outside stays tainted (§9.3 rule 2a).
- Subtasks (`packages/core/src/items/subtasks.ts`, F4.2 Behavior 6) hang under a task or a follow-up through
  `items.parent_item_id`, at most `ITEM_DEPTH_MAX` (3) levels under their top item. `items.createSubtask` makes a task
  in the workspace and the project of its parent (taken once: a later move of the parent does not move it) and inverts
  to `items.delete`; `items.setParent {id, parent_item_id | null}` moves an item and inverts to a move back. Both refuse
  with `E_ITEM_PARENT` and a second field that says why: `depth`, `cycle` (under itself or one of its subtasks),
  `type` (a parent without a status) or `workspace_id` (a move to a parent of another workspace). The depth counts
  deleted subtasks too, because a restore brings them back where they were. A link across workspaces can exist all the
  same: when a parent leaves a project (`project.removeItems`) and `project.move` then takes the project to another
  workspace, its subtasks go along and keep their parent. The undo of `items.setParent` sends `restore: true`, which
  puts back the old link without the workspace rule; only a new link by the owner is refused. "Complete the rest"
  follows the links, so it completes such a subtask too. `items.complete {id, subtasks: true}` is
  the "yes" of "أخلّص الباقي؟": it completes the open subtasks at every depth before the item, in one action group.
  The screens ask with `promptBeforeComplete` and `promptAfterComplete`, and show `subtaskProgress` and
  `projectProgress` (done / (total − cancelled); a subtask counts under its parent, not its project), all pure
  functions of the rows they read; `@dawwen/i18n` words them (`completionPromptText`, `progressText`).
- `items.create` (`packages/core/src/items/create.ts`, F1.3 "Plain-note mode") makes a note offline, with the id from
  the device, the workspace of the pill and what was typed as inline tokens: `priority`, `tag_ids` and `person_ids`
  (each person `mentioned`). It writes an `item_field_locks` row for each of `priority`, `tags` and `people` that it
  sets (§3.4 rule 6). A tag or a person that is gone, or a tag of another workspace, is dropped and the note kept. New
  `#tags` are made first with `tags.create`, so the server can remap one that another device made with the same name
  (rule 11) before the note names it. Its undo is `items.delete` of the note; its links and locks go with it (`null`).
  With `external: true` ("ده كلام حد تاني" in plain mode) the note stays the owner's (`provenance='user'`), and the
  server's effect sets `tainted_fields` to `{title, body}` (§9.3 rule 2a), so search, embeddings and the context pack
  treat its text as untrusted. Effects get the command's arguments for such flags (`EffectContext.args`).
  Only `type: 'note'` for now; the other types come with the screens that make them. The quick-capture sheet plans
  its commands with `quickCaptureSave` (`packages/core/src/capture/save.ts`): one `capture.create` in AI mode (an
  `external` part with "ده كلام حد تاني"), or the `tags.create`s and the `items.create` of a plain note.
- Lock rows in one order: the user's settings, then tags and people, then projects, then items, then workspaces (`people.merge`, `people.linkWorkspace`, `items.restore`; `items.create` and the project commands take their workspace first, a known conflict, see `people.merge` below), then links, and several rows of one table in the
  order of their ids. Split and merge lock the tags and people of the links of their items before the items; when they
  read the links again, they lock only ids above the highest one they hold, and leave out a link to a lower one.
  `tags.merge` locks its two tags by id, then each item before its link; `tags.apply` locks its tag before its item;
  `project.move` locks the project, then its items in id order before it reads their links. So two commands cannot each
  hold the row the other waits for (40P01), and a tag never lands on an item after a move has read its links. An insert locks the rows its foreign keys point at (a share lock), so lock
  them first: a split locks the project of its item, then the item and its parent in the order of their ids, reading
  the project and the parent once without a lock. If they changed by the time it holds the item, it refuses with
  `E_NOT_FOUND` rather than lock a project after an item; an item that left both goes on.
  A command that puts an item under a parent locks the parent and all its ancestors with the item, in the order of
  their ids (`items.createSubtask` locks the parent's project before them). So two moves that together would make a
  cycle or nest too deep, or a move and a new subtask in the moved tree, always hold a row in common and run one after
  the other. The ancestors are read once without a lock; a chain that reaches a row it does not hold by then is
  refused with `E_NOT_FOUND`. `items.complete {subtasks: true}` locks the item and its subtasks in id order, reading the
  tree again until it holds all of it; a subtask of a lower id that arrived meanwhile is refused the same way.
- Ids that end up in a deterministic id go through `idSchema` (`packages/core/src/ids.ts`), which writes them in lower
  case: the id hashes their text.
- A command that changes several rows declares an inverse for each change, and the undo engine runs them backwards. Write
  the rows in the order that makes this work: `project.delete` takes the items out of the project before it deletes it,
  so that the undo restores the project before it puts them back. Return `null` for a change that the inverse of another
  change of the same group already undoes: `project.move` moves a project to another workspace with all its items (F4.2-AC3), and
  only the project's change inverts, to a move back that takes the items with it. An item alone may not leave its
  project's workspace. The move also takes the tags of the old workspace off the items (a workspace tag sits only on
  items of its workspace), before the project changes, so that the undo moves everything back first and then puts the
  tags back with `tags.apply {link_id}`. That inverse changes nothing when the tag was deleted since or does not fit
  the item's workspace any more, so the rest of the undo still goes through. It locks the tag and the item before
  it reads them, so a concurrent delete, merge or move is waited for, not read past. Likewise the undo of
  `project.removeItems` is `project.restore {only_items: true}`, which puts the items back and leaves a project that
  was deleted since deleted.
- `items.postpone` (`packages/core/src/items/postpone.ts`, T5.3-01) is the one postpone of the F4.5 swipe, picker and
  `z`, of close-the-day and of the agent. The device resolves the day: `postponeTarget(ctx, dayOff?)` of core (the next
  workday after the user-day, D-037, D-097; `dayOff` is the days-off resolver of T7.2-02) or a day of the picker, and
  sends it as `to_date` with the `zone` of the item and the `from_date` it saw. The command moves `scheduled_for`, else
  the due date (`exact` keeps its clock time, other precisions become the day), an event's start and end, or gives a
  dayless item a day. It inserts one `item_postponements` row (id `postponement_id`) only when `isPostponement()` of
  `core/planning/postponement.ts` says a commitment moved later: a locked `scheduled_for`, or a due date pushed later.
  Two devices that postpone from the same day make two rows. It never writes `postponed_count`: `runCommand` of
  `@dawwen/db` recounts it, and a device counts its live rows. The undo is `items.setDates` (the old days, without a
  lock) and `items.removePostponement` (the set-once `deleted_at`, which has no undo of its own). When the due moves,
  both `items.postpone` and `items.setDates` run `recomputeReminders`, so the item's relative reminders move with it and
  move back on undo (their own changes undo to `null`); a reminder that had fired and was re-armed comes back scheduled.
- `people.delete` takes the person off their items (`item_people`) before it deletes them; the undo brings the person
  back with `people.restore` and then each link with `people.relinkItem {link_id}`, whose own undo is
  `people.removeItemLinks`. The links of businesses (`person_workspaces`) stay with a deleted person. `people.linkWorkspace`
  and `people.unlinkWorkspace` take the pair or `{link_id}`, and an optional `role_title`, so that the undo of either
  gives back the link and its role together.
- `people.merge {into, ids, patch?}` (`packages/core/src/people/merge.ts`, F4.4 Behavior 6) runs offline and is one
  action group. It moves the live links of items of `ids` to `into` (an item that has both keeps one link per role: the
  one of `into`, made live again), then their links of businesses (the role of `into`, or the role of the other one
  when `into` has none), deletes `ids` softly and writes `patch`, the fields that the owner chose, on `into` last. It
  locks the people in the order of their ids, then each item before its links, then the businesses before their links.
  Known conflict: `items.create` locks its workspace before its people (as `people.linkWorkspace` locks them the other
  way), so a create that names a person of a merge, in a business that the merge links, can deadlock with it (40P01,
  one fails and is retried).
  What only the server holds is its fix-up (`packages/db/src/commands/person-merge.ts`, called by `runCommand` before
  and after `deriveAliases`): the aliases of `ids` that route go to `into` (one of the same spelling is strengthened
  instead), the names of `into` keep routing even when `patch` renames it, and `into` gets the latest
  `last_interaction_at`. The aliases before, whole rows, go to the server-only `person_merges`. The undo is
  `people.unmerge {id}` for each person that went, whose fix-up gives every alias row back with its id (also one the
  retention purged meanwhile) and removes the rows the merge made; the redo is `people.remerge {id}`, whose fix-up
  merges the aliases again. A later server-only table that names a person (`whatsapp_messages`) is re-pointed in that
  fix-up and kept in its record; a synced one (`delegations`, `meeting_people`) in the command. The facts of
  `memory_facts` (written by the server only) about the people that go move to `into` in the fix-up, whatever their
  status or sensitivity, and go back by id with the undo. The merge and its undo send no `people.interaction`: moving
  a link is no interaction, and a link the merge makes for `into` keeps the moment the other person was put on the
  item, so a later interaction job never takes the merge for one. Chained merges (A into B, then B into C) undo newest
  first: while a later merge that took in one of the same people is not undone, `people.unmerge` refuses with
  `E_PERSON_MERGED`, and nothing of that undo is written. A deleted person learns no alias (`learnAlias`), and `person.erase` purges the records of
  the merges a person took part in (`erasePersonMemory`, counted in its preview). `PERSON_REFERENCES` of `person-merge.ts` and its test make a
  new table that names a person say how a merge re-points it.
- The reminder commands (`packages/core/src/reminders/commands.ts`, F4.3 Behaviors 4 and 7) are `reminder.create`,
  `reminder.update {id, patch}`, `reminder.snooze {id, until}` and `reminder.cancel {id}`, with `reminder.unsnooze` and
  `reminder.restore` as the undo of a snooze and of a cancel. The undo of a snooze or an edit of a fired reminder sends
  `undo_fired: true`, so the reminder is fired again instead of waiting with a time that has passed. Their arguments name the columns of the rule (`rule`,
  `offset_min`, `anchor`, `fire_at`) and never `status`: only the server fires, and the commands set the status from
  their own logic. They evaluate `fire_at` with the pure `evaluateReminder` of `reminders/rules.ts` in the owner's zone
  (`reminderClockOf` reads `user_settings`): `absolute` at `fire_at`, `relative_to_due` `offset_min` before `due_at` (or
  before `brief_time` on the due day of a day-precision item), `prayer_anchor` at the adhan of that day ± the offset.
  `relative_to_due` on an item without a due is `E_REMINDER_NO_DUE`. A snooze keeps `fire_at` (the rule's time) and
  fires at `snoozed_until` (`effectiveFireAt`); the device computes `until` with `snoozeUntil` when the button is
  pressed. A command that changes an item's due declares `RECOMPUTE_TOUCHES` and calls `recomputeReminders(context,
  {item_id})` after it changed the item; `settings.update` does it for the waiting reminders of the rules that
  `rulesMovedBy` names: all of them for a new zone, `prayer_anchor` for a new place or prayer method, `relative_to_due`
  for a new `brief_time`. Filing (T2.3-06) turns the F2.3 reminder flag into `reminder.create` arguments with
  `reminderFromIntent` (`reminders/intent.ts`).
- The recurrence commands (`packages/core/src/items/recurrence.ts`, F4.3 Behavior 3, T4.3-04) all run offline.
  `items.setRecurrence {id, rrule}` gives a task, follow-up or event its RRULE (stored canonical; the picker writes
  presets with `presetRule` of `core/time/recurrence.ts`), evaluated in the owner's zone from its due or start; a new
  task series makes its first occurrence at once. `occurrences.override {series_id, original_start, patch}` skips
  (`cancelled`), moves (`new_start_at`/`new_end_at`) or edits (`fields`) one occurrence that has no row of its own;
  `occurrences.updateOverride {id, patch}` changes or removes (`removed`) an override and is its undo.
  `occurrences.materialize {series_id, original_start}` makes an occurrence's own `items` row, id
  `deterministicId(tenant, 'items', series_id, original_start)`, so two offline devices make one row; a task series
  keeps at most one open occurrence. `items.splitSeries {series_id, from, new_series_id, patch}` is «دي والجاية»: the
  series ends the day before (`UNTIL`), a new series starts at `from` with the patch and takes the later overrides and
  occurrences (open ones take the patch too); its undo is `items.joinSeries {id, fields}` on the new series, then
  `items.setRecurrence` on the earlier one: everything in the new series (what the split moved and what came later,
  such as the occurrence a completion made there) goes back to the earlier series, and the new series is deleted;
  `occurrences.reassign {id, series_id, patch?}` moves one occurrence (the redo of a join). The join is refused
  (`split_later`) while a later split of the new series is live, whose undo goes first, and it runs before the rest of
  the undo, so a refused undo changes nothing. The occurrence the split made (or brought back from a delete) is
  deleted again first, by `items.joinSeries {made}`, and an open occurrence gets the earlier series' value back only
  for a field that still has the new series' value at the split (`fields`). `items.restore` refuses a series of a split
  lineage while it and the nearest live series before or after it would repeat the same days (`split_overlap`). The new series names the earlier
  one in `split_from_id`, and the series split from one another keep one open task occurrence between them:
  completing the last one of the earlier series makes the first of the new one. Closing an occurrence of a task series with `items.complete` or
  `items.setStatus` makes the next one in the same action group (by the rule from the owner's day, or from the
  completion for `X-DAWWEN-FROM=COMPLETION`, the day the device issued the command), and their undo deletes it again.
  What a series or an occurrence does not allow is `E_RECURRENCE` with the reason as its field
  (`commands/errors.ts`).
- `notification.read {ids}` and `notification.dismiss {id}` (`packages/core/src/notifications/commands.ts`, F4.3
  Behavior 8) change only `read_at` and `status` of the session user's own notifications; another user's is
  `E_NOT_FOUND`, also in the same tenant. Read keeps the first moment, a dismissed one stays dismissed and counts as
  read. "Mark all read" sends every unread id, at most `NOTIFICATIONS_READ_MAX` per command. Neither has an undo.
- `memory.accept {id}`, `memory.reject {id}`, `memory.edit {id, fact}`, `memory.unmarkSensitive {id}` and
  `memory.forget {id}` (`packages/core/src/memory/commands.ts`, F3.6, F4.4 Behavior 5) are the owner's decisions on
  facts about people. They are online-only: only the server writes `memory_facts`, and devices hold a down-only
  projection of the normal facts. Accept and reject decide a `suggested` fact once (`E_STATUS_TRANSITION` the other
  way). A suggestion whose text names health, religion or politics is never accepted: `E_INVALID_ARGS` with the fields
  `fact`, `sensitive` (D-052). The check is `isSensitiveFactText()` of `packages/core/src/memory/sensitivity.ts`, the
  same filter (`suggestableFacts()`) that the F3.6 writer applies before insert and the person page applies before
  showing a suggestion: whole words in their common forms (Arabic prefixes, pronoun and plural endings, English
  endings, folded Franco spellings), failing closed.
  Edit changes an `accepted` fact and clears `ai_use_allowed`. The owner's typing is the confirmed act of D-090: a
  normal fact whose new text names a sensitive category is auto-marked (F3.6 Behavior 4a). Because a sensitive fact
  must be the owner's (`memory_facts_sensitivity_check`) and only the Repo writes `created_by`, the edit forgets the
  old row and inserts the text as a `sensitive`, `accepted` fact with the id `markedFactId(tenant, id)`, stamped with
  the caller. `memory.unmarkSensitive` is the owner's "not sensitive": the fact becomes `normal`, syncs and may be used
  by the AI. Forget sets `deleted_at` on any fact; the row is a tombstone that the nightly purge deletes 30 days later
  (registry `retention: 'tombstone'`, §9.4.1). Another user's fact is `E_NOT_FOUND`. None has an undo.
- `brief.markPlayed {id, listened_ms}` (`packages/core/src/briefs/commands.ts`, F5.2 Behavior 6) is the only write of a
  device to `briefs`, offline because the audio is prefetched and often heard without a network. It keeps the earliest
  `played_at` (the `issuedAt` of the device that played it) and the furthest `listened_ms` (at most
  `BRIEF_LISTENED_MAX`, an hour), so two devices that play the same brief agree in whatever order their uploads arrive.
  Another user's brief is `E_NOT_FOUND`, also in the same tenant. It has no undo.
- The timer commands (`packages/core/src/focus/commands.ts`, F5.7 focus sessions and F6.5 timers, T5.7-02) all run
  offline: `timer.start {id, mode, item_id | workspace_id, minutes | null, next_step?}`, `timer.pause {id}`,
  `timer.resume {id}`, `timer.stop {id, outcome: done | partial, note?}`, `timer.continue {id, new_id}` (move the
  session to this device, «أكمله هنا؟»), `timer.extend {id, minutes}` («كمّل 15 دقيقة»), `timer.setNextStep {id,
  next_step}` and `timer.expire {id}` (the app sends it when it opens with a session running). Their moments are the
  command's `issuedAt`, never an argument, and the session's device is `CommandContext.deviceId`, from the device's
  credential on the server; a run with no device is `E_INVALID_ARGS device_id`, so a server-side caller (agent tools)
  passes `RunOptions.deviceId`. The pure state machine and clock are `focus/machine.ts`: a second pause or resume
  changes nothing, an ended session refuses every step (`E_STATUS_TRANSITION`), a pause, resume or move dated more than
  2 minutes (`FOCUS_STALE_MS`, the skew of two clocks) before the session's last transition is stale and changes
  nothing, and within it, like a stop or an edit, happens at that transition. A stop is never dropped. Every pause and the end insert the active stretch before it as a `time_entries` row (`source` `focus`, or
  `manual` for a timer), with the id `deterministicId(tenant, 'time_entries', session, stretch start)`; `paused_at`
  holds the running pause and a resume adds it to `paused_ms`. `timer.start` ends the open session at its start in the
  same action group; when the open one started after the new one was issued (two devices offline), the new one is
  logged up to that start and ends there instead. A new session never starts before the latest `ended_at` among the
  owner's sessions, so logged time never overlaps, and a span left empty logs nothing. A step that finds its session
  forgotten (more than 2 h past the later of its planned end and the last interaction, or open-ended across the
  `day_rollover` of the last interaction's day) only ends it as `abandoned`, at that moment, logged with confidence
  0.5. A `timer.stop` after that grace still ends it with the given outcome and note, at that same moment, with
  confidence 0.5; whether a step is overdue is judged at its `issuedAt`.
  Ending another device's session, an auto-end, a moved start and a stale step call `context.reconcile()`, so the
  server answers `reconciled` (§3.4 rule 4). `timer.stop` appends its note to the item's body (or keeps it on the entry
  of a timer on a workspace) and does not complete the item: the end dialog sends `items.complete` with it. None has an
  undo.
- This works because the undo engine undoes a whole action group, never a single change of it: a `null` inverse relies
  on another change of the same group. `actions.undo {entity_ids}` (§3.4 rule 13) restricts a group to the rows of some
  entities only for groups whose changes each have their own inverse, such as the items filed from one capture.
- The name and the arguments are a public interface, because an old app can upload a command weeks later. Add optional
  arguments only; anything else needs a new `v` and a step in `upcast` that turns the old arguments into the new ones.
  Keep the step for the last 3 store releases and at least 90 days.

### Change a command that devices run

Run `pnpm command-schemas`. It writes what apps may upload to `packages/core/client-commands.json`. CI compares that file
with `main`, and fails when the command refuses something that it accepted before. Then:

1. Give the command the next `v`, also in `offline-inventory.ts`, and a step in `upcast` from the old version.
2. Add an example of the old version to `commands/old-uploads.ts`.

CI sees only what JSON Schema can say. It does not see a change of `refine()`, `custom()`, `coerce`, `catch()`, `stringbool()`
or of what follows a `transform()`. When one of these refuses more than before, give the command a new `v` too. To remove a command or an old version when no
supported app sends it any more, use the label `contract` ([Development setup](dev-setup.md), "Remove something from the
schema").

### What released apps upload

`packages/sync/fixtures/old-clients/` holds one recorded set per release: the commands that its apps can upload, made
from the accepted runs of `COMMAND_RUNS` and the examples of `OLD_UPLOADS`, for every `clientCallable` command. The
test `old-clients` of `packages/sync` uploads each set, in order, to `applyUpload` on a fresh tenant and fails unless
every command is applied (02-architecture §3.4 rule 15, F0.7 AC 18). It runs with the integration tests of CI and in
`nightly.yml`. When it fails, the change refuses what installed apps queued offline: give the command a new `v` with an
`upcast` (above) instead.

`baseline.json` was recorded before the first release. At every release tag (`vX.Y.Z`, `mobile-vX.Y.Z`,
`desktop-vX.Y.Z`), record the set of the tag and commit it on `main`:

```sh
git worktree add ../dawwen-release v1.2.0 && cd ../dawwen-release
pnpm install --frozen-lockfile
pnpm command-fixtures record --release v1.2.0 --build ios-42   # the build number of the release
cp packages/sync/fixtures/old-clients/v1.2.0.json ../dawwen/packages/sync/fixtures/old-clients/
```

The recorder refuses a checkout with changes and an existing set, because a set is what the released apps do and never
changes afterwards. Delete a set, with the label `contract`, only when no supported app of that release is left (the
last 3 store releases and at least 90 days); delete `baseline.json` with the first release's set.

## Add a setting

Describe it in `settings/groups.ts` of `packages/core`: its schema, its default, and who may change it. There is no
migration. `settings.update` then accepts it. Use `guarded` for a setting that needs a fresh sign-in; a separate
online-only command changes it.

Read settings with `readSettings(group, row[group])`, never from the column: the column holds only what the user
changed. `null` in a change means "back to the default", so a setting that can be off needs its own value for that.

## Hide an unfinished feature

Add a name to `flags.ts` of `packages/core`, and show the feature only when `readFlags(row.feature_flags)[name]` is true.
It is off for everybody until the online command `settings.setFlag` turns it on. Remove the name at the latest one
milestone after the feature is done.

## Run a command

- **Device:** `issueCommand()` changes the local data, queues the command for upload and keeps the old values for undo.
  All of it belongs in one local transaction.
- **Server:** `runCommand(tx, command, args, { session, origin, … })` of `@dawwen/db`, inside
  `withTenant(session, …)`. It writes one row in `action_groups` and one in `action_log` for each change, in the same
  transaction. `origin` says who did it; take it from the session or the job, never from the request.
  It also writes the rows that follow from a change and that no device writes: the aliases of a name
  (`entity_aliases`, `deriveAliases()`). A new row or a changed name of a table in `ALIASED_TABLES` of core gets its
  names as aliases, with their script (`detectScript()`: `arab`, `latn` or `franco`), and a replaced name keeps working
  for 90 days (`expires_at`). They are no change of the command, so its undo derives them again. A row inserted outside
  a command, such as the Personal workspace of sign-up, calls `writeAliases(tx, table, row, NEW_ROW, …)`.
  A person's `display_name` and `name_alt` are aliases too, and so is the kunya in each (`kunyaOf`); `alias_norm` of a
  person is `normalizePersonName` of the alias (`aliasNormOf`), of anything else `normalizeArabic`. A deleted row's
  aliases without an end end at the moment of the delete, so routing stops finding it, and its restore makes those same
  aliases route again; an old name keeps its own 90 days through both. The other names of a person go through `people.addAlias {id, alias, workspace_id?}` and
  `people.removeAlias {id, alias}`: online-only, because only the server writes `entity_aliases`. Adding a spelling
  that has an end, such as an old name, makes it stay, and adding a generated variant makes it the owner's
  (`source='user'`, weight 1). A removed alias ends now; a name of the person cannot be removed (rename the person
  instead).
  Each name also gets its **variants** (E2 F2.6 Behavior 5, `aliasVariants()` of core, table and nicknames in
  `core/src/lexicon/names.ts`): the name in the other scripts («حسن» → "Hassan", "7assan"; "Hassan" → «حسن»; weight
  0.8), without its article («السيد» → «سيد»; a one-word place or business also with it, «مطعم» → «المطعم»; 0.9), a
  Franco word outside the table spelled by the digit-letter map (0.5), and a person's nicknames by the first name
  ("محمد" → "حمادة"; 0.3, or 0.1 when several names share the nickname). They are rows with `source='pipeline'`,
  `provenance='owner'`; they never replace a name or a row of the owner, and the variants of a replaced name get its
  90 days. A variant the owner removes (`people.removeAlias`) also gets weight 0 (`REMOVED_VARIANT_WEIGHT`): the
  retention keeps such rows while the entity exists (`retention.keep` in the registry), so a rename does not generate
  them again. The undo of making a variant the owner's, or of removing one, gives back its source, weight and
  provenance (`people.addAlias {alias_id, expires_at, restore}`). Existing entities get variants at their next
  rename: there is no backfill. Projects are in `ALIASED_TABLES` too: their aliases carry the project's
  workspace and follow a `project.move`. Devices receive the aliases of weight ≥ 0.2 (`SYNCED_ALIAS_MIN_WEIGHT`).
  Aliases that the pipeline learns from a capture go through `learnAlias(tx, {…, provenance}, …)`, with
  `aliasProvenanceOf(capture.provenance)`: one learned from someone else's text is `external` and is no keyterm,
  context-pack entry or routing signal (`isTrustedAlias()` in code, `trustedAlias()` in SQL) until the owner confirms
  it with `alias.confirm {alias_id}` (online-only; its undo is `{alias_id, confirmed: false}`, whose undo confirms
  again).
  that has an end, such as an old name, makes it stay. A removed alias ends now; a name of the person cannot be removed
  (rename the person instead).
- **Effects of the server.** Some commands change state that no device writes (02-architecture §3.4 rule 12): an intent
  such as `capture.reportAudioMissing`, or `capture.create`, after which a typed capture is `upload_state='stored'`
  and goes to the pipeline. The command itself writes only what a device knows; `runCommand` then runs the command's
  effect (`packages/db/src/commands/effects.ts`, by name) in the same transaction, after the changes and before the
  history. An effect writes server-owned columns, notifications and jobs; it is no change of the command, so its undo
  does not see it, and a device gets the result through the sync. A job goes through `jobs` of `RunOptions`
  (`createJobSender()` of `@dawwen/db`): pg-boss inserts its row in the command's transaction, so a rollback leaves no
  job and a job never names a row that did not commit. Each job has a `singletonKey` (the capture's id for
  `capture.process`) on a `stately` queue, so a retry with a new command id sends nothing new. A command whose effect
  sends a job fails without `jobs`; `applyUpload()` requires it, and the API passes its sender (`AppOptions.jobs`).
  A device never writes `upload_state` (F1.2-AC7): `capture.create` declares only the device's columns.
- **Several commands as one undo step:** `runCommands(tx, [{ command, args }, …], options)` of `@dawwen/db` runs them
  in order and writes one `action_groups` row for all their changes, numbered in one `action_log` sequence; a run that
  changes nothing writes no group. `runCommand` is the case of one command.
- **The agent** runs commands only through its tools and `executeToolCall()` of `@dawwen/agent-tools` (E3 F3.2
  Behavior 3). It takes the model's call (wire name and arguments) and the server's state of the turn (session,
  channel, taint, the allow-list of the step, the conversation's workspace) and, in one `withTenant` transaction:
  refuses an unknown or unlisted tool, arguments that do not fit its zod schema, and an `external` action in a
  background run or in a tainted turn that the owner's own message did not ask for; holds `bulk`, `external` and
  tainted writes for the owner (`awaiting_confirmation`); refuses a write past 50 in the turn or 200 in 24 hours;
  runs the commands in a savepoint with `source='agent'` and `source_ref {tool_call_id, turn_id, conversation_id,
  tool_name, args_hash}`, and rolls them back to ask the owner when they write a field the owner locked
  (`item_field_locks`) or another workspace than the conversation's. A call held before running still runs in a
  savepoint that is always rolled back, so its card lists those locked fields and workspaces too. A call the owner
  approved (`turn.approval`, with what its card showed) runs past the caps, but is held again when its run writes a
  locked field or a workspace the card did not show. The call's id is a UUIDv5 of its key `sha256(conversation_id,
  message_id, tool_call_index)`: a call that ran already returns the projection of its group's changes and runs
  nothing, and the same key with another tool or other arguments is refused (`idempotency_conflict`). Agent writes of
  one user are serialized by an advisory lock; the owner's own commands do not take it. **Limit** until
  `agent_tool_calls` stores each call and its result (T3.1-17, T3.2-17): only a call that changed something leaves a
  trace, so a retried call that changed nothing, failed or was held runs again on the current state.
- **Uploads** go through `applyUpload()` of `@dawwen/sync/server` (`POST /v1/sync/upload`, see [API](api.md#sync-upload),
  and [Sync](sync.md) for the whole way and its rules). It
  runs the batch in one transaction and each command in a savepoint, after `resolveUpload()`, which returns the command and
  its arguments in the current version and refuses unknown commands, commands of the server and columns that devices may
  not set. The outcome of each command is a row of `sync_commands`, so a repeated upload gets the same answer.
- **An app that is too old** is refused by `ClientBuildGuard` of `apps/api` before any command runs. The app sends its
  build in the header `X-Dawwen-Build`, such as `ios-42`; the limits are `MIN_CLIENT_BUILD_*`.
- **Refused because app and server do not fit together** (`isKeptRejection(code, rootCode)`): the device keeps the command with
  `keepRejected()` and sends it again with `replayRejected()` after the next update.

A failed command must be rolled back by its caller: with the transaction, or with a savepoint in a batch.

Values are JSON on every platform. A moment is text such as `2026-12-19T10:00:00.000Z`, and a day is `2026-12-19`.
