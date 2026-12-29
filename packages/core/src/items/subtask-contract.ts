// SPDX-License-Identifier: AGPL-3.0-only
// The contract of subtasks (T4.2-05): the runs of `items.createSubtask`, `items.setParent` and of `items.complete` with
// its subtasks, for COMMAND_RUNS, and the cases of the depth rule, the inheritance and the undo. `commands/contract.ts`
// takes both, so that every Repo runs them: the memory one, SQLite on devices and Postgres.
import type { AnyCommand, Change, Session } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand, isSame } from '../commands/execute.js';
import { resolveUpload } from '../commands/registry.js';
import type { Json, Repo, Row } from '../commands/repo.js';
import { moveProject, removeProjectItems } from '../project-commands.js';
import { completeTask } from './commands.js';
import { createSubtask, setParent } from './subtasks.js';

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
  createWorkspace: '01900000-0000-7000-8000-00000000e401',
  createProject: '01900000-0000-7000-8000-00000000e402',
  createParent: '01900000-0000-7000-8000-00000000e403',
  created: '01900000-0000-7000-8000-00000000e404',
  createdDone: '01900000-0000-7000-8000-00000000e405',
  moveWorkspace: '01900000-0000-7000-8000-00000000e406',
  moveParent: '01900000-0000-7000-8000-00000000e407',
  moved: '01900000-0000-7000-8000-00000000e408',
  completeWorkspace: '01900000-0000-7000-8000-00000000e409',
  completeParent: '01900000-0000-7000-8000-00000000e40a',
  completeChild: '01900000-0000-7000-8000-00000000e40b',
  completeGrandchild: '01900000-0000-7000-8000-00000000e40c',
};

const givenWorkspace = (id: string): GivenRun => ({
  name: 'holds a workspace',
  given: 'workspaces',
  row: { id, name: `Subtasks ${id}`, kind: 'business', sort_key: 'e0' },
});
const givenTask = (workspace_id: string, id: string, item: Row = {}): GivenRun => ({
  name: 'holds a task',
  given: 'items',
  row: {
    id,
    workspace_id,
    type: 'task',
    status: 'todo',
    title: 'افتح الفرع',
    sort_key: 'a0',
    ...item,
  },
});

/** For every command of this file: what it must change, given the `now` of the runs. */
export const subtaskRuns = (moment: string): Readonly<Record<string, readonly Run[]>> => ({
  'items.createSubtask': [
    givenWorkspace(IDS.createWorkspace),
    {
      name: 'holds a project',
      given: 'projects',
      row: {
        id: IDS.createProject,
        workspace_id: IDS.createWorkspace,
        name: `فرع ${IDS.createProject}`,
        sort_key: 'a0',
      },
    },
    givenTask(IDS.createWorkspace, IDS.createParent, { project_id: IDS.createProject }),
    {
      name: 'makes a task under the parent, in its workspace and project',
      args: {
        id: IDS.created,
        parent_item_id: IDS.createParent,
        title: ' اطلب الديكور ',
        sort_key: 'a1',
      },
      after: [
        {
          workspace_id: IDS.createWorkspace,
          project_id: IDS.createProject,
          parent_item_id: IDS.createParent,
          type: 'task',
          title: 'اطلب الديكور',
          body: '',
          status: 'todo',
          completed_at: null,
          sort_key: 'a1',
        },
      ],
    },
    {
      name: 'makes a done one, from a checked line',
      args: {
        id: IDS.createdDone,
        parent_item_id: IDS.createParent,
        title: 'العقد',
        body: 'اتمضى',
        status: 'done',
        sort_key: 'a2',
      },
      after: [
        {
          workspace_id: IDS.createWorkspace,
          project_id: IDS.createProject,
          parent_item_id: IDS.createParent,
          type: 'task',
          title: 'العقد',
          body: 'اتمضى',
          status: 'done',
          completed_at: moment,
          sort_key: 'a2',
        },
      ],
    },
    {
      name: 'refuses an empty title',
      args: { id: IDS.moved, parent_item_id: IDS.createParent, title: ' ', sort_key: 'a3' },
    },
    {
      name: 'refuses a missing sort key',
      args: { id: IDS.moved, parent_item_id: IDS.createParent, title: 'الدهان' },
    },
  ],
  'items.setParent': [
    givenWorkspace(IDS.moveWorkspace),
    givenTask(IDS.moveWorkspace, IDS.moveParent),
    givenTask(IDS.moveWorkspace, IDS.moved, { title: 'اطلب الديكور' }),
    {
      name: 'puts it under a parent',
      args: { id: IDS.moved, parent_item_id: IDS.moveParent },
      after: [{ parent_item_id: IDS.moveParent }],
    },
    {
      name: 'changes nothing the second time',
      args: { id: IDS.moved, parent_item_id: IDS.moveParent },
      after: [],
    },
    {
      name: 'makes it a top item again',
      args: { id: IDS.moved, parent_item_id: null },
      after: [{ parent_item_id: null }],
    },
    {
      name: 'puts it back under its parent, as the undo does',
      args: { id: IDS.moved, parent_item_id: IDS.moveParent, restore: true },
      after: [{ parent_item_id: IDS.moveParent }],
    },
    { name: 'refuses a parent that is no id', args: { id: IDS.moved, parent_item_id: 'x' } },
    {
      name: 'refuses restore as false',
      args: { id: IDS.moved, parent_item_id: null, restore: false },
    },
  ],
});

/** The runs of `items.complete` with its subtasks, after the ones of the item alone. */
export const completeSubtaskRuns = (moment: string): readonly Run[] => [
  givenWorkspace(IDS.completeWorkspace),
  givenTask(IDS.completeWorkspace, IDS.completeParent),
  givenTask(IDS.completeWorkspace, IDS.completeChild, { parent_item_id: IDS.completeParent }),
  givenTask(IDS.completeWorkspace, IDS.completeGrandchild, {
    parent_item_id: IDS.completeChild,
    status: 'in_progress',
  }),
  {
    name: 'completes the open subtasks at every depth with the item',
    args: { id: IDS.completeParent, subtasks: true },
    after: [
      { status: 'done', completed_at: moment },
      { status: 'done', completed_at: moment },
      { status: 'done', completed_at: moment },
    ],
  },
  { name: 'refuses subtasks as text', args: { id: IDS.completeParent, subtasks: 'yes' } },
];

// The cases of the Repo contract, with their own small checks: `commands/contract.ts` imports this file.

function check(actual: Json | undefined, expected: Json, what: string) {
  if (actual !== undefined && isSame(actual, expected)) return;
  throw new Error(`${what}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`);
}

async function refused(work: () => Promise<unknown>, code: string, field: string, what: string) {
  const error = await work().then(
    () => undefined,
    (reason: unknown) => reason,
  );
  check(
    error instanceof CommandError ? [error.code, error.fields.at(-1) ?? ''] : 'no refusal',
    [code, field],
    what,
  );
}

const runAs = (bench: ContractBench, command: AnyCommand, args: Json) =>
  bench.transact((repo) =>
    executeCommand(command, args, { repo, session: bench.session, now: new Date() }),
  );

/** Undoes what a command changed as the undo engine does (02 §5.4): backwards, each inverse checked like an upload. */
async function undo(bench: ContractBench, command: AnyCommand, changes: readonly Change[]) {
  for (const change of [...changes].reverse()) {
    const inverse = command.invert?.(change);
    if (!inverse) throw new Error(`${command.name} cannot undo a change of ${change.entity_type}`);
    const resolved = resolveUpload(inverse, {});
    await runAs(bench, resolved.command, resolved.args);
  }
}

/** A workspace with a chain of tasks, each under the one before: `chain[0]` is the top item. */
async function tasks(bench: ContractBench, length: number, more: Row = {}) {
  const workspace = bench.newId();
  const chain = Array.from({ length }, () => bench.newId());
  await bench.transact(async (repo) => {
    await repo.insert('workspaces', {
      id: workspace,
      name: `Tree ${workspace}`,
      kind: 'business',
      sort_key: 'e0',
    });
    for (const [index, id] of chain.entries()) {
      await repo.insert('items', {
        id,
        workspace_id: workspace,
        parent_item_id: index === 0 ? null : (chain[index - 1] ?? null),
        type: 'task',
        status: 'todo',
        title: `مهمة ${index}`,
        sort_key: 'a0',
        ...more,
      });
    }
  });
  return { workspace, chain };
}

const column = (bench: ContractBench, id: string, name: string) =>
  bench.transact(async (repo) => (await repo.get('items', id))?.[name] ?? null);

export const subtaskCases = (): ContractCase[] => [
  {
    name: '[F4.2] a subtask nests at most 3 levels under its top item, on creation and on a move',
    run: async (bench) => {
      // Top item, then levels 1, 2 and 3.
      const { workspace, chain } = await tasks(bench, 4);
      const [top = '', one = '', , three = ''] = chain;
      const subtask = (parent_item_id: string, id = bench.newId()) =>
        runAs(bench, createSubtask, { id, parent_item_id, title: 'جزء', sort_key: 'a1' });
      await refused(() => subtask(three), 'E_ITEM_PARENT', 'depth', 'a fourth level');
      // At level 3, the last one allowed.
      const leaf = bench.newId();
      await subtask(chain[2] ?? '', leaf);
      check(await column(bench, leaf, 'parent_item_id'), chain[2] ?? '', 'the third level');
      // A top item with one level under it fits under level 2, not under level 3 nor deeper.
      const other = await tasks(bench, 2);
      const [otherTop = ''] = other.chain;
      await bench.transact((repo) => repo.update('items', otherTop, { workspace_id: workspace }));
      await bench.transact((repo) =>
        repo.update('items', other.chain[1] ?? '', { workspace_id: workspace }),
      );
      await refused(
        () => runAs(bench, setParent, { id: otherTop, parent_item_id: three }),
        'E_ITEM_PARENT',
        'depth',
        'a tree moved too deep',
      );
      await refused(
        () => runAs(bench, setParent, { id: otherTop, parent_item_id: chain[2] ?? '' }),
        'E_ITEM_PARENT',
        'depth',
        'a tree of two levels under level 2',
      );
      await runAs(bench, setParent, { id: otherTop, parent_item_id: one });
      check(await column(bench, otherTop, 'parent_item_id'), one, 'moved under level 1');
      // Never under itself or one of its subtasks.
      await refused(
        () => runAs(bench, setParent, { id: top, parent_item_id: three }),
        'E_ITEM_PARENT',
        'cycle',
        'under its own subtask',
      );
      await refused(
        () => runAs(bench, setParent, { id: top, parent_item_id: top }),
        'E_ITEM_PARENT',
        'cycle',
        'under itself',
      );
    },
  },
  {
    name: '[F4.2] only a live task or follow-up of the same workspace holds subtasks',
    run: async (bench) => {
      const { chain } = await tasks(bench, 1);
      const [task = ''] = chain;
      const { chain: elsewhere } = await tasks(bench, 1);
      const { chain: notes } = await tasks(bench, 1, { type: 'note', status: null });
      const [note = ''] = notes;
      const subtask = (parent_item_id: string) =>
        runAs(bench, createSubtask, {
          id: bench.newId(),
          parent_item_id,
          title: 'جزء',
          sort_key: 'a1',
        });
      await refused(() => subtask(note), 'E_ITEM_PARENT', 'type', 'under a note');
      await refused(
        () => runAs(bench, setParent, { id: task, parent_item_id: note }),
        'E_ITEM_PARENT',
        'type',
        'moved under a note',
      );
      await refused(
        () => runAs(bench, setParent, { id: task, parent_item_id: elsewhere[0] ?? '' }),
        'E_ITEM_PARENT',
        'workspace_id',
        'under a task of another workspace',
      );
      await refused(() => subtask(bench.newId()), 'E_NOT_FOUND', 'parent_item_id', 'no parent');
      await refused(
        () => runAs(bench, setParent, { id: bench.newId(), parent_item_id: task }),
        'E_NOT_FOUND',
        'id',
        'no item',
      );
      await bench.transact((repo) =>
        repo.update('items', task, { deleted_at: '2026-12-18T08:00:00.000Z' }),
      );
      await refused(() => subtask(task), 'E_NOT_FOUND', 'parent_item_id', 'a deleted parent');
    },
  },
  {
    name: '[F4.2] a subtask takes the workspace and project of its parent once; one undo deletes it',
    run: async (bench) => {
      const { workspace, chain } = await tasks(bench, 1);
      const [parent = ''] = chain;
      const project = bench.newId();
      await bench.transact(async (repo) => {
        await repo.insert('projects', {
          id: project,
          workspace_id: workspace,
          name: `فرع ${project}`,
          sort_key: 'a0',
        });
        await repo.update('items', parent, { project_id: project });
      });
      // An id in upper case is the same id.
      const id = bench.newId();
      const changes = await runAs(bench, createSubtask, {
        id: id.toUpperCase(),
        parent_item_id: parent.toUpperCase(),
        title: 'اطلب الديكور',
        sort_key: 'a1',
      });
      check(
        await bench.transact(async (repo) => {
          const row = await repo.get('items', id);
          return [row?.['workspace_id'] ?? null, row?.['project_id'] ?? null];
        }),
        [workspace, project],
        'the place of the subtask',
      );
      // Moving the parent out of its project later does not move the subtask: "parent link kept".
      await bench.transact((repo) => repo.update('items', parent, { project_id: null }));
      check(await column(bench, id, 'project_id'), project, 'the subtask keeps its project');
      await undo(bench, createSubtask, changes);
      check((await column(bench, id, 'deleted_at')) !== null, true, 'the undo deletes it');
      await refused(
        () =>
          runAs(bench, createSubtask, {
            id: parent,
            parent_item_id: parent,
            title: 'هو',
            sort_key: 'a1',
          }),
        'E_INVALID_ARGS',
        'id',
        'a subtask with the id of its parent',
      );
    },
  },
  {
    name: '[F4.2-AC10] "أخلّص الباقي؟": yes completes the open subtasks with the item in one group, one undo reopens all',
    run: async (bench) => {
      const { chain } = await tasks(bench, 3);
      const [top = '', child = '', grandchild = ''] = chain;
      const [cancelled, note] = [bench.newId(), bench.newId()];
      const workspace = await column(bench, top, 'workspace_id');
      await bench.transact(async (repo) => {
        await repo.insert('items', {
          id: cancelled,
          workspace_id: workspace,
          parent_item_id: top,
          type: 'task',
          status: 'cancelled',
          title: 'اتلغت',
          sort_key: 'a0',
        });
        await repo.insert('items', {
          id: note,
          workspace_id: workspace,
          parent_item_id: top,
          type: 'note',
          title: 'ملاحظة',
          sort_key: 'a0',
        });
      });
      const statuses = () =>
        Promise.all(
          [top, child, grandchild, cancelled, note].map((id) => column(bench, id, 'status')),
        );
      // No: the item alone.
      const alone = await runAs(bench, completeTask, { id: top });
      check(await statuses(), ['done', 'todo', 'todo', 'cancelled', null], 'the item alone');
      await undo(bench, completeTask, alone);
      const changes = await runAs(bench, completeTask, { id: top, subtasks: true });
      check(changes.length, 3, 'one change per open task');
      check(await statuses(), ['done', 'done', 'done', 'cancelled', null], 'all of the tree');
      await undo(bench, completeTask, changes);
      check(await statuses(), ['todo', 'todo', 'todo', 'cancelled', null], 'after the undo');
      check(await column(bench, child, 'completed_at'), null, 'the moment is cleared');
    },
  },
  {
    name: '[F4.2] a move under another parent is undone by a move back',
    run: async (bench) => {
      const { workspace, chain } = await tasks(bench, 2);
      const [top = '', child = ''] = chain;
      const other = bench.newId();
      await bench.transact((repo) =>
        repo.insert('items', {
          id: other,
          workspace_id: workspace,
          type: 'follow_up',
          status: 'waiting',
          title: 'تابع مع حسن',
          sort_key: 'a0',
        }),
      );
      const changes = await runAs(bench, setParent, { id: child, parent_item_id: other });
      check(await column(bench, child, 'parent_item_id'), other, 'under the follow-up');
      await undo(bench, setParent, changes);
      check(await column(bench, child, 'parent_item_id'), top, 'back under its parent');
      const detached = await runAs(bench, setParent, { id: child, parent_item_id: null });
      check(await column(bench, child, 'parent_item_id'), null, 'a top item');
      await undo(bench, setParent, detached);
      check(await column(bench, child, 'parent_item_id'), top, 'back again');
    },
  },
  {
    name: '[F4.2] a link across workspaces left by a project move: its undo gives it back, a new one is refused',
    run: async (bench) => {
      // P and C in project X; P leaves the project, then X moves to another workspace and takes C along.
      const { workspace, chain } = await tasks(bench, 2);
      const [parent = '', child = ''] = chain;
      const [project, to] = [bench.newId(), bench.newId()];
      await bench.transact(async (repo) => {
        await repo.insert('workspaces', {
          id: to,
          name: `Tree ${to}`,
          kind: 'business',
          sort_key: 'e1',
        });
        await repo.insert('projects', {
          id: project,
          workspace_id: workspace,
          name: `فرع ${project}`,
          sort_key: 'a0',
        });
        for (const id of chain) await repo.update('items', id, { project_id: project });
      });
      await runAs(bench, removeProjectItems, { id: project, item_ids: [parent] });
      await runAs(bench, moveProject, { id: project, workspace_id: to });
      check(await column(bench, child, 'workspace_id'), to, 'the subtask moved with the project');
      check(
        await column(bench, child, 'parent_item_id'),
        parent,
        'under a parent of the old workspace',
      );
      // Taken out and put back by the undo.
      const changes = await runAs(bench, setParent, { id: child, parent_item_id: null });
      await undo(bench, setParent, changes);
      check(await column(bench, child, 'parent_item_id'), parent, 'the undo gives the link back');
      // The owner cannot make such a link anew.
      await runAs(bench, setParent, { id: child, parent_item_id: null });
      await refused(
        () => runAs(bench, setParent, { id: child, parent_item_id: parent }),
        'E_ITEM_PARENT',
        'workspace_id',
        'a new link to another workspace',
      );
    },
  },
  {
    name: '[F4.2-AC10] "complete the rest" with ids in upper case completes the same tree',
    run: async (bench) => {
      // Ids with letters in them, which the ids of a bench may not have.
      const lettered = () => bench.newId().replace(/^.{8}/, 'abcdefab');
      const workspace = bench.newId();
      const [top, child] = [lettered(), lettered()];
      await bench.transact(async (repo) => {
        await repo.insert('workspaces', {
          id: workspace,
          name: `Tree ${workspace}`,
          kind: 'business',
          sort_key: 'e0',
        });
        for (const [id, parent_item_id] of [
          [top, null],
          [child, top],
        ] as const) {
          await repo.insert('items', {
            id,
            workspace_id: workspace,
            parent_item_id,
            type: 'task',
            status: 'todo',
            title: 'مهمة',
            sort_key: 'a0',
          });
        }
      });
      await runAs(bench, completeTask, { id: top.toUpperCase(), subtasks: true });
      check(
        [await column(bench, top, 'status'), await column(bench, child, 'status')],
        ['done', 'done'],
        'the item and its subtask',
      );
    },
  },
];
