// SPDX-License-Identifier: AGPL-3.0-only
// POST /v1/sync/upload against a real Postgres, with devices that signed in. The cases of the executor are in
// packages/sync; these check the route.
import { schema } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { SessionService, type SessionTokens } from '../auth/sessions.js';
import { A, type AuthStack, B, startAuthStack } from '../auth/testing/stack.js';

const { auth_sessions, sync_commands, user_settings, workspaces } = schema;

let stack: AuthStack;
/** A phone of tenant A, and one of tenant B. */
let phone: SessionTokens;
let stranger: SessionTokens;

/** What a successful magic link does at its end. */
async function signIn(who: typeof A): Promise<SessionTokens> {
  const sessions = stack.app.get(SessionService);
  const device = {
    platform: 'android',
    form_factor: 'phone',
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

beforeAll(async () => {
  stack = await startAuthStack({}, { oldestBuilds: { android: 5 } });
  phone = await signIn(A);
  stranger = await signIn(B);
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

const command = (n: number, name: string, args: unknown) => ({
  id: testId(100 + n),
  name,
  v: 1,
  args,
  client_seq: n,
  issued_at: '2026-12-23T09:00:00.000Z',
  device_id: phone.device_id,
  build_id: 'android-4',
});

const upload = (who: SessionTokens, commands: unknown[], build = 'android-6') =>
  stack.app.inject({
    method: 'POST',
    url: '/v1/sync/upload',
    headers: { authorization: `Bearer ${who.access_token}`, 'x-dawwen-build': build },
    payload: { sent_at: '2026-12-23T09:30:00.000Z', commands },
  });

const commandsWithId = (id: string) =>
  stack.owner.select({ id: sync_commands.id }).from(sync_commands).where(eq(sync_commands.id, id));

const outcome = (id: string, status: string, error_code: string | null = null) => ({
  id,
  status,
  error_code,
  root_command_id: null,
  root_error_code: null,
  id_remap: null,
});

test('[F0.5-AC2] an upload runs the commands of the device and answers one outcome per command', async () => {
  const batch = [
    command(1, 'settings.update', { group: 'general', patch: { numerals: 'arab' } }),
    // Online only.
    command(2, 'settings.setFlag', { flag: 'x', on: true }),
    command(3, 'settings.update', { group: 'general', patch: { numerals: 7 } }),
  ];
  const response = await upload(phone, batch);
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({
    outcomes: [
      outcome(testId(101), 'applied'),
      outcome(testId(102), 'rejected', 'E_NOT_CLIENT_CALLABLE'),
      outcome(testId(103), 'rejected', 'E_INVALID_ARGS'),
    ],
  });
  // A command of an older build, sent by an updated app, is accepted (§3.4 rule 15).
  const rows = await stack.owner
    .select({ build_id: sync_commands.build_id, device_id: sync_commands.device_id })
    .from(sync_commands)
    .where(eq(sync_commands.tenant_id, A.tenant));
  expect(rows).toEqual(Array(3).fill({ build_id: 'android-4', device_id: phone.device_id }));
  const [settings] = await stack.owner
    .select({ numerals: user_settings.numerals })
    .from(user_settings)
    .where(eq(user_settings.user_id, A.user));
  expect(settings).toEqual({ numerals: 'arab' });

  // [F0.5-AC4] the same upload again.
  const again = await upload(phone, batch);
  expect(again.json()).toEqual(response.json());
});

test('[F4.1-AC6] two devices that made the same workspace offline leave one, under the name after the fold', async () => {
  const tablet = await signIn(A);
  const [restaurant, twin] = [testId(160), testId(161)];
  const fromPhone = [
    command(60, 'workspace.create', { id: restaurant, name: 'المطعم', sort_key: 'a1' }),
  ];
  const fromTablet = [
    command(61, 'workspace.create', { id: twin, name: 'المطعّم ', color: 'red', sort_key: 'a2' }),
    // Later commands of the tablet name its own id: the server gives them the row that stays.
    command(62, 'workspace.update', { id: twin, patch: { icon: 'utensils' } }),
    command(63, 'workspace.archive', { id: twin }),
    command(64, 'workspace.unarchive', { id: twin }),
    command(65, 'workspace.reorder', { id: twin, sort_key: 'a0V' }),
  ].map((sent) => ({ ...sent, device_id: tablet.device_id }));
  expect((await upload(phone, fromPhone)).json()).toEqual({
    outcomes: [outcome(testId(160), 'applied')],
  });
  expect((await upload(tablet, fromTablet)).json()).toEqual({
    outcomes: [
      { ...outcome(testId(161), 'reconciled'), id_remap: { [twin]: restaurant } },
      ...[162, 163, 164, 165].map((n) => outcome(testId(n), 'applied')),
    ],
  });
  const rows = await stack.owner
    .select({
      id: workspaces.id,
      name: workspaces.name,
      icon: workspaces.icon,
      archived_at: workspaces.archived_at,
      sort_key: workspaces.sort_key,
    })
    .from(workspaces)
    .where(eq(workspaces.tenant_id, A.tenant));
  // The row of the phone stays with its values; the commands of the tablet after the create changed it.
  expect(rows).toEqual([
    { id: restaurant, name: 'المطعم', icon: 'utensils', archived_at: null, sort_key: 'a0V' },
  ]);
});

test('a device of another tenant sees neither the rows nor the outcomes of this one', async () => {
  const response = await upload(stranger, [
    {
      ...command(1, 'settings.update', { group: 'general', patch: { theme: 'dark' } }),
      device_id: stranger.device_id,
    },
  ]);
  // The id of a command of the other tenant: refused, without its outcome.
  expect(response.json()).toEqual({
    outcomes: [outcome(testId(101), 'rejected', 'E_ALREADY_EXISTS')],
  });
  const [settings] = await stack.owner
    .select({ theme: user_settings.theme })
    .from(user_settings)
    .where(eq(user_settings.user_id, B.user));
  expect(settings?.theme).not.toBe('dark');
});

test('an upload from an app below the oldest build is refused as a whole', async () => {
  const commands = [
    command(9, 'settings.update', { group: 'general', patch: { numerals: 'latn' } }),
  ];
  const response = await upload(phone, commands, 'android-4');
  expect(response.statusCode).toBe(426);
  expect(await commandsWithId(testId(109))).toEqual([]);
});

test('a device whose session ended cannot upload, and learns that it ended', async () => {
  const laptop = await signIn(A);
  await stack.owner
    .update(auth_sessions)
    .set({ revoked_at: stack.clock.now() })
    .where(eq(auth_sessions.device_id, laptop.device_id));
  const commands = [
    {
      ...command(8, 'settings.update', { group: 'general', patch: { numerals: 'latn' } }),
      device_id: laptop.device_id,
    },
  ];
  const response = await upload(laptop, commands);
  expect(response.statusCode).toBe(401);
  expect(response.json()).toMatchObject({ code: 'E_SESSION_REVOKED', wipe: false });
  expect(await commandsWithId(testId(108))).toEqual([]);
});
