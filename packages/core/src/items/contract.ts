// SPDX-License-Identifier: AGPL-3.0-only
// The contract of splitting and merging items (T2.5-06): the runs of `items.split`, `items.merge` and of the item
// commands that undo them, for COMMAND_RUNS, and the cases of a split, a merge and their undo. `commands/contract.ts`
// takes both, so that every Repo runs them: the memory one, SQLite on devices and Postgres.
import type { AnyCommand, Change, Session } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand, isSame } from '../commands/execute.js';
import { resolveUpload } from '../commands/registry.js';
import type { Json, Repo, Row } from '../commands/repo.js';
import { deterministicId } from '../ids.js';
import { applyTag, itemTagId } from '../tags/commands.js';
import { deleteItem, restoreItem } from './commands.js';
import { mergeItems, splitItem } from './split-merge.js';

// The shapes of `commands/contract.ts` that this file needs, written out: that file imports this one.
interface ContractBench {
  session: Session;
  newId: () => string;
  transact: <T>(work: (repo: Repo) => Promise<T>) => Promise<T>;
}
interface ContractCase {
  name: string;
  run: (bench: ContractBench) => Promise<void>;
}
interface GivenRun {
  name: string;
  given: string;
  row: Row & { id: string };
}
type Run = GivenRun | { name: string; command?: string; args: Json; after?: Row[] };

/** Fixed ids, because the runs are recorded for old clients. One workspace per command, so the runs do not meet. */
const IDS = {
  updateWorkspace: '01900000-0000-7000-8000-00000000c301',
  updated: '01900000-0000-7000-8000-00000000c302',
  deleteWorkspace: '01900000-0000-7000-8000-00000000c303',
  deleted: '01900000-0000-7000-8000-00000000c304',
  restoreWorkspace: '01900000-0000-7000-8000-00000000c305',
  restored: '01900000-0000-7000-8000-00000000c306',
  splitWorkspace: '01900000-0000-7000-8000-00000000c307',
  split: '01900000-0000-7000-8000-00000000c308',
  splitOff: '01900000-0000-7000-8000-00000000c309',
  splitTag: '01900000-0000-7000-8000-00000000c30a',
  mergeWorkspace: '01900000-0000-7000-8000-00000000c30b',
  kept: '01900000-0000-7000-8000-00000000c30c',
  mergedFirst: '01900000-0000-7000-8000-00000000c30d',
  mergedSecond: '01900000-0000-7000-8000-00000000c30e',
  mergeTag: '01900000-0000-7000-8000-00000000c30f',
};
const earlier = '2026-12-18T08:00:00.000Z';

const givenWorkspace = (id: string): GivenRun => ({
  name: 'holds a workspace',
  given: 'workspaces',
  row: { id, name: `Split ${id}`, kind: 'business', sort_key: 'd0' },
});
const givenItem = (workspaceId: string, id: string, item: Row = {}): GivenRun => ({
  name: 'holds an item',
  given: 'items',
  row: {
    id,
    workspace_id: workspaceId,
    type: 'note',
    title: 'كلم المحاسب',
    sort_key: 'a0',
    ...item,
  },
});
/** A tag of the workspace, on an item. */
const tagged = (workspace_id: string, tag_id: string, item_id: string) => [
  {
    name: 'starts from a tag',
    command: 'tags.create',
    args: { id: tag_id, name: `مورد ${tag_id.slice(-3)}`, workspace_id },
    after: [{ name: `مورد ${tag_id.slice(-3)}`, workspace_id }],
  },
  {
    name: 'puts it on an item',
    command: 'tags.apply',
    args: { item_id, tag_id },
    after: [{ item_id, tag_id }],
  },
];

/** The columns of a new item of a split that come from its item, as `givenItem` writes it. */
const copiedFrom = (workspace_id: string, item: Row): Row => ({
  workspace_id,
  project_id: null,
  goal_id: null,
  parent_item_id: null,
  meeting_id: null,
  type: 'note',
  lang: null,
  status: null,
  priority: null,
  due_at: null,
  due_date: null,
  due_precision: null,
  start_at: null,
  end_at: null,
  all_day: false,
  scheduled_for: null,
  estimate_min: null,
  energy: null,
  completed_at: null,
  source_capture_id: null,
  filing_state: 'manual',
  provenance: 'user',
  ...item,
});

/** For every command of this file: what it must change, given the `now` of the runs. */
export const itemRuns = (moment: string): Readonly<Record<string, readonly Run[]>> => ({
  'items.update': [
    givenWorkspace(IDS.updateWorkspace),
    givenItem(IDS.updateWorkspace, IDS.updated),
    {
      name: 'changes the title and the body',
      args: { id: IDS.updated, patch: { title: ' كلم حسن ', body: '- [ ] الفاتورة' } },
      after: [{ title: 'كلم حسن', body: '- [ ] الفاتورة' }],
    },
    {
      name: 'changes nothing the second time',
      args: { id: IDS.updated, patch: { title: 'كلم حسن' } },
      after: [],
    },
    { name: 'refuses an empty patch', args: { id: IDS.updated, patch: {} } },
    { name: 'refuses an empty title', args: { id: IDS.updated, patch: { title: '  ' } } },
    { name: 'refuses a server column', args: { id: IDS.updated, patch: { provenance: 'user' } } },
  ],
  'items.delete': [
    givenWorkspace(IDS.deleteWorkspace),
    givenItem(IDS.deleteWorkspace, IDS.deleted),
    { name: 'deletes it softly', args: { id: IDS.deleted }, after: [{ deleted_at: moment }] },
    { name: 'changes nothing the second time', args: { id: IDS.deleted }, after: [] },
  ],
  'items.restore': [
    givenWorkspace(IDS.restoreWorkspace),
    givenItem(IDS.restoreWorkspace, IDS.restored, { deleted_at: earlier }),
    { name: 'brings it back', args: { id: IDS.restored }, after: [{ deleted_at: null }] },
    { name: 'changes nothing the second time', args: { id: IDS.restored }, after: [] },
  ],
  'items.split': [
    givenWorkspace(IDS.splitWorkspace),
    givenItem(IDS.splitWorkspace, IDS.split, {
      type: 'task',
      status: 'todo',
      title: 'كلم حسن وابعت الفاتورة',
      body: 'قبل الخميس',
      due_date: '2026-12-31',
      due_precision: 'day',
    }),
    ...tagged(IDS.splitWorkspace, IDS.splitTag, IDS.split),
    {
      name: 'keeps the rest, and makes the span a new item in the same place with the same tags',
      args: {
        id: IDS.split,
        new_id: IDS.splitOff,
        title: 'ابعت الفاتورة',
        rest: { title: 'كلم حسن' },
        sort_key: 'a1',
      },
      after: [
        { title: 'كلم حسن' },
        {
          ...copiedFrom(IDS.splitWorkspace, {
            type: 'task',
            status: 'todo',
            due_date: '2026-12-31',
            due_precision: 'day',
          }),
          title: 'ابعت الفاتورة',
          body: '',
          sort_key: 'a1',
          tainted_fields: [],
        },
        { item_id: IDS.splitOff, tag_id: IDS.splitTag },
      ],
    },
    {
      name: 'refuses a new item with the id of the item',
      args: { id: IDS.split, new_id: IDS.split, title: 'ابعت الفاتورة' },
    },
    {
      name: 'refuses an empty title',
      args: { id: IDS.split, new_id: IDS.mergeTag, title: ' ' },
    },
  ],
  'items.merge': [
    givenWorkspace(IDS.mergeWorkspace),
    givenItem(IDS.mergeWorkspace, IDS.kept, { title: 'كلّم حسن عن الفاتورة' }),
    givenItem(IDS.mergeWorkspace, IDS.mergedFirst, { title: 'افكرني أكلم حسن على الفاتورة' }),
    givenItem(IDS.mergeWorkspace, IDS.mergedSecond, {
      title: 'الفاتورة',
      body: '- [ ] رقم الحساب',
    }),
    ...tagged(IDS.mergeWorkspace, IDS.mergeTag, IDS.mergedSecond),
    { name: 'refuses a merge into itself', args: { id: IDS.kept, from: [IDS.kept] } },
    {
      name: 'refuses an item twice',
      args: { id: IDS.kept, from: [IDS.mergedFirst, IDS.mergedFirst] },
    },
    { name: 'refuses nothing to merge', args: { id: IDS.kept, from: [] } },
    {
      name: 'takes the tags and the text of the merged items, and deletes them softly',
      args: { id: IDS.kept, from: [IDS.mergedFirst, IDS.mergedSecond] },
      after: [
        { item_id: IDS.kept, tag_id: IDS.mergeTag },
        { deleted_at: moment },
        { deleted_at: moment },
        { body: 'افكرني أكلم حسن على الفاتورة\n\nالفاتورة\n- [ ] رقم الحساب' },
      ],
    },
  ],
});

// The cases of the Repo contract, with their own small checks: `commands/contract.ts` imports this file.

function check(actual: Json | undefined, expected: Json, what: string) {
  if (actual !== undefined && isSame(actual, expected)) return;
  throw new Error(`${what}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`);
}

async function refused(work: () => Promise<unknown>, code: string, what: string) {
  const error = await work().then(
    () => undefined,
    (reason: unknown) => reason,
  );
  check(error instanceof CommandError ? error.code : 'no refusal', code, what);
}

const runAs = (bench: ContractBench, command: AnyCommand, args: Json) =>
  bench.transact((repo) =>
    executeCommand(command, args, { repo, session: bench.session, now: new Date() }),
  );

interface Step {
  command: AnyCommand;
  changes: Change[];
}

/** Undoes what a command changed as the undo engine does (02 §5.4): backwards, each inverse checked like an upload. */
async function undo(bench: ContractBench, { command, changes }: Step): Promise<Step[]> {
  const steps: Step[] = [];
  for (const change of [...changes].reverse()) {
    const inverse = command.invert?.(change);
    if (!inverse) throw new Error(`${command.name} cannot undo a change of ${change.entity_type}`);
    const resolved = resolveUpload(inverse, {});
    steps.push({
      command: resolved.command,
      changes: await runAs(bench, resolved.command, resolved.args),
    });
  }
  return steps;
}

/** Undoes an undo: the redo of the action group. */
async function redo(bench: ContractBench, steps: readonly Step[]) {
  for (const step of [...steps].reverse()) await undo(bench, step);
}

/** What a split or a merge changes of items: the text, whether they are deleted, and their live tags. */
const COMPARED = ['title', 'body', 'deleted_at', 'tainted_fields'] as const;
const stateOf = (bench: ContractBench, items: readonly string[]) =>
  bench.transact(async (repo) =>
    Promise.all(
      items.map(async (item_id) => {
        const row = await repo.get('items', item_id);
        const tags = (await repo.find('item_tags', { item_id, deleted_at: null }))
          .map((link) => link['tag_id'] ?? null)
          .sort();
        const state: Row = {
          exists: row !== undefined,
          ...Object.fromEntries(COMPARED.map((column) => [column, row?.[column] ?? null])),
          tags,
        };
        return state;
      }),
    ),
  );

/** Two workspaces, a tag of the first, a tag of the second and a tenant-wide tag, and items of the first. */
async function itemsWithTags(bench: ContractBench, items: readonly Row[]) {
  const { newId, transact } = bench;
  const [shop, kitchen, own, other, wide] = [newId(), newId(), newId(), newId(), newId()];
  const ids = items.map(() => newId());
  await transact(async (repo) => {
    for (const id of [shop, kitchen]) {
      await repo.insert('workspaces', {
        id,
        name: `Items ${id}`,
        kind: 'business',
        sort_key: 'd0',
      });
    }
    await repo.insert('tags', { id: own, workspace_id: shop, name: `موردين ${own}` });
    await repo.insert('tags', { id: other, workspace_id: kitchen, name: `مطبخ ${own}` });
    await repo.insert('tags', { id: wide, workspace_id: null, name: `ضرايب ${own}` });
    for (const [index, item] of items.entries()) {
      await repo.insert('items', {
        id: ids[index] ?? '',
        workspace_id: shop,
        type: 'note',
        title: `حاجة ${index + 1}`,
        sort_key: 'a0',
        ...item,
      });
    }
  });
  return { shop, kitchen, own, other, wide, ids };
}

export const itemCases = (): ContractCase[] => [
  {
    name: '[F2.5-AC5] a split is one action group: one undo takes the new item and its tags away, and a redo brings them back',
    run: async (bench) => {
      const { own, wide, ids } = await itemsWithTags(bench, [
        {
          type: 'task',
          status: 'todo',
          title: 'كلم حسن وابعت الفاتورة',
          body: 'قبل الخميس',
          tainted_fields: ['title'],
        },
      ]);
      const [id = ''] = ids;
      for (const tag_id of [own, wide]) await runAs(bench, applyTag, { item_id: id, tag_id });
      const new_id = bench.newId();
      const before = await stateOf(bench, [id, new_id]);
      const args = { id, new_id, title: 'ابعت الفاتورة', body: '', rest: { title: 'كلم حسن' } };
      const changes = await runAs(bench, splitItem, args);
      const after = await stateOf(bench, [id, new_id]);
      check(
        after,
        [
          { ...before[0], title: 'كلم حسن' },
          {
            exists: true,
            title: 'ابعت الفاتورة',
            body: '',
            deleted_at: null,
            // Text that came from outside stays tainted in the part split off (§9.3 rule 2a).
            tainted_fields: ['title', 'body'],
            tags: [own, wide].sort(),
          },
        ],
        'after the split',
      );
      const steps = await undo(bench, { command: splitItem, changes });
      const undone = await stateOf(bench, [id, new_id]);
      check(undone[0] ?? {}, before[0] ?? {}, 'the item after the undo');
      check(undone[1]?.['deleted_at'] !== null, true, 'the new item is deleted');
      check(undone[1]?.tags ?? [], [], 'the new item has no tags');
      await redo(bench, steps);
      check(await stateOf(bench, [id, new_id]), after, 'after the redo');
      await refused(
        () => runAs(bench, splitItem, { ...args, new_id: bench.newId(), id: bench.newId() }),
        'E_NOT_FOUND',
        'split of an item that does not exist',
      );
      await refused(
        () => runAs(bench, splitItem, { ...args, new_id: id, id: new_id }),
        'E_ALREADY_EXISTS',
        'split into an item that exists',
      );
    },
  },
  {
    name: '[F2.5-AC5] a merge is one action group: one undo brings the merged items, their tags and the old body back',
    run: async (bench) => {
      const { own, other, wide, ids } = await itemsWithTags(bench, [
        { title: 'كلّم حسن عن الفاتورة', body: '- [x] رقم الحساب' },
        { title: 'افكرني أكلم حسن على الفاتورة' },
        { title: 'الفاتورة', body: '  ', tainted_fields: ['body'] },
      ]);
      const [kept = '', first = '', second = ''] = ids;
      // The kept item has the tenant-wide tag already, and had the tag of its workspace once.
      await runAs(bench, applyTag, { item_id: kept, tag_id: wide });
      await runAs(bench, applyTag, { item_id: kept, tag_id: own });
      await bench.transact((repo) =>
        repo.update('item_tags', itemTagId(bench.session.tenantId, kept, own), {
          deleted_at: earlier,
        }),
      );
      await runAs(bench, applyTag, { item_id: first, tag_id: own });
      await runAs(bench, applyTag, { item_id: second, tag_id: wide });
      // A tag of another workspace on a merged item: it does not fit the kept one.
      await bench.transact((repo) =>
        repo.insert('item_tags', { id: bench.newId(), item_id: second, tag_id: other }),
      );
      const before = await stateOf(bench, ids);
      const changes = await runAs(bench, mergeItems, { id: kept, from: [first, second] });
      const after = await stateOf(bench, ids);
      check(
        after[0] ?? {},
        {
          ...before[0],
          body: '- [x] رقم الحساب\n\nافكرني أكلم حسن على الفاتورة\n\nالفاتورة',
          tainted_fields: ['body'],
          tags: [own, wide].sort(),
        },
        'the kept item',
      );
      for (const index of [1, 2]) {
        check(after[index]?.['deleted_at'] !== null, true, `merged item ${index} is deleted`);
        // A deleted item keeps its tags, so that they are there when it comes back.
        check(after[index]?.tags ?? [], before[index]?.tags ?? [], `merged item ${index} tags`);
      }
      const steps = await undo(bench, { command: mergeItems, changes });
      const undone = await stateOf(bench, ids);
      // A field that was tainted once stays so (§9.3 rule 2a): the undo gives the text back, not the taint.
      check(
        undone,
        [{ ...before[0], tainted_fields: ['body'] }, ...before.slice(1)],
        'after the undo',
      );
      // The redo merges again, to the same state.
      await redo(bench, steps);
      // A redo deletes the merged items again, at its own moment.
      const deleted = (rows: Row[]) =>
        rows.map((row) => ({ ...row, deleted_at: row['deleted_at'] !== null }));
      check(deleted(await stateOf(bench, ids)), deleted(after), 'after the redo');
      await undo(bench, { command: mergeItems, changes });
      await refused(
        () => runAs(bench, mergeItems, { id: kept, from: [bench.newId()] }),
        'E_NOT_FOUND',
        'merge of an item that does not exist',
      );
      await runAs(bench, deleteItem, { id: second });
      await refused(
        () => runAs(bench, mergeItems, { id: kept, from: [first, second] }),
        'E_NOT_FOUND',
        'merge of a deleted item',
      );
      await refused(
        () => runAs(bench, mergeItems, { id: second, from: [first] }),
        'E_NOT_FOUND',
        'merge into a deleted item',
      );
    },
  },
  {
    name: '[F2.5] a deleted item comes back only into a workspace that is there',
    run: async (bench) => {
      const { shop, ids } = await itemsWithTags(bench, [{}]);
      const [id = ''] = ids;
      await runAs(bench, deleteItem, { id });
      await bench.transact((repo) => repo.update('workspaces', shop, { deleted_at: earlier }));
      await refused(() => runAs(bench, restoreItem, { id }), 'E_NOT_FOUND', 'restore');
      await refused(
        () => runAs(bench, deleteItem, { id: bench.newId() }),
        'E_NOT_FOUND',
        'delete of an item that does not exist',
      );
      await refused(
        () => runAs(bench, restoreItem, { id: bench.newId() }),
        'E_NOT_FOUND',
        'restore of an item that does not exist',
      );
    },
  },
  {
    name: '[F2.5-AC5] a split and a merge carry the people of the item in their roles, and one undo takes them off',
    run: async (bench) => {
      const { ids } = await itemsWithTags(bench, [{}, {}, {}]);
      const [id = '', kept = '', merged = ''] = ids;
      const [hassan, gone] = [bench.newId(), bench.newId()];
      const link = (item_id: string, person_id: string, role: string, more: Row = {}) => ({
        id: bench.newId(),
        item_id,
        person_id,
        role,
        ...more,
      });
      await bench.transact(async (repo) => {
        await repo.insert('people', { id: hassan, display_name: 'حسن' });
        await repo.insert('people', { id: gone, display_name: 'مورد قديم', deleted_at: earlier });
        await repo.insert('item_people', link(id, hassan, 'waiting_on'));
        await repo.insert('item_people', link(id, hassan, 'assignee'));
        // A person who is deleted is not carried.
        await repo.insert('item_people', link(id, gone, 'assignee'));
        await repo.insert('item_people', link(merged, hassan, 'mentioned'));
      });
      const peopleOf = (item_id: string) =>
        bench.transact(async (repo) =>
          (await repo.find('item_people', { item_id, deleted_at: null }))
            .map((row) => `${JSON.stringify(row['person_id'])} ${JSON.stringify(row['role'])}`)
            .sort(),
        );
      const new_id = bench.newId();
      const split = await runAs(bench, splitItem, { id, new_id, title: 'جزء' });
      check(
        await peopleOf(new_id),
        [`"${hassan}" "assignee"`, `"${hassan}" "waiting_on"`],
        'the people of the new item',
      );
      const merge = await runAs(bench, mergeItems, { id: kept, from: [merged] });
      check(await peopleOf(kept), [`"${hassan}" "mentioned"`], 'the people of the kept item');
      await undo(bench, { command: mergeItems, changes: merge });
      check(await peopleOf(kept), [], 'the kept item after the undo');
      // Merged again, the link that the undo removed comes back as the same row.
      await runAs(bench, mergeItems, { id: kept, from: [merged] });
      check(await peopleOf(kept), [`"${hassan}" "mentioned"`], 'the kept item merged again');
      const steps = await undo(bench, { command: splitItem, changes: split });
      check(await peopleOf(new_id), [], 'the new item after the undo');
      await redo(bench, steps);
      check(
        await peopleOf(new_id),
        [`"${hassan}" "assignee"`, `"${hassan}" "waiting_on"`],
        'the new item after the redo',
      );
    },
  },
  {
    name: '[F2.5] ids in upper case name the same links: a person on both items stays one link of the kept item',
    run: async (bench) => {
      // Ids with letters in them, which the ids of a bench may not have.
      const lettered = () => bench.newId().replace(/^.{8}/, 'abcdefab');
      const [kept, merged, hassan] = [lettered(), lettered(), lettered()];
      await itemsWithTags(bench, [{ id: kept }, { id: merged }]);
      await bench.transact(async (repo) => {
        await repo.insert('people', { id: hassan, display_name: 'حسن' });
        for (const item_id of [kept, merged]) {
          await repo.insert('item_people', {
            id: deterministicId(bench.session.tenantId, 'item_people', item_id, hassan, 'assignee'),
            item_id,
            person_id: hassan,
            role: 'assignee',
          });
        }
      });
      await runAs(bench, mergeItems, { id: kept.toUpperCase(), from: [merged.toUpperCase()] });
      // One link each, the kept item's taken over by the merge: no second link with the id in upper case.
      const links = await bench.transact((repo) => repo.find('item_people', { person_id: hassan }));
      check(
        links
          .map((link) => `${JSON.stringify(link['item_id'])} ${JSON.stringify(link['deleted_at'])}`)
          .sort(),
        [`"${kept}" null`, `"${merged}" null`].sort(),
        'the links of the person',
      );
    },
  },
];
