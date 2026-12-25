// SPDX-License-Identifier: AGPL-3.0-only
// The conflict matrix of 02-architecture §3.4 on real devices (T0.5-09, the device half): each device is
// `@dawwen/sync/client` on PowerSync's SQLite, against the API of this checkout, PowerSync and Postgres in Docker. The
// server half of every rule is conflict-matrix.integration.test.ts; this file checks what the devices then hold: the
// rewrite after an `id_remap`, the rollback of refused commands, the cascade under its root, a replay after a crash,
// the tenant of the stream and convergence within 10 s. Rules whose tables come later stay `todo`s in the server half.
// Each test has a tenant of its own, because workspaces sync to every device of a tenant.
import { type CommandEnvelope, updateSettings } from '@dawwen/core';
import { schema } from '@dawwen/db';
import { resolveId, SYNCED_TABLES, type SyncApi } from '@dawwen/sync/client';
import type { PowerSyncDatabase } from '@powersync/node';
import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { SessionTokens } from '../auth/sessions.js';
import { addUser } from '../auth/testing/stack.js';
import {
  createWorkspace,
  deleteWorkspace,
  MATRIX_COMMANDS,
  restoreWorkspace,
  updateWorkspace,
} from './testing/commands.js';
import {
  BUILD,
  type Device,
  type DeviceStack,
  type RecordingApi,
  newId,
  settled,
  startDeviceStack,
  until,
} from './testing/powersync.js';

const { action_groups, action_log, sync_commands, workspaces } = schema;

let devices: DeviceStack;

beforeAll(async () => {
  devices = await startDeviceStack({
    project: 'dawwen-conflict-devices-test',
    commands: MATRIX_COMMANDS,
    seed: () => Promise.resolve(),
  });
}, 600_000);

afterAll(() => devices?.close(), 120_000);

interface Owner {
  tenant: string;
  user: string;
  email: string;
}

let owners = 0;
/** A tenant of its own with its owner. */
async function newOwner(): Promise<Owner> {
  owners += 1;
  const owner = { tenant: newId(), user: newId(), email: `matrix-${owners}@example.com` };
  await devices.owner.insert(schema.tenants).values({ id: owner.tenant, name: 'x' });
  await addUser(devices.owner, owner.tenant, owner.user, owner.email);
  return owner;
}

/**
 * A device of `owner` that has synced once. Offline afterwards unless `online`. `api` wraps the device's API, such as to lose
 * an answer; `remote.uploads` records what reached the API either way.
 */
async function deviceOf(
  owner: Owner,
  { online = false, api }: { online?: boolean; api?: (real: RecordingApi) => SyncApi } = {},
): Promise<Device & { session: SessionTokens }> {
  const session = await devices.signIn(owner.email);
  const remote = devices.apiOf(session);
  const device = await devices.newDevice(session, { api: api ? api(remote) : remote });
  await device.client.connect();
  await device.db.waitForFirstSync();
  if (!online) await device.client.disconnect();
  return { ...device, remote, session };
}

/** The phone and the laptop of one owner, both offline after their first sync. */
async function twoDevices(owner: Owner) {
  return { phone: await deviceOf(owner), laptop: await deviceOf(owner) };
}

interface LocalWorkspace {
  id: string;
  name: string;
  name_alt: string | null;
  sort_key: string;
  deleted_at: string | null;
}

const localWorkspaces = (db: PowerSyncDatabase) =>
  db.getAll<LocalWorkspace>(
    'SELECT id, name, name_alt, sort_key, deleted_at FROM workspaces ORDER BY sort_key, id',
  );

const serverWorkspaces = (tenant: string) =>
  devices.owner
    .select({
      id: workspaces.id,
      name: workspaces.name,
      name_alt: workspaces.name_alt,
      sort_key: workspaces.sort_key,
      deleted_at: workspaces.deleted_at,
    })
    .from(workspaces)
    .where(eq(workspaces.tenant_id, tenant))
    .orderBy(asc(workspaces.sort_key), asc(workspaces.id));

interface LocalOutcome {
  id: string;
  status: string;
  error_code: string | null;
  root_command_id: string | null;
  root_error_code: string | null;
  id_remap: string | null;
}

/** The outcomes that PowerSync brought to the device: what the UI shows and groups (T0.5-10). */
const localOutcomes = (db: PowerSyncDatabase) =>
  db.getAll<LocalOutcome>(
    `SELECT id, status, error_code, root_command_id, root_error_code, id_remap
     FROM sync_commands ORDER BY client_seq`,
  );

/** Waits until `probe` holds on the device. */
const holds = (
  what: string,
  db: PowerSyncDatabase,
  probe: (db: PowerSyncDatabase) => Promise<boolean>,
  ms?: number,
) => until(what, async () => ((await probe(db)) ? true : undefined), ms);

/**
 * Waits until the outcome of a command of the device came down. It comes only with a checkpoint of the server, after the
 * command ran: the device's own optimistic rows cannot satisfy it, so checks after it see the server's rows.
 */
const holdsOutcome = (db: PowerSyncDatabase, command: string) =>
  holds(`the outcome of ${command}`, db, async () =>
    (await localOutcomes(db)).some(({ id }) => id === command),
  );

/** Waits until the device holds these workspaces, compared on the fields given. */
const holdsWorkspaces = (db: PowerSyncDatabase, expected: Partial<LocalWorkspace>[], ms?: number) =>
  holds(
    `the workspaces ${JSON.stringify(expected)}`,
    db,
    async () => {
      const rows = await localWorkspaces(db);
      return (
        rows.length === expected.length &&
        rows.every((row, n) =>
          Object.entries(expected[n] ?? {}).every(
            ([key, value]) => row[key as keyof LocalWorkspace] === value,
          ),
        )
      );
    },
    ms,
  );

/** A workspace that both devices hold, created by the first. Leaves both offline. */
async function shared(first: Device, second: Device, name: string, sort_key = 'a0') {
  const id = newId();
  await first.client.write(createWorkspace, { id, name, sort_key });
  for (const { client } of [first, second]) await client.connect();
  await settled(first.client);
  await holds(`${name} on the other device`, second.db, async (db) =>
    (await localWorkspaces(db)).some((row) => row.id === id),
  );
  for (const { client } of [first, second]) await client.disconnect();
  return id;
}

/**
 * Queues commands as an app of another version would: its own local effect and envelopes, written in one local
 * transaction, for a command that this build would refuse on the device but an older or newer one sends.
 */
async function queueAsOtherVersion(
  device: Device & { session: SessionTokens },
  local: { sql: string; values: (string | number | null)[] }[],
  commands: { name: string; args: unknown; client_seq: number }[],
): Promise<string[]> {
  const ids = commands.map(() => newId());
  await device.db.writeTransaction(async (tx) => {
    for (const { sql, values } of local) await tx.execute(sql, values);
    for (const [n, { name, args, client_seq }] of commands.entries()) {
      await tx.execute(
        `INSERT INTO client_commands (id, name, v, args, client_seq, issued_at, device_id, build_id)
         VALUES (?, ?, 1, ?, ?, ?, ?, ?)`,
        [
          ids[n] ?? '',
          name,
          JSON.stringify(args),
          client_seq,
          new Date().toISOString(),
          device.session.device_id,
          BUILD,
        ],
      );
    }
  });
  return ids;
}

/** The next `client_seq` of the device, as a command would take it. */
async function nextSeq(db: PowerSyncDatabase): Promise<number> {
  const [row] = await db.getAll<{ value: number }>(
    `SELECT value FROM local_counters WHERE id = 'client_seq'`,
  );
  const next = (row?.value ?? 0) + 1;
  await db.execute(`INSERT OR REPLACE INTO local_counters (id, value) VALUES ('client_seq', ?)`, [
    next,
  ]);
  return next;
}

/** A local row of a workspace, written past the Repo of this build. */
const workspaceRow = (
  owner: Owner,
  id: string,
  name: string,
  extra: Record<string, number | string> = {},
) => {
  const now = new Date().toISOString();
  const row: Record<string, string | number> = {
    id,
    tenant_id: owner.tenant,
    name,
    kind: 'business',
    sort_key: 'a9',
    vocabulary: '[]',
    pulse_enabled: 1,
    weekend_active: 0,
    created_by: JSON.stringify({ kind: 'user', user_id: owner.user }),
    created_at: now,
    updated_at: now,
    ...extra,
  };
  const columns = Object.keys(row);
  return {
    sql: `INSERT INTO workspaces (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    values: Object.values(row),
  };
};

const commandsOf = (device: Device): CommandEnvelope[] =>
  device.remote.uploads.flatMap(({ commands }) => commands);

describe('rule 2: field-level last writer wins, on the devices', { timeout: 60_000 }, () => {
  test('[§3.4-2] [F0.5-AC1] two offline devices edit different fields of one workspace; both devices hold both changes within 10 s', async () => {
    const owner = await newOwner();
    const { phone, laptop } = await twoDevices(owner);
    const id = await shared(phone, laptop, 'Bakery');
    await phone.client.write(updateWorkspace, { id, patch: { name: 'Atelier' } });
    await laptop.client.write(updateWorkspace, { id, patch: { name_alt: 'ورشة' } });
    // Each device shows its own change at once.
    expect(await localWorkspaces(phone.db)).toMatchObject([{ name: 'Atelier', name_alt: null }]);
    expect(await localWorkspaces(laptop.db)).toMatchObject([{ name: 'Bakery', name_alt: 'ورشة' }]);

    const started = Date.now();
    await Promise.all([phone.client.connect(), laptop.client.connect()]);
    for (const { db } of [phone, laptop]) {
      await holdsWorkspaces(db, [{ id, name: 'Atelier', name_alt: 'ورشة' }], 10_000);
    }
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(await serverWorkspaces(owner.tenant)).toMatchObject([
      { id, name: 'Atelier', name_alt: 'ورشة' },
    ]);
  });

  test('[§3.4-2] [F0.5-AC1] user_settings: each device changes another field and another key of a JSON group offline; both converge within 10 s', async () => {
    const owner = await newOwner();
    const { phone, laptop } = await twoDevices(owner);
    await phone.client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    await phone.client.write(updateSettings, {
      group: 'time_prefs',
      patch: { work_days: [0, 1, 2, 3, 4] },
    });
    await laptop.client.write(updateSettings, { group: 'general', patch: { numerals: 'arab' } });
    await laptop.client.write(updateSettings, { group: 'time_prefs', patch: { week_start: 6 } });

    const started = Date.now();
    await Promise.all([phone.client.connect(), laptop.client.connect()]);
    for (const { db } of [phone, laptop]) {
      await holds(
        'both settings on the device',
        db,
        async () => {
          const [row] = await db.getAll<{ theme: string; numerals: string; time_prefs: string }>(
            'SELECT theme, numerals, time_prefs FROM user_settings',
          );
          const prefs = JSON.parse(row?.time_prefs ?? '{}') as Record<string, unknown>;
          return (
            row?.theme === 'dark' &&
            row.numerals === 'arab' &&
            prefs['week_start'] === 6 &&
            JSON.stringify(prefs['work_days']) === '[0,1,2,3,4]'
          );
        },
        10_000,
      );
    }
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  test('[§3.4-2] the same field offline on both devices: the later arrival wins on both, and the earlier value stays in the history', async () => {
    const owner = await newOwner();
    const { phone, laptop } = await twoDevices(owner);
    const id = await shared(phone, laptop, 'Bakery');
    await phone.client.write(updateWorkspace, { id, patch: { name: 'Phone name' } });
    const last = await laptop.client.write(updateWorkspace, { id, patch: { name: 'Laptop name' } });
    await phone.client.connect();
    await settled(phone.client);
    await laptop.client.connect();
    await settled(laptop.client);
    for (const { db } of [phone, laptop]) {
      await holdsOutcome(db, last);
      await holdsWorkspaces(db, [{ id, name: 'Laptop name' }]);
    }
    const history = await devices.owner
      .select({ before: action_log.before, after: action_log.after })
      .from(action_log)
      .where(eq(action_log.entity_id, id))
      .orderBy(asc(action_log.at), asc(action_log.seq));
    expect(history.slice(1)).toEqual([
      { before: { name: 'Bakery' }, after: { name: 'Phone name' } },
      { before: { name: 'Phone name' }, after: { name: 'Laptop name' } },
    ]);
  });
});

describe(
  'rules 3 and 4: a refused command is rolled back on its device',
  { timeout: 60_000 },
  () => {
    test('[§3.4-4] a rename valid on the laptop but taken on the server meanwhile: rejected, rolled back alone on the laptop, and both devices hold the outcome', async () => {
      const owner = await newOwner();
      const { phone, laptop } = await twoDevices(owner);
      const bakery = await shared(phone, laptop, 'Bakery', 'a0');
      const clinic = await shared(phone, laptop, 'Clinic', 'a1');
      await phone.client.write(updateWorkspace, { id: bakery, patch: { name: 'Studio' } });
      // Valid on the laptop, which does not know of the phone's rename.
      const rename = await laptop.client.write(updateWorkspace, {
        id: clinic,
        patch: { name: 'studio' },
      });
      await laptop.client.write(updateWorkspace, { id: clinic, patch: { name_alt: 'عيادة' } });
      expect(await localWorkspaces(laptop.db)).toMatchObject([
        { id: bakery, name: 'Bakery' },
        { id: clinic, name: 'studio', name_alt: 'عيادة' },
      ]);
      await phone.client.connect();
      await settled(phone.client);
      await laptop.client.connect();
      await settled(laptop.client);

      // The server's row replaced the optimistic one: the refused rename is gone, the other change of the laptop stays.
      const expected = [
        { id: bakery, name: 'Studio' },
        { id: clinic, name: 'Clinic', name_alt: 'عيادة' },
      ];
      for (const { db } of [phone, laptop]) await holdsWorkspaces(db, expected);
      for (const { db } of [phone, laptop]) {
        await holds('the outcome on the device', db, async () =>
          (await localOutcomes(db)).some(({ id }) => id === rename),
        );
        expect((await localOutcomes(db)).find(({ id }) => id === rename)).toMatchObject({
          status: 'rejected',
          error_code: 'E_CONFLICT_NATURAL_KEY',
          root_command_id: null,
        });
      }
      // Nothing to undo, and nothing kept: a refusal of the server's state is final.
      const undo = await laptop.db.getAll('SELECT id FROM local_action_log WHERE command_id = ?', [
        rename,
      ]);
      expect(undo).toEqual([]);
      expect(laptop.client.status$.get()).toMatchObject({ pending: 0, kept: 0 });
    });
  },
);

describe(
  'rule 5: a delete wins over a concurrent edit, on both devices',
  { timeout: 60_000 },
  () => {
    test('[§3.4-5] the phone deletes and the laptop edits offline: both devices hold the tombstone, and a restore brings the edit back', async () => {
      const owner = await newOwner();
      const { phone, laptop } = await twoDevices(owner);
      const id = await shared(phone, laptop, 'Bakery');
      await phone.client.write(deleteWorkspace, { id });
      await laptop.client.write(updateWorkspace, { id, patch: { name: 'Atelier' } });
      await laptop.client.connect();
      await settled(laptop.client);
      await phone.client.connect();
      await settled(phone.client);
      for (const { db } of [phone, laptop]) {
        await holds('the tombstone with the edit', db, async () => {
          const [row] = await localWorkspaces(db);
          return row?.name === 'Atelier' && row.deleted_at !== null;
        });
      }
      await laptop.client.write(restoreWorkspace, { id });
      await settled(laptop.client);
      for (const { db } of [phone, laptop]) {
        await holdsWorkspaces(db, [{ id, name: 'Atelier', deleted_at: null }]);
      }
    });
  },
);

describe('rule 10: a replay after a crash', { timeout: 90_000 }, () => {
  test('[§3.4-10] [F0.5-AC4] the device crashes after the server committed and before the answer: opened again, it sends the same batch, gets the stored outcomes, and nothing runs twice', async () => {
    const owner = await newOwner();
    let crashed!: () => void;
    const crash = new Promise<void>((resolve) => (crashed = resolve));
    const laptop = await deviceOf(owner, {
      api: (real) => {
        return {
          token: real.token,
          upload: async (request) => {
            // Committed on the server; the answer never reaches the device.
            await real.upload(request);
            crashed();
            throw new Error('The app was killed before the answer arrived');
          },
        };
      },
    });
    const id = newId();
    const written = [
      await laptop.client.write(createWorkspace, { id, name: 'مورّدين' }),
      await laptop.client.write(updateWorkspace, { id, patch: { name_alt: 'Suppliers' } }),
      await laptop.client.write(updateSettings, { group: 'general', patch: { numerals: 'arab' } }),
    ];
    await laptop.client.connect();
    await crash;
    await laptop.client.close();
    const outcomes = await devices.owner
      .select({ id: sync_commands.id, status: sync_commands.status })
      .from(sync_commands)
      .where(eq(sync_commands.user_id, owner.user));
    expect(outcomes.map(({ status }) => status)).toEqual(['applied', 'applied', 'applied']);

    // The same device starts again on the same database: the batch is still in its queue.
    const again = await devices.newDevice(laptop.session, { file: laptop.file });
    const [queued] = await again.db.getAll<{ n: number }>(
      `SELECT count(*) AS n FROM ps_crud WHERE json_extract(data, '$.type') = 'client_commands'`,
    );
    expect(queued?.n).toBe(3);
    await again.client.connect();
    await settled(again.client);
    expect(commandsOf(again).map(({ id: command }) => command)).toEqual(written);

    const count = async (table: typeof action_groups | typeof sync_commands) =>
      (
        await devices.owner
          .select({ id: table.id })
          .from(table)
          .where(and(eq(table.tenant_id, owner.tenant), eq(table.user_id, owner.user)))
      ).length;
    expect(await count(sync_commands)).toBe(3);
    expect(await count(action_groups)).toBe(3);
    expect(await serverWorkspaces(owner.tenant)).toMatchObject([
      { id, name: 'مورّدين', name_alt: 'Suppliers' },
    ]);
    // The stored outcomes came down with the server's rows.
    await holds('the outcomes', again.db, async (db) => (await localOutcomes(db)).length === 3);
    await holdsWorkspaces(again.db, [{ id, name: 'مورّدين', name_alt: 'Suppliers' }]);
    expect(
      (await localOutcomes(again.db)).map(({ id: command, status }) => [command, status]),
    ).toEqual(written.map((command) => [command, 'applied']));
  });
});

describe('rule 11: upsert_remap on the devices', { timeout: 60_000 }, () => {
  test('[§3.4-11] [F0.5-AC8] two offline devices create «مورّدين» and use it: the laptop moves its row and what names it to the surviving id, and both devices hold one row', async () => {
    const owner = await newOwner();
    const phone = await deviceOf(owner);
    // The laptop writes again while its first upload is under way, before it learns of the remap.
    let duringUpload: (() => Promise<void>) | undefined;
    const laptop = await deviceOf(owner, {
      api: (real) => {
        return {
          token: real.token,
          upload: async (request) => {
            const write = duringUpload;
            duringUpload = undefined;
            await write?.();
            return real.upload(request);
          },
        };
      },
    });
    const mine = newId();
    const theirs = newId();
    await phone.client.write(createWorkspace, { id: mine, name: 'مورّدين', sort_key: 'a0' });
    const create = await laptop.client.write(createWorkspace, {
      id: theirs,
      name: 'مورّدين',
      sort_key: 'a5',
    });
    await laptop.client.write(updateWorkspace, { id: theirs, patch: { name_alt: 'Suppliers' } });
    // A command that only another version of the app has, naming the laptop's row: the server keeps it for an update.
    await queueAsOtherVersion(
      laptop,
      [],
      [{ name: 'test_workspaces.pin', args: { id: theirs }, client_seq: await nextSeq(laptop.db) }],
    );
    let pending = '';
    duringUpload = async () => {
      pending = await laptop.client.write(updateWorkspace, {
        id: theirs,
        patch: { sort_key: 'a1' },
      });
    };
    await phone.client.connect();
    await settled(phone.client);
    await laptop.client.connect();
    await settled(laptop.client);

    const survivor = [{ id: mine, name: 'مورّدين', name_alt: 'Suppliers', sort_key: 'a1' }];
    expect(await serverWorkspaces(owner.tenant)).toMatchObject(survivor);
    // After the server's checkpoint: before it, the laptop shows its own copy under the surviving id.
    await holdsOutcome(laptop.db, pending);
    for (const { db } of [phone, laptop]) await holdsWorkspaces(db, survivor);

    // The command queued before the remap went with the laptop's id; the server rewrote it (§3.4 rule 11).
    const sent = commandsOf(laptop).find(({ id }) => id === pending);
    expect(sent?.args).toMatchObject({ id: theirs });
    // The laptop rewrote what it keeps itself: the remap, the undo log and the kept command.
    expect(await laptop.db.readTransaction((tx) => resolveId(tx, theirs))).toBe(mine);
    const undo = await laptop.db.getAll<{ entity_id: string }>(
      `SELECT DISTINCT entity_id FROM local_action_log WHERE entity_type = 'workspaces'`,
    );
    expect(undo).toEqual([{ entity_id: mine }]);
    const kept = await laptop.db.getAll<{ code: string; args: string }>(
      'SELECT code, args FROM local_rejected_commands',
    );
    expect(kept).toEqual([{ code: 'E_UNKNOWN_COMMAND', args: JSON.stringify({ id: mine }) }]);
    // A screen that still holds the old id writes through the surviving one.
    await laptop.client.write(updateWorkspace, {
      id: await laptop.db.readTransaction((tx) => resolveId(tx, theirs)),
      patch: { name_alt: 'الموردين' },
    });
    await settled(laptop.client);
    await holdsWorkspaces(phone.db, [{ id: mine, name_alt: 'الموردين' }]);

    const outcome = (await localOutcomes(laptop.db)).find(({ id }) => id === create);
    expect(outcome).toMatchObject({ status: 'reconciled' });
    expect(JSON.parse(outcome?.id_remap ?? 'null')).toEqual({ [theirs]: mine });
  });
});

describe('rule 14: the dependent cascade on the device', { timeout: 60_000 }, () => {
  test('[§3.4-14] [F0.5-AC3] a batch of five where the server refuses the 2nd and the 4th needs it: the device rolls back both, keeps 1, 3 and 5, and groups the 4th under its root', async () => {
    const owner = await newOwner();
    const laptop = await deviceOf(owner);
    const [w1, w2, w3] = [newId(), newId(), newId()];
    const first = await laptop.client.write(createWorkspace, {
      id: w1,
      name: 'Bakery',
      sort_key: 'a0',
    });
    // An app of another version that did not check the share: the server refuses it (an invariant of the table), and
    // the update of the same row after it.
    const [root] = await queueAsOtherVersion(
      laptop,
      [workspaceRow(owner, w2, 'Workshop', { capacity_share_pct: 150 })],
      [
        {
          name: createWorkspace.name,
          args: { id: w2, name: 'Workshop', capacity_share_pct: 150 },
          client_seq: await nextSeq(laptop.db),
        },
      ],
    );
    const third = await laptop.client.write(updateSettings, {
      group: 'general',
      patch: { numerals: 'arab' },
    });
    const [fourth] = await queueAsOtherVersion(
      laptop,
      [{ sql: `UPDATE workspaces SET name = 'Atelier' WHERE id = ?`, values: [w2] }],
      [
        {
          name: updateWorkspace.name,
          args: { id: w2, patch: { name: 'Atelier' } },
          client_seq: await nextSeq(laptop.db),
        },
      ],
    );
    const fifth = await laptop.client.write(createWorkspace, {
      id: w3,
      name: 'Clinic',
      sort_key: 'a1',
    });
    expect((await localWorkspaces(laptop.db)).map(({ id }) => id)).toEqual([w1, w3, w2]);

    await laptop.client.connect();
    await settled(laptop.client);
    expect(commandsOf(laptop)).toHaveLength(5);
    await holdsWorkspaces(laptop.db, [
      { id: w1, name: 'Bakery' },
      { id: w3, name: 'Clinic' },
    ]);
    const [settings] = await laptop.db.getAll<{ numerals: string }>(
      'SELECT numerals FROM user_settings',
    );
    expect(settings?.numerals).toBe('arab');
    await holds(
      'the five outcomes',
      laptop.db,
      async (db) => (await localOutcomes(db)).length === 5,
    );
    expect(await localOutcomes(laptop.db)).toEqual([
      {
        id: first,
        status: 'applied',
        error_code: null,
        root_command_id: null,
        root_error_code: null,
        id_remap: null,
      },
      {
        id: root,
        status: 'rejected',
        error_code: 'E_INVALID_REQUEST',
        root_command_id: null,
        root_error_code: null,
        id_remap: null,
      },
      {
        id: third,
        status: 'applied',
        error_code: null,
        root_command_id: null,
        root_error_code: null,
        id_remap: null,
      },
      {
        id: fourth,
        status: 'rejected',
        error_code: 'E_DEPENDENCY_REJECTED',
        root_command_id: root,
        root_error_code: 'E_INVALID_REQUEST',
        id_remap: null,
      },
      {
        id: fifth,
        status: 'applied',
        error_code: null,
        root_command_id: null,
        root_error_code: null,
        id_remap: null,
      },
    ]);
    // What the UI groups under the root: the refusals that name it.
    const group = await laptop.db.getAll<{ id: string }>(
      'SELECT id FROM sync_commands WHERE root_command_id = ?',
      [root ?? ''],
    );
    expect(group).toEqual([{ id: fourth }]);
    // A refusal of the data: nothing kept, nothing to undo.
    expect(laptop.client.status$.get()).toMatchObject({ pending: 0, kept: 0 });
  });

  test('[§3.4-14] [F0.5-AC12] a cascade from a command that the server does not accept (other arguments) keeps the root and its dependant on the device, and rolls both back', async () => {
    const owner = await newOwner();
    const laptop = await deviceOf(owner);
    const id = newId();
    // An app of a newer version whose create has an argument that this server does not know.
    const [root] = await queueAsOtherVersion(
      laptop,
      [workspaceRow(owner, id, 'Workshop')],
      [
        {
          name: createWorkspace.name,
          args: { id, name: 'Workshop', color: 'teal' },
          client_seq: await nextSeq(laptop.db),
        },
      ],
    );
    const dependant = await laptop.client.write(updateWorkspace, {
      id,
      patch: { name: 'Atelier' },
    });
    await laptop.client.connect();
    await settled(laptop.client);
    await holdsWorkspaces(laptop.db, []);
    const kept = await laptop.db.getAll<{ id: string; code: string }>(
      'SELECT id, code FROM local_rejected_commands ORDER BY client_seq',
    );
    expect(kept).toEqual([
      { id: root, code: 'E_INVALID_ARGS' },
      { id: dependant, code: 'E_DEPENDENCY_REJECTED' },
    ]);
    expect(laptop.client.status$.get()).toMatchObject({ pending: 0, kept: 2 });
  });
});

describe('tenants: the stream of a device', { timeout: 60_000 }, () => {
  test('[F0.5-AC5] a device receives the rows of its tenant and its own user only, while another tenant and a colleague write', async () => {
    const first = await newOwner();
    const second = await newOwner();
    const colleague = { user: newId(), email: `matrix-colleague-${owners}@example.com` };
    await addUser(devices.owner, first.tenant, colleague.user, colleague.email);

    const phone = await deviceOf(first, { online: true });
    const stranger = await deviceOf(second, { online: true });
    const theirs = await deviceOf({ ...first, ...colleague }, { online: true });
    const bakery = newId();
    // The settings first: once the colleague holds the bakery, its stream has passed them.
    await phone.client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    await phone.client.write(createWorkspace, { id: bakery, name: 'Bakery' });
    await settled(phone.client);
    // Written after the phone's rows: once its outcome came down, the stranger's stream has passed them.
    const own = newId();
    const create = await stranger.client.write(createWorkspace, { id: own, name: 'Clinic' });
    await settled(stranger.client);
    await holdsOutcome(stranger.db, create);
    await holdsWorkspaces(stranger.db, [{ id: own }]);
    await holdsWorkspaces(theirs.db, [{ id: bakery }]);

    for (const [device, tenant, user] of [
      [stranger, second.tenant, second.user],
      [theirs, first.tenant, colleague.user],
    ] as const) {
      for (const [table, columns] of Object.entries(SYNCED_TABLES)) {
        const rows = await device.db.getAll<{ tenant_id: string; user_id?: string }>(
          `SELECT * FROM ${table}`,
        );
        expect(
          rows.filter((row) => row.tenant_id !== tenant),
          table,
        ).toEqual([]);
        if ('user_id' in columns) {
          expect(
            rows.filter((row) => row.user_id !== user),
            table,
          ).toEqual([]);
        }
      }
    }
    // Nor anywhere in what PowerSync stored for the stranger, such as an operation not applied yet.
    const leaked = await stranger.db.getAll<{ n: number }>(
      `SELECT count(*) AS n FROM ps_oplog WHERE instr(data, ?) > 0 OR instr(data, ?) > 0`,
      [first.tenant, bakery],
    );
    expect(leaked).toEqual([{ n: 0 }]);
    // The colleague shares the tenant's workspaces, not the owner's settings or history.
    const settings = await theirs.db.getAll<{ theme: string }>('SELECT theme FROM user_settings');
    expect(settings).toEqual([{ theme: 'system' }]);
  });
});
