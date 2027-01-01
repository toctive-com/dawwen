// SPDX-License-Identifier: AGPL-3.0-only
import { beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  type AnyCommand,
  checkInventory,
  type CommandEnvelope,
  COMMANDS,
  defineCommand,
  type Device,
  executeCommand,
  instantSchema,
  issueCommand,
  type LocalChange,
  OFFLINE_INVENTORY,
  type Repo,
  resolveUpload,
  type Row,
  updateSettings,
  type Where,
} from '../index.js';

let tables: Record<string, Row[]>;
let envelopes: CommandEnvelope[];
let log: LocalChange[];
const clone = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
const matches = (row: Row, where: Where) =>
  Object.entries(where).every(([column, value]) => row[column] === value);
const repo: Repo = {
  get: (table, id) => Promise.resolve(clone(tables[table]?.find((r) => r['id'] === id))),
  find: (table, where) =>
    Promise.resolve(clone((tables[table] ?? []).filter((row) => matches(row, where)))),
  insert: (table, row) => Promise.resolve(void (tables[table] ??= []).push(row)),
  update: (table, id, patch) =>
    Promise.resolve(void Object.assign(tables[table]?.find((r) => r['id'] === id) ?? {}, patch)),
};
const session = { tenantId: 't1', userId: 'u1' };
const now = new Date('2026-12-19T10:00:00.000Z');
const device: Device = {
  repo,
  session,
  now,
  deviceId: 'd1',
  buildId: 'ios-12',
  newId: () => 'c1',
  outbox: {
    nextSeq: () => Promise.resolve(envelopes.length + 1),
    addCommand: (envelope) => Promise.resolve(void envelopes.push(envelope)),
    addChanges: (changes) => Promise.resolve(void log.push(...changes)),
  },
};

beforeEach(() => {
  tables = {
    user_settings: [
      { id: 's1', user_id: 'u1', locale: 'ar', timezone: 'Africa/Cairo', theme: 'dark' },
      { id: 's2', user_id: 'u2', locale: 'ar', timezone: 'Africa/Cairo', theme: 'dark' },
    ],
    notes: [{ id: 'n1', title: 'a', tags: ['x'], extra: { a: 1, b: [2] } }],
  };
  envelopes = [];
  log = [];
});

const editNote = defineCommand({
  name: 'notes.edit',
  v: 1,
  clientCallable: false,
  args: z.strictObject({ id: z.string(), patch: z.record(z.string(), z.json()) }),
  touches: { notes: ['title', 'tags', 'extra', 'done_at'] },
  run: ({ update }, { id, patch }) => update('notes', id, patch),
});
const edit = (patch: Row, id = 'n1') => executeCommand(editNote, { id, patch }, device);

describe('running a command', () => {
  test('returns only the columns that changed', async () => {
    const extra = { b: [2], a: 1 };
    expect(await edit({ title: 'b', tags: ['x'], extra, done_at: null })).toEqual([
      { entity_type: 'notes', entity_id: 'n1', before: { title: 'a' }, after: { title: 'b' } },
    ]);
    expect(tables['notes']?.[0]).toMatchObject({ title: 'b', tags: ['x'] });
    expect(await edit({ title: 'b' })).toEqual([]);
  });

  test.each<[Row]>([
    [{ tags: ['x', 'y'] }],
    [{ tags: ['y'] }],
    [{ tags: { 0: 'x' } }],
    [{ extra: { a: 1 } }],
    [{ extra: { a: 1, c: [2] } }],
    [{ extra: null }],
  ])('sees the change %j', async (patch) => {
    expect(await edit(patch)).toHaveLength(1);
  });

  test('records new rows, and reads what it wrote', async () => {
    const add = defineCommand({
      name: 'notes.add',
      v: 1,
      clientCallable: false,
      args: z.strictObject({ id: z.string() }),
      touches: { notes: ['title'] },
      run: async ({ insert, get, lock, update, now }, { id }) => {
        await insert('notes', { id, title: now });
        const title = (await get('notes', id))?.['title'];
        expect(await lock('notes', id)).toEqual({ id, title });
        await update('notes', id, { title: 'done' });
      },
    });
    const title = '2026-12-19T10:00:00.000Z';
    expect(await executeCommand(add, { id: 'n2' }, device)).toEqual([
      { entity_type: 'notes', entity_id: 'n2', before: null, after: { title } },
      { entity_type: 'notes', entity_id: 'n2', before: { title }, after: { title: 'done' } },
    ]);
  });

  test('refuses columns that are not declared, and rows that do not exist', async () => {
    await expect(edit({ owner: 'x' })).rejects.toThrow('did not declare notes.owner');
    await expect(edit({ title: 'x' }, 'n9')).rejects.toMatchObject({ code: 'E_NOT_FOUND' });
    const sly = { ...editNote, touches: {} } as AnyCommand;
    await expect(executeCommand(sly, { id: 'n1', patch: { title: 'x' } }, device)).rejects.toThrow(
      'did not declare',
    );
  });

  test('an error about the arguments names the field, and never a value', async () => {
    const args = { group: 'general', patch: { locale: 'كلّم منى', 'call Mona': 1 } };
    const error = await executeCommand(updateSettings as AnyCommand, args, device).catch(String);
    expect(error).toBe('CommandError: E_INVALID_ARGS patch.locale patch.(unknown field)');
  });

  test("[F5.6-AC4] an app that is not updated yet may upload a Jumu'ah block of 5: it is stored as 15", async () => {
    const args = { group: 'religious_prefs', patch: { jumuah_block_min: 5 } } as const;
    await executeCommand(updateSettings as AnyCommand, args, device);
    const row = tables['user_settings']?.find((r) => r['user_id'] === 'u1');
    expect(row?.['religious_prefs']).toEqual({ v: 1, jumuah_block_min: 15 });
  });
});

test.each(['2026-12-19T10:00:00Z', '2026-12-19T12:00:00+02:00', '2026-12-19T10:00:00.000Z'])(
  'the moment %s has one form',
  (text) => {
    expect(instantSchema.parse(text)).toBe('2026-12-19T10:00:00.000Z');
  },
);

// A regression of T0.5-09: year 0 passed, and the upload that carried it failed as a whole when Postgres refused it.
test.each([
  '0000-01-01T00:00:00Z',
  '0001-01-01T01:00:00+02:00',
  '9999-12-31T23:00:00-02:00',
  '+010000-01-01T00:00:00Z',
])('%s is not a moment that every platform stores', (text) => {
  expect(instantSchema.safeParse(text).success).toBe(false);
});

test('the first and the last moment that every platform stores are moments', () => {
  expect(instantSchema.parse('0001-01-01T00:00:00Z')).toBe('0001-01-01T00:00:00.000Z');
  expect(instantSchema.parse('9999-12-31T23:59:59.999Z')).toBe('9999-12-31T23:59:59.999Z');
});

test.each([
  [{ name: 'Notes' }, 'family.action'],
  [{ v: 0 }, 'positive integer'],
  [{ touches: { action_log: ['after'] } }, 'only the server writes action_log'],
  [{ touches: { notes: ['tenant_id'] } }, 'the Repo fills notes.tenant_id'],
  [{ touches: { workspaces: ['name_norm'] } }, 'the Repo fills workspaces.name_norm'],
])('a command cannot be defined with %j', (change, problem) => {
  expect(() => defineCommand({ ...editNote, ...change } as AnyCommand)).toThrow(problem);
});

describe('on a device', () => {
  test('a command changes the data, waits for its upload and can be undone', async () => {
    const args = { group: 'general', patch: { locale: 'en' } } as const;
    expect(await issueCommand(updateSettings, args, device)).toBe('c1');
    expect(tables['user_settings']?.map((row) => row['locale'])).toEqual(['en', 'ar']);
    const at = '2026-12-19T10:00:00.000Z';
    expect(envelopes).toEqual([
      {
        id: 'c1',
        name: 'settings.update',
        v: 1,
        args,
        client_seq: 1,
        issued_at: at,
        device_id: 'd1',
        build_id: 'ios-12',
      },
    ]);
    expect(log).toEqual([
      {
        command_id: 'c1',
        seq: 1,
        command: 'settings.update',
        at,
        entity_type: 'user_settings',
        entity_id: 's1',
        before: { locale: 'ar' },
        after: { locale: 'en' },
      },
    ]);
  });

  test('[F0.5-AC9] a command never writes the history of the server', async () => {
    await issueCommand(updateSettings, { group: 'general', patch: { theme: 'light' } }, device);
    expect(Object.keys(tables)).toEqual(['user_settings', 'notes']);
  });

  test('the device refuses what the server would refuse after the upload', async () => {
    const args = { group: 'general', patch: { locale: undefined } } as const;
    await expect(issueCommand(updateSettings, args, device)).rejects.toThrow('E_INVALID_ARGS');
    const bare = { ...updateSettings, args: z.undefined() } as AnyCommand;
    await expect(issueCommand(bare, undefined, device)).rejects.toThrow('E_INVALID_ARGS');
    expect([...envelopes, ...log]).toEqual([]);
  });

  test('a command of the server does not run', async () => {
    await expect(issueCommand(editNote, { id: 'n1', patch: {} }, device)).rejects.toMatchObject({
      code: 'E_NOT_CLIENT_CALLABLE',
    });
    expect(envelopes).toEqual([]);
  });
});

describe('settings.update', () => {
  const update = (patch: object) =>
    executeCommand(updateSettings as AnyCommand, { group: 'general', patch }, device);

  test.each([
    {},
    { timezone: 'Mars/Olympus' },
    { timezone: '+02:00' },
    { timezone: '' },
    { numerals: null },
  ])('refuses %j', async (patch) => {
    await expect(update(patch)).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });
  });

  test('accepts the rest, also removing the form of address', async () => {
    tables['user_settings']?.forEach((row) => (row['address_gender'] = 'm'));
    const changes = await update({ timezone: 'Europe/Berlin', address_gender: null });
    expect(changes[0]?.after).toEqual({ timezone: 'Europe/Berlin', address_gender: null });
    tables['user_settings'] = [];
    await expect(update({ theme: 'dark' })).rejects.toMatchObject({ code: 'E_NOT_FOUND' });
  });
});

describe('uploads', () => {
  const owned = { notes: ['state'], other: ['title'] };
  const open = { ...editNote, clientCallable: true } as AnyCommand;
  const upload = (change: object, commands = [open]) =>
    resolveUpload({ name: 'notes.edit', v: 1, args: {}, ...change }, owned, commands);

  test('finds the command', () => {
    const args = { patch: { title: 'state' } };
    expect(upload({ args })).toEqual({ command: open, args });
    const settings = resolveUpload({ name: 'settings.update', v: 1, args: null }, {});
    expect(settings.command).toBe(updateSettings);
  });

  test.each([
    [{ name: 'notes.drop' }, 'E_UNKNOWN_COMMAND'],
    [{ name: 'toString' }, 'E_UNKNOWN_COMMAND'],
    [{ v: 2 }, 'E_UNKNOWN_COMMAND'],
    [{ v: 0 }, 'E_UNKNOWN_COMMAND'],
    [{ v: 0.5 }, 'E_UNKNOWN_COMMAND'],
    [{ args: { state: 'done' } }, 'E_SERVER_OWNED'],
    [{ args: { patch: { state: 'done' } } }, 'E_SERVER_OWNED'],
  ])('[F0.5-AC2] refuses %j', (change, code) => {
    expect(() => upload(change)).toThrow(code);
  });

  test('[F0.5-AC2] refuses a command of the server', () => {
    expect(() => upload({}, [editNote as AnyCommand])).toThrow('E_NOT_CLIENT_CALLABLE');
  });
});

describe('[F0.5-AC13] the list of offline commands', () => {
  const open = { ...editNote, clientCallable: true } as AnyCommand;
  const entry = { name: 'notes.edit', v: 1, milestone: 'M1', task: 'T1' } as const;
  const milestoneOf = (task: string) => (task === 'T1' ? 'M1' : undefined);

  test.each<[string, AnyCommand[], (typeof entry | object)[], string[]]>([
    ['fine', [open], [entry], []],
    ['not listed', [open], [], ['notes.edit: is clientCallable, but is 0 times in the inventory']],
    ['not there', [], [entry], ['notes.edit: is in the inventory, but does not exist']],
    [
      'online only',
      [editNote as AnyCommand],
      [entry],
      ['notes.edit: is in the inventory, but is not clientCallable'],
    ],
    [
      'other version',
      [open],
      [{ ...entry, v: 2 }],
      ['notes.edit: is version 1, but the inventory has 2'],
    ],
    [
      'other milestone',
      [open],
      [{ ...entry, milestone: 'M2' }],
      ['notes.edit: is for M2, but T1 is M1'],
    ],
    [
      'no such task',
      [open],
      [{ ...entry, task: 'T2' }],
      ['notes.edit: is for M1, but T2 is not in the plan'],
    ],
    ['twice', [open, open], [entry], ['notes.edit: two commands have this name']],
  ])('%s', (_, commands, inventory, problems) => {
    expect(checkInventory(commands, inventory as (typeof entry)[], milestoneOf)).toEqual(problems);
  });

  test('every command of the product is valid', () => {
    const planned = new Map(OFFLINE_INVENTORY.map(({ task, milestone }) => [task, milestone]));
    expect(checkInventory(COMMANDS, OFFLINE_INVENTORY, (task) => planned.get(task))).toEqual([]);
  });
});
