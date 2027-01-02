// SPDX-License-Identifier: AGPL-3.0-only
import {
  type AnyCommand,
  CommandError,
  COMMANDS,
  type CommandOutcome,
  defineCommand,
  type DeviceSession,
  type UploadedCommand,
  uploadRequestSchema,
} from '@dawwen/core';
import {
  CAPTURE_PROCESS,
  createDatabase,
  createJobSender,
  type Database,
  type JobQueue,
  migrate,
  schema,
} from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { asc, eq, inArray } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { applyUpload } from './apply.js';

const { action_groups, devices, sync_commands, tenants, user_settings, users, workspaces } = schema;

const A = testId(1);
const B = testId(2);
const phone: DeviceSession = { tenantId: A, userId: testId(11), deviceId: testId(21) };
const laptop: DeviceSession = { ...phone, deviceId: testId(22) };
const stranger: DeviceSession = { tenantId: B, userId: testId(12), deviceId: testId(23) };

// Test commands on the one product table with a natural key, beside the real `settings.update`.
const addWorkspace = defineCommand({
  name: 'test.addWorkspace',
  v: 2,
  clientCallable: true,
  args: z.strictObject({ id: z.uuid(), name: z.string(), share: z.int().optional() }),
  // Version 1 called it `title`.
  upcast: {
    1: (args) => {
      const { title, ...rest } = args as { title: string };
      return { ...rest, name: title };
    },
  },
  touches: { workspaces: ['name', 'kind', 'sort_key', 'capacity_share_pct'] },
  run: ({ insert }, { id, name, share }) =>
    insert('workspaces', { id, name, kind: 'business', sort_key: 'a0', capacity_share_pct: share }),
});
const renameWorkspace = defineCommand({
  name: 'test.renameWorkspace',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: z.uuid(), name: z.string() }),
  touches: { workspaces: ['name'] },
  run: ({ update }, { id, name }) => update('workspaces', id, { name }),
});
const serverOnly = defineCommand({
  name: 'test.serverOnly',
  v: 1,
  clientCallable: false,
  args: z.strictObject({}),
  touches: {},
  run: () => Promise.resolve(),
});
const refuse = defineCommand({
  name: 'test.refuse',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: z.uuid() }),
  touches: {},
  run: () => Promise.reject(new CommandError('E_CONFLICT_NATURAL_KEY', ['workspaces'])),
});
const broken = defineCommand({
  name: 'test.broken',
  v: 1,
  clientCallable: true,
  args: z.strictObject({}),
  touches: {},
  run: () => Promise.reject(new Error('a bug')),
});
// Names a workspace after when the owner acted, as a rule «من آخر مرة» counts from it (F4.3).
const stampWorkspace = defineCommand({
  name: 'test.stampWorkspace',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: z.uuid() }),
  touches: { workspaces: ['name', 'kind', 'sort_key'] },
  run: ({ insert, issuedAt }, { id }) =>
    insert('workspaces', { id, name: issuedAt, kind: 'business', sort_key: 'a0' }),
});
const commands: AnyCommand[] = [
  ...COMMANDS,
  addWorkspace,
  stampWorkspace,
  renameWorkspace,
  serverOnly,
  refuse,
  broken,
] as AnyCommand[];

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let jobs: JobQueue & { stop: () => Promise<void> };
let ids = 10_000;
let seq = 0;
const newId = () => testId(ids++);
const now = () => new Date('2026-12-23T10:00:00.000Z');

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  for (const { tenantId, userId, deviceId } of [phone, laptop, stranger]) {
    await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [tenantId]);
    const all = drizzle(owner);
    const common = { tenant_id: tenantId, locale: 'ar', timezone: 'Africa/Cairo' } as const;
    await all.insert(tenants).values({ id: tenantId, name: 'x' }).onConflictDoNothing();
    await all
      .insert(users)
      .values({ ...common, id: userId, email: 'a@example.com', display_name: 'x', role: 'owner' })
      .onConflictDoNothing();
    await all
      .insert(user_settings)
      .values({
        ...common,
        id: testId(Number.parseInt(userId.slice(-4), 16) + 100),
        user_id: userId,
      })
      .onConflictDoNothing();
    await all.insert(devices).values({
      id: deviceId,
      tenant_id: tenantId,
      user_id: userId,
      platform: 'ios',
      form_factor: 'phone',
      locale: 'ar',
    });
  }
  db = createDatabase(appUrl, { max: 4, onError: () => undefined });
  jobs = createJobSender({ connectionString: appUrl, onError: () => undefined });
}, 120_000);

afterAll(async () => {
  await jobs.stop();
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

beforeEach(async () => {
  await owner.query('TRUNCATE sync_commands, action_log, action_groups, workspaces CASCADE');
  await owner.query("UPDATE user_settings SET numerals = 'latn'");
});

/** A command as the device stores it in `client_commands`. */
function envelope(name: string, args: unknown, overrides: Partial<UploadedCommand> = {}) {
  seq += 1;
  return {
    id: newId(),
    name,
    v: 1,
    args,
    client_seq: seq,
    issued_at: '2026-12-23T09:00:00.000Z',
    device_id: phone.deviceId,
    build_id: 'ios-42',
    ...overrides,
  };
}

const upload = (session: DeviceSession, list: unknown[], known: readonly AnyCommand[] = commands) =>
  applyUpload(
    { db, session, now, newId, jobs, commands: known },
    uploadRequestSchema.parse({ sent_at: '2026-12-23T09:30:00.000Z', commands: list }),
  );

const add = (id: string, name: string, extra: object = {}) =>
  envelope(addWorkspace.name, { id, name, ...extra }, { v: 2 });

const applied = (id: string): CommandOutcome => ({
  id,
  status: 'applied',
  error_code: null,
  root_command_id: null,
  root_error_code: null,
  id_remap: null,
});

const rejected = (id: string, error_code: string, root?: { id: string; code: string }) => ({
  ...applied(id),
  status: 'rejected',
  error_code,
  root_command_id: root?.id ?? null,
  root_error_code: root?.code ?? null,
});

/** The owner of the tables is not subject to the policies, so it sees every tenant. */
const asOwner = <T>(query: (all: NodePgDatabase) => Promise<T>) => query(drizzle(owner));
const workspaceNames = () =>
  asOwner((all) =>
    all
      .select({ id: workspaces.id, name: workspaces.name })
      .from(workspaces)
      .orderBy(asc(workspaces.name)),
  );
const groupCount = async () => (await asOwner((all) => all.select().from(action_groups))).length;

describe('a batch of five commands', () => {
  const [w1, w2, w3] = [testId(501), testId(502), testId(503)];
  const batch = () => [
    add(w1, 'Bakery'),
    // A share above 100 %: the database refuses it, like an invariant on current state.
    add(w2, 'Workshop', { share: 150 }),
    envelope('settings.update', { group: 'general', patch: { numerals: 'arab' } }),
    envelope(renameWorkspace.name, { id: w2, name: 'Atelier' }),
    add(w3, 'Clinic'),
  ];

  test('[F0.5-AC3] the refused command is rolled back alone, and the one that needs it is refused with it', async () => {
    const list = batch();
    const ids = list.map(({ id }) => id);
    const outcomes = await upload(phone, list);
    expect(outcomes).toEqual([
      { ...applied(ids[0] ?? '') },
      rejected(ids[1] ?? '', 'E_INVALID_REQUEST'),
      { ...applied(ids[2] ?? '') },
      rejected(ids[3] ?? '', 'E_DEPENDENCY_REJECTED', {
        id: ids[1] ?? '',
        code: 'E_INVALID_REQUEST',
      }),
      { ...applied(ids[4] ?? '') },
    ]);
    expect(await workspaceNames()).toEqual([
      { id: w1, name: 'Bakery' },
      { id: w3, name: 'Clinic' },
    ]);
    const settings = await asOwner((all) =>
      all
        .select({ numerals: user_settings.numerals })
        .from(user_settings)
        .where(eq(user_settings.user_id, phone.userId)),
    );
    expect(settings).toEqual([{ numerals: 'arab' }]);
  });

  test('[F0.5-AC4] a repeated upload gets the stored outcomes and changes nothing again', async () => {
    const list = batch();
    const first = await upload(phone, list);
    const groups = await groupCount();
    // The device did not see the answer, and sends the same batch again.
    expect(await upload(phone, list)).toEqual(first);
    expect(await groupCount()).toBe(groups);
    expect(await workspaceNames()).toHaveLength(2);
    const rows = await asOwner((all) => all.select().from(sync_commands));
    expect(rows).toHaveLength(5);
  });

  test('[F0.5-AC9] the history of an uploaded command is from the user and the device of the session', async () => {
    const list = batch();
    await upload(phone, list);
    const rows = await asOwner((all) =>
      all
        .select({ group: action_groups, outcome: sync_commands })
        .from(sync_commands)
        .innerJoin(action_groups, eq(action_groups.id, sync_commands.action_group_id))
        .orderBy(asc(sync_commands.client_seq)),
    );
    expect(rows).toHaveLength(3);
    for (const { group, outcome } of rows) {
      expect(group).toMatchObject({
        source: 'ui',
        user_id: phone.userId,
        actor: { kind: 'user', user_id: phone.userId, device_id: phone.deviceId },
        source_ref: { command_id: outcome.id },
        created_at: now(),
      });
    }
  });

  test('the outcome keeps the envelope: version, build and the delay on the clock of the device', async () => {
    const [first] = batch();
    await upload(phone, [
      { ...first, build_id: 'android-7', issued_at: '2026-12-23T11:00:00+02:00' },
    ]);
    const [row] = await asOwner((all) => all.select().from(sync_commands));
    expect(row).toMatchObject({
      name: addWorkspace.name,
      v: 2,
      build_id: 'android-7',
      device_id: phone.deviceId,
      user_id: phone.userId,
      issued_at: new Date('2026-12-23T09:00:00.000Z'),
      sent_at: new Date('2026-12-23T09:30:00.000Z'),
      received_at: now(),
      offline_delay_ms: 30 * 60_000,
      status: 'applied',
      arg_ids: null,
    });
    expect(row?.args_hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

test('a command runs with the time the device issued it, never after the server received it', async () => {
  const [offline, ahead] = [testId(511), testId(512)];
  await upload(phone, [
    envelope(stampWorkspace.name, { id: offline }, { issued_at: '2026-12-21T12:00:00.000Z' }),
    envelope(stampWorkspace.name, { id: ahead }, { issued_at: '2026-12-30T12:00:00.000Z' }),
  ]);
  expect(await workspaceNames()).toEqual([
    { id: offline, name: '2026-12-21T12:00:00.000Z' },
    { id: ahead, name: now().toISOString() },
  ]);
});

test('[F0.5-AC2] a command of the server, or arguments that set a column of the server, are refused and change nothing', async () => {
  const id = testId(511);
  const list = [
    envelope(serverOnly.name, {}),
    envelope(addWorkspace.name, { id, name: 'Bakery', tenant_id: B }, { v: 2 }),
  ];
  const outcomes = await upload(phone, list);
  expect(outcomes).toEqual([
    rejected(list[0]?.id ?? '', 'E_NOT_CLIENT_CALLABLE'),
    rejected(list[1]?.id ?? '', 'E_SERVER_OWNED'),
  ]);
  expect(await workspaceNames()).toEqual([]);
  expect(await groupCount()).toBe(0);
  const stored = await asOwner((all) =>
    all.select({ status: sync_commands.status }).from(sync_commands),
  );
  expect(stored).toEqual([{ status: 'rejected' }, { status: 'rejected' }]);
});

test('[F0.5-AC12] an unknown command or invalid arguments are refused with the codes that devices keep, and a version-1 command is upgraded', async () => {
  const id = testId(521);
  const list = [
    envelope('test.fromTheFuture', { id }),
    envelope(addWorkspace.name, { id: testId(522), name: 7 }, { v: 2 }),
    envelope(addWorkspace.name, { id: testId(523), title: 'Bakery' }, { v: 1 }),
    envelope(addWorkspace.name, { id: testId(524), name: 'x' }, { v: 3 }),
    // Needs the row of the unknown command.
    envelope(renameWorkspace.name, { id, name: 'Atelier' }),
  ];
  const outcomes = await upload(phone, list);
  const at = (index: number) => list[index]?.id ?? '';
  expect(outcomes).toEqual([
    rejected(at(0), 'E_UNKNOWN_COMMAND'),
    rejected(at(1), 'E_INVALID_ARGS'),
    applied(at(2)),
    rejected(at(3), 'E_UNKNOWN_COMMAND'),
    // The device keeps it together with its root (isKeptRejection).
    rejected(at(4), 'E_DEPENDENCY_REJECTED', { id: at(0), code: 'E_UNKNOWN_COMMAND' }),
  ]);
  expect(await workspaceNames()).toEqual([{ id: testId(523), name: 'Bakery' }]);
});

test('a command that needs a row of a command refused in an earlier upload is refused with its root', async () => {
  const id = testId(531);
  const root = envelope(refuse.name, { id });
  await upload(phone, [root]);
  const later = envelope(renameWorkspace.name, { id, name: 'Atelier' });
  expect(await upload(phone, [later])).toEqual([
    rejected(later.id, 'E_DEPENDENCY_REJECTED', { id: root.id, code: 'E_CONFLICT_NATURAL_KEY' }),
  ]);
  // A chain keeps the first root.
  const third = envelope(renameWorkspace.name, { id, name: 'Studio' });
  expect(await upload(phone, [third])).toEqual([
    rejected(third.id, 'E_DEPENDENCY_REJECTED', { id: root.id, code: 'E_CONFLICT_NATURAL_KEY' }),
  ]);
  // Another device did not depend on it: its own reason stays.
  const elsewhere = envelope(renameWorkspace.name, { id, name: 'Studio' });
  expect(await upload(laptop, [elsewhere])).toEqual([rejected(elsewhere.id, 'E_NOT_FOUND')]);
});

test('a refused command that only names an existing row does not take the next commands along', async () => {
  const id = testId(541);
  await upload(phone, [add(id, 'Bakery')]);
  const refused = envelope(refuse.name, { id });
  const rename = envelope(renameWorkspace.name, { id, name: 'Atelier' });
  const outcomes = await upload(phone, [refused, rename]);
  expect(outcomes.map(({ status }) => status)).toEqual(['rejected', 'applied']);
  expect(await workspaceNames()).toEqual([{ id, name: 'Atelier' }]);
});

test('[F0.5-AC8] a second create of the same name keeps the first row and remaps the id, also for the next commands of the batch', async () => {
  const [first, second] = [testId(551), testId(552)];
  await upload(laptop, [add(first, 'مورّدين')]);
  const create = add(second, 'مورّدين');
  const rename = envelope(renameWorkspace.name, { id: second, name: 'الموردين' });
  const outcomes = await upload(phone, [create, rename]);
  expect(outcomes).toEqual([
    { ...applied(create.id), status: 'reconciled', id_remap: { [second]: first } },
    applied(rename.id),
  ]);
  expect(await workspaceNames()).toEqual([{ id: first, name: 'الموردين' }]);
  // The replay answers with the same remap.
  expect(await upload(phone, [create, rename])).toEqual(outcomes);
});

test('[F0.5-AC8] a remap of an earlier upload also applies to commands that the device sent before it saw the remap', async () => {
  const [first, second] = [testId(553), testId(554)];
  await upload(laptop, [add(first, 'مورّدين')]);
  const create = add(second, 'مورّدين');
  await upload(phone, [create]);
  // The answer was lost: the device sends the create again, with a command that it queued since.
  const rename = envelope(renameWorkspace.name, { id: second, name: 'الموردين' });
  expect((await upload(phone, [create, rename]))[1]).toEqual(applied(rename.id));
  // A later upload still uses the device's id.
  const again = envelope(renameWorkspace.name, { id: second, name: 'موردين' });
  expect(await upload(phone, [again])).toEqual([applied(again.id)]);
  expect(await workspaceNames()).toEqual([{ id: first, name: 'موردين' }]);
});

// A regression of T0.5-09: the remap walked these arguments recursively before the savepoint and overflowed the stack.
test('arguments nested deeper than any schema refuse their command, not the batch', async () => {
  let deep: unknown = [];
  for (let level = 0; level < 200_000; level += 1) deep = [deep];
  const list = [
    envelope(renameWorkspace.name, deep),
    envelope(addWorkspace.name, { id: testId(565), name: 'Bakery', deep }, { v: 2 }),
    add(testId(566), 'Clinic'),
  ];
  const outcomes = await upload(phone, list);
  expect(outcomes).toEqual([
    rejected(list[0]?.id ?? '', 'E_INVALID_ARGS'),
    rejected(list[1]?.id ?? '', 'E_INVALID_ARGS'),
    applied(list[2]?.id ?? ''),
  ]);
  expect(await workspaceNames()).toEqual([{ id: testId(566), name: 'Clinic' }]);
});

test('the same command twice in one batch runs once', async () => {
  const create = add(testId(561), 'Bakery');
  const outcomes = await upload(phone, [create, { ...create, client_seq: create.client_seq + 1 }]);
  expect(outcomes).toEqual([applied(create.id), applied(create.id)]);
  expect(await groupCount()).toBe(1);
});

test('two uploads of the same batch at the same time run it once', async () => {
  const list = [add(testId(571), 'Bakery'), add(testId(572), 'Clinic')];
  const [first, second] = await Promise.all([upload(phone, list), upload(phone, list)]);
  expect(second).toEqual(first);
  expect(first?.map(({ status }) => status)).toEqual(['applied', 'applied']);
  expect(await groupCount()).toBe(2);
});

test('a failure of the system keeps nothing of the batch, so the device sends it again', async () => {
  const create = add(testId(581), 'Bakery');
  await expect(upload(phone, [create, envelope(broken.name, {})])).rejects.toThrow('a bug');
  expect(await workspaceNames()).toEqual([]);
  expect(await asOwner((all) => all.select().from(sync_commands))).toEqual([]);
});

describe('tenants', () => {
  test('a device cannot reach the rows of another tenant', async () => {
    const id = testId(591);
    await upload(phone, [add(id, 'Bakery')]);
    const rename = envelope(renameWorkspace.name, { id, name: 'Mine now' });
    expect(await upload(stranger, [rename])).toEqual([rejected(rename.id, 'E_NOT_FOUND')]);
    expect(await workspaceNames()).toEqual([{ id, name: 'Bakery' }]);
  });

  test('a command id of another tenant is refused without telling its outcome', async () => {
    const create = add(testId(592), 'Bakery');
    await upload(phone, [create]);
    const copy = add(testId(593), 'Copy', { share: 10 });
    const outcomes = await upload(stranger, [{ ...copy, id: create.id }]);
    expect(outcomes).toEqual([rejected(create.id, 'E_ALREADY_EXISTS')]);
    const theirs = await asOwner((all) =>
      all
        .select()
        .from(workspaces)
        .where(inArray(workspaces.id, [testId(593)])),
    );
    expect(theirs).toEqual([]);
  });
});

describe('a typed capture (T1.2-07)', () => {
  const capture = (id: string) =>
    envelope('capture.create', {
      id,
      source: 'app_text',
      kind: 'text',
      recorded_at: '2026-12-23T08:59:00.000Z',
      raw_text: 'كلم حسن على الفاتورة',
    });
  const jobsOf = async (captureId: string) =>
    (
      await owner.query<{ singleton_key: string }>(
        `SELECT singleton_key FROM pgboss.job WHERE name = $1 AND data->>'capture_id' = $2`,
        [CAPTURE_PROCESS, captureId],
      )
    ).rows;

  test('is stored and sent to the pipeline once, however often the device sends it', async () => {
    const id = newId();
    const first = capture(id);
    expect(await upload(phone, [first], COMMANDS)).toEqual([applied(first.id)]);
    // The same command again (rule 10), and the same capture under a new command id after a reinstall.
    await upload(phone, [first], COMMANDS);
    const again = capture(id);
    expect(await upload(phone, [again], COMMANDS)).toEqual([applied(again.id)]);
    expect(await jobsOf(id)).toEqual([{ singleton_key: id }]);
    const { rows } = await owner.query(
      'SELECT upload_state, device_id, user_id FROM captures WHERE id = $1',
      [id],
    );
    expect(rows).toEqual([
      { upload_state: 'stored', device_id: phone.deviceId, user_id: phone.userId },
    ]);
  });

  test('a refused report rolls back its savepoint, and the capture before it stays', async () => {
    const id = newId();
    const created = capture(id);
    const lost = envelope('capture.reportAudioMissing', { capture_id: newId() });
    const outcomes = await upload(phone, [created, lost], COMMANDS);
    expect(outcomes.map(({ status }) => status)).toEqual(['applied', 'rejected']);
    expect(await jobsOf(id)).toHaveLength(1);
  });
});

describe('a plain note of the quick-capture sheet (T1.3-04)', () => {
  const note = (id: string, workspace: string, tag: string) =>
    envelope('items.create', {
      id,
      workspace_id: workspace,
      type: 'note',
      title: 'اشتري ورق طباعة',
      priority: 2,
      tag_ids: [tag],
      sort_key: 'a0',
    });
  const newTag = (id: string, workspace: string) =>
    envelope('tags.create', { id, workspace_id: workspace, name: 'مكتب' });

  test('[F1.3] the same new #tag typed offline on two devices ends as one tag on both notes', async () => {
    const workspace = newId();
    const made = envelope('workspace.create', { id: workspace, name: 'المكتب', sort_key: 'a0' });
    expect(await upload(laptop, [made], COMMANDS)).toEqual([applied(made.id)]);
    const [laptopTag, phoneTag, laptopNote, phoneNote] = [newId(), newId(), newId(), newId()];
    const first = [newTag(laptopTag, workspace), note(laptopNote, workspace, laptopTag)];
    expect(await upload(laptop, first, COMMANDS)).toEqual(first.map(({ id }) => applied(id)));
    const second = [newTag(phoneTag, workspace), note(phoneNote, workspace, phoneTag)];
    expect(await upload(phone, second, COMMANDS)).toEqual([
      {
        ...applied(second[0]?.id ?? ''),
        status: 'reconciled',
        id_remap: { [phoneTag]: laptopTag },
      },
      applied(second[1]?.id ?? ''),
    ]);
    const { rows } = await owner.query<{ item_id: string; tag_id: string }>(
      'SELECT item_id, tag_id FROM item_tags WHERE item_id = ANY($1) ORDER BY item_id',
      [[laptopNote, phoneNote]],
    );
    expect(rows).toEqual([
      { item_id: laptopNote, tag_id: laptopTag },
      { item_id: phoneNote, tag_id: laptopTag },
    ]);
    const locks = await owner.query<{ field: string }>(
      'SELECT field FROM item_field_locks WHERE item_id = $1 ORDER BY field',
      [phoneNote],
    );
    expect(locks.rows).toEqual([{ field: 'priority' }, { field: 'tags' }]);
    const items = await owner.query(
      'SELECT type, filing_state, provenance, created_by FROM items WHERE id = $1',
      [phoneNote],
    );
    expect(items.rows).toEqual([
      {
        type: 'note',
        filing_state: 'manual',
        provenance: 'user',
        created_by: { kind: 'user', user_id: phone.userId, device_id: phone.deviceId },
      },
    ]);
  });
});

describe('a merge of people uploaded from a device (F4.4 Behavior 6, T4.4-07)', () => {
  const { entity_aliases, person_merges } = schema;

  test('the server moves the aliases of the person that goes in the same upload, and another tenant cannot name them', async () => {
    const [into, merged] = [newId(), newId()];
    const list = [
      envelope('people.create', { id: into, display_name: 'حسن' }),
      envelope('people.create', { id: merged, display_name: 'حسن المخزن' }),
      envelope('people.merge', { into, ids: [merged] }),
    ];
    expect(await upload(phone, list)).toEqual(list.map(({ id }) => applied(id)));
    const names = await asOwner((all) =>
      all
        .select({ entity_id: entity_aliases.entity_id, expires_at: entity_aliases.expires_at })
        .from(entity_aliases)
        .where(eq(entity_aliases.alias, 'حسن المخزن')),
    );
    expect(names).toEqual([{ entity_id: into, expires_at: null }]);
    const records = await asOwner((all) =>
      all.select().from(person_merges).where(eq(person_merges.into_id, into)),
    );
    expect(records).toMatchObject([{ tenant_id: A, person_ids: [merged], undone_at: null }]);

    const [theirs] = [newId()];
    const foreign = [
      envelope(
        'people.create',
        { id: theirs, display_name: 'حسن' },
        { device_id: stranger.deviceId },
      ),
      envelope('people.merge', { into: theirs, ids: [into] }, { device_id: stranger.deviceId }),
    ];
    const outcomes = await upload(stranger, foreign);
    expect(outcomes[1]).toMatchObject({ status: 'rejected', error_code: 'E_NOT_FOUND' });
  });
});
