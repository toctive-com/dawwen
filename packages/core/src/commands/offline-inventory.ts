// SPDX-License-Identifier: AGPL-3.0-only

export interface OfflineCommand {
  name: string;
  v: number;
  /** The first milestone that ships it: the one of its task. */
  milestone: `M${number}`;
  task: string;
}

/**
 * Every command that runs offline (02-architecture §3.4.1). Each one costs a second implementation of its reads and
 * writes, tests on both, and support for old apps. So commands are online-only unless somebody needs them offline.
 * `pnpm check:commands` compares this list with the commands and the plan.
 */
export const OFFLINE_INVENTORY: readonly OfflineCommand[] = [
  { name: 'settings.update', v: 1, milestone: 'M0', task: 'T0.5-17' },
  // F4.1-AC6: a workspace can be made, edited, archived and moved offline.
  { name: 'workspace.create', v: 1, milestone: 'M1', task: 'T4.1-02' },
  { name: 'workspace.update', v: 1, milestone: 'M1', task: 'T4.1-02' },
  { name: 'workspace.archive', v: 1, milestone: 'M1', task: 'T4.1-02' },
  { name: 'workspace.unarchive', v: 1, milestone: 'M1', task: 'T4.1-02' },
  { name: 'workspace.reorder', v: 1, milestone: 'M1', task: 'T4.1-02' },
  // F4.2: the status chip, the header checkbox and the priority chip work offline (§3.4.1 "Items").
  { name: 'items.setStatus', v: 1, milestone: 'M1', task: 'T4.2-02' },
  { name: 'items.complete', v: 1, milestone: 'M1', task: 'T4.2-02' },
  { name: 'items.reopen', v: 1, milestone: 'M1', task: 'T4.2-02' },
  { name: 'items.setPriority', v: 1, milestone: 'M1', task: 'T4.2-02' },
  // The undo of the priority lock, and its redo (§5.4).
  { name: 'items.unlockField', v: 1, milestone: 'M1', task: 'T4.2-02' },
  { name: 'items.lockField', v: 1, milestone: 'M1', task: 'T4.2-02' },
  // F1.3 "Plain-note mode": the quick-capture sheet saves a note at once, offline, with its typed tags, people and
  // priority locked; its undo deletes the note (§3.4.1 "Items": create).
  { name: 'items.create', v: 1, milestone: 'M1', task: 'T1.3-04' },
  // F2.5 Behavior 6: the result card splits and merges items offline, each as one action group (F2.5-AC5), and its
  // undo sets the text back, deletes the new item or brings the merged ones back (§3.4.1 "Items": update, delete,
  // restore). The item screen (T4.2-17) adds the other fields to the patch of items.update as optional ones.
  { name: 'items.split', v: 1, milestone: 'M1', task: 'T2.5-06' },
  { name: 'items.merge', v: 1, milestone: 'M1', task: 'T2.5-06' },
  { name: 'items.update', v: 1, milestone: 'M1', task: 'T2.5-06' },
  { name: 'items.delete', v: 1, milestone: 'M1', task: 'T2.5-06' },
  { name: 'items.restore', v: 1, milestone: 'M1', task: 'T2.5-06' },
  // F4.2 Behavior 6: a subtask is added and moved under another parent offline, like the other item fields (§3.4.1
  // "Items"); its undo deletes it or moves it back.
  { name: 'items.createSubtask', v: 1, milestone: 'M1', task: 'T4.2-05' },
  { name: 'items.setParent', v: 1, milestone: 'M1', task: 'T4.2-05' },
  // F4.2 Behavior 5: tags are made, renamed, merged and deleted offline (§3.4.1 "Organization"), and put on items and
  // taken off them (§3.4.1 "Items": link-table add/remove), also by the undo of a merge or a delete.
  { name: 'tags.create', v: 1, milestone: 'M1', task: 'T4.2-04' },
  { name: 'tags.update', v: 1, milestone: 'M1', task: 'T4.2-04' },
  { name: 'tags.apply', v: 1, milestone: 'M1', task: 'T4.2-04' },
  { name: 'tags.remove', v: 1, milestone: 'M1', task: 'T4.2-04' },
  { name: 'tags.merge', v: 1, milestone: 'M1', task: 'T4.2-04' },
  { name: 'tags.delete', v: 1, milestone: 'M1', task: 'T4.2-04' },
  { name: 'tags.restore', v: 1, milestone: 'M1', task: 'T4.2-04' },
  // F4.5 Behavior 2 and F5.3: postpone works offline (§3.4.1 "Items": postpone), and two offline postpones are two rows
  // (F4.5-AC10). Its undo sets the days back and tombstones the row it inserted.
  { name: 'items.postpone', v: 1, milestone: 'M1', task: 'T5.3-01' },
  { name: 'items.setDates', v: 1, milestone: 'M1', task: 'T5.3-01' },
  { name: 'items.removePostponement', v: 1, milestone: 'M1', task: 'T5.3-01' },
  // F4.2 Behaviors 1-2: projects and groups are made, changed, moved and deleted offline (02 §3.4.1, Organization).
  { name: 'project_group.create', v: 1, milestone: 'M1', task: 'T4.2-03' },
  { name: 'project_group.update', v: 1, milestone: 'M1', task: 'T4.2-03' },
  { name: 'project_group.delete', v: 1, milestone: 'M1', task: 'T4.2-03' },
  { name: 'project_group.restore', v: 1, milestone: 'M1', task: 'T4.2-03' },
  { name: 'project.create', v: 1, milestone: 'M1', task: 'T4.2-03' },
  { name: 'project.update', v: 1, milestone: 'M1', task: 'T4.2-03' },
  { name: 'project.setStatus', v: 1, milestone: 'M1', task: 'T4.2-03' },
  { name: 'project.regroup', v: 1, milestone: 'M1', task: 'T4.2-03' },
  { name: 'project.move', v: 1, milestone: 'M1', task: 'T4.2-03' },
  { name: 'project.delete', v: 1, milestone: 'M1', task: 'T4.2-03' },
  { name: 'project.restore', v: 1, milestone: 'M1', task: 'T4.2-03' },
  // The undo of putting items back in a project with `project.restore`.
  { name: 'project.removeItems', v: 1, milestone: 'M1', task: 'T4.2-03' },
  // F4.4: people are made, edited, deleted and linked to businesses offline (02 §3.4.1 "Organization"), and the People
  // destination works offline (F4.4-AC9). The links of items come back with the undo of a delete.
  { name: 'people.create', v: 1, milestone: 'M1', task: 'T4.4-03' },
  { name: 'people.update', v: 1, milestone: 'M1', task: 'T4.4-03' },
  { name: 'people.delete', v: 1, milestone: 'M1', task: 'T4.4-03' },
  { name: 'people.restore', v: 1, milestone: 'M1', task: 'T4.4-03' },
  { name: 'people.removeItemLinks', v: 1, milestone: 'M1', task: 'T4.4-03' },
  { name: 'people.relinkItem', v: 1, milestone: 'M1', task: 'T4.4-03' },
  { name: 'people.linkWorkspace', v: 1, milestone: 'M1', task: 'T4.4-03' },
  { name: 'people.unlinkWorkspace', v: 1, milestone: 'M1', task: 'T4.4-03' },
  // F4.4 Behavior 6: people are merged offline (02 §3.4.1 "Organization": `people.merge`), in one action group that one
  // undo reverts (F4.4-AC3): `people.unmerge` brings a person back in the undo, `people.remerge` takes them in the redo.
  { name: 'people.merge', v: 1, milestone: 'M2', task: 'T4.4-07' },
  { name: 'people.unmerge', v: 1, milestone: 'M2', task: 'T4.4-07' },
  { name: 'people.remerge', v: 1, milestone: 'M2', task: 'T4.4-07' },
  // F1.3: a typed capture is saved offline and goes to the pipeline once the server has it; F1.1 records the same way.
  // F1.2: the startup reconciler reports a lost recording offline (§3.4.1 "Capture", rule 12).
  { name: 'capture.create', v: 1, milestone: 'M1', task: 'T1.2-07' },
  { name: 'capture.reportAudioMissing', v: 1, milestone: 'M1', task: 'T1.2-07' },
  // F4.3 Behavior 8: the notification inbox of M1 reads and dismisses offline, and the badges follow at once (02 §3.4.1;
  // `notification.feedback` follows with T3.7-14 in M2).
  { name: 'notification.read', v: 1, milestone: 'M1', task: 'T4.3-09' },
  { name: 'notification.dismiss', v: 1, milestone: 'M1', task: 'T4.3-09' },
  // F4.3 Behaviors 4 and 7: reminders are set, changed, snoozed and cancelled offline (02 §3.4.1 "Reminders"), also from
  // a notification's buttons with the app closed (T4.3-07). Unsnooze and restore are the undo of a snooze and a cancel.
  { name: 'reminder.create', v: 1, milestone: 'M1', task: 'T4.3-03' },
  { name: 'reminder.update', v: 1, milestone: 'M1', task: 'T4.3-03' },
  { name: 'reminder.snooze', v: 1, milestone: 'M1', task: 'T4.3-03' },
  { name: 'reminder.unsnooze', v: 1, milestone: 'M1', task: 'T4.3-03' },
  { name: 'reminder.cancel', v: 1, milestone: 'M1', task: 'T4.3-03' },
  { name: 'reminder.restore', v: 1, milestone: 'M1', task: 'T4.3-03' },
  // F4.3 Behavior 3: a task or an event is made to repeat, one occurrence is skipped or moved («عدّي المرة دي»), an
  // event occurrence gets its own row, and «دي والجاية» splits the series, offline like the other item fields (§3.4.1
  // "Items"). `occurrences.updateOverride` is the undo of an override, `items.joinSeries` the undo of a split, and
  // `occurrences.reassign` the redo of a join for one occurrence.
  { name: 'items.setRecurrence', v: 1, milestone: 'M1', task: 'T4.3-04' },
  { name: 'occurrences.materialize', v: 1, milestone: 'M1', task: 'T4.3-04' },
  { name: 'occurrences.override', v: 1, milestone: 'M1', task: 'T4.3-04' },
  { name: 'occurrences.updateOverride', v: 1, milestone: 'M1', task: 'T4.3-04' },
  { name: 'occurrences.reassign', v: 1, milestone: 'M1', task: 'T4.3-04' },
  { name: 'items.splitSeries', v: 1, milestone: 'M1', task: 'T4.3-04' },
  { name: 'items.joinSeries', v: 1, milestone: 'M1', task: 'T4.3-04' },
  // F5.2 Behavior 6: the brief is prefetched and heard offline (AC 4), and the player resumes where it stopped; the
  // heard state reaches the other devices through the sync (§3.4.1 "Notifications, memory, planning").
  { name: 'brief.markPlayed', v: 1, milestone: 'M2', task: 'T5.2-01' },
  // F5.7 and F6.5: a focus session or timer starts, pauses, resumes, ends, moves, extends and auto-ends offline (§3.4.1
  // "timer.start/timer.stop, reconciled on the server"); the server runs them again and ends another device's open
  // session (rule 4).
  { name: 'timer.start', v: 1, milestone: 'M2', task: 'T5.7-02' },
  { name: 'timer.pause', v: 1, milestone: 'M2', task: 'T5.7-02' },
  { name: 'timer.resume', v: 1, milestone: 'M2', task: 'T5.7-02' },
  { name: 'timer.stop', v: 1, milestone: 'M2', task: 'T5.7-02' },
  { name: 'timer.continue', v: 1, milestone: 'M2', task: 'T5.7-02' },
  { name: 'timer.extend', v: 1, milestone: 'M2', task: 'T5.7-02' },
  { name: 'timer.setNextStep', v: 1, milestone: 'M2', task: 'T5.7-02' },
  { name: 'timer.expire', v: 1, milestone: 'M2', task: 'T5.7-02' },
];
