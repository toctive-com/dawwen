// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import type { ContractBench } from '../commands/contract.js';
import type { AnyCommand } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand, parseArgs } from '../commands/execute.js';
import { OFFLINE_INVENTORY } from '../commands/offline-inventory.js';
import type { Json } from '../commands/repo.js';
import { DEVICE_ROWS, OWNED_TABLES } from '../sync/rows.js';
import {
  CAPTURE_COMMANDS,
  captureProvenanceOf,
  captureRequestId,
  createCapture,
  reportAudioMissing,
} from './commands.js';
import { CAPTURE_TEXT_MAX } from './limits.js';

const moment = '2026-12-29T09:15:00.000Z';
const COMMAND_ID = '01900000-0000-7000-8000-0000000000c1';
const typed = { source: 'app_text', kind: 'text', recorded_at: moment, raw_text: 'كلم حسن بكرة' };
const recording = {
  source: 'app_voice',
  kind: 'audio',
  recorded_at: moment,
  audio_mime: 'audio/mp4',
};

const run = (bench: ContractBench, command: AnyCommand, args: Json) =>
  bench.transact((repo) =>
    executeCommand(command, args, {
      repo,
      session: bench.session,
      now: new Date(moment),
      commandId: COMMAND_ID,
    }),
  );

async function codeOf(work: Promise<unknown>): Promise<string | undefined> {
  return work.then(
    () => undefined,
    (error: unknown) => (error instanceof CommandError ? error.code : String(error)),
  );
}

describe('captureProvenanceOf [§9.3]', () => {
  test.each<[string, string | null, { role: string }[] | null, string]>([
    ['the owner’s text alone', 'كلام', null, 'self'],
    ['own parts only', null, [{ role: 'self' }], 'self'],
    ['nothing at all', null, [], 'self'],
    ['only someone else’s text', null, [{ role: 'external' }], 'external'],
    ['own text and a forwarded part', 'رأيي', [{ role: 'external' }], 'mixed'],
    ['an own part and a forwarded one', null, [{ role: 'self' }, { role: 'external' }], 'mixed'],
  ])('%s', (_what, rawText, parts, expected) => {
    expect(captureProvenanceOf(rawText, parts)).toBe(expected);
  });
});

describe('capture.create', () => {
  test('is offline and writes no column of the server [F1.2-AC7]', () => {
    expect(OFFLINE_INVENTORY.map(({ name }) => name)).toEqual(
      expect.arrayContaining(CAPTURE_COMMANDS.map(({ name }) => name)),
    );
    for (const command of CAPTURE_COMMANDS) {
      const columns = Object.values(command.touches).flat();
      for (const owned of [
        'upload_state',
        'processing_state',
        'provenance',
        'device_id',
        'status',
      ]) {
        expect(columns).not.toContain(owned);
      }
    }
  });

  test('the Repo makes the session’s user the owner of the row', async () => {
    const bench = createMemoryBench();
    const id = bench.newId();
    await run(bench, createCapture, { id, ...typed });
    const row = await bench.transact((repo) => repo.get('captures', id));
    expect(row).toMatchObject({
      user_id: bench.session.userId,
      upload_state: 'pending',
      processing_state: 'pending',
      provenance: 'self',
    });
    expect(OWNED_TABLES).toEqual([
      'captures',
      'capture_requests',
      'focus_sessions',
      'time_entries',
    ]);
  });

  test('drops the hint of a deleted workspace', async () => {
    const bench = createMemoryBench();
    const [workspace, id] = [bench.newId(), bench.newId()];
    await bench.transact((repo) =>
      repo.insert('workspaces', {
        id: workspace,
        name: 'محل قديم',
        kind: 'business',
        sort_key: 'a0',
        deleted_at: moment,
      }),
    );
    await run(bench, createCapture, { id, ...typed, workspace_hint_id: workspace });
    expect(await bench.transact((repo) => repo.get('captures', id))).toMatchObject({
      workspace_hint_id: null,
    });
  });

  test('takes what a merge adds, and refuses another kind under the same id', async () => {
    const bench = createMemoryBench();
    const id = bench.newId();
    await run(bench, createCapture, { id, ...recording });
    const changes = await run(bench, createCapture, { id, ...recording, duration_ms: 3000 });
    expect(changes).toEqual([
      {
        entity_type: 'captures',
        entity_id: id,
        before: { duration_ms: null },
        after: { duration_ms: 3000 },
      },
    ]);
    expect(await codeOf(run(bench, createCapture, { id, ...typed }))).toBe('E_ALREADY_EXISTS');
  });

  const { audio_mime: _mime, ...untyped } = recording;
  test.each<[string, Record<string, unknown>]>([
    ['a recording without its type', untyped],
    ['a type that is no audio', { ...recording, audio_mime: 'video/mp4' }],
    ['a checksum that is not hex', { ...recording, audio_sha256: 'Z'.repeat(64) }],
    ['a duration on typed text', { ...typed, duration_ms: 1 }],
    ['a type of audio on typed text', { ...typed, audio_mime: 'audio/mp4' }],
    ['parts on a recording', { ...recording, parts: [{ ix: 0, role: 'self', text: 'x' }] }],
    ['text that is too long', { ...typed, raw_text: 'ا'.repeat(CAPTURE_TEXT_MAX + 1) }],
    ['blank text', { ...typed, raw_text: '   ' }],
    ['a moment that is no moment', { ...typed, recorded_at: 'yesterday' }],
    ['a media capture, which needs its attachments', { ...typed, kind: 'media' }],
    ['a part without text', { ...typed, parts: [{ ix: 0, role: 'external' }] }],
    ['an unknown role', { ...typed, parts: [{ ix: 0, role: 'agent', text: 'x' }] }],
  ])('refuses %s', (_what, args) => {
    expect(() =>
      parseArgs(createCapture, { id: '01900000-0000-7000-8000-000000000001', ...args }),
    ).toThrow(CommandError);
  });

  test('the device row takes what the server sends', () => {
    const row = DEVICE_ROWS.captures.parse({
      id: '01900000-0000-7000-8000-000000000001',
      tenant_id: '01900000-0000-7000-8000-000000000002',
      user_id: '01900000-0000-7000-8000-000000000003',
      created_at: moment,
      updated_at: moment,
      source: 'whatsapp',
      kind: 'audio',
      recorded_at: moment,
      upload_state: 'failed',
      failure_code: 'E_AUDIO_MISSING',
      parts: [{ ix: 0, role: 'external', attachment_id: '01900000-0000-7000-8000-000000000004' }],
    });
    expect(row).toMatchObject({ upload_state: 'failed', processing_state: 'pending' });
  });
});

describe('capture.reportAudioMissing [F1.2-AC7]', () => {
  test('has one request per capture, on every device and on the server', () => {
    const tenant = '01900000-0000-7000-8000-0000000000AA';
    const capture = '01900000-0000-7000-8000-0000000000BB';
    expect(captureRequestId(tenant, capture, 'audio_missing')).toBe(
      captureRequestId(tenant.toLowerCase(), capture.toLowerCase(), 'audio_missing'),
    );
    expect(captureRequestId(tenant, capture, 'audio_missing')).not.toBe(
      captureRequestId(tenant, capture, 'retry'),
    );
  });

  test('records a queued intent and leaves the capture to the server', async () => {
    const bench = createMemoryBench();
    const id = bench.newId();
    await run(bench, createCapture, { id, ...recording });
    await run(bench, reportAudioMissing, { capture_id: id });
    const request = captureRequestId(bench.session.tenantId, id, 'audio_missing');
    expect(await bench.transact((repo) => repo.get('capture_requests', request))).toMatchObject({
      capture_id: id,
      kind: 'audio_missing',
      command_id: COMMAND_ID,
      status: 'queued',
      user_id: bench.session.userId,
    });
    expect(await bench.transact((repo) => repo.get('captures', id))).toMatchObject({
      upload_state: 'pending',
      failure_code: null,
    });
  });

  test('needs the id of its command, which it records', async () => {
    const bench = createMemoryBench();
    const id = bench.newId();
    await run(bench, createCapture, { id, ...recording });
    await expect(
      bench.transact((repo) =>
        executeCommand(
          reportAudioMissing,
          { capture_id: id },
          { repo, session: bench.session, now: new Date(moment) },
        ),
      ),
    ).rejects.toThrow('needs its command id');
  });

  test('refuses a capture it does not know', async () => {
    const bench = createMemoryBench();
    expect(await codeOf(run(bench, reportAudioMissing, { capture_id: bench.newId() }))).toBe(
      'E_NOT_FOUND',
    );
  });
});
