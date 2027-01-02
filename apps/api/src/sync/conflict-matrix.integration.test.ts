// SPDX-License-Identifier: AGPL-3.0-only
// The conflict matrix of 02-architecture §3.4 (T0.5-09): rules 1–14, each with two devices of one user that work offline
// and upload through `POST /v1/sync/upload` as the wire contract says, and a server writer (the pipeline) on the same
// rows. Every test checks the rows of the server, the outcomes in `sync_commands` and what PowerSync sends to both
// devices (`viewOf`). Rules that need a table of a later milestone are `todo`s naming the task that brings it.
// The executor's own cases (savepoints, replay, remap) are also in packages/sync/src/server/apply.integration.test.ts.
// What the devices then hold (remap rewrite, rollback, cascade, crash replay, convergence within 10 s) is the device half,
// conflict-devices.integration.test.ts, with real clients through PowerSync.
import { randomUUID } from 'node:crypto';
import {
  COMMANDS,
  type CommandOutcome,
  deterministicId,
  type Json,
  type OutcomeStatus,
  type Touches,
} from '@dawwen/core';
import { type Database, runCommand, schema } from '@dawwen/db';
import { CONTAINER_STOP_MS } from '@dawwen/testing';
import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { SessionService, type SessionTokens } from '../auth/sessions.js';
import { A, type AuthStack, B, startAuthStack } from '../auth/testing/stack.js';
import { DATABASE } from '../database/database.module.js';
import {
  createWorkspace,
  deleteWorkspace,
  MATRIX_COMMANDS,
  restoreWorkspace,
  updateWorkspace,
} from './testing/commands.js';
import { Device, viewOf, type Who } from './testing/devices.js';

const {
  action_groups,
  action_log,
  briefs,
  focus_sessions,
  items,
  notifications,
  reminders,
  sync_commands,
  time_entries,
  user_settings,
  workspaces,
} = schema;

let stack: AuthStack;
/** Two devices of the owner of tenant A, and one of tenant B. */
let phone: Device;
let laptop: Device;
let stranger: Device;

async function signIn(who: typeof A, platform: 'ios' | 'web'): Promise<SessionTokens> {
  const sessions = stack.app.get(SessionService);
  const device = {
    platform,
    form_factor: platform === 'ios' ? 'phone' : 'web',
    app_version: '1.0',
    locale: 'ar',
  } as const;
  const { tokens } = await stack.db.withTenant({ tenantId: who.tenant }, (tx) =>
    sessions.start(
      tx,
      { tenantId: who.tenant, userId: who.user, device, method: 'magic_link' },
      { ip: '203.0.113.7', userAgent: 'test' },
    ),
  );
  return tokens;
}

const ownerA: Who = { tenant: A.tenant, user: A.user };
const ownerB: Who = { tenant: B.tenant, user: B.user };

beforeAll(async () => {
  stack = await startAuthStack({}, { commands: MATRIX_COMMANDS });
  phone = new Device(stack.app, ownerA, await signIn(A, 'ios'), 'ios-42');
  laptop = new Device(stack.app, ownerA, await signIn(A, 'web'), 'web-17');
  stranger = new Device(stack.app, ownerB, await signIn(B, 'ios'), 'ios-42');
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

beforeEach(async () => {
  await stack.owner.execute(
    sql`TRUNCATE calendar_links, calendar_events, calendars, corrections, sync_commands, action_log, action_groups, memory_facts, entity_aliases, capture_requests, captures, notification_deliveries, notifications, scheduled_runs, reminders, item_tags, item_people, item_postponements, item_field_locks, item_occurrence_overrides, time_entries, focus_sessions, items, tags, projects, project_groups, person_workspaces, calendar_overrides, ai_usage_rollups, workspaces`,
  );
  await stack.owner.execute(
    sql`UPDATE user_settings SET numerals = 'latn', theme = 'system', location_city = NULL, time_prefs = '{}'::jsonb`,
  );
});

/**
 * The server writer: a command of the pipeline, run on the server like the worker runs it, never through an upload.
 * `source` and the actor come from the caller (§3.4 rule 13).
 */
async function pipelineRuns(name: string, args: Json): Promise<void> {
  const command = MATRIX_COMMANDS.find((one) => one.name === name);
  if (!command) throw new Error(`no command ${name}`);
  const db = stack.app.get<Database>(DATABASE);
  const ids = phone.newId;
  await db.withTenant({ tenantId: A.tenant, userId: A.user }, (tx) =>
    runCommand(tx, command, args, {
      session: { tenantId: A.tenant, userId: A.user },
      origin: { source: 'pipeline', actor: { kind: 'pipeline', ref: { stage: 'file' } } },
      now: new Date(),
      newId: ids,
    }),
  );
}

const workspaceRows = () =>
  stack.owner
    .select({
      id: workspaces.id,
      name: workspaces.name,
      name_alt: workspaces.name_alt,
      sort_key: workspaces.sort_key,
      deleted_at: workspaces.deleted_at,
    })
    .from(workspaces)
    .orderBy(asc(workspaces.sort_key), asc(workspaces.id));

const settingsOf = async (user: string) => {
  const [row] = await stack.owner
    .select()
    .from(user_settings)
    .where(eq(user_settings.user_id, user));
  return row;
};

const outcomeRows = () =>
  stack.owner
    .select()
    .from(sync_commands)
    .orderBy(asc(sync_commands.received_at), asc(sync_commands.client_seq));

const logOf = (entity: string) =>
  stack.owner
    .select({
      command: action_log.command,
      before: action_log.before,
      after: action_log.after,
      group: action_log.group_id,
    })
    .from(action_log)
    .where(eq(action_log.entity_id, entity))
    .orderBy(asc(action_log.at), asc(action_log.seq));

/**
 * What PowerSync sends to the devices of the owner. Its streams are per user, so the phone and the laptop receive the
 * same rows: these are the rows that replace their optimistic state (§3.3). Applying them on a device, rolling back
 * refused commands and rewriting local ids from `id_remap` is the client's part: conflict-devices.integration.test.ts.
 */
const ownersView = () => viewOf(stack.owner, ownerA);

const statusOf = (outcomes: readonly CommandOutcome[]): OutcomeStatus[] =>
  outcomes.map(({ status }) => status);

const applied = (id: string): CommandOutcome => ({
  id,
  status: 'applied',
  error_code: null,
  root_command_id: null,
  root_error_code: null,
  id_remap: null,
});
const rejected = (id: string, code: string, root?: { id: string; code: string }) => ({
  ...applied(id),
  status: 'rejected',
  error_code: code,
  root_command_id: root?.id ?? null,
  root_error_code: root?.code ?? null,
});

/** A workspace that both devices have already received. */
async function sharedWorkspace(name = 'Bakery', sort_key = 'a0'): Promise<string> {
  const id = phone.newId();
  phone.issue(createWorkspace.name, { id, name, sort_key });
  expect(statusOf(await phone.sync())).toEqual(['applied']);
  return id;
}

describe('rule 1: ids come from the device', () => {
  test('[§3.4-1] a row keeps the UUIDv7 its device gave it, and later commands of both devices name it by that id before the server answered', async () => {
    const id = phone.newId();
    expect(id).toMatch(/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    const create = phone.issue(createWorkspace.name, { id, name: 'Bakery' });
    // Offline, in the same outbox: the rename names the row the server has not seen yet.
    const rename = phone.issue(updateWorkspace.name, { id, patch: { name: 'Atelier' } });
    expect(await phone.sync()).toEqual([applied(create.id), applied(rename.id)]);

    // The laptop received the row and edits it by the same id.
    const edit = laptop.issue(updateWorkspace.name, { id, patch: { name_alt: 'أتيليه' } });
    expect(await laptop.sync()).toEqual([applied(edit.id)]);

    expect(await workspaceRows()).toMatchObject([{ id, name: 'Atelier', name_alt: 'أتيليه' }]);
    // Each command is known by its own id.
    expect((await outcomeRows()).map(({ id: commandId }) => commandId)).toEqual([
      create.id,
      rename.id,
      edit.id,
    ]);
    const view = await ownersView();
    expect(view['workspaces']).toMatchObject([{ id, name: 'Atelier' }]);
  });
});

describe('rule 2: field-level last writer wins, in the order the server receives them', () => {
  test('[§3.4-2] [F0.5-AC1] two devices offline edit different fields of one row: both changes survive and both devices receive the result', async () => {
    const id = await sharedWorkspace();
    phone.issue(updateWorkspace.name, { id, patch: { name: 'Atelier' } });
    laptop.issue(updateWorkspace.name, { id, patch: { name_alt: 'ورشة' } });
    // The same for the settings, the one synced row with an offline command in M0.
    phone.issue('settings.update', { group: 'general', patch: { numerals: 'arab' } });
    laptop.issue('settings.update', { group: 'general', patch: { theme: 'dark' } });
    phone.issue('settings.update', { group: 'time_prefs', patch: { work_days: [0, 1, 2, 3, 4] } });
    laptop.issue('settings.update', { group: 'time_prefs', patch: { week_start: 0 } });
    expect(statusOf([...(await phone.sync()), ...(await laptop.sync())])).toEqual(
      Array(6).fill('applied'),
    );

    expect(await workspaceRows()).toMatchObject([{ id, name: 'Atelier', name_alt: 'ورشة' }]);
    const settings = await settingsOf(A.user);
    expect(settings).toMatchObject({ numerals: 'arab', theme: 'dark' });
    // Inside a JSON group too: each device changed only its own key.
    expect(settings?.time_prefs).toMatchObject({ work_days: [0, 1, 2, 3, 4], week_start: 0 });
    const view = await ownersView();
    expect(view['user_settings']).toMatchObject([{ numerals: 'arab', theme: 'dark' }]);
  });

  test('[§3.4-2] the same field on both devices: the later arrival wins whatever the clocks say, and the server stamps updated_at', async () => {
    const id = await sharedWorkspace();
    const stamp = async () =>
      (
        await stack.owner
          .select({ updated_at: workspaces.updated_at })
          .from(workspaces)
          .where(eq(workspaces.id, id))
      )[0]?.updated_at.getTime() ?? 0;
    const created = await stamp();
    // The laptop's clock is a day behind: it issued "earlier", but it reaches the server last.
    laptop.clock = () => new Date(Date.now() - 86_400_000);
    phone.issue(updateWorkspace.name, { id, patch: { name: 'Phone name' } });
    laptop.issue(updateWorkspace.name, { id, patch: { name: 'Laptop name' } });
    phone.issue('settings.update', { group: 'general', patch: { numerals: 'arab' } });
    laptop.issue('settings.update', { group: 'general', patch: { numerals: 'latn' } });
    await phone.sync();
    const started = new Date();
    await laptop.sync();
    laptop.clock = () => new Date();

    expect(await workspaceRows()).toMatchObject([{ id, name: 'Laptop name' }]);
    expect((await settingsOf(A.user))?.numerals).toBe('latn');
    // The loser's value is in the history, as the `before` of the winner (rule 9).
    expect(await logOf(id)).toMatchObject([
      { command: createWorkspace.name, before: null },
      { before: { name: 'Bakery' }, after: { name: 'Phone name' } },
      { before: { name: 'Phone name' }, after: { name: 'Laptop name' } },
    ]);
    // Neither device's clock (the laptop's is a day behind): the server's, at the laptop's arrival.
    const updated = await stamp();
    expect(updated).toBeGreaterThan(created);
    expect(updated).toBeGreaterThanOrEqual(started.getTime() - 1000);
  });

  test('[§3.4-2] a device cannot send updated_at: it is not an argument', async () => {
    const id = await sharedWorkspace();
    const tampered = phone.issue(updateWorkspace.name, {
      id,
      patch: { name: 'Atelier', updated_at: '2020-01-01T00:00:00.000Z' },
    });
    expect(await phone.sync()).toEqual([rejected(tampered.id, 'E_INVALID_ARGS')]);
    expect(await workspaceRows()).toMatchObject([{ name: 'Bakery' }]);
  });

  test('[§3.4-2] a device edit and the server writer on different fields both survive; on the same field the later one wins', async () => {
    const id = await sharedWorkspace();
    phone.issue(updateWorkspace.name, { id, patch: { name: 'Atelier' } });
    await pipelineRuns(updateWorkspace.name, { id, patch: { name_alt: 'ورشة', name: 'Pipeline' } });
    await phone.sync();
    expect(await workspaceRows()).toMatchObject([{ name: 'Atelier', name_alt: 'ورشة' }]);
    const groups = await stack.owner
      .select({ source: action_groups.source })
      .from(action_groups)
      .orderBy(asc(action_groups.created_at));
    expect(groups.map(({ source }) => source)).toEqual(['ui', 'pipeline', 'ui']);
  });

  test('[§3.4-2] [F4.3] one notification read on one device and dismissed on the other offline: dismissed in either order, read once, on both devices', async () => {
    for (const [first, second] of [
      [phone, laptop],
      [laptop, phone],
    ] as const) {
      const id = phone.newId();
      await stack.owner.insert(notifications).values({
        id,
        tenant_id: A.tenant,
        user_id: A.user,
        kind: 'reminder',
        title: 'ابعت الفاتورة',
        dedupe_key: `reminder:${id}`,
        status: 'sent',
      });
      first.issue('notification.read', { ids: [id] });
      second.issue('notification.dismiss', { id });
      expect(statusOf([...(await first.sync()), ...(await second.sync())])).toEqual([
        'applied',
        'applied',
      ]);
      const [row] = await stack.owner
        .select({ status: notifications.status, read_at: notifications.read_at })
        .from(notifications)
        .where(eq(notifications.id, id));
      expect(row?.status).toBe('dismissed');
      // The first arrival set it; the second kept it.
      const [log] = await logOf(id);
      expect(log?.after).toMatchObject({ read_at: expect.any(String) as unknown });
      expect(row?.read_at?.toISOString()).toBe((log?.after as { read_at: string }).read_at);
      const view = await ownersView();
      expect(view['notifications']).toContainEqual(
        expect.objectContaining({ id, status: 'dismissed' }),
      );
    }
  });

  test('[§3.4-2] [F5.2] one brief played on two devices offline: the earliest play and the furthest position, in either order, on both devices', async () => {
    const orders = [
      [phone, laptop],
      [laptop, phone],
    ] as const;
    for (const [index, [first, second]] of orders.entries()) {
      const id = phone.newId();
      await stack.owner.insert(briefs).values({
        id,
        tenant_id: A.tenant,
        user_id: A.user,
        date: `2026-12-${20 + index}`,
        locale: 'ar',
        audio_object_key: `t/${A.tenant}/tts/${id}.mp3`,
        status: 'ready',
      });
      // The first device played the whole brief at 08:00; the second a part of it at 08:30.
      first.issue(
        'brief.markPlayed',
        { id, listened_ms: 118_000 },
        {
          issued_at: '2026-12-20T08:00:00.000Z',
        },
      );
      second.issue(
        'brief.markPlayed',
        { id, listened_ms: 30_000 },
        {
          issued_at: '2026-12-20T08:30:00.000Z',
        },
      );
      expect(statusOf([...(await first.sync()), ...(await second.sync())])).toEqual([
        'applied',
        'applied',
      ]);
      const [row] = await stack.owner
        .select({ played_at: briefs.played_at, listened_ms: briefs.listened_ms })
        .from(briefs)
        .where(eq(briefs.id, id));
      expect(row).toEqual({
        played_at: new Date('2026-12-20T08:00:00.000Z'),
        listened_ms: 118_000,
      });
      const view = await ownersView();
      const synced = view['briefs']?.find((one) => one['id'] === id);
      expect(synced).toMatchObject({ listened_ms: 118_000 });
      expect(new Date(String(synced?.['played_at']))).toEqual(row?.played_at);
    }
  });

  test('[§3.4-2] [F4.3] a reminder snoozed on one device and cancelled on the other offline: cancelled in either order, never brought back by the stale snooze', async () => {
    const workspace = await sharedWorkspace();
    for (const [first, second] of [
      [phone, laptop],
      [laptop, phone],
    ] as const) {
      const [item, id] = [phone.newId(), phone.newId()];
      await stack.owner.insert(items).values({
        id: item,
        tenant_id: A.tenant,
        workspace_id: workspace,
        type: 'task',
        status: 'todo',
        title: 'كلم المورد',
        sort_key: 'a0',
        created_by: { kind: 'system' },
      });
      phone.issue('reminder.create', {
        id,
        item_id: item,
        rule: 'absolute',
        fire_at: '2027-01-03T16:00:00.000Z',
      });
      expect(statusOf(await phone.sync())).toEqual(['applied']);
      const snoozer = first === phone ? first : second;
      const canceller = snoozer === phone ? laptop : phone;
      snoozer.issue('reminder.snooze', { id, until: '2027-01-03T16:10:00.000Z' });
      canceller.issue('reminder.cancel', { id });
      const outcomes = [...(await first.sync()), ...(await second.sync())];
      const [row] = await stack.owner
        .select({ status: reminders.status, snoozed_until: reminders.snoozed_until })
        .from(reminders)
        .where(eq(reminders.id, id));
      expect(row?.status).toBe('cancelled');
      // A snooze that arrives after the cancel is refused: the reminder stays cancelled on every device.
      expect(statusOf(outcomes)).toEqual(
        first === snoozer ? ['applied', 'applied'] : ['applied', 'rejected'],
      );
      const view = await ownersView();
      expect(view['reminders']).toContainEqual(
        expect.objectContaining({ id, status: 'cancelled' }),
      );
    }
  });

  test.todo(
    '[F0.5-AC1] items: phone edits `title`, desktop edits `priority` of one item offline; both survive within 10 s on both clients (needs the item commands, T4.2-02 and T4.2-17, M1; the tables are in since T4.2-01; the same on workspaces and user_settings runs on devices in conflict-devices.integration.test.ts)',
  );
});

describe('rule 3: the command registry is the allow-list', () => {
  test('[§3.4-3] [F0.5-AC2] a command that is not clientCallable, or arguments that set a server-owned column, are rejected, nothing is written, and the outcome reaches the device', async () => {
    const id = await sharedWorkspace();
    const groups = (await stack.owner.select().from(action_groups)).length;
    const online = phone.issue('settings.setFlag', { flag: 'x', on: true });
    const security = phone.issue('settings.updateSecurity', { patch: { app_lock: false } });
    const owned = phone.issue(updateWorkspace.name, {
      id,
      patch: { name: 'Mine', created_by: { kind: 'agent' } },
    });
    const tenant = phone.issue(updateWorkspace.name, {
      id,
      patch: { name: 'x' },
      tenant_id: B.tenant,
    });
    const user = phone.issue('settings.update', { group: 'general', patch: { user_id: B.user } });
    const unknown = phone.issue('captures.setProcessingState', { id, processing_state: 'done' });
    const invalid = phone.issue('settings.update', { group: 'general', patch: { numerals: 7 } });
    expect(await phone.sync()).toEqual([
      rejected(online.id, 'E_NOT_CLIENT_CALLABLE'),
      rejected(security.id, 'E_NOT_CLIENT_CALLABLE'),
      rejected(owned.id, 'E_SERVER_OWNED'),
      rejected(tenant.id, 'E_SERVER_OWNED'),
      rejected(user.id, 'E_SERVER_OWNED'),
      rejected(unknown.id, 'E_UNKNOWN_COMMAND'),
      rejected(invalid.id, 'E_INVALID_ARGS'),
    ]);
    expect(await workspaceRows()).toMatchObject([{ id, name: 'Bakery' }]);
    expect((await stack.owner.select().from(action_groups)).length).toBe(groups);
    expect(await settingsOf(A.user)).toMatchObject({ numerals: 'latn' });

    // The outcome syncs down, so the device rolls its optimistic value back to the server's row, which it also has.
    const view = await ownersView();
    const outcomes = view['sync_commands'] ?? [];
    expect(outcomes.filter(({ status }) => status === 'rejected')).toHaveLength(7);
    expect(view['workspaces']).toMatchObject([{ id, name: 'Bakery' }]);
  });

  test('[F0.5-AC2] [F1.2-AC7] a `capture.create` whose args set the state of the server is rejected; the server sets it, and it reaches the device', async () => {
    const [own, stored, processed] = [randomUUID(), randomUUID(), randomUUID()];
    const capture = (id: string, more: object = {}) => ({
      id,
      source: 'app_text',
      kind: 'text',
      recorded_at: '2026-12-29T09:00:00.000Z',
      raw_text: 'كلم حسن على الفاتورة',
      ...more,
    });
    const typed = phone.issue('capture.create', capture(own));
    const upload = phone.issue('capture.create', capture(stored, { upload_state: 'stored' }));
    const state = phone.issue('capture.create', capture(processed, { processing_state: 'filed' }));
    expect(await phone.sync()).toEqual([
      applied(typed.id),
      rejected(upload.id, 'E_SERVER_OWNED'),
      rejected(state.id, 'E_SERVER_OWNED'),
    ]);
    // Only the server sets the state: stored, since a typed capture has nothing to upload, and still pending.
    expect((await ownersView())['captures']).toMatchObject([
      { id: own, upload_state: 'stored', processing_state: 'pending', provenance: 'self' },
    ]);
  });
});

describe('rule 4: invariants run on the current state of the server', () => {
  test('[§3.4-4] two devices rename two workspaces to one name offline: each was valid on its device, the later arrival is rejected and rolled back alone', async () => {
    const bakery = await sharedWorkspace('Bakery', 'a0');
    const clinic = await sharedWorkspace('Clinic', 'a1');
    const first = phone.issue(updateWorkspace.name, { id: bakery, patch: { name: 'Studio' } });
    const second = laptop.issue(updateWorkspace.name, { id: clinic, patch: { name: 'studio' } });
    const other = laptop.issue(updateWorkspace.name, { id: clinic, patch: { name_alt: 'عيادة' } });
    expect(await phone.sync()).toEqual([applied(first.id)]);
    expect(await laptop.sync()).toEqual([
      rejected(second.id, 'E_CONFLICT_NATURAL_KEY'),
      applied(other.id),
    ]);
    expect(await workspaceRows()).toMatchObject([
      { id: bakery, name: 'Studio' },
      { id: clinic, name: 'Clinic', name_alt: 'عيادة' },
    ]);
  });

  test('[§3.4-4] a check of the database is an invariant like the others: rejected, not a failure of the batch', async () => {
    const id = await sharedWorkspace();
    const share = laptop.issue(updateWorkspace.name, { id, patch: { capacity_share_pct: 150 } });
    const rename = laptop.issue(updateWorkspace.name, { id, patch: { name: 'Atelier' } });
    expect(await laptop.sync()).toEqual([
      rejected(share.id, 'E_INVALID_REQUEST'),
      applied(rename.id),
    ]);
  });

  test('[§3.4-4] [F6.5-AC2] `reconciled` by a command’s own semantics: `timer.start` on two devices leaves one open session and logs the other', async () => {
    const workspace = await sharedWorkspace();
    const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
    const start = (id: string) => ({ id, mode: 'focus', workspace_id: workspace, minutes: 90 });
    // Both offline: the phone started 60 minutes ago, the laptop 50. The laptop syncs first.
    const [early, late] = [phone.newId(), laptop.newId()];
    const phoneStart = phone.issue('timer.start', start(early), { issued_at: minutesAgo(60) });
    const laptopStart = laptop.issue('timer.start', start(late), { issued_at: minutesAgo(50) });
    expect(await laptop.sync()).toEqual([applied(laptopStart.id)]);
    // The later start keeps running; the phone's session ends where it began, and the phone learns it.
    expect(await phone.sync()).toEqual([{ ...applied(phoneStart.id), status: 'reconciled' }]);
    const sessions = () =>
      stack.owner
        .select({
          id: focus_sessions.id,
          state: focus_sessions.state,
          started_at: focus_sessions.started_at,
          ended_at: focus_sessions.ended_at,
        })
        .from(focus_sessions)
        .orderBy(asc(focus_sessions.started_at));
    const entries = () =>
      stack.owner
        .select({
          focus_session_id: time_entries.focus_session_id,
          started_at: time_entries.started_at,
          ended_at: time_entries.ended_at,
        })
        .from(time_entries)
        .orderBy(asc(time_entries.started_at));
    expect(await sessions()).toEqual([
      {
        id: early,
        state: 'ended',
        started_at: new Date(phoneStart.issued_at),
        ended_at: new Date(laptopStart.issued_at),
      },
      { id: late, state: 'active', started_at: new Date(laptopStart.issued_at), ended_at: null },
    ]);
    expect(await entries()).toEqual([
      {
        focus_session_id: early,
        started_at: new Date(phoneStart.issued_at),
        ended_at: new Date(laptopStart.issued_at),
      },
    ]);
    // Online now, the phone starts again: the laptop's session ends at that start, in the same action group.
    const next = phone.newId();
    const restart = phone.issue('timer.start', start(next), { issued_at: minutesAgo(20) });
    expect(await phone.sync()).toEqual([{ ...applied(restart.id), status: 'reconciled' }]);
    expect((await sessions()).map(({ id, state }) => [id, state])).toEqual([
      [early, 'ended'],
      [late, 'ended'],
      [next, 'active'],
    ]);
    const [, laptopTime] = await entries();
    expect(laptopTime).toEqual({
      focus_session_id: late,
      started_at: new Date(laptopStart.issued_at),
      ended_at: new Date(restart.issued_at),
    });
    const [outcome] = await stack.owner
      .select({ group: sync_commands.action_group_id })
      .from(sync_commands)
      .where(eq(sync_commands.id, restart.id));
    const logged = await stack.owner
      .select({ entity_type: action_log.entity_type, entity_id: action_log.entity_id })
      .from(action_log)
      .where(eq(action_log.group_id, outcome?.group ?? ''))
      .orderBy(asc(action_log.seq));
    expect(logged.map(({ entity_type }) => entity_type)).toEqual([
      'time_entries',
      'focus_sessions',
      'focus_sessions',
    ]);
    expect(logged.map(({ entity_id }) => entity_id).slice(1)).toEqual([late, next]);
  });

  test.todo(
    '[§3.4-4] `reconciled` by a command’s own semantics: `capacity.set_share` clamps and raises a conflict (F6.2, M3)',
  );
  test.todo(
    '[§3.4-4] a `sync_rejected` notification only when user-visible data was lost (needs notifications, T3.7-14)',
  );
});

describe('rule 5: deletes are soft, and a delete wins over a concurrent edit', () => {
  test.each([
    ['the edit arrives first', ['laptop', 'phone']],
    ['the delete arrives first', ['phone', 'laptop']],
  ] as const)(
    '[§3.4-5] %s: the row stays deleted, the edit is in action_log and the row is restorable',
    async (_, order) => {
      const id = await sharedWorkspace();
      const remove = phone.issue(deleteWorkspace.name, { id });
      const edit = laptop.issue(updateWorkspace.name, { id, patch: { name: 'Atelier' } });
      const devices = { phone, laptop };
      for (const name of order) await devices[name].sync();

      const outcomes = await outcomeRows();
      expect(
        outcomes
          .filter(({ id: c }) => c === remove.id || c === edit.id)
          .map(({ status }) => status),
      ).toEqual(['applied', 'applied']);
      const [row] = await workspaceRows();
      expect(row?.deleted_at).not.toBeNull();
      // The edit is not lost: the history has it, and so has the row behind the tombstone.
      expect((await logOf(id)).map(({ after }) => after)).toContainEqual({ name: 'Atelier' });
      const view = await ownersView();
      expect(view['workspaces']?.[0]?.['deleted_at']).not.toBeNull();

      // Recently deleted: restored with the edit.
      phone.issue(restoreWorkspace.name, { id });
      await phone.sync();
      expect(await workspaceRows()).toMatchObject([{ id, name: 'Atelier', deleted_at: null }]);
    },
  );

  test('[§3.4-5] the name of a deleted row is free again, and the delete stays a tombstone, not a removed row', async () => {
    const id = await sharedWorkspace();
    phone.issue(deleteWorkspace.name, { id });
    const again = phone.newId();
    phone.issue(createWorkspace.name, { id: again, name: 'Bakery', sort_key: 'a1' });
    expect(statusOf(await phone.sync())).toEqual(['applied', 'applied']);
    expect((await workspaceRows()).map((row) => row.id)).toEqual([id, again]);
  });
});

describe('rule 6: a person beats a machine', () => {
  test.todo(
    '[§3.4-6] a user edit writes `item_field_locks` for its fields; the pipeline writing a locked field in the same transaction turns it into a suggestion (`needs_review`) (needs the lock writers, T4.2-17 and T2.3-06, M1; the tables are in since T4.2-01)',
  );
});

describe('rule 7: append-only where history matters', () => {
  test('[§3.4-7] the history rows of uploads are insert-only: the app role cannot change them, and a replay leaves them as they were', async () => {
    for (const table of ['action_groups', 'action_log', 'sync_commands']) {
      const { rows } = await stack.owner.execute<{ update: boolean; delete: boolean }>(
        sql`SELECT has_table_privilege('dawwen_app', ${table}, 'UPDATE') AS update,
                   has_table_privilege('dawwen_app', ${table}, 'DELETE') AS delete`,
      );
      expect(rows, table).toEqual([{ update: false, delete: false }]);
    }
    const id = phone.newId();
    const batch = [
      phone.issue(createWorkspace.name, { id, name: 'Bakery' }),
      phone.issue(updateWorkspace.name, { id, patch: { name: 'Atelier' } }),
    ];
    await phone.sync();
    const history = async () =>
      JSON.stringify([
        await stack.owner.select().from(action_groups).orderBy(asc(action_groups.id)),
        await stack.owner.select().from(action_log).orderBy(asc(action_log.id)),
        await outcomeRows(),
      ]);
    const before = await history();
    expect(statusOf((await phone.send(batch)).outcomes)).toEqual(['applied', 'applied']);
    expect(await history()).toBe(before);
  });

  // The set-once rule lives in each command (here the stand-in delete); this shows the outcome both devices then get.
  test('[§3.4-7] a set-once column keeps its first value: a second delete from the other device is applied and changes nothing', async () => {
    const id = await sharedWorkspace();
    phone.issue(deleteWorkspace.name, { id });
    laptop.issue(deleteWorkspace.name, { id });
    await phone.sync();
    const [first] = await workspaceRows();
    await laptop.sync();
    expect((await workspaceRows())[0]?.deleted_at).toEqual(first?.deleted_at);
    expect((await logOf(id)).filter(({ after }) => after && 'deleted_at' in after)).toHaveLength(1);
  });

  test.todo(
    '[§3.4-7] `item_postponements`, `habit_logs`, `time_entries` (with `confirmed_at` set once and `voids_entry_id`), `corrections`, `extraction_reviews`, `capture_requests`, `capture_events` are insert-only and `items.postponed_count` is recomputed (each with its table and command: `item_postponements` T4.2-01 with the postpone command of F5.4 M1, T1.1-06 M1, F2.9 M1, F6.5 M3, T7.3-05 M6)',
  );
});

describe('rule 8: order by fractional sort_key', () => {
  test('[§3.4-8] two devices move rows between the same neighbours offline: no row is renumbered and both devices see one order', async () => {
    const first = await sharedWorkspace('One', 'a0');
    const last = await sharedWorkspace('Two', 'a1');
    const x = await sharedWorkspace('Three', 'a2');
    const y = await sharedWorkspace('Four', 'a3');
    const untouched = await stack.owner
      .select({ id: workspaces.id, updated_at: workspaces.updated_at })
      .from(workspaces)
      .orderBy(asc(workspaces.id));
    // Both pick a key between "a0" and "a1" without knowing of the other; the laptop picks the same one.
    phone.issue(updateWorkspace.name, { id: x, patch: { sort_key: 'a0V' } });
    laptop.issue(updateWorkspace.name, { id: y, patch: { sort_key: 'a0V' } });
    expect(statusOf([...(await phone.sync()), ...(await laptop.sync())])).toEqual([
      'applied',
      'applied',
    ]);

    // Bytes, then id, as on the devices (`COLLATE "C"`): the same order everywhere.
    const tie = [x, y].sort();
    expect((await workspaceRows()).map(({ id }) => id)).toEqual([first, ...tie, last]);
    const now = await stack.owner
      .select({ id: workspaces.id, updated_at: workspaces.updated_at })
      .from(workspaces)
      .orderBy(asc(workspaces.id));
    const unchanged = (rows: typeof now) => rows.filter(({ id }) => id === first || id === last);
    expect(unchanged(now)).toEqual(unchanged(untouched));
  });
});

describe('rule 9: long text is last writer wins, and earlier versions stay in the history', () => {
  test('[§3.4-9] two devices rewrite the same text: the later arrival wins, the earlier text is in action_log.before', async () => {
    const id = await sharedWorkspace();
    // `name_alt` stands in for long text until `items.body` exists; it holds at most 60 characters (F4.1).
    const long = (who: string) => `${who}: ${'نص طويل '.repeat(5)}`;
    phone.issue(updateWorkspace.name, { id, patch: { name_alt: long('phone') } });
    laptop.issue(updateWorkspace.name, { id, patch: { name_alt: long('laptop') } });
    await phone.sync();
    await laptop.sync();
    expect((await workspaceRows())[0]?.name_alt).toBe(long('laptop'));
    const versions = (await logOf(id)).map(({ before }) => before?.['name_alt']);
    expect(versions).toContain(long('phone'));
  });

  test.todo(
    '[§3.4-9] `items.body`, and its history redacted after 90 days (needs the body edit, T4.2-17, M1, and the redaction of 02 §9.4.1)',
  );
});

describe('rule 10: uploads are idempotent', () => {
  test('[§3.4-10] [F0.5-AC4] a batch replayed after a crash between commit and answer gets the stored outcomes, with no duplicate rows or effects', async () => {
    const id = phone.newId();
    const batch = [
      phone.issue(createWorkspace.name, { id, name: 'Bakery' }),
      phone.issue(updateWorkspace.name, { id, patch: { name: 'Atelier' } }),
      phone.issue('settings.update', { group: 'general', patch: { numerals: 'arab' } }),
      phone.issue('settings.setFlag', { flag: 'x', on: true }),
    ];
    // The commit happened; the answer was lost. The device sends the batch again, with what it queued since.
    const first = await phone.send(batch);
    const counts = async () => ({
      groups: (await stack.owner.select().from(action_groups)).length,
      log: (await stack.owner.select().from(action_log)).length,
      outcomes: (await outcomeRows()).length,
      workspaces: (await workspaceRows()).length,
    });
    const after = await counts();
    const later = phone.issue(updateWorkspace.name, { id, patch: { name_alt: 'ورشة' } });
    const again = await phone.sync();
    expect(again).toEqual([...first.outcomes, applied(later.id)]);
    expect(await counts()).toEqual({
      ...after,
      groups: after.groups + 1,
      log: after.log + 1,
      outcomes: 5,
    });
    expect(await workspaceRows()).toMatchObject([{ name: 'Atelier', name_alt: 'ورشة' }]);
  });

  test('[§3.4-10] the same command id with other arguments gets the stored outcome and does not run again', async () => {
    const id = await sharedWorkspace();
    const rename = phone.issue(updateWorkspace.name, { id, patch: { name: 'Atelier' } });
    await phone.sync();
    const tampered = { ...rename, args: { id, patch: { name: 'Other' } } };
    expect((await laptop.send([tampered])).outcomes).toEqual([applied(rename.id)]);
    expect(await workspaceRows()).toMatchObject([{ name: 'Atelier' }]);
  });

  test('[§3.4-10] two devices that upload at once both get answers, and each command runs once', async () => {
    const id = await sharedWorkspace();
    phone.issue(updateWorkspace.name, { id, patch: { name: 'Atelier' } });
    laptop.issue(updateWorkspace.name, { id, patch: { name_alt: 'ورشة' } });
    const [a, b] = await Promise.all([phone.sync(), laptop.sync()]);
    expect(statusOf([...a, ...b])).toEqual(['applied', 'applied']);
    expect(await workspaceRows()).toMatchObject([{ name: 'Atelier', name_alt: 'ورشة' }]);
  });
});

describe('rule 11: natural keys merge by the policy of the registry', () => {
  test('[§3.4-11] [F0.5-AC8] upsert_remap: two devices create «مورّدين» offline and use it; one row stays, the second outcome carries id_remap and its later commands are rewritten', async () => {
    const mine = phone.newId();
    const theirs = laptop.newId();
    phone.issue(createWorkspace.name, { id: mine, name: 'مورّدين', sort_key: 'a0' });
    const create = laptop.issue(createWorkspace.name, {
      id: theirs,
      name: 'مورّدين',
      sort_key: 'a5',
    });
    // Queued with the laptop's id before the laptop learns of the remap.
    const use = laptop.issue(updateWorkspace.name, {
      id: theirs,
      patch: { name_alt: 'Suppliers' },
    });
    await phone.sync();
    expect(await laptop.sync()).toEqual([
      { ...applied(create.id), status: 'reconciled', id_remap: { [theirs]: mine } },
      applied(use.id),
    ]);
    // In a later upload too, before the device rewrote its outbox.
    const later = laptop.issue(updateWorkspace.name, { id: theirs, patch: { sort_key: 'a1' } });
    expect(await laptop.sync()).toEqual([applied(later.id)]);

    expect(await workspaceRows()).toMatchObject([
      { id: mine, name: 'مورّدين', name_alt: 'Suppliers', sort_key: 'a1' },
    ]);
    const view = await ownersView();
    expect(view['workspaces']).toHaveLength(1);
    // The laptop learns the remap from its outcome, which it receives with the rows.
    const remaps = (view['sync_commands'] ?? []).filter(({ status }) => status === 'reconciled');
    expect(remaps).toMatchObject([{ id: create.id, id_remap: { [theirs]: mine } }]);
  });

  test('[§3.4-11] upsert_remap compares names without case; a deleted row does not take part', async () => {
    const old = await sharedWorkspace('Bakery', 'a0');
    phone.issue(deleteWorkspace.name, { id: old });
    await phone.sync();
    const live = await sharedWorkspace('Clinic', 'a1');
    const created = laptop.issue(createWorkspace.name, { id: laptop.newId(), name: 'CLINIC' });
    const fresh = laptop.issue(createWorkspace.name, { id: laptop.newId(), name: 'bakery' });
    const outcomes = await laptop.sync();
    expect(outcomes[0]).toMatchObject({
      id: created.id,
      status: 'reconciled',
      id_remap: { [(created.args as { id: string }).id]: live },
    });
    expect(outcomes[1]).toEqual(applied(fresh.id));
  });

  test('[§3.4-11] deterministic_id: both devices compute the id of the settings row from its key, and it is the server row', async () => {
    const id = deterministicId(A.tenant, 'user_settings', A.user);
    const view = await ownersView();
    expect(view['user_settings']).toMatchObject([{ id }]);
    expect((await settingsOf(A.user))?.id).toBe(id);
  });

  test('[§3.4-11] a create with an id that already exists is refused, not merged', async () => {
    const id = await sharedWorkspace('Bakery');
    const copy = laptop.issue(createWorkspace.name, { id, name: 'Clinic' });
    expect(await laptop.sync()).toEqual([rejected(copy.id, 'E_ALREADY_EXISTS')]);
  });

  test.todo(
    '[§3.4-11] [F0.5-AC8] two devices create tag «مورّدين» and tag an item with it; both items reference the surviving tag (needs the tag commands, T4.2-04, M1; the tables are in since T4.2-01)',
  );
  test.todo(
    '[§3.4-11] deterministic_id creates: two adds of the same link are one row, and a create meeting a soft-deleted link clears `deleted_at` (needs the link commands, T4.2-04 and T4.4-03, M1; the tables are in since T4.2-01)',
  );
  test.todo(
    '[§3.4-11] `reject`: a create in a table with a natural key and no merge policy is `E_CONFLICT_NATURAL_KEY` (needs the first such table with an offline create, M1); the same code for an update is rule 4 above',
  );
});

describe('rule 12: intents against server-owned state', () => {
  test.todo(
    '[§3.4-12] `review.decide`, `capture.returnToReview`, `capture.reprocess`, `capture.reportAudioMissing`, `capture.delete`/`restore`, `capture.reclassify`, `outbound.confirm` change server-owned state only through the server (needs their commands and tables: T2.9-04 and T2.9-13 for `review.decide`, T1.1-06, T1.2-07, T2.7-07 M1; F9.5 M4)',
  );
});

describe('rule 13: only the server writes the history', () => {
  test('[§3.4-13] [F0.5-AC9] every group of an upload is source ui with the user and device of the session, whatever the envelope says; the server writer has its own source', async () => {
    const id = phone.newId();
    // The envelope names the laptop as the device; the session is the phone's.
    phone.issue(
      createWorkspace.name,
      { id, name: 'Bakery' },
      { device_id: laptop.session.device_id },
    );
    phone.issue(updateWorkspace.name, { id, patch: { name: 'Atelier' } });
    await phone.sync();
    await pipelineRuns(updateWorkspace.name, { id, patch: { name_alt: 'ورشة' } });

    const rows = await stack.owner
      .select({ group: action_groups, outcome: sync_commands })
      .from(action_groups)
      .leftJoin(sync_commands, eq(sync_commands.action_group_id, action_groups.id))
      // In the order of the enum: `ui` first.
      .orderBy(asc(action_groups.source));
    expect(rows.map(({ group }) => group.source)).toEqual(['ui', 'ui', 'pipeline']);
    expect(rows[2]?.group.actor).toEqual({ kind: 'pipeline', ref: { stage: 'file' } });
    for (const { group, outcome } of rows.slice(0, 2)) {
      expect(group).toMatchObject({
        user_id: A.user,
        actor: { kind: 'user', user_id: A.user, device_id: phone.session.device_id },
        source_ref: { command_id: outcome?.id },
      });
      expect(outcome?.device_id).toBe(phone.session.device_id);
    }
    const [row] = await stack.owner
      .select({ created_by: workspaces.created_by })
      .from(workspaces)
      .where(eq(workspaces.id, id));
    expect(row?.created_by).toEqual({
      kind: 'user',
      user_id: A.user,
      device_id: phone.session.device_id,
    });
    // Devices receive the history read-only; it is in the user's stream.
    const view = await ownersView();
    expect(view['action_groups']).toHaveLength(3);
  });

  test('[§3.4-13] no command a device may upload can write the history or choose its actor', () => {
    const history = ['action_groups', 'action_log', 'sync_commands'];
    for (const command of COMMANDS.filter(({ clientCallable }) => clientCallable)) {
      expect(
        Object.keys(command.touches as Touches).filter((table) => history.includes(table)),
        command.name,
      ).toEqual([]);
    }
  });

  test.todo(
    '[§3.4-13] `actions.undo {group_id, entity_ids?}` recomputes the inverse from the server history, offline included (needs T3.4-01)',
  );
  // [F0.5-AC9] on the device (no local write of the history, static and on the Repo): packages/sync/src/client/history.test.ts.
});

describe('rule 14: failure isolation and the dependent cascade', () => {
  test('[§3.4-14] [F0.5-AC3] a batch of five: the 2nd breaks an invariant, the 4th updates what the 2nd created; only those two are rejected, the 4th with the root', async () => {
    const w1 = phone.newId();
    const w2 = phone.newId();
    const w3 = phone.newId();
    const list = [
      phone.issue(createWorkspace.name, { id: w1, name: 'Bakery' }),
      // A share above 100 %: the invariant of the table.
      phone.issue(createWorkspace.name, { id: w2, name: 'Workshop', capacity_share_pct: 150 }),
      phone.issue('settings.update', { group: 'general', patch: { numerals: 'arab' } }),
      phone.issue(updateWorkspace.name, { id: w2, patch: { name: 'Atelier' } }),
      phone.issue(createWorkspace.name, { id: w3, name: 'Clinic', sort_key: 'a1' }),
    ];
    const ids = list.map(({ id }) => id);
    expect(await phone.sync()).toEqual([
      applied(ids[0] ?? ''),
      rejected(ids[1] ?? '', 'E_INVALID_REQUEST'),
      applied(ids[2] ?? ''),
      rejected(ids[3] ?? '', 'E_DEPENDENCY_REJECTED', {
        id: ids[1] ?? '',
        code: 'E_INVALID_REQUEST',
      }),
      applied(ids[4] ?? ''),
    ]);
    expect((await workspaceRows()).map(({ id }) => id)).toEqual([w1, w3]);
    expect((await settingsOf(A.user))?.numerals).toBe('arab');
    // What the UI groups the cascade by reaches the device with the outcomes (T0.5-10 draws it).
    const view = await ownersView();
    const cascade = (view['sync_commands'] ?? []).filter(
      ({ root_command_id }) => root_command_id === ids[1],
    );
    expect(cascade).toMatchObject([{ id: ids[3], error_code: 'E_DEPENDENCY_REJECTED' }]);
  });

  test('[§3.4-14] the cascade spans the later batches of the same device and keeps the first root; another device keeps its own reason', async () => {
    const id = phone.newId();
    const root = phone.issue(createWorkspace.name, {
      id,
      name: 'Workshop',
      capacity_share_pct: 101,
    });
    await phone.sync();
    const second = phone.issue(updateWorkspace.name, { id, patch: { name: 'Atelier' } });
    const third = phone.issue(deleteWorkspace.name, { id });
    const fromRoot = { id: root.id, code: 'E_INVALID_REQUEST' };
    expect(await phone.sync()).toEqual([
      rejected(second.id, 'E_DEPENDENCY_REJECTED', fromRoot),
      rejected(third.id, 'E_DEPENDENCY_REJECTED', fromRoot),
    ]);
    const elsewhere = laptop.issue(updateWorkspace.name, { id, patch: { name: 'Studio' } });
    expect(await laptop.sync()).toEqual([rejected(elsewhere.id, 'E_NOT_FOUND')]);
  });

  test('[§3.4-14] [F0.5-AC12] a cascade from a command the device keeps (unknown, invalid) carries the root code, so the device keeps the dependants too', async () => {
    const id = phone.newId();
    const root = phone.issue(createWorkspace.name, { id, name: 7 });
    const dependant = phone.issue(updateWorkspace.name, { id, patch: { name: 'Atelier' } });
    expect(await phone.sync()).toEqual([
      rejected(root.id, 'E_INVALID_ARGS'),
      rejected(dependant.id, 'E_DEPENDENCY_REJECTED', { id: root.id, code: 'E_INVALID_ARGS' }),
    ]);
  });

  test('[§3.4-14] a remap and a cascade in one batch: the remapped id is not a rejected one', async () => {
    const mine = await sharedWorkspace('Bakery');
    const theirs = laptop.newId();
    const create = laptop.issue(createWorkspace.name, { id: theirs, name: 'bakery' });
    const bad = laptop.issue(updateWorkspace.name, {
      id: theirs,
      patch: { capacity_share_pct: -1 },
    });
    const good = laptop.issue(updateWorkspace.name, { id: theirs, patch: { name_alt: 'مخبز' } });
    expect(await laptop.sync()).toEqual([
      { ...applied(create.id), status: 'reconciled', id_remap: { [theirs]: mine } },
      rejected(bad.id, 'E_INVALID_REQUEST'),
      applied(good.id),
    ]);
    expect(await workspaceRows()).toMatchObject([{ id: mine, name: 'Bakery', name_alt: 'مخبز' }]);
  });
});

describe('tenants', () => {
  test('[F0.5-AC5] a device of another tenant receives none of these rows, and its uploads cannot reach them', async () => {
    const id = await sharedWorkspace('Bakery');
    const attack = stranger.issue(updateWorkspace.name, { id, patch: { name: 'Mine' } });
    expect(await stranger.sync()).toEqual([rejected(attack.id, 'E_NOT_FOUND')]);
    const view = await viewOf(stack.owner, ownerB);
    const all = JSON.stringify(view);
    expect(all).not.toContain(id);
    expect(all).not.toContain(A.tenant);
    expect(view['workspaces']).toEqual([]);
    expect(await workspaceRows()).toMatchObject([{ id, name: 'Bakery' }]);
  });
});
