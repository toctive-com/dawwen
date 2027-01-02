// SPDX-License-Identifier: AGPL-3.0-only
// What every Repo must do, so that a command gives the same result on a device and on the server (ADR-02). It needs no
// test runner, so it also runs inside the app on a real device, on the database that the app uses.
import { briefCases, briefRuns } from '../briefs/contract.js';
import { CONTRACT_COMMAND_ID, captureRuns } from '../capture/contract.js';
import { CONTRACT_DEVICE_ID, focusCases, focusRuns } from '../focus/contract.js';
import { itemCases, itemRuns } from '../items/contract.js';
import { itemCreateRuns } from '../items/create-contract.js';
import { postponeCases, postponeRuns } from '../items/postpone-contract.js';
import { recurrenceRuns } from '../items/recurrence-contract.js';
import { completeSubtaskRuns, subtaskCases, subtaskRuns } from '../items/subtask-contract.js';
import { notificationCases, notificationRuns } from '../notifications/contract.js';
import { personCases, personRuns } from '../people/contract.js';
import { reminderCases, reminderRuns } from '../reminders/contract.js';
import { deleteProject, moveProject } from '../project-commands.js';
import { tagCases, tagRuns } from '../tags/contract.js';
import type { AnyCommand, Change, Session } from './define.js';
import { CommandError, type CommandErrorCode } from './errors.js';
import { executeCommand, isSame } from './execute.js';
import { COMMANDS, resolveUpload } from './registry.js';
import { givenRow } from './given.js';
import type { Json, Repo, Row, Where } from './repo.js';

/**
 * A fresh database for one run of the cases, never the one with the user's data. It has one tenant, its user, and the
 * settings of the user: Arabic, Africa/Cairo, theme `system`. The user is the author of every row.
 */
export interface ContractBench {
  session: Session;
  newId: () => string;
  /** Waits until a new row would get a later time. */
  tick: () => Promise<void>;
  /** Runs the work in one transaction, and rolls it back when the work fails. */
  transact: <T>(work: (repo: Repo) => Promise<T>) => Promise<T>;
}

export interface ContractCase {
  name: string;
  run: (bench: ContractBench) => Promise<void>;
}

const moment = '2026-12-19T10:00:00.123Z';
const INSTANT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

const text = (value: Json | undefined) => (typeof value === 'string' ? value : '');

function check(actual: Json | undefined, expected: Json | undefined, what: string) {
  if (
    actual === undefined || expected === undefined ? actual === expected : isSame(actual, expected)
  ) {
    return;
  }
  throw new Error(`${what}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`);
}

/** Compares only the expected columns. */
function checkRow(actual: Row | undefined, expected: Row) {
  if (!actual) throw new Error('The row does not exist');
  for (const [column, value] of Object.entries(expected)) check(actual[column], value, column);
}

async function refused(work: () => Promise<unknown>, code?: CommandErrorCode) {
  const error = await work().then(
    () => undefined,
    (reason: unknown) => reason ?? 'nothing',
  );
  if (error === undefined) throw new Error('It was not refused');
  if (code) check(error instanceof CommandError ? error.code : 'another error', code, 'error');
}

/** The id makes the name unique, so the cases do not disturb each other. */
const workspace = (id: string, more: Row = {}) => ({
  id,
  name: `Shop ${id}`,
  kind: 'business',
  sort_key: 'a0',
  ...more,
});

/** One value of every type that a synced column can have (§3.4.2). */
const VALUES: Row = {
  name_alt: 'محل "النور" 🏪',
  color: 'teal',
  timezone: null,
  capacity_share_pct: 40,
  vocabulary: [
    { term: 'مورد', variants: ['mored', 'supplier'], kind: 'jargon' },
    { term: 'فاتورة', variants: ['invoice'], kind: 'product' },
  ],
  pulse_enabled: false,
  weekend_active: true,
  work_days: [0, 6],
  work_hours: [{ days: [0], start: '09:00', end: '17:00' }],
  archived_at: moment,
  deleted_at: null,
};

/** Runs a command as the user, now. */
const runAs = (bench: ContractBench, command: AnyCommand, args: Json) =>
  bench.transact((repo) =>
    executeCommand(command, args, {
      repo,
      session: bench.session,
      now: new Date(moment),
      commandId: CONTRACT_COMMAND_ID,
    }),
  );

/**
 * Undoes what a command changed as the undo engine does (02 §5.4): backwards, each inverse checked like an upload, and
 * a change whose inverse is `null` left to another one of the group.
 */
async function undo(bench: ContractBench, command: AnyCommand, changes: readonly Change[]) {
  for (const change of [...changes].reverse()) {
    const inverse = command.invert?.(change);
    if (inverse === null) continue;
    if (!inverse) throw new Error(`${command.name} cannot undo a change of ${change.entity_type}`);
    const resolved = resolveUpload(inverse, {});
    await runAs(bench, resolved.command, resolved.args);
  }
}

/** A workspace with a project of `count` items: open, closed and deleted ones. */
async function projectWithItems(bench: ContractBench, count: number) {
  const { newId, transact } = bench;
  const [from, to, group, project] = [newId(), newId(), newId(), newId()];
  const items = Array.from({ length: count }, () => newId());
  await transact(async (repo) => {
    await repo.insert('workspaces', workspace(from));
    await repo.insert('workspaces', workspace(to));
    await repo.insert('project_groups', {
      id: group,
      workspace_id: from,
      name: 'الفروع',
      sort_key: 'a0',
    });
    await repo.insert('projects', {
      id: project,
      workspace_id: from,
      group_id: group,
      name: 'افتتاح فرع التجمع',
      sort_key: 'a0',
    });
    for (const [index, id] of items.entries()) {
      const done = index % 3 === 1;
      await repo.insert('items', {
        id,
        workspace_id: from,
        project_id: project,
        type: 'task',
        title: `حاجة ${index + 1}`,
        status: done ? 'done' : 'todo',
        completed_at: done ? moment : null,
        sort_key: `a${index}`,
        deleted_at: index % 3 === 2 ? moment : null,
      });
    }
  });
  const itemsOf = (column: string) =>
    transact(async (repo) =>
      Promise.all(items.map(async (id) => (await repo.get('items', id))?.[column] ?? null)),
    );
  return { from, to, group, project, items, itemsOf };
}

/** The commands of projects that need items, which no offline command makes yet (T4.2-03). */
const PROJECT_CASES = (): ContractCase[] => [
  {
    name: '[F4.2-AC3] a project moves to another workspace with its 12 items, and one undo brings all back',
    run: async (bench) => {
      const { from, to, group, project, items, itemsOf } = await projectWithItems(bench, 12);
      const changes = await runAs(bench, moveProject, { id: project, workspace_id: to });
      check(changes.length, 1 + items.length, 'changes in one group');
      checkRow(await bench.transact((repo) => repo.get('projects', project)), {
        workspace_id: to,
        group_id: null,
      });
      check(
        await itemsOf('workspace_id'),
        items.map(() => to),
        'workspaces of the items',
      );
      await undo(bench, moveProject, changes);
      checkRow(await bench.transact((repo) => repo.get('projects', project)), {
        workspace_id: from,
        group_id: group,
      });
      check(
        await itemsOf('workspace_id'),
        items.map(() => from),
        'workspaces after the undo',
      );
    },
  },
  {
    name: '[F4.2] a deleted project leaves its items without a project, and its undo puts them back',
    run: async (bench) => {
      const { from, project, items, itemsOf } = await projectWithItems(bench, 4);
      const changes = await runAs(bench, deleteProject, { id: project });
      check(
        await itemsOf('project_id'),
        items.map(() => null),
        'projects of the items',
      );
      check(
        await itemsOf('workspace_id'),
        items.map(() => from),
        'workspaces of the items',
      );
      await undo(bench, deleteProject, changes);
      checkRow(await bench.transact((repo) => repo.get('projects', project)), { deleted_at: null });
      check(
        await itemsOf('project_id'),
        items.map(() => project),
        'projects after the undo',
      );
    },
  },
];

/** What the Repo itself must do. */
export const REPO_CONTRACT: readonly ContractCase[] = [
  {
    name: 'values of every type come back as they were written',
    run: async ({ newId, transact, session }) => {
      const id = newId();
      const row = workspace(id, VALUES);
      await transact((repo) => repo.insert('workspaces', row));
      await transact(async (repo) => {
        const saved = await repo.get('workspaces', id);
        checkRow(saved, row);
        check((await repo.find('workspaces', { id })).length, 1, 'rows');
        // The settings have the decimals.
        const [settings] = await repo.find('user_settings', { user_id: session.userId });
        const place = { location_lat: 30.04, location_lng: 31.24 };
        await repo.update('user_settings', text(settings?.['id']), place);
        checkRow((await repo.find('user_settings', { user_id: session.userId }))[0], place);
      });
    },
  },
  {
    name: 'the Repo fills the tenant, the author and the timestamps',
    run: async ({ newId, transact, session }) => {
      const id = newId();
      const saved = await transact(async (repo) => {
        await repo.insert('workspaces', workspace(id));
        return repo.get('workspaces', id);
      });
      checkRow(saved, { tenant_id: session.tenantId });
      for (const column of ['created_at', 'updated_at']) {
        check(INSTANT.test(text(saved?.[column])), true, `${column} is a moment in UTC`);
      }
      const author = (saved?.['created_by'] ?? {}) as Row;
      checkRow(author, { kind: 'user', user_id: session.userId });
    },
  },
  {
    name: 'an update changes only the given columns, and null empties one',
    run: async ({ newId, tick, transact }) => {
      const id = newId();
      const row = workspace(id, VALUES);
      const patch = { archived_at: null, vocabulary: [], work_hours: null, pulse_enabled: true };
      await transact((repo) => repo.insert('workspaces', row));
      const before = await transact((repo) => repo.get('workspaces', id));
      await tick();
      await transact((repo) => repo.update('workspaces', id, patch));
      const after = await transact((repo) => repo.get('workspaces', id));
      checkRow(after, { ...row, ...patch, created_at: before?.['created_at'] ?? null });
      const isLater = text(after?.['updated_at']) > text(before?.['updated_at']);
      check(isLater, true, 'updated_at is later');
    },
  },
  {
    name: 'find compares all the given columns, also with null, a moment, a number and a boolean',
    run: async ({ newId, transact }) => {
      const [first, second] = [newId(), newId()];
      // Only these two have this key.
      const common = { sort_key: first };
      await transact(async (repo) => {
        await repo.insert('workspaces', workspace(first, { ...common, archived_at: moment }));
        await repo.insert(
          'workspaces',
          workspace(second, { ...common, pulse_enabled: false, capacity_share_pct: 5 }),
        );
      });
      const ids = (where: Where) =>
        transact(async (repo) =>
          (await repo.find('workspaces', { ...common, ...where }))
            .map((row) => row['id'] ?? null)
            .sort(),
        );
      check(await ids({}), [first, second].sort(), 'both');
      check(await ids({ archived_at: moment }), [first], 'by moment');
      check(await ids({ archived_at: null }), [second], 'by null');
      check(await ids({ pulse_enabled: false }), [second], 'by boolean');
      check(await ids({ capacity_share_pct: 5 }), [second], 'by number');
      check(await ids({ name: `Shop ${first}` }), [first], 'by text');
      check(await ids({ pulse_enabled: false, archived_at: moment }), [], 'by both');
    },
  },
  {
    name: 'a row that does not exist is undefined',
    run: async ({ newId, transact }) => {
      for (const lock of [false, true]) {
        const row = await transact((repo) => repo.get('workspaces', newId(), { lock }));
        check(row, undefined, 'row');
      }
    },
  },
  {
    name: 'a refused insert says why, and the transaction goes on',
    run: async ({ newId, transact }) => {
      const [first, second] = [newId(), newId()];
      await transact(async (repo) => {
        const row = workspace(first);
        await repo.insert('workspaces', row);
        await refused(
          () => repo.insert('workspaces', workspace(first, { name: `Other ${first}` })),
          'E_ALREADY_EXISTS',
        );
        const sameName = { name: row.name.toUpperCase() };
        await refused(
          () => repo.insert('workspaces', workspace(second, sameName)),
          'E_CONFLICT_NATURAL_KEY',
        );
        // A deleted row gives its name free.
        await repo.update('workspaces', first, { deleted_at: moment });
        await repo.insert('workspaces', workspace(second, sameName));
      });
      await transact(async (repo) => {
        checkRow(await repo.get('workspaces', first), { name: `Shop ${first}` });
        checkRow(await repo.get('workspaces', second), { deleted_at: null });
      });
    },
  },
  {
    name: '[F4.1-AC2] a natural key compares names after the Arabic fold, also when a row is renamed or restored',
    run: async ({ newId, transact }) => {
      const [first, second, third] = [newId(), newId(), newId()];
      const name = (id: string) => `المطعم ${id}`;
      await transact(async (repo) => {
        await repo.insert('workspaces', workspace(first, { name: name(first) }));
        await refused(
          () => repo.insert('workspaces', workspace(second, { name: `المطعّم  ${first} ` })),
          'E_CONFLICT_NATURAL_KEY',
        );
        await repo.insert('workspaces', workspace(second, { name: name(second) }));
        await refused(
          () => repo.update('workspaces', second, { name: `الـمطعم ${first}` }),
          'E_CONFLICT_NATURAL_KEY',
        );
        // The row may keep its own name in another spelling.
        await repo.update('workspaces', second, { name: `المطعّم ${second}` });
        await repo.update('workspaces', first, { deleted_at: moment });
        await repo.insert('workspaces', workspace(third, { name: name(first) }));
        await refused(
          () => repo.update('workspaces', first, { deleted_at: null }),
          'E_CONFLICT_NATURAL_KEY',
        );
      });
      await transact(async (repo) => {
        checkRow(await repo.get('workspaces', first), { deleted_at: moment });
        checkRow(await repo.get('workspaces', second), { name: `المطعّم ${second}` });
        checkRow(await repo.get('workspaces', third), { name: name(first) });
      });
    },
  },
  {
    name: '[F4.2] a tag name is unique in its workspace, or among the tenant-wide tags',
    run: async ({ newId, transact }) => {
      const [shop, kitchen] = [newId(), newId()];
      const [wide, inShop, inKitchen, again] = [newId(), newId(), newId(), newId()];
      const name = `موردين ${wide}`;
      const tag = (id: string, workspace_id: string | null, more: Row = {}) => ({
        id,
        workspace_id,
        name,
        ...more,
      });
      await transact(async (repo) => {
        await repo.insert('workspaces', workspace(shop));
        await repo.insert('workspaces', workspace(kitchen));
        await repo.insert('tags', tag(wide, null));
        await refused(
          // The same name after the fold of `normalizeArabic`: a shadda and other spaces.
          () => repo.insert('tags', tag(again, null, { name: `مورّدين  ${wide} ` })),
          'E_CONFLICT_NATURAL_KEY',
        );
        // The same name in a workspace, and in another one, is another tag.
        await repo.insert('tags', tag(inShop, shop));
        await repo.insert('tags', tag(inKitchen, kitchen));
        await refused(
          () => repo.update('tags', inKitchen, { workspace_id: shop }),
          'E_CONFLICT_NATURAL_KEY',
        );
        await refused(
          () => repo.update('tags', inKitchen, { workspace_id: null }),
          'E_CONFLICT_NATURAL_KEY',
        );
      });
      await transact(async (repo) => {
        checkRow(await repo.get('tags', inKitchen), { workspace_id: kitchen, name });
        checkRow(await repo.get('tags', wide), { workspace_id: null, deleted_at: null });
      });
    },
  },
  {
    name: 'a transaction reads its own writes, and leaves nothing when it fails',
    run: async ({ newId, transact, session }) => {
      const id = newId();
      const where = { user_id: session.userId };
      const before = await transact((repo) => repo.find('user_settings', where));
      await refused(
        () =>
          transact(async (repo) => {
            await repo.insert('workspaces', workspace(id));
            checkRow(await repo.get('workspaces', id, { lock: true }), { id });
            await repo.update('user_settings', text(before[0]?.['id']), { theme: 'dark' });
            checkRow((await repo.find('user_settings', where))[0], { theme: 'dark' });
            throw new CommandError('E_NOT_FOUND');
          }),
        'E_NOT_FOUND',
      );
      check(await transact((repo) => repo.get('workspaces', id)), undefined, 'row');
      check(await transact((repo) => repo.find('user_settings', where)), before, 'settings');
    },
  },
  {
    name: 'a changed copy does not change the data',
    run: async ({ newId, transact }) => {
      const id = newId();
      const term = (name: string) => ({ term: name, variants: [], kind: 'jargon' });
      const vocabulary = [term('a')];
      const row = workspace(id, { vocabulary });
      await transact(async (repo) => {
        await repo.insert('workspaces', row);
        const copy = await repo.get('workspaces', id);
        (copy?.['vocabulary'] as Json[]).push(term('b'));
        vocabulary.push(term('c'));
        checkRow(await repo.get('workspaces', id), { vocabulary: [term('a')] });
      });
    },
  },
  ...Object.entries({
    'an unknown choice': { kind: 'shop' },
    'a number for a boolean': { pulse_enabled: 1 },
    'a number for a text': { name: 5 },
    'a number for a sort key': { sort_key: 5 },
    'a text for a number': { capacity_share_pct: '40' },
    'a number out of range': { capacity_share_pct: 101 },
    'a fraction for a whole number': { capacity_share_pct: 40.5 },
    'a moment with an offset': { archived_at: '2026-12-19T12:00:00+02:00' },
    'a text that is no moment': { archived_at: 'soon' },
    'a weekday that does not exist': { work_days: [7] },
    'a list with a wrong type': { work_days: ['1'] },
    'one value for a list': { work_days: 1 },
    'null in a required column': { name: null },
    'an unknown column': { nothing: 1 },
  } satisfies Record<string, Row>).map(([what, patch]): ContractCase => ({
    name: `the Repo refuses ${what}`,
    run: async ({ newId, transact }) => {
      const id = newId();
      const row = workspace(id);
      await transact((repo) => repo.insert('workspaces', row));
      await refused(() => transact((repo) => repo.update('workspaces', id, patch)));
      await refused(() =>
        transact((repo) => repo.insert('workspaces', { ...workspace(newId()), ...patch })),
      );
      checkRow(await transact((repo) => repo.get('workspaces', id)), row);
    },
  })),
  {
    name: 'the Repo refuses an unknown table and an unknown column in a search',
    run: async ({ newId, transact }) => {
      await refused(() => transact((repo) => repo.get('nothing', newId())));
      await refused(() => transact((repo) => repo.find('workspaces', { nothing: 1 })));
    },
  },
  ...tagCases(),
  ...itemCases(),
  ...postponeCases(),
  ...subtaskCases(),
  ...PROJECT_CASES(),
  ...personCases(),
  ...notificationCases(),
  ...reminderCases(),
  ...briefCases(),
  ...focusCases(),
];

/** Fixed ids, because the runs are recorded for old clients. One workspace per command, so the lists do not meet. */
const WORKSPACES = {
  created: '01900000-0000-7000-8000-00000000c001',
  personal: '01900000-0000-7000-8000-00000000c002',
  updated: '01900000-0000-7000-8000-00000000c003',
  archived: '01900000-0000-7000-8000-00000000c004',
  unarchived: '01900000-0000-7000-8000-00000000c005',
  reordered: '01900000-0000-7000-8000-00000000c006',
};

/** Fixed ids of the item runs: one workspace and one item per command. */
const ITEMS = {
  statusWorkspace: '01900000-0000-7000-8000-00000000c101',
  status: '01900000-0000-7000-8000-00000000c102',
  completeWorkspace: '01900000-0000-7000-8000-00000000c103',
  complete: '01900000-0000-7000-8000-00000000c104',
  reopenWorkspace: '01900000-0000-7000-8000-00000000c105',
  reopen: '01900000-0000-7000-8000-00000000c106',
  priorityWorkspace: '01900000-0000-7000-8000-00000000c107',
  priority: '01900000-0000-7000-8000-00000000c108',
  lockWorkspace: '01900000-0000-7000-8000-00000000c109',
  locked: '01900000-0000-7000-8000-00000000c10a',
  lock: '01900000-0000-7000-8000-00000000c10b',
  relockWorkspace: '01900000-0000-7000-8000-00000000c10c',
  relocked: '01900000-0000-7000-8000-00000000c10d',
  relock: '01900000-0000-7000-8000-00000000c10e',
};
const earlier = '2026-12-18T08:00:00.000Z';

/** A workspace and an item in it, as a device holds them. */
const givenItem = (workspaceId: string, id: string, item: Row): GivenRun[] => [
  {
    name: 'holds a workspace',
    given: 'workspaces',
    row: { id: workspaceId, name: `Items ${workspaceId}`, kind: 'business', sort_key: 'b0' },
  },
  {
    name: 'holds an item',
    given: 'items',
    row: { id, workspace_id: workspaceId, title: 'كلم المحاسب', sort_key: 'a0', ...item },
  },
];

export interface CommandRun {
  name: string;
  /** Another offline command that the run needs, such as the create before an update. Default: the command itself. */
  command?: string;
  args: Json;
  /** The changed columns, per changed row. Undefined: the command refuses the arguments. */
  after?: Row[];
}

/**
 * A row that the device holds before the commands, as the server synced it down: written through the Repo, not by a
 * command. For a row that no offline command creates, such as an alias that only the server writes, or one that is
 * shorter to give than to make, such as the item of a status run. It may name only rows that other `given` runs make,
 * because a recorded set writes all of them first (`old-clients.ts`).
 */
export interface GivenRun {
  name: string;
  given: string;
  row: Row & { id: string };
}

export type Run = CommandRun | GivenRun;

export { givenRow, SESSION_USER } from './given.js';

export const isGiven = (run: Run): run is GivenRun => Object.hasOwn(run, 'given');

/** Fixed ids of the project runs (F4.2, T4.2-03): one workspace per command, and the places in it. */
const PLACES = {
  workspace: (n: number) => `01900000-0000-7000-8000-00000000c4${n.toString(16).padStart(2, '0')}`,
  group: (n: number) => `01900000-0000-7000-8000-00000000c5${n.toString(16).padStart(2, '0')}`,
  project: (n: number) => `01900000-0000-7000-8000-00000000c6${n.toString(16).padStart(2, '0')}`,
  item: (n: number) => `01900000-0000-7000-8000-00000000c7${n.toString(16).padStart(2, '0')}`,
  tag: (n: number) => `01900000-0000-7000-8000-00000000c8${n.toString(16).padStart(2, '0')}`,
  link: (n: number) => `01900000-0000-7000-8000-00000000c9${n.toString(16).padStart(2, '0')}`,
};

/** The workspace, group and project that a project run starts from. */
function placesOf(n: number, { group = false, project = false } = {}): Run[] {
  const workspace_id = PLACES.workspace(n);
  const sort_key = `a${n}`;
  const name = `فرع ${n}`;
  return [
    {
      name: 'starts from a new workspace',
      command: 'workspace.create',
      args: { id: workspace_id, name, sort_key },
      after: [{ name, sort_key, kind: 'business' }],
    },
    ...(group
      ? [
          {
            name: 'and a group in it',
            command: 'project_group.create',
            args: { id: PLACES.group(n), workspace_id, name: 'الفروع', sort_key: 'a0' },
            after: [{ workspace_id, name: 'الفروع', sort_key: 'a0' }],
          },
        ]
      : []),
    ...(project
      ? [
          {
            name: 'and a project in it',
            command: 'project.create',
            args: {
              id: PLACES.project(n),
              workspace_id,
              group_id: group ? PLACES.group(n) : null,
              name: 'افتتاح فرع التجمع',
              sort_key: 'a0',
            },
            after: [
              {
                workspace_id,
                group_id: group ? PLACES.group(n) : null,
                name: 'افتتاح فرع التجمع',
                sort_key: 'a0',
              },
            ],
          },
        ]
      : []),
  ];
}

/** Rows that the device holds, as the server synced them down, for the runs that need items or deleted rows. */
const given = (name: string, table: string, row: Row & { id: string }): GivenRun => ({
  name,
  given: table,
  row,
});
const givenWorkspace = (n: number) =>
  given('holds a workspace', 'workspaces', {
    id: PLACES.workspace(n),
    name: `فرع ${n}`,
    kind: 'business',
    sort_key: `a${n}`,
  });

const PROJECT_RUNS: Readonly<Record<string, readonly Run[]>> = {
  'project_group.create': [
    ...placesOf(1),
    {
      name: 'makes a group of the workspace',
      args: {
        id: PLACES.group(1),
        workspace_id: PLACES.workspace(1),
        name: ' التسويق ',
        sort_key: 'a1',
      },
      after: [{ workspace_id: PLACES.workspace(1), name: 'التسويق', sort_key: 'a1' }],
    },
    {
      name: 'refuses an empty name',
      args: {
        id: PLACES.group(0x11),
        workspace_id: PLACES.workspace(1),
        name: ' ',
        sort_key: 'a2',
      },
    },
  ],
  'project_group.update': [
    ...placesOf(2, { group: true }),
    {
      name: 'renames it and changes its place',
      args: { id: PLACES.group(2), patch: { name: 'الفروع الجديدة', sort_key: 'a0V' } },
      after: [{ name: 'الفروع الجديدة', sort_key: 'a0V' }],
    },
    { name: 'refuses an empty change', args: { id: PLACES.group(2), patch: {} } },
  ],
  'project_group.delete': [
    ...placesOf(3, { group: true, project: true }),
    {
      name: 'ungroups its projects and deletes it',
      args: { id: PLACES.group(3) },
      after: [{ group_id: null }, { deleted_at: moment }],
    },
    givenWorkspace(14),
    given('holds a group', 'project_groups', {
      id: PLACES.group(14),
      workspace_id: PLACES.workspace(14),
      name: 'الفروع',
      sort_key: 'a0',
    }),
    given('holds a deleted project in it', 'projects', {
      id: PLACES.project(14),
      workspace_id: PLACES.workspace(14),
      group_id: PLACES.group(14),
      name: 'حملة قديمة',
      sort_key: 'a0',
      deleted_at: earlier,
    }),
    {
      name: 'leaves a deleted project in the group',
      args: { id: PLACES.group(14) },
      after: [{ deleted_at: moment }],
    },
    {
      name: 'whose restore leaves the deleted group',
      command: 'project.restore',
      args: { id: PLACES.project(14) },
      after: [{ deleted_at: null, group_id: null }],
    },
  ],
  'project_group.restore': [
    ...placesOf(4, { group: true }),
    {
      name: 'deletes it',
      command: 'project_group.delete',
      args: { id: PLACES.group(4) },
      after: [{ deleted_at: moment }],
    },
    { name: 'brings it back', args: { id: PLACES.group(4) }, after: [{ deleted_at: null }] },
  ],
  'project.create': [
    ...placesOf(5, { group: true }),
    {
      name: 'makes a project with the given fields',
      args: {
        id: PLACES.project(5),
        workspace_id: PLACES.workspace(5),
        group_id: PLACES.group(5),
        name: ' افتتاح فرع التجمع ',
        description: 'الديكور والتراخيص',
        color: 'teal',
        start_date: '2027-01-01',
        target_date: '2027-03-31',
        sort_key: 'a1',
      },
      after: [
        {
          workspace_id: PLACES.workspace(5),
          group_id: PLACES.group(5),
          name: 'افتتاح فرع التجمع',
          description: 'الديكور والتراخيص',
          color: 'teal',
          start_date: '2027-01-01',
          target_date: '2027-03-31',
          sort_key: 'a1',
        },
      ],
    },
    {
      name: 'refuses an unknown status',
      args: {
        id: PLACES.project(0x15),
        workspace_id: PLACES.workspace(5),
        name: 'مشروع',
        status: 'stopped',
        sort_key: 'a2',
      },
    },
  ],
  'project.update': [
    ...placesOf(6, { project: true }),
    {
      name: 'changes only the given fields that differ',
      args: {
        id: PLACES.project(6),
        patch: { name: 'افتتاح فرع التجمع', description: 'التراخيص', target_date: '2027-02-01' },
      },
      after: [{ description: 'التراخيص', target_date: '2027-02-01' }],
    },
    {
      name: 'empties a field',
      args: { id: PLACES.project(6), patch: { target_date: null } },
      after: [{ target_date: null }],
    },
    {
      name: 'refuses a change of workspace',
      args: { id: PLACES.project(6), patch: { workspace_id: PLACES.workspace(5) } },
    },
  ],
  'project.setStatus': [
    ...placesOf(7, { project: true }),
    {
      name: 'pauses it',
      args: { id: PLACES.project(7), status: 'paused' },
      after: [{ status: 'paused' }],
    },
    {
      name: 'changes nothing the second time',
      args: { id: PLACES.project(7), status: 'paused' },
      after: [],
    },
    { name: 'refuses an unknown status', args: { id: PLACES.project(7), status: 'stopped' } },
  ],
  'project.regroup': [
    ...placesOf(8, { group: true, project: true }),
    {
      name: 'takes it out of its group',
      args: { id: PLACES.project(8), group_id: null },
      after: [{ group_id: null }],
    },
    {
      name: 'puts it in again',
      args: { id: PLACES.project(8), group_id: PLACES.group(8) },
      after: [{ group_id: PLACES.group(8) }],
    },
  ],
  'project.move': [
    ...placesOf(9, { group: true, project: true }),
    ...placesOf(10, { group: true }),
    {
      name: 'moves it to the other workspace and its group',
      args: {
        id: PLACES.project(9),
        workspace_id: PLACES.workspace(10),
        group_id: PLACES.group(10),
      },
      after: [{ workspace_id: PLACES.workspace(10), group_id: PLACES.group(10) }],
    },
    {
      name: 'moves it back, without a group',
      args: { id: PLACES.project(9), workspace_id: PLACES.workspace(9) },
      after: [{ workspace_id: PLACES.workspace(9), group_id: null }],
    },
    givenWorkspace(15),
    givenWorkspace(16),
    given('holds a group in the first', 'project_groups', {
      id: PLACES.group(15),
      workspace_id: PLACES.workspace(15),
      name: 'الفروع',
      sort_key: 'a0',
    }),
    given('holds a project in it', 'projects', {
      id: PLACES.project(15),
      workspace_id: PLACES.workspace(15),
      group_id: PLACES.group(15),
      name: 'افتتاح فرع التجمع',
      sort_key: 'a0',
    }),
    given('holds a tag of the first workspace', 'tags', {
      id: PLACES.tag(15),
      workspace_id: PLACES.workspace(15),
      name: 'موردين',
    }),
    given('holds an item of the project', 'items', {
      id: PLACES.item(15),
      workspace_id: PLACES.workspace(15),
      project_id: PLACES.project(15),
      type: 'task',
      status: 'todo',
      title: 'كلم المقاول',
      sort_key: 'a0',
    }),
    given('with the tag', 'item_tags', {
      id: PLACES.link(15),
      item_id: PLACES.item(15),
      tag_id: PLACES.tag(15),
    }),
    {
      name: 'takes the tag of the old workspace off the item, and moves both',
      args: { id: PLACES.project(15), workspace_id: PLACES.workspace(16) },
      after: [
        { deleted_at: moment },
        { workspace_id: PLACES.workspace(16), group_id: null },
        { workspace_id: PLACES.workspace(16) },
      ],
    },
    {
      name: 'does not put the tag back while it does not fit',
      command: 'tags.apply',
      args: { link_id: PLACES.link(15) },
      after: [],
    },
    {
      name: 'the old group is deleted',
      command: 'project_group.delete',
      args: { id: PLACES.group(15) },
      after: [{ deleted_at: moment }],
    },
    {
      name: 'moves back without the group that is gone',
      args: {
        id: PLACES.project(15),
        workspace_id: PLACES.workspace(15),
        group_id: PLACES.group(15),
        missing_group: 'ungroup',
      },
      after: [{ workspace_id: PLACES.workspace(15) }, { workspace_id: PLACES.workspace(15) }],
    },
    {
      name: 'puts the tag back, now that it fits',
      command: 'tags.apply',
      args: { link_id: PLACES.link(15) },
      after: [{ deleted_at: null }],
    },
  ],

  'project.delete': [
    ...placesOf(11, { project: true }),
    { name: 'deletes it', args: { id: PLACES.project(11) }, after: [{ deleted_at: moment }] },
  ],
  'project.restore': [
    ...placesOf(12, { project: true }),
    {
      name: 'deletes it',
      command: 'project.delete',
      args: { id: PLACES.project(12) },
      after: [{ deleted_at: moment }],
    },
    { name: 'brings it back', args: { id: PLACES.project(12) }, after: [{ deleted_at: null }] },
  ],
  'project.removeItems': [
    {
      name: 'holds a workspace',
      given: 'workspaces',
      row: { id: PLACES.workspace(13), name: 'فرع 13', kind: 'business', sort_key: 'a13' },
    },
    {
      name: 'holds a project',
      given: 'projects',
      row: {
        id: PLACES.project(13),
        workspace_id: PLACES.workspace(13),
        name: 'افتتاح فرع التجمع',
        sort_key: 'a0',
      },
    },
    {
      name: 'holds an item of the project',
      given: 'items',
      row: {
        id: PLACES.item(13),
        workspace_id: PLACES.workspace(13),
        project_id: PLACES.project(13),
        type: 'task',
        status: 'todo',
        title: 'كلم المقاول',
        sort_key: 'a0',
      },
    },
    {
      name: 'takes the item out of the project',
      args: { id: PLACES.project(13), item_ids: [PLACES.item(13)] },
      after: [{ project_id: null }],
    },
    {
      name: 'changes nothing the second time',
      args: { id: PLACES.project(13), item_ids: [PLACES.item(13)] },
      after: [],
    },
    {
      name: 'puts it back, the project being live',
      command: 'project.restore',
      args: { id: PLACES.project(13), item_ids: [PLACES.item(13)] },
      after: [{ project_id: PLACES.project(13) }],
    },
    { name: 'refuses no items', args: { id: PLACES.project(13), item_ids: [] } },
  ],
};

/** For every command that runs offline: what it must change. Each run starts from what the one before it left. */
export const COMMAND_RUNS: Readonly<Record<string, readonly Run[]>> = {
  'settings.update': [
    {
      name: 'changes the given fields',
      args: { group: 'general', patch: { locale: 'en', theme: 'system', numerals: 'arab' } },
      after: [{ locale: 'en', numerals: 'arab' }],
    },
    {
      name: 'changes nothing the second time',
      args: { group: 'general', patch: { locale: 'en' } },
      after: [],
    },
    {
      name: 'fills an empty field',
      args: { group: 'general', patch: { address_gender: 'f' } },
      after: [{ address_gender: 'f' }],
    },
    {
      name: 'empties it again',
      args: { group: 'general', patch: { address_gender: null } },
      after: [{ address_gender: null }],
    },
    {
      name: 'refuses an unknown language',
      args: { group: 'general', patch: { locale: 'xx' } },
    },
    {
      name: 'adds a field to a group',
      args: { group: 'time_prefs', patch: { week_start: 0 } },
      after: [{ time_prefs: { v: 1, week_start: 0 } }],
    },
    {
      name: 'keeps the other fields of the group',
      args: { group: 'time_prefs', patch: { work_days: [0, 1] } },
      after: [{ time_prefs: { v: 1, week_start: 0, work_days: [0, 1] } }],
    },
    {
      name: 'goes back to the default',
      args: { group: 'time_prefs', patch: { week_start: null } },
      after: [{ time_prefs: { v: 1, work_days: [0, 1] } }],
    },
    {
      name: 'changes one field inside another',
      args: { group: 'religious_prefs', patch: { features: { jumuah_block: false } } },
      after: [{ religious_prefs: { v: 1, features: { jumuah_block: false } } }],
    },
    {
      name: 'refuses the settings that need a fresh sign-in',
      args: { group: 'security_prefs', patch: { app_lock: false } },
    },
  ],
  'workspace.create': [
    {
      name: 'makes a business with the given fields',
      args: {
        id: WORKSPACES.created,
        name: ' مطعم زايد ',
        name_alt: 'Zayed Kitchen',
        color: 'orange',
        vocabulary: [{ term: 'المورد', variants: ['el mored'], kind: 'jargon' }],
        sort_key: 'a1',
      },
      after: [
        {
          name: 'مطعم زايد',
          name_alt: 'Zayed Kitchen',
          color: 'orange',
          vocabulary: [{ term: 'المورد', variants: ['el mored'], kind: 'jargon' }],
          sort_key: 'a1',
          kind: 'business',
        },
      ],
    },
    {
      name: 'refuses a Personal one',
      args: { id: WORKSPACES.personal, name: 'شخصي تاني', sort_key: 'a2', kind: 'personal' },
    },
  ],
  'workspace.update': [
    {
      name: 'starts from a new workspace',
      command: 'workspace.create',
      args: { id: WORKSPACES.updated, name: 'المصنع', sort_key: 'a2' },
      after: [{ name: 'المصنع', sort_key: 'a2', kind: 'business' }],
    },
    {
      name: 'changes only the given fields that differ',
      args: {
        id: WORKSPACES.updated,
        patch: { name: 'المصنع', color: 'blue', work_days: [0, 1, 2], timezone: 'Asia/Dubai' },
      },
      after: [{ color: 'blue', work_days: [0, 1, 2], timezone: 'Asia/Dubai' }],
    },
    {
      name: 'empties a field',
      args: { id: WORKSPACES.updated, patch: { timezone: null } },
      after: [{ timezone: null }],
    },
    {
      name: 'refuses a change of kind',
      args: { id: WORKSPACES.updated, patch: { kind: 'personal' } },
    },
  ],
  'workspace.archive': [
    {
      name: 'starts from a new workspace',
      command: 'workspace.create',
      args: { id: WORKSPACES.archived, name: 'الفرع القديم', sort_key: 'a3' },
      after: [{ name: 'الفرع القديم', sort_key: 'a3', kind: 'business' }],
    },
    {
      name: 'sets the moment',
      args: { id: WORKSPACES.archived },
      after: [{ archived_at: moment }],
    },
    {
      name: 'changes nothing the second time',
      args: { id: WORKSPACES.archived },
      after: [],
    },
  ],
  'workspace.unarchive': [
    {
      name: 'starts from an archived workspace',
      command: 'workspace.create',
      args: { id: WORKSPACES.unarchived, name: 'الفرع الجديد', sort_key: 'a4' },
      after: [{ name: 'الفرع الجديد', sort_key: 'a4', kind: 'business' }],
    },
    {
      name: 'archives it',
      command: 'workspace.archive',
      args: { id: WORKSPACES.unarchived },
      after: [{ archived_at: moment }],
    },
    {
      name: 'clears the moment',
      args: { id: WORKSPACES.unarchived },
      after: [{ archived_at: null }],
    },
  ],
  'workspace.reorder': [
    {
      name: 'starts from a new workspace',
      command: 'workspace.create',
      args: { id: WORKSPACES.reordered, name: 'المخزن', sort_key: 'a5' },
      after: [{ name: 'المخزن', sort_key: 'a5', kind: 'business' }],
    },
    {
      name: 'moves it',
      args: { id: WORKSPACES.reordered, sort_key: 'a0V' },
      after: [{ sort_key: 'a0V' }],
    },
    {
      name: 'refuses a key with other signs',
      args: { id: WORKSPACES.reordered, sort_key: 'a 0' },
    },
  ],
  'items.setStatus': [
    ...givenItem(ITEMS.statusWorkspace, ITEMS.status, { type: 'task', status: 'inbox' }),
    {
      name: 'triages an unfiled task',
      args: { id: ITEMS.status, status: 'todo' },
      after: [{ status: 'todo' }],
    },
    {
      name: 'sets the moment of completion',
      args: { id: ITEMS.status, status: 'done' },
      after: [{ status: 'done', completed_at: moment }],
    },
    {
      name: 'changes nothing the second time',
      args: { id: ITEMS.status, status: 'done', completed_at: earlier },
      after: [],
    },
    {
      name: 'clears the moment when it leaves done',
      args: { id: ITEMS.status, status: 'waiting' },
      after: [{ status: 'waiting', completed_at: null }],
    },
    {
      name: 'brings back a moment of completion',
      args: { id: ITEMS.status, status: 'done', completed_at: earlier },
      after: [{ status: 'done', completed_at: earlier }],
    },
    {
      name: 'refuses a moment without done',
      args: { id: ITEMS.status, status: 'todo', completed_at: earlier },
    },
    {
      name: 'refuses an unknown status',
      args: { id: ITEMS.status, status: 'blocked' },
    },
  ],
  'items.complete': [
    ...givenItem(ITEMS.completeWorkspace, ITEMS.complete, { type: 'task', status: 'todo' }),
    {
      name: 'sets done and the moment',
      args: { id: ITEMS.complete },
      after: [{ status: 'done', completed_at: moment }],
    },
    {
      name: 'changes nothing the second time',
      args: { id: ITEMS.complete },
      after: [],
    },

    ...completeSubtaskRuns(moment),
  ],
  'items.reopen': [
    ...givenItem(ITEMS.reopenWorkspace, ITEMS.reopen, {
      type: 'follow_up',
      status: 'done',
      completed_at: earlier,
    }),
    {
      name: 'sets todo and clears the moment',
      args: { id: ITEMS.reopen },
      after: [{ status: 'todo', completed_at: null }],
    },
    {
      name: 'changes nothing the second time',
      args: { id: ITEMS.reopen },
      after: [],
    },
  ],
  'items.setPriority': [
    ...givenItem(ITEMS.priorityWorkspace, ITEMS.priority, { type: 'note' }),
    {
      name: 'sets it as it is, and locks it',
      args: { id: ITEMS.priority, priority: 1 },
      after: [
        { item_id: ITEMS.priority, field: 'priority', locked_at: moment, locked_by: 'user' },
        { priority: 1 },
      ],
    },
    {
      name: 'unsets it under the same lock',
      args: { id: ITEMS.priority, priority: null },
      after: [{ priority: null }],
    },
    {
      name: 'refuses a priority out of range',
      args: { id: ITEMS.priority, priority: 5 },
    },
    {
      name: 'refuses a priority as text',
      args: { id: ITEMS.priority, priority: '1' },
    },
  ],
  'items.unlockField': [
    ...givenItem(ITEMS.lockWorkspace, ITEMS.locked, { type: 'task', status: 'todo' }),
    {
      name: 'holds a lock',
      given: 'item_field_locks',
      row: { id: ITEMS.lock, item_id: ITEMS.locked, field: 'priority', locked_at: earlier },
    },
    {
      name: 'sets the moment',
      args: { lock_id: ITEMS.lock },
      after: [{ unlocked_at: moment }],
    },
    {
      name: 'changes nothing the second time',
      args: { lock_id: ITEMS.lock },
      after: [],
    },
  ],
  'items.lockField': [
    ...givenItem(ITEMS.relockWorkspace, ITEMS.relocked, { type: 'task', status: 'todo' }),
    {
      name: 'holds an unlocked field',
      given: 'item_field_locks',
      row: {
        id: ITEMS.relock,
        item_id: ITEMS.relocked,
        field: 'priority',
        locked_at: earlier,
        unlocked_at: earlier,
      },
    },
    {
      name: 'clears the moment and locks it again',
      args: { lock_id: ITEMS.relock },
      after: [{ locked_at: moment, unlocked_at: null }],
    },
    {
      name: 'changes nothing the second time',
      args: { lock_id: ITEMS.relock },
      after: [],
    },
  ],
  ...tagRuns(moment),
  ...itemRuns(moment),
  ...itemCreateRuns(moment),
  ...postponeRuns(moment),
  ...subtaskRuns(moment),
  ...PROJECT_RUNS,
  ...personRuns(moment),
  ...captureRuns(moment),
  ...notificationRuns(moment),
  ...reminderRuns(),
  ...briefRuns(moment),
  ...recurrenceRuns(moment),
  ...focusRuns(moment),
};

export { CONTRACT_DEVICE_ID, CONTRACT_OTHER_DEVICE_ID } from '../focus/contract.js';

/** The same commands with the same arguments must change the same on every Repo. */
export const COMMAND_CONTRACT: readonly ContractCase[] = COMMANDS.filter(
  ({ clientCallable }) => clientCallable,
).map((command) => ({
  name: command.name,
  run: async ({ session, transact }) => {
    const runs = COMMAND_RUNS[command.name] ?? [];
    if (runs.length === 0) throw new Error(`Add ${command.name} to COMMAND_RUNS`);
    for (const run of runs) {
      if (isGiven(run)) {
        const row = givenRow(run.row, session);
        await transact((repo) => repo.insert(run.given, row));
        checkRow(await transact((repo) => repo.get(run.given, row.id)), row);
        continue;
      }
      const { name, command: other, args, after } = run;
      const step = other ? COMMANDS.find((known) => known.name === other) : command;
      if (!step?.clientCallable) throw new Error(`${name}: ${other ?? ''} is no offline command`);
      const execute = () =>
        transact((repo) =>
          executeCommand(step, args, {
            repo,
            session,
            now: new Date(moment),
            commandId: CONTRACT_COMMAND_ID,
            deviceId: CONTRACT_DEVICE_ID,
          }),
        );
      if (!after) {
        await refused(execute, 'E_INVALID_ARGS');
        continue;
      }
      const changes: Change[] = await execute();
      check(
        changes.map((change) => change.after),
        after,
        name,
      );
      for (const { entity_type, entity_id, after: row } of changes) {
        checkRow(await transact((repo) => repo.get(entity_type, entity_id)), row);
      }
    }
  },
}));
