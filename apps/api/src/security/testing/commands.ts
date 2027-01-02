// SPDX-License-Identifier: AGPL-3.0-only
// Every command a device may upload, with the arguments the security fuzz builds its attacks from (T0.5-09, 06-quality
// §2.1). A new `clientCallable` command fails `security/command-fuzz.integration.test.ts` until it has an entry here.
// How to write one: docs/sync.md, "Add a command that runs offline".
import { randomBytes } from 'node:crypto';
import { createIdGenerator, type Json } from '@dawwen/core';
import type { World } from './fuzz.js';

/** A workspace of the attacker's tenant, which the fuzz makes first, for the commands that change one. */
export const ATTACKER_WORKSPACE = '01900000-0000-7000-8000-00000000f151';
/** A task of the attacker in that workspace, and a lock of its title, for the item commands. */
export const ATTACKER_ITEM = '01900000-0000-7000-8000-00000000f152';
export const ATTACKER_LOCK = '01900000-0000-7000-8000-00000000f153';
/** The same rows of the victim, in the victim's workspace. */
export const VICTIM_ITEM = '01900000-0000-7000-8000-00000000f154';
export const VICTIM_LOCK = '01900000-0000-7000-8000-00000000f155';
/** Two tenant-wide tags of the attacker, the second for the merge into the first, and a tag of the victim. */
export const ATTACKER_TAG = '01900000-0000-7000-8000-00000000f156';
export const ATTACKER_MERGED_TAG = '01900000-0000-7000-8000-00000000f157';
export const VICTIM_TAG = '01900000-0000-7000-8000-00000000f158';
/** Two more tasks of the attacker: one that `items.delete` deletes and `items.restore` brings back, one to merge. */
export const ATTACKER_DELETED_ITEM = '01900000-0000-7000-8000-00000000f159';
export const ATTACKER_MERGED_ITEM = '01900000-0000-7000-8000-00000000f15a';
/** A link of the attacker's person on the task to merge, which `items.merge` carries over. */
export const ATTACKER_MERGED_PERSON_LINK = '01900000-0000-7000-8000-00000000f15b';
/** A group of the attacker in that workspace and a project in it, for the project commands; and the victim's. */
export const ATTACKER_GROUP = '01900000-0000-7000-8000-00000000f160';
export const ATTACKER_PROJECT = '01900000-0000-7000-8000-00000000f161';
export const VICTIM_GROUP = '01900000-0000-7000-8000-00000000f162';
export const VICTIM_PROJECT = '01900000-0000-7000-8000-00000000f163';
/** A person of the attacker on the attacker's task, and the victim's person on the victim's task (T4.4-03). */
export const ATTACKER_PERSON = '01900000-0000-7000-8000-00000000f170';
export const ATTACKER_PERSON_LINK = '01900000-0000-7000-8000-00000000f171';
export const VICTIM_PERSON = '01900000-0000-7000-8000-00000000f172';
export const VICTIM_PERSON_LINK = '01900000-0000-7000-8000-00000000f173';
/** A second person of the attacker, on the task with a due date, that `people.merge` merges into the first (T4.4-07). */
export const ATTACKER_MERGED_PERSON = '01900000-0000-7000-8000-00000000f174';
export const ATTACKER_MERGED_PERSON_ITEM_LINK = '01900000-0000-7000-8000-00000000f175';
/** A recording of the attacker whose audio never arrived, and a capture of the victim (T1.2-07). */
export const ATTACKER_CAPTURE = '01900000-0000-7000-8000-00000000f190';
export const VICTIM_CAPTURE = '01900000-0000-7000-8000-00000000f191';
/** A notification of the attacker, and one of the victim (T4.3-09). */
export const ATTACKER_NOTIFICATION = '01900000-0000-7000-8000-00000000f180';
export const VICTIM_NOTIFICATION = '01900000-0000-7000-8000-00000000f181';
/** A brief of the attacker, and one of the victim (T5.2-01). */
export const ATTACKER_BRIEF = '01900000-0000-7000-8000-00000000f1c0';
export const VICTIM_BRIEF = '01900000-0000-7000-8000-00000000f1c1';
/** A reminder on the attacker's task, and one on the victim's (T4.3-03). */
export const ATTACKER_REMINDER = '01900000-0000-7000-8000-00000000f190';
export const VICTIM_REMINDER = '01900000-0000-7000-8000-00000000f191';
/** A postponement of the attacker's task and one of the victim's, for the undo of a postpone (T5.3-01). */
export const ATTACKER_POSTPONEMENT = '01900000-0000-7000-8000-00000000f1a0';
export const VICTIM_POSTPONEMENT = '01900000-0000-7000-8000-00000000f1a1';
/** A task of the attacker with a due date: postponing it from 2027-01-14 always inserts a postponement. */
export const ATTACKER_DUE_ITEM = '01900000-0000-7000-8000-00000000f1a2';
/**
 * Events of the attacker that repeat daily from 2027-01-04 08:00 UTC (T4.3-04): one whose rule `items.setRecurrence`
 * changes and clears, which has no occurrence row; one for the occurrence commands and the split, with an occurrence
 * row on 2027-01-08 and an override on 2027-01-07; and a series split off from another, which `items.joinSeries` joins.
 */
export const ATTACKER_RULE_SERIES = '01900000-0000-7000-8000-00000000f1b0';
export const ATTACKER_SERIES = '01900000-0000-7000-8000-00000000f1b1';
export const ATTACKER_OCCURRENCE = '01900000-0000-7000-8000-00000000f1b2';
export const ATTACKER_OVERRIDE = '01900000-0000-7000-8000-00000000f1b3';
export const ATTACKER_SPLIT_FROM = '01900000-0000-7000-8000-00000000f1b4';
export const ATTACKER_SPLIT = '01900000-0000-7000-8000-00000000f1b5';
/** The same rows of the victim: a series with an occurrence row, an override and a series split off from it. */
export const VICTIM_SERIES = '01900000-0000-7000-8000-00000000f1b6';
export const VICTIM_OCCURRENCE = '01900000-0000-7000-8000-00000000f1b7';
export const VICTIM_OVERRIDE = '01900000-0000-7000-8000-00000000f1b8';
export const VICTIM_SPLIT = '01900000-0000-7000-8000-00000000f1b9';
/**
 * A focus session of the attacker on its task and one of the victim on theirs (T5.7-02). Before each timer command the
 * fuzz makes the attacker's the open one again, and before `timer.start` it leaves none open.
 */
export const ATTACKER_SESSION = '01900000-0000-7000-8000-00000000f1d0';
export const VICTIM_SESSION = '01900000-0000-7000-8000-00000000f1d1';

export interface CommandFixture {
  /** Arguments that the attacker's own device may send, which the server applies. */
  valid: (world: World) => Json;
  /**
   * The same command naming the victim's rows wherever it takes an id. Without ids in its arguments, `noIds` says why
   * the command cannot name a row of anybody, such as one that changes only the session's own row.
   */
  attack?: (world: World) => Json;
  noIds?: string;
  /**
   * Why an id of the victim may be answered differently from an unknown one. Only for an id that names a new row: ids
   * are global primary keys, so a create with an id that exists in another tenant cannot be applied (docs/auth.md).
   */
  oracle?: string;
  /**
   * A refusal of the command's own rules that its arguments meet in the state the fuzz leaves, allowed besides the
   * refusals of any bad argument, and why the fixture cannot avoid it.
   */
  refusals?: { codes: readonly string[]; reason: string };
}

const victimWorkspace = (world: World) => world.victimIds[0] ?? '';
/**
 * UUIDv7, as a device makes them. Not `randomUUID()`: V8 serializes an object with such a string on its slower path,
 * which the deeply nested arguments of the fuzz overflow before they are sent.
 */
const newId = createIdGenerator({ now: Date.now, randomBytes: (size) => randomBytes(size) });

export const COMMAND_FIXTURES: Readonly<Record<string, CommandFixture>> = {
  'settings.update': {
    valid: () => ({ group: 'general', patch: { numerals: 'arab' } }),
    noIds:
      "Changes the settings row of the session's user, which it finds from the session, not from the arguments.",
  },
  'workspace.create': {
    // A new id each time. The same name later meets the first row, which the server reconciles (§3.4 rule 11).
    valid: () => ({ id: newId(), name: 'fuzz workspace', color: 'teal', sort_key: 'a1' }),
    attack: (world) => ({ id: victimWorkspace(world), name: 'fuzz attack', sort_key: 'a1' }),
    oracle:
      'The id names the new row. Ids are global primary keys, so an id that exists in another tenant is refused where an unknown one is applied. Accepted: the ids are random UUIDv7 that a device makes, and nothing of the other row is shown.',
  },
  'workspace.update': {
    valid: () => ({ id: ATTACKER_WORKSPACE, patch: { color: 'teal', name_alt: 'Fuzz' } }),
    attack: (world) => ({ id: victimWorkspace(world), patch: { color: 'red' } }),
  },
  'workspace.archive': {
    valid: () => ({ id: ATTACKER_WORKSPACE }),
    attack: (world) => ({ id: victimWorkspace(world) }),
  },
  'workspace.unarchive': {
    valid: () => ({ id: ATTACKER_WORKSPACE }),
    attack: (world) => ({ id: victimWorkspace(world) }),
  },
  'workspace.reorder': {
    valid: () => ({ id: ATTACKER_WORKSPACE, sort_key: 'a2' }),
    attack: (world) => ({ id: victimWorkspace(world), sort_key: 'a0' }),
  },
  // Every step of these is allowed from every state that the fuzz leaves, or changes nothing (F4.2 Behavior 3).
  'items.setStatus': {
    valid: () => ({ id: ATTACKER_ITEM, status: 'in_progress' }),
    attack: () => ({ id: VICTIM_ITEM, status: 'done' }),
  },
  'items.complete': {
    valid: () => ({ id: ATTACKER_ITEM }),
    attack: () => ({ id: VICTIM_ITEM }),
  },
  'items.reopen': {
    valid: () => ({ id: ATTACKER_ITEM }),
    attack: () => ({ id: VICTIM_ITEM }),
  },
  'items.setPriority': {
    valid: () => ({ id: ATTACKER_ITEM, priority: 2 }),
    attack: () => ({ id: VICTIM_ITEM, priority: 1 }),
  },
  'items.unlockField': {
    valid: () => ({ lock_id: ATTACKER_LOCK }),
    attack: () => ({ lock_id: VICTIM_LOCK }),
  },
  'items.lockField': {
    valid: () => ({ lock_id: ATTACKER_LOCK }),
    attack: () => ({ lock_id: VICTIM_LOCK }),
  },
  'items.postpone': {
    // A new row id each time: the attacker's task has no day, so the postpone gives it one and inserts no row.
    valid: () => ({
      id: ATTACKER_ITEM,
      to_date: '2027-01-17',
      source: 'ui',
      postponement_id: newId(),
      zone: 'Africa/Cairo',
    }),
    // The attacker's own task with a due date, so that the command reaches the insert of the row: every variant
    // with a random postponement id inserts one (the due date was pushed later from the day the device saw).
    attack: () => ({
      id: ATTACKER_DUE_ITEM,
      to_date: '2027-01-17',
      source: 'ui',
      postponement_id: VICTIM_POSTPONEMENT,
      zone: 'Africa/Cairo',
      from_date: '2027-01-14',
    }),
    oracle:
      'postponement_id names the new row of item_postponements. Ids are global primary keys, so the id of a postponement of another tenant is refused (E_CONFLICT_NATURAL_KEY) where an unknown one is applied. Accepted: the ids are random UUIDv7 that a device makes, and nothing of the other row is shown or changed.',
  },
  'items.setDates': {
    valid: () => ({ id: ATTACKER_ITEM, patch: { scheduled_for: '2027-01-14' } }),
    attack: () => ({ id: VICTIM_ITEM, patch: { scheduled_for: '2027-01-14' } }),
  },
  'items.removePostponement': {
    valid: () => ({ id: ATTACKER_POSTPONEMENT }),
    attack: () => ({ id: VICTIM_POSTPONEMENT }),
  },
  'items.update': {
    valid: () => ({ id: ATTACKER_ITEM, patch: { title: 'fuzz task', body: 'fuzz body' } }),
    attack: () => ({ id: VICTIM_ITEM, patch: { title: 'fuzz attack' } }),
  },
  // In the order of the registry: the delete leaves the item deleted, and the restore brings it back.
  'items.delete': {
    valid: () => ({ id: ATTACKER_DELETED_ITEM }),
    attack: () => ({ id: VICTIM_ITEM }),
  },
  'items.restore': {
    valid: () => ({ id: ATTACKER_DELETED_ITEM }),
    attack: () => ({ id: VICTIM_ITEM }),
  },
  'items.create': {
    // A new id each time, as for workspace.create: a note of the quick-capture sheet with its typed fields (T1.3-04).
    valid: () => ({
      id: newId(),
      workspace_id: ATTACKER_WORKSPACE,
      type: 'note',
      title: 'fuzz note',
      priority: 3,
      tag_ids: [ATTACKER_TAG],
      person_ids: [ATTACKER_PERSON],
    }),
    attack: (world) => ({
      id: newId(),
      workspace_id: victimWorkspace(world),
      type: 'note',
      title: 'fuzz attack',
      tag_ids: [VICTIM_TAG],
      person_ids: [VICTIM_PERSON],
    }),
    oracle:
      'The id names the new row, as for workspace.create: an id that exists in another tenant is refused where an unknown one is applied.',
  },
  // In the order of the registry, on events, whose occurrences have no status, so no step waits for an open occurrence
  // to be done (T4.3-04). Each valid step is applied from what the steps before it leave.
  'items.setRecurrence': {
    // A series without occurrence rows: the rule may change, and the null of the fuzz clears it (applied too).
    valid: () => ({ id: ATTACKER_RULE_SERIES, rrule: 'FREQ=WEEKLY' }),
    attack: () => ({ id: VICTIM_SERIES, rrule: 'FREQ=WEEKLY' }),
    refusals: {
      codes: ['E_RECURRENCE'],
      reason:
        "The nil UUID of the fuzz names the attacker's note that a mutation of items.create made before, and a note takes no rule (reason `type`): a refusal of the attacker's own row, not of the victim's.",
    },
  },
  'occurrences.materialize': {
    // The second time, the row exists already: applied, with no change.
    valid: () => ({ series_id: ATTACKER_SERIES, original_start: '2027-01-05T08:00:00.000Z' }),
    attack: () => ({ series_id: VICTIM_SERIES, original_start: '2027-01-05T08:00:00.000Z' }),
  },
  'occurrences.override': {
    // An occurrence without a row of its own: the first time inserts the override, then it is updated.
    valid: () => ({
      series_id: ATTACKER_SERIES,
      original_start: '2027-01-06T08:00:00.000Z',
      patch: { cancelled: true },
    }),
    attack: () => ({
      series_id: VICTIM_SERIES,
      original_start: '2027-01-06T08:00:00.000Z',
      patch: { cancelled: true },
    }),
  },
  'occurrences.updateOverride': {
    valid: () => ({ id: ATTACKER_OVERRIDE, patch: { cancelled: false, removed: false } }),
    attack: () => ({ id: VICTIM_OVERRIDE, patch: { removed: true } }),
  },
  'occurrences.reassign': {
    // Into the series it is in: applied, with only the patch changed.
    valid: () => ({
      id: ATTACKER_OCCURRENCE,
      series_id: ATTACKER_SERIES,
      patch: { title: 'fuzz occurrence' },
    }),
    // The attacker's own occurrence into the victim's series, and the victim's occurrence for the other variants.
    attack: () => ({ id: ATTACKER_OCCURRENCE, series_id: VICTIM_SERIES }),
  },
  'items.splitSeries': {
    // A new id each time, as for items.split. The first split ends the series before 2027-01-10.
    valid: () => ({
      series_id: ATTACKER_SERIES,
      from: '2027-01-10T08:00:00.000Z',
      new_series_id: newId(),
      patch: { title: 'fuzz series' },
    }),
    attack: () => ({
      series_id: VICTIM_SERIES,
      from: '2027-01-10T08:00:00.000Z',
      new_series_id: newId(),
      patch: { title: 'fuzz attack' },
    }),
    oracle:
      'new_series_id names the new row, as for items.split: an id that exists in another tenant is refused where an unknown one is applied.',
    refusals: {
      codes: ['E_RECURRENCE'],
      reason:
        'After the valid split, the series ends before `from`, so every later split from there is refused as not_occurrence: the mutations of the fuzz share one `from`, and no argument the fuzz changes can move it.',
    },
  },
  'items.joinSeries': {
    // The second time, the split-off series is deleted and empty: applied, with no change.
    valid: () => ({ id: ATTACKER_SPLIT, fields: { title: 'fuzz event' } }),
    attack: () => ({ id: VICTIM_SPLIT, fields: { title: 'fuzz attack' } }),
  },
  'items.split': {
    // A new id each time, as for workspace.create.
    valid: () => ({ id: ATTACKER_ITEM, new_id: newId(), title: 'fuzz part', rest: { body: '' } }),
    attack: () => ({ id: VICTIM_ITEM, new_id: newId(), title: 'fuzz attack' }),
    oracle:
      'new_id names the new row, as for workspace.create: an id that exists in another tenant is refused where an unknown one is applied.',
  },
  'items.merge': {
    // Applied once: the merged item is deleted after that, so later valid arguments are refused with E_NOT_FOUND.
    valid: () => ({ id: ATTACKER_ITEM, from: [ATTACKER_MERGED_ITEM] }),
    attack: () => ({ id: ATTACKER_ITEM, from: [VICTIM_ITEM] }),
  },
  'items.createSubtask': {
    // A new id each time, as for items.split: a subtask of the attacker's task, one level down.
    valid: () => ({
      id: newId(),
      parent_item_id: ATTACKER_ITEM,
      title: 'fuzz subtask',
      sort_key: 'a1',
    }),
    attack: () => ({
      id: newId(),
      parent_item_id: VICTIM_ITEM,
      title: 'fuzz attack',
      sort_key: 'a1',
    }),
    oracle:
      'The id names the new row, as for workspace.create: an id that exists in another tenant is refused where an unknown one is applied.',
  },
  'items.setParent': {
    // The attacker's task stays a top item, so the subtasks made above never nest deeper: applied, with no change.
    valid: () => ({ id: ATTACKER_ITEM, parent_item_id: null }),
    attack: () => ({ id: VICTIM_ITEM, parent_item_id: VICTIM_ITEM }),
  },
  // In the order of the registry: the merge leaves the attacker's tag, the delete takes it away and the restore brings it
  // back. Each valid step is applied from what the steps before it leave (F4.2 Behavior 5).
  'tags.create': {
    // A new name each time: the same one would meet the first tag, which the server reconciles (§3.4 rule 11). The id
    // itself, because a joined string would take the slower path of V8 too (see `newId`).
    valid: () => {
      const id = newId();
      return { id, name: id, color: 'teal' };
    },
    attack: (world) => ({
      id: VICTIM_TAG,
      name: 'fuzz attack',
      workspace_id: victimWorkspace(world),
    }),
    oracle:
      'The id names the new row, as for workspace.create: an id that exists in another tenant is refused where an unknown one is applied.',
  },
  'tags.update': {
    valid: () => ({ id: ATTACKER_TAG, patch: { color: 'teal' } }),
    attack: () => ({ id: VICTIM_TAG, patch: { name: 'fuzz attack' } }),
  },
  'tags.apply': {
    valid: () => ({ item_id: ATTACKER_ITEM, tag_id: ATTACKER_TAG }),
    attack: () => ({ item_id: VICTIM_ITEM, tag_id: VICTIM_TAG }),
  },
  'tags.remove': {
    valid: () => ({ item_id: ATTACKER_ITEM, tag_id: ATTACKER_TAG }),
    attack: () => ({ item_id: VICTIM_ITEM, tag_id: VICTIM_TAG }),
  },
  'tags.merge': {
    valid: () => ({ id: ATTACKER_MERGED_TAG, into: ATTACKER_TAG }),
    attack: () => ({ id: VICTIM_TAG, into: ATTACKER_TAG }),
  },
  'tags.delete': {
    valid: () => ({ id: ATTACKER_TAG }),
    attack: () => ({ id: VICTIM_TAG }),
  },
  'tags.restore': {
    valid: () => ({ id: ATTACKER_TAG }),
    attack: () => ({ id: VICTIM_TAG }),
  },
  // In the order of the registry, each valid step applied from what the steps before it leave: the group is deleted and
  // restored, the project paused, regrouped, moved, deleted and restored (F4.2 Behaviors 1-2). The move stays in the
  // attacker's one workspace: the fuzz removes the attacker's other workspaces after each command.
  'project_group.create': {
    valid: () => ({
      id: newId(),
      workspace_id: ATTACKER_WORKSPACE,
      name: 'fuzz group',
      sort_key: 'a1',
    }),
    attack: (world) => ({
      id: VICTIM_GROUP,
      workspace_id: victimWorkspace(world),
      name: 'fuzz attack',
      sort_key: 'a1',
    }),
  },
  'project_group.update': {
    valid: () => ({ id: ATTACKER_GROUP, patch: { name: 'fuzz group 2', sort_key: 'a1' } }),
    attack: () => ({ id: VICTIM_GROUP, patch: { name: 'fuzz attack' } }),
  },
  'project_group.delete': {
    valid: () => ({ id: ATTACKER_GROUP }),
    attack: () => ({ id: VICTIM_GROUP }),
  },
  'project_group.restore': {
    valid: () => ({ id: ATTACKER_GROUP }),
    attack: () => ({ id: VICTIM_GROUP }),
  },
  'project.create': {
    valid: () => ({
      id: newId(),
      workspace_id: ATTACKER_WORKSPACE,
      group_id: ATTACKER_GROUP,
      name: 'fuzz project',
      color: 'teal',
      sort_key: 'a1',
    }),
    attack: (world) => ({
      id: VICTIM_PROJECT,
      workspace_id: victimWorkspace(world),
      group_id: VICTIM_GROUP,
      name: 'fuzz attack',
      sort_key: 'a1',
    }),
  },
  'project.update': {
    valid: () => ({ id: ATTACKER_PROJECT, patch: { description: 'fuzz', color: 'teal' } }),
    attack: () => ({ id: VICTIM_PROJECT, patch: { name: 'fuzz attack' } }),
  },
  'project.setStatus': {
    valid: () => ({ id: ATTACKER_PROJECT, status: 'paused' }),
    attack: () => ({ id: VICTIM_PROJECT, status: 'archived' }),
  },
  'project.regroup': {
    valid: () => ({ id: ATTACKER_PROJECT, group_id: ATTACKER_GROUP }),
    attack: () => ({ id: VICTIM_PROJECT, group_id: VICTIM_GROUP }),
  },
  'project.move': {
    valid: () => ({
      id: ATTACKER_PROJECT,
      workspace_id: ATTACKER_WORKSPACE,
      group_id: ATTACKER_GROUP,
    }),
    attack: (world) => ({
      id: VICTIM_PROJECT,
      workspace_id: victimWorkspace(world),
      group_id: VICTIM_GROUP,
    }),
  },
  'project.delete': {
    valid: () => ({ id: ATTACKER_PROJECT }),
    attack: () => ({ id: VICTIM_PROJECT }),
  },
  'project.restore': {
    valid: () => ({ id: ATTACKER_PROJECT }),
    attack: () => ({ id: VICTIM_PROJECT, item_ids: [VICTIM_ITEM] }),
  },
  // The attacker's item has no project, so this changes nothing, but is applied.
  'project.removeItems': {
    valid: () => ({ id: ATTACKER_PROJECT, item_ids: [ATTACKER_ITEM] }),
    attack: () => ({ id: VICTIM_PROJECT, item_ids: [VICTIM_ITEM] }),
  },
  // In the order of the registry, each valid step applied from what the steps before it leave: the person is edited,
  // deleted with the link of the task, restored, the link taken off and put back, and the workspace linked and
  // unlinked (F4.4, T4.4-03).
  'people.create': {
    valid: () => ({
      id: newId(),
      display_name: 'fuzz person',
      relationship: 'supplier',
      workspaces: [{ workspace_id: ATTACKER_WORKSPACE, role_title: 'fuzz role' }],
    }),
    attack: (world) => ({
      id: VICTIM_PERSON,
      display_name: 'fuzz attack',
      workspaces: [{ workspace_id: victimWorkspace(world) }],
    }),
    oracle:
      'The id names the new row. Ids are global primary keys, so an id that exists in another tenant is refused where an unknown one is applied. Accepted: the ids are random UUIDv7 that a device makes, and nothing of the other row is shown.',
  },
  'people.update': {
    valid: () => ({ id: ATTACKER_PERSON, patch: { name_alt: 'Fuzz', notes: 'fuzz' } }),
    attack: () => ({ id: VICTIM_PERSON, patch: { display_name: 'fuzz attack' } }),
  },
  'people.delete': {
    valid: () => ({ id: ATTACKER_PERSON }),
    attack: () => ({ id: VICTIM_PERSON }),
  },
  'people.restore': {
    valid: () => ({ id: ATTACKER_PERSON }),
    attack: () => ({ id: VICTIM_PERSON }),
  },
  'people.removeItemLinks': {
    valid: () => ({ link_ids: [ATTACKER_PERSON_LINK] }),
    attack: () => ({ link_ids: [VICTIM_PERSON_LINK] }),
  },
  'people.relinkItem': {
    valid: () => ({ link_id: ATTACKER_PERSON_LINK }),
    attack: () => ({ link_id: VICTIM_PERSON_LINK }),
  },
  'people.linkWorkspace': {
    valid: () => ({
      person_id: ATTACKER_PERSON,
      workspace_id: ATTACKER_WORKSPACE,
      role_title: 'fuzz role',
    }),
    attack: (world) => ({ person_id: VICTIM_PERSON, workspace_id: victimWorkspace(world) }),
  },
  'people.unlinkWorkspace': {
    valid: () => ({ person_id: ATTACKER_PERSON, workspace_id: ATTACKER_WORKSPACE }),
    attack: (world) => ({ person_id: VICTIM_PERSON, workspace_id: victimWorkspace(world) }),
  },
  // The merge of the second person into the first, its undo and its redo (F4.4 Behavior 6, T4.4-07), in the order of
  // the registry: each valid step applied from what the steps before it leave.
  'people.merge': {
    valid: () => ({
      into: ATTACKER_PERSON,
      ids: [ATTACKER_MERGED_PERSON],
      patch: { notes: 'fuzz merged' },
    }),
    attack: () => ({ into: ATTACKER_PERSON, ids: [VICTIM_PERSON] }),
    refusals: {
      codes: ['E_NOT_FOUND'],
      reason:
        'The first valid merge deletes the person that goes, so every later merge of the same person, as the mutations of the fuzz send it, finds no person to merge.',
    },
  },
  'people.unmerge': {
    valid: () => ({ id: ATTACKER_MERGED_PERSON }),
    attack: () => ({ id: VICTIM_PERSON }),
  },
  'people.remerge': {
    valid: () => ({ id: ATTACKER_MERGED_PERSON }),
    attack: () => ({ id: VICTIM_PERSON }),
  },
  // A new id each time; the server stores it and sends it to the pipeline in the upload's transaction (§3.5).
  'capture.create': {
    valid: () => ({
      id: newId(),
      source: 'app_text',
      kind: 'text',
      recorded_at: '2026-12-23T09:00:00.000Z',
      raw_text: 'fuzz capture',
      workspace_hint_id: ATTACKER_WORKSPACE,
    }),
    attack: (world) => ({
      id: VICTIM_CAPTURE,
      source: 'app_text',
      kind: 'text',
      recorded_at: '2026-12-23T09:00:00.000Z',
      raw_text: 'fuzz attack',
      workspace_hint_id: victimWorkspace(world),
    }),
    oracle:
      "The id names the new capture. Ids are global primary keys, so an id that exists in another tenant is refused where an unknown one is applied. Accepted: the ids are random UUIDv7 that a device makes, and nothing of the other row is shown. The victim's workspace as a hint is dropped, as any workspace the server does not see.",
  },
  'capture.reportAudioMissing': {
    valid: () => ({ capture_id: ATTACKER_CAPTURE }),
    attack: () => ({ capture_id: VICTIM_CAPTURE }),
  },
  'notification.read': {
    valid: () => ({ ids: [ATTACKER_NOTIFICATION] }),
    attack: () => ({ ids: [VICTIM_NOTIFICATION] }),
  },
  'notification.dismiss': {
    valid: () => ({ id: ATTACKER_NOTIFICATION }),
    attack: () => ({ id: VICTIM_NOTIFICATION }),
  },
  'timer.start': {
    // A new id each time; each start ends the one before, of the same device, so it is applied.
    valid: () => ({ id: newId(), mode: 'focus', item_id: ATTACKER_ITEM, minutes: 50 }),
    attack: () => ({ id: newId(), mode: 'focus', item_id: VICTIM_ITEM, minutes: 50 }),
    oracle:
      'The id names the new session. Ids are global primary keys, so an id that exists in another tenant is refused where an unknown one is applied. Accepted: the ids are random UUIDv7 that a device makes, and nothing of the other row is shown.',
  },
  'timer.pause': {
    valid: () => ({ id: ATTACKER_SESSION }),
    attack: () => ({ id: VICTIM_SESSION }),
  },
  'timer.resume': {
    valid: () => ({ id: ATTACKER_SESSION }),
    attack: () => ({ id: VICTIM_SESSION }),
  },
  'timer.stop': {
    valid: () => ({ id: ATTACKER_SESSION, outcome: 'partial', note: 'وقفت عند الفواتير' }),
    attack: () => ({ id: VICTIM_SESSION, outcome: 'done' }),
    refusals: {
      codes: ['E_STATUS_TRANSITION'],
      reason:
        'The first valid stop ends the session, and an ended session is final: every later stop of it, as the mutations of the fuzz send it, is refused as a step of an ended session.',
    },
  },
  'timer.continue': {
    valid: () => ({ id: ATTACKER_SESSION, new_id: newId() }),
    attack: () => ({ id: VICTIM_SESSION, new_id: newId() }),
    oracle:
      'The id names the continuation. Ids are global primary keys, so an id that exists in another tenant is refused where an unknown one is applied. Accepted: the ids are random UUIDv7 that a device makes, and nothing of the other row is shown.',
    refusals: {
      codes: ['E_STATUS_TRANSITION'],
      reason:
        'The first valid move ends the session for its continuation, and an ended session is final: every later move of it, as the mutations of the fuzz send it, is refused as a step of an ended session.',
    },
  },
  'timer.extend': {
    valid: () => ({ id: ATTACKER_SESSION, minutes: 15 }),
    attack: () => ({ id: VICTIM_SESSION, minutes: 15 }),
  },
  'timer.setNextStep': {
    valid: () => ({ id: ATTACKER_SESSION, next_step: 'ابعت العرض' }),
    attack: () => ({ id: VICTIM_SESSION, next_step: 'fuzz attack' }),
  },
  'timer.expire': {
    valid: () => ({ id: ATTACKER_SESSION }),
    attack: () => ({ id: VICTIM_SESSION }),
  },
  'brief.markPlayed': {
    valid: () => ({ id: ATTACKER_BRIEF, listened_ms: 30_000 }),
    attack: () => ({ id: VICTIM_BRIEF, listened_ms: 30_000 }),
  },
  'reminder.create': {
    valid: () => ({
      id: newId(),
      item_id: ATTACKER_ITEM,
      rule: 'absolute',
      fire_at: '2027-01-03T08:00:00.000Z',
    }),
    attack: () => ({
      id: newId(),
      item_id: VICTIM_ITEM,
      rule: 'absolute',
      fire_at: '2027-01-03T08:00:00.000Z',
    }),
  },
  'reminder.update': {
    valid: () => ({ id: ATTACKER_REMINDER, patch: { fire_at: '2027-01-04T08:00:00.000Z' } }),
    attack: () => ({ id: VICTIM_REMINDER, patch: { fire_at: '2027-01-04T08:00:00.000Z' } }),
  },
  'reminder.snooze': {
    valid: () => ({ id: ATTACKER_REMINDER, until: '2027-01-04T09:00:00.000Z' }),
    attack: () => ({ id: VICTIM_REMINDER, until: '2027-01-04T09:00:00.000Z' }),
  },
  'reminder.unsnooze': {
    valid: () => ({ id: ATTACKER_REMINDER }),
    attack: () => ({ id: VICTIM_REMINDER }),
  },
  'reminder.cancel': {
    valid: () => ({ id: ATTACKER_REMINDER }),
    attack: () => ({ id: VICTIM_REMINDER }),
  },
  'reminder.restore': {
    valid: () => ({ id: ATTACKER_REMINDER }),
    attack: () => ({ id: VICTIM_REMINDER }),
  },
};
