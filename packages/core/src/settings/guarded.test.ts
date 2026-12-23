// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { z } from 'zod';
import { createMemoryBench } from '../../test/memory-repo.js';
import { COMMANDS, resolveUpload } from '../commands/registry.js';
import { type AnyCommand, defineCommand, stepUpOf } from '../commands/define.js';
import { executeCommand } from '../commands/execute.js';
import { enableDebugBodies, updateSecurity } from './guarded.js';
import { readSettings } from './groups.js';
import { updateSettings } from './update.js';

test('[F0.4-AC13] settings.updateSecurity changes what settings.update refuses, behind a step-up', async () => {
  const { session, transact } = createMemoryBench();
  const run = (command: AnyCommand, args: unknown) =>
    transact((repo) => executeCommand(command, args as never, { repo, session, now: new Date() }));
  await expect(
    run(updateSettings, { group: 'security_prefs', patch: { app_lock: false } }),
  ).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });

  const [change] = await run(updateSecurity, {
    patch: { app_lock: false, app_lock_after_min: 15 },
  });
  expect(readSettings('security_prefs', change?.after['security_prefs'])).toMatchObject({
    app_lock: false,
    app_lock_after_min: 15,
    lock_screen_capture: true,
  });
  await expect(run(updateSecurity, { patch: { app_lock_after_min: 61 } })).rejects.toMatchObject({
    code: 'E_INVALID_ARGS',
  });
  await expect(run(updateSecurity, { patch: { unknown: true } })).rejects.toMatchObject({
    code: 'E_INVALID_ARGS',
  });
});

test('[F0.4-AC13] the level depends on the field: the strong factor for new devices is always Level 2', () => {
  expect(stepUpOf(updateSecurity, { patch: { app_lock: false } })).toBe('adaptive');
  expect(stepUpOf(updateSecurity, { patch: { new_device_strong_factor: true } })).toBe(2);
  expect(stepUpOf(enableDebugBodies, {})).toBe(2);
  expect(stepUpOf(updateSettings, { group: 'general', patch: { theme: 'dark' } })).toBeUndefined();
});

test('settings.enableDebugBodies turns on what settings.update may only turn off', async () => {
  const { session, transact } = createMemoryBench();
  const [change] = await transact((repo) =>
    executeCommand(enableDebugBodies, {}, { repo, session, now: new Date() }),
  );
  expect(readSettings('ai_prefs', change?.after['ai_prefs']).debug_bodies).toBe(true);
  await expect(
    transact((repo) =>
      executeCommand(
        updateSettings,
        { group: 'ai_prefs', patch: { debug_bodies: true } } as never,
        { repo, session, now: new Date() },
      ),
    ),
  ).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });
});

test('[F0.4-AC13] a step-up command is online only: it cannot be defined for devices, nor uploaded', () => {
  const offline = {
    name: 'tests.covered',
    v: 1,
    clientCallable: true,
    stepUp: 1,
    args: z.strictObject({}),
    touches: {},
    run: () => Promise.resolve(),
  } as const;
  expect(() => defineCommand(offline)).toThrow('a step-up command is online only');
  for (const command of COMMANDS.filter(({ stepUp }) => stepUp !== undefined)) {
    expect(command.clientCallable).toBe(false);
    expect(() =>
      resolveUpload({ name: command.name, v: command.v, args: { patch: {} } }, {}),
    ).toThrow(expect.objectContaining({ code: 'E_NOT_CLIENT_CALLABLE' }));
  }
});
