// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import { resolveUpload } from '../commands/registry.js';
import type { AnyCommand } from '../commands/define.js';
import { executeCommand } from '../commands/execute.js';
import { readSettings } from './groups.js';
import { setSpeechProvider } from './speech-providers.js';
import { updateSettings } from './update.js';

function bench() {
  const { session, transact } = createMemoryBench();
  const run = (command: AnyCommand, args: unknown) =>
    transact((repo) => executeCommand(command, args as never, { repo, session, now: new Date() }));
  return { run };
}

test('every direct speech provider is off until the owner turns it on (F0.9)', () => {
  expect(readSettings('ai_prefs', { v: 1 }).speech_providers).toEqual({
    elevenlabs: { enabled: false },
    azure: { enabled: false, region: null },
    google: { enabled: false },
    soniox: { enabled: false },
  });
});

test('settings.setSpeechProvider changes one provider and keeps the others', async () => {
  const { run } = bench();
  await run(setSpeechProvider, { provider: 'azure', enabled: true, region: 'westeurope' });
  const [change] = await run(setSpeechProvider, { provider: 'google', enabled: true });
  expect(readSettings('ai_prefs', change?.after['ai_prefs']).speech_providers).toEqual({
    elevenlabs: { enabled: false },
    azure: { enabled: true, region: 'westeurope' },
    google: { enabled: true },
    soniox: { enabled: false },
  });

  // Without a region, Azure keeps the one it has.
  const [off] = await run(setSpeechProvider, { provider: 'azure', enabled: false });
  expect(readSettings('ai_prefs', off?.after['ai_prefs']).speech_providers.azure).toEqual({
    enabled: false,
    region: 'westeurope',
  });
});

test.each([
  { provider: 'openrouter', enabled: true },
  { provider: 'google', enabled: true, region: 'westeurope' },
  { provider: 'azure', enabled: true, region: 'west europe' },
  { provider: 'azure', enabled: true, region: 'evil.example.com' },
  { provider: 'azure', enabled: 'yes' },
])('settings.setSpeechProvider refuses %j', async (args) => {
  await expect(bench().run(setSpeechProvider, args)).rejects.toMatchObject({
    code: 'E_INVALID_ARGS',
  });
});

test('a device can neither upload the command nor change the switches with settings.update', async () => {
  expect(() =>
    resolveUpload(
      { name: 'settings.setSpeechProvider', v: 1, args: { provider: 'google', enabled: true } },
      {},
    ),
  ).toThrow(expect.objectContaining({ code: 'E_NOT_CLIENT_CALLABLE' }) as Error);
  await expect(
    bench().run(updateSettings, {
      group: 'ai_prefs',
      patch: { speech_providers: { google: { enabled: true } } },
    }),
  ).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });
});
