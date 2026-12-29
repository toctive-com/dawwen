// SPDX-License-Identifier: AGPL-3.0-only
// What every Repo must do, so that a command gives the same result on a device and on the server (ADR-02). It needs no
// test runner, so it also runs inside the app on a real device, on the database that the app uses.
import type { Change, Session } from './define.js';
import { CommandError, type CommandErrorCode } from './errors.js';
import { executeCommand, isSame } from './execute.js';
import { COMMANDS } from './registry.js';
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

interface Run {
  name: string;
  /** Another offline command that the run needs, such as the create before an update. Default: the command itself. */
  command?: string;
  args: Json;
  /** The changed columns, per changed row. Undefined: the command refuses the arguments. */
  after?: Row[];
}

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
};

/** The same commands with the same arguments must change the same on every Repo. */
export const COMMAND_CONTRACT: readonly ContractCase[] = COMMANDS.filter(
  ({ clientCallable }) => clientCallable,
).map((command) => ({
  name: command.name,
  run: async ({ session, transact }) => {
    const runs = COMMAND_RUNS[command.name] ?? [];
    if (runs.length === 0) throw new Error(`Add ${command.name} to COMMAND_RUNS`);
    for (const { name, command: other, args, after } of runs) {
      const step = other ? COMMANDS.find((known) => known.name === other) : command;
      if (!step?.clientCallable) throw new Error(`${name}: ${other ?? ''} is no offline command`);
      const execute = () =>
        transact((repo) => executeCommand(step, args, { repo, session, now: new Date(moment) }));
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
