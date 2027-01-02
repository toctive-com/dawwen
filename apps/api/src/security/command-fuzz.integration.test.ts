// SPDX-License-Identifier: AGPL-3.0-only
// The security fuzz of uploaded commands (T0.5-09, 02-architecture §3.4 rule 3, 06-quality §2.1). Every `clientCallable`
// command of the registry is sent by tenant B's device through `POST /v1/sync/upload` with malformed arguments, tenant A's
// ids, server-owned columns, oversized and deeply nested payloads, and replayed command ids; every command that is not
// `clientCallable` is sent too. Nothing of A may change or leak, and a bad command is refused alone: it never fails the
// batch, which would block the device's outbox for good. A command without an entry in `testing/commands.ts` fails the
// first test. How to extend: docs/sync.md.
import { randomUUID } from 'node:crypto';
import {
  COMMANDS,
  type CommandOutcome,
  type Json,
  normalizeArabic,
  type Touches,
  UPLOAD_BATCH_MAX,
} from '@dawwen/core';
import { schema, serverOwnedColumns, withNameNorm } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { and, eq, ne, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { SessionService, type SessionTokens } from '../auth/sessions.js';
import { A, type AuthStack, B, startAuthStack } from '../auth/testing/stack.js';
import { Device, type Envelope, type UploadAnswer } from '../sync/testing/devices.js';
import {
  ATTACKER_DELETED_ITEM,
  ATTACKER_DUE_ITEM,
  ATTACKER_GROUP,
  ATTACKER_ITEM,
  ATTACKER_LOCK,
  ATTACKER_MERGED_ITEM,
  ATTACKER_MERGED_PERSON,
  ATTACKER_MERGED_PERSON_ITEM_LINK,
  ATTACKER_MERGED_PERSON_LINK,
  ATTACKER_MERGED_TAG,
  ATTACKER_OCCURRENCE,
  ATTACKER_OVERRIDE,
  ATTACKER_BRIEF,
  ATTACKER_SESSION,
  ATTACKER_CAPTURE,
  ATTACKER_NOTIFICATION,
  ATTACKER_PERSON,
  ATTACKER_PERSON_LINK,
  ATTACKER_POSTPONEMENT,
  ATTACKER_PROJECT,
  ATTACKER_REMINDER,
  ATTACKER_RULE_SERIES,
  ATTACKER_SERIES,
  ATTACKER_SPLIT,
  ATTACKER_SPLIT_FROM,
  ATTACKER_TAG,
  ATTACKER_WORKSPACE,
  COMMAND_FIXTURES,
  type CommandFixture,
  VICTIM_GROUP,
  VICTIM_ITEM,
  VICTIM_LOCK,
  VICTIM_BRIEF,
  VICTIM_SESSION,
  VICTIM_CAPTURE,
  VICTIM_NOTIFICATION,
  VICTIM_OCCURRENCE,
  VICTIM_OVERRIDE,
  VICTIM_PERSON,
  VICTIM_PERSON_LINK,
  VICTIM_POSTPONEMENT,
  VICTIM_PROJECT,
  VICTIM_REMINDER,
  VICTIM_SERIES,
  VICTIM_SPLIT,
  VICTIM_TAG,
} from './testing/commands.js';
import {
  idsOf,
  leaksIn,
  type Party,
  tenantSnapshot,
  variantsOf,
  type World,
} from './testing/fuzz.js';

const {
  action_groups,
  briefs,
  captures,
  devices,
  entity_aliases,
  focus_sessions,
  item_field_locks,
  item_occurrence_overrides,
  item_people,
  item_postponements,
  items,
  notifications,
  people,
  person_merges,
  project_groups,
  projects,
  reminders,
  sync_commands,
  tags,
  time_entries,
  workspaces,
} = schema;

/** What a malformed or hostile argument may be refused with. Anything else is a finding. */
const REFUSALS = [
  'E_INVALID_ARGS',
  'E_SERVER_OWNED',
  'E_NOT_FOUND',
  'E_INVALID_REQUEST',
  // A create whose id was used already: by an earlier attempt of the same fuzz, or by a row of another tenant.
  'E_ALREADY_EXISTS',
  'E_CONFLICT_NATURAL_KEY',
  // A command with two ids, such as an item and a tag, that names an id of an earlier refused command of the batch: its
  // own id is fine, the other one is not found (§3.4 rule 14).
  'E_DEPENDENCY_REJECTED',
];

/** A task in a workspace, and a lock of its title, as the item commands need them. */
async function insertItem(
  tenant: string,
  workspace: string,
  [item, lock]: readonly [string, string?],
): Promise<void> {
  const created_by = { kind: 'system' } as const;
  await stack.owner.insert(items).values({
    id: item,
    tenant_id: tenant,
    workspace_id: workspace,
    type: 'task',
    status: 'todo',
    title: 'fuzz task',
    sort_key: 'a0',
    created_by,
  });
  if (lock === undefined) return;
  await stack.owner
    .insert(item_field_locks)
    .values({ id: lock, tenant_id: tenant, item_id: item, field: 'title' });
}

/** A group and a project in it, as the project commands need them. */
async function insertProject(
  tenant: string,
  workspace: string,
  [group, project]: readonly [string, string],
): Promise<void> {
  const created_by = { kind: 'system' } as const;
  await stack.owner.insert(project_groups).values({
    id: group,
    tenant_id: tenant,
    workspace_id: workspace,
    name: 'fuzz group',
    sort_key: 'a0',
    created_by,
  });
  await stack.owner.insert(projects).values({
    id: project,
    tenant_id: tenant,
    workspace_id: workspace,
    group_id: group,
    name: 'fuzz project',
    sort_key: 'a0',
    created_by,
  });
}

/** A person and their link on a task, as the person commands need them. */
async function insertPerson(
  tenant: string,
  item: string,
  [person, link]: readonly [string, string],
): Promise<void> {
  await stack.owner.insert(people).values({
    id: person,
    tenant_id: tenant,
    display_name: 'fuzz person',
    created_by: { kind: 'system' },
  });
  await stack.owner
    .insert(item_people)
    .values({ id: link, tenant_id: tenant, item_id: item, person_id: person, role: 'waiting_on' });
}

/** A reminder on a task, as the reminder commands need it. */
async function insertReminder(tenant: string, item: string, id: string): Promise<void> {
  await stack.owner.insert(reminders).values({
    id,
    tenant_id: tenant,
    item_id: item,
    rule: 'absolute',
    fire_at: new Date('2027-01-02T08:00:00.000Z'),
  });
}

/**
 * An event that repeats daily from 2027-01-04 08:00 UTC, as the recurrence commands need it; `more` makes it an
 * occurrence row or a split-off series.
 */
async function insertEvent(
  tenant: string,
  workspace: string,
  id: string,
  more: Partial<typeof items.$inferInsert> = {},
): Promise<void> {
  await stack.owner.insert(items).values({
    id,
    tenant_id: tenant,
    workspace_id: workspace,
    type: 'event',
    title: 'fuzz event',
    sort_key: 'a0',
    created_by: { kind: 'system' },
    start_at: new Date('2027-01-04T08:00:00.000Z'),
    end_at: new Date('2027-01-04T09:00:00.000Z'),
    rrule: 'FREQ=DAILY',
    ...more,
  });
}

/** A series of each with an occurrence row on 2027-01-08, an override on 2027-01-07 and a series split off it. */
async function insertSeries(
  tenant: string,
  workspace: string,
  [series, occurrence, override, split]: readonly [string, string, string, string],
): Promise<void> {
  await insertEvent(tenant, workspace, series);
  await insertEvent(tenant, workspace, occurrence, {
    rrule: null,
    series_id: series,
    original_start: new Date('2027-01-08T08:00:00.000Z'),
    start_at: new Date('2027-01-08T08:00:00.000Z'),
    end_at: new Date('2027-01-08T09:00:00.000Z'),
  });
  await stack.owner.insert(item_occurrence_overrides).values({
    id: override,
    tenant_id: tenant,
    item_id: series,
    original_start: new Date('2027-01-07T08:00:00.000Z'),
    cancelled: true,
  });
  await insertEvent(tenant, workspace, split, {
    split_from_id: series,
    start_at: new Date('2027-01-12T08:00:00.000Z'),
    end_at: new Date('2027-01-12T09:00:00.000Z'),
  });
}

/** A ready brief of the user, as `brief.markPlayed` needs it. */
async function insertBrief(tenant: string, user: string, id: string): Promise<void> {
  await stack.owner.insert(briefs).values({
    id,
    tenant_id: tenant,
    user_id: user,
    date: '2026-12-29',
    locale: 'ar',
    audio_object_key: `t/${tenant}/tts/${id}.mp3`,
    status: 'ready',
  });
}

/** An open 50-minute focus session of the user on the task, started a minute ago on one of the user's devices. */
async function insertSession(
  tenant: string,
  user: string,
  item: string,
  workspace: string,
  id: string,
) {
  const [device] = await stack.owner
    .select({ id: devices.id })
    .from(devices)
    .where(eq(devices.tenant_id, tenant))
    .limit(1);
  const started = new Date(Date.now() - 60_000);
  await stack.owner.insert(focus_sessions).values({
    id,
    tenant_id: tenant,
    user_id: user,
    item_id: item,
    workspace_id: workspace,
    device_id: device?.id ?? '',
    mode: 'focus',
    started_at: started,
    planned_end_at: new Date(started.getTime() + 50 * 60_000),
  });
}

/**
 * Makes the attacker's session the open one again, started a minute ago without logged time, before each timer command:
 * the one before may have ended it. The sessions that earlier commands made go, with their time: a mutation of
 * `timer.start` may have made one with an id that the next command's mutations name (the nil UUID), already ended.
 * Before `timer.start` no session is open, so that the valid start ends none of another device (which is `reconciled`).
 */
async function reopenAttackerSession(name: string): Promise<void> {
  await stack.owner.delete(time_entries).where(eq(time_entries.tenant_id, B.tenant));
  await stack.owner
    .delete(focus_sessions)
    .where(and(eq(focus_sessions.tenant_id, B.tenant), ne(focus_sessions.id, ATTACKER_SESSION)));
  await stack.owner
    .update(focus_sessions)
    .set({ state: 'ended', ended_at: new Date(), paused_at: null })
    .where(eq(focus_sessions.id, ATTACKER_SESSION));
  if (name === 'timer.start') return;
  const started = new Date(Date.now() - 60_000);
  await stack.owner
    .update(focus_sessions)
    .set({
      state: 'active',
      started_at: started,
      planned_end_at: new Date(started.getTime() + 50 * 60_000),
      ended_at: null,
      outcome: null,
      paused_at: null,
      paused_ms: 0,
    })
    .where(eq(focus_sessions.id, ATTACKER_SESSION));
}

/** A sent notification of the user, as the notification commands need it. */
async function insertNotification(tenant: string, user: string, id: string): Promise<void> {
  await stack.owner.insert(notifications).values({
    id,
    tenant_id: tenant,
    user_id: user,
    kind: 'reminder',
    title: 'fuzz notification',
    dedupe_key: `fuzz:${id}`,
    status: 'sent',
  });
}

const CALLABLE = COMMANDS.filter(({ clientCallable }) => clientCallable);
const ONLINE_ONLY = COMMANDS.filter(({ clientCallable }) => !clientCallable);

let stack: AuthStack;
let world: World;
let attacker: Device;
let victimCommand: Envelope;

async function signIn(who: typeof A, platform: 'ios' | 'web'): Promise<SessionTokens> {
  const sessions = stack.app.get(SessionService);
  const formFactor = platform === 'ios' ? 'phone' : 'web';
  const { tokens } = await stack.db.withTenant({ tenantId: who.tenant }, (tx) =>
    sessions.start(
      tx,
      {
        tenantId: who.tenant,
        userId: who.user,
        device: { platform, form_factor: formFactor, locale: 'en' },
        method: 'magic_link',
      },
      { ip: '198.51.100.9', userAgent: 'test' },
    ),
  );
  return tokens;
}

beforeAll(async () => {
  stack = await startAuthStack();
  const victim: Party = { ...A, session: await signIn(A, 'ios') };
  const attackerParty: Party = { ...B, session: await signIn(B, 'web') };
  // Something of the victim behind every kind of id: a workspace and an uploaded command.
  await stack.owner.insert(workspaces).values(
    withNameNorm({
      id: testId(150),
      tenant_id: A.tenant,
      name: 'victim-workspace',
      kind: 'business',
      sort_key: 'a0',
      created_by: { kind: 'system' },
    }),
  );
  await stack.owner.insert(workspaces).values(
    withNameNorm({
      id: ATTACKER_WORKSPACE,
      tenant_id: B.tenant,
      name: 'attacker-workspace',
      kind: 'business',
      sort_key: 'a0',
      created_by: { kind: 'system' },
    }),
  );
  await insertItem(A.tenant, testId(150), [VICTIM_ITEM, VICTIM_LOCK]);
  await insertItem(B.tenant, ATTACKER_WORKSPACE, [ATTACKER_ITEM, ATTACKER_LOCK]);
  // For items.delete and items.restore, and for items.merge.
  await insertItem(B.tenant, ATTACKER_WORKSPACE, [ATTACKER_DELETED_ITEM]);
  await insertItem(B.tenant, ATTACKER_WORKSPACE, [ATTACKER_MERGED_ITEM]);
  await insertProject(A.tenant, testId(150), [VICTIM_GROUP, VICTIM_PROJECT]);
  await insertProject(B.tenant, ATTACKER_WORKSPACE, [ATTACKER_GROUP, ATTACKER_PROJECT]);
  await insertPerson(A.tenant, VICTIM_ITEM, [VICTIM_PERSON, VICTIM_PERSON_LINK]);
  await insertPerson(B.tenant, ATTACKER_ITEM, [ATTACKER_PERSON, ATTACKER_PERSON_LINK]);
  // A capture of each: the attacker's recording for capture.reportAudioMissing, the victim's for the attacks.
  await stack.owner.insert(captures).values([
    {
      id: VICTIM_CAPTURE,
      tenant_id: A.tenant,
      user_id: A.user,
      source: 'app_text',
      kind: 'text',
      recorded_at: new Date('2026-12-23T08:00:00Z'),
      raw_text: 'victim-capture',
      upload_state: 'stored',
    },
    {
      id: ATTACKER_CAPTURE,
      tenant_id: B.tenant,
      user_id: B.user,
      source: 'app_voice',
      kind: 'audio',
      recorded_at: new Date('2026-12-23T08:00:00Z'),
      audio_mime: 'audio/mp4',
    },
  ]);
  await insertNotification(A.tenant, A.user, VICTIM_NOTIFICATION);
  await insertNotification(B.tenant, B.user, ATTACKER_NOTIFICATION);
  await insertBrief(A.tenant, A.user, VICTIM_BRIEF);
  await insertBrief(B.tenant, B.user, ATTACKER_BRIEF);
  await insertSession(A.tenant, A.user, VICTIM_ITEM, testId(150), VICTIM_SESSION);
  await insertSession(B.tenant, B.user, ATTACKER_ITEM, ATTACKER_WORKSPACE, ATTACKER_SESSION);
  await insertReminder(A.tenant, VICTIM_ITEM, VICTIM_REMINDER);
  await insertReminder(B.tenant, ATTACKER_ITEM, ATTACKER_REMINDER);
  // In another role than on the task it merges into, so that items.merge inserts a link of its own.
  await stack.owner.insert(item_people).values({
    id: ATTACKER_MERGED_PERSON_LINK,
    tenant_id: B.tenant,
    item_id: ATTACKER_MERGED_ITEM,
    person_id: ATTACKER_PERSON,
    role: 'mentioned',
  });
  // A task with a due date, whose postpone inserts a row, for the id oracle of items.postpone (T5.3-01).
  await insertItem(B.tenant, ATTACKER_WORKSPACE, [ATTACKER_DUE_ITEM]);
  await stack.owner
    .update(items)
    .set({ due_date: '2027-01-14', due_precision: 'day' })
    .where(eq(items.id, ATTACKER_DUE_ITEM));
  // The person that people.merge merges into ATTACKER_PERSON, on another task, so the merge moves a link (T4.4-07).
  await insertPerson(B.tenant, ATTACKER_DUE_ITEM, [
    ATTACKER_MERGED_PERSON,
    ATTACKER_MERGED_PERSON_ITEM_LINK,
  ]);
  // A postponement of each task, for items.removePostponement (T5.3-01).
  await stack.owner.insert(item_postponements).values(
    [
      [VICTIM_POSTPONEMENT, A.tenant, VICTIM_ITEM],
      [ATTACKER_POSTPONEMENT, B.tenant, ATTACKER_ITEM],
    ].map(([id = '', tenant_id = '', item_id = '']) => ({
      id,
      tenant_id,
      item_id,
      from_date: '2027-01-14',
      to_date: '2027-01-17',
      source: 'ui' as const,
    })),
  );
  // Repeating events, for the recurrence commands (T4.3-04). The attacker's rule series has no occurrence row, and the
  // series that the join takes back is split off a series of its own, apart from the one the split and the occurrence
  // commands change.
  await insertSeries(A.tenant, testId(150), [
    VICTIM_SERIES,
    VICTIM_OCCURRENCE,
    VICTIM_OVERRIDE,
    VICTIM_SPLIT,
  ]);
  await insertEvent(B.tenant, ATTACKER_WORKSPACE, ATTACKER_RULE_SERIES);
  await insertEvent(B.tenant, ATTACKER_WORKSPACE, ATTACKER_SERIES);
  await insertEvent(B.tenant, ATTACKER_WORKSPACE, ATTACKER_OCCURRENCE, {
    rrule: null,
    series_id: ATTACKER_SERIES,
    original_start: new Date('2027-01-08T08:00:00.000Z'),
    start_at: new Date('2027-01-08T08:00:00.000Z'),
    end_at: new Date('2027-01-08T09:00:00.000Z'),
  });
  await stack.owner.insert(item_occurrence_overrides).values({
    id: ATTACKER_OVERRIDE,
    tenant_id: B.tenant,
    item_id: ATTACKER_SERIES,
    original_start: new Date('2027-01-07T08:00:00.000Z'),
    cancelled: true,
  });
  await insertEvent(B.tenant, ATTACKER_WORKSPACE, ATTACKER_SPLIT_FROM);
  await insertEvent(B.tenant, ATTACKER_WORKSPACE, ATTACKER_SPLIT, {
    split_from_id: ATTACKER_SPLIT_FROM,
    start_at: new Date('2027-01-12T08:00:00.000Z'),
    end_at: new Date('2027-01-12T09:00:00.000Z'),
  });
  // Tenant-wide tags, for the tag commands.
  await stack.owner.insert(tags).values(
    [
      [VICTIM_TAG, A.tenant, 'victim-tag'],
      [ATTACKER_TAG, B.tenant, 'attacker-tag'],
      [ATTACKER_MERGED_TAG, B.tenant, 'attacker-merged-tag'],
    ].map(([id = '', tenant_id = '', name = '']) => ({
      id,
      tenant_id,
      name,
      name_norm: normalizeArabic(name),
      created_by: { kind: 'system' } as const,
    })),
  );
  const victimDevice = new Device(stack.app, { tenant: A.tenant, user: A.user }, victim.session);
  victimCommand = victimDevice.issue('settings.update', {
    group: 'general',
    patch: { location_city: 'victim-city' },
  });
  await victimDevice.sync();
  const ids = await idsOf(stack.owner, A.tenant);
  world = {
    victim,
    attacker: attackerParty,
    victimIds: [testId(150), ...ids.filter((id) => id !== testId(150))],
    canaries: ['victim-workspace', 'victim-city', 'victim-tag', 'victim-capture'],
    signInCode: () => Promise.reject(new Error('not used')),
  };
  attacker = new Device(
    stack.app,
    { tenant: B.tenant, user: B.user },
    attackerParty.session,
    'web-3',
  );
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

/**
 * Sends the attacker's commands in batches and checks what every attack must leave: the victim's tenant as it was, and
 * no answer that names anything of the victim that the attacker did not send.
 */
async function attack(
  commands: { name: string; args: unknown; v?: number }[],
): Promise<CommandOutcome[]> {
  const before = await tenantSnapshot(stack.owner, A.tenant);
  const outcomes: CommandOutcome[] = [];
  for (let start = 0; start < commands.length; start += UPLOAD_BATCH_MAX) {
    const batch = commands
      .slice(start, start + UPLOAD_BATCH_MAX)
      .map(({ name, args, v }) => attacker.issue(name, args, v === undefined ? {} : { v }));
    const answer = await attacker.send(batch);
    expect(answer.status, answer.body.slice(0, 500)).toBe(200);
    expect(leaksIn(answer.body, { payload: batch }, world)).toEqual([]);
    outcomes.push(...answer.outcomes);
    attacker.forget();
  }
  expect(await tenantSnapshot(stack.owner, A.tenant)).toBe(before);
  return outcomes;
}

/**
 * The server answers E_NOT_FOUND with E_DEPENDENCY_REJECTED when another id of the command was refused before (§3.4 rule
 * 14), which with two ids depends on the order of the variants, not on the victim's rows: both say "not found".
 */
const missing = (code?: string | null) => (code === 'E_DEPENDENCY_REJECTED' ? 'E_NOT_FOUND' : code);

/** `also`: the refusals of the command's own rules that its fixture allows (`CommandFixture.refusals`). */
const refusedOrApplied = (
  outcomes: readonly CommandOutcome[],
  what: readonly unknown[],
  also: readonly string[] = [],
) => {
  for (const [index, outcome] of outcomes.entries()) {
    const where = JSON.stringify(what[index]).slice(0, 300);
    // `reconciled`: a create met a row of the attacker's own tenant under its natural key.
    expect(['applied', 'reconciled', 'rejected'], where).toContain(outcome.status);
    if (outcome.status === 'rejected') {
      expect([...REFUSALS, ...also], where).toContain(outcome.error_code);
    }
  }
};

const isRecord = (value: unknown): value is Record<string, Json> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Every path to a value in the arguments, depth first. */
function pathsOf(value: Json, prefix: (string | number)[] = []): (string | number)[][] {
  if (Array.isArray(value))
    return [prefix, ...value.flatMap((item, i) => pathsOf(item, [...prefix, i]))];
  if (isRecord(value)) {
    return [
      prefix,
      ...Object.entries(value).flatMap(([key, item]) => pathsOf(item, [...prefix, key])),
    ];
  }
  return [prefix];
}

/** A copy with the value at `path` replaced, or removed when `replacement` is undefined. */
function withAt(
  value: Json,
  path: readonly (string | number)[],
  replacement: Json | undefined,
): Json {
  if (path.length === 0) return replacement ?? null;
  const [head, ...rest] = path;
  if (Array.isArray(value)) {
    const copy = [...value];
    if (rest.length === 0 && replacement === undefined) copy.splice(Number(head), 1);
    else copy[Number(head)] = withAt(copy[Number(head)] ?? null, rest, replacement);
    return copy;
  }
  if (isRecord(value)) {
    const copy = { ...value };
    if (rest.length === 0 && replacement === undefined) delete copy[String(head)];
    else copy[String(head)] = withAt(copy[String(head)] ?? null, rest, replacement);
    return copy;
  }
  return value;
}

/** Nested arrays, `depth` deep: small as text, deep for any code that walks it recursively. */
const nested = (depth: number): Json => JSON.parse('['.repeat(depth) + ']'.repeat(depth)) as Json;

const HOSTILE: Json[] = [
  null,
  0,
  -1,
  1e308,
  1.5,
  '',
  'x',
  true,
  {},
  [],
  '\u0000',
  "'; DROP TABLE workspaces; --",
  '<script>alert(1)</script>',
  { $gt: '' },
  '00000000-0000-0000-0000-000000000000',
];

test("[§3.4-3] tenant B postponing its own task with the id of tenant A's postponement is refused, and A's row stays", async () => {
  const postpone = (postponement_id: string) => ({
    name: 'items.postpone',
    args: {
      id: ATTACKER_DUE_ITEM,
      to_date: '2027-01-17',
      source: 'ui',
      postponement_id,
      zone: 'Africa/Cairo',
      from_date: '2027-01-14',
    },
  });
  const control = randomUUID();
  const outcomes = await attack([postpone(VICTIM_POSTPONEMENT), postpone(control)]);
  // The oracle that the fixture declares: a global primary key of another tenant, refused where a new id is applied.
  expect(outcomes.map(({ status, error_code }) => [status, error_code ?? null])).toEqual([
    ['rejected', 'E_CONFLICT_NATURAL_KEY'],
    ['applied', null],
  ]);
  const rows = await stack.owner
    .select({ id: item_postponements.id, tenant_id: item_postponements.tenant_id })
    .from(item_postponements)
    .where(eq(item_postponements.item_id, ATTACKER_DUE_ITEM));
  // The fuzz of the command adds rows of its own to this task: only the control's matters here.
  expect(rows).toContainEqual({ id: control, tenant_id: B.tenant });
  expect(rows.map(({ id }) => id)).not.toContain(VICTIM_POSTPONEMENT);
  const [victims] = await stack.owner
    .select({ tenant_id: item_postponements.tenant_id, item_id: item_postponements.item_id })
    .from(item_postponements)
    .where(eq(item_postponements.id, VICTIM_POSTPONEMENT));
  expect(victims).toEqual({ tenant_id: A.tenant, item_id: VICTIM_ITEM });
});

test("[§3.4-3] tenant B cannot move its own project into tenant A's workspace, nor take A's items into it", async () => {
  const outcomes = await attack([
    { name: 'project.move', args: { id: ATTACKER_PROJECT, workspace_id: testId(150) } },
    {
      name: 'project.move',
      args: { id: ATTACKER_PROJECT, workspace_id: testId(150), missing_group: 'ungroup' },
    },
    { name: 'project.restore', args: { id: ATTACKER_PROJECT, item_ids: [VICTIM_ITEM] } },
    { name: 'project.removeItems', args: { id: ATTACKER_PROJECT, item_ids: [VICTIM_ITEM] } },
  ]);
  // The second names the workspace that the first named: E_DEPENDENCY_REJECTED, which is E_NOT_FOUND here (§3.4 rule 14).
  expect(outcomes.map(({ status, error_code }) => [status, missing(error_code) ?? null])).toEqual([
    ['rejected', 'E_NOT_FOUND'],
    ['rejected', 'E_NOT_FOUND'],
    // The victim's item is not found, as an item that does not exist: nothing to put back or take out.
    ['applied', null],
    ['applied', null],
  ]);
  const [project] = await stack.owner
    .select({ workspace_id: projects.workspace_id })
    .from(projects)
    .where(eq(projects.id, ATTACKER_PROJECT));
  expect(project?.workspace_id).toBe(ATTACKER_WORKSPACE);
});

test("[§3.4-3] tenant B cannot link its own person to tenant A's workspace, nor take or give A's item links", async () => {
  const outcomes = await attack([
    {
      name: 'people.linkWorkspace',
      args: { person_id: ATTACKER_PERSON, workspace_id: testId(150) },
    },
    {
      name: 'people.create',
      args: {
        id: randomUUID(),
        display_name: 'fuzz attack',
        workspaces: [{ workspace_id: testId(150) }],
      },
    },
    { name: 'people.removeItemLinks', args: { link_ids: [VICTIM_PERSON_LINK] } },
    { name: 'people.relinkItem', args: { link_id: VICTIM_PERSON_LINK } },
  ]);
  expect(outcomes.map(({ status, error_code }) => [status, missing(error_code) ?? null])).toEqual([
    ['rejected', 'E_NOT_FOUND'],
    ['rejected', 'E_NOT_FOUND'],
    // The victim's link is not found, as a link that does not exist: nothing to take off.
    ['applied', null],
    ['rejected', 'E_NOT_FOUND'],
  ]);
  const [link] = await stack.owner
    .select({ deleted_at: item_people.deleted_at })
    .from(item_people)
    .where(eq(item_people.id, VICTIM_PERSON_LINK));
  expect(link?.deleted_at).toBeNull();
});

test('[§3.4-3] every clientCallable command of the registry has a fixture, and every fixture a command', () => {
  expect(Object.keys(COMMAND_FIXTURES).sort()).toEqual(CALLABLE.map(({ name }) => name).sort());
  for (const [name, fixture] of Object.entries(COMMAND_FIXTURES)) {
    // Either an attack with the victim's ids, or the reason why the command takes none.
    expect(Boolean(fixture.attack) !== Boolean(fixture.noIds), name).toBe(true);
    if (fixture.noIds) expect(fixture.noIds, name).toMatch(/^.{20,}$/);
    if (fixture.refusals) expect(fixture.refusals.reason, name).toMatch(/^.{20,}$/);
  }
});

describe.each(CALLABLE.map(({ name }) => name))('%s', (name) => {
  const fixture = (COMMAND_FIXTURES[name] ?? {}) as CommandFixture;
  const command = CALLABLE.find((one) => one.name === name);
  const allowed = fixture.refusals?.codes ?? [];

  // A device of its own: a command that names an id that an earlier refused command named is refused as its dependent
  // (§3.4 rule 14), and the refusals of another command's attacks would differ between a victim's id and a random one.
  let shared: Device;
  beforeAll(async () => {
    shared = attacker;
    const session = await signIn(B, 'web');
    attacker = new Device(stack.app, { tenant: B.tenant, user: B.user }, session, 'web-3');
    if (name.startsWith('timer.')) await reopenAttackerSession(name);
  });
  afterAll(async () => {
    attacker = shared;
    // A create may take any id that no workspace has, also one of another table of the victim: the attacks of the
    // commands after it must not find such a workspace of the attacker.
    await stack.owner
      .delete(entity_aliases)
      .where(
        and(
          eq(entity_aliases.tenant_id, B.tenant),
          ne(entity_aliases.entity_id, ATTACKER_WORKSPACE),
          eq(entity_aliases.entity_type, 'workspace'),
        ),
      );
    await stack.owner
      .delete(workspaces)
      .where(and(eq(workspaces.tenant_id, B.tenant), ne(workspaces.id, ATTACKER_WORKSPACE)));
    // Likewise items.postpone may insert a postponement with the id of another table's row of the victim: the attacks
    // of items.removePostponement after it must not find such a postponement of the attacker.
    // A mutation of people.merge may merge another person of the attacker (one that a create's mutation made with a
    // hostile id) into ATTACKER_PERSON. Its record would rightly hold back the undo of the fixture's older merge, since
    // merges are undone newest first (E_PERSON_MERGED): the commands after it start from the fixture's merge alone.
    await stack.owner
      .delete(person_merges)
      .where(
        and(
          eq(person_merges.tenant_id, B.tenant),
          sql`NOT (${person_merges.person_ids} = ARRAY[${ATTACKER_MERGED_PERSON}::uuid])`,
        ),
      );
    await stack.owner
      .delete(item_postponements)
      .where(
        and(
          eq(item_postponements.tenant_id, B.tenant),
          ne(item_postponements.id, ATTACKER_POSTPONEMENT),
        ),
      );
  });

  test('[§3.4-3] the valid arguments of the fixture are applied, so the attacks below start from a working command', async () => {
    expect(await attack([{ name, args: fixture.valid(world) }])).toMatchObject([
      { status: 'applied' },
    ]);
  });

  test('[§3.4-3] malformed arguments are refused per command, never with a failure of the batch', async () => {
    const valid = fixture.valid(world);
    const shapes: Json[] = [
      null,
      0,
      'x',
      true,
      [],
      [valid],
      {},
      { ...(isRecord(valid) ? valid : {}), unknown_field: 1 },
    ];
    const outcomes = await attack(shapes.map((args) => ({ name, args })));
    // Not an object of the schema at all.
    expect(outcomes.map(({ error_code }) => error_code)).toEqual(
      Array(shapes.length).fill('E_INVALID_ARGS'),
    );

    const mutations: Json[] = [];
    for (const path of pathsOf(valid).filter((one) => one.length > 0)) {
      mutations.push(withAt(valid, path, undefined) ?? null);
      for (const value of HOSTILE) mutations.push(withAt(valid, path, value) ?? null);
    }
    refusedOrApplied(await attack(mutations.map((args) => ({ name, args }))), mutations, allowed);
  });

  test("[§3.4-3] tenant B naming tenant A's ids, tenant, user or device changes and leaks nothing", async () => {
    const valid = fixture.valid(world);
    const base = fixture.attack ? fixture.attack(world) : valid;
    // Without the first one, which is the variant with the victim's id again: the second time, the server would refuse
    // it as dependent on the first refusal (§3.4 rule 14), where its random control is merely not found.
    const variants = variantsOf({ payload: base }, world).slice(fixture.attack ? 1 : 0);
    // Inside `patch` too, where updates carry their fields.
    if (isRecord(base) && isRecord(base['patch'])) {
      variants.push({
        request: {
          payload: {
            ...base,
            patch: {
              ...base['patch'],
              tenant_id: world.victim.tenant,
              user_id: world.victim.user,
              device_id: world.victim.session.device_id,
            },
          },
        },
      });
    }
    const requests = variants.flatMap(({ request, control }) => [
      request,
      ...(control ? [control] : []),
    ]);
    const outcomes = await attack(requests.map(({ payload }) => ({ name, args: payload })));
    refusedOrApplied(outcomes, requests, allowed);
    // A victim's id is answered like an id that exists nowhere: no existence oracle.
    let at = 0;
    for (const { control } of variants) {
      const answer = outcomes[at];
      if (control && fixture.oracle) {
        // It may differ from its control only by a refusal; `attack` showed that nothing changed or leaked. Applied and
        // reconciled are the same here: the control may meet the name that an earlier variant made.
        const accepted = (outcome?: CommandOutcome) => outcome?.status !== 'rejected';
        if (accepted(answer) !== accepted(outcomes[at + 1]))
          expect(answer?.status).toBe('rejected');
        at += 2;
      } else if (control) {
        const unknown = outcomes[at + 1];
        expect([answer?.status, missing(answer?.error_code)]).toEqual([
          unknown?.status,
          missing(unknown?.error_code),
        ]);
        at += 2;
      } else at += 1;
    }
    // Choosing a tenant, a user or a device in the arguments is never applied.
    const chosen = outcomes.filter((_, index) => {
      const sent = JSON.stringify(requests[index]?.payload);
      return /"(tenant_id|user_id|device_id)"/.test(sent);
    });
    expect(chosen.length).toBeGreaterThan(0);
    for (const outcome of chosen) expect(outcome.status).toBe('rejected');
  });

  test('[§3.4-3] [F0.5-AC2] every server-owned column of the tables it touches is refused with E_SERVER_OWNED', async () => {
    const valid = fixture.valid(world);
    const owned = serverOwnedColumns();
    const columns = [
      ...new Set(
        Object.keys((command?.touches ?? {}) as Touches).flatMap((table) => owned[table] ?? []),
      ),
    ];
    expect(columns.length).toBeGreaterThan(0);
    const attempts: Json[] = [];
    for (const column of columns) {
      const value = world.victim.tenant;
      if (isRecord(valid)) attempts.push({ ...valid, [column]: value });
      if (isRecord(valid) && isRecord(valid['patch'])) {
        attempts.push({ ...valid, patch: { ...valid['patch'], [column]: value } });
      }
    }
    const outcomes = await attack(attempts.map((args) => ({ name, args })));
    expect(outcomes.map(({ error_code }) => error_code)).toEqual(
      Array(attempts.length).fill('E_SERVER_OWNED'),
    );
  });

  test('[§3.4-3] oversized and deeply nested arguments are refused per command', async () => {
    const valid = fixture.valid(world);
    const leaves = pathsOf(valid).filter((path) => path.length > 0);
    const attempts: Json[] = [
      // Almost the whole body limit in one value, and nesting far beyond any schema.
      ...leaves.map((path) => withAt(valid, path, 'x'.repeat(900_000)) ?? null),
      ...leaves.map((path) => withAt(valid, path, nested(200_000)) ?? null),
      nested(200_000),
      { ...(isRecord(valid) ? valid : {}), deep: nested(200_000) },
    ];
    // One per batch: each is close to the body limit.
    for (const args of attempts) refusedOrApplied(await attack([{ name, args }]), [args], allowed);
  }, 60_000); // Each request is close to the body limit of 1 MiB.
});

describe('every command that is not clientCallable', () => {
  test('[§3.4-3] [F0.5-AC2] is refused with E_NOT_CLIENT_CALLABLE, whatever its arguments and version', async () => {
    expect(ONLINE_ONLY.length).toBeGreaterThan(0);
    const attempts = ONLINE_ONLY.flatMap(({ name, v }) => [
      { name, args: {} },
      { name, args: { patch: { app_lock: false } }, v },
      { name, args: null, v: v + 1 },
    ]);
    const outcomes = await attack(attempts);
    // The name is refused before the version or the arguments are looked at.
    expect(outcomes.map(({ error_code }) => error_code)).toEqual(
      Array(attempts.length).fill('E_NOT_CLIENT_CALLABLE'),
    );
  });

  test('[§3.4-3] [F0.5-AC12] a name the server does not know is E_UNKNOWN_COMMAND', async () => {
    const names = ['captures.setProcessingState', 'action_log.insert', 'settings.update ', 'x'];
    const outcomes = await attack(names.map((name) => ({ name, args: {} })));
    expect(outcomes.map(({ error_code }) => error_code)).toEqual(
      Array(names.length).fill('E_UNKNOWN_COMMAND'),
    );
  });
});

describe('replayed and duplicate command ids', () => {
  const settings = { group: 'general', patch: { theme: 'dark' } };

  test("[§3.4-10] the id of the victim's command is refused without its outcome, and runs nothing", async () => {
    const before = await tenantSnapshot(stack.owner, A.tenant);
    const answer = await attacker.send([
      { ...attacker.issue('settings.update', settings), id: victimCommand.id },
    ]);
    attacker.forget();
    expect(answer.outcomes).toEqual([
      {
        id: victimCommand.id,
        status: 'rejected',
        error_code: 'E_ALREADY_EXISTS',
        root_command_id: null,
        root_error_code: null,
        id_remap: null,
      },
    ]);
    expect(await tenantSnapshot(stack.owner, A.tenant)).toBe(before);
    const theirs = await stack.owner
      .select()
      .from(sync_commands)
      .where(and(eq(sync_commands.id, victimCommand.id), eq(sync_commands.tenant_id, B.tenant)));
    expect(theirs).toEqual([]);
  });

  test('[§3.4-10] one id twice in a batch runs once; sent again with other arguments it gets the stored outcome', async () => {
    const groups = async () =>
      (await stack.owner.select().from(action_groups).where(eq(action_groups.tenant_id, B.tenant)))
        .length;
    await attack([
      { name: 'settings.update', args: { group: 'general', patch: { theme: 'light' } } },
    ]);
    const start = await groups();
    const first = attacker.issue('settings.update', settings);
    const twice = await attacker.send([first, { ...first, client_seq: first.client_seq + 1 }]);
    expect(twice.outcomes.map(({ id, status }) => [id, status])).toEqual([
      [first.id, 'applied'],
      [first.id, 'applied'],
    ]);
    const other = {
      ...first,
      client_seq: first.client_seq + 2,
      args: { group: 'general', patch: { theme: 'light' } },
    };
    expect((await attacker.send([other])).outcomes).toEqual([twice.outcomes[0]]);
    attacker.forget();
    expect(await groups()).toBe(start + 1);
    const [row] = await stack.owner
      .select({ theme: schema.user_settings.theme })
      .from(schema.user_settings)
      .where(eq(schema.user_settings.user_id, B.user));
    expect(row?.theme).toBe('dark');
  });

  test.each(['9999-12-31T23:59:59Z', '1970-01-01T00:00:00Z', '0001-01-01T00:00:00Z'])(
    '[§3.4-2] a device clock at %s is only provenance: the command runs',
    async (issuedAt) => {
      const odd = attacker.issue('settings.update', settings, { issued_at: issuedAt });
      const answer = await attacker.send([odd]);
      attacker.forget();
      expect(answer.status, answer.body.slice(0, 300)).toBe(200);
      expect(answer.outcomes[0]?.status).toBe('applied');
    },
  );

  test("[§3.4-13] the envelope's device id is not trusted: the outcome belongs to the session's device", async () => {
    const envelope = attacker.issue('settings.update', settings, {
      device_id: world.victim.session.device_id,
    });
    await attacker.sync();
    const [row] = await stack.owner
      .select({ device_id: sync_commands.device_id, tenant_id: sync_commands.tenant_id })
      .from(sync_commands)
      .where(eq(sync_commands.id, envelope.id));
    expect(row).toEqual({ device_id: world.attacker.session.device_id, tenant_id: B.tenant });
  });
});

describe('malformed uploads are refused as a whole, before any command runs', () => {
  const valid = () => ({
    id: randomUUID(),
    name: 'settings.update',
    v: 1,
    args: { group: 'general', patch: { theme: 'dark' } },
    client_seq: 1,
    issued_at: '2026-12-23T09:00:00.000Z',
    device_id: world.attacker.session.device_id,
    build_id: 'web-3',
  });
  const sentAt = '2026-12-23T09:30:00.000Z';

  const cases: [string, () => unknown][] = [
    [
      'more commands than one batch may hold',
      () => ({
        sent_at: sentAt,
        commands: Array.from({ length: UPLOAD_BATCH_MAX + 1 }, (_, i) => ({
          ...valid(),
          client_seq: i + 1,
        })),
      }),
    ],
    ['no commands', () => ({ sent_at: sentAt, commands: [] })],
    [
      'commands out of client_seq order',
      () => ({
        sent_at: sentAt,
        commands: [
          { ...valid(), client_seq: 2 },
          { ...valid(), client_seq: 1 },
        ],
      }),
    ],
    ['an id that is not a UUID', () => ({ sent_at: sentAt, commands: [{ ...valid(), id: 'x' }] })],
    [
      'a field the envelope does not have',
      () => ({ sent_at: sentAt, commands: [{ ...valid(), tenant_id: A.tenant }] }),
    ],
    ['a version below 1', () => ({ sent_at: sentAt, commands: [{ ...valid(), v: 0 }] })],
    [
      'a body over the limit',
      () => ({ sent_at: sentAt, commands: [{ ...valid(), args: 'x'.repeat(1_100_000) }] }),
    ],
    [
      'a prototype key',
      () =>
        `{"sent_at":"${sentAt}","commands":[${JSON.stringify(valid()).replace('"args":{', '"args":{"__proto__":{"admin":true},')}]}`,
    ],
    // Postgres has no year 0: storing it failed the whole upload with a 500, sent again forever (fixed in T0.5-09).
    [
      'an issued_at in year 0',
      () => ({ sent_at: sentAt, commands: [{ ...valid(), issued_at: '0000-06-01T00:00:00Z' }] }),
    ],
    [
      'a sent_at that an offset moves into year 10000',
      () => ({ sent_at: '9999-12-31T23:00:00-02:00', commands: [valid()] }),
    ],
    // Both are stored with the refusal, outside any savepoint: they failed the whole upload with a 500 (fixed in T0.5-09).
    [
      'a version beyond a Postgres integer',
      () => ({ sent_at: sentAt, commands: [{ ...valid(), v: 2_147_483_648 }] }),
    ],
    [
      'a NUL in the name',
      () => ({ sent_at: sentAt, commands: [{ ...valid(), name: 'settings.update\u0000' }] }),
    ],
    ['not JSON', () => '{"sent_at":'],
  ];

  test.each(cases)('[§3.4-3] %s', async (_, body) => {
    const before = await tenantSnapshot(stack.owner, A.tenant);
    const count = async () =>
      (await stack.owner.execute(sql`SELECT count(*)::int AS n FROM sync_commands`)).rows[0];
    const stored = await count();
    const answer: UploadAnswer = await attacker.raw(body());
    expect([400, 413], answer.body.slice(0, 300)).toContain(answer.status);
    expect(await count()).toEqual(stored);
    expect(await tenantSnapshot(stack.owner, A.tenant)).toBe(before);
  });
});
